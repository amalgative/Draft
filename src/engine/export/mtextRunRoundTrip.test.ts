import { describe, expect, test } from "vitest";
import { exportDxf } from "./dxf";
import { importDxf } from "../../io/dxfImport";
import { Drawing } from "../scene/drawing";
import { makeText, type Entity, type TextEntity } from "../scene/entity";
import type { TextRun } from "../scene/textRuns";
import { pt } from "../geometry/vec";
import { parseMText } from "../../io/mtextParse";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const strings = privateJson("dwg-strings-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-strings-real.json")];

/**
 * ⚠⚠ **§8.2's RUNS, OUT AND BACK.**
 *
 * The writer emits MTEXT's `\f` and `\H`; the importer parses them. **They are
 * independent implementations** — one builds a string, the other scans one —
 * so comparing them is a real round trip rather than a serialisation compared
 * to itself.
 *
 * ⚠ Everything is asserted against the ORIGINAL content and runs, never against
 * a second export. A gate comparing two serialisations cannot see a field the
 * WRITER dropped: both sides would simply lack it and agree.
 */

const ids = (() => {
  let n = 0;
  return () => `e${++n}`;
})();

const drawingWith = (content: string, runs?: TextRun[], over: Partial<TextEntity> = {}): Drawing => {
  const d = new Drawing("d1", "D");
  const base = makeText(d.nextId(), pt(0, 0), content, 2.5, d.activeLayer);
  d.add({ ...base, vAlign: "top", ...over, ...(runs ? { runs } : {}) } as Entity);
  return d;
};

/** Export, re-import, and hand back the one text that came home. */
const roundTrip = (d: Drawing): TextEntity => {
  const { text } = exportDxf(d, "R2000");
  const back = importDxf(text, ids).entities.filter((e) => e.type === "text");
  expect(back, "no text came back, so nothing below measures anything").toHaveLength(1);
  return back[0] as TextEntity;
};

describe("⚠⚠ a formatted text survives DXF", () => {
  test("the stamp keeps its font, and its WORDS above all", () => {
    const runs: TextRun[] = [
      { from: 0, to: 20, font: "Haettenschweiler", bold: false, italic: false },
    ];
    const back = roundTrip(drawingWith("NOT FOR CONSTRUCTION", runs));
    // ⚠ The content first, always: a round trip that kept the formatting and
    // mangled a word would be worse than one that kept neither.
    expect(back.content).toBe("NOT FOR CONSTRUCTION");
    expect(back.runs).toEqual(runs);
  });

  test("⚠⚠ a SINGLE-LINE formatted text goes out as MTEXT — the case the gate missed", () => {
    /**
     * ⛔ The exporter chose MTEXT on *multi-line, on a format that can carry it*.
     * **`NOT FOR CONSTRUCTION` is one line**, so it fell through to a plain
     * `TEXT` and lost every run — silently, and with every upstream test still
     * green, because the parser, the renderer and the entity all sit before the
     * writer.
     */
    const d = drawingWith("ONE LINE", [{ from: 0, to: 3, font: "Arial" }]);
    const { text } = exportDxf(d, "R2000");
    expect(text, "a formatted single-line text was not written as MTEXT").toContain("MTEXT");
  });

  test("⚠ a multi-line formatted text keeps its breaks and its runs", () => {
    const runs: TextRun[] = [{ from: 0, to: 10, font: "Century Gothic", bold: true }];
    const back = roundTrip(drawingWith("AMALGATIVE\noffice", runs));
    expect(back.content).toBe("AMALGATIVE\noffice");
    expect(back.runs).toEqual(runs);
  });

  test("⚠⚠ a height factor survives as a factor", () => {
    const runs: TextRun[] = [{ from: 0, to: 3, heightFactor: 0.66667 }];
    const back = roundTrip(drawingWith("abc def", runs));
    expect(back.runs?.[0].heightFactor).toBeCloseTo(0.66667, 6);
    expect(back.content).toBe("abc def");
  });

  test("⚠⚠ a run that says NOTHING about bold does not come back NOT-bold", () => {
    /**
     * ⚠ A run means *"differ from the style here"*. Writing `|b0` for a run that
     * never mentioned bold tells a reader **not bold** — and if the style is
     * bold, the text quietly un-bolds on the round trip. The writer omits the
     * field instead, and this is what pins that.
     */
    const back = roundTrip(drawingWith("abc", [{ from: 0, to: 3, font: "Arial" }]));
    expect(back.runs?.[0].bold, "the writer invented a bold flag").toBeUndefined();
    expect(back.runs?.[0].italic, "the writer invented an italic flag").toBeUndefined();
  });
});

