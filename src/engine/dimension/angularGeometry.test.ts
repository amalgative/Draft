import { describe, expect, test } from "vitest";
import {
  angularDimensionGeometry,
  measureAngular,
  sweepContaining,
  virtualVertex,
} from "./angularGeometry";
import { makeDimensionFields } from "../scene/dimension";
import { defaultDimStyles, type DimStyle } from "../scene/dimStyle";
import { dist, pt, TAU } from "../geometry/vec";

const style = (over: Partial<DimStyle> = {}): DimStyle => ({
  ...defaultDimStyles()[0],
  ...over,
});

/** A right angle at the origin: one leg east, one leg north. */
const corner = (placement = pt(5, 5)) =>
  makeDimensionFields("angular", pt(10, 0), pt(0, 10), placement, { vertex: pt(0, 0) });

const deg = (r: number) => (r * 180) / Math.PI;

describe("the four-quadrant problem (§8.6)", () => {
  test("the measured sweep is the one the CURSOR is inside", () => {
    // Two legs define two sweeps, and nothing about the legs alone says which is
    // meant. Placing inside the corner measures 90°; placing on the far side
    // measures the 270° reflex.
    expect(deg(measureAngular(corner(pt(5, 5))))).toBeCloseTo(90);
    expect(deg(measureAngular(corner(pt(-5, -5))))).toBeCloseTo(270);
  });

  test("the reflex angle is REACHABLE, not silently replaced by its complement", () => {
    // Always taking the smaller sweep looks reasonable and makes half the angles
    // in a drawing impossible to dimension.
    const g = angularDimensionGeometry(corner(pt(-5, -5)), style(), "270")!;
    expect(deg(g.measurement)).toBeCloseTo(270);
  });

  test("all four quadrants of two crossing lines are reachable", () => {
    // Each line contributes two rays; picking the opposite half of a line picks
    // the opposite ray, and the placement point then picks between the two
    // sweeps those rays bound. That is what covers all four.
    const east = pt(10, 0);
    const west = pt(-10, 0);
    const north = pt(0, 10);
    const south = pt(0, -10);
    const at = (a: typeof east, b: typeof east, place: typeof east) =>
      deg(measureAngular(makeDimensionFields("angular", a, b, place, { vertex: pt(0, 0) })));

    expect(at(east, north, pt(5, 5))).toBeCloseTo(90); // NE
    expect(at(north, west, pt(-5, 5))).toBeCloseTo(90); // NW
    expect(at(west, south, pt(-5, -5))).toBeCloseTo(90); // SW
    expect(at(south, east, pt(5, -5))).toBeCloseTo(90); // SE
  });

  test("sweepContaining returns the start the sweep is measured FROM", () => {
    // The complementary sweep starts at the OTHER leg, so the arc is drawn the
    // right way round rather than backwards through the geometry.
    const a = sweepContaining(0, Math.PI / 2, Math.PI / 4);
    expect(a.start).toBeCloseTo(0);
    expect(deg(a.sweep)).toBeCloseTo(90);

    const b = sweepContaining(0, Math.PI / 2, -Math.PI / 4);
    expect(b.start).toBeCloseTo(Math.PI / 2);
    expect(deg(b.sweep)).toBeCloseTo(270);
  });

  test("the two sweeps between a pair of legs always sum to a full turn", () => {
    for (let d = 5; d < 360; d += 5) {
      const a = (d * Math.PI) / 180;
      const legB = pt(10 * Math.cos(a), 10 * Math.sin(a));
      const inside = pt(5 * Math.cos(a / 2), 5 * Math.sin(a / 2));
      const outside = pt(-5 * Math.cos(a / 2), -5 * Math.sin(a / 2));
      const one = measureAngular(
        makeDimensionFields("angular", pt(10, 0), legB, inside, { vertex: pt(0, 0) }),
      );
      const other = measureAngular(
        makeDimensionFields("angular", pt(10, 0), legB, outside, { vertex: pt(0, 0) }),
      );
      expect(one + other, `${d}°`).toBeCloseTo(TAU, 9);
    }
  });
});

describe("the dimension arc (§8.6)", () => {
  test("its radius is the cursor's distance from the VERTEX", () => {
    const g = angularDimensionGeometry(corner(pt(0, 20)), style(), "90")!;
    expect(g.dimArcs.length).toBeGreaterThan(0);
    expect(g.dimArcs[0].radius).toBeCloseTo(20);
    expect(g.dimArcs[0].center).toEqual(pt(0, 0));
  });

  test("extension lines run ALONG the legs, out past the arc", () => {
    const s = style({ extensionOvershoot: 0.5, extensionOffset: 0.3 });
    // Arc at radius 20, legs only 10 long, so both need extending.
    const g = angularDimensionGeometry(corner(pt(0, 20)), s, "90")!;
    expect(g.extensions).toHaveLength(2);
    for (const [from, to] of g.extensions) {
      expect(dist(pt(0, 0), from)).toBeCloseTo(10.3);
      expect(dist(pt(0, 0), to)).toBeCloseTo(20.5);
    }
  });

  test("an arc INSIDE the legs needs no extension lines", () => {
    // The legs already reach past it; drawing an extension would double the line.
    const g = angularDimensionGeometry(corner(pt(3, 3)), style(), "90")!;
    expect(g.extensions).toHaveLength(0);
  });

  test("arrowheads sit at the arc ends, TANGENT to it", () => {
    const g = angularDimensionGeometry(corner(pt(0, 20)), style(), "90")!;
    expect(g.arrows).toHaveLength(2);
    // At the east end of a CCW arc starting due east, the tangent points north,
    // so the head there points south — backwards along the arc.
    expect(Math.cos(g.arrows[0].angle)).toBeCloseTo(0);
    expect(Math.sin(g.arrows[0].angle)).toBeCloseTo(-1);
    // At the north end the head points backwards the other way: west.
    expect(Math.cos(g.arrows[1].angle)).toBeCloseTo(-1);
    expect(Math.sin(g.arrows[1].angle)).toBeCloseTo(0);
  });

  test("centred text splits the arc in ANGLE, so the gap is right at any radius", () => {
    // A gap of fixed angle would be a different physical size on every arc; the
    // text is one physical width, so the gap has to be derived from the radius.
    const near = angularDimensionGeometry(
      corner(pt(0, 10)),
      style({ textPlacement: "centered" }),
      "90",
    )!;
    const far = angularDimensionGeometry(
      corner(pt(0, 40)),
      style({ textPlacement: "centered" }),
      "90",
    )!;
    const gapAngle = (g: typeof near) =>
      g.dimArcs[1].startAngle - g.dimArcs[0].endAngle;
    // Four times the radius, so a quarter of the angle for the same arc length.
    expect(gapAngle(far)).toBeCloseTo(gapAngle(near) / 4, 6);
  });
});

