/**
 * The command line's execution log, where a COMMAND can reach it (spec.md §10.4).
 *
 * ⚠⚠ **§10.4 specifies five things about history and TWO OF THEM WERE UNBUILT
 * WITH NO `[OPEN]` MARKER** — "history is saved to the workspace session and
 * restored on reopen", and "a command copies it to the clipboard". A third, the
 * section's actual `[OPEN]`, asks that entries be "structured well enough that a
 * selected run of inputs can later be saved and replayed as a macro".
 *
 * **All three had one cause: the log lived in `App.tsx`'s React state.** The
 * entries were structured perfectly well — the raw text a drafter typed, in
 * order, tagged `input` — and no command could see any of it, nothing could
 * persist it, and there was nothing for a macro to be cut from. **The record was
 * faithful and unreachable**, which is the shape this project has now found in
 * paper space, the Layers panel, `MVIEW On` and the ribbon default.
 *
 * ⚠ **A store rather than a second copy fed from the view.** Mirroring the log
 * into somewhere commands could read would be two records of one thing, and this
 * session has spent its length on what happens when two places hold one fact.
 * The view subscribes to this; it is not the owner any more.
 */
export type LogKind = "prompt" | "input" | "error" | "info";

export interface LogLine {
  kind: LogKind;
  text: string;
}

/**
 * §10.4's cap. "The log is capped (e.g. 1,000 lines) and must never degrade
 * canvas performance, even when echoing the properties of 500 selected objects."
 */
const CAP = 1000;

let lines: LogLine[] = [];
const listeners = new Set<() => void>();

/**
 * §10.4's input buffer from PREVIOUS sessions, restored on reopen.
 *
 * ⚠⚠ **Kept apart from `lines`, and that is the point rather than a shortcut.**
 * §10.4 calls the log and the input buffer "two distinct streams", and only the
 * second survives a restart usefully: pushing last session's inputs into the
 * visible transcript would put commands on screen that nothing in THIS session
 * ran, with none of the prompts or answers that made sense of them. What crosses
 * a restart is what Up/Down cycles and what a MACRO is cut from.
 */
let restored: string[] = [];

/**
 * Seed the buffer from settings, at startup. Replaces rather than appends, so a
 * second call — a remount, which StrictMode does on purpose — cannot double it.
 */
export function seedInputs(previous: readonly string[]): void {
  restored = [...previous];
}

/** How many inputs cross a restart. Enough to be useful, small in a settings file. */
export const HISTORY_KEPT = 200;

/** The log, newest last. A stable reference between changes, for the view. */
export const logLines = (): readonly LogLine[] => lines;

export function subscribeLog(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Append one line, capped. */
export function appendLog(line: LogLine): void {
  lines = [...lines, line].slice(-CAP);
  for (const fn of listeners) fn();
}

/** Append several as ONE change, so the view renders once rather than per line. */
export function appendLogLines(next: readonly LogLine[]): void {
  if (!next.length) return;
  lines = [...lines, ...next].slice(-CAP);
  for (const fn of listeners) fn();
}

export function resetLog(seed: readonly LogLine[] = []): void {
  lines = [...seed].slice(-CAP);
  // ⚠ The RESTORED buffer is cleared too. `resetLog` means "start over", and a
  // test that reset the log and then read `typedInputs()` would otherwise see a
  // previous case's seed — which is a shared-state leak between tests, and the
  // kind that makes one fail only when run after another.
  restored = [];
  for (const fn of listeners) fn();
}

/**
 * Previous-session inputs restored on reopen (oldest first), kept separate from
 * the visible transcript `lines` so Up/Down can cycle into prior sessions.
 */
export const restoredInputs = (): readonly string[] => restored;

/**
 * Exactly what the drafter TYPED, oldest first — §10.4's "input buffer".
 *
 * The stream a macro is cut from and the stream Up/Down cycles, which are the
 * same stream: §10.4 lists them as two, and the distinction is what each is FOR
 * rather than where either comes from. Deriving both from one log is what stops
 * a replayed macro differing from what the arrow keys would have offered.
 */
export const typedInputs = (): string[] => [
  ...restored,
  ...lines.filter((l) => l.kind === "input").map((l) => l.text),
];

/** What to persist: the tail of the whole buffer, oldest first. */
export const historyToPersist = (): string[] => typedInputs().slice(-HISTORY_KEPT);
