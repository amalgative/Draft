/**
 * Command History (undo/redo) — the Command pattern (spec §undo). Every scene
 * mutation goes through here so it can be reversed. Built BEFORE any tool
 * (plan.md Phase 1). Stores deltas via command objects, not full snapshots.
 */
import type { Delta } from "../version/versionLog";

/** The half of a `Delta` a command can declare for itself. */
export type CommandDelta = Pick<Delta, "before" | "after" | "tables">;

export interface Command {
  /**
   * ⚠⚠ **CANONICAL IN EVERY LANGUAGE — a ruling, 2026-08-21. It is a
   * DECISION, not a gap. Do not "migrate" it.**
   *
   * This label is not display text that happens to be English. `session.ts`
   * appends it into the **version log**, `versionLog.ts` serialises it into the
   * drawing, and `net/applyIncoming.ts` carries it across the collaboration
   * seam — **it is written into a file other people open.**
   *
   * Translating it in place would give a French drafter and an English
   * colleague **different words for the same shared commit**, and would show one
   * drafter their own past in two languages the first time they changed the
   * setting.
   *
   * ⚠ So the History panel shows `Line` where the ribbon shows *Ligne*, and
   * that is correct. It looks like a missed string and it is the same category
   * as the status-bar chips, command names and prompt keywords: **typed and
   * PERSISTED vocabulary is canonical.**
   *
   * ⚠ Two other answers were considered and rejected: storing the command ID
   * beside the text (clean, but an `.amdr` schema bump for a cosmetic gain) and
   * mapping the stored English back to a key on display (a second list keyed on
   * prose — the exact shape behind the snap-name drift and the LAYER widths).
   *
   * Guarded in `historyLabelsStayCanonical.test.ts`.
   */
  readonly label: string;
  /** Optional extra context for an Undo History row (e.g. the markup type). */
  readonly detail?: string;
  /**
   * Entities this step ERASED and nothing else — §4.5's `OOPS` (spec.md).
   *
   * ⚠ **An optional field rather than an `instanceof` check at the call site**,
   * because the dependency runs one way: `entityCommands` imports this module,
   * and a history that knew about `DeleteEntitiesCommand` would close the cycle.
   * A step that also created or modified something leaves it undefined, so OOPS
   * cannot resurrect the "before" half of a TRIM — which is a different
   * operation wearing a deletion's clothes.
   */
  readonly erased?: readonly unknown[];
  /**
   * What this step contributed to the VERSION LOG (`spec.md` §18, `plan.md` 7.1b).
   *
   * ⚠⚠ **This exists because fifteen of the eighteen command classes here never
   * reached the log.** `CommandSession.record` is called from the entity paths —
   * commit, modify, erase — and every layer, layout, style and rename command goes
   * straight to `execute` instead. So a layer colour was versioned nowhere, `VDIFF`
   * could not see it, and `VRESTORE` could resurrect geometry onto a layer that had
   * been deleted (`restoreNameTables.test.ts` reproduces that).
   *
   * ⚠ **An optional accessor rather than an `instanceof` check in `execute`**, for
   * exactly `erased`'s reason one field up: the dependency runs one way, and a
   * History that knew about `AddLayerCommand` would close the cycle.
   *
   * ⚠ **Read AFTER `do()`**, because a command only knows both ends once it has
   * run. Commands that already record through `CommandSession` leave it undefined,
   * which is what stops the entity paths being logged twice.
   */
  readonly versionDelta?: () => CommandDelta | null;
  do(): void;
  undo(): void;
}

/** One undo-stack entry: the command + when it ran (for the History panel). */
interface Entry {
  command: Command;
  time: number;
}

export interface HistoryEntry {
  label: string;
  detail?: string;
  /** Epoch ms the command was executed. */
  time: number;
}

/**
 * Several commands that ran as ONE operation, undone and redone as one step.
 *
 * ⚠⚠ **This exists because one Ctrl-Z after REGION left the drawing EMPTY.**
 * `regionCommand` calls `ctx.erase(consumed)` and then `ctx.commit(made)`, and
 * those were two entries. Measured from one closed polyline:
 *
 *     after REGION    1 entity  [region]     source gone
 *     after undo x1   0 entities []          BOTH gone
 *     after undo x2   1 entity  [polyline]   back
 *
 * The middle row is **a state the drawing was never in** — the drafter has
 * neither their outline nor their region. Redo is sound at both steps, which is
 * what makes that intermediate state the whole defect. `drawing.ts` already
 * argues the principle about the tab strip: an undo that puts things back
 * differently is *"the kind that makes a drafter distrust undo on the operation
 * where trusting it matters most"*.
 *
 * ⚠⚠ **`erased` is undefined unless EVERY part erased**, and that is not
 * caution — it is the rule stated at `Command.erased`: *"A step that also
 * created or modified something leaves it undefined, so OOPS cannot resurrect
 * the 'before' half of a TRIM."* Measured before this landed: after REGION,
 * `lastErased()` returned the consumed polyline, so `OOPS` would have put the
 * outline back while the region still stood — **the drawing holding both, one
 * drawn on top of the other.** Grouping fixes that as a consequence of obeying
 * the existing rule rather than by a second mechanism.
 *
 * ⚠ **No `versionDelta`, deliberately.** Each part already contributed its own
 * at its own `execute`; `group()` splices rather than executes, so nothing here
 * is ever offered to the log a second time.
 */
