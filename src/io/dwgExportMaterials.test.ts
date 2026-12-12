import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync, writeFileSync } from "node:fs";
import {
  dwgFormatOf,
  dwgIsR2013Plus,
  readDwgDictionary,
  readDwgObjectHead,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgEntryName,
  type DwgObjectFormat,
} from "./convert/dwg";
import { DwgBits } from "./convert/dwgBits";
import { openDwgSections } from "./convert/dwgR2007";
import { readDwgHeaderSection } from "./convert/dwgHeaderSection";
import { writeDwgClasses, type DwgClassRecord } from "./convert/dwgClassesWriter";
import { dwgHandleRefTo } from "./convert/dwgHandleWriter";
import { readDwgMaterial } from "./dwgMaterial";
import {
  ACAD_MAP_CHANNELS,
  IDENTITY16,
  acadMaterialDefaults,
  materialFromAcad,
  type AcadMaterial,
  type MaterialLoss,
} from "./acadMaterial";
import {
  DWG_MATERIAL_CLASS,
  DWG_TILE_ITEMS,
  dwgReservedMaterial,
  planDwgMaterials,
  wholeDwgMaterial,
  type WholeDwgMaterial,
} from "./dwgExportMaterials";
import { writeDwgDictionary, writeDwgMaterial, writeDwgXRecord } from "./dwgObjectWriters";
import { dwgExportDegraded, exportDwg } from "./dwgExport";
import { importDwg, type DwgImportResult } from "./dwgImport";
import { createDrawing, type Drawing } from "../engine/scene/drawing";
import { newMaterial } from "../engine/scene/materialEdit";
import type { Material } from "../engine/scene/material";
import type { EntityId } from "../engine/scene/entity";
import { loadKernel } from "../engine/scene/boolean";
import { t, tPlural } from "../i18n/t";
import { materialLossList } from "./acadMaterial";
import {
  ACAD_GLOBAL_MAP_SCALE,
  DWG_MATERIAL_SAMPLE_WHEN,
  dwgMaterialSampleAcad,
  dwgMaterialSampleBytes,
  dwgMaterialSampleDrawing,
  dwgLayerMaterialSampleBytes,
  dwgLayerMaterialSampleDrawing,
} from "./__fixtures__/dwgMaterialSample";
import { beforeAll } from "vitest";
import { itPrivate, privatePath } from "../testing/privateFixtures";

/**
 * ⛔⛔ MAT-6 — DWG MATERIALS, WRITTEN (`dwgExportMaterials.ts`).
 *
 * Three oracles, none of them Draft's own writer:
 *
 * 1. **The reference application's bytes.** Every object the export writes for
 *    a material — the MATERIAL, its extension dictionary, its `*TILE`
 *    XRECORDs, the `ACAD_MATERIAL` dictionary — is re-encoded from the
 *    reference application's own objects in the fixtures and compared BIT FOR
 *    BIT, so each writer is held to a real file before the exporter uses it.
 * 2. **The reference application's STRUCTURE.** The relations around the
 *    objects — who owns whom, by which reference code, which dictionary order,
 *    which header variables and LAYER handles name which material, which maps
 *    get a TILE — are measured off all seven R2007+ fixtures and the export is
 *    held to the same description, field for field. ⚠ Six of the seven are in
 *    the repository; the seventh, the library's 2007 save, is in the PRIVATE
 *    ROOT since 2026-10-18 (`fixtures/dwg/PROVENANCE.md`), so each check that
 *    walked all seven walks the six and has an `itPrivate` twin for the 2007
 *    save, which runs where the root is. Without it, no R2007 MATERIAL is
 *    compared here at all: the six are all AC1032.
 * 3. **Draft's own DWG reader**, for the round trip: every field written
 *    reads back exactly — `readDwgMaterial` on each object, and `importDwg` on
 *    the whole file.
 *
 * ⚠ What none of them can say is whether the reference application accepts
 * the file. That is `docs/formats/DWG_WRITER_GAPS.md` item 12, which only a run in it can answer.
 */

beforeAll(async () => {
  await loadKernel();
}, 120_000);

const REFAPP_OWN = "fixtures/dwg/library-sketch-solids-AC1032.dwg";
const RESAVED = [
  "fixtures/dwg/refapp-resaved-blocks-AC1032.dwg",
  "fixtures/dwg/refapp-resaved-curves-AC1032.dwg",
  "fixtures/dwg/refapp-resaved-draft-sample-AC1032.dwg",
  "fixtures/dwg/refapp-resaved-draft-sample-dimensions-AC1032.dwg",
];
/** The six R2007+ fixtures in the repository — all AC1032. */
const R2007_PLUS = [REFAPP_OWN, "fixtures/dwg/library-final-model-AC1032.dwg", ...RESAVED];
/** ⚠ The seventh, the library's 2007 save: private root only — see the header. */
const LIBRARY_2007 = privatePath("library/library-sketch-AC1021.dwg");

/* ------------------------------------------------------------------ *
 * The instrument: a DWG opened down to its raw handle references
 * ------------------------------------------------------------------ */

interface RawRef {
  code: number;
  value: number;
}

interface RawObject {
  handle: number;
  type: number;
  bytes: Uint8Array;
  eed: { appHandleCode: number; appHandle: number; data: number[] }[];
  reactors: number;
  xdicMissing: boolean;
  /** Every reference in the handle stream, raw — code and value as spelled. */
  refs: RawRef[];
}

interface Opened {
  fmt: DwgObjectFormat;
  r2013: boolean;
  classes: (DwgClassRecord & { appName: string })[];
  classSection: Uint8Array;
  handles: Record<string, { code: number; value: number }>;
  objectHandles: number[];
  object(handle: number): RawObject;
  dictionary(handle: number): Map<string, number>;
}

const openedCache = new Map<string, Opened>();

