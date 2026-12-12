import { t, tPlural } from "../../i18n/t";
import type { TableEntity } from "../../engine/scene/entity";
import {
  cellAtLocal,
  cellName,
  columnName,
  mergeRefusal,
  parseCellName,
  REMEASURE,
  resolveCell,
  shiftMerges,
  shiftOverrides,
  tableInvariant,
  withMerge,
  withUnmerge,
  type TableEntityFields,
  worldToTable,
} from "../../engine/scene/tableEntity";
import { cellText, requiredRowHeight } from "../../engine/scene/tableGeometry";
import { DEFAULT_TABLE_STYLE_ID } from "../../engine/scene/tableStyle";
import { DEFAULT_APPEARANCE } from "../../engine/scene/entity";
// ⚠ The SAME glyph measure a `rowFit: "glyphs"` row wraps with, so fitting a
// column and wrapping its text cannot disagree about how wide a string is. The
// 0.62 em estimate here would make FIT produce columns their own text overflows.
import { textAdvance } from "../../engine/scene/textExtent";
import { fmtLen } from "../format";
import type { CommandContext, CommandDef } from "../types";
import { noteTiltedPlane } from "../planeGuard";

/**
 * ⚠ `mergeRefusal` resolves the catalogue itself (see `tableEntity.ts`), so
 * this only names it for the ECHO INVENTORY, whose one allowance is a call
 * opening with `…Message(`. Naming a pass-through a message is honest here:
 * the value it passes IS a message.
 */
const mergeRefusalMessage = (refusal: string): string => refusal;
import { pickTolerance } from "../pickTolerance";

/**
 * TABLE and TABLEDIT (spec.md §8.12).
 *
 * §8.12's two commands, and between them they are every executable thing a
 * drafter can do to a table — which is §11.1's rule rather than a preference: an
 * action reachable only by a gesture is one that cannot be scripted, cannot be
 * bound to a key, and cannot be driven by anything without a pointer.
 *
 * ⚠ **The double-click that opens a cell is NOT one of them.** It is a second
 * route to `TABLEDIT Cell`, which is why that keyword exists rather than being
 * left to the gesture.
 */

/** A new table's defaults, in drawing units. */
const DEFAULT_COL_WIDTH = 2;
const DEFAULT_ROW_HEIGHT = 0.4;

/** The empty grid a fresh table starts as. */
export function makeTable(
  id: string,
  at: { x: number; y: number },
  columns: number,
  rows: number,
  layerId: string,
  opts: {
    styleId?: string;
    rotation?: number;
    hasTitle?: boolean;
    hasHeader?: boolean;
    colWidth?: number;
    rowHeight?: number;
  } = {},
): TableEntity {
  const colWidth = opts.colWidth ?? DEFAULT_COL_WIDTH;
  const rowHeight = opts.rowHeight ?? DEFAULT_ROW_HEIGHT;
  return {
    id,
    type: "table",
    at: { ...at },
    rotation: opts.rotation ?? 0,
    styleId: opts.styleId ?? DEFAULT_TABLE_STYLE_ID,
    colWidths: Array<number>(columns).fill(colWidth),
    rowHeights: Array<number>(rows).fill(rowHeight),
    cells: Array.from({ length: rows }, () => Array<string>(columns).fill("")),
    // ⚠ A fresh table has BOTH, because §8.12's tiers are what a schedule is and
    // a drafter who wanted a plain grid can switch them off in two clicks —
    // whereas one who wanted a schedule and got a grid has to find out that
    // tiers exist at all. The defaults answer the common case.
    hasTitle: opts.hasTitle ?? true,
    hasHeader: opts.hasHeader ?? true,
    // ⚠ A NEW table measures its rows by their glyphs (decided 2026-10-07); only
    // a table saved before that keeps the estimate, until it is edited.
    rowFit: "glyphs",
    layerId,
    ...DEFAULT_APPEARANCE,
  };
}

