import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
// ⚠ `importDwgWithEveryBlock` (0.6.7): this measures DECODING, so the blocks a drawing no longer keeps — its dimension pictures, spaces and arrowheads — stay in the sample. `importBlocks.ts`.
import { importDwgWithEveryBlock, type DwgImportResult } from "./dwgImport";
import { loadKernel } from "../engine/scene/boolean";
import type { Entity } from "../engine/scene/entity";
import { dwgFormatOf, readDwgClasses, readDwgCommonEntity, readDwgInlineAcis, readDwgObjectMap, readDwgObjectPreamble } from "./convert/dwg";
import { DwgBits } from "./convert/dwgBits";
import { openDwgSections } from "./convert/dwgR2007";
import { readSab } from "./acisSab";

/**
 * ⛔⛔ THE LIBRARY MODEL'S 2004 SAVE, IMPORTED, AGAINST THE SAME MODEL SAVED AS 2018.
 *
 * `library-final-model-AC1018.dwg` and
 * `library-final-model-AC1032.dwg` are one model (the final model) saved
 * by the reference application as 2004 and as 2018 —
 * `fixtures/dwg/PROVENANCE.md`. The 2018 import is Draft's verified R2010+
 * path. **Everything the 2004 path produces is compared to it**, by content,
 * because the importer mints its own ids.
 *
 * ⚠⚠ **What R2004 changed for the reader** (see `docs/formats/DWG_R2007.md` §3): every `TV`
 * is INLINE — an 8-bit string at its field's position, with a NUL counted in
 * its length — rather than in R2007+'s string stream; the class list is its
 * own record; table records carry bits R2007+ dropped (`Xdep`, the block
 * header's `64-flag`, the layer's XDic bit). **None of it had met a file.**
 *
 * ⚠ One import of each (~12 s together).
 */

const R2004 = "fixtures/dwg/library-final-model-AC1018.dwg";
const R2018 = "fixtures/dwg/library-final-model-AC1032.dwg";
const bytes2004 = new Uint8Array(readFileSync(R2004));
const bytes2018 = new Uint8Array(readFileSync(R2018));

type Loose = Record<string, unknown>;
const round = (_k: string, v: unknown) => (typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v);
/**
 * An entity without its minted id — and without its draw `order`, a running
 * count over the whole drawing: it counts solids too, and any solid one save
 * places and the other refuses shifts everything drawn after it (the 688 this
 * file's solids once were, before `readSab` read their vertices).
 */
const content = (e: Entity) => {
  const { id: _id, order: _order, ...rest } = e as unknown as Loose;
  return JSON.stringify(rest, round);
};
const multiset = (xs: string[]) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
};
const flat = (r: DwgImportResult) =>
  [...r.entities, ...r.blocks.flatMap((b) => b.entities)].filter((e) => e.type !== "solid" && e.type !== "surface");
const census = (es: readonly Entity[]) => {
  const out: Record<string, number> = {};
  for (const e of es) if (e.type !== "solid" && e.type !== "surface") out[e.type] = (out[e.type] ?? 0) + 1;
  return out;
};

let a: DwgImportResult;
let b: DwgImportResult;
beforeAll(async () => {
  await loadKernel();
  let n = 0;
  a = importDwgWithEveryBlock(bytes2004, () => `e${++n}` as never)!;
  b = importDwgWithEveryBlock(bytes2018, () => `e${++n}` as never)!;
}, 120_000);