function open(source: string | Uint8Array): Opened {
  const key = typeof source === "string" ? source : "";
  if (key && openedCache.has(key)) return openedCache.get(key)!;
  const c = openDwgSections(typeof source === "string" ? new Uint8Array(readFileSync(source)) : source)!;
  const objects = c.section("AcDb:AcDbObjects")!;
  const map = readDwgObjectMap(c.section("AcDb:Handles")!)!;
  const fmt = dwgFormatOf(c.version);
  const r2013 = dwgIsR2013Plus(c.version);
  const offsets = new Map(map.map((r) => [r.handle, r.offset]));
  const bytesOf = (h: number): Uint8Array => {
    const at = offsets.get(h);
    if (at === undefined) throw new Error(`no object ${h.toString(16)}`);
    const p = readDwgObjectPreamble(objects, at, fmt)!;
    // ⚠ The object exactly: its MS, its MC and `size` bytes — what a writer returns.
    const probe = new DwgBits(objects.subarray(at));
    probe.ms();
    const msBytes = probe.position / 8;
    const mc = fmt.r2010 ? (() => (probe.mc(), probe.position / 8 - msBytes))() : 0;
    return objects.subarray(at, at + msBytes + mc + p.size);
  };
  const classSection = c.section("AcDb:Classes")!;
  const opened: Opened = {
    fmt,
    r2013,
    classes: decodeClasses(classSection, c.version).rows,
    classSection,
    handles: readDwgHeaderSection(c.section("AcDb:Header")!, c.version).section.handles,
    objectHandles: map.map((r) => r.handle),
    object(handle) {
      const bytes = bytesOf(handle);
      const bits = new DwgBits(bytes);
      const head = readDwgObjectHead(bits, fmt)!;
      bits.handle();
      const eed: RawObject["eed"] = [];
      for (let len = bits.bs(); len !== 0; len = bits.bs()) {
        const app = bits.handle();
        const data: number[] = [];
        for (let k = 0; k < len; k++) data.push(bits.rc());
        eed.push({ appHandleCode: app.code, appHandle: app.value, data });
      }
      const reactors = bits.bl();
      const xdicMissing = bits.b() === 1;
      const hb = new DwgBits(bytes);
      hb.position = head.handlesAt;
      const refs: RawRef[] = [];
      // ⚠ To the stream's end, less the byte-padding a reference cannot fit in.
      while (hb.position + 8 <= head.objectEnd) {
        const r = hb.handle();
        refs.push({ code: r.code, value: r.value });
      }
      return { handle, type: head.type, bytes, eed, reactors, xdicMissing, refs };
    },
    dictionary(handle) {
      return readDwgDictionary(bytesOf(handle), fmt, r2013)!.entries;
    },
  };
  if (key) openedCache.set(key, opened);
  return opened;
}

/** §5.8's class section, every field — the instrument `dwgClassesWriter.test.ts` uses. */
function decodeClasses(section: Uint8Array, version: string) {
  const head = new DwgBits(section);
  head.position = 16 * 8;
  head.rl();
  if (version !== "AC1021") head.rl();
  const areaBits = head.rl();
  const max = head.bl();
  head.b();
  const partial = [];
  for (let i = 0; i < max - 499; i++) {
    partial.push({
      number: head.bs(),
      proxyFlags: head.bs(),
      wasAZombie: head.b() === 1,
      itemClassId: head.bs(),
      numObjects: head.bl(),
      dwgVersion: head.bl(),
      maintenanceVersion: head.bl(),
      unknown1: head.bl(),
      unknown2: head.bl(),
    });
  }
  const rows = partial.map((r) => ({ ...r, appName: head.tu(), cppClassName: head.tu(), dxfName: head.tu() }));
  return { rows, streamEnd: head.position, areaBits };
}

/** A reference resolved to the handle it names, from the object at `self`. */
function target(r: RawRef, self: number): number {
  return r.code === 6 ? self + 1
    : r.code === 8 ? self - 1
    : r.code === 0xa ? self + r.value
    : r.code === 0xc ? self - r.value
    : r.value;
}

/** How a reference is SPELLED, relative to the spelling `dwgHandleRefTo` would choose. */
const spelledShortest = (r: RawRef, self: number, absoluteCode: number): boolean => {
  const want = dwgHandleRefTo(target(r, self), self, absoluteCode, true);
  return want.code === r.code && want.value === r.value;
};

const isScaled = (m: AcadMaterial, c: (typeof ACAD_MAP_CHANNELS)[number]): boolean =>
  !!m.maps[c]?.matrix && !m.maps[c]!.matrix!.every((v, i) => v === IDENTITY16[i]);

/* ------------------------------------------------------------------ *
 * How the reference application structures its materials, as one description
 * ------------------------------------------------------------------ */

/**
 * Everything about a file's materials that is a RELATION rather than a value —
 * the same description for the reference application's files and for Draft's,
 * so one `toEqual` compares them. ⚠ Handles are replaced by what they name.
 */
