import { describe, expect, test } from "vitest";
import {
  cloneEntities,
  mirrorEntity,
  mirrorEntityInWorld,
  reflectPoint,
  rotateEntity,
  rotateEntityInWorld,
  scaleEntity,
  scaleEntityInWorld,
  translateEntity,
  translateEntityInWorld,
} from "./transform";
import { arcMidpoint, arcSweep, pointOnArc } from "./arc";
import { dist, pt, TAU } from "./vec";
import {
  arcOf,
  flatten,
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  polylineSegments,
  type ArcEntity,
  type CircleEntity,
  type Entity,
  type LineEntity,
  type PolylineEntity,
} from "../scene/entity";

const L = "0";
const v = (x: number, y: number, bulge = 0) => ({ x, y, bulge });
const quarterArc = () =>
  makeArc("1", { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 }, L) as ArcEntity;

describe("translate", () => {
  test("shifts a line", () => {
    const r = translateEntity(makeLine("1", pt(0, 0), pt(10, 0), L), 2, 3) as LineEntity;
    expect(r.a).toEqual(pt(2, 3));
    expect(r.b).toEqual(pt(12, 3));
  });
});

describe("rotate", () => {
  test("rotates a line 90° about the origin", () => {
    const r = rotateEntity(makeLine("1", pt(10, 0), pt(20, 0), L), pt(0, 0), Math.PI / 2) as LineEntity;
    expect(r.a.x).toBeCloseTo(0, 9);
    expect(r.a.y).toBeCloseTo(10, 9);
    expect(r.b.x).toBeCloseTo(0, 9);
    expect(r.b.y).toBeCloseTo(20, 9);
  });

  test("preserves an arc's sweep and radius", () => {
    const arc = quarterArc();
    const r = rotateEntity(arc, pt(0, 0), Math.PI) as ArcEntity;
    expect(r.radius).toBe(10);
    expect(arcSweep(arcOf(r))).toBeCloseTo(arcSweep(arcOf(arc)), 9);
    // The rotated arc must pass through the rotated midpoint.
    const rotatedMid = pt(-arcMidpoint(arcOf(arc)).x, -arcMidpoint(arcOf(arc)).y);
    expect(pointOnArc(arcOf(r), rotatedMid, 1e-6)).toBe(true);
  });

  test("preserves polyline bulges", () => {
    const pl = makePolyline("1", [v(0, 0, 0.5), v(10, 0)], false, L) as PolylineEntity;
    const r = rotateEntity(pl, pt(0, 0), 0.7) as PolylineEntity;
    expect(r.vertices[0].bulge).toBe(0.5);
  });

  test("a full turn is the identity", () => {
    const arc = quarterArc();
    const r = rotateEntity(arc, pt(3, 4), TAU) as ArcEntity;
    expect(r.center.x).toBeCloseTo(arc.center.x, 6);
    expect(r.center.y).toBeCloseTo(arc.center.y, 6);
    expect(arcSweep(arcOf(r))).toBeCloseTo(arcSweep(arcOf(arc)), 6);
  });
});

describe("scale", () => {
  test("scales a circle's radius and its distance from the base point", () => {
    const c = makeCircle("1", pt(10, 0), 5, L) as CircleEntity;
    const r = scaleEntity(c, pt(0, 0), 2) as CircleEntity;
    expect(r.center).toEqual(pt(20, 0));
    expect(r.radius).toBe(10);
  });

  test("leaves arc angles alone but scales radius", () => {
    const arc = quarterArc();
    const r = scaleEntity(arc, pt(0, 0), 3) as ArcEntity;
    expect(r.radius).toBe(30);
    expect(r.startAngle).toBe(arc.startAngle);
    expect(r.endAngle).toBe(arc.endAngle);
  });

  test("bulge is scale-invariant, so the arc span stays proportional", () => {
    // Bulge is tan(sweep/4) — a ratio, not a length. Scaling it would change the
    // curvature rather than just the size.
    const pl = makePolyline("1", [v(0, 0, 1), v(10, 0)], false, L) as PolylineEntity;
    const r = scaleEntity(pl, pt(0, 0), 4) as PolylineEntity;
    expect(r.vertices[0].bulge).toBe(1);
    // Still a semicircle, just bigger: radius 20 rather than 5.
    const seg = polylineSegments(r)[0];
    expect(seg.arc!.radius).toBeCloseTo(20, 6);
  });

  test("scaling about a point on the entity keeps that point fixed", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L);
    const r = scaleEntity(line, pt(0, 0), 5) as LineEntity;
    expect(r.a).toEqual(pt(0, 0));
    expect(r.b).toEqual(pt(50, 0));
  });
});

