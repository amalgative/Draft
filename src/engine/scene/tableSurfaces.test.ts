import { describe, expect, it } from "vitest";
import { pt } from "../geometry/vec";
import { tableCorners } from "./tableEntity";
import { Drawing } from "./drawing";
import { entityBounds, flatten, gripPoints, hitTest, intersectsBox } from "./entity";
import { applyGripStretch, gripRoles } from "../geometry/gripEdit";
import { mirrorEntity, rotateEntity, scaleEntity, translateEntity } from "../geometry/transform";
import { characteristicPoints, DEFAULT_SNAPS } from "../snap/snap";
import { canBeAnnotative } from "./annotative";
import { offsetEntity } from "../geometry/offset";
import { trimEntity } from "../geometry/trim";
import { editableFields } from "./properties";
import { exportDxf as exportAny } from "../export/dxf";
import { deserialize, serialize } from "../../io/amdr";
import { makeTable, withCellText } from "../../commands/draw/tableCommands";
import type { TableEntity } from "./entity";

/**
 * ⚠⚠ **Pinned to R12, because that is what this file is ABOUT.** `exportDxf`'s
 * default moved to R2000 on 2026-08-30 (spec.md §13.2), and every assertion
 * below describes an R12 output — the POLYLINE a spline becomes, the exploded
 * hatch, the lineweight loss. Letting them follow the default would not have
 * tested the new version; it would have deleted the old one's coverage and
 * called the deletion a pass.
 */
const exportDxf = (drawing: Parameters<typeof exportAny>[0]) => exportAny(drawing, "R12");


/**
 * A TABLE at every surface an entity has to reach (spec.md §8.12).
 *
 * ⚠ **This suite exists because a new entity type reaching only SOME of them is
 * this project's most expensive recurring defect**: every solid had bounds,
 * picking and snapping working while drawing nothing at all, for two months. The
 * entity union's exhaustive switches catch the ones the compiler can see; this
 * catches the rest, and asks of each one whether the answer is the RIGHT answer
 * rather than merely a present one.
 */

/** A 2×2 table with unequal columns and rows, anchored away from the origin. */
function fixture(over: Partial<TableEntity> = {}): TableEntity {
  return {
    ...makeTable("T", pt(10, 20), 2, 2, "0"),
    colWidths: [3, 5],
    rowHeights: [0.5, 0.75],
    cells: [
      ["a", "b"],
      ["c", "d"],
    ],
    hasTitle: false,
    hasHeader: false,
    ...over,
  };
}

describe("bounds", () => {
  it("is the outline: anchor, plus the widths across and the heights DOWN", () => {
    expect(entityBounds(fixture())).toEqual({ minX: 10, minY: 18.75, maxX: 18, maxY: 20 });
  });

  it("grows with the DRAWN heights, so a wrapped cell is inside its own bounds", () => {
    const e = fixture({ drawnHeights: [0.5, 4] });
    expect(entityBounds(e).minY).toBe(15.5);
  });

  it("transforms all FOUR corners when the table is rotated", () => {
    // ⚠ A rotated rectangle's axis-aligned bounds are not derivable from two
    // OPPOSITE corners — the same reason text transforms all four. Asserted as a
    // property rather than as a number: every corner is inside the box, and the
    // box touches one on each side. An implementation using only the anchor and
    // the far corner passes the containment half and fails the tightness half.
    //
    // (An earlier version of this test asserted the box was WIDER than the
    // table, which is simply false — at 45° an 8 × 1.25 rectangle projects to
    // 6.54 across. The wrong assertion would have passed against a correct
    // implementation and a broken one alike.)
    const e = fixture({ rotation: Math.PI / 4 });
    const b = entityBounds(e);
    const corners = tableCorners(e);
    for (const c of corners) {
      expect(c.x).toBeGreaterThanOrEqual(b.minX - 1e-9);
      expect(c.x).toBeLessThanOrEqual(b.maxX + 1e-9);
      expect(c.y).toBeGreaterThanOrEqual(b.minY - 1e-9);
      expect(c.y).toBeLessThanOrEqual(b.maxY + 1e-9);
    }
    expect(Math.min(...corners.map((c) => c.x))).toBeCloseTo(b.minX, 12);
    expect(Math.max(...corners.map((c) => c.y))).toBeCloseTo(b.maxY, 12);
    // And the box is genuinely NOT the unrotated one, so the case is not vacuous.
    expect(b.maxX - b.minX).not.toBeCloseTo(8, 6);
  });
});

