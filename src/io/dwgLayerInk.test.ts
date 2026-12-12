import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importDwg } from "./dwgImport";
import { importDxf } from "./dxfImport";
import { BY_BACKGROUND, type EntityId } from "../engine/scene/entity";
import { corpusPath, realName, withPrivate } from "../testing/privateFixtures";

/**
 * §7.1's LAYER INK, through the WHOLE import — DWG against its own DXF twin.
 *
 * ⛔⛔ **WHY THIS FILE EXISTS, AND IT IS THE THIRD TIME IN ONE DAY.**
 * `dwgLayer.test.ts` asserts that `readDwgLayer` reads the colour and that
 * `applyDwgLayer` maps it onto a `Layer`. **Both call those functions
 * DIRECTLY**, so deleting the one line in `importDwg` that joins them —
 * `if (rec) applyDwgLayer(layer, rec)`, which is the entire defect that was
 * reported — leaves every one of them green.
 *
 * *Testing the ingredients is not testing the wiring.* That lesson was learned
 * on the plot's per-run formatting this morning, applied once, and then walked
 * into twice more in the same change. **Each time you close a wiring gap, ask
 * what the NEW test itself assumes.**
 *
 * ⚠⚠ **The oracle is the DXF TWIN of the same drawing.** The two importers
 * share no layer code — `dxfImport` reads group 62 through `inkOf`, this reads
 * §20.4.54's `CMC` — so agreement is a cross-format result rather than Draft
 * agreeing with itself.
 *
 * ## ⛔⛔ AND IT FOUND A VERSION GAP THE MOMENT IT RAN
 *
 * Wiring a producer to a consumer exposed a defect that had been invisible for
 * as long as nothing consumed it. **`readDwgLayer` was correct for AC1032 and
 * DID NOT PARSE AC1024.** Its own note gave the reason without knowing it:
 * *"constant 0000011 on all 108 layers of `basement.dwg`"* — one file, one
 * version, and `dwgLayer.test.ts`'s fixture is that same file.
 * (⛔ 2026-09-24: those seven bits were `Values`' high byte, read one bit late —
 * see `readDwgLayer`. A layer with its own lineweight broke the read in every
 * version; the hero drawing's layer `2` drew white.)
 *
 * ⛔⛔ **PAST TENSE, AND THIS PARAGRAPH CONTRADICTED ITS OWN FILE FOR NINE
 * DAYS.** The gap closed on 2026-09-09 when `r2013Plus` was threaded into
 * `readDwgLayer`, and the second block below has been titled *"the version gap
 * is CLOSED"* ever since — **while this header went on saying the reader does
 * not parse AC1024.** A reader who stopped at the top of the file would have
 * taken the opposite of what the cases assert.
 *
 * ⚠⚠ Fifth copy of that one retracted claim found in a single sweep on
 * 2026-09-18, with `dwgImport.ts`, `convert/dwg.ts` and
 * `siblingRepoNames.test.ts`. *A correction lands in the code and the prose
 * that cites it keeps asserting the defect — in as many places as happened to
 * mention it, including the file that proves it wrong.*
 *
 * ⚠ So this file drives BOTH corpus DWGs on purpose, and they now assert the
 * SAME thing from two generations: each gets its own file's colours. Without
 * the second the first would read as "DWG layers work".
 */

const CORPUS = corpusPath();
/** ⚠ AC1032 (R2018) — the version `readDwgLayer` was derived from. */
const R2018_DWG = `${CORPUS}basement.dwg`;
const R2018_DXF = `${CORPUS}basement_v1.dxf`;
/** ⚠ AC1024 (R2010) — the version it does NOT parse. */
const R2010_DWG = realName(`${CORPUS}6200-004 GUEST ROOM.dwg`);
/** ⚠ A real export of the same drawing — the oracle for the AC1024 case. */
const R2010_DXF = realName(`${CORPUS}6200-004 GUEST ROOM.dxf`);


it("⚠⚠ the corpus is a PAIR — half of it present is a rename, not an absence", () => {
  // ⚠ The same guard `dwgMLeaderOracle` uses, for its reason: an oracle needs
  // two witnesses, and skipping on one of them missing hides a moved file.
  if (existsSync(CORPUS)) expect(existsSync(R2018_DWG)).toBe(existsSync(R2018_DXF));
});

let n = 0;
const dwgOf = (path: string) =>
  importDwg(readFileSync(path) as Uint8Array, () => `l${++n}` as EntityId);

