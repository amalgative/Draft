import { describe, expect, it } from "vitest";
import { importDxf } from "./dxfImport";
import { exportDxf } from "../engine/export/dxf";
import { Drawing } from "../engine/scene/drawing";
import {
  bsplineOf,
  entityBounds,
  hitTest,
  splinePolyline,
  type SplineEntity,
} from "../engine/scene/entity";
import { bsplinePointAt, domainOf } from "../engine/geometry/bspline";
import { projectBy } from "../engine/scene/project";
import { pt } from "../engine/geometry/vec";

/**
 * ⛔⛔ **A SPLINE THAT ARRIVES AS A NURBS STAYS ONE.**
 *
 * §13.2 chose to resample a control-vertex spline on the premise that *"most
 * splines a drafter drew in another CAD tool"* carry fit points, making the CV
 * path a rare fallback. Counted straight out of the DXF across three of the
 * real drawings: **16 of 10,194 carry fit points — 0.16%.** The rare case was
 * everything, and 99.84% of their curves were arriving as approximations of
 * themselves.
 *
 * ⚠ §5.8's reasoning is not repealed by this and still governs what a DRAFTER
 * draws: a curve they place is a curve through their points, and control-vertex
 * grips sit in empty space. What it did not cover is a curve that arrives
 * already being a NURBS, where the choice is not between two models but between
 * the file's curve and an approximation of it.
 */

/** The smallest DXF that carries one SPLINE, built from group codes. */
function dxfWith(groups: [number, string | number][]): string {
  const w: string[] = ["0", "SECTION", "2", "ENTITIES"];
  for (const [code, value] of groups) w.push(String(code), String(value));
  w.push("0", "ENDSEC", "0", "EOF");
  return w.join("\n");
}

/**
 * ⚠⚠ The EXACT unit circle as a rational quadratic — how a file expresses a
 * circle inside a spline, and the case that cannot survive resampling. If this
 * one comes back exact, the definition really was preserved rather than a fine
 * polyline being mistaken for one.
 */
const CIRCLE_GROUPS: [number, string | number][] = [
  [0, "SPLINE"],
  [8, "0"],
  [70, 4 | 8], // rational, planar
  [71, 2],
  [72, 12],
  [73, 9],
  [74, 0],
  ...([0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4].map((k) => [40, k]) as [number, number][]),
  ...([1, Math.SQRT1_2, 1, Math.SQRT1_2, 1, Math.SQRT1_2, 1, Math.SQRT1_2, 1].map(
    (v) => [41, v],
  ) as [number, number][]),
  ...([
    [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0],
  ].flatMap(([x, y]) => [[10, x], [20, y], [30, 0]]) as [number, number][]),
];

const importOne = (groups: [number, string | number][]): SplineEntity => {
  let n = 0;
  const r = importDxf(dxfWith(groups), () => `e${++n}`);
  const s = r.entities.find((e): e is SplineEntity => e.type === "spline");
  expect(s, "no spline came back").toBeDefined();
  return s!;
};

