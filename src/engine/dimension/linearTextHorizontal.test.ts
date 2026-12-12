import { describe, expect, it, test } from "vitest";
import { dimensionGeometry } from "./geometry";
import { makeDimensionFields } from "../scene/dimension";
import { DEFAULT_APPEARANCE, type DimensionEntity } from "../scene/entity";
import { defaultDimStyles, type DimStyle } from "../scene/dimStyle";
import { dot, sub, type Point } from "../geometry/vec";

/**
 * §8.5's LINEAR text orientation — the format's `DIMTIH`/`DIMTOH` (decided
 * 2026-08-14).
 *
 * `spec.md` §8.6 reserved this as §8.5's own decision for as long as
 * `angularTextHorizontal` has existed, rather than letting an angular field's
 * name cover linear dimensions too. Taken now, with ALIGNED still the default.
 *
 * ⚠⚠ **THREE SURFACES MOVE IN ONE COMMIT BY CONSTRUCTION**, which is why there
 * is one test file and not three: `entityRenderer.ts` (screen),
 * `plotGeometry.ts` (paper) and `export/dxf.ts` all call `dimensionGeometry`.
 * This repo's screen-vs-plot audit is a list of findings shaped *both renderers
 * correct, nothing comparing them* — the shared walk is what makes that
 * impossible here rather than merely unlikely.
 */

const SHIPPED = defaultDimStyles()[0]!;
const styled = (over: Partial<DimStyle>): DimStyle => ({ ...SHIPPED, ...over });

/**
 * A dimension of length `len` at `deg`, with its line offset to one side.
 *
 * ⚠ **The angle is a PARAMETER because a single one proves nothing here.** The
 * aligned and horizontal answers agree exactly at 0°, which is the angle every
 * fixture in this file would otherwise have been written at.
 */
function dim(deg: number, len = 60, offset = 5): DimensionEntity {
  const r = (deg * Math.PI) / 180;
  const p2 = { x: len * Math.cos(r), y: len * Math.sin(r) };
  // Perpendicular to the run, so the dimension line sits off the measured edge.
  const mid = { x: p2.x / 2 - offset * Math.sin(r), y: p2.y / 2 + offset * Math.cos(r) };
  return {
    id: "d",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeDimensionFields("aligned", { x: 0, y: 0 }, p2, mid),
    measurement: len,
  };
}

/** The unit direction the dimension is measured along. */
function dirOf(deg: number): Point {
  const r = (deg * Math.PI) / 180;
  return { x: Math.cos(r), y: Math.sin(r) };
}

const geom = (e: DimensionEntity, s: DimStyle, content = "60.0000") => {
  const g = dimensionGeometry(e, s, content);
  expect(g, "no geometry came back").toBeTruthy();
  return g!;
};

/** Angles chosen to include the two that behave differently from all the rest. */
const ANGLES = [0, 15, 30, 45, 60, 90, 120, 150, 180, 210, 270, 315];