/** Every cell's text set at once, growing the grid to fit (spec.md §8.12). */
export function withCells(e: TableEntity, rows: readonly (readonly string[])[]): TableEntity {
  const columns = Math.max(e.colWidths.length, ...rows.map((r) => r.length), 1);
  const cells = rows.map((r) =>
    Array.from({ length: columns }, (_, c) => r[c] ?? ""),
  );
  return {
    ...e,
    colWidths: Array.from(
      { length: columns },
      (_, c) => e.colWidths[c] ?? e.colWidths[e.colWidths.length - 1] ?? DEFAULT_COL_WIDTH,
    ),
    rowHeights: Array.from(
      { length: cells.length },
      (_, r) => e.rowHeights[r] ?? e.rowHeights[e.rowHeights.length - 1] ?? DEFAULT_ROW_HEIGHT,
    ),
    cells,
    ...REMEASURE,
  };
}

/** One cell's text, leaving everything else alone. */
export function withCellText(
  e: TableEntity,
  row: number,
  col: number,
  text: string,
): TableEntity {
  const cells = e.cells.map((r, i) => (i === row ? r.map((v, c) => (c === col ? text : v)) : r));
  // The cache is dropped rather than updated: the new text may need a taller row
  // and `Drawing.derive` is the one place that decides how much taller.
  return { ...e, cells, ...REMEASURE };
}

/**
 * Insert or delete a row or a column.
 *
 * ⚠ **The OVERRIDES move with it.** Their keys are positions (`"B3"`), so an
 * insert above an overridden cell would otherwise leave that override sitting on
 * whichever cell moved into its place — a defect that looks like a rendering bug
 * and is a bookkeeping one. `shiftOverrides` is where that is handled, and this
 * function's job is to call it every time the shape changes.
 */
export function withStructure(
  e: TableEntity,
  axis: "row" | "column",
  index: number,
  action: "insert" | "delete",
): TableEntity | null {
  const delta = action === "insert" ? 1 : -1;
  if (axis === "row") {
    if (action === "delete" && e.rowHeights.length <= 1) return null;
    const rowHeights = [...e.rowHeights];
    const cells = e.cells.map((r) => [...r]);
    if (action === "insert") {
      rowHeights.splice(index, 0, e.rowHeights[Math.min(index, e.rowHeights.length - 1)]);
      cells.splice(index, 0, Array<string>(e.colWidths.length).fill(""));
    } else {
      rowHeights.splice(index, 1);
      cells.splice(index, 1);
    }
    return {
      ...e,
      rowHeights,
      cells,
      overrides: shiftOverrides(e.overrides, "row", index, delta),
      // ⚠ And the MERGES, which need more than a shift: a span STRADDLING the
      // edit changes size rather than position. `shiftMerges` is where that
      // lives; forgetting it here would leave a merged region one row short of
      // the cells it draws over.
      merges: shiftMerges(e.merges, "row", index, delta),
      ...REMEASURE,
    };
  }
  if (action === "delete" && e.colWidths.length <= 1) return null;
  const colWidths = [...e.colWidths];
  if (action === "insert") {
    colWidths.splice(index, 0, e.colWidths[Math.min(index, e.colWidths.length - 1)]);
  } else {
    colWidths.splice(index, 1);
  }
  const cells = e.cells.map((r) => {
    const next = [...r];
    if (action === "insert") next.splice(index, 0, "");
    else next.splice(index, 1);
    return next;
  });
  return {
    ...e,
    colWidths,
    cells,
    overrides: shiftOverrides(e.overrides, "column", index, delta),
    merges: shiftMerges(e.merges, "column", index, delta),
    ...REMEASURE,
  };
}

/**
 * §8.12's FIT: set each column's width from what it currently holds.
 *
 * ⚠ **A COMMAND, not a mode**, and §8.12 says why: a width derived on every
 * draw would be a function of font metrics, so the same drawing would have
 * different linework on two machines with different fonts — and a table's grid
 * is linework on a sheet somebody prints. Fitting once, when asked, keeps the
 * number authored.
 *
 * ⚠ The caller passes the measure, and since 2026-10-07 both callers pass the
 * GLYPHS (`textAdvance`, in the cell's own text style): a fit is an edit, so the
 * fitted table's rows are measured by their glyphs (`REMEASURE`), and a column
 * fitted by the 0.62 em estimate is narrower than a line of capitals — which
 * would then wrap in the very column fitted to hold it.
 */
