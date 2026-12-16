import { t } from "../../i18n/t";
import type { Point } from "../geometry/vec";
import type { TextHAlign, TextVAlign } from "./entity";
import type { CellTier, CellTierStyle, TableStyle } from "./tableStyle";

/**
 * The TABLE entity (spec.md §8.12).
 *
 * "A grid of cells holding text: a door schedule, a drawing index, a revision
 * block."
 *
 * ⚠ **A CELL IS A TEXT**, which is §8.12's founding decision and the reason this
 * module is small. The entity stores STRINGS and produces §8.2's text entities
 * for every consumer that draws, plots, picks or exports it (`tableGeometry.ts`,
 * the ONE walk) — so the style, height, alignment, word wrap, background mask,
 * annotative scaling, in-place editing, plotting and the DXF representation are
 * all already written. This is the sixth time the question "which existing entity
 * is this a KIND of" has paid here (§7.5, §7.7, §8.11, §16.6's leader-shaped snap
 * reuse, §7.4, and now this).
 *
 * It carries no runtime import from `entity.ts`, so the union can name its fields
 * without closing a cycle — the shape `arrayEntity.ts` already has.
 */

/** How far a merged cell reaches, counting itself (spec.md §8.12). */
export interface CellSpan {
  /** Columns covered, including the anchor's own. Always ≥ 1. */
  cols: number;
  /** Rows covered, including the anchor's own. Always ≥ 1. */
  rows: number;
}

/** What a cell overrides of its tier's appearance. Every field optional. */
export interface CellOverride {
  textStyleId?: string;
  height?: number;
  hAlign?: TextHAlign;
  vAlign?: TextVAlign;
}

export interface TableEntityFields {
  readonly type: "table";
  /**
   * The TOP-LEFT corner, because §8.12 says rows run down from the insertion
   * point. Every other entity's `at` is its own natural anchor; a table's is the
   * corner a drafter puts against a title block.
   */
  at: Point;
  rotation: number;
  styleId: string;
  /** One per column. Its LENGTH is the column count — there is no second field. */
  colWidths: number[];
  /**
   * One per row, AUTHORED. Its length is the row count.
   *
   * §8.12: "a stored row height is a MINIMUM". What is drawn is
   * `drawnHeights ?? rowHeights`, and the difference is a cache — see below.
   */
  rowHeights: number[];
  /**
   * The text, by row then column. Always exactly `rowHeights.length` rows of
   * exactly `colWidths.length` strings — `tableInvariant` is the gate, and every
   * row and column operation maintains it.
   */
  cells: string[][];
  hasTitle: boolean;
  hasHeader: boolean;
  /**
   * Per-cell overrides, keyed by §8.12's CELL NAME (`"B3"`).
   *
   * Keyed by the name rather than by an index pair so that the file, the
   * `TABLEDIT` prompt, the Properties panel and any message about a cell all
   * speak the one language a drafter already reads. Sparse: a table that
   * overrides nothing carries no field at all.
   */
  overrides?: Record<string, CellOverride>;
  /**
   * MERGED CELLS (spec.md §8.12), keyed by the ANCHOR's cell name.
   *
   * ⚠ **The span lives on the anchor — the top-left cell — and nowhere else.** A
   * cell is covered if some anchor's span reaches it, which is a question asked
   * of this map rather than a flag on the covered cell. Two facts in two places
   * is how a covered cell comes to think it is free while the anchor still draws
   * over it.
   *
   * Sparse, like `overrides`: a table with no merges carries no field. A 1×1
   * entry is never stored — that is not a merge, and keeping one would be a
   * second way to say "not merged".
   */
  merges?: Record<string, CellSpan>;
  /** Optional external schedule link (CSV import or Sequence sheet sync) for `TABLEUPDATE`. */
  dataLink?: {
    kind: "csv" | "sequence";
    source: string;
    sheetId?: string;
    updatedAt?: string;
  };
  /**
   * The heights actually DRAWN, cached — `undefined` when no cell needs more
   * than its authored height, which is the ordinary case.
   *
   * ⚠ **This is a cache on the array's contract, and for the array's stated
   * reason**: "re-derived whenever anything it depends on changes, never the
   * source of truth. It exists because the headless entity module has no drawing
   * to ask." A row's drawn height depends on its cells' WRAPPED text, which
   * depends on the table STYLE, which lives in a table only `Drawing` can see —
   * so `entityBounds` and `hitTest`, which are handed nothing but the entity,
   * could not agree with the renderer without it. `Drawing.derive` fills it, and
   * a table style edit re-fills every table's, which is what makes §8.12's
   * "editing the style updates every table using it" true of the GEOMETRY and
   * not only of the ink.
   */
  drawnHeights?: number[];
  /**
   * How a row's text is measured for §8.12's minimum-height rule.
   *
   * - **`"glyphs"`** — wrapped by the paper's own layout in the cell's own text
   *   style, so a row holds exactly the lines its text draws (`textExtent.ts`).
   * - **absent** — the 0.62 em ESTIMATE every table was sized by before
   *   2026-10-07 (`estimatedTextBox`).
   *
   * ⚠⚠ **Absent is how an EXISTING table keeps its rows** (decided 2026-10-07):
   * the estimate and the glyphs disagree about how many lines a cell wraps to,
   * so measuring a saved table the new way on open would re-flow its rows — a
   * schedule whose grid moved because somebody opened the file. A NEW table
   * (`makeTable`) is born `"glyphs"`, and a table the drafter EDITS becomes one
   * (`REMEASURE`, spread by every edit), at which point its rows are measured
   * truly and stay so. Undo restores the entity from before the edit, field and
   * all, so it restores the old rows too.
   */
  rowFit?: "glyphs";
}

