import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importDwg } from "./dwgImport";
import { importDxf } from "./dxfImport";
import type { EntityId } from "../engine/scene/entity";
import { corpusPath, realName, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ **§9's VIEWPORT LOCK — `dxfImport` READS IT AND `dwgImport` DISCARDS IT.**
 *
 * **A drafter locks a viewport precisely so an accidental scroll cannot change
 * the sheet's scale.** That is the whole point of the flag: the drawing beneath
 * is still editable and the window onto it is pinned. A sheet whose viewports
 * arrive unlocked is one where a stray wheel turn silently re-scales a plotted
 * drawing — *and nothing about the result says the lock was ever there.*
 *
 * - `dxfImport` reads it: `locked: (num(r, 90) & 0x4000) !== 0`.
 * - `dwgImport` does not. **`locked` appears once in that whole file and it is
 *   `layer.locked`.** §20.4.38's `statusFlags` is parsed and discarded, and that
 *   is where the bit lives.
 *
 * ⚠⚠ **So a locked viewport imports LOCKED from a DXF and UNLOCKED from its DWG
 * twin** — the same drawing, two formats, two answers. *Both readers or
 * neither*, and this is neither.
 *
 * ## Why this is a tripwire and not a fix
 *
 * ⛔ **No witness.** Found by a parameter census over the whole corpus: across
 * **1,471 layers and 48,662 entities from all six files**, a viewport's `locked`
 * is single-valued — **always `false`**. Every viewport in every drawing we have
 * is unlocked, so wiring the DWG side would be **provably inert here and
 * unverified there**. *A change the available evidence cannot distinguish from a
 * no-op is unverifiable in the direction that matters.*
 *
 * ⚠ It differs from §16.1's entity plane in one way that matters: **that gap is
 * symmetric — neither reader carries the plane — and this one is an
 * ASYMMETRY.** `dxfImport` already proves Draft models the fact and can fill it.
 *
 * ## ⚠⚠ Which side is load-bearing
 *
 * **The DXF side.** It is the one that CAN produce a locked viewport, so a
 * drawing with one shows up there first. The DWG side is asserted separately and
 * is **a fact about the code, not about the corpus** — `dwgImport` cannot emit a
 * locked viewport at all, so its zero would stay green for ever. *Asserting the
 * side that cannot fail is how a tripwire becomes decoration.*
 */

const CORPUS = corpusPath();
const PAIRS = [
  ["basement.dwg", "basement_v1.dxf"],
  [realName("6200-004 GUEST ROOM.dwg"), realName("6200-004 GUEST ROOM.dxf")],
  ["Amalagtive_template.dwt", "Amalagtive_template.dxf"],
] as const;
let n = 0;
const id = () => `vl${++n}` as EntityId;

/** ⚠ Model space is not the drawing — a viewport lives on a LAYOUT. */
function viewports(r: unknown): Record<string, unknown>[] {
  const x = r as {
    entities?: unknown[];
    blocks?: { entities?: unknown[] }[];
    layouts?: { entities?: unknown[] }[];
  } | null;
  return [
    ...(x?.entities ?? []),
    ...(x?.blocks ?? []).flatMap((b) => b.entities ?? []),
    ...(x?.layouts ?? []).flatMap((l) => l.entities ?? []),
  ].filter((e) => (e as { type?: string }).type === "viewport") as Record<string, unknown>[];
}

/**
 * ⚠⚠ **THE SYNTHETIC HALF, which does NOT skip** — it proves the DXF side can
 * produce a locked viewport, so the corpus assertion below is a statement about
 * the FILES rather than about a reader that never sets the field.
 */
describe("⛔ the DXF reader can produce a locked viewport", () => {
  const dxf = (locked: boolean) =>
    [
      "0", "SECTION", "2", "ENTITIES",
      "0", "VIEWPORT", "8", "0", "67", "1",
      "10", "0", "20", "0", "30", "0",
      "12", "5", "22", "5",
      // ⚠ 40 is the viewport's WIDTH and the record is refused without it —
      // `if (!(width > 0) || !(height > 0) || !(viewHeight > 0)) return null`.
      // Omitting it produced no entity at all and the first draft of this
      // fixture asserted against an empty array.
      "40", "20", "41", "10", "45", "20",
      // ⚠ Group 90 bit 0x4000 is the lock. 0x4000 = 16384.
      "90", locked ? "16384" : "0",
      "0", "ENDSEC", "0", "EOF",
    ].join("\r\n") + "\r\n";
  const lockOf = (text: string) => {
    let k = 0;
    return viewports(importDxf(text, () => `s${++k}` as EntityId)).map((v) => v.locked);
  };

  it("⛔⛔ group 90's 0x4000 bit arrives as `locked`", () => {
    expect(lockOf(dxf(true))).toEqual([true]);
  });

  /** ⚠ The control: without it a reader hardcoding `true` passes the case above. */
  it("⚠⚠ and without the bit it arrives unlocked", () => {
    expect(lockOf(dxf(false))).toEqual([false]);
  });
});

it("⚠⚠ the corpus is a PAIR — half of it present is a rename, not an absence", () => {
  if (!existsSync(CORPUS)) return;
  for (const [d, x] of PAIRS) expect(existsSync(CORPUS + d), d).toBe(existsSync(CORPUS + x));
});

withPrivate([CORPUS]).describe(
  "⛔⛔ no drawing here locks a viewport — the day one does, wire the DWG side",
  { timeout: 300_000 },
  () => {
    for (const [dwg, dxf] of PAIRS) {
      withPrivate([CORPUS + dwg, CORPUS + dxf]).describe(dwg, () => {
        /**
         * ⛔⛔ **THE TRIPWIRE.** A locked viewport on the DXF side means the
         * corpus has finally gained the witness this gap needs — **and that the
         * DWG twin of that same drawing is importing it unlocked.**
         */
        it("⛔ the DXF twin still locks nothing", () => {
          const v = viewports(importDxf(readFileSync(CORPUS + dxf, "utf8") as string, id));
          expect(
            v.filter((x) => x.locked === true).length,
            "a locked viewport has entered the corpus — `dwgImport` drops §20.4.38's `statusFlags`, " +
              "so its DWG twin is importing that sheet UNLOCKED and a stray scroll can re-scale it.",
          ).toBe(0);
          expect(v.length, "no viewport was examined at all").toBeGreaterThan(0);
        });

        /**
         * ⚠ **A fact about the CODE, not about the files.** `dwgImport` cannot
         * emit a locked viewport, so this stays green until somebody wires the
         * field — at which point it turns red and makes them re-read the note.
         */
        /**
         * ⛔⛔ **§13.2's untested-version warning must NOT fire on a modern
         * file**, and this is the only half of that rule the corpus can check.
         *
         * ⚠⚠ **The other half cannot be tested here and that is stated rather
         * than hidden:** every DWG we have is R2010+, so *"a pre-R2010 file IS
         * flagged"* has no fixture. Two mutants prove it — `untestedVersion`
         * hardcoded to `null`, and the release designation dropped — **both
         * SURVIVE.** `dwgVersions.test.ts` carries the tripwire that fires the
         * day a pre-R2010 drawing arrives, which is when that half becomes
         * testable.
         */
        it("⛔ an R2010+ drawing is NOT flagged as an untested version", () => {
          const r = importDwg(readFileSync(CORPUS + dwg) as Uint8Array, id) as unknown as {
            untestedVersion: unknown;
          };
          expect(
            r.untestedVersion,
            "a modern drawing is being told its version has never been checked",
          ).toBeNull();
        });

        it("⚠ and the DWG path cannot produce one at all", () => {
          const v = viewports(importDwg(readFileSync(CORPUS + dwg) as Uint8Array, id));
          expect(
            v.filter((x) => x.locked === true).length,
            "the DWG path now carries a viewport lock — delete this case and re-read the note above",
          ).toBe(0);
          expect(v.length, "no viewport was examined at all").toBeGreaterThan(0);
        });
      });
    }
  },
);
