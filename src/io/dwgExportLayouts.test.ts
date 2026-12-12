import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync, writeFileSync } from "node:fs";
import {
  dwgFormatOf,
  readDwgBlockControl,
  readDwgBlockHeader,
  readDwgCommonEntity,
  readDwgDictionary,
  readDwgStringStream,
  type DwgObjectFormat,
} from "./convert/dwg";
import { readDwgHeaderSection } from "./convert/dwgHeaderSection";
import { dwgExportDegraded, exportDwg, hasDwgContent } from "./dwgExport";
import { importDwg } from "./dwgImport";
import {
  DWG_MODEL_LAYOUT_BODY,
  dwgIsStartingSheet,
  dwgPaperViewBody,
  dwgSheetLayoutBody,
  dwgSheetsToWrite,
  dwgViewportBody,
  dwgViewportStatus,
} from "./dwgExportLayouts";
import type { DwgViewportBody } from "./dwgLayout";
import { createDrawing } from "../engine/scene/drawing";
import { MODEL_SPACE, makeViewportFields, type ViewportEntityFields } from "../engine/scene/layout";
import type { Entity } from "../engine/scene/entity";
import { t, tPlural } from "../i18n/t";
import { DWG_LAYOUT_SAMPLE_WHEN, dwgLayoutSampleBytes, dwgLayoutSampleDrawing } from "./__fixtures__/dwgLayoutSample";
import { DwgBits } from "./convert/dwgBits";
import { dwgObjectCrcBytes } from "./convert/dwgObjectCrc";
import { dwgEntityHandleRun } from "./convert/dwgHandleWriter";
import { readDwgAcDs } from "./convert/dwgAcDs";
import { readDwgLayoutRecord, readDwgViewportBody, dwgViewportTail, type DwgRawRef } from "./dwgLayout";
import { writeDwgLayout, writeDwgViewport, DWG_TYPE_LAYOUT } from "./dwgObjectWriters";
import {
  dwgCommonVerbatim,
  dwgFixtureBytes,
  dwgObjectAt,
  dwgObjectHeadVerbatim,
  dwgRawRefs,
  firstDifferingBit,
  openDwgObjects,
  type DwgRawObject,
} from "./__fixtures__/dwgObjects";
import { describePrivate, extractPath, itPrivate, privateJson } from "../testing/privateFixtures";
const layoutsFixture = privateJson("dwg-layouts-real.json");
const viewportsFixture = privateJson("dwg-viewports-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-layouts-real.json"), extractPath("dwg-viewports-real.json")];

/**
 * ⛔⛔ **PAPER-SPACE SHEETS IN A DWG — the LAYOUT and the VIEWPORT, held to
 * the reference application's own bytes.** See `dwgLayout.ts` for the records
 * and `docs/formats/DWG_WRITER_GAPS.md` item 13 for what is written and why.
 */

const RESAVED = [
  "fixtures/dwg/refapp-resaved-blocks-AC1032.dwg",
  "fixtures/dwg/refapp-resaved-curves-AC1032.dwg",
  "fixtures/dwg/refapp-resaved-draft-sample-AC1032.dwg",
  "fixtures/dwg/refapp-resaved-draft-sample-dimensions-AC1032.dwg",
];
const LIBRARY = ["fixtures/dwg/library-final-model-AC1032.dwg", "fixtures/dwg/library-sketch-solids-AC1032.dwg"];

/**
 * Every committed LAYOUT the reference application wrote.
 *
 * ⚠ `crc` is false for the JSON extracts: `tools/dwgObjectFixture.mjs` cut
 * each object at its own size and laid them end to end, so the two bytes after
 * one are the NEXT object's first two, not its CRC. Those are compared without
 * it; the 14 cut from whole files are compared with it.
 */
interface RefappLayout {
  where: string;
  object: DwgRawObject;
  fmt: DwgObjectFormat;
  r2013: boolean;
  crc: boolean;
}
function refappLayouts(): RefappLayout[] {
  const out: RefappLayout[] = [];
  for (const path of [...RESAVED, ...LIBRARY]) {
    const o = openDwgObjects(path);
    for (const object of o.objects.values()) {
      if (object.type === DWG_TYPE_LAYOUT) {
        out.push({ where: `${path.split("/").pop()} ${object.handle.toString(16)}`, object, fmt: o.fmt, r2013: o.r2013, crc: true });
      }
    }
  }
  for (const row of layoutsFixture as unknown as { file: string; version: string; objects: string; layouts: { handle: number; at: number }[] }[]) {
    const fmt = dwgFormatOf(row.version);
    const all = dwgFixtureBytes(row.objects);
    for (const l of row.layouts) {
      out.push({
        where: `${row.file} ${l.handle.toString(16)}`,
        object: { ...dwgObjectAt(all, l.at, fmt), handle: l.handle },
        fmt,
        r2013: row.version === "AC1032" || row.version === "AC1027",
        crc: false,
      });
    }
  }
  return out;
}

