import { describe, expect, it } from "vitest";
import { importDxf } from "./dxfImport";

/**
 * ⛔⛔ **A WIPEOUT'S DECLARED PIXEL SIZE WAS IGNORED.**
 *
 * `dxfImport` read codes `11`/`12` as a wipeout's whole-image edges, under a
 * comment saying that was *"correct here only because a wipeout is 1 × 1
 * pixel"* — an assumption about what a WRITER puts in a file, verified against
 * one corpus and enforced by nothing.
 *
 * Measured 2026-09-09: a `WIPEOUT` declaring `13 = 2.0` imported **one unit
 * wide instead of two**, silently. Latent, because the reference application writes
 * `1 × 1` and both real wipeouts do — but a mask at half its size hides
 * half of what it was drawn to hide, and nothing would have said so.
 *
 * ⚠⚠ **Found by auditing my OWN unreachability claims after getting one wrong.**
 * The `dxfExport.degraded.viewports` key was recorded as dead twice and was not.
 * Re-reading every similar claim produced a discriminator worth keeping:
 *
 * | claim backed by | verdict |
 * |---|---|
 * | a TYPE — a closed union, a missing field | held, every time |
 * | an assumption about EXTERNAL DATA | wrong, both times |
 *
 * `SelectionRequest` has no `keywords` field, so "selection requests carry no
 * keywords" is enforced. `PlotPrimitive` is closed, so its sinks' exhaustiveness
 * is compile-checked. **Nothing enforced "a wipeout is 1 × 1", and nothing
 * enforced "a viewport is on a layout".**
 *
 * ⚠ The fix removes the assumption rather than documenting it: both raster cases
 * now compute edges the same way, `u_edge = 11 × 13`, and the wipeout path
 * reduces to its old behaviour for every file that says `1 × 1`.
 */

const dxf = (pairs: [number, string][]): string =>
  ["0", "SECTION", "2", "ENTITIES", ...pairs.flatMap(([c, v]) => [String(c), v]), "0", "ENDSEC", "0", "EOF"].join("\n");

/** A wipeout whose U and V vectors are one unit, declared as `px` × `py` pixels. */
const wipeout = (px?: string, py?: string): string =>
  dxf([
    [0, "WIPEOUT"], [8, "0"],
    [10, "0.0"], [20, "0.0"], [30, "0.0"],
    [11, "1.0"], [21, "0.0"], [31, "0.0"],
    [12, "0.0"], [22, "1.0"], [32, "0.0"],
    ...(px === undefined ? [] : ([[13, px]] as [number, string][])),
    ...(py === undefined ? [] : ([[23, py]] as [number, string][])),
    [280, "0"],
  ]);

/** The width and height of whatever points the imported entity holds. */
function extent(text: string): { w: number; h: number; count: number } {
  let n = 0;
  const res = importDxf(text, () => `w${n++}`);
  const xs: number[] = [];
  const ys: number[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (typeof o.x === "number" && typeof o.y === "number") {
        xs.push(o.x);
        ys.push(o.y);
      } else Object.values(o).forEach(walk);
    }
  };
  res.entities.forEach(walk);
  return {
    w: xs.length ? Math.max(...xs) - Math.min(...xs) : NaN,
    h: ys.length ? Math.max(...ys) - Math.min(...ys) : NaN,
    count: res.entities.length,
  };
}

describe("⛔ a wipeout is the size its file says it is", () => {
  it("the fixture imports exactly one entity with geometry — the control", () => {
    // Without this, a fixture that imported NOTHING would make every case below
    // compare NaN to NaN and read however the matcher happens to.
    const one = extent(wipeout("1.0", "1.0"));
    expect(one.count).toBe(1);
    expect(Number.isFinite(one.w) && Number.isFinite(one.h)).toBe(true);
  });

  it("⚠ 1 x 1 pixels is one unit — the shape every real file from the reference application writes", () => {
    const { w, h } = extent(wipeout("1.0", "1.0"));
    expect(w).toBeCloseTo(1, 9);
    expect(h).toBeCloseTo(1, 9);
  });

  it("⛔⛔ 2 x 2 pixels is TWO units, not one", () => {
    const { w, h } = extent(wipeout("2.0", "2.0"));
    expect(w, "the mask imported at half its size and nothing said so").toBeCloseTo(2, 9);
    expect(h).toBeCloseTo(2, 9);
  });

  /** ⚠ Non-square, so a single shared scale factor cannot pass this. */
  it("⛔ 2 x 3 pixels is two by three", () => {
    const { w, h } = extent(wipeout("2.0", "3.0"));
    expect(w).toBeCloseTo(2, 9);
    expect(h).toBeCloseTo(3, 9);
  });

  /** ⚠ A file that omits the codes reads exactly as it did before the fix. */
  it("⚠ omitting the pixel size defaults to 1, unchanged", () => {
    const { w, h } = extent(wipeout());
    expect(w).toBeCloseTo(1, 9);
    expect(h).toBeCloseTo(1, 9);
  });
});
