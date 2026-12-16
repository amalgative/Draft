import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see threeDmRealModels.test.ts
import { existsSync, readFileSync } from "node:fs";
import { exportThreeDm, type ThreeDmWriteLike } from "./threeDmExport";
import { importThreeDm, type ThreeDmLike } from "./threeDmImport";
import { Drawing } from "../engine/scene/drawing";
import { makeLayer } from "../engine/scene/layer";
import {
  DEFAULT_APPEARANCE,
  bsplineOf,
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePoint,
  makePolyline,
  makeSpline,
  splineOf,
  splinePolyline,
  type Entity,
  type EntityId,
  type FitPointSpline,
  type SolidEntity,
} from "../engine/scene/entity";
import { arcPointAt, bulgeToArc, type Arc } from "../engine/geometry/arc";
import { ellipsePointAt } from "../engine/geometry/ellipse";
import { bsplinePointAt } from "../engine/geometry/bspline";
import { splineAt } from "../engine/geometry/spline";
import { pt, type Point } from "../engine/geometry/vec";
import { corpusPath, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ **THE 3DM ROUND TRIP, MEASURED BY READING DRAFT'S OWN OUTPUT WITH
 * THE 3DM LIBRARY — NOT WITH DRAFT'S READER.**
 *
 * ## ⚠⚠ WHAT THIS FILE IS AN ORACLE FOR, AND WHAT IT STILL IS NOT
 *
 * `threeDmExport.test.ts` round-trips through `threeDmImport.ts`. That catches
 * a great deal and it has one blind spot it names itself: **a writer and a
 * reader can be wrong in the same direction, and neither suite can see a type
 * one half handles and the other does not.** This file reads the bytes with the
 * raw binding of the 3DM library and compares INVENTORIES — what went in, what the
 * library finds, what comes home — and that is how the point defect below was
 * found after both suites were green.
 *
 * ⚠ **It is still not proof that the 3DM authoring application opens these
 * files.** openNURBS is on both sides of the archive; no second `.3dm`
 * implementation exists on this machine.
 * What it does establish — and the single most valuable fact here — is that
 * **McNeel's own library parses what Draft writes and finds every object in
 * it**, which is a different and much weaker claim than "the 3DM authoring
 * application is happy", and far stronger than "Draft can read Draft".
 *
 * ⚠ **The geometry checks below compare against DRAFT'S OWN evaluation of the
 * source entity**, not against the reader. `arcPointAt`, `ellipsePointAt`,
 * `bsplinePointAt` and `bulgeToArc` are §5's geometry, nothing to do with `.3dm`
 * — so a disagreement means the writer moved the curve.
 *
 * ## ⛔⛔ THREE DEFECTS, ALL FIXED HERE, ALL INVISIBLE TO THE OTHER TWO SUITES
 *
 * 1. **`PolyCurve.appendLine` was called with two point arrays and THREW.**
 *    The 3DM library wants one `Line`. The exception is caught nowhere, so **the whole
 *    3DM export died** for any drawing containing a polyline with at least one
 *    bulged span and at least one straight one — a rounded rectangle, a slot,
 *    any filleted outline. The declared interface had the wrong arity so `tsc`
 *    was satisfied, and the suite's two bulged polylines were both all-arc.
 * 2. **A `point` was written and could not be read back.** `addPoint` is in the
 *    writer's switch; the reader had no `ObjectType.Point` branch, so a drafter's
 *    point left Draft correctly and returned as *"Point × 1 — unsupported"*.
 * 3. **The elliptical-arc tessellation ignored the ellipse's SIZE.** `TOLERANCE`
 *    is 0.005 of a drawing unit and the step count had no length in it, so the
 *    sagitta came out at `0.005 × semiMajor`: **47 units on a 10,000-unit
 *    ellipse, drawn as a perfectly smooth curve.**
 *
 * ## ⚠ WHAT IS NOT VERIFIED HERE, STATED RATHER THAN IMPLIED
 *
 * - **No authoring application.** Nothing here says version 7 or 8 of the 3DM
 *   authoring application opens the archive.
 * - **Appearance.** Layer colour, visibility and lock **are written** since
 *   2026-09-18 and asserted below. What is still not written is every
 *   per-entity colour/lineweight/linetype override, and the layer's own
 *   lineweight, linetype, plot flag and nesting — those last four are now
 *   COUNTED as `layerSettings` rather than silent, which is a report and not a
 *   fix. ⚠ **And the READER still discards all of it**: `ThreeDmImportResult`
 *   carries layer NAMES only, so an authored file's own colours come into Draft
 *   white.
 * - **Units.** Draft writes no model unit system; a new `File3dm` reports the
 *   library default. ⛔ **This cited the DXF writer's `$INSUNITS 0` as evidence
 *   that the silence was consistent rather than an oversight, and on 2026-09-19
 *   that citation stopped being true**: the DXF writer now declares the
 *   drawing's own unit, because the `0` it had always written was itself the
 *   oversight. So this IS a gap, and nothing checks the 3DM authoring
 *   application's reading either.
 * - **Blocks, text, dimensions, hatches** never leave and are counted; the
 *   reader refuses breps, surfaces, meshes and annotations and counts those.
 *   Neither direction is exercised beyond the counts in `threeDmRealModels`.
 */

let writer: ThreeDmWriteLike;
let reader: ThreeDmLike;
let raw: RawThreeDm;

beforeAll(async () => {
  const { loadThreeDm, loadThreeDmWriter } = await import("./threeDmLoader");
  writer = await loadThreeDmWriter();
  reader = await loadThreeDm();
  raw = reader as unknown as RawThreeDm;
}, 120_000);

/**
 * The slice of the 3DM library this file reads DRAFT'S OUTPUT with.
 *
 * ⚠ Deliberately NOT `ThreeDmLike`. That interface is the reader's view and
 * names only what the reader uses; asking the library questions the reader never
 * asks is the entire point of this file, so the shape is declared separately.
 */
interface RawThreeDm {
  File3dm: { fromByteArray(bytes: Uint8Array): RawFile | null };
  ObjectType: Record<string, unknown>;
}
interface RawFile {
  objects(): { count: number; get(i: number): RawObject };
  layers(): { count: number; get(i: number): RawLayer };
}
interface RawObject {
  geometry(): RawGeometry | null;
  attributes(): { layerIndex: number } | null;
}
interface RawLayer {
  name: string;
  color: { r: number; g: number; b: number; a: number };
  visible: boolean;
  locked: boolean;
}
interface RawGeometry {
  objectType: unknown;
  domain?: number[];
  location?: number[];
  isClosed?: boolean;
  pointAt?(t: number): number[];
  explode?(): unknown[];
  tryGetPolyline?(): { count: number; get(i: number): number[] } | null;
}

const ids = (): (() => EntityId) => {
  let n = 0;
  return () => `t${++n}` as EntityId;
};

const drawingOf = (...entities: Entity[]): Drawing => {
  const d = new Drawing("d", "roundtrip");
  d.addMany(entities);
  return d;
};

/** Export, then hand the bytes to the 3DM library rather than to Draft's reader. */
function written(d: Drawing): { out: ReturnType<typeof exportThreeDm>; file: RawFile } {
  const out = exportThreeDm(d, writer, "millimeters");
  expect(out.bytes, "the writer produced no bytes at all").toBeTruthy();
  const file = raw.File3dm.fromByteArray(out.bytes!);
  expect(file, "⛔⛔ the 3DM library could not parse the archive Draft wrote").not.toBeNull();
  return { out, file: file! };
}

/** The format's own name for each object in the file Draft wrote, in order. */
function inventory(file: RawFile): string[] {
  const names: string[] = [];
  const objects = file.objects();
  for (let i = 0; i < objects.count; i++) {
    const g = objects.get(i).geometry();
    if (!g) {
      names.push("<null>");
      continue;
    }
    names.push(
      Object.keys(raw.ObjectType).find((k) => raw.ObjectType[k] === g.objectType) ?? "<unnamed>",
    );
  }
  return names;
}

/**
 * ⚠⚠ **THE INSTRUMENT: how far Draft's own idea of a curve is from the curve
 * the 3DM library rebuilt out of Draft's bytes.**
 *
 * The library's `closestPoint` is not exposed on `Curve` in this binding
 * (checked — `g.closestPoint is not a function`), so the written curve is
 * sampled densely and the distance is taken to that polyline. **That means the
 * metric has a FLOOR set by the sampling, not by the geometry**, which is why
 * every claim below is either "under the floor" or refined and watched rather
 * than compared to a fixed epsilon. `⚠⚠ INSTRUMENT` measures the floor.
 */
function deviation(d: Drawing, truth: readonly Point[], samples = 4000): number {
  const { file } = written(d);
  expect(file.objects().count, "expected exactly one object to measure").toBe(1);
  const g = file.objects().get(0).geometry()!;
  const poly = denseSample(g, samples);
  let worst = 0;
  for (const p of truth) worst = Math.max(worst, distanceToPolyline(p, poly));
  return worst;
}

function denseSample(g: RawGeometry, samples: number): number[][] {
  const flat = g.tryGetPolyline?.();
  if (flat) {
    // ⚠ A written polyline is read as its OWN vertices — no resampling error at
    // all — which is what makes the sagitta measurements exact.
    const out: number[][] = [];
    for (let i = 0; i < flat.count; i++) out.push(flat.get(i));
    return out;
  }
  const d0 = g.domain!;
  const out: number[][] = [];
  for (let i = 0; i <= samples; i++) out.push(g.pointAt!(d0[0]! + ((d0[1]! - d0[0]!) * i) / samples));
  return out;
}

function distanceToPolyline(p: Point, poly: readonly number[][]): number {
  let best = Infinity;
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1]!;
    const b = poly[i]!;
    const vx = b[0]! - a[0]!;
    const vy = b[1]! - a[1]!;
    const vz = (b[2] ?? 0) - (a[2] ?? 0);
    const wx = p.x - a[0]!;
    const wy = p.y - a[1]!;
    const wz = -(a[2] ?? 0);
    const len = vx * vx + vy * vy + vz * vz;
    const t = len > 0 ? Math.max(0, Math.min(1, (wx * vx + wy * vy + wz * vz) / len)) : 0;
    best = Math.min(best, Math.hypot(wx - t * vx, wy - t * vy, wz - t * vz));
  }
  return best;
}

