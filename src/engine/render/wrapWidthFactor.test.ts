import { describe, expect, test } from "vitest";
import { wrapLines } from "./textRenderer";
import { plotTextLayout } from "../export/plotText";
import type { PlotText } from "../export/plotGeometry";
import { pt } from "../geometry/vec";

/**
 * §8.2's wrap column against §8.2's WIDTH FACTOR — the last finding of the
 * screen-versus-plot audit, and the one that needed a ruling (2026-08-13).
 *
 * ⚠⚠ **A CONDENSED STYLE WRAPPED EARLY, on both surfaces, identically.** The
 * measurement is taken in the text's own unscaled frame — `measureText` ignores
 * the canvas transform, and the plot's `measure` is handed a size and no factor
 * — while the drawn glyphs are `factor` times as wide. The column is a WORLD
 * quantity that the text's frame never scales, so comparing the two directly
 * left `1 − factor` of every column empty: **a drafter picks 0.8 to fit MORE
 * into a schedule column and got 20% less.**
 *
 * ⚠⚠ **BOTH HALVES ARE HERE ON PURPOSE.** The audit this closes is a list of
 * findings whose shape is *both renderers internally correct, nothing comparing
 * them* — so a fix asserted on one surface would be the same mistake wearing a
 * green tick. The two are driven with the SAME per-character metric below, which
 * is the only thing that makes their answers comparable at all.
 *
 * ## ⚠⚠ WHAT THIS STOPPED PROVING ON 2026-09-09, stated rather than left standing
 *
 * When this was written the plot had its OWN `wrapToWidth` and the screen had
 * `wrapLines`, and the paragraph above is about those two agreeing. §8.2's runs
 * removed the plot's copy — a run is a RANGE, so a line has to be known by its
 * offsets — and both surfaces now go through `wrapSpans`. **So the WRAP is no
 * longer two implementations and this file can no longer catch them
 * disagreeing: that property is now held by construction, which is stronger
 * than the assertion it replaces.**
 *
 * ⚠ It is NOT vacuous, and the difference is worth being exact about. What each
 * surface still computes for itself is how it gets INTO the shared wrap: the
 * screen hands over pixels, the plot converts a paper column through
 * `toDevice` and passes the width factor along for `wrapSpans` to divide by.
 * Those are two separate expressions and this file compares them. **The wrap is
 * shared; the plumbing is not, and the plumbing is what 2026-08-13's defect was
 * actually in.**
 *
 * ⛔ Left as a live check rather than retired, on the precedent in
 * `textWrapSpans.test.ts` — which DID retire its own oracle once `wrapLines`
 * began delegating, *"because comparing a function to itself through a
 * delegation proves nothing"*. The distinction is that there the whole subject
 * became one function and here half of it did not.
 *
 * ⚠ **The re-flow is the cost, and it was accepted rather than hidden.** Every
 * note already wrapped in a drawing whose style carries a factor comes back
 * broken at different words. Nothing moves at 1.0, and 1.0 is every shipped
 * style — which is why the control below matters as much as the change.
 */

/** Five device units per character at size 10, on BOTH surfaces. */
const CHAR = 5;
const SIZE = 10;
const measure = (line: string, size: number): number => line.length * size * 0.5;

/** The screen only ever asks its context to measure. */
const canvas = {
  measureText: (s: string) => ({ width: s.length * CHAR }),
} as unknown as CanvasRenderingContext2D;

function plotWrapped(content: string, columnDevice: number, widthFactor: number): string[] {
  const t: PlotText = {
    kind: "text",
    at: pt(0, 0),
    content,
    // ⚠ height 1 with size 10 makes the text-units-to-device ratio exactly 10,
    // so a column stated here in text units is ten times as many device units —
    // the conversion `plotTextLayout` does, spelled out rather than assumed.
    height: 1,
    rotation: 0,
    hAlign: "left",
    vAlign: "baseline",
    color: "#000000",
    font: "400 1px Helvetica",
    wrapWidth: columnDevice / SIZE,
    widthFactor,
  };
  // ⚠ The line's characters, rebuilt from its segments — `text` left
  // `PlacedTextLine` so a sink could not draw a formatted line in one face.
  return plotTextLayout(t, SIZE, measure).lines.map((l) =>
    l.segments.map((s) => s.text).join(""),
  );
}

const screenWrapped = (content: string, columnPx: number, widthFactor: number): string[] =>
  wrapLines(canvas, content, columnPx, widthFactor);

