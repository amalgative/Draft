import type { StandardFonts } from "pdf-lib";
import { t } from "../../i18n/t";

/**
 * Choosing the PDF face a text style plots in (spec.md §8.2, §13.1a).
 *
 * ⚠⚠ **The PDF embedded `Helvetica` once and drew every string with it.** So a
 * bold title-block heading was bold on screen, bold in the PREVIEW, and regular
 * in the file that got issued — and because a bold face is wider, every centred
 * heading also moved. The preview agreeing with the screen while disagreeing
 * with the PDF is the one thing `plotPdf.ts`'s own header says a preview must
 * never do.
 *
 * ⚠ **This maps onto the STANDARD 14 rather than embedding the drafter's font.**
 * Embedding a real face needs the font's binary, which a browser and a Tauri
 * webview will not hand out — so the honest ceiling is the fourteen faces every
 * PDF reader already has, and the honest behaviour is to SAY when a sheet used
 * one in place of what was asked for. A silent substitution is how a drafter
 * discovers their title block changed after it was issued.
 *
 * ⚠ **Weight and slant are what actually matter**, and they are what this gets
 * right. A drafter noticing "that is not quite our sans" is a different order of
 * problem from a heading that stopped being bold.
 */

export interface FontRequest {
  /** The style's CSS family stack, e.g. `"Helvetica Neue", Helvetica, sans-serif`. */
  family: string;
  bold: boolean;
  italic: boolean;
}

export interface FontChoice {
  face: StandardFonts;
  /**
   * Whether the family itself was one the standard set actually has.
   *
   * ⚠ **Weight and slant are never approximated**, so this is only ever about
   * the family: a bold request always gets a bold face. False means the sheet
   * plotted in a look-alike and the caller should say so.
   */
  exact: boolean;
  /** The face's family name, for a report a drafter can read. */
  familyName: "Helvetica" | "Times" | "Courier";
}

const FACES = {
  Helvetica: [
    ["Helvetica" as StandardFonts, "Helvetica-Oblique" as StandardFonts],
    ["Helvetica-Bold" as StandardFonts, "Helvetica-BoldOblique" as StandardFonts],
  ],
  Times: [
    ["Times-Roman" as StandardFonts, "Times-Italic" as StandardFonts],
    ["Times-Bold" as StandardFonts, "Times-BoldItalic" as StandardFonts],
  ],
  Courier: [
    ["Courier" as StandardFonts, "Courier-Oblique" as StandardFonts],
    ["Courier-Bold" as StandardFonts, "Courier-BoldOblique" as StandardFonts],
  ],
} as const;

/**
 * Which of the three standard families a CSS stack is asking for.
 *
 * ⚠ **`sans-serif` is stripped BEFORE looking for `serif`**, or every default
 * sans stack in the application would plot in Times — the substring is right
 * there in the generic name. This is the whole reason the check is a function
 * with a test rather than three `includes` at the call site.
 */
function familyOf(stack: string): { name: FontChoice["familyName"]; exact: boolean } {
  const s = stack.toLowerCase().replace(/sans-serif/g, "sans");
  if (/courier|mono/.test(s)) return { name: "Courier", exact: /courier/.test(s) };
  if (/times|serif|georgia|garamond|book antiqua/.test(s)) {
    return { name: "Times", exact: /times/.test(s) };
  }
  // Everything else plots as the standard sans, which is what CAD annotation is.
  return { name: "Helvetica", exact: /helvetica|arial/.test(s) };
}

export function standardFaceFor(req: FontRequest): FontChoice {
  const { name, exact } = familyOf(req.family);
  return {
    face: FACES[name][req.bold ? 1 : 0][req.italic ? 1 : 0],
    exact,
    familyName: name,
  };
}

/** Every distinct face a set of requests needs, so a caller can embed them up front. */
export function facesNeeded(requests: readonly FontRequest[]): StandardFonts[] {
  const out = new Set<StandardFonts>();
  // ⚠ Always the plain sans as well: it is the fallback for any text whose style
  // has gone missing, and a sink with nothing to draw with would throw mid-sheet.
  out.add("Helvetica" as StandardFonts);
  for (const r of requests) out.add(standardFaceFor(r).face);
  return [...out];
}

/**
 * What to tell a drafter when a sheet plotted in a look-alike.
 *
 * ⚠ Named families only, once each, and NOT a line per string — a sheet with
 * four hundred notes on it would otherwise report four hundred times.
 */
export function fontSubstitutionNote(asked: readonly string[]): string | null {
  const families = [...new Set(asked)];
  if (!families.length) return null;
  // ⚠ ONE key, not two sentences joined here. The join is word order, and a
  // language that puts the caveat first cannot express that from the outside.
  return t("plot.note.fontSubstitution", { families: families.join(", ") });
}