/**
 * What every EDIT of a table spreads onto it: drop the height cache, and
 * measure its rows by their glyphs from now on (see `rowFit`).
 *
 * ⚠ An edit is a change to what the table HOLDS or how it is shaped — cells,
 * rows and columns, merges, overrides, widths and heights, its tiers. Moving,
 * rotating, scaling and a table-style edit are not, and keep the table's
 * measure: none of them is the drafter working on that table's rows.
 */
export const REMEASURE = { drawnHeights: undefined, rowFit: "glyphs" } as const;

/**
 * Local (x, y-DOWN) to world, through the rotation and the insertion point.
 *
 * ⚠ **This and its inverse live HERE rather than beside the walk, and that is a
 * module-graph decision rather than a filing one.** `entity.ts` names this type
 * and needs a table's corners for `entityBounds`; if the arithmetic sat in
 * `tableGeometry.ts` — which imports `entity.ts` for `makeText` — the two would
 * import each other at runtime. Everything in this module is pure arithmetic on
 * the fields above and imports nothing from the entity union, so the union may
 * call it freely. The walk that produces TEXT is the only half that needs the
 * union, and it is the only half that lives elsewhere.
 */
export function tableToWorld(
  e: Pick<TableEntityFields, "at" | "rotation">,
  x: number,
  y: number,
): Point {
  const cos = Math.cos(e.rotation);
  const sin = Math.sin(e.rotation);
  // y is measured DOWN, so it enters the rotation negated — the ONE place that
  // conversion is made, which is why everything else here can think in rows.
  return { x: e.at.x + (x * cos + y * sin), y: e.at.y + (x * sin - y * cos) };
}

/** A world point in the table's local frame, y measured down. */
export function worldToTable(
  e: Pick<TableEntityFields, "at" | "rotation">,
  p: Point,
): { x: number; y: number } {
  const cos = Math.cos(e.rotation);
  const sin = Math.sin(e.rotation);
  const dx = p.x - e.at.x;
  const dy = p.y - e.at.y;
  return { x: dx * cos + dy * sin, y: dx * sin - dy * cos };
}

/** Cumulative edges: `[0, w0, w0+w1, …]`. The last entry is the total. */
export const cumulativeEdges = (sizes: readonly number[]): number[] => {
  const out = [0];
  for (const s of sizes) out.push(out[out.length - 1] + s);
  return out;
};

/** The table's overall width and drawn height, in drawing units. */
export function tableExtent(e: TableEntityFields): { width: number; height: number } {
  return {
    width: e.colWidths.reduce((a, b) => a + b, 0),
    height: drawnHeightsOf(e).reduce((a, b) => a + b, 0),
  };
}

