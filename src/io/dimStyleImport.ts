import { DWG_DIMSTYLE_FIELDS } from "./convert/dwg";
import { DWG_STANDARD_DIMSTYLE, dimNumberFormatFor } from "./dwgExportDimensions";
export { ACAD_DIMSTYLE_DEGREE_GROUPS, acadDimGroupValue, acadDimGroupWritten } from "./dimGroupUnits";
import { DEFAULT_TEXT_STYLE_ID } from "../engine/scene/textStyle";
import { aciToHex } from "../engine/color/aciPalette";
import type { DimType } from "../engine/scene/dimension";
import type { ArrowKind, DimOverrides, DimStyle, DimSubStyles } from "../engine/scene/dimStyle";
import { metricUnitForFactor, type BaseUnit, type FootInchForm, type MetricUnit } from "../engine/units/units";

/**
 * ⛔⛔ **A FILE'S DIMENSION STYLES AS DRAFT'S — one mapping for both readers**
 * (0.6.7), as `dimensionFromDefinition` is one mapping for the dimensions that
 * use them. `dxfImport` hands it a DIMSTYLE table record's groups and
 * `dwgImport` a §20.4.68 DIMSTYLE object's fields, both spelled as the
 * format's own system-variable NAMES, so the two doors cannot disagree about
 * what a variable means.
 *
 * ## ⚠⚠ WHAT IS HELD, AND WHAT IS NOT
 *
 * `dwgDimStyleValues` (the DWG writer) is the inverse, and its table is this
 * one read the other way. Every variable is in exactly one of three places:
 *
 * - **mapped** onto a `DimStyle` field — exactly, or to the nearest form with
 *   the variable named in `lost`;
 * - **lost** — Draft's styles have no field for it (tolerances, alternate
 *   units, a number format, which Draft keeps per DRAWING …), named in `lost`
 *   when the style sets it to anything but the format's default, and only
 *   where it can change what is drawn (`ALT_UNITS` matter only with `DIMALT`);
 * - **inert** — a variable with no effect on the picture (`DIMUPT`, the
 *   reserved `UNKNOWN70`) or one consumed by another's mapping (`DIMSCALE`).
 *
 * ⚠ `lost` holds the format's own variable NAMES, untranslated — the file's
 * vocabulary, as an unmapped DWG type is reported by its code.
 */

/** A variable's value: a number, a NAME (a string variable, or a referenced record's name), or a colour. */
export type AcadDimVar = number | string | null;
/** Every variable of one style, by its system-variable name. */
export type AcadDimVars = Record<string, AcadDimVar>;

/** The variables whose value is a colour — a Draft colour string, or null for ByLayer and ByBlock. */
const COLOUR_VARS = new Set(["DIMCLRD", "DIMCLRE", "DIMCLRT", "DIMTFILLCLR"]);

/**
 * The variables that are NAMES: strings, and the records a style points at
 * (`DIMTXSTY` the text STYLE, `DIMBLK`… arrowhead BLOCKs, `DIMLTYPE`…
 * linetypes). `""` is the format's "none" — the default arrow, ByBlock.
 */
const NAME_VARS = [
  "DIMPOST",
  "DIMAPOST",
  "DIMMZS",
  "DIMALTMZS",
  "DIMTXSTY",
  "DIMBLK",
  "DIMBLK1",
  "DIMBLK2",
  "DIMLDRBLK",
  "DIMLTYPE",
  "DIMLTEX1",
  "DIMLTEX2",
] as const;

/**
 * **What a variable the file does not state IS** — the reference
 * application's `Standard`, whose every value `DWG_STANDARD_DIMSTYLE` measured
 * on three real records, and which a DXF DIMSTYLE record leaves out by
 * omitting the group (`dwgDimStyle.test.ts` holds the twins to exactly that).
 */
export const ACAD_DIMSTYLE_DEFAULTS: Readonly<AcadDimVars> = Object.freeze({
  ...Object.fromEntries(
    Object.entries(DWG_STANDARD_DIMSTYLE).map(([k, v]) => [k, COLOUR_VARS.has(k) ? null : (v as number)]),
  ),
  ...Object.fromEntries(NAME_VARS.map((k) => [k, ""])),
  DIMTXSTY: "Standard",
});

/**
 * **DXF group code → variable name**, for a DIMSTYLE table record and for a
 * dimension's `DSTYLE` override xdata, which spells each variable by the same
 * code. §20.4.68's list gives the numeric ones; the names and references are
 * the DXF reference's: `3` `DIMPOST`, `4` `DIMAPOST`, `340`–`347` the text
 * style, the four arrowheads and the three linetypes.
 */
