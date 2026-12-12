import { expect, it } from "vitest";
import { dwgIsR2010Plus,
  dwgIsR2013Plus, readDwgLayer } from "./dwg";
import { applyDwgLayer } from "../dwgImport";
import { makeLayer } from "../../engine/scene/layer";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-layers-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-layers-real.json")];

/**
 * ⚠⚠ **THE XREF QUESTION, ANSWERED IN THE NEGATIVE — AND THE NEGATIVE IS THE
 * RESULT.**
 *
 * `basement_v1.dxf` is missing 12 of the DWG's layers and 2 of its 32 named
 * block definitions, and those belong to the **same two external references** of
 * three; the third is present in both, whole. The obvious explanation was that
 * the DWG marks them, so §20.4.54's `Xdep` and §20.4.52's `Blkisxref` and
 * `Loaded Bit` were read to settle it.
 *
 * **They do not settle it.**
 *
 * ```
 *   Xdep          clear on ALL 108 layers, including all 18 xref-named ones
 *                 ⛔ MISREAD: there is no Xdep bit (2026-09-24, see below)
 *   xrefIndex     -1 on the 90 ordinary layers, 255 on all 18 xref ones —
 *                 it identifies an xref layer correctly and stores the SAME
 *                 sentinel for all three references, so it cannot say which
 *   Blkisxref     false on all three references   ⛔ MISREAD, see below
 *   Loaded Bit    identical on all three          ✅ still true, re-measured
 * ```
 *
 * ⛔⛔ **THE `Blkisxref` ROW WAS A READER DEFECT, CORRECTED 2026-09-19.**
 * `readDwgBlockHeader` was consuming two bits a BLOCK_HEADER does not carry.
 * Re-measured through the fixed reader: `isXref` is **true** on all three, each
 * with its own `./HMI_Eames_….dwg` path — see `dwgBlockHeaderAlignment.test.ts`.
 * ⚠ The `Loaded Bit` row SURVIVES the correction: all three really are loaded.
 * **Two rows produced by one broken reader are not two broken rows**, and the
 * first draft of this note said both had changed, on no measurement.
 *
 * ⚠⚠ **BUT "identical on all three" IS WHY THAT ROW SETTLED NOTHING.** All
 * three of this drawing's references are attaches and all three read loaded, so
 * the row **has no contrast in it** — a measurement that could not have come
 * out any other way. `6200-004` is where the bit varies, and 2026-09-20's
 * layer census says what it varies WITH: a reference reading NOT loaded still
 * contributed 78 to 93 dependent layers, so the bit means **unloaded** rather
 * than unresolved. *A row that agrees with itself three times is one
 * observation.* See §7f and `dwgBlockHeaderAlignment.test.ts`.
 *
 * ⛔⛔ **THE `Xdep` ROW WAS A READER DEFECT TOO, CORRECTED 2026-09-24.** The bit
 * `readDwgLayer` read as `Xdep` was the first bit of `Values`' `BS` code; there
 * is none, so every bit number this file gives for a `Values` flag is one too
 * high (frozen is bit 0, locked bit 3). The conclusion stands — `xrefIndex` is
 * unaffected — and a DWG layer still carries no per-reference mark.
 *
 * ⚠⚠ The conclusion below is UNAFFECTED — it never rested on these two rows, and
 * `xrefIndex`'s shared sentinel is still what cannot say WHICH reference.
 *
 * ⚠ **The DXF's own flag does distinguish them, and in the direction nobody
 * would guess**: it sets group 70's bit 16 on **six** layers — exactly the six
 * belonging to the reference it KEPT. So the marking is the DXF writer's, not
 * the DWG's.
 *
 * ⚠⚠ **This is a bounded stop, not a partial answer.** Whatever decided that two
 * of three references were dropped is not in these three flags, and knowing it
 * is not the obvious flag is worth more than a fourth guess.
 */

