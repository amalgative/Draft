import { describe, expect, it } from "vitest";
import {
  CLOSED_FILLED_HALF_WIDTH,
  closedFilledTriangle,
  trimDimLineUnderArrows,
} from "./arrowhead";
import { dimensionGeometry } from "./geometry";
import { makeDimensionFields } from "../scene/dimension";
import { defaultDimStyles, type ArrowKind } from "../scene/dimStyle";
import type { DimGeometry } from "./types";

/**
 * ⛔⛔ **THE REFERENCE APPLICATION'S CLOSED FILLED ARROWHEAD: `DIMASZ` LONG,
 * `DIMASZ / 6` EACH SIDE OF THE LINE.** The numbers are the reference
 * application's own SOLIDs 223 and 224 (its 2027 release) in
 * `fixtures/dwg/refapp-resaved-draft-sample-dimensions-AC1032.dwg` — tips at
 * (10, 45) and (40, 45), bases at x = 11.5 and 38.5, corners at y = 45.25 and
 * 44.75, for `Standard`'s `DIMASZ` 1.5. `dwgRefappResaveDimensions.test.ts`
 * holds Draft's written sample against those bytes; this file holds the shape
 * at other sizes and angles, where the witness cannot reach.
 */
const halfWidthOf = (t: { x: number; y: number }[], angle: number): number => {
  // Distance of each base corner from the axis through the tip.
  const [a, b, tip] = t as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
  const off = (p: { x: number; y: number }) =>
    (p.x - tip.x) * -Math.sin(angle) + (p.y - tip.y) * Math.cos(angle);
  return (off(a) - off(b)) / 2;
};

describe("⛔ the closed filled triangle", () => {
  it("⛔ the reference application's two, exactly: DIMASZ 1.5 at (10, 45) pointing left and (40, 45) pointing right", () => {
    expect(closedFilledTriangle({ at: { x: 40, y: 45 }, angle: 0, size: 1.5 })).toEqual([
      { x: 38.5, y: 45.25 },
      { x: 38.5, y: 44.75 },
      { x: 40, y: 45 },
    ]);
    const left = closedFilledTriangle({ at: { x: 10, y: 45 }, angle: Math.PI, size: 1.5 });
    // ⚠ The upper corner FIRST for the left one too — the reference application
    // mirrors it.
    expect(left.map((p) => [p.x, p.y])).toEqual([
      [11.5, 45.25],
      [11.5, 44.75],
      [10, 45],
    ]);
  });

  for (const size of [0.0625, 1.5, 2.5, 180]) {
    for (const angle of [0, 0.3, Math.PI / 2, 2, Math.PI, -Math.PI / 2, 5.1]) {
      it(`size ${size} at ${angle.toFixed(3)} rad: length = size, full width = size / 3`, () => {
        const t = closedFilledTriangle({ at: { x: 7, y: -3 }, angle, size });
        const along = (p: { x: number; y: number }) => (7 - p.x) * Math.cos(angle) + (-3 - p.y) * Math.sin(angle);
        expect(along(t[0])).toBeCloseTo(size, 9);
        expect(along(t[1])).toBeCloseTo(size, 9);
        expect(t[2]).toEqual({ x: 7, y: -3 });
        expect(Math.abs(halfWidthOf(t, angle))).toBeCloseTo(size / 6, 9);
        // ⚠ The margin: Draft's old head was size / 3 each side, and anything
        // within a hundredth of a sixth would pass the line above as well.
        expect(Math.abs(Math.abs(halfWidthOf(t, angle)) - size / 3)).toBeGreaterThan(size / 7);
      });
    }
  }

  it("the constant is the witness's ratio: 0.25 / 1.5", () => {
    expect(CLOSED_FILLED_HALF_WIDTH).toBe(1 / 6);
    expect(0.25 / 1.5).toBeCloseTo(CLOSED_FILLED_HALF_WIDTH, 15);
  });

  it("⚠ a vertical dimension's two heads list the same side first — cos(π/2) noise does not pick", () => {
    // ⚠ Both bases ON y = 0, where the 1e-17 of noise is not absorbed into a
    // larger coordinate — elsewhere the corners come out level by rounding and
    // this case could not tell an exact comparison from a tolerant one.
    const up = closedFilledTriangle({ at: { x: 0, y: 3 }, angle: Math.PI / 2, size: 3 });
    const down = closedFilledTriangle({ at: { x: 0, y: -3 }, angle: -Math.PI / 2, size: 3 });
    expect([up[0].y, up[1].y, down[0].y, down[1].y].every((y) => y !== 0), "the noise was absorbed").toBe(true);
    expect(up[0].x).toBeCloseTo(-0.5, 12);
    expect(down[0].x).toBeCloseTo(-0.5, 12);
  });
});