describe("reflectPoint", () => {
  test("reflects across a vertical axis", () => {
    expect(reflectPoint(pt(3, 7), pt(0, 0), pt(0, 1))).toEqual(pt(-3, 7));
  });

  test("reflects across a diagonal axis", () => {
    // y = x swaps the coordinates.
    const r = reflectPoint(pt(2, 5), pt(0, 0), pt(1, 1));
    expect(r.x).toBeCloseTo(5, 9);
    expect(r.y).toBeCloseTo(2, 9);
  });

  test("a point on the axis is its own reflection", () => {
    const r = reflectPoint(pt(4, 4), pt(0, 0), pt(1, 1));
    expect(r.x).toBeCloseTo(4, 9);
    expect(r.y).toBeCloseTo(4, 9);
  });
});

describe("mirror", () => {
  test("mirrors a line across the Y axis", () => {
    const r = mirrorEntity(makeLine("1", pt(1, 2), pt(5, 6), L), pt(0, 0), pt(0, 1)) as LineEntity;
    expect(r.a).toEqual(pt(-1, 2));
    expect(r.b).toEqual(pt(-5, 6));
  });

  test("a mirrored arc lands where the reflected geometry actually is", () => {
    // THE case that catches reflecting each angle in place instead of swapping
    // the endpoints: that mistake yields the COMPLEMENTARY arc, which looks fine
    // on a symmetric arc and is obviously wrong here.
    //
    // Quarter arc in quadrant I, mirrored across the Y axis, must occupy
    // quadrant II — and in particular must pass through the reflection of its
    // own midpoint.
    const arc = quarterArc();
    const midBefore = arcMidpoint(arcOf(arc));
    const expectedMid = pt(-midBefore.x, midBefore.y);

    const r = mirrorEntity(arc, pt(0, 0), pt(0, 1)) as ArcEntity;
    const rebuilt = arcOf(r);

    expect(rebuilt.radius).toBe(10);
    expect(pointOnArc(rebuilt, expectedMid, 1e-6)).toBe(true);
    // Both reflected endpoints are on it too.
    expect(pointOnArc(rebuilt, pt(-10, 0), 1e-6)).toBe(true);
    expect(pointOnArc(rebuilt, pt(0, 10), 1e-6)).toBe(true);
    // Sweep magnitude is preserved by a reflection.
    expect(arcSweep(rebuilt)).toBeCloseTo(Math.PI / 2, 6);
  });

  test("an asymmetric arc mirrors correctly too", () => {
    const arc = makeArc(
      "1",
      { center: pt(5, 5), radius: 7, startAngle: 0.3, endAngle: 2.1 },
      L,
    ) as ArcEntity;
    const midBefore = arcMidpoint(arcOf(arc));
    const axis1 = pt(0, 0);
    const axis2 = pt(1, 2);
    const expectedMid = reflectPoint(midBefore, axis1, axis2);

    const r = mirrorEntity(arc, axis1, axis2) as ArcEntity;
    expect(pointOnArc(arcOf(r), expectedMid, 1e-6)).toBe(true);
    expect(arcSweep(arcOf(r))).toBeCloseTo(arcSweep(arcOf(arc)), 6);
  });

  test("polyline bulges negate so curvature flips with the reflection", () => {
    const pl = makePolyline("1", [v(0, 0, 0.6), v(10, 0, -0.3), v(20, 5)], false, L) as PolylineEntity;
    const r = mirrorEntity(pl, pt(0, 0), pt(0, 1)) as PolylineEntity;
    expect(r.vertices[0].bulge).toBeCloseTo(-0.6, 12);
    expect(r.vertices[1].bulge).toBeCloseTo(0.3, 12);
    // Vertex ORDER is untouched — only curvature direction flips.
    expect(r.vertices[0].x).toBeCloseTo(0, 9);
    expect(r.vertices[2].x).toBeCloseTo(-20, 9);
  });

  test("a mirrored bulged polyline is the reflection of the original curve", () => {
    // End-to-end property: flatten both, reflect the original's points, and the
    // sets must coincide. Catches a bulge sign error that per-vertex checks miss.
    const pl = makePolyline("1", [v(0, 0, 0.8), v(10, 2)], false, L) as PolylineEntity;
    const axis1 = pt(0, 0);
    const axis2 = pt(0, 1);
    const mirrored = mirrorEntity(pl, axis1, axis2) as PolylineEntity;

    const original = flatten(pl, 1e-3)[0].map((p) => reflectPoint(p, axis1, axis2));
    const actual = flatten(mirrored, 1e-3)[0];
    // Same start and end, and every original point has a near neighbour.
    expect(dist(original[0], actual[0])).toBeLessThan(1e-6);
    for (const p of original) {
      const nearest = Math.min(...actual.map((q) => dist(p, q)));
      expect(nearest).toBeLessThan(0.05);
    }
  });

  test("mirroring twice across the same axis is the identity", () => {
    const cases: Entity[] = [
      makeLine("1", pt(1, 2), pt(5, 6), L),
      makeCircle("2", pt(3, 4), 5, L),
      quarterArc(),
      makePolyline("4", [v(0, 0, 0.4), v(10, 3, -0.2), v(15, 9)], true, L),
    ];
    const a1 = pt(1, 1);
    const a2 = pt(4, -2);
    for (const e of cases) {
      const back = mirrorEntity(mirrorEntity(e, a1, a2), a1, a2);
      for (const span of flatten(back, 1e-3)) {
        const originalSpan = flatten(e, 1e-3)[0];
        expect(span.length).toBe(originalSpan.length);
        for (let i = 0; i < span.length; i++) {
          expect(dist(span[i], originalSpan[i])).toBeLessThan(1e-6);
        }
      }
    }
  });
});

