import { EntitySpace } from "./entitySpace";
import type { Point } from "../geometry/vec";
import type { Entity } from "./entity";
import type { Bounds } from "../viewport/camera";
import type { PlotSettings } from "../../ui/common/plotDialogModel";
import { pointInLoop } from "../hatch/clip";
import type { VisualStyle } from "../render3d/visualStyle";
import type { LayerOverrideMap } from "./vpOverride";
import { BASE_UNITS, UNIT_SYSTEM, unitScaleFactor, type BaseUnit } from "../units/units";

/**
 * Layouts and viewports (spec.md §9).
 *
 * A LAYOUT is a physical sheet with its own geometry — title block, notes,
 * schedules — drawn at 1:1 in paper units. A VIEWPORT is a window in that sheet
 * looking into model space at a fixed scale.
 *
 * The split matters because the two spaces mean different things: a line in
 * model space is a wall, and the same line in paper space is a border. Storing
 * both in one table with a flag makes every query in the program remember to
 * filter, and the one that forgets shows a title block floating in the model.
 */
export type SpaceId = "model" | string;

export const MODEL_SPACE: SpaceId = "model";

/** Paper size in the drawing's own units — millimetres or inches, per §8.1. */
export interface PaperSize {
  width: number;
  height: number;
}

/**
 * A sheet size AS THE STANDARD DEFINES IT, with the unit it is defined in.
 *
 * ⛔⛔ **THE UNIT USED TO BE IMPLICIT AND THE TABLE MIXED TWO OF THEM.** Its
 * comment read *"in INCHES (the ARCH and ANSI series)"* — naming the two series
 * it was true of, above a third measured in millimetres. `PaperSize` means *the
 * drawing's own units*, so handing an ISO entry to an inch drawing made a page
 * **297 inches wide** — twenty-five feet — with the drawing a speck in the
 * middle of it, while the plot dialog went on reporting *"1:1, actual size"*.
 * The reverse is as bad: ANSI-A on a millimetre drawing is 11 mm across.
 *
 * ⚠⚠ Found by driving PLOT and choosing A4 — the world's most common paper —
 * on an inch drawing. The shipped templates never showed it because each one
 * PAIRS its paper with matching units on purpose (`shippedTemplates.ts` says
 * so); nothing enforced that pairing when a drafter chose for themselves, and
 * both `LAYOUT` and the plot paper control offer every size to every drawing.
 *
 * ⚠ **Deliberately NOT assignable to `PaperSize`.** Adding a `unit` field to
 * the old shape would have left `PAPER_SIZES[key]` structurally compatible, so
 * every existing call site would have kept compiling and kept being wrong —
 * this repository's *"widening a type hides in its consumers"*. Nesting the
 * dimensions means `tsc` names every consumer, and `paperSizeIn` is the only
 * way to get a `PaperSize` out.
 */
export interface PaperStock {
  readonly size: PaperSize;
  readonly unit: Extract<BaseUnit, "inches" | "millimeters">;
}

/** The sheet sizes offered by LAYOUT and by PLOT, each in its own standard's unit. */
export const PAPER_SIZES: Record<string, PaperStock> = {
  "ARCH-A": { size: { width: 12, height: 9 }, unit: "inches" },
  "ARCH-B": { size: { width: 18, height: 12 }, unit: "inches" },
  "ARCH-C": { size: { width: 24, height: 18 }, unit: "inches" },
  "ARCH-D": { size: { width: 36, height: 24 }, unit: "inches" },
  "ARCH-E": { size: { width: 48, height: 36 }, unit: "inches" },
  "ANSI-A": { size: { width: 11, height: 8.5 }, unit: "inches" },
  "ANSI-B": { size: { width: 17, height: 11 }, unit: "inches" },
  "ANSI-C": { size: { width: 22, height: 17 }, unit: "inches" },
  "ANSI-D": { size: { width: 34, height: 22 }, unit: "inches" },
  ISO_A4: { size: { width: 297, height: 210 }, unit: "millimeters" },
  ISO_A3: { size: { width: 420, height: 297 }, unit: "millimeters" },
  ISO_A1: { size: { width: 841, height: 594 }, unit: "millimeters" },
};

