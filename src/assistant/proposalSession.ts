import { t } from "../i18n/t";
import { BridgeDriver } from "../bridge/driver";
import type { CommandSession } from "../commands/session";
import type { CommandDef } from "../commands/types";
import type { AskResult } from "./askRefusal";
import { recordResponse, setAskProgress, setPendingDiff } from "./askThread";
import { setProposalHighlight } from "./proposalHighlight";
import type { AskAttachment, ProviderId } from "./providers";
import {
  proposalConfirmCommands,
  proposalIsPureRead,
  proposalIsReadOrViewOnly,
  type Proposal,
} from "./proposal";
import { runProposal, type ProposalRun } from "./runProposal";

/**
 * The join: a proposal arrives, optionally confirms Tier-3 actions, runs
 * (supporting up to `MAX_AGENT_ROUNDS` closed-loop read-only inspection turns),
 * and lets the drafter keep or discard drawing mutations.
 */

export const MAX_AGENT_ROUNDS = 4;

const rejectionMessage = (restored: boolean): string =>
  restored ? t("assistant.echo.rejected") : t("assistant.refuse.notRestored");

const proposalRefusalMessage = (run: Extract<ProposalRun, { ok: false }>): string =>
  run.refusal === "locked-node"
    ? t("assistant.refuse.lockedNode", { nodes: run.detail ?? "" })
    : t("assistant.refuse.proposal", { reason: run.refusal });

const acceptId = (provider: ProviderId): string => `assistant.${provider}.__accept`;
const confirmId = (provider: ProviderId): string => `assistant.${provider}.__confirm`;

export const ACCEPT_KEYWORD = "Yes";
export const REJECT_KEYWORD = "No";

/** Whether the session is parked on an assistant's Keep/Discard prompt. */
export function isAwaitingAccept(pending: { command: string | null } | null): boolean {
  const id = pending?.command;
  return id !== null && id !== undefined && /^assistant\..+\.__accept$/.test(id);
}

/** Whether the session is parked on an assistant's pre-flight confirm prompt. */
export function isAwaitingConfirm(pending: { command: string | null } | null): boolean {
  const id = pending?.command;
  return id !== null && id !== undefined && /^assistant\..+\.__confirm$/.test(id);
}

/** Whether the session is parked on either assistant decision prompt. */
export function isAwaitingDecision(pending: { command: string | null } | null): boolean {
  return isAwaitingAccept(pending) || isAwaitingConfirm(pending);
}

/** Answer the Keep/Discard prompt on the drafter's behalf. */
export function answerAccept(session: CommandSession, keyword: string): boolean {
  if (!isAwaitingAccept(session.pendingPrompt)) return false;
  session.submitText(keyword);
  return true;
}

/** Answer the pre-flight confirm prompt on the drafter's behalf. */
export function answerConfirm(session: CommandSession, keyword: string): boolean {
  if (!isAwaitingConfirm(session.pendingPrompt)) return false;
  session.submitText(keyword);
  return true;
}

/** Answer whichever assistant decision prompt is currently pending. */
export function answerDecision(session: CommandSession, keyword: string): boolean {
  if (!isAwaitingDecision(session.pendingPrompt)) return false;
  session.submitText(keyword);
  return true;
}

function acceptAsk(
  provider: ProviderId,
  steps: number,
  onAnswer: (keep: boolean) => void,
): CommandDef {
  return {
    id: acceptId(provider),
    title: t("assistant.accept.title"),
    aliases: [],
    async run(ctx) {
      const res = await ctx.getValue({
        prompt: t("assistant.prompt.accept", { steps }),
        keywords: [ACCEPT_KEYWORD, REJECT_KEYWORD],
      });
      onAnswer(res.kind === "keyword" && res.keyword === ACCEPT_KEYWORD);
    },
  };
}

function confirmAsk(
  provider: ProviderId,
  commands: readonly string[],
  onAnswer: (allow: boolean) => void,
): CommandDef {
  return {
    id: confirmId(provider),
    title: t("assistant.confirm.title"),
    aliases: [],
    async run(ctx) {
      const res = await ctx.getValue({
        prompt: t("assistant.prompt.confirm", { commands: commands.join(", ") }),
        keywords: [ACCEPT_KEYWORD, REJECT_KEYWORD],
      });
      onAnswer(res.kind === "keyword" && res.keyword === ACCEPT_KEYWORD);
    },
  };
}

export interface StartProposalOptions {
  /** Optional follow-up callback invoked after pure read-only or visual-critic inspection rounds. */
  readonly followUp?: (
    observation: string,
    attachments?: readonly AskAttachment[],
  ) => Promise<AskResult>;
  /** Optional viewport snapshot capturer used when a proposal requests `inspectViewport: true`. */
  readonly captureViewport?: () => AskAttachment | null;
}