/** Decode → write → compare: the whole object and (`crc`) its CRC, or where it first differs. */
function reencodeLayout(object: DwgRawObject, fmt: DwgObjectFormat, r2013: boolean, crc: boolean): string | null {
  const read = readDwgLayoutRecord(object.bytes, fmt, r2013);
  if (!read) return "the reader refused it";
  const head = dwgObjectHeadVerbatim(object.bytes, fmt, r2013);
  const refs = dwgRawRefs(object.bytes, fmt);
  const owner = refs[0]!;
  const reactorRefs = refs.slice(1, 1 + head.reactors);
  const xdic = head.xdicMissing ? null : refs[1 + head.reactors]!;
  const bytes = writeDwgLayout(
    { head, owner, reactorRefs, xdic, body: read.body, refs: read.refs },
    r2013,
  );
  const at = crc
    ? firstDifferingBit(new Uint8Array([...bytes, ...dwgObjectCrcBytes(bytes)]), object.withCrc)
    : firstDifferingBit(bytes, object.bytes);
  return at === -1 ? null : `first differs at bit ${at} of ${object.withCrc.length * 8}`;
}

describePrivate("⛔⛔ 1. LAYOUT — every committed reference-application LAYOUT re-encodes BIT FOR BIT, CRC included", PRIVATE, () => {
  const all = refappLayouts();

  it("⚠ vacuity: 22 records — the 8 the reference application made in its re-saves, 6 in the library, 8 in the corpus extract", () => {
    expect(all.length).toBe(22);
  });

  for (const { where, object, fmt, r2013, crc } of all) {
    it(`⛔ ${where}${crc ? ", CRC included" : ""}`, () => {
      expect(reencodeLayout(object, fmt, r2013, crc)).toBeNull();
    });
  }

  it("⛔⛔ the viewport count is a BL: every record's handle stream holds 8 + xdic + count references, no more", () => {
    for (const { where, object, fmt, r2013 } of all) {
      const read = readDwgLayoutRecord(object.bytes, fmt, r2013)!;
      const refs = dwgRawRefs(object.bytes, fmt);
      expect(refs.length, where).toBe(8 + (read.xdicMissing ? 0 : 1) + read.refs.viewports.length);
    }
    // ⚠ The four that list viewports, so the count is exercised above zero.
    expect(all.filter((l) => readDwgLayoutRecord(l.object.bytes, l.fmt, l.r2013)!.refs.viewports.length === 2).length).toBe(4);
  });

  it("⛔ the data-storage bit is set exactly when AcDb:AcDsPrototype_1b holds a record for the LAYOUT", () => {
    let set = 0;
    for (const path of [...RESAVED, ...LIBRARY]) {
      const o = openDwgObjects(path);
      const ds = o.section("AcDb:AcDsPrototype_1b");
      const keyed = new Set((ds ? readDwgAcDs(ds) : null)?.map((r) => r.handle) ?? []);
      for (const object of o.objects.values()) {
        if (object.type !== DWG_TYPE_LAYOUT) continue;
        const read = readDwgLayoutRecord(object.bytes, o.fmt, o.r2013)!;
        expect(read.hasDsData, `${path} ${object.handle.toString(16)}`).toBe(keyed.has(object.handle));
        if (read.hasDsData) set++;
      }
    }
    // ⚠ Both values occur: every re-save's Model (its thumbnail), and the library's.
    expect(set).toBe(6);
  });
});

/* ------------------------------------------------------------------ *
 * VIEWPORT
 * ------------------------------------------------------------------ */

const VIEWPORTS = viewportsFixture as unknown as { version: string; viewportObjects: string; viewports: { handle: number; at: number }[] };

