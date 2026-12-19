import { describe, expect, it } from "vitest";
import { dwgExportDegraded, exportDwg, hasDwgContent, DWG_WRITTEN_TYPES } from "./dwgExport";
import { importDwg } from "./dwgImport";
import {
  assembleDwgSection,
  readDwgBlockHeader,
  readDwgCommonEntity,
  readDwgDimStyle,
  readDwgDimension,
  readDwgEntityHandles,
  readDwgEntityOwner,
  readDwgLayer,
  readDwgMText,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSimpleEntity,
  readDwgStringStream,
  readDwgSystemHeader,
  DWG_DIMSTYLE_FIELDS,
} from "./convert/dwg";
import { DwgBits } from "./convert/dwgBits";
import { readDwgHeaderSection } from "./convert/dwgHeaderSection";
import {
  DWG_DIMENSION_FLAGS1,
  DWG_STANDARD_DIMSTYLE,
  dwgDimStyleValues,
  dwgDimensionTextAnchor,
  dwgLineweightIndex,
} from "./dwgExportDimensions";
import { dwgSampleDrawing } from "./__fixtures__/dwgSample";
import { dimensionPicture } from "../engine/export/dimensionPicture";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing } from "../engine/scene/drawing";
import { makeDimensionFields, type DimensionEntityFields } from "../engine/scene/dimension";
import { defaultDimStyles, type DimStyle } from "../engine/scene/dimStyle";
import { DEFAULT_UNITS, type UnitSettings } from "../engine/units/units";
import { entityTypeName } from "../i18n/entityTypeName";
import { DEFAULT_APPEARANCE, type Entity } from "../engine/scene/entity";

/**
 * ⛔⛔⛔ **LINEAR DIMENSIONS INTO A DWG — the DIMSTYLE, the `*D` block and the
 * DIMENSION, each against the corpus's own spelling.**
 *
 * Every number the writer chose is at its field in `dwgExport.ts` and
 * `dwgExportDimensions.ts`, measured over the 21-drawing corpus's 94 DIMSTYLEs
 * and 124 DIMENSIONs; this file holds the sample's two dimensions to those
 * choices by reading the bytes, not by reading Draft's model back — a round
 * trip through `importDwg` is asserted too, and is the weakest of the checks:
 * `importDwg` reads neither the DIMSTYLE nor the `*D` block's header.
 *
 * ⚠ Whether the reference application agrees is on the checklist in
 * `samples/README.md`.
 */

const WHEN = new Date(Date.UTC(2026, 8, 18, 12, 0, 0));
const sample = dwgSampleDrawing();
const exported = exportDwg(sample, { now: WHEN, units: DEFAULT_UNITS });

function sectionsOf(bytes: Uint8Array) {
  const system = readDwgSystemHeader(bytes)!;
  const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
  const sections = readDwgSectionMap(bytes, pages.find((p) => p.number === system.sectionMapId)!.address)!;
  return (name: string) => assembleDwgSection(bytes, pages, sections.find((s) => s.name === name)!)!;
}
function objectsOf(bytes: Uint8Array): Map<number, { type: number; data: Uint8Array }> {
  const grab = sectionsOf(bytes);
  const objects = grab("AcDb:AcDbObjects");
  const out = new Map<number, { type: number; data: Uint8Array }>();
  for (const row of readDwgObjectMap(grab("AcDb:Handles"))!) {
    const p = readDwgObjectPreamble(objects.subarray(row.offset, row.offset + 32), 0, true)!;
    const prefix = Math.floor((p.dataAt - 10) / 8);
    out.set(row.handle, { type: p.type, data: objects.subarray(row.offset, row.offset + prefix + p.size) });
  }
  return out;
}
/** Every reference in an object's handle stream, as `code:value`. */
function refsOf(data: Uint8Array): string[] {
  const head = new DwgBits(data);
  const size = head.ms();
  const handleStreamBits = head.mc();
  const end = head.position + size * 8;
  const bits = new DwgBits(data);
  bits.position = end - handleStreamBits;
  const out: string[] = [];
  while (end - bits.position >= 8) {
    const r = bits.handle();
    out.push(`${r.code}:${r.value}`);
  }
  return out;
}
/** An entity's references after §20.4.2's common set — its layer excluded. */
function tailOf(data: Uint8Array): string[] {
  const head = new DwgBits(data);
  const size = head.ms();
  head.mc();
  const end = head.position + size * 8;
  const common = readDwgCommonEntity(new DwgBits(data), true, true)!;
  const bits = readDwgEntityHandles(data, true, common)!.bits;
  const out: string[] = [];
  while (end - bits.position >= 8) {
    const r = bits.handle();
    out.push(`${r.code}:${r.value}`);
  }
  return out;
}
const layerOfEntity = (data: Uint8Array): number =>
  readDwgEntityHandles(data, true, readDwgCommonEntity(new DwgBits(data), true, true)!)!.layer;

const objects = objectsOf(exported.bytes!);
const ofType = (type: number) => [...objects].filter(([, o]) => o.type === type);
const nameOf = (data: Uint8Array) => readDwgStringStream(data, true)!.tu();
const layerNamed = (name: string) => ofType(0x33).find(([, o]) => readDwgLayer(o.data, true, true)!.layer.name === name)![0];

const drafts = [...sample.modelSpace().all()].filter((e) => e.type === "dimension") as (DimensionEntityFields &
  Entity)[];
const pictureOf = (e: DimensionEntityFields) =>
  dimensionPicture(e, { dimStyle: (id) => sample.dimStyle(id), formatMeasurement: sample.formatMeasurement })!;
const dimensions = ofType(0x15);

