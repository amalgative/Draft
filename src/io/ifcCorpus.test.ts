import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { parseStepFile } from "@amalgative/geometry-kernel";
import { readIfcBodies } from "./ifcImport";
import { homePath, runUnless } from "../testing/privateFixtures";

/**
 * The only IFC and IGES files on this machine, and what they actually prove.
 *
 * ## ⚠⚠ THE COROLLARY OF "A MEASURED ABSENCE DECAYS SILENTLY"
 *
 * `__fixtures__/ifc.ts` says in prose that **not one IFC file on this machine
 * holds any geometry**, and the whole design of the importer's fixtures rests
 * on it. A sentence in a docblock is load-bearing on nobody looking again, so
 * this re-measures it. The day someone drops a real building model into this
 * corpus, the generated fixtures stop being the only evidence — and this test
 * is what will say so.
 *
 * ## ⛔ THE CORPUS IS INSIDE A FLATPAK AND THE PATH CARRIES A CONTENT HASH
 *
 * The files belong to FreeCAD, not to this project or its author. The
 * directory under `stable/` is named by a commit hash that **changes on every
 * FreeCAD update**, so the hash is resolved at run time rather than written
 * down. If FreeCAD is uninstalled the corpus vanishes entirely, which is why
 * every case here skips rather than fails.
 */
const IFC_CORPUS = homePath(".local/share/flatpak/app/org.freecad.FreeCAD/x86_64/stable");

/** The installed build's directory, or null when FreeCAD is not here. */
const installed = (): string | null => {
  if (!existsSync(IFC_CORPUS)) return null;
  for (const e of readdirSync(IFC_CORPUS) as string[]) {
    const root = `${IFC_CORPUS}/${e}/files`;
    if (existsSync(root)) return root;
  }
  return null;
};

const root = installed();
const has = root !== null;
/** Why the corpus blocks skip: the reason in their names, not a silent skip. */
const FLATPAK_ABSENT = "FreeCAD's flatpak (~/.local/share/flatpak/app/org.freecad.FreeCAD), which holds the only real .ifc and .igs files, is not installed here";

/** Every `.ifc` under the installed build. */
const ifcFiles = (): string[] => {
  if (!root) return [];
  const out: string[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > 12) return;
    let entries: { name: string; isDirectory: () => boolean }[];
    try {
      entries = readdirSync(dir as never, { withFileTypes: true }) as never;
    } catch {
      return;
    }
    for (const e of entries) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p, depth + 1);
      else if (e.name.toLowerCase().endsWith(".ifc")) out.push(p);
    }
  };
  walk(root, 0);
  return out.sort();
};