const along = (n: number, f: (t: number) => Point): Point[] =>
  Array.from({ length: n + 1 }, (_, i) => f(i / n));

/** `threeDmExport.ts`'s `TOLERANCE`, restated here so a drift is visible. */
const EXPORT_TOLERANCE = 0.005;

// ---------------------------------------------------------------------------

describe("⛔⛔ the 3DM library reads the archive Draft wrote", () => {
  /**
   * ⚠⚠ **THE HEADLINE FACT, AND THE ONLY ONE WORTH READING IF NOTHING ELSE IS.**
   *
   * Ten entities of eight Draft types go in; McNeel's library parses the archive
   * and finds ten objects, each of the type the format calls the same thing. **Before
   * the `appendLine` fix this test did not fail — it THREW**, out of
   * `exportThreeDm`, with `BindingError: Cannot pass "10,10,0" as a Line`,
   * because entity 5 is the rounded rectangle.
   */
  it("⛔⛔ every entity written becomes an object the 3DM library can name", () => {
    const d = new Drawing("d", "inventory");
    d.addLayer(makeLayer("Walls"));
    d.addMany([
      makeLine("e1" as EntityId, pt(1, 2), pt(30, -4), "Walls"),
      makePoint("e2" as EntityId, pt(4, 5), "Walls"),
      makeCircle("e3" as EntityId, pt(7, -3), 12.5, "Walls"),
      makeArc("e4" as EntityId, { center: pt(5, 5), radius: 10, startAngle: Math.PI / 2, endAngle: Math.PI }, "Walls"),
      makePolyline("e5" as EntityId, roundedRectangle(), true, "Walls"),
      makePolyline(
        "e6" as EntityId,
        [pt(0, 0), pt(10, 0), pt(10, 8)].map((p) => ({ ...p, bulge: 0 })),
        false,
        "Walls",
      ),
      makeEllipse("e7" as EntityId, { center: pt(2, 3), major: pt(10, 0), ratio: 0.4 }, "Walls"),
      makeSpline("e8" as EntityId, { points: [], closed: false }, "Walls", {
        degree: 3,
        controls: [pt(0, 0), pt(1, 5), pt(6, 5), pt(8, 0)],
        knots: [0, 0, 0, 0, 1, 1, 1, 1],
      }),
      makeSpline("e9" as EntityId, { points: [pt(0, 0), pt(5, 8), pt(10, 0)], closed: false }, "Walls"),
      boxSolid("e10" as EntityId, "Walls"),
    ]);

    const { out, file } = written(d);
    expect(out.objects, "ten entities, ten objects").toBe(10);
    expect(out.skipped.size, `nothing should be skipped: ${[...out.skipped]}`).toBe(0);
    expect(out.unsupported.size, `nothing should be unsupported: ${[...out.unsupported]}`).toBe(0);

    expect(file.objects().count, "the 3DM library must find all ten").toBe(10);
    expect(inventory(file)).toEqual([
      "Curve", // line
      "Point",
      "Curve", // circle
      "Curve", // arc
      "Curve", // rounded rectangle — the PolyCurve that used to throw
      "Curve", // straight polyline
      "Curve", // ellipse, exact rational conic
      "Curve", // control-vertex spline
      "Curve", // fit-point spline, tessellated
      "Mesh", // solid
    ]);
  }, 60_000);

  /**
   * ⛔⛔ **THE CRASH, PINNED BY THE SHAPE THAT CAUSED IT.**
   *
   * A polyline with **some** bulges and **some** straight spans is the only one
   * that reaches `appendLine` — an all-straight one goes to `addPolyline` and an
   * all-bulged one only ever calls `appendArc`. That is why two green suites
   * containing bulged polylines could not see it.
   *
   * ⚠ Remove `new threeDm.Line(...)` from `bulgedPolyCurveOf` and this does not
   * fail with a diff: it throws `BindingError` before any assertion runs.
   */
  it("⛔⛔ a polyline mixing bulged and straight spans EXPORTS — it used to throw", () => {
    const d = drawingOf(makePolyline("e1" as EntityId, roundedRectangle(), true, "0"));
    const { out, file } = written(d);
    expect(out.objects).toBe(1);
    // ⚠ Not tessellated: the whole point of `PolyCurve` is that the bulge stays
    // an arc, so a `polylineBulge` line in the report would mean the fallback ran.
    expect(out.approximated.get("polylineBulge"), "the exact path must be the one taken").toBeUndefined();
    const g = file.objects().get(0).geometry()!;
    expect(g.isClosed, "a closed polyline must come out closed").toBe(true);
    // Six spans: four straight, two filleted corners — one object, not six.
    expect(g.explode?.().length, "one PolyCurve of six segments").toBe(6);
  }, 60_000);

  /**
   * ⛔ **And the curve is EXACTLY Draft's polyline, corner for corner.**
   *
   * ⚠⚠ Refined and watched rather than compared to an epsilon, because the
   * metric's floor is the sampling: at 8,000 samples the worst point is a VERTEX
   * at 1.8e-3, at 24,000 it is 3.5e-4 and at 80,000 it is 5.3e-5. **A number
   * that falls with the instrument is the instrument; a real displacement would
   * sit still.** The assertion is on the ratio, so it cannot pass by accident.
   */
  it("⛔ the mixed polyline's arcs are arcs — deviation falls as the instrument refines", () => {
    const verts = roundedRectangle();
    const truth: Point[] = [];
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i]!;
      const b = verts[(i + 1) % verts.length]!;
      const arc = a.bulge ? bulgeToArc(a, b, a.bulge) : null;
      for (const p of along(120, (t) => (arc ? arcPointAt(arc, t) : lerp(a, b, t)))) truth.push(p);
    }
    const d = () => drawingOf(makePolyline("e1" as EntityId, verts, true, "0"));
    const coarse = deviation(d(), truth, 4000);
    const fine = deviation(d(), truth, 32_000);
    expect(coarse, "a chord list instead of arcs would read ~0.2, not ~1e-3").toBeLessThan(0.01);
    expect(fine, "8x the samples must buy roughly 8x the accuracy").toBeLessThan(coarse / 4);
  }, 60_000);
});

