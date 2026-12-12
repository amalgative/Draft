import { describe, expect, test } from "vitest";
import { linearAxis, linearDimensionGeometry, measureLinear } from "./linearGeometry";
import { makeDimensionFields } from "../scene/dimension";
import { defaultDimStyles, type DimStyle } from "../scene/dimStyle";
import { dist, pt } from "../geometry/vec";

const style = (over: Partial<DimStyle> = {}): DimStyle => ({
  ...defaultDimStyles()[0],
  ...over,
});

/** A horizontal 100-unit span, dimensioned 10 above it. */
const span = (over: Parameters<typeof makeDimensionFields>[4] = {}) =>
  makeDimensionFields("aligned", pt(0, 0), pt(100, 0), pt(50, 10), over);

describe("measurement", () => {
  test("aligned measures the TRUE distance between the origins", () => {
    const d = makeDimensionFields("aligned", pt(0, 0), pt(3, 4), pt(0, 10));
    expect(measureLinear(d)).toBe(5);
  });

  test("linear measures the X or Y delta, per its locked axis", () => {
    // The distinction §8.5 draws: a linear dimension across a sloped wall reports
    // the horizontal run, not the length of the wall.
    const h = makeDimensionFields("linear", pt(0, 0), pt(3, 4), pt(0, 10), {
      axis: "horizontal",
    });
    const v = makeDimensionFields("linear", pt(0, 0), pt(3, 4), pt(10, 0), {
      axis: "vertical",
    });
    expect(measureLinear(h)).toBe(3);
    expect(measureLinear(v)).toBe(4);
  });

  test("the geometry's measurement agrees with measureLinear", () => {
    // They are separate code paths — recompute uses the cheap one — so they must
    // not be able to disagree.
    const d = makeDimensionFields("aligned", pt(0, 0), pt(3, 4), pt(-5, 5));
    const g = linearDimensionGeometry(d, style(), "5")!;
    expect(g.measurement).toBeCloseTo(measureLinear(d));
  });
});

describe("composite geometry (§8.5)", () => {
  test("the dimension line runs through the placement point, parallel to the span", () => {
    const g = linearDimensionGeometry(span(), style(), "100")!;
    const [a, b] = g.dimLine[0];
    expect(a.y).toBeCloseTo(10);
    expect(b.y).toBeCloseTo(10);
  });

  test("extension lines are offset from the origin and overshoot the dim line", () => {
    const s = style({ extensionOffset: 0.3, extensionOvershoot: 0.5 });
    const g = linearDimensionGeometry(span(), s, "100")!;
    expect(g.extensions).toHaveLength(2);
    const [start, end] = g.extensions[0];
    // Starts clear of the measured point, not on it — the gap is what keeps the
    // dimension visually separate from the geometry.
    expect(start.y).toBeCloseTo(0.3);
    // And continues past the dimension line.
    expect(end.y).toBeCloseTo(10.5);
  });

  test("an origin already ON the dimension line gets no extension line", () => {
    // Nothing to extend, and normalising that zero vector would divide by zero.
    const d = makeDimensionFields("aligned", pt(0, 0), pt(100, 0), pt(50, 0));
    const g = linearDimensionGeometry(d, style(), "100")!;
    expect(g.extensions).toHaveLength(0);
  });

  test("two arrowheads point OUTWARD, toward their own extension lines", () => {
    const g = linearDimensionGeometry(span(), style(), "100")!;
    expect(g.arrows).toHaveLength(2);
    // Left end points left (180°), right end points right (0°).
    expect(Math.cos(g.arrows[0].angle)).toBeCloseTo(-1);
    expect(Math.cos(g.arrows[1].angle)).toBeCloseTo(1);
  });

  test("an arrow style of none emits no arrowheads", () => {
    expect(linearDimensionGeometry(span(), style({ arrow: "none" }), "100")!.arrows).toEqual(
      [],
    );
  });

  test("centred text SPLITS the dimension line to make room", () => {
    const g = linearDimensionGeometry(span(), style({ textPlacement: "centered" }), "100")!;
    expect(g.dimLine).toHaveLength(2);
    // The gap between the two halves is where the text goes.
    const gapStart = g.dimLine[0][1];
    const gapEnd = g.dimLine[1][0];
    expect(gapEnd.x).toBeGreaterThan(gapStart.x);
    expect(g.text.at.x).toBeCloseTo((gapStart.x + gapEnd.x) / 2);
  });

  test("text ABOVE the line leaves the line unbroken", () => {
    const g = linearDimensionGeometry(span(), style({ textPlacement: "above" }), "100")!;
    expect(g.dimLine).toHaveLength(1);
    expect(g.text.at.y).toBeGreaterThan(10); // clear of the line
  });

  test("the style's prefix and suffix wrap the measurement", () => {
    const g = linearDimensionGeometry(span(), style({ prefix: "R", suffix: " TYP" }), "100")!;
    expect(g.text.content).toBe("R100 TYP");
  });

  test("a text override substitutes <> for the measurement (§8.5)", () => {
    const d = span({ textOverride: "<> V.I.F." });
    expect(linearDimensionGeometry(d, style(), "100")!.text.content).toBe("100 V.I.F.");
  });

  test("an override with no token replaces the measurement entirely", () => {
    const d = span({ textOverride: "EQ" });
    expect(linearDimensionGeometry(d, style(), "100")!.text.content).toBe("EQ");
  });

  test("an EMPTY override is a deliberate blank, not a missing one", () => {
    // `undefined` means "show the measurement"; `""` means the drafter blanked it.
    // Conflating them makes a blanked dimension silently reappear.
    const d = span({ textOverride: "" });
    expect(linearDimensionGeometry(d, style(), "100")!.text.content).toBe("");
  });
});

