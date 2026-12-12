import { describe, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { readDwgInto } from "./readDwg";
import { Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import type { ConvertHost } from "../../io/convert/convert";
import type { Entity, SolidEntity } from "../../engine/scene/entity";
import {
  assembleDwgSection,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
} from "../../io/convert/dwg";
import { readDwgHeaderSection } from "../../io/convert/dwgHeaderSection";
import { signedVolume } from "../../io/threeDmBrep";

/**
 * ⛔⛔ THE ONE FULL IMPORT of the library model — through the drafter's own
 * door, `readDwgInto`, into a drawing. It always runs: the model is a committed
 * fixture since 2026-09-24 (`fixtures/dwg/PROVENANCE.md`). The cheap per-kind
 * checks are in `dwgSolids.test.ts`.
 *
 * ⚠⚠ **A file of its own, and that is part of the test.** The manifold kernel
 * is a module singleton: once anything in a file has loaded it, a door that
 * forgot to load it still produces plans. Vitest isolates FILES, so here
 * nothing loads it but `readDwgInto` — and a solid read without it has no plan
 * outline and draws nothing in plan.
 *
 * ⚠ It is also the only test of the `importDwg` WIRING for solids — the type
 * gate, the lookup by handle, `dwgHoldsAcisModels` — because Draft's DWG writer
 * has no 3DSOLID, so no fixture of our own can hold one.
 *
 * ⚠ Measured 2026-09-24: ~4 s alone, ~10 s under a full suite's load.
 */
const LIBRARY = "fixtures/dwg/library-sketch-solids-AC1032.dwg";

function host(bytes: Uint8Array): ConvertHost {
  return {
    async readBytes() {
      return bytes;
    },
    async readText() {
      return "";
    },
  };
}

describe("⛔⛔ witness: the library model through OPEN's door (always runs)", () => {
  test("749 of 749 placed, none inside out, every one with a plan, on the reference application's own extents", async () => {
    const bytes = new Uint8Array(readFileSync(LIBRARY));
    const drawing = new Drawing("d1", "D");
    const said: string[] = [];
    const ctx = {
      drawing,
      history: historyFor(drawing),
      echo: (text: string) => said.push(text),
      nextId: () => drawing.nextId(),
    };
    const ok = await readDwgInto(ctx, "/x/Library.dwg", host(bytes));
    expect(ok).toBe(true);
    // Nothing refused, so no refusal sentence.
    expect(said.filter((s) => /3D solid/.test(s))).toEqual([]);

    const model = [...drawing.modelSpace().all()];
    const inBlocks = drawing.blocks().flatMap((b) => b.entities as Entity[]);
    const solids = [...model, ...inBlocks].filter((e): e is SolidEntity => e.type === "solid");
    const surfaces = model.filter((e) => e.type === "surface");
    // 731 solids — 567 in model space, 164 inside block definitions — and 18 surfaces.
    expect(solids).toHaveLength(731);
    expect(surfaces).toHaveLength(18);

    const mesh = (s: SolidEntity) => (s.primitive as { mesh: { verts: number[]; tris: number[] } }).mesh;
    expect(solids.filter((s) => signedVolume(mesh(s)) <= 0)).toHaveLength(0);
    expect(solids.filter((s) => !(s.primitive as { plan: unknown[] }).plan.length)).toHaveLength(0);

    // ⚠⚠ The reference application's oracle: the header's EXTMIN/EXTMAX, over
    // model space.
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const s of model.filter((e): e is SolidEntity => e.type === "solid")) {
      const v = mesh(s).verts;
      for (let i = 0; i < v.length; i += 3)
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k]!, v[i + k]!);
          hi[k] = Math.max(hi[k]!, v[i + k]!);
        }
    }
    const system = readDwgSystemHeader(bytes)!;
    const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
    const page = pages.find((p) => p.number === system.sectionMapId)!;
    const sections = readDwgSectionMap(bytes, page.address)!;
    const header = readDwgHeaderSection(
      assembleDwgSection(bytes, pages, sections.find((s) => s.name === "AcDb:Header")!)!,
      "AC1032",
    ).section.values;
    const extMin = header.EXTMIN as number[];
    const extMax = header.EXTMAX as number[];
    for (let k = 0; k < 3; k++) {
      expect(lo[k]).toBeCloseTo(extMin[k]!, 6);
      expect(hi[k]).toBeCloseTo(extMax[k]!, 6);
    }
  }, 300_000);
});
