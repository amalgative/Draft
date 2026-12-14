import { describe, expect, it } from "vitest";
import { StandardFontEmbedder, StandardFonts } from "pdf-lib";
import { standardCharWidthEm } from "./standardFontMetrics";
import { standardFaceFor } from "./plotFont";
import { isWinAnsi } from "./plotGlyphs";

const ALL_WINANSI: string[] = [];
for (let c = 0x20; c <= 0x7e; c++) ALL_WINANSI.push(String.fromCharCode(c));
for (let c = 0xa0; c <= 0xff; c++) ALL_WINANSI.push(String.fromCharCode(c));
for (const ch of "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ") ALL_WINANSI.push(ch);

const ALL_STANDARD_FACES: readonly StandardFonts[] = [
  StandardFonts.Helvetica,
  StandardFonts.HelveticaOblique,
  StandardFonts.HelveticaBold,
  StandardFonts.HelveticaBoldOblique,
  StandardFonts.TimesRoman,
  StandardFonts.TimesRomanItalic,
  StandardFonts.TimesRomanBold,
  StandardFonts.TimesRomanBoldItalic,
  StandardFonts.Courier,
  StandardFonts.CourierOblique,
  StandardFonts.CourierBold,
  StandardFonts.CourierBoldOblique,
];

describe("standardFontMetrics matches pdf-lib StandardFontEmbedder exactly", () => {
  it("plotFont maps every family/weight/slant combination to exact pdf-lib StandardFonts enum values", () => {
    const chosen = new Set<StandardFonts>();
    for (const family of ["Helvetica", "Times New Roman", "Courier"]) {
      for (const bold of [false, true]) {
        for (const italic of [false, true]) {
          chosen.add(standardFaceFor({ family, bold, italic }).face);
        }
      }
    }
    expect([...chosen].sort()).toEqual([...ALL_STANDARD_FACES].sort());
  });

  it.each(ALL_STANDARD_FACES)("matches all 218 WinAnsi glyph widths for %s", (face) => {
    const embedder = StandardFontEmbedder.for(face as never);
    for (const ch of ALL_WINANSI) {
      expect(isWinAnsi(ch)).toBe(true);
      expect(standardCharWidthEm(face, ch)).toBe(embedder.widthOfTextAtSize(ch, 1000) / 1000);
    }
  });

  it("returns undefined for non-WinAnsi and empty strings", () => {
    for (const bad of ["", "⌀", "中", "😀"]) {
      expect(standardCharWidthEm(StandardFonts.Helvetica, bad)).toBeUndefined();
    }
  });
});