class GroupedCommand implements Command {
  constructor(
    private readonly parts: readonly Command[],
    readonly label: string,
    readonly detail?: string,
  ) {}

  get erased(): readonly unknown[] | undefined {
    if (!this.parts.every((p) => p.erased?.length)) return undefined;
    return this.parts.flatMap((p) => [...(p.erased ?? [])]);
  }

  do(): void {
    for (const p of this.parts) p.do();
  }

  /** ⚠ REVERSE order. A group whose parts undid forwards would undo an erase
   *  before the commit that consumed its entities. */
  undo(): void {
    for (let i = this.parts.length - 1; i >= 0; i--) this.parts[i].undo();
  }
}

/**
 * What `group` did, and why not.
 *
 * ⚠⚠ **`"beyond-depth"` IS NOT A REFUSAL YOU CAN RECOVER FROM.** By the time it
 * is returned, `maxDepth` has already shifted the earliest entries off — so
 * `undo` cannot get them back, and a caller that meant to offer an undoable
 * operation has already lost the ability to take it back. **A caller must keep
 * its run under `maxDepth`; this can only report, never rescue.**
 */
export type GroupOutcome = "grouped" | "nothing-to-group" | "beyond-depth";

export class History {
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(private readonly maxDepth = 100) {}

  /**
   * Subscribers told what a freshly executed command contributed to §18's log.
   *
   * ⚠ **`execute` only — never `undo` or `redo`.** Undo is a session's convenience
   * and the version log is the drawing's record; §18.1 is explicit that restoring
   * APPENDS rather than rewinds, so re-doing a step must not write a second copy of
   * it into history. The entity paths already behave this way, and this keeps the
   * table paths honest with them.
   */
  private readonly executed = new Set<(d: CommandDelta, label: string) => void>();

  /**
   * Subscribe to executed commands' version-log contributions.
   *
   * ⚠ **Returns an unsubscribe, and callers are expected to use it.** This is a
   * module singleton, so a subscriber that never detaches keeps every session it
   * ever belonged to alive and receiving.
   */
  onExecuted(fn: (d: CommandDelta, label: string) => void): () => void {
    this.executed.add(fn);
    return () => this.executed.delete(fn);
  }

  /** Execute a fresh command, push to undo, clear the redo future. */
  execute(cmd: Command): void {
    cmd.do();
    // ⚠ After `do()`, because a command cannot describe both ends before it runs.
    if (this.executed.size) {
      const d = cmd.versionDelta?.();
      // ⚠ The command's own label, so `VERSIONS` reads "Layer color" rather than
      // a generic noun — the same label §11.4's undo panel already shows.
      if (d) for (const fn of this.executed) fn(d, cmd.label);
    }
    this.undoStack.push({ command: cmd, time: Date.now() });
    this.pushed++;
    if (this.undoStack.length > this.maxDepth) this.undoStack.shift();
    this.redoStack.length = 0;
    this.notify();
  }

  /**
   * How many commands have EVER been executed here — the token `group()` counts
   * back from.
   *
   * ⚠⚠ **A monotonic counter, NOT `entries().length`, and that is the whole
   * reason this is a method rather than the caller reading the stack depth.**
   * `maxDepth` is 100 and `execute` SHIFTS the oldest entry off when it is
   * exceeded, so a recorded index silently comes to mean a different entry.
   * A caller that grouped `undoStack.slice(recordedIndex)` after an overflow
   * would collapse the wrong range and say nothing.
   */
  private pushed = 0;

  groupMark(): number {
    return this.pushed;
  }