/**
 * The world points a table's grips sit at (spec.md §6.11, §8.12).
 *
 * The anchor, then one per column boundary along the top edge except the
 * anchor's own, then one per row boundary down the left edge on the same rule.
 *
 * ⛔⛔ **IT WAS INTERNAL BOUNDARIES ONLY, SO THE LAST ROW AND COLUMN COULD NOT BE
 * RESIZED AT ALL.** Reported in use. `slice(1, -1)` dropped two edges for two
 * different reasons and only one of them was right: **`xs[0]` is x=0, which IS
 * the anchor and is already grip 0**, so dropping that must stay. `xs[last]` is
 * the table's right edge, and dropping it removed the only handle that could
 * size the last column.
 *
 * ⚠ An outer grip needs no new role and no new behaviour: `columnEdge` ALREADY
 * changes the table's extent — *"the edge goes where it is dropped and every
 * column beyond it is carried along, which is what §8.12 means by 'the table's
 * overall width changes with it'"* — and with nothing beyond the last edge there
 * is nothing to carry.
 *
 * Lives here rather than in either
 * caller because there ARE two callers — `entity.ts`'s `gripPoints` and
 * `gripEdit.ts`'s local copy — and the two must stay index-aligned with each
 * other and with `gripRoles`. One function is how that is guaranteed rather than
 * hoped for.
 */
export function tableGripPoints(e: TableEntityFields): Point[] {
  const xs = cumulativeEdges(e.colWidths);
  const ys = cumulativeEdges(drawnHeightsOf(e));
  return [
    { ...e.at },
    ...xs.slice(1).map((x) => tableToWorld(e, x, 0)),
    ...ys.slice(1).map((y) => tableToWorld(e, 0, y)),
  ];
}

/** The four corners of the outline, in world coordinates. */
export function tableCorners(e: TableEntityFields): Point[] {
  const { width, height } = tableExtent(e);
  return [
    tableToWorld(e, 0, 0),
    tableToWorld(e, width, 0),
    tableToWorld(e, width, height),
    tableToWorld(e, 0, height),
  ];
}

/**
 * Which cell contains a LOCAL point, or null.
 *
 * Local rather than world because both callers — the double-click that opens a
 * cell and the pick that reports one — have already had to get into the table's
 * frame to know they hit the table at all.
 */
export function cellAtLocal(
  e: TableEntityFields,
  x: number,
  y: number,
): { row: number; col: number } | null {
  const heights = drawnHeightsOf(e);
  const xs = cumulativeEdges(e.colWidths);
  const ys = cumulativeEdges(heights);
  // ⚠ **A FAST PATH, and NOT load-bearing** — deleting it changes no answer, and
  // a mutation proving that is how it is known. The search below returns -1 for
  // anything outside the edges (and for NaN, whose comparisons are all false), so
  // an out-of-range point already yields null. It stays because two loops over
  // every column and row is a waste for the common miss, not because it decides
  // anything. Sixth equivalent mutant found here; the rule is to check that a
  // mutation really is one before believing the survivor.
  if (x < 0 || y < 0 || x > xs[xs.length - 1] || y > ys[ys.length - 1]) return null;
  const find = (edges: number[], v: number, n: number): number => {
    for (let i = 0; i < n; i++) if (v >= edges[i] && v <= edges[i + 1]) return i;
    return -1;
  };
  const col = find(xs, x, e.colWidths.length);
  const row = find(ys, y, heights.length);
  if (col < 0 || row < 0) return null;
  // ⚠ The ANCHOR, not the position: §8.12 says a click anywhere in a merged cell
  // finds the cell it is part of. Returning the raw position would let a drafter
  // type into a covered cell whose text nothing draws.
  return anchorOf(e, row, col);
}

/** The heights to draw, pick and bound with — the cache, or the authored ones. */
export const drawnHeightsOf = (e: {
  rowHeights: readonly number[];
  drawnHeights?: readonly number[];
}): readonly number[] =>
  e.drawnHeights && e.drawnHeights.length === e.rowHeights.length
    ? e.drawnHeights
    : e.rowHeights;

