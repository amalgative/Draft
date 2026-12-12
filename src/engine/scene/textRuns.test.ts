import { describe, expect, test } from "vitest";
import { normaliseRuns, segmentsIn, type TextRun } from "./textRuns";
import { Drawing } from "./drawing";
import { makeText, type Entity } from "./entity";
import { deserialize, serialize } from "../../io/amdr";
import { pt } from "../geometry/vec";

/**
 * ⚠⚠ **THE MODEL ONLY. Nothing here draws anything.**
 *
 * §8.2's per-run formatting, as ranges into `content` rather than copies of it.
 * The property that matters most is negative and is asserted throughout: **a run
 * can be wrong about where a format starts and can never be wrong about what the
 * text says.**
 */

const R = (from: number, to: number, f: Partial<TextRun> = {}): TextRun =>
  ({ from, to, ...f }) as TextRun;

describe("normaliseRuns puts runs in the shape every consumer may assume", () => {
  test("orders them and leaves a clean list alone", () => {
    expect(normaliseRuns([R(4, 6, { bold: true }), R(0, 2, { italic: true })], 10)).toEqual([
      { from: 0, to: 2, italic: true },
      { from: 4, to: 6, bold: true },
    ]);
  });

  test("⚠ merges adjacent runs that say the same thing", () => {
    // Otherwise a renderer makes two draw calls where one would do, and an
    // equality check between two identical texts fails on their spelling.
    expect(normaliseRuns([R(0, 3, { bold: true }), R(3, 6, { bold: true })], 10)).toEqual([
      { from: 0, to: 6, bold: true },
    ]);
  });

  test("⚠ drops a run that says nothing", () => {
    expect(normaliseRuns([R(0, 5)], 10)).toEqual([]);
  });

  test("⚠ drops an empty or inverted range", () => {
    expect(normaliseRuns([R(3, 3, { bold: true }), R(6, 2, { bold: true })], 10)).toEqual([]);
  });

  test("⚠⚠ a LATER run wins on overlap, and the untouched part survives", () => {
    /**
     * ⚠ A file can carry nested groups and an editor can bold a range that is
     * already italic, so "the last thing said about this character" is the rule
     * both already follow. **Refusing would reject a drawing the reference
     * application opens.**
     */
    expect(
      normaliseRuns([R(0, 6, { bold: true }), R(2, 4, { bold: false })], 10),
    ).toEqual([
      { from: 0, to: 2, bold: true },
      { from: 2, to: 4, bold: false },
      { from: 4, to: 6, bold: true },
    ]);
  });

  test("⚠⚠ overlapping runs COMBINE their different fields", () => {
    // Italic over a bold range means bold italic, not italic instead of bold —
    // the file's nested groups mean exactly that, and so does an editor's
    // second button press.
    expect(normaliseRuns([R(0, 4, { bold: true }), R(2, 4, { italic: true })], 10)).toEqual([
      { from: 0, to: 2, bold: true },
      { from: 2, to: 4, bold: true, italic: true },
    ]);
  });

  test("⚠⚠ a run entirely outside the text is DROPPED, not clamped", () => {
    /**
     * ⚠ A range overlapping no character is not an instruction about this text.
     * **Clamping it to the end would paint the last character** for a reason no
     * drafter could see — and this is the case a shortened string produces, so
     * it is not hypothetical.
     */
    expect(normaliseRuns([R(20, 30, { bold: true })], 10)).toEqual([]);
    // ⚠ But one that merely OVERHANGS is kept for the part that exists.
    expect(normaliseRuns([R(8, 30, { bold: true })], 10)).toEqual([
      { from: 8, to: 10, bold: true },
    ]);
  });

  test("⚠ empty text carries no runs at all", () => {
    expect(normaliseRuns([R(0, 5, { bold: true })], 0)).toEqual([]);
  });
});

