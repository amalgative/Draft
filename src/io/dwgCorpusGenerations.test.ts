import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dwgIsR2010Plus, readDwgHeader } from "./convert/dwg";
import { importDwg } from "./dwgImport";
import { importDxf } from "./dxfImport";
import type { EntityId } from "../engine/scene/entity";
import { corpusPath, withPrivate } from "../testing/privateFixtures";

/**
 * **EVERY DWG IN THE CORPUS, READ — the generation census and its tripwire.**
 *
 * ## ⛔⛔ WHY THIS FILE EXISTS: A TRIPWIRE THAT COULD NOT SEE THE CORPUS
 *
 * `dwgVersions.test.ts` carries a case titled *"every corpus drawing is R2010+
 * — the day one is not, WIRE THE TESTS"*, whose own note calls it **"THE
 * TRIPWIRE, and its failure is GOOD NEWS"**. It is the thing standing between
 * Draft and the pre-R2010 branch — 20 `if (r2010Plus)` branches and 26
 * ternaries that no file has ever reached.
 *
 * **It examines two extracted JSON fixtures.** `F.version` and
 * `dwg-layers-real.json`'s, which are the AC1024 drawing and the AC1032 one.
 * Its heading says *corpus* and its body says *fixtures*, and those were the
 * same thing only for as long as the suite read exactly two files. **Drop an
 * AC1018 drawing into `~/Dev/Test files/CAD/` today and nothing fires** — the
 * witness the whole untested branch has been waiting for arrives unnoticed,
 * because the only thing watching for it reads a pair of checked-in JSON blobs
 * that a new file does not touch.
 *
 * ⚠⚠ *Headings and counting words rot, and a measured absence decays silently.*
 * "Every corpus drawing is R2010+" was **measured once and then asserted about
 * something else**, and it is load-bearing on nobody looking again. This file
 * is the same claim asked of the actual directory.
 *
 * ⚠⚠ **DEMONSTRATED RATHER THAN ARGUED, 2026-09-18.** A directory holding one
 * real AC1027 drawing and one file whose signature is `AC1018` was put to both
 * forms of the check: **the directory-walking form FAILED and the
 * fixture-reading form PASSED.** ⚠ The scratch directory was used precisely so
 * that proving this did not mean writing into the real corpus.
 *
 * ⚠ **And a near miss worth recording:** mutating `dwgIsR2010Plus` to drop
 * `AC1027` DOES turn `dwgVersions.test.ts` red — but through its *predicate
 * table* case, not through its tripwire, which stayed green. That mutant would
 * have read as "the old tripwire works". **A mutation killed by the file under
 * test is not necessarily killed by the case you were arguing about.**
 *
 * ## ⛔⛔ AND IT FOUND THAT AC1027 HAD NEVER BEEN READ
 *
 * Censused 2026-09-18: the corpus is **AC1024 ×1, AC1027 ×18, AC1032 ×2**.
 * `basement.dwg` (AC1032), `6200-004 GUEST ROOM.dwg` (AC1024) and
 * `Amalagtive_template.dwt` (AC1032) are driven by a dozen suites between them.
 * **No test had ever passed a real AC1027 file to `importDwg`** — not one of
 * the eighteen real block and title block drawings, which are *86% of the corpus
 * and the generation `dwgIsR2013Plus` is named for*.
 *
 * ⚠ **Stated precisely, because the loose version is false.** `"AC1027"` the
 * STRING is well covered: `dwgVersions.test.ts` asserts the predicates on it
 * and `openFormats.test.ts` routes a synthetic six-byte `dwgBytes("AC1027")`
 * through the door. Those exercise the signature TABLE. **Not one of them has
 * a body behind the signature**, and identification is not reading — which is
 * the same distinction `convert/dwg.ts`'s release table carries.
 *
 * ⚠ So the boundary was guarded from one side only. `dwgVersions.test.ts`
 * proves an AC1024 file breaks when read as R2013+; this proves AC1027 files
 * break when read as R2010 — see the mutation note on the colour case.
 *
 * ⚠ **No new format work is claimed here.** Every file below already imported
 * on the day this was written; the finding is that nothing was watching. *A
 * green suite is not coverage of the files it never opens.*
 */

const CORPUS = corpusPath();

/**
 * ⚠ `.dwt` too — a template is byte-identical to a DWG in its header, and the
 * corpus holds one that reads `AC1032`. **Matched by EXTENSION rather than
 * named**, which is the point: a census that lists its own subjects can only
 * ever find what somebody remembered to list, and this one has to notice a
 * generation arriving in a file nobody has mentioned to it.
 */