describe("cloneEntities", () => {
  test("assigns fresh ids", () => {
    let n = 100;
    const src = [makeLine("1", pt(0, 0), pt(1, 1), L)];
    const out = cloneEntities(src, () => String(++n));
    expect(out[0].id).toBe("101");
    expect(src[0].id).toBe("1");
  });

  test("does not alias mutable structure", () => {
    // A shallow copy would leave the vertex array shared, so editing the clone
    // would silently deform the original (spec.md §6.2 deep-clone requirement).
    const src = [makePolyline("1", [v(0, 0), v(10, 0)], false, L)] as PolylineEntity[];
    const [clone] = cloneEntities(src, () => "2") as PolylineEntity[];
    clone.vertices[0].x = 999;
    expect(src[0].vertices[0].x).toBe(0);
    expect(clone.vertices).not.toBe(src[0].vertices);
  });

  test("line endpoints are not aliased either", () => {
    const src = [makeLine("1", pt(0, 0), pt(10, 0), L)] as LineEntity[];
    const [clone] = cloneEntities(src, () => "2") as LineEntity[];
    clone.a.x = 42;
    expect(src[0].a.x).toBe(0);
  });
});

/**
 * ⚠⚠ **THE WORLD-PLANE FAST PATH, WHICH CLAIMED BYTE-IDENTITY IN PROSE AND WAS
 * TESTED BY NOTHING.**
 *
 * The `...InWorld` family added by §16.1 each open with a plan-case branch, and
 * each says so in a comment:
 *
 * > *"a drawing that never leaves it must produce byte-identical entities"*
 * > *"must produce byte-identical entities to what it did before"*
 *
 * ⚠ **That is a claim, and until 2026-09-07 no test made it.** The family is
 * exercised only by `crossPlaneMove`/`crossPlaneStretch`, which are about the
 * TILTED case — the branch a plan drawing never takes. **`transform.test.ts` did
 * not mention `InWorld` once**, so the branch every ordinary drawing runs
 * through was the untested one.
 *
 * ⚠⚠ **It is load-bearing twice.** Directly, for every 2D drawing; and again for
 * `transformNodes.test.ts`, whose five agreeing pairs agree *because* these fast
 * paths reduce to the plain functions. **If that reduction ever stops holding,
 * five tests over there go on passing while the routes have split** — which is
 * exactly the refactor a value comparison cannot see.
 *
 * ⚠ **The precondition is narrow and stated rather than assumed**: the entity
 * must be on the world plane AND carry no elevation, and the parameters must be
 * world-aligned. `scaleEntityInWorld` scales an ELEVATION about `origin.z`, so
 * an entity with one is genuinely a different answer — that is the divergence
 * the graph's `scale` node was fixed for, not a violation of this claim.
 */