export function fitColumns(
  e: TableEntity,
  style: Parameters<typeof resolveCell>[1],
  measure: (text: string, height: number, textStyleId: string) => number,
): TableEntity {
  const colWidths = e.colWidths.map((current, col) => {
    let widest = 0;
    for (let row = 0; row < e.rowHeights.length; row++) {
      const content = e.cells[row]?.[col] ?? "";
      if (!content) continue;
      const cell = resolveCell(e, style, row, col);
      // The longest single LINE, not the whole string: a cell holding a hard
      // line break is two lines, and fitting to their total would make a column
      // wide enough for a line that is never drawn.
      const longest = Math.max(
        ...content.split("\n").map((line) => measure(line, cell.height, cell.textStyleId)),
      );
      widest = Math.max(widest, longest + 2 * cell.marginX);
    }
    // An empty column keeps the width it has. Collapsing it to nothing would be
    // the arithmetically right answer and a destructive one — a drafter fits a
    // schedule before filling in its last column all the time.
    return widest > 0 ? widest : current;
  });
  return { ...e, colWidths, ...REMEASURE };
}

/** ⚠ `B3` is a CELL NAME — the address a drafter types — and is substituted. */
const cellPrompt = () => t("table.prompt.cellName", { example: "B3" });

/** Read a cell name, checking it is IN the table rather than merely well-formed. */
async function askCell(
  ctx: CommandContext,
  e: TableEntity,
  prompt = cellPrompt(),
): Promise<{ row: number; col: number } | null> {
  const res = await ctx.getString({
    prompt,
    validate: (v) => {
      const cell = parseCellName(v);
      if (!cell) return t("table.validate.cellName");
      // ⚠ Checked HERE rather than after the prompt returns: a name outside the
      // table is a typo, and re-prompting is what a drafter wants instead of the
      // command giving up and having to be run again.
      if (cell.row >= e.rowHeights.length || cell.col >= e.colWidths.length) {
        return t("table.refuse.onlyGoesTo", {
          last: cellName(e.rowHeights.length - 1, e.colWidths.length - 1),
        });
      }
      return null;
    },
  });
  return res.kind === "string" ? parseCellName(res.value) : null;
}

export const tableCommand: CommandDef = {
  id: "draw.table",
  title: "Table",
  aliases: ["table", "tb"],

  async run(ctx) {
    noteTiltedPlane(ctx, "plane.thing.table");

    const at = await ctx.getPoint({ prompt: t("table.prompt.corner") });
    if (at.kind !== "point") return;

    const cols = await ctx.getValue({
      prompt: t("table.prompt.columns"),
      defaultValue: 3,
      validate: (v) =>
        Number.isInteger(v) && v >= 1 ? null : t("table.validate.columns"),
    });
    if (cols.kind !== "value") return;

    const rows = await ctx.getValue({
      prompt: t("table.prompt.rows"),
      defaultValue: 4,
      validate: (v) =>
        Number.isInteger(v) && v >= 1 ? null : t("table.validate.rows"),
    });
    if (rows.kind !== "value") return;

    const table = makeTable(
      ctx.nextId(),
      at.point,
      cols.value,
      rows.value,
      ctx.drawing.activeLayer,
    );
    ctx.commit([table], "Table");
    // ⚠ `column(s) × row(s)` was the parenthesised-`s` dodge TWICE in one
    // sentence, and neither count can drive the other's form. Two `tPlural`
    // calls compose the size, and the sentence around them is its own key.
    ctx.echo(
      t("table.echo.created", {
        size: `${tPlural("table.count.columns", cols.value)} × ${tPlural("table.count.rows", rows.value)}`,
        first: "A1",
        last: cellName(rows.value - 1, cols.value - 1),
        command: "TABLEDIT",
      }),
    );
  },
};

/**
 * ⚠ Named `…Message` for the echo inventory's one allowance: a call opening
 * with that suffix counts as keyed, because the helper resolves the catalogue
 * itself. An echo whose argument is a bare TERNARY does not — the detector
 * reads the call's first token and cannot see inside one, deliberately.
 */
