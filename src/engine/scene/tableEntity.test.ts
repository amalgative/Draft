import { describe, expect, it } from "vitest";
import { pt } from "../geometry/vec";
import {
  anchorOf,
  cellAtLocal,
  cellName,
  isCovered,
  mergeRefusal,
  shiftMerges,
  withMerge,
  withUnmerge,
  columnName,
  parseCellName,
  resolveCell,
  shiftOverrides,
  tableCorners,
  tableExtent,
  tableGripPoints,
  tableInvariant,
  tableToWorld,
  worldToTable,
  type TableEntityFields,
} from "./tableEntity";
import { defaultTableStyles, type TableStyle } from "./tableStyle";
import { makeTable } from "../../commands/draw/tableCommands";

/**
 * §8.12's TABLE — the entity, its cell names, and the override resolution.
 *
 * The WALK is `tableGeometry.test.ts`; this is about the arithmetic and the
 * bookkeeping that has no geometry in it.
 *
 * ⚠ **The fixtures here are deliberately ASYMMETRIC in whatever is under test**,
 * which is the trap this project has hit fifty-five times: a table with equal
 * column widths cannot tell "the third column's left edge" from "three times the
 * first width", and a table at the origin cannot tell a local coordinate from a
 * world one. So the columns differ, the rows differ, and nothing sits at (0, 0).
 */

const STYLE: TableStyle = defaultTableStyles()[0];

/** Three columns of DIFFERENT widths, three rows of different heights. */
const table = (over: Partial<TableEntityFields> = {}): TableEntityFields & { id: string } => ({
  ...makeTable("T", pt(10, 20), 3, 3, "0"),
  colWidths: [1, 2, 4],
  rowHeights: [0.5, 0.25, 0.75],
  cells: [
    ["a", "b", "c"],
    ["d", "e", "f"],
    ["g", "h", "i"],
  ],
  ...over,
});

describe("cell names — the spreadsheet's, per §8.12", () => {
  it("counts columns in bijective base-26, where the letter after Z is AA", () => {
    // ⚠ The whole of this conversion is the off-by-one: base-26 with no zero
    // digit. A plain `n % 26` scheme gives BA here, which is the bug every
    // hand-rolled column namer has.
    expect(columnName(0)).toBe("A");
    expect(columnName(25)).toBe("Z");
    expect(columnName(26)).toBe("AA");
    expect(columnName(27)).toBe("AB");
    expect(columnName(51)).toBe("AZ");
    expect(columnName(52)).toBe("BA");
  });

  it("numbers rows from 1, because a drafter reading a schedule does", () => {
    expect(cellName(0, 0)).toBe("A1");
    expect(cellName(2, 1)).toBe("B3");
  });

  it("round-trips every name it produces", () => {
    // The property, not the spelling: whatever `cellName` writes, `parseCellName`
    // has to read back to the same pair. Asserting a handful of literals would
    // leave the two free to drift together into an agreed-upon wrong answer,
    // which is why the loop covers past Z.
    for (const row of [0, 1, 9, 40]) {
      for (const col of [0, 1, 25, 26, 53]) {
        expect(parseCellName(cellName(row, col))).toEqual({ row, col });
      }
    }
  });

  it("reads a lower-case name, because a command line is not a formula bar", () => {
    expect(parseCellName("b3")).toEqual({ row: 2, col: 1 });
    expect(parseCellName(" B3 ")).toEqual({ row: 2, col: 1 });
  });

  it("refuses what is not a cell name rather than guessing", () => {
    expect(parseCellName("3B")).toBeNull();
    expect(parseCellName("B")).toBeNull();
    expect(parseCellName("3")).toBeNull();
    expect(parseCellName("B0")).toBeNull();
    expect(parseCellName("")).toBeNull();
  });
});

