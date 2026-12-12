import { describe, expect, test } from "vitest";
import { bulgeFrom3Points, pointOnArc } from "../geometry/arc";
import { dist, pt, TAU } from "../geometry/vec";
import {
  entityBounds,
  flatten,
  gripPoints,
  hitTest,
  intersectsBox,
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  polylineLength,
  polylineSegments,
  type PolyVertex,
} from "./entity";

const L = "0";
const v = (x: number, y: number, bulge = 0): PolyVertex => ({ x, y, bulge });

describe("circle entity", () => {
  const c = makeCircle("1", pt(10, 20), 5, L);

  test("bounds are the enclosing square", () => {
    expect(entityBounds(c)).toEqual({ minX: 5, minY: 15, maxX: 15, maxY: 25 });
  });

  test("picking a circle means its perimeter, not its interior", () => {
    // A drafter clicking the middle of a circle expects to miss it — the entity
    // is the curve, not the disc.
    expect(hitTest(c, pt(15, 20), 0.01)).toBe(true); // on the rim
    expect(hitTest(c, pt(10, 20), 0.01)).toBe(false); // dead centre
    expect(hitTest(c, pt(12, 20), 0.01)).toBe(false); // inside
  });

  test("grips are centre plus four quadrants", () => {
    const g = gripPoints(c);
    expect(g.length).toBe(5);
    expect(g[0]).toEqual(pt(10, 20));
    // Every non-centre grip sits on the rim.
    for (const p of g.slice(1)) expect(Math.abs(dist(p, pt(10, 20)) - 5)).toBeLessThan(1e-9);
  });
});

describe("arc entity", () => {
  // Quarter arc, East to North, radius 10 at the origin.
  const a = makeArc("1", { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 }, L);

  test("bounds cover only the quarter", () => {
    const b = entityBounds(a);
    expect(b.minX).toBeCloseTo(0, 9);
    expect(b.minY).toBeCloseTo(0, 9);
    expect(b.maxX).toBeCloseTo(10, 9);
    expect(b.maxY).toBeCloseTo(10, 9);
  });

  test("hit-tests against the sweep, not the whole circle", () => {
    expect(hitTest(a, pt(10, 0), 1e-6)).toBe(true);
    expect(hitTest(a, pt(0, 10), 1e-6)).toBe(true);
    // Same circle, opposite side — on the circle but off the arc.
    expect(hitTest(a, pt(-10, 0), 1e-6)).toBe(false);
    expect(hitTest(a, pt(0, -10), 1e-6)).toBe(false);
  });
});

describe("polyline entity", () => {
  test("segments wrap only when closed", () => {
    const open = makePolyline("1", [v(0, 0), v(10, 0), v(10, 10)], false, L);
    const closed = makePolyline("2", [v(0, 0), v(10, 0), v(10, 10)], true, L);
    expect(polylineSegments(open).length).toBe(2);
    expect(polylineSegments(closed).length).toBe(3);
    // The wrap span runs last vertex → first.
    const wrap = polylineSegments(closed)[2];
    expect(wrap.a).toMatchObject({ x: 10, y: 10 });
    expect(wrap.b).toMatchObject({ x: 0, y: 0 });
  });

  test("a bulged span extends bounds beyond the vertex hull", () => {
    // THE case a naive implementation gets wrong: both vertices sit on y = 0, so
    // bounds taken from vertex coordinates would have zero height. The semicircle
    // between them reaches y = ±5.
    const pl = makePolyline("1", [v(0, 0, 1), v(10, 0)], false, L);
    const b = entityBounds(pl);
    expect(b.minX).toBeCloseTo(0, 6);
    expect(b.maxX).toBeCloseTo(10, 6);
    // Positive bulge is CCW from v0 to v1, which dips below the chord.
    expect(Math.abs(b.maxY - b.minY)).toBeCloseTo(5, 6);
  });

  test("bounds contain every flattened point, straight and bulged", () => {
    const pl = makePolyline(
      "1",
      [v(0, 0, 0.5), v(10, 2, -0.8), v(14, 9), v(2, 11, 0.3)],
      true,
      L,
    );
    const b = entityBounds(pl);
    for (const span of flatten(pl, 1e-4)) {
      for (const p of span) {
        expect(p.x).toBeGreaterThanOrEqual(b.minX - 1e-6);
        expect(p.x).toBeLessThanOrEqual(b.maxX + 1e-6);
        expect(p.y).toBeGreaterThanOrEqual(b.minY - 1e-6);
        expect(p.y).toBeLessThanOrEqual(b.maxY + 1e-6);
      }
    }
  });

  test("flattening a bulged polyline stays continuous", () => {
    // A negative bulge traverses its stored (always-CCW) arc backwards. Getting
    // that reversal wrong produces a polyline that jumps between spans, which
    // renders as a visible tear.
    const pl = makePolyline("1", [v(0, 0, -0.7), v(10, 0, 0.4), v(20, 5)], false, L);
    const [span] = flatten(pl, 1e-3);
    expect(span.length).toBeGreaterThan(4);
    expect(span[0].x).toBeCloseTo(0, 6);
    expect(span[span.length - 1].x).toBeCloseTo(20, 6);
    // No gap larger than a sane step anywhere along it.
    for (let i = 1; i < span.length; i++) {
      expect(dist(span[i - 1], span[i])).toBeLessThan(3);
    }
  });

  test("length follows arcs as arcs, not as chords", () => {
    // Semicircle of radius 5: arc length π·5 ≈ 15.71, chord only 10.
    const pl = makePolyline("1", [v(0, 0, 1), v(10, 0)], false, L);
    expect(polylineLength(pl)).toBeCloseTo(Math.PI * 5, 6);
  });

  test("hit-tests bulged spans against the true curve", () => {
    const pl = makePolyline("1", [v(0, 0, 1), v(10, 0)], false, L);
    // Apex of the semicircle (positive bulge dips to −5).
    expect(hitTest(pl, pt(5, -5), 1e-6)).toBe(true);
    // The chord itself is NOT the geometry.
    expect(hitTest(pl, pt(5, 0), 1e-6)).toBe(false);
  });

  test("a degenerate polyline still yields usable bounds", () => {
    const single = makePolyline("1", [v(3, 4)], false, L);
    expect(entityBounds(single)).toEqual({ minX: 3, minY: 4, maxX: 3, maxY: 4 });
    expect(polylineSegments(single).length).toBe(0);
  });
});

