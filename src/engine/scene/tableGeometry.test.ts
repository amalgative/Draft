import { describe, expect, it } from "vitest";
import { pt } from "../geometry/vec";
import { makeTable } from "../../commands/draw/tableCommands";
import {
  cellRequiredHeight,
  requiredRowHeight,
  tableDrawnHeights,
  tableGridEntities,
  tableParts,
} from "./tableGeometry";
import { defaultTableStyles, type TableStyle } from "./tableStyle";
import type { TableEntity } from "./entity";

/**
 * §8.12's ONE WALK — a table as grid lines and §8.2 texts.
 *
 * Everything that draws, plots, picks or exports a table goes through
 * `tableParts`, so this is the gate on all of them at once. The claim under test
 * is §8.12's founding one: **a cell is a TEXT**, and what comes out is text
 * entities rather than a second kind of thing that happens to look like one.
 */

const STYLE: TableStyle = defaultTableStyles()[0];

/**
 * Two columns of DIFFERENT widths, two rows of different heights, anchored away
 * from the origin.
 *
 * ⚠ Every dimension differs from every other, which is what stops an assertion
 * about the second column's left edge from also being satisfied by the first
 * column's width, by the row height, or by the anchor.
 */
function fixture(over: Partial<TableEntity> = {}): TableEntity {
  return {
    ...makeTable("T", pt(10, 20), 2, 2, "0"),
    colWidths: [3, 5],
    rowHeights: [0.5, 0.75],
    cells: [
      ["TITLE", ""],
      ["a", "b"],
    ],
    hasTitle: false,
    hasHeader: false,
    ...over,
  };
}

describe("the grid", () => {
  it("draws every internal line AND all four outer edges", () => {
    // A 2×2 table is 3 horizontals and 3 verticals. ⚠ The outer edges are the
    // ones an "internal lines only" implementation drops, and a one-cell table
    // would then draw nothing at all while still having bounds and a hit test.
    const parts = tableParts(fixture(), STYLE);
    expect(parts.lines).toHaveLength(6);
  });

  it("spans each horizontal the full WIDTH and each vertical the full HEIGHT", () => {
    const parts = tableParts(fixture(), STYLE);
    // Top edge: from the anchor across 3 + 5 = 8.
    expect(parts.lines[0]).toEqual([pt(10, 20), pt(18, 20)]);
    // Left edge: from the anchor down 0.5 + 0.75 = 1.25.
    expect(parts.lines[3]).toEqual([pt(10, 20), pt(10, 18.75)]);
  });

  it("puts the internal vertical at the first column's width, not at half the table", () => {
    // ⚠ With equal columns these two answers coincide, which is why the fixture's
    // do not: 3 is the first width and 4 would be half of 8.
    const parts = tableParts(fixture(), STYLE);
    expect(parts.lines[4]).toEqual([pt(13, 20), pt(13, 18.75)]);
  });

  it("gives a ONE-CELL table a rectangle, which is four lines", () => {
    const one = { ...makeTable("T", pt(0, 0), 1, 1, "0"), hasTitle: false, hasHeader: false };
    expect(tableParts(one, STYLE).lines).toHaveLength(4);
  });

  it("turns with the table's ROTATION", () => {
    const parts = tableParts(fixture({ rotation: Math.PI / 2 }), STYLE);
    const [a, b] = parts.lines[0];
    expect(a.x).toBeCloseTo(10, 12);
    expect(a.y).toBeCloseTo(20, 12);
    // The top edge runs along the table's own X, which at 90° is the world +Y.
    expect(b.x).toBeCloseTo(10, 12);
    expect(b.y).toBeCloseTo(28, 12);
  });
});