describe("the local frame", () => {
  it("measures y DOWNWARD from the insertion point", () => {
    // The one conversion in the module, and the one everything else depends on:
    // a table's rows run down (§8.12) while the world is Y-up.
    const e = table();
    expect(tableToWorld(e, 0, 0)).toEqual(pt(10, 20));
    expect(tableToWorld(e, 3, 0)).toEqual(pt(13, 20));
    expect(tableToWorld(e, 0, 2)).toEqual(pt(10, 18));
  });

  it("round-trips through a rotation, which is what makes the inverse an inverse", () => {
    // ⚠ Rotated by something that is NOT a right angle, and anchored away from
    // the origin: at 90° a sign error in one term is invisible, and at the origin
    // the translation is untested.
    const e = table({ rotation: 0.7 });
    for (const [x, y] of [
      [0, 0],
      [3.5, 1.25],
      [-2, 6],
    ]) {
      const back = worldToTable(e, tableToWorld(e, x, y));
      expect(back.x).toBeCloseTo(x, 12);
      expect(back.y).toBeCloseTo(y, 12);
    }
  });

  it("keeps the frame ORTHONORMAL, so a rotated table is not sheared", () => {
    // The property a round trip alone does not prove: a map and its inverse can
    // agree while both are skewed. The two axes have to stay perpendicular and
    // unit-length, or a rotated table's cells would be parallelograms.
    const e = table({ rotation: 0.7 });
    const o = tableToWorld(e, 0, 0);
    const ux = tableToWorld(e, 1, 0);
    const uy = tableToWorld(e, 0, 1);
    const ax = { x: ux.x - o.x, y: ux.y - o.y };
    const ay = { x: uy.x - o.x, y: uy.y - o.y };
    expect(Math.hypot(ax.x, ax.y)).toBeCloseTo(1, 12);
    expect(Math.hypot(ay.x, ay.y)).toBeCloseTo(1, 12);
    expect(ax.x * ay.x + ax.y * ay.y).toBeCloseTo(0, 12);
  });

  it("puts the extent at the sum of the widths and the drawn heights", () => {
    expect(tableExtent(table())).toEqual({ width: 7, height: 1.5 });
  });

  it("reads the DRAWN heights, not the authored ones, when a row has grown", () => {
    // The cache is what keeps bounds and the renderer agreeing (§8.12), so the
    // extent has to be measured through it. With equal heights this assertion
    // would hold whichever array were read — hence a cache that DIFFERS.
    const e = table({ drawnHeights: [0.5, 3, 0.75] });
    expect(tableExtent(e).height).toBe(4.25);
  });

  it("corners the outline in world coordinates, all four", () => {
    const e = table();
    expect(tableCorners(e)).toEqual([pt(10, 20), pt(17, 20), pt(17, 18.5), pt(10, 18.5)]);
  });
});

describe("which cell a point is in", () => {
  it("finds the column by its own width, not by an average", () => {
    // ⚠ The columns are 1, 2 and 4 wide, so an implementation dividing by a
    // uniform width lands in a different column for every one of these.
    const e = table();
    expect(cellAtLocal(e, 0.5, 0.1)).toEqual({ row: 0, col: 0 });
    expect(cellAtLocal(e, 2.0, 0.1)).toEqual({ row: 0, col: 1 });
    expect(cellAtLocal(e, 5.0, 0.1)).toEqual({ row: 0, col: 2 });
  });

  it("finds the row the same way", () => {
    const e = table();
    expect(cellAtLocal(e, 0.5, 0.2)?.row).toBe(0);
    expect(cellAtLocal(e, 0.5, 0.6)?.row).toBe(1);
    expect(cellAtLocal(e, 0.5, 1.2)?.row).toBe(2);
  });

  it("says NOTHING outside the grid rather than clamping to an edge cell", () => {
    const e = table();
    expect(cellAtLocal(e, -0.1, 0.1)).toBeNull();
    expect(cellAtLocal(e, 7.1, 0.1)).toBeNull();
    expect(cellAtLocal(e, 0.5, -0.1)).toBeNull();
    expect(cellAtLocal(e, 0.5, 1.6)).toBeNull();
  });
});