describe("⛔⛔ the sample's two linear dimensions — the DIMENSION records", () => {
  it("two DIMENSIONs, both §20.4.24 LINEAR, at 69 and 70 — after the room tag, before the definitions", () => {
    expect(dimensions.map(([h]) => h)).toEqual([69, 70]);
    expect(exported.entities).toBe(20);
  });

  it("⛔⛔ every field the corpus fixes is its value, and the geometry is Draft's", () => {
    const [horizontal, vertical] = dimensions.map(([, o]) => readDwgDimension(o.data, true, true)!);
    for (const [read, draft] of [
      [horizontal!, drafts[0]!],
      [vertical!, drafts[1]!],
    ] as const) {
      const d = read.dimension;
      // ⚠ 124 of 124: entmode 2 in model space, ByLayer, lineweight 29.
      expect([read.common.refs.entmode, read.common.color, read.common.lineweight]).toEqual([2, 256, 29]);
      expect(d.flags).toBe(DWG_DIMENSION_FLAGS1);
      expect(d.flags).toBe(10);
      expect([d.extrusion, d.elevation, d.textRotation, d.horizontalDirection]).toEqual([[0, 0, 1], 0, 0, 0]);
      expect([d.insertScale, d.insertRotation, d.insertionPoint]).toEqual([[1, 1, 1], 0, [0, 0]]);
      expect([d.attachment, d.linespacingStyle, d.linespacingFactor]).toEqual([5, 1, 1]);
      expect(d.extensionRotation).toBe(0);
      expect(d.measurement).toBe(20);
      expect([d.first, d.second]).toEqual([
        [draft.origin1.x, draft.origin1.y, 0],
        [draft.origin2.x, draft.origin2.y, 0],
      ]);
      // ⛔ The text midpoint is Draft's text, moved from its bottom to its middle.
      const text = pictureOf(draft).geometry.text;
      const mid = dwgDimensionTextAnchor(text).midpoint;
      expect(d.textMidpoint).toEqual([mid.x, mid.y]);
    }
    // ⛔ The 10-point: on the dimension line AND the second extension line.
    expect(horizontal!.dimension.definition).toEqual([30, 45, 0]);
    expect(vertical!.dimension.definition).toEqual([35, 40, 0]);
    expect([horizontal!.dimension.rotation, vertical!.dimension.rotation]).toEqual([0, Math.PI / 2]);
    // ⚠ Empty is "show the measurement"; the override keeps `<>`.
    expect([horizontal!.dimension.userText, vertical!.dimension.userText]).toEqual(["", "<> TYP"]);
    // ⚠ Above the line by the gap: 45 + 0.6 + 2.5 / 2.
    expect(horizontal!.dimension.textMidpoint).toEqual([20, 46.85]);
  });

  it("⛔ the data stream is read to its end — §20.1's string stream follows it exactly", () => {
    for (const [, o] of dimensions) {
      const read = readDwgDimension(o.data, true, true)!;
      const strings = readDwgStringStream(o.data, true)!;
      expect(read.dataEnd).toBe(strings.position);
    }
  });

  it("⛔⛔ the handle tail is the DIMSTYLE then the *D block, both code 5 — 124 of 124", () => {
    const style = ofType(0x45)[0]![0];
    const blocks = ofType(0x31).filter(([, o]) => nameOf(o.data) === "*D").map(([h]) => h);
    expect(dimensions.map(([, o]) => tailOf(o.data))).toEqual(blocks.map((b) => [`5:${style}`, `5:${b}`]));
    // ⚠ And the layer each was drawn on.
    expect(dimensions.map(([, o]) => layerOfEntity(o.data))).toEqual([16, layerNamed("WALLS")]);
  });

  it("⚠ no extension dictionary, no EED — named, as header item 9 names an attribute's", () => {
    for (const [, o] of dimensions) {
      const c = readDwgDimension(o.data, true, true)!.common;
      expect([c.refs.xdicMissing, c.refs.reactors]).toEqual([true, 0]);
    }
  });
});