describe("⚠⚠ segmentsIn covers the range EXACTLY — the property a renderer relies on", () => {
  const joined = (segs: { text: string }[]): string => segs.map((s) => s.text).join("");

  test("the segments reassemble the text, formatted or not", () => {
    /**
     * ⚠⚠ **The negative that matters most.** A renderer walks these and advances
     * its pen; a gap would drop characters from the drawing and an overlap would
     * draw them twice. Asserted on the JOIN rather than on the segment count,
     * because the count is a property of the runs and the join is a property of
     * the drawing.
     */
    const content = "ROOM 204 — GROUND";
    for (const runs of [
      [],
      [R(0, 4, { bold: true })],
      [R(5, 8, { italic: true }), R(11, 17, { bold: true })],
      [R(0, 17, { font: "Century Gothic" })],
      [R(0, 6, { bold: true }), R(3, 9, { italic: true })],
    ]) {
      expect(joined(segmentsIn(content, runs)), JSON.stringify(runs)).toBe(content);
    }
  });

  test("⚠ unformatted gaps are returned too, not skipped", () => {
    expect(segmentsIn("abcdef", [R(2, 4, { bold: true })])).toEqual([
      { text: "ab", format: {} },
      { text: "cd", format: { bold: true } },
      { text: "ef", format: {} },
    ]);
  });

  test("⚠⚠ a RANGE is clipped exactly — how a renderer asks about one line", () => {
    /**
     * Renderers split on `\n` first and then ask what covers that line. If the
     * clipping were theirs to do, each would do it differently.
     */
    const content = "one\ntwo\nthree";
    // The second line is [4, 7). A run spanning the newline must clip to it.
    expect(segmentsIn(content, [R(0, 9, { bold: true })], 4, 7)).toEqual([
      { text: "two", format: { bold: true } },
    ]);
    expect(joined(segmentsIn(content, [R(0, 9, { bold: true })], 4, 7))).toBe("two");
  });

  test("⚠ no runs gives one plain segment — today's behaviour, spelled out", () => {
    expect(segmentsIn("plain", undefined)).toEqual([{ text: "plain", format: {} }]);
    expect(segmentsIn("plain", [])).toEqual([{ text: "plain", format: {} }]);
  });

  test("⚠ an empty range gives nothing rather than an empty segment", () => {
    // A renderer looping over segments must not be handed a zero-width one to
    // draw; an empty line is zero segments, not one segment of "".
    expect(segmentsIn("abc", [R(0, 3, { bold: true })], 1, 1)).toEqual([]);
  });

  test("⚠⚠ garbage runs cannot corrupt the text — only its formatting", () => {
    /**
     * ⚠ The invariant that makes ranges the right shape. Whatever a file or a
     * bad edit puts in `runs`, the characters come back whole. **A run carrying
     * its own copy of the text could not promise this.**
     */
    const content = "NOT FOR CONSTRUCTION";
    const nonsense = [
      R(-50, 900, { bold: true }),
      R(5, 1, { italic: true }),
      R(900, 901, { font: "x" }),
      R(3, 3, { bold: false }),
    ];
    expect(joined(segmentsIn(content, nonsense))).toBe(content);
  });
});

describe("⚠⚠ a new field is only real if it comes back", () => {
  /**
   * ⚠ Applied FORWARD this time. `runs` is optional, so an entity without one is
   * a perfectly good entity — which means neither `tsc` nor any test above asks
   * whether it survives being stored or saved. The same field was added to an
   * entity earlier today and the check was an afterthought; here it is a
   * condition of landing.
   *
   * ⚠⚠ Two seams, separately, because they fail differently: `derive` runs on
   * every store and could drop it on the next edit, while the file format could
   * write it and never read it back.
   */
  const withRuns = (d: Drawing): Entity =>
    ({
      ...makeText(d.nextId(), pt(10, 10), "NOT FOR CONSTRUCTION", 2.5, d.activeLayer),
      runs: [{ from: 0, to: 3, bold: true, font: "Haettenschweiler" }],
    }) as Entity;

  test("survives being STORED", () => {
    const d = new Drawing("d1", "D");
    const e = withRuns(d);
    d.add(e);
    expect(
      (d.get(e.id) as unknown as { runs?: TextRun[] }).runs,
      "derive dropped the runs on the way in",
    ).toEqual([{ from: 0, to: 3, bold: true, font: "Haettenschweiler" }]);
  });

  test("survives a SAVE and a RELOAD", () => {
    const d = new Drawing("d1", "D");
    const e = withRuns(d);
    d.add(e);
    // ⚠ Through real JSON, not the object the writer returned: a field the
    // writer holds and the FORMAT cannot express would pass an in-memory check.
    const round = deserialize(JSON.parse(JSON.stringify(serialize(d))), "d1");
    expect(round.skipped, "rows were skipped, so this may not be the entity asked about").toBe(0);
    const got = round.drawing.get(e.id) as unknown as { runs?: TextRun[]; content: string };
    expect(got, "the entity itself did not come back").toBeDefined();
    expect(got.runs, "the file lost the runs").toEqual([
      { from: 0, to: 3, bold: true, font: "Haettenschweiler" },
    ]);
    // ⚠⚠ And the CONTENT came back whole, which is the invariant that outranks
    // the runs entirely.
    expect(got.content).toBe("NOT FOR CONSTRUCTION");
  });
});
