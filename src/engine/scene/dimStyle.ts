import { DEFAULT_TEXT_STYLE_ID } from "./textStyle";
import type { DimType } from "./dimension";
import type { FootInchForm, MetricUnit } from "../units/units";

/**
 * Dimension styles (spec.md §8.3).
 *
 * A named template every dimension references, so editing the style re-renders
 * every dimension using it. All distances are in DRAWING UNITS, matching text
 * height (§8.2) — a paper-relative interpretation is annotative scaling, which is
 * §8.8 and a later phase.
 */
export type DimStyleId = string;

/**
 * Arrowhead forms. `tick` is the architectural slash, which is why it exists as a
 * distinct kind rather than an arrow with odd parameters: it is drawn as a stroke
 * through the extension line, not as a head on the dimension line.
 */
export type ArrowKind = "closed-filled" | "open" | "tick" | "dot" | "none";

/** Where the text sits relative to the dimension line (§8.3 Text). */
export type TextVerticalPlacement = "centered" | "above";

/**
 * Where the text sits ALONG the dimension line (§8.3 Text, §8.5).
 *
 * ⚠ **§8.3's Text bullet has named "vertical and horizontal placement" since it
 * was written, and only the vertical one existed.** Text was centred along the
 * line, always — the one property in that list with no field behind it.
 *
 * **Three values, not the conventional five.** `DIMJUST` also offers "over the first
 * extension line" and "over the second", which rotate the text to run ALONGSIDE
 * the extension line rather than along the dimension line. That is a different
 * text angle rather than a different position, and §8.5 fixes the angle with its
 * readability rule (`readableAngle`) — so those two want that rule revisited
 * rather than a fourth and fifth value here, and they are deliberately absent.
 */
export type TextHorizontalPlacement = "centered" | "at-first" | "at-second";

export interface DimStyle {
  readonly id: DimStyleId;
  name: string;

  // Lines
  /** How far the extension line continues past the dimension line. */
  extensionOvershoot: number;
  /** Gap between the measured point and the start of its extension line. */
  extensionOffset: number;
  /** null means ByLayer, matching entity colour resolution (§7.1). */
  lineColor: string | null;
  lineweight: number | null;

  // Symbols and arrows
  arrow: ArrowKind;
  arrowSize: number;
  centerMarkSize: number;

  // Text
  textStyleId: string;
  textHeight: number;
  textColor: string | null;
  textPlacement: TextVerticalPlacement;
  /**
   * Where the text sits ALONG the line — §8.3's "horizontal placement" (§8.5).
   *
   * Nudged clear of the arrowhead at whichever end it is pushed to, and clamped
   * so it never leaves the span it is measuring: the option exists to get text
   * out of the middle of a crowded run of dimensions, and text pushed past its
   * own extension line would be labelling the wrong gap.
   */
  textHorizontal: TextHorizontalPlacement;
  /** Gap between the dimension line and the text. */
  textGap: number;
  /**
   * §8.6's angular text: HORIZONTAL rather than aligned to the arc tangent.
   *
   * A style field because it is a drawing-office convention over a whole sheet,
   * exactly as `baselineSpacing` and `arrowSize` are — a set whose angular
   * dimensions read two ways is one nobody chose.
   *
   * ABSENT OR FALSE MEANS ALIGNED, which is what every dimension drawn before
   * this field existed was and what a file written before it loads as: the DTO
   * passes style rows through untouched, so an old row simply has no key here.
   *
   * ⚠ **Angular only**, and `linearTextHorizontal` below is §8.5's own — taken
   * as its own decision (decided 2026-08-14) rather than smuggled in under this
   * field's name, which is what the sentence here always said had to happen.
   */
  angularTextHorizontal: boolean;

  /**
   * §8.5's LINEAR text: HORIZONTAL rather than aligned to its own measurement
   * direction. The format's `DIMTIH`/`DIMTOH`, and a whole-office convention —
   * plenty of drafters read every number off the sheet the same way up.
   *
   * ABSENT OR FALSE MEANS ALIGNED, for the same reason the angular field gives:
   * it is what every dimension drawn before this existed was, and an old style
   * row simply has no key here.
   *
   * ⚠⚠ **IT IS NOT ONLY A ROTATION — IT CHANGES HOW MUCH ROOM THE TEXT NEEDS.**
   * Aligned text runs ALONG the dimension line, so its width is what the line
   * must break for. A horizontal string across a sloped dimension presents a
   * BOX, and what the line has to make room for is that box's shadow on the
   * line's own direction — `|w·cos θ| + |h·sin θ|`. On a vertical dimension
   * that is the text's HEIGHT, not its width, so a fit rule using the width
   * would push text outside a gap it fits in perfectly well.
   * `linearGeometry.ts` computes it once and all three consumers read it.
   */
  linearTextHorizontal: boolean;