export const ACAD_DIMSTYLE_GROUPS: ReadonlyMap<number, string> = new Map<number, string>([
  ...DWG_DIMSTYLE_FIELDS.filter(([, , group]) => group !== 0).map(([name, , group]): [number, string] => [group, name]),
  [3, "DIMPOST"],
  [4, "DIMAPOST"],
  [340, "DIMTXSTY"],
  [341, "DIMLDRBLK"],
  [342, "DIMBLK"],
  [343, "DIMBLK1"],
  [344, "DIMBLK2"],
  [345, "DIMLTYPE"],
  [346, "DIMLTEX1"],
  [347, "DIMLTEX2"],
]);

/** Whether a variable's value is a colour, a name, or a number — how a reader must spell it. */
export function acadDimVarKind(name: string): "colour" | "name" | "number" {
  return COLOUR_VARS.has(name) ? "colour" : (NAME_VARS as readonly string[]).includes(name) ? "name" : "number";
}

/**
 * The reference application's own arrowhead BLOCK names (`DIMBLK`), and the
 * Draft arrow each is. `""` is no block at all: the closed filled default.
 * ⚠ `_OBLIQUE` is the thin slash and Draft has one slash, the architectural
 * tick: the nearest form, and named as lost.
 */
const ARROWS: ReadonlyMap<string, { arrow: ArrowKind; exact: boolean }> = new Map([
  ["", { arrow: "closed-filled", exact: true }],
  ["_CLOSEDFILLED", { arrow: "closed-filled", exact: true }],
  ["_OPEN", { arrow: "open", exact: true }],
  ["_ARCHTICK", { arrow: "tick", exact: true }],
  ["_OBLIQUE", { arrow: "tick", exact: false }],
  ["_DOT", { arrow: "dot", exact: true }],
  ["_DOTSMALL", { arrow: "dot", exact: false }],
  ["_NONE", { arrow: "none", exact: true }],
]);

/**
 * ⛔ **"Follows the drawing's precision"** — a Draft style's `decimalPlaces:
 * null` — as Draft's DXF writer marks it on the DIMSTYLE record (0.6.7):
 * `1001 AMALGATIVE_DRAFT`, `1000 DIMDEC_FOLLOWS_DRAWING`.
 *
 * ⚠⚠ **The format has no such value.** Every reference-application style
 * states its own `DIMDEC`; a Draft style may instead follow the drawing's
 * units, and written as the number it resolves to today (4 at Draft's
 * defaults) it came back from Draft's own reader FIXED at that number — a
 * drawing round-tripped through DXF then ignored its precision setting. The
 * record still states that number for every other reader; this xdata, under
 * an application Draft registers in the APPID table, is how Draft's reader
 * knows it was a following. A file written by anything else never carries it.
 */
export const DRAFT_XDATA_APP = "AMALGATIVE_DRAFT";
export const DIMDEC_FOLLOWS_DRAWING = "DIMDEC_FOLLOWS_DRAWING";

/** A `DIMLWD`/`DIMLWE` value as Draft's lineweight: hundredths of a millimetre, or ByLayer/ByBlock/Default. */
const lineweightOf = (v: number): number | null => (v >= 0 ? v / 100 : null);

/**
 * Variables Draft's style has no field for, each with the condition under
 * which it changes the picture. A variable is LOST when it differs from what
 * Draft draws — the format's default, unless a third value says what Draft
 * does instead — AND its condition holds.
 */