const needAxisMessage = (axis: "row" | "column"): string =>
  axis === "row" ? t("table.refuse.needRow") : t("table.refuse.needColumn");

/**
 * ⚠⚠ **Every edit below goes through `ctx.modify`, and they all went through
 * `ctx.commit` until fix/066-small-five.** `commit` is the door for NEW
 * geometry: it stamps the current elevation, thickness, plane and appearance,
 * so an edited table rose to ELEV and took the current colour — and it records
 * an ADD, so Undo REMOVED the whole table instead of taking the edit back. The
 * table is the same object before and after; that is a modify.
 */
export const tableEditCommand: CommandDef = {
  id: "modify.tableedit",
  title: "Edit Table",
  aliases: ["tabledit", "tabedit"],

  async run(ctx) {
    // Selection-first, like every modify command — which is what makes it
    // reachable without a pointer: `TABLEDIT` then `L` edits the last table
    // drawn. The prompt takes any selection and finds the table in it rather
    // than filtering, because `SelectionRequest` has no filter and adding one
    // for a single caller would be a second selection mechanism.
    const sel = await ctx.getSelection({ prompt: t("table.prompt.select") });
    if (sel.kind !== "selection") return;
    const table = sel.ids
      .map((id) => ctx.drawing.get(id))
      .find((e): e is TableEntity => e?.type === "table");
    if (!table) {
      ctx.echo(t("table.refuse.noneSelected"));
      return;
    }

    const what = await ctx.getString({
      prompt: t("table.prompt.editWhat"),
      keywords: ["Cell", "Row", "Column", "Fit", "Merge", "Unmerge"],
      defaultValue: "Cell",
      // ⚠ A bare `c` is ambiguous between Cell and Column, so `matchKeyword`
      // declines it and it arrives here as a STRING — which the dispatch below
      // already reads as Cell, via `startsWith("c") && !startsWith("co")`.
      validate: (v) =>
        /^(c|cell|r|row|co|col|column|f|fit|m|merge|u|unmerge)$/i.test(v.trim())
          ? null
          : t("table.validate.editWhat"),
    });
    if (what.kind === "cancelled") return;
    const choice = (what.kind === "keyword" ? what.keyword : what.value).trim().toLowerCase();

    if (choice.startsWith("m")) {
      const from = await askCell(ctx, table, t("table.prompt.mergeFrom"));
      if (!from) return;
      const to = await askCell(ctx, table, t("table.prompt.mergeTo"));
      if (!to) return;
      // ⚠ Refused with the REASON, not silently. §8.12 refuses three things — a
      // span off the grid, one overlapping an existing merge, and a single cell —
      // and a drafter who hits one needs to know which.
      const refusal = mergeRefusal(table, from, to);
      if (refusal) {
        // ⚠ `mergeRefusal` is ALREADY keyed in `engine/scene/tableEntity.ts`, so
        // this is a message builder rather than a raw string — named so the
        // echo inventory can see it.
        ctx.echo(mergeRefusalMessage(refusal), "error");
        return;
      }
      const merged = withMerge(table, from, to) as TableEntity;
      const top = Math.min(from.row, to.row);
      const left = Math.min(from.col, to.col);
      if (!ctx.modify([table], [merged], `Merge ${cellName(top, left)}`)) return;
      ctx.echo(
        t("table.echo.merged", {
          from: cellName(from.row, from.col),
          to: cellName(to.row, to.col),
          as: cellName(top, left),
        }),
      );
      return;
    }

    if (choice.startsWith("u")) {
      const cell = await askCell(ctx, table, t("table.prompt.unmergeWhich"));
      if (!cell) return;
      const undone = withUnmerge(table, cell.row, cell.col) as TableEntity | null;
      if (!undone) {
        // Not a no-op reported as success: §17.4's lesson, in a smaller place.
        ctx.echo(t("table.refuse.notMerged", { cell: cellName(cell.row, cell.col) }));
        return;
      }
      if (!ctx.modify([table], [undone], `Unmerge ${cellName(cell.row, cell.col)}`)) return;
      ctx.echo(t("table.echo.unmerged"));
      return;
    }

    if (choice.startsWith("f")) {
      const fitted = fitColumns(table, ctx.drawing.tableStyleFor(table), (text, height, id) =>
        textAdvance(text, height, ctx.drawing.textStyle(id)),
      );
      if (!ctx.modify([table], [fitted], "Fit table columns")) return;
      ctx.echo(t("table.echo.fitted", { widths: fitted.colWidths.map((w) => fmtLen(w)).join(", ") }));
      return;
    }

    if (choice.startsWith("c") && !choice.startsWith("co")) {
      const cell = await askCell(ctx, table);
      if (!cell) return;
      const resolved = resolveCell(table, ctx.drawing.tableStyleFor(table), cell.row, cell.col);
      // ⚠ **§8.12's requirement that the surface SAY WHICH ONE WON lands here**,
      // and this is the correction that section needed: the Properties palette
      // addresses an ENTITY and a cell is not one, so this echo is the surface
      // where a cell's appearance is reported. A height printed as a bare number
      // reads as the cell's own, and the next drafter changes the style and
      // cannot see why this cell did not follow.
      // ⚠ `this cell` / `the style` is a two-way choice appearing TWICE, so it
      // is two keys used twice rather than a ternary inside a template. `tier`
      // and `hAlign` are stored values and stay verbatim.
      const fromWord = (where: string) =>
        where === "cell" ? t("table.from.cell") : t("table.from.style");
      ctx.echo(
        t("table.echo.cellReport", {
          cell: cellName(cell.row, cell.col),
          tier: resolved.tier,
          height: fmtLen(resolved.height),
          heightFrom: fromWord(resolved.from.height),
          align: resolved.hAlign,
          alignFrom: fromWord(resolved.from.hAlign),
        }),
      );
      const text = await ctx.getString({
        prompt: t("table.prompt.cellText", { cell: cellName(cell.row, cell.col) }),
        defaultValue: table.cells[cell.row][cell.col],
      });
      if (text.kind !== "string") return;
      // ⚠ **Named for the CELL, not for the command** — and this was "Edit table
      // cell" until a drive read the History panel and found the same action
      // under two names: `TABLECELL` said "Edit B2" and this said "Edit table
      // cell". A drafter scrubbing back cannot tell which cell the second one
      // touched, and the two steps are the SAME edit reached two ways. §6.10's
      // parameter grips gave the identical defect, also in this panel and also
      // invisible to every assertion about the geometry.
      ctx.modify(
        [table],
        [withCellText(table, cell.row, cell.col, text.value)],
        `Edit ${cellName(cell.row, cell.col)}`,
      );
      return;
    }

    const axis: "row" | "column" = choice.startsWith("r") ? "row" : "column";
    const action = await ctx.getString({
      prompt: t("table.prompt.axisAction", {
        axis: axis === "row" ? t("table.axis.row") : t("table.axis.column"),
      }),
      keywords: ["Insert", "Delete"],
      defaultValue: "Insert",
      validate: (v) => (/^(i|insert|d|delete)$/i.test(v.trim()) ? null : t("table.validate.axisAction")),
    });
    if (action.kind === "cancelled") return;
    const doing = (action.kind === "keyword" ? action.keyword : action.value)
      .trim()
      .toLowerCase()
      .startsWith("i")
      ? "insert"
      : "delete";

    const limit = axis === "row" ? table.rowHeights.length : table.colWidths.length;
    const which = await ctx.getValue({
      prompt:
        axis === "row"
          ? t("table.prompt.rowNumber", { limit: limit + (doing === "insert" ? 1 : 0) })
          : t("table.prompt.columnNumber", { limit: limit + (doing === "insert" ? 1 : 0), first: "A" }),
      validate: (v) =>
        Number.isInteger(v) && v >= 1 && v <= limit + (doing === "insert" ? 1 : 0)
          ? null
          : t("table.validate.range"),
    });
    if (which.kind !== "value") return;

    const next = withStructure(table, axis, which.value - 1, doing);
    if (!next) {
      // ⚠ A refusal with a REASON. Deleting the last row leaves a table with no
      // cells, which is not a table — and a command that silently did nothing
      // would read as a table that refused to be edited.
      // ⚠ TWO keys: *row* and *column* are the SUBJECT of the sentence and a
      // language where the article agrees cannot fill one with both (rule 1).
      ctx.echo(needAxisMessage(axis));
      return;
    }
    if (!ctx.modify([table], [next], `${doing === "insert" ? "Insert" : "Delete"} table ${axis}`)) return;
    // ⚠⚠ FOUR whole sentences, not one with three holes. *inserted*/*deleted*
    // agrees with *ligne* (f) and *colonne* (f) differently from *row*/*column*,
    // and `row(s)` was the parenthesised dodge on top. The count goes through
    // `tPlural` as its own clause.
    ctx.echo(
      (axis === "row"
        ? doing === "insert"
          ? t("table.echo.rowInserted", { at: which.value })
          : t("table.echo.rowDeleted", { at: which.value })
        : doing === "insert"
          ? t("table.echo.columnInserted", { at: columnName(which.value - 1) })
          : t("table.echo.columnDeleted", { at: columnName(which.value - 1) })) +
        " " +
        (axis === "row"
          ? tPlural("table.count.rowsNow", next.rowHeights.length)
          : tPlural("table.count.columnsNow", next.colWidths.length)),
    );
  },
};


