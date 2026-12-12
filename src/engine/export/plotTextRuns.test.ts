import { describe, expect, test } from "vitest";
import { faceOf, plotTextLayout } from "./plotText";
import { plotPrimitives, type PlotText } from "./plotGeometry";
import { makeText } from "../scene/entity";
import { defaultTextStyles } from "../scene/textStyle";
import { defaultDimStyles } from "../scene/dimStyle";
import { defaultTableStyles } from "../scene/tableStyle";
import { pt } from "../geometry/vec";

/**
 * §8.2's INLINE PER-RUN FORMATTING, on the SHEET (spec.md §8.2, §13.1a).
 *
 * ⚠⚠ **What this file exists for, and it is the reason it was written last.**
 * The runs model landed on 2026-09-07 across five consumers — the entity, the
 * DXF importer, the DXF exporter, the screen renderer and the editor — and
 * stopped at the plot. `PlotText` carried ONE `font`, `bold` and `italic` for a
 * whole string, so a title block that drew bold on screen and exported bold to
 * DXF **plotted plain, and `plotReport` said nothing about it**. Measured on
 * the real corpus by `textRuns.ts`: 13 of 356 MTEXTs carry runs, and they are
 * the title blocks and the NOT FOR CONSTRUCTION stamp.
 *
 * ⚠⚠ **The whole plot suite stayed GREEN through that defect and stays green
 * through this fix**, because not one of its 593 tests puts a run on a sheet.
 * *A suite that never asks the question cannot answer it* — so every assertion
 * below was checked by reverting the change it is about and watching it fail,
 * rather than by watching it pass.
 *
 * ⚠ The metric is per character so an offset is never zero by luck, and BOLD is
 * given a real width penalty — a measure that ignored the format would make
 * every assertion here pass against the old code.
 */

/**
 * Five units per character per size, and a bold character is 1.5x that.
 *
 * ⚠⚠ **The width penalty is the instrument.** `plotPdf`'s own note says a bold
 * face is wider and must be resolved BEFORE measuring; if this measure answered
 * the same width whatever the format, the advance assertions below would hold
 * for a sink that drew everything in one face and this file would prove nothing.
 */
const measure = (line: string, size: number, format?: { bold?: boolean }): number =>
  line.length * size * 0.5 * (format?.bold ? 1.5 : 1);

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
    fontFamily: "Helvetica",
    ...over,
  };
}

const SIZE = 10;
const texts = (t: PlotText) =>
  plotTextLayout(t, SIZE, measure).lines.map((l) => l.segments.map((s) => s.text));

describe("a run reaches the sheet", () => {
  test("⚠⚠ an unformatted text is ONE segment — the common case keeps one code path", () => {
    /**
     * The property that stops the plain case rotting behind the rare one: a
     * sink walks segments unconditionally and needs no branch, so there is no
     * path only formatted text exercises.
     */
    expect(texts(text())).toEqual([["ABCD"]]);
  });

  test("a run SPLITS its line, covering the content exactly and in order", () => {
    // "AB" plain, "CD" bold.
    const t = text({ runs: [{ from: 2, to: 4, bold: true }] });
    expect(texts(t)).toEqual([["AB", "CD"]]);
    const segs = plotTextLayout(t, SIZE, measure).lines[0].segments;
    expect(segs.map((s) => s.format.bold)).toEqual([undefined, true]);
    // Covering EXACTLY is the property `segmentsIn` promises and the reason a
    // sink can advance its pen without also consulting `content`.
    expect(segs.map((s) => s.text).join("")).toBe(t.content);
  });

  test("⛔ the pen advances by the SEGMENT's own width, not the base face's", () => {
    /**
     * ⚠⚠ **This is the assertion the old code could not pass**, and it is the
     * half that survives "the text looks bold now": drawing bold while
     * advancing by the regular width lands every later segment in the wrong
     * place.
     *
     * ⚠⚠ **The BOLD run comes FIRST, and that is what makes this discriminate.**
     * Written with the bold run second, the following segment's `dx` is the
     * width of the PLAIN prefix and is 10 whether or not the measure is told
     * the format — so the mutant that measures every segment in the base face
     * SURVIVED it. Mutation is what said so; reading it, it looked like a test
     * of the advance. **Put the formatted run before the offset you assert.**
     */
    const segs = plotTextLayout(
      text({ runs: [{ from: 0, to: 2, bold: true }] }),
      SIZE,
      measure,
    ).lines[0].segments;
    expect(segs[0].dx).toBe(0);
    // "AB" BOLD at size 10 is 2 * 10 * 0.5 * 1.5 = 15, not 10.
    expect(segs[1].dx).toBe(15);
  });

  test("⛔ a centred line straddles its REAL width, bold included", () => {
    /**
     * ⚠ The alignment consequence, which is what a drafter actually sees: the
     * old code measured "ABCD" in one face and centred on 20, so a heading with
     * a bold half sat 2.5 units left of its own centre. Real width is
     * 10 + 15 = 25.
     */
    const line = plotTextLayout(
      text({ hAlign: "center", runs: [{ from: 2, to: 4, bold: true }] }),
      SIZE,
      measure,
    ).lines[0];
    expect(line.dx).toBeCloseTo(-12.5, 9);
  });

  test("⚠ a heightFactor scales the SEGMENT's size, and is folded in once", () => {
    /**
     * The layout hands a sink the size to draw at, so no sink re-applies the
     * factor — two places applying one multiplier is how a run comes out taller
     * on one surface than the other.
     */
    const segs = plotTextLayout(
      text({ runs: [{ from: 2, to: 4, heightFactor: 2 }] }),
      SIZE,
      measure,
    ).lines[0].segments;
    expect(segs.map((s) => s.size)).toEqual([SIZE, SIZE * 2]);
    // ...and the taller run is wider for it: "CD" at size 20 measures 20.
    expect(segs[1].dx).toBe(10);
  });
});