const UNHELD: readonly (readonly [name: string, matters: (v: AcadDimVars) => boolean, draft?: AcadDimVar])[] = (() => {
  const always = () => true;
  const tolerance = (v: AcadDimVars) => v.DIMTOL === 1 || v.DIMLIM === 1;
  const alternate = (v: AcadDimVars) => v.DIMALT === 1;
  return [
    // ⚠ Tolerances and limits — Draft prints the one number.
    ["DIMTOL", always],
    ["DIMLIM", always],
    ...(["DIMTP", "DIMTM", "DIMTFAC", "DIMTOLJ", "DIMTDEC", "DIMTZIN"] as const).map((n) => [n, tolerance] as const),
    // ⚠ Alternate units.
    ["DIMALT", always],
    ...(["DIMALTF", "DIMALTD", "DIMALTU", "DIMALTTD", "DIMALTZ", "DIMALTTZ", "DIMALTRND", "DIMAPOST", "DIMALTMZF", "DIMALTMZS"] as const).map(
      (n) => [n, alternate] as const,
    ),
    // ⚠ The number's format. Draft formats a dimension in the DRAWING's units and
    // a style can override only its decimal places (`decimalPlaces`) and, in a
    // feet-and-inches drawing, whether it prints inches only (`footInchForm`, fix/098).
    // ⚠ `DIMLUNIT`, `DIMFRAC`, `DIMZIN` and `DIMAUNIT` are not here: each is held
    // when it is what Draft prints for the DRAWING's units and the style's
    // choice — see `dimStyleFromAcad`.
    ["DIMAZIN", always],
    // ⚠ `DIMADEC` is not here: it is held when it is the DRAWING's angle precision — see `dimStyleFromAcad`.
    ["DIMDSEP", always],
    ["DIMMZF", always],
    ["DIMMZS", always],
    // ⚠ The number itself: Draft prints what it measures.
    // ⚠ `DIMLFAC` is not here: in a metric drawing it is a style's own unit (fix/105) — see `dimStyleFromAcad`.
    ["DIMRND", always],
    // ⚠ Lines Draft always draws, and how.
    ["DIMSE1", always],
    ["DIMSE2", always],
    ["DIMSD1", always],
    ["DIMSD2", always],
    ["DIMDLE", always],
    ["DIMFXLON", always],
    ["DIMFXL", (v) => v.DIMFXLON === 1],
    ["DIMLTYPE", always],
    ["DIMLTEX1", always],
    ["DIMLTEX2", always],
    // ⚠ Draft ALWAYS draws the line between the extension lines: 0 is the loss.
    ["DIMTOFL", always, 1],
    // ⚠ Text Draft places by its own rules.
    ["DIMTIX", always],
    ["DIMSOXD", always],
    ["DIMTMOVE", always],
    ["DIMTVP", (v) => v.DIMTAD === 0],
    ["DIMTFILL", always],
    ["DIMTFILLCLR", (v) => v.DIMTFILL === 2],
    ["DIMTXTDIRECTION", always],
    // ⚠ Kinds Draft draws its own way.
    ["DIMARCSYM", always],
    /**
     * ⚠ Draft draws every jog at 45° (`joggedDimensionGeometry`), so 45° is
     * what is held — said as Draft's value, not the format default's, though
     * the two agree. Compared within the precision a DXF writes a real to
     * (`sameReal`): Draft's own `0.785398163` is π/4, and was reported lost.
     */
    ["DIMJOGANG", always, Math.PI / 4],
  ];
})();

/** Where a style's numbers and names are read from; see {@link dimStyleFromAcad}. */
export interface AcadDimStyleReading {
  style: DimStyle;
  /** The variables Draft could not hold, by the format's own name. */
  lost: Set<string>;
}

/**
 * **One style's variables as a Draft `DimStyle`**, and what could not be held.
 *
 * | variable | Draft | |
 * |---|---|---|
 * | `DIMSCALE` | multiplies every size below | exact; `0` (scale to the layout) is lost and read as 1 |
 * | `DIMASZ` (or `DIMTSZ` when ticks) | `arrowSize` | |
 * | `DIMEXO`, `DIMEXE` | `extensionOffset`, `extensionOvershoot` | |
 * | `DIMDLI` | `baselineSpacing` | |
 * | `DIMCEN` | `centerMarkSize` | a negative one (centre LINES) is lost, its size kept |
 * | `DIMTXT`, `DIMGAP` | `textHeight`, `textGap` | a negative gap (boxed text) is lost |
 * | `DIMTXSTY` | `textStyleId` | the text style's NAME, which is its imported id (`textStyleImport.ts`, 0.6.7) |
 * | `DIMTAD` | `textPlacement` | 0 centred, 1 above; 2–4 lost, read as above |
 * | `DIMJUST` | `textHorizontal` | 0, 1, 2; 3 and 4 (over an extension line) lost |
 * | `DIMTIH` | `linearTextHorizontal`, `angularTextHorizontal` | `DIMTOH` lost where it differs |
 * | `DIMCLRD`, `DIMCLRT` | `lineColor`, `textColor` | ByLayer and ByBlock are null; `DIMCLRE` lost where it differs |
 * | `DIMLWD` | `lineweight` | `DIMLWE` lost where it differs |
 * | `DIMBLK`, `DIMSAH`, `DIMBLK1`/`2`, `DIMTSZ` | `arrow` | see `ARROWS`; two different ends are lost |
 * | `DIMDEC` | `decimalPlaces` | |
 * | `DIMPOST` | `prefix`, `suffix` | `prefix<>suffix`, or a bare suffix; an inches-only style's leading `"` is its inch mark |
 * | `DIMLUNIT` 5 under `$LUNITS` 3 or 4, or 2 under 3 | `footInchForm: "inches"` | fix/098; any other, feet and inches |
 * | `DIMZIN` 1/3 (and 2/0) for a feet-and-inches style | `showZeroFeet` true/false | fix/105; zero-inch suppression (0, 2) lost |
 * | `DIMLFAC` in a metric drawing (`$INSUNITS` 4, 5, 6) | `metricUnit` | fix/105: the factor to mm, cm or m; any other factor lost |
 * | `DIMATFIT` | `fit` | 0 both, 1 arrows, 2 text; 3 (best fit) lost, read as both |
 * | the rest | — | `UNHELD`, each with when it matters |
 */