describe("a cell is a TEXT", () => {
  it("produces one text per NON-EMPTY cell, and none for the empty ones", () => {
    // Three of the fixture's four cells have content. An empty cell producing a
    // text would put an invisible, unpickable entity in every plot and DXF.
    const parts = tableParts(fixture(), STYLE);
    expect(parts.texts).toHaveLength(3);
    expect(parts.texts.map((t) => t.content)).toEqual(["TITLE", "a", "b"]);
  });

  it("gives every text a SYNTHETIC id naming its cell", () => {
    const parts = tableParts(fixture(), STYLE);
    expect(parts.texts.map((t) => t.id)).toEqual(["T#A1", "T#A2", "T#B2"]);
  });

  it("wraps to the COLUMN less its margins, so a long value cannot leave the cell", () => {
    const parts = tableParts(fixture(), STYLE);
    const inA = parts.texts.find((t) => t.id === "T#A1")!;
    expect(inA.wrapWidth).toBeCloseTo(3 - 2 * STYLE.data.marginX, 12);
    const inB = parts.texts.find((t) => t.id === "T#B2")!;
    // ⚠ The SECOND column's width, not the first's — the two differ here for
    // exactly this assertion.
    expect(inB.wrapWidth).toBeCloseTo(5 - 2 * STYLE.data.marginX, 12);
  });

  it("inherits the TABLE's appearance rather than the layer default", () => {
    // §8.12: the grid carries no appearance of its own, and neither does the
    // text — one entity, one colour. `makeText` seeds ByLayer, so without the
    // inheritance a red table would draw black text.
    const parts = tableParts(fixture({ color: "#ff0000", linetype: "DASHED" }), STYLE);
    expect(parts.texts.every((t) => t.color === "#ff0000")).toBe(true);
    expect(tableGridEntities(fixture({ color: "#ff0000" }), parts.lines).every(
      (l) => l.color === "#ff0000",
    )).toBe(true);
  });

  it("carries the table's LAYER onto every part", () => {
    const parts = tableParts(fixture({ layerId: "Notes" }), STYLE);
    expect(parts.texts.every((t) => t.layerId === "Notes")).toBe(true);
  });
});

describe("where a cell's text sits", () => {
  const at = (e: TableEntity, id: string) =>
    tableParts(e, STYLE).texts.find((t) => t.id === id)!;

  it("insets a LEFT-aligned cell by the margin", () => {
    const e = fixture();
    const t = at(e, "T#A1");
    expect(t.hAlign).toBe("left");
    expect(t.at.x).toBeCloseTo(10 + STYLE.data.marginX, 12);
  });

  it("puts a CENTRED cell at the column's middle, taking no margin at all", () => {
    // ⚠ A centred string is centred in the CELL, not in the cell less its
    // padding — the two are the same number only when the margins are equal,
    // which they are, so the assertion is about the column's own centre: 10 +
    // 3/2, which no margin arithmetic produces.
    const centred: TableStyle = { ...STYLE, data: { ...STYLE.data, hAlign: "center" } };
    const t = tableParts(fixture(), centred).texts.find((x) => x.id === "T#A1")!;
    expect(t.hAlign).toBe("center");
    expect(t.at.x).toBeCloseTo(11.5, 12);
  });

  it("insets a RIGHT-aligned cell from its own right edge", () => {
    const right: TableStyle = { ...STYLE, data: { ...STYLE.data, hAlign: "right" } };
    const t = tableParts(fixture(), right).texts.find((x) => x.id === "T#B2")!;
    // Column B spans 13 to 18; the anchor is the right edge less the margin.
    expect(t.at.x).toBeCloseTo(18 - STYLE.data.marginX, 12);
  });

  it("centres vertically in the ROW, using that row's own height", () => {
    // Row 2 spans y = 19.5 down to 18.75, so its middle is 19.125. ⚠ Row 1's
    // middle would be 19.75 and the table's would be 19.375 — three different
    // numbers, which is what the unequal row heights are for.
    const t = at(fixture(), "T#A2");
    expect(t.vAlign).toBe("middle");
    expect(t.at.y).toBeCloseTo(19.125, 12);
  });

  it("reads `baseline` as `bottom`, since the cell is what places the text", () => {
    const base: TableStyle = { ...STYLE, data: { ...STYLE.data, vAlign: "baseline" } };
    const t = tableParts(fixture(), base).texts.find((x) => x.id === "T#A1")!;
    expect(t.vAlign).toBe("bottom");
  });

  it("places a cell of a ROTATED table in the table's frame, and rotates its glyphs", () => {
    const e = fixture({ rotation: Math.PI / 2 });
    const t = tableParts(e, STYLE).texts.find((x) => x.id === "T#A1")!;
    expect(t.rotation).toBeCloseTo(Math.PI / 2, 12);
    // The anchor is margin along the table's X (world +Y) and half a row down
    // the table's Y (world +X).
    expect(t.at.x).toBeCloseTo(0.25 + 10, 12);
    expect(t.at.y).toBeCloseTo(20 + STYLE.data.marginX, 12);
  });
});

