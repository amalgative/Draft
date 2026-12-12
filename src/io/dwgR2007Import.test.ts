import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
// ⚠ `importDwgWithEveryBlock` (0.6.7): this measures DECODING, so the blocks a drawing no longer keeps — its dimension pictures, spaces and arrowheads — stay in the sample. `importBlocks.ts`.
import { importDwgWithEveryBlock, type DwgImportResult } from "./dwgImport";
import { loadKernel } from "../engine/scene/boolean";
import type { Entity } from "../engine/scene/entity";
import {
  dwgFormat,
  dwgFormatOf,
  readDwgInlineAcis,
  readDwgObjectHead,
  readDwgObjectMap,
  readDwgStringStream,
} from "./convert/dwg";
import { DwgBits } from "./convert/dwgBits";
import { DwgBitWriter } from "./convert/dwgBitWriter";
import { openDwgSections } from "./convert/dwgR2007";
import { readDwgHeaderSection } from "./convert/dwgHeaderSection";
import { describePrivate, itPrivate, privatePath } from "../testing/privateFixtures";

/**
 * ⛔⛔ THE LIBRARY MODEL'S 2007 SAVE, IMPORTED, AGAINST THE SAME MODEL SAVED AS 2018.
 *
 * `library-sketch-AC1021.dwg` and `library-sketch-solids-AC1032.dwg`
 * are one model in two formats (`fixtures/dwg/PROVENANCE.md`). The 2018 import
 * is Draft's R2010+ path, verified long before this file; **everything the
 * 2007 path produces is compared to it, never to itself.**
 *
 * ⚠⚠ **Handles are NOT the join.** 5,529 of the 2007 file's 5,571 objects share
 * a handle with the 2018 save, but the importer mints its own ids — so the
 * comparison is by CONTENT: every entity's geometry and properties, as a
 * multiset, rounded to 1e-4 drawing units.
 *
 * ⚠ One full import of each (~8 s together), the rest cheap.
 *
 * ⛔⛔ **The 2007 save is in the PRIVATE ROOT since 2026-10-18**, at
 * `library/library-sketch-AC1021.dwg` (`fixtures/dwg/PROVENANCE.md` says why).
 * With the root present every test here runs as before. **Without it, nothing
 * public imports an R2007 drawing**: it was the repository's only AC1021 file.
 * A public clone keeps `dwgFormat`'s table and the hand-built inline-ACIS
 * streams, and loses, unwitnessed:
 *
 * - the whole R2007 import against its 2018 twin — census, layers, blocks, every
 *   2D entity's content, and the 749 inline-SAB (version 2) models placed;
 * - the R2007 object format's string stream (the RL endbit counted from after the
 *   MS) on real LAYER objects;
 * - the R2007 header section read against the 2018 save's 233 values.
 */

const R2007 = privatePath("library/library-sketch-AC1021.dwg");
const R2018 = "fixtures/dwg/library-sketch-solids-AC1032.dwg";
let read2007: Uint8Array | undefined;
/** ⚠ The 2007 save's bytes. Call it only inside a `describePrivate` / `itPrivate` naming `R2007`. */
const bytes2007 = (): Uint8Array => (read2007 ??= new Uint8Array(readFileSync(R2007)));
const bytes2018 = new Uint8Array(readFileSync(R2018));

const load = (bytes: Uint8Array): DwgImportResult => {
  let n = 0;
  return importDwgWithEveryBlock(bytes, () => `e${++n}` as never)!;
};

type Loose = Record<string, unknown>;
const round = (_k: string, v: unknown) => (typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v);
/** An entity without its minted id, rounded — the content a twin must share. */
const content = (e: Entity) => {
  const { id: _id, ...rest } = e as unknown as Loose;
  return JSON.stringify(rest, round);
};
/** A meshed body's box and volume: what two ACIS writers must agree on. */
const body = (e: Entity) => {
  const verts: number[] = [];
  const tris: number[] = [];
  const prim = (e as unknown as Loose).primitive as { mesh?: { verts: number[]; tris: number[] } } | undefined;
  const faces = (e as unknown as Loose).faces as { mesh: { verts: number[]; tris: number[] } }[] | undefined;
  for (const m of prim?.mesh ? [prim.mesh] : (faces ?? []).map((f) => f.mesh)) {
    const base = verts.length / 3;
    verts.push(...m.verts);
    tris.push(...m.tris.map((t) => t + base));
  }
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < verts.length; i += 3)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, verts[i + k]!);
      hi[k] = Math.max(hi[k]!, verts[i + k]!);
    }
  const box = [...lo, ...hi].map((x) => Math.round(x * 100) / 100);
  return JSON.stringify({ type: e.type, layer: (e as unknown as Loose).layerId, box });
};
const multiset = (xs: string[]) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
};
const everything = (r: DwgImportResult) => [...r.entities, ...r.blocks.flatMap((b) => b.entities)];
const census = (es: readonly Entity[]) => {
  const out: Record<string, number> = {};
  for (const e of es) out[e.type] = (out[e.type] ?? 0) + 1;
  return out;
};