/**
 * What the DRAWING says that a style's reading needs (0.6.7): its angle
 * precision, `$AUPREC`, which Draft's angular dimensions follow. Absent, the
 * format's default, 0.
 */
export interface AcadDrawingVars {
  AUPREC?: number;
  /** `$LUNITS` and `$AUNITS` — the number format a style is held against (`dimNumberFormatFor`). Absent, 2 and 0. */
  LUNITS?: number;
  AUNITS?: number;
  /**
   * `$INSUNITS` as a base unit (fix/105): in a METRIC drawing a style's
   * `DIMLFAC` of 0.1, 10, 0.001 … is its own unit. Absent, no unit — and every
   * factor but 1 is lost, as before.
   */
  INSUNITS?: BaseUnit;
}

/** Two reals equal within what a DXF writes of them — 9 decimal places in Draft's writer, more in the reference application's. */
const sameReal = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));

export function dimStyleFromAcad(
  id: string,
  name: string,
  vars: AcadDimVars,
  drawing: AcadDrawingVars = {},
): AcadDimStyleReading {
  const v = { ...ACAD_DIMSTYLE_DEFAULTS, ...vars };
  const lost = new Set<string>();
  const num = (k: string): number => {
    const x = v[k];
    return typeof x === "number" && Number.isFinite(x) ? x : (ACAD_DIMSTYLE_DEFAULTS[k] as number);
  };
  const text = (k: string): string => (typeof v[k] === "string" ? (v[k] as string) : "");
  const colour = (k: string): string | null => (typeof v[k] === "string" && v[k] !== "" ? (v[k] as string) : null);

  let scale = num("DIMSCALE");
  if (!(scale > 0)) {
    lost.add("DIMSCALE");
    scale = 1;
  }
  const size = (k: string) => Math.abs(num(k)) * scale;

  // Arrowheads: a tick size replaces the arrows altogether.
  let arrow: ArrowKind;
  let arrowSize = size("DIMASZ");
  if (num("DIMTSZ") > 0) {
    arrow = "tick";
    arrowSize = size("DIMTSZ");
  } else {
    const separate = num("DIMSAH") === 1;
    const first = separate ? text("DIMBLK1") : text("DIMBLK");
    const second = separate ? text("DIMBLK2") : text("DIMBLK");
    if (separate && first.toUpperCase() !== second.toUpperCase()) lost.add("DIMSAH");
    const known = ARROWS.get(first.toUpperCase());
    if (!known || !known.exact) lost.add(separate ? "DIMBLK1" : "DIMBLK");
    arrow = known?.arrow ?? "closed-filled";
  }
  /**
   * ⛔ A LEADER's arrowhead is `DIMLDRBLK`, which Draft holds as the style's
   * LEADER sub-style (0.6.7) — so a style with ticks on its dimensions and dots
   * on its leaders draws both. Lost only when the block is one Draft lacks.
   */
  const leaderArrow = ARROWS.get(text("DIMLDRBLK").toUpperCase());
  if (!leaderArrow || !leaderArrow.exact) lost.add("DIMLDRBLK");
  const leaderSub: DimSubStyles | undefined =
    leaderArrow && leaderArrow.arrow !== arrow ? { leader: { arrow: leaderArrow.arrow } } : undefined;

  if (num("DIMCEN") < 0) lost.add("DIMCEN");
  if (num("DIMGAP") < 0) lost.add("DIMGAP");
  const tad = num("DIMTAD");
  if (tad !== 0 && tad !== 1) lost.add("DIMTAD");
  const just = num("DIMJUST");
  if (just !== 0 && just !== 1 && just !== 2) lost.add("DIMJUST");
  if (num("DIMTOH") !== num("DIMTIH")) lost.add("DIMTOH");
  if (colour("DIMCLRE") !== colour("DIMCLRD")) lost.add("DIMCLRE");
  if (num("DIMLWE") !== num("DIMLWD")) lost.add("DIMLWE");
  const fit = num("DIMATFIT");
  if (fit !== 0 && fit !== 1 && fit !== 2) lost.add("DIMATFIT");
  /**
   * ⛔ The text style by NAME — the id both readers give an imported text style
   * since 0.6.7, when this stopped being a loss. A name no style carries draws
   * in the default style, which `drawing.textStyle` falls back to.
   */
  const styleName = text("DIMTXSTY");

  for (const [k, matters, draft] of UNHELD) {
    const value = v[k];
    const def = draft ?? ACAD_DIMSTYLE_DEFAULTS[k];
    const differs =
      typeof value === "string" && typeof def === "string"
        ? value.toUpperCase() !== def.toUpperCase() && !(k.startsWith("DIMLT") && /^BY(BLOCK|LAYER)$/i.test(value))
        : typeof value === "number" && typeof def === "number"
          ? !sameReal(value, def)
          : value !== def;
    if (differs && matters(v)) lost.add(k);
  }
  /**
   * ⛔ `DIMADEC` against the DRAWING (0.6.7). Draft has no per-style angle
   * precision: its angular dimensions follow the drawing's (`$AUPREC`), so a
   * style whose `DIMADEC` IS the drawing's — what Draft's own writers write,
   * from the same units — loses nothing, and one that differs (the reference
   * application's twins: `DIMADEC 2` under `$AUPREC 4`) really is lost. ⚠ It
   * was compared with the format's default 0, so every Draft-written file
   * reported it lost on the way back in. `-1` is "as `DIMDEC`".
   */
  const angular = num("DIMADEC") < 0 ? num("DIMDEC") : num("DIMADEC");
  if (angular !== (drawing.AUPREC ?? 0)) lost.add("DIMADEC");
  /**
   * ⛔ The NUMBER FORMAT against the drawing too (0.6.7), `DIMADEC`'s reason:
   * Draft prints a dimension in the drawing's units, so a style whose
   * `DIMLUNIT`, `DIMZIN`, `DIMFRAC` and `DIMAUNIT` are what Draft prints for
   * them (`dimNumberFormatFor`) loses nothing. ⚠ They were compared with the
   * format's defaults, so a Draft-written file in architectural units
   * reported `DIMLUNIT`, `DIMZIN` and `DIMFRAC` lost on every style. A
   * fraction format matters only where the units have fractions, as before.
   */
  /**
   * ⛔ **INCHES ONLY, in a feet-and-inches drawing** (fix/098). A style whose
   * lengths are FRACTIONAL (`DIMLUNIT` 5) under an architectural or
   * engineering `$LUNITS` prints inches without feet — the corpus's own
   * "Dim Inches" styles are `DIMLUNIT` 5 with `DIMPOST` `"` under `$LUNITS` 4 —
   * and is Draft's `footInchForm: "inches"`. Until fix/098 every one of them
   * was read as feet and inches and reported `DIMLUNIT` lost. So is DECIMAL
   * (2) under engineering, which is what Draft writes for engineering inches.
   *
   * ⚠ NOT decimal under ARCHITECTURAL: that is the template's untouched
   * `Standard` in every architectural drawing of the corpus, and reading it as
   * inches only would change what those import as; it stays feet and inches,
   * `DIMLUNIT` lost, as before. The fraction-or-decimal half is the drawing's
   * either way — fractional inches under engineering keep `DIMLUNIT` lost.
   */
  const lunits = drawing.LUNITS ?? 2;
  const dimlunit = num("DIMLUNIT");
  const footInchForm: FootInchForm =
    ((lunits === 3 || lunits === 4) && dimlunit === 5) || (lunits === 3 && dimlunit === 2)
      ? "inches"
      : "feet-and-inches";
  /**
   * ⛔ **ZERO FEET, per style** (fix/105). `DIMZIN`'s low two bits say what a
   * feet-and-inches number suppresses: 0 both zero feet and zero inches, 1
   * neither, 2 zero inches, 3 zero feet. Draft holds the FEET half
   * (`showZeroFeet`) and always shows zero inches — the corpus's feet-and-inches
   * styles are all 3 — so 0 and 2 keep `DIMZIN` lost, their feet half held.
   * Until fix/105 every 3 was read as 1 and reported `DIMZIN` lost.
   *
   * ⚠ Only a style that IS feet and inches (`DIMLUNIT` 3 or 4): a decimal
   * style's `DIMZIN` bits mean decimal zeros, and every corpus drawing's
   * untouched `Standard` is decimal with `DIMZIN` 0 — read as "zero feet off"
   * it would change how those import. It keeps the default and its loss.
   */
  const feetAndInchesStyle =
    (lunits === 3 || lunits === 4) && footInchForm === "feet-and-inches" && (dimlunit === 3 || dimlunit === 4);
  const showZeroFeet = !feetAndInchesStyle || (num("DIMZIN") & 3) === 1 || (num("DIMZIN") & 3) === 2;
  const printed = dimNumberFormatFor(lunits, drawing.AUNITS ?? 0, footInchForm, showZeroFeet);
  if (num("DIMLUNIT") !== printed.DIMLUNIT) lost.add("DIMLUNIT");
  /**
   * ⚠ Inches only has no feet, so `DIMZIN`'s feet-and-inches values (1, 2 and
   * 3) change nothing it prints — the corpus's inch styles say 3 — and only
   * its decimal-zero bits (4 and 8) are compared.
   */
  const zin = footInchForm === "inches" ? num("DIMZIN") & 12 : num("DIMZIN");
  if (zin !== printed.DIMZIN) lost.add("DIMZIN");
  if (num("DIMAUNIT") !== printed.DIMAUNIT) lost.add("DIMAUNIT");
  const fractional = num("DIMLUNIT") === 4 || num("DIMLUNIT") === 5;
  if (fractional && num("DIMFRAC") !== printed.DIMFRAC) lost.add("DIMFRAC");

  /**
   * ⛔ **A METRIC style's own unit** (fix/105). Its `DIMLFAC` is the factor from
   * the drawing's unit to the unit it prints in: 0.1 in a millimetre drawing is
   * centimetres, 0.001 metres. One of the three is held as `metricUnit` (1 is
   * the drawing's own, `null`); any other factor — and every factor but 1 in a
   * drawing that is not metric, or whose lengths are feet and inches — is lost,
   * as it always was.
   */
  const lfac = num("DIMLFAC");
  const metric = (lunits === 3 || lunits === 4) || !drawing.INSUNITS ? undefined : metricUnitForFactor(drawing.INSUNITS, lfac);
  const metricUnit: MetricUnit | null = metric ?? null;
  if (metric === undefined && !sameReal(lfac, 1)) lost.add("DIMLFAC");

  const post = text("DIMPOST");
  const at = post.indexOf("<>");
  /**
   * ⛔ The inch mark of an inches-only style is Draft's to print
   * (`formatInches`), so a leading `"` in the suffix is that mark, not a
   * suffix — where Draft's writers put it (`dwgDimStyleValues`). A style that
   * printed its inches with NO mark draws with one in Draft, and says so as
   * `DIMPOST`.
   */
  let suffix = at >= 0 ? post.slice(at + 2) : post;
  if (footInchForm === "inches") {
    if (suffix.startsWith('"')) suffix = suffix.slice(1);
    else lost.add("DIMPOST");
  }
  const style: DimStyle = {
    id,
    name,
    extensionOvershoot: size("DIMEXE"),
    extensionOffset: size("DIMEXO"),
    lineColor: colour("DIMCLRD"),
    lineweight: lineweightOf(num("DIMLWD")),
    arrow,
    arrowSize,
    centerMarkSize: size("DIMCEN"),
    textStyleId: styleName || DEFAULT_TEXT_STYLE_ID,
    textHeight: size("DIMTXT"),
    textColor: colour("DIMCLRT"),
    textPlacement: tad === 0 ? "centered" : "above",
    textHorizontal: just === 1 ? "at-first" : just === 2 ? "at-second" : "centered",
    textGap: size("DIMGAP"),
    angularTextHorizontal: num("DIMTIH") === 1,
    linearTextHorizontal: num("DIMTIH") === 1,
    decimalPlaces: Math.max(0, Math.round(num("DIMDEC"))),
    footInchForm,
    showZeroFeet,
    metricUnit,
    prefix: at >= 0 ? post.slice(0, at) : "",
    suffix,
    baselineSpacing: size("DIMDLI"),
    // ⚠ No variable holds a leader's landing; Draft's own default, which is not a loss.
    leaderLanding: 3,
    fit: fit === 1 ? "arrows-outside" : fit === 2 ? "text-outside" : "both-outside",
    ...(leaderSub ? { subStyles: leaderSub } : {}),
  };
  return { style, lost };
}