/** User-defined custom paper stock persisted in application settings. */
export interface CustomPaperSize {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly unit: Extract<BaseUnit, "inches" | "millimeters">;
}

let customPaperSizes: CustomPaperSize[] = [];

/** Replace the registered custom paper sizes (normalized, deduplicated, skipping built-in keys). */
export function setCustomPaperSizes(list: readonly CustomPaperSize[]): void {
  const builtinLower = new Set(Object.keys(PAPER_SIZES).map((k) => k.toLowerCase()));
  const seen = new Set<string>();
  const clean: CustomPaperSize[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const name = typeof item.name === "string" ? item.name.trim() : "";
    const width = Number(item.width);
    const height = Number(item.height);
    const unit = item.unit === "millimeters" ? "millimeters" : item.unit === "inches" ? "inches" : null;
    if (!name || !unit || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      continue;
    }
    const lower = name.toLowerCase();
    if (builtinLower.has(lower) || seen.has(lower)) continue;
    seen.add(lower);
    clean.push({ name, width, height, unit });
  }
  customPaperSizes = clean;
}

/** Current registered custom paper sizes. */
export function getCustomPaperSizes(): readonly CustomPaperSize[] {
  return customPaperSizes;
}

/** Combined built-in and custom paper stocks in display order. */
export function allPaperSizes(): Record<string, PaperStock> {
  if (customPaperSizes.length === 0) return { ...PAPER_SIZES };
  const merged: Record<string, PaperStock> = { ...PAPER_SIZES };
  for (const c of customPaperSizes) {
    merged[c.name] = { size: { width: c.width, height: c.height }, unit: c.unit };
  }
  return merged;
}

/** Ordered list of all built-in + custom paper stock names. */
export function allPaperNames(): string[] {
  return Object.keys(allPaperSizes());
}