export const rowCount = (e: { rowHeights: readonly number[] }): number => e.rowHeights.length;
export const columnCount = (e: { colWidths: readonly number[] }): number => e.colWidths.length;

/**
 * Is this table well-formed? `cells` is a true rectangle of the declared size.
 *
 * Exported because it is a GATE rather than a debug aid: every row and column
 * operation has to maintain it, and a ragged `cells` is the one corruption that
 * would show up as an exception inside the renderer rather than as a wrong
 * drawing.
 */
export const tableInvariant = (e: TableEntityFields): boolean =>
  e.cells.length === e.rowHeights.length &&
  e.cells.every((row) => row.length === e.colWidths.length);

/**
 * A column's name: `A`, `B`, … `Z`, `AA` (spec.md §8.12).
 *
 * The spreadsheet's bijective base-26, which has no zero digit — so the letter
 * after `Z` is `AA` and not `BA`. Written out rather than reached for from a
 * library because the off-by-one in that conversion is the whole of it.
 */
export function columnName(col: number): string {
  let n = col;
  let out = "";
  while (n >= 0) {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

/** A cell's name — column letter, row number counting from 1 (spec.md §8.12). */
export const cellName = (row: number, col: number): string => `${columnName(col)}${row + 1}`;

/**
 * Read a cell name back, or null.
 *
 * ⚠ **Case-insensitive**, because a command line a drafter types into is not a
 * spreadsheet's formula bar and `b3` means what it looks like.
 */
export function parseCellName(raw: string): { row: number; col: number } | null {
  const m = /^([A-Za-z]+)(\d+)$/.exec(raw.trim());
  if (!m) return null;
  let col = 0;
  for (const ch of m[1].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
  const row = Number(m[2]);
  if (!Number.isInteger(row) || row < 1) return null;
  return { row: row - 1, col: col - 1 };
}

/** Which tier a row is in (spec.md §8.12): title, then header, then data. */
export function tierOf(e: Pick<TableEntityFields, "hasTitle" | "hasHeader">, row: number): CellTier {
  if (e.hasTitle && row === 0) return "title";
  if (e.hasHeader && row === (e.hasTitle ? 1 : 0)) return "header";
  return "data";
}

/** Where each of a cell's resolved fields came from (spec.md §8.12). */
export type CellSource = "cell" | "style";

export interface ResolvedCell extends CellTierStyle {
  tier: CellTier;
  /**
   * Which fields the CELL answered rather than the style.
   *
   * ⚠ **§8.12 requires the Properties surface to say which one WON**: "a height
   * shown as a bare number when it came from the tier reads as the cell's own, so
   * the next drafter changes the style and cannot see why one cell did not
   * follow." A resolver that returned only values could not be used honestly by
   * that panel, so it returns the provenance with them.
   */
  from: Record<keyof CellOverride, CellSource>;
}

/**
 * A cell's effective appearance: the cell's own beats its tier's (spec.md
 * §8.12).
 *
 * That order is §7.1's ByLayer order — the specific beats the general — rather
 * than a new rule, which is why it needs no argument of its own.
 */
export function resolveCell(
  e: Pick<TableEntityFields, "hasTitle" | "hasHeader" | "overrides">,
  style: TableStyle,
  row: number,
  col: number,
): ResolvedCell {
  const tier = tierOf(e, row);
  const base = style[tier];
  const o = e.overrides?.[cellName(row, col)];
  const src = (k: keyof CellOverride): CellSource => (o?.[k] !== undefined ? "cell" : "style");
  return {
    ...base,
    textStyleId: o?.textStyleId ?? base.textStyleId,
    height: o?.height ?? base.height,
    hAlign: o?.hAlign ?? base.hAlign,
    vAlign: o?.vAlign ?? base.vAlign,
    tier,
    from: {
      textStyleId: src("textStyleId"),
      height: src("height"),
      hAlign: src("hAlign"),
      vAlign: src("vAlign"),
    },
  };
}

/**
 * Set (or clear) one field of one cell's override, sparsely.
 *
 * ⚠ **Clearing the last field removes the CELL's entry, and clearing the last
 * cell removes the MAP.** Without that, a drafter who set a height and set it
 * back would leave `{"B3":{}}` in the file forever — and §8.12's "a cell that
 * overrides nothing carries no field about overriding" would be false of exactly
 * the table that had been edited most.
 */
export function withCellOverride(
  e: TableEntityFields,
  row: number,
  col: number,
  patch: CellOverride,
): TableEntityFields {
  const key = cellName(row, col);
  const merged: CellOverride = { ...e.overrides?.[key], ...patch };
  for (const k of Object.keys(merged) as (keyof CellOverride)[]) {
    if (merged[k] === undefined) delete merged[k];
  }
  const next = { ...e.overrides };
  if (Object.keys(merged).length) next[key] = merged;
  else delete next[key];
  const { overrides: _drop, ...rest } = e;
  // An override can change a cell's text height or style, so it is an EDIT.
  const edited = { ...rest, ...REMEASURE } as TableEntityFields;
  return Object.keys(next).length ? { ...edited, overrides: next } : edited;
}

/**
 * The overrides after a row or column is inserted or deleted at `index`.
 *
 * ⚠ **The keys are POSITIONS, so a structural edit has to move them.** Inserting
 * a row above a cell that overrides its height leaves that override on whatever
 * row moved into its place — the override would appear to jump to a different
 * cell, which is the sort of defect that looks like a rendering bug. Deleting a
 * row drops the overrides ON it and shifts the rest.
 */
export function shiftOverrides(
  overrides: Record<string, CellOverride> | undefined,
  axis: "row" | "column",
  index: number,
  delta: 1 | -1,
): Record<string, CellOverride> | undefined {
  if (!overrides) return undefined;
  const out: Record<string, CellOverride> = {};
  for (const [key, value] of Object.entries(overrides)) {
    const cell = parseCellName(key);
    if (!cell) continue; // A key nothing can read is dropped rather than carried.
    const pos = axis === "row" ? cell.row : cell.col;
    if (delta === -1 && pos === index) continue; // Deleted with its row or column.
    const moved = pos >= index ? pos + delta : pos;
    const row = axis === "row" ? moved : cell.row;
    const col = axis === "column" ? moved : cell.col;
    out[cellName(row, col)] = value;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Which cell OWNS this position — itself, or the anchor of the merge covering it
 * (spec.md §8.12).
 *
 * ⚠ **Everything about merging goes through this one function**, and that is the
 * whole trick: the walk, the hit test, the grid-line breaks and the structural
 * edits all ask the same question and none of them carries its own idea of what
 * a merge is. A covered cell is one whose owner is not itself.
 *
 * Linear in the number of merges rather than the number of cells, and a table
 * with none pays a single `undefined` check.
 */
export function anchorOf(
  e: Pick<TableEntityFields, "merges">,
  row: number,
  col: number,
): { row: number; col: number } {
  if (!e.merges) return { row, col };
  for (const [key, span] of Object.entries(e.merges)) {
    const a = parseCellName(key);
    if (!a) continue;
    if (row >= a.row && row < a.row + span.rows && col >= a.col && col < a.col + span.cols) {
      return a;
    }
  }
  return { row, col };
}

/** The span a cell has as an ANCHOR, or null — never the span covering it. */
export const spanAt = (
  e: Pick<TableEntityFields, "merges">,
  row: number,
  col: number,
): CellSpan | null => e.merges?.[cellName(row, col)] ?? null;

/** Is this cell covered by SOMEONE ELSE's merge? */
export function isCovered(
  e: Pick<TableEntityFields, "merges">,
  row: number,
  col: number,
): boolean {
  const a = anchorOf(e, row, col);
  return a.row !== row || a.col !== col;
}

/** Do these two positions belong to one and the same merged cell? */
export function sameCell(
  e: Pick<TableEntityFields, "merges">,
  a: { row: number; col: number },
  b: { row: number; col: number },
): boolean {
  const x = anchorOf(e, a.row, a.col);
  const y = anchorOf(e, b.row, b.col);
  return x.row === y.row && x.col === y.col;
}

/**
 * Why this rectangle cannot be merged, or null (spec.md §8.12).
 *
 * ⚠ **Overlap is REFUSED rather than resolved.** Merging over a merge has two
 * defensible answers — absorb it, or refuse — and a drafter who meant either can
 * say so in two steps, while a tool that guessed would have to be undone.
 */
export function mergeRefusal(
  e: TableEntityFields,
  from: { row: number; col: number },
  to: { row: number; col: number },
): string | null {
  const top = Math.min(from.row, to.row);
  const left = Math.min(from.col, to.col);
  const bottom = Math.max(from.row, to.row);
  const right = Math.max(from.col, to.col);
  if (top < 0 || left < 0 || bottom >= rowCount(e) || right >= columnCount(e)) {
    return t("table.refuse.outside", { last: cellName(rowCount(e) - 1, columnCount(e) - 1) });
  }
  if (top === bottom && left === right) {
    return t("table.refuse.singleCell");
  }
  for (let r = top; r <= bottom; r++) {
    for (let c = left; c <= right; c++) {
      if (isCovered(e, r, c) || spanAt(e, r, c)) {
        return t("table.refuse.alreadyMerged", { cell: cellName(r, c) });
      }
    }
  }
  return null;
}

/** The merged rectangle, after `mergeRefusal` has said it is allowed. */
export function withMerge(
  e: TableEntityFields,
  from: { row: number; col: number },
  to: { row: number; col: number },
): TableEntityFields {
  const top = Math.min(from.row, to.row);
  const left = Math.min(from.col, to.col);
  const span: CellSpan = {
    rows: Math.abs(to.row - from.row) + 1,
    cols: Math.abs(to.col - from.col) + 1,
  };
  return {
    ...e,
    merges: { ...e.merges, [cellName(top, left)]: span },
    // The span may need more room than the rows it covers currently give it.
    ...REMEASURE,
  };
}

/**
 * Undo the merge this cell is part of, whether it is the anchor or covered.
 *
 * Returns null when the cell is not merged at all, so the caller can say so
 * rather than reporting a change that did not happen.
 */
export function withUnmerge(
  e: TableEntityFields,
  row: number,
  col: number,
): TableEntityFields | null {
  const a = anchorOf(e, row, col);
  const key = cellName(a.row, a.col);
  if (!e.merges?.[key]) return null;
  const next = { ...e.merges };
  delete next[key];
  const { merges: _drop, ...rest } = e;
  return {
    ...(Object.keys(next).length ? { ...rest, merges: next } : (rest as TableEntityFields)),
    ...REMEASURE,
  };
}

/**
 * The merges after a row or column is inserted or deleted at `index`
 * (spec.md §8.12).
 *
 * Three cases, and the middle one is the reason this is not `shiftOverrides`
 * with a different key: a span that STRADDLES the edit changes SIZE rather than
 * position. Inserting a row through a merged cell grows it — the drafter added a
 * row to a region that is one cell, and leaving the span alone would push a row
 * out from under it. Deleting one shrinks it.
 *
 * ⚠ **A span reduced to a single cell stops being a merge**, because a 1×1 entry
 * is a second way to say "not merged" and every reader would have to know both.
 */
export function shiftMerges(
  merges: Record<string, CellSpan> | undefined,
  axis: "row" | "column",
  index: number,
  delta: 1 | -1,
): Record<string, CellSpan> | undefined {
  if (!merges) return undefined;
  const out: Record<string, CellSpan> = {};
  for (const [key, span] of Object.entries(merges)) {
    const a = parseCellName(key);
    if (!a) continue;
    const pos = axis === "row" ? a.row : a.col;
    const extent = axis === "row" ? span.rows : span.cols;
    // Deleting the line the ANCHOR sits on takes the merge with it (§8.12).
    if (delta === -1 && pos === index) continue;
    const straddles = delta === 1 ? index > pos && index < pos + extent : index > pos && index < pos + extent;
    const moved = pos >= index ? pos + delta : pos;
    const size = straddles ? extent + delta : extent;
    if (size < 1) continue;
    const next: CellSpan =
      axis === "row" ? { cols: span.cols, rows: size } : { cols: size, rows: span.rows };
    // A 1×1 span is not a merge.
    if (next.rows === 1 && next.cols === 1) continue;
    const row = axis === "row" ? moved : a.row;
    const col = axis === "column" ? moved : a.col;
    out[cellName(row, col)] = next;
  }
  return Object.keys(out).length ? out : undefined;
}