  // Primary units — may override the drawing's global settings (§8.3).
  /**
   * Decimal places for the measured value, or null to use the drawing's units
   * verbatim. Null is not "0": a style that has not overridden precision must
   * follow the drawing, and conflating the two makes every dimension read as a
   * whole number in a drawing set to four decimals.
   */
  decimalPlaces: number | null;
  /**
   * In a FEET-AND-INCHES drawing, whether this style's lengths print as feet
   * and inches (`5'-6 1/2"`, the default) or inches only (`66 1/2"`) — fix/098,
   * the owner's request of 2026-10-30. See `FootInchForm` for why there is no
   * third "follow the drawing" value, and why it is ignored in any other
   * drawing. Fractions or decimals stay the drawing's.
   *
   * ⚠ Absent from every row written before it existed; `amdr.ts` merges each
   * row over `defaultDimStyles()`, so those load as feet and inches — what
   * they always drew.
   */
  footInchForm: FootInchForm;
  /**
   * In a FEET-AND-INCHES drawing, whether a length under a foot shows its zero
   * feet — `0'-6"` (the default, what every dimension printed before) or `6"`
   * (fix/105, the owner's choice of 2026-10-30, as a toggle). Only feet and
   * inches has feet to show: inches only and every other format ignore it.
   * The reference application's `DIMZIN` 1 and 3.
   *
   * ⚠ A zero INCHES part (`5'-0"` or `5'`) is not a choice here: the corpus's
   * styles all show it (`DIMZIN` 3), so Draft always does.
   */
  showZeroFeet: boolean;
  /**
   * In a METRIC drawing, the unit this style's lengths print in —
   * millimetres, centimetres or metres — or `null` for the drawing's own, the
   * default (fix/105, the owner's request of 2026-10-30). See `MetricUnit`:
   * the drawing's own unit is never stored, and no symbol is printed.
   * Ignored in any other drawing. The format's `DIMLFAC`.
   */
  metricUnit: MetricUnit | null;
  /** Text placed before the measurement, e.g. `R` or `Ø` (§8.7). */
  prefix: string;
  suffix: string;

  /**
   * Distance between successive dimension lines in a DIMBASELINE stack (§8.10).
   *
   * A style field rather than a per-dimension one because it is a
   * drawing-office convention applied to a whole sheet, exactly as arrow size
   * and text gap are — a sheet whose baseline spacing varied dimension by
   * dimension is one nobody chose.
   */
  baselineSpacing: number;

  /**
   * Length of §8.11's LANDING — the short horizontal segment between a leader's
   * bend and its note.
   *
   * A style field for the same reason `baselineSpacing` is: it is a
   * drawing-office convention applied to a whole sheet, and a set whose leaders
   * had different landing lengths is one nobody chose.
   */
  leaderLanding: number;

  // Fit (§8.3) — what gives when the space between extension lines is too small.
  fit: "text-outside" | "arrows-outside" | "both-outside";

  /**
   * §8.3's SUB-STYLES: per-dimension-type variations within this style.
   *
   * ⚠ **Excluded from `DimOverrides`**, so an ENTITY cannot carry sub-styles. A
   * sub-style varies a whole TYPE within a family, which is a fact about the
   * family; one dimension carrying a table of per-type variations would be a
   * style wearing an entity's clothes, and only one of its rows could ever apply.
   */
  subStyles?: DimSubStyles;
}

export const DEFAULT_DIM_STYLE_ID = "Standard";

export function defaultDimStyles(): DimStyle[] {
  return [
    {
      id: DEFAULT_DIM_STYLE_ID,
      name: "Standard",
      extensionOvershoot: 0.5,
      extensionOffset: 0.3,
      lineColor: null,
      lineweight: null,
      arrow: "closed-filled",
      arrowSize: 1.5,
      centerMarkSize: 1,
      textStyleId: DEFAULT_TEXT_STYLE_ID,
      textHeight: 2.5,
      textColor: null,
      textPlacement: "above",
      // Centred is what every dimension drawn before this field existed was, and
      // what a file written before it loads as — the DTO passes style rows
      // through untouched, so an old row simply has no key here.
      textHorizontal: "centered",
      textGap: 0.6,
      // Aligned, which is what §8.6 rendered before the choice existed — the
      // default cannot be the one that changes every existing drawing.
      angularTextHorizontal: false,
      // Aligned, and for the same reason: the default cannot be the one that
      // re-draws every dimension in every drawing already on disk.
      linearTextHorizontal: false,
      // Roughly three text heights, which is what keeps a stack legible without
      // the dimensions marching off the sheet.
      baselineSpacing: 8,
      // Twice the arrow size, which is enough to read as a landing rather than
      // as a kink in the leader.
      leaderLanding: 3,
      decimalPlaces: null,
      // What every dimension printed before the choice existed.
      footInchForm: "feet-and-inches",
      // `0'-6"`, what every dimension printed before the choice existed.
      showZeroFeet: true,
      // The drawing's own unit: what every metric dimension printed before.
      metricUnit: null,
      prefix: "",
      suffix: "",
      fit: "both-outside",
    },
  ];
}