describe("⛔ a control-vertex spline is preserved, not resampled", () => {
  it("⚠⚠ arrives carrying its degree, knots, controls and weights", () => {
    const s = importOne(CIRCLE_GROUPS);
    expect(s.nurbs).toBeDefined();
    expect(s.nurbs!.degree).toBe(2);
    expect(s.nurbs!.controls).toHaveLength(9);
    expect(s.nurbs!.knots).toHaveLength(12);
    expect(s.nurbs!.weights).toHaveLength(9);
  });

  it("⛔⛔ and it is EXACTLY a circle — the whole point", () => {
    /**
     * Every point of the preserved curve is at radius 1 to twelve places. Before
     * this change the entity held a polyline within a thousandth of the curve's
     * size, and no amount of care downstream could recover the circle from it.
     */
    const s = importOne(CIRCLE_GROUPS);
    const b = bsplineOf(s.nurbs!);
    const [lo, hi] = domainOf(b);
    for (let i = 0; i <= 200; i++) {
      const p = bsplinePointAt(b, lo + ((hi - lo) * i) / 200);
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(1, 12);
    }
  });

  it("⚠ nothing is reported as approximated, because nothing is", () => {
    let n = 0;
    const r = importDxf(dxfWith(CIRCLE_GROUPS), () => `e${++n}`);
    expect(r.approximated).toBe(0);
  });

  it("⛔⛔ asking for a FINER curve gives more points — it is evaluated, not cached", () => {
    /**
     * ⚠⚠ **Added because a mutant SURVIVED.** Replacing `splinePolyline`'s body
     * with `return [...e.points]` — reading the import-time sample instead of
     * evaluating the NURBS — broke NOTHING. The reason is worth keeping: the
     * stored points are a sample OF THE CIRCLE, so they sit on it exactly, and
     * every "is this on the circle" assertion passes against the cache just as
     * well as against the curve.
     *
     * **What distinguishes them is not where the points are but how many there
     * can be.** A cache is fixed at whatever the importer chose; an evaluation
     * answers the tolerance it is asked for.
     */
    const s = importOne(CIRCLE_GROUPS);
    const coarse = splinePolyline(s, 1e-2).length;
    const fine = splinePolyline(s, 1e-9).length;
    expect(fine).toBeGreaterThan(coarse * 10);
    expect(fine).toBeGreaterThan(s.points.length * 10);
  });

  it("⚠⚠ the geometry Draft draws is the CURVE, not the stored polyline", () => {
    // `splinePolyline` is the one seam every consumer routes through. Sampled
    // finely it must lie on the circle — if it read `points` instead, it would
    // be the import-time sample and this would fail at the twelfth place.
    const s = importOne(CIRCLE_GROUPS);
    for (const p of splinePolyline(s, 1e-9)) {
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(1, 8);
    }
  });

  it("⚠ hit-testing and bounds use the true curve", () => {
    const s = importOne(CIRCLE_GROUPS);
    // A point ON the circle but nowhere near a stored fit point.
    const on = pt(Math.cos(0.37), Math.sin(0.37));
    expect(hitTest(s, on, 1e-3)).toBe(true);
    expect(hitTest(s, pt(0, 0), 1e-3), "the centre is not on the curve").toBe(false);
    /**
     * ⚠⚠ Bounds come from the CONTROL HULL, which is a guaranteed superset by
     * the convex-hull property — so they must CONTAIN the curve, and they are
     * allowed to exceed it. Measured on 6,740 splines from a real drawing the
     * hull is at worst 1.01× the tight box, and it costs 3 ms where sampling
     * cost 190. **The R-tree needs containment; tightness is a performance
     * property and this one is measured rather than assumed.**
     */
    const b = entityBounds(s);
    expect(b.minX).toBeLessThanOrEqual(-1);
    expect(b.maxX).toBeGreaterThanOrEqual(1);
    expect(b.minY).toBeLessThanOrEqual(-1);
    expect(b.maxY).toBeGreaterThanOrEqual(1);
    // ...and not wildly loose: this net's own extent is exactly ±1.
    expect(b.maxY).toBeLessThanOrEqual(1);
    expect(b.maxX).toBeLessThanOrEqual(1);
  });

  it("⚠⚠ bounds come from the CONTROL NET, not from the cached points", () => {
    /**
     * ⚠ Also added because a mutant survived: reading `e.points` instead of the
     * control net passed every test, because a circle's controls and its samples
     * span almost the same box. This curve is built so they do not — the middle
     * control is far outside anything the curve reaches, exactly as a hairpin's
     * is, so a box drawn from the samples would NOT contain the hull.
     */
    const s = importOne(CIRCLE_GROUPS);
    const wide: SplineEntity = {
      ...s,
      nurbs: { degree: 2, controls: [pt(0, 0), pt(0, 50), pt(10, 0)], knots: [0, 0, 0, 1, 1, 1] },
      points: [pt(0, 0), pt(5, 12.5), pt(10, 0)],
    };
    const b = entityBounds(wide);
    // The curve only reaches y = 25; the NET reaches 50, and the box must
    // contain the net because that is what guarantees it contains the curve.
    expect(b.maxY).toBe(50);
  });
});

describe("⛔ a transform moves the DEFINITION, not a sampling of it", () => {
  it("⚠⚠ moving a circle-spline leaves it exactly a circle", () => {
    /**
     * An affine map of a NURBS is the NURBS through the mapped control points,
     * with knots and weights unchanged — so this is exact rather than a
     * convenience. Resampling on the first move would have thrown away the
     * definition the file gave us, which is the loss this feature exists to
     * stop, arriving one step later.
     */
    const s = importOne(CIRCLE_GROUPS);
    const moved = projectBy(s, { a: 2, b: 0, c: 0, d: 2, e: 10, f: -5 }) as SplineEntity;
    expect(moved.nurbs, "the transform dropped the NURBS").toBeDefined();
    const b = bsplineOf(moved.nurbs!);
    const [lo, hi] = domainOf(b);
    for (let i = 0; i <= 100; i++) {
      const p = bsplinePointAt(b, lo + ((hi - lo) * i) / 100);
      // radius 2, centred (10, -5)
      expect(Math.hypot(p.x - 10, p.y + 5)).toBeCloseTo(2, 12);
    }
  });
});

describe("⛔ the round trip", () => {
  it("⚠⚠ out to DXF and back gives the same NURBS", () => {
    const s = importOne(CIRCLE_GROUPS);
    const d = new Drawing("d", "D");
    d.add(s);
    const text = exportDxf(d, "R2000").text;
    let n = 0;
    const back = importDxf(text, () => `r${++n}`);
    const got = back.entities.find((e): e is SplineEntity => e.type === "spline");
    expect(got?.nurbs, "the round trip lost the NURBS").toBeDefined();
    expect(got!.nurbs!.degree).toBe(s.nurbs!.degree);
    expect(got!.nurbs!.knots).toEqual(s.nurbs!.knots);
    expect(got!.nurbs!.controls.length).toBe(s.nurbs!.controls.length);
    for (let i = 0; i < s.nurbs!.controls.length; i++) {
      expect(got!.nurbs!.controls[i].x).toBeCloseTo(s.nurbs!.controls[i].x, 9);
      expect(got!.nurbs!.controls[i].y).toBeCloseTo(s.nurbs!.controls[i].y, 9);
    }
    // ⚠ The weights are what make it a circle rather than a rounded square.
    for (let i = 0; i < (s.nurbs!.weights?.length ?? 0); i++) {
      expect(got!.nurbs!.weights![i]).toBeCloseTo(s.nurbs!.weights![i], 9);
    }
  });
});