describe("the tiers, and what a cell resolves to", () => {
  it("reads row 0 as the title and row 1 as the header when both are on", () => {
    const e = table();
    expect(resolveCell(e, STYLE, 0, 0).tier).toBe("title");
    expect(resolveCell(e, STYLE, 1, 0).tier).toBe("header");
    expect(resolveCell(e, STYLE, 2, 0).tier).toBe("data");
  });

  it("moves the HEADER up when there is no title, rather than leaving a gap", () => {
    // The two flags are independent, and this is the case that tells a correct
    // `tierOf` from one that hard-codes row 1 as the header.
    const e = table({ hasTitle: false });
    expect(resolveCell(e, STYLE, 0, 0).tier).toBe("header");
    expect(resolveCell(e, STYLE, 1, 0).tier).toBe("data");
  });

  it("has no tiers at all when both are off", () => {
    const e = table({ hasTitle: false, hasHeader: false });
    expect(resolveCell(e, STYLE, 0, 0).tier).toBe("data");
  });

  it("takes the TIER's values when the cell overrides nothing", () => {
    const e = table();
    const cell = resolveCell(e, STYLE, 2, 0);
    expect(cell.height).toBe(STYLE.data.height);
    expect(cell.hAlign).toBe(STYLE.data.hAlign);
    expect(cell.from.height).toBe("style");
    expect(cell.from.hAlign).toBe("style");
  });

  it("lets the CELL win, which is §7.1's order", () => {
    const e = table({ overrides: { C3: { height: 9 } } });
    const cell = resolveCell(e, STYLE, 2, 2);
    expect(cell.height).toBe(9);
    expect(cell.from.height).toBe("cell");
    // ⚠ And the OTHER fields still come from the tier. A resolver that took the
    // override wholesale would blank the three it does not mention, and every
    // fixture with a full override would pass.
    expect(cell.hAlign).toBe(STYLE.data.hAlign);
    expect(cell.from.hAlign).toBe("style");
  });

  it("reports the provenance per FIELD, which is what §8.12 needs the panel to say", () => {
    const e = table({ overrides: { A1: { hAlign: "right" } } });
    const cell = resolveCell(e, STYLE, 0, 0);
    expect(cell.from).toEqual({
      textStyleId: "style",
      height: "style",
      hAlign: "cell",
      vAlign: "style",
    });
  });

  it("does not let one cell's override reach another", () => {
    const e = table({ overrides: { B2: { height: 9 } } });
    expect(resolveCell(e, STYLE, 1, 1).height).toBe(9);
    expect(resolveCell(e, STYLE, 1, 0).height).toBe(STYLE.header.height);
    expect(resolveCell(e, STYLE, 0, 1).height).toBe(STYLE.title.height);
  });
});

describe("overrides survive a structural edit", () => {
  it("moves an override DOWN when a row is inserted above it", () => {
    // ⚠ The defect this prevents looks like a rendering bug: the override stays
    // on row 3 while the cell that owned it becomes row 4, so a different cell
    // silently acquires it.
    expect(shiftOverrides({ B3: { height: 9 } }, "row", 0, 1)).toEqual({ B4: { height: 9 } });
  });

  it("leaves an override ABOVE the insertion alone", () => {
    expect(shiftOverrides({ B1: { height: 9 } }, "row", 2, 1)).toEqual({ B1: { height: 9 } });
  });

  it("drops the overrides ON a deleted row and pulls the rest up", () => {
    const out = shiftOverrides({ A2: { height: 1 }, B3: { height: 9 } }, "row", 1, -1);
    expect(out).toEqual({ B2: { height: 9 } });
  });

  it("shifts COLUMNS by letter, which is the same arithmetic in the other axis", () => {
    expect(shiftOverrides({ B3: { height: 9 } }, "column", 0, 1)).toEqual({ C3: { height: 9 } });
    // Deleting column C takes C3 with it, and with nothing left the map goes
    // away entirely rather than becoming `{}` — the sparse rule below.
    expect(shiftOverrides({ C3: { height: 9 } }, "column", 2, -1)).toBeUndefined();
  });

  it("returns UNDEFINED rather than an empty map, so the field stays sparse", () => {
    // §8.12: "a table that overrides nothing carries no field at all". An empty
    // object would satisfy every behavioural assertion above and still put
    // `"overrides":{}` in every file that had ever had one.
    expect(shiftOverrides(undefined, "row", 0, 1)).toBeUndefined();
    expect(shiftOverrides({ A1: { height: 1 } }, "row", 0, -1)).toBeUndefined();
  });
});

describe("the rectangle invariant", () => {
  it("holds for a table straight out of the factory", () => {
    expect(tableInvariant(makeTable("T", pt(0, 0), 4, 2, "0"))).toBe(true);
  });

  it("catches a ragged row, which is the corruption that throws inside the renderer", () => {
    const e = table();
    expect(tableInvariant({ ...e, cells: [["a"], ["d", "e", "f"], ["g", "h", "i"]] })).toBe(false);
  });

  it("catches a cells array that disagrees with the row count", () => {
    const e = table();
    expect(tableInvariant({ ...e, cells: e.cells.slice(1) })).toBe(false);
  });
});