/**
 * Per-entity overrides (§8.3): a dimension may detach one property while staying
 * a member of its style. Stored as a sparse patch so a style edit still reaches
 * every property the dimension did NOT override — which is the whole point of
 * remaining a member.
 */
export type DimOverrides = Partial<Omit<DimStyle, "id" | "name" | "subStyles">>;

/**
 * §8.3's SUB-STYLES — per-dimension-type variations within one style.
 *
 * §8.3's example is the whole of it: "Standard uses arrowheads generally but dots
 * for angular dimensions". A sub-style is a patch keyed by §8.5–§8.11's dimension
 * TYPE, held on the style rather than on any entity.
 *
 * ⚠ **Sparse, and absent means "no variation"** — a style that varies nothing
 * writes no field, so every drawing made before this existed loads and plots
 * byte-identically. The rule §16.1's normal, §16.8's elevation and §9's viewport
 * view all follow.
 */
export type DimSubStyles = Partial<Record<DimType, DimOverrides>>;

/**
 * The style a dimension DRAWS with: the style, its sub-style for this type, and
 * the entity's own overrides (spec.md §8.3).
 *
 * ⚠ **THE ORDER IS THE DESIGN, and it is most-general to most-specific.** A
 * sub-style says "angular dimensions in this style use dots"; an entity override
 * says "THIS dimension uses a tick". The second must win, or detaching one
 * dimension from a family would silently fail for exactly the types the style
 * bothered to vary — the cases a drafter is most likely to be adjusting.
 * §13.1b's plot-style resolution is the same shape and says so in as many words:
 * the entity's own, then its group's, then the table's default.
 *
 * `dimType` is optional so every existing caller keeps its meaning: without it
 * there is no sub-style to apply, which is what `resolveDimStyle` did before.
 */
export function resolveDimStyle(
  style: DimStyle,
  overrides?: DimOverrides,
  dimType?: DimType,
): DimStyle {
  const sub = dimType ? style.subStyles?.[dimType] : undefined;
  if (!sub && !overrides) return style;
  return { ...style, ...sub, ...overrides };
}

/**
 * Set one override — or REMOVE it, when the value is what the style already says
 * (spec.md §8.3).
 *
 * ⚠ **An override equal to its style is not an override, it is a copy that has
 * stopped following.** Storing one looks harmless because the dimension draws
 * identically today, and it is exactly the thing §8.3's "remaining a member of
 * its style" forbids: the next style edit reaches every property except the ones
 * silently frozen at the value they already had.
 *
 * **So this is how a single property is un-overridden**, and it is the whole of
 * that story: `DIMOVERRIDE Clear` drops every override at once, and typing (or
 * picking) the style's own value drops just one. ⚠ **It lives here rather than in
 * either surface** because both need it and two copies would disagree — the
 * palette would leave a frozen field the command removes, or the reverse.
 *
 * The patch is dropped entirely when it empties, so a dimension that has been
 * un-overridden is byte-identical to one that never was.
 */
export function withOverride<K extends keyof DimOverrides>(
  overrides: DimOverrides | undefined,
  key: K,
  value: DimOverrides[K],
  styleValue: DimStyle[K],
): DimOverrides | undefined {
  const next: DimOverrides = { ...overrides };
  if (value === styleValue) delete next[key];
  else next[key] = value;
  return Object.keys(next).length ? next : undefined;
}

/**
 * The style with every PAPER LENGTH multiplied — how an annotative dimension is
 * sized (spec.md §8.8).
 *
 * A dimension has no size of its own: text height, arrow size, gaps and
 * overshoot are all style fields, so the annotation scale is applied HERE rather
 * than on the entity, and every consumer that resolves a style gets it for free.
 *
 * The list is explicit rather than "every number in the object", because most of
 * them are not lengths: `decimalPlaces` is a count, `lineweight` is a plotted
 * width in millimetres that §7.3 already keeps out of world space, and scaling
 * either would be a silent corruption rather than a resize.
 */
export function scaledDimStyle(style: DimStyle, factor: number): DimStyle {
  if (!(factor > 0) || factor === 1) return style;
  return {
    ...style,
    extensionOvershoot: style.extensionOvershoot * factor,
    extensionOffset: style.extensionOffset * factor,
    arrowSize: style.arrowSize * factor,
    centerMarkSize: style.centerMarkSize * factor,
    textHeight: style.textHeight * factor,
    textGap: style.textGap * factor,
    // §8.10's baseline spacing is a paper length like the rest of these: an
    // annotative stack whose spacing did not scale would overlap at 1:100 and
    // stand a metre apart at 1:20.
    baselineSpacing: style.baselineSpacing * factor,
    // §8.11's landing, for the same reason: a leader at 1:100 whose landing did
    // not scale would have a metre of horizontal line under a 2.5 mm note.
    leaderLanding: style.leaderLanding * factor,
  };
}
