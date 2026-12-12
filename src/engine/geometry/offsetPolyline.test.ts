import { describe, expect, test } from "vitest";
import { offsetPolyline, polylineOffsetDistance } from "./offsetPolyline";
import { dist, pt } from "./vec";
import { entityBounds, makePolyline, polylineSegments, type PolylineEntity } from "../scene/entity";

const L = "0";
const v = (x: number, y: number, bulge = 0) => ({ x, y, bulge });
const pl = (verts: ReturnType<typeof v>[], closed = false) =>
  makePolyline("1", verts, closed, L) as PolylineEntity;

/** Convenience: the offset polyline's vertices as [x, y] pairs, rounded. */
const coords = (p: PolylineEntity | null, dp = 6): [number, number][] =>
  (p?.vertices ?? []).map((q) => [
    Number(q.x.toFixed(dp)),
    Number(q.y.toFixed(dp)),
  ]);

describe("mitred corners — the reason this is not a per-vertex offset", () => {
  test("a right-angle corner mitres to the true intersection", () => {
    // THE discriminating case. Corner at (10,0) between a +X span and a +Y span,
    // offset 2 to the left of travel.
    //
    //   correct (mitre):        the offset lines y=2 and x=8 meet at (8, 2)
    //   naive per-vertex:       move the vertex along the AVERAGED normal
    //                           (−0.707, 0.707) × 2  →  (8.586, 1.414)
    //
    // Those differ by ~0.83 units, so this test cannot pass by accident.
    const source = pl([v(0, 0), v(10, 0), v(10, 10)]);
    const out = offsetPolyline(source, 2, pt(5, 5)); // pick left of the first span
    expect(out).toBeTruthy();
    expect(coords(out)).toEqual([
      [0, 2],
      [8, 2],
      [8, 10],
    ]);
  });

  test("an acute corner mitres far outside the averaged-normal position", () => {
    // A sharp corner exaggerates the difference: the mitre runs a long way out,
    // where an averaged normal barely moves. Blunt enough to stay INSIDE the
    // mitre limit — the test below is what happens past it.
    const source = pl([v(0, 0), v(10, 0), v(0, 6)]);
    const out = offsetPolyline(source, 1, pt(5, 5));
    expect(out).toBeTruthy();
    const corner = out!.vertices[1];
    // The mitred corner must be well beyond the source corner in +X.
    expect(corner.x).toBeGreaterThan(11);
  });

  test("a mitre past the LIMIT is bevelled instead of spiking", () => {
    // A 10° V. Offset outward by 1, the two offset arms meet 11.5 from the
    // vertex — pointing back past the geometry they came from. That is a spike,
    // not a join style: the true parallel curve there is an arc of radius 1.
    const a = (5 * Math.PI) / 180;
    const source = pl([
      v(100 * Math.cos(a), 100 * Math.sin(a)),
      v(0, 0),
      v(100 * Math.cos(a), -100 * Math.sin(a)),
    ]);
    const out = offsetPolyline(source, 1, pt(50, 10))!; // outside the V
    // Cut across rather than run out: no vertex is further from the apex than
    // the limit allows.
    for (const p of out.vertices) {
      if (p.x < 5) expect(Math.hypot(p.x, p.y)).toBeLessThan(4 + 1e-9);
    }
    // And the corner is a BEVEL — two vertices where a mitre would have one.
    expect(out.vertices).toHaveLength(4);
  });

  test("the limit is a MULTIPLE of the distance, not an absolute length", () => {
    // A 39° corner mitres to six times nothing in particular — but to THREE
    // times an offset of 2, which is inside the limit, and to six times an
    // offset of 1, which is not. An absolute limit would bevel both.
    const a = Math.asin(1 / 3); // interior half-angle: mitre = d / sin(a) = 3d
    const source = pl([
      v(100 * Math.cos(a), 100 * Math.sin(a)),
      v(0, 0),
      v(100 * Math.cos(a), -100 * Math.sin(a)),
    ]);
    // Picked OUTSIDE the V, which is the divergent side and the only one the
    // limit applies to at all.
    const wide = offsetPolyline(source, 2, pt(50, 30))!; // mitre 6, limit 8
    // Three vertices means the corner was MITRED, not cut; and the mitre sits
    // three offsets out, which is where the geometry says it should.
    expect(wide.vertices).toHaveLength(3);
    expect(Math.hypot(wide.vertices[1].x, wide.vertices[1].y)).toBeCloseTo(6, 6);
  });

  test("the CONCAVE side is not a spike and keeps its mitre", () => {
    // The same V offset INWARD really does move its apex 11.5 along the
    // bisector: that is the true parallel curve, not a runaway join. Capping it
    // would be the bug this limit exists to avoid causing.
    const a = (5 * Math.PI) / 180;
    const source = pl([
      v(100 * Math.cos(a), 100 * Math.sin(a)),
      v(0, 0),
      v(100 * Math.cos(a), -100 * Math.sin(a)),
    ]);
    const out = offsetPolyline(source, 1, pt(50, 0))!; // inside the V
    expect(out.vertices).toHaveLength(3);
    expect(out.vertices[1].x).toBeCloseTo(1 / Math.sin(a), 6);
  });

  test("a REFLEX corner offsets to the outside correctly", () => {
    // An L-shaped open polyline turning the other way. A per-vertex offset gets
    // convex corners roughly right and reflex ones visibly wrong, so this is the
    // case that separates the two approaches.
    const source = pl([v(0, 0), v(10, 0), v(10, -10)]);
    const out = offsetPolyline(source, 2, pt(5, 5)); // left of the first span
    expect(out).toBeTruthy();
    // Offset lines: y = 2, and x = 12 (left of travel for a −Y span is +X).
    expect(coords(out)).toEqual([
      [0, 2],
      [12, 2],
      [12, -10],
    ]);
  });
});