describe("⛔⛔ a point is written AND read back", () => {
  /**
   * ⛔⛔ **THE ASYMMETRY NEITHER HALF'S SUITE COULD SEE.**
   *
   * The writer's tests assert an object was written. The reader's tests had no
   * point to read, because **no file in the sample corpus contains one** — the
   * six openNURBS models hold curves, breps, a surface and annotations, and
   * nothing else. Only comparing the two inventories finds it.
   *
   * ⚠ Measured before the fix: `wrote 1`, the 3DM library reports one `Point` object,
   * and Draft's reader returned `entities: []` with `unsupported: [["Point", 1]]`.
   */
  it("⛔⛔ a point survives Draft → 3DM → Draft", () => {
    const d = drawingOf(makePoint("e1" as EntityId, pt(4.25, -7.5), "0"));
    const { out, file } = written(d);
    expect(out.objects).toBe(1);
    expect(inventory(file)).toEqual(["Point"]);
    expect(file.objects().get(0).geometry()!.location).toEqual([4.25, -7.5, 0]);

    const back = importThreeDm(out.bytes!, ids(), reader, "", "unitless");
    expect(back.unsupported.get("Point"), "the reader refused it before the fix").toBeUndefined();
    expect(back.entities).toHaveLength(1);
    const e = back.entities[0]!;
    expect(e.type).toBe("point");
    if (e.type !== "point") return;
    expect(e.at.x).toBe(4.25);
    expect(e.at.y).toBe(-7.5);
  }, 60_000);

  /**
   * ⚠ **A4 applies to a point exactly as it does to a curve.** A 3DM model is
   * usually not flat, so a point off the world plane is flattened and COUNTED
   * rather than silently moved. Built through the library rather than through
   * Draft, so the z is genuinely in the file.
   */
  it("⚠ A4 — a point off the world plane is flattened and counted", () => {
    const R = reader as unknown as {
      File3dm: new () => { objects(): { addPoint(p: number[], a: null): unknown }; toByteArray(): Uint8Array };
    };
    const f = new R.File3dm();
    f.objects().addPoint([3, 4, 12.5], null);
    const back = importThreeDm(new Uint8Array(f.toByteArray()), ids(), reader, "", "unitless");
    expect(back.entities).toHaveLength(1);
    expect(back.approximated, "z = 12.5 was dropped, so it must be counted").toBe(1);
    const e = back.entities[0]!;
    if (e.type !== "point") throw new Error(`expected a point, got ${e.type}`);
    expect([e.at.x, e.at.y]).toEqual([3, 4]);
  }, 60_000);
});

