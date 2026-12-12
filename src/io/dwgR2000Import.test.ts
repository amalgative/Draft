import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
// ⚠ `importDwgWithEveryBlock` (0.6.7): this measures DECODING, so the blocks a drawing no longer keeps — its dimension pictures, spaces and arrowheads — stay in the sample. `importBlocks.ts`.
import { importDwgWithEveryBlock, type DwgImportResult } from "./dwgImport";
import { loadKernel } from "../engine/scene/boolean";
import type { Entity } from "../engine/scene/entity";
import { readDwgClasses, readDwgHeader, readDwgObjectMap } from "./convert/dwg";
import { openDwgSections } from "./convert/dwgR2007";

/**
 * ⛔⛔ THE LIBRARY MODEL'S 2000 SAVE, IMPORTED, AGAINST THE SAME MODEL SAVED AS 2018.
 *
 * `library-final-model-AC1015.dwg` is the final library model saved by
 * the reference application as R2000; `…-AC1032.dwg` is the same model saved as
 * 2018 — the reference `dwgR2004Import.test.ts` also uses. Compared by content.
 *
 * ⚠⚠ **What R2000 is, for the reader** (`docs/formats/DWG_R2007.md` §4): §3's R13–R15
 * container — no pages, no compression, section LOCATORS in the file header
 * and an object map of absolute file offsets; and the R2004 object format less
 * R2004's additions — no XDic-missing bit (the xdictionary handle is always
 * there), §20.4.1's `Nolinks` bit and its previous/next handles, an R15 `CMC`
 * colour (a bare index), a class record of its own, LAYOUT as a class, no
 * hatch gradient, and 3D solids as enciphered SAT text (version 400), read by
 * `acisSat.ts`.
 *
 * ⚠ One import of each (~12 s together — the 2000 file is 7.2 MB).
 */

const R2000 = "fixtures/dwg/library-final-model-AC1015.dwg";
const R2018 = "fixtures/dwg/library-final-model-AC1032.dwg";
const bytes2000 = new Uint8Array(readFileSync(R2000));
const bytes2018 = new Uint8Array(readFileSync(R2018));

type Loose = Record<string, unknown>;
const round = (_k: string, v: unknown) => (typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v);
const content = (e: Entity) => {
  const { id: _id, order: _order, ...rest } = e as unknown as Loose;
  return JSON.stringify(rest, round);
};
const multiset = (xs: string[]) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
};
const all = (r: DwgImportResult) => [...r.entities, ...r.blocks.flatMap((b) => b.entities)];
const is3d = (e: Entity) => e.type === "solid" || e.type === "surface";
const census = (es: readonly Entity[]) => {
  const out: Record<string, number> = {};
  for (const e of es) out[e.type] = (out[e.type] ?? 0) + 1;
  return out;
};
/** A body's type, layer and mesh box. */
const body = (e: Entity) => {
  const prim = (e as unknown as Loose).primitive as { mesh?: { verts: number[] } } | undefined;
  const faces = (e as unknown as Loose).faces as { mesh: { verts: number[] } }[] | undefined;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const m of prim?.mesh ? [prim.mesh] : (faces ?? []).map((f) => f.mesh))
    for (let i = 0; i < m.verts.length; i += 3)
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k]!, m.verts[i + k]!);
        hi[k] = Math.max(hi[k]!, m.verts[i + k]!);
      }
  return { key: `${e.type}|${(e as unknown as Loose).layerId}`, box: [...lo, ...hi] };
};

let a: DwgImportResult;
let b: DwgImportResult;
beforeAll(async () => {
  await loadKernel();
  let n = 0;
  a = importDwgWithEveryBlock(bytes2000, () => `e${++n}` as never)!;
  b = importDwgWithEveryBlock(bytes2018, () => `e${++n}` as never)!;
}, 120_000);

