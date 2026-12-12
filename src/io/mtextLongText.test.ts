import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
// @ts-expect-error no @types/node in this app tsconfig
import { createHash } from "node:crypto";
import { importDxf } from "./dxfImport";
import { importDwg } from "./dwgImport";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing } from "../engine/scene/drawing";
import { makeDimensionFields } from "../engine/scene/dimension";
import { measureDimension } from "../engine/dimension/geometry";
import { DEFAULT_APPEARANCE, makeText, type Entity } from "../engine/scene/entity";
import { JOB, corpusPath, itPrivate, realName } from "../testing/privateFixtures";

/**
 * ⛔⛔ **A LONG OR MULTI-LINE DXF TEXT, READ WHOLE AND IN ORDER** (0.6.7) —
 * `dxfImport`'s `dxfRecordText`.
 *
 * An MTEXT longer than 250 characters is stored as group-3 chunks, in order,
 * then group 1; a multi-line ATTDEF or ATTRIB keeps its text in an embedded
 * MTEXT after `101 Embedded Object`. Until 0.6.7 the reader put group 1 FIRST
 * and kept only the FIRST chunk, and joined an attribute's group 1 across the
 * marker.
 *
 * ⛔ And every text is CARET-DECODED (`dxfEncoding.ts`'s `dxfCaretDecode`):
 * `^I` is the tab a DWG holds, `^J` a line feed, `^ ` a caret, `^^` ASCII 30.
 *
 * ## The oracles
 *
 * 1. **ezdxf 1.4.4** (`tools/ezdxfLongTextFixture.py`) wrote the fixture with
 *    its own `split_mtext_string` and read it back; Draft's words are ezdxf's
 *    `plain_text()`.
 * 2. **The reference application's DWG/DXF twins** (private): a DWG stores the
 *    whole string in one, so every MTEXT reads the same through both doors.
 */

const FIXTURES = new URL("../../fixtures/", import.meta.url);
const TEXT = readFileSync(new URL("ezdxf-longtext.dxf", FIXTURES), "utf8") as string;
const ORACLE = JSON.parse(readFileSync(new URL("ezdxf-longtext.json", FIXTURES), "utf8") as string) as {
  mtexts: { text: string; plain: string; decoded: string }[];
  texts: { text: string; decoded: string }[];
  notes: string[];
  attributes: { type: string; tag: string; text: string; multiline: boolean; mtext?: string; plain?: string }[];
};

type Text = Entity & { content: string; tag?: string };
let n = 0;
const nextId = () => `x${++n}`;
const result = importDxf(TEXT, nextId);
const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

describe("⛔⛔ ezdxf's long and multi-line text, read whole", () => {
  it("⚠ the committed fixture reads in ezdxf exactly as the JSON says", () => {
    const r = spawnSync("python3", ["tools/ezdxfLongTextFixture.py", "--read", "fixtures/ezdxf-longtext.dxf"], { encoding: "utf8" });
    if (r.status !== 0) {
      expect(EZDXF_PRESENT, `ezdxf is installed and could not read the fixture: ${r.stderr}`).toBe(false);
      return;
    }
    const again = JSON.parse(r.stdout) as typeof ORACLE;
    expect(again.mtexts).toEqual(ORACLE.mtexts);
    expect(again.attributes).toEqual(ORACLE.attributes);
    expect(again.texts).toEqual(ORACLE.texts);
    expect(again.notes).toEqual(ORACLE.notes);
  });

  // ⚠ The fixture writes its MTEXTs first and its one TEXT last.
  const texts = result.entities.filter((e) => e.type === "text").map((e) => (e as Text).content);

  it("⛔ each MTEXT is ezdxf's words, every chunk in order — 959 characters, and 250 + 1", () => {
    expect(texts.slice(0, ORACLE.mtexts.length)).toEqual(ORACLE.mtexts.map((m) => m.plain));
    expect(texts[0]!.length).toBe(959);
  });

  it("⛔ caret pairs are decoded as ezdxf decodes them — a tab, a line feed, a caret, ASCII 30 — in MTEXT and TEXT", () => {
    const carets = ORACLE.mtexts.findIndex((m) => m.text.includes("^J"));
    expect(texts[carets]).toBe("1.\tALL STEEL\nSECOND caret^sign ctrl\x1e end");
    expect(texts[carets]).toBe(ORACLE.mtexts[carets]!.decoded);
    // ⚠ Sixty pairs across two chunks, every one decoded.
    const tabs = ORACLE.mtexts.findIndex((m) => m.text.startsWith("TAB^I"));
    expect(texts[tabs]).toBe(ORACLE.mtexts[tabs]!.decoded);
    expect(texts[tabs]!.match(/\t/g)).toHaveLength(60);
    expect(texts.slice(ORACLE.mtexts.length)).toEqual(ORACLE.texts.map((t) => t.decoded));
  });

  it("⛔ and in a MULTILEADER's note", () => {
    const notes = result.entities
      .filter((e) => e.type === "dimension" && (e as Entity & { textOverride?: string }).textOverride)
      .map((e) => (e as Entity & { textOverride: string }).textOverride);
    expect(notes).toEqual(ORACLE.notes);
    expect(notes[0]).toBe("NOTE\tONE caret^X");
  });

  it("⛔ a multi-line ATTDEF is its embedded MTEXT's words; a single-line one its group 1", () => {
    const defs = result.blocks.find((b) => b.id === "TAG")!.entities as Text[];
    const want = ORACLE.attributes.filter((a) => a.type === "ATTDEF");
    expect(defs.map((d) => [d.tag, d.content])).toEqual(want.map((a) => [a.tag, a.multiline ? a.plain : a.text]));
  });

  it("⛔ and so is a multi-line ATTRIB's value", () => {
    const ref = result.entities.find((e) => e.type === "blockref") as Entity & { attributes: Record<string, string> };
    const want = ORACLE.attributes.filter((a) => a.type === "ATTRIB").map((a) => (a.multiline ? a.plain : a.text));
    expect(Object.values(ref.attributes).sort()).toEqual(want.sort());
  });
});

