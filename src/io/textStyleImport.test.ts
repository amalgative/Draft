import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { importDxf } from "./dxfImport";
import { importDwg } from "./dwgImport";
import { exportDwg } from "./dwgExport";
import { exportDxf } from "../engine/export/dxf";
import { collectTextStyles, textStyleFromAcad, type AcadTextStyleRecord } from "./textStyleImport";
import { readDwgObjectHead, readDwgStringStream, readDwgTextStyle } from "./convert/dwg";
import { DwgBits } from "./convert/dwgBits";
import { DwgBitWriter } from "./convert/dwgBitWriter";
import { dwgBitRun, writeDwgBitRun, writeDwgStringStream } from "./convert/dwgStringStream";
import { openDwgObjects } from "./__fixtures__/dwgObjects";
import { mergeDwg, mergeDxf } from "../commands/file/mergeImport";
import { Drawing, createDrawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import { DEFAULT_TEXT_STYLE_ID, defaultTextStyles, type TextStyle } from "../engine/scene/textStyle";
import { primaryFamily } from "../engine/export/fontFamily";
import { makeText, type Entity } from "../engine/scene/entity";
import type { CommandDef } from "../commands/types";
import { JOB, corpusPath, itPrivate, privatePath, realName } from "../testing/privateFixtures";

/**
 * ⛔⛔ **TEXT STYLES IMPORT** (0.6.7) — a DXF's STYLE table and a DWG's
 * §20.4.56 STYLE objects become Draft's text styles through ONE mapping
 * (`textStyleImport.ts`); every TEXT, MTEXT and ATTDEF names its style, and a
 * dimension style's `DIMTXSTY` does too, so it is no longer a loss.
 *
 * ## The oracles
 *
 * 1. **ezdxf 1.4.4** (`tools/ezdxfTextStyleFixture.py`) wrote the fixture and
 *    read it back; Draft is held to ezdxf's reading, field by field.
 * 2. **The reference application's DWG/DXF twins** (private): every style,
 *    and every text's style, comes in the same through both doors.
 * 3. **One library saved by the reference application as R2000, R2004 and
 *    R2018** (and privately R2007): every STYLE lands on §20.1's boundary and
 *    agrees with the R2018 save, field for field.
 * 4. **§20.4.56 by hand** at R2000, R2004 and R2007.
 * 5. **Draft's own writers read back** — by Draft, and the DXF by ezdxf.
 */

const FIXTURES = new URL("../../fixtures/", import.meta.url);
const TEXT = readFileSync(new URL("ezdxf-textstyles.dxf", FIXTURES), "utf8") as string;
interface EzStyle {
  name: string;
  flags: number;
  font: string;
  bigfont: string;
  family: string;
  bold: boolean;
  italic: boolean;
  height: number;
  width: number;
  oblique: number;
  generation: number;
}
const ORACLE = JSON.parse(readFileSync(new URL("ezdxf-textstyles.json", FIXTURES), "utf8") as string) as {
  styles: EzStyle[];
  texts: { type: string; style: string }[];
  dimstyles: Record<string, string>;
};

let n = 0;
const nextId = () => `t${++n}`;
const result = importDxf(TEXT, nextId);
const styleOf = (name: string): TextStyle => {
  const s = result.textStyles.find((x) => x.name === name);
  if (!s) throw new Error(`no style ${name}`);
  return s;
};

const SANS = defaultTextStyles()[0]!.font;
const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

describe("⛔⛔ ezdxf's text styles, read by Draft against ezdxf's own reading", () => {
  it("⚠ the committed fixture reads in ezdxf exactly as the JSON says", () => {
    const r = spawnSync("python3", ["tools/ezdxfTextStyleFixture.py", "--read", "fixtures/ezdxf-textstyles.dxf"], { encoding: "utf8" });
    if (r.status !== 0) {
      expect(EZDXF_PRESENT, `ezdxf is installed and could not read the fixture: ${r.stderr}`).toBe(false);
      return;
    }
    const again = JSON.parse(r.stdout) as typeof ORACLE;
    expect(again.styles).toEqual(ORACLE.styles);
    expect(again.texts).toEqual(ORACLE.texts);
    expect(again.dimstyles).toEqual(ORACLE.dimstyles);
  });

  it("⛔ every style ezdxf reads is a Draft style, with ezdxf's height, width, oblique, bold and italic", () => {
    expect(result.textStyles.map((s) => s.name)).toEqual(ORACLE.styles.map((s) => s.name));
    for (const ez of ORACLE.styles) {
      const s = styleOf(ez.name);
      expect(s.id, ez.name).toBe(ez.name);
      expect([s.height, s.widthFactor, s.obliqueAngle, s.bold, s.italic], ez.name).toEqual([ez.height, ez.width, ez.oblique, ez.bold, ez.italic]);
    }
  });

  it("⛔ the face: ezdxf's TrueType family, a TrueType FILE's family, and each shape font's nearest face", () => {
    // ⚠ The family is the xdata's, NOT group 3's file name.
    expect(primaryFamily(styleOf("Heavy Notes").font)).toBe(ORACLE.styles.find((s) => s.name === "Heavy Notes")!.family);
    expect(styleOf("Plain TTF").font).toBe("Times New Roman, Times, serif");
    expect(styleOf("Condensed").font).toBe(SANS);
    expect(styleOf("Serif").font).toBe("Times New Roman, Times, serif");
    expect(styleOf("Mono").font).toBe("Courier New, Courier, monospace");
    expect(styleOf("Standard").font).toBe(SANS);
  });

  it("⛔ every shape font is a substitution, counted per font with the styles that use it", () => {
    expect(Object.fromEntries([...result.fontSubstitutions].map(([k, v]) => [k, [primaryFamily(v.face), v.styles]]))).toEqual({
      "txt.shx": ["Helvetica Neue", 2],
      "romans.shx": ["Helvetica Neue", 3],
      "romanc.shx": ["Times New Roman", 1],
      "monotxt.shx": ["Courier New", 1],
    });
  });

  it("⛔ what Draft cannot hold is counted, once per style that sets it — and only that", () => {
    const set = (ez: EzStyle) => [ez.flags & 4 ? "VERTICAL" : "", ez.generation & 2 ? "BACKWARDS" : "", ez.generation & 4 ? "UPSIDE-DOWN" : "", ez.bigfont ? "BIGFONT" : ""].filter(Boolean);
    const want = new Map<string, number>();
    for (const ez of ORACLE.styles) for (const k of set(ez)) want.set(k, (want.get(k) ?? 0) + 1);
    expect(Object.fromEntries(result.textStyleLosses)).toEqual(Object.fromEntries(want));
    expect(want.size).toBe(4);
  });

  it("⛔ each TEXT, MTEXT and ATTDEF names the style ezdxf says it does", () => {
    const texts = [...result.entities, ...result.blocks.flatMap((b) => b.entities)].filter((e) => e.type === "text");
    expect(texts.map((e) => (e as Entity & { styleId: string }).styleId)).toEqual(ORACLE.texts.map((t) => t.style));
  });

  it("⛔ DIMTXSTY names the imported style, and is no longer a loss", () => {
    for (const [name, txsty] of Object.entries(ORACLE.dimstyles)) {
      expect(result.dimStyles.find((d) => d.name === name)?.textStyleId, name).toBe(txsty);
    }
    expect(result.dimStyleLosses.has("DIMTXSTY")).toBe(false);
  });
});

describe("⛔ the mapping, one record at a time", () => {
  const rec = (over: Partial<AcadTextStyleRecord>): AcadTextStyleRecord => ({
    name: "S", fontFile: "", bigFont: "", family: "", familyFlags: 0, height: 0, widthFactor: 1, obliqueDegrees: 0, vertical: false, generation: 0, ...over,
  });

  it("a family Draft ships a stack for comes back as that stack — Draft's own Standard reads back as shipped", () => {
    expect(textStyleFromAcad(rec({ family: "Helvetica Neue" })).style.font).toBe(SANS);
    expect(textStyleFromAcad(rec({ family: "Swis721 LtEx BT" })).style.font).toBe("Swis721 LtEx BT, sans-serif");
  });

  it("⚠ a bare shape-font name is a substitution under its `.shx` name; a TrueType file is not one", () => {
    expect(textStyleFromAcad(rec({ fontFile: "txt" })).substituted).toBe("txt.shx");
    expect(textStyleFromAcad(rec({ fontFile: "swissel.ttf" })).substituted).toBeNull();
    expect(textStyleFromAcad(rec({ fontFile: "" })).substituted).toBeNull();
  });

  it("a nameless record is not a style", () => {
    expect(collectTextStyles([rec({ name: "" })]).styles.size).toBe(0);
  });
});

describe("⛔⛔ into the drawing — and what a style the drawing already has does", () => {
  function merge(drawing: Drawing) {
    const said: string[] = [];
    let k = 0;
    const ctx = {
      drawing,
      history: new History(),
      nextId: () => `m${k++}`,
      echo: (text: string) => said.push(text),
    } as unknown as Parameters<CommandDef["run"]>[0];
    expect(mergeDxf(ctx, TEXT, "DXF")).toBe(true);
    return said;
  }
  const textsOf = (d: Drawing) =>
    [...d.modelSpace().all(), ...d.blocks().flatMap((b) => b.entities)].filter((e) => e.type === "text") as (Entity & { styleId: string })[];

  it("⛔⛔ a fresh drawing takes the file's styles — its untouched `Standard` included — and its texts use them", () => {
    const drawing = createDrawing();
    const said = merge(drawing);
    expect(drawing.textStyles().map((s) => s.name)).toEqual(ORACLE.styles.map((s) => s.name));
    expect(drawing.textStyle("Heavy Notes").bold).toBe(true);
    // ⚠ The file's `Standard` replaced Draft's untouched one, keeping its id.
    expect(drawing.textStyle(DEFAULT_TEXT_STYLE_ID).widthFactor).toBe(0.9);
    expect(textsOf(drawing).map((e) => e.styleId)).toEqual(ORACLE.texts.map((t) => t.style));
    expect(drawing.dimStyle("Notes Dim").textStyleId).toBe("Condensed");
    // The three sentences: the settings lost, the fonts substituted (per font, with its face and count).
    const lost = said.find((s) => s.includes("text style settings"));
    expect(lost, said.join("\n")).toContain("vertical text (1)");
    expect(lost).toContain("a big font for Asian characters (1)");
    const subs = said.find((s) => s.includes("shape fonts"));
    expect(subs, said.join("\n")).toContain("romans.shx as Helvetica Neue (3)");
    expect(subs).toContain("monotxt.shx as Courier New (1)");
    expect(said.some((s) => /text styles? from the file ha(s|ve) the names?/.test(s))).toBe(false);
  });

  it("⛔ a style the drawing already HAS by that name wins — its texts use it, and the drafter is told", () => {
    const drawing = createDrawing();
    const [standard] = defaultTextStyles();
    drawing.setTextStyles([...drawing.textStyles(), { ...standard!, id: "mine", name: "CONDENSED", widthFactor: 0.5 }]);
    const said = merge(drawing);
    expect(drawing.textStyles().filter((s) => s.name.toLowerCase() === "condensed").map((s) => [s.id, s.widthFactor])).toEqual([["mine", 0.5]]);
    expect(textsOf(drawing).filter((e) => e.styleId === "mine")).toHaveLength(1);
    // ⚠ The dimension style that named it names the drawing's.
    expect(drawing.dimStyle("Notes Dim").textStyleId).toBe("mine");
    expect(said.find((s) => s.includes("text style from the file has the name"))).toContain("Condensed");
  });

  it("⚠ an id the drawing uses for another NAME is not overwritten — the file's style takes another, and its texts follow", () => {
    const drawing = createDrawing();
    const [standard] = defaultTextStyles();
    drawing.setTextStyles([...drawing.textStyles(), { ...standard!, id: "Mono", name: "Something else" }]);
    merge(drawing);
    expect(drawing.textStyle("Mono").name).toBe("Something else");
    const mono = drawing.textStyles().find((s) => s.name === "Mono")!;
    expect(mono.id).toBe("Mono (2)");
    expect(textsOf(drawing).filter((e) => e.styleId === "Mono (2)")).toHaveLength(1);
  });

  it("⚠ `Standard` in USE by the drawing's own text is the drafter's, and is kept", () => {
    const drawing = createDrawing();
    drawing.add(makeText("own", { x: 0, y: 0 }, "MINE", 1, "0"));
    merge(drawing);
    expect(drawing.textStyle(DEFAULT_TEXT_STYLE_ID)).toEqual(defaultTextStyles()[0]);
  });
});

/* ------------------------------------------------------------------ *
 * The DWG side
 * ------------------------------------------------------------------ */

const LIBRARY = (v: string) => `fixtures/dwg/library-final-model-${v}.dwg`;

/** Every STYLE in one file, read at its version — with whether it ends where §20.1 says its data ends. */
function stylesIn(path: string) {
  const o = openDwgObjects(path);
  return [...o.objects.values()]
    .filter((x) => x.type === 0x35)
    .map((x) => {
      const read = readDwgTextStyle(x.bytes, o.fmt, o.r2013)!;
      // ⚠ §20.1's boundary: the data ends where the handles (before R2007) or the strings (R2007) begin.
      const head = readDwgObjectHead(new DwgBits(x.bytes), o.fmt)!;
      const boundary = o.fmt.r2010
        ? null
        : o.fmt.r2007
          ? read.dataEnd === readDwgStringStream(x.bytes, o.fmt)!.position
          : read.dataEnd === head.handlesAt;
      return { read, boundary };
    });
}

describe("⛔⛔ §20.4.56 at every version — one library saved as R2000, R2004 and R2018", () => {
  const reference = new Map(stylesIn(LIBRARY("AC1032")).map((s) => [s.read.style.name, s.read.style]));
  const strip = (s: ReturnType<typeof readDwgTextStyle> & object) => ({ ...s.style, eed: s.style.eed.length });

  it("R2018: every record reads, and exactly one is a SHAPE file — the nameless `ltypeshp.shx`", () => {
    const all = stylesIn(LIBRARY("AC1032"));
    expect(all.every((s) => s.read !== null)).toBe(true);
    // ⚠⚠ The bit order: read in §20.4.56's printed order this record was a VERTICAL text style.
    expect(all.filter((s) => s.read.style.shapeFile).map((s) => [s.read.style.name, s.read.style.fontName])).toEqual([["", "ltypeshp.shx"]]);
    expect(all.some((s) => s.read.style.vertical)).toBe(false);
  });

  for (const version of ["AC1015", "AC1018"]) {
    it(`${version}: every STYLE lands on §20.1's boundary and agrees with R2018, field for field`, () => {
      const styles = stylesIn(LIBRARY(version));
      expect(styles.length).toBe(reference.size);
      for (const { read, boundary } of styles) {
        expect(boundary, `${version} ${read.style.name}`).toBe(true);
        const theirs = reference.get(read.style.name)!;
        expect(theirs, read.style.name).toBeDefined();
        expect(strip(read), `${version} ${read.style.name}`).toEqual({ ...theirs, eed: theirs.eed.length });
      }
    });
  }

  itPrivate(
    "AC1021: the private R2007 drawing's styles agree with the R2018 save of the same library",
    [privatePath("library/library-sketch-AC1021.dwg")],
    () => {
      const styles = stylesIn(privatePath("library/library-sketch-AC1021.dwg"));
      expect(styles.length).toBeGreaterThan(0);
      let compared = 0;
      for (const { read, boundary } of styles) {
        expect(boundary, read.style.name).toBe(true);
        const theirs = reference.get(read.style.name);
        if (!theirs) continue;
        compared++;
        // ⚠ The R2007 save spells the TrueType file in lower case; everything else agrees.
        expect({ ...strip(read), fontName: read.style.fontName.toLowerCase() }, read.style.name).toEqual({
          ...theirs,
          eed: theirs.eed.length,
          fontName: theirs.fontName.toLowerCase(),
        });
      }
      expect(compared).toBe(styles.length);
    },
  );

  it("⚠ and an R2000 drawing's styles come into Draft as the R2018 save's do", () => {
    const old = importDwg(new Uint8Array(readFileSync(LIBRARY("AC1015"))), nextId)!;
    const now = importDwg(new Uint8Array(readFileSync(LIBRARY("AC1032"))), nextId)!;
    expect(old.textStyles.length).toBeGreaterThan(3);
    expect(old.textStyles).toEqual(now.textStyles);
    expect([...old.fontSubstitutions]).toEqual([...now.fontSubstitutions]);
    // The library's TrueType styles name their family in EED, which both versions carry.
    expect(primaryFamily(now.textStyles.find((s) => s.name === "Standard")!.font)).toBe("Arial");
  });
});

/** §20.4.56 by hand: every field in the specification's order (the two flag bits as measured), at R2000, R2004 or R2007. */
function handStyle(version: "AC1015" | "AC1018" | "AC1021") {
  const r2004 = version !== "AC1015";
  const r2007 = version === "AC1021";
  const d = new DwgBitWriter();
  d.handle(0, 0x4f);
  // Chapter 28's EED: `ACAD`'s family and its flags (34 + bold).
  const family = [..."Courier New"].map((c) => c.charCodeAt(0));
  const item = r2007
    ? [0, family.length, 0, ...family.flatMap((c) => [c, 0])]
    : [0, family.length, 0x1e, 0, ...family];
  const flags = 34 + 0x2000000;
  const eed = [...item, 71, flags & 0xff, (flags >> 8) & 0xff, (flags >> 16) & 0xff, (flags >>> 24) & 0xff];
  d.bs(eed.length);
  d.handle(5, 0x12);
  for (const b of eed) d.rc(b);
  d.bs(0); // EED ends
  d.bl(0); // reactors
  if (r2004) d.b(1); // XDic missing
  if (!r2007) d.t("HAND");
  if (!r2007) d.b(0); // 64-flag
  d.bs(0); // xrefindex+1
  if (!r2007) d.b(0); // Xdep
  d.b(0); // shape file — FIRST, as measured
  d.b(1); // vertical
  d.bd(2.5); // fixed height
  d.bd(0.8); // width factor
  d.bd(Math.PI / 12); // oblique, radians
  d.rc(2); // generation: backwards
  d.bd(2.5); // last height
  if (!r2007) {
    d.t("cour.ttf");
    d.t("big.shx");
  }
  const h = new DwgBitWriter();
  h.handle(4, 0x03); // control
  if (!r2004) h.handle(3, 0); // XDictionary
  h.handle(5, 0); // xref block
  const tail = new DwgBitWriter();
  writeDwgBitRun(tail, dwgBitRun(d));
  if (r2007) writeDwgStringStream(tail, ["HAND", "cour.ttf", "big.shx"]);
  const body = new DwgBitWriter();
  body.bs(0x35);
  body.rl(body.position + 32 + tail.position);
  writeDwgBitRun(body, dwgBitRun(tail));
  writeDwgBitRun(body, dwgBitRun(h));
  while (body.position & 7) body.b(0);
  const out = new DwgBitWriter();
  out.ms(body.position / 8);
  writeDwgBitRun(out, dwgBitRun(body));
  return out.bytes();
}

describe("⛔ §20.4.56 by hand, at R2000, R2004 and R2007", () => {
  for (const version of ["AC1015", "AC1018", "AC1021"] as const) {
    it(`${version}: every field read from its place`, () => {
      const fmt = { r2004: version !== "AC1015", r2007: version === "AC1021", r2010: false };
      const read = readDwgTextStyle(handStyle(version), fmt, false)!;
      expect({ ...read.style, eed: read.style.eed.length }).toEqual({
        name: "HAND",
        shapeFile: false,
        vertical: true,
        fixedHeight: 2.5,
        widthFactor: 0.8,
        obliqueAngle: Math.PI / 12,
        generation: 2,
        fontName: "cour.ttf",
        bigFontName: "big.shx",
        eed: 1,
      });
    });
  }
});

describe("⛔⛔ the reference application's DWG and DXF twins — every style, and every text's style, the same through both doors", () => {
  const PAIRS: [string, string][] = [
    ["basement.dwg", "basement_v1.dxf"],
    [realName(`${JOB}.dwg`), realName(`${JOB}.dxf`)],
    ["Amalagtive_template.dwt", "Amalagtive_template.dxf"],
  ];
  for (const [dwgName, dxfName] of PAIRS) {
    itPrivate(`${dwgName.length}-character pair`, [corpusPath(dwgName), corpusPath(dxfName)], () => {
      const a = importDwg(new Uint8Array(readFileSync(corpusPath(dwgName))), nextId)!;
      const b = importDxf(readFileSync(corpusPath(dxfName), "latin1") as string, nextId);
      expect(a.textStyles.length, dwgName).toBeGreaterThan(3);
      expect(a.textStyles, dwgName).toEqual(b.textStyles);
      expect([...a.textStyleLosses]).toEqual([...b.textStyleLosses]);
      expect([...a.fontSubstitutions]).toEqual([...b.fontSubstitutions]);
      /**
       * ⚠ Text by text — matched by layer and height, not by its words, place
       * or rotation (a long DXF MTEXT's words, an aligned TEXT's place and some
       * MTEXTs' rotation come in differently through the two doors — separate
       * defects, reported — and a
       * private drawing's words do not belong in a test's output) — as a
       * multiset, because the two doors order a drawing differently.
       */
      const texts = (r: typeof a | typeof b) =>
        [...r.entities, ...r.blocks.flatMap((x) => x.entities), ...r.layouts.flatMap((x) => x.entities)]
          .filter((e) => e.type === "text")
          .map((e) => {
            const t = e as Entity & { styleId: string; height: number };
            return `${t.styleId} @ ${t.layerId} h${t.height.toFixed(6)}`;
          })
          .sort();
      const ta = texts(a);
      expect(ta.length, dwgName).toBeGreaterThan(100);
      expect(ta).toEqual(texts(b));
      // ⚠ Not vacuous: the texts name more than the default.
      expect(new Set(ta.map((s) => s.split(" @ ")[0])).size).toBeGreaterThan(2);
      expect(a.dimStyles.map((s) => [s.name, s.textStyleId])).toEqual(b.dimStyles.map((s) => [s.name, s.textStyleId]));
      expect(a.dimStyles.some((s) => s.textStyleId !== DEFAULT_TEXT_STYLE_ID)).toBe(true);
    });
  }
});

describe("⛔ Draft's own writers read back — by Draft, and the DXF by ezdxf", () => {
  const drawing = createDrawing();
  const [standard] = defaultTextStyles();
  const notes: TextStyle = { ...standard!, id: "notes", name: "Notes", font: "Courier New, Courier, monospace", height: 2.5, widthFactor: 0.8, obliqueAngle: 10, bold: true, italic: true };
  drawing.setTextStyles([...drawing.textStyles(), notes]);
  drawing.add(makeText("a", { x: 0, y: 0 }, "PLAIN", 1, "0"));
  drawing.add(makeText("b", { x: 0, y: 5 }, "NOTE", 2.5, "0", { styleId: "notes" }));
  const HELD = ["name", "font", "height", "widthFactor", "obliqueAngle", "bold", "italic"] as const;
  const held = (s: TextStyle) => Object.fromEntries(HELD.map((k) => [k, s[k]]));

  it("DWG (AC1032): both styles, every held field, and each text's style", () => {
    const back = importDwg(exportDwg(drawing, { now: new Date(Date.UTC(2026, 9, 20)) }).bytes!, nextId)!;
    expect(back.textStyles.map(held)).toEqual(drawing.textStyles().map(held));
    expect(back.entities.filter((e) => e.type === "text").map((e) => (e as Entity & { styleId: string }).styleId)).toEqual(["Standard", "Notes"]);
    expect(back.fontSubstitutions.size).toBe(0);
  });

  it("⛔ and a DWG's styles land in the drawing through `mergeDwg` as a DXF's do", () => {
    const into = createDrawing();
    let k = 0;
    const ctx = { drawing: into, history: new History(), nextId: () => `w${k++}`, echo: () => {} } as unknown as Parameters<CommandDef["run"]>[0];
    const read = importDwg(exportDwg(drawing, { now: new Date(Date.UTC(2026, 9, 20)) }).bytes!, nextId)!;
    expect(mergeDwg(ctx, read, "DWG")).toBe(true);
    expect(held(into.textStyles().find((s) => s.name === "Notes")!)).toEqual(held(notes));
    const placed = [...into.modelSpace().all()].filter((e) => e.type === "text") as (Entity & { styleId: string; content: string })[];
    expect(into.textStyle(placed.find((e) => e.content === "NOTE")!.styleId).name).toBe("Notes");
  });

  it("DXF (R2000): both styles, every held field, and each text's style", () => {
    const back = importDxf(exportDxf(drawing, "R2000").text, nextId);
    expect(back.textStyles.map(held)).toEqual(drawing.textStyles().map(held));
    expect(back.entities.filter((e) => e.type === "text").map((e) => (e as Entity & { styleId: string }).styleId)).toEqual(["Standard", "Notes"]);
  });

  it("DXF: ezdxf reads the same styles", () => {
    if (!EZDXF_PRESENT) return;
    const path = `${tmpdir()}/draft-textstyles-${Date.now()}.dxf`;
    writeFileSync(path, exportDxf(drawing, "R2000").text);
    try {
      const r = spawnSync("python3", ["tools/ezdxfTextStyleFixture.py", "--read", path], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const ez = JSON.parse(r.stdout) as typeof ORACLE;
      const note = ez.styles.find((s) => s.name === "Notes")!;
      expect([note.family, note.bold, note.italic, note.height, note.width, note.oblique]).toEqual(["Courier New", true, true, 2.5, 0.8, 10]);
      expect(ez.texts.map((t) => t.style)).toEqual(["Standard", "Notes"]);
    } finally {
      unlinkSync(path);
    }
  });
});
