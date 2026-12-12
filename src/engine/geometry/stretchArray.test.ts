import { describe, expect, test } from "vitest";
import { boxCapture, stretchEntities, stretchEntity } from "./stretch";
import { arcMidpoint, pointOnArc } from "./arc";
import { dist, pt } from "./vec";
import {
  arcOf,
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  polylineSegments,
  type ArcEntity,
  type LineEntity,
  type PolylineEntity,
} from "../scene/entity";

const L = "0";
const v = (x: number, y: number, bulge = 0) => ({ x, y, bulge });

/** A box covering the RIGHT half of the plane beyond x = 5. */
const rightHalf = boxCapture({ minX: 5, minY: -100, maxX: 100, maxY: 100 });
/** A box covering everything. */
const everything = boxCapture({ minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 });

describe("STRETCH — the vertex-level rule", () => {
  test("only the captured endpoint moves; the other is anchored", () => {
    // THE property that separates STRETCH from MOVE.
    const line = makeLine("1", pt(0, 0), pt(10, 0), L) as LineEntity;
    const out = stretchEntity(line, rightHalf, 0, 4) as LineEntity;
    expect(out).toBeTruthy();
    expect(out.a).toEqual(pt(0, 0)); // outside the box — anchored
    expect(out.b).toEqual(pt(10, 4)); // inside — moved
  });

  test("an entity wholly inside the window translates entirely", () => {
    // Which is why a plain WINDOW selection degenerates to MOVE — correct
    // behaviour, not a bug (spec.md §6.6).
    const line = makeLine("1", pt(0, 0), pt(10, 0), L) as LineEntity;
    const out = stretchEntity(line, everything, 3, 4) as LineEntity;
    expect(out.a).toEqual(pt(3, 4));
    expect(out.b).toEqual(pt(13, 4));
    expect(dist(out.a, out.b)).toBeCloseTo(10, 9); // length preserved
  });

  test("an entity with nothing captured is left alone", () => {
    const line = makeLine("1", pt(0, 0), pt(1, 0), L);
    expect(stretchEntity(line, rightHalf, 5, 5)).toBeNull();
  });

  test("a zero delta changes nothing", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L);
    expect(stretchEntity(line, everything, 0, 0)).toBeNull();
  });

  test("a stretch that would collapse a line is refused", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L);
    // Drag the right end exactly onto the left one.
    expect(stretchEntity(line, rightHalf, -10, 0)).toBeNull();
  });
});

describe("STRETCH — fixed-ratio objects", () => {
  test("a circle moves only if its CENTRE is captured", () => {
    // Its quadrants are not stretchable vertices; changing the radius would be
    // SCALE, not STRETCH (spec.md §6.6).
    const circle = makeCircle("1", pt(0, 0), 8, L);
    // The box captures the +X quadrant at (8,0) but not the centre.
    expect(stretchEntity(circle, rightHalf, 0, 3)).toBeNull();
    // With the centre captured it translates, radius untouched.
    const out = stretchEntity(circle, everything, 2, 3);
    expect(out).toBeTruthy();
    expect(out).toMatchObject({ center: pt(2, 3), radius: 8 });
  });
});

