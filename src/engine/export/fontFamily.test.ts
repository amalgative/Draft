import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { primaryFamily, fontStackFor } from "./fontFamily";

/**
 * ⛔⛔ **THE SENTENCE A DRAFTER READ OFF A PLOTTED SHEET, 2026-09-09.**
 *
 * Driving the built app to verify two other rulings, a plot reported:
 *
 * > `Font ""Helvetica Neue", Helvetica, Arial, sans-serif" plotted as "Nimbus Sans"`
 *
 * **The whole CSS stack, where a font NAME belongs** — and inside the key's own
 * quotes, so the quotes doubled too. A style's `font` is a CSS declaration and
 * `plot.note.faceSubstituted` printed it verbatim.
 *
 * ⚠⚠ **THE RULE WAS ALREADY IN THIS REPOSITORY AND THE NOTE DID NOT INHERIT
 * IT.** `dxf.ts`'s STYLE table has taken the first family, stripped its quotes
 * and trimmed it since it was written, with the reason beside it. *A fix applied
 * to an instance is not applied to the pattern* — so there is one function now
 * and both sites read it, and the last case below is what holds them together.
 */

describe("⛔ the family a CSS stack asks for", () => {
  it("⛔⛔ the real stack out of the plot that exposed this", () => {
    expect(primaryFamily('"Helvetica Neue", Helvetica, Arial, sans-serif')).toBe("Helvetica Neue");
  });

  it.each([
    ["Arial", "Arial", "a bare family is itself"],
    ['"Times New Roman", serif', "Times New Roman", "double quotes stripped"],
    ["'Courier New', monospace", "Courier New", "single quotes stripped"],
    ["  Georgia  , serif", "Georgia", "trimmed on both sides"],
    ["sans-serif", "sans-serif", "a generic alone is the honest answer"],
  ])("⚠ %s -> %s (%s)", (stack, want) => {
    expect(primaryFamily(stack)).toBe(want);
  });

  /**
   * ⚠⚠ **The empty case, because a blank in a sentence is the defect this
   * family keeps producing.** `dxfExport` was caught refusing with a blank
   * where a format name belongs, and `""` here would print `Font "" plotted
   * as …`. It is not FIXED to something invented — a style with no font has no
   * family to name — but it is pinned so nobody reads a guess into it.
   */
  it("⚠ an empty stack yields an empty family, and that is stated not invented", () => {
    expect(primaryFamily("")).toBe("");
    expect(primaryFamily("   ")).toBe("");
  });

  /**
   * ⛔⛔ **THE TWO CALL SITES READ ONE FUNCTION, asserted over the SOURCE.**
   *
   * ⚠ This is a source scan and it is the honest instrument here: the DXF site
   * is one `.push(3, …)` inside a 1,700-line writer and the plot site is one
   * `Map.set` inside an async font pre-pass, and **no unit test reaches either
   * without a whole exporter around it.** What can be checked cheaply is that
   * neither has gone back to splitting the string itself — which is exactly how
   * the two drifted for as long as they did.
   *
   * ⚠⚠ Comments are STRIPPED first. Both files DESCRIBE the old expression in
   * prose right beside the new call, so a scan that read comments would match
   * its own documentation and pass while the code regressed — six instruments
   * in this repository have been caught that way in one day.
   */
  it("⛔⛔ neither exporter splits a font stack by hand any more", () => {
    const stripped = (path: string): string =>
      readFileSync(path, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/[^\n]*/g, "");
    const offenders: string[] = [];
    for (const f of ["src/engine/export/dxf.ts", "src/engine/export/plotPdf.ts"]) {
      const src = stripped(f);
      // The shape that was there: a split on the comma taking element zero.
      if (/\.split\(\s*","\s*\)\s*\[\s*0\s*\]/.test(src)) offenders.push(f);
      // ⚠ Non-vacuity: each file must actually CALL the shared function, or
      // "no hand-rolled split" is satisfied by not handling fonts at all.
      if (!src.includes("primaryFamily(")) offenders.push(`${f} (no primaryFamily call)`);
    }
    expect(offenders, offenders.join(", ")).toEqual([]);
  });
});

