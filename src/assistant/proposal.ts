import { commandEffect, commandEffectOf, isAiProposableEffect } from "../commands/commandEffect";
import { registry } from "../commands/registryCore";
import type { CommandEffect } from "../commands/types";
import { parseGraph } from "../engine/graph/graphText";
import type { NodeGraph, NodeInstance } from "../engine/graph/nodeGraph";

/**
 * What the assistant may propose, and what it may not (`plan.md` Phase 7.3).
 *
 * Driven by declared `CommandEffect` classification (`commandEffect.ts`):
 * - `"read"`, `"view"`, `"drawing"`, and `"confirm"` are all proposable.
 * - `"restricted"` (security/credential/bridge/plugin/session boundaries and
 *   unclassified commands) is refused.
 *
 * Everything here is pure.
 */

/** One step of a proposal: a command, and the answers to its prompts in order. */
export interface ProposedCommand {
  readonly id: string;
  readonly answers: readonly string[];
}

export interface Proposal {
  readonly commands: readonly ProposedCommand[];
  /**
   * Model-authored text in whatever language the model chose. Framed as the
   * model's when echoed; never treated as a Draft catalogue string.
   */
  readonly note: string | null;
  /**
   * When true and every step is a pure `"read"` command (or `"read"`/`"view"`
   * when `inspectViewport` is true), `proposalSession` runs a closed-loop
   * follow-up round feeding outputs (and optional viewport snapshot) back.
   */
  readonly continue?: boolean;
  /** When true alongside `continue`, capture the largest viewport canvas for visual critique. */
  readonly inspectViewport?: boolean;
}

export type ProposalRefusal =
  | "not-an-object"
  | "no-commands"
  | "too-many"
  | "unknown-command"
  | "not-proposable"
  | "bad-answers";

export type ParsedProposal =
  | { readonly ok: true; readonly proposal: Proposal }
  | { readonly ok: false; readonly refusal: ProposalRefusal; readonly detail: string | null };

/** Safety bound well below `History`'s default `maxDepth` (100). */
export const MAX_PROPOSAL_COMMANDS = 20;

/** All effect classes permitted inside an AI proposal. */
export const PROPOSABLE_EFFECTS = ["read", "view", "drawing", "confirm"] as const;

/** Kept for compatibility with callers referencing legacy prefixes. */
export const PROPOSABLE_PREFIXES = ["draw.", "modify.", "annotate."] as const;

const no = (refusal: ProposalRefusal, detail: string | null = null): ParsedProposal => ({
  ok: false,
  refusal,
  detail,
});

/** Declared effect class for every step in a proposal. */
export function proposalEffects(proposal: Proposal): readonly CommandEffect[] {
  return proposal.commands.map((c) => commandEffectOf(c.id));
}

/** Unique command IDs in `proposal` that require pre-flight user confirmation. */
export function proposalConfirmCommands(proposal: Proposal): readonly string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const step of proposal.commands) {
    if (commandEffectOf(step.id) === "confirm" && !seen.has(step.id)) {
      seen.add(step.id);
      out.push(step.id);
    }
  }
  return out;
}

/** Whether any step has `"drawing"` effect. */
export function proposalHasDrawingMutations(proposal: Proposal): boolean {
  return proposal.commands.some((c) => commandEffectOf(c.id) === "drawing");
}

/** Whether every step is strictly read-only (`"read"`). */
export function proposalIsPureRead(proposal: Proposal): boolean {
  return (
    proposal.commands.length > 0 &&
    proposal.commands.every((c) => commandEffectOf(c.id) === "read")
  );
}

/** Whether every step is read-only or view/panel/selection-only. */
export function proposalIsReadOrViewOnly(proposal: Proposal): boolean {
  return (
    proposal.commands.length > 0 &&
    proposal.commands.every((c) => {
      const e = commandEffectOf(c.id);
      return e === "read" || e === "view";
    })
  );
}

function stableParamsJson(params: Readonly<Record<string, number | string | boolean>>): string {
  const out: Record<string, number | string | boolean> = {};
  for (const k of Object.keys(params).sort()) {
    out[k] = params[k]!;
  }
  return JSON.stringify(out);
}