const walk = (dir: string, out: string[] = []): string[] => {
  for (const e of readdirSync(dir)) {
    const p = `${dir}/${e}`;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(dwg|dwt)$/i.test(e)) out.push(p);
  }
  return out;
};

let seq = 0;
const nextId = () => `g${++seq}` as EntityId;
const shortName = (p: string) => p.replace(CORPUS, "").replace(/^\/+/, "");

/**
 * ⛔⛔ **LAZY, AND THAT IS NOT A PERFORMANCE DECISION.**
 *
 * `describe.skipIf` still RUNS its factory — it collects the cases and then
 * marks them skipped — so a `walk()` evaluated in the describe body executes on
 * every machine, corpus or no corpus. On one without it `readdirSync` throws at
 * COLLECTION time, which is not a skip and not a failing test: **the whole file
 * errors out**, and so does anything vitest was collecting alongside it.
 *
 * ⚠ The sibling corpus suites never met this because they only build path
 * STRINGS at describe level and touch the disk inside `it`. This file walks a
 * directory, so it has to say so. ⚠ Memoised because ~20 files are read twice
 * over.
 */
const corpusFiles = (() => {
  let cache: string[] | null = null;
  return (): string[] =>
    (cache ??= existsSync(CORPUS) ? walk(CORPUS.replace(/\/$/, "")).sort() : []);
})();

const sigOf = (p: string) => readDwgHeader(readFileSync(p) as Uint8Array)?.signature ?? null;

withPrivate([CORPUS]).describe("⛔⛔ the corpus generation census", { timeout: 120_000 }, () => {

  /**
   * ⚠⚠ **NON-VACUITY FIRST, AND IT IS THE WHOLE POINT HERE.** A walk that
   * returns nothing agrees that every drawing is R2010+, which is exactly the
   * failure mode this file exists to replace — a check that cannot see its
   * subject. The corpus held 21 on 2026-09-18.
   */
  it("⚠⚠ the walk actually found the drawings — an empty corpus proves nothing", () => {
    expect(corpusFiles().length, "the corpus walk found nothing — this whole file is then vacuous").toBeGreaterThanOrEqual(20);
  });

  /**
   * ⛔⛔ **THE TRIPWIRE, ASKED OF THE DIRECTORY. Its failure is GOOD NEWS** and
   * the message says what to do, because the person who sees it will not have
   * read this file.
   *
   * ⚠ Reads the SIGNATURE off each file rather than a fixture's recorded
   * `version` string: a fixture records what was extracted, and the question is
   * what is on disk.
   */
  it("⛔⛔ every corpus drawing is R2010+ — asked of the CORPUS, not of two fixtures", () => {
    const old = corpusFiles()
      .map((p) => ({ file: shortName(p), sig: sigOf(p) }))
      .filter((x) => x.sig !== null && !dwgIsR2010Plus(x.sig));
    expect(
      old,
      "A PRE-R2010 DRAWING HAS LANDED IN THE CORPUS. This is the witness the reader's " +
        "untested branch has waited for — 20 `if (r2010Plus)` branches and 26 ternaries that " +
        "hardcoding the predicate to `true` leaves green. Wire it into `dwgVersions.test.ts` " +
        "and `dwgLayerInk.test.ts`, and `fileImport.echo.untestedVersion` can stop being the " +
        "only answer Draft has for it.",
    ).toEqual([]);
  });

  /**
   * ⚠⚠ **THE CENSUS ITSELF, PINNED — because the tripwire above cannot tell a
   * corpus that gained a generation from one that lost a file.** A drawing
   * arriving in a version Draft already covers is not a failure, and it IS a
   * reason to re-read the cases below that name counts.
   *
   * ⚠ Measured 2026-09-18. `AC1032 ×2` counts `Amalagtive_template.dwt`.
   */
  it("⚠ the census is AC1024 ×1, AC1027 ×18, AC1032 ×2 — re-measure if this moves", () => {
    const byVersion: Record<string, number> = {};
    for (const p of corpusFiles()) {
      const s = sigOf(p);
      if (s) byVersion[s] = (byVersion[s] ?? 0) + 1;
    }
    expect(byVersion, "the corpus changed shape — re-read every count in this file").toEqual({
      AC1024: 1,
      AC1027: 18,
      AC1032: 2,
    });
  });
});