/**
 * ⛔⛔ **A FONT NAME STORED BARE IS A DRAWING THAT OPENS WRONG ELSEWHERE.**
 *
 * `STYLE` wrote the typed value straight into the style, so a drafter naming a
 * font their office has produced a drawing that renders as whatever the next
 * machine substitutes, with nothing said. These pin the rule that makes the
 * substitution a decision: a trailing GENERIC, never a quote, and the generic
 * inherited so a monospace style does not quietly become proportional.
 */
describe("⛔ fontStackFor — what a chosen family is STORED as", () => {
  const STANDARD = '"Helvetica Neue", Helvetica, Arial, sans-serif';

  it("⛔⛔ a bare family gains a generic fallback — it is never stored alone", () => {
    expect(fontStackFor("Frutiger", STANDARD)).toBe("Frutiger, sans-serif");
  });

  /**
   * ⚠⚠ Measured, not stylistic: a QUOTED name never matches fontconfig.
   * `"Liberation Sans",Helvetica` resolves to Nimbus Sans where the same pattern
   * unquoted resolves to Liberation Sans — so an office naming `"Frutiger", Arial`
   * plots in Arial with the font installed and nothing said.
   */
  it("⛔⛔ quotes are stripped, because a quoted name never matches fontconfig", () => {
    expect(fontStackFor('"Frutiger"', STANDARD)).toBe("Frutiger, sans-serif");
    expect(fontStackFor("'Frutiger'", STANDARD)).toBe("Frutiger, sans-serif");
  });

  it("⚠ the generic is INHERITED — picking a face for a monospace style keeps it monospace", () => {
    expect(fontStackFor("Courier Prime", "Courier New, monospace")).toBe(
      "Courier Prime, monospace",
    );
  });

  it("⚠ a base with no generic tail falls back to sans-serif rather than a real face", () => {
    expect(fontStackFor("Frutiger", "Courier New, Courier")).toBe("Frutiger, sans-serif");
  });

  it("⚠ a drafter naming a GENERIC means that generic — nothing is appended", () => {
    expect(fontStackFor("monospace", STANDARD)).toBe("monospace");
    expect(fontStackFor("serif", STANDARD)).toBe("serif");
  });

  /** ⚠ Their order is theirs. Appending would grow a longer stack on every edit. */
  it("⚠ a typed STACK is kept as given, with only the quoting normalised", () => {
    expect(fontStackFor('"Frutiger", Arial, sans-serif', STANDARD)).toBe(
      "Frutiger, Arial, sans-serif",
    );
  });

  it("⚠ nothing typed leaves the style's font alone", () => {
    expect(fontStackFor("", STANDARD)).toBe(STANDARD);
    expect(fontStackFor("   ", STANDARD)).toBe(STANDARD);
  });

  /** ⛔ `monospace, monospace` is what a naive append produces. */
  it("⛔ the chosen face is not doubled when it IS the inherited generic", () => {
    expect(fontStackFor("monospace", "Courier New, monospace")).toBe("monospace");
  });

  /**
   * ⚠⚠ The round trip that ties the two halves of this file together: whatever is
   * stored, `primaryFamily` must read back the name the drafter actually chose.
   * If it does not, the DXF STYLE table and every drafter-facing sentence name
   * something nobody picked.
   */
  it("⛔⛔ primaryFamily reads back exactly what was chosen", () => {
    for (const chosen of ["Frutiger", '"Frutiger"', "Courier Prime", "monospace"]) {
      expect(primaryFamily(fontStackFor(chosen, STANDARD))).toBe(
        chosen.replace(/["']/g, ""),
      );
    }
  });
});
