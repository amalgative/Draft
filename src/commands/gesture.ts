import type { CommandDef } from "./types";
import type { CommandSession } from "./session";

/**
 * Run a command with its arguments filled in by a POINTER (spec.md §17.7).
 *
 * > *"Every editor gesture is a registry command (§11.1)… Dragging a wire is one
 * > of them with the arguments filled in by the pointer, exactly as clicking the
 * > canvas answers `getPoint`. Without this the graph would be a large body of
 * > executable behaviour outside the registry, which is the one thing Phase 6 is
 * > protecting."*
 *
 * ⚠⚠ **The whole point is that the command is unchanged.** A pane that dragged a
 * wire by mutating the graph would be the second implementation of `NODECONNECT`
 * — one that skips its refusal check, writes no version-log entry, and is not
 * undoable as one step. Here the pane decides only WHAT the answers are; the
 * command still validates them, still refuses, still echoes, and still produces
 * exactly one undoable step.
 *
 * ⚠ **This is `macroReplay`'s pacing problem and NOT its pacing answer.** That
 * module submits one line per macrotask because a macro is a fixed script with
 * no way to observe what the session is waiting for. Here the answers are few
 * and known, so each one WAITS FOR A PROMPT to exist rather than assuming one
 * has appeared by now — an observation instead of a heuristic. The macrotask is
 * still what lets an awaited prompt get posted; it is just no longer the thing
 * being trusted.
 *
 * ⚠⚠ **Feeding stops the moment the command stops asking.** A refused gesture —
 * a wire the type check rejects, a node id that is not there — ends the command
 * mid-sequence, and the answers still in hand must not be submitted: on an idle
 * session an empty submit REPEATS THE LAST COMMAND (§4.4), so a stray answer
 * after a refusal would run something a drafter never asked for.
 */

/** A macrotask — long enough for an awaited prompt to be posted. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/**
 * How many macrotasks to wait for one prompt.
 *
 * ⚠ A BOUND, not a duration. Every prompt these gestures answer is posted in the
 * first tick after the previous answer; the bound exists so a command that never
 * asks again — because it finished, or refused — cannot park this loop forever.
 */
const PROMPT_TICKS = 8;

export interface GestureOutcome {
  /** How many answers the command actually took. */
  readonly fed: number;
  /** True when the command stopped asking before the answers ran out. */
  readonly short: boolean;
  /**
   * True when the command is still running and now waiting on the DRAFTER.
   *
   * ⚠ Not a failure. It is the normal end of a gesture that supplies only what
   * the pointer knows: a double-click starts `NODESET` with the node's id and
   * leaves the parameter and the value to be typed.
   */
  readonly asking: boolean;
}

export async function runGesture(
  session: CommandSession,
  def: CommandDef,
  answers: readonly string[],
): Promise<GestureOutcome> {
  // ⚠⚠ NOT awaited. A gesture that supplies fewer answers than the command
  // wants is the intended case, not the broken one — and awaiting the command
  // would park here until the drafter typed the rest, which is forever as far
  // as a pointer handler is concerned. The first version awaited it and hung on
  // exactly the gesture the design is built around. `run` catches what a
  // command throws, so nothing is dropped by letting go of this promise.
  void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
  let fed = 0;
  for (const answer of answers) {
    if (!(await waitForPrompt(session))) break;
    session.submitText(answer);
    fed++;
  }
  return { fed, short: fed < answers.length, asking: await waitForRest(session) };
}

/**
 * Wait for the answers to land: the command has either finished or is asking
 * for the next thing. Returns whether it is still asking.
 */
async function waitForRest(session: CommandSession): Promise<boolean> {
  for (let i = 0; i < PROMPT_TICKS; i++) {
    if (session.idle) return false;
    if (session.pendingKind !== null) return true;
    await settle();
  }
  return session.pendingKind !== null;
}

/** Wait for the session to be asking something. False if it stopped asking. */
async function waitForPrompt(session: CommandSession): Promise<boolean> {
  for (let i = 0; i < PROMPT_TICKS; i++) {
    if (session.pendingKind !== null) return true;
    // ⚠ Checked AFTER the prompt, not before: a command that posts its prompt
    // and finishes in the same tick would otherwise read as gone.
    if (session.idle) return false;
    await settle();
  }
  return session.pendingKind !== null;
}
