import { t } from "../../i18n/t";
/**
 * Which characters a plotted sheet can actually carry, and what to do about the
 * ones it cannot (spec.md §13.1a).
 *
 * ⚠⚠ **PLOT REFUSED THE WHOLE SHEET OVER ONE CHARACTER.** The PDF path draws with
 * a STANDARD font, and a standard font is WinAnsi — so `⌀ 12 THRU` in a note made
 * `pdf-lib` throw `WinAnsi cannot encode "⌀" (0x2300)`, the plot returned "Plot
 * failed", and the drafter got no sheet and no idea which text was at fault. A
 * tick, a Greek letter, a CJK room label and a prime mark all did the same. **A
 * plot is what the whole application is for, and one pasted glyph stopped it.**
 *
 * The answer is §13.2's rule, which the DXF writer has followed all along:
 * degrade, and REPORT the degradation. Never refuse, and never silently drop —
 * a note that plots as nothing is worse than one that plots as `?`, because the
 * sheet looks fine and is wrong.
 *
 * ⚠ **Embedding a Unicode font is the real fix and is deliberately not this.**
 * It needs `@pdf-lib/fontkit`, a TTF in the repository and a licence audit for
 * it — and none of that is a reason to leave a plot failing today. When it is
 * done, this module is what it deletes.
 */

/**
 * The WinAnsi (CP1252) repertoire, as a predicate.
 *
 * ⚠ **Derived from the encoding rather than from `pdf-lib`'s error**, because
 * asking the library means catching a throw per character per plot. A test
 * encodes EVERY character this claims is safe through the real font, so the
 * claim is checked against the library rather than against my memory of it.
 */
export function isWinAnsi(ch: string): boolean {
  const c = ch.codePointAt(0) ?? 0;
  // ASCII printable, and the Latin-1 upper half.
  if (c >= 0x20 && c <= 0x7e) return true;
  if (c >= 0xa0 && c <= 0xff) return true;
  // CP1252's own 0x80–0x9F block, which is where the typographic punctuation
  // lives: an em dash and a curly quote ARE plottable and must not be replaced.
  return "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ".includes(ch);
}

/**
 * Characters a drafter means something specific by, mapped to the WinAnsi
 * character that means the same thing.
 *
 * ⚠ **Each entry preserves the DRAWING's meaning, which is why the list is short
 * and not a transliteration table.** `⌀` becomes `Ø` because that is the glyph
 * §8.7 already prepends to a diameter dimension — the same symbol in the font the
 * sheet is using. A prime and a double prime become the foot and inch marks they
 * stand for. `≤` becomes `<=`, which reads correctly to every drafter alive.
 * A tick has no equivalent and is deliberately absent: it falls through to the
 * placeholder rather than being guessed at.
 */
export const GLYPH_SUBSTITUTES: Readonly<Record<string, string>> = {
  "⌀": "Ø", // U+2300 DIAMETER SIGN → the prefix §8.7 uses
  "∅": "Ø", // U+2205 EMPTY SET, which drafters type for the same thing
  "′": "'", // U+2032 PRIME → feet
  "″": '"', // U+2033 DOUBLE PRIME → inches
  "≤": "<=",
  "≥": ">=",
  "≠": "!=",
  "→": "->",
  "⌂": "", // U+2302 HOUSE — decorative, and nothing stands for it
};

/** What could not be plotted as itself, for the report and for the sheet. */
export interface PlotSafeText {
  /** The text as it will appear on the paper. */
  text: string;
  /**
   * Distinct characters that were not plotted as themselves, each with what
   * replaced it — in encounter order, so a report reads the way the note does.
   */
  replaced: { from: string; to: string }[];
}

/** The placeholder for a character with no equivalent — visible, never silent. */
const PLACEHOLDER = "?";

/**
 * Make one string plottable with a standard font.
 *
 * ⚠ **Iterated by CODE POINT, not by `charCodeAt`.** An emoji or any other
 * astral character is a surrogate PAIR, and splitting one would hand the font two
 * halves of a character and the report two mysteries instead of one.
 */
export function plotSafeText(raw: string): PlotSafeText {
  const replaced: { from: string; to: string }[] = [];
  const seen = new Set<string>();
  let text = "";

  for (const ch of raw) {
    /**
     * ⚠⚠ **A NEWLINE IS STRUCTURAL, NOT A GLYPH — exempt because the LAYOUT
     * consumes it, not because a standard font can encode it.** It cannot, and
     * `isWinAnsi` is right to refuse it. But `plotTextLines` splits on `\n` to
     * make the lines of a wrapped paragraph, and this function runs FIRST — so
     * a break replaced here is a break the layout never sees.
     *
     * ⚠ **`AMALGATIVE???office` printed on every sheet of a real drawing**
     * because of this: a three-line address block became one line with a `?`
     * where each break had been. The breaks arrive from MTEXT's `\P`, which
     * `plainFromMText` converts on import — so the reader gained a capability
     * this function was never told about.
     *
     * ⚠⚠ **ONLY `\n`.** Every other character below 0x20 genuinely is
     * unencodable and `?` is the honest answer for it; a range exemption would
     * quietly hand a tab or a form feed to a font that cannot take one.
     */
    if (ch === "\n") {
      text += ch;
      continue;
    }
    if (isWinAnsi(ch)) {
      text += ch;
      continue;
    }
    const to = GLYPH_SUBSTITUTES[ch] ?? PLACEHOLDER;
    text += to;
    if (!seen.has(ch)) {
      seen.add(ch);
      replaced.push({ from: ch, to });
    }
  }

  return { text, replaced };
}

/**
 * One report line for a set of substitutions, or null when there is nothing to
 * say.
 *
 * ⚠ **A drafter needs the CHARACTER, not a count.** "3 characters were replaced"
 * sends them hunting; `⌀ → Ø` tells them what the sheet says and lets them decide
 * whether to accept it, and a placeholder is called out separately because it is
 * the one that loses meaning.
 */
export function substitutionNote(replaced: { from: string; to: string }[]): string | null {
  if (!replaced.length) return null;
  const parts = replaced.map(({ from, to }) =>
    to === PLACEHOLDER ? `${from} → ${PLACEHOLDER} (${t("plot.note.noEquivalent")})` : `${from} → ${to}`,
  );
  // ⚠ ONE key — see `fontSubstitutionNote`, same reason.
  return t("plot.note.glyphSubstitution", { parts: parts.join(", ") });
}