let a: DwgImportResult;
let b: DwgImportResult;
let imported = false;
/** Both imports, once. ⚠ Only where the 2007 save is present: a public clone imports neither. */
const importBoth = async () => {
  await loadKernel();
  if (imported) return;
  a = load(bytes2007());
  b = load(bytes2018);
  imported = true;
};

describePrivate("⛔⛔ the 2007 import equals the 2018 import", [R2007], () => {
  beforeAll(importBoth, 120_000);

  it("imports, and is NOT marked untested", () => {
    expect(a).toBeTruthy();
    expect(a.untestedVersion).toBeNull();
    expect(a.unreadable).toBe(0);
  });

  it("⚠⚠ the census, type for type — model space and inside blocks", () => {
    expect(census(a.entities)).toEqual(census(b.entities));
    expect(census(a.blocks.flatMap((x) => x.entities))).toEqual(census(b.blocks.flatMap((x) => x.entities)));
    expect(a.entities.length).toBe(2716);
    expect(census(a.entities)).toEqual({
      arc: 48,
      blockref: 18,
      circle: 632,
      ellipse: 3,
      line: 1251,
      polyline: 178,
      solid: 567,
      spline: 1,
      surface: 18,
    });
  });

  it("⚠ layers with their colours, linetypes and weights; blocks by name and size", () => {
    const layers = (r: DwgImportResult) => r.layers.map((l) => JSON.stringify(l, round)).sort();
    expect(a.layers.length).toBe(51);
    expect(layers(a)).toEqual(layers(b));
    const blocks = (r: DwgImportResult) => r.blocks.map((x) => `${x.name}:${x.entities.length}`).sort();
    expect(blocks(a)).toEqual(blocks(b));
    expect(a.layouts.length).toBe(b.layouts.length);
  });

  it("⚠⚠ every 2D entity is IDENTICAL in content — 2,329 of them, as a multiset", () => {
    const flat = (r: DwgImportResult) =>
      everything(r).filter((e) => e.type !== "solid" && e.type !== "surface").map(content);
    const mine = flat(a);
    expect(mine.length).toBe(2329);
    expect(multiset(mine)).toEqual(multiset(flat(b)));
  });

  /**
   * ⚠⚠ **All 749 models are placed, from SAB stored INSIDE each object** —
   * §20.4.41's version 2 — where the 2018 file keeps them in its data storage
   * section. The two saves' ACIS writers differ (SAB 21200 against 22300), so
   * the join is each body's layer and box rather than its bytes.
   *
   * ⚠ The 18 surfaces' cylinders carry a DIFFERENT reference direction in the
   * two saves (x = (1,0,0) against (−0.866,−0.5,0)) — the same cylinder, its
   * seam elsewhere — so their meshes differ vertex for vertex and agree in box.
   */
  it("⚠⚠ 749 of 749 ACIS models placed, and every body's layer and box match the 2018 save's", () => {
    expect(a.solids.placed).toBe(749);
    expect([...a.solids.refused]).toEqual([]);
    const bodies = (r: DwgImportResult) =>
      everything(r).filter((e) => e.type === "solid" || e.type === "surface").map(body);
    expect(multiset(bodies(a))).toEqual(multiset(bodies(b)));
  });
});