/** Look up a paper stock by exact or case-insensitive name across built-in and custom sizes. */
export function paperStockByName(name: string): PaperStock | undefined {
  const table = allPaperSizes();
  if (table[name]) return table[name];
  const lower = name.trim().toLowerCase();
  for (const [k, v] of Object.entries(table)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

/**
 * A stock sheet size expressed in a drawing's own units.
 *
 * ⚠ `unitless` cannot be converted into, so it takes the stock's numbers
 * unchanged — which is what a unitless drawing means by them, and the only
 * answer that is not an invention. `unitScaleFactor` returns null there and
 * this is the one place that decision is made.
 */
export function paperSizeIn(stock: PaperStock, base: BaseUnit): PaperSize {
  const k = unitScaleFactor(stock.unit, base);
  return k === null
    ? { ...stock.size }
    : { width: stock.size.width * k, height: stock.size.height * k };
}

/**
 * The paper a sheet gets when nobody has chosen one — a new document's first
 * sheet and the tab strip's `+` — and the default `LAYOUT New` offers.
 *
 * ⛔⛔ **IN THE DRAWING'S UNITS, and it was not** (DRIVE nd1): `createDrawing`
 * and the `+` both used `PAPER_SIZES["ARCH-D"].size` raw, so a new MILLIMETRE
 * drawing's Sheet 1 was 36 × 24 mm, its paper named no size ("Its own size"),
 * and PUBLISH wrote a 102 × 68 pt page. `LAYOUT New` converted the same default
 * and was right; two doors, two sheets.
 *
 * ⚠⚠ **Which paper follows the drawing's SYSTEM** (ruled 2026-10-21): a
 * METRIC drawing starts on ISO A1 — 841 × 594 mm, landscape as ARCH-D is, the
 * paper the shipped *Architectural (metric)* template pairs — and an inch or
 * feet drawing, or a unitless one, on ARCH-D. `UNIT_SYSTEM` says which units
 * are metric, and it is exhaustive over `BaseUnit`.
 *
 * ⚠ **THE one source**: the first sheet (`freshDrawing`), NEW's re-size
 * (`sizeStarterSheet`), the tab strip's `+`, `LAYOUT New`'s offered default and
 * the DWG writer's "untouched starter sheet" all ask here.
 */
export const DEFAULT_SHEET_PAPER: Readonly<Record<(typeof UNIT_SYSTEM)[BaseUnit], string>> = {
  metric: "ISO_A1",
  imperial: "ARCH-D",
  none: "ARCH-D",
};

/** The `PAPER_SIZES` key a sheet nobody chose is, in a drawing of `base`. */
export function defaultSheetName(base: BaseUnit): string {
  return DEFAULT_SHEET_PAPER[UNIT_SYSTEM[base]];
}

/** That paper, in `base` — see `DEFAULT_SHEET_PAPER`. */
export function defaultSheetIn(base: BaseUnit): PaperSize {
  return paperSizeIn(PAPER_SIZES[defaultSheetName(base)]!, base);
}

/**
 * Is `paper` the default sheet of SOME unit — the shape a starter sheet has
 * whichever units its drawing was made in?
 *
 * ⚠ Each unit's OWN default only: ISO A1 in millimetres is a starter, ISO A1
 * in inches (33.1 × 23.4) is a size somebody chose.
 *
 * ⚠ Exact, as `presetName` is, and for its reason: both sides are the same
 * product of the same two numbers, so `===` holds, and a tolerance would let a
 * size the drafter CHOSE pass for the one nobody did.
 */
export function isDefaultSheetPaper(paper: PaperSize): boolean {
  return BASE_UNITS.some((u) => {
    const d = defaultSheetIn(u);
    return d.width === paper.width && d.height === paper.height;
  });
}

export class Layout {
  readonly id: string;
  name: string;
  paper: PaperSize;
  /**
   * Name of the plot style table this sheet plots through (spec.md §13.1b).
   * Absent plots exactly as the drawing looks, which is the default: a table is
   * something a user opts into.
   */
  plotStyleTable?: string;
  /**
   * Which named PAGE SETUP this sheet issues under (added 2026-08-12).
   *
   * ⚠ A NAME rather than a copy of the settings, because the whole point of a
   * named setup is that changing "Issue set" changes every sheet that issues
   * under it. Forty sheets each holding their own copy is forty places to edit
   * and thirty-nine chances to miss one.
   *
   * ⚠ Absent means the drawing's own defaults, which is what every sheet drawn
   * before setups existed has and must keep.
   */
  pageSetup?: string;
  /**
   * This sheet's OWN plot settings — the conventional "Apply to Layout" (added
   * 2026-08-12).
   *
   * ⚠⚠ **These WIN over `pageSetup` when both are present**, and that is what
   * "apply" means: the drafter took a named setup, changed something, and said
   * keep it on this sheet. A named setup that overrode the change would make
   * the button a lie. Applying a named setup clears these, so a sheet is never
   * quietly issuing under something other than the name it displays.
   */
  settings?: PlotSettings;
  /** The sheet's own geometry, at 1:1 in paper units. */
  readonly space: EntitySpace;

  constructor(
    id: string,
    name: string,
    paper: PaperSize,
    /**
     * How the sheet's index bounds an entity. ⚠ `Drawing` passes its own, which
     * can see the style tables (a sheet's notes measured in their own text
     * style); a bare `Layout` falls back to `entityBounds`.
     */
    boundsOf?: (e: Entity) => Bounds,
  ) {
    this.id = id;
    this.name = name;
    this.paper = { ...paper };
    this.space = new EntitySpace(boundsOf);
  }
}

export interface ViewportEntityFields {
  readonly type: "viewport";
  /** The window's rectangle, in PAPER coordinates. */
  center: Point;
  width: number;
  height: number;
  /** The model-space point that appears at the window's centre. */
  target: Point;
  /**
   * PAPER units per MODEL unit. 1/4" = 1'-0" is 1:48, so 1/48.
   *
   * Stored as a ratio rather than as a "1:48" string because everything that
   * consumes it — the camera, annotative scaling (§8.8), PSLTSCALE (§7.2) — needs
   * the number, and one parse in one place beats a parse at every use.
   */
  scale: number;
  /**
   * A locked viewport refuses pan and zoom, so an accidental scroll cannot
   * destroy an established scale (§9). It is the single most common way a
   * finished sheet gets silently wrong.
   */
  locked: boolean;
  /** A viewport that is off draws its border but no model geometry. */
  on: boolean;
  /**
   * The DIRECTION this window looks from, and the style it draws in (spec.md §9,
   * §16.4, §16.7).
   *
   * ABSENT means the top view, which is what every viewport has always shown and
   * what §9 says an unassigned one shows — so no existing sheet changes, and a
   * drawing that never assigns a view writes no field about views. The same rule
   * §16.1's entity normal and §16.8's elevation follow.
   *
   * Stored BY VALUE, not as a named view's name, for the reason §16.4 gives about
   * its own UCS: a named view can be deleted or replaced, and a viewport holding a
   * dangling name would plot a sheet that silently reverted to a plan. Assigning a
   * view COPIES what it means.
   */
  view?: ViewportView;
  /**
   * §9's VPOVERRIDES — a per-viewport patch over the global layer table.
   *
   * ABSENT means "this window shows the layers the drawing says", which is what
   * every viewport did before it existed, so no existing sheet changes and a
   * drawing that overrides nothing writes no field. The same sparseness rule
   * `view` above and §16.1's normal follow.
   *
   * See `vpOverride.ts` for why it is a patch rather than a copy — §9 says so in
   * as many words, and a copy would plot last month's layer table.
   */
  layerOverrides?: LayerOverrideMap;
  /**
   * §9's NON-RECTANGULAR boundary: a closed loop in PAPER coordinates.
   *
   * "Boundaries may be circular or arbitrary polylines; model geometry is
   * clipped to that shape."
   *
   * ABSENT means the rectangle, which is what every viewport was, so no existing
   * sheet changes — the same sparseness rule `view` and `layerOverrides` follow.
   *
   * ⚠ **Stored BY VALUE, and `center`/`width`/`height` stay the loop's BOUNDING
   * BOX.** VPCLIP keeps the two in step. That is what lets the camera, the
   * culling and the plot scale go on reading the rectangle they always read — a
   * boundary changes what is SHOWN, not where the window looks — and it is the
   * reason this is a small feature rather than a second geometry model.
   *
   * By value rather than as a reference to the boundary ENTITY, which §9's own
   * note reached for. §7.5's XCLIP settled the same question the same way: a
   * pointer would leave a viewport that draws nothing when the polyline is
   * erased, and the editing story a reference buys is bought instead by the
   * viewport's own GRIPS, which sit on this loop's vertices.
   */
  boundary?: Point[];
}

/**
 * What a viewport looks from, and how it draws (spec.md §9's last paragraph).
 *
 * §9: "View direction, projection and visual style are viewport properties too,
 * set in one step by assigning a named view."
 *
 * ⚠ **There is no ROLL, and that is §16.5's rule rather than an omission.** A
 * projection goes on the sheet UPRIGHT: "nobody wants a rolled elevation because
 * the camera happened to be tipped when they ran it", which is exactly why the
 * roll does not reach §16.14's FLATSHOT either. A viewport is a projection on a
 * sheet, so it inherits that principle rather than restating it — and a view saved
 * from a free orbit assigns its direction here with the roll dropped.
 *
 * ⚠ **PROJECTION — parallel versus perspective — is not here either**, because a
 * `NamedView` does not carry it: §16.4 lists it among what a view stores and
 * `ViewCamera` has no such field, so "in one step" sets the two properties that
 * exist. A perspective viewport is a plotting decision nobody has asked for and
 * would be the first thing on a sheet that is not a measurable projection.
 */
export interface ViewportView {
  /** Radians about world Z — §16.4's angles, as a named view stores them. */
  azimuth: number;
  /** Radians from the XY plane, positive above. */
  elevation: number;
  /**
   * §16.7's style for THIS window. Absent means Wireframe, which is what a
   * viewport has always drawn.
   */
  visualStyle?: VisualStyle;
}

export const makeViewportFields = (
  center: Point,
  width: number,
  height: number,
  opts: {
    target?: Point;
    scale?: number;
    locked?: boolean;
    on?: boolean;
    view?: ViewportView;
    layerOverrides?: LayerOverrideMap;
    boundary?: readonly Point[];
  } = {},
): ViewportEntityFields => ({
  type: "viewport",
  center: { ...center },
  width: Math.abs(width),
  height: Math.abs(height),
  target: opts.target ? { ...opts.target } : { x: 0, y: 0 },
  scale: opts.scale ?? 1,
  locked: opts.locked ?? false,
  on: opts.on ?? true,
  // Sparse: a viewport with no view assigned carries no field at all, so a plan
  // sheet's file is byte-identical to what it was.
  ...(opts.view ? { view: { ...opts.view } } : {}),
  ...(opts.layerOverrides && Object.keys(opts.layerOverrides).length
    ? { layerOverrides: { ...opts.layerOverrides } }
    : {}),
  // Three points or there is no region to be inside of — the same threshold
  // §7.5's `isUsableLoop` applies, and a shorter one stored would make every
  // consumer below decide separately what to do with it.
  ...(opts.boundary && opts.boundary.length >= 3
    ? { boundary: opts.boundary.map((p) => ({ x: p.x, y: p.y })) }
    : {}),
});

/**
 * The window's shape in PAPER coordinates: §9's boundary, or the rectangle's own
 * four corners.
 *
 * ONE accessor, because the frame, the clip, the hit test, the grips, the
 * plotter and §9's space activation all have to agree about what "inside this
 * window" means — and a rectangle is a loop, so there is no second case for any
 * of them to get wrong.
 */
export function viewportLoop(v: ViewportEntityFields): Point[] {
  if (v.boundary && v.boundary.length >= 3) return v.boundary;
  const r = viewportRect(v);
  return [
    { x: r.minX, y: r.minY },
    { x: r.maxX, y: r.minY },
    { x: r.maxX, y: r.maxY },
    { x: r.minX, y: r.maxY },
  ];
}

/** Is this window a plain rectangle — what every viewport was before §9's boundary? */
export const isRectangularViewport = (v: ViewportEntityFields): boolean =>
  !v.boundary || v.boundary.length < 3;

/**
 * Is this paper point inside the window?
 *
 * Through the LOOP rather than the rectangle, so a click in the corner a
 * circular window does not cover falls through to the sheet — which is what
 * "model geometry is clipped to that shape" has to mean for the pointer as well
 * as for the ink.
 */
export function insideViewportLoop(v: ViewportEntityFields, p: Point): boolean {
  return pointInLoop(p, viewportLoop(v));
}

/**
 * The window's AREA in paper units — the shoelace formula, unsigned.
 *
 * Used to decide which of two overlapping windows a click means (§9's space
 * activation picks the smallest). The rectangle's `width × height` would be the
 * wrong number for a circular window drawn inside a big rectangular one.
 */
export function viewportArea(v: ViewportEntityFields): number {
  return loopArea(viewportLoop(v));
}

/**
 * A closed loop's unsigned area — the shoelace formula.
 *
 * Exported because VPCLIP needs it to REFUSE a boundary, and the refusal has to
 * use the same number the window is later measured by: a loop with three points
 * and no area passes every count-based test and is a window with no inside.
 */
export function loopArea(loop: readonly Point[]): number {
  /**
   * ⚠⚠ **Measured ABOUT THE LOOP'S FIRST POINT, and that is not a refinement —
   * without it this returns ZERO for real drawings.**
   *
   * The shoelace term multiplies two coordinates together. On a survey grid,
   * where every coordinate is near 1e6, those products are ~1e12, and the area
   * of a small shape is the difference between huge nearly-equal numbers. A
   * double has about sixteen digits and they are all consumed by the offset:
   *
   * | shape            | true | this function, before |
   * |------------------|------|-----------------------|
   * | 10 wide at 1e8   | 100  | 100        (fine)     |
   * | 0.1 wide at 1e6  | 0.01 | out by 0.1%           |
   * | 1 mm at 1e6      | 1e-6 | out by 120x           |
   * | 1 cm at 1e7      | 1e-4 | **0**                 |
   * | 1 unit at 1e9    | 1    | **0**                 |
   *
   * Green's theorem is translation-invariant in exact arithmetic and is not in
   * doubles. Subtracting the first point costs one subtraction per term and
   * makes the products the size of the SHAPE rather than of its position.
   *
   * Found by the geometry-kernel session hitting the identical defect in their
   * own `loopArea` while diagnosing a union that returned no area — then saying
   * so, rather than only fixing their side. Draft's copy was independently
   * written and independently wrong.
   */
  if (loop.length < 3) return 0;
  const o = loop[0]!;
  let twice = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    twice += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
  }
  return Math.abs(twice) / 2;
}

/**
 * Is this viewport a plain PLAN — the only thing viewports did before §9's camera?
 *
 * A named predicate rather than `!v.view` at four call sites, because the renderer,
 * the plotter, the culling and the properties surface each have to make the same
 * branch, and "absent means the top view" is the fact they must not disagree about.
 */
export const isPlanViewport = (v: ViewportEntityFields): boolean => !v.view;

/** The viewport's rectangle in paper coordinates. */
export function viewportRect(v: ViewportEntityFields): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  return {
    minX: v.center.x - v.width / 2,
    minY: v.center.y - v.height / 2,
    maxX: v.center.x + v.width / 2,
    maxY: v.center.y + v.height / 2,
  };
}