describe("picking", () => {
  it("takes a click in the INTERIOR, not only on a grid line", () => {
    // §8.12: a table picks by its whole outline including the interior, the way
    // text picks by its box — clicking the white space inside a schedule must
    // select it.
    expect(hitTest(fixture(), pt(12, 19.5), 0.01)).toBe(true);
  });

  it("refuses a click outside it", () => {
    expect(hitTest(fixture(), pt(19, 19.5), 0.01)).toBe(false);
    expect(hitTest(fixture(), pt(12, 21), 0.01)).toBe(false);
  });

  it("picks a ROTATED table in its OWN frame, not by its axis-aligned box", () => {
    // ⚠ The assertion that tells a frame-aware hit test from a bounds test: this
    // point is inside the rotated table's bounding box and outside the table.
    const e = fixture({ rotation: Math.PI / 4 });
    const b = entityBounds(e);
    const corner = pt(b.minX + 0.05, b.minY + 0.05);
    expect(hitTest(e, corner, 0.01)).toBe(false);
    // And a point genuinely inside it is still taken.
    expect(hitTest(e, pt(10.5, 19.8), 0.01)).toBe(true);
  });

  it("is caught by a marquee that overlaps it", () => {
    expect(intersectsBox(fixture(), { minX: 9, minY: 19, maxX: 11, maxY: 21 })).toBe(true);
    expect(intersectsBox(fixture(), { minX: 30, minY: 30, maxX: 40, maxY: 40 })).toBe(false);
  });

  it("offers NO path to trim, fillet, join or the hatch walker", () => {
    // §8.12: a table is annotation, so its grid lines are not geometry to cut —
    // the rule text and dimensions already follow.
    expect(flatten(fixture(), 0.01)).toEqual([]);
    expect(trimEntity(fixture(), [], pt(12, 19.5), () => "X").kind).toBe("none");
    expect(offsetEntity(fixture(), 1, pt(12, 19.5)).ok).toBe(false);
  });
});

describe("snapping (§2.5, §8.12)", () => {
  const kinds = (e: TableEntity) => characteristicPoints(e, DEFAULT_SNAPS).map((c) => c.kind);

  it("offers its INSERTION POINT, which is what a schedule is aligned by", () => {
    expect(kinds(fixture())).toContain("insert");
  });

  it("offers NOTHING from its grid lines", () => {
    // ⚠ A table's grid is the densest set of endpoints and intersections in a
    // drawing, and every one of them is annotation — snapping to them is how a
    // drawing acquires measurements of its own labels. The vacuity guard: the
    // insertion point IS offered, so an empty list would not prove this.
    const all = kinds(fixture());
    expect(all).toEqual(["insert"]);
    expect(all).not.toContain("endpoint");
    expect(all).not.toContain("intersection");
  });
});

