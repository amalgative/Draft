import { registry } from "../commands/registry";
import { replayInFlight } from "../commands/replayState";
import { historyFor } from "../engine/commands/historyFor";
import type { CommandEffect, CommandSession, PendingPrompt } from "../commands/session";

/**
 * Slice 2 of the MCP bridge (`plan.md` Phase 6): **driving.**
 *
 * `run` / `answer` / `cancel`, over `slice 1`'s discovery. Everything crossing
 * the boundary is still plain JSON — see `discovery.ts` for why that is the
 * ruling rather than a preference.
 *
 * ⚠⚠ **THE GAP THIS FILLS.** `session.run` resolves to `void` whether a command
 * drew a wall, refused, or threw, and a command's messages go to a callback with
 * nothing tying them to the run that produced them. `plan.md` Phase 6(c) says a
 * refusal must name a reason — and "that matters more for a bridge than for a
 * person: a human can see that nothing happened, an agent cannot". Supplying
 * that correlation is most of what this module is.
 */

/** What a driver may do next. */
export type RunStatus = "prompting" | "done" | "cancelled" | "refused";

/**
 * Why the BRIDGE would not start a command — a code, never a sentence.
 *
 * ⚠⚠ **A CODE, and that is a decision worth the space.** The consumer is a
 * program: it needs to branch, not to read. A prose refusal would have to be
 * keyed, translated, and then PARSED back by the caller — and a bridge that
 * depends on parsing prose works in English and fails in French, which is the
 * fallback this design refused when the same question came up over prompt
 * keywords. The LLM composes its own sentence for the drafter, in the drafter's
 * language, from a code it can rely on.
 *
 * ⚠ The COMMAND's own refusals are different and are not codified here: they
 * arrive as `messages`, already keyed and already in the drafter's language,
 * because a command wrote them for a person.
 */
export type RefusalCode =
  | "no-such-command"
  /**
   * ⚠⚠ **The COMMAND declined, not the bridge — and this member is a defect fix.**
   *
   * Every other code here is a way the BRIDGE can say no. There was no way for
   * the SESSION to say no, so `session.run` returning `void` meant a refused
   * command was indistinguishable from one that ran and did nothing: run 1 of
   * the join test got `{"status":"done","refusal":null}` for a LINE that Draft
   * had refused because no drawing was open. **The agent was told it succeeded.**
   *
   * ⚠ A type that cannot express an outcome reports that outcome as whatever it
   * can express. Carried from `SessionRefusal`, never inferred from an empty
   * effect — a command may legitimately refuse AND may legitimately do nothing,
   * and those are different answers.
   */
  | "no-drawing"
  /**
   * ⚠ §11.1's availability: the command declined itself, through `ctx.refuse`.
   *
   * The SENTENCE is in `messages` — a code is for a program and the drafter
   * reads the same words in their own command log. Run 2 of the join test had
   * the two disagreeing: the drafter refused, the agent told `done`.
   */
  | "unavailable"
  /** A command is running or a prompt is outstanding — §3 of the design. */
  | "busy"
  /** A macro is already driving the command line (`macroReplay.ts` refuses to nest). */
  | "replaying"
  /** No run by that id, or it has already finished. */
  | "no-such-run";

export interface RunMessage {
  readonly kind: "info" | "error";
  readonly text: string;
}

/** Everything a driver learns about one command it started. */
export interface RunRecord {
  readonly runId: string;
  /** The command id, or what the caller asked for when it did not resolve. */
  readonly command: string;
  readonly status: RunStatus;
  /** Set only when `status` is `"refused"`. */
  readonly refusal: RefusalCode | null;
  /**
   * What the command is asking for now — verbatim from `session.pendingPrompt`.
   *
   * ⚠ Attached to a REFUSAL too, and that is what makes the refusal actionable:
   * a driver told only "busy" can do nothing, where one that can see the
   * question the drafter is being asked can wait or tell them.
   */
  readonly pendingPrompt: PendingPrompt | null;
  /** Ids only — an entity is a snapshot that is stale the moment anything moves. */
  readonly effect: CommandEffect;
  /**
   * What the command SAID, scoped to this run.
   *
   * ⚠ This is the correlation nothing else provides. The drafter's own typed
   * input is excluded: it is not something the command said.
   */
  readonly messages: readonly RunMessage[];
  /**
   * The monotonic execute-count before this run started — how the bridge knows
   * whether the run did anything at all.
   *
   * ⚠⚠ **NOT a stack index, and NOT interchangeable with one.** `groupMark()`
   * counts every command ever executed; `entries().length` counts what is on the
   * stack, and `group()` splices several entries into one, so the two diverge
   * the moment a command does more than one thing. Subtracting one from the
   * other produced a NEGATIVE index for `undoTo`, which spun forever. Both
   * numbers are kept, separately, because they answer different questions.
   */
  readonly undoMark: number;
  /** The stack DEPTH before the run — where `undoRun` undoes back to. */
  readonly depthBefore: number;
}