/**
 * "one two three four" measures 90; the words cumulate 35 / 65 / 90.
 * Against a 40-unit column that is three lines at 1.0 and two at 0.8, because
 * 0.8 buys a 50-unit column and "three four" is exactly 50.
 */
const NOTE = "one two three four";
const COLUMN = 40;

describe("a condensed style uses the whole column", () => {
  test("⚠⚠ 0.8 fits MORE per line than 1.0 — the drafter's own reason for picking it", () => {
    expect(screenWrapped(NOTE, COLUMN, 1)).toEqual(["one two", "three", "four"]);
    expect(screenWrapped(NOTE, COLUMN, 0.8)).toEqual(["one two", "three four"]);
    // The plot must agree word for word, or the sheet and the screen break the
    // same note in different places — which is the defect this module exists for.
    expect(plotWrapped(NOTE, COLUMN, 1)).toEqual(["one two", "three", "four"]);
    expect(plotWrapped(NOTE, COLUMN, 0.8)).toEqual(["one two", "three four"]);
  });

  test("⚠ half-width text breaks in a DIFFERENT place again, not merely fewer times", () => {
    /**
     * A range rather than a single reading. 0.8 and 0.5 both give two lines, so
     * a line COUNT would call them the same answer — they are not: 0.5 buys an
     * 80-unit column, which takes "one two three" (65) and leaves "four".
     * **Vary the input over a range where the thing must show**, and assert what
     * it shows rather than how much of it there is.
     */
    expect(screenWrapped(NOTE, COLUMN, 0.5)).toEqual(["one two three", "four"]);
    expect(plotWrapped(NOTE, COLUMN, 0.5)).toEqual(["one two three", "four"]);
  });

  test("⚠⚠ THE CONTROL: nothing moves at 1.0, and 1.0 is every shipped style", () => {
    // The re-flow is the whole cost of this change, so the bound on it is worth
    // an assertion of its own. An absent factor and an explicit 1 are one case.
    expect(screenWrapped(NOTE, COLUMN, 1)).toEqual(wrapLines(canvas, NOTE, COLUMN));
    /**
     * ⚠⚠ **This line USED TO COMPARE `plotWrapped(NOTE, COLUMN, 1)` TO ITSELF**,
     * with identical arguments — an assertion that could never fail, under a
     * comment claiming it bounded the re-flow.
     *
     * ⚠ `plotWrapped` requires its factor, so the screen's "absent equals
     * explicit 1" has no plot spelling. **The control the plot can actually
     * offer is the one this file exists for: at 1.0 the two SURFACES agree**, and
     * they are different code paths — `plotTextLayout` against `wrapLines` — so
     * this one can fail.
     *
     * ⚠⚠ **Its sensitivity is MEASURED rather than assumed, and it is coarse.**
     * Perturbing the plot's column and watching this line:
     * ```
     * x0.5  KILLED     x0.8  KILLED     x0.9  SURVIVES
     * ```
     * `NOTE` cumulates at 35 / 65 / 90 against a column of 40, so a 10% error
     * moves no break — **the fixture cannot resolve one.** This catches a
     * surface-level divergence, not a rounding one, and it is written down here
     * so nobody reads it as the tighter guard it looks like.
     */
    expect(plotWrapped(NOTE, COLUMN, 1)).toEqual(screenWrapped(NOTE, COLUMN, 1));
  });

  test("⚠ an EXPANDED style wraps sooner, which is the same rule signed the other way", () => {
    // 1.5 leaves a 26.7-unit column: "one" is 15 and "one two" is 35.
    expect(screenWrapped(NOTE, COLUMN, 1.5)).toEqual(["one", "two", "three", "four"]);
    expect(plotWrapped(NOTE, COLUMN, 1.5)).toEqual(["one", "two", "three", "four"]);
  });

  /**
   * ⚠⚠ **A broken style must not become an unusable one.** Dividing by zero
   * gives an infinite column — one line, however long — and by a negative gives
   * a negative one, which breaks after every word. Neither is a drawing anybody
   * meant, so both fall back to no factor at all.
   */
  test("⚠ a zero or negative factor is refused, not divided by", () => {
    expect(screenWrapped(NOTE, COLUMN, 0)).toEqual(screenWrapped(NOTE, COLUMN, 1));
    expect(screenWrapped(NOTE, COLUMN, -1)).toEqual(screenWrapped(NOTE, COLUMN, 1));
    expect(plotWrapped(NOTE, COLUMN, 0)).toEqual(plotWrapped(NOTE, COLUMN, 1));
  });
});
