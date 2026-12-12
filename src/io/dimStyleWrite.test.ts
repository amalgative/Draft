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
import { dimNumberFormatFor, dimOverrideVars } from "./dwgExportDimensions";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing } from "../engine/scene/drawing";
import { defaultDimStyles, type DimOverrides, type DimStyle } from "../engine/scene/dimStyle";
import { defaultTextStyles } from "../engine/scene/textStyle";
import { makeDimensionFields, type DimensionEntityFields } from "../engine/scene/dimension";
import { measureDimension } from "../engine/dimension/geometry";
import { DEFAULT_APPEARANCE, type Entity } from "../engine/scene/entity";
import { DEFAULT_UNITS } from "../engine/units/units";
import { corpusPath, itPrivate } from "../testing/privateFixtures";
import { mergeDxf } from "../commands/file/mergeImport";
import { History } from "../engine/commands/history";
import type { CommandDef } from "../commands/types";

/**
 * ⛔⛔ **DRAFT'S WRITERS STATE A DIMENSION'S OWN OVERRIDES, AND ITS ARROWHEADS**
 * (0.6.7).
 *
 * - The DXF writer writes each dimension's overrides as `ACAD` `DSTYLE` xdata
 *   (until 0.6.7 they were baked into its `*D` picture alone), its styles'
 *   arrowheads as the reference application's named BLOCKS (`_OPEN`, `_DOT`,
 *   `_NONE`, `_ARCHTICK` for a tick style's leaders) with their BLOCK_RECORDs
 *   and `DIMBLK`/`DIMLDRBLK` handles, and each style's text style (`DIMTXSTY`).
 * - The DWG writer writes the same overrides as `DSTYLE` EED, a tick style
 *   as `DIMTSZ`, and — since fix/092 — the same arrowhead BLOCKS with their
 *   `DIMBLK`/`DIMLDRBLK` and `DSTYLE` handles (`dwgArrowBlocks.test.ts` holds
 *   the blocks themselves to the reference application's).
 *
 * ## The oracles
 *
 * 1. **ezdxf 1.4.4** reads the DXF (`tools/ezdxfDimStyleRead.py`): its auditor
 *    finds nothing, each DIMSTYLE's arrowheads and text style and each
 *    dimension's `DSTYLE` are what Draft meant, and each arrowhead block is
 *    the one ezdxf itself draws, entity by entity.
 * 2. **Draft's own readers**, which the twins hold to the reference
 *    application's files (`dimStyleImport.test.ts`): every override comes back.
 */

type Dim = DimensionEntityFields & Entity;

function drawing() {
  const d = createDrawing();
  const [std] = defaultDimStyles();
  const [ts] = defaultTextStyles();
  d.setTextStyles([
    ...d.textStyles(),
    { ...ts!, id: "notes", name: "Notes", font: "Courier New, Courier, monospace" },
    // ⚠ Not `Standard`: a text style read back as nothing falls back to `Standard`, which would hide it.
    { ...ts!, id: "Labels", name: "Labels", font: "Times New Roman, Times, serif" },
  ]);
  d.setDimStyles([
    ...d.dimStyles(),
    { ...std!, id: "ticks", name: "Ticks", arrow: "tick", arrowSize: 0.5 },
    { ...std!, id: "dots", name: "Dots", arrow: "dot", textStyleId: "notes" },
    { ...std!, id: "open", name: "Open", arrow: "open", subStyles: { leader: { arrow: "none" } } },
    // ⚠ FIXED at the very number a following style resolves to at Draft's defaults.
    { ...std!, id: "fixed4", name: "Fixed4", decimalPlaces: 4 },
  ]);
  let k = 0;
  const add = (styleId: string, overrides?: DimOverrides) => {
    const f = makeDimensionFields("aligned", { x: 0, y: k * 10 }, { x: 5, y: k * 10 }, { x: 5, y: k * 10 + 1 }, { styleId });
    d.add({ id: `d${k++}`, layerId: "0", ...DEFAULT_APPEARANCE, ...f, ...(overrides ? { overrides } : {}), measurement: measureDimension(f) } as Entity);
  };
  add("Standard");
  add("ticks", { textHeight: 3, lineColor: "#ff0000" });
  add("dots", { arrow: "open", decimalPlaces: 2, textStyleId: "Labels" });
  add("open", { arrow: "closed-filled", prefix: "R", suffix: " TYP" });
  add("Standard", { arrow: "tick" });
  return d;
}

