import { freshDrawing, type Drawing } from "../../engine/scene/drawing";
import { newLayer, type Layer } from "../../engine/scene/layer";
import { PAPER_SIZES, paperSizeIn } from "../../engine/scene/layout";
import { DEFAULT_APPEARANCE, makeLine, makeText, type Entity } from "../../engine/scene/entity";
import { makeBlockRefFields } from "../../engine/scene/block";
import { DEFAULT_DIM_STYLE_ID, type ArrowKind, type DimStyle } from "../../engine/scene/dimStyle";
import { DEFAULT_TEXT_STYLE_ID } from "../../engine/scene/textStyle";
import { DEFAULT_UNITS, type BaseUnit, type LengthType } from "../../engine/units/units";
import type { UnitSettings } from "../../engine/units/units";
import { patternUnitScaleFor } from "../../engine/hatch/pattern";
import { TEMPLATE_EXTENSION } from "./templateCommands";

/**
 * The templates Draft ships with (`spec.md` §13, `docs/internal/TODO.md`).
 *
 * ⚠⚠ **A CROSS-SELECTION BY UNIT SYSTEM, because that is the thing a drafter
 * cannot change afterwards.** The reason for wanting a set rather than one:
 * an office keeps several templates precisely because the unit system, the
 * sheet and the dimension style have to agree, and agreeing is not something
 * you can retrofit onto a drawing that is half done.
 *
 * ⚠⚠ **THE PLOTTED SIZE IS THE FACT; THE MODEL SIZE IS DERIVED.** A dimension
 * style's numbers are in DRAWING units, but nobody has an opinion about
 * dimension text being 4.5 inches tall — they have an opinion about it being
 * 3/32" **on the paper**. State the model number and the scale separately and
 * you have written one fact twice, so changing the scale silently makes every
 * annotation the wrong size. Here `annotation` is in PLOTTED units and
 * `scaleDenominator` converts, once, in `buildShippedTemplate`. That is the
 * whole reason this is a description plus one builder rather than four
 * hand-built drawings.
 *
 * ⚠ **Paper is in the DRAWING's units** (`layout.ts`): the ARCH and ANSI sizes
 * are inches and the ISO sizes are millimetres, which is why each template
 * names a sheet from its own system rather than converting one.
 */

/** Sizes as they appear ON THE PAPER — inches on an imperial sheet, mm on ISO. */
interface PlottedAnnotation {
  /** Dimension and note text height. */
  readonly textHeight: number;
  /** Arrowhead or tick length. */
  readonly arrowSize: number;
  /** How far a dimension line runs past the extension line. */
  readonly extensionOvershoot: number;
  /** The gap between the feature and the start of its extension line. */
  readonly extensionOffset: number;
  /** The gap the dimension line leaves for its text. */
  readonly textGap: number;
  /** Distance between stacked baseline dimensions. */
  readonly baselineSpacing: number;
  /** Centre-mark arms, 0 for none. */
  readonly centerMarkSize: number;
  /** The horizontal shelf a leader ends on. */
  readonly leaderLanding: number;
}

interface TemplateLayer {
  readonly name: string;
  readonly color: string;
  /** Millimetres, as `Layer.lineweight` is everywhere. */
  readonly lineweight: number;
  readonly linetype?: string;
}

export interface ShippedTemplate {
  /** Without the extension — the file name and the name a drafter reads. */
  readonly name: string;
  /** One line, for the command line when the set is written. */
  /**
   * ⚠⚠ **NOT RENDERED ANYWHERE, and that is why it holds English.** Checked
   * 2026-08-27: nothing outside this file and its test reads it. It documents
   * what the template IS, beside the data that makes it.
   *
   * ⚠ It is listed in `renderedFieldsHaveKeys.test.ts` for that reason. **If it
   * ever gains a reader it needs a key** — and keying it BEFORE then would fail
   * the orphan sweep, which refuses a catalogue entry no `t()` call reaches.
   */
  readonly summary: string;
  readonly units: UnitSettings;
  /** A key of `PAPER_SIZES`. */
  readonly paper: keyof typeof PAPER_SIZES | string;
  /**
   * Plotted-to-model, so 1/4" = 1'-0" is 48 and 1:100 is 100.
   *
   * ⚠ **1 is honest for a template drawn at full size** — a machined part is
   * modelled in the units it is made in and plotted at 1:1.
   */
  readonly scaleDenominator: number;
  readonly annotation: PlottedAnnotation;
  readonly arrow: ArrowKind;
  /** Where dimension text sits relative to the line — see each template. */
  readonly textPlacement: DimStyle["textPlacement"];
  /**
   * `null` follows the drawing's units, which is what an architectural
   * template wants; a decimal template states its own.
   */
  readonly decimalPlaces: number | null;
  readonly layers: readonly TemplateLayer[];
  /** The layer dimensions and notes are made on. */
  readonly annotationLayer: string;
  /** The layer the sheet border and title block are drawn on. */
  readonly titleLayer: string;
}

