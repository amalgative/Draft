import { historyFor } from "../engine/commands/historyFor";
import type { CommandSession } from "../commands/session";
import type { BridgeDriver } from "../bridge/driver";
import type { Proposal } from "./proposal";
import { MAX_PROPOSAL_COMMANDS } from "./proposal";

/**
 * Running a proposal, and being able to take it back.
 *
 * ⚠⚠ **A RUN PLUS A HELD UNDO STEP, NOT A SECOND WORLD** (`plan.md` 7.3). There
 * is no staging layer here because there is nothing to stage: the commands run
 * for real, the drafter sees the drawing because it IS the drawing, and the
 * whole thing is collapsed into one undo entry. **Accept is a no-op. Reject is
 * one `undo()`.**
 *
 * ⚠ **The driver is the bridge's**, unchanged — *the registry is the vocabulary
 * and there is not a second one*. A second way to run a command would drift from
 * the drafter's own on the first day either changed.
 */

export type ProposalRunRefusal =
  | "too-long"
  | "nothing-ran"
  | "command-refused"
  | "cannot-group";

export interface RanProposal {
  /** ⚠ How many undo entries the proposal left, before grouping. */
  readonly steps: number;
  /** Take it back. Returns whether the drawing was restored. */
  reject(): boolean;
  /** ⚠⚠ Keep it — and there is deliberately nothing to do. */
  accept(): void;
}

export type ProposalRun =
  | { readonly ok: true; readonly ran: RanProposal }
  | { readonly ok: false; readonly refusal: ProposalRunRefusal; readonly detail: string | null };

const no = (refusal: ProposalRunRefusal, detail: string | null = null): ProposalRun => ({
  ok: false,
  refusal,
  detail,
});

/**
 * Run every command in the proposal, then collapse them into one step.
 *
 * ⚠⚠ **THE LENGTH IS CHECKED BEFORE ANYTHING RUNS.** `group()` answers
 * `"beyond-depth"` only after `maxDepth` has already dropped the earliest
 * entries — **by then `undo` cannot get them back, and the proposal is
 * unrejectable.** A bound afterwards is a diagnosis; a bound before is a
 * refusal.
 *
 * ⚠ A command that REFUSES stops the run, and what already ran is rolled back
 * before returning. **A half-applied proposal is a drawing a drafter cannot
 * reason about** — *half a registration is worse than none*, one layer up.
 */
export async function runProposal(
  session: CommandSession,
  driver: BridgeDriver,
  proposal: Proposal,
): Promise<ProposalRun> {
  if (proposal.commands.length > MAX_PROPOSAL_COMMANDS) {
    return no("too-long", String(proposal.commands.length));
  }

  const history = historyFor(session.currentDrawing());
  const mark = history.groupMark();
  const before = history.entries().length;

  const rollBack = (): void => {
    // ⚠ Undo exactly what this proposal pushed, and no more. `entries()` is read
    // again rather than remembered, because a command may push more than one.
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
    /**
     * ⚠⚠ **A command still PROMPTING at the end of its answers is CANCELLED, not
     * left standing.** A proposal that ran out of answers mid-command would
     * otherwise leave the drafter holding a prompt they did not open, for a
     * command they did not type — and the session would refuse the next step as
     * busy, so the proposal would half-apply.
     */
    if (current.status === "prompting") {
      await driver.cancel(current.runId);
      rollBack();
      return no("command-refused", step.id);
    }
  }

  const steps = history.entries().length - before;
  if (steps === 0) return no("nothing-ran");

  /**
   * ⚠ `"nothing-to-group"` is FINE — a one-command proposal is already one step.
   * `"beyond-depth"` is not, and cannot happen here because the length was
   * bounded above; it is checked anyway, because a bound that is only argued for
   * is one nobody notices going stale.
   */
  const outcome = history.group(mark, "Assistant proposal");
  if (outcome === "beyond-depth") return no("cannot-group", String(steps));

  return {
    ok: true,
    ran: {
      steps,
      reject: () => {
        while (history.entries().length > before) history.undo();
        return history.entries().length === before;
      },
      // ⚠⚠ Nothing. The proposal is already real and already one undoable entry.
      accept: () => {},
    },
  };
}
