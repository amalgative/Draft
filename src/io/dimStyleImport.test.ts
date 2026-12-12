import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { importDxf } from "./dxfImport";
import { importDwg, dwgDimStyleOverrides, dwgDimStyleVars } from "./dwgImport";
import { exportDwg } from "./dwgExport";
import { exportDxf } from "../engine/export/dxf";
import {
  ACAD_DIMSTYLE_DEFAULTS,
  ACAD_DIMSTYLE_GROUPS,
  acadDimVarKind,
  dimOverridesFromAcad,
  dimStyleFromAcad,
  type AcadDimVars,
} from "./dimStyleImport";
import {
  dwgEedItems,
  readDwgDimension,
  readDwgDimStyle,
  readDwgDimStyleBefore2010,
  readDwgEntryName,
  readDwgStringStream,
} from "./convert/dwg";
import { DwgBitWriter } from "./convert/dwgBitWriter";
import { dwgBitRun, writeDwgBitRun, writeDwgStringStream } from "./convert/dwgStringStream";
import { openDwgObjects } from "./__fixtures__/dwgObjects";
import { aciToHex } from "../engine/color/aciPalette";
import { mergeDxf } from "../commands/file/mergeImport";
import { Drawing, createDrawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import { makeDimensionFields, type DimensionEntityFields } from "../engine/scene/dimension";
import { measureDimension } from "../engine/dimension/geometry";
import { DEFAULT_DIM_STYLE_ID, defaultDimStyles, type DimStyle } from "../engine/scene/dimStyle";
import { DEFAULT_APPEARANCE, type Entity } from "../engine/scene/entity";
import type { CommandDef } from "../commands/types";
import { JOB, corpusPath, itPrivate, privatePath, realName } from "../testing/privateFixtures";

/**
 * ⛔⛔ **A FILE'S DIMENSION STYLES, INTO DRAFT** (0.6.7) — the DIMSTYLE table
 * (DXF) and §20.4.68's records (DWG), each dimension's style and its own
 * `DSTYLE` overrides, through `dimStyleImport.ts`, the one mapping both
 * readers share. Until then every imported dimension took Draft's default
 * style, from either door.
 *
 * ## ⚠⚠ THE ORACLES, AND WHAT EACH ONE CAN SEE
 *
 * 1. **ezdxf 1.4.4** (`tools/ezdxfDimStyleFixture.py`) wrote the DXF and read
 *    it back: every style's variables, its arrowhead blocks by name, and each
 *    dimension's style and override variables. Draft's reader is held to what
 *    EZDXF reads — handles, omitted defaults and xdata included — never to
 *    what Draft wrote.
 * 2. **The reference application's own DWG/DXF twins** (private, skipped
 *    without them): every style read from the DWG equals the one read from the
 *    DXF, every dimension's style and overrides agree, and each dimension's raw
 *    `DSTYLE` variables agree BY HANDLE between its EED and its twin's xdata.
 * 3. **The same drawing saved as R2000, R2004 and R2007** against its R2018
 *    save (`fixtures/dwg/`, and the private R2007 drawing): §20.4.68 read at
 *    each version lands on §20.1's boundary and agrees value for value.
 * 4. **The ODA field lists, by hand**: a DIMSTYLE object written from
 *    §20.4.68's list in this file, at R2000, R2004 and R2007; and EED items in
 *    both string forms.
 * 5. **Draft's DWG writer read back** — the inverse of the mapping, which
 *    cannot see a field both get wrong the same way; oracles 1–4 can.
 */

const FIXTURES = new URL("../../fixtures/", import.meta.url);
const TEXT = readFileSync(new URL("ezdxf-dimstyles.dxf", FIXTURES), "utf8") as string;
type EzStyle = { name: string; vars: Record<string, number | string>; arrows: Record<string, string> };
const ORACLE = JSON.parse(readFileSync(new URL("ezdxf-dimstyles.json", FIXTURES), "utf8") as string) as {
  styles: EzStyle[];
  dimensions: { style: string; override: Record<string, number | string> }[];
};

let serial = 0;
const nextId = () => `s${++serial}`;
type Dim = DimensionEntityFields & Entity;
const result = importDxf(TEXT, nextId);
const dims = result.entities.filter((e) => e.type === "dimension") as Dim[];
const styleOf = (name: string) => result.dimStyles.find((s) => s.name === name)!;
const ez = (name: string) => ORACLE.styles.find((s) => s.name === name)!;

/** ACI as Draft's colour: 0 (ByBlock) and 256 (ByLayer) are "follow the dimension". */
const colour = (aci: number) => (aci === 0 || aci === 256 ? null : aciToHex(aci));
const ARROWS: Record<string, DimStyle["arrow"]> = { "": "closed-filled", _ARCHTICK: "tick", _OPEN: "open", _DOT: "dot", _NONE: "none" };

/**
 * **The mapping table, restated from the variables ezdxf READ** — the held
 * fields only. ⚠ A second statement of `dimStyleFromAcad`'s table: what it
 * checks is that Draft READ the values ezdxf did, through the table.
 */
function expected(e: EzStyle): Partial<DimStyle> {
  const v = e.vars as Record<string, number> & { dimpost: string };
  const s = v.dimscale > 0 ? v.dimscale : 1;
  const block = v.dimsah === 1 ? e.arrows.dimblk1 : e.arrows.dimblk;
  const post = v.dimpost;
  const at = post.indexOf("<>");
  return {
    arrow: v.dimtsz > 0 ? "tick" : ARROWS[block.toUpperCase()]!,
    arrowSize: (v.dimtsz > 0 ? v.dimtsz : v.dimasz) * s,
    extensionOvershoot: v.dimexe * s,
    extensionOffset: v.dimexo * s,
    baselineSpacing: v.dimdli * s,
    centerMarkSize: Math.abs(v.dimcen) * s,
    textHeight: v.dimtxt * s,
    textGap: Math.abs(v.dimgap) * s,
    textPlacement: v.dimtad === 0 ? "centered" : "above",
    textHorizontal: v.dimjust === 1 ? "at-first" : v.dimjust === 2 ? "at-second" : "centered",
    linearTextHorizontal: v.dimtih === 1,
    angularTextHorizontal: v.dimtih === 1,
    lineColor: colour(v.dimclrd),
    textColor: colour(v.dimclrt),
    lineweight: v.dimlwd >= 0 ? v.dimlwd / 100 : null,
    decimalPlaces: v.dimdec,
    prefix: at >= 0 ? post.slice(0, at) : "",
    suffix: at >= 0 ? post.slice(at + 2) : post,
    fit: v.dimatfit === 1 ? "arrows-outside" : v.dimatfit === 2 ? "text-outside" : "both-outside",
  };
}

const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

describe("⛔⛔ ezdxf's DIMSTYLE table and DSTYLE overrides, read by Draft against ezdxf's own reading", () => {
  it("⚠ the committed fixture reads in ezdxf exactly as the JSON says", () => {
    const r = spawnSync("python3", ["tools/ezdxfDimStyleFixture.py", "--read", "fixtures/ezdxf-dimstyles.dxf"], { encoding: "utf8" });
    if (r.status !== 0) {
      expect(EZDXF_PRESENT, `ezdxf is installed and could not read the fixture: ${r.stderr}`).toBe(false);
      return;
    }
    const again = JSON.parse(r.stdout) as typeof ORACLE;
    expect(again.styles).toEqual(ORACLE.styles);
    expect(again.dimensions).toEqual(ORACLE.dimensions);
  });

  it("⛔⛔ every style ezdxf reads is a Draft style, its held fields EXACTLY what ezdxf's variables say", () => {
    const parents = ORACLE.styles.filter((s) => !s.name.includes("$"));
    expect(result.dimStyles.map((s) => s.name)).toEqual(parents.map((s) => s.name));
    for (const e of parents) {
      const mine = styleOf(e.name);
      expect(mine.id, e.name).toBe(e.name);
      const want = expected(e);
      for (const [k, v] of Object.entries(want)) {
        if (typeof v === "number") expect(mine[k as keyof DimStyle], `${e.name} ${k}`).toBeCloseTo(v, 12);
        else expect(mine[k as keyof DimStyle], `${e.name} ${k}`).toEqual(v);
      }
    }
  });

  it("⛔ each dimension names the style ezdxf says it uses, with ezdxf's overrides as Draft's", () => {
    expect(dims.map((d) => d.styleId)).toEqual(ORACLE.dimensions.map((d) => d.style));
    for (const [i, d] of ORACLE.dimensions.entries()) {
      const style = ez(d.style);
      const scale = (style.vars.dimscale as number) > 0 ? (style.vars.dimscale as number) : 1;
      const want: Record<string, unknown> = {};
      if (d.override.dimtxt !== undefined) want.textHeight = (d.override.dimtxt as number) * scale;
      if (d.override.dimclrt !== undefined) want.textColor = colour(d.override.dimclrt as number);
      if (d.override.dimtad !== undefined) want.textPlacement = d.override.dimtad === 0 ? "centered" : "above";
      if (d.override.dimdec !== undefined) want.decimalPlaces = d.override.dimdec;
      expect(dims[i]!.overrides ?? {}, `dimension ${i}`).toEqual(want);
    }
    // ⚠ And the overrides ezdxf wrote are the ones the fixture means to test.
    expect(ORACLE.dimensions.map((d) => Object.keys(d.override).sort())).toEqual([[], ["dimclrt", "dimtol", "dimtxt"], ["dimdec", "dimtad"], [], []]);
  });

  it("⛔ a child style `Ticks$2` is Ticks's ANGULAR sub-style", () => {
    expect(ez("Ticks$2").vars.dimtad).toBe(0);
    expect(ez("Ticks").vars.dimtad).toBe(1);
    expect(styleOf("Ticks").subStyles).toEqual({ angular: { textPlacement: "centered" } });
  });

  it("⛔⛔ what a Draft style cannot hold is COUNTED per variable — the styles and the overrides together", () => {
    const lost = result.dimStyleLosses;
    // `Lossy` sets each of these, and `Ticks`'s override sets DIMTOL a second time.
    for (const k of ["DIMTOL", "DIMALT", "DIMSE1", "DIMGAP", "DIMCEN", "DIMTAD", "DIMJUST", "DIMSCALE", "DIMTOH", "DIMCLRE", "DIMLFAC", "DIMTOFL", "DIMSAH"]) {
      expect(lost.has(k), k).toBe(true);
    }
    expect(lost.get("DIMTOL")).toBe(2);
    // ⚠ And the control: the reference application's defaults with a fit and a
    // dimension line Draft draws lose nothing at all.
    expect([...dimStyleFromAcad("x", "x", { DIMATFIT: 1, DIMTOFL: 1 }).lost]).toEqual([]);
    // ⚠ Its own Standard is NOT that: best fit (3) and no forced line (0).
    expect([...dimStyleFromAcad("x", "x", {}).lost].sort()).toEqual(["DIMATFIT", "DIMTOFL"]);
  });
});

describe("⛔ the mapping, variable by variable", () => {
  const read = (vars: AcadDimVars) => dimStyleFromAcad("x", "x", vars);

  it("DIMSCALE multiplies every size; 0 (scale to the layout) is lost and read as 1", () => {
    const s = read({ DIMSCALE: 4, DIMASZ: 0.25, DIMTXT: 0.5, DIMGAP: 0.125, DIMEXO: 0.25, DIMEXE: 0.5, DIMDLI: 1, DIMCEN: 0.125 }).style;
    expect([s.arrowSize, s.textHeight, s.textGap, s.extensionOffset, s.extensionOvershoot, s.baselineSpacing, s.centerMarkSize]).toEqual([1, 2, 0.5, 1, 2, 4, 0.5]);
    const zero = read({ DIMSCALE: 0, DIMTXT: 0.5 });
    expect([zero.style.textHeight, zero.lost.has("DIMSCALE")]).toEqual([0.5, true]);
  });

  it("a tick size replaces the arrows; DIMBLK names the arrow; two different ends are lost", () => {
    expect([read({ DIMTSZ: 0.25 }).style.arrow, read({ DIMTSZ: 0.25 }).style.arrowSize]).toEqual(["tick", 0.25]);
    for (const [name, arrow, exact] of [["", "closed-filled", true], ["_ArchTick", "tick", true], ["_OPEN", "open", true], ["_DOT", "dot", true], ["_NONE", "none", true], ["_OBLIQUE", "tick", false], ["MY_ARROW", "closed-filled", false]] as const) {
      const r = read({ DIMBLK: name, DIMLDRBLK: name });
      expect([r.style.arrow, !r.lost.has("DIMBLK")], name).toEqual([arrow, exact]);
    }
    expect(read({ DIMSAH: 1, DIMBLK1: "_DOT", DIMBLK2: "_DOT", DIMLDRBLK: "_DOT" }).lost.has("DIMSAH")).toBe(false);
    expect(read({ DIMSAH: 1, DIMBLK1: "_DOT", DIMBLK2: "_OPEN", DIMLDRBLK: "_DOT" }).lost.has("DIMSAH")).toBe(true);
  });

  it("DIMPOST splits at `<>`; a post without one is a suffix", () => {
    expect([read({ DIMPOST: "R<> TYP" }).style.prefix, read({ DIMPOST: "R<> TYP" }).style.suffix]).toEqual(["R", " TYP"]);
    expect([read({ DIMPOST: '"' }).style.prefix, read({ DIMPOST: '"' }).style.suffix]).toEqual(["", '"']);
  });

  it("⚠ an UNHELD variable is lost only where it can change the picture", () => {
    // Alternate-unit settings without DIMALT draw nothing.
    expect(read({ DIMALTF: 2 }).lost.has("DIMALTF")).toBe(false);
    expect(read({ DIMALT: 1, DIMALTF: 2 }).lost.has("DIMALTF")).toBe(true);
    // Draft always draws the line between the extension lines.
    expect(read({ DIMTOFL: 1 }).lost.has("DIMTOFL")).toBe(false);
    expect(read({ DIMTOFL: 0 }).lost.has("DIMTOFL")).toBe(true);
    // A linetype of ByBlock is no linetype at all.
    expect(read({ DIMLTYPE: "ByBlock" }).lost.has("DIMLTYPE")).toBe(false);
    expect(read({ DIMLTYPE: "HIDDEN" }).lost.has("DIMLTYPE")).toBe(true);
  });

  it("an override equal to its style is no override; one Draft cannot hold is the dimension's loss", () => {
    const base = { DIMTXT: 0.25, DIMSCALE: 2 };
    expect(dimOverridesFromAcad(base, { DIMTXT: 0.25 }).overrides).toEqual({});
    expect(dimOverridesFromAcad(base, { DIMTXT: 0.5 }).overrides).toEqual({ textHeight: 1 });
    const tol = dimOverridesFromAcad(base, { DIMTOL: 1 });
    expect([tol.overrides, [...tol.lost]]).toEqual([{}, ["DIMTOL"]]);
    // ⚠ A variable the STYLE already lost is not lost again by its dimension.
    expect([...dimOverridesFromAcad({ ...base, DIMTOL: 1 }, { DIMTOL: 1 }).lost]).toEqual([]);
  });

  it("⚠ the defaults are the reference application's Standard, so an empty record is that", () => {
    expect(ACAD_DIMSTYLE_DEFAULTS.DIMASZ).toBe(0.18);
    expect(read({}).style.arrowSize).toBe(0.18);
  });
});

describe("⛔⛔ into the drawing — and what a style the drawing already has does", () => {
  function merge(drawing: Drawing) {
    const said: string[] = [];
    let n = 0;
    const ctx = {
      drawing,
      history: new History(),
      nextId: () => `m${n++}`,
      echo: (text: string) => said.push(text),
    } as unknown as Parameters<CommandDef["run"]>[0];
    expect(mergeDxf(ctx, TEXT, "DXF")).toBe(true);
    return said;
  }
  const dimsOf = (d: Drawing) => [...d.modelSpace().all()].filter((e) => e.type === "dimension") as Dim[];

  it("⛔⛔ a fresh drawing takes the file's styles — its untouched `Standard` included — and its dimensions use them", () => {
    const drawing = createDrawing();
    const said = merge(drawing);
    expect(drawing.dimStyles().map((s) => s.name)).toEqual(["Standard", "Ticks", "Open", "Lossy"]);
    expect(drawing.dimStyle("Standard").arrowSize).toBe(styleOf("Standard").arrowSize);
    expect(drawing.dimStyle("Standard").arrowSize).not.toBe(defaultDimStyles()[0]!.arrowSize);
    expect(dimsOf(drawing).map((d) => d.styleId)).toEqual(["Ticks", "Ticks", "Open", "Lossy", "Standard"]);
    // The one sentence, naming each variable with its count.
    const line = said.find((s) => s.includes("dimension style settings"));
    expect(line, said.join("\n")).toContain("DIMTOL (2)");
    expect(said.some((s) => /names? of ones? this drawing already has/.test(s))).toBe(false);
  });

  it("⛔ a style the drawing already HAS by that name wins — its dimensions use it, and the drafter is told", () => {
    const drawing = createDrawing();
    const [standard] = defaultDimStyles();
    drawing.setDimStyles([...drawing.dimStyles(), { ...standard!, id: "mine", name: "TICKS", textHeight: 9 }]);
    const said = merge(drawing);
    expect(drawing.dimStyles().filter((s) => s.name.toLowerCase() === "ticks").map((s) => [s.id, s.textHeight])).toEqual([["mine", 9]]);
    expect(dimsOf(drawing).filter((d) => d.styleId === "mine")).toHaveLength(2);
    expect(said.find((s) => s.includes("this drawing already has"))).toContain("Ticks");
  });

  it("⚠ `Standard` in USE by the drawing's own dimension is the drafter's, and is kept", () => {
    const drawing = createDrawing();
    const f = makeDimensionFields("aligned", { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 1 });
    drawing.add({ id: "own", layerId: "0", ...f, measurement: measureDimension(f) } as Entity);
    merge(drawing);
    expect(drawing.dimStyle(DEFAULT_DIM_STYLE_ID)).toEqual(defaultDimStyles()[0]);
  });
});

describe("⛔ Draft's DWG writer read back — the mapping's inverse", () => {
  it("every held field of two styles survives AC1032 and back, and each dimension keeps its style", () => {
    const drawing = createDrawing();
    const [standard] = defaultDimStyles();
    drawing.setDimStyles([
      ...drawing.dimStyles(),
      { ...standard!, id: "arch", name: "Arch", arrowSize: 0.125, textHeight: 0.125, textGap: 0.0625, extensionOffset: 0.0625, extensionOvershoot: 0.125, baselineSpacing: 0.375, centerMarkSize: 0.0625, textPlacement: "centered", textHorizontal: "at-second", linearTextHorizontal: true, angularTextHorizontal: true, lineColor: "#ff0000", textColor: "#0000ff", lineweight: 0.35, decimalPlaces: 3, prefix: "R", suffix: " TYP", fit: "text-outside" },
    ]);
    const f = makeDimensionFields("aligned", { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 1 }, { styleId: "arch" });
    drawing.add({ id: "d1", layerId: "0", ...f, measurement: measureDimension(f) } as Entity);
    const back = importDwg(exportDwg(drawing, { now: new Date(Date.UTC(2026, 9, 20)) }).bytes!, nextId)!;
    const arch = back.dimStyles.find((s) => s.name === "Arch")!;
    const want = drawing.dimStyle("arch");
    for (const k of ["arrowSize", "textHeight", "textGap", "extensionOffset", "extensionOvershoot", "baselineSpacing", "centerMarkSize", "textPlacement", "textHorizontal", "linearTextHorizontal", "angularTextHorizontal", "lineColor", "textColor", "lineweight", "decimalPlaces", "prefix", "suffix", "fit", "arrow"] as const) {
      expect(arch[k], k).toEqual(want[k]);
    }
    expect((back.entities.filter((e) => e.type === "dimension") as Dim[]).map((d) => d.styleId)).toEqual(["Arch"]);
  });
});

describe("⛔⛔ Draft's DXF writer writes the drawing's styles, and its own reader takes them back", () => {
  /**
   * ⚠⚠ **Until 0.6.7 the DXF writer wrote ONE EMPTY `Standard`** and every
   * dimension named it. Harmless while no reader imported styles; once they
   * did, that empty record read as the reference application's `Standard` —
   * 0.18 text — and a Draft DXF opened in Draft came back with every
   * dimension's text a fourteenth of its size. This is the guard on that.
   */
  const drawing = createDrawing();
  const [standard] = defaultDimStyles();
  drawing.setDimStyles([
    ...drawing.dimStyles(),
    { ...standard!, id: "tk", name: "Ticks", arrow: "tick", arrowSize: 0.125, textHeight: 3, textGap: 1, textPlacement: "centered", textHorizontal: "at-first", lineColor: "#ff0000", decimalPlaces: 2, prefix: "", suffix: " mm", fit: "arrows-outside", linearTextHorizontal: true, angularTextHorizontal: true },
  ]);
  for (const [id, styleId] of [["a", DEFAULT_DIM_STYLE_ID], ["b", "tk"]] as const) {
    const f = makeDimensionFields("aligned", { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 1 }, { styleId });
    drawing.add({ id, layerId: "0", ...DEFAULT_APPEARANCE, ...f, measurement: measureDimension(f) } as Entity);
  }
  const HELD = ["arrow", "arrowSize", "textHeight", "textGap", "extensionOffset", "extensionOvershoot", "baselineSpacing", "centerMarkSize", "textPlacement", "textHorizontal", "linearTextHorizontal", "angularTextHorizontal", "lineColor", "textColor", "lineweight", "prefix", "suffix", "fit", "leaderLanding"] as const;

  // ⚠ R2000 only: R12 has no DIMENSION record, so Draft writes its dimensions there as their picture.
  for (const version of ["R2000"] as const) {
    it(`${version}: both styles come back with every held field, and each dimension names its own`, () => {
      const back = importDxf(exportDxf(drawing, version).text, nextId);
      expect(back.dimStyles.map((s) => s.name)).toEqual(["Standard", "Ticks"]);
      for (const [name, id] of [["Standard", DEFAULT_DIM_STYLE_ID], ["Ticks", "tk"]] as const) {
        const mine = back.dimStyles.find((s) => s.name === name)!;
        for (const k of HELD) expect(mine[k], `${version} ${name} ${k}`).toEqual(drawing.dimStyle(id)[k]);
      }
      // ⚠ An explicit precision survives, and since 0.6.7 so does "follow the drawing" —
      // it came back FIXED at Draft's default units' 4 until then (`DIMDEC_FOLLOWS_DRAWING`).
      expect(back.dimStyles.map((s) => s.decimalPlaces)).toEqual([null, 2]);
      expect((back.entities.filter((e) => e.type === "dimension") as Dim[]).map((d) => d.styleId)).toEqual(["Standard", "Ticks"]);
    });
  }

  it("⚠ and ezdxf reads the records Draft wrote as the styles Draft holds", () => {
    const path = `${tmpdir()}/amdr-dimstyles-${Date.now()}-${Math.random().toString(36).slice(2)}.dxf`;
    writeFileSync(path, exportDxf(drawing, "R2000").text);
    try {
      const r = spawnSync("python3", ["tools/ezdxfDimStyleFixture.py", "--read", path], { encoding: "utf8" });
      if (r.status !== 0) {
        expect(EZDXF_PRESENT, `ezdxf is installed and could not read Draft's DXF: ${r.stderr}`).toBe(false);
        return;
      }
      const read = JSON.parse(r.stdout) as typeof ORACLE;
      expect(read.styles.map((s) => s.name)).toEqual(["Standard", "Ticks"]);
      expect(read.dimensions.map((d) => d.style)).toEqual(["Standard", "Ticks"]);
      for (const [name, id] of [["Standard", DEFAULT_DIM_STYLE_ID], ["Ticks", "tk"]] as const) {
        const want = expected(read.styles.find((s) => s.name === name)!);
        for (const k of ["arrow", "arrowSize", "textHeight", "textGap", "textPlacement", "textHorizontal", "linearTextHorizontal", "lineColor", "suffix", "fit"] as const) {
          expect(drawing.dimStyle(id)[k], `${name} ${k}`).toEqual(want[k]);
        }
      }
    } finally {
      unlinkSync(path);
    }
  });
});

/* ------------------------------------------------------------------ *
 * The DWG side, by version
 * ------------------------------------------------------------------ */

const LIBRARY = (v: string) => `fixtures/dwg/library-final-model-${v}.dwg`;

/** Every DIMSTYLE in one file, read at its version, with its references resolved to names. */
function stylesIn(path: string) {
  const o = openDwgObjects(path);
  const name = (h: number) => {
    const x = o.objects.get(h);
    return x ? (readDwgEntryName(x.bytes, o.fmt, o.r2013) ?? "") : "";
  };
  return [...o.objects.values()]
    .filter((x) => x.type === 0x45)
    .map((x) => {
      const read = o.fmt.r2010 ? readDwgDimStyle(x.bytes, o.fmt, o.r2013)! : readDwgDimStyleBefore2010(x.bytes, o.fmt)!;
      const boundary = o.fmt.r2010
        ? (read as { dataEnd: number; stringStart: number }).dataEnd === (read as { stringStart: number }).stringStart
        : o.fmt.r2007
          ? read.dataEnd === readDwgStringStream(x.bytes, o.fmt)!.position
          : read.dataEnd === (read as { handlesAt: number }).handlesAt;
      return { name: read.dimStyle.name, boundary, vars: dwgDimStyleVars(read.dimStyle, name) };
    });
}

describe("⛔⛔ §20.4.68 before R2010 — the same drawing saved as R2000 and R2004, against its R2018 save", () => {
  const reference = new Map(stylesIn(LIBRARY("AC1032")).map((s) => [s.name, s.vars]));

  for (const version of ["AC1015", "AC1018"]) {
    it(`${version}: every DIMSTYLE lands on §20.1's boundary and agrees with R2018, variable for variable`, () => {
      const styles = stylesIn(LIBRARY(version));
      expect(styles.length).toBe(reference.size);
      for (const s of styles) {
        expect(s.boundary, `${version} ${s.name}`).toBe(true);
        const theirs = reference.get(s.name)!;
        expect(theirs, s.name).toBeDefined();
        for (const [k, v] of Object.entries(s.vars)) expect(v, `${version} ${s.name} ${k}`).toEqual(theirs[k]);
      }
    });
  }

  itPrivate(
    "AC1021: the private R2007 drawing's styles land on the boundary and agree with the R2018 save of the same library",
    [privatePath("library/library-sketch-AC1021.dwg")],
    () => {
      const styles = stylesIn(privatePath("library/library-sketch-AC1021.dwg"));
      expect(styles.length).toBeGreaterThan(0);
      for (const s of styles) {
        expect(s.boundary, s.name).toBe(true);
        const theirs = reference.get(s.name);
        if (!theirs) continue;
        for (const [k, v] of Object.entries(s.vars)) expect(v, `AC1021 ${s.name} ${k}`).toEqual(theirs[k]);
      }
    },
  );

  /**
   * ⛔ A style's number format and angle precision are held against the
   * DRAWING's `LUNITS`/`AUNITS`/`AUPREC`. Until fix/092 the R2000 and R2004
   * headers were not read, so their styles were held against the format's
   * defaults (decimal, 0) and reported `DIMLUNIT`, `DIMZIN`, `DIMFRAC`,
   * `DIMAUNIT` and `DIMADEC` lost where the R2018 save's were not — pinned
   * here as known short, and now read (`readDwgHeaderLeadingBefore2007`).
   */
  for (const version of ["AC1015", "AC1018"] as const) {
    it(`⛔ and an ${version} drawing's styles come into Draft as the R2018 save's do — losses included`, () => {
      const old = importDwg(new Uint8Array(readFileSync(LIBRARY(version))), nextId)!;
      const now = importDwg(new Uint8Array(readFileSync(LIBRARY("AC1032"))), nextId)!;
      expect(old.dimStylesUnread).toBe(0);
      expect(old.dimStyles).toEqual(now.dimStyles);
      expect([...old.dimStyleLosses]).toEqual([...now.dimStyleLosses]);
    });
  }
});

/** §20.4.68 by hand: every field in the specification's order, at R2000, R2004 or R2007. */
function handDimStyle(version: "AC1015" | "AC1018" | "AC1021") {
  const r2004 = version !== "AC1015";
  const r2007 = version === "AC1021";
  {
    // ⚠ The bit primitives are `DwgBitWriter`'s; the FIELD LIST is §20.4.68's, here.
    const d = new DwgBitWriter();
    d.handle(0, 0x4f);
    d.bs(0); // EED
    d.bl(0); // reactors
    if (r2004) d.b(1); // XDic missing
    if (!r2007) d.t("HAND");
    if (!r2007) d.b(0); // 64-flag
    d.bs(0); // xrefindex+1
    if (!r2007) d.b(0); // Xdep
    if (!r2007) {
      d.t("<> mm");
      d.t("");
    }
    // §20.4.68's R2000+ list, R2007 fields in their places.
    const bd = (x: number) => d.bd(x);
    bd(2); // DIMSCALE
    bd(0.25); // DIMASZ
    bd(0.0625); // DIMEXO
    bd(0.5); // DIMDLI
    bd(0.125); // DIMEXE
    bd(0); // DIMRND
    bd(0); // DIMDLE
    bd(0); // DIMTP
    bd(0); // DIMTM
    if (r2007) {
      bd(1); // DIMFXL
      bd(Math.PI / 4); // DIMJOGANG
      d.bs(0); // DIMTFILL
      d.bs(0), d.bl(0xc1000000), d.rc(0); // DIMTFILLCLR
    }
    for (const b of [0, 0, 1, 1, 0, 0]) d.b(b); // DIMTOL DIMLIM DIMTIH DIMTOH DIMSE1 DIMSE2
    d.bs(1); // DIMTAD
    d.bs(0); // DIMZIN
    d.bs(0); // DIMAZIN
    if (r2007) d.bs(0); // DIMARCSYM
    for (const x of [0.1875, 0.0625, 0, 25.4, 1, 0, 1, 0.0625, 0]) bd(x); // DIMTXT … DIMALTRND
    d.b(0); // DIMALT
    d.bs(2); // DIMALTD
    d.b(1); // DIMTOFL
    d.b(0); // DIMSAH
    d.b(0); // DIMTIX
    d.b(0); // DIMSOXD
    const colour = (aci: number) => (r2004 ? (d.bs(0), d.bl((0xc3000000 | aci) >>> 0), d.rc(0)) : d.bs(aci));
    colour(1); // DIMCLRD
    colour(1); // DIMCLRE
    colour(5); // DIMCLRT
    for (const x of [0, 3, 4, 2, 2, 0, 0, 2, 46, 0, 2]) d.bs(x); // DIMADEC … DIMJUST
    d.b(0); // DIMSD1
    d.b(0); // DIMSD2
    for (const x of [1, 0, 0, 0]) d.bs(x); // DIMTOLJ DIMTZIN DIMALTZ DIMALTTZ
    d.b(0); // DIMUPT
    d.bs(1); // DIMFIT
    if (r2007) d.b(0); // DIMFXLON
    d.bs(35); // DIMLWD
    d.bs(35); // DIMLWE
    d.b(0); // Unknown
    const h = new DwgBitWriter();
    h.handle(4, 0x0a); // control
    if (!r2004) h.handle(3, 0); // XDictionary
    for (let k = 0; k < (r2007 ? 9 : 6); k++) h.handle(5, 0); // xref block, 340–344 (and 345–347)
    const tail = new DwgBitWriter();
    writeDwgBitRun(tail, dwgBitRun(d));
    if (r2007) writeDwgStringStream(tail, ["HAND", "<> mm", ""]);
    const body = new DwgBitWriter();
    body.bs(0x45);
    body.rl(body.position + 32 + tail.position);
    writeDwgBitRun(body, dwgBitRun(tail));
    writeDwgBitRun(body, dwgBitRun(h));
    while (body.position & 7) body.b(0);
    const out = new DwgBitWriter();
    out.ms(body.position / 8);
    writeDwgBitRun(out, dwgBitRun(body));
    return out.bytes();
  }
}

describe("⛔ §20.4.68 by hand, at R2000, R2004 and R2007", () => {
  for (const version of ["AC1015", "AC1018", "AC1021"] as const) {
    it(`${version}: every field read from its place`, () => {
      const fmt = { r2004: version !== "AC1015", r2007: version === "AC1021", r2010: false };
      const bytes = handDimStyle(version);
      const read = readDwgDimStyleBefore2010(bytes, fmt)!;
      expect(read.dimStyle.name).toBe("HAND");
      expect(read.dimStyle.post).toBe("<> mm");
      const style = dimStyleFromAcad("HAND", "HAND", dwgDimStyleVars(read.dimStyle, () => ""));
      expect(style.style).toMatchObject({
        arrowSize: 0.5,
        extensionOffset: 0.125,
        baselineSpacing: 1,
        extensionOvershoot: 0.25,
        textHeight: 0.375,
        centerMarkSize: 0.125,
        textGap: 0.125,
        textPlacement: "above",
        linearTextHorizontal: true,
        lineColor: aciToHex(1),
        textColor: aciToHex(5),
        decimalPlaces: 3,
        textHorizontal: "at-second",
        lineweight: 0.35,
        fit: "arrows-outside",
        suffix: " mm",
      });
      if (!fmt.r2007) expect(read.dataEnd).toBe(read.handlesAt);
      else expect(read.dataEnd).toBe(readDwgStringStream(bytes, fmt)!.position);
    });
  }
});

describe("⛔ chapter 28's EED items, both string forms — the `DSTYLE` a DWG dimension carries", () => {
  const bytes = (...xs: number[]) => new Uint8Array(xs);
  const le16 = (n: number) => [n & 0xff, n >> 8];
  const dstyle = (r2007: boolean) => {
    const s = [..."DSTYLE"].map((c) => c.charCodeAt(0));
    const str = r2007 ? [0, ...le16(6), ...s.flatMap((c) => [c, 0])] : [0, 6, ...le16(30), ...s];
    const f64 = new Uint8Array(new Float64Array([0.5]).buffer);
    return bytes(...str, 2, 0, 70, ...le16(140), 40, ...f64, 70, ...le16(178), 70, ...le16(5), 2, 1);
  };
  for (const r2007 of [false, true]) {
    it(`${r2007 ? "R2007+" : "R2000–R2004"}: DSTYLE, a brace, a code, a real, a short, a brace`, () => {
      expect(dwgEedItems(dstyle(r2007), r2007)).toEqual([
        { code: 1000, value: "DSTYLE" },
        { code: 1002, value: "{" },
        { code: 1070, value: 140 },
        { code: 1040, value: 0.5 },
        { code: 1070, value: 178 },
        { code: 1070, value: 5 },
        { code: 1002, value: "}" },
      ]);
      const common = { eed: [{ app: 0x12, data: dstyle(r2007) }] } as never;
      expect(dwgDimStyleOverrides(common, new Map([[0x12, "ACAD"]]), r2007, () => "")).toEqual({ DIMTXT: 0.5, DIMCLRT: aciToHex(5) });
      // ⚠ Another application's EED is not the dimension's style.
      expect(dwgDimStyleOverrides(common, new Map([[0x12, "OTHER"]]), r2007, () => "")).toEqual({});
    });
  }
});

/* ------------------------------------------------------------------ *
 * The reference application's own twins
 * ------------------------------------------------------------------ */

const TWINS = [
  ["basement.dwg", "basement_v1.dxf"],
  [realName(`${JOB}.dwg`), realName(`${JOB}.dxf`)],
  ["Amalagtive_template.dwt", "Amalagtive_template.dxf"],
] as const;

/** A DXF's `DSTYLE` variables per DIMENSION handle, read here from the pairs — not through `dxfImport`. */
function dxfOverridesByHandle(text: string): Map<number, Record<number, string>> {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const out = new Map<number, Record<number, string>>();
  for (let i = 0; i + 1 < lines.length; i += 2) {
    if (lines[i] !== "0" || lines[i + 1] !== "DIMENSION") continue;
    let handle = -1;
    let app = "";
    let inside = false;
    let code: number | null = null;
    const vars: Record<number, string> = {};
    for (let j = i + 2; j + 1 < lines.length && lines[j] !== "0"; j += 2) {
      const c = Number(lines[j]);
      const v = lines[j + 1]!;
      if (c === 5) handle = parseInt(v, 16);
      else if (c === 1001) app = v;
      else if (app === "ACAD" && c === 1000 && v === "DSTYLE") inside = true;
      else if (inside && c === 1002 && v === "}") inside = false;
      else if (inside && c === 1070 && code === null) code = Number(v);
      else if (inside && code !== null) {
        vars[code] = v;
        code = null;
      }
    }
    out.set(handle, vars);
  }
  return out;
}

itPrivate(
  "⛔⛔ the reference application's own twins: every style, every dimension's style and overrides, both doors alike",
  TWINS.flatMap(([dwg, dxf]) => [corpusPath(dwg), corpusPath(dxf)]),
  () => {
    let styles = 0;
    let overridden = 0;
    for (const [dwgName, dxfName] of TWINS) {
      const bytes = new Uint8Array(readFileSync(corpusPath(dwgName)));
      const text = readFileSync(corpusPath(dxfName), "latin1") as string;
      const a = importDwg(bytes, nextId)!;
      const b = importDxf(text, nextId);
      // Every style, both doors, field for field.
      expect(a.dimStyles, dwgName).toEqual(b.dimStyles);
      expect([...a.dimStyleLosses], dwgName).toEqual([...b.dimStyleLosses]);
      styles += a.dimStyles.length;
      // Every dimension, matched by what it measures.
      const r6 = (x: number) => x.toFixed(6);
      const key = (d: Dim) => `${d.dimType} ${r6(d.origin1.x)} ${r6(d.origin1.y)} ${r6(d.origin2.x)} ${r6(d.origin2.y)}`;
      const all = (r: { entities: Entity[]; blocks: { entities: Entity[] }[]; layouts: { entities: Entity[] }[] }) =>
        [...r.entities, ...r.blocks.flatMap((x) => x.entities), ...r.layouts.flatMap((x) => x.entities)].filter(
          (e) => e.type === "dimension" && (e as Dim).dimType !== "leader",
        ) as Dim[];
      const theirs = new Map<string, Dim[]>();
      for (const d of all(b)) theirs.set(key(d), [...(theirs.get(key(d)) ?? []), d]);
      for (const d of all(a)) {
        const twin = theirs.get(key(d))?.shift();
        expect(twin, `${dwgName} ${key(d)}`).toBeDefined();
        expect([d.styleId, d.overrides], `${dwgName} ${key(d)}`).toEqual([twin!.styleId, twin!.overrides]);
        if (d.overrides) overridden++;
      }
      // ⚠ And the raw DSTYLE variables, BY HANDLE: the DWG's EED against the twin's xdata.
      const o = openDwgObjects(corpusPath(dwgName));
      const apps = new Map<number, string>();
      for (const x of o.objects.values()) if (x.type === 0x43) apps.set(x.handle, readDwgEntryName(x.bytes, o.fmt, o.r2013) ?? "");
      const xdata = dxfOverridesByHandle(text);
      let compared = 0;
      for (const x of o.objects.values()) {
        if (x.type !== 0x15) continue;
        const common = readDwgDimension(x.bytes, o.fmt, o.r2013)!.common;
        const mine = dwgDimStyleOverrides(common, apps, o.fmt.r2007, () => "");
        const twin = xdata.get(x.handle) ?? {};
        // The twin's groups as the same variables; a reference compares by presence.
        const want: AcadDimVars = {};
        for (const [code, v] of Object.entries(twin)) {
          const name = ACAD_DIMSTYLE_GROUPS.get(Number(code));
          if (!name) continue;
          const kind = acadDimVarKind(name);
          want[name] = kind === "colour" ? colour(Number(v)) : kind === "name" ? (Number(code) >= 340 ? "" : v) : Number(v);
        }
        expect(mine, `${dwgName} #${x.handle.toString(16)}`).toEqual(want);
        if (Object.keys(twin).length) compared++;
      }
      expect(compared, dwgName).toBe([...xdata.values()].filter((v) => Object.keys(v).length).length);
    }
    expect(styles).toBeGreaterThan(0);
    expect(overridden).toBeGreaterThan(0);
  },
  120_000,
);