/**
 * The model-space region a viewport shows.
 *
 * Its size is the paper window divided by the scale — a 6"-wide window at 1:48
 * shows 288 model inches — which is the whole of what "scale" means here, and
 * the reason the number is stored rather than a label.
 */
export function viewportModelBounds(v: ViewportEntityFields): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const w = v.scale > 0 ? v.width / v.scale : v.width;
  const h = v.scale > 0 ? v.height / v.scale : v.height;
  return {
    minX: v.target.x - w / 2,
    minY: v.target.y - h / 2,
    maxX: v.target.x + w / 2,
    maxY: v.target.y + h / 2,
  };
}

/**
 * The scales a chooser offers, largest first (spec.md §8.8, §9).
 *
 * ⚠ **A LIST is not a restriction.** `parseScale` still takes anything a drafter
 * types, and `CANNOSCALE` and `VPSCALE` still ask for it — this is what a
 * dropdown puts in front of somebody who does not want to type. A scale outside
 * the list stays perfectly legal, and any surface offering these has to show the
 * current one even when it is not among them, or the control lies about the
 * drawing.
 *
 * ⚠ **Ratios rather than notations, and ONE list for metric and imperial.** A
 * ratio is what the model actually stores (§9's convention: paper units per model
 * unit), and the imperial architectural scales ARE ratios — 1/4" = 1'-0" is 1:48.
 * Listing both notations would be two names for one number and a chance for them
 * to disagree; `formatScale` decides how each is written, in one place.
 *
 * The imperial ratios are here on purpose: 1:12, 1:24, 1:48, 1:96 and 1:192 are
 * 1", 1/2", 1/4", 1/8" and 1/16" to the foot, which is most of an architectural
 * drawing set and none of them is a round metric number.
 */