/** Imperial drafting sizes, in inches on the paper. */
const IMPERIAL_ANNOTATION: PlottedAnnotation = {
  textHeight: 3 / 32,
  arrowSize: 1 / 8,
  extensionOvershoot: 1 / 16,
  extensionOffset: 1 / 16,
  textGap: 1 / 16,
  baselineSpacing: 3 / 8,
  centerMarkSize: 1 / 16,
  leaderLanding: 1 / 4,
};

/** ISO drafting sizes, in millimetres on the paper. */
const METRIC_ANNOTATION: PlottedAnnotation = {
  textHeight: 2.5,
  arrowSize: 3,
  extensionOvershoot: 1.5,
  extensionOffset: 1.5,
  textGap: 1,
  baselineSpacing: 8,
  centerMarkSize: 1.5,
  leaderLanding: 6,
};

/**
 * ⚠ **Architectural layers carry the AIA discipline prefix** rather than being
 * named "walls" and "doors". A drawing leaves the office, and a consultant
 * xrefing it expects `A-WALL`; a template is the one chance to get that right
 * before there is anything on the layers to rename.
 */
const ARCHITECTURAL_LAYERS: readonly TemplateLayer[] = [
  { name: "A-WALL", color: "#f2f2f2", lineweight: 0.5 },
  { name: "A-DOOR", color: "#7ad67a", lineweight: 0.25 },
  { name: "A-GLAZ", color: "#6fc4e8", lineweight: 0.25 },
  { name: "A-FLOR", color: "#d6a13a", lineweight: 0.18 },
  { name: "A-GRID", color: "#c07ad6", lineweight: 0.13, linetype: "Center" },
  { name: "A-ANNO-DIMS", color: "#d67a8c", lineweight: 0.13 },
  { name: "A-ANNO-TEXT", color: "#d67a8c", lineweight: 0.13 },
  { name: "A-ANNO-TTLB", color: "#9aa0ab", lineweight: 0.13 },
];

/**
 * ⚠ **Engineering layers are named for the LINE, not the part**, because that
 * is what a mechanical drawing's layers mean: a hidden edge is hidden whatever
 * it belongs to. The linetypes are the point of the layer.
 */
const ENGINEERING_LAYERS: readonly TemplateLayer[] = [
  { name: "OUTLINE", color: "#f2f2f2", lineweight: 0.5 },
  { name: "HIDDEN", color: "#d6a13a", lineweight: 0.25, linetype: "Hidden" },
  { name: "CENTER", color: "#c07ad6", lineweight: 0.13, linetype: "Center" },
  { name: "SECTION", color: "#6fc4e8", lineweight: 0.25, linetype: "Phantom" },
  { name: "DIMS", color: "#d67a8c", lineweight: 0.13 },
  { name: "TEXT", color: "#d67a8c", lineweight: 0.13 },
  { name: "TITLE-BLOCK", color: "#9aa0ab", lineweight: 0.13 },
];

const units = (lengthType: LengthType, baseUnit: BaseUnit, over: Partial<UnitSettings> = {}) => ({
  ...DEFAULT_UNITS,
  lengthType,
  baseUnit,
  ...over,
});

/**
 * The shipped set.
 *
 * ⚠ **Four, and the four that were asked for.** Two disciplines across two unit
 * systems, because those are the axes an office actually keeps templates for.
 */
