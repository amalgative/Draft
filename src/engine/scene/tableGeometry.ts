import type { Point } from "../geometry/vec";
import {
  makeLine,
  makeText,
  estimatedTextBox,
  textLocalBox,
  type Entity,
  type LineEntity,
  type TableEntity,
  type TextEntity,
} from "./entity";
import {
  cellName,
  columnCount,
  parseCellName,
  cumulativeEdges,
  isCovered,
  resolveCell,
  rowCount,
  sameCell,
  spanAt,
  tableToWorld,
  type TableEntityFields,
} from "./tableEntity";
import type { TableStyle } from "./tableStyle";
import { evaluateTableCell } from "./tableFormulas";
import type { TextStyle } from "./textStyle";

/**
 * The TEXT style a cell is set in, by id — what a `rowFit: "glyphs"` table
 * measures its rows with. Absent, the shipped Standard style is assumed;
 * every caller that can see the drawing passes its table, so the screen, the
 * paper, the export and the bounds measure one row the same way.
 */
export type TextStyleLookup = (id: string) => TextStyle;

/**
 * The ONE WALK for §8.12's table: what a table IS, as things that already exist.
 *
 * ⚠ **Everything that draws, plots, picks, exports or measures a table goes
 * through here.** `flattenBlockRef` is the one walk for a block reference and
 * `worldPathsOf` for 3D, and both earn their keep the same way: "what the pane
 * cannot draw it cannot pick" becomes a TEST rather than a list of cases. A
 * second traversal is what let EXPLODE silently revert an exploded attribute
 * (§7.4), and this module exists so a table can never acquire one.
 *
 * The arithmetic is done in LOCAL table coordinates — origin at the insertion
 * point, +x across, +y DOWN the rows — and rotated into the world once, through
 * `tableToWorld`. Every clause of §8.12 that mentions a position is a statement
 * about that frame, so computing there keeps the tests about the RULE rather
 * than about trigonometry.
 */

/**
 * Give a produced part the TABLE's appearance.
 *
 * ⚠ **This is what makes §8.12's "the grid lines carry no appearance of their
 * own" true**, and it applies to the TEXT as well as to the lines: a table drawn
 * red is red throughout, because it is one entity. `makeText` and `makeLine`
 * both seed `DEFAULT_APPEARANCE` — ByLayer — so without this a table on a layer
 * whose colour had been overridden on the entity would draw its own grid in the
 * layer's colour and look like two objects.
 */
const inherit = <T extends Entity>(e: TableEntity, part: T): T => ({
  ...part,
  color: e.color,
  lineweight: e.lineweight,
  linetype: e.linetype,
  ...(e.normal ? { normal: e.normal } : {}),
  ...(e.elevation !== undefined ? { elevation: e.elevation } : {}),
  ...(e.plotStyle !== undefined ? { plotStyle: e.plotStyle } : {}),
});