describe("crossing-selection narrow phase", () => {
  test("an arc whose bbox overlaps but whose curve misses is not selected", () => {
    // The arc bulges away from this box; only its bounding box reaches it.
    const arc = makeArc(
      "1",
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      L,
    );
    // Box near the origin — inside the arc's bbox, nowhere near the curve.
    expect(intersectsBox(arc, { minX: 0.5, minY: 0.5, maxX: 2, maxY: 2 })).toBe(false);
    // Box straddling the curve at 45° (≈7.07, 7.07).
    expect(intersectsBox(arc, { minX: 6.5, minY: 6.5, maxX: 7.5, maxY: 7.5 })).toBe(true);
  });

  test("a circle's interior does not count as crossing it", () => {
    const c = makeCircle("1", pt(0, 0), 10, L);
    expect(intersectsBox(c, { minX: -1, minY: -1, maxX: 1, maxY: 1 })).toBe(false);
    expect(intersectsBox(c, { minX: 9, minY: -1, maxX: 11, maxY: 1 })).toBe(true);
  });

  test("a line touching the box counts, a near miss does not", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 10), L);
    expect(intersectsBox(line, { minX: 4, minY: 4, maxX: 6, maxY: 6 })).toBe(true);
    expect(intersectsBox(line, { minX: 0, minY: 8, maxX: 2, maxY: 10 })).toBe(false);
  });
});

describe("bulgeFrom3Points", () => {
  test("sign follows the traversal direction of the three picks", () => {
    // Through a point above the chord vs below: opposite signs, same magnitude.
    const up = bulgeFrom3Points(pt(0, 0), pt(5, 3), pt(10, 0));
    const down = bulgeFrom3Points(pt(0, 0), pt(5, -3), pt(10, 0));
    expect(Math.sign(up)).toBe(-Math.sign(down));
    expect(Math.abs(up)).toBeCloseTo(Math.abs(down), 9);
  });

  test("the resulting bulge reproduces an arc through the middle pick", () => {
    // The property that matters: whatever sign convention holds internally, the
    // stored bulge must rebuild the curve the user actually drew.
    const cases: [number, number][] = [
      [5, 3],
      [5, -3],
      [2, 6],
      [8, -1],
      [5, 9],
    ];
    for (const [tx, ty] of cases) {
      const start = pt(0, 0);
      const through = pt(tx, ty);
      const end = pt(10, 0);
      const bulge = bulgeFrom3Points(start, through, end);
      const pl = makePolyline("1", [v(start.x, start.y, bulge), v(end.x, end.y)], false, L);
      const seg = polylineSegments(pl)[0];
      expect(seg.arc).toBeTruthy();
      expect(pointOnArc(seg.arc!, through, 1e-6)).toBe(true);
    }
  });

  test("collinear picks give zero, meaning a straight span", () => {
    expect(bulgeFrom3Points(pt(0, 0), pt(5, 0), pt(10, 0))).toBe(0);
  });
});

