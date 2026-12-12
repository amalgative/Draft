import { defaultTextStyles, type TextStyle } from "../engine/scene/textStyle";
import { fontStackFor, primaryFamily } from "../engine/export/fontFamily";

/**
 * ⛔⛔ **A FILE'S TEXT STYLES AS DRAFT'S — one mapping for both readers**
 * (0.6.7), beside `dimStyleImport.ts` and for its reason: `dxfImport` hands it
 * a STYLE table record's groups and `dwgImport` a §20.4.56 STYLE object's
 * fields, both spelled as the same record, so the doors cannot disagree.
 *
 * ## ⚠⚠ WHAT IS HELD, AND WHAT IS NOT
 *
 * | the file | Draft | |
 * |---|---|---|
 * | name (2) | `id`, `name` | the id IS the name, as a dimension style's |
 * | fixed height (40) | `height` | 0 is "ask", in both |
 * | width factor (41) | `widthFactor` | |
 * | oblique (50, degrees; DWG radians) | `obliqueAngle` (degrees) | |
 * | the TrueType family (xdata `ACAD` 1000) and its 1071 bold/italic bits | `font`, `bold`, `italic` | the family as a stack that degrades (`fontStackFor`); a family Draft ships a stack for, as that stack |
 * | a `.ttf` file with no family | `font` | the file's stem as the family |
 * | an `.shx` file | `font` | ⚠ SUBSTITUTED: Draft draws no shape fonts, so the nearest face — a sans for `txt`, `simplex`, `romans` and the like, a serif for `romanc`/`complex`/`italic`, a monospace for `monotxt` — counted per font in `substitutions` |
 * | vertical (70 bit 4), backwards (71 bit 2), upside down (71 bit 4), a big font (4) | — | LOST, per style, by the format's own word |
 *
 * ⚠ A record with the SHAPE flag (70 bit 1) is a linetype's shape file, not a
 * text style; it has no name and is skipped.
 */

/** One STYLE record, as either reader spells it. */
export interface AcadTextStyleRecord {
  name: string;
  /** Group 3: `txt`, `swissel.ttf`, `romans.shx`. */
  fontFile: string;
  /** Group 4. */
  bigFont: string;
  /** xdata `ACAD` 1000 — the TrueType family, when the style names one. */
  family: string;
  /** xdata `ACAD` 1071's bits: 0x2000000 bold, 0x1000000 italic. */
  familyFlags: number;
  height: number;
  widthFactor: number;
  obliqueDegrees: number;
  vertical: boolean;
  /** Group 71: 2 backwards, 4 upside down. */
  generation: number;
}

const BOLD = 0x2000000;
const ITALIC = 0x1000000;

const SANS = defaultTextStyles()[0]!.font;
const SERIF = "Times New Roman, Times, serif";
const MONO = "Courier New, Courier, monospace";

/**
 * ⚠ A family Draft already spells as a whole stack comes back as THAT stack —
 * so Draft's own `Standard`, written as `Helvetica Neue` (`dxf.ts` writes the
 * stack's first family), reads back exactly as shipped rather than as
 * `Helvetica Neue, sans-serif`, and a Draft file re-imported restyles nothing.
 */
const KNOWN_STACKS: ReadonlyMap<string, string> = new Map([SANS, SERIF, MONO].map((s) => [primaryFamily(s).toLowerCase(), s]));
const stackOf = (family: string): string => KNOWN_STACKS.get(family.toLowerCase()) ?? fontStackFor(family, SANS);

/**
 * The reference application's shape fonts, and the face Draft draws each in.
 * ⚠ An approximation in every case — a shape font is strokes, not outlines —
 * which is why every one is counted as a substitution.
 */
const SHX_FACE: ReadonlyMap<string, string> = new Map([
  ["monotxt", MONO],
  ["romanc", SERIF],
  ["romand", SERIF],
  ["romant", SERIF],
  ["complex", SERIF],
  ["italic", SERIF],
  ["italicc", SERIF],
  ["italict", SERIF],
  ["gothice", SERIF],
  ["gothicg", SERIF],
  ["gothici", SERIF],
  ["scriptc", SERIF],
  ["scripts", SERIF],
]);

