import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importDwg } from "./dwgImport";
import { importDxf } from "./dxfImport";
import type { Entity, EntityId } from "../engine/scene/entity";
import { corpusPath, realName, withPrivate } from "../testing/privateFixtures";

/**
 * ⚠⚠ **THE FREE ORACLE ON §20.4.48's MULTILEADER** — the record that sat unread
 * for months behind a run-up nobody could explain.
 *
 * ⚠ It was never this record's fault. **The prefix was `BLL`'s length**, and
 * once §20.2's graphics were skipped correctly the entity's first field reads
 * `BS = 2` — exactly the version its own DXF twin states in group 270.
 *
 * ## ⚠⚠ THE LAYOUT WAS SETTLED BY THE POPULATION, NOT BY A RECORD
 *
 * Two candidate readings fit the first record equally. **One of them fails
 * seven of the 116 and the other is exact on all of them** — and the thing they
 * were measured against is the OVERALL SCALE, whose bit offset differs per
 * record because the leader roots before it are variable. *A layout that fits
 * one record is a coincidence; a layout that lands on 116 different offsets is
 * the layout.*
 */

const CORPUS = corpusPath();
const DWG = realName(`${CORPUS}6200-004 GUEST ROOM.dwg`);
const DXF = realName(`${CORPUS}6200-004 GUEST ROOM.dxf`);

type Leader = { dimType?: string };
const leadersOf = (es: Entity[]): Entity[] =>
  es.filter((e) => e.type === "dimension" && (e as unknown as Leader).dimType === "leader");

it("⚠ the corpus is wholly absent, or it holds BOTH formats — never one", () => {
  // ⚠⚠ Never skips: an oracle needs two witnesses, and half a pair present is a
  // rename rather than a machine without the corpus.
  if (existsSync(CORPUS)) expect(existsSync(DWG)).toBe(existsSync(DXF));
});

withPrivate([DWG, DXF]).describe(
  "⚠⚠ the DWG's multileaders arrive as the DXF's do",
  { timeout: 60_000 },
  () => {
    let n = 0;
    let dwgCache: ReturnType<typeof importDwg> | undefined;
    let dxfCache: ReturnType<typeof importDxf> | undefined;
    /** ⚠ Imported once and shared — the DXF is 1.4 million lines. */
    const fromDwg = () =>
      (dwgCache ??= importDwg(readFileSync(DWG) as Uint8Array, () => `m${++n}` as EntityId));
    const fromDxf = () =>
      (dxfCache ??= importDxf(readFileSync(DXF, "utf8") as string, () => `x${++n}` as EntityId));
    const allOf = (r: { entities: Entity[]; blocks: { entities: Entity[] }[] }) => [
      ...r.entities,
      ...r.blocks.flatMap((b) => b.entities),
    ];

    it("⚠⚠ ONE LEADER PER LINE, and both readers agree on how many", () => {
      /**
       * ⚠ 116 multileader records carrying 125 leader lines between them — 108
       * with one, seven with two, one with three. **The count is the assertion
       * that a reader which stopped at the first line would fail**, and it is
       * the choice `dxfImport` already made for its own reason: an mleader can
       * carry several arrows off one note and Draft's leader is one arrow.
       */
      const dwg = leadersOf(allOf(fromDwg()!)).length;
      const dxf = leadersOf(allOf(fromDxf())).length;
      expect(dwg, "the DWG produced no leaders at all").toBeGreaterThan(0);
      expect(dwg).toBe(dxf);
    });

    it("⚠⚠ and they land in the same PLACES — the assertion a count cannot make", () => {
      /**
       * ⚠ A reader off by a field produces the right number of leaders in the
       * wrong world. **Compared as a SET of rounded arrow points**, because the
       * two object streams need not agree on order.
       */
      const pointsOf = (es: Entity[]) =>
        new Set(
          es.map((e) => {
            // ⚠ `origin1` is the leader's ARROW point — the end that touches
            // what the note is about, and the one a drafter would notice moving.
            const d = e as unknown as { origin1?: { x: number; y: number } };
            return d.origin1 ? `${d.origin1.x.toFixed(4)},${d.origin1.y.toFixed(4)}` : "?";
          }),
        );
      const dwg = pointsOf(leadersOf(allOf(fromDwg()!)));
      const dxf = pointsOf(leadersOf(allOf(fromDxf())));
      expect(dwg.has("?"), "a leader had no arrow point").toBe(false);
      // ⚠ Every arrow the DWG found is one the DXF found, at the same place.
      const missing = [...dwg].filter((p) => !dxf.has(p));
      expect(missing, `${missing.length} of ${dwg.size} arrows are not where the DXF puts them`).toEqual([]);
    });

    it("⚠ the multileaders are no longer reported as an unread loss", () => {
      // ⚠⚠ The count moves from `unmapped` to geometry, which is what a reader
      // landing means — the same move `clippedReferences` and WIPEOUT made.
      const r = fromDwg()!;
      const code = [...r.unmappedNames.entries()].find(([, name]) => name === "MULTILEADER")?.[0];
      expect(r.unmapped.get(code ?? -1) ?? 0).toBe(0);
    });
  },
);
