import { describe, expect, it } from "vitest";
import { importSvg } from "./svgImport";
import type { SplineEntity } from "../engine/scene/entity";

/**
 * §13.2's approximated channel in the SVG importer.
 *
 * ⚠⚠ **This importer did not have one until 2026-09-03.** `dxfImport` gained it
 * the day before, and both resample through the same function on the same
 * reasoning — **a fix applied to one instance rather than to the pattern.**
 * Every bézier in every SVG becomes §5.8's fit-point spline, which is an
 * approximation of a curve the file described exactly, and Draft reported it
 * nowhere.
 */
let n = 0;
const ids = () => {
  n = 0;
  return () => `s${++n}`;
};
const svg = (body: string) =>
  importSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">${body}</svg>`, ids());

describe("⛔ a curve the file drew exactly ARRIVES exactly", () => {
  /**
   * ⚠⚠ **This file asserted the opposite until 2026-09-03**, and it was right
   * to: every bézier was resampled into §5.8's fit points, and these tests
   * existed because §13.2's `approximated` channel was missing from this
   * importer while DXF had one.
   *
   * Then §5.8's refusal of control-vertex curves was reversed on a measurement
   * — 16 of 10,194 splines in three of the real drawings carry fit points,
   * 0.16% — and this importer's own note turned out to have named the fix years
   * before it was possible: *"a cubic bézier IS a degree-3 B-spline… what IS an
   * approximation is storing the result as fit points."*
   */
  it("⚠⚠ a cubic bézier is preserved, not approximated", () => {
    const r = svg(`<path d="M 0 0 C 10 30 30 -20 40 0"/>`);
    expect(r).not.toBeNull();
    expect(r!.approximated).toBe(0);
    const s = r!.entities.find((e) => e.type === "spline") as SplineEntity;
    expect(s?.nurbs, "the bézier was not kept as a curve").toBeDefined();
    expect(s.nurbs!.degree).toBe(3);
    expect(s.nurbs!.controls).toHaveLength(4);
  });

  it("⚠⚠ and its CONTROL POINTS are where the file put them", () => {
    // The strongest check available: a bézier's controls are exactly the four
    // points the `C` command names, so a preserved curve can be compared with
    // the text of the file rather than with another computation.
    const r = svg(`<path d="M 0 0 C 10 30 30 -20 40 0"/>`);
    const s = r!.entities.find((e) => e.type === "spline") as SplineEntity;
    /**
     * ⚠ The Y VALUES ARE FLIPPED, and that is the importer working rather than
     * a discrepancy: SVG's y runs downward and Draft's upward, so `y = 0` in a
     * 100-tall viewBox arrives at `y = 100`. The x values pass through
     * untouched, which is what makes them the clean half of this check.
     */
    const got = s.nurbs!.controls.map((p) => [Math.round(p.x), Math.round(p.y)]);
    expect(got.map((g) => g[0])).toEqual([0, 10, 30, 40]);
    expect(got[0][1]).toBe(100);
    expect(got[3][1]).toBe(100);
    // ...and the two interior controls are on opposite sides, as the path says.
    expect(got[1][1]).toBeLessThan(100);
    expect(got[2][1]).toBeGreaterThan(100);
  });

  it("counts nothing for a whole path of them", () => {
    const r = svg(
      `<path d="M 0 0 C 10 30 30 -20 40 0"/><path d="M 0 50 C 10 80 30 30 40 50"/>`,
    );
    expect(r!.approximated).toBe(0);
    expect(r!.entities.filter((e) => e.type === "spline")).toHaveLength(2);
  });

  it("⚠ a QUADRATIC is raised to a cubic, which is exact, and kept", () => {
    const r = svg(`<path d="M 0 0 Q 20 40 40 0"/>`);
    expect(r!.approximated).toBe(0);
    const s = r!.entities.find((e) => e.type === "spline") as SplineEntity;
    expect(s?.nurbs).toBeDefined();
  });

  it("⚠⚠ PRESERVED FROM INSIDE A GROUP, with the transform on the CONTROLS", () => {
    /**
     * The nesting case this file was written for, now asking the better
     * question. An affine map of a bézier is the bézier through the mapped
     * control points, so a curve inside two transforms is still exact — where
     * mapping the SAMPLES would have baked the approximation in permanently.
     */
    const r = svg(
      `<g transform="translate(5,5)"><g transform="scale(2)">` +
        `<path d="M 0 0 C 10 30 30 -20 40 0"/></g></g>`,
    );
    expect(r!.entities).toHaveLength(1);
    expect(r!.approximated).toBe(0);
    const s = r!.entities[0] as SplineEntity;
    expect(s.nurbs).toBeDefined();
    // scale 2 then translate 5: the first control lands at (5, 5) in SVG's
    // frame, whatever the y-flip does to it.
    expect(Math.abs(s.nurbs!.controls[0].x - 5)).toBeLessThan(1e-9);
  });

  it("⚠⚠ geometry that arrives EXACTLY is still not counted — the vacuity case", () => {
    const r = svg(
      `<line x1="0" y1="0" x2="10" y2="10"/><rect x="0" y="0" width="5" height="5"/>` +
        `<polyline points="0,0 5,5 10,0"/>`,
    );
    expect(r!.entities.length).toBeGreaterThan(0);
    expect(r!.approximated).toBe(0);
  });

  it("⚠ a CIRCLE is exact in Draft and must not count", () => {
    expect(svg(`<circle cx="10" cy="10" r="5"/>`)!.approximated).toBe(0);
  });
});

describe("⛔ what IS still approximated, and it was filed under the wrong heading", () => {
  it("⚠⚠ an elliptical arc under a non-similarity transform is APPROXIMATED, not unsupported", () => {
    /**
     * ⚠⚠ **It was reported through `unsupported` until 2026-09-03.** §13.2
     * separates the channels because a drafter acts differently on each:
     * `unsupported` is what did NOT arrive, `approximated` is geometry that DID
     * arrive but not as drawn. This arc arrives — sampled. Calling it
     * unsupported said something was missing when it was there and inexact.
     *
     * ⚠ Found because preserving béziers left `approximated` with NO user in
     * this importer. **A channel with nothing routed to it is a question worth
     * asking**, and the answer was that its one real case had been under the
     * other heading all along.
     */
    const r = svg(
      `<g transform="matrix(2,0,0,1,0,0)"><path d="M 0 0 A 10 5 0 0 1 20 0"/></g>`,
    );
    expect(r!.approximated).toBeGreaterThan(0);
  });

  it("⚠ a circular arc under a plain transform is EXACT and counts nothing", () => {
    // The control that stops the assertion above being satisfied by counting
    // every arc: this one becomes a real arc entity, not a sampling.
    const r = svg(`<path d="M 0 0 A 10 10 0 0 1 20 0"/>`);
    expect(r!.approximated).toBe(0);
    expect(r!.entities.some((e) => e.type === "arc")).toBe(true);
  });
});