withPrivate([R2018_DWG, R2018_DXF]).describe(
  "⛔ an AC1032 DWG's layers arrive with the drawing's own colours",
  { timeout: 60_000 },
  () => {
    let dwgCache: ReturnType<typeof importDwg> | undefined;
    let dxfCache: ReturnType<typeof importDxf> | undefined;
    /** ⚠ Imported once and shared — the DXF is nine megabytes. */
    const fromDwg = () => (dwgCache ??= dwgOf(R2018_DWG));
    const fromDxf = () =>
      (dxfCache ??= importDxf(readFileSync(R2018_DXF, "utf8") as string, () => `y${++n}` as EntityId));

    it("⛔⛔ they are NOT all at the default — the defect that was reported", () => {
      /**
       * ⚠ Before 2026-09-09 this was every layer in the file. `readDwgLayer`
       * parsed the colour correctly the whole time and `importDwg` read only
       * the name, so the drawing opened as *"a picture of a drawing"* — which
       * is `dxfImport`'s own phrase for the identical defect on its side.
       */
      const layers = fromDwg()?.layers ?? [];
      expect(layers.length).toBeGreaterThan(10);
      const coloured = layers.filter((l) => l.color !== BY_BACKGROUND);
      expect(coloured.length, "every layer arrived at the default").toBeGreaterThan(
        layers.length / 2,
      );
    });

    it("⛔ and they agree with the DXF twin, layer for layer", () => {
      /**
       * ⚠⚠ **Compared by NAME over the layers both files have**, rather than by
       * count: this DXF twin is known to be missing layers belonging to two of
       * its three external references, which `dwgLayer.test.ts` establishes and
       * deliberately does not explain. **A count would fail for that reason and
       * read as a colour fault.**
       */
      const dxfByName = new Map((fromDxf()?.layers ?? []).map((l) => [l.name, l]));
      const wrong: string[] = [];
      let compared = 0;
      for (const l of fromDwg()?.layers ?? []) {
        const twin = dxfByName.get(l.name);
        if (!twin) continue;
        compared++;
        if (l.color !== twin.color) wrong.push(`${l.name}: dwg ${l.color} vs dxf ${twin.color}`);
      }
      // ⚠ The non-vacuity half: an empty comparison agrees with everything.
      expect(compared, "no layer name matched, so nothing was compared").toBeGreaterThan(10);
      expect(wrong).toEqual([]);
    });

    it("⛔⛔ ON arrives TRUE, and PLOT arrives from the RECORD — through the importer", () => {
      /**
       * ⛔⛔ **THIS TEST HAS NOW BEEN WRONG IN BOTH DIRECTIONS, and each version
       * was right on its day.** It first read *"the flags are not all the
       * default"* and was satisfied by `!l.on` holding for every layer — which
       * was the defect. It was then rewritten to demand that ALL of them arrive
       * true, which was correct while `plotting` was a hardcoded default and
       * became false the moment the bit was found: **three layers here are
       * genuinely non-plotting** and the honest read reports them.
       *
       * ⚠⚠ *A test pinning a KNOWN-WRONG value has to fail when the value stops
       * being wrong.* This one did, on the run that fixed it, which is the whole
       * point of pinning it — but only because it named the direction. The
       * version before it, asking merely whether something CHANGED, would have
       * stayed green through both.
       *
       * ⚠ `on` is still the default and still asserted as such: the corpus has
       * no off layer, so nothing here can do better. See `dwgLayerPlot.test.ts`.
       */
      const layers = fromDwg()?.layers ?? [];
      expect(layers.length).toBeGreaterThan(10);
      expect(layers.filter((l) => l.on).length, "layers arrived switched OFF").toBe(layers.length);

      // ⛔⛔ Not a count — the NAMES. DEFPOINTS, -NPLT and -XLINES are what a
      // drafter puts construction geometry on, and a count could be satisfied
      // by three wrong layers.
      const notPlotted = layers.filter((l) => !l.plot).map((l) => l.name).sort();
      expect(
        notPlotted,
        "the non-plotting layers are not the ones the drawing says",
      ).toEqual(["-NPLT", "-XLINES", "DEFPOINTS"]);
    });

    it("⚠⚠ and the TWIN agrees they are all on — the fixture cannot say more", () => {
      /**
       * ⛔⛔ **THE LIMIT OF THIS ORACLE — AND HALF OF IT WAS THE EXTRACT, NOT THE
       * ORACLE.** This said *"every layer in both twins is on and plotting —
       * 96/96 and 553/553"*. **The plotting half was false.** The fixture
       * generator captured DXF groups 70 and 62 and not **290**, which is
       * written only when a layer does NOT plot, so absent read as true. There
       * are 3 non-plotting layers here and 14 in the AC1024 file, and `plotting`
       * is bit 5 — see `dwgLayerPlot.test.ts`.
       *
       * ⚠⚠ **The reasoning was sound and the premise was not, which is the
       * harder failure to catch:** *a fixture that cannot distinguish will
       * confirm whichever bit you propose* is still true, and it was being
       * applied to a fixture that could distinguish and was not asked. **Before
       * concluding a corpus cannot answer, check that the extract asked it.**
       *
       * ⚠ For `on` the original statement holds word for word: ZERO off layers
       * in either twin, so every constant bit still scores 100%.
       *
       * ⚠ So `on` and `plotting` are NOT read from the record at all now; they
       * are the defaults, and §20.4.54's own suggestion — *"negate the color if
       * the layer is off"* — is the likeliest answer and is equally unverifiable
       * here, because the corpus holds no off layer to negate. **The day a file
       * with one arrives, this is the test that should fail.**
       */
      const twin = fromDxf()?.layers ?? [];
      expect(twin.length).toBeGreaterThan(10);
      expect(twin.every((l) => l.on), "the twin has an OFF layer — attribute the bit now").toBe(true);
      /**
       * ⛔⛔ **AND THE PLOTTING HALF HAS NOW FAILED TOO, ON 2026-09-18 — WHICH
       * IS THE THIRD TIME THIS ONE CASE HAS BEEN WRONG AND EACH TIME IT SAID
       * SO ITSELF.**
       *
       * It read `twin.every((l) => l.plot)` under the message *"the twin has a
       * NON-PLOTTING layer"*, and the note above had already worked out that
       * **`basement_v1.dxf` holds three**. The note was right and the assertion
       * below it still demanded zero, because the FIXTURE generator's blindness
       * to group 290 had been found and `dxfImport`'s had not: *the same field,
       * the same file, two readers, and only one of them was audited.*
       *
       * ⚠⚠ **`dxfImport`'s LAYER branch never asked for group 290 either.** So
       * this assertion was not describing the corpus — it was **pinning a
       * defect in the oracle**, and every DWG `plot` result in this file was
       * being checked against a twin that reported the field as a constant.
       * *Two instruments agreeing is not corroboration when neither one reads
       * the field.*
       *
       * ⚠ Now a real cross-check: the twin must name the SAME three layers the
       * DWG does. That is a statement the old importer could not make in either
       * direction.
       */
      const notPlotted = (ls: { name: string; plot: boolean }[]) =>
        ls.filter((l) => !l.plot).map((l) => l.name).sort();
      expect(
        notPlotted(twin),
        "the DXF twin disagrees with the DWG about which layers plot",
      ).toEqual(["-NPLT", "-XLINES", "DEFPOINTS"]);
      expect(notPlotted(twin), "the two importers disagree on plot").toEqual(
        notPlotted(fromDwg()?.layers ?? []),
      );
    });

    /**
     * ⛔⛔ **THE LINETYPE, and without it every layer of every DWG was
     * `Continuous`** — so a HIDDEN layer drew SOLID. The twin says **52 of this
     * file's 108 layers** are hidden, dashed, centre or phantom, and Draft drew
     * all 108 the same until 2026-09-09.
     *
     * ⚠⚠ It lives in the object's HANDLE STREAM, which nothing read, and it is
     * resolved by what the handle POINTS AT rather than by its position in
     * §20.4.54's list — several entries there are conditional on flags, and a
     * wrong condition yields a plausible handle naming the wrong object.
     */
    it("⛔⛔ every layer's LINETYPE agrees with the twin, name for name", () => {
      const dxfByName = new Map((fromDxf()?.layers ?? []).map((l) => [l.name, l]));
      const wrong: string[] = [];
      let compared = 0;
      for (const l of fromDwg()?.layers ?? []) {
        const t = dxfByName.get(l.name);
        if (!t) continue;
        compared++;
        if (l.linetype !== t.linetype) wrong.push(`${l.name}: dwg ${l.linetype} vs dxf ${t.linetype}`);
      }
      expect(compared, "nothing was compared").toBeGreaterThan(10);
      expect(wrong).toEqual([]);
    });

    /**
     * ⚠⚠ **THE CONTROL, and it is the one that matters here.** Every layer
     * coming back `Continuous` is exactly the defect — and it would satisfy the
     * case above if the twin were also all-Continuous. It is not: this drawing
     * is half dashed.
     */
    it("⚠⚠ and they are NOT all Continuous — that was the defect", () => {
      const kinds = new Set((fromDwg()?.layers ?? []).map((l) => l.linetype));
      expect(kinds.size, "every layer came back the same linetype").toBeGreaterThan(3);
      const dashed = (fromDwg()?.layers ?? []).filter((l) => l.linetype !== "Continuous").length;
      expect(dashed, "no layer carries a non-continuous linetype").toBeGreaterThan(20);
    });

    it("⛔⛔ frozen and locked agree EXACTLY — the residual was the defect", () => {
      /**
       * ⛔⛔ **THIS READ `> 0.95`, AND THE FLAGS WERE WRONG ON EVERY LAYER THAT
       * HAD THEM.** The note here recorded **frozen 544/553 and locked
       * 539/553** as *"a dated observation with a floor under it, so a
       * regression fails and an improvement does not"*. The floor was 0.95;
       * 544/553 is 0.984. **A flag that is false for all 553 layers scores
       * 0.984 on this file**, because only nine layers are frozen.
       *
       * ⚠⚠ *A tolerance is a decision not to see.* The intent — pin what is
       * measured, let it improve — was right, and the number it pinned was far
       * enough below the observation to admit total failure. **A floor 4 points
       * under a value that is already 98% is not a floor.** Assert the count.
       *
       * ⚠ `frozen` was bit 0 and is bit 1; `locked` was bit 3 and is bit 4 —
       * bit 3 being frozen-in-new-viewports, which is why locked's residual was
       * 14 and not 12. Attributed in `dwgLayerFlagSweep.test.ts`.
       */
      const dxfByName = new Map((fromDxf()?.layers ?? []).map((l) => [l.name, l]));
      let compared = 0, frozenSame = 0, lockedSame = 0;
      for (const l of fromDwg()?.layers ?? []) {
        const t = dxfByName.get(l.name);
        if (!t) continue;
        compared++;
        if (l.frozen === t.frozen) frozenSame++;
        if (l.locked === t.locked) lockedSame++;
      }
      expect(compared, "nothing was compared").toBeGreaterThan(10);
      /**
       * ⚠⚠ **THE CONTROL FIRST.** Exact agreement is only worth asserting if
       * the twin disagrees somewhere — with zero frozen layers this whole case
       * passes on a hardcoded `false`, which is precisely how it shipped.
       */
      const twinFrozen = [...dxfByName.values()].filter((l) => l.frozen).length;
      const twinLocked = [...dxfByName.values()].filter((l) => l.locked).length;
      /**
       * ⛔⛔ **AND THE NOTE ABOVE NAMED A FILE THIS CASE DOES NOT READ.** It
       * recorded *"frozen 544/553 and locked 539/553 on the AC1024 file"* — and
       * it sits in the **AC1032** block, comparing `basement.dwg`'s 96 layers.
       * The 553-layer measurement was real and was never computed here, so
       * `6200-004 GUEST ROOM.dwg` had no frozen-or-locked case at all until the
       * sibling below was added. *A number is attached to the file it was taken
       * from, not the file the case opens.*
       *
       * ⚠⚠ `basement.dwg` has **zero** frozen layers, so the frozen half of
       * this case cannot fail and is declared vacuous rather than given a
       * control that would have to be false. Locked has exactly one (`-XREF`),
       * which is asserted — it is the layer the old `> 0.95` floor forgave.
       */
      expect(twinFrozen, "basement gained a frozen layer — this case can say more than it used to").toBe(0);
      expect(twinLocked, "the twin has no locked layer — the locked half cannot fail").toBe(1);
      expect(frozenSame, `frozen disagrees on ${compared - frozenSame} of ${compared}`).toBe(compared);
      expect(lockedSame, `locked disagrees on ${compared - lockedSame} of ${compared}`).toBe(compared);
    });
  },
);

