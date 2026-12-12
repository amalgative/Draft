import { describe, expect, test } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { GLYPH_SUBSTITUTES, isWinAnsi, plotSafeText, substitutionNote } from "./plotGlyphs";

/**
 * ⚠⚠ **PLOT REFUSED A WHOLE SHEET OVER ONE CHARACTER**, and this suite is what
 * that cost. `⌀ 12 THRU` in a note — the ISO diameter sign, which a drafter types
 * without thinking about it — made the PDF font throw `WinAnsi cannot encode`,
 * and the command reported "Plot failed" with a code point in it. So did a tick,
 * a CJK room label and a prime mark. **A plot is what the application is for.**
 */
describe("what a standard font can carry", () => {
  test("EVERY character the predicate calls safe is one the real font encodes", async () => {
    // ⚠⚠ **The whole point of this file.** `isWinAnsi` is a claim about
    // `pdf-lib`'s encoder written from the CP1252 layout, and a claim about a
    // library that is never checked against the library is a guess. This encodes
    // all 224 of them through the actual standard font: if the repertoire is
    // wrong in either direction, a plot throws in front of a drafter instead of
    // failing here.
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);

    const safe: string[] = [];
    for (let c = 0x20; c <= 0xffff; c++) {
      const ch = String.fromCodePoint(c);
      if (isWinAnsi(ch)) safe.push(ch);
    }
    // A vacuity guard: a predicate that said "no" to everything would pass the
    // loop below without encoding a single character.
    expect(safe.length).toBeGreaterThan(200);

    const rejected: string[] = [];
    for (const ch of safe) {
      try {
        font.widthOfTextAtSize(ch, 10);
      } catch {
        rejected.push(ch);
      }
    }
    expect(rejected).toEqual([]);
  });

  test("and the ones it calls unsafe really are refused by that font", async () => {
    // The other direction, which is what stops the predicate from being widened
    // into uselessness: if these encoded fine, the substitution would be damaging
    // text for no reason.
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const ch of ["⌀", "✓", "防", "≤", "′", "α"]) {
      expect(isWinAnsi(ch)).toBe(false);
      expect(() => font.widthOfTextAtSize(ch, 10)).toThrow();
    }
  });

  test("typographic punctuation in CP1252's own block is NOT substituted", () => {
    // An em dash, a curly quote and a bullet live at 0x80–0x9F and plot fine. A
    // predicate written as "ASCII plus Latin-1" would replace all of them and
    // make every drawing with a proper dash report a substitution it did not make.
    for (const ch of ["—", "–", "'", "'", "“", "”", "•", "€", "™"]) {
      expect(isWinAnsi(ch)).toBe(true);
      expect(plotSafeText(`A${ch}B`).replaced).toEqual([]);
    }
  });
});

