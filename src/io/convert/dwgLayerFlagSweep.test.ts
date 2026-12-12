import { describe, expect, it } from "vitest";
import { dwgIsR2010Plus, dwgIsR2013Plus, readDwgLayer } from "./dwg";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const R2018 = privateJson("dwg-layers-real.json") as {
  version: string;
  objects: string;
  layers: { at: number; length: number }[];
  twinFlags: unknown;
};
const R2010 = privateJson("dwg-r2010-real.json") as { version: string };
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-layers-real.json"), extractPath("dwg-r2010-real.json")];

/**
 * ⛔⛔⛔ **2026-09-24: THE SPEC'S ORDER WAS RIGHT — THE READ WAS ONE BIT LATE.**
 * `readDwgLayer` consumed an `Xdep` bit the record does not carry, so `Values`
 * started one bit late and its high byte was stepped over as *"seven unnamed
 * bits"*. Read at its true position the sweep's winners are bits **0, 2 and
 * 3** — frozen 1, frozen-in-new-viewports 4, locked 8, exactly §20.4.54 — and
 * this sweep moved with them unchanged in method. It found the displacement
 * then and it finds the correction now: *the sweep scores bits of whatever word
 * the reader hands it, so it proves the flags, not the framing*. The framing
 * was caught by the hero drawing, whose non-default layer lineweights put
 * the misread `CMC` eight bits late. What follows is the history as measured
 * on the misread word.
 *
 * ⛔⛔ **§20.4.54's `Values` IS ONE BIT LATER THAN THE SPEC'S ORDER, AND THIS
 * SWEEPS ALL SIXTEEN RATHER THAN CHECKING THE ONE THE READER BELIEVES.**
 *
 * The spec lists frozen, on, frozen-in-new-viewports, locked, plot, then five
 * lineweight bits — 0&ndash;9. Measured, this format puts them at **1, 2, 3, 4,
 * 5 and 6&ndash;10**. `plotting` and `lineweight` were moved to their displaced
 * positions on 2026-09-09 and **`frozen` and `locked` were left behind in the
 * same record**, so a drafter's frozen layers arrived visible and their locked
 * layers arrived unlocked for as long as the DWG reader had shipped.
 *
 * ⚠⚠ **TWO GREEN GUARDS CERTIFIED THE WRONG ANSWER, EACH BLIND A DIFFERENT
 * WAY.** This is the reason the sweep exists rather than another assertion:
 *
 * - `dwgLayer.test.ts` proved *"FROZEN agrees on all 96"* on `basement.dwg`,
 *   **which has zero frozen layers** — `frozen: false` passes it 96/96 — and
 *   then used that vacuous pass as the alignment proof making *"the flags below
 *   credible"*. *A fixture that cannot distinguish confirms whichever bit you
 *   propose.*
 * - `dwgLayerInk.test.ts` did ask the file with nine frozen layers, behind
 *   `> 0.95`. A flag that is wrong on **every** layer that has it scores
 *   544/553 = 0.984 and sails through. *A tolerance is a decision not to see.*
 *
 * ⚠⚠ **AND NEITHER COULD HAVE REFUTED THE MASK, ONLY MISSED IT.** Both read
 * `rec.frozen`, a boolean already derived from the mask under test, so the best
 * they can say is *"the mask you chose disagrees"* — never *"and this other bit
 * is right"*. `readDwgLayer` therefore returns the raw `values` word and the
 * scoring below is over all 16 positions, so the runner-up column is visible
 * and a displacement announces itself as a neighbour scoring perfectly.
 *
 * ⚠ **The residuals named the answer before this ran.** `locked` scored
 * 539/553, and `553 − 539 = 14` is **12 locked layers missed plus the 2
 * frozen-in-new-viewport layers falsely reported locked** — a merely broken
 * flag misses 12. That composite is what identified bit 3 as VPFRZ; the sweep
 * confirmed it directly rather than discovering it.
 */

const decode = (version: string, blob: string, rows: readonly { at: number; length: number }[]) => {
  // ⚠ `atob`, not `Buffer` — `Buffer` runs under vitest and is not typed here,
  // so a version using it passes while `tsc` rejects it. `npm test` typechecks.
  const bin = atob(blob);
  const OBJ = new Uint8Array(bin.length);
  for (let i = 0; i < OBJ.length; i++) OBJ[i] = bin.charCodeAt(i);
  return rows
    .map((l) => readDwgLayer(OBJ.subarray(l.at, l.at + l.length), dwgIsR2010Plus(version), dwgIsR2013Plus(version)))
    .filter((r): r is NonNullable<typeof r> => r !== null);
};

type Truth = Record<string, { flags: number; plot: number; lw: number }>;

/**
 * ⚠ A function, not a constant: module level runs even when the suite below skips, and
 * this decodes the extracts, which are only there when the private root is.
 */