withPrivate([R2010_DWG, R2010_DXF]).describe(
  "⛔⛔ an AC1024 DWG gets its colours too — the version gap is CLOSED",
  { timeout: 60_000 },
  () => {
    /**
     * ⛔⛔ **THIS BLOCK ASSERTED THE OPPOSITE UNTIL 2026-09-09, AND ITS OWN NOTE
     * SAID THIS DAY WOULD COME:** *"This is a REAL GAP with a named witness, not
     * a tolerance: AC1024's LAYER layout is not yet understood. The day it is,
     * this block fails and asks to be rewritten — which is the point of pinning
     * it."* It failed, and here is the rewrite.
     *
     * ⚠⚠ **ONE BIT.** §20.4.1 carries a bit in the common object data from R2013
     * on that R2010 does not have, and `readDwgLayer` consumed it
     * unconditionally — so every field of an R2010 LAYER body was read one bit
     * late. `dwgIsR2013Plus` has existed in this repository, with that exact
     * explanation, since the same bit broke every coordinate in an R2010
     * drawing. **It was applied to the entity reader and never to this record**,
     * and `dwgLayer.test.ts` carried a paragraph asserting it could not apply.
     *
     * ⚠ The displacement was found by asking where the `CMC` lands with §2.11's
     * invariants AND `Values` VARIES between layers — a constant `Values` is a
     * misread that satisfies the colour test downstream, which is how 474/558
     * looked like an answer for a day.
     */
    let dwgCache: ReturnType<typeof importDwg> | undefined;
    let dxfCache: ReturnType<typeof importDxf> | undefined;
    const fromDwg = () => (dwgCache ??= dwgOf(R2010_DWG));
    const fromDxf = () =>
      (dxfCache ??= importDxf(readFileSync(R2010_DXF, "utf8") as string, () => `z${++n}` as EntityId));

    it("⛔⛔ every layer the twin also has gets exactly the twin's colour", () => {
      const dxfByName = new Map((fromDxf()?.layers ?? []).map((l) => [l.name, l]));
      const wrong: string[] = [];
      let compared = 0;
      for (const l of fromDwg()?.layers ?? []) {
        const t = dxfByName.get(l.name);
        if (!t) continue;
        compared++;
        if (l.color !== t.color) wrong.push(`${l.name}: dwg ${l.color} vs dxf ${t.color}`);
      }
      // ⚠ Non-vacuity first: an empty comparison agrees with everything, and
      // this file's whole history is answers that agreed with nothing.
      expect(compared, "no layer name matched, so nothing was compared").toBeGreaterThan(400);
      expect(wrong).toEqual([]);
    });

    /**
     * ⚠⚠ **THE CONTROL, and it is what tells a read from a constant.** 553
     * layers all coming back one colour would satisfy the case above if the twin
     * were also uniform. Measured: **64 distinct colours** across this table.
     */
    it("⚠⚠ and they are not all one colour — 64 distinct, measured", () => {
      const colours = new Set((fromDwg()?.layers ?? []).map((l) => l.color));
      expect(colours.size).toBeGreaterThan(30);
    });

    /**
     * ⛔⛔ **THE FROZEN/LOCKED CASE THIS FILE RECORDED AND NEVER RAN.** The
     * AC1032 block above carries the note *"frozen 544/553 and locked
     * 539/553 on the AC1024 file"* — measured on **this** drawing, asserted on
     * the other one, and behind a `> 0.95` floor that both numbers clear.
     *
     * ⚠⚠ **This is the file that can fail**: 9 frozen and 12 locked layers out
     * of 553. `frozen` read bit 0 and is bit 1; `locked` read bit 3 — which is
     * frozen-in-new-viewports — and is bit 4. Attribution and the 16-bit sweep
     * are in `src/io/convert/dwgLayerFlagSweep.test.ts`; this one asserts the
     * booleans survive the whole importer, which the sweep cannot see.
     */
    it("⛔⛔ frozen and locked agree with the twin on every one of 553", () => {
      const dxfByName = new Map((fromDxf()?.layers ?? []).map((l) => [l.name, l]));
      let compared = 0, frozenSame = 0, lockedSame = 0;
      for (const l of fromDwg()?.layers ?? []) {
        const t = dxfByName.get(l.name);
        if (!t) continue;
        compared++;
        if (l.frozen === t.frozen) frozenSame++;
        if (l.locked === t.locked) lockedSame++;
      }
      expect(compared, "no layer name matched, so nothing was compared").toBeGreaterThan(400);
      // ⚠⚠ Controls first — a constant-false flag scores 98.4% here, which is
      // how the old floor passed a flag that was wrong on every layer it named.
      expect(
        [...dxfByName.values()].filter((l) => l.frozen).length,
        "the twin has no frozen layer — the frozen half cannot fail",
      ).toBe(9);
      expect(
        [...dxfByName.values()].filter((l) => l.locked).length,
        "the twin has no locked layer — the locked half cannot fail",
      ).toBe(12);
      expect(frozenSame, `frozen disagrees on ${compared - frozenSame} of ${compared}`).toBe(compared);
      expect(lockedSame, `locked disagrees on ${compared - lockedSame} of ${compared}`).toBe(compared);
    });

    it("⚠⚠ THE CONTROL: the layers themselves DID arrive, with their names", () => {
      const layers = fromDwg()?.layers ?? [];
      expect(layers.filter((l) => l.name.trim().length > 0).length).toBeGreaterThan(400);
    });
  },
);
