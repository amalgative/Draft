import { describe, expect, test } from "vitest";
import { autoPrefix, measureRadial, radialDimensionGeometry } from "./radialGeometry";
import { makeDimensionFields, type DimType } from "../scene/dimension";
import { defaultDimStyles, type DimStyle } from "../scene/dimStyle";
import { dist, pt } from "../geometry/vec";

const style = (over: Partial<DimStyle> = {}): DimStyle => ({
  ...defaultDimStyles()[0],
  ...over,
});

/** A circle of radius 20 at the origin, dimensioned from `placement`. */
const radial = (placement: { x: number; y: number }, dimType: DimType = "radial") =>
  makeDimensionFields(dimType, pt(20, 0), pt(20, 0), placement, { vertex: pt(0, 0) });

describe("measurement", () => {
  test("radial reports the radius, diameter twice it", () => {
    expect(measureRadial(radial(pt(10, 0), "radial"))).toBe(20);
    expect(measureRadial(radial(pt(10, 0), "diameter"))).toBe(40);
  });

  test("R and Ø are prepended automatically (§8.7)", () => {
    expect(autoPrefix("radial")).toBe("R");
    expect(autoPrefix("diameter")).toBe("Ø");
    expect(autoPrefix("linear")).toBe("");

    const g = radialDimensionGeometry(radial(pt(10, 0)), style(), "20")!;
    expect(g.text.content).toBe("R20");
    const d = radialDimensionGeometry(radial(pt(10, 0), "diameter"), style(), "40")!;
    expect(d.text.content).toBe("Ø40");
  });

  test("the style's own prefix sits INSIDE the automatic one", () => {
    // `R` identifies the quantity; the style prefix qualifies it. Reversing them
    // gives `TYP R20`, which reads as a note rather than a radius.
    const g = radialDimensionGeometry(radial(pt(10, 0)), style({ prefix: "TYP " }), "20")!;
    expect(g.text.content).toBe("RTYP 20");
  });
});

describe("inside the curve (§8.7)", () => {
  test("a radial dimension runs from the CENTRE to the edge", () => {
    const g = radialDimensionGeometry(radial(pt(10, 0)), style(), "20")!;
    expect(g.dimLine).toHaveLength(1);
    expect(g.dimLine[0][0]).toEqual(pt(0, 0));
    expect(g.dimLine[0][1].x).toBeCloseTo(20);
  });

  test("a diameter dimension runs edge to EDGE, through the centre", () => {
    const g = radialDimensionGeometry(radial(pt(10, 0), "diameter"), style(), "40")!;
    expect(g.dimLine[0][0].x).toBeCloseTo(-20);
    expect(g.dimLine[0][1].x).toBeCloseTo(20);
  });

  test("a diameter gets TWO arrowheads, a radius one", () => {
    expect(radialDimensionGeometry(radial(pt(10, 0)), style(), "20")!.arrows).toHaveLength(1);
    expect(
      radialDimensionGeometry(radial(pt(10, 0), "diameter"), style(), "40")!.arrows,
    ).toHaveLength(2);
  });

  test("the arrowhead touches the curve, pointing outward along the ray", () => {
    const g = radialDimensionGeometry(radial(pt(10, 0)), style(), "20")!;
    expect(dist(pt(0, 0), g.arrows[0].at)).toBeCloseTo(20);
    expect(Math.cos(g.arrows[0].angle)).toBeCloseTo(1);
  });

  test("the ray follows the CURSOR, so the dimension can be placed at any angle", () => {
    const up = radialDimensionGeometry(radial(pt(0, 10)), style(), "20")!;
    expect(up.dimLine[0][1].y).toBeCloseTo(20);
    expect(up.dimLine[0][1].x).toBeCloseTo(0);
  });

  test("no centre mark inside — the dimension line already passes through it", () => {
    expect(radialDimensionGeometry(radial(pt(10, 0)), style(), "20")!.centerMark).toEqual([]);
  });
});