describe("the grips (§6.11, §8.12)", () => {
  it("⛔ puts one at the anchor and one on EVERY boundary but the anchor's own", () => {
    // 3 columns → 3 vertical edges once the OUTER one is included; likewise 3
    // rows → 3 horizontals. ⛔ It was 2 and 2, so the last row and column had no
    // handle at all and could not be resized — a reported defect.
    const e = table();
    expect(tableGripPoints(e)).toEqual([
      pt(10, 20),
      pt(11, 20),
      pt(13, 20),
      // ⛔ The right edge: colWidths [1,2,4] cumulate to 7. This is the grip
      // that sizes the LAST column, and it did not exist.
      pt(17, 20),
      pt(10, 19.5),
      pt(10, 19.25),
      // ⛔ The bottom edge: rowHeights [0.5,0.25,0.75] cumulate to 1.5, and rows
      // run DOWN the table, so 20 - 1.5.
      pt(10, 18.5),
    ]);
  });

  it("⛔ gives a ONE-CELL table its anchor AND the two outer edges", () => {
    /**
     * ⛔⛔ **THIS ASSERTED ONE GRIP AND ITS REASON WAS HALF WRONG.** It read:
     * *"with one column, the only edges are the outer two, and a grip on either
     * would sit on the move grip or on nothing a drag could change."*
     *
     * ⚠ The first half is right — the LEFT edge is x=0, which IS the anchor, so
     * a grip there would duplicate grip 0. **The second half is not: the RIGHT
     * edge sizes the single column**, which is exactly the drag that was requested
     * and which `columnEdge` already performs. A one-cell table was the extreme
     * case of the defect, not the justification for it.
     */
    const one = makeTable("T", pt(4, 4), 1, 1, "0");
    // DEFAULT_COL_WIDTH 2, DEFAULT_ROW_HEIGHT 0.4, rows running down.
    expect(tableGripPoints(one)).toEqual([pt(4, 4), pt(6, 4), pt(4, 3.6)]);
  });

  it("places the boundary grips through the ROTATION, not along the world axes", () => {
    const e = table({ rotation: Math.PI / 2 });
    const grips = tableGripPoints(e);
    // The first column boundary is 1 unit along the table's own X, which at 90°
    // points up the world Y.
    expect(grips[1].x).toBeCloseTo(10, 12);
    expect(grips[1].y).toBeCloseTo(21, 12);
  });
});