const F = fixture as unknown as {
  version: string;
  objects: string;
  layers: { handle: number; at: number; length: number }[];
  twinFlags: Record<string, { flags: number; color: number }>;
};

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const OBJ = fixture ? bytesOf(F.objects) : new Uint8Array(0);
const R2010 = fixture ? dwgIsR2010Plus(F.version) : false;
/**
 * ⛔⛔ **THIS PARAGRAPH WAS FALSE, AND IT COST AC1024 ITS ENTIRE LAYER TABLE.**
 * It read: *"Declared for symmetry with the other DWG tests and unused here: a
 * LAYER is a non-entity OBJECT, so §20.4.1's entity bits — including the R2013
 * one — are not part of its layout at all."* The import existed only to be
 * `void`ed on the strength of it.
 *
 * ⚠⚠ **`Has DS binary data` is COMMON-OBJECT data, not entity data**, and it is
 * in a LAYER's layout exactly as it is in an entity's. Measured 2026-09-09
 * across three versions and five files: R2010 does not carry the bit and
 * R2013/R2018 do, so a reader consuming it unconditionally reads every field of
 * an R2010 LAYER one bit late. **553 of 553 colours in `6200-004 GUEST ROOM.dwg`
 * agree with its DXF twin once the bit is gated, and 0 of 558 parsed before.**
 *
 * ⚠ *A prose claim about a FORMAT is a claim about external data, and this
 * repository's own audit says those are the ones that have been wrong.* The
 * fixture here is `basement.dwg`, which is **AC1032 — R2013+** — so it passes
 * `true`, and the version that would have refuted the paragraph is the one this
 * file has never contained. `dwgLayerInk.test.ts` drives that one.
 */
const read = (l: (typeof F.layers)[number]) =>
  readDwgLayer(OBJ.subarray(l.at, l.at + l.length), R2010, dwgIsR2013Plus("AC1032"))!;