describe("substituting what cannot be carried", () => {
  test("the diameter sign becomes the one §8.7 already prints", () => {
    // ⌀ (U+2300) is the character a drafter types; Ø (U+00D8) is what Draft's own
    // diameter DIMENSION prepends. The sheet says the same thing either way, which
    // is what makes this a substitution rather than a guess.
    const got = plotSafeText("⌀ 12 THRU");
    expect(got.text).toBe("Ø 12 THRU");
    expect(got.replaced).toEqual([{ from: "⌀", to: "Ø" }]);
  });

  test("a character with no equivalent becomes a visible placeholder", () => {
    // Never silently dropped: a note that plots as nothing is worse than one that
    // plots as `?`, because the sheet looks right and is not.
    const got = plotSafeText("VERIFIED ✓");
    expect(got.text).toBe("VERIFIED ?");
    expect(got.replaced).toEqual([{ from: "✓", to: "?" }]);
  });

  test("a repeated character is reported ONCE", () => {
    // A CJK label is one problem to fix, not one per glyph — and a report that
    // repeats itself is a report a drafter stops reading.
    const got = plotSafeText("⌀10 ⌀12 ⌀16");
    expect(got.text).toBe("Ø10 Ø12 Ø16");
    expect(got.replaced).toHaveLength(1);
  });

  test("an ASTRAL character is one replacement, not two halves", () => {
    // ⚠ Iterating with `charCodeAt` would split a surrogate pair and hand the
    // report two mysteries — and the placeholder would double.
    const got = plotSafeText("PLAN 🏠 NORTH");
    expect(got.text).toBe("PLAN ? NORTH");
    expect(got.replaced).toEqual([{ from: "🏠", to: "?" }]);
  });

  test("text that needs nothing comes back identical, and reports nothing", () => {
    const got = plotSafeText("ROOM 204 — 45° ±0.5 café");
    expect(got.text).toBe("ROOM 204 — 45° ±0.5 café");
    expect(got.replaced).toEqual([]);
    expect(substitutionNote(got.replaced)).toBeNull();
  });

  test("the note names the CHARACTERS, and calls out the ones that lost meaning", () => {
    // "3 characters were replaced" sends a drafter hunting; `⌀ → Ø` lets them
    // decide whether the sheet is issuable as it stands.
    const note = substitutionNote(plotSafeText("⌀12 ✓").replaced)!;
    expect(note).toContain("⌀ → Ø");
    expect(note).toContain("✓ → ? (no equivalent)");
  });

  test("every substitute is itself plottable", () => {
    // The guard that stops the table from growing an entry that throws — which
    // would move the failure rather than fix it.
    for (const [from, to] of Object.entries(GLYPH_SUBSTITUTES)) {
      expect(isWinAnsi(from)).toBe(false);
      for (const ch of to) expect(isWinAnsi(ch)).toBe(true);
    }
  });
});

/**
 * ⚠⚠ **A NEWLINE IS STRUCTURAL, AND THIS FILE COULD NOT SEE IT.**
 *
 * `AMALGATIVE???office` printed on every sheet of a real drawing: a
 * three-line address block came out as one line with a `?` where each break had
 * been. `plotSafeText` runs BEFORE the layout — deliberately, because
 * `widthOfTextAtSize` encodes too — so a break replaced here is a break
 * `plotTextLines` never gets to split on.
 *
 * ⚠ **The sweep above starts at `0x20`.** It encodes all 224 printable
 * characters against the real font in both directions and has never once looked
 * at a control character, so the predicate's verdict on `\n` was unexamined
 * rather than wrong. **A guard's stated range is a claim about what it cannot
 * see, and this one's lower bound hid a defect on every sheet.**
 */
describe("⚠⚠ the newline is exempt, and ONLY the newline", () => {
  test("a line break survives verbatim, and is not reported as a substitution", () => {
    // The defect in one line: this plotted as `AMALGATIVE?555.010.0199?office…`.
    const got = plotSafeText("AMALGATIVE\n555.010.0199\noffice@example.com");
    expect(got.text).toBe("AMALGATIVE\n555.010.0199\noffice@example.com");
    expect(got.replaced).toEqual([]);
    expect(substitutionNote(got.replaced)).toBeNull();
  });

  test("⚠⚠ every OTHER character below 0x20 is still replaced, and still reported", () => {
    // ⚠ **The half that fails on a range exemption.** Exempting "control
    // characters" passes the test above and turns this one red — which is the
    // only difference between the fix and a hole, because a tab handed to the
    // font is the `WinAnsi cannot encode` throw this module exists to stop.
    for (let c = 0x00; c < 0x20; c++) {
      if (c === 0x0a) continue;
      const ch = String.fromCharCode(c);
      const got = plotSafeText(`A${ch}B`);
      expect(got.text, `0x${c.toString(16)} was let through`).toBe("A?B");
      expect(got.replaced).toEqual([{ from: ch, to: "?" }]);
    }
  });

  test("⚠⚠ and the PREDICATE still refuses it — the exemption is not a wider repertoire", async () => {
    // ⚠ Where the fix lives IS the fix. `isWinAnsi` answers callers other than
    // this one, and widening it to admit `\n` would hand the break straight to
    // the font. Checked against the library rather than against my reading of
    // CP1252, for the same reason as the sweep above.
    expect(isWinAnsi("\n")).toBe(false);
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    expect(() => font.widthOfTextAtSize("\n", 10)).toThrow();
  });
});