withPrivate([CORPUS]).describe(
  "⛔⛔ AC1027 (R2013) — 18 of 21 corpus files, and the suite had never opened one",
  { timeout: 120_000 },
  () => {
    /** ⚠ Lazy for the collection-time reason given on `corpusFiles`. */
    const ac1027 = () => corpusFiles().filter((p) => sigOf(p) === "AC1027");

    it("⚠⚠ there are eighteen of them — without this the cases below are vacuous", () => {
      expect(ac1027().length).toBe(18);
    });

    /**
     * ⛔ **Every one reads.** A null here is `readDwg.ts`'s `dwgUnreadable`
     * refusal — the drafter is told Draft could not open their own block
     * library — so this is the coarsest possible statement and still one
     * nothing made before.
     */
    it("⛔ every AC1027 drawing imports, and none returns the unreadable refusal", () => {
      const failed: string[] = [];
      for (const p of ac1027()) {
        const d = importDwg(readFileSync(p) as Uint8Array, nextId);
        if (!d || d.layers.length === 0) failed.push(shortName(p));
      }
      expect(failed, "an AC1027 drawing did not import").toEqual([]);
    });

    /**
     * ⛔⛔ **THE CASE WITH TEETH, AND IT IS ONE FILE — because seventeen of the
     * eighteen cannot fail.** A block library drawing carries layer `0` and
     * little else: fifteen of these files have one or two layers, so *every
     * bit of §20.4.54 that is constant across one layer scores 100%* and a
     * totally misaligned read still returns "1 layer, 1 colour".
     *
     * ⚠⚠ *A fixture that cannot distinguish will confirm whichever bit you
     * propose.* `AMALGATIVE DETAIL layers.dwg` is the one AC1027 file with a
     * real layer table — **72 layers, 16 distinct colours, 8 distinct
     * linetypes**, measured 2026-09-18 — and it is the only AC1027 witness in
     * the corpus that can refute anything.
     *
     * ⚠⚠ **MUTATION, 2026-09-18.** Forcing `dwgIsR2013Plus` to return `false`
     * — reading AC1027 as though it were R2010, the exact inverse of the defect
     * `dwgVersions.test.ts` pins from the AC1024 side — collapses this file to
     * **1 distinct colour** (`expected 1 to be 16`) while the layer count is
     * still exactly 72. *A count is not a mechanism*: the coarse "every AC1027
     * drawing imports" case above stays green through that mutation and this
     * one does not.
     *
     * ⚠ The linetype assertion below is NOT part of that result — the colour
     * expectation fails first and short-circuits it, so what the mutant does to
     * linetypes here is unmeasured. *A rationale is not a measurement*, and the
     * two are kept apart rather than rolled into one confident sentence.
     */
    it("⛔⛔ the one AC1027 file with a real layer table: 72 layers, 16 colours, 8 linetypes", () => {
      const p = `${CORPUS}blocks/AMALGATIVE DETAIL layers.dwg`;
      expect(existsSync(p), "the discriminating AC1027 witness is gone — nothing else can fail").toBe(true);
      const d = importDwg(readFileSync(p) as Uint8Array, nextId);
      const layers = d?.layers ?? [];
      expect(layers.length).toBe(72);
      // ⚠ The CONTROL. One colour is what a misread produces, and it is what
      // the other seventeen files report legitimately.
      expect(
        new Set(layers.map((l) => l.color)).size,
        "every layer came back one colour — AC1027 is being read at the wrong bit offset",
      ).toBe(16);
      expect(
        new Set(layers.map((l) => l.linetype)).size,
        "every layer came back one linetype — the handle stream is misaligned",
      ).toBe(8);
    });
  },
);

/**
 * ⛔⛔ **THE THIRD TWIN PAIR — HEAVILY USED, AND NEVER ASKED ABOUT LAYERS.**
 *
 * `dwgLayerInk.test.ts` compares layer tables for `basement` (AC1032) and
 * `6200-004 GUEST ROOM` (AC1024). **`Amalagtive_template.dwt` and
 * `Amalagtive_template.dxf` are a third pair**, and they are not a neglected
 * fixture at all — `dwgMTextMarkup`, `viewportFrozenLayers`,
 * `viewportLockWitness`, `linetypeRefused`, `dwgEntityPlaneWitness`,
 * `dwgPageMap` and `dwgObjectMap` all drive them. **Their LAYER TABLE had
 * simply never been compared.** Asked for the first time on 2026-09-18 the
 * pair agreed on colour 78/78, linetype 78/78, frozen 78/78, locked 78/78 —
 * **and disagreed on `plot`, 75/78.**
 *
 * ⚠⚠ *This paragraph first said "no test had ever run it", which one grep
 * refuted.* **An unused fixture and an unasked question are indistinguishable
 * from the defect's side and are different facts about the suite** — and the
 * true one is the more uncomfortable, because the file was in front of a dozen
 * suites the whole time. *Prove the instrument before trusting a negative.*
 *
 * ⚠⚠ **The disagreement was the DXF importer, and the DWG side was right.**
 * `dxfImport`'s LAYER branch read groups 70 and 62 and **never asked for
 * 290**, the plotting flag — written only when a layer does NOT plot, so
 * absent read as true and every DXF layer Draft has ever opened arrived
 * plottable. The three here are `DEFPOINTS`, `-NPLT` and `-XLINES`.
 *
 * ⚠⚠ **And the existing suite was PINNING it.** `dwgLayerInk.test.ts` asserted
 * `twin.every((l) => l.plot)` under the message *"the twin has a NON-PLOTTING
 * layer"* — read as a fact about the corpus, true only of the branch that
 * never looked. **An oracle that agrees with you about a field neither of you
 * reads is not corroboration.**
 */