/** The `DimStyle` fields an override or a sub-style can carry. */
const PATCHABLE: readonly (keyof DimOverrides)[] = [
  "extensionOvershoot",
  "extensionOffset",
  "lineColor",
  "lineweight",
  "arrow",
  "arrowSize",
  "centerMarkSize",
  "textStyleId",
  "textHeight",
  "textColor",
  "textPlacement",
  "textHorizontal",
  "textGap",
  "angularTextHorizontal",
  "linearTextHorizontal",
  "decimalPlaces",
  "footInchForm",
  "showZeroFeet",
  "metricUnit",
  "prefix",
  "suffix",
  "baselineSpacing",
  "leaderLanding",
  "fit",
];

/** The fields of `to` that differ from `from` — an override that stays a member of its style. */
function patchBetween(from: DimStyle, to: DimStyle): DimOverrides {
  const out: Record<string, unknown> = {};
  for (const k of PATCHABLE) if (to[k] !== from[k]) out[k] = to[k];
  return out as DimOverrides;
}

/**
 * **A dimension's own `DSTYLE` overrides** (xdata `ACAD`, both formats) as
 * Draft's per-entity `overrides` — the difference between its style read
 * plain and its style read with the overrides on top, so a variable it sets
 * to its style's own value is no override at all (`setOverride`'s rule).
 *
 * `lost` names each overriding variable Draft could not hold for THIS
 * dimension: a variable the style already lost is the style's loss, not the
 * dimension's.
 */