/** One real VIEWPORT, decoded verbatim and written back. */
function reencodeViewport(object: DwgRawObject, fmt: DwgObjectFormat): string | null {
  const bits = new DwgBits(object.bytes);
  const common = dwgCommonVerbatim(bits, true);
  const theirs = readDwgCommonEntity(new DwgBits(object.bytes), fmt, true)!;
  if (theirs.refs.entmode !== common.entmode || theirs.handle !== common.handle) return "the verbatim decoder disagrees with dwg.ts";
  const body = readDwgViewportBody(bits, object.bytes, fmt);
  if (!body) return "the body reader refused it";
  const refs = dwgRawRefs(object.bytes, fmt);
  let k = 0;
  const take = (): DwgRawRef => refs[k++]!;
  const owner = common.entmode === 0 ? take() : null;
  const reactors = Array.from({ length: common.reactors }, take);
  const xdictionary = common.xdicMissing ? null : take();
  const layer = take();
  const frozenLayers = Array.from({ length: body.frozenLayerCount }, take);
  const [clipBoundary, namedUcs, baseUcs, background, visualStyle, shadePlot, sun] = Array.from({ length: 7 }, take);
  if (k !== refs.length) return `${refs.length - k} references left over`;
  const handles = dwgEntityHandleRun(
    {
      entmode: common.entmode,
      reactors: common.reactors,
      xdicMissing: common.xdicMissing,
      colorBook: false,
      ltypeFlags: common.ltypeFlags,
      plotstyleFlags: common.plotstyleFlags,
      materialFlags: common.materialFlags,
      visualStyles: common.visualStyles,
    },
    { owner, reactors, xdictionary, color: null, layer, ltype: null, material: null, plotstyle: null, visualStyles: [] },
    true,
    dwgViewportTail({ frozenLayers, clipBoundary: clipBoundary!, namedUcs: namedUcs!, baseUcs: baseUcs!, background: background!, visualStyle: visualStyle!, shadePlot: shadePlot!, sun: sun! }),
  );
  const bytes = writeDwgViewport(common, body, handles);
  // ⚠ Without the CRC — the extract has none; see `refappLayouts`.
  const at = firstDifferingBit(bytes, object.bytes);
  return at === -1 ? null : `first differs at bit ${at} of ${object.bytes.length * 8}`;
}

describePrivate("⛔⛔ 2. VIEWPORT — basement.dwg's four re-encode BIT FOR BIT", PRIVATE, () => {
  const fmt = dwgFormatOf(VIEWPORTS.version);
  const all = dwgFixtureBytes(VIEWPORTS.viewportObjects);
  it("⚠ vacuity: four, two own views and two windows, two on the active sheet and two not", () => {
    expect(VIEWPORTS.viewports.length).toBe(4);
    const entmodes = VIEWPORTS.viewports.map((v) => readDwgCommonEntity(new DwgBits(dwgObjectAt(all, v.at, fmt).bytes), fmt, true)!.refs.entmode);
    expect(entmodes.sort()).toEqual([0, 0, 1, 1]);
  });
  for (const v of VIEWPORTS.viewports) {
    it(`⛔ ${v.handle.toString(16)}`, () => {
      expect(reencodeViewport({ ...dwgObjectAt(all, v.at, fmt), handle: v.handle }, fmt)).toBeNull();
    });
  }
});

/* ------------------------------------------------------------------ *
 * 3. What Draft does not choose is the reference application's own
 * ------------------------------------------------------------------ */