describePrivate("⚠⚠ LAYER — and what its flags do not say", PRIVATE, () => {
  it("all 108 decode, and 96 of them are in the twin's table", () => {
    expect(F.layers).toHaveLength(108);
    expect(Object.keys(F.twinFlags)).toHaveLength(96);
    expect(F.layers.every((l) => read(l).layer.name.length > 0)).toBe(true);
  });

  it("⚠ FROZEN agrees on all 96 — and this file CANNOT test that, see the note", () => {
    /**
     * ⛔⛔ **THIS CASE WAS VACUOUS AND WAS BEING USED AS AN ALIGNMENT PROOF.**
     * `basement.dwg` has **zero frozen layers**, so `frozen: false` passes it
     * 96/96 — and it did, for as long as the DWG reader shipped, while `frozen`
     * read bit 0 and the flag is bit 1. The sentence that stood here said this
     * agreement "is what makes the flags below credible". *It made nothing
     * credible; it could not fail.*
     *
     * ⚠⚠ Kept as a REGRESSION case, not as evidence. What actually attributes
     * the bit is `dwgLayerFlagSweep.test.ts`, on `6200-004 GUEST ROOM.dwg`,
     * which has nine frozen layers and scores all sixteen positions.
     *
     * ⚠ *A fixture that cannot distinguish confirms whichever bit you propose*
     * — the same lesson the plot flag cost a day, in the same record, asserted
     * one screen apart from where it was written down.
     */
    const wrong: string[] = [];
    for (const l of F.layers) {
      const { name, frozen } = read(l).layer;
      const twin = F.twinFlags[name];
      if (!twin) continue;
      if (frozen !== ((twin.flags & 1) !== 0)) wrong.push(name);
    }
    expect(wrong).toEqual([]);
  });

  it("⛔⛔ LOCKED agrees on all 96 — the one that used to differ WAS the defect", () => {
    /**
     * ⛔⛔ **THIS ASSERTED `toHaveLength(1)`, AND THE 1 WAS NOT A MYSTERY.**
     * The note here called the disagreement *"a fact rather than a tolerance"*
     * and held it open pending understanding. It was `locked` reading **bit 3**
     * when the flag is **bit 4**: this file has exactly one locked layer
     * (`-XREF`), so a constant-false `locked` misses exactly it.
     *
     * ⚠⚠ **Recording an unexplained residual is right; the risk is that the
     * record then holds the number still.** The count was correct, dated and
     * honest, and pinning it meant a corrected mask would fail this case — so
     * the defect had a test defending it. `6200-004 GUEST ROOM.dwg` shows the
     * same residual as **14 = 12 locked + 2 frozen-in-new-viewport**, which is
     * what named bit 3's real meaning.
     */
    const differ = F.layers
      .map((l) => read(l).layer)
      .filter((v) => F.twinFlags[v.name] && v.locked !== ((F.twinFlags[v.name]!.flags & 4) !== 0));
    expect(differ.map((v) => v.name), "locked disagrees with the twin's group 70").toEqual([]);
    // ⚠ The control: this file HAS a locked layer, so the case above is not vacuous.
    expect(
      Object.values(F.twinFlags).filter((t) => (t.flags & 4) !== 0),
      "the twin has no locked layer — this case proves nothing",
    ).toHaveLength(1);
  });

  /**
   * ⛔⛔ **AND WHAT THE RECORD DOES SAY, WHICH NOTHING READ UNTIL 2026-09-09.**
   *
   * Everything above is about flags that turned out NOT to answer the xref
   * question. Meanwhile the field that plainly does answer something — the
   * colour — was parsed correctly by `readDwgLayer` on every one of these 108
   * layers and **thrown away by the importer**, because `DwgLayer` had no
   * consumer outside `dwg.ts`. Every layer reached the drawing at
   * `makeLayer`'s default white.
   *
   * ⚠⚠ Reported against a real drawing: the layers did not have the
   * correct colours. `dxfImport` had been fixed for the identical defect —
   * *"THE LAYER TABLE READ NONE OF ITS OWN INK"* — and the DWG reader, written
   * later, never inherited it.
   *
   * ⚠ The oracle is the DXF TWIN of the same drawing, which is why this belongs
   * in this file: the two readers share no code, so agreement on 96 layers is a
   * cross-format check rather than Draft agreeing with itself.
   */
  it("⛔ the ACI colour agrees with the DXF twin on every comparable layer", () => {
    const wrong: string[] = [];
    for (const l of F.layers) {
      const { name, color } = read(l).layer;
      const twin = F.twinFlags[name];
      if (!twin) continue;
      if (color !== twin.color) wrong.push(`${name}: dwg ${color} vs dxf ${twin.color}`);
    }
    expect(wrong).toEqual([]);
  });

  it("⚠⚠ THE CONTROL: the colours are not all one value", () => {
    /**
     * Without this, a reader returning a constant — or zero — would satisfy the
     * agreement above if the twin happened to say the same. **A cross-format
     * check still needs to know the quantity VARIES**, which is the same reason
     * the FROZEN case above exists to make the negative results credible.
     */
    const distinct = new Set(F.layers.map((l) => read(l).layer.color));
    expect(distinct.size).toBeGreaterThan(5);
  });

  it("⛔ and the mapped Draft layer carries that colour, not the default", () => {
    /**
     * ⚠⚠ **The WIRING, which is the half that was actually missing.** The read
     * above was correct all along; `applyDwgLayer` is what makes it reach a
     * `Layer`. Asserting only the read would have passed for the whole time the
     * defect was live — *testing the ingredients is not testing the wiring*.
     */
    const coloured = F.layers
      .map((l) => {
        const rec = read(l).layer;
        const layer = makeLayer(rec.name);
        applyDwgLayer(layer, rec);
        return layer;
      })
      .filter((v) => v.color !== "#ffffff");
    // ⚠ Not "all of them": ACI 7 is the foreground colour and `aciToHex`
    // correctly declines it, leaving the default — see `applyDwgLayer`.
    expect(coloured.length).toBeGreaterThan(80);
  });

  /**
   * ⛔⛔ **This case read "Xdep is CLEAR on every layer, including all 18 with
   * the xref naming form" until 2026-09-24 — and the bit it read was not
   * `Xdep`.** It was the first bit of `Values`' `BS` code, `0` whenever
   * `Values` is a raw short, which `BYLWDEFAULT`'s `0x03E0` always is. The
   * record has no `Xdep` bit (see `readDwgLayer`); what this file can assert
   * is what that bit really belonged to.
   */
  it("⛔ there is no Xdep bit — Values follows xrefindex+1 and reads BYLWDEFAULT on all 108", () => {
    const layers = F.layers.map((l) => read(l).layer);
    expect(layers.filter((v) => v.name.includes("|"))).toHaveLength(18);
    expect(layers).toHaveLength(108);
    expect(layers.filter((v) => v.lineweight !== 31).map((v) => v.name)).toEqual([]);
  });

  it("⚠⚠ and the DXF sets bit 16 on SIX — the reference it KEPT", () => {
    /**
     * ⚠⚠ The direction is the finding. If the DWG's flag marked the dropped
     * references, the export rule would be "xref-dependent layers are omitted".
     * **The DWG marks nothing, and the DXF marks only what survived.**
     */
    const marked = Object.entries(F.twinFlags).filter(([, v]) => (v.flags & 16) !== 0);
    expect(marked).toHaveLength(6);
    expect(new Set(marked.map(([name]) => name.split("|")[0]))).toEqual(
      new Set(["HMI_Eames_Lounge_Chair_Tall_2D"]),
    );
  });

  it("⚠⚠ xrefIndex WORKS — and it says *from an xref*, not *from which one*", () => {
    /**
     * ⚠⚠ **A correction to what this file said first.** I recorded `xrefIndex`
     * as "255 on all 108, distinguishing nothing". **It is −1 on all 90
     * ordinary layers and 255 on all 18 xref-named ones** — exactly §20.4.54's
     * stated semantics, *"-1 indicates that this reference did not come from an
     * xref"*.
     *
     * ⚠ So the field is right and it validates the surrounding read: the DWG
     * DOES mark its xref layers, just by this index rather than by `Xdep`.
     *
     * ⚠⚠ **But 255 is a sentinel, not an index.** All three references store
     * the same value, so the field cannot say which xref a layer came from —
     * which is precisely the distinction the missing twelve would need.
     */
    const byIndex = new Map<number, string[]>();
    for (const l of F.layers) {
      const { xrefIndex, name } = read(l).layer;
      if (!byIndex.has(xrefIndex)) byIndex.set(xrefIndex, []);
      byIndex.get(xrefIndex)!.push(name);
    }
    expect([...byIndex.keys()].sort((a, b) => a - b)).toEqual([-1, 255]);
    expect(byIndex.get(-1)).toHaveLength(90);
    expect(byIndex.get(-1)!.filter((n) => n.includes("|"))).toEqual([]);
    expect(byIndex.get(255)).toHaveLength(18);
    expect(byIndex.get(255)!.every((n) => n.includes("|"))).toBe(true);
    // ⚠ And the sentinel is shared by all three references, so it distinguishes
    // the kept one from the dropped two not at all.
    expect(new Set(byIndex.get(255)!.map((n) => n.split("|")[0])).size).toBe(3);
  });

  it("⚠⚠ THE COLOUR, on all 96 the twin shares — after seven bits §20.4.54 omits", () => {
    /**
     * ⚠⚠ **A CORRECTION TO THIS FILE'S OWN EARLIER ENTRY**, which said the
     * colour could not be read and recorded `128 × colour − 100` as the
     * evidence. **That formula was a FIT.** It came from two data points, held
     * on 73 of 96, and every one of the other 23 was off by exactly one colour
     * unit — which is what a bit shift produces and an arithmetic relationship
     * does not. *Two points fit any line.*
     *
     * ⚠ The real cause is seven bits between `Values` and `Color` that §20.4.54
     * does not list, constant `0000011` across all 108 layers here. **This
     * reader cannot name the field**; it consumes it and says so.
     *
     * ⛔⛔ **2026-09-24: THEY WERE `Values`' HIGH BYTE.** The reader consumed an
     * `Xdep` bit the record does not carry, so `Values` started one bit late
     * and its remainder looked like a separate field. Read whole, `Values` is
     * `0x03E0 | flags` and the `CMC` follows it directly — the same place the
     * colour was found here, which is why this case stayed green. It was not
     * the same place on a layer with its own lineweight: see
     * `dwgTableObjects.test.ts`, *"writes and reads a non-default-lineweight
     * layer exactly as the reference application does"*.
     *
     * ⚠⚠ **The alignment is established WITHOUT the DXF.** After those seven
     * bits the `CMC` reads its index as **0** — exactly §2.11's *"(always 0)"* —
     * its RGB long as `0xC30000xx` with `0xC3` the ACI marker, and its colour
     * byte as **0**. Three internal facts, none fitted. The twin then confirms
     * the `xx` on 96 of 96, which is a confirmation and not the derivation.
     */
    const wrong: string[] = [];
    for (const l of F.layers) {
      const { name, color } = read(l).layer;
      const twin = F.twinFlags[name];
      if (!twin) continue;
      // ⚠ The DXF negates the colour when a layer is off; the DWG does not.
      if (color !== Math.abs(twin.color)) wrong.push(`${name}: ${color} not ${twin.color}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠ every layer is an ACI colour, so the true-colour branch is untested", () => {
    /**
     * ⚠ All 108 carry the `0xC3` marker. **The branch that reads a 24-bit RGB
     * instead has never met a file**, and this asserts the absence so that
     * cannot drift into "it works".
     */
    expect(F.layers.filter((l) => read(l).layer.colorKind !== "aci")).toEqual([]);
    expect(new Set(F.layers.map((l) => read(l).layer.color)).size).toBeGreaterThan(5);
  });
});