function materialStructure(o: Opened) {
  const root = o.handles.DICT_NAMED_OBJECTS!.value;
  const rootObject = o.object(root);
  const rootNames = [...o.dictionary(root).keys()];
  const dictHandle = o.dictionary(root).get("ACAD_MATERIAL")!;
  const rootEntryCode = rootObject.refs.slice(1 + rootObject.reactors + (rootObject.xdicMissing ? 0 : 1))[
    rootNames.indexOf("ACAD_MATERIAL")
  ]!.code;
  const dict = o.object(dictHandle);
  const entries = o.dictionary(dictHandle);
  const names = [...entries.keys()];
  const byName = new Map([...entries].map(([n, h]) => [h, n]));
  const classRow = o.classes.find((c) => c.dxfName === "MATERIAL")!;
  const materials = [...entries].map(([name, h]) => {
    const m = o.object(h);
    const read = readDwgMaterial(m.bytes, o.fmt, o.r2013)!;
    const scaled = ACAD_MAP_CHANNELS.filter((c) => isScaled(read.material, c)).sort();
    let tiles: string[] = [];
    let xdic: unknown = null;
    if (!m.xdicMissing) {
      const xh = target(m.refs[1 + m.reactors]!, h);
      const x = o.object(xh);
      const xEntries = o.dictionary(xh);
      tiles = [...xEntries.keys()].filter((k) => k !== "FBXASSET");
      const xd = new DwgBits(x.bytes);
      readDwgObjectHead(xd, o.fmt);
      xd.handle();
      xd.bs();
      xd.bl();
      xd.b();
      if (o.r2013) xd.b();
      xd.bl();
      const cloning = xd.bs();
      const hardOwner = xd.rc();
      xdic = {
        refCode: m.refs[1 + m.reactors]!.code,
        ownerIsMaterial: target(x.refs[0]!, xh) === h,
        ownerShortest: spelledShortest(x.refs[0]!, xh, 4),
        reactors: x.reactors,
        cloning,
        hardOwner,
        entriesSorted: isSorted([...xEntries.keys()]),
        // ⚠ The `FBXASSET` entry two re-saves add is not a TILE and is not written.
        entryCodes: [...new Set(x.refs.slice(1).filter((_, i) => [...xEntries.keys()][i] !== "FBXASSET").map((r) => r.code))],
        records: tiles.map((k) => {
          const rh = xEntries.get(k)!;
          const r = o.object(rh);
          const rb = new DwgBits(r.bytes);
          readDwgObjectHead(rb, o.fmt);
          rb.handle();
          rb.bs();
          rb.bl();
          rb.b();
          if (o.r2013) rb.b();
          const n = rb.bl();
          const data: number[] = [];
          for (let k2 = 0; k2 < n; k2++) data.push(rb.rc());
          return {
            type: r.type,
            data: data.join(","),
            cloning: rb.bs(),
            ownerIsXdic: target(r.refs[0]!, rh) === xh,
            ownerShortest: spelledShortest(r.refs[0]!, rh, 4),
            reactors: r.refs.slice(1, 1 + r.reactors).map((q) => `${q.code}:${q.value === xh ? "xdic" : q.value}`),
            xdicMissing: r.xdicMissing,
          };
        }),
      };
    }
    return {
      name,
      tilesAreScaledMaps: [...tiles].map((k) => k.replace("TILE", "").toLowerCase()).sort().join() === scaled.join(),
      ownerIsDictionary: target(m.refs[0]!, h) === dictHandle,
      ownerShortest: spelledShortest(m.refs[0]!, h, 4),
      reactors: m.refs.slice(1, 1 + m.reactors).map((q) => `${q.code}:${q.value === dictHandle ? "dict" : q.value}`),
      xdic: xdic === null ? null : { ...(xdic as object), records: (xdic as { records: unknown[] }).records.length ? (xdic as { records: unknown[] }).records[0] : null },
      everyRecordAlike: xdic === null || new Set((xdic as { records: unknown[] }).records.map((r) => JSON.stringify(r))).size <= 1,
      recordCount: xdic === null ? 0 : (xdic as { records: unknown[] }).records.length,
    };
  });
  const dictRaw = new DwgBits(dict.bytes);
  readDwgObjectHead(dictRaw, o.fmt);
  dictRaw.handle();
  dictRaw.bs();
  dictRaw.bl();
  dictRaw.b();
  if (o.r2013) dictRaw.b();
  dictRaw.bl();
  const cloning = dictRaw.bs();
  const hardOwner = dictRaw.rc();
  // Every LAYER's material reference, by what it names.
  const layerControl = o.object(o.handles.LAYER_CONTROL!.value);
  const layerRefs = layerControl.refs.slice(1).map((r) => r.value).filter((h) => o.objectHandles.includes(h));
  const layerMaterials = new Set<string>();
  for (const lh of layerRefs) {
    const l = o.object(lh);
    if (l.type !== 0x33) continue;
    // owner, reactors, [xdic], xref block, plot style, MATERIAL, linetype…
    const at = 1 + l.reactors + (l.xdicMissing ? 0 : 1) + 2;
    const r = l.refs[at]!;
    layerMaterials.add(`${r.code}:${byName.get(r.value) ?? r.value}`);
  }
  return {
    classRow: { ...classRow, number: undefined, numObjects: classRow.numObjects === entries.size },
    header: {
      CMATERIAL: `${o.handles.CMATERIAL!.code}:${byName.get(o.handles.CMATERIAL!.value)}`,
      DICT_MATERIALS: `${o.handles.DICT_MATERIALS!.code}:${o.handles.DICT_MATERIALS!.value === dictHandle ? "dict" : "?"}`,
    },
    rootEntryCode,
    dictionary: {
      owner: `${dict.refs[0]!.code}:${dict.refs[0]!.value === root ? "root" : dict.refs[0]!.value}`,
      reactors: dict.refs.slice(1, 1 + dict.reactors).map((q) => `${q.code}:${q.value === root ? "root" : q.value}`),
      xdicMissing: dict.xdicMissing,
      cloning,
      hardOwner,
      entriesSorted: isSorted(names),
      entryCodes: [...new Set(dict.refs.slice(1 + dict.reactors).map((r) => r.code))],
      hasTheThree: ["ByBlock", "ByLayer", "Global"].every((n) => names.includes(n)),
    },
    materials: materials.map(({ name: _n, ...rest }) => rest),
    layerMaterials: [...layerMaterials],
  };
}

const isSorted = (names: readonly string[]): boolean =>
  names.every((n, i) => i === 0 || names[i - 1]!.toLowerCase() <= n.toLowerCase());

/* ------------------------------------------------------------------ *
 * 1. The reference application's bytes, re-encoded
 * ------------------------------------------------------------------ */