describe("⛔⛔ 3. every field Draft does not choose is the reference application's own, for a sheet it CREATED", () => {
  /**
   * The `Model` and `Layout1` the reference application made in each of its
   * four re-saves of Draft's DWGs.
   */
  const fresh = RESAVED.map((path) => {
    const o = openDwgObjects(path);
    const all = [...o.objects.values()].filter((x) => x.type === DWG_TYPE_LAYOUT).map((x) => readDwgLayoutRecord(x.bytes, o.fmt, o.r2013)!);
    return { model: all.find((l) => l.body.name === "Model")!, sheet: all.find((l) => l.body.name === "Layout1")! };
  });

  it("⚠ the four re-saves agree with each other on every field of both, so there is ONE answer to copy", () => {
    for (const f of fresh.slice(1)) {
      expect(f.model.body).toEqual(fresh[0]!.model.body);
      expect(f.sheet.body).toEqual(fresh[0]!.sheet.body);
    }
  });

  it("⛔ Model's body is the reference application's, every field", () => {
    expect(DWG_MODEL_LAYOUT_BODY).toEqual(fresh[0]!.model.body);
  });

  it("⛔ a sheet's body is the reference application's but for the name, tab, limits and extents Draft states", () => {
    const ours = dwgSheetLayoutBody("Layout1", 1, { width: 1, height: 1 }, { min: [0, 0, 0], max: [1, 1, 0] });
    const theirs = fresh[0]!.sheet.body;
    const drop = ({ limitsMin, limitsMax, extentsMin, extentsMax, ...rest }: typeof ours) => {
      void limitsMin, void limitsMax, void extentsMin, void extentsMax;
      return rest;
    };
    expect(drop(ours)).toEqual(drop(theirs));
  });

  it("⛔ the references the reference application gave its fresh layouts: plot view 5:0, visual style 4:0, UCS 5:0 and 5:0, no viewports", () => {
    for (const f of fresh) {
      for (const l of [f.model, f.sheet]) {
        expect([l.refs.plotView, l.refs.visualStyle, l.refs.baseUcs, l.refs.namedUcs]).toEqual([
          { code: 5, value: 0 },
          { code: 4, value: 0 },
          { code: 5, value: 0 },
          { code: 5, value: 0 },
        ]);
        expect(l.refs.viewports).toEqual([]);
        expect([l.reactors, l.xdicMissing]).toEqual([1, true]);
      }
      expect(f.sheet.refs.lastActiveViewport).toEqual({ code: 4, value: 0 });
    }
  });

  itPrivate("⛔ the VIEWPORT fields Draft does not hold are the corpus's — the same on all four", PRIVATE, () => {
    const fmt = dwgFormatOf(VIEWPORTS.version);
    const all = dwgFixtureBytes(VIEWPORTS.viewportObjects);
    const ours = dwgViewportBody(makeViewportFields({ x: 1, y: 1 }, 2, 2, { target: { x: 0, y: 0 }, scale: 1 }) as ViewportEntityFields);
    const fixed = (b: DwgViewportBody) => {
      const { center, width, height, viewHeight, viewCenter, statusFlags, ...rest } = b;
      void center, void width, void height, void viewHeight, void viewCenter, void statusFlags;
      return rest;
    };
    for (const v of VIEWPORTS.viewports) {
      const o = dwgObjectAt(all, v.at, fmt);
      const bits = new DwgBits(o.bytes);
      dwgCommonVerbatim(bits, true);
      expect(fixed(readDwgViewportBody(bits, o.bytes, fmt)!)).toEqual(fixed(ours));
    }
  });

  it("⛔ the status words: a window the corpus's 0x88020, the paper's own view 0xC8020", () => {
    expect(dwgViewportStatus({ locked: false, on: true })).toBe(0x88020);
    expect(dwgPaperViewBody({ width: 36, height: 24 }).statusFlags).toBe(0xc8020);
    expect(dwgViewportStatus({ locked: true, on: true })).toBe(0x88020 | 0x4000);
    expect(dwgViewportStatus({ locked: false, on: false })).toBe(0x88020 | 0x20000);
  });
});

/* ------------------------------------------------------------------ *
 * 4. The sample, structurally
 * ------------------------------------------------------------------ */

const sampleBytes = dwgLayoutSampleBytes();
const sample = openDwgObjects(sampleBytes);
const sampleResult = exportDwg(dwgLayoutSampleDrawing(), { now: DWG_LAYOUT_SAMPLE_WHEN, unit: "inches" });

/** A LAYOUT of the sample, by its name. */
const sampleLayout = (name: string) => {
  for (const o of sample.objects.values()) {
    if (o.type !== DWG_TYPE_LAYOUT) continue;
    const r = readDwgLayoutRecord(o.bytes, sample.fmt, sample.r2013)!;
    if (r.body.name === name) return r;
  }
  throw new Error(`no LAYOUT ${name}`);
};