/** A macrotask — long enough for an awaited prompt to be posted. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

interface RunState {
  record: RunRecord;
  /** The stack depth when the run finished; null while it is still running. */
  depthAfter: number | null;
  /**
   * ⚠⚠ **HELD, not voided.** `session.run` must not be awaited before returning
   * — the command is still asking, and awaiting it would deadlock the caller
   * that is supposed to answer. Keeping the promise here rather than writing
   * `void session.run(def)` is what makes that safe: nothing is fire-and-forget,
   * `dispose` can await what is outstanding, and there is no floating rejection
   * for `tools/floatingPromises.test.ts` to count. ⚠ `session.run` catches
   * everything a command throws and never rejects, so a `.catch` here would be
   * dead code claiming a hazard that does not exist.
   */
  readonly finished: Promise<void>;
}

export class BridgeDriver {
  private next = 1;
  private readonly runs = new Map<string, RunState>();
  /** The run currently collecting messages, if any. */
  private collecting: string | null = null;

  constructor(private readonly session: CommandSession) {}

  /**
   * The app calls this from its own `onEcho`, so what a command says can be
   * attributed to the run that said it.
   *
   * ⚠⚠ **A TAP RATHER THAN READING `commandLog`**, and the reason is one this
   * project has already paid for once today. The log is CAPPED at 1,000 lines,
   * so marking a position in it and slicing afterwards has exactly the defect
   * `History.groupMark` exists to avoid: once the cap shifts lines off, the
   * recorded index means a different line and the slice is silently wrong. §10.4
   * even names the case that overflows it — echoing the properties of 500
   * selected objects. A tap cannot go stale because nothing is remembered.
   */
  note(text: string, kind: "prompt" | "input" | "info" | "error"): void {
    // ⚠ `prompt` and `input` are excluded: a prompt is already reported
    // structurally as `pendingPrompt`, and an input is the drafter's own
    // keystrokes rather than anything the command said.
    if (kind !== "info" && kind !== "error") return;
    const id = this.collecting;
    if (!id) return;
    const state = this.runs.get(id);
    if (!state) return;
    state.record = { ...state.record, messages: [...state.record.messages, { kind, text }] };
  }

  private refuse(command: string, refusal: RefusalCode): RunRecord {
    return {
      runId: "",
      command,
      status: "refused",
      refusal,
      pendingPrompt: this.session.pendingPrompt,
      effect: { created: [], modified: [], erased: [] },
      messages: [],
      undoMark: historyFor(this.session.currentDrawing()).groupMark(),
      depthBefore: historyFor(this.session.currentDrawing()).entries().length,
    };
  }

  /**
   * Start a command.
   *
   * ⚠⚠ **REFUSES rather than queueing or interrupting**, which is §3 of the
   * design and the one concurrency decision. Queueing makes a call that times
   * out indistinguishable from one that hung, and the LLM is the consumer least
   * able to tell them apart. Interrupting is worse and this codebase has already
   * measured it: `session.run` cancels whatever is running, and `types.ts`
   * records what that did live — *"a half-drawn LINE lost its question and the
   * drafter's next input answered the conflict instead"*. An agent doing that to
   * a drafter mid-command is that defect with a stranger's hand on it.
   *
   * ⚠ **The lease is ONE-WAY.** It excludes a second bridge call; it never
   * excludes the drafter, who is present and is the authority.
   */
  async run(idOrAlias: string): Promise<RunRecord> {
    const def = registry.get(idOrAlias) ?? registry.resolve(idOrAlias);
    if (!def) return this.refuse(idOrAlias, "no-such-command");
    if (replayInFlight()) return this.refuse(def.id, "replaying");
    if (!this.session.idle) return this.refuse(def.id, "busy");

    const runId = `r${this.next++}`;
    const history = historyFor(this.session.currentDrawing());
    const record: RunRecord = {
      runId,
      command: def.id,
      status: "prompting",
      refusal: null,
      pendingPrompt: null,
      effect: { created: [], modified: [], erased: [] },
      messages: [],
      undoMark: history.groupMark(),
      depthBefore: history.entries().length,
    };
    this.collecting = runId;
    /**
     * ⚠⚠ **REGISTERED BEFORE THE COMMAND IS INVOKED, and the order is the whole
     * of it.** `session.run` is an async function: its body runs synchronously
     * up to the first `await`. **A command that refuses at the top — `INSERT`
     * with no block definitions — echoes its sentence inside that prefix**, and
     * `note` looks the run up in `this.runs` and drops the message when it is
     * not there yet.
     *
     * ⚠ `collecting` was already set, which is why the tap READS as armed: the
     * tap was armed and the bucket did not exist. Run 2 of the join test saw
     * `messages: []` on a refusal the drafter could plainly read in their own
     * command log.
     *
     * ⚠⚠ **A message emitted synchronously by `session.run` could not be
     * recorded, ever, by construction** — this is a defect on its face whether
     * or not it explains that run.
     */
    this.runs.set(runId, { record, depthAfter: null, finished: Promise.resolve() });
    const finished = this.session.run(def).then((refused) => {
      const state = this.runs.get(runId);
      if (!state) return;
      state.depthAfter = historyFor(this.session.currentDrawing()).entries().length;
      state.record = {
        ...state.record,
        /**
         * ⚠⚠ **A refusal is REFUSED, never `done`.** `refusal: null` beside
         * `status: "done"` is the only shape that means success, and anything
         * that cannot say which it is must say neither.
         */
        status: refused
          ? "refused"
          : state.record.status === "cancelled"
            ? "cancelled"
            : "done",
        refusal: refused ?? state.record.refusal,
        pendingPrompt: null,
        effect: this.session.lastCommandEffect,
      };
      if (this.collecting === runId) this.collecting = null;
    });
    // ⚠ The placeholder above is replaced with the real promise now that there
    // is one. `dispose`-style awaiting reads whatever is here at the time.
    const held = this.runs.get(runId);
    if (held) this.runs.set(runId, { ...held, finished });
    // ⚠ One macrotask, so a command parked on `await ctx.getPoint` has posted its
    // prompt before this returns. `macroReplay.ts` uses the same pacing and
    // writes it down as the heuristic it is: right for drawing and editing
    // commands, and outrun by one that awaits real IO mid-sequence.
    await settle();
    return this.snapshot(runId);
  }