export const SHIPPED_TEMPLATES: readonly ShippedTemplate[] = [
  {
    name: "Architectural (imperial)",
    summary: "feet and inches, ARCH D sheet, 1/4\" = 1'-0\"",
    // ⚠ Architectural length format READS feet and inches; the drawing unit is
    // still the inch, which is what `units.ts` assumes for this format.
    units: units("architectural", "inches", { fractionDenominator: 16 }),
    paper: "ARCH-D",
    scaleDenominator: 48,
    annotation: IMPERIAL_ANNOTATION,
    // ⚠ A TICK, not an arrowhead. It is what an architectural drawing uses and
    // the difference a drafter notices first.
    arrow: "tick",
    // Text sits ABOVE a continuous dimension line — the architectural
    // convention, and the reason the line is not broken for it.
    textPlacement: "above",
    // Follows the units, which is the whole point of the architectural format:
    // a dimension reads 12'-6 1/2" rather than 150.5000.
    decimalPlaces: null,
    layers: ARCHITECTURAL_LAYERS,
    annotationLayer: "A-ANNO-DIMS",
    titleLayer: "A-ANNO-TTLB",
  },
  {
    name: "Architectural (metric)",
    summary: "millimeters, ISO A1 sheet, 1:100",
    units: units("decimal", "millimeters", { decimalPlaces: 0 }),
    paper: "ISO_A1",
    scaleDenominator: 100,
    annotation: METRIC_ANNOTATION,
    arrow: "tick",
    textPlacement: "above",
    // ⚠ Whole millimetres. A metric building dimension with two decimals is
    // claiming a tolerance nobody is building to.
    decimalPlaces: 0,
    layers: ARCHITECTURAL_LAYERS,
    annotationLayer: "A-ANNO-DIMS",
    titleLayer: "A-ANNO-TTLB",
  },
  {
    name: "Engineering (imperial)",
    summary: "decimal inches, ANSI D sheet, 1:1",
    units: units("decimal", "inches", { decimalPlaces: 3 }),
    paper: "ANSI-D",
    // Drawn at full size and plotted at full size: a part is modelled in the
    // units it is made in.
    scaleDenominator: 1,
    annotation: IMPERIAL_ANNOTATION,
    arrow: "closed-filled",
    // Text breaks the dimension line, which is the mechanical convention.
    textPlacement: "centered",
    // Three places is the thousandth an imperial machine drawing works to.
    decimalPlaces: 3,
    layers: ENGINEERING_LAYERS,
    annotationLayer: "DIMS",
    titleLayer: "TITLE-BLOCK",
  },
  {
    name: "Engineering (metric)",
    summary: "millimeters, ISO A3 sheet, 1:1",
    units: units("decimal", "millimeters", { decimalPlaces: 2 }),
    paper: "ISO_A3",
    scaleDenominator: 1,
    annotation: METRIC_ANNOTATION,
    arrow: "closed-filled",
    textPlacement: "centered",
    // Two places is the hundredth-of-a-millimetre a metric machine drawing
    // works to, and matches the units the drawing reads in.
    decimalPlaces: 2,
    layers: ENGINEERING_LAYERS,
    annotationLayer: "DIMS",
    titleLayer: "TITLE-BLOCK",
  },
];

/** The file a template is written as. */
export const templateFileName = (t: ShippedTemplate) => `${t.name}.${TEMPLATE_EXTENSION}`;

/**
 * How many drawing units make an INCH, for each base unit a template uses.
 *
 * ⚠ Only the ones the shipped set names. A fifth template in centimetres would
 * add its own entry here rather than this guessing at one.
 */
const UNITS_PER_INCH: Partial<Record<BaseUnit, number>> = {
  inches: 1,
  feet: 1 / 12,
  millimeters: 25.4,
  centimeters: 2.54,
  meters: 0.0254,
};

/**
 * §7.2's LTSCALE for a template.
 *
 * ⚠⚠ **The standard patterns are INCH-flavoured, so the scale is not simply the
 * template's own.** `STANDARD_LINETYPES` carries `acad.lin`'s proportions, where
 * `Dashed` is a half-unit dash meant for a drawing measured in inches. On a
 * metric drawing that same 0.5 is half a MILLIMETRE — so at equal `scale`
 * denominators the imperial templates plot a 3/8" cycle and the metric ones
 * 0.375 mm, a 25.4× difference in what a drafter actually sees. The reference
 * application ships a separate `acadiso.lin` at 25.4× for this exact reason.
 *
 * ⚠ **Decided 2026-08-12**: scale the metric templates instead of
 * carrying a second pattern table, so the four plot as a matched set. Derived
 * from the base unit rather than written per template, so a fifth template
 * cannot disagree with the four about what an inch is.
 */
export function ltscaleFor(t: ShippedTemplate): number {
  const perInch = UNITS_PER_INCH[t.units.baseUnit] ?? 1;
  return t.scaleDenominator * perInch;
}