describe("the transforms", () => {
  it("moves by the anchor alone", () => {
    const e = translateEntity(fixture(), 5, -2) as TableEntity;
    expect(e.at).toEqual(pt(15, 18));
    expect(e.colWidths).toEqual([3, 5]);
  });

  it("rotates the anchor AND the frame, so the table stays a table", () => {
    const e = rotateEntity(fixture(), pt(10, 20), Math.PI / 2) as TableEntity;
    expect(e.rotation).toBeCloseTo(Math.PI / 2, 12);
    expect(e.at.x).toBeCloseTo(10, 12);
  });

  it("SCALES the grid and leaves the text height alone", () => {
    // ⚠ This follows the DIMENSION rather than the text beside it, and the two
    // precedents genuinely disagree — a table's text heights live in its STYLE,
    // and a style's sizes belong to the sheet rather than to the model.
    const e = scaleEntity(fixture(), pt(0, 0), 2) as TableEntity;
    expect(e.colWidths).toEqual([6, 10]);
    expect(e.rowHeights).toEqual([1, 1.5]);
    expect(e.at).toEqual(pt(20, 40));
  });

  it("does NOT scale a per-cell height override, wherever the number is stored", () => {
    // The consequence of the rule above, and the one that would be easy to get
    // wrong: an override sits on the entity where scaling it is a one-liner, and
    // doing so would make one table scale two ways.
    const e = scaleEntity(fixture({ overrides: { A1: { height: 2 } } }), pt(0, 0), 2) as TableEntity;
    expect(e.overrides!.A1.height).toBe(2);
  });

  it("mirrors READABLE, keeping the frame in the left-to-right half", () => {
    // §6.5's rule for text, applied to the frame a table lays its cells out in.
    // Mirroring about a vertical axis leaves the rotation at 0 rather than at π.
    const e = mirrorEntity(fixture(), pt(0, 0), pt(0, 1)) as TableEntity;
    expect(e.at.x).toBe(-10);
    expect(Math.abs(e.rotation)).toBeLessThan(1e-9);
  });
});

describe("grips (§6.11, §8.12)", () => {
  it("keeps `gripRoles` index-aligned with `gripPoints`", () => {
    // The two arrays MUST agree or a drag silently applies the wrong mutation.
    const e = fixture();
    expect(gripRoles(e)).toHaveLength(gripPoints(e).length);
    // ⛔ Two columns and two rows now give TWO of each: the outer edges gained
    // handles. The LENGTH assertion above is the invariant; this list is what it
    // should contain.
    expect(gripRoles(e)).toEqual([
      "through",
      "columnEdge",
      "columnEdge",
      "rowEdge",
      "rowEdge",
    ]);
  });

  /**
   * ⛔⛔ **THE CAPABILITY THAT WAS REQUESTED, AND NOTHING ASSERTED IT.** The tests
   * around this one check the grip COUNT; these check that the outer handles
   * actually size the last column and the last row. A grab point on the ends
   * of the table, so the last row or column can be resized, was the
   * request, and before this it was false.
   */
  it("⛔ sizes the LAST column from the outer column grip", () => {
    // Grip 2 is the right edge. colWidths [3, 5], so the second column starts at
    // 3; dropping the edge at local x = 10 makes it 7 wide.
    const e = applyGripStretch(fixture(), 2, pt(20, 20)) as TableEntity;
    expect(e.colWidths[0], "the first column moved and should not have").toBe(3);
    expect(e.colWidths[1]).toBeCloseTo(7, 12);
  });

  it("⛔ sizes the LAST row from the outer row grip", () => {
    // Grip 4 is the bottom edge. rowHeights [0.5, 0.75], so the second row starts
    // 0.5 down; dropping at 2 down makes it 1.5 tall.
    const e = applyGripStretch(fixture(), 4, pt(10, 18)) as TableEntity;
    expect(e.rowHeights[0], "the first row moved and should not have").toBe(0.5);
    expect(e.rowHeights[1]).toBeCloseTo(1.5, 12);
  });

  it("moves the whole table from the anchor grip", () => {
    const e = applyGripStretch(fixture(), 0, pt(12, 22)) as TableEntity;
    expect(e.at).toEqual(pt(12, 22));
  });

  it("sets the column's width from where the COLUMN grip is dropped", () => {
    // The boundary goes where it is dragged (§8.12), and the columns beyond it
    // are carried along — so the second column's width is untouched and the
    // table's overall width changes.
    const e = applyGripStretch(fixture(), 1, pt(14.5, 20)) as TableEntity;
    expect(e.colWidths[0]).toBeCloseTo(4.5, 12);
    expect(e.colWidths[1]).toBe(5);
  });

  it("sets the row's height from where the ROW grip is dropped", () => {
    // ⚠ Grip 3, not 2. The column run is `colWidths.length` long now that the
    // outer edge has a handle, so every row index shifted by one — the offset in
    // `applyGripStretch` moved with it and this is what proves they agree.
    const e = applyGripStretch(fixture(), 3, pt(10, 19.3)) as TableEntity;
    expect(e.rowHeights[0]).toBeCloseTo(0.7, 12);
    expect(e.rowHeights[1]).toBe(0.75);
  });

  it("reads the drop in the TABLE's frame, so a rotated table widens along itself", () => {
    // ⚠ Dragging in world X on a table rotated 90° must change nothing about the
    // column — the width is measured along the table's own axis.
    const e = fixture({ rotation: Math.PI / 2 });
    const dropped = applyGripStretch(e, 1, pt(10, 24.5)) as TableEntity;
    expect(dropped.colWidths[0]).toBeCloseTo(4.5, 12);
  });

  it("REFUSES a drag that would invert a column rather than clamping it", () => {
    // Null means "not committed". A zero-width column is a grid line drawn on
    // top of another, which is §9's VPCLIP trap — two objects on one outline —
    // happening inside a single entity.
    expect(applyGripStretch(fixture(), 1, pt(10, 20))).toBeNull();
    expect(applyGripStretch(fixture(), 1, pt(8, 20))).toBeNull();
    expect(applyGripStretch(fixture(), 2, pt(10, 20.5))).toBeNull();
  });

  it("drops the cached heights when a row is dragged, so the minimum re-applies", () => {
    // Dragging a row SHORTER than its own text must put it back where the text
    // needs it rather than cutting the text off — which is what re-deriving the
    // cache does. The field going away is what asks for that.
    const e = applyGripStretch(fixture({ drawnHeights: [2, 2] }), 3, pt(10, 19.3)) as TableEntity;
    expect(e.drawnHeights).toBeUndefined();
  });
});