/** A cell's rectangle in LOCAL coordinates, y measured DOWN from the top edge. */
export interface CellRect {
  row: number;
  col: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TableParts {
  /** The heights actually used — the cache when it is valid, else the authored. */
  rowHeights: readonly number[];
  /** Grid segments, in WORLD coordinates. */
  lines: [Point, Point][];
  /** One §8.2 text per non-empty cell, in WORLD coordinates. */
  texts: TextEntity[];
  /** Every cell's rectangle, in LOCAL coordinates. */
  rects: CellRect[];
  width: number;
  height: number;
}

/**
 * The wrap width a cell's text is given: the column less its two margins.
 *
 * Floored at the text's own height so a column narrower than its padding still
 * produces a positive width — `estimatedTextBox` divides by it, and a zero or
 * negative wrap width is the one input that makes an estimate meaningless
 * rather than merely wrong.
 */
const wrapFor = (colWidth: number, marginX: number, height: number): number =>
  Math.max(colWidth - 2 * marginX, height);

/**
 * How tall a row must be to hold its own text (spec.md §8.12's MINIMUM rule).
 *
 * ⚠⚠ **Measured two ways, by the table's own `rowFit`** (decided 2026-10-07):
 *
 * - `"glyphs"` — a new table, or one the drafter has edited: the cell's text is
 *   wrapped by the paper's own layout in its own text style (`textLocalBox`
 *   with the style), so the row holds exactly the lines the text DRAWS.
 * - absent — a table saved before then: `estimatedTextBox`, the 0.62 em
 *   estimate it was sized by, so opening it re-flows nothing. That estimate can
 *   be short — word breaks waste a line's end, and capitals are wider than
 *   0.62 em — so such a table's text CAN hang below its row; the table's extent
 *   includes the text for that reason (`Drawing.drawnBounds`).
 */
export function requiredRowHeight(
  e: TableEntityFields,
  style: TableStyle,
  row: number,
  textStyleFor?: TextStyleLookup,
): number {
  let tallest = 0;
  for (let col = 0; col < columnCount(e); col++) {
    // ⚠ A cell that SPANS rows is not this row's problem — its text is held by
    // the sum of the rows it covers, and `tableDrawnHeights` is where that sum
    // is checked. Counting it here would make every row of a tall merged cell
    // grow to hold the whole thing.
    if (isCovered(e, row, col)) continue;
    const span = spanAt(e, row, col);
    if (span && span.rows > 1) continue;
    const need = cellRequiredHeight(e, style, row, col, textStyleFor);
    tallest = Math.max(tallest, need);
  }
  return tallest;
}

/** How tall ONE cell needs its rectangle to be, merged or not. */
export function cellRequiredHeight(
  e: TableEntityFields,
  style: TableStyle,
  row: number,
  col: number,
  textStyleFor?: TextStyleLookup,
): number {
  const content = evaluateTableCell(e, row, col);
  if (!content) return 0;
  const cell = resolveCell(e, style, row, col);
  const span = spanAt(e, row, col);
  // Measured against the cell's OWN width, which for a merged cell is the whole
  // span — the same width the walk wraps its text to, so the two cannot disagree
  // about how many lines there are.
  const xs = cumulativeEdges(e.colWidths);
  const wide = span
    ? xs[Math.min(col + span.cols, xs.length - 1)] - xs[col]
    : e.colWidths[col];
  const probe = makeText("probe", { x: 0, y: 0 }, content, cell.height, "0", {
    wrapWidth: wrapFor(wide, cell.marginX, cell.height),
    hAlign: cell.hAlign,
    vAlign: cell.vAlign,
  });
  const box =
    e.rowFit === "glyphs"
      ? textLocalBox(probe, textStyleFor?.(cell.textStyleId))
      : estimatedTextBox(probe);
  return box.maxY - box.minY + 2 * cell.marginY;
}

/**
 * The heights to cache: the authored height, or what the text needs when that is
 * more (spec.md §8.12).
 *
 * Returns `undefined` when no row needs more than it was given, so an ordinary
 * table carries no cache field at all — the sparse rule `elevation`, `normal`
 * and §8.2's `background` already follow.
 */
export function tableDrawnHeights(
  e: TableEntityFields,
  style: TableStyle,
  textStyleFor?: TextStyleLookup,
): number[] | undefined {
  const out = e.rowHeights.map((h, row) => Math.max(h, requiredRowHeight(e, style, row, textStyleFor)));

  // ⚠ **A VERTICAL SPAN GROWS ITS LAST ROW** (spec.md §8.12). A merged cell's
  // text is held by the SUM of the rows it covers, so the requirement is checked
  // against that sum and any shortfall lands on the LAST row — the last rather
  // than the first because the anchor's row is usually the one a drafter sized
  // deliberately, and a title row set to a height should keep it.
  for (const [key, span] of Object.entries(e.merges ?? {})) {
    if (span.rows < 2) continue;
    const a = parseCellName(key);
    if (!a) continue;
    const last = Math.min(a.row + span.rows, out.length) - 1;
    if (last <= a.row) continue;
    const need = cellRequiredHeight(e, style, a.row, a.col, textStyleFor);
    let have = 0;
    for (let r = a.row; r <= last; r++) have += out[r];
    if (need > have) out[last] += need - have;
  }

  return out.some((h, i) => h !== e.rowHeights[i]) ? out : undefined;
}

/**
 * The grid, broken where a merge crosses it and re-joined where nothing does
 * (spec.md §8.12).
 *
 * ⚠ **This is the clause with the most code behind it.** Before merges the grid
 * was "one line per boundary, full width" — six lines for a 2×2. It cannot be
 * that any more, because §8.12 says no line crosses a merge, so it is built per
 * cell EDGE: a boundary segment is drawn unless the cells on BOTH sides of it
 * belong to one merged cell.
 *
 * ⚠ **And then the collinear runs are re-joined, which is not tidiness.**
 * Without it an ordinary unmerged table exports as one short LINE per cell edge
 * instead of one per boundary — the same picture and a worse file, and every
 * existing assertion about how many lines a table has would have quietly become
 * a different claim.
 */
function gridLines(
  e: TableEntity,
  xs: readonly number[],
  ys: readonly number[],
): [Point, Point][] {
  const rows = ys.length - 1;
  const cols = xs.length - 1;
  const out: [Point, Point][] = [];

  /** Emit one boundary's segments, merging consecutive kept spans into runs. */
  const emit = (
    keep: (i: number) => boolean,
    at: readonly number[],
    n: number,
    line: (from: number, to: number) => [Point, Point],
  ): void => {
    let start: number | null = null;
    for (let i = 0; i < n; i++) {
      if (keep(i)) {
        if (start === null) start = i;
      } else if (start !== null) {
        out.push(line(at[start], at[i]));
        start = null;
      }
    }
    if (start !== null) out.push(line(at[start], at[n]));
  };

  for (let i = 0; i <= rows; i++) {
    const y = ys[i];
    // The outer edges are never crossed by a merge — a span cannot reach outside
    // the grid — so only the internal boundaries ask the question.
    //
    // ⚠ **The bounds test is NOT load-bearing**, and a mutation widening it to
    // `i >= 0 && i <= rows` proved so: `sameCell` compares owners, and the owner
    // of row −1 can never be the owner of row 0. It stays because it says what is
    // true — a span cannot reach outside the grid — and because asking every
    // outer edge a question whose answer is fixed is waste.
    const crossed = (c: number) =>
      i > 0 && i < rows && sameCell(e, { row: i - 1, col: c }, { row: i, col: c });
    emit((c) => !crossed(c), xs, cols, (from, to) => [
      tableToWorld(e, from, y),
      tableToWorld(e, to, y),
    ]);
  }
  for (let j = 0; j <= cols; j++) {
    const x = xs[j];
    const crossed = (r: number) =>
      j > 0 && j < cols && sameCell(e, { row: r, col: j - 1 }, { row: r, col: j });
    emit((r) => !crossed(r), ys, rows, (from, to) => [
      tableToWorld(e, x, from),
      tableToWorld(e, x, to),
    ]);
  }
  return out;
}

/**
 * A table as grid lines and texts.
 *
 * The produced texts get SYNTHETIC ids derived from the table's own and from
 * §8.12's cell name (`3F#B3`), exactly as an array's items and a block
 * reference's flattened parts do. They are never in the drawing, never indexed
 * and never selectable — they exist for the consumers that need geometry rather
 * than an entity: drawing, plotting and export.
 *
 * They inherit the TABLE's own layer and appearance, which is what makes
 * §8.12's "the grid lines carry no appearance of their own" true of the text as
 * well: one entity, one colour, one answer.
 */
export function tableParts(e: TableEntity, style: TableStyle, textStyleFor?: TextStyleLookup): TableParts {
  // ⚠ **Computed here rather than read from the cache**, and the difference
  // matters exactly once: an ANNOTATIVE table is drawn through a scaled style
  // (§8.8), whose bigger text may need taller rows than the cache — which was
  // derived at the drawing's own scale — knows about. The walk always has a
  // style in its hand, so it can answer exactly; `drawnHeights` exists for the
  // consumers that do NOT have one (`entityBounds`, `hitTest`, the grips), and
  // is a hint to them rather than the source of truth for this.
  const heights = e.rowHeights.map((h, row) => Math.max(h, requiredRowHeight(e, style, row, textStyleFor)));
  const xs = cumulativeEdges(e.colWidths);
  const ys = cumulativeEdges(heights);
  const width = xs[xs.length - 1];
  const height = ys[ys.length - 1];

  const lines = gridLines(e, xs, ys);

  const rects: CellRect[] = [];
  const texts: TextEntity[] = [];
  for (let row = 0; row < rowCount(e); row++) {
    for (let col = 0; col < columnCount(e); col++) {
      // ⚠ A COVERED cell contributes nothing at all — no rect, no text. Its
      // string is still in `cells` (§8.12 keeps it so `Unmerge` can give it
      // back), and the walk is the one place that decides it is not drawn.
      if (isCovered(e, row, col)) continue;
      const span = spanAt(e, row, col);
      const left = xs[col];
      const top = ys[row];
      // A merged cell's rectangle is the whole span, which is what makes the
      // hit test, the editor placement and the text wrap all agree about how
      // big it is without any of them knowing about merging.
      const cellW = span ? xs[Math.min(col + span.cols, xs.length - 1)] - left : e.colWidths[col];
      const cellH = span ? ys[Math.min(row + span.rows, ys.length - 1)] - top : heights[row];
      rects.push({ row, col, x: left, y: top, width: cellW, height: cellH });

      const content = evaluateTableCell(e, row, col);
      if (!content) continue;
      const cell = resolveCell(e, style, row, col);
      // Horizontal: the text's OWN alignment decides which edge it is measured
      // from, so the anchor moves with it and the margin applies on whichever
      // side it means. Centre takes no margin — a centred string is centred in
      // the cell, not in the cell less its padding.
      const lx =
        cell.hAlign === "center"
          ? left + cellW / 2
          : cell.hAlign === "right"
            ? left + cellW - cell.marginX
            : left + cell.marginX;
      // Vertical: the same rule, with `baseline` read as `bottom` — a baseline is
      // measured from where the text is PUT, and here the cell puts it, so the
      // two would be one answer under two names (`tableStyle.ts` says so).
      const ly =
        cell.vAlign === "middle"
          ? top + cellH / 2
          : cell.vAlign === "top"
            ? top + cell.marginY
            : top + cellH - cell.marginY;

      const text = makeText(
        `${e.id}#${cellName(row, col)}`,
        tableToWorld(e, lx, ly),
        content,
        cell.height,
        e.layerId,
        {
          rotation: e.rotation,
          styleId: cell.textStyleId,
          hAlign: cell.hAlign,
          vAlign: cell.vAlign === "baseline" ? "bottom" : cell.vAlign,
          wrapWidth: wrapFor(cellW, cell.marginX, cell.height),
        },
      );
      texts.push(inherit(e, text));
    }
  }

  return { rowHeights: heights, lines, texts, rects, width, height };
}

/**
 * The grid as real LINE ENTITIES, for the consumers that need entities rather
 * than segments — the DXF writer, which explodes a table on the way out.
 *
 * Takes the segments a walk already produced rather than recomputing them, so
 * there is still exactly one place a table's geometry is decided.
 */
export function tableGridEntities(e: TableEntity, lines: readonly [Point, Point][]): LineEntity[] {
  return lines.map(([a, b], i) => inherit(e, makeLine(`${e.id}#g${i}`, a, b, e.layerId)));
}

/**
 * ONE cell's produced text — the entity the in-place editor is placed over.
 *
 * ⚠ **Through `tableParts`, not beside it.** The editor has to sit exactly where
 * the committed value will be drawn, and "exactly" is what a second placement
 * rule cannot promise: §14 gap 11's whole point is that the glyphs do not move
 * when the editor closes. Deriving it from the same walk makes that true by
 * construction rather than by two functions agreeing.
 *
 * A cell with no content yet has no text in `parts`, so one is produced for it —
 * empty, and placed by the same arithmetic. That is the common case: a drafter
 * double-clicks an EMPTY cell to fill it in.
 */
export function cellText(
  e: TableEntity,
  style: TableStyle,
  row: number,
  col: number,
  textStyleFor?: TextStyleLookup,
): TextEntity {
  const key = `${e.id}#${cellName(row, col)}`;
  const parts = tableParts(e, style, textStyleFor);
  const existing = parts.texts.find((t) => t.id === key);
  if (existing) return existing;
  // Empty: ask the walk again with a placeholder in that cell, and blank the
  // content afterwards. Round-about, and it is what keeps ONE placement rule —
  // re-deriving the anchor here would be the second one.
  const probe = tableParts(
    { ...e, cells: e.cells.map((r, i) => (i === row ? r.map((v, c) => (c === col ? " " : v)) : r)) },
    style,
    textStyleFor,
  );
  const placed = probe.texts.find((t) => t.id === key)!;
  return { ...placed, content: "" };
}