  /** Answer the pending prompt of a run. */
  async answer(runId: string, value: string): Promise<RunRecord> {
    const state = this.runs.get(runId);
    if (!state || state.record.status !== "prompting") {
      return this.refuse(state?.record.command ?? runId, "no-such-run");
    }
    this.collecting = runId;
    this.session.submitText(value);
    await settle();
    return this.snapshot(runId);
  }

  /** Abandon a run. */
  async cancel(runId: string): Promise<RunRecord> {
    const state = this.runs.get(runId);
    if (!state || state.record.status !== "prompting") {
      return this.refuse(state?.record.command ?? runId, "no-such-run");
    }
    state.record = { ...state.record, status: "cancelled" };
    this.session.cancel();
    await settle();
    await state.finished;
    return this.snapshot(runId);
  }

  /** The record as it stands, with the live prompt folded in. */
  private snapshot(runId: string): RunRecord {
    const state = this.runs.get(runId)!;
    const prompting = state.record.status === "prompting";
    return {
      ...state.record,
      pendingPrompt: prompting ? this.session.pendingPrompt : null,
      // ⚠ A command that resolved without ever prompting is DONE, not prompting —
      // 126 of Draft's commands never ask anything, and reporting them as waiting
      // would leave a driver answering a question nobody asked.
      status: prompting && !this.session.pendingPrompt ? "done" : state.record.status,
    };
  }

  /** A finished or in-flight run, or null. */
  record(runId: string): RunRecord | null {
    return this.runs.has(runId) ? this.snapshot(runId) : null;
  }

  /**
   * Undo everything a run did, as one step.
   *
   * ⚠ One command is already ONE history entry — `session.run` groups whatever it
   * executed (`history.ts`'s `GroupedCommand`), which is why this is `undoTo` a
   * mark rather than a second grouping mechanism. **A bridge BATCH of several
   * commands is where `History.group` gains its second caller**, and that is not
   * built: a batch must also refuse before starting when it would exceed
   * `maxDepth`, which only a caller that knows its length in advance can do.
   */
  undoRun(runId: string): boolean {
    const state = this.runs.get(runId);
    if (!state || state.record.status === "prompting") return false;
    const history = historyFor(this.session.currentDrawing());
    // Nothing was executed — a cancelled run, or one that only read.
    if (history.groupMark() === state.record.undoMark) return false;
    /**
     * ⚠⚠ **REFUSES WHEN THE WORLD HAS MOVED, rather than undoing the drafter's
     * work along with the agent's.** `undoTo` walks back to a DEPTH, so if the
     * drafter has drawn three things since, undoing "the run" would take those
     * with it — an agent quietly deleting work nobody asked it to touch. The
     * bridge cannot undo a run that is no longer the most recent thing, and
     * says so rather than doing something surprising.
     *
     * ⚠ This also covers `maxDepth` having shifted entries off during the run,
     * which would leave `depthBefore` naming a different entry.
     */
    if (state.depthAfter === null || history.entries().length !== state.depthAfter) return false;
    history.undoTo(state.record.depthBefore);
    return true;
  }
}

/**
 * ⚠⚠ **THE CONSENT STORE LIVED HERE AND HAS MOVED TO `geometry.ts`.**
 *
 * This file briefly held a second one — client-keyed, session-scoped — written
 * before the ruling that approval is remembered per client AND drawing. Two
 * places holding one fact is a shape this project keeps finding, and **where the
 * fact is a PERMISSION it is the worst version of it: the two can disagree, and
 * the disagreement is a security answer — one store saying no while the other
 * says yes.**
 *
 * There is exactly one now, in `geometry.ts`, and `oneConsentStore.test.ts`
 * fails if a second appears anywhere under `src/bridge/`.
 */
export {
  approveDrawing,
  drawingApproved,
  readEntities,
  readSummary,
  revokeAllReads,
  revokeClient,
  revokeDrawing,
} from "./geometry";
