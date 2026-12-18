/**
 * A schedule ON A SHEET (spec.md §14.2's last bullet) — **Phase 5, slice 2.**
 *
 * > *"Schedules place on sheets (§12.1) and split across sheets when long."*
 *
 * ⚠⚠ **A SCHEDULE VIEWPORT IS A TABLE, NOT A CROPPED DRAWING**, and that is the whole of this
 * module's reason to exist. Every other view places as a Draft *viewport* — a window onto model
 * space at `1/scale` — because what it shows is geometry somewhere in the world. A schedule has
 * no model extent and no scale: its extent is a category (§14.1) and its rows are text. Pointing
 * a model-space window at it would draw the building, at 1:100, in the space where the door
 * schedule should be.
 *
 * ⚠⚠ **§12.1 vs §14.2, resolved deliberately rather than by accident.** §12.1 says *"a view is
 * on at most one sheet"*; §14.2 says a long schedule *splits across sheets*. They cannot both be
 * unqualified, and §14.2 is the more specific clause, so it wins **for schedules only** — the
 * refusal in `placeView` is untouched for every other view type. ⚠ The reason §12.1 gives for its
 * rule is that a twice-placed view would need two scales and two annotation sets (§13.1); a table
 * has neither, so the *reason* behind the rule does not reach a schedule even though its words do.
 *
 * ⚠⚠ **NOTHING HERE IS STORED, and that is the same rule as everywhere else in `views/`.** A page
 * boundary is computed from the paper and the rows every time the sheet is drawn — there is no
 * "starts at row 47" on a viewport. A stored start row is a copy of a computable answer, and it is
 * wrong the moment a door is added: exactly the mistake `Sheet.revision` made in Phase 3 and had
 * deleted. So a schedule that grows re-flows across its sheets, and one that shrinks leaves a
 * continuation with nothing on it — visibly, on the paper, rather than silently.
 *
 * ⚠ **What is not built, said out loud:** a group heading is not repeated when its rows continue
 * onto the next sheet (conventional BIM repeats it), and nothing checks whether a continuation sheet's other
 * viewports overlap the table — sheet layout is crude here by design (see `composeSheetLayout`).
 */

import type { ParameterValue } from "../element/parameter";
import type { ScheduleDefinition, ScheduleResult, ScheduleRow } from "./schedule";
import { SHEET_SIZES, titleblockStripHeight, type Titleblock } from "./sheet";
import type { View } from "./view";

/**
 * Paper millimetres, all of them — §13.1's rule applied to a table.
 *
 * ⚠ **A row is a paper height, never a model one.** A schedule is not drawn at a scale, so
 * there is no conversion here at all, and there must never be one: the day a row height went
 * through `paperToModel` a 1:50 schedule would have rows fifty times too tall.
 */
export const SCHEDULE_LINE_HEIGHT = 6;
export const SCHEDULE_TEXT_HEIGHT = 2.5;
export const SCHEDULE_TITLE_HEIGHT = 3.5;
/** The widest a column gets. Narrowed to fit when the fields would run off the paper. */
export const SCHEDULE_COLUMN_WIDTH = 40;
/** The clear border a table keeps from the sheet edge. */
export const SCHEDULE_MARGIN = 15;
/**
 * The title line and the column-heading line, which **every** page carries — including a
 * continuation, so a reader who only holds sheet 3 still knows what the columns are.
 *
 * ⚠ It is subtracted from every page's capacity rather than from the first, or the pages after
 * the first would each be two rows taller and the arithmetic would depend on which page it is.
 */
export const SCHEDULE_FIXED_LINES = 2;

/**
 * One printed line of a schedule.
 *
 * ⚠ **Flattening groups, rows and totals into ONE sequence is what makes splitting honest.**
 * §14.2's group headings and per-group totals occupy paper exactly as rows do, so paginating
 * over rows alone would overrun a sheet by one line per group — a defect that grows with the
 * model and would first appear on somebody's issued set.
 */
export type ScheduleLine =
  | { readonly kind: "heading"; readonly text: string }
  | { readonly kind: "row"; readonly cells: readonly string[]; readonly row: ScheduleRow }
  | { readonly kind: "total"; readonly label: string; readonly labelKey?: string; readonly cells: readonly string[] };

/**
 * A cell as it prints.
 *
 * ⚠ **§1.9's project display precision is NOT built**, so this is the local rule until it is:
 * an integer prints as one, anything else to two decimals with trailing zeros trimmed. Written
 * down rather than left implicit, because a schedule is the surface where a rounding rule is
 * most visible and §1.9 is where it will eventually live.
 */
export function formatCell(value: ParameterValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    if (Number.isInteger(value)) return String(value);
    return String(Number(value.toFixed(2)));
  }
  return value;
}

/** The heading a column prints — §14.2's `heading`, or the field key when none was given. */
export function columnHeading(definition: ScheduleDefinition, index: number): string {
  const field = definition.fields[index];
  return field.heading ?? field.key;
}

/**
 * Flatten a resolved schedule into printed lines (§14.2).
 *
 * ⚠ **A group's totals print only when the schedule is GROUPED.** An ungrouped schedule resolves
 * to a single group whose totals are the overall totals, so printing both would put the same
 * numbers on two consecutive lines — and a reader would reasonably take the second for something
 * else.
 */
