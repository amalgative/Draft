import { describe, expect } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { itPrivate, privatePath } from "../../testing/privateFixtures";
import { readDwgInto } from "./readDwg";
import { Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import type { ConvertHost } from "../../io/convert/convert";
import type { Entity, SolidEntity } from "../../engine/scene/entity";
import { signedVolume } from "../../io/threeDmBrep";

/**
 * ⛔⛔ THE REAL 2007 DRAWING THROUGH OPEN'S DOOR — the file that was told "may be
 * damaged" on 2026-09-24, and then refused by name, now opened.
 *
 * ⚠⚠ **A file of its own, for `readDwgSolids.test.ts`'s reason**: the manifold
 * kernel is a module singleton, and a solid read before it loads has no plan
 * outline. Here nothing loads it but `readDwgInto` — which asks
 * `dwgHoldsAcisModels` first. **That question answered "no" for every 2007
 * drawing until this file existed**: it looked only in the R2013+ data storage
 * section, and a 2007 solid keeps its model inside its own object.
 *
 * The content comparison against the 2018 twin is `dwgR2007Import.test.ts`;
 * this is the wiring.
 *
 * ⛔⛔ **The drawing is in the PRIVATE ROOT since 2026-10-18**, at
 * `library/library-sketch-AC1021.dwg` (`fixtures/dwg/PROVENANCE.md` says why),
 * so this test runs only where the root is. ⚠ **Without it, nothing public opens
 * a 2007 drawing through OPEN** — it was the repository's only AC1021 file — so
 * `dwgHoldsAcisModels`' answer for a 2007 solid, and an R2007 file reaching the
 * native reader without a version sentence, go unwitnessed in a public clone.
 * `readDwg.test.ts` still holds the refusal path with a fake AC1021 header.
 */
const LIBRARY_2007 = privatePath("library/library-sketch-AC1021.dwg");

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

describe("⛔⛔ witness: the real 2007 drawing through OPEN's door (private root)", () => {
  itPrivate("opens, says nothing about its version, and every one of its 749 models has a plan", [LIBRARY_2007], async () => {
    const bytes = new Uint8Array(readFileSync(LIBRARY_2007));
    const drawing = new Drawing("d1", "D");
    const said: string[] = [];
    const ctx = {
      drawing,
      history: historyFor(drawing),
      echo: (text: string) => said.push(text),
      nextId: () => drawing.nextId(),
    };
    const ok = await readDwgInto(ctx, "/x/Library_sketch.dwg", host(bytes));
    expect(ok).toBe(true);
    // Verified, so not called untested; nothing refused, so no solid sentence.
    expect(said.filter((s) => /no drawing this old|3D solid|2007–2009 format|may be damaged/.test(s))).toEqual([]);

    const model = [...drawing.modelSpace().all()];
    const inBlocks = drawing.blocks().flatMap((b) => b.entities as Entity[]);
    const solids = [...model, ...inBlocks].filter((e): e is SolidEntity => e.type === "solid");
    expect(solids).toHaveLength(731);
    expect(model.filter((e) => e.type === "surface")).toHaveLength(18);
    const mesh = (s: SolidEntity) => (s.primitive as { mesh: { verts: number[]; tris: number[] } }).mesh;
    expect(solids.filter((s) => signedVolume(mesh(s)) <= 0)).toHaveLength(0);
    expect(solids.filter((s) => !(s.primitive as { plan: unknown[] }).plan.length)).toHaveLength(0);
  }, 300_000);
});