export function dimOverridesFromAcad(
  base: AcadDimVars,
  overrides: AcadDimVars,
  drawing: AcadDrawingVars = {},
): { overrides: DimOverrides; lost: Set<string> } {
  const plain = dimStyleFromAcad("", "", base, drawing);
  const over = dimStyleFromAcad("", "", { ...base, ...overrides }, drawing);
  const lost = new Set<string>();
  for (const k of over.lost) if (k in overrides && !plain.lost.has(k)) lost.add(k);
  return { overrides: patchBetween(plain.style, over.style), lost };
}

/**
 * §8.3's SUB-STYLES from the reference application's children — a style named
 * `NAME$n` varies `NAME` for one kind of dimension. `$0` linear (which
 * includes aligned), `$2` angular, `$3` diameter, `$4` radius, `$6` ordinate,
 * `$7` leader.
 */
export const ACAD_CHILD_KINDS: ReadonlyMap<string, readonly DimType[]> = new Map([
  ["0", ["linear", "aligned"]],
  ["2", ["angular"]],
  ["3", ["diameter"]],
  ["4", ["radial"]],
  ["6", ["ordinate"]],
  ["7", ["leader"]],
]);

/**
 * A colour as the reference application stores it RAW — a 32-bit value whose
 * high byte says how to read it (§2.11, and DXF's MULTILEADER groups 91/92):
 * `0xC0` ByLayer and `0xC1` ByBlock (null — "follow"), `0xC2` a true colour,
 * `0xC3` an index in the low byte.
 */