describe("outside the curve — the leader and dogleg (§8.7)", () => {
  const outside = (placement: { x: number; y: number }) =>
    radialDimensionGeometry(radial(placement), style(), "20")!;

  test("a leader runs from the curve out to the placement point", () => {
    const g = outside(pt(40, 0));
    expect(g.dimLine.length).toBeGreaterThanOrEqual(2);
    expect(dist(pt(0, 0), g.dimLine[0][0])).toBeCloseTo(20); // starts on the curve
    expect(g.dimLine[0][1]).toEqual(pt(40, 0)); // ends at the pick
  });

  test("the arrow points AT the centre, because what it identifies is the circle", () => {
    const g = outside(pt(40, 0));
    expect(Math.cos(g.arrows[0].angle)).toBeCloseTo(-1);
    expect(dist(pt(0, 0), g.arrows[0].at)).toBeCloseTo(20);
  });

  test("the dogleg is HORIZONTAL, which is what makes the text horizontal", () => {
    const g = outside(pt(40, 30));
    const leg = g.dimLine[1];
    expect(leg[0].y).toBeCloseTo(leg[1].y);
    expect(g.text.rotation).toBe(0);
  });

  test("the dogleg extends AWAY from the circle, per quadrant", () => {
    // Doubling back over the leader it hangs from is the failure this prevents.
    const right = outside(pt(40, 10));
    expect(right.dimLine[1][1].x).toBeGreaterThan(right.dimLine[1][0].x);
    expect(right.text.hAlign).toBe("left");

    const left = outside(pt(-40, 10));
    expect(left.dimLine[1][1].x).toBeLessThan(left.dimLine[1][0].x);
    expect(left.text.hAlign).toBe("right");
  });

  test("centre marks ARE generated outside (§8.7)", () => {
    const g = outside(pt(40, 0));
    // A cross at the centre: two strokes through it.
    expect(g.centerMark).toHaveLength(2);
    for (const [a, b] of g.centerMark) {
      expect((a.x + b.x) / 2).toBeCloseTo(0);
      expect((a.y + b.y) / 2).toBeCloseTo(0);
    }
  });

  test("a centre-mark size of zero suppresses them", () => {
    const g = radialDimensionGeometry(radial(pt(40, 0)), style({ centerMarkSize: 0 }), "20")!;
    expect(g.centerMark).toEqual([]);
  });

  test("textOutside is reported, so callers know the fit changed", () => {
    expect(outside(pt(40, 0)).textOutside).toBe(true);
    expect(radialDimensionGeometry(radial(pt(10, 0)), style(), "20")!.textOutside).toBe(false);
  });
});

describe("small curves", () => {
  test("a circle too small for its own arrowheads flips them outward", () => {
    // §8.7: "A small circle whose diameter arrowheads collide flips them outside,
    // pointing in."
    const tiny = makeDimensionFields("diameter", pt(0.4, 0), pt(0.4, 0), pt(0.1, 0), {
      vertex: pt(0, 0),
    });
    const g = radialDimensionGeometry(tiny, style(), "0.8")!;
    expect(g.arrowsOutside).toBe(true);
    // Flipped: the head on the +x edge now points back toward the centre.
    expect(Math.cos(g.arrows[0].angle)).toBeCloseTo(-1);
  });
});

describe("degenerate input", () => {
  test("no centre means no geometry", () => {
    const d = makeDimensionFields("radial", pt(20, 0), pt(20, 0), pt(10, 0));
    expect(radialDimensionGeometry(d, style(), "20")).toBeNull();
  });

  test("a zero radius has nothing to measure", () => {
    const d = makeDimensionFields("radial", pt(0, 0), pt(0, 0), pt(10, 0), {
      vertex: pt(0, 0),
    });
    expect(radialDimensionGeometry(d, style(), "0")).toBeNull();
  });

  test("a placement exactly on the centre falls back to the stored ray", () => {
    // There is no direction from the centre to itself; using the last known point
    // on the curve keeps the dimension drawable instead of vanishing mid-drag.
    const g = radialDimensionGeometry(radial(pt(0, 0)), style(), "20");
    expect(g).not.toBeNull();
    expect(g!.dimLine[0][1].x).toBeCloseTo(20);
  });
});