describe("⛔⛔ the tessellation tolerance is a LENGTH, not an angle", () => {
  /**
   * ⛔⛔ **`ellipsePoints` HONOURED `TOLERANCE` AT SEMI-MAJOR 1 AND NOWHERE ELSE.**
   *
   * The old step count was `ceil(sweep / acos(1 - TOLERANCE) / 2)` — a pure
   * angle, with no length anywhere in it — so the sagitta came out proportional
   * to the ellipse. **Measured against the curve the 3DM library rebuilt from Draft's
   * bytes, half-sweep arc, ratio 0.5, before the fix:**
   *
   *     semi-major     1 → 0.0047   (0.9× TOLERANCE)
   *     semi-major    10 → 0.047    (9.5×)
   *     semi-major   100 → 0.47     (95×)
   *     semi-major  1000 → 4.7      (949×)
   *     semi-major 10000 → 47       (9495×)
   *
   * ⚠⚠ **A 47-unit error that draws as a smooth curve.** Nothing downstream
   * catches it: the drafter measures it in the 3DM authoring application next
   * week.
   *
   * ⚠ The sagitta is taken against the polyline's OWN vertices — `tryGetPolyline`
   * — so there is no sampling floor here at all and the numbers are exact.
   */
  it("⛔⛔ an elliptical arc's sagitta stays under TOLERANCE as the ellipse grows", () => {
    for (const semiMajor of [1, 10, 100, 1000, 10_000]) {
      const el = {
        center: pt(0, 0),
        major: pt(semiMajor, 0),
        ratio: 0.5,
        startParam: 0,
        endParam: Math.PI,
      };
      const e = makeEllipse("e1" as EntityId, el, "0");
      const truth = along(2000, (t) => ellipsePointAt(e, Math.PI * t));
      const worst = deviation(drawingOf(e), truth);
      expect(
        worst,
        `semi-major ${semiMajor}: sagitta ${worst.toExponential(3)} — before the fix this read ${(0.005 * semiMajor).toExponential(2)}`,
      ).toBeLessThanOrEqual(EXPORT_TOLERANCE);
    }
  }, 120_000);

  /**
   * ⚠⚠ **THE SECOND PARAMETER, CENSUSED RATHER THAN ASSUMED.** The case above
   * varies size at ONE ratio, and the fix's derivation claims the bound is
   * ratio-independent because the two `b` terms cancel. **A derivation is not a
   * measurement**, so the ratio is swept too: 0.05 to 1, at two sizes.
   *
   * ⚠ Measured: the step count is identical at every ratio and the sagitta runs
   * 0.84× to 1.00× `TOLERANCE` — a very flat ellipse is the LOOSEST of them, and
   * still inside.
   */
  it("⚠⚠ and the bound does not depend on the ratio — swept 0.05 to 1", () => {
    for (const ratio of [0.05, 0.1, 0.25, 0.5, 0.75, 0.95, 1]) {
      for (const semiMajor of [10, 1000]) {
        const e = makeEllipse(
          "e1" as EntityId,
          { center: pt(0, 0), major: pt(semiMajor, 0), ratio, startParam: 0, endParam: Math.PI },
          "0",
        );
        const worst = deviation(drawingOf(e), along(1500, (t) => ellipsePointAt(e, Math.PI * t)));
        expect(
          worst,
          `ratio ${ratio}, semi-major ${semiMajor}: ${worst.toExponential(3)}`,
        ).toBeLessThanOrEqual(EXPORT_TOLERANCE);
      }
    }
  }, 120_000);

  /**
   * ⚠⚠ **THE TEETH: a step count that IGNORES size passes at semi-major 1.**
   *
   * This reproduces the old formula and asserts it FAILS at 1000 — so the test
   * above is not merely describing whatever the code happens to do. Without this
   * pair, restoring the defect would fail one assertion for one reason and
   * nobody would know which half was wrong.
   */
  it("⚠⚠ TEETH — the old angle-only step count really is out by ~950× at semi-major 1000", () => {
    const semiMajor = 1000;
    const sweep = Math.PI;
    const oldSteps = Math.min(512, Math.max(16, Math.ceil(sweep / Math.acos(1 - EXPORT_TOLERANCE) / 2)));
    // Sagitta of a chord subtending Δ where the parametric speed is the
    // semi-major axis: Δ²·a/8. The ratio cancels; see `ellipsePoints`.
    const delta = sweep / oldSteps;
    const oldSagitta = (delta * delta * semiMajor) / 8;
    expect(oldSagitta / EXPORT_TOLERANCE).toBeGreaterThan(500);
  });

  /**
   * ⚠ **And the OTHER tessellator was already right**, which is what makes this
   * a defect in `ellipsePoints` rather than in `TOLERANCE`. `splinePolyline` is
   * §5.8's own and is scale-aware: measured 3.3e-3, 3.6e-3, 3.6e-3 at scales 1,
   * 10 and 100 — flat, and inside 0.005 at every one.
   */
  it("⚠ splinePolyline, the writer's other tessellator, is scale-correct already", () => {
    for (const scale of [1, 10, 100]) {
      const s = makeSpline(
        "e1" as EntityId,
        {
          points: [pt(0, 0), pt(scale / 2, scale), pt(scale, 0), pt(1.5 * scale, -scale), pt(2 * scale, 0)],
          closed: false,
        },
        "0",
      );
      const truth = splinePolyline(s, scale * 1e-5);
      const worst = deviation(drawingOf(s), truth);
      expect(worst, `scale ${scale}: ${worst.toExponential(3)}`).toBeLessThanOrEqual(EXPORT_TOLERANCE);
    }
  }, 120_000);
});