export function acadRawColour(raw: number): string | null {
  const v = raw >>> 0;
  const marker = v >>> 24;
  if (marker === 0xc2) return `#${(v & 0xffffff).toString(16).padStart(6, "0")}`;
  if (marker === 0xc3) return aciToHex(v & 0xff);
  return null;
}

/**
 * **A MULTILEADER's own drawn properties as its leaders' overrides** (0.6.7):
 * the arrowhead (a BLOCK name, `ARROWS`' table), the leader line's colour and
 * lineweight, and the note's colour. ⚠ The MULTILEADER states what it DRAWS —
 * its MLEADERSTYLE's values, or its own where its override flags say so — so
 * the entity's values are read and the style record is not.
 *
 * ⚠ "Follow" (ByLayer, ByBlock, a default lineweight) is no override. An
 * arrowhead block this table does not know is lost, as `MLEADER_ARROWHEAD`.
 */
export function leaderPropertiesFromAcad(p: {
  arrowBlock?: string;
  lineColor?: number;
  textColor?: number;
  lineweight?: number;
}): { overrides: DimOverrides; lost: Set<string> } {
  const overrides: DimOverrides = {};
  const lost = new Set<string>();
  if (p.arrowBlock) {
    const known = ARROWS.get(p.arrowBlock.toUpperCase());
    if (known) overrides.arrow = known.arrow;
    if (!known || !known.exact) lost.add("MLEADER_ARROWHEAD");
  }
  const line = p.lineColor === undefined ? null : acadRawColour(p.lineColor);
  if (line) overrides.lineColor = line;
  const text = p.textColor === undefined ? null : acadRawColour(p.textColor);
  if (text) overrides.textColor = text;
  if (p.lineweight !== undefined && p.lineweight >= 0) overrides.lineweight = p.lineweight / 100;
  return { overrides, lost };
}

