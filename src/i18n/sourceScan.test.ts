import { describe, expect, it } from "vitest";
import { sourceLiterals } from "./sourceScan";

/**
 * ⚠⚠ **THE LEXER FOUR GUARDS DEPEND ON HAD NO TESTS OF ITS OWN.**
 *
 * Its header says the cases that prove it live *"beside the guards that use
 * this"* — and those guards test THEMSELVES, over real source, where a lexer
 * that quietly stops reading looks exactly like a clean codebase. **A shared
 * component tested only through its consumers is tested only where its
 * consumers happen to look.**
 *
 * Written 2026-09-06 alongside the newline fix below, which arrived from the
 * Redline session: they met the same silence from a different mechanism — a
 * stripper that deleted the rest of any line after a `//` INSIDE a string,
 * where a URL was enough. ⚠ *An absence assertion over a lossy stripper cannot
 * fail for the right reason.*
 */
describe("⚠ sourceLiterals — the lexer the i18n guards read source through", () => {
  it("returns a literal's CONTENT, without its delimiters", () => {
    // ⚠ The guards' ALLOWED lists depend on this: a quoted entry means the
    // whole literal, a bare one a substring, and that distinction only works
    // because what comes back has no quotes of its own.
    expect(sourceLiterals(`const a = "centre";`).map((l) => l.text)).toEqual(["centre"]);
  });

  it("skips comments, so a comment's words are never scanned as prose", () => {
    const src = ['// the layer colour', '/* and the centre */', 'const a = "kept";'].join("\n");
    expect(sourceLiterals(src).map((l) => l.text)).toEqual(["kept"]);
  });

  /**
   * ⚠⚠ **THE CASE THAT MOTIVATED THE FIX, AND IT NEEDS TWO APOSTROPHES.**
   *
   * A single unterminated `'` makes the old regex alternation fail at that
   * position and move on — harmless. **The damage needs a SECOND one to close
   * the fake span**: every literal between the two collapses into one blob, and
   * an exempt token anywhere inside it exempts the whole thing.
   *
   * ⚠ My first attempt at this test used one apostrophe, passed under BOTH
   * implementations, and proved nothing. *A guard written from the description
   * of a failure is often inert* — it only came out by running it against the
   * broken code instead of reasoning about it.
   */
  it("keeps literals separate across two trailing comments holding apostrophes", () => {
    const src = [
      "bits.rc(); // §20.4.5's second version byte",
      'const align = "centre";',
      'const msg = "the layer colour";',
      "bits.bs(); // the string stream's own order",
    ].join("\n");
    expect(sourceLiterals(src).map((l) => l.text)).toEqual(["centre", "the layer colour"]);
  });

  /**
   * ⚠⚠ **A `'` OR `"` ENDS AT THE NEWLINE, and the header's claim depended on
   * it without saying so.** It said a misread `/` *"costs a skipped regex,
   * never a desynchronised string"* — true only once this stop exists.
   *
   * ⚠ The reachable path is the `/` ambiguity: a regex holding an apostrophe,
   * in a position the heuristic reads as DIVISION, opens a string that ran to
   * END OF FILE. Everything after it was swallowed into one span and never
   * scanned — silently, because a lexer out of phase reports what a clean file
   * reports.
   */
  it("stops an unterminated quote at the newline, and does not emit it", () => {
    const src = ["const n = a /don't/ b;", 'const msg = "the layer colour";'].join("\n");
    // ⚠ The half-read regex contributes NOTHING — it is not a literal — and the
    // real string on the next line survives as its own.
    expect(sourceLiterals(src).map((l) => l.text)).toEqual(["the layer colour"]);
  });

  it("lets a TEMPLATE literal span lines, because one legitimately does", () => {
    const src = ["const t = `first", "second`;"].join("\n");
    expect(sourceLiterals(src).map((l) => l.text)).toEqual(["first\nsecond"]);
  });

  it("reports the line a literal OPENED on", () => {
    const src = ["", "", 'const a = "third line";'].join("\n");
    expect(sourceLiterals(src)[0]?.line).toBe(3);
  });
});