export interface StandardScale {
  /** Paper units per model unit — what the model stores (§9's convention). */
  ratio: number;
  /**
   * How an IMPERIAL drafter says it, when this scale is one of theirs.
   *
   * ⚠ **Carried per entry rather than derived, because the ratio alone cannot
   * tell you.** 1:2 is a metric reduction AND it is 6" = 1'-0"; 1:4 is 3" = 1'-0"
   * and no metric scale at all. A function guessing from the number would have to
   * decide which 1:2 is, and it would be wrong for half the offices using it. The
   * table says, once.
   */
  imperial?: string;
  /**
   * True for the round metric reductions.
   *
   * ⚠ **Not simply "no imperial name"**: the enlargements and full size belong to
   * NEITHER system — 2:1 is 2:1 in every office — and they head the list whichever
   * units a drawing is in. Three states, so two flags rather than one.
   */
  metric?: boolean;
}

/** Which system a drawing's units belong to (spec.md §8.1). */
export function scaleSystemOf(baseUnit: BaseUnit): "imperial" | "metric" {
  // ⚠ `unitless` reads as METRIC, and it is a real choice rather than a default
  // falling out: a unitless drawing has no feet in it, and the ratios are the
  // notation that does not presume any. It is also Draft's own default sheet
  // arithmetic (§13.1a plots at 72 points per paper unit).
  return baseUnit === "inches" || baseUnit === "feet" ? "imperial" : "metric";
}