describe("⛔⛔ the 2004 import equals the 2018 import, in 2D", () => {
  it("imports, nothing unreadable, and is NOT marked untested", () => {
    expect(a).toBeTruthy();
    expect(a.unreadable).toBe(0);
    expect(a.untestedVersion).toBeNull();
  });

  it("⚠⚠ the 2D census, type for type — model space and inside blocks", () => {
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
      spline: 1,
    });
  });

  it("⚠⚠ every 2D entity IDENTICAL in content — hatches, blocks and all — as a multiset", () => {
    const mine = flat(a).map(content);
    expect(mine.length).toBe(10_760);
    expect(multiset(mine)).toEqual(multiset(flat(b).map(content)));
  });

  it("⚠ 61 layers with colours, linetypes, weights and state; 13 blocks by name; 2 layouts", () => {
    const layers = (r: DwgImportResult) => r.layers.map((l) => JSON.stringify(l, round)).sort();
    expect(a.layers.length).toBe(61);
    expect(layers(a)).toEqual(layers(b));
    // Every field of every definition but its minted id and its entities —
    // name, base point, xref source — as the 2018 save has it.
    const defs = (r: DwgImportResult) =>
      r.blocks
        .map((x) => {
          const { id: _id, entities: _e, ...rest } = x as unknown as Loose;
          return JSON.stringify(rest, round);
        })
        .sort();
    expect(defs(a)).toEqual(defs(b));
    expect(a.blocks.length).toBe(13);
    expect(a.layouts.map((l) => JSON.stringify(l, round))).toEqual(b.layouts.map((l) => JSON.stringify(l, round)));
  });

  it("⚠ the class list: 32 classes read inline, each with the 2018 save's number and name", () => {
    const sections = openDwgSections(bytes2004)!;
    const mine = readDwgClasses(sections.section("AcDb:Classes")!, "AC1018")!;
    const theirs = readDwgClasses(openDwgSections(bytes2018)!.section("AcDb:Classes")!)!;
    expect(mine.size).toBe(32);
    for (const [number, cls] of mine) expect(theirs.get(number)?.dxfName, `class ${number}`).toBe(cls.dxfName);
  });
});

describe("⛔ the 2004 solids — SAB 20800, inside each object", () => {
  /**
   * ⛔⛔ **All 839 of the drawing's ACIS models are inline SAB version 20800.**
   * Until `readSab` learned the older vertex shape, `acisBrep.ts` refused 687 of
   * them at their first vertex: it reads the point at field 5, where SAB 21200+
   * puts it, and **a 20800 vertex has no int before its point** —
   * `[attrib, id, pattern, edge, point]`. The same shape difference `acisSat.ts`
   * normalises for SAT 400. The 151 that placed before were the spheres, which
   * have no vertices.
   *
   * Joined to the 2018 bodies by layer and box to ±0.1: the 2004 header is not
   * read, so `INSUNITS` is unknown and the smallest cylinders facet coarser.
   */
  it("⚠⚠ 839 of 839 placed — the two walls with an inward cylinder too, since 2026-10-02 — each matching a 2018 body", () => {
    expect(a.solids.placed).toBe(839);
    expect(Object.fromEntries(a.solids.refused)).toEqual(Object.fromEntries(b.solids.refused));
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
    const bodies = (r: DwgImportResult) =>
      [...r.entities, ...r.blocks.flatMap((x) => x.entities)].filter((e) => e.type === "solid" || e.type === "surface").map(body);
    const theirs = bodies(b);
    const used = new Set<number>();
    let unmatched = 0;
    for (const mine of bodies(a)) {
      const k = theirs.findIndex(
        (t, i) => !used.has(i) && t.key === mine.key && t.box.every((v, j) => Math.abs(v - mine.box[j]!) <= 0.1),
      );
      if (k < 0) unmatched++;
      else used.add(k);
    }
    expect(unmatched).toBe(0);
    expect(used.size).toBe(theirs.length);
  });

  it("⚠ the shape itself: a 20800 vertex is stored without its int, and readSab supplies one", () => {
    const s = openDwgSections(bytes2004)!;
    const fmt = dwgFormatOf("AC1018");
    const objects = s.section("AcDb:AcDbObjects")!;
    for (const row of readDwgObjectMap(s.section("AcDb:Handles")!)!) {
      const pre = readDwgObjectPreamble(objects, row.offset, fmt);
      if (pre?.type !== 0x26) continue;
      const data = objects.subarray(row.offset, row.offset + pre.size + 16);
      const bits = new DwgBits(data);
      readDwgCommonEntity(bits, fmt, false);
      const inline = readDwgInlineAcis(bits, data.length);
      if (inline?.kind !== "sab") continue;
      const model = readSab(inline.bytes);
      if (!model.ok) continue;
      const vertex = model.value.records.find((r) => r.type === "vertex");
      if (!vertex) continue;
      expect(model.value.version).toBe(20800);
      // attrib, id, pattern, edge, the INSERTED int, point — SAB 22300's layout.
      expect(vertex.fields.map((f) => f.t)).toEqual(["pointer", "int", "pointer", "pointer", "int", "pointer"]);
      expect((vertex.fields[4] as { v: number }).v).toBe(0);
      const point = model.value.records[(vertex.fields[5] as { v: number }).v];
      expect(point?.type).toBe("point");
      return;
    }
    throw new Error("no 3DSOLID with a vertex was found");
  });
});