describe("readability (§8.5)", () => {
  const readable = (r: number) => Math.cos(r) > -1e-9;

  test("a right-to-left dimension flips the text rather than rendering it upside down", () => {
    const rtl = makeDimensionFields("aligned", pt(100, 0), pt(0, 0), pt(50, 10));
    const g = linearDimensionGeometry(rtl, style(), "100")!;
    expect(readable(g.text.rotation)).toBe(true);
  });

  test("text reads the right way up at EVERY dimension angle", () => {
    for (let deg = 0; deg < 360; deg += 5) {
      const a = (deg * Math.PI) / 180;
      const end = pt(100 * Math.cos(a), 100 * Math.sin(a));
      const d = makeDimensionFields("aligned", pt(0, 0), end, pt(end.x / 2, end.y / 2));
      const g = linearDimensionGeometry(d, style(), "100")!;
      expect(readable(g.text.rotation), `${deg}°`).toBe(true);
    }
  });

  test("the text still lies ALONG the dimension line, not across it", () => {
    // Readability flips by exactly 180°, so the text stays parallel.
    const a = Math.PI / 6;
    const end = pt(100 * Math.cos(a), 100 * Math.sin(a));
    const d = makeDimensionFields("aligned", pt(0, 0), end, pt(end.x / 2, end.y / 2));
    const g = linearDimensionGeometry(d, style(), "100")!;
    const diff = Math.abs(Math.sin(g.text.rotation - a));
    expect(diff).toBeLessThan(1e-9);
  });
});

describe("narrow gaps (§8.5)", () => {
  // A 1-unit span cannot hold 2.5-high text plus two 1.5 arrowheads.
  const tight = () => makeDimensionFields("aligned", pt(0, 0), pt(1, 0), pt(0.5, 10));

  test("a comfortable span keeps everything inside", () => {
    const g = linearDimensionGeometry(span(), style(), "100")!;
    expect(g.textOutside).toBe(false);
    expect(g.arrowsOutside).toBe(false);
  });

  test("both-outside moves the text out AND flips the arrows inward", () => {
    const g = linearDimensionGeometry(tight(), style({ fit: "both-outside" }), "1")!;
    expect(g.textOutside).toBe(true);
    expect(g.arrowsOutside).toBe(true);
    // Flipped: the left arrow now points right, into the span.
    expect(Math.cos(g.arrows[0].angle)).toBeCloseTo(1);
    expect(Math.cos(g.arrows[1].angle)).toBeCloseTo(-1);
    // And the text sits beyond the measured span.
    expect(g.text.at.x).toBeGreaterThan(1);
  });

  test("text-outside moves only the text", () => {
    const g = linearDimensionGeometry(tight(), style({ fit: "text-outside" }), "1")!;
    expect(g.textOutside).toBe(true);
    expect(g.arrowsOutside).toBe(false);
    expect(Math.cos(g.arrows[0].angle)).toBeCloseTo(-1); // still pointing out
  });

  test("arrows-outside moves only the arrows, and gives them a stub to sit on", () => {
    const g = linearDimensionGeometry(tight(), style({ fit: "arrows-outside" }), "1")!;
    expect(g.arrowsOutside).toBe(true);
    expect(g.textOutside).toBe(false);
    // Extra dimension-line segments beyond each end — without them the flipped
    // arrowheads would float in space.
    expect(g.dimLine.length).toBeGreaterThan(1);
  });

  test("the outside text lands on the far side, whichever way the span runs", () => {
    // The measured direction may run either way; the text must not end up on top
    // of the geometry because the span happened to be picked right-to-left.
    const ltr = linearDimensionGeometry(tight(), style(), "1")!;
    const rtl = linearDimensionGeometry(
      makeDimensionFields("aligned", pt(1, 0), pt(0, 0), pt(0.5, 10)),
      style(),
      "1",
    )!;
    expect(ltr.text.at.x).toBeGreaterThan(1);
    expect(rtl.text.at.x).toBeLessThan(0);
  });

  test("outside text extends AWAY from the dimension, not back across it", () => {
    // Alignment is in the text's own frame, and readability may have flipped that
    // frame 180°. Anchoring `left` in a flipped frame runs the string back over
    // the very dimension it labels — the anchor point looks right and the label
    // still lands in the wrong place.
    const ltr = linearDimensionGeometry(tight(), style(), "1")!;
    const rtl = linearDimensionGeometry(
      makeDimensionFields("aligned", pt(1, 0), pt(0, 0), pt(0.5, 10)),
      style(),
      "1",
    )!;
    // Both texts read left-to-right on screen, so the one anchored to the right of
    // the span grows rightward and the one to the left grows leftward.
    expect(ltr.text.hAlign).toBe("left");
    expect(rtl.text.hAlign).toBe("right");
  });
});

