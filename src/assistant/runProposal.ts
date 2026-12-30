import { historyFor } from "../engine/commands/historyFor";
import type { CommandSession } from "../commands/session";
import type { BridgeDriver, RunMessage } from "../bridge/driver";
import {
  MAX_PROPOSAL_COMMANDS,
  graphLockViolation,
  proposalHasDrawingMutations,
  type Proposal,
} from "./proposal";

/**
 * Running a proposal, and being able to take it back (`plan.md` Phase 7.3).
 *
 * Drawing-mutating proposals collapse into one undoable step (`Accept` keeps;
 * `Reject` calls `undo()`). Read/view/non-history steps return `mutated: false`
 * with captured `outputs` so closed-loop inspection can feed observations back
 * to the model.
 */

export type ProposalRunRefusal =
  | "too-long"
  | "locked-node"
  | "nothing-ran"
  | "command-refused"
  | "cannot-group";

export interface RanProposal {
  /** How many undo entries the proposal left, before grouping. */
  readonly steps: number;
  /** True when at least one undo entry was added to the drawing history. */
  readonly mutated: boolean;
  /** Collected info/error messages from all steps (capped at 40 lines). */
  readonly outputs: readonly RunMessage[];
  /** Entity IDs created across all executed steps (for transient viewport highlight). */
  readonly createdIds: readonly string[];
  /** Entity IDs modified across all executed steps (for transient viewport highlight). */
  readonly modifiedIds: readonly string[];
  /** Take it back. Returns whether the drawing was restored. */
  reject(): boolean;
  /** Keep it — no-op because the proposal is already real and grouped. */
  accept(): void;
}

export type ProposalRun =
  | { readonly ok: true; readonly ran: RanProposal }
  | { readonly ok: false; readonly refusal: ProposalRunRefusal; readonly detail: string | null };

const MAX_COLLECTED_OUTPUTS = 40;

const no = (refusal: ProposalRunRefusal, detail: string | null = null): ProposalRun => ({
  ok: false,
  refusal,
  detail,
});

/** Run every command in the proposal, enforcing node locks and undo grouping. */
export async function runProposal(
  session: CommandSession,
  driver: BridgeDriver,
  proposal: Proposal,
): Promise<ProposalRun> {
  if (proposal.commands.length > MAX_PROPOSAL_COMMANDS) {
    return no("too-long", String(proposal.commands.length));
  }

  const drawing = session.currentDrawing();
  const lockedIds = graphLockViolation(
    drawing.nodeGraph(),
    proposal,
    (name) =>
      drawing
        .blocks()
        .find((b) => b.name.toLowerCase() === name.toLowerCase())?.graph,
  );
  if (lockedIds.length > 0) {
    return no("locked-node", lockedIds.join(", "));
  }

  const history = historyFor(session.currentDrawing());
  const mark = history.groupMark();
  const before = history.entries().length;
  const outputs: RunMessage[] = [];
  const createdIds = new Set<string>();
  const modifiedIds = new Set<string>();
  let completedSteps = 0;

  const rollBack = (): void => {
    while (history.entries().length > before) history.undo();
  };

  for (const step of proposal.commands) {
    const record = await driver.run(step.id);
    if (record.status === "refused") {
      rollBack();
      return no("command-refused", step.id);
    }
    let current = record;
    for (const answer of step.answers) {
      if (current.status !== "prompting") break;
      current = await driver.answer(current.runId, answer);
    }
    if (current.status === "prompting") {
      await driver.cancel(current.runId);
      rollBack();
      return no("command-refused", step.id);
    }
    if (current.status === "done") {
      completedSteps++;
      for (const id of current.effect.created) createdIds.add(id);
      for (const id of current.effect.modified) modifiedIds.add(id);
    }
    for (const m of current.messages) {
      if (outputs.length >= MAX_COLLECTED_OUTPUTS) break;
      outputs.push(m);
    }
  }

  const steps = history.entries().length - before;
  if (steps === 0) {
    if (proposalHasDrawingMutations(proposal) || completedSteps === 0) {
      return no("nothing-ran");
    }
    return {
      ok: true,
      ran: {
        steps: 0,
        mutated: false,
        outputs,
        createdIds: [],
        modifiedIds: [],
        accept: () => {},
        reject: () => true,
      },
    };
  }

  const outcome = history.group(mark, "Assistant proposal");
  if (outcome === "beyond-depth") return no("cannot-group", String(steps));

  return {
    ok: true,
    ran: {
      steps,
      mutated: true,
      outputs,
      createdIds: [...createdIds],
      modifiedIds: [...modifiedIds].filter((id) => !createdIds.has(id)),
      reject: () => {
        while (history.entries().length > before) history.undo();
        return history.entries().length === before;
      },
      accept: () => {},
    },
  };
}
