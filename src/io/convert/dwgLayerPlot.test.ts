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
 * ⛔⛔⛔ **2026-09-24: THE PLOT FLAG IS BIT 4 (`0x10`), WHERE §20.4.54 PUTS IT,
 * AND THE LINEWEIGHT WINDOW READS 31 — `BYLWDEFAULT` — ON EVERY LAYER.** The
 * "bit 5" below was measured on a `Values` read one bit late: `readDwgLayer`
 * consumed an `Xdep` bit the record does not have. The table's scores stand;
 * shift every bit number down by one. The lineweight case now asserts the
 * VALUE the twin's `370 -3` means, not merely that it is constant — the old
 * note conceded *"a mask that is CONSTANT is not thereby RIGHT"*, and 31 is the
 * reading that is.
 *
 * ⛔⛔ **A LAYER'S PLOT FLAG IS BIT 5, AND `lineweight` WAS READING IT AS ITS OWN
 * LOW BIT.**
 *
 * ⚠⚠ **THIS WAS DECLARED UNATTRIBUTABLE FOR A DAY, AND THE OBSTACLE WAS THE
 * EXTRACT.** `dwg.ts` carried a note saying *"every layer in BOTH twins is on
 * and plotting — 553/553 and 96/96 — so every bit that happens to be constant
 * scores 100%, and twelve of them do."* The reasoning is sound and **the premise
 * was false**: `tools/dwgObjectFixture.mjs` captured DXF groups 70 and 62 and
 * not **290**, which is written only when a layer does NOT plot. Absent read as
 * true, so every layer looked plottable. *The corpus could distinguish all
 * along; the thing reading it could not.*
 *
 * ⛔ **It was re-opened because it was pointed out** that every .dwg file
 * provided for the corpus really was written by the reference application,
 * against my own claim that this needed a file nobody had. It needed a field
 * nobody extracted.
 *
 * ⚠⚠ **BIT 5 IS NOT WHERE §20.4.54 PUTS IT, so one file agreeing was not
 * enough.** The spec's order is frozen, on, frozen-in-new-viewports, locked,
 * plot, then five lineweight bits — which makes plot bit 4, and bit 4 scores
 * 4/96 and 18/553. A 96/96 on the *wrong* bit is exactly the shape of a close
 * fit from a wrong model, so it was checked a second way and on a second file:
 *
 * | | layers | non-plotting | bit 5 == plots | lineweight, old mask | new mask |
 * |---|---|---|---|---|---|
 * | `basement.dwg` AC1032 | 96 | 3 | **96/96** | `{6,7}` | `{3}` |
 * | `GUEST ROOM.dwg` AC1024 | 553 | 14 | **553/553** | `{6,7}` | `{3}` |
 *
 * ⚠⚠ **The lineweight column is the independent half, and it is why this is a
 * finding rather than a fit.** Group 370 is `-3` on every layer of both files,
 * so the DWG's lineweight field *must be constant*. Under the old mask it reads
 * two values; under one shifted a bit up it reads one. **A field that must not
 * vary and does is a wrong mask** — and it points to the same displacement the
 * plot flag does, from the opposite direction and a different DXF group.
 *
 * ⚠ `on` remains unread and defaulted true. Both twins have ZERO off layers, so
 * the original objection still holds for it word for word.
 */

const decode = <T extends { objects?: string; layerObjects?: string; version: string }>(
  F: T,
  blob: string,
  rows: readonly { at: number; length: number }[],
) => {
  // ⚠ `atob`, not `Buffer` — the same helper the sibling test uses. `Buffer` is
  // available at RUN time under vitest and is NOT typed here, so a version of
  // this file using it passed 6/6 while `tsc` rejected it. *A green test run is
  // not a green build*, and `npm test` typechecks first for exactly this.
  const bin = atob(blob);
  const OBJ = new Uint8Array(bin.length);
  for (let i = 0; i < OBJ.length; i++) OBJ[i] = bin.charCodeAt(i);
  return rows
    .map((l) => readDwgLayer(OBJ.subarray(l.at, l.at + l.length), dwgIsR2010Plus(F.version), dwgIsR2013Plus(F.version)))
    .filter((r): r is NonNullable<typeof r> => r !== null);
};

type Truth = Record<string, { plot: number; lw: number }>;

/**
 * ⚠ A function, not a constant: module level runs even when the suite below skips, and
 * this decodes the extracts, which are only there when the private root is.
 */
const filesOf = () => [
  {
    label: "basement.dwg (AC1032)",
    rows: decode(R2018, R2018.objects, R2018.layers),
    truth: R2018.twinFlags as unknown as Truth,
    expectNonPlotting: 3,
  },
  {
    label: "6200-004 GUEST ROOM.dwg (AC1024)",
    rows: decode(R2010, (R2010 as unknown as { layerObjects: string }).layerObjects,
      (R2010 as unknown as { layers: { at: number; length: number }[] }).layers),
    truth: (R2010 as unknown as { twinLayers: Truth }).twinLayers,
    expectNonPlotting: 14,
  },
];

describePrivate("⛔⛔ LAYER plot flag, against both twins", PRIVATE, () => {
  for (const F of filesOf()) {
    const matched = F.rows
      .map((r) => ({ name: r.layer.name, rec: r.layer, t: F.truth[r.layer.name] }))
      .filter((p): p is { name: string; rec: typeof p.rec; t: { plot: number; lw: number } } => p.t !== undefined);

    describe(F.label, () => {
      /**
       * ⛔⛔ **THE CONTROL, and it is the one that would have prevented the
       * original wrong conclusion.** If the twin says every layer plots, a
       * `plotting` hardcoded to `true` passes everything below. The count is
       * named rather than asserted non-zero so that a fixture regenerated
       * without group 290 fails HERE, saying what it lost.
       */
      it("⚠⚠ the twin really does contain non-plotting layers", () => {
        const off = matched.filter((p) => p.t.plot === 0);
        expect(
          off.length,
          "the twin reports every layer as plotting — group 290 is missing from the fixture again",
        ).toBe(F.expectNonPlotting);
        // ⚠ DEFPOINTS / -NPLT / -XLINES: ordinary drafting practice, not exotica.
        expect(off.some((p) => p.name.endsWith("-NPLT"))).toBe(true);
      });

      it("⛔⛔ every layer's plot flag agrees with the twin", () => {
        const wrong = matched.filter((p) => p.rec.plotting !== (p.t.plot === 1));
        expect(
          wrong.map((p) => `${p.name}: read ${p.rec.plotting}, twin ${p.t.plot === 1}`),
          "the plot flag disagrees with the drawing's own DXF",
        ).toEqual([]);
        expect(matched.length).toBeGreaterThan(90);
      });

      /**
       * ⛔⛔ **THE INDEPENDENT HALF.** Group 370 is one value across the whole
       * file, so the DWG field must be too. This is what distinguishes the
       * displacement from a lucky bit — it is a different DXF group answering a
       * different question and landing on the same answer.
       */
      it("⛔⛔ the lineweight field is CONSTANT, as the twin's group 370 requires", () => {
        expect(
          [...new Set(matched.map((p) => p.t.lw))],
          "the twin has more than one lineweight — this case can say more than it used to",
        ).toEqual([-3]);
        expect(
          [...new Set(matched.map((p) => p.rec.lineweight))],
          "the lineweight field is not BYLWDEFAULT (31) where the twin says -3 — Values is misread",
        ).toEqual([31]);
      });
    });
  }
});