describe("⛔⛔ each dimension's *D block — the corpus's shape", () => {
  const headers = ofType(0x31).filter(([, o]) => nameOf(o.data) === "*D");

  it("two headers, anonymous, named *D bare, base (0, 0, 0), no attributes", () => {
    expect(headers).toHaveLength(2);
    for (const [, o] of headers) {
      const h = readDwgBlockHeader(o.data, true, true)!.header;
      expect([h.name, h.anonymous, h.hasAttributes, h.basePoint]).toEqual(["*D", true, false, [0, 0, 0]]);
    }
  });

  /**
   * ⛔⛔ **The BLOCK entity is NUMBERED by its header's place in the BLOCK
   * CONTROL — `*D2`, `*D3` — where the header stays `*D`.** Ruled
   * 2026-10-03 (Q9): it was `*D` bare, and the reference application renamed
   * Draft's two to exactly these in its re-save of this sample (the control
   * lists MARK, ROOM, then the two). The rule is the corpus's for every
   * anonymous BLOCK — `dwgAnonymousBlockName`.
   */
  it("⛔⛔ each BLOCK is named *D and its header's place in the BLOCK CONTROL — *D2, *D3, as the reference application renamed them", () => {
    const control = refsOf(objects.get(1)!.data).filter((r) => r.startsWith("2:"));
    const names = headers.map(([handle]) => nameOf(objects.get(handle + 1)!.data));
    expect(names).toEqual(headers.map(([handle]) => `*D${control.indexOf(`2:${handle}`)}`));
    expect(names).toEqual(["*D2", "*D3"]);
  });

  it("⛔ BLOCK one after the header, ENDBLK one after that, then the picture — 107 of 124", () => {
    for (const [handle, o] of headers) {
      const refs = refsOf(o.data);
      // control, null, BLOCK, nine owned, ENDBLK, (no inserts), layout
      expect(refs[0]).toBe("4:1");
      expect(refs[2]).toBe(`3:${handle + 1}`);
      const owned = refs.slice(3, 12);
      expect(owned).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11].map((k) => `3:${handle + k}`));
      expect(refs[12]).toBe(`3:${handle + 2}`);
      // ⛔ No insert list — a DIMENSION is not an INSERT (0 of 124 list theirs).
      expect(refs.slice(13)).toEqual(["5:0"]);
    }
  });

  it("⛔ the BLOCK and ENDBLK owners are spelled 8 and 12 — 124 of 124", () => {
    for (const [handle] of headers) {
      for (const [self, code] of [
        [handle + 1, 8],
        [handle + 2, 12],
      ] as const) {
        const data = objects.get(self)!.data;
        const common = readDwgCommonEntity(new DwgBits(data), true, true)!;
        expect(common.refs.entmode).toBe(0);
        expect(Number(refsOf(data)[0]!.split(":")[0])).toBe(code);
        expect(readDwgEntityOwner(data, true, self, common)).toBe(handle);
      }
    }
  });

  it("⛔ `insertUnits` 0 on a *D header, where an ordinary definition declares the drawing's unit", () => {
    // ⚠ The raw BS after the preview count — see `readDwgBlockHeader`, which does not return it.
    const unitsOf = (data: Uint8Array): number => {
      const b = new DwgBits(data);
      b.ms();
      b.mc();
      b.bb();
      b.rc();
      b.handle();
      for (let n = b.bs(); n !== 0; n = b.bs()) {
        b.handle();
        for (let k = 0; k < n; k++) b.rc();
      }
      b.bl();
      b.b();
      b.b();
      b.bs();
      for (let k = 0; k < 5; k++) b.b();
      b.bl();
      b.bd3();
      while (b.rc() !== 0);
      const preview = b.bl();
      for (let k = 0; k < preview; k++) b.rc();
      return b.bs();
    };
    for (const [, o] of headers) expect(unitsOf(o.data)).toBe(0);
    const mark = ofType(0x31).find(([, o]) => nameOf(o.data) === "MARK")![1];
    // ⚠ The control: MARK declares the sample's unit — unitless, 0, too. So a
    // unit that is not 0 has to be asked for.
    const inches = objectsOf(exportDwg(sample, { now: WHEN, units: DEFAULT_UNITS, unit: "inches" }).bytes!);
    const markInches = [...inches].find(([, o]) => o.type === 0x31 && nameOf(o.data) === "MARK")![1];
    const dInches = [...inches].filter(([, o]) => o.type === 0x31 && nameOf(o.data) === "*D");
    expect(unitsOf(mark.data)).toBe(0);
    expect(unitsOf(markInches.data)).toBe(1);
    for (const [, o] of dInches) expect(unitsOf(o.data)).toBe(0);
  });

  it("⛔⛔ the picture is Draft's: lines, arrowheads, the text, then three definition points", () => {
    headers.forEach(([handle], i) => {
      const draft = drafts[i]!;
      const picture = pictureOf(draft);
      const types = [3, 4, 5, 6, 7, 8, 9, 10, 11].map((k) => objects.get(handle + k)!.type);
      // LINE ×3 (two extension lines and the unbroken line under text above it),
      // SOLID ×2 (closed filled arrowheads), MTEXT, POINT ×3.
      expect(types).toEqual([0x13, 0x13, 0x13, 0x1f, 0x1f, 0x2c, 0x1b, 0x1b, 0x1b]);
      const lines = picture.parts.filter((p) => p.kind === "line");
      for (let k = 0; k < 3; k++) {
        const line = readDwgSimpleEntityLine(objects.get(handle + 3 + k)!.data);
        const want = lines[k] as { a: { x: number; y: number }; b: { x: number; y: number } };
        expect(line).toEqual([
          [want.a.x, want.a.y],
          [want.b.x, want.b.y],
        ]);
      }
      const solids = picture.parts.filter((p) => p.kind === "solid");
      for (let k = 0; k < 2; k++) {
        const s = readDwgSimpleEntity(objects.get(handle + 6 + k)!.data, true, true)!.entity;
        const want = (solids[k] as { corners: { x: number; y: number }[] }).corners.map((c) => [c.x, c.y]);
        expect(s.corners).toEqual(want);
      }
      const mtext = readDwgMText(objects.get(handle + 8)!.data, true, true)!.mtext;
      const anchor = dwgDimensionTextAnchor(picture.geometry.text);
      expect([mtext.insertion[0], mtext.insertion[1], mtext.attachment]).toEqual([anchor.midpoint.x, anchor.midpoint.y, 5]);
      expect(mtext.height).toBe(2.5);
      expect(mtext.text).toBe(i === 0 ? "\\A1;20.0000" : "\\A1;20.0000 TYP");
      const points = [9, 10, 11].map((k) => readDwgSimpleEntity(objects.get(handle + k)!.data, true, true)!.entity.point);
      expect(points).toEqual([
        [10, 20, 0],
        [30, 40, 0],
        i === 0 ? [30, 45, 0] : [35, 40, 0],
      ]);
    });
  });

  it("⛔⛔ colours and layers: the picture on the dimension's layer, ByBlock; the points on DEFPOINTS", () => {
    const defpoints = layerNamed("DEFPOINTS");
    headers.forEach(([handle], i) => {
      const dimensionLayer = i === 0 ? 16 : layerNamed("WALLS");
      for (let k = 3; k <= 11; k++) {
        const data = objects.get(handle + k)!.data;
        const common = readDwgCommonEntity(new DwgBits(data), true, true)!;
        const point = k >= 9;
        const text = k === 8;
        const arrowhead = k === 6 || k === 7;
        expect(layerOfEntity(data), `part ${k}`).toBe(point ? defpoints : dimensionLayer);
        // ⚠ Index 0 is ByBlock — the dimension's own colour, as `Standard`'s DIMCLRD says.
        expect(common.color, `part ${k}`).toBe(0);
        // ⚠ 30 is ByBlock (DIMLWD −2); text and points 29, ByLayer — 124 and 372 of them.
        // ⛔ And the SOLID arrowheads 29, ByLayer, as the reference application's
        // own redraw wrote them beside LINEs at 30 (the Q9 ruling, 2026-10-03). They
        // were 30.
        expect(common.lineweight, `part ${k}`).toBe(point || text || arrowhead ? 29 : 30);
        // ⛔ Transparency ByBlock on EVERY part — 1,191 of 1,191 corpus `*D`
        // contents (the Q9 ruling, 2026-10-03). Draft wrote none.
        expect(common.transparency, `part ${k}`).toBe(0x01000000);
        expect([common.refs.entmode, common.refs.xdicMissing, common.refs.reactors]).toEqual([0, true, 0]);
      }
    });
  });

  it("⛔ the DEFPOINTS layer: plot off, Continuous, ACI 170 — 6 of 6", () => {
    const layer = readDwgLayer(objects.get(layerNamed("DEFPOINTS"))!.data, true, true)!.layer;
    expect([layer.plotting, layer.frozen, layer.locked, layer.on, layer.color]).toEqual([false, false, false, true, 170]);
  });
});

