import { describe, expect, test } from "vitest";
import { plotTextLayout } from "./plotText";
import { PLOT_LINE_SPACING, type PlotText } from "./plotGeometry";
import { pt } from "../geometry/vec";

/**
 * The alignment rules both plot renderers share (spec.md §8.2).
 *
 * They were one copy inside the PDF writer until the preview canvas needed
 * them. What is asserted here is what the two renderers must agree about; where
 * each of them PUTS the result is asserted in its own file, because the page is
 * Y-up and a canvas is Y-down.
 */

/** A measure with a real per-character width, so an offset is never zero by luck. */
const measure = (line: string, size: number): number => line.length * size * 0.5;

function text(over: Partial<PlotText> = {}): PlotText {
  return {
    kind: "text",
    at: pt(0, 0),
    content: "ABCD",
    height: 1,
    rotation: 0,
    hAlign: "left",
    vAlign: "baseline",
    color: "#000000",
    font: "400 1px Helvetica",
    ...over,
  };
}

describe("horizontal alignment", () => {
  test("left starts AT the anchor, centre straddles it, right ends at it", () => {
    const size = 10;
    // "ABCD" at size 10 measures 20.
    const dx = (hAlign: PlotText["hAlign"]) =>
      plotTextLayout(text({ hAlign }), size, measure).lines[0].dx;
    expect(dx("left")).toBe(0);
    expect(dx("center")).toBeCloseTo(-10, 9);
    expect(dx("right")).toBeCloseTo(-20, 9);
  });

  test("each LINE is aligned on its own width, not on the block's", () => {
    // A ragged block centred as one rectangle would put the short line off to
    // one side — which is what a title block full of centred labels would show.
    const layout = plotTextLayout(text({ content: "AB\nABCDEF", hAlign: "center" }), 10, measure);
    expect(layout.lines[0].dx).toBeCloseTo(-5, 9);
    expect(layout.lines[1].dx).toBeCloseTo(-15, 9);
  });
});

describe("vertical placement", () => {
  test("lines advance DOWN by the shared line spacing", () => {
    const layout = plotTextLayout(text({ content: "one\ntwo\nthree" }), 10, measure);
    const advance = 10 * PLOT_LINE_SPACING;
    expect(layout.lines.map((l) => l.dy)).toEqual([0, -advance, -advance * 2]);
  });

  test("the anchor's own alignment shifts every line together", () => {
    const dy0 = (vAlign: PlotText["vAlign"]) =>
      plotTextLayout(text({ content: "a\nb", vAlign }), 10, measure).lines[0].dy;
    // Baseline is the reference the other three are measured from.
    expect(dy0("baseline")).toBe(0);
    expect(dy0("top")).toBeCloseTo(-10, 9);
    /**
     * ⚠⚠ **These were `-3.5` and `2` — three constants that did not depend on
     * the LINE COUNT**, while the screen shifts the whole block by its height.
     * Two lines at size 10: step 14, block 28, so `middle` is
     * `-(10 + (-28 + 14)) / 2 = 2` and `bottom` is `28 - 14 = 14`. Both now
     * equal the negative of `render/textRenderer.ts`'s `firstBaseline`, which
     * is what the plot frame being Y-UP means.
     */
    expect(dy0("middle")).toBeCloseTo(2, 9);
    expect(dy0("bottom")).toBeCloseTo(14, 9);
    // ⚠ And the SECOND line moves with it — a shift applied to the first line
    // alone would open a gap that grows with the block.
    const middle = plotTextLayout(text({ content: "a\nb", vAlign: "middle" }), 10, measure);
    expect(middle.lines[1].dy - middle.lines[0].dy).toBeCloseTo(-10 * PLOT_LINE_SPACING, 9);
  });
});