export const STANDARD_SCALES: readonly StandardScale[] = [
  // Enlargements, for details. Unitless in both systems.
  { ratio: 10 },
  { ratio: 5 },
  { ratio: 2 },
  { ratio: 1 },
  // Metric reductions. Their ratio IS how a metric drafter writes them, so they
  // carry no second name.
  { ratio: 1 / 2, metric: true },
  { ratio: 1 / 5, metric: true },
  { ratio: 1 / 10, metric: true },
  { ratio: 1 / 20, metric: true },
  { ratio: 1 / 25, metric: true },
  { ratio: 1 / 50, metric: true },
  { ratio: 1 / 100, metric: true },
  { ratio: 1 / 200, metric: true },
  { ratio: 1 / 500, metric: true },
  { ratio: 1 / 1000, metric: true },
  // Imperial ARCHITECTURAL: inches of paper to a foot of model, so the ratio is
  // 12 ÷ inches. None of these is a round metric number, which is why they need
  // to be here at all.
  { ratio: 1 / 4, imperial: '3" = 1\'-0"' },
  { ratio: 1 / 8, imperial: '1 1/2" = 1\'-0"' },
  { ratio: 1 / 12, imperial: '1" = 1\'-0"' },
  { ratio: 1 / 16, imperial: '3/4" = 1\'-0"' },
  { ratio: 1 / 24, imperial: '1/2" = 1\'-0"' },
  { ratio: 1 / 32, imperial: '3/8" = 1\'-0"' },
  { ratio: 1 / 48, imperial: '1/4" = 1\'-0"' },
  { ratio: 1 / 64, imperial: '3/16" = 1\'-0"' },
  { ratio: 1 / 96, imperial: '1/8" = 1\'-0"' },
  { ratio: 1 / 128, imperial: '3/32" = 1\'-0"' },
  { ratio: 1 / 192, imperial: '1/16" = 1\'-0"' },
  { ratio: 1 / 384, imperial: '1/32" = 1\'-0"' },
  // Imperial ENGINEERING: one inch to N feet, so the ratio is 12N. A site plan
  // and a drainage layout are drawn at these and at nothing else.
  { ratio: 1 / 120, imperial: '1" = 10\'' },
  { ratio: 1 / 240, imperial: '1" = 20\'' },
  { ratio: 1 / 360, imperial: '1" = 30\'' },
  { ratio: 1 / 480, imperial: '1" = 40\'' },
  { ratio: 1 / 600, imperial: '1" = 50\'' },
  { ratio: 1 / 720, imperial: '1" = 60\'' },
  { ratio: 1 / 1200, imperial: '1" = 100\'' },
].sort((a, b) => b.ratio - a.ratio);