describe("closed polylines", () => {
  const square = () => pl([v(0, 0), v(10, 0), v(10, 10), v(0, 10)], true);

  test("offsetting a square outward grows it uniformly", () => {
    // Pick outside, to the right of the CCW travel direction.
    const out = offsetPolyline(square(), 2, pt(20, 5));
    expect(out).toBeTruthy();
    expect(out!.closed).toBe(true);
    expect(out!.vertices.length).toBe(4);
    const b = entityBounds(out!);
    expect(b.minX).toBeCloseTo(-2, 6);
    expect(b.minY).toBeCloseTo(-2, 6);
    expect(b.maxX).toBeCloseTo(12, 6);
    expect(b.maxY).toBeCloseTo(12, 6);
  });

  test("offsetting a square inward shrinks it uniformly", () => {
    const out = offsetPolyline(square(), 2, pt(5, 5)); // pick inside
    expect(out).toBeTruthy();
    const b = entityBounds(out!);
    expect(b.minX).toBeCloseTo(2, 6);
    expect(b.minY).toBeCloseTo(2, 6);
    expect(b.maxX).toBeCloseTo(8, 6);
    expect(b.maxY).toBeCloseTo(8, 6);
  });

  test("every corner of a closed offset is repaired, including the wrap", () => {
    // The closing junction (last span back to first) is the one an open-only loop
    // would skip, leaving one corner unmitred.
    const out = offsetPolyline(square(), 1, pt(20, 5));
    expect(out).toBeTruthy();
    const b = entityBounds(out!);
    // All four corners moved out by exactly 1 — if the wrap were skipped, one
    // corner would sit at the un-mitred offset position and the box would be off.
    expect(b.minX).toBeCloseTo(-1, 6);
    expect(b.minY).toBeCloseTo(-1, 6);
    expect(b.maxX).toBeCloseTo(11, 6);
    expect(b.maxY).toBeCloseTo(11, 6);
  });
});

