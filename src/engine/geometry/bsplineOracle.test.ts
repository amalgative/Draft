import { describe, expect, it } from "vitest";
import { bsplineDerivatives, bsplineRefusal, type BSpline } from "./bspline";

/**
 * ⛔⛔ **THE DRIFT GATE — Draft's NURBS evaluator against an INDEPENDENT one.**
 *
 * Decided 2026-09-03: Draft keeps its own evaluator and the
 * geometry-kernel project keeps its own, **and this test is the price of that
 * choice.** Two implementations of one piece of mathematics, in two
 * repositories, by two different algorithms — Draft differentiates the control
 * net and re-runs de Boor; the kernel evaluates basis-function derivatives
 * (NURBS Book A2.3). They agree today. Nothing but this file would tell anyone
 * the day they stop.
 *
 * ⚠⚠ **The oracle is `geomdl`, NOT the other implementation.** Comparing the
 * two against each other would be the round trip compared to itself: they could
 * drift together and agree all the way down. Both are pinned to a third-party
 * Python library following The NURBS Book, so a divergence between them implies
 * at least one has moved off the mathematics — which is the thing worth
 * catching.
 *
 * ⚠ **The golden is COPIED into this repository on purpose, and that is not the
 * vendoring mistake this project has made before.** A vendored module falls
 * behind because the thing it copies keeps changing; these are geomdl's values
 * for fixed curves — arithmetic, not behaviour. There is no upstream version of
 * "what a degree-3 B-spline evaluates to". ⚠ What CAN go stale is coverage: if
 * the kernel adds a case, this file will not know. `PLANAR_CASES` below is
 * asserted exactly, so adding one there and not here is visible.
 *
 * Provenance: `geometry-kernel/test/oracle/nurbs.golden.json`, oracle
 * `geomdl+scipy`, copied 2026-09-03 at **md5 e4204b15f3fc8e96c209c56156bab10d**
 * — 14 cases, 11 of them planar. Regenerate there with `npm run
 * oracle:generate`; it is not generated here and must never be.
 *
 * ⚠ **The hash is recorded so provenance can be CHECKED rather than merely
 * stated.** The kernel session can change that file without telling Draft, and
 * this copy would go on passing against a snapshot nobody had compared:
 *
 * ```
 * md5sum src/engine/geometry/__fixtures__/nurbs.golden.json \
 *        ~/Dev/geometry-kernel/test/oracle/nurbs.golden.json
 * ```
 *
 * ⚠ Deliberately NOT a test that reads the sibling repository. It would pass by
 * SKIPPING wherever that path does not exist — on another machine, in CI —
 * and a skip is a negative that reports green, which is the failure this
 * repository has been bitten by before.
 */

interface GoldenCase {
  name: string;
  input: {
    degree: number;
    controls: number[][];
    knots: number[];
    weights?: number[];
    params: number[];
  };
  samples: { u: number; point: number[]; first: number[]; second: number[] }[];
}

/**
 * ⚠ Imported rather than read from disk: a test under `src/` has no `node:fs`
 * (that is why `tools/` exists and why the register's gate lives there), and
 * `resolveJsonModule` makes the import exact. It reaches no production module
 * graph — nothing outside this file imports it — so it is not bundled.
 */
import goldenJson from "./__fixtures__/nurbs.golden.json";

const GOLDEN = goldenJson as unknown as { oracle: string; cases: GoldenCase[] };

/** Draft's evaluator is PLANAR; the kernel's is not. Only z = 0 cases apply. */
const isPlanar = (c: GoldenCase) => c.input.controls.every((p) => Math.abs(p[2]) < 1e-12);
const planar = GOLDEN.cases.filter(isPlanar);