/**
 * What a scale CHOOSER calls a scale — imperial notation where there is one.
 *
 * ⚠ **This DIVERGES from `formatScale`, deliberately and by decision.**
 * Everything that reports a scale in a sentence — `VPSCALE`, the plot report,
 * §9's sheet-tab rows, `LAYOUT Fit` — prints the RATIO, because that is what the
 * model stores and one convention across those surfaces is what §9's scale rule
 * exists to protect. A chooser is the one place the other name is worth more: an
 * imperial drafter picks "1/4 inch" and has no reason to translate it first.
 *
 * ⚠ **So the two can disagree on screen**, and that is the known cost: the
 * properties bar can read `1/4" = 1'-0"` while the plot report says `1:48` about
 * the same number. What keeps it honest is that `parseScale` accepts BOTH
 * notations, so the two names are interchangeable everywhere a scale is typed —
 * and any control using this should keep the ratio within reach (a hover hint
 * will do).
 */
export function scaleLabel(ratio: number): string {
  const known = STANDARD_SCALES.find((s) => s.ratio === ratio);
  return known?.imperial ?? formatScale(ratio);
}

/**
 * The standard scales, ordered for a drawing in `system` (spec.md §8.1, §8.8).
 *
 * ⚠ **The drafter's OWN system first**, as requested: an imperial office
 * scrolling past ten metric ratios to reach 1/4" = 1'-0" is being made to pay for
 * a list that is mostly not theirs, and the reverse is just as true. The other
 * system follows rather than being dropped — a metric detail on an imperial set
 * is ordinary, and §9's viewports have always accepted any ratio.
 *
 * ⚠ **The enlargements and full size come FIRST in both**, because they belong to
 * neither: 2:1 is 2:1 in every office. Ordering them into one camp would put a
 * detail scale halfway down the list for half the world.
 *
 * Within each group, largest first — the order a drawing set runs in.
 */
