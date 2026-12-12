import { describe, expect, it } from "vitest";
import { dimensionGeometry } from "./geometry";
import { makeDimensionFields } from "../scene/dimension";
import { DEFAULT_APPEARANCE, type DimensionEntity } from "../scene/entity";
import { defaultDimStyles, type DimStyle } from "../scene/dimStyle";
import { dot, sub, type Point } from "../geometry/vec";

/**
 * §8.3's HORIZONTAL text placement (§8.3 Text, §8.5).
 *
 * ⚠ **§8.3's Text bullet has named "vertical and horizontal placement" since it
 * was written, and only the vertical one existed** — text was centred along the
 * line, always. It was the one property in that list with no field behind it,
 * found by counting §8.3's properties against `DimStyle`'s fields.
 */
const SHIPPED = defaultDimStyles()[0];

/** A horizontal dimension from (0,0) to (LEN,0), measured with the line at y = 5. */
const LEN = 60;

function dim(): DimensionEntity {
  const fields = makeDimensionFields("linear", { x: 0, y: 0 }, { x: LEN, y: 0 }, { x: LEN / 2, y: 5 }, {
    axis: "horizontal",
  });
  return {
    id: "d",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...fields,
    measurement: LEN,
  };
}

const styled = (over: Partial<DimStyle>): DimStyle => ({ ...SHIPPED, ...over });

/** Where the text landed, as a fraction along the measured span. */
function textFraction(style: DimStyle, content = "60.0000"): number {
  const g = dimensionGeometry(dim(), style, content);
  expect(g, "no geometry came back").toBeTruthy();
  const t = g!.text;
  expect(t, "no text in the geometry").toBeTruthy();
  const dir: Point = { x: 1, y: 0 };
  return dot(sub(t.at, { x: 0, y: t.at.y }), dir) / LEN;
}

describe("where the text sits along the line", () => {
  it("is CENTRED by default, which is what every dimension drew before", () => {
    // ⚠ The default matters more than the new values: an existing drawing must
    // look identical, and a file written before this field existed loads without
    // the key at all.
    expect(SHIPPED.textHorizontal).toBe("centered");
    expect(textFraction(styled({}))).toBeCloseTo(0.5, 6);
  });

  it("moves toward the FIRST extension line", () => {
    const f = textFraction(styled({ textHorizontal: "at-first" }));
    expect(f).toBeLessThan(0.5);
    // Not flush against it: the arrowhead and the gap are cleared first.
    expect(f).toBeGreaterThan(0);
  });

  it("moves toward the SECOND, and by the SAME amount the other way", () => {
    // ⚠ Asserted as a SYMMETRY rather than as two thresholds. Two independent
    // "is it past the middle" checks would both pass on a rule that nudged the
    // two ends by different amounts, which is the likeliest arithmetic slip
    // here — the second end is computed from `t1 + span`, not from `t1`.
    const first = textFraction(styled({ textHorizontal: "at-first" }));
    const second = textFraction(styled({ textHorizontal: "at-second" }));
    expect(second).toBeGreaterThan(0.5);
    expect(second - 0.5).toBeCloseTo(0.5 - first, 6);
  });

  it("⚠ favours the FIRST origin on a right-to-left dimension too", () => {
    // Every other fixture here runs left to right, so `span` is positive and the
    // direction sign is never exercised — a mutation hard-coding it to +1
    // survived all of them. Drawn from x = 60 back to x = 0, "at-first" must
    // land near x = 60, which is where the drafter's FIRST pick was.
    const reversed: DimensionEntity = {
      ...dim(),
      origin1: { x: LEN, y: 0 },
      origin2: { x: 0, y: 0 },
    };
    const g = dimensionGeometry(
      reversed,
      styled({ textHorizontal: "at-first" }),
      "60.0000",
    )!;
    expect(g.textOutside, "the fixture tripped the fit rule").toBe(false);
    expect(g.text.at.x).toBeGreaterThan(LEN / 2);
    expect(g.text.at.x).toBeLessThan(LEN);
  });

  it("clears the ARROWHEAD, so the label does not sit on top of it", () => {
    // The inset is arrowRoom + gap + half the string. A bigger arrow must push
    // the text further in, which is the claim that the inset is not a constant.
    const small = textFraction(styled({ textHorizontal: "at-first", arrowSize: 1 }));
    const big = textFraction(styled({ textHorizontal: "at-first", arrowSize: 4 }));
    expect(big).toBeGreaterThan(small);
  });

  it("⚠ CLAMPS to the middle rather than running past the far extension line", () => {
    // On a short dimension the inset exceeds half the span. Unclamped, "at-first"
    // would put the text beyond the SECOND extension line — labelling the wrong
    // gap, which is the opposite of what the option is for. Degrading to centred
    // is the honest answer when there is no room to favour an end.
    // ⚠ **The span has to be tight WITHOUT tripping §8.5's fit rule**, and my
    // first fixture got that wrong: at 2 units with a size-4 arrow the text was
    // pushed OUTSIDE, so the test exercised the fit path and never reached the
    // clamp at all. Six units with a size-1 arrow stays in line while the inset
    // (arrow + gap + half a six-character string) still exceeds half the span.
    const SPAN = 6;
    const g = dimensionGeometry(
      {
        ...dim(),
        origin2: { x: SPAN, y: 0 },
        linePoint: { x: SPAN / 2, y: 5 },
        measurement: SPAN,
      },
      styled({ textHorizontal: "at-first", arrowSize: 1 }),
      "6.0000",
    );
    expect(g).toBeTruthy();
    // Vacuity guard: this must be the IN-LINE path, or the clamp is untested.
    expect(g!.textOutside, "the fixture tripped the fit rule instead").toBe(false);
    const x = g!.text.at.x;
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThanOrEqual(SPAN);
    // Clamped all the way to the middle, because there is no room to favour an end.
    expect(x).toBeCloseTo(SPAN / 2, 6);
  });
});