/**
 * The dimension style a template's plotted sizes come to.
 *
 * ⚠ **Exported so a test can check the arithmetic** rather than checking a
 * built drawing and hoping the multiplication happened. Every distance is
 * `plotted × scaleDenominator`; nothing here is a literal model size.
 */
export function dimStyleFor(t: ShippedTemplate): DimStyle {
  const at = (plotted: number) => plotted * t.scaleDenominator;
  const a = t.annotation;
  return {
    id: DEFAULT_DIM_STYLE_ID,
    name: DEFAULT_DIM_STYLE_ID,
    extensionOvershoot: at(a.extensionOvershoot),
    extensionOffset: at(a.extensionOffset),
    lineColor: null,
    lineweight: null,
    arrow: t.arrow,
    arrowSize: at(a.arrowSize),
    centerMarkSize: at(a.centerMarkSize),
    textStyleId: DEFAULT_TEXT_STYLE_ID,
    textHeight: at(a.textHeight),
    textColor: null,
    textPlacement: t.textPlacement,
    textHorizontal: "centered",
    textGap: at(a.textGap),
    angularTextHorizontal: false,
    // ⚠ Aligned in all four shipped templates, imperial and metric alike. Text
    // orientation is an office convention rather than a unit-system fact, so a
    // template picking one would be Draft telling four offices how to draft.
    linearTextHorizontal: false,
    decimalPlaces: t.decimalPlaces,
    // ⚠ Feet and inches in the architectural template, as before fix/098; the
    // metric and decimal ones ignore it.
    footInchForm: "feet-and-inches",
    showZeroFeet: true,
    // ⚠ The drawing's own unit in the metric templates, as before fix/105.
    metricUnit: null,
    prefix: "",
    suffix: "",
    baselineSpacing: at(a.baselineSpacing),
    leaderLanding: at(a.leaderLanding),
    fit: "both-outside",
  };
}

/**
 * The rows of the title block, top to bottom.
 *
 * ⚠ **A LABEL and a TAG, which are two different things.** The label is drawn
 * and never changes; the tag names the value a drafter fills in, per sheet. A
 * tag cannot contain spaces (`tagProblem`), which is why "DRAWN BY" is read by
 * a human and stored as `DRAWN_BY`.
 */
const TITLE_ROWS = [
  { label: "PROJECT", tag: "PROJECT" },
  { label: "DRAWING", tag: "DRAWING" },
  { label: "SCALE", tag: "SCALE" },
  { label: "DATE", tag: "DATE" },
  { label: "DRAWN BY", tag: "DRAWN_BY" },
  { label: "SHEET", tag: "SHEET" },
] as const;

/** The definition every shipped template's title block is an instance of. */
const TITLE_BLOCK_NAME = "TITLE-BLOCK";

/**
 * Build the drawing a template is.
 *
 * ⚠ **ONE builder for all four.** Four hand-built drawings would disagree
 * about where the title block sits and which layer the border is on within a
 * release, and the one nobody opens would be the one that was wrong.
 *
 * ⚠ **The sheet that `freshDrawing` already made is RENAMED, not joined.**
 * A fresh drawing arrives with "Sheet 1" at ARCH-D; adding a second sheet would
 * leave every metric template shipping a stray D-size imperial one.
 *
 * ⛔ **`freshDrawing`, never `createDrawing`** (DRIVE 10-19): a template is
 * built to be written to disk, and every start builds all four. Through
 * `createDrawing` each build took a `DrawingN` number and a place among the
 * open drawings, so the first NEW of a brand-new profile was `Drawing9`.
 */