/** A LINE's two points, through the reader the corpus tests use. */
function readDwgSimpleEntityLine(data: Uint8Array): [number, number][] {
  const b = new DwgBits(data);
  readDwgCommonEntity(b, true, true);
  const zeros = b.b();
  const sx = b.rd();
  const ex = b.dd(sx);
  const sy = b.rd();
  const ey = b.dd(sy);
  if (!zeros) {
    b.rd();
    b.rd();
  }
  return [
    [sx, sy],
    [ex, ey],
  ];
}

describe("⛔⛔ the DIMSTYLE — Draft's Standard, as §20.4.68's variables", () => {
  const [handle, style] = ofType(0x45)[0]!;
  const read = readDwgDimStyle(style.data, true, true)!;

  it("one record, read to its string stream exactly, named Standard, owned by the control", () => {
    expect(ofType(0x45)).toHaveLength(1);
    expect(read.dataEnd).toBe(read.stringStart);
    expect(read.dimStyle.name).toBe("Standard");
    expect(read.handle).toBe(handle);
  });

  it("⛔⛔ the variables Draft's style decides are Draft's; every other is the reference application's Standard", () => {
    const v = read.dimStyle.values;
    expect({
      DIMASZ: v.DIMASZ,
      DIMEXO: v.DIMEXO,
      DIMEXE: v.DIMEXE,
      DIMTXT: v.DIMTXT,
      DIMGAP: v.DIMGAP,
      DIMCEN: v.DIMCEN,
      DIMDLI: v.DIMDLI,
      DIMTAD: v.DIMTAD,
      DIMJUST: v.DIMJUST,
      DIMTIH: v.DIMTIH,
      DIMTOH: v.DIMTOH,
      DIMDEC: v.DIMDEC,
      DIMLUNIT: v.DIMLUNIT,
      DIMZIN: v.DIMZIN,
      DIMTOFL: v.DIMTOFL,
      DIMATFIT: v.DIMATFIT,
    }).toEqual({
      DIMASZ: 1.5,
      DIMEXO: 0.3,
      DIMEXE: 0.5,
      DIMTXT: 2.5,
      DIMGAP: 0.6,
      DIMCEN: 1,
      DIMDLI: 8,
      DIMTAD: 1,
      DIMJUST: 0,
      DIMTIH: 0,
      DIMTOH: 0,
      DIMDEC: 4,
      DIMLUNIT: 2,
      DIMZIN: 0,
      DIMTOFL: 1,
      DIMATFIT: 0,
    });
    const decided = new Set([
      "DIMASZ", "DIMEXO", "DIMEXE", "DIMTXT", "DIMGAP", "DIMCEN", "DIMDLI", "DIMTAD", "DIMJUST", "DIMTIH",
      "DIMTOH", "DIMDEC", "DIMTDEC", "DIMLUNIT", "DIMZIN", "DIMTOFL", "DIMATFIT", "DIMADEC", "DIMAUNIT", "DIMFRAC",
    ]);
    for (const [name] of DWG_DIMSTYLE_FIELDS) {
      if (decided.has(name)) continue;
      const value = read.dimStyle.values[name];
      const want = DWG_STANDARD_DIMSTYLE[name]!;
      // ⚠ The reader returns a CMC's RGB signed; compare the 32 bits.
      if (typeof want === "object") expect((value as { rgb: number }).rgb >>> 0, name).toBe(want.rgb >>> 0);
      else expect(value, name).toBe(want);
    }
  });

  it("⛔ its references: the control first, then null, Standard's STYLE, null blocks, ByLayer linetypes", () => {
    const r = read.dimStyle.refs;
    expect([r.xrefBlock, r.DIMTXSTY, r.DIMLDRBLK, r.DIMBLK, r.DIMBLK1, r.DIMBLK2]).toEqual([
      { code: 5, value: 0 },
      { code: 5, value: 17 },
      { code: 5, value: 0 },
      { code: 5, value: 0 },
      { code: 5, value: 0 },
      { code: 5, value: 0 },
    ]);
    expect([r.DIMLTYPE, r.DIMLTEX1, r.DIMLTEX2]).toEqual([
      { code: 5, value: 21 },
      { code: 5, value: 21 },
      { code: 5, value: 21 },
    ]);
    // ⚠ `dwgHandleRefTo`'s shortest spelling of the control at 10.
    expect(r.control.code === 4 ? r.control.value : handle - r.control.value).toBe(10);
    expect([read.dimStyle.xdicMissing, read.dimStyle.eed, read.dimStyle.r2013Bit]).toEqual([true, [], false]);
  });

  it("⛔⛔ the DIMSTYLE CONTROL lists it, and lists it again in the undocumented run — 18 of 21's shape", () => {
    expect(refsOf(objects.get(10)!.data)).toEqual(["4:0", `2:${handle}`, `5:${handle}`]);
  });

  it("⛔⛔ the header's DIMSTYLE and DIM* variables are the current style's", () => {
    const grab = sectionsOf(exported.bytes!);
    const header = readDwgHeaderSection(grab("AcDb:Header"), "AC1032").section;
    expect(header.handles["DIMSTYLE"]).toEqual({ code: 5, value: handle });
    expect(header.handles["DIMTXSTY"]).toEqual({ code: 5, value: 17 });
    for (const name of ["DIMASZ", "DIMTXT", "DIMGAP", "DIMEXO", "DIMEXE", "DIMSCALE", "DIMLFAC", "DIMTAD", "DIMLUNIT", "DIMDEC"]) {
      expect(header.values[name], name).toEqual(read.dimStyle.values[name]);
    }
    expect(header.strings["DIMPOST"]).toBe("");
  });
});