describe("⛔⛔ 4. the sample's sheets, as the reference application lays its own out", () => {
  it("⚠ vacuity: three sheets written, six of the drafter's objects on them, one window refused", () => {
    expect(sampleResult.sheets).toBe(3);
    expect(sampleResult.sheetEntities).toBe(6);
    expect(Object.fromEntries(sampleResult.skipped)).toEqual({ viewportBoundary: 1 });
    expect(sampleResult.omitted).not.toContain("layouts");
  });

  it("⛔ Model's LAYOUT at 34 and the first sheet's at 38 — the gaps in the fixed handles, so nothing else moves", () => {
    expect(sampleLayout("Model").handle).toBe(34);
    expect(sampleLayout("A-101").handle).toBe(38);
    expect(sampleLayout("Model").refs.paperSpaceBlock).toEqual({ code: 4, value: 31 });
    expect(sampleLayout("A-101").refs.paperSpaceBlock).toEqual({ code: 4, value: 35 });
  });

  it("⛔ every LAYOUT is owned by ACAD_LAYOUT and lists it as its one reactor, `4:1a` twice, as all 22 measured", () => {
    for (const name of ["Model", "A-101", "A-102", "Cover"]) {
      const l = sampleLayout(name);
      const refs = dwgRawRefs(sample.objects.get(l.handle)!.bytes, sample.fmt);
      expect(refs.slice(0, 2), name).toEqual([
        { code: 4, value: 26 },
        { code: 4, value: 26 },
      ]);
      expect(l.hasDsData, name).toBe(false);
    }
  });

  it("⛔ the tabs: names, order 0–3, and each sheet's paper as its limits", () => {
    expect(["Model", "A-101", "A-102", "Cover"].map((n) => sampleLayout(n).body.tabOrder)).toEqual([0, 1, 2, 3]);
    expect(sampleLayout("A-101").body.limitsMax).toEqual([36, 24]);
    expect(sampleLayout("A-102").body.limitsMax).toEqual([17, 11]);
    expect(sampleLayout("Cover").body.limitsMax).toEqual([11, 8.5]);
    for (const n of ["A-101", "A-102", "Cover"]) expect(sampleLayout(n).body.limitsMin).toEqual([0, 0]);
  });

  it("⛔ ACAD_LAYOUT names all four, in name order, soft owners", () => {
    const dict = sample.objects.get(26)!;
    expect([...readDwgDictionary(dict.bytes, sample.fmt, true)!.entries.keys()]).toEqual(["A-101", "A-102", "Cover", "Model"]);
    expect(dwgRawRefs(dict.bytes, sample.fmt).slice(1).map((r) => r.code)).toEqual([2, 2, 2, 2]);
  });

  it("⛔⛔ every sheet's header is `*Paper_Space`, and only the non-active BLOCKs are numbered", () => {
    const headers = [...sample.objects.values()]
      .filter((o) => o.type === 0x31)
      .map((o) => readDwgBlockHeader(o.bytes, sample.fmt, true)!)
      .filter((h) => h.header.name.startsWith("*Paper"));
    expect(headers.map((h) => h.header.name)).toEqual(["*Paper_Space", "*Paper_Space", "*Paper_Space"]);
    const blockNames = [sampleLayout("A-101"), sampleLayout("A-102"), sampleLayout("Cover")].map((l) => {
      const header = sample.objects.get(l.refs.paperSpaceBlock.value)!;
      const block = dwgRawRefs(header.bytes, sample.fmt)[2]!.value;
      return readDwgStringStream(sample.objects.get(block)!.bytes, sample.fmt)!.tu();
    });
    expect(blockNames).toEqual(["*Paper_Space", "*Paper_Space0", "*Paper_Space1"]);
  });

  it("⛔ BLOCK CONTROL: the non-active headers counted first, the active one trailing", () => {
    const ctl = readDwgBlockControl(sample.objects.get(1)!.bytes, sample.fmt, true)!;
    expect(ctl.paperSpace).toBe(35);
    const refs = dwgRawRefs(sample.objects.get(1)!.bytes, sample.fmt);
    const a102 = sampleLayout("A-102").refs.paperSpaceBlock.value;
    const cover = sampleLayout("Cover").refs.paperSpaceBlock.value;
    expect(refs.slice(1, 3)).toEqual([
      { code: 2, value: a102 },
      { code: 2, value: cover },
    ]);
    expect(refs.slice(-2)).toEqual([
      { code: 3, value: 31 },
      { code: 3, value: 35 },
    ]);
  });

  it("⛔ a non-active sheet: header, LAYOUT, BLOCK, ENDBLK in that order; BLOCK and ENDBLK entmode 0, owned `12:2` and `12:3`", () => {
    const l = sampleLayout("A-102");
    const header = l.refs.paperSpaceBlock.value;
    expect(l.handle).toBe(header + 1);
    for (const [self, offset] of [[header + 2, 2], [header + 3, 3]] as const) {
      const o = sample.objects.get(self)!;
      expect(readDwgCommonEntity(new DwgBits(o.bytes), sample.fmt, true)!.refs.entmode).toBe(0);
      expect(dwgRawRefs(o.bytes, sample.fmt)[0]).toEqual({ code: 12, value: offset });
    }
  });

  it("⛔⛔ the active sheet's objects are entmode 1 with no owner; a non-active sheet's entmode 0 naming its header", () => {
    const activeOwned = dwgRawRefs(sample.objects.get(35)!.bytes, sample.fmt).slice(3, -2).map((r) => r.value);
    expect(activeOwned.length).toBe(5); // own view, border, title, two windows
    for (const h of activeOwned) expect(readDwgCommonEntity(new DwgBits(sample.objects.get(h)!.bytes), sample.fmt, true)!.refs.entmode).toBe(1);
    const a102 = sampleLayout("A-102").refs.paperSpaceBlock.value;
    const owned = dwgRawRefs(sample.objects.get(a102)!.bytes, sample.fmt).slice(3, -2).map((r) => r.value);
    expect(owned.length).toBe(3); // own view, border, the window that is off
    for (const h of owned) {
      const o = sample.objects.get(h)!;
      expect(readDwgCommonEntity(new DwgBits(o.bytes), sample.fmt, true)!.refs.entmode).toBe(0);
      const owner = dwgRawRefs(o.bytes, sample.fmt)[0]!;
      expect(owner.code === 12 ? h - owner.value : owner.value).toBe(a102);
    }
  });

  it("⛔ the paper's own view first: layer 0, 0xC8020, its view its rectangle — and the LAYOUT names it, then the windows", () => {
    for (const name of ["A-101", "A-102"]) {
      const l = sampleLayout(name);
      const own = l.refs.lastActiveViewport.value;
      expect(l.refs.viewports[0]!.value, name).toBe(own);
      const o = sample.objects.get(own)!;
      const bits = new DwgBits(o.bytes);
      dwgCommonVerbatim(bits, true);
      const body = readDwgViewportBody(bits, o.bytes, sample.fmt)!;
      expect(body.statusFlags).toBe(0xc8020);
      expect([body.viewCenter[0], body.viewCenter[1], body.viewHeight]).toEqual([body.center[0], body.center[1], body.height]);
      const header = sample.objects.get(l.refs.paperSpaceBlock.value)!;
      expect(dwgRawRefs(header.bytes, sample.fmt)[3]!.value, "first in the owned list").toBe(own);
    }
    expect(sampleLayout("A-101").refs.viewports.length).toBe(3);
    expect(sampleLayout("Cover").refs.viewports).toEqual([]);
    expect(sampleLayout("Cover").refs.lastActiveViewport).toEqual({ code: 4, value: 0 });
  });

  it("⛔ the header's paper space is the first sheet's: PLIMMIN/PLIMMAX its limits, PEXTMIN/PEXTMAX its extents", () => {
    const v = readDwgHeaderSection(sample.section("AcDb:Header")!, "AC1032").section.values;
    const l = sampleLayout("A-101");
    expect(v.PLIMMIN).toEqual([...l.body.limitsMin]);
    expect(v.PLIMMAX).toEqual([...l.body.limitsMax]);
    expect(v.PEXTMIN).toEqual([...l.body.extentsMin]);
    expect(v.PEXTMAX).toEqual([...l.body.extentsMax]);
    expect(v.PLIMMAX).toEqual([36, 24]);
  });
});