export function scheduleLines(
  definition: ScheduleDefinition,
  result: ScheduleResult,
): ScheduleLine[] {
  const keys = definition.fields.map((f) => f.key);
  const totalCells = (totals: Record<string, number>): string[] =>
    keys.map((k) => (totals[k] === undefined ? "" : formatCell(totals[k])));

  const lines: ScheduleLine[] = [];
  for (const group of result.groups) {
    if (group.heading !== null) lines.push({ kind: "heading", text: group.heading });
    for (const row of group.rows) {
      lines.push({ kind: "row", row, cells: keys.map((k) => formatCell(row.cells[k])) });
    }
    if (group.heading !== null && Object.keys(group.totals).length) {
      lines.push({ kind: "total", label: `Total — ${group.heading}`, cells: totalCells(group.totals) });
    }
  }
  if (Object.keys(result.totals).length) {
    lines.push({ kind: "total", label: "Total", labelKey: "bim.schedule.total", cells: totalCells(result.totals) });
  }
  return lines;
}

/** The rectangle a table gets on a sheet, in paper mm from the sheet's bottom-left. */
export interface ScheduleArea {
  readonly left: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Where a table may go on a sheet, and therefore how much of it fits.
 *
 * ⚠ **Derived from the paper, never stored** — the user's call, and it is the one that stays
 * true. The titleblock's own field strip is subtracted by *reading the titleblock*, so adding a
 * field to it takes a line off the schedule rather than printing the table through it.
 *
 * ⚠ **It takes the TITLEBLOCK and not the sheet, because that is where a Build sheet's paper size
 * lives** (§12.2 — a titleblock is a type, and the size is on it). A sheet with none falls back to
 * A1, which is the same fallback `composeSheetLayout` already plots at, and it must stay the same
 * one: two different defaults would make the capacity disagree with the paper it was computed for.
 */
export function scheduleArea(titleblock: Titleblock | undefined): ScheduleArea {
  const size = SHEET_SIZES[titleblock?.size ?? "A1"];
  const bottom = SCHEDULE_MARGIN + titleblockStripHeight(titleblock);
  return {
    left: SCHEDULE_MARGIN,
    bottom,
    width: Math.max(0, size.width - SCHEDULE_MARGIN * 2),
    height: Math.max(0, size.height - SCHEDULE_MARGIN - bottom),
  };
}

/** How many BODY lines a sheet holds — the title and column heading are already taken off. */
export function scheduleCapacity(area: ScheduleArea): number {
  return Math.max(0, Math.floor(area.height / SCHEDULE_LINE_HEIGHT) - SCHEDULE_FIXED_LINES);
}

/** A column's width on a sheet, narrowed from `SCHEDULE_COLUMN_WIDTH` only when it must be. */
export function columnWidth(area: ScheduleArea, fieldCount: number): number {
  if (fieldCount <= 0) return 0;
  return Math.min(SCHEDULE_COLUMN_WIDTH, area.width / fieldCount);
}

/** One sheet's worth of a split schedule. */
export interface SchedulePage {
  /** The index, in the whole schedule, of this page's first line. */
  readonly from: number;
  readonly lines: readonly ScheduleLine[];
}

/**
 * Split a schedule across a run of sheets (§14.2).
 *
 * `capacities` is the run **in §12.3's sheet-number order**, one entry per sheet — so a run that
 * mixes paper sizes splits at the right place on each, rather than assuming every sheet holds
 * what the first one did.
 *
 * ⚠ **The first page is always emitted, even with no lines.** An empty schedule still prints its
 * title and its column headings; a sheet showing nothing at all would read as a broken viewport
 * rather than as a schedule with nothing in it yet.
 *
 * ⚠ **`overflow` is what did not fit anywhere**, and every caller reports it. Silently dropping
 * the tail is invariant 10's exact failure, and a schedule is the document where a missing tail
 * is least visible — the last page looks like a last page.
 */
export function paginate(
  lines: readonly ScheduleLine[],
  capacities: readonly number[],
): { pages: SchedulePage[]; overflow: number } {
  const pages: SchedulePage[] = [];
  let at = 0;
  for (const capacity of capacities) {
    if (at >= lines.length && pages.length) break;
    const take = Math.max(0, Math.floor(capacity));
    pages.push({ from: at, lines: lines.slice(at, at + take) });
    at += take;
  }
  return { pages, overflow: Math.max(0, lines.length - at) };
}

/**
 * §12.1's view title, for a table.
 *
 * ⚠ **No scale on it, and its absence is the point.** §12.1 asks a title for *"the view name, its
 * number on the sheet, and its scale"* — a schedule has no scale, and printing `1 : 100` under a
 * door schedule would be a number that means nothing being read as one that means something.
 * ⚠ The continuation marker names **which** sheet of how many, so a reader holding one sheet of a
 * split schedule knows both that it is a fragment and how much is missing.
 */
export function scheduleTitle(
  view: View,
  indexOnSheet: number,
  page: number,
  pages: number,
): string {
  const base = `${indexOnSheet} — ${view.name}`;
  return pages > 1 ? `${base}   (sheet ${page} of ${pages})` : base;
}