describe("§8.5 linear dimension text, aligned or horizontal", () => {
  test("⚠ THE CONTROL: the shipped default still follows the line, at every angle", () => {
    // Every drawing on disk is drawn by this branch, so it is the assertion that
    // matters most — the feature is only safe because this one holds.
    //
    // ⚠ Asserted as a RELATIONSHIP (parallel to the measurement direction, and
    // never upside down) rather than against a re-derived angle. Re-deriving
    // `readableAngle`'s fold here would be this file checking its own
    // arithmetic; what pins the aligned numbers themselves is
    // `linearGeometry.ts`'s own suite, which was green throughout.
    expect(SHIPPED.linearTextHorizontal).toBe(false);
    for (const deg of ANGLES) {
      const g = geom(dim(deg), SHIPPED);
      const along = (deg * Math.PI) / 180;
      expect(Math.sin(g.text.rotation - along), `not parallel at ${deg}°`).toBeCloseTo(0, 9);
      // Readable: the text reads from the bottom or the right of the sheet.
      expect(Math.cos(g.text.rotation), `upside down at ${deg}°`).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  test("⚠ horizontal draws every one of them at rotation 0, at every angle", () => {
    const s = styled({ linearTextHorizontal: true });
    for (const deg of ANGLES) {
      expect(geom(dim(deg), s).text.rotation, `horizontal at ${deg}°`).toBe(0);
    }
  });

  test("⚠ and it needs NO readability fold — 0 is already the readable half", () => {
    // The angular field's own note says this. A 210° dimension is the case: its
    // aligned text is folded 180°, and its horizontal text must not be.
    const s = styled({ linearTextHorizontal: true });
    expect(geom(dim(210), s).text.rotation).toBe(0);
    expect(geom(dim(30), s).text.rotation).toBe(0);
  });
});

describe("⚠⚠ the offset is perpendicular to the LINE, never to the TEXT", () => {
  /**
   * The teeth for the subtlest half of this change. `up` was
   * `perp(rotation)` while rotation was always the line's own angle. Deriving
   * it from `rotation` after the split puts a VERTICAL dimension's gap straight
   * up the page — which runs ALONG that dimension line, so the label slides up
   * the line it was supposed to clear and sits on the geometry.
   *
   * ⚠ Asserted as a DOT PRODUCT against the measurement direction rather than
   * as a coordinate, because a coordinate check passes at 0° and 90° for the
   * broken version too.
   */
  const s = styled({ linearTextHorizontal: true, textPlacement: "above" });

  test("the text clears the line SIDEWAYS at every angle", () => {
    for (const deg of ANGLES) {
      const e = dim(deg);
      const g = geom(e, s);
      // How far the anchor sits from `linePoint`, measured ALONG the line.
      // `linePoint` is this fixture's midpoint, so a correctly-placed centred
      // label is at zero — and the GAP must contribute nothing to it.
      const alongOffset = dot(sub(g.text.at, e.linePoint), dirOf(deg));
      expect(alongOffset, `text slid along the line at ${deg}°`).toBeCloseTo(0, 6);
    }
  });

  test("⚠ and the gap is actually applied — a zero offset would pass the check above", () => {
    // The vacuity guard: "the gap adds nothing along the line" is also true of a
    // gap that was never applied at all.
    const e = dim(90);
    const gapped = geom(e, s);
    const flush = geom(e, styled({ ...s, textGap: 0 }));
    expect(gapped.text.at).not.toEqual(flush.text.at);
  });
});

describe("⚠⚠ horizontal text needs a different amount of ROOM, not just a rotation", () => {
  /**
   * The half that a rotation-only implementation gets wrong, and it is not
   * visible as a wrong angle — it is visible as text pushed outside a gap it
   * fits in perfectly well.
   *
   * A horizontal string across a VERTICAL dimension covers its own HEIGHT of
   * that line, not its width. `textHeight` is 2.5 against a string measuring far
   * more, so the two answers are nowhere near each other.
   *
   * ⚠ **PAIRED POPULATIONS**: the same dimension and the same string, read both
   * ways. A single measurement of the horizontal case alone would not say
   * whether the footprint rule did anything.
   */
  const LONG = "1234.5678";
  /**
   * ⚠ **CENTRED placement, which the shipped style is not.** Text sitting ABOVE
   * the line competes with nothing for the span, so the footprint never reaches
   * the fit test at all and every case below would read the same. Found by
   * running it: the first fixture used the default and measured nothing.
   */
  const fitStyle = (horizontal: boolean) =>
    styled({ linearTextHorizontal: horizontal, textPlacement: "centered" });
  /** Short enough that ALIGNED text does not fit: 14 against a needed 18.15. */
  const short = () => dim(90, 14);

  it("a vertical dimension fits horizontal text where aligned text is pushed out", () => {
    const aligned = geom(short(), fitStyle(false), LONG);
    const horizontal = geom(short(), fitStyle(true), LONG);
    expect(aligned.textOutside, "the fixture must be tight for ALIGNED text").toBe(true);
    expect(horizontal.textOutside, "horizontal text across it needs only its height").toBe(false);
  });

  it("⚠ the CONTROL: a HORIZONTAL dimension is pushed out either way", () => {
    // At 0° the two footprints are the same number, so nothing may differ — this
    // is what stops the rule above from being "horizontal never overflows".
    const aligned = geom(dim(0, 14), fitStyle(false), LONG);
    const horizontal = geom(dim(0, 14), fitStyle(true), LONG);
    expect(aligned.textOutside).toBe(true);
    expect(horizontal.textOutside).toBe(true);
  });

  it("⚠ and the dimension line breaks by the ALONG-LINE footprint, not the width", () => {
    // The same quantity, seen through its second reader: the gap the line leaves
    // for centred text. A vertical dimension long enough not to trip the fit
    // rule still has to break by the right amount.
    const e = dim(90, 60);
    const gapOf = (horizontal: boolean) => {
      const g = geom(e, fitStyle(horizontal), LONG);
      expect(g.dimLine.length, "expected a split line").toBe(2);
      // The two segments' inner ends, measured along the line.
      const a = dot(sub(g.dimLine[0]![1], e.linePoint), dirOf(90));
      const b = dot(sub(g.dimLine[1]![0], e.linePoint), dirOf(90));
      return Math.abs(b - a);
    };
    // Horizontal text presents its height to a vertical line; aligned presents
    // its width. The break must be visibly smaller, not merely different.
    expect(gapOf(true)).toBeLessThan(gapOf(false) / 2);
  });
});

describe("⚠ a horizontal label pushed outside anchors in WORLD terms", () => {
  const s = styled({ linearTextHorizontal: true, fit: "text-outside", textPlacement: "centered" });

  it("centres on a VERTICAL dimension, where neither edge means anything", () => {
    const g = geom(dim(90, 6), s, "1234.5678");
    expect(g.textOutside).toBe(true);
    expect(g.text.hAlign).toBe("center");
  });

  it("reads outward on a horizontal one, as it always did", () => {
    const g = geom(dim(0, 6), s, "1234.5678");
    expect(g.textOutside).toBe(true);
    expect(g.text.hAlign).toBe("left");
  });
});
