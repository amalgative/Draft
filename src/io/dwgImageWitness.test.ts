import { expect, it } from "vitest";
import { importDwg } from "./dwgImport";
import type { EntityId } from "../engine/scene/entity";
// @ts-expect-error no @types/node in this app tsconfig
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { corpusPath, realName, withPrivate } from "../testing/privateFixtures";

/**
 * ⚠⚠ **A TRIPWIRE ON THE ABSENCE OF A SPECIMEN — not a note about it.**
 *
 * Draft reads and writes raster images through DXF and **cannot see one in a
 * DWG at all**. The route is `ACAD_IMAGE_DICT` → `IMAGEDEF`, and
 * `dwgImport.ts` now COUNTS what it finds there because the lookup is provable.
 * Reading the payload is not: §20.4.81's field order, §20.4.80's clip boundary
 * and the `IMAGE → IMAGEDEF` handle wiring **have never been checked against a
 * real object**, because no such object exists in any file we own.
 *
 * ## ⚠⚠ WHY THIS IS A TEST AND NOT A COMMENT IN THE READER
 *
 * *"The risk is not that the reader fails. It is that it LOOKS FINISHED."* With
 * no image in any corpus file, a correct reader and a broken one produce
 * identical output and a green suite.
 *
 * ⚠ **A prose warning is read by somebody already reading the file; the person
 * who needs it is skimming a green suite.** This repository has shipped
 * invisible entities twice with the renderer warning about it in two separate
 * headers. So the warning is wired to the event instead:
 *
 * | | |
 * |---|---|
 * | today | passes — the corpus genuinely has no raster |
 * | the day a specimen lands | **fails, and says what to verify** |
 *
 * ⚠⚠ It converts *"we could not check this"* from a fact about the past into an
 * instruction that fires at the moment checking becomes possible.
 *
 * ⚠ And note what it is NOT: a floor under remaining work. **A threshold that
 * measures what is left is crossed by success and reads as a regression.** This
 * one is crossed by the arrival of evidence and reads as an invitation.
 */

const CORPUS = corpusPath();
const dxfs = (): string[] =>
  existsSync(CORPUS)
    ? readdirSync(CORPUS)
        .filter((f: string) => f.toLowerCase().endsWith(".dxf"))
        .sort()
    : [];

/**
 * ⚠⚠ The instruction that fires. Written as the failure message rather than as
 * a comment, because the failure message is the only text that reaches somebody
 * who was not looking for it.
 */
const WHAT_TO_DO =
  "A SPECIMEN NOW EXISTS. The IMAGEDEF field order (§20.4.81), the IMAGE clip " +
  "boundary (§20.4.80) and the IMAGE->IMAGEDEF handle wiring have NEVER been " +
  "verified against a real file — dwgImport only COUNTS image definitions. " +
  "Verify all three against this drawing before trusting any reader built past " +
  "that count, and build the free oracle: import the .dwg and the .dxf of this " +
  "same drawing and compare. A DXF WIPEOUT is an IMAGE with a 1x1 size, so this " +
  "file settles WIPEOUT too.";

it("⚠ the corpus is wholly absent, or it holds the real drawings — never half", () => {
  // ⚠⚠ Never skips, for `amdrRoundTrip`'s reason: a skip is a negative that
  // reports as green, and this is what stops the block below from vanishing
  // silently the day somebody renames the folder.
  if (existsSync(CORPUS)) {
    expect(dxfs().length, `${CORPUS} exists but holds no DXF — renamed or emptied?`).toBeGreaterThan(
      0,
    );
  }
});

/**
 * ⚠ 60s, and it is about CONTENTION rather than about slow code. This block
 * imports three real DWGs and reads every corpus DXF; alone it takes ~5s, and
 * beside 686 other files it can lose a race with the 5s default.
 *
 * ⚠⚠ **A test that passes alone is not what the gate asserts** — so the
 * timeout is raised rather than the failure being written off as flake.
 */