describe("⚠ the exact paths are exact — against Draft's own geometry, not its reader", () => {
  /**
   * ⚠⚠ **INSTRUMENT FIRST. A metric that cannot tell two curves apart would
   * report every claim in this describe as a pass.**
   *
   * The same written arc is measured against three sets of truth points: its
   * own, one from an arc 0.05 larger in radius, and one from its mirror image.
   * **Measured: 1.6e-7, 5.0e-2, 1.3e+1.** The first is the sampling floor; the
   * other two are the displacements, recovered to the digit.
   */
  it("⚠⚠ INSTRUMENT — the metric separates a curve from a 0.05 near miss", () => {
    const good: Arc = { center: pt(3, -2), radius: 7, startAngle: 0.3, endAngle: 2.0 };
    const d = () => drawingOf(makeArc("e1" as EntityId, good, "0"));
    const same = deviation(d(), along(500, (t) => arcPointAt(good, t)));
    const bigger = deviation(d(), along(500, (t) => arcPointAt({ ...good, radius: 7.05 }, t)));
    const mirrored = deviation(
      d(),
      along(500, (t) => arcPointAt({ center: pt(3, -2), radius: 7, startAngle: -2.0, endAngle: -0.3 }, t)),
    );
    expect(same).toBeLessThan(1e-5);
    expect(bigger).toBeGreaterThan(0.04);
    expect(mirrored).toBeGreaterThan(5);
  }, 60_000);

  /**
   * ⚠ Thirty-six arcs: six start angles against six sweeps, including one under
   * a degree and one just short of a full turn. **Worst deviation measured over
   * the whole grid: 9.4e-7, which is the sampling floor for radius 7 at 4,000
   * samples** — `r·(θ/2)²/2` with `θ = 2π/4000` is 9.6e-7, so the arcs are
   * exact and what is left is the ruler.
   */
  it("arcs land on Draft's own arc at every start angle and sweep", () => {
    let worst = 0;
    for (const start of [0, 0.7, Math.PI / 2, Math.PI, 4.1, 5.9]) {
      for (const sweep of [0.017, 1, Math.PI / 2, Math.PI, 4, 6.0]) {
        const arc: Arc = { center: pt(3, -2), radius: 7, startAngle: start, endAngle: start + sweep };
        const d = drawingOf(makeArc("e1" as EntityId, arc, "0"));
        worst = Math.max(worst, deviation(d, along(200, (t) => arcPointAt(arc, t))));
      }
    }
    expect(worst, `worst over 36 arcs: ${worst.toExponential(3)}`).toBeLessThan(1e-5);
  }, 120_000);

  /**
   * ⚠ Bulges in both directions and past a half turn. A writer that flattened
   * these would read the sagitta of the whole arc — 2.5 units at bulge 1 — not
   * 1e-7.
   */
  it("bulged spans land on Draft's own bulgeToArc, positive and negative", () => {
    for (const bulge of [0.25, 1, -0.25, -1, 3, -3]) {
      const a = { ...pt(0, 0), bulge };
      const b = { ...pt(10, 0), bulge: 0 };
      const arc = bulgeToArc(a, b, bulge)!;
      const d = drawingOf(makePolyline("e1" as EntityId, [a, b], false, "0"));
      const worst = deviation(d, along(400, (t) => arcPointAt(arc, t)));
      expect(worst, `bulge ${bulge}: ${worst.toExponential(3)}`).toBeLessThan(1e-5);
    }
  }, 60_000);

  /**
   * ⚠ A full ellipse is an exact rational conic here, so these must sit ON the
   * ellipse rather than near a polygon inscribed in it — including a tilted one
   * and a circular one, where the minor-axis derivation could go wrong by a sign
   * without changing the point set of an axis-aligned case.
   */
  it("full ellipses are exact conics at any tilt and ratio", () => {
    for (const [mx, my, ratio] of [
      [10, 0, 0.4],
      [0, 10, 0.4],
      [7, 7, 0.9],
      [10, 0, 1],
      [6, -8, 0.25],
    ] as const) {
      const e = makeEllipse("e1" as EntityId, { center: pt(2, 3), major: pt(mx, my), ratio }, "0");
      const worst = deviation(drawingOf(e), along(600, (t) => ellipsePointAt(e, t * Math.PI * 2)));
      expect(worst, `major (${mx},${my}) ratio ${ratio}: ${worst.toExponential(3)}`).toBeLessThan(1e-5);
    }
  }, 60_000);

  /**
   * ⚠ Including the degree-3 non-uniform curve the 3DM authoring application
   * itself wrote — knots `[0,0,0,0,1.5,2.3,4,4,4,4]`, read out of
   * `v7_my_curves.3dm`. **That vector survives the reader's `expandKnots` and
   * the writer's `contractKnots` and comes back out of the archive identical**,
   * which is the pair checked against a vector neither function invented.
   */
  it("NURBS curves land on Draft's own bsplinePointAt, rational and not", () => {
    const cases = [
      { degree: 3, controls: [pt(0, 0), pt(1, 5), pt(6, 5), pt(8, 0)], knots: [0, 0, 0, 0, 1, 1, 1, 1] },
      {
        degree: 3,
        controls: [pt(0, 0), pt(2, 9), pt(7, -4), pt(11, 3)],
        knots: [0, 0, 0, 0, 1, 1, 1, 1],
        weights: [1, 2.5, 0.4, 1],
      },
      {
        degree: 2,
        controls: [pt(10, 0), pt(10, 10), pt(0, 10)],
        knots: [0, 0, 0, 1, 1, 1],
        weights: [1, Math.SQRT1_2, 1],
      },
      {
        degree: 3,
        controls: [pt(0, 0), pt(2, -1), pt(4, -2), pt(6, -3), pt(8, -4), pt(10, -5)],
        knots: [0, 0, 0, 0, 1.5, 2.3, 4, 4, 4, 4],
      },
      { degree: 1, controls: [pt(0, 0), pt(5, 5), pt(10, 0)], knots: [0, 0, 1, 2, 2] },
    ];
    for (const nurbs of cases) {
      const s = makeSpline("e1" as EntityId, { points: [], closed: false }, "0", nurbs);
      const lo = nurbs.knots[nurbs.degree]!;
      const hi = nurbs.knots[nurbs.knots.length - 1 - nurbs.degree]!;
      const worst = deviation(
        drawingOf(s),
        along(400, (t) => bsplinePointAt(nurbs, lo + (hi - lo) * t)),
      );
      expect(
        worst,
        `degree ${nurbs.degree}, ${nurbs.controls.length} controls, rational ${!!nurbs.weights}: ${worst.toExponential(3)}`,
      ).toBeLessThan(1e-5);
    }
  }, 60_000);
});

// ---------------------------------------------------------------------------

const CORPUS = corpusPath("mcneel-samples/");
const bytesOf = (name: string): Uint8Array => new Uint8Array(readFileSync(CORPUS + name));

/**
 * ⛔ **The 3DM authoring application's own geometry, out through Draft and back
 * — the direction nothing else exercises.**
 *
 * ⚠ The corpus gate is `threeDmRealModels.test.ts`'s: that file fails if the
 * directory exists holding only SOME of the six, so a partial copy is caught
 * there rather than quietly shrinking this run.
 */
