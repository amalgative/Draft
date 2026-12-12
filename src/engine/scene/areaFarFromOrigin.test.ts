import { describe, expect, it } from "vitest";
import { loopArea } from "./layout";
import { loopArea2 } from "./profile";

/**
 * ⚠⚠ **Draft's own area functions returned ZERO for real drawings, and one of
 * them backs the drafter-facing AREA command (§5.9).**
 *
 * The shoelace term multiplies two coordinates together. On a survey grid every
 * coordinate is near 1e6, so those products are ~1e12 and a small shape's area
 * is the difference between huge nearly-equal numbers. A double's sixteen digits
 * are consumed by the offset before the shape is reached.
 *
 * | shape           | true | before          |
 * |-----------------|------|-----------------|
 * | 10 wide at 1e8  | 100  | 100    (fine)   |
 * | 1 mm at 1e6     | 1e-6 | out by 120x     |
 * | 1 cm at 1e7     | 1e-4 | **0**           |
 * | 1 unit at 1e9   | 1    | **0**           |
 *
 * Both now measure about the loop's first point — exactly translation-invariant
 * in real arithmetic, so nothing about the answer changes except how much
 * precision is left to express it.
 *
 * ⚠ Found by TRANSFERRING a finding rather than by testing Draft: the
 * geometry-kernel session hit the identical defect in their own `loopArea` while
 * diagnosing a union that returned no area, and said so instead of only fixing
 * their side. Draft's two copies were independently written and independently
 * wrong, and no Draft fixture had ever placed a small shape far from the origin.
 */
const sq = (n: number, off: number) => [
  { x: off, y: off },
  { x: off + n, y: off },
  { x: off + n, y: off + n },
  { x: off, y: off + n },
];

/** `loopArea2` is twice the SIGNED area and wants an explicitly closed loop. */
const areaCmd = (n: number, off: number): number =>
  Math.abs(loopArea2([...sq(n, off), sq(n, off)[0]!])) / 2;

describe("§5.9 area is measured about the shape, not about the origin", () => {
  it.each([
    [10, 0],
    [10, 1e3],
    [10, 1e8],
    [0.1, 1e6],
    [1, 1e6],
    [1, 1e9],
    [100, 1e9],
  ])("a %f square at %f measures its own area", (n, off) => {
    expect(areaCmd(n, off)).toBeCloseTo(n * n, 9);
    expect(loopArea(sq(n, off))).toBeCloseTo(n * n, 9);
  });

  it("⚠⚠ the cases that used to return exactly ZERO", () => {
    // The whole point. Before localising, both of these were 0 — a drafter's
    // shape reported as having no area at all, with no error.
    expect(areaCmd(1, 1e9)).toBeGreaterThan(0.99);
    expect(areaCmd(0.01, 1e7)).toBeGreaterThan(0.99e-4);
    expect(loopArea(sq(1, 1e9))).toBeGreaterThan(0.99);
    expect(loopArea(sq(0.01, 1e7))).toBeGreaterThan(0.99e-4);
  });

  it("⚠ the SIGN survives, which `orientedLoop` depends on", () => {
    // Subtracting a constant point from every term is translation-invariant, so
    // winding is untouched — but it is the kind of thing a 'harmless' refactor
    // breaks, and profile orientation is decided by this sign alone.
    const ccw = [...sq(1, 1e6), sq(1, 1e6)[0]!];
    expect(Math.sign(loopArea2(ccw))).toBe(1);
    expect(Math.sign(loopArea2([...ccw].reverse()))).toBe(-1);
  });

  it("⚠ what is STILL lost, and it is the coordinates rather than the formula", () => {
    /**
     * A millimetre square at 1e6 is out by about 1e-8 relative, and no formula
     * can recover it: `1e6 + 0.001` is not exactly representable, so the error
     * is in the INPUTS before any arithmetic runs. Recorded rather than hidden,
     * because "we fixed the area functions" invites the belief that any shape at
     * any offset is now exact, and that is not true.
     */
    const rel = Math.abs(areaCmd(1e-3, 1e6) - 1e-6) / 1e-6;
    expect(rel).toBeLessThan(1e-6); // vastly better than the 120x it was
    expect(rel).toBeGreaterThan(0); // and still not exact
  });
});