withPrivate([`${CORPUS}Amalagtive_template.dwt`]).describe(
  "⛔⛔ the template twin — the corpus's unused third oracle",
  { timeout: 120_000 },
  () => {
    const DWT = `${CORPUS}Amalagtive_template.dwt`;
    const DXF = `${CORPUS}Amalagtive_template.dxf`;

    it("⚠⚠ the pair is a PAIR — half of it present is a rename, not an absence", () => {
      expect(existsSync(DWT)).toBe(existsSync(DXF));
    });

    let dwgCache: ReturnType<typeof importDwg> | undefined;
    let dxfCache: ReturnType<typeof importDxf> | undefined;
    const fromDwg = () => (dwgCache ??= importDwg(readFileSync(DWT) as Uint8Array, nextId));
    const fromDxf = () => (dxfCache ??= importDxf(readFileSync(DXF, "utf8") as string, nextId));

    /**
     * ⛔⛔ **THE FIX'S WITNESS, AND IT NAMES THE LAYERS RATHER THAN COUNTING
     * THEM.** Three is satisfiable by three wrong layers; `DEFPOINTS`, `-NPLT`
     * and `-XLINES` are what a drafter puts construction geometry on, and
     * getting those three exactly is the claim.
     *
     * ⚠⚠ **THE SECOND OBSERVABLE.** Before the group-290 fix this list was
     * `[]` on the DXF side and the three names on the DWG side. It is now the
     * three names on BOTH, which is a statement no version of the old importer
     * can produce — *a green suite after a format change is ambiguous, so
     * record something true of the new reader and false of the old.*
     */
    it("⛔⛔ the DXF twin reports the SAME three non-plotting layers as the DWG", () => {
      const namesOf = (ls: { name: string; plot: boolean }[]) =>
        ls.filter((l) => !l.plot).map((l) => l.name).sort();
      const expected = ["-NPLT", "-XLINES", "DEFPOINTS"];
      expect(namesOf(fromDwg()?.layers ?? []), "the DWG side regressed").toEqual(expected);
      expect(
        namesOf(fromDxf()?.layers ?? []),
        "the DXF importer is dropping group 290 again — every layer arrives plottable",
      ).toEqual(expected);
    });

    /**
     * ⚠ The rest of the pair, asserted because an oracle is only worth the
     * fields it has been asked for — and because the field that was wrong was
     * the one nobody asked. Compared by NAME: a count would fail for a missing
     * xref layer and read as an ink fault.
     */
    it("⚠⚠ and the pair agrees on colour, linetype, frozen and locked — 78 for 78", () => {
      const byName = new Map((fromDxf()?.layers ?? []).map((l) => [l.name, l]));
      const wrong: string[] = [];
      let compared = 0;
      for (const l of fromDwg()?.layers ?? []) {
        const t = byName.get(l.name);
        if (!t) continue;
        compared++;
        if (l.color !== t.color) wrong.push(`${l.name}: colour ${l.color} vs ${t.color}`);
        if (l.linetype !== t.linetype) wrong.push(`${l.name}: linetype ${l.linetype} vs ${t.linetype}`);
        if (l.frozen !== t.frozen) wrong.push(`${l.name}: frozen ${l.frozen} vs ${t.frozen}`);
        if (l.locked !== t.locked) wrong.push(`${l.name}: locked ${l.locked} vs ${t.locked}`);
      }
      expect(compared, "no layer name matched, so nothing was compared").toBe(78);
      expect(wrong).toEqual([]);
    });

    /**
     * ⚠⚠ **THE CONTROL.** 78 layers all one colour would satisfy the case above
     * if the twin were uniform too — which is how this project has twice shipped
     * an agreement that meant nothing. Measured: 16 distinct.
     */
    it("⚠⚠ and the template is not uniform — 16 distinct colours, measured", () => {
      expect(new Set((fromDwg()?.layers ?? []).map((l) => l.color)).size).toBe(16);
    });
  },
);