/* ------------------------------------------------------------------ *
 * 5. Round trip through Draft's own reader
 * ------------------------------------------------------------------ */

describe("⛔⛔ 5. the sheets come back through importDwg — every field written, exactly", () => {
  let n = 0;
  const back = importDwg(sampleBytes, () => `r${++n}`)!;
  const source = dwgLayoutSampleDrawing();

  it("⛔ the sheets, in tab order, with their papers — exactly", () => {
    expect(back.layouts.map((l) => [l.name, l.paper.width, l.paper.height])).toEqual(
      source.layouts().map((l) => [l.name, l.paper.width, l.paper.height]),
    );
  });

  it("⛔ each sheet's objects, by type, in order — the refused window absent, the own views not drafter's windows", () => {
    expect(back.layouts.map((l) => l.entities.map((e) => e.type))).toEqual([
      ["polyline", "text", "viewport", "viewport"],
      ["polyline", "viewport"],
      [],
    ]);
  });

  it("⛔ every viewport field — centre, size, target, scale, locked, on — exactly as written", () => {
    const fields = (e: Entity) => {
      const v = e as ViewportEntityFields & Entity;
      return [v.center.x, v.center.y, v.width, v.height, v.target.x, v.target.y, v.scale, v.locked, v.on];
    };
    const wrote = source
      .layouts()
      .flatMap((l) => [...l.space.all()])
      .filter((e) => e.type === "viewport" && !(e as ViewportEntityFields).boundary)
      .map(fields);
    const read = back.layouts.flatMap((l) => l.entities).filter((e) => e.type === "viewport").map(fields);
    expect(read).toEqual(wrote);
    // ⚠ Vacuity: the three states are all present — plain, locked, off.
    expect(read.map((r) => [r[7], r[8]])).toEqual([[false, true], [true, true], [false, false]]);
  });

  it("⛔ the sheets' own geometry, exactly", () => {
    const border = back.layouts[1]!.entities[0] as Extract<Entity, { type: "polyline" }>;
    expect(border.vertices.map((v) => [v.x, v.y])).toEqual([
      [0.25, 0.25],
      [16.75, 0.25],
      [16.75, 10.75],
      [0.25, 10.75],
    ]);
    const title = back.layouts[0]!.entities[1] as Extract<Entity, { type: "text" }>;
    expect([title.content, title.at.x, title.at.y, title.height]).toEqual(["PLAN", 26, 1.5, 0.5]);
  });

  it("⚠ the reader found nothing it did not read — no unmapped type a drafter would be told of, nothing unreadable", () => {
    expect(back.unreadable).toBe(0);
    // ⚠ 0x52 LAYOUT is read through `layouts`; the rest are the writer's
    // structural objects, as in every Draft DWG.
    expect([...back.unmapped.keys()].filter((t) => t === 0x22 || t === 0x1d)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * 6. Which sheets go out, and every refusal said
 * ------------------------------------------------------------------ */

describe("⛔⛔ 6. which sheets go out — all or none — and what is refused is said", () => {
  it("⛔ `dwgIsStartingSheet` is exactly the sheet `createDrawing` makes — so the two cannot drift", () => {
    expect(dwgIsStartingSheet(createDrawing().layouts())).toBe(true);
    const renamed = createDrawing();
    renamed.renameLayout(renamed.layouts()[0]!.id, "Plan");
    expect(dwgIsStartingSheet(renamed.layouts())).toBe(false);
  });

  it("⛔ only the untouched starting sheet: nothing written, nothing said — the file every Draft DWG always was", () => {
    const d = createDrawing();
    d.add({ id: "l", type: "line", layerId: "0", a: { x: 0, y: 0 }, b: { x: 1, y: 1 } } as Entity);
    const r = exportDwg(d, { now: DWG_LAYOUT_SAMPLE_WHEN });
    expect([r.sheets, r.skipped.get("sheetsEmpty")]).toEqual([0, undefined]);
    expect(r.omitted).toContain("layouts");
    expect([...openDwgObjects(r.bytes!).objects.values()].filter((o) => o.type === DWG_TYPE_LAYOUT)).toEqual([]);
  });

  it("⛔ empty sheets that are anything else: not written, and COUNTED", () => {
    const d = createDrawing();
    d.add({ id: "l", type: "line", layerId: "0", a: { x: 0, y: 0 }, b: { x: 1, y: 1 } } as Entity);
    d.addLayout("Elevations", { width: 17, height: 11 });
    const r = exportDwg(d, { now: DWG_LAYOUT_SAMPLE_WHEN });
    expect([r.sheets, r.skipped.get("sheetsEmpty")]).toEqual([0, 2]);
    expect(dwgExportDegraded(r)).toContain(tPlural("dwgExport.degraded.sheetsEmpty", 2, { count: 2 }));
    expect(dwgSheetsToWrite(d.layouts())).toEqual({ write: false, emptyDropped: 2 });
  });

  it("⛔ a drawing whose only work is on a sheet is content, and the pre-dialog check agrees", () => {
    const d = createDrawing();
    d.setActiveSpace(d.layouts()[0]!.id);
    d.add({ id: "l", type: "line", layerId: "0", a: { x: 0, y: 0 }, b: { x: 1, y: 1 } } as Entity);
    d.setActiveSpace(MODEL_SPACE);
    expect(hasDwgContent(d)).toBe(true);
    const r = exportDwg(d, { now: DWG_LAYOUT_SAMPLE_WHEN });
    expect([r.entities, r.sheets, r.sheetEntities]).toEqual([0, 1, 1]);
  });

  it("⛔ each refused viewport is not written, and named by its reason", () => {
    const d = createDrawing();
    const sheet = d.layouts()[0]!;
    d.setActiveSpace(sheet.id);
    const vp = (id: string, opts: Parameters<typeof makeViewportFields>[3]) =>
      d.add({ id, layerId: "0", ...makeViewportFields({ x: 5, y: 5 }, 4, 4, opts) } as Entity);
    vp("b", { boundary: [{ x: 3, y: 3 }, { x: 7, y: 3 }, { x: 5, y: 7 }] });
    vp("v", { view: { azimuth: 1, elevation: 0.5 } });
    vp("o", { layerOverrides: { "0": { frozen: true } } as never });
    vp("z", { scale: 0 });
    d.setActiveSpace(MODEL_SPACE);
    const r = exportDwg(d, { now: DWG_LAYOUT_SAMPLE_WHEN });
    expect(Object.fromEntries(r.skipped)).toEqual({ viewportBoundary: 1, viewportView: 1, viewportOverrides: 1, viewportEmpty: 1 });
    expect(r.sheetEntities).toBe(0);
    const lines = dwgExportDegraded(r);
    for (const key of ["viewportBoundary", "viewportView", "viewportOverrides", "viewportEmpty"] as const) {
      expect(lines).toContain(tPlural(`dwgExport.degraded.${key}`, 1, { count: 1 }));
    }
    // ⚠ And a sheet with no window carries no own view.
    expect(openDwgObjects(r.bytes!).objects.size).toBeGreaterThan(0);
    expect([...openDwgObjects(r.bytes!).objects.values()].filter((o) => o.type === 0x22)).toEqual([]);
  });

  it("⛔ a viewport in MODEL space is unsupported, as it always was — a DWG has no such entity", () => {
    const d = createDrawing();
    d.add({ id: "v", layerId: "0", ...makeViewportFields({ x: 5, y: 5 }, 4, 4) } as Entity);
    expect(exportDwg(d, { now: DWG_LAYOUT_SAMPLE_WHEN }).unsupported.get("viewport")).toBe(1);
  });

  it("⛔ a name a layout cannot hold is cleaned and counted; `Model` is the model tab's", () => {
    const d = createDrawing();
    d.renameLayout(d.layouts()[0]!.id, "Model");
    d.addLayout("A/B", { width: 1, height: 1 });
    d.setActiveSpace(d.layouts()[1]!.id);
    d.add({ id: "l", type: "line", layerId: "0", a: { x: 0, y: 0 }, b: { x: 1, y: 1 } } as Entity);
    d.setActiveSpace(MODEL_SPACE);
    const r = exportDwg(d, { now: DWG_LAYOUT_SAMPLE_WHEN });
    expect(r.approximated.get("layoutRenamed")).toBe(2);
    let k = 0;
    expect(importDwg(r.bytes!, () => `x${++k}`)!.layouts.map((l) => l.name)).toEqual(["Model_2", "A_B"]);
  });

  it("⛔ a sheet's own page setup, plot settings or plot style table: counted, per sheet", () => {
    const d = dwgLayoutSampleDrawing();
    d.layouts()[0]!.plotStyleTable = "monochrome.ctb";
    d.layouts()[1]!.pageSetup = "Issue";
    const r = exportDwg(d, { now: DWG_LAYOUT_SAMPLE_WHEN });
    expect(r.approximated.get("layoutPlotSettings")).toBe(2);
    expect(dwgExportDegraded(r)).toContain(tPlural("dwgExport.degraded.layoutPlotSettings", 2, { count: 2 }));
  });
});

/* ------------------------------------------------------------------ *
 * 7. The sample opened in the reference application
 * ------------------------------------------------------------------ */

describe("⚠ the sample opened in the reference application — docs/formats/DWG_WRITER_GAPS.md item 13", () => {
  it("⚠ writes the sample when asked, and says what it refused and what a DWG from Draft is", () => {
    // @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
    const path = process.env.DWG_EXPORT_LAYOUTS_SAMPLE as string | undefined;
    if (path) writeFileSync(path, sampleBytes);
    expect(dwgExportDegraded(sampleResult)).toEqual([
      tPlural("dwgExport.degraded.viewportBoundary", 1, { count: 1 }),
      t("dwgExport.degraded.drawingContents"),
    ]);
  });

  it("⛔⛔ the committed sample is what this writer produces today, byte for byte", () => {
    let onDisk: Uint8Array;
    try {
      onDisk = new Uint8Array(readFileSync("samples/draft-written-layouts-AC1032.dwg"));
    } catch {
      throw new Error(
        "samples/draft-written-layouts-AC1032.dwg is missing — regenerate it with " +
          "DWG_EXPORT_LAYOUTS_SAMPLE=samples/draft-written-layouts-AC1032.dwg " +
          "npx vitest run src/io/dwgExportLayouts.test.ts and commit it.",
      );
    }
    expect(onDisk.length, "the committed sheets sample is stale — regenerate it, and say what changed").toBe(sampleBytes.length);
    expect(firstDifferingBit(onDisk, sampleBytes), "the committed sheets sample first differs at this bit").toBe(-1);
  });
});