describe("⛔⛔ the round trip — Draft's own reader", () => {
  let n = 0;
  const back = importDwg(exported.bytes!, () => `D${n++}`)!;
  const dims = back.entities.filter((e) => e.type === "dimension") as (DimensionEntityFields & Entity)[];

  it("⛔ both come back: linear, the axis, the measured points, the measurement and the override", () => {
    expect(dims.map((d) => [d.dimType, d.axis, d.origin1, d.origin2, d.measurement, d.textOverride])).toEqual([
      ["linear", "horizontal", { x: 10, y: 20 }, { x: 30, y: 40 }, 20, undefined],
      ["linear", "vertical", { x: 10, y: 20 }, { x: 30, y: 40 }, 20, "<> TYP"],
    ]);
  });

  it("⛔ the dimension line comes back where it was — the 10-point is on it", () => {
    expect(dims[0]!.linePoint.y).toBe(45);
    expect(dims[1]!.linePoint.x).toBe(35);
  });
});

/**
 * ⛔⛔ **THE DXF AND THE DWG DRAW ONE PICTURE.** The DXF R2000 writer's
 * anonymous block for each dimension and the DWG's `*D` block come from the
 * same `dimensionPicture` list; this reads both files and compares.
 */
describe("⛔⛔ a DXF and a DWG of one drawing draw its dimensions from one list", () => {
  // ⚠ The sample's two dimensions, in a drawing of their own: the sample's
  // other objects carry no appearance fields, which the DXF writer requires.
  const both = createDrawing(sample.formatMeasurement);
  for (const e of drafts) both.add({ ...e, ...DEFAULT_APPEARANCE } as Entity);
  const text = exportDxf(both, "R2000").text;
  const own = objectsOf(exportDwg(both, { now: WHEN, units: DEFAULT_UNITS }).bytes!);
  const pairs: [number, string][] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([Number(lines[i]!.trim()), lines[i + 1]!.trim()]);

  /** The LINE and SOLID coordinates inside the DXF's anonymous block `name`. */
  const blockParts = (name: string) => {
    const out: string[] = [];
    let inBlock = false;
    let current: string | null = null;
    let coords: number[] = [];
    const flush = () => {
      if (current) out.push(`${current} ${coords.map((c) => c.toFixed(9)).join(",")}`);
      current = null;
      coords = [];
    };
    for (let i = 0; i < pairs.length; i++) {
      const [code, value] = pairs[i]!;
      if (code === 0 && value === "BLOCK" && pairs.slice(i, i + 12).some(([c, v]) => c === 2 && v === name)) {
        inBlock = true;
        continue;
      }
      if (!inBlock) continue;
      if (code === 0) {
        flush();
        if (value === "ENDBLK") break;
        current = value === "LINE" || value === "SOLID" ? value : null;
        continue;
      }
      if (current && [10, 20, 11, 21, 12, 22, 13, 23].includes(code)) coords.push(Number(value));
    }
    return out;
  };
  const dwgParts = (header: number) =>
    [3, 4, 5, 6, 7].map((k) => {
      const o = own.get(header + k)!;
      if (o.type === 0x13) {
        const [[ax, ay], [bx, by]] = readDwgSimpleEntityLine(o.data) as [[number, number], [number, number]];
        return `LINE ${[ax, ay, bx, by].map((c) => c.toFixed(9)).join(",")}`;
      }
      const s = readDwgSimpleEntity(o.data, true, true)!.entity.corners.flat();
      return `SOLID ${s.map((c) => c.toFixed(9)).join(",")}`;
    });

  it("⛔⛔ the same three lines and two arrowheads, in the same order, to the ninth decimal", () => {
    const headers = [...own].filter(([, o]) => o.type === 0x31 && nameOf(o.data) === "*D").map(([h]) => h);
    expect(headers).toHaveLength(2);
    expect(blockParts("*D1")).toEqual(dwgParts(headers[0]!));
    expect(blockParts("*D2")).toEqual(dwgParts(headers[1]!));
    expect(blockParts("*D1")).toHaveLength(5);
  });
});