describe("⛔ 1. each writer re-encodes the reference application's own objects BIT FOR BIT", () => {
  const firstDiff = (a: Uint8Array, b: Uint8Array): number => {
    for (let k = 0; k < Math.max(a.length, b.length); k++) if (a[k] !== b[k]) return k;
    return -1;
  };

  const headOf = (o: RawObject) => ({
    handle: o.handle,
    eed: o.eed,
    reactors: o.reactors,
    xdicMissing: o.xdicMissing,
    r2013Bit: false,
  });
  const refsOf = (o: RawObject) => ({
    owner: o.refs[0]!,
    reactorRefs: o.refs.slice(1, 1 + o.reactors),
    xdic: o.xdicMissing ? null : o.refs[1 + o.reactors]!,
  });

  it("the reference application's own ByLayer, ByBlock and Global — whole objects, through the gate", () => {
    const o = open(REFAPP_OWN);
    const dict = o.dictionary(o.dictionary(o.handles.DICT_NAMED_OBJECTS!.value).get("ACAD_MATERIAL")!);
    expect([...dict.keys()]).toEqual(["ByBlock", "ByLayer", "Global"]);
    for (const [name, h] of dict) {
      const raw = o.object(h);
      const read = readDwgMaterial(raw.bytes, o.fmt, o.r2013)!;
      // ⚠ Global through the SAME gate the export uses; the two reserved names as the export makes them.
      const body: WholeDwgMaterial =
        name === "Global"
          ? wholeDwgMaterial(materialFromAcad(read.material, new Set(), "dwg"), name).whole!
          : dwgReservedMaterial(name as "ByLayer" | "ByBlock");
      expect(body, `${name} passes the gate`).not.toBeNull();
      const mine = writeDwgMaterial({ head: headOf(raw), ...refsOf(raw), type: raw.type, material: body }, true);
      expect(firstDiff(mine, raw.bytes), `${name}: first byte that differs from the reference application's`).toBe(-1);
      expect(mine.length, name).toBe(raw.bytes.length);
    }
  });

  it("the ACAD_MATERIAL dictionary — the reference application's own and a re-save's", () => {
    for (const path of [REFAPP_OWN, RESAVED[1]!]) {
      const o = open(path);
      const h = o.dictionary(o.handles.DICT_NAMED_OBJECTS!.value).get("ACAD_MATERIAL")!;
      const raw = o.object(h);
      const entries = [...o.dictionary(h)];
      const mine = writeDwgDictionary(
        {
          head: headOf(raw),
          ...refsOf(raw),
          cloning: 1,
          hardOwner: 0,
          entries: entries.map(([name, value]) => ({ name, ref: { code: 2, value } })),
        },
        true,
      );
      expect(firstDiff(mine, raw.bytes), path).toBe(-1);
      expect(mine.length, path).toBe(raw.bytes.length);
    }
  });

  it("every *TILE extension dictionary and XRECORD — 1 + 4 in the reference application's own, 3 + 18 in a re-save", () => {
    const counted: Record<string, [number, number]> = {};
    for (const path of [REFAPP_OWN, RESAVED[1]!]) {
      const o = open(path);
      const dict = o.dictionary(o.dictionary(o.handles.DICT_NAMED_OBJECTS!.value).get("ACAD_MATERIAL")!);
      let xdics = 0;
      let records = 0;
      for (const [, h] of dict) {
        const m = o.object(h);
        if (m.xdicMissing) continue;
        const xh = target(m.refs[1 + m.reactors]!, h);
        const x = o.object(xh);
        const entries = [...o.dictionary(xh)];
        const mine = writeDwgDictionary(
          {
            head: headOf(x),
            ...refsOf(x),
            cloning: 1,
            hardOwner: 1,
            entries: entries.map(([name, value]) => ({ name, ref: { code: 2, value } })),
          },
          true,
        );
        expect(firstDiff(mine, x.bytes), `${path} xdic ${xh.toString(16)}`).toBe(-1);
        expect(mine.length).toBe(x.bytes.length);
        xdics++;
        for (const [name, rh] of entries) {
          const r = o.object(rh);
          const rec = writeDwgXRecord({ head: headOf(r), ...refsOf(r), cloning: 1, items: DWG_TILE_ITEMS }, true);
          expect(firstDiff(rec, r.bytes), `${path} ${name}`).toBe(-1);
          expect(rec.length).toBe(r.bytes.length);
          records++;
        }
      }
      counted[path] = [xdics, records];
    }
    expect(counted).toEqual({ [REFAPP_OWN]: [1, 4], [RESAVED[1]!]: [3, 18] });
  });

  it("⚠ the XRECORD writer refuses an item it has no spelling for", () => {
    const base = { head: { handle: 9, eed: [], reactors: 0, xdicMissing: true, r2013Bit: false }, owner: { code: 4, value: 8 }, reactorRefs: [], xdic: null, cloning: 1 };
    expect(() => writeDwgXRecord({ ...base, items: [{ code: 10, value: 1 }] }, true)).toThrow(/16-bit/);
    expect(() => writeDwgXRecord({ ...base, items: [{ code: 270, value: 70000 }] }, true)).toThrow(/16-bit/);
  });

  const classRowIsTheirs = (path: string) => {
    const row = open(path).classes.find((c) => c.dxfName === "MATERIAL")!;
    expect({ ...row, number: undefined, numObjects: undefined }, path).toEqual({
      ...DWG_MATERIAL_CLASS,
      number: undefined,
      numObjects: undefined,
    });
    expect(row.numObjects, `${path}: the count is the MATERIALs in the file`).toBe(3);
  };

  itPrivate("⛔ the class row is the reference application's in the 2007 save too", [LIBRARY_2007], () => {
    classRowIsTheirs(LIBRARY_2007);
  });

  it("⛔ the class row is the reference application's in all six public R2007+ fixtures, and a short class list re-encodes", () => {
    for (const path of R2007_PLUS) classRowIsTheirs(path);
    /**
     * ⚠⚠ A one-row class list writes §20.1's ONE-SHORT trailer, which
     * `dwgClassesWriter.ts` calls unwitnessed — its three drawings all hold
     * long lists. The reference application's re-saves hold eight classes, a
     * stream under 0x8000 bits: re-encoding one is the witness, byte for byte.
     */
    for (const path of RESAVED) {
      const o = open(path);
      const decoded = decodeClasses(o.classSection, "AC1032");
      expect(decoded.areaBits + 192 - decoded.streamEnd, `${path}: the trailer's width`).toBe(17);
      const mine = writeDwgClasses(o.classes);
      expect(firstDiff(mine, o.classSection), path).toBe(-1);
      expect(mine.length, path).toBe(o.classSection.length);
    }
  });
});

/* ------------------------------------------------------------------ *
 * 2. The structure around them, against the reference application's files
 * ------------------------------------------------------------------ */

const sampleBytes = dwgMaterialSampleBytes();
const sample = open(sampleBytes);

