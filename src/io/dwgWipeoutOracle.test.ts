import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importDwg } from "./dwgImport";
import { importDxf } from "./dxfImport";
import type { Entity, EntityId } from "../engine/scene/entity";
import { corpusPath, realName, withPrivate } from "../testing/privateFixtures";

/**
 * ⚠⚠ **THE FREE ORACLE, POINTED AT §7.6a's WIPEOUT ON THE DWG SIDE.**
 *
 * Two importers that share no code, reading one drawing in two formats. **This
 * is the strongest instrument this repository has** and it costs nothing: the
 * DXF wipeout path was verified against ezdxf in August, so the DXF answer is
 * itself anchored outside this repo, and the DWG reader written today has to
 * meet it.
 *
 * ## ⚠ AND IT NEEDED NOBODY'S PERMISSION
 *
 * This was very nearly asked of the owner as part of the image specimen, on the
 * reasoning that *a DXF WIPEOUT is an IMAGE with a 1 × 1 size*. **The tripwire
 * in `dwgImageWitness.test.ts` said otherwise**: `6200-004 GUEST ROOM` already
 * contains two, in both formats. ⚠ The first reading of that finding was wrong
 * in the other direction — a bare-name grep reported wipeouts in all three
 * drawings, because the reference application writes a CLASSES record whether
 * or not an instance exists. **Group code `0` in ENTITIES, group code `1` in
 * CLASSES.**
 */

const CORPUS = corpusPath();
const DWG = realName(`${CORPUS}6200-004 GUEST ROOM.dwg`);
const DXF = realName(`${CORPUS}6200-004 GUEST ROOM.dxf`);

/** Every mask in the drawing, wherever it lives — these two are inside a BLOCK. */
const masksOf = (r: { entities: Entity[]; blocks: { entities: Entity[] }[] }): Entity[] => [
  ...r.entities,
  ...r.blocks.flatMap((b) => b.entities),
].filter((e) => (e as { mask?: boolean }).mask === true);

const loopsOf = (e: Entity): { x: number; y: number }[][] =>
  (e as unknown as { loops: { x: number; y: number }[][] }).loops ?? [];

it("⚠ the corpus is wholly absent, or it holds BOTH formats — never one", () => {
  // ⚠⚠ Never skips: an oracle needs two witnesses, and half a pair present is a
  // rename rather than a machine without the corpus.
  if (existsSync(CORPUS)) expect(existsSync(DWG)).toBe(existsSync(DXF));
});

/**
 * ⚠ 60s. Reading `6200-004 GUEST ROOM.dxf` — 1.4 million lines — plus the DWG
 * takes seconds alone and more when the suite runs it beside 686 other files.
 * **The imports are shared across these tests precisely so it is paid once**;
 * the timeout covers the load, not repeated work.
 */
withPrivate([DWG, DXF]).describe(
  "⚠⚠ the DWG's wipeouts land where the DXF's do",
  { timeout: 60_000 },
  () => {
    /**
     * ⚠ Imported ONCE and shared. `6200-004 GUEST ROOM.dxf` is 1.4 million
     * lines, and re-reading it per test timed the suite out — the assertions
     * are about one drawing, not about doing the work three times.
     */
    let n = 0;
    let dwgCache: ReturnType<typeof importDwg> | undefined;
    let dxfCache: ReturnType<typeof importDxf> | undefined;
    const fromDwg = () =>
      (dwgCache ??= importDwg(readFileSync(DWG) as Uint8Array, () => `a${++n}` as EntityId));
    const fromDxf = () =>
      (dxfCache ??= importDxf(readFileSync(DXF, "utf8") as string, () => `b${++n}` as EntityId));

    it("⚠⚠ TWO masks in each, from readers that share no code", () => {
      /**
       * ⚠ The count is the first thing and not a formality: the DWG reported
       * these as 2 unmapped objects before today, so 2 is what the reader has
       * to turn into geometry — not 1, and not 3 by reading a class record as
       * an instance.
       */
      expect(masksOf(fromDwg()!)).toHaveLength(2);
      expect(masksOf(fromDxf())).toHaveLength(2);
    });

    it("⚠⚠ and their GEOMETRY agrees — the assertion the count cannot make", () => {
      /**
       * ⚠⚠ **A mask in the right place and a mask of the right shape are
       * different claims, and only this one catches the boundary formula.** The
       * plausible misreading — `V·(y + 0.5)` instead of `V·(H − y − 0.5)` — is
       * out by the whole width of the image, 76.9 units, so it produces two
       * masks of the correct vertex count hiding entirely the wrong thing.
       */
      const dwg = masksOf(fromDwg()!)
        .map(loopsOf)
        .flat()
        .map((l) => l.map((p) => [p.x, p.y] as const));
      const dxf = masksOf(fromDxf())
        .map(loopsOf)
        .flat()
        .map((l) => l.map((p) => [p.x, p.y] as const));

      expect(dwg).toHaveLength(dxf.length);
      // ⚠ Order is not guaranteed to match between the two object streams, so
      // they are compared as a SET keyed on rounded geometry — a comparison
      // that would pass on order alone is not comparing the geometry.
      const key = (l: readonly (readonly [number, number])[]) =>
        l.map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`).join(" ");
      expect(new Set(dwg.map(key))).toEqual(new Set(dxf.map(key)));
    });

    it("⚠ the masks are real geometry, not two empty loops agreeing about nothing", () => {
      /**
       * ⚠⚠ **The vacuity guard.** Two readers that both produce nothing agree
       * perfectly. Measured from the DXF side in August: 3.0-unit bands 76.9
       * and 95.6 long, staple-shaped, 8 distinct vertices each.
       */
      for (const m of masksOf(fromDwg()!)) {
        const loop = loopsOf(m)[0] ?? [];
        expect(loop.length).toBeGreaterThanOrEqual(4);
        const xs = loop.map((p) => p.x);
        const ys = loop.map((p) => p.y);
        const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
        expect(span).toBeGreaterThan(50);
      }
    });
  },
);