describe("⛔⛔ what is not written is counted, and each count is a sentence", () => {
  const base = (over: Partial<DimensionEntityFields> & { id: string }, extra: object = {}): Entity =>
    ({
      layerId: "0",
      ...makeDimensionFields("linear", { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 5 }, { axis: "horizontal", measurement: 10 }),
      ...over,
      ...extra,
    }) as unknown as Entity;

  it("exports arc length, jogged radius, center mark, and center line as exploded geometry and linear natively", () => {
    const d = createDrawing();
    d.add(base({ id: "a" }));
    for (const kind of ["arclength", "jogged", "centermark", "centerline"] as const) {
      d.add(
        base({
          id: kind,
          dimType: kind,
          origin1: { x: 10, y: 0 },
          origin2: { x: 0, y: 10 },
          linePoint: { x: 8, y: 8 },
          vertex: { x: 0, y: 0 },
        }),
      );
    }
    const out = exportDwg(d, { now: WHEN });
    expect(out.skipped.get("dimensionKind")).toBeUndefined();
    expect(out.approximated.get("dimensionExploded")).toBe(4);
    expect(out.entities).toBe(5);
    const lines = dwgExportDegraded(out);
    expect(lines.some((l) => /^4 dimensions .* exported as lines, arcs, and text/.test(l)), lines.join("\n")).toBe(true);
  });

  it("⚠ a linear dimension between one point and itself is still WRITTEN — its axis is its direction", () => {
    const d = createDrawing();
    d.add(base({ id: "z", origin2: { x: 0, y: 0 } }));
    const out = exportDwg(d, { now: WHEN });
    // ⚠ The unreachable `!picture` guard in `emitDimension` stays unreached.
    expect([out.entities, Object.fromEntries(out.skipped)]).toEqual([1, {}]);
  });

  it("⛔ associativity, overrides, a mask and annotative scale are each counted and rendered", () => {
    const d = createDrawing();
    d.add({ id: "l", type: "line", layerId: "0", a: { x: 0, y: 0 }, b: { x: 10, y: 0 } } as Entity);
    d.add(base({ id: "assoc", ref1: { entityId: "l", gripIndex: 0 } }));
    // ⚠ Since 0.6.7 an override with a variable is WRITTEN (`DSTYLE` EED) and not
    // counted — an arrowhead too, as its BLOCK's handle since fix/092. One with
    // no variable (a leader landing) still is.
    d.add(base({ id: "held", overrides: { arrowSize: 3 } }));
    d.add(base({ id: "dot", overrides: { arrow: "dot" } }));
    d.add(base({ id: "over", overrides: { leaderLanding: 2 } }));
    d.add(base({ id: "mask" }, { background: true }));
    d.add(base({ id: "anno" }, { annotative: true }));
    const out = exportDwg(d, { now: WHEN });
    expect(Object.fromEntries(out.approximated)).toEqual({
      dimensionAssociative: 1,
      dimensionOverrides: 1,
      dimensionBackground: 1,
      dimensionAnnotative: 1,
    });
    const lines = dwgExportDegraded(out);
    for (const line of lines) expect(line, "a key rendered instead of a sentence").not.toMatch(/^dwgExport\./);
    expect(lines).toHaveLength(5);
  });

  it("⛔ a style's text direction, sub-styles and lineweight are each counted once per style — its arrowheads are not lost (fix/092)", () => {
    const d = createDrawing();
    d.addDimStyle({
      ...defaultDimStyles()[0]!,
      id: "TICKS",
      name: "TICKS",
      arrow: "tick",
      angularTextHorizontal: true,
      subStyles: { angular: { arrow: "dot" } },
      lineweight: 0.33,
    });
    d.add(base({ id: "t", styleId: "TICKS" }));
    d.add(base({ id: "t2", styleId: "TICKS" }));
    const out = exportDwg(d, { now: WHEN });
    expect(Object.fromEntries(out.approximated)).toEqual({
      dimStyleTextDirection: 1,
      dimStyleSubStyles: 1,
      dimStyleLineweight: 1,
    });
    for (const line of dwgExportDegraded(out)) expect(line).not.toMatch(/^dwgExport\./);
    // ⚠ Two records: Standard and TICKS, and the dimensions name TICKS.
    const objs = objectsOf(out.bytes!);
    const styles = [...objs].filter(([, o]) => o.type === 0x45);
    expect(styles.map(([, o]) => readDwgDimStyle(o.data, true, true)!.dimStyle.name)).toEqual(["Standard", "TICKS"]);
    const ticks = styles[1]![0];
    for (const [, o] of [...objs].filter(([, x]) => x.type === 0x15)) expect(tailOf(o.data)[0]).toBe(`5:${ticks}`);
    expect(refsOf(objs.get(10)!.data)).toEqual(["4:0", `2:${styles[0]![0]}`, `2:${ticks}`, `5:${styles[0]![0]}`, `5:${ticks}`]);
  });

  it("⛔ a style's text style is its DIMTXSTY, and its MTEXT's style too", () => {
    const d = createDrawing();
    d.addTextStyle({
      id: "LBL",
      name: "LBL",
      font: "Arial, sans-serif",
      height: 0,
      widthFactor: 1,
      obliqueAngle: 0,
      bold: false,
      italic: false,
      underline: false,
    });
    d.addDimStyle({ ...defaultDimStyles()[0]!, id: "LABELLED", name: "LABELLED", textStyleId: "LBL" });
    d.add(base({ id: "l", styleId: "LABELLED" }));
    const objs = objectsOf(exportDwg(d, { now: WHEN }).bytes!);
    const lbl = [...objs].find(([, o]) => o.type === 0x35 && nameOf(o.data) === "LBL")![0];
    const labelled = [...objs]
      .filter(([, o]) => o.type === 0x45)
      .map(([, o]) => readDwgDimStyle(o.data, true, true)!.dimStyle)
      .find((s) => s.name === "LABELLED")!;
    expect(labelled.refs.DIMTXSTY).toEqual({ code: 5, value: lbl });
    const mtext = [...objs].find(([, o]) => o.type === 0x2c)![1];
    expect(tailOf(mtext.data)[0]).toBe(`5:${lbl}`);
  });

  it("⛔ a dimension's picture reaches the drawing's extents — both ends of every line", () => {
    // ⚠ Text CENTRED on the line, so nothing but the extension lines' far ends
    // reaches 120.5: with the text above it, the text did, and a mutant that
    // grew by each line's first end alone survived.
    const d = createDrawing();
    // ⚠ And no arrowheads: a closed filled one's corners are ±arrowSize/3 off
    // the line — 0.5, the same 120.5 — so they masked the mutant too.
    d.setDimStyles([{ ...defaultDimStyles()[0]!, textPlacement: "centered", arrow: "none" }]);
    d.add(base({ id: "e", origin1: { x: 100, y: 100 }, origin2: { x: 140, y: 100 }, linePoint: { x: 120, y: 120 } }));
    const bytes = exportDwg(d, { now: WHEN }).bytes!;
    const header = readDwgHeaderSection(sectionsOf(bytes)("AcDb:Header"), "AC1032").section;
    const min = header.values["EXTMIN"] as number[];
    const max = header.values["EXTMAX"] as number[];
    // ⚠ The extension lines start 0.3 off the origins and run 0.5 past the line.
    expect(min[1]).toBeCloseTo(100.3, 9);
    expect(max[1]).toBe(120.5);
    expect([min[0], max[0]]).toEqual([100, 140]);
  });

  it("⛔ the header's DIMTXSTY and DIMPOST are the CURRENT style's, not Standard's", () => {
    // ⚠ The sample's only style is in `Standard` with no DIMPOST, which is
    // also what the template says — so two mutants that dropped these
    // survived it. A current style with its own text style and a suffix.
    const d = createDrawing();
    d.addTextStyle({
      id: "LBL",
      name: "LBL",
      font: "Arial, sans-serif",
      height: 0,
      widthFactor: 1,
      obliqueAngle: 0,
      bold: false,
      italic: false,
      underline: false,
    });
    d.addDimStyle({ ...defaultDimStyles()[0]!, id: "CUR", name: "CUR", textStyleId: "LBL", prefix: "~", suffix: " MAX" });
    d.currentDimStyle = { styleId: "CUR" };
    d.add(base({ id: "c", styleId: "CUR" }));
    const bytes = exportDwg(d, { now: WHEN }).bytes!;
    const objs = objectsOf(bytes);
    const lbl = [...objs].find(([, o]) => o.type === 0x35 && nameOf(o.data) === "LBL")![0];
    const cur = [...objs].find(([, o]) => o.type === 0x45 && nameOf(o.data) === "CUR")![0];
    const header = readDwgHeaderSection(sectionsOf(bytes)("AcDb:Header"), "AC1032").section;
    expect(header.handles["DIMSTYLE"]).toEqual({ code: 5, value: cur });
    expect(header.handles["DIMTXSTY"]).toEqual({ code: 5, value: lbl });
    expect(header.strings["DIMPOST"]).toBe("~<> MAX");
  });

  it("⚠ a deliberately empty override is a single space — an empty user text shows the measurement", () => {
    const d = createDrawing();
    d.add(base({ id: "blank", textOverride: "" }));
    const objs = objectsOf(exportDwg(d, { now: WHEN }).bytes!);
    const dim = [...objs].find(([, o]) => o.type === 0x15)![1];
    expect(readDwgDimension(dim.data, true, true)!.dimension.userText).toBe(" ");
  });

  it("⚠ an override's line break is MTEXT's \\P, as the corpus's `<> ROUGH OPENING\\PV.I.F.`", () => {
    const d = createDrawing();
    d.add(base({ id: "two", textOverride: "<> ROUGH OPENING\nV.I.F." }));
    const objs = objectsOf(exportDwg(d, { now: WHEN }).bytes!);
    const dim = [...objs].find(([, o]) => o.type === 0x15)![1];
    expect(readDwgDimension(dim.data, true, true)!.dimension.userText).toBe("<> ROUGH OPENING\\PV.I.F.");
  });

  it("⛔ hasDwgContent asks the dimension arm's own questions", () => {
    const linear = createDrawing();
    linear.add(base({ id: "l" }));
    expect(hasDwgContent(linear)).toBe(true);
    const aligned = createDrawing();
    aligned.add(base({ id: "a", dimType: "aligned" }));
    expect(hasDwgContent(aligned)).toBe(true);
    // ⚠ An aligned one between one point and itself draws nothing, and is not written.
    const empty = createDrawing();
    empty.add(base({ id: "e", dimType: "aligned", origin2: { x: 0, y: 0 } }));
    expect(hasDwgContent(empty)).toBe(false);
    const arc = createDrawing();
    arc.add(base({ id: "c", dimType: "arclength", vertex: { x: 0, y: 0 } }));
    expect(hasDwgContent(arc)).toBe(false);
  });

  it("⚠ a drawing with no dimension writes its styles and no DEFPOINTS", () => {
    const out = exportDwg(createDrawing(), { now: WHEN });
    const objs = objectsOf(out.bytes!);
    expect([...objs].filter(([, o]) => o.type === 0x45)).toHaveLength(1);
    expect([...objs].filter(([, o]) => o.type === 0x33).map(([, o]) => readDwgLayer(o.data, true, true)!.layer.name)).toEqual(["0"]);
  });
});