withPrivate([CORPUS]).describe("⛔ the 3DM authoring application's own sample models, out through Draft and back", () => {
  /**
   * ⛔ **Counts, stated as counts, for both curve models.**
   *
   * `v7_my_curves.3dm` — 4 objects, all curves; 4 Draft entities; 4 objects
   * written; the 3DM library finds 4. `v8_caps_and_joins.3dm` — 6 objects, 3 curves and
   * 3 annotations; 3 entities (annotations refused and counted); 3 written; 4
   * found — **no, 3**, and the assertion is what says so rather than this note.
   */
  it("⛔ authored curves survive Draft and come back as objects the 3DM library finds", () => {
    const expected: Record<string, { objects: number; entities: number; refused: number }> = {
      "v7_my_curves.3dm": { objects: 4, entities: 4, refused: 0 },
      "v8_caps_and_joins.3dm": { objects: 6, entities: 3, refused: 3 },
    };
    for (const [name, want] of Object.entries(expected)) {
      const source = bytesOf(name);
      const inFile = raw.File3dm.fromByteArray(source)!;
      expect(inFile.objects().count, `${name}: object count changed`).toBe(want.objects);

      const imported = importThreeDm(source, ids(), reader, "", "unitless");
      expect(imported.entities.length, `${name}: entities`).toBe(want.entities);
      expect(
        [...imported.unsupported.values()].reduce((a, b) => a + b, 0),
        `${name}: refused`,
      ).toBe(want.refused);

      const d = new Drawing("d", name);
      for (const layer of imported.layers) d.addLayer(layer);
      d.addMany(imported.entities);
      const { out, file } = written(d);
      expect(out.objects, `${name}: objects written`).toBe(want.entities);
      expect(out.skipped.size, `${name}: skipped ${[...out.skipped]}`).toBe(0);
      expect(file.objects().count, `${name}: the 3DM library read back`).toBe(want.entities);
    }
  }, 120_000);

  /**
   * ⚠⚠ **A CURVE THAT COMES HOME A LINE, AND IT IS NOT A DEFECT — WHICH IS WHY
   * IT IS WRITTEN DOWN.**
   *
   * `v7_my_curves.3dm`'s "green NURBS wiggle" is a degree-3 curve whose control
   * points are `(0,0,9) (2,-1,4) (4,-2,1) (6,-3,0) (8,-4,1) (10,-5,4)`. **It
   * wiggles entirely in Z.** In XY it is the straight run from `(0,0)` to
   * `(10,-5)`, so A4's flattening leaves a line, and the second pass classifying
   * it as one is the reader agreeing with itself rather than losing anything.
   *
   * ⚠ This was nearly filed as "a NURBS curve round-trips to a LINE". Opening
   * the control net is what settled it. The assertion below is on the Z values,
   * so the claim is measured rather than remembered.
   */
  it("⚠⚠ the NURBS wiggle flattens to a line because it wiggles in Z, not in XY", () => {
    const source = bytesOf("v7_my_curves.3dm");
    const imported = importThreeDm(source, ids(), reader, "", "unitless");
    const spline = imported.entities[1]!;
    expect(spline.type).toBe("spline");
    if (spline.type !== "spline" || !spline.nurbs) throw new Error("expected the wiggle");
    // Every control point in XY is on the line (0,0) → (10,-5): y = -x/2.
    for (const c of spline.nurbs.controls) expect(c.y).toBeCloseTo(-c.x / 2, 9);
    expect(imported.approximated, "all four curves in this model are off z = 0").toBe(4);

    const d = new Drawing("d", "wiggle");
    d.addMany([spline]);
    const { out } = written(d);
    const back = importThreeDm(out.bytes!, ids(), reader, "", "unitless");
    expect(back.entities.map((e) => e.type), "flat in XY, so it is a line").toEqual(["line"]);
  }, 120_000);

  /**
   * ⛔⛔ **AN AUTHORED LAYER TABLE, READ WHOLE (0.6.7).**
   *
   * Layers **the 3DM authoring application itself authored** rather than ones
   * this suite invented: `v7_my_curves.3dm` carries a pure-green `green NURBS
   * wiggle` and a pure-blue `blue circles`, and `v6_rhino_logo.3dm` carries a
   * layer literally called `Hidden` with `visible: false`.
   *
   * ⚠ Until 0.6.7 this was pinned as a loss: the reader handed back NAMES, and
   * every one of these arrived white and on. The black layers arrive
   * `ByBackground` — `threeDmLayerColor`'s inverse of the writer's rule.
   */
  it("⛔⛔ authored layer colours and a hidden layer arrive as authored", () => {
    const table = raw.File3dm.fromByteArray(bytesOf("v7_my_curves.3dm"))!.layers();
    const found = Array.from({ length: table.count }, (_, i) => table.get(i)).map((l) => [
      l.name,
      l.color,
      l.visible,
    ]);
    expect(found, "the sample file changed").toContainEqual([
      "green NURBS wiggle",
      { r: 0, g: 255, b: 0, a: 255 },
      true,
    ]);

    const logo = raw.File3dm.fromByteArray(bytesOf("v6_rhino_logo.3dm"))!.layers();
    const hidden = Array.from({ length: logo.count }, (_, i) => logo.get(i)).find(
      (l) => l.name === "Hidden",
    );
    expect(hidden?.visible, "the authoring application wrote a genuinely invisible layer").toBe(false);

    const imported = importThreeDm(bytesOf("v7_my_curves.3dm"), ids(), reader, "", "unitless");
    expect(imported.layers.map((l) => [l.id, l.color, l.on, l.locked])).toEqual([
      ["Layer 01", "ByBackground", true, false],
      ["line layer", "ByBackground", true, false],
      ["green NURBS wiggle", "#00ff00", true, false],
      ["blue circles", "#0000ff", true, false],
    ]);
    const logoLayers = importThreeDm(bytesOf("v6_rhino_logo.3dm"), ids(), reader, "", "unitless").layers;
    expect(logoLayers.map((l) => [l.id, l.color, l.on])).toEqual([
      ["FinalLofts", "ByBackground", true],
      ["Hidden", "ByBackground", false],
      ["Head", "ByBackground", true],
      ["Set", "#bf3f3f", true],
    ]);
  }, 120_000);

  /**
   * ⚠ **And the WRITER carries an authored layer name, spaces and all.**
   *
   * The layer names in the corpus are `Layer 01`, `line layer`, `green NURBS
   * wiggle` and `blue circles` — spaces, mixed case, a digit-suffixed one. They
   * go back out with colours Draft assigns and come back out of the archive
   * matched to those colours, which is the fix exercised on names nobody here
   * invented.
   */
  it("⚠ authored layer names survive the write, matched to their colours", () => {
    const imported = importThreeDm(bytesOf("v7_my_curves.3dm"), ids(), reader, "", "unitless");
    const palette = ["#ff0000", "#00ff00", "#0000ff", "#123456"];
    const d = new Drawing("d", "corpusLayers");
    imported.layers.forEach(({ id }, i) => d.addLayer(makeLayer(id, palette[i]!)));
    d.addMany(imported.entities);
    const { file } = written(d);

    const table = file.layers();
    const byName = new Map(
      Array.from({ length: table.count }, (_, i) => table.get(i)).map((l) => [l.name, l.color]),
    );
    imported.layers.forEach(({ id: name }, i) => {
      const [r, g, b] = [1, 3, 5].map((k) => parseInt(palette[i]!.slice(k, k + 2), 16));
      expect(byName.get(name), `${name} → ${palette[i]}`).toEqual({ r, g, b, a: 255 });
    });
  }, 120_000);

  /**
   * ⚠ **An authored knot vector survives the whole loop unchanged.**
   *
   * `expandKnots` and `contractKnots` are inverses by construction, and a pair
   * of functions that agree with each other can still both be wrong. This takes
   * the vector from `v7_my_curves.3dm` — `[0,0,0,1.5,2.3,4,4,4]`, reduced, with
   * two distinct interior knots neither function invented — and asserts the
   * archive Draft writes hands it back identically.
   */
  it("⚠ an authored non-uniform knot vector comes back out of Draft's archive identical", () => {
    const source = bytesOf("v7_my_curves.3dm");
    const before = nurbsKnotsOf(raw.File3dm.fromByteArray(source)!, 1);
    expect(before, "the sample file changed").toEqual([0, 0, 0, 1.5, 2.3, 4, 4, 4]);

    const imported = importThreeDm(source, ids(), reader, "", "unitless");
    const d = new Drawing("d", "knots");
    d.addMany([imported.entities[1]!]);
    const { out } = written(d);
    const after = nurbsKnotsOf(raw.File3dm.fromByteArray(out.bytes!)!, 0);
    expect(after, "expandKnots/contractKnots are inverses on an authored vector").toEqual(before);
  }, 120_000);
});