describe("⚠⚠ the content survives what the formatting is made of", () => {
  test("a brace and a backslash a drafter typed come back as themselves", () => {
    /**
     * ⚠ `{`, `}` and `\` are MTEXT's own control characters, and the run codes
     * are written in the same string. **The text is escaped and THEN wrapped**,
     * so the writer's own braces are not escaped by the pass protecting the
     * drafter's.
     */
    const back = roundTrip(
      drawingWith("set {a} to c:\\plans", [{ from: 0, to: 3, font: "Arial" }]),
    );
    expect(back.content).toBe("set {a} to c:\\plans");
  });

  test("⚠ and with no runs at all, nothing changes — the control", () => {
    // 259 of the corpus's 356 land here. An unformatted text must round-trip exactly
    // as it did before §8.2, with no runs field invented on the way back.
    const back = roundTrip(drawingWith("ROOM 204"));
    expect(back.content).toBe("ROOM 204");
    expect(back.runs).toBeUndefined();
  });
});

describePrivate("⚠⚠ THE ACCEPTANCE CASE: the real drawings' 13, out and back", PRIVATE, () => {
  /**
   * ⚠ The synthetics above are cases I chose. **These are the title blocks and
   * the NOT FOR CONSTRUCTION stamp** — the text the whole feature exists for. If
   * the round trip holds on all 13, §8.2 works on the drawings that prompted it.
   *
   * ⚠⚠ **What is asserted is EQUALITY of the whole run array, ordering and
   * ranges included, and that is a decision rather than a default.**
   * `normaliseRuns` merges adjacent runs that say the same thing, so a round
   * trip may legitimately return FEWER runs than a hand-written input. These
   * inputs come from the importer and are therefore already normalised, so the
   * output must match exactly — **two runs surviving with their boundaries
   * swapped would be a round trip that "worked"**, and `toEqual` on the array is
   * what refuses that.
   */
  const formatted = (strings as { mtexts: { text: string }[] }).mtexts
    .map((m) => parseMText(m.text ?? ""))
    .filter((p) => p.runs.length > 0);

  test("there are 13 of them, or this suite is measuring a different drawing", () => {
    expect(formatted).toHaveLength(13);
  });

  test("⚠⚠ every one keeps its WORDS", () => {
    // First and separately, because a round trip that kept the formatting and
    // mangled a word would be worse than one that kept neither.
    for (const p of formatted) {
      expect(roundTrip(drawingWith(p.content, p.runs)).content, JSON.stringify(p.content)).toBe(
        p.content,
      );
    }
  });

  test("⚠⚠ and every one keeps its RUNS, in order and to the character", () => {
    let withRuns = 0;
    for (const p of formatted) {
      const back = roundTrip(drawingWith(p.content, p.runs));
      expect(back.runs, JSON.stringify(p.content.slice(0, 40))).toEqual(p.runs);
      if (back.runs?.length) withRuns++;
    }
    // ⚠ Non-vacuity: if the export silently dropped every run, `back.runs` would
    // be undefined on all 13 and `toEqual(p.runs)` would still have to fail —
    // but this says out loud that the passing case is a populated one.
    expect(withRuns, "nothing came back with runs, so the equality proved little").toBe(13);
  });
});

describe("⚠⚠ §13.2: when the runs CANNOT go, the exporter says so", () => {
  const runs: TextRun[] = [{ from: 0, to: 3, font: "Arial", bold: true }];
  const said = (d: Drawing, v: "R12" | "R2000"): boolean =>
    exportDxf(d, v).report.degraded.some((m) => /formatting/i.test(m));

  test("R12 has no MTEXT at all, so it reports", () => {
    expect(said(drawingWith("abc", runs), "R12")).toBe(true);
  });

  test("⚠⚠ and so does R2000 on a BASELINE alignment — the path I did not predict", () => {
    /**
     * ⛔ `mtextAttachment` returns null for a `baseline` vAlign, because MTEXT
     * has no such attachment. So an R2000 export falls through to a plain TEXT
     * and loses the runs **on a format that could otherwise have carried them**.
     *
     * ⚠⚠ **`baseline` is `makeText`'s own default**, which makes this the common
     * path rather than the exotic one — a sentence saying only *"R12 cannot
     * carry formatting"* would have been false about half the cases.
     */
    const d = drawingWith("abc", runs, { vAlign: "baseline" });
    expect(said(d, "R2000"), "an R2000 baseline text lost its runs silently").toBe(true);
  });

  test("⚠ R2000 with an expressible alignment says NOTHING — the control", () => {
    // The runs actually go out here, so a message would be false. This is what
    // stops the report from firing on every formatted text.
    expect(said(drawingWith("abc", runs, { vAlign: "top" }), "R2000")).toBe(false);
  });

  test("⚠⚠ and an UNFORMATTED text never mentions it, on either version", () => {
    // 259 of the corpus's 356. A warning that fires on every export is one a drafter
    // learns to skip, which costs them the ones that matter.
    expect(said(drawingWith("abc"), "R12")).toBe(false);
    expect(said(drawingWith("abc"), "R2000")).toBe(false);
  });
});