describe("⛔ 2. the export lays materials out as the reference application does", () => {
  /**
   * ⚠ The description is computed the same way for both. Per material: TILE
   * records exactly for the scaled maps, owner and reactor spellings; per
   * file: the class row, the header, the root entry, the dictionary, every
   * LAYER's material. Only what all seven fixtures AGREE on is compared — a
   * re-save's six-record `Global` and the reference application's own
   * four-record one differ in the count, and both match the rule.
   *
   * Returns the file's TILE record count, for the census.
   */
  const sharesTheirStructure = (path: string): number => {
    const s = materialStructure(open(path));
    const ours = materialStructure(sample);
    expect({ ...ours, materials: undefined }, path).toEqual({ ...s, materials: undefined });
    // Per material, the rule rather than the count.
    for (const m of [...s.materials, ...ours.materials]) {
      expect(m.tilesAreScaledMaps, path).toBe(true);
      expect(m.ownerIsDictionary, path).toBe(true);
      expect(m.ownerShortest, path).toBe(true);
      expect(m.reactors, path).toEqual(["4:dict"]);
      expect(m.everyRecordAlike, path).toBe(true);
    }
    // ⚠ EVERY one of their extension dictionaries against EVERY one of ours.
    for (const theirs of s.materials.filter((m) => m.xdic)) {
      for (const m of ours.materials) if (m.xdic) expect(m.xdic, path).toEqual(theirs.xdic);
    }
    return s.materials.reduce((n, m) => n + m.recordCount, 0);
  };

  itPrivate("⛔ the 2007 save's relations are the export's too — and its four TILE records", [LIBRARY_2007], () => {
    // ⚠ The census the module header quotes is 84 across the seven: 80 public, these 4.
    expect(sharesTheirStructure(LIBRARY_2007)).toBe(4);
  });

  it("⛔ every relation the reference application's files share, the export shares", () => {
    const ours = materialStructure(sample);
    const records = R2007_PLUS.map(sharesTheirStructure);
    // ⚠ The census the module header quotes: 84 TILE records across the seven — 80
    // across the six public ones (4 in each of the reference application's own two,
    // 18 in each re-save); the 2007 save's 4 are its `itPrivate` twin above.
    expect(records.reduce((n, r) => n + r, 0)).toBe(80);
    // ⚠ Not vacuous: the sample has both shapes.
    expect(ours.materials.filter((m) => m.xdic).length).toBe(2);
    expect(ours.materials.filter((m) => !m.xdic).length).toBe(3);
  });

  it("the sample's dictionary: the three the reference application always has and the drafter's, in name order", () => {
    const dict = sample.dictionary(sample.dictionary(sample.handles.DICT_NAMED_OBJECTS!.value).get("ACAD_MATERIAL")!);
    expect([...dict.keys()]).toEqual(["ByBlock", "ByLayer", "Concrete", "Global", "Plaster"]);
    // ⚠ Allocated ByLayer, ByBlock, Global, then the table's — the reference
    // application's order of the three.
    const h = (n: string) => dict.get(n)!;
    expect(h("ByLayer") < h("ByBlock") && h("ByBlock") < h("Global") && h("Global") < h("Concrete")).toBe(true);
    expect(h("Concrete") < h("Plaster")).toBe(true);
  });

  it("⚠ allocated LAST: every other object keeps the handle it has without materials", () => {
    const without = dwgMaterialSampleDrawing();
    without.setMaterials([]);
    const bare = open(exportDwg(without, { now: DWG_MATERIAL_SAMPLE_WHEN }).bytes!);
    const firstMaterialObject = sample.handles.DICT_MATERIALS!.value;
    expect(Math.max(...bare.objectHandles)).toBeLessThan(firstMaterialObject);
    const added = sample.objectHandles.filter((h) => !bare.objectHandles.includes(h));
    expect(Math.min(...added)).toBe(firstMaterialObject);
    // 1 dictionary + 5 MATERIALs + 2 extension dictionaries + 4 + 2 TILE records.
    expect(added.length).toBe(14);
    // ⚠ And only three of the old objects change: the root dictionary, and the two LAYERs.
    const changed = bare.objectHandles.filter((h) => {
      const a = bare.object(h).bytes;
      const b = sample.object(h).bytes;
      return a.length !== b.length || a.some((v, i) => v !== b[i]);
    });
    expect(changed.map((h) => sample.object(h).type).sort()).toEqual([0x2a, 0x33, 0x33]);
  });

  it("⛔ a drawing with NO materials writes none: no class, no dictionary, a null CMATERIAL", () => {
    const d = dwgMaterialSampleDrawing();
    d.setMaterials([]);
    const r = exportDwg(d);
    const o = open(r.bytes!);
    expect(o.classes).toEqual([]);
    expect(o.dictionary(o.handles.DICT_NAMED_OBJECTS!.value).has("ACAD_MATERIAL")).toBe(false);
    expect(o.handles.CMATERIAL).toEqual({ code: 5, value: 0 });
    expect(o.handles.DICT_MATERIALS).toEqual({ code: 5, value: 0 });
    expect(r.omitted).toContain("materials");
    expect(exportDwg(dwgMaterialSampleDrawing()).omitted).not.toContain("materials");
  });
});

/* ------------------------------------------------------------------ *
 * 3. The round trip through Draft's own reader
 * ------------------------------------------------------------------ */

const loaded = new Map<string, DwgImportResult>();
function load(path: string): DwgImportResult {
  if (!loaded.has(path)) {
    let n = 0;
    loaded.set(path, importDwg(new Uint8Array(readFileSync(path)), () => `e${++n}` as EntityId)!);
  }
  return loaded.get(path)!;
}
const reimport = (bytes: Uint8Array): DwgImportResult => {
  let n = 0;
  return importDwg(bytes, () => `r${++n}` as EntityId)!;
};

