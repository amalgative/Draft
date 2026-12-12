import { describe, expect, it } from "vitest";
// ⚠ The same escape hatch as `dxfTextStyle.test.ts`: no `@types/node` here.
// @ts-expect-error no @types/node in this app tsconfig
import { writeFileSync, unlinkSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { exportDxf, type DxfVersion } from "./dxf";
import { importDxf } from "../../io/dxfImport";
import { Drawing } from "../scene/drawing";
import { makeText, type Entity, type TextEntity } from "../scene/entity";
import type { TextRun } from "../scene/textRuns";
import { pt } from "../geometry/vec";
import { t } from "../../i18n/t";

/**
 * ⛔⛔ **THREE TEXT LOSSES THE DXF WRITER MADE WITH NOTHING SAID**, found
 * 2026-09-23 while the DWG writer was being given text — which reported all
 * three for itself and recorded that this writer did not:
 *
 * 1. **A wrap width on a one-line top/middle/bottom text** went to TEXT, which
 *    has no group for one. ⇒ now WRITTEN, as MTEXT's group 41.
 * 2. **An underlined run** — `runCodes` wrote `\f` and `\H` and nothing else.
 *    ⇒ now WRITTEN, as MTEXT's `\L`/`\l`.
 * 3. **Bold or italic with no font** — MTEXT carries them only inside a `\f`
 *    that names a family. ⇒ REPORTED, `textEmphasis`; and a text STYLE's
 *    underline, which a DXF STYLE has no group for ⇒ REPORTED, `styleUnderline`.
 *
 * ⚠⚠ **"Written" is asserted by TWO readers**: Draft's own `importDxf`, and
 * `ezdxf` — an independent implementation, §13.2's oracle. Draft's reader and
 * writer share an author and can be wrong together; ezdxf cannot be wrong with
 * them. Absent ezdxf, the oracle tests say so rather than passing quietly —
 * `dxfTextStyle.test.ts`'s shape.
 *
 * ⚠ Every report has a CONTROL: a sentence that fires on text that lost
 * nothing is one a drafter learns to skip.
 */

const ids = (() => {
  let n = 0;
  return () => `e${++n}`;
})();

const drawingWith = (...texts: Partial<TextEntity>[]): Drawing => {
  const d = new Drawing("d1", "D");
  d.addTextStyle({
    id: "UNDER",
    name: "UNDER",
    font: "Arial, sans-serif",
    height: 0,
    widthFactor: 1,
    obliqueAngle: 0,
    bold: false,
    italic: false,
    underline: true,
  });
  for (const over of texts) {
    const base = makeText(d.nextId(), pt(0, 0), over.content ?? "NOTE", 2.5, d.activeLayer);
    d.add({ ...base, ...over } as Entity);
  }
  return d;
};

/**
 * The report, less the one sentence every unitless drawing gets whatever it
 * holds — so `toEqual([])` below means *"nothing about this text"*.
 */
const degraded = (d: Drawing, v: DxfVersion = "R2000"): string[] =>
  exportDxf(d, v).report.degraded.filter((l) => l !== t("dxfExport.degraded.unitless"));

const back = (d: Drawing): TextEntity[] =>
  importDxf(exportDxf(d, "R2000").text, ids).entities.filter((e) => e.type === "text") as TextEntity[];

/** The records of one type, as the (code, value) pairs DXF is made of. */
function records(text: string, type: string): Map<number, string>[] {
  const lines = text.split("\r\n");
  const out: Map<number, string>[] = [];
  let cur: Map<number, string> | null = null;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]!.trim());
    const value = lines[i + 1]!;
    if (code === 0) {
      cur = value === type ? new Map() : null;
      if (cur) out.push(cur);
    } else if (cur && !cur.has(code)) cur.set(code, value);
  }
  return out;
}

/**
 * ezdxf's reading of every MTEXT in `text`: its width, and each word with
 * whether ezdxf's own MTEXT parser holds it underlined and bold. `null` when
 * ezdxf is absent.
 */