describe("the tiers reach the text", () => {
  it("draws the title row at the TITLE height and the rest at the data height", () => {
    const e = fixture({ hasTitle: true, hasHeader: false });
    const parts = tableParts(e, STYLE);
    expect(parts.texts.find((t) => t.id === "T#A1")!.height).toBe(STYLE.title.height);
    expect(parts.texts.find((t) => t.id === "T#A2")!.height).toBe(STYLE.data.height);
  });

  it("lets a per-cell override beat its tier, all the way to the produced text", () => {
    // The resolution is tested in `tableEntity.test.ts`; this is the claim that
    // it actually REACHES what is drawn, which is a different one.
    const e = fixture({ overrides: { A2: { height: 9, hAlign: "right" } } });
    const t = tableParts(e, STYLE).texts.find((x) => x.id === "T#A2")!;
    expect(t.height).toBe(9);
    expect(t.hAlign).toBe("right");
  });

  it("uses the tier's TEXT STYLE, so a title can be in another font", () => {
    const styled: TableStyle = { ...STYLE, title: { ...STYLE.title, textStyleId: "Fancy" } };
    const e = fixture({ hasTitle: true });
    const parts = tableParts(e, styled);
    expect(parts.texts.find((t) => t.id === "T#A1")!.styleId).toBe("Fancy");
    expect(parts.texts.find((t) => t.id === "T#A2")!.styleId).toBe(STYLE.data.textStyleId);
  });
});

describe("§8.12's MINIMUM row height", () => {
  it("leaves a row alone when its text fits", () => {
    const e = fixture({ rowHeights: [5, 5] });
    expect(tableDrawnHeights(e, STYLE)).toBeUndefined();
  });

  it("grows a row that its own text does not fit in", () => {
    const e = fixture({ rowHeights: [0.01, 0.01] });
    const drawn = tableDrawnHeights(e, STYLE)!;
    expect(drawn).toBeDefined();
    expect(drawn[0]).toBeGreaterThan(0.01);
    expect(drawn[0]).toBeCloseTo(requiredRowHeight(e, STYLE, 0), 12);
  });

  it("grows it further when the text WRAPS to more lines", () => {
    // ⚠ The assertion that makes this about wrapping rather than about height:
    // the same string in a NARROWER column needs a taller row. A fixture with one
    // column width could not tell "it measured the text" from "it wrapped it".
    const short = fixture({ cells: [["a word or two here", ""], ["", ""]], colWidths: [8, 5] });
    const narrow = { ...short, colWidths: [1, 5] };
    expect(requiredRowHeight(narrow, STYLE, 0)).toBeGreaterThan(
      requiredRowHeight(short, STYLE, 0),
    );
  });

  it("is UNDEFINED rather than a copy of the authored heights when nothing grew", () => {
    // §8.12's sparse rule: an ordinary table carries no cache field at all.
    // Returning the same numbers back would satisfy every drawing assertion and
    // put an array in every file.
    const e = fixture({ rowHeights: [5, 5] });
    expect(Object.keys({ ...e, drawnHeights: tableDrawnHeights(e, STYLE) })).toContain(
      "drawnHeights",
    );
    expect(tableDrawnHeights(e, STYLE)).toBeUndefined();
  });

  it("includes the tier's VERTICAL MARGINS in what a row needs", () => {
    // ⚠ A MUTATION SURVIVOR, and a missing assertion rather than a missing case:
    // "the row grew" and "the row grew by the text plus its padding" are
    // different claims, and only the first was made — so dropping `2 *
    // marginY` from the measurement changed no test. Asserted as a DIFFERENCE
    // between two styles, which pins the margin without restating the text
    // estimator's constants.
    const e = fixture({ cells: [["x", ""], ["", ""]] });
    const roomy: TableStyle = { ...STYLE, data: { ...STYLE.data, marginY: STYLE.data.marginY + 0.5 } };
    expect(requiredRowHeight(e, roomy, 0)).toBeCloseTo(requiredRowHeight(e, STYLE, 0) + 1, 9);
  });

  it("measures an EMPTY row as needing nothing", () => {
    const e = fixture({ cells: [["", ""], ["", ""]] });
    expect(requiredRowHeight(e, STYLE, 0)).toBe(0);
  });

  it("applies the minimum in the WALK even when the cache is stale", () => {
    // ⚠ The reason the walk computes rather than reading `drawnHeights`: an
    // annotative table is drawn through a SCALED style whose bigger text may need
    // more room than the cache — derived at the drawing's own scale — knows
    // about. A cache that is too SHORT must not clip the text.
    const e = fixture({ rowHeights: [0.01, 0.01], drawnHeights: [0.01, 0.01] });
    const parts = tableParts(e, STYLE);
    expect(parts.rowHeights[0]).toBeGreaterThan(0.01);
  });
});