const geometryWith = (arrow: ArrowKind, o2x = 40, fit?: string): DimGeometry => {
  const style = { ...defaultDimStyles()[0]!, arrow, ...(fit ? { fit: fit as never } : {}) };
  const e = makeDimensionFields("linear", { x: 10, y: 20 }, { x: o2x, y: 20 }, { x: (10 + o2x) / 2, y: 45 }, {
    axis: "horizontal",
    measurement: o2x - 10,
  });
  return dimensionGeometry(e, style, `${o2x - 10}`)!;
};

describe("⛔ the dimension line stops at a closed filled arrowhead's base", () => {
  it("⛔ the reference application's layout: tips at the extension lines, the line from base to base", () => {
    const g = geometryWith("closed-filled");
    const size = defaultDimStyles()[0]!.arrowSize;
    const xs = g.dimLine.flatMap(([a, b]) => [a.x, b.x]);
    expect(Math.min(...xs)).toBeCloseTo(10 + size, 12);
    expect(Math.max(...xs)).toBeCloseTo(40 - size, 12);
    // The tips themselves are where they were.
    expect(g.arrows.map((a) => a.at.x).sort((p, q) => p - q)).toEqual([10, 40]);
  });

  for (const kind of ["open", "tick", "dot"] as const) {
    it(`${kind}: the line still runs to the tip — only a closed filled head covers it`, () => {
      const xs = geometryWith(kind).dimLine.flatMap(([a, b]) => [a.x, b.x]);
      expect(Math.min(...xs)).toBe(10);
      expect(Math.max(...xs)).toBe(40);
    });
  }

  it("heads flipped outside: the span between the tips stays whole, the stubs start at the bases", () => {
    const g = geometryWith("closed-filled", 11, "arrows-outside");
    expect(g.arrowsOutside).toBe(true);
    const size = defaultDimStyles()[0]!.arrowSize;
    const segs = g.dimLine.map(([a, b]) => [a.x, b.x].sort((p, q) => p - q));
    expect(segs).toContainEqual([10, 11]);
    // The stub outside each tip loses the head's length and keeps the rest.
    expect(segs).toContainEqual([10 - 2 * size, 10 - size]);
    expect(segs).toContainEqual([11 + size, 11 + 2 * size]);
  });

  it("a part the head covers entirely is left whole — not dropped, not turned inside out", () => {
    const g: DimGeometry = {
      measurement: 0,
      extensions: [],
      dimLine: [
        [{ x: 0, y: 0 }, { x: 1, y: 0 }],
        [{ x: 0, y: 0 }, { x: -5, y: 0 }],
      ],
      dimArcs: [],
      centerMark: [],
      arrows: [{ at: { x: 0, y: 0 }, angle: Math.PI, kind: "closed-filled", size: 2 }],
      text: { at: { x: 0, y: 0 }, content: "", height: 1, rotation: 0, hAlign: "center", vAlign: "middle" },
      textOutside: false,
      arrowsOutside: false,
    };
    trimDimLineUnderArrows(g);
    // Pointing −x, the head lies over x ∈ [0, 2]: the first part is under it,
    // and the second runs FORWARD from the tip.
    expect(g.dimLine).toEqual([
      [{ x: 0, y: 0 }, { x: 1, y: 0 }],
      [{ x: 0, y: 0 }, { x: -5, y: 0 }],
    ]);
  });

  it("the base is ON the part, exactly — no sin(π) lifting it off the line", () => {
    const g = geometryWith("closed-filled");
    for (const [a, b] of g.dimLine) expect([a.y, b.y]).toEqual([45, 45]);
  });
});