function ezdxfMText(text: string): { width: number; words: [string, boolean, number][] }[] | null {
  const path = `${tmpdir()}/amdr-textloss-${Date.now()}-${Math.random().toString(36).slice(2)}.dxf`;
  writeFileSync(path, text);
  try {
    const r = spawnSync(
      "python3",
      [
        "-c",
        `import ezdxf, json, sys
from ezdxf.tools.text import MTextParser, TokenType
doc = ezdxf.readfile(sys.argv[1])
out = []
for m in doc.modelspace().query("MTEXT"):
    words = [[tok.data, bool(tok.ctx.underline), tok.ctx.font_face.weight]
             for tok in MTextParser(m.text) if tok.type == TokenType.WORD]
    out.append({"width": m.dxf.get("width", 0), "words": words})
print(json.dumps(out))`,
        path,
      ],
      { encoding: "utf8" },
    );
    if (r.status !== 0) return null;
    return JSON.parse(r.stdout) as { width: number; words: [string, boolean, number][] }[];
  } catch {
    return null;
  } finally {
    try {
      unlinkSync(path);
    } catch {
      /* the temp file is not the test */
    }
  }
}

describe("⛔⛔ 1. a WRAP WIDTH on one line of top/middle/bottom text is written, as MTEXT", () => {
  const wrapped = (): Drawing => drawingWith({ content: "WRAPPED NOTE", vAlign: "middle", wrapWidth: 12 });

  it("⛔ it goes out as MTEXT with group 41, and says nothing", () => {
    const { text, report } = exportDxf(wrapped(), "R2000");
    const mtexts = records(text, "MTEXT");
    expect(mtexts.length, "a wrapped one-line text went to TEXT again").toBe(1);
    expect(Number(mtexts[0]!.get(41))).toBe(12);
    expect(report.degraded).not.toContain(t("dxfExport.degraded.textWrap"));
  });

  it("⛔ Draft's own reader gets the wrap width back, and the anchor with it", () => {
    const [text] = back(wrapped());
    expect(text!.content).toBe("WRAPPED NOTE");
    expect(text!.wrapWidth).toBe(12);
    expect(text!.vAlign).toBe("middle");
  });

  it("⛔⛔ ezdxf reads the same width — the independent reader", () => {
    const got = ezdxfMText(exportDxf(wrapped(), "R2000").text);
    if (got === null) {
      expect(exportDxf(wrapped(), "R2000").text, "no ezdxf — only the written-form checks ran").toContain("MTEXT");
      return;
    }
    expect(got.map((m) => m.width)).toEqual([12]);
  });

  it("⚠ the control: one line WITHOUT a wrap width still goes out as TEXT, and says nothing", () => {
    for (const wrapWidth of [undefined, 0]) {
      const d = drawingWith({ content: "PLAIN", vAlign: "top", ...(wrapWidth === undefined ? {} : { wrapWidth }) });
      const { text, report } = exportDxf(d, "R2000");
      expect(records(text, "MTEXT").length, `wrapWidth ${wrapWidth}`).toBe(0);
      expect(records(text, "TEXT").length).toBe(1);
      expect(report.degraded).not.toContain(t("dxfExport.degraded.textWrap"));
    }
  });
});

describe("⛔⛔ 1b. where a wrap width CANNOT go, it is named", () => {
  const sentence = t("dxfExport.degraded.textWrap");

  it("⛔ R12 has no MTEXT at all", () => {
    expect(degraded(drawingWith({ vAlign: "top", wrapWidth: 12 }), "R12")).toContain(sentence);
  });

  it("⛔ an R2000 BASELINE text cannot be MTEXT", () => {
    expect(degraded(drawingWith({ wrapWidth: 12 }))).toContain(sentence);
  });

  it("⛔ an attribute definition is a TEXT underneath", () => {
    expect(degraded(drawingWith({ vAlign: "top", wrapWidth: 12, tag: "ROOM" }))).toContain(sentence);
  });

  it("⚠ the control: no wrap width, on either version, says nothing", () => {
    for (const v of ["R12", "R2000"] as const) {
      expect(degraded(drawingWith({}, { vAlign: "top", content: "A\nB" }), v)).not.toContain(sentence);
    }
  });
});