describe("STRETCH — curvature is preserved through endpoint moves", () => {
  test("an arc keeps its bulge when one endpoint is dragged", () => {
    // spec.md §6.6: "maintain the mathematical curvature definition while
    // endpoints change". Bulge is tan(sweep/4) — a shape ratio, not a length — so
    // preserving it is exactly that, and makes arcs behave like polyline spans.
    const arc = makeArc(
      "1",
      { center: pt(5, 0), radius: 5, startAngle: Math.PI, endAngle: 0 },
      L,
    ) as ArcEntity;
    // Endpoints are (0,0) and (10,0); the box captures only (10,0).
    const out = stretchEntity(arc, rightHalf, 4, 0) as ArcEntity;
    expect(out).toBeTruthy();

    // The anchored end is still on the arc, the moved one is at its new place.
    expect(pointOnArc(arcOf(out), pt(0, 0), 1e-6)).toBe(true);
    expect(pointOnArc(arcOf(out), pt(14, 0), 1e-6)).toBe(true);
    // Wider chord with the same bulge means a proportionally larger radius.
    expect(out.radius).toBeCloseTo(7, 6);
    // Still bulging the same way.
    expect(Math.sign(arcMidpoint(arcOf(out)).y)).toBe(
      Math.sign(arcMidpoint(arcOf(arc)).y),
    );
  });

  test("an arc with neither endpoint captured moves only via its centre", () => {
    const arc = makeArc("1", { center: pt(0, 0), radius: 2, startAngle: 0, endAngle: 1 }, L);
    // A box far from both endpoints and the centre.
    const far = { minX: 50, minY: 50, maxX: 60, maxY: 60 };
    expect(stretchEntity(arc, boxCapture(far), 1, 1)).toBeNull();
  });

  test("a polyline moves only its captured vertices and keeps bulges", () => {
    const pl = makePolyline(
      "1",
      [v(0, 0), v(10, 0, 0.5), v(20, 0)],
      false,
      L,
    ) as PolylineEntity;
    const out = stretchEntity(pl, rightHalf, 0, 6) as PolylineEntity;
    expect(out).toBeTruthy();
    expect(out.vertices[0]).toEqual(v(0, 0)); // anchored
    expect(out.vertices[1]).toEqual(v(10, 6, 0.5)); // moved, bulge intact
    expect(out.vertices[2]).toEqual(v(20, 6)); // moved
    // The curved span is still curved.
    expect(polylineSegments(out)[1].arc).toBeTruthy();
  });

  test("a stretch collapsing a polyline span is refused", () => {
    // Would leave the neighbouring bulge arc undefined.
    const pl = makePolyline("1", [v(0, 0), v(10, 0, 0.5), v(20, 0)], false, L);
    const justV1 = { minX: 9, minY: -1, maxX: 11, maxY: 1 };
    expect(stretchEntity(pl, boxCapture(justV1), -10, 0)).toBeNull();
  });

  test("a closed polyline guards its wraparound span too", () => {
    const closed = makePolyline("1", [v(0, 0), v(10, 0), v(10, 10)], true, L);
    const justV0 = { minX: -1, minY: -1, maxX: 1, maxY: 1 };
    // Dragging vertex 0 onto vertex 2 collapses the CLOSING span.
    expect(stretchEntity(closed, boxCapture(justV0), 10, 10)).toBeNull();
  });
});

describe("stretchEntities", () => {
  test("returns only the entities that actually changed", () => {
    const touched = makeLine("1", pt(0, 0), pt(10, 0), L);
    const untouched = makeLine("2", pt(-50, -50), pt(-40, -50), L);
    const { before, after } = stretchEntities([touched, untouched], (e) =>
      stretchEntity(e, rightHalf, 0, 5),
    );
    expect(before.length).toBe(1);
    expect(after.length).toBe(1);
    expect(before[0].id).toBe("1");
  });

  test("pairs stay index-aligned for the set replacement", () => {
    const a = makeLine("1", pt(0, 0), pt(10, 0), L);
    const b = makeLine("2", pt(0, 5), pt(10, 5), L);
    const { before, after } = stretchEntities([a, b], (e) => stretchEntity(e, rightHalf, 0, 2));
    expect(before.map((e) => e.id)).toEqual(after.map((e) => e.id));
  });
});

/*
 * ARRAY's tests moved with the command (spec.md §6.10).
 *
 * What was here tested a COPY operation — how many clones it made, that they got
 * fresh ids, that the source cell was excluded. The associative array makes no
 * clones and does not exclude its source cell (the source is consumed and hidden,
 * so item zero is the one a drafter sees where the object used to be), which
 * makes two of those claims meaningless and the rest questions about placements.
 * They are asked as such in `scene/array.test.ts`: the full-circle-divides-by-
 * count rule, the partial-sweep-divides-by-gaps rule, negative spacing, and the
 * refusal of one by one all survive there, checked against the geometry instead
 * of against a list of copies.
 */