const filesOf = () => [
  {
    label: "basement.dwg (AC1032)",
    rows: decode(R2018.version, R2018.objects, R2018.layers),
    truth: R2018.twinFlags as unknown as Truth,
    /** Group 70 across its 96 twinned layers: 1 locked, nothing frozen. */
    expect: { frozen: 0, vpfrz: 0, locked: 1 },
  },
  {
    label: "6200-004 GUEST ROOM.dwg (AC1024)",
    rows: decode(
      R2010.version,
      (R2010 as unknown as { layerObjects: string }).layerObjects,
      (R2010 as unknown as { layers: { at: number; length: number }[] }).layers,
    ),
    truth: (R2010 as unknown as { twinLayers: Truth }).twinLayers,
    /** ⛔ The only file in the corpus that can tell these three apart. */
    expect: { frozen: 9, vpfrz: 2, locked: 12 },
  },
];

/** §20.4.54's order, at §20.4.54's own positions — see the 2026-09-24 note above. */
const FLAGS = [
  { key: "frozen", group70: 1, bit: 0 },
  { key: "vpfrz", group70: 2, bit: 2 },
  { key: "locked", group70: 4, bit: 3 },
] as const;

describePrivate("⛔⛔ LAYER Values — every bit, against both twins' group 70", PRIVATE, () => {
  const FILES = filesOf();
  for (const F of FILES) {
    const matched = F.rows
      .map((r) => ({ name: r.layer.name, rec: r.layer, t: F.truth[r.layer.name] }))
      .filter((p): p is { name: string; rec: typeof p.rec; t: { flags: number; plot: number; lw: number } } => p.t !== undefined);

    describe(F.label, () => {
      /**
       * ⛔⛔ **THE CONTROL, and it is the whole reason the defect lasted.** If
       * the twin has no frozen layers, every constant bit scores 100% and the
       * sweep below is decorative. The counts are NAMED, so a fixture
       * regenerated without group 70 fails here saying what it lost — rather
       * than passing everything with a field full of zeroes.
       */
      it("⚠⚠ the twin really does carry these flags, and how many", () => {
        const got = {
          frozen: matched.filter((p) => (p.t.flags & 1) !== 0).length,
          vpfrz: matched.filter((p) => (p.t.flags & 2) !== 0).length,
          locked: matched.filter((p) => (p.t.flags & 4) !== 0).length,
        };
        expect(got, "the twin's group 70 no longer distinguishes these — the fixture lost it").toEqual(F.expect);
        expect(matched.length).toBeGreaterThan(90);
      });

      for (const { key, group70, bit } of FLAGS) {
        /**
         * ⚠⚠ Scored over ALL 16 positions rather than asserted at one, so the
         * failure message names the bit that IS right. A test reading only
         * `rec.frozen` can report a disagreement and never a displacement.
         */
        it(`⛔ ${key} is bit ${bit}, and no other bit does as well`, () => {
          if (F.expect[key] === 0) return; // ⚠ declared vacuous — see the sibling case below.
          const score = (b: number) =>
            matched.filter((p) => (((p.rec.values >> b) & 1) !== 0) === ((p.t.flags & group70) !== 0)).length;
          const best = [...Array(16).keys()].filter((b) => score(b) === matched.length);
          expect(best, `no bit of Values agrees with group 70's ${key} on every layer`).toEqual([bit]);
        });
      }

      /**
       * ⛔⛔ **THE ANTI-VACUITY CASE.** The three above `return` early when the
       * twin carries none of a flag, which is honest and is also exactly how
       * `basement.dwg` certified `frozen` for weeks. This one fails if *no*
       * file in the suite could distinguish a flag — so the skip above can
       * never become the whole story.
       */
      it("⚠⚠ some file in this suite distinguishes every flag", () => {
        for (const { key } of FLAGS) {
          expect(
            FILES.some((f) => f.expect[key] > 0),
            `no twin in the corpus has a ${key} layer — this flag is being confirmed, not tested`,
          ).toBe(true);
        }
      });

      /**
       * ⛔ **The wiring, not the ingredients.** Everything above scores the raw
       * word; this asserts the booleans the importer actually consumes, so
       * reverting a mask in `readDwgLayer` fails here too.
       */
      it("⛔ the record's own booleans match the twin exactly", () => {
        const wrongFrozen = matched.filter((p) => p.rec.frozen !== ((p.t.flags & 1) !== 0));
        const wrongLocked = matched.filter((p) => p.rec.locked !== ((p.t.flags & 4) !== 0));
        expect(wrongFrozen.map((p) => p.name), "frozen disagrees with the drawing's own DXF").toEqual([]);
        expect(wrongLocked.map((p) => p.name), "locked disagrees with the drawing's own DXF").toEqual([]);
      });
    });
  }
});
