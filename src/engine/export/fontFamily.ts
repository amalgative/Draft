/**
 * **The family a CSS font stack ASKS FOR — the first one, unquoted.**
 *
 * ⛔⛔ **A style's `font` is a CSS stack, and a drafter-facing sentence that
 * prints it whole names a declaration where a font name belongs.** Driven in the
 * built app on 2026-09-09, plotting a sheet: *`Font ""Helvetica Neue",
 * Helvetica, Arial, sans-serif" plotted as "Nimbus Sans"`* — the whole stack,
 * inside the key's own quotes, so the quotes doubled as well.
 *
 * ⚠⚠ **The rule was already in this repository and this note did not inherit
 * it.** `dxf.ts`'s STYLE table has taken the first family, stripped its quotes
 * and trimmed it since it was written, with the reason beside it: *"A CSS stack
 * has no filename, so the first family is used and the receiver substitutes."*
 * Two places needing one answer, and only one of them had it — so this is the
 * one answer and both read it. *A fix applied to an instance is not applied to
 * the pattern.*
 *
 * ⚠ The FIRST family rather than the resolved one, deliberately: the drafter
 * chose that name, and the fallbacks are Draft's own suggestions. Reporting a
 * fallback as "what you asked for" would blame them for our list.
 */
export function primaryFamily(stack: string): string {
  return stack.split(",")[0]!.replace(/["']/g, "").trim();
}

/**
 * ⚠⚠ **A LEAF ON PURPOSE: this module imports NOTHING.** Its two readers are
 * `dxf.ts` and `plotPdf.ts`, and putting the function in either would make one
 * exporter depend on the other. It first lived in `plotFont.ts`, which imports
 * `pdf-lib` for `StandardFonts` — so **the DXF writer briefly pulled in the PDF
 * library to split a string on a comma.** `openFormats.ts` states the same rule
 * for the same reason, one layer up.
 */

/**
 * The CSS generic families. A stack ending in one of these degrades sensibly on a
 * machine that has none of the named faces; a stack ending in a real family does
 * not.
 */
const GENERIC = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
]);

/**
 * **The stack to STORE when a drafter chooses `chosen`.** The inverse of
 * `primaryFamily`: that reads a stack down to the name a drafter asked for, this
 * builds the stack that name has to travel in.
 *
 * ⛔⛔ **A font name stored BARE is a drawing that opens wrong on somebody else's
 * machine.** `STYLE` took the typed value and wrote it straight into the style, so
 * a drafter naming a font their office has produced a drawing that renders as
 * whatever the next machine substitutes, with nothing said. fontconfig skips
 * missing families **in order**, so a trailing generic is what makes the
 * substitution a decision rather than an accident — and Draft's shipped `Standard`
 * has always been a stack for exactly that reason.
 *
 * ⚠⚠ **NEVER QUOTED, and this is not cosmetic.** A quoted name never matches
 * fontconfig: `"Liberation Sans",Helvetica` resolves to Nimbus Sans where the same
 * pattern unquoted resolves to Liberation Sans. **An office naming `"Frutiger",
 * Arial` would plot in Arial with the font installed and nothing said.** Measured,
 * and the reason `font_for` strips quotes on the way in.
 *
 * ⚠ The generic is inherited from `base` rather than fixed at `sans-serif`, so
 * picking a new face for a MONOSPACE style does not quietly make it proportional.
 *
 * ⚠ A value the drafter typed WITH commas is taken as a stack they meant: their
 * order is kept and only the quoting is normalised. Appending to it would grow a
 * longer stack on every edit.
 */
export function fontStackFor(chosen: string, base: string): string {
  const clean = (s: string) => s.replace(/["']/g, "").trim();
  const parts = chosen.split(",").map(clean).filter(Boolean);
  if (!parts.length) return base;
  if (parts.length > 1) return parts.join(", ");

  const only = parts[0]!;
  // A drafter naming a generic means exactly that generic, and appending another
  // would be Draft second-guessing them.
  if (GENERIC.has(only.toLowerCase())) return only;

  const baseParts = base.split(",").map(clean).filter(Boolean);
  const tail = baseParts[baseParts.length - 1];
  const generic = tail && GENERIC.has(tail.toLowerCase()) ? tail : "sans-serif";
  // ⚠ Not appended if the chosen face IS the generic's spelling already — that
  // would store `monospace, monospace`.
  return only.toLowerCase() === generic.toLowerCase() ? only : `${only}, ${generic}`;
}
