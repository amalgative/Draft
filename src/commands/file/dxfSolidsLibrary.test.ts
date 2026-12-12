import { beforeAll, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importDxf } from "../../io/dxfImport";
import { importDwg } from "../../io/dwgImport";
import { loadKernel } from "../../engine/scene/boolean";
import { signedVolume } from "../../io/threeDmBrep";
import type { Entity } from "../../engine/scene/entity";
import { privatePath, withPrivate } from "../../testing/privateFixtures";

/**
 * ⛔⛔ WITNESS: the library model saved from the reference application as DXF
 * R2010 (SAT text in each 3DSOLID), R2013 and R2018 (SAB in `ACDSDATA`) — every
 * solid and surface against the SAME model read from the reference application's
 * own DWG by the DWG door.
 *
 * ## ⚠⚠ The oracle is the DWG door, not the DXF door
 *
 * `importDwg` reads the DWG's data storage section with its own container code
 * — nothing it does for a solid passes through `dxfImport`, `readAcdsData`,
 * `acisModelOf` or `acisSat.ts`. It was measured on this very model before this
 * slice existed. **Each DXF must give the same bodies: per body, the same
 * triangle count and the same bounding box.**
 *
 * ⚠ Since 2026-10-02 all 839 are placed on every door: the two below were walls
 * whose inner cylinder has a NEGATIVE cosine, which `acisBrep.ts` now reads.
 *
 * MEASURED 2026-09-24, all three DXFs: **837 of 839 placed** (817 solids and 20
 * surfaces; 728 in model space, 109 in block definitions) — exactly the DWG
 * door's 837, body for body — and **the same 2 refused for the same reason**,
 * `surfaces`: two 3DSOLIDs (handles 30C98, 30CA4) with a TRUE cone, which
 * `acisBrep.ts` refuses by name on both doors. Model space's 2D census is the
 * DWG's type for type: 7,386 lines, 1,437 arcs, 994 circles, 452 polylines,
 * 200 references, 72 hatches, 3 ellipses, 1 spline. ~6–16 s per file.
 * ⚠ The bodies are compared as a SORTED MULTISET, because neither door keeps a
 * handle on an entity; a body placed at the wrong spot changes its box, and a
 * body lost or doubled changes the count.
 *
 * ⚠ The DXFs are the model's author's own files, 10–15 MB each, kept outside the
 * repository under the private root's `library/` (`testing/privateRoot.ts`).
 * This SKIPS where they are absent; the committed subset in
 * `dxfSolidsSubset.test.ts` always runs. The DWG is the committed
 * `library-final-model-AC1032.dwg` — byte-identical (SHA-256 `20b8826f…`) to the
 * upload this test first read from a session's upload folder, which no other
 * machine has, until 2026-10-18, when the saving account's name in it was replaced
 * at the same length (now `01759fdb…`; `fixtures/dwg/PROVENANCE.md`). Draft imports
 * both identically.
 */
const LIB = privatePath("library/");
const DWG = "fixtures/dwg/library-final-model-AC1032.dwg";
const DXFS = ["2010", "2013", "2018"].map((y) => `${LIB}${y}_Library_final_model.dxf`);

/** Every body in a result, model space, blocks and sheets alike. */
function bodies(r: { entities: Entity[]; blocks: { entities: Entity[] }[]; layouts: { entities: Entity[] }[] }) {
  return [...r.entities, ...r.blocks.flatMap((b) => b.entities), ...r.layouts.flatMap((l) => l.entities)].filter(
    (e) => e.type === "solid" || e.type === "surface",
  );
}
/** Every vertex array an entity carries — a solid's mesh, a surface's faces'. */
function meshesOf(e: unknown): { verts: number[]; tris: number[] }[] {
  const out: { verts: number[]; tris: number[] }[] = [];
  const walk = (v: unknown) => {
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.verts) && Array.isArray(o.tris)) {
      out.push(o as { verts: number[]; tris: number[] });
      return;
    }
    for (const k of Object.keys(o)) walk(o[k]);
  };
  walk(e);
  return out;
}
function signature(e: Entity): string {
  const ms = meshesOf(e);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  let tris = 0;
  for (const m of ms) {
    tris += m.tris.length / 3;
    for (let i = 0; i < m.verts.length; i += 3)
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k]!, m.verts[i + k]!);
        hi[k] = Math.max(hi[k]!, m.verts[i + k]!);
      }
  }
  // ⚠ To a millionth of a unit: the three readers parse the same doubles, and a
  // text double printed to 19 digits reads back exactly — so this is equality,
  // with room only for the last digit of a coordinate in the tens of thousands.
  const r = (x: number) => x.toFixed(6);
  return `${e.type} ${tris} ${lo.map(r).join(",")} ${hi.map(r).join(",")}`;
}

withPrivate([DWG, ...DXFS]).describe("⛔⛔ witness: the library model as DXF, against the same model as DWG", () => {
  let reference: string[] = [];
  let referenceTypes = new Map<string, number>();
  let referenceRefused: [string, number][] = [];
  let referencePlaced = 0;
  beforeAll(async () => {
    await loadKernel();
    let n = 0;
    const dwg = importDwg(new Uint8Array(readFileSync(DWG)), () => `w${n++}`);
    if (!dwg) throw new Error("the DWG reference did not read");
    reference = bodies(dwg).map(signature).sort();
    referenceTypes = census(dwg.entities);
    referenceRefused = [...dwg.solids.refused];
    referencePlaced = dwg.solids.placed;
  }, 300_000);

  for (const file of DXFS) {
    test(`every solid and surface in ${file.slice(LIB.length)} is the DWG's, body for body`, () => {
      let n = 0;
      const r = importDxf(readFileSync(file, "utf8") as string, () => `x${n++}`);
      const mine = bodies(r).map(signature).sort();
      // ⚠ Whatever the DWG door refuses — by reason — the DXF door must refuse
      // the same for the same reason, and place the rest (since 2026-10-02: none).
      expect([...r.solids.refused]).toEqual(referenceRefused);
      expect(r.solids.placed).toBe(referencePlaced);
      expect(r.solids.placed + [...r.solids.refused.values()].reduce((a, b) => a + b, 0)).toBe(839);
      expect(mine.length).toBe(reference.length);
      const diff = mine.filter((s, i) => s !== reference[i]);
      expect(diff.slice(0, 5)).toEqual([]);
      // ⚠ None inside out: the BODY's mesh, not its faces' (each face is open).
      const inside = bodies(r)
        .filter((b) => b.type === "solid")
        .filter((b) => !(signedVolume((b as unknown as { primitive: { mesh: { verts: number[]; tris: number[] } } }).primitive.mesh) > 0));
      expect(inside).toHaveLength(0);
      // The 2D: model space, type by type, as the DWG door placed it.
      expect([...census(r.entities)]).toEqual([...referenceTypes]);
    }, 300_000);
  }
});

function census(es: readonly Entity[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of es) m.set(e.type, (m.get(e.type) ?? 0) + 1);
  return new Map([...m].sort());
}