describe("curved spans", () => {
  test("a bulged span offsets to a CONCENTRIC arc, growing outward", () => {
    // Semicircle from (0,0) to (10,0), bulge 1 (dips to y = −5, centre (5,0), r 5).
    const source = pl([v(0, 0, 1), v(10, 0)]);
    // Pick below, outside the semicircle — the radius should grow.
    const out = offsetPolyline(source, 2, pt(5, -10));
    expect(out).toBeTruthy();
    const seg = polylineSegments(out!)[0];
    expect(seg.arc).toBeTruthy();
    expect(seg.arc!.radius).toBeCloseTo(7, 6);
    expect(dist(seg.arc!.center, pt(5, 0))).toBeLessThan(1e-6);
  });

  test("offsetting a bulged span toward its centre shrinks the radius", () => {
    const source = pl([v(0, 0, 1), v(10, 0)]);
    // Pick just inside the arc, near its centre.
    const out = offsetPolyline(source, 2, pt(5, -1));
    expect(out).toBeTruthy();
    const seg = polylineSegments(out!)[0];
    expect(seg.arc!.radius).toBeCloseTo(3, 6);
  });

  test("a span collapsing through its own centre is dropped", () => {
    // Offsetting a radius-5 arc inward by 6 has no concentric result.
    const source = pl([v(0, 0, 1), v(10, 0)]);
    expect(offsetPolyline(source, 6, pt(5, -1))).toBeNull();
  });

  test("bulge is RECOMPUTED after corner repair, not copied", () => {
    // A curved span between two straight ones: corner repair moves both of its
    // endpoints, which changes its sweep and therefore its bulge — even though the
    // radius is unchanged. Copying the source bulge would leave geometry whose
    // endpoints and curvature disagree.
    const source = pl([v(0, 0), v(10, 0, 0.5), v(20, 0), v(20, 10)]);
    const out = offsetPolyline(source, 1, pt(10, 8));
    expect(out).toBeTruthy();

    const seg = polylineSegments(out!)[1];
    expect(seg.arc).toBeTruthy();
    // The arc must actually connect the repaired vertices it sits between.
    const from = out!.vertices[1];
    const to = out!.vertices[2];
    expect(dist(seg.a, pt(from.x, from.y))).toBeLessThan(1e-6);
    expect(dist(seg.b, pt(to.x, to.y))).toBeLessThan(1e-6);
    // And the bulge is not simply the source value.
    expect(out!.vertices[1].bulge).not.toBe(0);
  });
});

describe("rejections and degenerate input", () => {
  test("zero or negative distance is refused", () => {
    const source = pl([v(0, 0), v(10, 0)]);
    expect(offsetPolyline(source, 0, pt(5, 5))).toBeNull();
    expect(offsetPolyline(source, -1, pt(5, 5))).toBeNull();
  });

  test("a pick collinear with the nearest span is refused", () => {
    // No side to offset toward; guessing would be a coin flip.
    const source = pl([v(0, 0), v(10, 0)]);
    expect(offsetPolyline(source, 2, pt(5, 0))).toBeNull();
  });

  test("a single-vertex polyline has no spans to offset", () => {
    expect(offsetPolyline(pl([v(3, 4)]), 1, pt(5, 5))).toBeNull();
  });

  test("a two-vertex open polyline offsets like a line", () => {
    const out = offsetPolyline(pl([v(0, 0), v(10, 0)]), 3, pt(5, 5));
    expect(coords(out)).toEqual([
      [0, 3],
      [10, 3],
    ]);
  });
});

describe("Through mode distance", () => {
  test("measures perpendicular to the nearest span", () => {
    const source = pl([v(0, 0), v(10, 0), v(10, 10)]);
    expect(polylineOffsetDistance(source, pt(5, 4))).toBeCloseTo(4, 6);
    // Nearer the vertical span now.
    expect(polylineOffsetDistance(source, pt(13, 5))).toBeCloseTo(3, 6);
  });

  test("measures radially against a curved span", () => {
    const source = pl([v(0, 0, 1), v(10, 0)]); // centre (5,0), r 5
    expect(polylineOffsetDistance(source, pt(5, -8))).toBeCloseTo(3, 6);
  });

  test("a point exactly on the geometry yields no distance", () => {
    expect(polylineOffsetDistance(pl([v(0, 0), v(10, 0)]), pt(5, 0))).toBeNull();
  });
});