describe("⚠⚠ on the world plane, each ...InWorld reduces EXACTLY to its plain form", () => {
  /** A spread of shapes, so the claim is not proven on a line and assumed for the rest. */
  const specimens = (): Entity[] => [
    makeLine("1", pt(0, 0), pt(10, 4), L),
    makeCircle("2", pt(3, -2), 7, L),
    quarterArc(),
    makePolyline("3", [v(0, 0), v(5, 0, 0.4), v(5, 5)], false, L),
  ];

  const noPlane = (e: Entity) => e.normal === undefined && e.elevation === undefined;

  test("⚠ the specimens really are plan entities — otherwise every case below is moot", () => {
    expect(specimens().length).toBeGreaterThan(3);
    expect(specimens().every(noPlane), "a specimen carries a normal or an elevation").toBe(true);
  });

  test("translate — a zero-z world displacement is the plain translate", () => {
    for (const e of specimens()) {
      const viaWorld = translateEntityInWorld(e, { x: 2, y: 3, z: 0 });
      expect(viaWorld, `${e.type}`).toEqual(translateEntity(e, 2, 3));
      // ⚠ And it must not have INVENTED an elevation of zero on the way through.
      expect("elevation" in viaWorld, `${e.type} gained an elevation field`).toBe(false);
    }
  });

  test("rotate — about the world Z axis, it is the plain rotate", () => {
    for (const e of specimens()) {
      expect(
        rotateEntityInWorld(e, { x: 1, y: 2, z: 0 }, { x: 0, y: 0, z: 1 }, 0.7),
        `${e.type}`,
      ).toEqual(rotateEntity(e, pt(1, 2), 0.7));
    }
  });

  test("mirror — about a vertical plane, it is the plain mirror", () => {
    for (const e of specimens()) {
      expect(
        mirrorEntityInWorld(e, { x: 0, y: 0, z: 0 }, { x: 3, y: 9, z: 0 }, { x: 0, y: 0, z: 1 }),
        `${e.type}`,
      ).toEqual(mirrorEntity(e, pt(0, 0), pt(3, 9)));
    }
  });

  test("scale — about a centre ON the ground, it is the plain scale", () => {
    for (const e of specimens()) {
      expect(scaleEntityInWorld(e, { x: -1, y: 4, z: 0 }, 2.5), `${e.type}`).toEqual(
        scaleEntity(e, pt(-1, 4), 2.5),
      );
    }
  });

  /**
   * ⚠⚠ **THE NEGATIVE CONTROL, and without it the four above prove nothing.**
   *
   * Each claims two implementations agree. *If the `...InWorld` functions simply
   * delegated unconditionally, they would agree for the wrong reason* and these
   * tests would pass over a family that had lost its tilted branch entirely.
   * **So: off the world plane, the two must DISAGREE.**
   */
  test("⚠⚠ and OFF the world plane they diverge — the fast path is a branch, not a delegation", () => {
    const tilted = { ...makeLine("9", pt(0, 0), pt(10, 0), L), normal: { x: 0, y: 1, z: 0 } };
    expect(
      translateEntityInWorld(tilted, { x: 0, y: 3, z: 0 }),
      "a tilted entity took the plan branch — the family has lost its second half",
    ).not.toEqual(translateEntity(tilted, 0, 3));
  });
});