describe("degenerate input", () => {
  test("coincident origins report null rather than emitting a zero dimension", () => {
    // There is no direction to lay a dimension along. A zero-length dimension
    // would render as a dot with a 0 label and be almost impossible to select.
    const d = makeDimensionFields("aligned", pt(5, 5), pt(5, 5), pt(5, 10));
    expect(linearDimensionGeometry(d, style(), "0")).toBeNull();
  });

  test("a LINEAR dimension survives coincident origins, because its axis is fixed", () => {
    // Unlike aligned, it does not need the origins to define a direction — it
    // measures zero along a known axis, which is a legitimate thing to draw.
    const d = makeDimensionFields("linear", pt(5, 5), pt(5, 5), pt(5, 10), {
      axis: "horizontal",
    });
    const g = linearDimensionGeometry(d, style(), "0");
    expect(g).not.toBeNull();
    expect(g!.measurement).toBeCloseTo(0);
  });

  test("placement exactly on the baseline still produces a dimension line", () => {
    const d = makeDimensionFields("aligned", pt(0, 0), pt(10, 0), pt(5, 0));
    const g = linearDimensionGeometry(d, style(), "10")!;
    expect(dist(g.dimLine[0][0], g.dimLine[0][1])).toBeGreaterThan(0);
  });
});

describe("linearAxis", () => {
  test("horizontal origins keep horizontal axis even when dragged near an endpoint", () => {
    expect(linearAxis(pt(0, 0), pt(100, 0), pt(100, 5))).toBe("horizontal");
    expect(linearAxis(pt(0, 0), pt(100, 0), pt(110, 5))).toBe("horizontal");
  });

  test("vertical origins keep vertical axis even when dragged near an endpoint", () => {
    expect(linearAxis(pt(0, 0), pt(0, 100), pt(5, 100))).toBe("vertical");
    expect(linearAxis(pt(0, 0), pt(0, 100), pt(-5, 95))).toBe("vertical");
  });

  test("diagonal origins outside the bounding box pick the side exited furthest", () => {
    const o1 = pt(0, 0);
    const o2 = pt(40, 20);
    expect(linearAxis(o1, o2, pt(20, 30))).toBe("horizontal"); // 10 above top
    expect(linearAxis(o1, o2, pt(20, -10))).toBe("horizontal"); // 10 below bottom
    expect(linearAxis(o1, o2, pt(50, 10))).toBe("vertical"); // 10 right
    expect(linearAxis(o1, o2, pt(-10, 10))).toBe("vertical"); // 10 left
    // Diagonal corner: Y overshoot (15) > X overshoot (5) -> horizontal; reverse -> vertical
    expect(linearAxis(o1, o2, pt(45, 35))).toBe("horizontal");
    expect(linearAxis(o1, o2, pt(55, 25))).toBe("vertical");
  });

  test("diagonal origins inside the bounding box follow cursor movement from o2 with wider-span tiebreak", () => {
    const o1 = pt(0, 0);
    const o2 = pt(40, 20);
    // Moving more vertically from o2 = (40, 20) -> horizontal dimension line
    expect(linearAxis(o1, o2, pt(38, 10))).toBe("horizontal");
    // Moving more horizontally from o2 = (40, 20) -> vertical dimension line
    expect(linearAxis(o1, o2, pt(25, 18))).toBe("vertical");
    // Exact tie at o2 breaks to wider span (dx=40 > dy=20 -> horizontal)
    expect(linearAxis(o1, o2, pt(40, 20))).toBe("horizontal");
    // Exact tie when dy > dx breaks to vertical
    expect(linearAxis(pt(0, 0), pt(20, 40), pt(20, 40))).toBe("vertical");
  });
});