describe("the Properties rows (§14 gap 8)", () => {
  it("offers position, rotation and the two tier switches", () => {
    expect(editableFields(fixture()).map((f) => f.label)).toEqual([
      "X",
      "Y",
      "Rotation",
      "Title row",
      "Header row",
    ]);
  });

  it("switches a tier on with a real boolean rather than a sparse one", () => {
    // ⚠ NOT `sparseToggle`: `hasTitle` is a required field, and writing
    // `undefined` for "off" would put a table in the drawing its own type says
    // cannot exist.
    const row = editableFields(fixture()).find((f) => f.label === "Title row")!;
    expect(row.kind).toBe("toggle");
    const off = row.kind === "toggle" ? (row.set(fixture({ hasTitle: true }), false) as TableEntity) : null;
    expect(off!.hasTitle).toBe(false);
    expect(Object.keys(off!)).toContain("hasTitle");
  });
});

describe("annotative scaling (§8.8)", () => {
  it("is annotative, because its widths and heights are PAPER lengths", () => {
    expect(canBeAnnotative(fixture())).toBe(true);
  });
});

describe("through the Drawing", () => {
  it("caches the drawn heights the moment a table is added", () => {
    // `derive` runs before indexing, so a freshly added table is measured — the
    // reason a block reference, an array, a dimension and a hatch each have an
    // arm there. Without it a table would be indexed at its authored height and
    // be unpickable over the part of it that had grown.
    const d = new Drawing("d1", "Schedule");
    d.add(fixture({ rowHeights: [0.01, 0.01] }));
    const stored = d.get("T") as TableEntity;
    expect(stored.drawnHeights).toBeDefined();
    expect(stored.drawnHeights![0]).toBeGreaterThan(0.01);
  });

  it("re-measures every table when the STYLE changes", () => {
    // §8.12: "editing the style updates every table using it" — and for a table
    // that is a claim about GEOMETRY. A bigger tier height makes rows taller, so
    // a table left un-derived would be drawn at one size and picked at another.
    const d = new Drawing("d1", "Schedule");
    d.add(fixture({ rowHeights: [0.01, 0.01] }));
    const before = (d.get("T") as TableEntity).drawnHeights![0];
    const style = d.tableStyles()[0];
    d.updateTableStyle(style.id, { data: { ...style.data, height: style.data.height * 4 } });
    expect((d.get("T") as TableEntity).drawnHeights![0]).toBeGreaterThan(before);
  });

  it("keeps the cache in step when a cell's text changes", () => {
    const d = new Drawing("d1", "Schedule");
    d.add(fixture({ rowHeights: [0.01, 0.01] }));
    const grown = withCellText(d.get("T") as TableEntity, 0, 0, "a much longer value than before");
    d.replace(grown);
    const stored = d.get("T") as TableEntity;
    expect(stored.drawnHeights).toBeDefined();
    expect(stored.drawnHeights![0]).toBeGreaterThan(0.01);
  });
});