describe("⛔ 3. every written field reads back exactly", () => {
  it("⛔ each MATERIAL object, field by field, through readDwgMaterial", () => {
    const dict = sample.dictionary(sample.dictionary(sample.handles.DICT_NAMED_OBJECTS!.value).get("ACAD_MATERIAL")!);
    const want = new Map(dwgMaterialSampleAcad().map((a) => [a.name, a]));
    for (const n of ["ByLayer", "ByBlock"]) want.set(n, acadMaterialDefaults(n));
    for (const [name, h] of dict) {
      const read = readDwgMaterial(sample.object(h).bytes, sample.fmt, sample.r2013)!;
      expect(read.complete, name).toBe(true);
      expect([...read.losses], name).toEqual([]);
      const a = want.get(name)!;
      const r = read.material;
      expect(r.name).toBe(name);
      for (const c of ["ambient", "diffuse", "specular"] as const) {
        expect([r[c].method, r[c].factor], `${name}.${c}`).toEqual([a[c].method, a[c].factor]);
      }
      expect([r.gloss, r.opacity, r.refractionIndex, r.channelFlags], name).toEqual([
        a.gloss,
        a.opacity,
        a.refractionIndex,
        a.channelFlags,
      ]);
      for (const c of ACAD_MAP_CHANNELS) {
        const am = a.maps[c];
        expect(r.maps[c]?.blend ?? 1, `${name}.${c} blend`).toBe(am?.blend ?? 1);
        expect(r.maps[c]?.matrix ?? null, `${name}.${c} matrix`).toEqual(am?.matrix ?? null);
      }
    }
    expect(dict.size).toBe(5);
  });

  it("⛔ the whole file through importDwg: the drawing's table, exactly, and nothing reported", () => {
    const back = reimport(sampleBytes);
    expect(back.materials).toEqual(dwgMaterialSampleDrawing().materials());
    expect([...back.materialLosses]).toEqual([]);
    expect([...back.unmappedNames.values()]).not.toContain("MATERIAL");
    expect([...back.unmappedNames.values()]).not.toContain("XRECORD");
  });

  const globalSurvives = (path: string) => {
    const first = load(path).materials;
    expect(first.map((m) => m.name), path).toEqual(["Global"]);
    const d = createDrawing();
    d.setMaterials(first);
    const r = exportDwg(d);
    expect(r.materialsNotWritten, path).toBe(0);
    expect(reimport(r.bytes!).materials, path).toEqual(first);
  };

  it("⛔ the reference application's own Global, and a re-save's, survive Draft's import → DWG → import unchanged", () => {
    for (const path of [REFAPP_OWN, ...RESAVED]) globalSurvives(path);
  });

  itPrivate("⛔ …and the 2007 save's Global, read in the R2007 object format, survives it too", [LIBRARY_2007], () => {
    globalSurvives(LIBRARY_2007);
  }, 120_000);

  it("⚠ the reference application's Global keeps its scale exactly — the sample's constant IS the file's double", () => {
    const global = load(REFAPP_OWN).materials[0]!;
    expect(global.textures.map((t) => t.mapper?.matrix[0])).toEqual(Array(4).fill(ACAD_GLOBAL_MAP_SCALE));
  });
});

/* ------------------------------------------------------------------ *
 * 4. Whole or not at all
 * ------------------------------------------------------------------ */