describe("⛔ the unsupported sentence names what the writer writes — from the writer's own list", () => {
  it("⛔⛔ {written} is DWG_WRITTEN_TYPES, every one, in its order", () => {
    const d = createDrawing();
    d.add({ id: "x", type: "xline", layerId: "0", at: { x: 0, y: 0 }, dir: { x: 1, y: 0 } } as Entity);
    const line = dwgExportDegraded(exportDwg(d, { now: WHEN }))[0]!;
    const names = DWG_WRITTEN_TYPES.map((t) => entityTypeName(t));
    expect(line.endsWith(names.join(", ")), line).toBe(true);
    expect(names).toContain("dimension");
    expect(names).toContain("hatch");
  });

  it("⛔⛔ and the list is what the writer writes — one entity of each is written, not refused", () => {
    // ⚠ Every listed type, one of each, through exportDwg: none may land in `unsupported`.
    const d = createDrawing();
    d.setBlock({ id: "B", name: "B", basePoint: { x: 0, y: 0 }, entities: [] });
    const one: Record<string, object> = {
      line: { a: { x: 0, y: 0 }, b: { x: 1, y: 1 } },
      circle: { center: { x: 0, y: 0 }, radius: 1 },
      arc: { center: { x: 0, y: 0 }, radius: 1, startAngle: 0, endAngle: 1 },
      point: { at: { x: 0, y: 0 } },
      polyline: { closed: false, vertices: [{ x: 0, y: 0 }, { x: 1, y: 0 }] },
      text: { at: { x: 0, y: 0 }, content: "T", height: 1, rotation: 0, styleId: "Standard", hAlign: "left", vAlign: "baseline" },
      blockref: { definitionId: "B", at: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } },
      ellipse: { center: { x: 0, y: 0 }, major: { x: 2, y: 0 }, ratio: 0.5 },
      spline: { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }], closed: false },
      dimension: makeDimensionFields("linear", { x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 2 }, { axis: "horizontal", measurement: 4 }),
      table: { at: { x: 0, y: 0 }, rotation: 0, styleId: "Standard", colWidths: [20], rowHeights: [8], cells: [["A"]] },
      solid: { at: { x: 0, y: 0 }, rotation: 0, primitive: { kind: "box", length: 2, width: 1, height: 1 } },
      surface: {
        at: { x: 0, y: 0 },
        rotation: 0,
        faces: [
          {
            faceId: 1,
            surface: { kind: "plane" },
            mesh: {
              verts: [0, 0, 0, 2, 0, 0, 2, 1, 0, 0, 1, 0],
              tris: [0, 1, 2, 0, 2, 3],
            },
            rings: [[{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }, { x: 2, y: 1, z: 0 }, { x: 0, y: 1, z: 0 }]],
            worstDeviation: 0,
            boundaryLimited: false,
          },
        ],
      },
    };
    for (const type of DWG_WRITTEN_TYPES) {
      if (type === "hatch") continue; // ⚠ needs `makeHatchFields`; its own tests cover it
      d.add({ id: type, type, layerId: "0", ...one[type] } as Entity);
    }
    const out = exportDwg(d, { now: WHEN });
    expect(Object.fromEntries(out.unsupported)).toEqual({});
    expect(out.entities).toBe(DWG_WRITTEN_TYPES.length - 1);
  });
});