describe("⛔⛔ the reference application's twins — every MTEXT the same through both doors", () => {
  // ⚠ The third: whether the drawing holds a text past one chunk (the job's general notes).
  const PAIRS: [string, string, boolean][] = [
    ["basement.dwg", "basement_v1.dxf", false],
    [realName(`${JOB}.dwg`), realName(`${JOB}.dxf`), true],
    ["Amalagtive_template.dwt", "Amalagtive_template.dxf", false],
  ];
  // ⚠ Hashed: a private drawing's words do not belong in a test's output.
  const digest = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 12) as string;
  for (const [dwgName, dxfName, long] of PAIRS) {
    itPrivate(`${dwgName.length}-character pair`, [corpusPath(dwgName), corpusPath(dxfName)], () => {
      const a = importDwg(new Uint8Array(readFileSync(corpusPath(dwgName))), nextId)!;
      const b = importDxf(readFileSync(corpusPath(dxfName), "latin1") as string, nextId);
      const words = (r: typeof a | typeof b) =>
        [...r.entities, ...r.blocks.flatMap((x) => x.entities), ...r.layouts.flatMap((x) => x.entities)]
          .filter((e) => e.type === "text" && !(e as Text).tag)
          .map((e) => (e as Text).content);
      const dwg = words(a);
      const dxf = words(b);
      expect(dwg.length).toBeGreaterThan(100);
      // ⚠ Not vacuous: the job's drawing has a text past one chunk.
      expect(dwg.some((t) => t.length > 250)).toBe(long);
      // ⚠ Not vacuous: the drawing has a tab, which its DXF writes as `^I`.
      expect(dwg.some((t) => t.includes("\t"))).toBe(true);
      expect(dxf.map(digest).sort()).toEqual(dwg.map(digest).sort());
    });
  }
});

describe("⛔ Draft's DXF writer ENCODES what the reader decodes — a caret and a tab survive the round trip", () => {
  const drawing = createDrawing();
  const single = "2^ 3\tA^B^^";
  // ⚠ Long enough for several chunks, with a caret pair at every possible chunk edge.
  const long = Array.from({ length: 130 }, (_, i) => `W${i}^\t`).join(" ");
  drawing.add(makeText("t1", { x: 0, y: 0 }, single, 1, "0"));
  // ⚠ Top-aligned and wrapped, so it goes out as MTEXT (a baseline text cannot).
  drawing.add(makeText("t2", { x: 0, y: 5 }, long, 1, "0", { wrapWidth: 40, vAlign: "top" }));
  const f = makeDimensionFields("aligned", { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 1 });
  drawing.add({ id: "d", layerId: "0", ...DEFAULT_APPEARANCE, ...f, textOverride: "<> ^ TYP", measurement: measureDimension(f) } as Entity);
  const text = exportDxf(drawing, "R2000").text;

  it("⛔ Draft reads back exactly what it wrote", () => {
    const back = importDxf(text, nextId);
    const texts = back.entities.filter((e) => e.type === "text").map((e) => (e as Text).content);
    expect(texts).toEqual([single, long]);
    const dim = back.entities.find((e) => e.type === "dimension") as Entity & { textOverride?: string };
    expect(dim.textOverride).toBe("<> ^ TYP");
    // ⚠ And the file holds no raw control character.
    expect(/[\x00-\x09\x0b\x0c\x0e-\x1f]/.test(text)).toBe(false);
  });

  it("⚠ no MTEXT chunk ends on a lone caret — ezdxf's own rule", () => {
    const lines = text.split(/\r?\n/);
    const chunks = lines.filter((_, i) => i > 0 && lines[i - 1]!.trim() === "3" && lines[i]!.includes("^I"));
    expect(chunks.length).toBeGreaterThan(1);
    // ⚠ Walked pair by pair, every chunk ends ON a boundary: its last `^` is never a pair's first half.
    const endsOnPair = (c: string) => {
      let k = 0;
      while (k < c.length) k += c[k] === "^" ? 2 : 1;
      return k === c.length;
    };
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(250);
      expect(endsOnPair(c), c.slice(-6)).toBe(true);
    }
    // ⚠ Not vacuous: at least one chunk was shortened to keep a pair whole.
    expect(chunks.some((c) => c.length === 249)).toBe(true);
  });

  it("⛔ ezdxf decodes Draft's file to the same words", () => {
    if (!EZDXF_PRESENT) return;
    const path = `${tmpdir()}/draft-carets-${Date.now()}.dxf`;
    writeFileSync(path, text);
    try {
      const r = spawnSync("python3", ["tools/ezdxfLongTextFixture.py", "--read", path], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const ez = JSON.parse(r.stdout) as typeof ORACLE;
      expect(ez.texts.map((t) => t.decoded)).toEqual([single]);
      expect(ez.mtexts.map((m) => m.decoded)).toEqual([long]);
    } finally {
      unlinkSync(path);
    }
  });
});