describe("§8.2's background mask", () => {
  test("absent unless the text asks for one", () => {
    expect(plotTextLayout(text(), 10, measure).mask).toBeUndefined();
    expect(plotTextLayout(text({ background: true }), 10, measure).mask).toBeDefined();
  });

  test("it is sized on the WIDEST line, with padding on every side", () => {
    // ⚠ Ragged on purpose: a mask measured on the first line would leave the
    // longer one hanging out of the rectangle meant to be behind it.
    const layout = plotTextLayout(
      text({ content: "AB\nABCDEFGH", background: true }),
      10,
      measure,
    );
    // Widest is 40; pad is an eighth of the size, so 1.25.
    expect(layout.mask!.width).toBeCloseTo(40 + 2.5, 9);
    expect(layout.mask!.x).toBeCloseTo(-1.25, 9);
  });

  test("the box follows the block's ALIGNMENT, not only the anchor", () => {
    // ⚠ The test above is left-aligned, where the alignment shift is exactly
    // zero — so "padded from the anchor" and "padded from the aligned edge" are
    // the same number there and a mask that ignored alignment would pass it.
    const centred = plotTextLayout(
      text({ content: "AB\nABCDEFGH", background: true, hAlign: "center" }),
      10,
      measure,
    );
    expect(centred.mask!.x).toBeCloseTo(-20 - 1.25, 9);
    // Wide enough to still cover the longest line from there.
    expect(centred.mask!.x + centred.mask!.width).toBeCloseTo(20 + 1.25, 9);
  });

  test("the mask and the LINES read one vertical shift, not two copies of it", () => {
    // The two were computed from separate copies of the same expression. This is
    // the claim that keeps them together: moving the anchor moves both by the
    // same amount.
    const base = plotTextLayout(text({ content: "a\nb", background: true }), 10, measure);
    const shifted = plotTextLayout(
      text({ content: "a\nb", background: true, vAlign: "middle" }),
      10,
      measure,
    );
    // 2 at two lines and size 10 — see the alignment test above for why it is
    // no longer -3.5. What this test claims is unchanged: ONE shift, both.
    expect(shifted.lines[0].dy - base.lines[0].dy).toBeCloseTo(2, 9);
    expect(shifted.mask!.y - base.mask!.y).toBeCloseTo(2, 9);
  });

  test("the box covers every baseline in the block", () => {
    const layout = plotTextLayout(text({ content: "a\nb\nc", background: true }), 10, measure);
    const { y, height } = layout.mask!;
    for (const line of layout.lines) {
      expect(line.dy).toBeGreaterThan(y);
      expect(line.dy).toBeLessThan(y + height);
    }
    // And it grows with the block rather than being a fixed box.
    const one = plotTextLayout(text({ content: "a", background: true }), 10, measure);
    expect(height).toBeGreaterThan(one.mask!.height);
  });
});

/**
 * §8.2's WRAP COLUMN, which the plot did not carry at all.
 *
 * ⚠⚠ **`PlotText` had no `wrapWidth` field**, so `plotTextLines` split only on
 * explicit newlines: a note wrapped to a three-inch column read as four tidy
 * lines on screen and plotted as ONE line running off the sheet. Table cells
 * were worst hit, because `tableGeometry` sets a wrap width on every one — a
 * wrapped schedule overran its own grid.
 *
 * ⚠ **Wrapped HERE rather than in each sink**, using the caller's own
 * `measure`. That is the shape this module already had for alignment: the
 * metrics differ between pdf-lib and a canvas and must, while the RULE must not
 * — a second copy would wrap the preview and the PDF at different words.
 */
describe("the wrap column", () => {
  // `measure` is half the size per character, so at size 10 a character is 5.
  const wrapped = (content: string, wrapWidth: number | undefined, size = 10) =>
    plotTextLayout(text({ content, ...(wrapWidth === undefined ? {} : { wrapWidth }) }), size, measure)
      .lines.map((l) => l.segments.map((s) => s.text).join(""));

  test("⚠ no wrap width leaves the content alone", () => {
    // The old behaviour, which must survive for every text that has no column.
    expect(wrapped("one two three", undefined)).toEqual(["one two three"]);
  });

  test("⚠⚠ a column breaks a line that overruns it", () => {
    // ⚠ The width is in the TEXT's units and the fixture's height is 1, so at
    // size 10 a column of 4 is 40 device units and a character is 5. "one two"
    // is 35 and fits; the whole string is 65 and does not.
    expect(wrapped("one two three", 4)).toEqual(["one two", "three"]);
    // Narrower still — 20 device units — takes one word per line.
    expect(wrapped("one two three", 2)).toEqual(["one", "two", "three"]);
  });

  test("⚠ explicit newlines still break, wrapped or not", () => {
    // A drafter's own line break is not a suggestion.
    expect(wrapped("a\nb", 1000)).toEqual(["a", "b"]);
  });

  test("⚠ a single word longer than the column overflows rather than being chopped", () => {
    // The same choice the screen makes, and every text engine: breaking mid-word
    // without hyphenation reads as corruption.
    expect(wrapped("supercalifragilistic", 10)).toEqual(["supercalifragilistic"]);
  });

  test("⚠⚠ the column is in the TEXT'S units, not the device's", () => {
    // `height` is the paper size and `size` the device one, so their ratio is
    // the conversion. Doubling the device size must not double the column: a
    // preview zoomed to 200% would otherwise wrap at different words from the
    // PDF, which is the one thing a preview must never do.
    const at = (size: number) =>
      plotTextLayout(text({ content: "one two three", height: 2, wrapWidth: 8 }), size, measure)
        .lines.map((l) => l.segments.map((s) => s.text).join(""));
    expect(at(10)).toEqual(at(20));
    expect(at(10).length).toBeGreaterThan(1);
  });

  test("⚠ the vertical shift counts the lines the WRAP made, not the ones typed", () => {
    // The two fixes meet here: a bottom-aligned cell that wraps to three lines
    // must sit as three lines, or wrapping would move it out of its own box.
    const one = plotTextLayout(text({ content: "one two three", vAlign: "bottom" }), 10, measure);
    const many = plotTextLayout(
      text({ content: "one two three", vAlign: "bottom", wrapWidth: 2 }),
      10,
      measure,
    );
    expect(many.lines.length).toBe(3);
    expect(many.lines[0]!.dy).toBeGreaterThan(one.lines[0]!.dy);
  });
});