function incomingWiresSignature(graph: NodeGraph, nodeId: string): string {
  return graph.wires
    .filter((w) => w.to.node === nodeId)
    .map((w) => `${w.to.socket}<=${w.from.node}.${w.from.socket}`)
    .sort()
    .join("|");
}

/**
 * Detect whether a proposal would delete, modify, move, disconnect, or alter a
 * node marked `locked: true` in `before`. Returns sorted offending node IDs.
 */
export function graphLockViolation(
  before: NodeGraph,
  proposal: Proposal,
  componentGraphOf?: (name: string) => NodeGraph | undefined,
): readonly string[] {
  const locked = new Map<string, NodeInstance>();
  for (const n of before.nodes) {
    if (n.locked) locked.set(n.id, n);
  }
  const offenders = new Set<string>();
  const checkTextAgainst = (targetGraph: NodeGraph, text: string, prefix = ""): void => {
    const targetLocked = targetGraph.nodes.filter((n) => n.locked);
    if (targetLocked.length === 0) return;
    const parsed = parseGraph(text);
    if ("problems" in parsed) return;
    for (const orig of targetLocked) {
      const nextNode = parsed.graph.nodes.find((n) => n.id === orig.id);
      if (
        !nextNode ||
        nextNode.type !== orig.type ||
        !nextNode.locked ||
        stableParamsJson(nextNode.params) !== stableParamsJson(orig.params) ||
        incomingWiresSignature(parsed.graph, orig.id) !== incomingWiresSignature(targetGraph, orig.id)
      ) {
        offenders.add(prefix ? `${prefix}:${orig.id}` : orig.id);
      }
    }
  };

  for (const step of proposal.commands) {
    if (step.id === "graph.componentText" && componentGraphOf) {
      const compName = (step.answers[0] ?? "").trim();
      const compGraph = compName ? componentGraphOf(compName) : undefined;
      if (compGraph) checkTextAgainst(compGraph, step.answers[1] ?? "", compName);
      continue;
    }
    if (locked.size === 0) continue;
    if (step.id === "graph.nodeDelete" || step.id === "graph.nodeSet" || step.id === "graph.nodeMove") {
      const target = (step.answers[0] ?? "").trim();
      if (locked.has(target)) offenders.add(target);
      continue;
    }
    if (step.id === "graph.nodeDisconnect") {
      const raw = (step.answers[0] ?? "").trim();
      const nodeId = raw.split(".")[0] ?? "";
      if (locked.has(nodeId)) offenders.add(nodeId);
      continue;
    }
    if (step.id === "graph.nodeText") {
      checkTextAgainst(before, step.answers[0] ?? "");
    }
  }
  return [...offenders].sort();
}

/** Read a model's answer into a proposal, or refuse it. */
export function parseProposal(raw: unknown): ParsedProposal {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return no("not-an-object");
  const body = raw as {
    commands?: unknown;
    note?: unknown;
    continue?: unknown;
    inspectViewport?: unknown;
  };
  if (!Array.isArray(body.commands) || body.commands.length === 0) return no("no-commands");
  if (body.commands.length > MAX_PROPOSAL_COMMANDS) {
    return no("too-many", String(body.commands.length));
  }

  const out: ProposedCommand[] = [];
  for (const c of body.commands) {
    if (!c || typeof c !== "object" || Array.isArray(c)) return no("not-an-object");
    const id = (c as { id?: unknown }).id;
    if (typeof id !== "string" || !id) return no("unknown-command", null);
    const def = registry.get(id);
    if (!def) return no("unknown-command", id);
    if (!isAiProposableEffect(commandEffect(def))) return no("not-proposable", id);
    const answers = (c as { answers?: unknown }).answers ?? [];
    if (!Array.isArray(answers) || answers.some((a) => typeof a !== "string")) {
      return no("bad-answers", id);
    }
    out.push({ id, answers: answers as string[] });
  }

  const note = typeof body.note === "string" && body.note ? body.note : null;
  const cont = body.continue === true;
  const inspectViewport = body.inspectViewport === true;
  return {
    ok: true,
    proposal: {
      commands: out,
      note,
      ...(cont ? { continue: true } : {}),
      ...(inspectViewport ? { inspectViewport: true } : {}),
    },
  };
}