describe("⛔⛔ 4. a material is written WHOLE or not at all — and the refusal is said", () => {
  const acadGlobal = (): Material => load(REFAPP_OWN).materials[0]!;
  const written = (d: Drawing): string[] => {
    const o = open(exportDwg(d).bytes!);
    return [...o.dictionary(o.dictionary(o.handles.DICT_NAMED_OBJECTS!.value).get("ACAD_MATERIAL")!).keys()];
  };
  const verdictLosses = (m: Material): MaterialLoss[] => [...wholeDwgMaterial(m, m.name).losses].sort();

  it("a material made in the panel has colours of its own: refused, reported with them, and the reference application's three still written", () => {
    const d = createDrawing();
    d.setMaterial(newMaterial("m1", "Brick"));
    const r = exportDwg(d);
    expect(r.materialsNotWritten).toBe(1);
    expect([...r.materialLosses]).toEqual(["colors"]);
    expect(written(d)).toEqual(["ByBlock", "ByLayer", "Global"]);
    expect(dwgExportDegraded(r).filter((l) => /material/i.test(l))).toEqual([
      tPlural("dwgExport.degraded.materialsNotWritten", 1, { count: 1, what: materialLossList(new Set(["colors"])) }),
    ]);
  });

  it("⛔ each thing the layout has no place for refuses the material, by name", () => {
    const g = acadGlobal();
    const cases: [Partial<Material>, MaterialLoss[]][] = [
      [{ description: "painted" }, ["description"]],
      [{ reflectivity: 0.5 }, ["reflectivity"]],
      [{ emission: { r: 0.5, g: 0.5, b: 0.5, a: 1 } }, ["emission"]],
      [{ textures: [{ ...g.textures[0]!, path: "brick.png" }, ...g.textures.slice(1)] }, ["textureFiles"]],
      [
        { textures: [{ ...g.textures[0]!, mapper: { ...g.textures[0]!.mapper!, projection: "box" } }, ...g.textures.slice(1)] },
        ["textureMapping"],
      ],
      [{ textures: [...g.textures, { ...g.textures[0]! }] }, ["textureSlot"]],
      [{ pbr: undefined, channels: undefined }, ["colors"]],
    ];
    for (const [edit, losses] of cases) {
      expect(verdictLosses({ ...g, ...edit }), JSON.stringify(Object.keys(edit))).toEqual(losses);
    }
    // ⚠ And what the body CAN hold is written, not refused.
    for (const edit of [{ shine: 10 }, { transparency: 0.25 }, { indexOfRefraction: 1.5 }, { channelFlags: 1 }] as Partial<Material>[]) {
      expect(verdictLosses({ ...g, ...edit }), JSON.stringify(edit)).toEqual([]);
    }
  });

  it("⛔⛔ the READ-BACK check catches what the per-field checks pass: a colour the object's colour replaces", () => {
    /**
     * ⚠ The shared converter writes a channel that takes the object's colour
     * WITHOUT the material's own colour (`acadFromMaterial`), and neither it
     * nor the body's field writer reports anything. Only reading the object
     * back finds that the red is gone.
     */
    const red = { ...acadGlobal(), diffuse: { r: 1, g: 0, b: 0, a: 1 } };
    expect(red.channels!.diffuse.fromObject).toBe(true);
    expect(verdictLosses(red)).toEqual(["colors"]);
    const d = createDrawing();
    d.setMaterial(red);
    const r = exportDwg(d);
    expect(r.materialsNotWritten).toBe(1);
    // ⚠ Refused, so `Global` is the reference application's default — NOT the
    // red one with its colour dropped.
    const back = reimport(r.bytes!).materials;
    expect(back.map((m) => m.diffuse)).toEqual([{ r: 1, g: 1, b: 1, a: 1 }]);
    expect(back[0]!.textures).toEqual([]);
  });

  it("⛔ UNREPRESENTABLE: a whole material is frozen, and the writer takes nothing else", () => {
    const whole = wholeDwgMaterial(acadGlobal(), "Global").whole!;
    expect(() => {
      (whole.ambient as { method: number }).method = 1;
    }).toThrow(TypeError);
    expect(() => {
      (whole.maps as Record<string, unknown>).diffuse = null;
    }).toThrow(TypeError);
    const frame = { head: { handle: 1, eed: [], reactors: 0, xdicMissing: true, r2013Bit: false }, owner: { code: 4, value: 2 }, reactorRefs: [], xdic: null, type: 500 };
    const half = { ...acadMaterialDefaults("Half"), ambient: { method: 1, factor: 1, value: -1023410177 } };
    // @ts-expect-error an AcadMaterial is not a WholeDwgMaterial — the compile-time half of the gate
    expect(() => writeDwgMaterial({ ...frame, material: half }, true)).toThrow(/half material/);
  });

  it("names are unique case-insensitively, the rename is said, and a drafter's Global is THE Global", () => {
    const brick = (name: string): Material => materialFromAcad(acadMaterialDefaults(name), new Set(), "dwg");
    const d = createDrawing();
    d.setMaterial(brick("Brick"));
    d.setMaterial({ ...brick("brick"), id: "acad:brick" });
    d.setMaterial({ ...brick("ByLayer"), id: "acad:ByLayer-own" });
    const r = exportDwg(d);
    expect(r.materialsRenamed).toEqual(["brick (2)", "ByLayer (2)"]);
    expect(written(d)).toEqual(["Brick", "brick (2)", "ByBlock", "ByLayer", "ByLayer (2)", "Global"]);
    expect(dwgExportDegraded(r)).toContain(t("dwgExport.degraded.materialNames", { names: "brick (2), ByLayer (2)" }));

    const plan = planDwgMaterials([brick("global")])!;
    expect(plan.global.name).toBe("global");
    expect(plan.entries.map((e) => e.name)).toEqual(["ByLayer", "ByBlock", "global"]);
  });

  it("⚠ MAT-7: an object's own material is not written, and is counted", () => {
    const d = dwgMaterialSampleDrawing();
    const line = [...d.modelSpace().all()].find((e) => e.id === "g1")!;
    expect(line.type).toBe("line");
    d.replace({ ...line, material: "acad:Concrete" });
    const r = exportDwg(d);
    expect(r.approximated.get("entityMaterial")).toBe(1);
    expect(dwgExportDegraded(r)).toContain(tPlural("dwgExport.degraded.entityMaterial", 1, { count: 1 }));
    expect(exportDwg(dwgMaterialSampleDrawing()).approximated.get("entityMaterial")).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ *
 * 5. LAYER materials — `Layer.material`, 0.6.6
 * ------------------------------------------------------------------ */

/**
 * Every LAYER's material handle, read RAW, by the layer's name → the name of
 * the MATERIAL it names — §20.4.54's position, the instrument
 * `materialStructure` uses (owner, reactors, [xdic], xref block, plot style,
 * MATERIAL). ⚠ Not Draft's reader: the import's resolution is checked
 * against this, not by it.
 */
function rawLayerMaterials(o: Opened): Record<string, string> {
  const root = o.handles.DICT_NAMED_OBJECTS!.value;
  const dict = o.dictionary(o.dictionary(root).get("ACAD_MATERIAL")!);
  const byHandle = new Map([...dict].map(([n, h]) => [h, n]));
  const out: Record<string, string> = {};
  const control = o.object(o.handles.LAYER_CONTROL!.value);
  for (const lh of control.refs.slice(1).map((r) => r.value).filter((h) => o.objectHandles.includes(h))) {
    const l = o.object(lh);
    if (l.type !== 0x33) continue;
    const r = l.refs[1 + l.reactors + (l.xdicMissing ? 0 : 1) + 2]!;
    out[readDwgEntryName(l.bytes, o.fmt, o.r2013)!] = `${r.code}:${byHandle.get(r.value) ?? r.value}`;
  }
  return out;
}

const layerSampleBytes = dwgLayerMaterialSampleBytes();
const layerSample = open(layerSampleBytes);

describe("⛔⛔ 5. a LAYER names its OWN material, when that material is written whole", () => {
  it("⛔ each LAYER's handle names its material — and a layer without one names Global", () => {
    expect(rawLayerMaterials(layerSample)).toEqual({ "0": "5:Global", WALLS: "5:Concrete", FINISH: "5:Plaster" });
    // ⚠ The materials sample, whose layers carry none: every one is Global, as in all seven fixtures.
    expect(new Set(Object.values(rawLayerMaterials(sample)))).toEqual(new Set(["5:Global"]));
    for (const path of R2007_PLUS) {
      expect(new Set(Object.values(rawLayerMaterials(open(path)))), path).toEqual(new Set(["5:Global"]));
    }
  });

  itPrivate("⛔ …and every LAYER of the 2007 save names Global", [LIBRARY_2007], () => {
    expect(new Set(Object.values(rawLayerMaterials(open(LIBRARY_2007))))).toEqual(new Set(["5:Global"]));
  });

  it("⛔ the export still lays materials out as the reference application does — only the LAYER handles differ", () => {
    const ours = materialStructure(layerSample);
    const theirs = materialStructure(open(REFAPP_OWN));
    expect({ ...ours, materials: undefined, layerMaterials: undefined }).toEqual({
      ...theirs,
      materials: undefined,
      layerMaterials: undefined,
    });
    expect(ours.layerMaterials.sort()).toEqual(["5:Concrete", "5:Global", "5:Plaster"]);
  });

  it("⛔ Draft's DWG reader lands each layer's material — and Global as absent", () => {
    const back = reimport(layerSampleBytes);
    const material = (name: string) => back.layers.find((l) => l.name === name)?.material;
    expect(material("WALLS")).toBe("acad:Concrete");
    expect(material("FINISH")).toBe("acad:Plaster");
    expect(material("0")).toBeUndefined();
    // …and the ids land on materials the table holds.
    for (const id of ["acad:Concrete", "acad:Plaster"]) expect(back.materials.some((m) => m.id === id), id).toBe(true);
    // ⚠ The materials sample's layers, which name Global: no field at all.
    expect(reimport(sampleBytes).layers.every((l) => l.material === undefined)).toBe(true);
  });

  const landsWithNoMaterial = (path: string) => {
    const layers = load(path).layers;
    expect(layers.length, path).toBeGreaterThan(0);
    expect(layers.filter((l) => l.material !== undefined).map((l) => l.name), path).toEqual([]);
  };

  it("⛔ the reference application's own drawings: every layer names Global, so every layer lands with no material", () => {
    for (const path of R2007_PLUS) landsWithNoMaterial(path);
  });

  itPrivate("⛔ …and the 2007 save's layers land with no material", [LIBRARY_2007], () => {
    landsWithNoMaterial(LIBRARY_2007);
  }, 120_000);

  it("⛔ a layer whose material is NOT written names Global, and the save says so", () => {
    // Refused: a material made in the panel has colours of its own (section 4).
    const refused = dwgLayerMaterialSampleDrawing();
    refused.setMaterial(newMaterial("m1", "Brick"));
    refused.updateLayer("FINISH", { material: "m1" });
    const r = exportDwg(refused);
    expect(r.approximated.get("layerMaterial")).toBe(1);
    expect(rawLayerMaterials(open(r.bytes!)).FINISH).toBe("5:Global");
    expect(dwgExportDegraded(r)).toContain(tPlural("dwgExport.degraded.layerMaterial", 1, { count: 1 }));

    // Dangling: a layer naming a material the table does not hold.
    const dangling = dwgLayerMaterialSampleDrawing();
    dangling.updateLayer("FINISH", { material: "gone" });
    const d = exportDwg(dangling);
    expect(d.approximated.get("layerMaterial")).toBe(1);
    expect(rawLayerMaterials(open(d.bytes!)).FINISH).toBe("5:Global");

    // No materials at all: the null reference a drawing without them always wrote.
    const none = dwgLayerMaterialSampleDrawing();
    none.setMaterials([]);
    const n = exportDwg(none);
    expect(n.approximated.get("layerMaterial")).toBe(2);
    expect(open(n.bytes!).classes).toEqual([]);

    // ⚠ And a layer whose material IS written is not counted.
    expect(exportDwg(dwgLayerMaterialSampleDrawing()).approximated.get("layerMaterial")).toBeUndefined();
  });

  it("⚠ a layer naming the drafter's own Global names THE Global — one object, not two", () => {
    const d = dwgLayerMaterialSampleDrawing();
    d.updateLayer("FINISH", { material: "acad:Global" });
    const o = open(exportDwg(d).bytes!);
    expect(rawLayerMaterials(o).FINISH).toBe("5:Global");
    expect([...o.dictionary(o.dictionary(o.handles.DICT_NAMED_OBJECTS!.value).get("ACAD_MATERIAL")!).keys()]).toEqual([
      "ByBlock",
      "ByLayer",
      "Concrete",
      "Global",
      "Plaster",
    ]);
  });
});

/* ------------------------------------------------------------------ *
 * The sample opened in the reference application
 * ------------------------------------------------------------------ */

describe("⚠ the sample opened in the reference application — docs/formats/DWG_WRITER_GAPS.md item 12", () => {
  it("⚠ writes the sample when asked, and says nothing about its materials", () => {
    // @ts-expect-error no @types/node in this app tsconfig; see the import above
    const path = process.env.DWG_EXPORT_MATERIALS_SAMPLE as string | undefined;
    if (path) writeFileSync(path, sampleBytes);
    const r = exportDwg(dwgMaterialSampleDrawing(), { now: DWG_MATERIAL_SAMPLE_WHEN });
    expect(dwgExportDegraded(r)).toEqual([t("dwgExport.degraded.drawingContents")]);
  });

  it("⛔⛔ the committed sample is what this writer produces today, byte for byte", () => {
    let onDisk: Uint8Array;
    try {
      onDisk = new Uint8Array(readFileSync("samples/draft-written-materials-AC1032.dwg"));
    } catch {
      throw new Error(
        "samples/draft-written-materials-AC1032.dwg is missing — regenerate it with " +
          "DWG_EXPORT_MATERIALS_SAMPLE=samples/draft-written-materials-AC1032.dwg " +
          "npx vitest run src/io/dwgExportMaterials.test.ts and commit it.",
      );
    }
    expect(onDisk.length, "the committed materials sample is stale — regenerate it, and say what changed").toBe(
      sampleBytes.length,
    );
    let first = -1;
    for (let k = 0; k < sampleBytes.length; k++) {
      if (onDisk[k] !== sampleBytes[k]) {
        first = k;
        break;
      }
    }
    expect(first, `the committed materials sample first differs at byte ${first}`).toBe(-1);
  });
});

describe("⚠ the LAYER-MATERIALS sample to open — docs/formats/DWG_WRITER_GAPS.md item 12, steps 7–10", () => {
  it("⚠ writes the sample when asked, and says nothing about its materials", () => {
    // @ts-expect-error no @types/node in this app tsconfig; see the import above
    const path = process.env.DWG_EXPORT_LAYER_MATERIALS_SAMPLE as string | undefined;
    if (path) writeFileSync(path, layerSampleBytes);
    const r = exportDwg(dwgLayerMaterialSampleDrawing(), { now: DWG_MATERIAL_SAMPLE_WHEN });
    expect(dwgExportDegraded(r)).toEqual([t("dwgExport.degraded.drawingContents")]);
  });

  it("⛔⛔ the committed sample is what this writer produces today, byte for byte", () => {
    let onDisk: Uint8Array;
    try {
      onDisk = new Uint8Array(readFileSync("samples/draft-written-layer-materials-AC1032.dwg"));
    } catch {
      throw new Error(
        "samples/draft-written-layer-materials-AC1032.dwg is missing — regenerate it with " +
          "DWG_EXPORT_LAYER_MATERIALS_SAMPLE=samples/draft-written-layer-materials-AC1032.dwg " +
          "npx vitest run src/io/dwgExportMaterials.test.ts and commit it.",
      );
    }
    expect(onDisk.length, "the committed layer-materials sample is stale — regenerate it, and say what changed").toBe(
      layerSampleBytes.length,
    );
    let first = -1;
    for (let k = 0; k < layerSampleBytes.length; k++) {
      if (onDisk[k] !== layerSampleBytes[k]) {
        first = k;
        break;
      }
    }
    expect(first, `the committed layer-materials sample first differs at byte ${first}`).toBe(-1);
  });
});