/** A TrueType FILE's family, for a style that names the file and not the family. */
const TTF_FAMILY: ReadonlyMap<string, string> = new Map([
  ["arial", "Arial"],
  ["arialbd", "Arial"],
  ["times", "Times New Roman"],
  ["cour", "Courier New"],
  ["calibri", "Calibri"],
  ["verdana", "Verdana"],
  ["tahoma", "Tahoma"],
  ["swissel", "Swis721 LtEx BT"],
  ["swiss", "Swis721 BT"],
  ["isocpeur", "ISOCPEUR"],
  ["hatten", "Haettenschweiler"],
]);

export interface AcadTextStyleReading {
  style: TextStyle;
  /** The record's settings Draft could not hold, by the format's word. */
  lost: Set<string>;
  /** When the font is a shape font Draft drew in another face: the font's file name. */
  substituted: string | null;
}

/** One STYLE record as a Draft `TextStyle` — see the table above. */
export function textStyleFromAcad(rec: AcadTextStyleRecord): AcadTextStyleReading {
  const lost = new Set<string>();
  const file = rec.fontFile.trim();
  const stem = file.replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "").toLowerCase();
  const ext = /\.([^.]+)$/.exec(file)?.[1]?.toLowerCase() ?? "";
  let font = SANS;
  let substituted: string | null = null;
  if (rec.family.trim()) font = stackOf(rec.family.trim());
  else if (ext === "ttf" || ext === "otf" || ext === "ttc") font = stackOf(TTF_FAMILY.get(stem) ?? stem);
  else if (file) {
    // A shape font — `txt`, `simplex.shx` — or a bare name the file left unsaid.
    font = SHX_FACE.get(stem) ?? SANS;
    substituted = ext ? file : `${file}.shx`;
  }
  if (rec.vertical) lost.add("VERTICAL");
  if (rec.generation & 2) lost.add("BACKWARDS");
  if (rec.generation & 4) lost.add("UPSIDE-DOWN");
  if (rec.bigFont.trim()) lost.add("BIGFONT");
  return {
    style: {
      id: rec.name,
      name: rec.name,
      font,
      height: rec.height,
      widthFactor: rec.widthFactor > 0 ? rec.widthFactor : 1,
      obliqueAngle: rec.obliqueDegrees,
      bold: (rec.familyFlags & BOLD) !== 0,
      italic: (rec.familyFlags & ITALIC) !== 0,
      underline: false,
    },
    lost,
    substituted,
  };
}

/**
 * Every text style one file defines — the styles by lower-cased name, the
 * settings lost per word (how many styles), and per substituted font the face
 * it is drawn in and how many styles use it.
 */
export function collectTextStyles(records: readonly AcadTextStyleRecord[]): {
  styles: Map<string, TextStyle>;
  lost: Map<string, number>;
  substitutions: Map<string, { face: string; styles: number }>;
} {
  const styles = new Map<string, TextStyle>();
  const lost = new Map<string, number>();
  const substitutions = new Map<string, { face: string; styles: number }>();
  for (const rec of records) {
    if (!rec.name) continue;
    const r = textStyleFromAcad(rec);
    styles.set(rec.name.toLowerCase(), r.style);
    for (const k of r.lost) lost.set(k, (lost.get(k) ?? 0) + 1);
    if (r.substituted) {
      const key = r.substituted.toLowerCase();
      const was = substitutions.get(key);
      substitutions.set(key, { face: r.style.font, styles: (was?.styles ?? 0) + 1 });
    }
  }
  return { styles, lost, substitutions };
}

/** The xdata `ACAD` family and its flags, from pairs in order (DXF 1001/1000/1071, or EED items). */
export function acadFontXdata(items: readonly { code: number; value: string | number }[]): { family: string; flags: number } {
  let app = "";
  let family = "";
  let flags = 0;
  for (const { code, value } of items) {
    if (code === 1001) app = String(value).trim().toUpperCase();
    else if (app === "ACAD" || app === "") {
      if (code === 1000 && !family) family = String(value);
      else if (code === 1071) flags = Number(value);
    }
  }
  return { family, flags };
}