/**
 * ⚠⚠ **The whole CLASS, swept — because fixing the two functions I found first
 * was not fixing the pattern.**
 *
 * The geometry-kernel session hit the identical defect in their extrusion fillet
 * and asked whether `loopArea` was the only instance in Draft. It was not: SIX
 * accumulators multiply two or three absolute coordinates together, and every one
 * of them fails somewhere.
 *
 * | function                       | feeds                     | failed at |
 * |--------------------------------|---------------------------|-----------|
 * | `layout.loopArea`              | viewport areas            | 1e7       |
 * | `profile.loopArea2`            | AREA command, winding     | 1e7       |
 * | `massProperties`               | MASSPROP volume/centroid  | 1e9       |
 * | `centroid.polygonMoment`       | area centroids            | 1e9       |
 * | `revcloud.signedArea`          | revision-cloud winding    | 1e9       |
 * | `arrangement.signedArea`       | hatch loop winding        | 1e9       |
 * | `plotPdf.signedArea`           | PDF ring winding          | 1e9       |
 * | `solid.area2`                  | solid ring winding        | 1e9       |
 *
 * ⚠ The winding ones fail differently and worse than they look: the sum reaches
 * exactly ZERO, so `Math.sign` is 0 and the loop has NO direction — a hatch or a
 * revision cloud whose inside and outside are undecided, rather than swapped.
 */
describe("§5.9 the whole class — every area accumulator, far from the origin", () => {
  it("MASSPROP measures a box's volume and centroid at 1e11", async () => {
    const { solidMassProperties } = await import("./massProperties");
    for (const off of [0, 1e6, 1e9, 1e11]) {
      const solid = {
        id: "s", type: "solid", layerId: "0",
        at: { x: off, y: off }, rotation: 0, elevation: off,
        primitive: { kind: "box", length: 2, width: 2, height: 2 },
      } as unknown as Parameters<typeof solidMassProperties>[0];
      const m = solidMassProperties(solid);
      // Before localising, 1e9 gave a volume of 2.67e9 for a box of 8.
      expect(m.volume).toBeCloseTo(8, 6);
      expect(m.centroid.x).toBeCloseTo(off, 6);
    }
  });

  it("polygonMoment returns an area and a centroid rather than NULL at 1e11", async () => {
    const { polygonMoment } = await import("../geometry/centroid");
    for (const off of [0, 1e6, 1e9, 1e11]) {
      const loop = [
        { x: off, y: off }, { x: off + 2, y: off },
        { x: off + 2, y: off + 2 }, { x: off, y: off + 2 }, { x: off, y: off },
      ];
      const m = polygonMoment(loop);
      // Before localising this was null at 1e9: every cross term cancelled, the
      // sum was exactly zero, and the guard refused a square as enclosing nothing.
      expect(m).not.toBeNull();
      expect(Math.abs(m!.area)).toBeCloseTo(4, 6);
      expect(m!.centroid.x).toBeCloseTo(off + 1, 6);
    }
  });

  it("⚠⚠ winding SIGN survives, where it used to become exactly zero", async () => {
    const { signedArea: revcloud } = await import("../geometry/revcloud");
    const { signedArea: hatch } = await import("../hatch/arrangement");
    for (const off of [0, 1e6, 1e9, 1e11, 1e13]) {
      const ccw = [
        { x: off, y: off }, { x: off + 2, y: off },
        { x: off + 2, y: off + 2 }, { x: off, y: off + 2 },
      ];
      const cw = [...ccw].reverse();
      for (const f of [revcloud, hatch]) {
        // ⚠ Not "the sign is right" but "the sign EXISTS" — 0 is neither, and 0
        // is what these returned. A loop with no direction has no inside.
        expect(Math.sign(f(ccw))).toBe(1);
        expect(Math.sign(f(cw))).toBe(-1);
      }
    }
  });
});