  /**
   * Collapse everything executed since `mark` into ONE undoable step.
   *
   * ⚠⚠ **THE TWO FAILURES ARE NAMED, because one is fine and one is a safety
   * hole.** This returned `boolean` until 2026-09-06, and `false` meant either
   * of the two below — **a value that cannot say which of two things happened,
   * where one of them is harmless and the other means the operation cannot be
   * undone at all.** §7.3's assistant is the caller that made it matter: a
   * proposal it cannot retract is a proposal it must not offer.
   *
   * `"nothing-to-group"` and `"beyond-depth"`:
   *
   * - **Fewer than two entries since the mark.** Nothing to group, and a single
   *   command is already one step.
   * - ⚠⚠ **`maxDepth` dropped some of them.** More was executed since the mark
   *   than the stack still holds, so the group would be a PARTIAL one wearing a
   *   whole one's label — the drafter would press Ctrl-Z once and get part of
   *   an operation back. **Refused rather than truncated**, because a silent
   *   partial is indistinguishable from a correct group at the moment it
   *   matters. A caller that must not be refused has to keep its own run under
   *   `maxDepth`; it cannot be rescued here, because by the time this is called
   *   the entries are already gone.
   */
  group(mark: number, label: string, detail?: string): GroupOutcome {
    const n = this.pushed - mark;
    if (n < 2) return "nothing-to-group";
    if (n > this.undoStack.length) return "beyond-depth";
    const parts = this.undoStack.splice(this.undoStack.length - n, n);
    this.undoStack.push({
      command: new GroupedCommand(
        parts.map((e) => e.command),
        label,
        detail,
      ),
      // The operation happened when its FIRST part did; the history panel sorts
      // and reads by this, and stamping it "now" would reorder the drafter's day.
      time: parts[0].time,
    });
    // ⚠ The redo future is NOT touched. `execute` has already cleared it — a
    // group only ever follows one — and clearing it again here would be a second
    // answer to a question already settled.
    this.notify();
    return "grouped";
  }

  undo(): void {
    const e = this.undoStack.pop();
    if (!e) return;
    e.command.undo();
    this.redoStack.push(e);
    this.notify();
  }

  redo(): void {
    const e = this.redoStack.pop();
    if (!e) return;
    e.command.do();
    this.undoStack.push(e);
    this.notify();
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  /**
   * The most recently erased set, for §4.5's `OOPS`.
   *
   * ⚠ **Searched from the top of the UNDO stack, and the redo stack is not
   * consulted.** An erase that has been undone is not "the most recently erased
   * set" — the drafter has already taken it back, and offering to restore it
   * would restore something already on screen.
   */
  lastErased(): readonly unknown[] | null {
    for (let i = this.undoStack.length - 1; i >= 0; i--) {
      const e = this.undoStack[i].command.erased;
      if (e?.length) return e;
    }
    return null;
  }

  /** Undo-stack entries (label + detail + timestamp), oldest→newest. */
  entries(): HistoryEntry[] {
    return this.undoStack.map((e) => ({
      label: e.command.label,
      detail: e.command.detail,
      time: e.time,
    }));
  }

  /** Undo back down to `index` in the undo stack — undoes the command AT index and
   *  every command after it (as a PDF markup application's undo history does). No-op
   *  if already at or below index. */
  undoTo(index: number): void {
    /**
     * ⚠⚠ **CLAMPED AT ZERO, and without it a NEGATIVE index HANGS THE APP.**
     * `undo()` on an empty stack pops nothing and returns, so `length > -2` stays
     * true forever and this spins. Found by a caller of mine mixing two units —
     * `groupMark()` counts executes for all time and `entries().length` counts
     * what is on the stack, and after `group()` splices they diverge — which
     * produced an index of -2 and a test run that never finished.
     *
     * ⚠ Clamping rather than throwing: "undo everything" is the natural reading
     * of a negative index, and a caller that has already computed one is not
     * helped by an exception from in here.
     */
    const floor = Math.max(0, index);
    while (this.undoStack.length > floor) this.undo();
  }

  /**
   * Redo-stack entries, NEXT-first — the future, for the History panel.
   *
   * The stack is stored with the most recently undone command on top, which is
   * the one redo takes next; a panel reads downward from "now", so the order it
   * wants is the order the stack already has.
   */
  redoEntries(): HistoryEntry[] {
    return this.redoStack
      .slice()
      .reverse()
      .map((e) => ({ label: e.command.label, detail: e.command.detail, time: e.time }));
  }

  /**
   * Redo forward until `count` commands have been reapplied.
   *
   * The counterpart to `undoTo`, and what lets the panel's undone rows be
   * clickable: rolling back is only half of "click the step you want to return
   * to" (§11.4) — a drafter who overshoots has to be able to come forward again.
   */
  redoTo(count: number): void {
    // The `canRedo` half of the condition is a COST guard, not a correctness
    // one: `redo` already no-ops on an empty stack, so removing it changes no
    // answer — it changes how long `redoTo(1e9)` spins. Mutation testing cannot
    // see that, which is why it is written down here instead.
    for (let i = 0; i < count && this.canRedo(); i++) this.redo();
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.notify();
  }

  /** Subscribe to stack changes (for enabling/disabling UI). */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    this.listeners.forEach((l) => l());
  }
}

/** App-wide singleton history. */
export const history = new History();