/**
 * Run a proposal on an idle session and settle it. Never throws.
 */
export async function startProposal(
  session: CommandSession,
  provider: ProviderId,
  proposal: Proposal,
  options?: StartProposalOptions,
): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  const driver = new BridgeDriver(session);
  const drawing = session.currentDrawing();
  let currentProposal = proposal;

  try {
    for (let round = 0; round < MAX_AGENT_ROUNDS; round++) {
      const confirmCmds = proposalConfirmCommands(currentProposal);
      if (confirmCmds.length > 0) {
        let allow = false;
        await session.run(confirmAsk(provider, confirmCmds, (k) => (allow = k)));
        if (!allow) {
          session.echo(t("assistant.echo.confirmCancelled"), "error");
          return;
        }
      }

      setAskProgress(drawing, {
        round: round + 1,
        maxRounds: MAX_AGENT_ROUNDS,
        phase: "applying",
      });
      const run = await runProposal(session, driver, currentProposal);
      if (!run.ok) {
        session.echo(proposalRefusalMessage(run), "error");
        return;
      }

      recordResponse(session.currentDrawing(), {
        provider,
        note: currentProposal.note,
        commands: currentProposal.commands.map((c) => c.id),
        outputs: run.ran.outputs.map((m) => m.text),
        mutated: run.ran.mutated,
      });

      const canFollowUp =
        !run.ran.mutated &&
        currentProposal.continue === true &&
        options?.followUp &&
        round + 1 < MAX_AGENT_ROUNDS &&
        (proposalIsPureRead(currentProposal) ||
          (currentProposal.inspectViewport === true && proposalIsReadOrViewOnly(currentProposal)));

      if (canFollowUp) {
        const cmdList = currentProposal.commands.map((c) => c.id).join(", ");
        const outputLines = run.ran.outputs.map((m) => `[${m.kind}] ${m.text}`).join("\n");
        const observation = `[Commands run]\n${cmdList}\n\n[Outputs]\n${outputLines || "(no output)"}`;
        let snap: AskAttachment | null = null;
        if (currentProposal.inspectViewport === true && options.captureViewport) {
          setAskProgress(drawing, {
            round: round + 1,
            maxRounds: MAX_AGENT_ROUNDS,
            phase: "capturing",
          });
          snap = options.captureViewport();
        }
        setAskProgress(drawing, {
          round: round + 1,
          maxRounds: MAX_AGENT_ROUNDS,
          phase: "inspecting",
        });
        session.echo(t("assistant.echo.inspecting", { round: String(round + 1) }));
        const next = await options.followUp!(
          snap ? [observation, "[Viewport snapshot attached]"].join("\n\n") : observation,
          snap ? [snap] : undefined,
        );
        if (!next.ok) {
          session.echo(t("assistant.refuse.ask", { provider, reason: next.refusal }), "error");
          return;
        }
        if (next.proposal.note) {
          session.echo(t("assistant.echo.note", { provider, note: next.proposal.note }));
        }
        currentProposal = next.proposal;
        continue;
      }

      if (!run.ran.mutated) {
        session.echo(t("assistant.echo.completedReadOnly"));
        return;
      }

      const activeDrawing = session.currentDrawing();
      const layerCounts = new Map<string, number>();
      for (const id of [...run.ran.createdIds, ...run.ran.modifiedIds]) {
        const ent = activeDrawing.get(id);
        const lname = ent ? (activeDrawing.layer(ent.layerId)?.name ?? ent.layerId) : "0";
        layerCounts.set(lname, (layerCounts.get(lname) ?? 0) + 1);
      }
      setPendingDiff(activeDrawing, {
        steps: run.ran.steps,
        createdCount: run.ran.createdIds.length,
        modifiedCount: run.ran.modifiedIds.length,
        commands: currentProposal.commands.map((c) => c.id),
        layers: [...layerCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([name, count]) => ({ name, count })),
      });
      setAskProgress(drawing, null);

      let keep = false;
      setProposalHighlight(activeDrawing, {
        created: run.ran.createdIds,
        modified: run.ran.modifiedIds,
      });
      try {
        await session.run(acceptAsk(provider, run.ran.steps, (k) => (keep = k)));
      } finally {
        setProposalHighlight(activeDrawing, null);
        setPendingDiff(activeDrawing, null);
      }
      if (keep) {
        run.ran.accept();
        session.echo(t("assistant.echo.accepted"));
        return;
      }
      session.echo(rejectionMessage(run.ran.reject()), "error");
      return;
    }
  } finally {
    setAskProgress(drawing, null);
    setPendingDiff(session.currentDrawing(), null);
  }
}