describe("files", () => {
  it("round-trips a table and its overrides through `.amdr`", () => {
    const d = new Drawing("d1", "Schedule");
    d.add(fixture({ overrides: { B2: { height: 9, hAlign: "right" } } }));
    const { drawing: back } = deserialize(JSON.parse(JSON.stringify(serialize(d))), "d2");
    const e = back.get("T") as TableEntity;
    expect(e.type).toBe("table");
    expect(e.cells).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(e.colWidths).toEqual([3, 5]);
    expect(e.overrides).toEqual({ B2: { height: 9, hAlign: "right" } });
  });

  it("round-trips the STYLE table, so a saved schedule reopens looking the same", () => {
    const d = new Drawing("d1", "Schedule");
    const style = d.tableStyles()[0];
    d.updateTableStyle(style.id, { title: { ...style.title, height: 1.75 } });
    const { drawing: back } = deserialize(JSON.parse(JSON.stringify(serialize(d))), "d2");
    expect(back.tableStyle(style.id).title.height).toBe(1.75);
  });

  it("opens a file written BEFORE tables existed, with the seeded style", () => {
    // §13.1's forward-compatibility rule: the field is optional, so a drawing
    // with no `tableStyles` key opens rather than refusing.
    const d = new Drawing("d1", "Schedule");
    const dto = JSON.parse(JSON.stringify(serialize(d))) as Record<string, unknown>;
    delete dto.tableStyles;
    const { drawing: back } = deserialize(dto, "d2");
    expect(back.tableStyles()).toHaveLength(1);
  });
});

describe("DXF (§13.2)", () => {
  it("EXPLODES a table to lines and text, and SAYS it did", () => {
    // R12 predates the format's TABLE entity by two decades, so the choice is between
    // lines-and-text and dropping the entity — and a schedule is READ, so a
    // reader who gets lines and text can read it. The degradation is reported
    // rather than left to be discovered.
    const d = new Drawing("d1", "Schedule");
    d.add(fixture());
    const out = exportDxf(d);
    expect(out.report.degraded.join(" ")).toContain("tables exported as their lines and text");
    // Six grid lines for a 2×2, and one TEXT per non-empty cell.
    const lines = out.text.match(/^LINE$/gm) ?? [];
    const texts = out.text.match(/^TEXT$/gm) ?? [];
    expect(lines).toHaveLength(6);
    expect(texts).toHaveLength(4);
  });

  it("writes the cell VALUES, not just the grid", () => {
    const d = new Drawing("d1", "Schedule");
    d.add(fixture({ cells: [["WIDTH", "HEIGHT"], ["900", "2100"]] }));
    const out = exportDxf(d);
    for (const value of ["WIDTH", "HEIGHT", "900", "2100"]) {
      expect(out.text).toContain(value);
    }
  });
});