/**
 * ⚠⚠ **The two quantities are normalised DIFFERENTLY, and this is the
 * interesting part of the file.**
 *
 * The kernel reported agreement "to 8.7e-14 on the second derivative"; measuring
 * the same curves here gave **2.13e-9**, five orders apart. Neither is wrong —
 * we divided by different things. On `extreme-weights`, whose weights span
 * 1e-3..1e3, the second derivative has magnitude **8.16e+7**: an absolute error
 * of 1.49e-8 is 2.13e-9 of the drawing's size and **1.83e-16 of the quantity
 * itself**, which is machine epsilon.
 *
 * **A tolerance answers a question, and the question is which scale the error
 * matters against.** A POINT is a position, so the geometric extent is its
 * natural scale — an error of 1e-9 mm is meaningless whatever the curve does. A
 * DERIVATIVE is not a position; nothing about the drawing bounds it, and
 * dividing it by the drawing's size flatters or punishes it arbitrarily
 * depending on the weights. So points are measured against the control net's
 * extent and derivatives against their own magnitude.
 */
const scaleOf = (c: GoldenCase) =>
  Math.max(1, ...c.input.controls.flatMap((p) => [Math.abs(p[0]), Math.abs(p[1])]));

const toDraft = (c: GoldenCase): BSpline => ({
  degree: c.input.degree,
  controls: c.input.controls.map((p) => ({ x: p[0], y: p[1] })),
  knots: c.input.knots,
  ...(c.input.weights ? { weights: c.input.weights } : {}),
});

const err = (a: { x: number; y: number }, b: number[]) => Math.hypot(a.x - b[0], a.y - b[1]);

describe("the golden is what this file thinks it is", () => {
  it("⚠ the oracle is geomdl, and says so in the file", () => {
    // If the golden is ever regenerated from the kernel's OWN evaluator, this
    // test becomes a comparison of Draft against a sibling rather than against
    // mathematics, and it would still pass. The provenance is the guard.
    expect(GOLDEN.oracle).toContain("geomdl");
  });

  it("⚠⚠ exactly 11 planar cases — coverage cannot shrink unnoticed", () => {
    // A gate that quietly checked ZERO cases would pass. This is the vacuity
    // check, and it also catches the golden being replaced by a smaller one.
    expect(planar).toHaveLength(11);
    expect(planar.map((c) => c.name).sort()).toEqual(
      [
        "circle-huge-offset",
        "circle-rational-quadratic",
        "circle-tiny",
        "cubic-bezier",
        "cubic-clamped-nonuniform",
        "degree1-polyline",
        "extreme-weights",
        "near-coincident-controls",
        "quarter-circle-offset-domain",
        "repeated-interior-knot-c0",
        "symmetric-s-cubic",
      ].sort(),
    );
  });

  it("⚠ every planar case has samples to check", () => {
    for (const c of planar) expect(c.samples.length).toBeGreaterThan(2);
  });

  it("⚠⚠ Draft ACCEPTS every case the oracle considers valid", () => {
    /**
     * `bsplineRefusal` gained two new refusals on 2026-09-03 — a collapsed START
     * span and non-positive weights. **A refusal that turns away a curve geomdl
     * evaluates happily is a false positive**, and it would show up here as a
     * skipped case rather than a failure if this were not asserted.
     */
    for (const c of planar) expect(bsplineRefusal(toDraft(c)), c.name).toBeNull();
  });
});

describe("⛔ Draft agrees with geomdl", () => {
  for (const c of planar) {
    it(`${c.name}`, () => {
      const s = toDraft(c);
      const scale = scaleOf(c);
      for (const sm of c.samples) {
        const [p, d1, d2] = bsplineDerivatives(s, sm.u, 2);
        // A position, against the geometry's own extent.
        expect(err(p, sm.point) / scale, `point at u=${sm.u}`).toBeLessThan(1e-14);
        // Derivatives, against their own magnitude — see the note above.
        const m1 = Math.max(1, Math.hypot(sm.first[0], sm.first[1]));
        const m2 = Math.max(1, Math.hypot(sm.second[0], sm.second[1]));
        expect(err(d1, sm.first) / m1, `first at u=${sm.u}`).toBeLessThan(1e-12);
        expect(err(d2, sm.second) / m2, `second at u=${sm.u}`).toBeLessThan(1e-11);
      }
    });
  }
});