export function buildShippedTemplate(t: ShippedTemplate): Drawing {
  const d = freshDrawing(`template:${t.name}`, t.name);

  for (const spec of t.layers) {
    const layer: Layer = {
      ...newLayer(spec.name),
      color: spec.color,
      lineweight: spec.lineweight,
      ...(spec.linetype ? { linetype: spec.linetype } : {}),
    };
    d.addLayer(layer);
  }
  // ⚠ The drafter lands on a layer that is for DRAWING on. Leaving them on "0"
  // — which every template keeps and nobody draws on — is how a set of layers
  // ends up decorative.
  d.setActiveLayer(t.layers[0]!.name);

  d.updateDimStyle(DEFAULT_DIM_STYLE_ID, dimStyleFor(t));

  /**
   * ⚠⚠ **The plotted-size rule again, and the reason it is the SAME number.** A
   * linetype pattern is stated in drawing units — `Dashed` is a half-inch dash —
   * so on a building measured in inches every pattern falls under a pixel and
   * `dashArrayFor`'s degenerate rule draws it solid. **Measured, not reasoned**:
   * a 400-foot span zoomed to fit gave 0.09 px per unit and `Continuous`,
   * `Dashed`, `Center` and `Dot` painted byte-identically. The multiplier that
   * makes a dash read at plot size is exactly the scale the annotation already
   * uses, so a template's linetypes cannot disagree with its dimension text.
   */
  d.ltscale = ltscaleFor(t);
  // ⚠ Beside LTSCALE and for the same reason: the shipped HATCH table is stated
  // in millimetres, so on an imperial template every pattern would draw 25.4x
  // too coarse. Derived from the template's own base unit, never written per
  // template, so a fifth template cannot disagree with the four.
  d.patternUnitScale = patternUnitScaleFor(t.units.baseUnit);

  const paper = PAPER_SIZES[t.paper];
  if (!paper) throw new Error(`${t.name}: no paper size called ${t.paper}`);
  const sheet = d.layouts()[0];
  if (!sheet) throw new Error(`${t.name}: a fresh drawing had no sheet to rename`);
  d.renameLayout(sheet.id, "Sheet");
  /**
   * ⚠ Converted even though every shipped template already PAIRS its paper with
   * matching units on purpose (see the note at the top of this file). The
   * pairing stays correct and stops being load-bearing: a template that gets
   * the pair wrong now produces the right sheet instead of a silent 25-foot one.
   */
  const size = paperSizeIn(paper, t.units.baseUnit);
  d.setLayoutPaper(sheet.id, size);
  d.addManyTo(sheet.id, titleBlockOf(d, t, size.width, size.height));

  d.markSaved();
  return d;
}

/**
 * The border and title block, in PAPER units on the sheet.
 *
 * ⚠ **Paper units, so none of this is scaled.** The sheet is plotted 1:1 by
 * definition — it IS the paper — and a title block that scaled with the
 * viewport would be the classic mistake of drawing the frame in model space.
 *
 * ⚠⚠ **The title block is a BLOCK with §7.4 ATTRIBUTES**, and the border is
 * not. Six labels drawn as plain text meant a drafter filled a sheet in by
 * double-clicking each one in turn, and nothing in the drawing knew that
 * "PROJECT" was a FIELD rather than a line of text — so the values could not be
 * listed, filled in together, or read off a set of sheets. `ATTEDIT` on the
 * reference asks for all six now, and `ATTEXTRACT` can read them.
 *
 * ⚠ **The BORDER stays loose geometry.** It is the edge of the paper, not part
 * of the panel: a drafter replacing the title block with their office's own
 * must not lose the sheet border with it.
 *
 * ⚠ **The block uses the border for its bottom and right edges**, exactly as
 * the plain-text version did. Drawing its own would put two coincident lines on
 * every plotted sheet — a doubled lineweight in the one place a drafter checks
 * first.
 */