describe("§8.12's MERGED CELLS", () => {
  /** A 2×2 whose top row is one merged cell. */
  const titled = (): TableEntity => ({
    ...fixture(),
    cells: [
      ["DOOR SCHEDULE", ""],
      ["a", "b"],
    ],
    merges: { A1: { cols: 2, rows: 1 } },
  });

  it("draws NO grid line through the merge", () => {
    // The unmerged fixture is 6 lines: 3 horizontals × 1 run and 3 verticals × 1
    // run. Merging A1:B1 breaks the middle vertical, which no longer runs the
    // full height — it becomes ONE segment across row 2 instead of the full span.
    // The count stays 6; what changes is where the middle vertical starts.
    const parts = tableParts(titled(), STYLE);
    const middle = parts.lines.filter(
      (l) => Math.abs(l[0].x - 13) < 1e-9 && Math.abs(l[1].x - 13) < 1e-9,
    );
    expect(middle).toHaveLength(1);
    // It starts at the row-1/row-2 boundary, not at the top of the table.
    expect(middle[0][0].y).toBeCloseTo(19.5, 9);
    expect(middle[0][1].y).toBeCloseTo(18.75, 9);
  });

  it("still draws the OUTER edges, which no merge can reach across", () => {
    const parts = tableParts(titled(), STYLE);
    const top = parts.lines.find((l) => l[0].y === 20 && l[1].y === 20)!;
    expect(top[0].x).toBe(10);
    expect(top[1].x).toBe(18);
  });

  it("RE-JOINS collinear runs, so an unmerged table is unchanged", () => {
    // ⚠ The assertion that keeps the file honest rather than the picture: without
    // re-joining, a 2×2 exports as one short LINE per cell edge — 12 of them —
    // instead of 6. The picture is identical and the DXF is twice the size.
    expect(tableParts(fixture(), STYLE).lines).toHaveLength(6);
  });

  it("breaks a HORIZONTAL boundary for a vertical merge", () => {
    const tall: TableEntity = { ...fixture(), merges: { A1: { cols: 1, rows: 2 } } };
    const parts = tableParts(tall, STYLE);
    // The middle horizontal at y = 19.5 now spans only column B.
    const middle = parts.lines.filter(
      (l) => Math.abs(l[0].y - 19.5) < 1e-9 && Math.abs(l[1].y - 19.5) < 1e-9,
    );
    expect(middle).toHaveLength(1);
    expect(middle[0][0].x).toBeCloseTo(13, 9);
    expect(middle[0][1].x).toBeCloseTo(18, 9);
  });

  it("produces ONE text for the merge, and none for the covered cell", () => {
    const parts = tableParts(titled(), STYLE);
    expect(parts.texts.map((t) => t.id)).toEqual(["T#A1", "T#A2", "T#B2"]);
  });

  it("keeps a covered cell's TEXT in the model, so unmerging gives it back", () => {
    // §8.12 keeps it deliberately — the opposite of §9's VPCLIP, which consumes,
    // because nothing here becomes ambiguous: a covered cell has no ink and no
    // pick, so keeping it costs nothing and makes the operation reversible.
    const withText: TableEntity = {
      ...titled(),
      cells: [
        ["DOOR SCHEDULE", "hidden"],
        ["a", "b"],
      ],
    };
    expect(tableParts(withText, STYLE).texts.map((t) => t.content)).not.toContain("hidden");
    expect(withText.cells[0][1]).toBe("hidden");
  });

  it("centres the merged text across the WHOLE span, not its first column", () => {
    // ⚠ Column A is 3 wide and B is 5, so the span's centre (14) is a different
    // number from column A's centre (11.5) and from the table's own midpoint by
    // area — a fixture with equal columns could not tell them apart.
    const centred: TableStyle = { ...STYLE, data: { ...STYLE.data, hAlign: "center" } };
    const t = tableParts(titled(), centred).texts.find((x) => x.id === "T#A1")!;
    expect(t.at.x).toBeCloseTo(14, 9);
  });

  it("wraps the merged text to the whole span's width", () => {
    const t = tableParts(titled(), STYLE).texts.find((x) => x.id === "T#A1")!;
    expect(t.wrapWidth).toBeCloseTo(8 - 2 * STYLE.data.marginX, 9);
  });

  it("centres a VERTICALLY merged cell over the whole span's height", () => {
    // ⚠ TWO MUTATION SURVIVORS CAME FROM ONE GAP: every merge fixture in this
    // file was one-dimensional — `cols: 2, rows: 1` or `cols: 1, rows: 2` — so
    // the walk's merged HEIGHT and merged WIDTH were never both exercised, and
    // reading either from the anchor's own row or column changed no answer. It is
    // the "only one of two similar axes tested" trap for the third time here.
    const tall: TableEntity = {
      ...fixture(),
      cells: [["SPANS", ""], ["", "b"]],
      merges: { A1: { cols: 1, rows: 2 } },
    };
    const t = tableParts(tall, STYLE).texts.find((x) => x.id === "T#A1")!;
    // Rows are 0.5 and 0.75, so the span's middle is 0.625 below the top — which
    // is neither row 1's middle (0.25) nor row 2's (0.875).
    expect(t.at.y).toBeCloseTo(20 - 0.625, 9);
  });

  it("measures a HORIZONTALLY merged cell's height against the span's WIDTH", () => {
    // The other half of the same gap: the same string in a merged pair of columns
    // wraps to fewer lines than in one, so it needs a SHORTER row. A fixture
    // merging only rows could never tell.
    const long = "a value long enough to wrap in one column but not in two";
    const one: TableEntity = { ...fixture(), cells: [[long, ""], ["", ""]] };
    const wide: TableEntity = { ...one, merges: { A1: { cols: 2, rows: 1 } } };
    expect(cellRequiredHeight(wide, STYLE, 0, 0)).toBeLessThan(
      cellRequiredHeight(one, STYLE, 0, 0),
    );
  });

  it("gives a vertical span's shortfall to its LAST row", () => {
    // §8.12: the requirement is checked against the SUM of the rows covered, and
    // any shortfall lands on the last — the anchor's row is the one a drafter
    // sized deliberately.
    const tall: TableEntity = {
      ...fixture(),
      rowHeights: [0.5, 0.01],
      cells: [["a long value that needs more than these two rows give it", ""], ["", ""]],
      merges: { A1: { cols: 1, rows: 2 } },
    };
    const drawn = tableDrawnHeights(tall, STYLE)!;
    expect(drawn[0]).toBe(0.5);
    expect(drawn[1]).toBeGreaterThan(0.01);
  });

  it("does NOT make every row of a tall merge hold the whole text", () => {
    // The trap the row-loop skip exists for: counting a spanning cell in each of
    // its rows would make a two-row merge twice as tall as its text needs.
    const tall: TableEntity = {
      ...fixture(),
      rowHeights: [0.01, 0.01],
      cells: [["one line", ""], ["", ""]],
      merges: { A1: { cols: 1, rows: 2 } },
    };
    const drawn = tableDrawnHeights(tall, STYLE)!;
    const need = requiredRowHeight({ ...tall, merges: undefined }, STYLE, 0);
    expect(drawn[0] + drawn[1]).toBeCloseTo(need, 9);
  });
});
