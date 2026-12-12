import { describe, expect, test } from "vitest";
import { openRefusesAsImportOnly } from "./fileCommands";
import { allImportExtensions, importFormatFor } from "./importFormats";
import { OPEN_EXTENSIONS } from "./openFormats";

/**
 * ⛔⛔ **THE GUARD WHOSE ABSENCE WAS THE DEFECT.**
 *
 * Nothing in this repository connected *what the file chooser can hand OPEN* to
 * *what OPEN knows how to route*. `FileChooser` appends an "All files" row to
 * every chooser, so the answer to the first question is **every extension**;
 * OPEN answered the second with one hand-written predicate for `.dxf`. A
 * drafter who picked `basement.dwg` reached `amdrRead` and was told
 * **`file is not a database`** — SQLite's words, inside a translated frame, for
 * a file Draft could read perfectly well.
 *
 * ⚠⚠ **This is written over `IMPORT_FORMATS` rather than over a list of names**,
 * because a hand-written list here would be the same defect one layer up: a
 * second inventory to fall out of step with the first. A format added tomorrow
 * arrives in this test without anybody editing it.
 *
 * ## ⛔ 2026-09-09: THE EXCEPTION LIST IS NOW EMPTY, and that is the ruling
 *
 * `HAS_A_DOOR` held `dxf` and `dwg` — the two importable formats OPEN also
 * opened. **It was ruled that OPEN opens `.amdr` and nothing else**, so every
 * importable extension without exception is refused by name now.
 *
 * ⚠ The set stays, holding nothing, rather than being deleted with the branch
 * it guarded: `OPEN_EXTENSIONS` is what says which formats OPEN takes, and if
 * one of them ever becomes importable too this file must notice rather than
 * assert a blanket refusal that has quietly become wrong.
 */

/** ⚠ DERIVED, not written out — see the note above for why it is empty today. */
const HAS_A_DOOR = new Set(
  allImportExtensions().filter((e) => (OPEN_EXTENSIONS as readonly string[]).includes(e)),
);

describe("⚠⚠ every importable extension is either opened or REFUSED BY NAME", () => {
  test("the import formats are not empty — the control for every case below", () => {
    // Without this, an `IMPORT_FORMATS` that failed to load would make the
    // whole of this file vacuous while reading green.
    expect(allImportExtensions().length).toBeGreaterThan(3);
  });

  test.each(allImportExtensions())("%s reaches a door or a sentence, never amdrRead", (ext) => {
    const refusal = openRefusesAsImportOnly(`/x/drawing.${ext}`);
    if (HAS_A_DOOR.has(ext)) {
      // A door: OPEN carries on and reads it as a drawing.
      expect(refusal).toBeNull();
    } else {
      /**
       * ⚠ Refused, and refused BY NAME. `null` here is the defect: it means
       * OPEN falls through to `amdrRead` and the drafter gets SQLite's words.
       */
      expect(refusal, `.${ext} falls through OPEN to amdrRead`).not.toBeNull();
      expect(refusal).toBe(importFormatFor(ext)?.label);
    }
  });

  /** ⚠ Draft's own format is never import-only, whatever the table says. */
  test("⚠ .amdr is never refused", () => {
    expect(openRefusesAsImportOnly("/x/plan.amdr")).toBeNull();
  });

  test("⚠ an unknown extension is not refused here — amdrRead is right to try", () => {
    // A drafter who renamed their drawing still gets it opened. This refusal is
    // for formats Draft KNOWS are merge-only, not for everything unfamiliar.
    expect(openRefusesAsImportOnly("/x/plan.backup")).toBeNull();
    expect(openRefusesAsImportOnly("/x/noextension")).toBeNull();
  });

  /** ⚠ Case, because a chooser hands back whatever the filesystem holds. */
  test("⚠ the check is case-insensitive", () => {
    expect(openRefusesAsImportOnly("/x/M.SVG")).toBe(importFormatFor("svg")?.label);
    // ⚠⚠ **This asserted `null` until 2026-09-09** — a `.DWG` had an OPEN door
    // and was not refused. The ruling reversed it, and the line is CHANGED
    // rather than deleted so the reversal is visible to whoever reads it next.
    expect(openRefusesAsImportOnly("/x/M.DWG")).toBe(importFormatFor("dwg")?.label);
  });

  /**
   * ⚠⚠ **TEETH, and they are what makes an empty `HAS_A_DOOR` safe.** With the
   * exception set empty, a `openRefusesAsImportOnly` that returned a label for
   * EVERYTHING would satisfy every case above while refusing `.amdr` — the one
   * format OPEN must take. The `.amdr` case above is that assertion; this one
   * says the derivation itself still distinguishes.
   */
  test("⛔ the exception set is derived, and OPEN_EXTENSIONS is not empty", () => {
    expect(OPEN_EXTENSIONS.length).toBeGreaterThan(0);
    for (const ext of OPEN_EXTENSIONS) {
      expect(HAS_A_DOOR.has(ext)).toBe(allImportExtensions().includes(ext));
    }
  });
});