/**
 * ⛔ **A MULTILEADER as its leaders' overrides — the one mapping both readers
 * use** (0.6.7): what it draws (`leaderPropertiesFromAcad`), the context's text
 * height, arrow size and landing gap, and its text STYLE (group 343, by the id
 * the imported style takes). A zero is omitted: no override, not a size of 0.
 */
export function mleaderOverridesFromAcad(p: {
  arrowBlock?: string;
  lineColor?: number;
  textColor?: number;
  lineweight?: number;
  textHeight?: number;
  arrowSize?: number;
  landingGap?: number;
  textStyleId?: string;
}): { overrides: DimOverrides; lost: Set<string> } {
  const drawn = leaderPropertiesFromAcad(p);
  return {
    overrides: {
      ...drawn.overrides,
      ...(p.textHeight !== undefined && p.textHeight > 0 ? { textHeight: p.textHeight } : {}),
      ...(p.arrowSize !== undefined && p.arrowSize > 0 ? { arrowSize: p.arrowSize } : {}),
      ...(p.landingGap !== undefined && p.landingGap > 0 ? { textGap: p.landingGap } : {}),
      ...(p.textStyleId ? { textStyleId: p.textStyleId } : {}),
    },
    lost: drawn.lost,
  };
}

/** A child's variation from its parent, as one `DimSubStyles` row per kind it covers. */
export function subStylesFromAcad(parent: AcadDimVars, child: AcadDimVars, digit: string): DimSubStyles | null {
  const kinds = ACAD_CHILD_KINDS.get(digit);
  if (!kinds) return null;
  const patch = patchBetween(dimStyleFromAcad("", "", parent).style, dimStyleFromAcad("", "", child).style);
  if (Object.keys(patch).length === 0) return {};
  return Object.fromEntries(kinds.map((k) => [k, { ...patch }])) as DimSubStyles;
}

/**
 * The reader's half of the collection: each top-level style mapped (its id is
 * its NAME), each `NAME$n` child folded into its parent's `subStyles`, and the
 * losses counted per variable — the readers' `dimStyleLosses` starts here.
 */
export function collectDimStyles(
  records: readonly { name: string; vars: AcadDimVars }[],
  drawing: AcadDrawingVars = {},
): {
  styles: Map<string, DimStyle>;
  lost: Map<string, number>;
  /** A style's own variables by lower-cased name, for the overrides read against it. */
  varsByName: Map<string, AcadDimVars>;
} {
  const styles = new Map<string, DimStyle>();
  const lost = new Map<string, number>();
  const varsByName = new Map<string, AcadDimVars>();
  const count = (names: Iterable<string>) => {
    for (const n of names) lost.set(n, (lost.get(n) ?? 0) + 1);
  };
  for (const r of records) {
    if (!r.name || /\$\d$/.test(r.name)) continue;
    const reading = dimStyleFromAcad(r.name, r.name, r.vars, drawing);
    styles.set(r.name.toLowerCase(), reading.style);
    varsByName.set(r.name.toLowerCase(), { ...ACAD_DIMSTYLE_DEFAULTS, ...r.vars });
    count(reading.lost);
  }
  for (const r of records) {
    const m = /^(.*)\$(\d)$/.exec(r.name);
    if (!m) continue;
    const parent = styles.get(m[1]!.toLowerCase());
    const parentVars = varsByName.get(m[1]!.toLowerCase());
    if (!parent || !parentVars) continue;
    const sub = subStylesFromAcad(parentVars, r.vars, m[2]!);
    // ⚠ A child Draft has no kind for ($1, $5) varies nothing Draft draws.
    if (sub && Object.keys(sub).length) parent.subStyles = { ...parent.subStyles, ...sub };
    const childLost = dimStyleFromAcad("", "", { ...ACAD_DIMSTYLE_DEFAULTS, ...r.vars }, drawing).lost;
    const parentLost = dimStyleFromAcad("", "", parentVars, drawing).lost;
    count([...childLost].filter((n) => !parentLost.has(n)));
  }
  return { styles, lost, varsByName };
}