export function scalesForSystem(system: "imperial" | "metric"): StandardScale[] {
  const universal = STANDARD_SCALES.filter((s) => !s.imperial && !s.metric);
  const imperial = STANDARD_SCALES.filter((s) => s.imperial);
  const metric = STANDARD_SCALES.filter((s) => s.metric);
  return system === "imperial"
    ? [...universal, ...imperial, ...metric]
    : [...universal, ...metric, ...imperial];
}

/**
 * The listed scales, with the drawing's own folded in when it is not one of them.
 *
 * ⚠ **A scale outside the list is not an error**, it is a drafter who typed
 * `CANNOSCALE 1:37`. Dropping it would make the control show a scale the drawing
 * is not at — and the next change would silently commit that lie.
 */
export function scaleOptions(current: number, system: "imperial" | "metric"): number[] {
  const listed = scalesForSystem(system).map((s) => s.ratio);
  // ⚠ Compared by the NUMBER, not by the formatted string: two ratios that print
  // the same to four places are still two different sizes on paper.
  if (listed.some((s) => s === current)) return listed;
  // ⚠ An unlisted scale goes at the FRONT rather than in sorted position, because
  // the list is no longer sorted overall — it is grouped by system, and dropping
  // a stray ratio into the middle of the imperial block by size would put it
  // somewhere nobody would look for it. First is where the drafter's own choice
  // belongs anyway.
  return [current, ...listed];
}

/**
 * Parse the drafting notations for a scale into a ratio.
 *
 * `1:48`, `1/48`, `1/4"=1'-0"` and a bare `0.02083` all mean the same thing, and
 * a drafter will type whichever their office uses. Returns null rather than
 * guessing — a mis-parsed scale is a sheet that plots at the wrong size, which
 * is not discovered until it is printed.
 */
export function parseScale(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;

  // `1/4"=1'-0"` and friends: a length on paper equalling a length in the model.
  const eq = s.indexOf("=");
  if (eq > 0) {
    const paper = parseInchLength(s.slice(0, eq));
    const model = parseInchLength(s.slice(eq + 1));
    if (paper === null || model === null || !(model > 0)) return null;
    return paper / model;
  }

  const ratio = /^(\d+(?:\.\d+)?)[:/](\d+(?:\.\d+)?)$/.exec(s);
  if (ratio) {
    const denominator = Number(ratio[2]);
    return denominator > 0 ? Number(ratio[1]) / denominator : null;
  }

  const plain = Number(s);
  return Number.isFinite(plain) && plain > 0 ? plain : null;
}

/** A length in inches, accepting feet and inch marks and simple fractions. */
function parseInchLength(raw: string): number | null {
  const s = raw.replace(/[″"]/g, '"').replace(/[′']/g, "'");
  const feet = /^(\d+(?:\.\d+)?)'(?:-?(.*))?$/.exec(s);
  if (feet) {
    const rest = feet[2] ? parseInchLength(feet[2]) : 0;
    if (rest === null) return null;
    return Number(feet[1]) * 12 + rest;
  }
  const body = s.endsWith('"') ? s.slice(0, -1) : s;
  if (!body) return 0;
  const fraction = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(body);
  if (fraction) {
    const d = Number(fraction[2]);
    return d > 0 ? Number(fraction[1]) / d : null;
  }
  const n = Number(body);
  return Number.isFinite(n) ? n : null;
}

/** `1:48`, for display. */
export function formatScale(ratio: number): string {
  if (!(ratio > 0)) return "1:1";
  if (ratio >= 1) {
    const n = ratio;
    return Number.isInteger(n) ? `${n}:1` : `${n.toFixed(4)}:1`;
  }
  const denominator = 1 / ratio;
  return Number.isInteger(Math.round(denominator * 1e6) / 1e6)
    ? `1:${Math.round(denominator)}`
    : `1:${denominator.toFixed(4)}`;
}