const DRAWING = drawing();
const OVERRIDES = [...DRAWING.modelSpace().ordered()].map((e) => (e as Dim).overrides ?? null);
let n = 0;
const nextId = () => `w${++n}`;
const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;
const dims = (entities: readonly Entity[]) => entities.filter((e) => e.type === "dimension") as Dim[];

describe("⛔⛔ the DXF writer (R2000)", () => {
  const text = exportDxf(DRAWING, "R2000").text;

  it("⛔ every dimension's own overrides come back through Draft's reader, exactly", () => {
    const back = importDxf(text, nextId);
    expect(dims(back.entities).map((d) => d.overrides ?? null)).toEqual(OVERRIDES);
  });

  it("⛔ every style's arrowheads and text style come back — and no leader sub-style the drawing never had", () => {
    const back = importDxf(text, nextId);
    const read = (name: string) => back.dimStyles.find((s) => s.name === name)!;
    expect([read("Ticks").arrow, read("Ticks").arrowSize, read("Ticks").subStyles]).toEqual(["tick", 0.5, undefined]);
    expect([read("Dots").arrow, read("Dots").textStyleId, read("Dots").subStyles]).toEqual(["dot", "Notes", undefined]);
    expect([read("Open").arrow, read("Open").subStyles]).toEqual(["open", { leader: { arrow: "none" } }]);
    for (const k of ["DIMBLK", "DIMLDRBLK", "DIMTXSTY"]) expect(back.dimStyleLosses.has(k), k).toBe(false);
  });

  it("⛔ ezdxf: the auditor finds nothing; the DIMSTYLEs name their blocks and text styles; each DSTYLE is what Draft meant", () => {
    if (!EZDXF_PRESENT) return;
    const path = `${tmpdir()}/draft-dimstyle-write-${Date.now()}.dxf`;
    writeFileSync(path, text);
    try {
      const r = spawnSync("python3", ["tools/ezdxfDimStyleRead.py", path], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const ez = JSON.parse(r.stdout) as {
        audit: number;
        dimstyles: Record<string, { dimblk: string; dimldrblk: string; dimtxsty: string; dimtsz: number; dimasz: number }>;
        dimensions: { style: string; override: Record<string, unknown> }[];
        blocks: Record<string, unknown[]>;
        reference: Record<string, unknown[]>;
      };
      expect(ez.audit).toBe(0);
      const pick = (s: (typeof ez.dimstyles)[string]) => [s.dimblk, s.dimldrblk, s.dimtxsty, s.dimtsz];
      expect(pick(ez.dimstyles.Standard!)).toEqual(["", "", "Standard", 0]);
      expect(pick(ez.dimstyles.Ticks!)).toEqual(["", "_ARCHTICK", "Standard", 0.5]);
      expect(pick(ez.dimstyles.Dots!)).toEqual(["_DOT", "_DOT", "Notes", 0]);
      expect(pick(ez.dimstyles.Open!)).toEqual(["_OPEN", "_NONE", "Standard", 0]);
      expect(ez.dimensions).toEqual([
        { style: "Standard", override: {} },
        // ⚠ Red is ACI 1, and DIMCLRD and DIMCLRE are both Draft's line colour.
        { style: "Ticks", override: { dimtxt: 3, dimclrd: 1, dimclre: 1 } },
        { style: "Dots", override: { dimblk: "OPEN", dimdec: 2, dimtdec: 2, dimtxsty: "Labels" } },
        { style: "Open", override: { dimblk: "", dimpost: "R<> TYP" } },
        { style: "Standard", override: { dimtsz: 1.5 } },
      ]);
      // ⛔ Each arrowhead block is the one ezdxf draws, entity by entity — `_ARCHTICK` also the reference application's.
      expect(Object.keys(ez.blocks).sort()).toEqual(["_ARCHTICK", "_DOT", "_NONE", "_OPEN"]);
      for (const name of Object.keys(ez.reference)) expect(ez.blocks[name], name).toEqual(ez.reference[name]);
    } finally {
      unlinkSync(path);
    }
  });

  it("⚠ a drawing with only closed filled arrowheads writes no arrowhead block", () => {
    const plain = createDrawing();
    expect(exportDxf(plain, "R2000").text).not.toMatch(/\n_(OPEN|DOT|NONE|ARCHTICK)\r?\n/);
  });
});

describe("⛔ a style that FOLLOWS the drawing's precision stays one through Draft's DXF (0.6.7)", () => {
  const text = exportDxf(DRAWING, "R2000").text;
  const back = importDxf(text, nextId);
  const read = (name: string) => back.dimStyles.find((s) => s.name === name)!;

  it("⛔ `Standard` (following) comes back following — and a style FIXED at the same number stays fixed", () => {
    expect(DRAWING.dimStyle("Standard").decimalPlaces).toBeNull();
    expect(read("Standard").decimalPlaces).toBeNull();
    expect(read("Fixed4").decimalPlaces).toBe(4);
  });

  it("⚠ every other reader sees the number: DIMDEC is written as it resolves, and the marker is Draft's registered xdata", () => {
    expect(text).toMatch(/\n1001\r?\nAMALGATIVE_DRAFT\r?\n1000\r?\nDIMDEC_FOLLOWS_DRAWING\r?\n/);
    // ⚠ Registered, or the reference application refuses the file (the APPID table's own rule).
    expect(text).toMatch(/\n0\r?\nAPPID\r?\n(?:[\s\S](?!\n0\r?\nAPPID\r?\n))*?\n2\r?\nAMALGATIVE_DRAFT\r?\n/);
  });

  it("⚠ a file nobody marked keeps every style's own number", () => {
    const plainStyle = exportDxf(createDrawing(), "R2000").text.replace(/\n1001\r?\nAMALGATIVE_DRAFT\r?\n1000\r?\nDIMDEC_FOLLOWS_DRAWING\r?\n/g, "\n");
    expect(importDxf(plainStyle, nextId).dimStyles.find((s) => s.name === "Standard")!.decimalPlaces).toBe(4);
  });
});

describe("⛔ the DXF writer writes a dimension style's numbers from the DRAFTER's units (0.6.7)", () => {
  const units = { ...DEFAULT_UNITS, lengthType: "decimal" as const, decimalPlaces: 3, angleDecimalPlaces: 1 };
  const text = exportDxf(DRAWING, "R2000", "unitless", units).text;

  it("⛔ a following style's DIMDEC is the drafter's 3, not the default's 4 — and still follows; a fixed one keeps its own", () => {
    const back = importDxf(text, nextId);
    const read = (name: string) => back.dimStyles.find((s) => s.name === name)!;
    expect([read("Standard").decimalPlaces, read("Fixed4").decimalPlaces]).toEqual([null, 4]);
    expect([...back.dimStyleLosses]).toEqual([]);
  });

  it("⛔ ezdxf reads DIMDEC 3 on every following style, 4 on the fixed one, and the drafter's angle precision", () => {
    if (!EZDXF_PRESENT) return;
    const path = `${tmpdir()}/draft-dimdec-${Date.now()}.dxf`;
    writeFileSync(path, text);
    try {
      const r = spawnSync("python3", ["tools/ezdxfDimStyleRead.py", path], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const ez = JSON.parse(r.stdout) as { dimstyles: Record<string, { dimdec: number }> };
      expect(Object.fromEntries(Object.entries(ez.dimstyles).map(([k, v]) => [k, v.dimdec]))).toEqual({
        Standard: 3,
        Ticks: 3,
        Dots: 3,
        Open: 3,
        Fixed4: 4,
      });
      expect(text).toMatch(/\n\$AUPREC\r?\n *70\r?\n *1\r?\n/);
    } finally {
      unlinkSync(path);
    }
  });
});

describe("⛔⛔ the DWG writer (AC1032)", () => {
  const out = exportDwg(DRAWING, { now: new Date(Date.UTC(2026, 9, 20)) });
  const back = importDwg(out.bytes!, nextId)!;

  /**
   * ⛔ Until fix/092 the open override came back without its arrow, the
   * return to closed filled in an `Open` dimension too, and both were counted
   * `dimensionOverrides`: this writer wrote no arrowhead BLOCK to name.
   */
  it("⛔ every dimension's own overrides come back through Draft's reader, exactly — its arrowheads as their BLOCKs", () => {
    expect(dims(back.entities).map((d) => d.overrides ?? null)).toEqual(OVERRIDES);
    expect(out.approximated.has("dimensionOverrides")).toBe(false);
  });

  it("⛔ a tick style is DIMTSZ — read back as ticks at its size", () => {
    const ticks = back.dimStyles.find((s) => s.name === "Ticks")!;
    expect([ticks.arrow, ticks.arrowSize]).toEqual(["tick", 0.5]);
  });

  /**
   * ⛔ Until fix/092 all three were counted `dimStyleArrow` and read back as
   * closed filled — the Ticks' leaders as a closed-filled sub-style it never had.
   */
  it("⛔ every style's arrowheads and its leaders' come back — and no leader sub-style the drawing never had", () => {
    const read = (name: string) => back.dimStyles.find((s) => s.name === name)!;
    expect([read("Ticks").arrow, read("Ticks").arrowSize, read("Ticks").subStyles]).toEqual(["tick", 0.5, undefined]);
    expect([read("Dots").arrow, read("Dots").textStyleId, read("Dots").subStyles]).toEqual(["dot", "Notes", undefined]);
    expect([read("Open").arrow, read("Open").subStyles]).toEqual(["open", { leader: { arrow: "none" } }]);
    for (const k of ["DIMBLK", "DIMLDRBLK", "DIMTXSTY"]) expect(back.dimStyleLosses.has(k), k).toBe(false);
    // ⚠ Only `Open`'s leader sub-style, which a DIMSTYLE cannot hold as a child — its arrowhead it can, `DIMLDRBLK`.
    expect(Object.fromEntries(out.approximated)).toEqual({ dimStyleSubStyles: 1 });
  });
});

describe("⛔⛔ a file Draft wrote reports NOTHING lost when Draft reads it back (0.6.7)", () => {
  /**
   * ⚠ Every Draft-written DXF reported `DIMADEC` and `DIMJOGANG` lost, and every
   * DWG `DIMADEC`: the loss rule compared them with the FORMAT's defaults —
   * angle precision 0, where Draft writes the drawing's (2 at its defaults),
   * and π/4 exactly, where a DXF holds `0.785398163`. Draft's angular
   * dimensions follow the drawing's precision, so a style that IS the
   * drawing's (`$AUPREC`) holds; Draft draws every jog at 45°.
   */
  it("⛔ DXF, R2000 and R12", () => {
    for (const version of ["R2000", "R12"] as const) {
      const back = importDxf(exportDxf(DRAWING, version).text, nextId);
      expect([...back.dimStyleLosses], version).toEqual([]);
    }
  });

  it("⛔ DWG — with the drafter's units, as SAVE passes them, at two angle precisions", () => {
    // ⚠ With `units` omitted the header keeps its template's constants (`DwgExportOptions.units`); SAVE never omits them.
    for (const angleDecimalPlaces of [DEFAULT_UNITS.angleDecimalPlaces, 5]) {
      const units = { ...DEFAULT_UNITS, angleDecimalPlaces };
      const back = importDwg(exportDwg(DRAWING, { now: new Date(Date.UTC(2026, 9, 20)), units }).bytes!, nextId)!;
      expect([...back.dimStyleLosses], `${angleDecimalPlaces}`).toEqual([]);
    }
  });

  itPrivate(
    "⚠ and the reference application's twins still report theirs — DIMADEC 2 under $AUPREC 4, through both doors",
    [corpusPath("basement.dwg"), corpusPath("basement_v1.dxf")],
    () => {
      const a = importDwg(new Uint8Array(readFileSync(corpusPath("basement.dwg"))), nextId)!;
      const b = importDxf(readFileSync(corpusPath("basement_v1.dxf"), "latin1") as string, nextId);
      expect(a.dimStyleLosses.get("DIMADEC")).toBeGreaterThan(0);
      expect(a.dimStyleLosses.get("DIMADEC")).toBe(b.dimStyleLosses.get("DIMADEC"));
      expect(a.dimStyleLosses.has("DIMJOGANG")).toBe(false);
    },
  );

  /**
   * ⛔ And in EVERY number format (0.6.7). A drive found Draft's own DXF, saved
   * in feet and inches, reporting `DIMLUNIT`, `DIMZIN` and `DIMFRAC` lost on
   * every style: Draft writes them from the drafter's units and its reader
   * compared them with the format's defaults. Held now against `$LUNITS` and
   * `$AUNITS` (`dimNumberFormatFor`), which the DXF writer now states.
   */
  for (const lengthType of ["architectural", "engineering", "fractional", "scientific", "decimal"] as const) {
    it(`⛔ ${lengthType}: Draft's DXF and DWG read back with nothing lost`, () => {
      // ⚠ Radians (AUNITS 3): an angle format that is not the default, so `$AUNITS` must be read to hold it.
      const units = { ...DEFAULT_UNITS, lengthType, angleType: "radians" as const };
      expect([...importDxf(exportDxf(DRAWING, "R2000", "inches", units).text, nextId).dimStyleLosses], "DXF").toEqual([]);
      const dwg = exportDwg(DRAWING, { now: new Date(Date.UTC(2026, 9, 20)), units }).bytes!;
      expect([...importDwg(dwg, nextId)!.dimStyleLosses], "DWG").toEqual([]);
    });
  }

  it("⛔ the drive: ezdxf's file imported, saved in feet and inches, imported again — the second import reports no dimension-style loss", () => {
    const fixture = readFileSync(new URL("../../fixtures/ezdxf-dimstyles.dxf", import.meta.url), "utf8") as string;
    const drawing = createDrawing();
    const said: string[] = [];
    const ctx = { drawing, history: new History(), nextId, echo: (t: string) => said.push(t) } as unknown as Parameters<CommandDef["run"]>[0];
    expect(mergeDxf(ctx, fixture, "DXF")).toBe(true);
    // ⚠ The file's own losses are real, and reported once.
    expect(said.some((s) => s.includes("dimension style settings"))).toBe(true);
    const saved = exportDxf(drawing, "R2000", "inches", { ...DEFAULT_UNITS, lengthType: "architectural", angleDecimalPlaces: 0 }).text;
    expect([...importDxf(saved, nextId).dimStyleLosses]).toEqual([]);
  });

  it("⚠ the number format, stated independently: feet-and-inches zeros, inline fractions, surveyor as degrees", () => {
    expect(dimNumberFormatFor(2, 0)).toEqual({ DIMLUNIT: 2, DIMZIN: 0, DIMFRAC: 0, DIMAUNIT: 0 });
    expect(dimNumberFormatFor(4, 1)).toEqual({ DIMLUNIT: 4, DIMZIN: 1, DIMFRAC: 2, DIMAUNIT: 1 });
    expect(dimNumberFormatFor(3, 3)).toEqual({ DIMLUNIT: 3, DIMZIN: 1, DIMFRAC: 0, DIMAUNIT: 3 });
    expect(dimNumberFormatFor(5, 2)).toEqual({ DIMLUNIT: 5, DIMZIN: 0, DIMFRAC: 2, DIMAUNIT: 2 });
    // §9's AUNITS 4 (surveyor) has no DIMAUNIT: its degrees are the nearest.
    expect(dimNumberFormatFor(1, 4).DIMAUNIT).toBe(0);
  });

  it("⚠ but a style whose number format is NOT the drawing's still says so", () => {
    const text = exportDxf(DRAWING, "R2000", "inches", { ...DEFAULT_UNITS, lengthType: "architectural" }).text;
    // The drawing's units changed under its styles: `$LUNITS` 4 → 2.
    const moved = text.replace(/(\n\$LUNITS\r?\n *70\r?\n *)4(\r?\n)/, "$12$2");
    expect(moved).not.toBe(text);
    const lost = importDxf(moved, nextId).dimStyleLosses;
    const styles = DRAWING.dimStyles().length;
    expect([lost.get("DIMLUNIT"), lost.get("DIMZIN")]).toEqual([styles, styles]);
  });

  it("⚠ but a style whose angle precision is NOT the drawing's still says so", () => {
    const text = exportDxf(DRAWING, "R2000").text;
    // The file's own drawing precision changed under its styles: `$AUPREC` 2 → 5.
    const moved = text.replace(/(\n\$AUPREC\r?\n *70\r?\n *)2(\r?\n)/, "$15$2");
    expect(moved).not.toBe(text);
    const back = importDxf(moved, nextId);
    expect(back.dimStyleLosses.get("DIMADEC")).toBe(DRAWING.dimStyles().length);
  });
});

describe("⛔ dimOverrideVars — one list for both writers", () => {
  const [std] = defaultDimStyles();
  const base: DimStyle = { ...std!, id: "b", name: "B" };

  it("nothing when the dimension draws as its record says", () => {
    expect(dimOverrideVars(base, base, DEFAULT_UNITS)).toEqual([]);
  });

  it("each differing variable once, by group code, typed as the xdata states it", () => {
    expect(dimOverrideVars(base, { ...base, textHeight: 7, fit: "text-outside", suffix: " mm" }, DEFAULT_UNITS)).toEqual([
      { code: 3, kind: "text", value: " mm" },
      { code: 140, kind: "real", value: 7 },
      { code: 289, kind: "int", value: 2 },
    ]);
  });

  it("⚠ a tick is DIMTSZ, not a block; a block back to closed filled is the null handle", () => {
    expect(dimOverrideVars(base, { ...base, arrow: "tick" }, DEFAULT_UNITS)).toEqual([{ code: 142, kind: "real", value: base.arrowSize }]);
    expect(dimOverrideVars({ ...base, arrow: "dot" }, base, DEFAULT_UNITS)).toEqual([{ code: 342, kind: "arrow", value: "closed-filled" }]);
  });
});