describe("readability and fit", () => {
  test("text never renders upside down, at any placement around the vertex", () => {
    // §8.6: it flips past 90°/270°.
    for (let d = 0; d < 360; d += 5) {
      const a = (d * Math.PI) / 180;
      const place = pt(20 * Math.cos(a), 20 * Math.sin(a));
      const g = angularDimensionGeometry(
        makeDimensionFields("angular", pt(10, 0), pt(-10, 0.001), place, {
          vertex: pt(0, 0),
        }),
        style(),
        "180",
      );
      if (!g) continue;
      expect(Math.cos(g.text.rotation), `${d}°`).toBeGreaterThan(-1e-9);
    }
  });

  test("HORIZONTAL text is horizontal wherever the arc is (§8.6)", () => {
    // The fixture sweeps the placement all the way round on purpose: an aligned
    // dimension is horizontal at exactly two placements a quarter-turn apart,
    // so a single one cannot tell the style field from a coincidence.
    for (let d = 0; d < 360; d += 15) {
      const a = (d * Math.PI) / 180;
      const place = pt(20 * Math.cos(a), 20 * Math.sin(a));
      const fields = makeDimensionFields("angular", pt(10, 0), pt(0, 10), place, {
        vertex: pt(0, 0),
      });
      const horizontal = angularDimensionGeometry(
        fields,
        style({ angularTextHorizontal: true }),
        "90",
      );
      if (!horizontal) continue;
      expect(horizontal.text.rotation, `${d}° horizontal`).toBe(0);
    }
  });

  test("ALIGNED is the default, and it is genuinely tangent to the arc", () => {
    // Placed at 45°, where the tangent is 135° — folded into the readable half
    // by §8.6's flip, which makes it −45°. Asserted as an ANGLE rather than as
    // "not zero": a rotation of, say, 0.001 would pass the weaker test while
    // rendering as horizontal.
    const g = angularDimensionGeometry(corner(pt(14, 14)), style(), "90")!;
    expect(defaultDimStyles()[0].angularTextHorizontal).toBe(false);
    expect(deg(g.text.rotation)).toBeCloseTo(-45, 6);
  });

  test("a very small angle flips the arrowheads outside and extends the arc", () => {
    // §8.6: "Very small angles cause arrowhead collision — flip them outside and
    // extend the arc."
    const tiny = makeDimensionFields("angular", pt(10, 0), pt(10, 0.2), pt(3, 0.03), {
      vertex: pt(0, 0),
    });
    const g = angularDimensionGeometry(tiny, style({ fit: "both-outside" }), "1")!;
    expect(g.arrowsOutside).toBe(true);
    // Extra arc segments beyond each end for the flipped heads to sit on.
    expect(g.dimArcs.length).toBeGreaterThan(1);
  });

  test("a comfortable angle keeps everything inside", () => {
    const g = angularDimensionGeometry(corner(pt(0, 30)), style(), "90")!;
    expect(g.arrowsOutside).toBe(false);
    expect(g.textOutside).toBe(false);
  });
});

describe("virtual intersection (§8.6)", () => {
  test("lines that do not physically touch still yield a vertex", () => {
    // Two segments of a trimmed corner: the angle between them is still defined.
    const v = virtualVertex(pt(0, 0), pt(5, 0), pt(10, 5), pt(10, 10));
    expect(v).toEqual(pt(10, 0));
  });

  test("parallel lines have NO vertex, at any extension", () => {
    // Reported rather than answered with a far-away intersection from floating
    // point noise, which is what an unguarded solve produces.
    expect(virtualVertex(pt(0, 0), pt(10, 0), pt(0, 5), pt(10, 5))).toBeNull();
  });

  test("collinear lines are refused too", () => {
    expect(virtualVertex(pt(0, 0), pt(10, 0), pt(20, 0), pt(30, 0))).toBeNull();
  });
});

describe("degenerate input", () => {
  test("no vertex means no geometry", () => {
    const d = makeDimensionFields("angular", pt(1, 0), pt(0, 1), pt(5, 5));
    expect(angularDimensionGeometry(d, style(), "90")).toBeNull();
  });

  test("a placement point ON the vertex gives the arc no radius", () => {
    expect(angularDimensionGeometry(corner(pt(0, 0)), style(), "90")).toBeNull();
  });

  test("a leg point ON the vertex has no direction", () => {
    const d = makeDimensionFields("angular", pt(0, 0), pt(0, 10), pt(5, 5), {
      vertex: pt(0, 0),
    });
    expect(angularDimensionGeometry(d, style(), "90")).toBeNull();
  });
});