/** The reduced knot vector of object `i`, straight out of the library. */
function nurbsKnotsOf(file: RawFile, i: number): number[] {
  const g = file.objects().get(i).geometry() as unknown as {
    toNurbsCurve(): { knots(): { count: number; get(j: number): number } } | null;
  };
  const n = g.toNurbsCurve();
  if (!n) throw new Error(`object ${i} is not a NURBS curve`);
  const k = n.knots();
  return Array.from({ length: k.count }, (_, j) => k.get(j));
}

// ---------------------------------------------------------------------------

/**
 * ⚠⚠ **WHAT THE ROUND TRIP DOES WITH WHAT IT CANNOT KEEP.**
 *
 * ⛔ **Three of these pinned a WRONG behaviour until 2026-09-18 and now pin the
 * right one** — layer appearance, the unlisted layer, and the bulged polyline.
 * Each one's note says what it used to measure, because a pin that is rewritten
 * without its old number loses the only evidence the fix changed anything.
 *
 * The rest still assert a loss, so the day somebody fixes one the test goes red
 * and says which. A loss nobody has written down is a loss that gets
 * rediscovered; a loss asserted is a decision.
 */
describe("⚠⚠ what the round trip loses, and what it stopped losing", () => {
  /**
   * ⛔⛔ **FIXED 2026-09-18 — WAS: layer colour, visibility and lock dropped in
   * silence. This now asserts that they TRAVEL**, and the detail lives in
   * `threeDmLayers.test.ts`.
   *
   * ⚠ Measured before the fix, with exactly this drawing: `color` read
   * `{r:0,g:0,b:0,a:255}` for a red layer, `visible` read `true` for an off one,
   * `locked` read `false` for a locked one, and all three loss channels were
   * empty. Kept here rather than moved because this file is the one that reads
   * Draft's bytes with McNeel's library, and the claim is about the ARCHIVE.
   */
  it("⛔⛔ layer colour and lock travel, and an off layer arrives hidden", () => {
    const layer = { ...makeLayer("Walls", "#ff0000"), on: false, locked: true };
    const d = new Drawing("d", "appearance");
    d.addLayer(layer);
    d.add(makeLine("e1" as EntityId, pt(0, 0), pt(1, 1), "Walls"));
    const { out, file } = written(d);
    // ⚠ A `Drawing` opens holding layer "0", so Walls is not index 0. Found by
    // NAME rather than by position, because the position is not the claim.
    const table = file.layers();
    const names = Array.from({ length: table.count }, (_, i) => table.get(i).name);
    expect(names, "the name IS carried").toContain("Walls");
    const walls = table.get(names.indexOf("Walls"));
    expect(walls.color, "red is red").toEqual({ r: 255, g: 0, b: 0, a: 255 });
    expect(walls.visible, "an off layer arrives hidden").toBe(false);
    expect(walls.locked, "a locked layer arrives locked").toBe(true);
    // ⚠ Off is written exactly, so nothing is owed for it. FROZEN is the flag
    // with no home in 3DM, and that one is counted — see the next test.
    expect([...out.unsupported, ...out.approximated, ...out.skipped]).toEqual([]);
  }, 60_000);

  /**
   * ⚠⚠ **THE ONE LAYER LOSS THAT REMAINS, AND IT IS REPORTED.**
   *
   * 3DM has a single `visible`; §7.1 has `on` AND `frozen`, and both hide. So
   * a frozen layer is written hidden — correct in 3DM, and indistinguishable
   * in the archive from one that was merely off. The bit is right and the
   * DISTINCTION is gone, which is a loss §13.2 says must be named.
   */
  it("⚠⚠ a frozen layer arrives hidden and the loss of `frozen` is COUNTED", () => {
    const d = new Drawing("d", "frozen");
    d.addLayer({ ...makeLayer("Deep"), frozen: true });
    d.add(makeLine("e1" as EntityId, pt(0, 0), pt(1, 1), "Deep"));
    const { out, file } = written(d);
    const table = file.layers();
    const names = Array.from({ length: table.count }, (_, i) => table.get(i).name);
    expect(table.get(names.indexOf("Deep")).visible, "frozen hides in 3DM too").toBe(false);
    expect(out.approximated.get("layerFrozen"), "and the drafter is told").toBe(1);
  }, 60_000);

  /**
   * ⛔ **FIXED 2026-09-18 — WAS: filed on layer 0 silently and uncounted.**
   *
   * The ACTION is deliberately unchanged: the object is still written and still
   * lands on layer 0, because refusing it would trade a misfiled line for a
   * missing one — this writer's own rule that a missing edge is worse than a
   * chord. What was wrong is that no channel said so.
   */
  it("⛔ an entity on an unlisted layer lands on layer 0 and is COUNTED", () => {
    const d = new Drawing("d", "ghost");
    d.addLayer(makeLayer("A"));
    d.addLayer(makeLayer("B"));
    // ⚠ `add` is used rather than a layer id the Drawing knows, on purpose.
    d.add(makeLine("e1" as EntityId, pt(0, 0), pt(1, 1), "Ghost"));
    const { out, file } = written(d);
    expect(out.objects).toBe(1);
    expect(out.skipped.size, "the geometry is not refused").toBe(0);
    expect(out.approximated.get("layerMissing"), "and it is no longer silent").toBe(1);
    expect(file.objects().get(0).attributes()!.layerIndex, "filed under layer 0").toBe(0);
  }, 60_000);

  /**
   * ⛔⛔ **FIXED 2026-09-18 — WAS: a bulged polyline returned as a spline.**
   *
   * The writer was always exact; the reader had no `PolyCurve` branch, so the
   * curve fell through to NURBS and a rounded rectangle came home as a degree-2
   * rational spline of 13 control points. **Measured then: the SHAPE was
   * preserved to 5.3e-5 at 80,000 samples** — it was never a loss of geometry,
   * only of entity kind and of the bulges as values a drafter can type.
   *
   * ⚠ The bulges are asserted against the ones that went IN, so this is the
   * round trip rather than "a polyline came back".
   */
  it("⛔⛔ a bulged polyline returns as a polyline, bulges and all", () => {
    const verts = roundedRectangle();
    const d = drawingOf(makePolyline("e1" as EntityId, verts, true, "0"));
    const out = exportThreeDm(d, writer, "millimeters");
    const back = importThreeDm(out.bytes!, ids(), reader, "", "unitless");
    expect(back.entities).toHaveLength(1);
    const e = back.entities[0]!;
    expect(e.type, "a polyline went out and a polyline came back").toBe("polyline");
    if (e.type !== "polyline") return;
    expect(e.closed).toBe(true);
    expect(e.vertices).toHaveLength(verts.length);
    e.vertices.forEach((v, i) => {
      expect(v.x, `vertex ${i} x`).toBeCloseTo(verts[i]!.x, 9);
      expect(v.y, `vertex ${i} y`).toBeCloseTo(verts[i]!.y, 9);
      expect(v.bulge ?? 0, `vertex ${i} bulge`).toBeCloseTo(verts[i]!.bulge, 12);
    });
  }, 60_000);

  /**
   * ⚠ **A SOLID GOES OUT AS A MESH — and, since 2026-09-23, COMES BACK AS ONE.**
   *
   * ⛔ This test said it *"cannot come back"* and asserted the import refused
   * it — which was Draft failing to read its own export (D5). The export still
   * counts the loss honestly: what returns is a mesh body, not the box's
   * parameters. `threeDmMesh.test.ts` measures the geometry.
   */
  it("⚠ a solid goes out as a mesh, and comes back as a mesh body", () => {
    const d = drawingOf(boxSolid("e1" as EntityId, "0"));
    const { out } = written(d);
    expect(out.approximated.get("solidMesh")).toBe(1);
    const back = importThreeDm(out.bytes!, ids(), reader, "", "unitless");
    expect(back.entities.map((e) => e.type)).toEqual(["solid"]);
    expect(back.unsupported.get("Mesh")).toBeUndefined();
    expect(back.meshes).toMatchObject({ placed: 1, triangles: 12, open: 0 });
  }, 60_000);

  it("exports a tilted trimmed elliptical arc as an exact rational NURBS curve without ellipseArc loss", () => {
    const el = makeEllipse(
      "e1" as EntityId,
      { center: pt(12, -5), major: pt(8, 3), ratio: 0.45, startParam: 0.3, endParam: 3.9 },
      "0",
    );
    const d = drawingOf(el);
    const { out } = written(d);
    expect(out.objects).toBe(1);
    expect(out.approximated.get("ellipseArc")).toBeUndefined();
    const back = importThreeDm(out.bytes!, ids(), reader, "", "unitless");
    expect(back.entities).toHaveLength(1);
    const e = back.entities[0]!;
    expect(e.type).toBe("spline");
    if (e.type !== "spline" || !e.nurbs) return;
    expect(e.nurbs.degree).toBe(2);
    const bs = bsplineOf(e.nurbs);
    const kStart = e.nurbs.knots[e.nurbs.degree]!;
    const kEnd = e.nurbs.knots[e.nurbs.knots.length - 1 - e.nurbs.degree]!;
    const samples = 24;
    for (let i = 0; i <= samples; i++) {
      const f = i / samples;
      const pGot = bsplinePointAt(bs, kStart + (kEnd - kStart) * f);
      // Sample parameter on original ellipse and check curve distance (min distance over fine sweep or matching rational arc points at endpoints & quarters)
      const pStart = ellipsePointAt(el, 0.3);
      const pEnd = ellipsePointAt(el, 3.9);
      if (i === 0) expect(Math.hypot(pGot.x - pStart.x, pGot.y - pStart.y)).toBeLessThan(1e-6);
      if (i === samples) expect(Math.hypot(pGot.x - pEnd.x, pGot.y - pEnd.y)).toBeLessThan(1e-6);
      // Verify point lies strictly on the analytical ellipse equation in local (u, v) frame.
      const M = el.major;
      const a2 = M.x * M.x + M.y * M.y;
      const dx = pGot.x - el.center.x;
      const dy = pGot.y - el.center.y;
      const u = (dx * M.x + dy * M.y) / a2;
      const v = (-dx * M.y + dy * M.x) / (a2 * el.ratio);
      expect(Math.hypot(u, v) - 1).toBeLessThan(1e-6);
    }
  }, 60_000);

  it("exports open and closed fit-point splines as exact degree-3 B-splines rather than polylines", () => {
    for (const closed of [false, true]) {
      const fit = makeSpline(
        "s1" as EntityId,
        { points: [pt(0, 0), pt(6, 9), pt(15, -4), pt(22, 7)], closed },
        "0",
      ) as FitPointSpline;
      const { out } = written(drawingOf(fit));
      expect(out.objects).toBe(1);
      expect(out.approximated.get("splineFit")).toBe(1);
      const back = importThreeDm(out.bytes!, ids(), reader, "", "unitless");
      expect(back.entities).toHaveLength(1);
      const e = back.entities[0]!;
      expect(e.type).toBe("spline");
      if (e.type !== "spline" || !e.nurbs) return;
      expect(e.nurbs.degree).toBe(3);
      const bs = bsplineOf(e.nurbs);
      const sp = splineOf(fit);
      const spanCount = closed ? fit.points.length : fit.points.length - 1;
      for (let i = 0; i <= spanCount * 6; i++) {
        const f = i / (spanCount * 6);
        const expected = splineAt(sp, f);
        const got = bsplinePointAt(bs, f * spanCount);
        expect(Math.hypot(got.x - expected.x, got.y - expected.y)).toBeLessThan(1e-6);
      }
    }
  }, 60_000);
});

// ---------------------------------------------------------------------------

/**
 * A rounded rectangle: four straight runs and two filleted corners.
 *
 * ⚠⚠ **The shape that crashed the export**, and the reason it is a helper rather
 * than an inline literal: three tests need exactly this mixture, and a polyline
 * that lost its straight spans or its bulges would stop testing the defect while
 * still looking like it did.
 */
function roundedRectangle(): { x: number; y: number; bulge: number }[] {
  const quarter = Math.tan(Math.PI / 8); // a 90° bulge
  return [
    { ...pt(0, 0), bulge: 0 },
    { ...pt(10, 0), bulge: quarter },
    { ...pt(12, 2), bulge: 0 },
    { ...pt(12, 8), bulge: -quarter },
    { ...pt(10, 10), bulge: 0 },
    { ...pt(0, 10), bulge: 0 },
  ];
}

const lerp = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

function boxSolid(id: EntityId, layerId: string): SolidEntity {
  return {
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    primitive: { kind: "box", length: 10, width: 6, height: 4 },
  };
}