describe("wrapping measures a formatted line in its own faces", () => {
  test("⛔⛔ a bold word wraps where its BOLD width says, not its plain one", () => {
    /**
     * ⚠⚠ **The reason `wrapSpans` takes a measure callback**, in its own words:
     * *"the width of a candidate line is not `ctx.measureText` of it — it is the
     * sum of its segments, each measured in its own font."*
     *
     * "one two" is 7 characters = 35 plain. Make "two" bold and it is
     * 4*5 + 3*7.5 = 42.5, past a 40 column — so the bold version breaks where
     * the plain one does not. **A wrap that measured in one face would put both
     * on one line and the bold word would run off the column.**
     */
    const at = (runs?: PlotText["runs"]) =>
      texts(text({ content: "one two", wrapWidth: 40 / SIZE, ...(runs ? { runs } : {}) }));
    expect(at()).toEqual([["one two"]]);
    expect(at([{ from: 4, to: 7, bold: true }])).toEqual([["one"], ["two"]]);
  });
});

/**
 * ⛔⛔ **THE STEP EVERY OTHER TEST IN THIS FILE BYPASSES, and a mutant is what
 * said so.**
 *
 * Every assertion above builds a `PlotText` by hand with `runs` already on it.
 * So deleting the one line in `plotPrimitives` that copies `e.runs` onto the
 * primitive — **the original defect, restored exactly** — left this whole file
 * green, the canvas wiring test green, and the sheet plotting plain again.
 * `SURVIVED, 0 failing`.
 *
 * ⚠⚠ It is the same lesson as the canvas test below the layout ones, one level
 * further up, and finding it twice in one change is the point: **each time you
 * close a wiring gap, ask what the new test itself assumes.** These tests
 * assumed a primitive that already carried runs, which is the very thing that
 * was missing.
 */
describe("the ENTITY's runs reach the primitive", () => {
  const context = () => ({
    color: "#000000",
    lineweight: 0.25,
    dashes: [],
    blocks: () => undefined,
    dimStyle: () => defaultDimStyles()[0],
    textStyle: () => defaultTextStyles()[0],
    tableStyle: () => defaultTableStyles()[0],
    formatMeasurement: (v: number) => String(v),
    tolerance: 0.25,
  });

  const textPrimitive = (e: Parameters<typeof plotPrimitives>[0]) =>
    plotPrimitives(e, context()).find((p): p is PlotText => p.kind === "text");

  test("⛔ a text entity's runs are CARRIED, not dropped", () => {
    const runs = [{ from: 2, to: 4, bold: true }];
    const e = { ...makeText("t1", pt(0, 0), "ABCD", 1, "0"), runs };
    expect(textPrimitive(e)?.runs).toEqual(runs);
  });

  test("⚠ a text with no runs carries NO field, so a plain sheet is unchanged", () => {
    /**
     * The control, and it is the reason the carry is spread-guarded: a plain
     * text must produce the primitive it produced before runs existed, so every
     * fixture written against the old shape still means what it meant.
     */
    const primitive = textPrimitive(makeText("t2", pt(0, 0), "ABCD", 1, "0"));
    expect(primitive).toBeDefined();
    expect("runs" in primitive!).toBe(false);
  });
});

describe("faceOf resolves a run against its style", () => {
  test("a run is a DELTA — it inherits what it does not state", () => {
    const t = text({ fontFamily: "Century Gothic", italic: true });
    expect(faceOf(t, {})).toEqual({
      family: "Century Gothic",
      bold: false,
      italic: true,
      underline: false,
    });
    // Bold stated, italic inherited, family inherited.
    expect(faceOf(t, { bold: true })).toEqual({
      family: "Century Gothic",
      bold: true,
      italic: true,
      underline: false,
    });
  });

  /**
   * ⚠ **`underline` resolves by the same rule and had to be asserted, not
   * assumed.** It was added to `ResolvedFace` on 2026-09-11 and the two
   * expectations above are `toEqual`, so they caught the widening immediately —
   * which is the reason they are `toEqual` and not `toMatchObject`. A test that
   * ignored unknown keys would have let a new field through unexamined.
   */
  test("⚠ underline is a DELTA too, and `false` states OFF rather than inheriting", () => {
    const underlined = text({ fontFamily: "Century Gothic", underline: true });
    expect(faceOf(underlined, {}).underline, "inherited from the text").toBe(true);
    expect(faceOf(underlined, { underline: false }).underline, "a run turns it OFF").toBe(false);
    const plain = text({ fontFamily: "Century Gothic" });
    expect(faceOf(plain, {}).underline, "absent everywhere is false").toBe(false);
    expect(faceOf(plain, { underline: true }).underline, "a run turns it ON").toBe(true);
  });

  test("⚠ a run may turn a thing OFF, not only on", () => {
    /**
     * `false` is a value and `undefined` is silence, and conflating them would
     * make a run unable to un-italicise a word inside an italic style — which
     * is exactly what `\fArial|b0|i0;` asks for in a file.
     */
    const t = text({ italic: true, bold: true });
    expect(faceOf(t, { italic: false })).toMatchObject({ bold: true, italic: false });
  });

  test("⚠ a run naming its own FAMILY overrides the style's", () => {
    expect(faceOf(text({ fontFamily: "Helvetica" }), { font: "Century Gothic" }).family).toBe(
      "Century Gothic",
    );
  });
});