describe("the merge model (§8.12)", () => {
  const merged = (over: Partial<TableEntityFields> = {}) =>
    table({ merges: { A1: { cols: 2, rows: 2 } }, ...over });

  it("says a covered cell is owned by its ANCHOR", () => {
    const e = merged();
    expect(anchorOf(e, 0, 1)).toEqual({ row: 0, col: 0 });
    expect(anchorOf(e, 1, 1)).toEqual({ row: 0, col: 0 });
    // And the anchor owns itself.
    expect(anchorOf(e, 0, 0)).toEqual({ row: 0, col: 0 });
    // ⚠ A cell just OUTSIDE the span owns itself — the off-by-one that would
    // make a 2×2 merge swallow a third column or row.
    expect(anchorOf(e, 0, 2)).toEqual({ row: 0, col: 2 });
    expect(anchorOf(e, 2, 0)).toEqual({ row: 2, col: 0 });
  });

  it("tells the anchor apart from the cells it covers", () => {
    const e = merged();
    expect(isCovered(e, 0, 0)).toBe(false);
    expect(isCovered(e, 0, 1)).toBe(true);
    expect(isCovered(e, 1, 1)).toBe(true);
    expect(isCovered(e, 2, 2)).toBe(false);
  });

  it("resolves a CLICK in a covered cell to the anchor", () => {
    // §8.12: a click anywhere in a merged cell finds the cell it is part of.
    // Column B spans x = 1 to 3 locally, row 2 spans y = 0.5 to 0.75.
    const e = merged();
    expect(cellAtLocal(e, 2, 0.6)).toEqual({ row: 0, col: 0 });
  });

  it("refuses a merge that runs off the grid", () => {
    expect(mergeRefusal(table(), { row: 0, col: 0 }, { row: 0, col: 9 })).toMatch(/outside/);
    expect(mergeRefusal(table(), { row: 0, col: 0 }, { row: 9, col: 0 })).toMatch(/outside/);
  });

  it("refuses a merge of ONE cell, which is not a merge", () => {
    expect(mergeRefusal(table(), { row: 1, col: 1 }, { row: 1, col: 1 })).toMatch(/single cell/);
  });

  it("refuses a merge OVERLAPPING one that exists, rather than resolving it", () => {
    // ⚠ Two defensible answers — absorb or refuse — so a drafter who meant
    // either can say so in two steps, where a guess would have to be undone.
    const e = merged();
    expect(mergeRefusal(e, { row: 1, col: 1 }, { row: 2, col: 2 })).toMatch(/already part/);
    // ...and a merge clear of it is allowed, which is the vacuity guard: a
    // refusal that fired for everything would satisfy the assertion above.
    expect(mergeRefusal(e, { row: 2, col: 1 }, { row: 2, col: 2 })).toBeNull();
  });

  it("stores the span on the TOP-LEFT cell whichever corner is given first", () => {
    const a = withMerge(table(), { row: 2, col: 2 }, { row: 1, col: 1 });
    expect(a.merges).toEqual({ B2: { cols: 2, rows: 2 } });
  });

  it("unmerges from a COVERED cell, not only from the anchor", () => {
    const e = withUnmerge(merged(), 1, 1)!;
    expect(e.merges).toBeUndefined();
  });

  it("says nothing happened when the cell was never merged", () => {
    expect(withUnmerge(table(), 2, 2)).toBeNull();
  });

  it("drops the cached heights on both merge and unmerge", () => {
    // Both change what the rows have to hold, and `Drawing.derive` is the one
    // place that decides how much.
    const e = table({ drawnHeights: [9, 9, 9] });
    expect(withMerge(e, { row: 0, col: 0 }, { row: 1, col: 1 }).drawnHeights).toBeUndefined();
    expect(withUnmerge(merged({ drawnHeights: [9, 9, 9] }), 0, 0)!.drawnHeights).toBeUndefined();
  });
});

describe("merges survive a structural edit (§8.12)", () => {
  it("moves a merge DOWN when a row is inserted above it", () => {
    expect(shiftMerges({ B2: { cols: 2, rows: 1 } }, "row", 0, 1)).toEqual({
      B3: { cols: 2, rows: 1 },
    });
  });

  it("GROWS a span the insertion runs through, rather than pushing a row out", () => {
    // ⚠ The case that makes this more than `shiftOverrides` with another key: a
    // row added inside a merged region belongs to that region, and leaving the
    // span alone would leave a row uncovered under a cell that draws over it.
    expect(shiftMerges({ A1: { cols: 1, rows: 3 } }, "row", 1, 1)).toEqual({
      A1: { cols: 1, rows: 4 },
    });
  });

  it("SHRINKS a span the deletion runs through", () => {
    expect(shiftMerges({ A1: { cols: 1, rows: 3 } }, "row", 1, -1)).toEqual({
      A1: { cols: 1, rows: 2 },
    });
  });

  it("takes the merge away with its ANCHOR's row", () => {
    expect(shiftMerges({ B2: { cols: 2, rows: 2 } }, "row", 1, -1)).toBeUndefined();
  });

  it("drops a span shrunk to a SINGLE cell, because that is not a merge", () => {
    expect(shiftMerges({ A1: { cols: 1, rows: 2 } }, "row", 1, -1)).toBeUndefined();
  });

  it("does the same arithmetic in the COLUMN axis", () => {
    expect(shiftMerges({ A1: { cols: 3, rows: 1 } }, "column", 1, 1)).toEqual({
      A1: { cols: 4, rows: 1 },
    });
    expect(shiftMerges({ B1: { cols: 2, rows: 1 } }, "column", 0, 1)).toEqual({
      C1: { cols: 2, rows: 1 },
    });
  });

  it("leaves a merge entirely BELOW the edit alone", () => {
    expect(shiftMerges({ A1: { cols: 2, rows: 1 } }, "row", 2, 1)).toEqual({
      A1: { cols: 2, rows: 1 },
    });
  });
});