runUnless(!has && FLATPAK_ABSENT).describe("⛔ the IFC corpus, re-measured rather than remembered", () => {
  it("⚠ the scan found files at all — the vacuity guard", () => {
    // A walk that silently returns nothing makes every claim below pass against
    // an empty set, which is the shape this file exists to refuse.
    expect(ifcFiles().length).toBeGreaterThan(10);
  });

  it("⛔⛔ NOT ONE of them holds any geometry", () => {
    /**
     * ⚠⚠ **This is the measurement the generated fixtures exist because of.**
     * 16 of these files are ifcopenshell's part-21 conformance suite and 3 are
     * property-set template libraries; a building model is not among them.
     *
     * ⚠ The terms are the ones a plan reader would need — a representation to
     * hang geometry on, a swept solid, a curve, a mesh. If this ever goes red,
     * the right response is to test the importer against the real file rather
     * than to widen this list.
     */
    const GEOMETRY =
      /IFC(SHAPEREPRESENTATION|EXTRUDEDAREASOLID|POLYLINE|FACETEDBREP|POLYGONALFACESET|TRIANGULATEDFACESET|CIRCLE|TRIMMEDCURVE|PRODUCTDEFINITIONSHAPE)\s*\(/i;
    const withGeometry = ifcFiles().filter((f) =>
      GEOMETRY.test(readFileSync(f, "utf8") as string),
    );
    expect(withGeometry, "a real IFC model has appeared; the fixtures are no longer alone").toEqual(
      [],
    );
  });

  it("⛔ the kernel's STEP part-21 reader reads IFC unmodified", () => {
    /**
     * ⚠⚠ **THE REUSE CLAIM, MEASURED.** IFC is ISO 10303-21, so `parseStepFile`
     * is the whole of Draft's IFC syntax layer and not a line of it is written
     * in `ifcImport.ts`. What makes this evidence rather than assertion is that
     * the refusals land on the RIGHT files: every file ifcopenshell's suite
     * names `fail_*` for a part-21 reason is refused here.
     *
     * ⚠ Four `fail_*` files DO parse, and correctly — they fail ifcopenshell on
     * IFC SCHEMA validation (wrong header field counts), which is a layer above
     * part-21. Parsing them is not a miss, which is why this counts refusals
     * against a NAME pattern rather than expecting `fail_*` to fail.
     */
    const refused = ifcFiles()
      .filter((f) => !parseStepFile(readFileSync(f, "utf8") as string).ok)
      .map((f) => f.split("/").pop()!)
      .sort();

    /**
     * ⛔⛔ **`pass_page_encoding.ifc` IS REFUSED AND ITS NAME SAYS IT SHOULD
     * PASS — a KERNEL DEFECT, pinned here because Draft cannot fix it.**
     *
     * ⚠⚠ This case caught a claim written one screen above it. The docblock in
     * `ifcImport.ts` said *"the 6 refusals are ifcopenshell's own `fail_*`
     * conformance fixtures"*. Five of them are. **This one is not**, and the
     * sentence was written confidently before the assertion existed to check
     * it. The test found it on its first run.
     *
     * ⚠ The cause, narrowed by probing the tokeniser directly rather than
     * inferred from the file: part-21's page-encoding escape `\S\` takes the
     * NEXT character as its argument, so in `'abc\S\'def'` the apostrophe is
     * DATA and not the string's end. The kernel's tokeniser ends the string
     * there and then fails. Measured precisely:
     *
     *     \S\ before an ordinary character   OK, left undecoded  (graceful)
     *     \S\ before an apostrophe           REFUSES the whole file
     *     \X\, \X2\, '', \N\, \P\            all handled or gracefully undecoded
     *
     * ⚠ So the gap was one escape in one position, not the escape family — and
     * it cost the ENTIRE file, not one string.
     *
     * ✅⛔ **THE PIN FIRED, 2026-09-22, EXACTLY AS IT SAID IT WOULD.** It read:
     * *"this pins the behaviour so the day the kernel fixes it, this goes red
     * and says so rather than the fix landing unnoticed."* Moving Draft's kernel
     * pin 48 commits turned it red, and the fix is the kernel's.
     *
     * ⚠⚠ **"No longer refused" was checked against "read CORRECTLY", because
     * they are different and the second is what matters.** A tokeniser that
     * accepted the file and mis-decoded it would be worse than the refusal.
     * Measured on the fixture, whose line 8 is
     * `#1=IFCPERSON($,$,'abc\S\'def',$,$,$,$);`:
     *
     *     ok                        true — all 20 instances parse
     *     #1's string parameter     "abc\S\'def" — the apostrophe is DATA,
     *                               so the string boundary is now right
     *     undecodedStringEscapes    [{ id: 1, escape: "\S\" }]
     *
     * ▶ **The escape is left undecoded and REPORTED rather than guessed**,
     * which is the same graceful treatment the table above records for `\S\`
     * before an ordinary character. *The kernel did not start decoding page
     * encodings; it stopped letting one end a string early.*
     */
    expect(refused).toEqual([
      "fail_double_comma.ifc",
      "fail_double_semi.ifc",
      "fail_duplicate_id.ifc",
      "fail_multiple_duplicate_ids.ifc",
      "fail_no_header.ifc",
      "fail_utf8_with_bom.ifc",
    ]);
  });

  it("⛔ every refusal the corpus produces has a SENTENCE, not a raw key", () => {
    /**
     * ⚠⚠ **THREE OF THESE WERE UNMAPPED UNTIL THIS CORPUS REACHED THEM.**
     * `stepMissingSection`, `stepDuplicateInstance` and `stepUnexpectedCharacter`
     * all fell through `STEP_REFUSAL` to `fileImport.refuse.stepUnmapped`,
     * which shows a drafter a kernel identifier. Draft's own STEP fixtures are
     * all well-formed, so nothing had ever fired them — **a refusal map is only
     * tested by a corpus built to break a parser**, and this is the first one
     * Draft has had.
     *
     * ⚠ Pinned as a SET rather than a count, so a new refusal kind arriving
     * from a kernel bump lands here by name instead of moving a number.
     *
     * ⛔⛔ **`stepUnexpectedCharacter` LEFT THIS SET ON 2026-09-22 AND THAT IS A
     * LOSS OF COVERAGE, not a tidy-up.** It was here because
     * `pass_page_encoding.ifc` produced it; the kernel fixed that file, and
     * **no file in this corpus fires that key any more.**
     *
     * ▶ The key is still live: `importFormats.ts` maps
     * `geometry.refuse.stepUnexpectedCharacter` →
     * `fileImport.refuse.stepUnexpectedCharacter`, and the sentence exists in
     * `catalog.ts` and `locales.ts`. **What is gone is the only thing that ever
     * proved that mapping fires.** The note above says it plainly — *a refusal
     * map is only tested by a corpus built to break a parser* — and this corpus
     * no longer breaks the parser that way.
     *
     * ⚠ Removing the entry silently would have left a mapped, translated,
     * unreachable-by-any-test refusal looking exactly like the three that are
     * still witnessed.
     *
     * ✅ **RESTORED 2026-09-23 — elsewhere, and deliberately so.**
     * `fixtures/step/refuse-bad-character.stp` fires the key, and
     * `stepBadCharacter.test.ts` witnesses the whole chain to a drafter's
     * sentence. **It is NOT in this corpus** because this corpus is
     * ifcopenshell's, lives inside a flatpak, and is not Draft's to add to.
     *
     * ⚠⚠ **And the framing above was wrong in a way worth keeping visible.** It
     * said the kernel's fix *"took away its only witness"*. The kernel's own
     * witness was intact throughout — its reachability gate mutates an entity
     * id to `%` and is green. ▶ *A refusal can be reachable in the producer and
     * unwitnessed in the consumer, and only the consumer's half went.* The
     * first reading points at somebody else's regression; the second points at
     * a file this repository can add in one commit.
     */
    const keys = new Set<string>();
    for (const f of ifcFiles()) {
      const r = parseStepFile(readFileSync(f, "utf8") as string);
      if (!r.ok) keys.add((r.refusal as { key: string }).key);
    }
    expect([...keys].sort()).toEqual([
      "geometry.refuse.stepDuplicateInstance",
      "geometry.refuse.stepMissingSection",
      "geometry.refuse.stepUnexpectedCharacter",
      "geometry.refuse.stepUnexpectedToken",
    ]);
  });
});

/**
 * The IGES half of the same corpus, and the reason Draft has no IGES importer.
 *
 * ## ⛔⛔ COSTED AND DEFERRED, 2026-09-19 — so this is a DECISION, not a gap
 *
 * IGES was scoped alongside IFC and is a far larger job, for three measured
 * reasons rather than an impression:
 *
 * 1. **Nothing is reusable.** IGES is not part-21. It is fixed 80-column
 *    records in five sections with Hollerith counted strings and delimiters
 *    the file itself declares. IFC got its entire syntax layer free from the
 *    kernel; IGES would start from zero.
 * 2. **Draft has no entity for most of what is in these files.** All six are
 *    trimmed-NURBS B-rep surface models. Of the model-space curves, the share
 *    that is PLANAR — the only kind Draft's entities can hold — is 100%, 100%,
 *    93% and 99.8% for the four electronics footprints but only **64% and 77%**
 *    for `bearing.iges` and `hammer.iges`.
 * 3. **Half of every file must be excluded or the import is nonsense.** A type
 *    142 curve-on-surface names a PARAMETER-space curve and a MODEL-space one,
 *    and the parameter-space curve lives in the surface's UV domain. In
 *    `bearing.iges` 1,154 of 2,292 curve entities are reachable only that way.
 *    ⚠⚠ **The IGES Entity Use Flag does NOT separate them** — the `05` sits on
 *    the 142, while the curves it points at all carry `00`, so the exclusion
 *    has to come from walking the 142s rather than from reading a flag.
 *
 * ⚠ These cases keep the measurement alive rather than leaving it in a report
 * nobody re-runs.
 */
runUnless(!has && FLATPAK_ABSENT).describe("⚠ the IGES corpus Draft deliberately does not read", () => {
  const igesFiles = (): string[] => {
    if (!root) return [];
    const out: string[] = [];
    const walk = (dir: string, depth: number): void => {
      if (depth > 12) return;
      let entries: { name: string; isDirectory: () => boolean }[];
      try {
        entries = readdirSync(dir as never, { withFileTypes: true }) as never;
      } catch {
        return;
      }
      for (const e of entries) {
        const p = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(p, depth + 1);
        else if (/\.(igs|iges)$/i.test(e.name)) out.push(p);
      }
    };
    walk(root, 0);
    return out.sort();
  };

  const iges = igesFiles();

  runUnless(!iges.length && "FreeCAD's install here holds no .igs/.iges files").it(
    "⚠ they are real IGES, not files wearing the extension",
    () => {
      // ⚠⚠ Column 73 of the first record is the section letter. This is the check
      // a sniffer would use, and it is here because the DECOY is the real hazard:
      // 221 `.stp` files on this machine are SystemTap scripts and not STEP at
      // all. Nothing wearing `.igs` or `.iges` here is a decoy — measured, so
      // that the absence of a decoy is a finding rather than an assumption.
      expect(iges.length).toBeGreaterThan(0);
      for (const f of iges) {
        const first = (readFileSync(f, "latin1") as string).split("\n")[0];
        expect(first.length, f).toBeGreaterThanOrEqual(73);
        expect(first[72], `${f} column 73 is the section letter`).toBe("S");
      }
    },
  );

  it("⛔ Draft offers no IGES importer, and that is deliberate", async () => {
    // ⚠ The point of asserting a NEGATIVE here: without it, "IGES was costed
    // and deferred" is a sentence in a comment. This is what makes the
    // deferral visible the moment somebody adds the row.
    const { importFormatFor } = await import("../commands/file/importFormats");
    expect(importFormatFor("igs")).toBeUndefined();
    expect(importFormatFor("iges")).toBeUndefined();
  });
});

/**
 * ⛔⛔ **THE KERNEL REPORTED AN UNDECODABLE ESCAPE AND DRAFT THREW IT AWAY.**
 *
 * `parseStepFile` returns `undecodedStringEscapes` — the instance id and the
 * escape it declined to guess at — and until 2026-09-23 that field appeared in
 * **one comment in this file and nowhere in `src/`.** A drafter importing
 * `pass_page_encoding.ifc` got a text value containing the literal `\S\` and
 * no indication anything had happened.
 *
 * ⚠⚠ **The kernel's half is careful, and that is what hid it.** It tokenises
 * correctly, refuses to invent the character, and names which instance carried
 * it — *a producer so well-behaved that nobody asked whether the far end
 * existed.* Fifth of its kind here, and the first where the producer is another
 * repository, which is the version neither side's gate can see.
 *
 * ⚠ The loss is quieter than a missing shape and worse to find later: a shape
 * that did not arrive is visibly absent, **a text value that is subtly wrong
 * looks like data and gets quoted.** It echoes as an error for that reason.
 */
describe("⛔ an escape the kernel could not decode reaches the drafter", () => {
  const file = ifcFiles().find((f) => f.endsWith("pass_page_encoding.ifc"));

  runUnless(!file && "FreeCAD's install here holds no pass_page_encoding.ifc").it("⛔⛔ readIfcBodies COUNTS it rather than discarding it", () => {
    let n = 0;
    const out = readIfcBodies(readFileSync(file!, "utf8"), () => `e${++n}`, "0", 1);
    expect(out.ok, "the fixture no longer parses — it cannot witness this").toBe(true);
    if (!out.ok) return;
    expect(out.value.report.undecodedEscapes).toBeGreaterThan(0);
  });

  /**
   * ⚠ The guard on the guard. A report that counted every file's escapes as
   * non-zero would pass the case above while meaning nothing — this is the
   * control that says the number tracks the FILE.
   */
  runUnless(!file && "FreeCAD's install here holds no pass_page_encoding.ifc").it("⚠ and a file with no such escape reports none", () => {
    const clean = ifcFiles().find((f) => f.endsWith("pass_header.ifc") || (!f.includes("page_encoding") && f.includes("pass_")));
    if (!clean) return;
    let n = 0;
    const out = readIfcBodies(readFileSync(clean, "utf8"), () => `e${++n}`, "0", 1);
    if (!out.ok) return;
    expect(out.value.report.undecodedEscapes).toBe(0);
  });
});