describe("the R2007 object format, where it differs from R2010", () => {
  it("⚠ dwgFormat keeps true and false meaning what they always meant", () => {
    expect(dwgFormat(true)).toEqual({ r2004: true, r2007: true, r2010: true });
    expect(dwgFormat(false)).toEqual({ r2004: true, r2007: false, r2010: false });
    expect(dwgFormatOf("AC1021")).toEqual({ r2004: true, r2007: true, r2010: false });
    expect(dwgFormatOf("AC1018")).toEqual({ r2004: true, r2007: false, r2010: false });
    expect(dwgFormatOf("AC1032")).toEqual({ r2004: true, r2007: true, r2010: true });
  });

  itPrivate("⚠⚠ the RL endbit counts from after the MS: every LAYER's string stream names a layer", [R2007], async () => {
    await importBoth();
    const s = openDwgSections(bytes2007())!;
    const objects = s.section("AcDb:AcDbObjects")!;
    const fmt = dwgFormatOf("AC1021");
    const names: string[] = [];
    for (const row of readDwgObjectMap(s.section("AcDb:Handles")!)!) {
      const data = objects.subarray(row.offset, row.offset + 4096);
      if (readDwgObjectHead(new DwgBits(data), fmt)?.type !== 0x33) continue;
      names.push(readDwgStringStream(data, fmt)!.tu());
    }
    expect(names.length).toBe(51);
    expect(names).toContain("Residential");
    expect(names.sort()).toEqual(a.layers.map((l) => l.name).sort());
  }, 120_000);

  itPrivate("⚠ the header: 222 of 233 values equal the 2018 save's, and the eleven that differ are save-time", [R2007], () => {
    const read = (bytes: Uint8Array) => {
      const s = openDwgSections(bytes)!;
      return readDwgHeaderSection(s.section("AcDb:Header")!, s.version);
    };
    const mine = read(bytes2007());
    const theirs = read(bytes2018);
    // §20.1's two cross-checks, independent of the values: the RL lands on the
    // handle stream and the string stream is the length it declares.
    expect(20 * 8 + mine.sizeInBits).toBe(mine.handleStart);
    expect(mine.stringBits).toBe(mine.declaredStringBits);
    expect(mine.section.values.INSUNITS).toBe(1);
    const differ = Object.keys(mine.section.values)
      .filter((k) => JSON.stringify(mine.section.values[k]) !== JSON.stringify(theirs.section.values[k]))
      .sort();
    expect(differ).toEqual(
      [
        "EXTMAX",
        "EXTMIN",
        "HANDSEED",
        "TDINDWG_MS",
        "TDUPDATE_DAY",
        "TDUPDATE_MS",
        "TDUSRTIMER_MS",
        "XCLIPFRAME",
        "unknownBl6",
        "unknownBl7",
        "unknownBl8",
      ].sort(),
    );
    expect(Object.keys(mine.section.values).length - differ.length).toBe(222);
  });
});

describe("§20.4.41's inline ACIS data", () => {
  const stream = (write: (w: DwgBitWriter) => void) => {
    const w = new DwgBitWriter();
    write(w);
    const out = w.bytes();
    return { bits: new DwgBits(out), length: out.length };
  };

  it("an empty bit of 1 is no model", () => {
    const { bits, length } = stream((w) => w.b(1));
    expect(readDwgInlineAcis(bits, length)).toBeNull();
  });

  it("⚠ version 2 reads SAB byte by byte to its end marker — unaligned", () => {
    const sab = [..."ACIS BinaryFile"].map((c) => c.charCodeAt(0));
    const end = [0x0d, 0x03, 0x45, 0x6e, 0x64, 0x0e, 0x02, 0x6f, 0x66, 0x0e, 0x04, 0x41, 0x43, 0x49, 0x53, 0x0d, 0x04, 0x64, 0x61, 0x74, 0x61];
    const { bits, length } = stream((w) => {
      w.b(0);
      w.b(0);
      w.bs(2); // BS 2 is 10 bits — the model starts mid-byte
      for (const c of [...sab, 1, 2, 3, ...end, 0x99, 0x99]) w.rc(c);
    });
    const got = readDwgInlineAcis(bits, length);
    expect(got?.kind).toBe("sab");
    expect(Array.from((got as { bytes: Uint8Array }).bytes)).toEqual([...sab, 1, 2, 3, ...end]);
  });

  it("⚠ version 2 with no end marker is refused, not read to the end of the object", () => {
    const { bits, length } = stream((w) => {
      w.b(0);
      w.b(0);
      w.bs(2);
      for (const c of "ACIS BinaryFile and nothing else") w.rc(c.charCodeAt(0));
    });
    expect(readDwgInlineAcis(bits, length)).toBeNull();
  });
});