describe("⛔⛔ 2. an UNDERLINED run is written, as MTEXT's \\L", () => {
  const runs: TextRun[] = [
    { from: 0, to: 7, underline: true },
    { from: 8, to: 11, underline: false },
  ];
  const underlined = (): Drawing => drawingWith({ content: "SECTION A-A", vAlign: "top", runs });

  it("⛔ the markup carries \\L and \\l, and nothing is reported", () => {
    const { text } = exportDxf(underlined(), "R2000");
    expect(records(text, "MTEXT")[0]!.get(1)).toBe("{\\LSECTION} {\\lA-A}");
    expect(degraded(underlined())).toEqual([]);
  });

  it("⛔ Draft's own reader gets the same runs back — the OFF one included", () => {
    const [text] = back(underlined());
    expect(text!.content).toBe("SECTION A-A");
    expect(text!.runs).toEqual(runs);
  });

  it("⛔⛔ ezdxf's MTEXT parser holds exactly the first word underlined", () => {
    const got = ezdxfMText(exportDxf(underlined(), "R2000").text);
    if (got === null) {
      expect(exportDxf(underlined(), "R2000").text, "no ezdxf — only the written-form checks ran").toContain("\\L");
      return;
    }
    expect(got[0]!.words.map(([w, u]) => [w, u])).toEqual([
      ["SECTION", true],
      ["A-A", false],
    ]);
  });
});

describe("⛔⛔ 3. what MTEXT's markup cannot spell is named", () => {
  const emphasis = t("dxfExport.degraded.textEmphasis");
  const styleUnderline = t("dxfExport.degraded.styleUnderline");

  it("⛔ bold with no font is reported — and ezdxf confirms it arrives at regular weight", () => {
    const d = drawingWith({ content: "BOLD plain", vAlign: "top", runs: [{ from: 0, to: 4, bold: true }] });
    expect(degraded(d)).toContain(emphasis);
    const got = ezdxfMText(exportDxf(d, "R2000").text);
    // ⚠ The report's CLAIM, checked against the independent reader: 400 is
    // regular. If a later writer spells bold here, this fails and the sentence
    // must go.
    if (got !== null) expect(got[0]!.words.map(([w, , weight]) => [w, weight])).toEqual([["BOLD", 400], ["plain", 400]]);
  });

  it("⛔ italic with no font is reported too", () => {
    const d = drawingWith({ content: "slant", vAlign: "top", runs: [{ from: 0, to: 5, italic: true }] });
    expect(degraded(d)).toContain(emphasis);
  });

  it("⚠ the control: bold WITH a font goes out whole and says nothing", () => {
    const d = drawingWith({
      content: "BOLD plain",
      vAlign: "top",
      runs: [{ from: 0, to: 4, font: "Arial", bold: true }],
    });
    expect(degraded(d)).toEqual([]);
    const got = ezdxfMText(exportDxf(d, "R2000").text);
    if (got !== null) expect(got[0]!.words[0]).toEqual(["BOLD", false, 700]);
  });

  it("⛔ a text in an UNDERLINED STYLE is reported, on TEXT and MTEXT alike", () => {
    expect(degraded(drawingWith({ styleId: "UNDER" }))).toContain(styleUnderline);
    expect(degraded(drawingWith({ styleId: "UNDER", vAlign: "top", content: "A\nB" }))).toContain(styleUnderline);
  });

  it("⛔ an attribute definition's runs are named — it is written as a TEXT body", () => {
    const d = drawingWith({ vAlign: "top", tag: "ROOM", runs: [{ from: 0, to: 2, font: "Arial" }] });
    expect(degraded(d)).toContain(t("dxfExport.degraded.textRuns"));
    expect(degraded(drawingWith({ vAlign: "top", tag: "ROOM" }))).toEqual([]);
  });

  it("⚠ the control: a text in a plain style says nothing about underlining", () => {
    expect(degraded(drawingWith({ vAlign: "top", content: "A\nB" }))).toEqual([]);
  });
});