withPrivate([CORPUS]).describe(
  "⚠⚠ no raster image exists in the corpus, in any file",
  { timeout: 60_000 },
  () => {
  /**
   * ⚠⚠ **THE VACUITY GUARD, and this test is worthless without it.** "Found
   * zero images" and "my search does not work" are the same result. So the same
   * search is first pointed at things that ARE there: every corpus DXF carries
   * a named-object dictionary and thousands of `DICTIONARY` objects.
   *
   * ⚠ This is what makes the absence EVIDENCE rather than silence — the
   * reference application creates `ACAD_IMAGE_DICT` only for a drawing that has
   * a raster, so its absence beside its siblings is a measurement, not a gap in
   * the instrument.
   */
  it("⚠⚠ the search demonstrably WORKS — it finds the sibling dictionaries", () => {
    const drawings = dxfs().filter((f: string) => !f.startsWith("gen-"));
    expect(drawings.length, "the real drawings are the witness; gen- files are ours").toBe(3);
    for (const f of drawings) {
      const t = readFileSync(CORPUS + f, "utf8") as string;
      for (const sibling of ["ACAD_GROUP", "ACAD_LAYOUT", "ACAD_PLOTSETTINGS", "ACAD_MLEADERSTYLE"])
        expect(t, `${f} should name ${sibling} — if not, this search proves nothing`).toContain(
          sibling,
        );
      expect((t.match(/^DICTIONARY$/gm) ?? []).length).toBeGreaterThan(1000);
    }
  });

  /**
   * ⚠⚠ **ENTITY OCCURRENCES, NOT NAME OCCURRENCES — and the difference is not
   * pedantry, it is a false alarm.** The reference application writes a CLASSES
   * record for a type whether or not the drawing contains one:
   * `basement_v1.dxf` and `Amalagtive_template.dxf` each declare `WIPEOUT` and
   * contain none. A tripwire counting bare names would fire on a drawing that
   * has no image at all, and a tripwire that cries wolf is switched off.
   *
   * ⚠ In ENTITIES a type follows group code `0`; in CLASSES the record name
   * follows group code `1`. That is the whole discriminator.
   */
  const entityCount = (dxf: string, type: string): number => {
    const L = dxf.split(/\r?\n/);
    let n = 0;
    for (let i = 1; i < L.length; i++)
      if (L[i].trim() === type && L[i - 1].trim() === "0") n++;
    return n;
  };

  it("⛔⛔ and with that established: NO IMAGE, NO IMAGEDEF, NO ACAD_IMAGE_DICT", () => {
    const found: string[] = [];
    for (const f of dxfs()) {
      const t = readFileSync(CORPUS + f, "utf8") as string;
      // ⚠ The dictionary is a NAME rather than an entity, so it is matched as
      // one — but the reference application only writes it for a drawing that
      // has a raster.
      if (t.includes("ACAD_IMAGE_DICT")) found.push(`${f}: ACAD_IMAGE_DICT`);
      for (const type of ["IMAGE", "IMAGEDEF"]) {
        const n = entityCount(t, type);
        if (n) found.push(`${f}: ${n} ${type}`);
      }
    }
    expect(found, `${WHAT_TO_DO}\n\nFOUND: ${found.join(", ")}`).toEqual([]);
  });

  /**
   * ⚠⚠ **WIPEOUT IS THE OPPOSITE CASE, AND THE TRIPWIRE FOUND IT.** The first
   * run of the test above failed, reporting WIPEOUT in all three drawings —
   * which was the bare-name mistake. Measured properly it is **two entities,
   * both in `6200-004 GUEST ROOM`**, and the other two files merely declare the
   * class.
   *
   * ⚠ Two is enough, and it changes what has to be asked for: **that drawing
   * exists as BOTH a `.dwg` and a `.dxf`, so the free oracle for a DWG WIPEOUT
   * reader is available today** and needs no specimen from anyone. This pins
   * the witness so a future reader cannot be written against an empty corpus
   * and called verified.
   */
  it("⚠⚠ WIPEOUT, by contrast, HAS a witness — 2 entities, and both have a DWG twin", () => {
    const withEntities = dxfs()
      .map((f: string) => [f, entityCount(readFileSync(CORPUS + f, "utf8") as string, "WIPEOUT")])
      .filter(([, n]) => (n as number) > 0);
    expect(withEntities).toEqual([[realName("6200-004 GUEST ROOM.dxf"), 2]]);
    // ⚠⚠ The half that makes it an ORACLE rather than a sample: the same
    // drawing in the other format. Without this the DXF is just one reading.
    expect(existsSync(realName(`${CORPUS}6200-004 GUEST ROOM.dwg`))).toBe(true);
  });

  /**
   * ⚠⚠ **AND THE COUNTER ITSELF, THROUGH THE READER RATHER THAN THROUGH A
   * GREP.** The tests above measure the DXFs; this runs `importDwg` over the
   * real DWGs, which is the only thing that proves the `ACAD_IMAGE_DICT` lookup
   * is wired in and reaches every dictionary.
   *
   * ⚠ Zero is the answer that means "no images here", and it is only worth
   * anything beside the vacuity guard below it: a lookup that never ran also
   * answers zero. **`importDwg` is exercised on a real DWG nowhere else in this
   * suite** — the DWG tests all work at the reader level on extracted fixtures.
   */
  it("⚠⚠ importDwg finds NO image definitions in any real DWG — and the read is real", () => {
    const dwgs = readdirSync(CORPUS).filter((f: string) => /\.(dwg|dwt)$/i.test(f));
    expect(dwgs.length, "the DWG side needs its own witness, not the DXFs'").toBe(3);
    for (const f of dwgs) {
      let n = 0;
      const r = importDwg(readFileSync(CORPUS + f) as Uint8Array, () => `w${++n}` as EntityId);
      expect(r, `${f} did not import at all`).not.toBeNull();
      expect(r!.imageDefinitions, `${f}: ${WHAT_TO_DO}`).toBe(0);
      expect(r!.imageDefinitionsRefused, `${f} HAS an image dictionary that could not be read`).toBe(0);
      /**
       * ⚠⚠ **THE VACUITY GUARD, and without it the two zeroes above are free.**
       * A reader that parsed nothing would satisfy them. These files hold
       * thousands of objects and hundreds of layers, so the import must show
       * its work before its zeroes mean anything.
       */
      expect(r!.layers.length, `${f} read no layers — the zeroes above prove nothing`).toBeGreaterThan(5);
      /**
       * ⚠⚠ **AND THE LOOKUP WAS PROVEN TO RUN, by a TRUE POSITIVE rather than
       * by reading it.** Aimed at `ACAD_LAYOUT`, `ACAD_PLOTSETTINGS` or
       * `ACAD_MLEADERSTYLE` instead — sibling keys that DO exist in these
       * drawings' root dictionary — the count goes non-zero and this test
       * fails, in all three files. So `imageDefinitions === 0` means *there is
       * no image dictionary*, not *the dispatch never fired*. That distinction
       * is the entire value of the number, and nothing else here can make it.
       */
      expect(
        [...r!.unmapped.values()].reduce((a, c) => a + c, 0),
        `${f} read no objects at all`,
      ).toBeGreaterThan(100);
    }
  });

  /**
   * ⚠⚠ **WHERE THE TWO WIPEOUTS ACTUALLY LAND TODAY** — and this is the
   * measurement a reader has to start from rather than end at.
   *
   * They are a CLASS type, so their code is per drawing and only
   * `unmappedNames` can identify them. If they arrive as unmapped under that
   * name, the loss is exactly located and the free oracle is pointed: the same
   * drawing's DXF holds the two the importer already reads.
   */
  it("⚠⚠ the DWG carries the same 2 wipeouts, and they are no longer unmapped", () => {
    let n = 0;
    const r = importDwg(
      readFileSync(realName(`${CORPUS}6200-004 GUEST ROOM.dwg`)) as Uint8Array,
      () => `q${++n}` as EntityId,
    );
    expect(r).not.toBeNull();
    /**
     * ⚠⚠ **This assertion used to read `unmapped.get(code) === 2`, and the
     * change is the reader landing** — the same move `clippedReferences` made.
     * A count that meant *"two objects we did not read"* cannot go on meaning
     * that once they are read; leaving it would have reported the loss and the
     * fix simultaneously.
     *
     * ⚠ `unmappedNames` still knows the class — the drawing names it whether
     * or not we build from it — so the type is still identifiable here, which
     * is what keeps this test about the DRAWING rather than about the reader.
     */
    const code = [...r!.unmappedNames.entries()].find(([, name]) => name === "WIPEOUT")?.[0];
    expect(r!.unmapped.get(code ?? -1) ?? 0, "a wipeout must no longer be a loss").toBe(0);
    // ⚠ And the two entities exist, which is the half a zero cannot claim.
    const masks = [...r!.entities, ...r!.blocks.flatMap((b) => b.entities)].filter(
      (e) => (e as { mask?: boolean }).mask === true,
    );
    expect(masks).toHaveLength(2);
  });

  /**
   * ⚠ The class declarations, pinned separately — because they are what made
   * the first measurement wrong, and an unexplained 1 is how it happens again.
   */
  it("⚠ all three drawings DECLARE the wipeout class; declaring is not containing", () => {
    for (const f of [realName("6200-004 GUEST ROOM.dxf"), "basement_v1.dxf", "Amalagtive_template.dxf"])
      expect(readFileSync(CORPUS + f, "utf8") as string).toContain("WIPEOUT");
  });
});