function titleBlockOf(d: Drawing, t: ShippedTemplate, width: number, height: number): Entity[] {
  // A margin in the sheet's own units: half an inch of an imperial sheet, ten
  // millimetres of an ISO one. Both are the conventional binding edge.
  const imperial = t.units.baseUnit === "inches" || t.units.baseUnit === "feet";
  const margin = imperial ? 0.5 : 10;
  const text = imperial ? 1 / 8 : 3;
  const rowH = text * 2.2;
  const boxW = imperial ? 7 : 180;
  const boxH = rowH * TITLE_ROWS.length;
  const layer = t.titleLayer;
  const out: Entity[] = [];

  const line = (ax: number, ay: number, bx: number, by: number) =>
    out.push(makeLine(d.nextId(), { x: ax, y: ay }, { x: bx, y: by }, layer));

  // The sheet border.
  const l = margin;
  const r = width - margin;
  const b = margin;
  const tp = height - margin;
  line(l, b, r, b);
  line(r, b, r, tp);
  line(r, tp, l, tp);
  line(l, tp, l, b);

  /**
   * The definition, in its OWN coordinates with the origin at the panel's
   * bottom-left — so the insertion point is a corner a drafter can snap to
   * rather than a point somewhere inside the box.
   */
  const defEntities: Entity[] = [];
  const defLine = (ax: number, ay: number, bx: number, by: number) =>
    defEntities.push(makeLine(d.nextId(), { x: ax, y: ay }, { x: bx, y: by }, layer));

  const pad = text * 0.6;
  // Where the VALUES start, leaving the labels their own column. Without a
  // split a long project name would run straight through "DRAWING" beneath it.
  const valueX = boxW * 0.38;

  defLine(0, 0, 0, boxH);
  defLine(0, boxH, boxW, boxH);
  defLine(valueX, 0, valueX, boxH);
  for (let i = 1; i < TITLE_ROWS.length; i++) defLine(0, i * rowH, boxW, i * rowH);

  // Labels read bottom-up in the array's order, so the first row named is the
  // top one — which is how a title block is read.
  TITLE_ROWS.forEach((row, i) => {
    const y = (TITLE_ROWS.length - 1 - i) * rowH + rowH / 2 - text / 2;
    defEntities.push(
      makeText(d.nextId(), { x: pad, y }, row.label, text, layer, {
        styleId: DEFAULT_TEXT_STYLE_ID,
        vAlign: "bottom",
      }),
    );
    /**
     * The VALUE placeholder — a text that knows it is one (§7.4's `tag`).
     *
     * ⚠ **Empty for every field the drafter must answer**, because a template
     * that ships with "PROJECT" written in the project box is one that gets
     * plotted that way: a blank box reads as unfinished and a filled one does
     * not. SCALE is the exception — the template knows its own, and a default
     * that is right is worth more than a blank.
     */
    defEntities.push(
      makeText(d.nextId(), { x: valueX + pad, y }, titleDefaultFor(row.tag, t), text, layer, {
        styleId: DEFAULT_TEXT_STYLE_ID,
        vAlign: "bottom",
        tag: row.tag,
      }),
    );
  });

  d.setBlock({
    id: TITLE_BLOCK_NAME,
    name: TITLE_BLOCK_NAME,
    basePoint: { x: 0, y: 0 },
    entities: defEntities,
  });

  // Bottom right, sitting on the border — the corner every drafting office puts
  // it in, and the one place a reader looks for it.
  out.push({
    id: d.nextId(),
    layerId: layer,
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields(TITLE_BLOCK_NAME, { x: r - boxW, y: b }),
  });

  return out;
}

/**
 * What a tag starts out saying.
 *
 * ⚠ Only SCALE has an answer the template can give. Everything else belongs to
 * the drafter, and a plausible-looking default in a title block is worse than a
 * blank one — "PROJECT" in the project box reads as a filled-in sheet right up
 * until somebody actually reads it.
 */
function titleDefaultFor(tag: string, t: ShippedTemplate): string {
  if (tag !== "SCALE") return "";
  return scaleNote(t);
}

/**
 * The template's scale, written the way its own discipline writes it.
 *
 * ⚠⚠ **`1:48` is CORRECT and no imperial architect writes it.** That scale is
 * `1/4" = 1'-0"`, and a title block stating it the other way is one every
 * drafter retypes — which makes a shipped default worse than useless, because
 * it looks answered. **Driving the sheet is what showed this**; the ratio is
 * right, so no test would have.
 *
 * ⚠ **Ratio for everything else**, including metric at any scale and anything
 * plotted 1:1. `1:100` is exactly how a metric sheet says it.
 */
function scaleNote(t: ShippedTemplate): string {
  const imperial = t.units.baseUnit === "inches" || t.units.baseUnit === "feet";
  const ratio = `1:${t.scaleDenominator}`;
  if (!imperial || t.scaleDenominator <= 1) return ratio;
  // Inches on the paper to one foot of building, counted in eighths so the
  // common architectural scales land on whole numbers.
  const eighths = (12 / t.scaleDenominator) * 8;
  if (!Number.isInteger(eighths)) return ratio;
  const FACE: Record<number, string> = {
    1: "1/8",
    2: "1/4",
    3: "3/8",
    4: "1/2",
    6: "3/4",
    8: "1",
    12: "1-1/2",
    24: "3",
  };
  // ⚠ An unrecognised scale keeps the RATIO rather than being written as a
  // decimal: `0.9" = 1'-0"` is not a scale anybody has ever drawn to, and a
  // title block is the wrong place to invent notation.
  return FACE[eighths] ? `${FACE[eighths]}" = 1'-0"` : ratio;
}