describe("dwgDimStyleValues — each Draft field to its variable", () => {
  const standard = defaultDimStyles()[0]!;
  const with_ = (over: Partial<DimStyle>, units: UnitSettings = DEFAULT_UNITS) =>
    dwgDimStyleValues({ ...standard, ...over }, units);

  it("⛔ every §20.4.68 variable is set, and nothing else", () => {
    const { values } = with_({});
    expect(Object.keys(values).sort()).toEqual(DWG_DIMSTYLE_FIELDS.map(([n]) => n).sort());
  });

  it("⛔ architectural: DIMLUNIT 4, feet and inches both shown (DIMZIN 1), fractions inline (DIMFRAC 2), 1/16 is DIMDEC 4", () => {
    const { values } = with_({}, { ...DEFAULT_UNITS, lengthType: "architectural", fractionDenominator: 16 });
    expect([values.DIMLUNIT, values.DIMZIN, values.DIMFRAC, values.DIMDEC]).toEqual([4, 1, 2, 4]);
  });

  it("⛔ decimal: the style's own places win over the drawing's", () => {
    expect(with_({}).values.DIMDEC).toBe(4);
    expect(with_({ decimalPlaces: 2 }).values.DIMDEC).toBe(2);
    expect(with_({ decimalPlaces: 2 }).values.DIMZIN).toBe(0);
  });

  it("⛔ placement, justification, direction and fit", () => {
    expect(with_({ textPlacement: "centered" }).values.DIMTAD).toBe(0);
    expect(with_({ textPlacement: "above" }).values.DIMTAD).toBe(1);
    expect(with_({ textHorizontal: "at-first" }).values.DIMJUST).toBe(1);
    expect(with_({ textHorizontal: "at-second" }).values.DIMJUST).toBe(2);
    const h = with_({ linearTextHorizontal: true, angularTextHorizontal: true });
    expect([h.values.DIMTIH, h.values.DIMTOH, h.losses]).toEqual([1, 1, []]);
    expect(with_({ fit: "both-outside" }).values.DIMATFIT).toBe(0);
    expect(with_({ fit: "arrows-outside" }).values.DIMATFIT).toBe(1);
    expect(with_({ fit: "text-outside" }).values.DIMATFIT).toBe(2);
  });

  it("⛔ prefix and suffix are DIMPOST: `prefix<>suffix`, or the bare suffix as 44 of 94 real ones", () => {
    expect(with_({ prefix: "R", suffix: " TYP" }).post).toBe("R<> TYP");
    expect(with_({ suffix: '"' }).post).toBe('"');
    expect(with_({}).post).toBe("");
  });

  it("⛔ colours: null is ByBlock; a colour its ACI", () => {
    const { values } = with_({ lineColor: "#ff0000", textColor: null });
    expect((values.DIMCLRD as { rgb: number }).rgb >>> 0).toBe(0xc3000001);
    expect((values.DIMCLRE as { rgb: number }).rgb >>> 0).toBe(0xc3000001);
    expect((values.DIMCLRT as { rgb: number }).rgb >>> 0).toBe(0xc1000000);
  });

  it("⛔ lineweights: null is ByBlock (−2); a listed width in hundredths; any other counted", () => {
    expect([with_({}).values.DIMLWD, with_({}).values.DIMLWE]).toEqual([-2, -2]);
    expect(with_({ lineweight: 0.35 }).values.DIMLWD).toBe(35);
    const odd = with_({ lineweight: 0.33 });
    expect([odd.values.DIMLWD, odd.losses]).toEqual([-2, ["dimStyleLineweight"]]);
    expect(dwgLineweightIndex(0.25)).toBe(7);
    expect(dwgLineweightIndex(0.33)).toBeNull();
  });

  it("⛔ the lengths are Draft's, and DIMSCALE and DIMLFAC 1", () => {
    const { values } = with_({ arrowSize: 3, textHeight: 4, textGap: 1, extensionOffset: 2, extensionOvershoot: 5, centerMarkSize: 6, baselineSpacing: 7 });
    expect([values.DIMASZ, values.DIMTXT, values.DIMGAP, values.DIMEXO, values.DIMEXE, values.DIMCEN, values.DIMDLI]).toEqual([3, 4, 1, 2, 5, 6, 7]);
    expect([values.DIMSCALE, values.DIMLFAC, values.DIMRND, values.DIMTOFL]).toEqual([1, 1, 0, 1]);
  });
});

describe("dwgDimensionTextAnchor — the middle, computed exactly", () => {
  const at = { x: 10, y: 20 };
  it("⛔ bottom-anchored text's middle is half its height up its own y axis", () => {
    expect(dwgDimensionTextAnchor({ at, content: "1", height: 2, rotation: 0, hAlign: "center", vAlign: "bottom" })).toEqual({
      attachment: 5,
      midpoint: { x: 10, y: 21 },
    });
  });
  it("⛔ middle-anchored text is where it is", () => {
    expect(dwgDimensionTextAnchor({ at, content: "1", height: 2, rotation: 0, hAlign: "center", vAlign: "middle" }).midpoint).toEqual(at);
  });
  it("⛔ turned a quarter, up is −x", () => {
    const m = dwgDimensionTextAnchor({ at, content: "1", height: 2, rotation: Math.PI / 2, hAlign: "center", vAlign: "bottom" }).midpoint;
    expect(m.x).toBeCloseTo(9, 12);
    expect(m.y).toBeCloseTo(20, 12);
  });
  it("⛔ two lines are one pitch taller", () => {
    const m = dwgDimensionTextAnchor({ at, content: "1\n2", height: 2, rotation: 0, hAlign: "center", vAlign: "bottom" }).midpoint;
    expect(m.y).toBeCloseTo(20 + (2 + 2 * 1.4) / 2, 12);
  });
  it("⚠ left and right keep their side: middle left 4, middle right 6 — unwitnessed, on the checklist", () => {
    expect(dwgDimensionTextAnchor({ at, content: "1", height: 2, rotation: 0, hAlign: "left", vAlign: "bottom" }).attachment).toBe(4);
    expect(dwgDimensionTextAnchor({ at, content: "1", height: 2, rotation: 0, hAlign: "right", vAlign: "bottom" }).attachment).toBe(6);
  });
});