describe("flatten", () => {
  test("a circle closes on itself", () => {
    const c = makeCircle("1", pt(0, 0), 4, L);
    const [span] = flatten(c, 1e-3);
    expect(span.length).toBeGreaterThan(8);
    for (const p of span) expect(Math.abs(dist(p, pt(0, 0)) - 4)).toBeLessThan(1e-3);
    // Full sweep: first and last coincide.
    expect(dist(span[0], span[span.length - 1])).toBeLessThan(1e-6);
  });

  test("tessellation density tracks the tolerance", () => {
    const c = makeCircle("1", pt(0, 0), 100, L);
    expect(flatten(c, 1)[0].length).toBeLessThan(flatten(c, 1e-3)[0].length);
  });

  test("a full-circle arc entity spans the whole sweep", () => {
    const full = makeArc("1", { center: pt(0, 0), radius: 3, startAngle: 1, endAngle: 1 }, L);
    const [span] = flatten(full, 1e-3);
    expect(span.length).toBeGreaterThan(8);
    expect(entityBounds(full).maxX).toBeCloseTo(3, 9);
    void TAU;
  });
});

describe("§16 flatten caches the LAST tolerance per entity", () => {
  const arcPoly = (id: string) =>
    makePolyline(
      id,
      [
        { x: 0, y: 0, bulge: 0.5 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: -0.3 },
        { x: 0, y: 10, bulge: 0 },
      ],
      true,
      "0",
    );

  test("⚠⚠ returns the SAME array for a repeated tolerance — this is the pan case", () => {
    /**
     * `pan()` changes `offsetX`/`offsetY` and leaves `scale` untouched, and the
     * renderer's `curveTolerance` is `0.33 / cam.scale`. So while panning, every
     * entity is flattened to an identical result on every frame.
     *
     * Measured on the real drawings, all entities including block content:
     *
     *   basement_v1.dxf   6,239 entities   79.4 ms -> 0.8 ms   99.0% saved
     *   6200-004 BED.dxf 14,328 entities  186.1 ms -> 0.9 ms   99.5% saved
     *
     * Splines are 93–96% of that work and 99.6% of them are control-vertex NURBS.
     */
    const e = arcPoly("a");
    const first = flatten(e, 0.05);
    expect(flatten(e, 0.05)).toBe(first);
  });

  test("⚠ recomputes when the tolerance moves — the zoom case, which must NOT hit", () => {
    // Zoom changes `cam.scale` continuously, so the tolerance changes and the
    // cache misses by design. One entry per entity, not a map: bounded memory,
    // and the hit rate follows the interaction rather than the history.
    const e = arcPoly("b");
    const coarse = flatten(e, 0.5);
    const fine = flatten(e, 0.001);
    expect(fine).not.toBe(coarse);
    expect(fine[0]!.length).toBeGreaterThan(coarse[0]!.length);
    // ⚠ And going back is a MISS, not a hit — only the last tolerance is kept.
    expect(flatten(e, 0.5)).not.toBe(coarse);
  });

  test("⚠⚠ an EDITED entity misses by construction, with no invalidation anywhere", () => {
    /**
     * The cache is keyed on the entity OBJECT. `Drawing.replace` derives a new
     * object and `put`s it, and every field is `readonly`, so an edited entity is
     * a different object and cannot hit a stale entry. Nothing clears this cache
     * and nothing needs to — which is the property that makes it safe rather than
     * merely fast.
     */
    const before = arcPoly("c");
    const cached = flatten(before, 0.05);
    const after = { ...before, vertices: [...before.vertices, { x: 5, y: 20, bulge: 0 }] };
    const fresh = flatten(after as typeof before, 0.05);
    expect(fresh).not.toBe(cached);
    expect(fresh[0]!.length).toBeGreaterThan(cached[0]!.length);
  });

  test("⚠⚠ the result is FROZEN, so a mutating caller throws instead of poisoning it", () => {
    // 67 call sites share these arrays. Freezing turns a silent corruption into a
    // loud throw. Only the arrays are frozen, not each Point — O(paths) rather
    // than O(points), and mutating a shared point already violates `readonly`.
    const paths = flatten(arcPoly("d"), 0.05);
    expect(Object.isFrozen(paths)).toBe(true);
    expect(Object.isFrozen(paths[0])).toBe(true);
    expect(() => (paths as unknown as unknown[]).push([])).toThrow();
  });
});
