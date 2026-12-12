import { describe, expect, it } from "vitest";
import { geometricCentreOf, polygonMoment } from "./centroid";
import { DEFAULT_APPEARANCE, makePolyline, type Entity } from "../scene/entity";
import { makeHatchFields } from "../scene/hatch";
import { pt } from "./vec";

/**
 * §2.5's GEOMETRIC CENTRE — the area centroid, and every case here is one where
 * a cheaper answer would be visibly wrong.
 *
 * The fixtures are chosen so an independent hand calculation exists for each: a
 * rectangle whose centroid is its middle, an L whose two rectangles can be
 * weighted by hand, a circle built from BULGES whose answer must come back as
 * its centre, and a hatch whose island pushes the answer a computable distance.
 */
const L = "0";
const v = (x: number, y: number, bulge = 0) => ({ ...pt(x, y), bulge });
const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) < tol;

describe("the area centroid of a closed polyline", () => {
  it("puts a rectangle's centre in the middle", () => {
    const e = makePolyline("p", [v(0, 0), v(10, 0), v(10, 6), v(0, 6)], true, L);
    const c = geometricCentreOf(e);
    expect(c).not.toBeNull();
    expect(near(c!.x, 5)).toBe(true);
    expect(near(c!.y, 3)).toBe(true);
  });

  it("weights an L-SHAPE by area, not by vertex count", () => {
    // Two rectangles: 6x2 at the bottom (area 12, centroid (3,1)) and 2x4 above
    // the left end (area 8, centroid (1,4)). By hand:
    //   x = (12*3 + 8*1) / 20 = 44/20 = 2.2
    //   y = (12*1 + 8*4) / 20 = 44/20 = 2.2
    // The MEAN OF THE VERTICES is (2.0, 2.0), and the BOUNDS CENTRE is (3, 3) —
    // so this fixture separates all three answers, which is why it is here.
    const e = makePolyline(
      "l",
      [v(0, 0), v(6, 0), v(6, 2), v(2, 2), v(2, 6), v(0, 6)],
      true,
      L,
    );
    const c = geometricCentreOf(e);
    expect(near(c!.x, 2.2)).toBe(true);
    expect(near(c!.y, 2.2)).toBe(true);
  });

  it("answers a CIRCLE drawn as two bulged spans with its centre", () => {
    // A polyline circle is two vertices, each with a half-turn bulge
    // (tan(π/4) = 1). Its chord polygon has NO AREA — every square unit is in
    // the two circular segments — so this is the case that proves the arc term
    // carries the whole answer rather than merely correcting it.
    const e = makePolyline("c", [v(0, 0, 1), v(10, 0, 1)], true, L);
    const c = geometricCentreOf(e);
    expect(c).not.toBeNull();
    expect(near(c!.x, 5, 1e-9)).toBe(true);
    expect(near(c!.y, 0, 1e-9)).toBe(true);
  });

  it("moves the centroid TOWARDS a bulge that adds area", () => {
    // A square with one side bowed outward. The centroid must move that way, and
    // a chord-only answer would leave it dead centre — the defect this term
    // exists to prevent, stated as a comparison rather than a magic number.
    const flat = makePolyline("f", [v(0, 0), v(10, 0), v(10, 10), v(0, 10)], true, L);
    const bowed = makePolyline("b", [v(0, 0), v(10, 0, 0.4), v(10, 10), v(0, 10)], true, L);
    const a = geometricCentreOf(flat)!;
    const b = geometricCentreOf(bowed)!;
    expect(near(a.x, 5)).toBe(true);
    expect(near(a.y, 5)).toBe(true);
    // The bulge is on the x = 10 side, so the answer moves in +x and stays put in y.
    expect(b.x).toBeGreaterThan(a.x);
    expect(near(b.y, 5, 1e-9)).toBe(true);
  });

  it("refuses an OPEN polyline — it bounds no region", () => {
    const e = makePolyline("o", [v(0, 0), v(10, 0), v(10, 6)], false, L);
    expect(geometricCentreOf(e)).toBeNull();
  });

  it("refuses a degenerate outline rather than answering an infinity", () => {
    const e = makePolyline("d", [v(0, 0), v(10, 0), v(20, 0)], true, L);
    expect(geometricCentreOf(e)).toBeNull();
  });
});

describe("a HATCH subtracts its islands", () => {
  const square = (x0: number, y0: number, w: number, h: number) => [
    pt(x0, y0),
    pt(x0 + w, y0),
    pt(x0 + w, y0 + h),
    pt(x0, y0 + h),
  ];

  const hatch = (loops: ReturnType<typeof square>[]): Entity => ({
    id: "h",
    layerId: L,
    ...DEFAULT_APPEARANCE,
    ...makeHatchFields([], loops),
  });

  it("leaves a CONCENTRIC island's centroid where it was", () => {
    const c = geometricCentreOf(hatch([square(0, 0, 10, 10), square(4, 4, 2, 2)]));
    expect(near(c!.x, 5)).toBe(true);
    expect(near(c!.y, 5)).toBe(true);
  });

  it("pushes the centroid AWAY from an off-centre island", () => {
    // Outer 10x10 (area 100, centroid (5,5)); island 2x2 at (1,1)-(3,3)
    // (area 4, centroid (2,2)). By hand:
    //   x = (100*5 - 4*2) / 96 = 492/96 = 5.125
    const c = geometricCentreOf(hatch([square(0, 0, 10, 10), square(1, 1, 2, 2)]));
    expect(near(c!.x, 5.125)).toBe(true);
    expect(near(c!.y, 5.125)).toBe(true);
  });

  it("subtracts an island by MAGNITUDE, whichever way it was traced", () => {
    // The stored loops are a cache and do not promise a winding. An island traced
    // the same way round as its outer loop must still be a hole.
    const forward = square(1, 1, 2, 2);
    const reversed = [...forward].reverse();
    const a = geometricCentreOf(hatch([square(0, 0, 10, 10), forward]))!;
    const b = geometricCentreOf(hatch([square(0, 0, 10, 10), reversed]))!;
    expect(near(a.x, b.x)).toBe(true);
    expect(near(a.y, b.y)).toBe(true);
    expect(near(a.x, 5.125)).toBe(true);
  });

  it("refuses when an island cancels its outer loop exactly", () => {
    expect(geometricCentreOf(hatch([square(0, 0, 10, 10), square(0, 0, 10, 10)]))).toBeNull();
  });
});

describe("polygonMoment's own contract", () => {
  it("reports a SIGNED area that follows the winding", () => {
    const ccw = polygonMoment([pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)])!;
    const cw = polygonMoment([pt(0, 10), pt(10, 10), pt(10, 0), pt(0, 0)])!;
    expect(near(ccw.area, 100)).toBe(true);
    expect(near(cw.area, -100)).toBe(true);
    // The centroid does NOT follow the winding — it is a position, not a measure.
    expect(near(ccw.centroid.x, cw.centroid.x)).toBe(true);
    expect(near(ccw.centroid.y, cw.centroid.y)).toBe(true);
  });
});