describe("the dimension line splits where the text actually is", () => {
  it("⚠ moves its GAP with the text, not just the glyphs", () => {
    // §8.5 splits the line to make room for CENTRED text. Both the split and the
    // text position used to compute the midpoint separately — harmless while the
    // answer was always the midpoint, and a text sitting beside its own gap the
    // moment it was not. This is the assertion that they are one answer.
    const style = styled({ textPlacement: "centered", textHorizontal: "at-first" });
    const g = dimensionGeometry(dim(), style, "60.0000")!;
    // Two segments, because the line is split for the text.
    expect(g.dimLine.length).toBe(2);
    // The gap is between segment 1's end and segment 2's start.
    const gapStart = g.dimLine[0][1].x;
    const gapEnd = g.dimLine[1][0].x;
    const gapCentre = (gapStart + gapEnd) / 2;
    expect(gapCentre).toBeCloseTo(g.text.at.x, 6);
    // And it really did move off the midpoint, or this asserts nothing.
    expect(gapCentre).toBeLessThan(LEN / 2 - 1);
  });

  it("still splits at the middle when the text is centred", () => {
    const style = styled({ textPlacement: "centered", textHorizontal: "centered" });
    const g = dimensionGeometry(dim(), style, "60.0000")!;
    expect(g.dimLine.length).toBe(2);
    const gapCentre = (g.dimLine[0][1].x + g.dimLine[1][0].x) / 2;
    expect(gapCentre).toBeCloseTo(LEN / 2, 6);
  });
});

describe("what it deliberately does NOT change", () => {
  it("leaves text pushed OUTSIDE where §8.5's fit rule put it", () => {
    // ⚠ Horizontal placement positions the text BETWEEN the extension lines. Once
    // §8.5's fit rule has moved it outside them there is no "along the line" left
    // to choose, and applying the nudge there would fight the rule that put it
    // there. A short span with text-outside fit exercises that path.
    const short = {
      ...dim(),
      origin2: { x: 1, y: 0 },
      linePoint: { x: 0.5, y: 5 },
      measurement: 1,
    };
    const centred = dimensionGeometry(short, styled({ fit: "text-outside" }), "1.0000")!;
    // ⚠ Vacuity guard: if the fit rule did NOT push the text outside, this test
    // is comparing two ordinary in-line placements and proves nothing.
    expect(centred.textOutside, "the fixture never reached the outside path").toBe(true);
    const first = dimensionGeometry(
      short,
      styled({ fit: "text-outside", textHorizontal: "at-first" }),
      "1.0000",
    )!;
    expect(first.text.at.x).toBeCloseTo(centred.text.at.x, 9);
    // ⚠ **And that equality alone does NOT prove it** — a mutation routing the
    // outside text through the in-line position survived on it, because both
    // sides then moved together. Whenever text is outside the span is tight
    // enough that the clamp collapses `at-first` to the midpoint anyway, so the
    // two agree either way. **The claim that bites is WHERE it is**: past the
    // second extension line, which the midpoint is not.
    expect(first.text.at.x).toBeGreaterThan(1);
  });

  it("does not disturb the VERTICAL placement", () => {
    // Two axes, and only one of them is under test — the trap this project has
    // met repeatedly. The y of the text must not move when only the horizontal
    // setting changes.
    const a = dimensionGeometry(dim(), styled({ textHorizontal: "centered" }), "60.0000")!;
    const b = dimensionGeometry(dim(), styled({ textHorizontal: "at-second" }), "60.0000")!;
    expect(b.text.at.y).toBeCloseTo(a.text.at.y, 9);
    expect(b.text.vAlign).toBe(a.text.vAlign);
  });
});
