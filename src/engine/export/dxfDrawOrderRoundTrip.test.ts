import { describe, expect, test } from "vitest";
import { exportDxf as exportAny } from "./dxf";
import { importDxf } from "../../io/dxfImport";
import { Drawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { inDrawOrder } from "../scene/drawOrder";
import type { Entity } from "../scene/entity";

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
 * ⚠⚠ **DRAFT'S OWN DXF ROUND TRIP MUST NOT LOSE THE DRAW ORDER.**
 *
 * `order` arrived on 2026-08-13 and the importer learned to read DXF's
 * `SORTENTSTABLE` the same day. **The writer was the half nobody had looked at**
 * — which is precisely how ATTDEF broke, "writer at both ends".
 *
 * ## Why there is no SORTENTSTABLE in the output
 *
 * `exportDxf` targets **R12**, and `SORTENTSTABLE` is an R13+ object. R12 has no
 * draw-order record at all: **a reader draws entities in the order the file
 * lists them.** So the order is expressed by WRITING IN PAINT ORDER, which costs
 * nothing and is the only thing R12 can say. Emitting a table would produce a
 * file R12 readers cannot parse, to carry information the format already has a
 * place for.
 *
 * ⚠ It also closes the same storage-vs-paint gap `serialize` had: the two
 * diverge as soon as an entity is erased and restored, which is what undo does.
 */


function drawingOf(n: number): Drawing {
  const d = new Drawing("d", "d");
  for (let i = 0; i < n; i++) {
    d.add(makeLine(`e${i}`, { x: 0, y: i }, { x: 10, y: i }, "0"));
  }
  return d;
}

/** Round trip through DXF, and report the imported paint order by geometry. */
function roundTrip(d: Drawing): number[] {
  let n = 0;
  const res = importDxf(exportDxf(d).text, () => `r${n++}`);
  const arrival = new Map(res.entities.map((e, i) => [e.id, i]));
  const painted = inDrawOrder(res.entities, (id) => arrival.get(id) ?? Number.MAX_SAFE_INTEGER);
  // The lines are identified by their Y, which survives the trip; ids do not.
  return painted.map((e) => Math.round((e as Extract<Entity, { type: "line" }>).a.y));
}

/** The same reading, taken from the source drawing. */
function before(d: Drawing): number[] {
  return d
    .modelSpace()
    .ordered()
    .map((e) => Math.round((e as Extract<Entity, { type: "line" }>).a.y));
}

describe("the stacking survives Draft's own writer and reader", () => {
  test("an untouched drawing round-trips in the order it was drawn", () => {
    const d = drawingOf(12);
    expect(roundTrip(d)).toEqual(before(d));
  });

  test("⚠⚠ and so does one that DRAWORDER has rearranged", () => {
    // The case the feature exists for. Without the fix the export wrote storage
    // order, so the drawing came back stacked as it was authored rather than as
    // the drafter left it — and looked entirely reasonable.
    const d = drawingOf(12);
    d.modelSpace().put({ ...d.modelSpace().get("e0")!, order: 5 }); // to the front
    d.modelSpace().put({ ...d.modelSpace().get("e11")!, order: -5 }); // to the back
    const expected = before(d);
    // Sanity: the rearrangement really did change the order, or this test would
    // pass against an export that ignored `order` entirely.
    expect(expected).not.toEqual(drawingOf(12).modelSpace().ordered().map((e) =>
      Math.round((e as Extract<Entity, { type: "line" }>).a.y),
    ));
    expect(roundTrip(d)).toEqual(expected);
  });

  test("⚠⚠ and one that has been ERASED and UNDONE", () => {
    // Storage order and paint order agree until an entity is removed and put
    // back. That is what undo does, and it is the case that made `serialize`'s
    // teeth check fail to fail — so it gets its own test here too.
    const d = drawingOf(12);
    const victim = d.modelSpace().get("e3")!;
    d.modelSpace().remove(["e3"]);
    d.modelSpace().put(victim);

    const expected = before(d);
    expect(expected[3]).toBe(3); // the undo restored it to the middle
    expect(roundTrip(d)).toEqual(expected);
  });

  test("⚠ the export writes no SORTENTSTABLE, because R12 has no such object", () => {
    // The order is in the RECORD ORDER. A table here would be a file R12 readers
    // cannot parse, carrying something the format already expresses.
    const { text } = exportDxf(drawingOf(4));
    expect(text).not.toContain("SORTENTSTABLE");
    expect(text).not.toContain("AcDbSortentsTable");
  });
});