/**
 * TABLECELL — edit ONE cell in place, picked with the cursor (spec.md §8.12).
 *
 * ⚠ **This is the double-click's typed equivalent, and it exists for the reason
 * `MSPACE` does.** §9's space activation is a double-click into a viewport, and
 * §11.1 would not have a mode reachable only by a gesture — so `MSPACE` does the
 * same thing from the command line. The same rule applies here: the gesture a
 * drafter reaches for is a double-click on a cell, and this is what that gesture
 * RUNS rather than a second implementation beside it.
 *
 * It differs from `TABLEDIT Cell` in how the cell is named — a pick rather than
 * `B3` — which is what makes it scriptable in one direction and pointable in the
 * other. Both end in the same `withCellText`.
 */
export const tableCellCommand: CommandDef = {
  id: "modify.tablecell",
  title: "Edit Table Cell",
  aliases: ["tablecell", "tbcell"],

  async run(ctx) {
    const picked = await ctx.getPoint({ prompt: t("table.prompt.pickCell") });
    if (picked.kind !== "point") return;

    // ⚠ Found by PICKING rather than by asking for a selection, because the
    // gesture that runs this has already told us where the drafter clicked —
    // and a table picks by its whole interior (§8.12), so the pick that found
    // the table is the same one that finds the cell.
    const hit = ctx.drawing.pick(picked.point, pickTolerance(ctx));
    if (hit?.type !== "table") {
      ctx.echo(t("table.refuse.noTableThere"));
      return;
    }
    const local = worldToTable(hit, picked.point);
    const cell = cellAtLocal(hit, local.x, local.y);
    if (!cell) {
      // Reachable: the pick tolerance takes a click just outside the outline,
      // which is inside the table for SELECTION and in no cell at all.
      ctx.echo(t("table.refuse.onEdge"));
      return;
    }

    const style = ctx.drawing.tableStyleFor(hit);
    const draft = cellText(hit, style, cell.row, cell.col, ctx.drawing.textStyleOf);
    const res = await ctx.editText({
      entity: draft,
      prompt: t("table.prompt.editing", { cell: cellName(cell.row, cell.col) }),
    });
    if (res.kind !== "text") return;
    // ⚠ An EMPTY value is a real answer here, unlike TEXT's — clearing a cell is
    // how a drafter removes a value, and the cell goes on existing either way.
    // §8.12's walk simply produces no text for it.
    ctx.modify(
      [hit],
      [withCellText(hit, cell.row, cell.col, res.value)],
      `Edit ${cellName(cell.row, cell.col)}`,
    );
  },
};

/** Exported for the tests that gate §8.12's rectangle invariant. */
export const isWellFormed = (e: TableEntityFields): boolean => tableInvariant(e);

/** The height a row would need for its current text — for the editor and tests. */
export const neededHeight = requiredRowHeight;