describe("the R13–R15 container", () => {
  it("⚠ the section locators name the classes and the object map, and the map's offsets are the file's", () => {
    const records = readDwgHeader(bytes2000)!.sections!;
    expect(records.map((r) => r.id)).toEqual([0, 1, 2, 3, 4, 5]);
    const s = openDwgSections(bytes2000)!;
    const map = readDwgObjectMap(s.section("AcDb:Handles")!)!;
    expect(map.length).toBe(16_105);
    // Absolute: every object lies inside the file, past the class section.
    const classesEnd = records[1]!.offset + records[1]!.size;
    expect(map.every((r) => r.offset > classesEnd && r.offset < bytes2000.length)).toBe(true);
  });

  it("⚠ §10.1's class list: 32 classes, each with the 2018 save's number and name", () => {
    const mine = readDwgClasses(openDwgSections(bytes2000)!.section("AcDb:Classes")!, "AC1015")!;
    const theirs = readDwgClasses(openDwgSections(bytes2018)!.section("AcDb:Classes")!)!;
    expect(mine.size).toBe(32);
    for (const [number, cls] of mine) expect(theirs.get(number)?.dxfName, `class ${number}`).toBe(cls.dxfName);
    // ⚠ LAYOUT is a CLASS here (502), not R2004's fixed 0x52.
    expect(mine.get(502)?.dxfName).toBe("LAYOUT");
  });
});

describe("⛔⛔ the 2000 import equals the 2018 import", () => {
  it("imports, nothing unreadable, and is NOT marked untested", () => {
    expect(a).toBeTruthy();
    expect(a.unreadable).toBe(0);
    expect(a.untestedVersion).toBeNull();
  });

  it("⚠⚠ the census, type for type — solids and surfaces included", () => {
    expect(census(a.entities)).toEqual(census(b.entities));
    expect(census(a.blocks.flatMap((x) => x.entities))).toEqual(census(b.blocks.flatMap((x) => x.entities)));
    expect(census(a.entities)).toEqual({
      arc: 1437,
      blockref: 200,
      circle: 994,
      ellipse: 3,
      hatch: 72,
      line: 7386,
      polyline: 452,
      // 710 since 2026-10-02: the two walls with an inward cylinder (`dwgSolidsCurved.test.ts`).
      solid: 710,
      spline: 1,
      surface: 20,
    });
  });

  it("⚠⚠ every 2D entity IDENTICAL in content — 10,760, as a multiset", () => {
    const flat = (r: DwgImportResult) => all(r).filter((e) => !is3d(e)).map(content);
    const mine = flat(a);
    expect(mine.length).toBe(10_760);
    expect(multiset(mine)).toEqual(multiset(flat(b)));
  });

  it("⚠ 61 layers, 13 block definitions and 2 sheets, identical", () => {
    const layers = (r: DwgImportResult) => r.layers.map((l) => JSON.stringify(l, round)).sort();
    expect(layers(a)).toEqual(layers(b));
    const defs = (r: DwgImportResult) =>
      r.blocks
        .map((x) => {
          const { id: _id, entities: _e, ...rest } = x as unknown as Loose;
          return JSON.stringify(rest, round);
        })
        .sort();
    expect(defs(a)).toEqual(defs(b));
    expect(a.layouts.map((l) => JSON.stringify(l, round))).toEqual(b.layouts.map((l) => JSON.stringify(l, round)));
  });

  /**
   * ⚠⚠ **839 of 839 placed from SAT text** — until 2026-10-02 two were refused,
   * as in the 2018 save: walls whose inner cylinder has a negative cosine. Joined by layer and box to 0.1 unit, not 0.01:
   * the 2000 file's header is not read (`dwgHeaderSection.ts` is R2007+), so
   * its `INSUNITS` (inches) is not known and the mesher's floor is the
   * millimetre one — a coarser facet on the smallest cylinders, which moves a
   * box edge by up to 0.05. The geometry is the same; the triangles are not.
   */
  it("⚠⚠ 839 of 839 ACIS models placed from SAT 400, each matching a 2018 body by layer and box", () => {
    expect(a.solids.placed).toBe(839);
    expect(Object.fromEntries(a.solids.refused)).toEqual(Object.fromEntries(b.solids.refused));
    const theirs = all(b).filter(is3d).map(body);
    const used = new Set<number>();
    let unmatched = 0;
    for (const mine of all(a).filter(is3d).map(body)) {
      const k = theirs.findIndex(
        (t, i) => !used.has(i) && t.key === mine.key && t.box.every((v, j) => Math.abs(v - mine.box[j]!) <= 0.1),
      );
      if (k < 0) unmatched++;
      else used.add(k);
    }
    expect(unmatched).toBe(0);
    expect(used.size).toBe(theirs.length);
  });
});
