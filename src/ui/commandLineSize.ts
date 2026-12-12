import type { CommandLineDock } from "../state/settingsStore";

/**
 * How big §10's two lists may be, and which way the command line grows.
 *
 * ⚠⚠ **Extracted from `CommandLine.tsx` because it closed an import CYCLE.**
 * The component imports `registry`; the registry pulls in every command module,
 * one of which is `settings/commandLineCommands.ts`; and that imported these
 * four constants back from the component. Cold loads happened to evaluate in an
 * order that worked. **Any reload did not** — Vite's HMR answered
 * `ReferenceError: Cannot access 'MIN_COMMAND_LINES' before initialization`,
 * failed to apply the update, and left the page running a STALE CommandLine
 * while looking perfectly healthy.
 *
 * ⚠ **The cost was measured, not imagined.** It is what made the browser
 * preview useless for testing the command line: every edit appeared to do
 * nothing, because the module carrying it was never swapped in. Two fixes were
 * verified against a component that did not have them.
 *
 * ⚠ **This module imports one TYPE and nothing else**, which is what keeps it
 * out of every cycle rather than out of the current one. A value import here
 * would put it back on the graph.
 */

/** What a drag or a command may set the log to. One line is still a log. */
export const MIN_COMMAND_LINES = 1;
export const MAX_COMMAND_LINES = 30;
export const MIN_SUGGESTION_ROWS = 1;
export const MAX_SUGGESTION_ROWS = 30;

/**
 * Which way the command line grows, and therefore which edge its resize strip
 * belongs on (spec.md §10.5).
 *
 * Exported and tested because it was WRONG and only driving found it: the strip
 * was always on the top edge, which for a top-docked command line is the one
 * edge that cannot move — it sits against the properties bar. Dragging it went
 * the wrong way too, because the sign is the same fact.
 */
export const growsUp = (dock: CommandLineDock): boolean => dock !== "top";

/**
 * The most of the WINDOW's height the command line's log and input may take
 * together (fix/066-small-five).
 *
 * ⚠⚠ **A height in LINES has no idea how tall the window is.** Sixteen lines —
 * the value in a real profile — take 343 px of a 771 px window with the status
 * bar, and the dock above is left 247 px: the Properties stack under Layers got
 * 124 px, about 90 px of content (measured in the real app, headless, at
 * 1436 × 771). At thirty lines the dock collapsed to dockview's 100 px floor.
 * A quarter of the window is the ceiling; the drafter's number is kept and
 * comes back whole on a taller window.
 */
export const COMMAND_AREA_SHARE = 0.25;

/**
 * How many of the drafter's `lines` the log SHOWS in a window `windowPx` tall,
 * at `linePx` per line: no more than `COMMAND_AREA_SHARE` of the window less
 * one line's worth for the input row, and never fewer than one line.
 *
 * ⚠ The stored setting is not touched; this is what is drawn, and what a drag
 * may reach. An unknown window (0, as before layout) caps nothing.
 */
export function shownCommandLines(lines: number, windowPx: number, linePx: number): number {
  if (!(windowPx > 0) || !(linePx > 0)) return lines;
  const cap = Math.floor((windowPx * COMMAND_AREA_SHARE) / linePx) - 1;
  return Math.max(MIN_COMMAND_LINES, Math.min(lines, cap));
}

export const clampLines = (n: number): number =>
  Math.max(MIN_COMMAND_LINES, Math.min(MAX_COMMAND_LINES, Math.round(n)));
export const clampRows = (n: number): number =>
  Math.max(MIN_SUGGESTION_ROWS, Math.min(MAX_SUGGESTION_ROWS, Math.round(n)));
