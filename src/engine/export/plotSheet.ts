import { compose, fromTRS, applyToPoint, type Mat } from "../geometry/mat";
import { thicknessPlanPaths } from "../scene/project";
import { resolveAppearance, resolveOwners } from "../scene/appearance";
import { layerVisible } from "../scene/layer";
import { applyPlotStyle, grayColor, styleFor } from "../scene/plotStyle";
import {
  PLOT_HAIRLINE_POINTS,
  noMargins,
  printableRect,
  type PlotInk,
  type PlotMargins,
} from "../../ui/common/plotDialogModel";
import { sheetMargins, sheetPenTable } from "../scene/plotPresets";
import { dashArrayFor } from "../scene/linetype";
import { viewportLoop, viewportModelBounds } from "../scene/layout";
import {
  viewportFrame,
  viewportLinework,
  viewportTargetInView,
} from "../render/viewportProjection";
import { frozenInViewport, lookupInViewport, type LayerLookup } from "../scene/vpOverride";
import { ModelSheet } from "../scene/modelSheet";
import { plotPrimitives, type PlotContext, type PlotPrimitive } from "./plotGeometry";
import type { Drawing } from "../scene/drawing";
import type { Entity } from "../scene/entity";
import type { Layout } from "../scene/layout";
import type { Point } from "../geometry/vec";
import type { Bounds } from "../viewport/camera";

/**
 * Every decision a plot makes, once, for any renderer (spec.md §13.1a).
 *
 * This is the walk that used to live inside `plotPdf.ts`: which entities reach
 * the paper, what colour and weight each one resolves to, where a viewport's
 * model geometry lands and what it is clipped to. **None of it is about PDF**,
 * and §14's gap 4 needs the same answers painted to a canvas — so the seam is a
 * SINK, and the PDF writer and the preview canvas are two consumers of one set
 * of decisions rather than two implementations of the same rules.
 *
 * ⚠ **A second copy would not fail; it would DRIFT**, and the drift would be a
 * preview that shows a sheet the plotter does not write. That is worse than no
 * preview at all, because it is believed.
 *
 * What a sink still owns is its own device: units, text metrics, how a clip is
 * expressed, and what "paper" is coloured. What it must never own is which
 * entity is plotted or what it looks like.
 */

/**
 * A renderer the plot walk hands finished primitives to.
 *
 * ⚠ **Everything arrives in PAPER units** — the layout's own coordinates, at
 * 1:1, with a viewport's model geometry already transformed onto the sheet. A
 * sink converts paper to its own device and does nothing else to the geometry.
 * The one exception is `lineweight`, which stays in MILLIMETRES: §7.3 makes a
 * lineweight a physical width that does not scale with the drawing, which is the
 * whole reason it is not a world length.
 */
export interface PlotSink {
  /** One primitive, in paper units, with its final colour already resolved. */
  draw(primitive: PlotPrimitive): void;
  /**
   * Restrict drawing to a closed loop in paper units (§9's viewport window).
   *
   * A real clip rather than a cull: an entity straddling the frame would plot
   * whole and spill across the sheet, which is the one way a plot can be
   * catastrophically wrong while looking almost right.
   */
  pushClip(loop: readonly Point[]): void;
  popClip(): void;
}

/** A rectangle of paper, in the layout's own units. */
export interface PaperRect {
  min: Point;
  max: Point;
}

/** The whole of a layout's sheet. */
export function sheetRect(layout: Layout): PaperRect {
  return { min: { x: 0, y: 0 }, max: { x: layout.paper.width, y: layout.paper.height } };
}

/**
 * What will actually be on the page: a picked WINDOW, or the whole sheet.
 *
 * ⚠ **A window is a smaller PAGE, not a mask.** §13.1a plots a layout at its
 * true paper size, and a windowed plot keeps that promise about a smaller piece
 * of paper — the geometry inside is at exactly the scale it was, and a scale
 * rule still measures it. What it is NOT is a fit-to-page of the region, which
 * is the approximation §13.1a refuses for model space and would refuse here for
 * the same reason.
 */
export function plotPageRect(layout: Layout, window?: PaperRect): PaperRect {
  if (!window) return sheetRect(layout);
  // Normalised, because two picked corners arrive in whatever order the drafter
  // dragged them and a negative page is not a page.
  return {
    min: { x: Math.min(window.min.x, window.max.x), y: Math.min(window.min.y, window.max.y) },
    max: { x: Math.max(window.min.x, window.max.x), y: Math.max(window.min.y, window.max.y) },
  };
}

export interface PlotSheetOptions {
  /**
   * §13.1b's INK (added 2026-10-06): COLOUR leaves every colour alone, GREY
   * plots each as its luminance (`grayColor`), MONO plots each black. Absent is
   * COLOUR. ⚠ It replaced a `monochrome` boolean, and a caller holding a
   * settings record reads it with `plotInkOf` — never from `monochrome`.
   */
  ink?: PlotInk;
  /**
   * Plot lineweights at all (added 2026-10-06). Absent is TRUE. FALSE plots
   * every stroke at the hairline (`PLOT_HAIRLINE_POINTS`) — decided HERE so the
   * preview and the PDF agree; a sink must then not scale it (`plotPdf` and
   * the preview both drop `scaleLineweights` when this is false).
   */
  lineweights?: boolean;
  /**
   * The sheet's non-printing border (decided 2026-10-06: bleed means margins).
   *
   * ⚠⚠ **CLIPPED, not merely warned about.** A margin is where the paper does
   * not take ink, so a plot that put ink there would be a promise the printer
   * breaks unpredictably — some drivers shrink the page to fit it, which is the
   * silent rescale this whole surface refuses. Clipping makes the PDF what the
   * printer will produce, and `plotReport` counts what was cut so a title block
   * laid past the border is SAID rather than lost.
   */
  margins?: PlotMargins;
  /**
   * §7.5b's underlay pages, already rasterised and encoded by the caller.
   *
   * ⚠ Passed straight through to `PlotContext`. This module decides WHERE a page
   * lands and never what is in it — rasterising needs a PDF reader and a canvas,
   * neither of which `engine/` may have.
   */
  underlayImage?: PlotContext["underlayImage"];
  /**
   * How many POINTS one paper unit is — how physically big the sheet is.
   *
   * ⚠ **A plot decision, not a device one**, which is why it is here rather than
   * in the sink that happens to measure in points. It is what makes "this text
   * is too small to plot" the same answer for every renderer: see
   * `PLOT_MIN_TEXT_POINTS`.
   */
  pointsPerPaperUnit?: number;
  /**
   * §7.2's PLINEGEN. Absent is OFF, which is `DraftingSettings`' own default —
   * so a caller that does not pass it plots what an untouched drafter sees.
   */
  continuousPolylinePattern?: boolean;
}

/**
 * The three paper-side answers a settings record gives every renderer (added
 * 2026-10-06) — one shape, so the PDF, the preview and the printer each take
 * them the same way and `inkOptions` is the one place they are copied.
 */
export type PlotInkOptions = Pick<PlotSheetOptions, "ink" | "lineweights" | "margins">;

/** The ink answers out of a bag of options, writing no field it was not given. */
export const inkOptions = (o: PlotInkOptions): PlotInkOptions => ({
  ink: o.ink ?? "color",
  ...(o.lineweights === false ? { lineweights: false } : {}),
  ...(o.margins ? { margins: o.margins } : {}),
});

/** Points per inch. The PDF unit, and the reason paper sizes are in inches. */
export const POINTS_PER_INCH = 72;

/**
 * Below this, plotted text is a smudge and is dropped.
 *
 * ⚠ **Measured on the PAPER, never on the device**, and that distinction is the
 * whole reason this constant is in the walk. Asked of the output size instead, a
 * preview would grow the text past the threshold as the drafter zoomed in — and
 * show, at 400%, a title-block note that the PDF does not contain. **A preview
 * that disagrees with the plot is worse than no preview**, because it is
 * believed.
 */
export const PLOT_MIN_TEXT_POINTS = 1;

/**
 * A lineweight in millimetres as a plotted stroke width in POINTS.
 *
 * Shared rather than per-renderer because the hairline rule is a plot decision:
 * a zero-width line means "the thinnest the device can draw" (§7.3), which
 * renders differently on every printer, so it is given a real width instead. A
 * preview drawing 0 px where the plot draws a hairline would show a drawing with
 * lines missing.
 */
export function strokeWidthPoints(mm: number): number {
  const points = (mm / 25.4) * POINTS_PER_INCH;
  // ⚠ The hairline is ONE constant shared with "lineweights OFF" (decided
  // 2026-10-06): OFF means every line at exactly this width.
  return points > 0.05 ? points : PLOT_HAIRLINE_POINTS;
}

/**
 * How far a plotted curve may depart from the true one, in POINTS.
 *
 * ⚠ **PHYSICAL, and it was not.** The tolerance was `0.25 / lengthScale` — a
 * quarter of a PAPER UNIT of sagitta — which is a quarter of a millimetre on a
 * metric sheet and a quarter of an INCH on an imperial one. A 6-inch circle
 * plotted from an inch drawing came out a visible DODECAGON, and the same
 * drawing in millimetres came out smooth: **curve quality depended on which
 * unit the drafter had chosen**, which is not a decision anybody made.
 *
 * The screen's own tolerance is a third of a screen PIXEL; a sheet has no
 * pixels, so the analogous unit is the point. A quarter of a point is about two
 * dots on a 600 dpi printer.
 *
 * ⚠ **Found by LOOKING at §14 gap 4's preview**, not by a test — the plotter has
 * never had a reader before, and no assertion about a PDF's byte length notices
 * that a circle became a polygon.
 */
export const PLOT_CURVE_TOLERANCE_POINTS = 0.25;

/**
 * The shortest whole linetype pattern that still reads as one, in POINTS.
 *
 * ⚠ **Three quarters of a point is one screen pixel at 96 dpi**, which is the
 * threshold the monitor has always used — so a pattern that survives on screen
 * survives on paper, and the two surfaces agree about what "too small to draw"
 * means. Below it a dash cycle is a smudge, and §7.2's degenerate rule prefers
 * an honest solid line to a line that looks blank.
 */
export const PLOT_MIN_DASH_POINTS = 0.75;

/**
 * A primitive's geometry mapped onto the paper, and its ink decided.
 *
 * ⚠ **The plot matrices are TRANSLATE and SCALE only**, so a text's rotation
 * passes through untouched. A rotating viewport would have to turn it here, and
 * §9 has none — a window aims a camera, it does not spin the sheet.
 */
function onPaper(
  primitive: PlotPrimitive,
  matrix: Mat,
  lengthScale: number,
  inkMode: PlotInk,
  /** The smallest text that reaches the paper at all, in paper units. */
  minTextHeight: number,
  /** False plots every stroke at the hairline (decided 2026-10-06). */
  lineweights: boolean,
): PlotPrimitive | null {
  const at = (p: Point): Point => applyToPoint(matrix, p);
  // The INK is a plot decision (§13.1b), not a rendering one, so it is made
  // here and both renderers get the colour that will be on the paper. A sink
  // deciding it for itself is how a colour preview of a monochrome plot happens.
  const ink = (c: string): string =>
    inkMode === "mono" ? "#000000" : inkMode === "gray" ? grayColor(c) : c;

  if (primitive.kind === "stroke") {
    return {
      ...primitive,
      points: primitive.points.map(at),
      // Dash lengths are WORLD units and become paper ones; a zero-length dash
      // is dropped rather than passed on as a pattern that draws nothing.
      dashes: primitive.dashes.map((d) => d * lengthScale).filter((d) => d > 0),
      color: ink(primitive.color),
      // ⚠ 0 is the hairline: `strokeWidthPoints(0)` is `PLOT_HAIRLINE_POINTS`,
      // so OFF is "every line as thin as this plot ever draws one".
      ...(lineweights ? {} : { lineweight: 0 }),
    };
  }
  if (primitive.kind === "fill") {
    return {
      ...primitive,
      loops: primitive.loops.map((loop) => loop.map(at)),
      // ⚠⚠ A MASK is paper, not ink, so §13.1b's monochrome leaves it alone —
      // blackening it would plot a solid bar across the drawing it exists to
      // clean up. The same exemption §8.2's text mask has.
      color: primitive.mask ? primitive.color : ink(primitive.color),
      ...(primitive.gradient
        ? {
            gradient: {
              ...primitive.gradient,
              color1: ink(primitive.gradient.color1),
              color2: ink(primitive.gradient.color2),
            },
          }
        : {}),
    };
  }
  if (primitive.kind === "raster") {
    return {
      ...primitive,
      at: at(primitive.at),
      // ⚠ ONE factor on `scale`, not a width and a height — `size` is the
      // page's own dimensions and `scale` is what puts them on the sheet, so
      // scaling the factor keeps `placedCorners` the only placement formula.
      // `lengthScale` is what the text height takes: a page 200 mm wide in the
      // model is 200 mm of PAPER at 1:1 and 4.2 mm at 1:48. The bytes are
      // untouched; what changes is how large they are printed.
      scale: primitive.scale * lengthScale,
      // ⚠⚠ MONOCHROME does not touch it, for the mask's reason one branch up.
      // §13.1b's monochrome is about INK; a scanned survey rendered as pure
      // black would be a solid rectangle over the drawing it exists to trace.
    };
  }
  if (primitive.kind !== "text") {
    // ⚠⚠ **THIS IS THE ONE THAT WAS ACTUALLY UNPROTECTED, and it is the worst
    // place for it.** Measured 2026-09-06: a fourth member shaped like
    // `PlotText` failed in all three sinks — their tails pass the primitive to
    // a function typed `PlotText`, and the discriminant refuses it — and
    // compiled CLEAN here, because this tail spreads the primitive into an
    // object literal instead.
    //
    // ⚠ And this function TRANSFORMS into paper space, so what fell through
    // would be returned untransformed: right shape, wrong place, wrong scale.
    // **That reads as a drawing mistake rather than a missing feature**, which
    // is the failure that gets blamed on the drafter. `null` drops it; the
    // compile error is what actually prevents it.
    const never: never = primitive;
    void never;
    return null;
  }
  const height = primitive.height * lengthScale;
  // ⚠ The wrap column travels with the height, in the same units, or a note
  // would wrap at its MODEL width on a sheet plotted at 1:48.
  const wrapWidth =
    primitive.wrapWidth === undefined ? undefined : primitive.wrapWidth * lengthScale;
  // Too small to be anything but a smudge on the paper — and dropped HERE, so
  // every renderer drops the same glyphs. Its mask goes with it: a white
  // rectangle where the text was suppressed would knock a hole in the drawing.
  if (!(height > minTextHeight)) return null;
  return {
    ...primitive,
    at: at(primitive.at),
    height,
    ...(wrapWidth === undefined ? {} : { wrapWidth }),
    color: ink(primitive.color),
  };
}

/**
 * Walk one layout, handing every primitive that reaches the paper to `sink`.
 *
 * Paper-space entities go on at 1:1. Each viewport's model geometry is
 * transformed by that window's own matrix and clipped to its shape.
 */
export function plotSheet(
  drawing: Drawing,
  layout: Layout,
  sink: PlotSink,
  options: PlotSheetOptions = {},
): void {
  const inkMode: PlotInk = options.ink ?? "color";
  const lineweights = options.lineweights !== false;
  const perPaperUnit = options.pointsPerPaperUnit ?? POINTS_PER_INCH;
  const minTextHeight = PLOT_MIN_TEXT_POINTS / perPaperUnit;
  /** The curve tolerance in PAPER units — a physical length, not a fraction. */
  const curveTolerance = PLOT_CURVE_TOLERANCE_POINTS / perPaperUnit;
  /**
   * The shortest linetype pattern that can still read, in PAPER units.
   *
   * ⚠ **The same shape as `curveTolerance` directly above, and for the same
   * reason.** `dashArrayFor`'s degenerate guard was comparing against the
   * literal 1 — one screen pixel on the monitor, one DRAWING UNIT here — so
   * `Dashed`, `Hidden` and `Dot` plotted solid at LTSCALE 1 while the screen
   * drew them dashed.
   */
  const minDash = PLOT_MIN_DASH_POINTS / perPaperUnit;
  /** One primitive onto the paper and into the sink, if it survives the trip. */
  const emit = (primitive: PlotPrimitive, matrix: Mat, lengthScale: number): void => {
    const paper = onPaper(primitive, matrix, lengthScale, inkMode, minTextHeight, lineweights);
    if (paper) sink.draw(paper);
  };

  const defaults = { color: "#000000", lineweight: 0.25 };
  // §9's VPOVERRIDES reach the PLOT through the same accessor the screen uses,
  // because a sheet that plotted the drawing's layer table while the monitor
  // showed the viewport's patched one would be wrong in the one way a plot must
  // never be — wrong on paper and right on screen.
  const appearance = (
    e: Entity,
    fromBlock?: ReturnType<typeof resolveAppearance>,
    layerOf: LayerLookup = (id) => drawing.layer(id),
  ) => resolveAppearance(e, layerOf(e.layerId), defaults, fromBlock);

  /**
   * The ONE pen table this sheet plots through (spec.md §13.1b) — its own, its
   * preset's or the drawing's default, of exactly one kind (decided 2026-10-06).
   * ⚠ `sheetPenTable` is the resolution order, shared with every surface that
   * SAYS which table a sheet uses; reading `layout.plotStyleTable` here as
   * before would plot a different table from the one the dialog names.
   */
  const table = sheetPenTable(drawing, layout).table;

  /**
   * ⚠⚠ **A MODEL-SPACE plot** (added 2026-10-06) — see `ModelSheet`. Its
   * viewports are the edge of the plot rather than objects on a layer, and its
   * annotative objects are sized at the drawing's own annotation scale, which
   * is what model space shows; `null` for every drawn sheet, which is
   * untouched by this. ⚠ Declared before `walkSheet` is CALLED, below.
   */
  const model = layout instanceof ModelSheet ? layout : null;

  /**
   * The paper-side pass: §7.1's ByLayer resolution runs first, then this.
   * Returns null when the object must not be plotted at all — either because
   * its layer is non-plottable, or because its style says so.
   */
  const forPlot = (
    e: Entity,
    look: ReturnType<typeof resolveAppearance>,
    layerOf: LayerLookup = (id) => drawing.layer(id),
  ) => {
    const layer = layerOf(e.layerId);
    // Layer plottability is a property of the drawing's STRUCTURE; a plot style
    // is a property of its presentation. Structure wins, and is checked first so
    // no style can resurrect a layer the user marked non-plottable (§13.1b).
    if (layer && !layer.plot) return null;
    // §13.1b's resolution order, most specific first: the ENTITY's own style,
    // then its layer's, then the table's default. The third argument has been
    // here since plot styles landed and was never passed — the entity had no
    // field to pass.
    // ⚠ A COLOUR table keys on `look.color` — the colour the object resolves
    // to, after ByLayer and ByBlock — and ignores the two names; a NAMED one
    // the reverse. `styleFor` is where that either/or lives.
    return applyPlotStyle(look, styleFor(table, look.color, layer?.plotStyle, e.plotStyle));
  };

  const plotEntities = (
    entities: Iterable<Entity>,
    matrix: Mat,
    lengthScale: number,
    ltscale: number,
    /**
     * The scale annotative entities are sized at (spec.md §8.8). The sheet's own
     * geometry is 1:1; a viewport's model geometry is at that viewport's scale,
     * which is what makes an annotative label plot the same size on paper from
     * every viewport it appears in.
     */
    annoScale = 1,
    /** §9's per-viewport layer patch. Absent is the drawing's own table. */
    layerOf: LayerLookup = (id) => drawing.layer(id),
    /**
     * ⚠⚠ **Where the paper ends, so §5.9's construction lines can be drawn.**
     * An XLINE is infinite and `plotGeometry` refuses to invent a length for
     * one, so without this it plotted NOTHING — a drafter's construction lines
     * were on screen and absent from every sheet, silently, with `plotReport`
     * counting no loss. The region was computed twice over already, for the
     * page rectangle and for the viewport cull; it was simply never handed on.
     */
    clip?: Bounds,
  ): void => {
    for (const source of entities) {
      // ANNOALLVISIBLE at the scale this pass is plotting AT (§8.8), which for a
      // viewport is that viewport's own — the plot is the one place where "an
      // annotative entity is hidden in a viewport whose scale it does not
      // support" has a consequence a drafter cannot undo by looking somewhere
      // else, so it has to ask the same question the screen did.
      if (!drawing.visibleAt(source, annoScale)) continue;
      const e = drawing.displayed(source, annoScale);
      const resolved = appearance(e, undefined, layerOf);
      const look = forPlot(e, resolved, layerOf);
      if (!look) continue;
      const primitives = plotPrimitives(e, {
        color: look.color,
        lineweight: look.lineweight,
        /**
         * §7.1's TRANSPARENCY onto the paper. ⚠ From `look`, the object the
         * colour and weight came from, so the sheet cannot resolve it
         * differently from the way the screen did — the one defect this whole
         * area keeps producing is the monitor and the paper disagreeing about
         * one entity.
         */
        transparency: look.transparency,
        // Dash lengths are world units; the plotter scales them like any length.
        // ⚠ The minimum is divided by `lengthScale` for the same reason the
        // tolerance below it is: the pattern is emitted in WORLD units and
        // multiplied onto paper later, so the threshold has to make the same
        // trip in reverse.
        dashes: dashArrayFor(
          look.linetype.pattern,
          ltscale,
          1,
          minDash / Math.max(lengthScale, 1e-6),
        ),
        blocks: (id) => drawing.block(id),
        /**
         * ⛔⛔ **The DRAWING's own hatch patterns, and the shipped table's unit
         * multiplier — both were missing here until 2026-09-24**, while the
         * screen (`entityRenderer`'s `drawHatch` call), the ghost preview
         * (`previewGeometry`) and the test fixture (`testPlotContext`) all
         * passed them. So a hatch naming a pattern the drawing defines plotted
         * the SHIPPED pattern of that name at library scale instead: the real
         * hero drawing's façade `NET` (the drawing's is `0.125` apart, the
         * shipped one `3.175`) drew 576 lines on screen and **22 on the sheet**.
         * *The fixture supplied the wiring the caller forgot*, so every plot
         * test that used it was green.
         */
        patternOf: (name) => drawing.patternDefinition(name),
        patternUnitScale: drawing.patternUnitScale,
        underlayImage: options.underlayImage,
        // ⚠ The VIEWPORT's scale, so a page is rasterised for the view it is
        // actually seen in rather than for the sheet as a whole.
        lengthScale,
        arrayItems: (e) => (e.type === "array" ? drawing.arrayItems(e) : []),
        clip,
        /**
         * ⚠⚠ **A block's contents resolve their OWN ink, as they do on screen.**
         * Without this the reference's colour, weight and dash pattern were
         * pushed onto every leaf, so a door block plotted entirely at the
         * reference's weight while the monitor drew its swing arc thin and its
         * leaf heavy. The child appearances were already in `flattenBlockRef`'s
         * output and were discarded one call short of the paper.
         *
         * ⚠ **The OWNERS are the ByBlock source** (§7.4) — the chain the screen
         * resolves through `resolveOwners` too, so a nested reference's ByBlock
         * parts take the INNER reference's colour on paper as they do on screen.
         *
         * ⚠ **It goes through `forPlot` too**, so a child on a non-plottable
         * layer stops being plotted. That check had never reached inside a block.
         * ⚠ Nor had OFF and FROZEN: §7.1's table says neither is visible, and a
         * part on one plotted while the screen — once it asked — did not draw it.
         * A layer-0 part is on its reference's layer by now (`flattenBlockRef`),
         * so layer 0's own state does not decide it.
         */
        inkOf: (child, owners) => {
          const childLayer = layerOf(child.layerId);
          if (childLayer && !layerVisible(childLayer, layerOf)) return null;
          const own = resolveOwners(owners, layerOf, defaults);
          const resolved = appearance(child, own, layerOf);
          const childLook = forPlot(child, resolved, layerOf);
          if (!childLook) return null;
          return {
            color: childLook.color,
            lineweight: childLook.lineweight,
            // ⚠ The CHILD's own, beside the child's colour and weight — a part
            // that overrides its reference's transparency must keep doing so
            // on paper, which is what §7.4 means by ByBlock being a default.
            transparency: childLook.transparency,
            dashes: dashArrayFor(
              childLook.linetype.pattern,
              ltscale,
              1,
              minDash / Math.max(lengthScale, 1e-6),
            ),
          };
        },
        dimStyle: (id) => drawing.dimStyle(id),
        dimStyleFor: (d) => drawing.dimStyleFor(d, annoScale),
        textStyle: (id) => drawing.textStyle(id),
        tableStyle: (id) => drawing.tableStyle(id),
        // §8.8, exactly as the dimension line above: THIS pass's scale, so an
        // annotative schedule plots the size it was set up to read at.
        tableStyleFor: (e) => drawing.tableStyleFor(e, annoScale),
        formatMeasurement: drawing.formatMeasurement,
        // Facet finer for geometry that will be plotted large: the tolerance is
        // a fixed distance ON THE PAPER, so a detail at 1:1 gets finer facets
        // than a site plan at 1:500 and both are smooth in the hand.
        tolerance: curveTolerance / Math.max(lengthScale, 1e-6),
        // §7.2's PLINEGEN, so the sheet restarts a dash where the screen does.
        continuousPolylinePattern: options.continuousPolylinePattern ?? false,
      });
      for (const primitive of primitives) emit(primitive, matrix, lengthScale);
      /**
       * §16.8's THICKNESS, on the paper (`plan.md` 4.10(b)).
       *
       * ⚠⚠ **From `source`, not from `e`** — the same reason the screen renderer
       * gives: `displayed()` has already spent the entity's plane, so the sweep
       * would compute as empty for everything that reaches here. The plane only
       * exists on the unprojected entity.
       *
       * ⚠ Empty for a flat entity, which is why the sheet looked right for as
       * long as every entity was flat: the sweep runs along world Z, straight at
       * the plan's camera, and projects onto the curve already plotted.
       *
       * ⚠⚠ It takes the entity's OWN resolved ink — `look`, the same object the
       * base curve used — because the screen does exactly that. The one defect
       * this whole area keeps producing is the sheet and the monitor disagreeing
       * about one entity, and giving the sweep any other appearance here would
       * be a fresh instance of it.
       */
      for (const span of thicknessPlanPaths(source, curveTolerance / Math.max(lengthScale, 1e-6))) {
        emit(
          {
            kind: "stroke",
            points: span,
            dashes: [],
            lineweight: look.lineweight,
            color: look.color,
            // ⚠ From `look` for the reason the comment above gives: the sweep
            // takes the entity's OWN resolved ink, and transparency is part of
            // it. This primitive bypasses `plotPrimitives`, so it is the one
            // place the stamp cannot reach.
            transparency: look.transparency,
          },
          matrix,
          lengthScale,
        );
      }
    }
  };

  /**
   * ⚠⚠ **The MARGIN clip goes on FIRST and comes off LAST**, around the sheet's
   * own geometry AND every viewport, so nothing reaches the paper past the
   * border — a viewport's own clip nests inside it and the two intersect.
   */
  // ⚠ The SHEET's own margins when the caller names none: a border is a fact
  // about the sheet (by decision, a non-printing border per sheet), so every caller
  // — EXPORT, a set, a script — honours it without having to know to ask.
  const margins = options.margins ?? sheetMargins(drawing, layout);
  const bordered = !noMargins(margins);
  if (bordered) {
    const r = printableRect(layout.paper.width, layout.paper.height, margins);
    sink.pushClip([
      { x: r.minX, y: r.minY },
      { x: r.maxX, y: r.minY },
      { x: r.maxX, y: r.maxY },
      { x: r.minX, y: r.maxY },
    ]);
  }
  walkSheet();
  if (bordered) sink.popClip();

  function walkSheet(): void {
  // The sheet's own geometry, at 1:1.
  // ⚠ A model sheet HAS none: its space holds only the viewports, and drawing
  // those would print a rectangle round every model plot.
  if (!model)
  // ⚠ **LTSCALE comes from the DRAWING and used to be hardcoded to 1 here.** The
  // screen honoured it and the plot did not, so a drafter who set a linetype
  // scale that made their hidden edges read on screen plotted a sheet where they
  // did not — in the one module this project cites for why two surfaces share a
  // walk. It is a drawing property now, so both sides read the same number.
  // ⚠⚠ **`ordered()`, not `all()`.** `all()` is the `Map`'s insertion order,
  // which the SCREEN never used — it painted out of the R-tree — so the two
  // surfaces disagreed about what covers what on every drawing big enough for
  // the tree to split. One comparator answers for both now (`drawOrder.ts`).
  plotEntities(
    layout.space.ordered(),
    fromTRS({ x: 0, y: 0 }, 0, 1),
    1,
    drawing.ltscale,
    1,
    undefined,
    // §5.9: a construction line on the SHEET is clipped to the sheet. The
    // rectangle is `sheetRect`'s, which this module already exports and the page
    // setup already uses — it was simply never handed to the geometry.
    { minX: 0, minY: 0, maxX: layout.paper.width, maxY: layout.paper.height },
  );

  // Then each viewport's model geometry, transformed and clipped.
  // ⚠ Ordered, because two overlapping viewports on one sheet is a real layout
  // (a detail window sitting on a plan) and which one is on top is the drafter's.
  for (const e of layout.space.ordered()) {
    if (e.type !== "viewport" || !e.on) continue;
    /**
     * The scale annotative objects are seen at through this window (§8.8):
     * the viewport's own on a sheet, the drawing's current one in a model plot.
     */
    const anno = model ? model.annotationScale : e.scale;
    /**
     * ⚠⚠ **The WINDOW's own visibility, which only the entities inside it were
     * being asked about.** The screen never reaches a viewport on a layer that
     * is off or frozen — `queryDisplayVisible` filters it out before anything is
     * drawn — while this loop asked only `e.on`. So a drafter who turned off the
     * layer holding a draft window saw a clean sheet and plotted one with that
     * window's whole model view printed on it.
     *
     * ⚠ **`drawing.visible`, the same predicate the screen uses**, rather than a
     * hand-rolled layer check: "is this on a visible layer" is one question, and
     * a second implementation of it here is how the two would drift apart again.
     */
    if (!drawing.visible(e)) continue;

    // §9's VPOVERRIDES for THIS window, built once for both branches below.
    const layerOf = lookupInViewport(e, (id) => drawing.layer(id));

    // Model → paper: scale about the target, then place at the window centre.
    const matrix = compose(
      fromTRS({ x: -e.target.x, y: -e.target.y }, 0, 1),
      compose(fromTRS({ x: 0, y: 0 }, 0, e.scale), fromTRS(e.center, 0, 1)),
    );

    // §9's LOOP, which is the rectangle's four corners for a plain window and
    // the boundary's own vertices for a clipped one — the same accessor the
    // screen clips through, so the sheet and the monitor cannot show different
    // shapes.
    sink.pushClip(viewportLoop(e));

    // §9's DIRECTED viewport plots PROJECTED LINEWORK, and it goes through the
    // very accessor the screen draws through (`viewportLinework`) so a sheet cannot
    // plot a different elevation from the one on the monitor. It also cannot be
    // culled by a 2D model box, for the reason the renderer gives: geometry above
    // and below the box projects into the window.
    const frame = viewportFrame(e);
    if (frame) {
      // ⚠ Its own matrix, because the linework arrives in VIEW coordinates and the
      // one above centres the window on `e.target` — a PLAN point. Subtracting the
      // target's own projection instead is the same correction `viewportCamera`
      // makes for the screen, and getting it wrong frames the sheet on a point the
      // drafter did not choose, further off the further the view is from a plan.
      // ⚠ A model plot of a 3D pane gives its centre in VIEW coordinates — the
      // pane's camera looks at a point with a height, which a plan `target`
      // cannot hold. See `ModelSheet.viewCentres`.
      const at = model?.viewCentres.get(e.id) ?? viewportTargetInView(e, frame);
      const viewMatrix = compose(
        fromTRS({ x: -at.x, y: -at.y }, 0, 1),
        compose(fromTRS({ x: 0, y: 0 }, 0, e.scale), fromTRS(e.center, 0, 1)),
      );
      // ⚠ Paint order inside a viewport is the MODEL's own, for the same reason
      // the sheet's is: the window shows the drawing, so it must show it stacked
      // the way the drawing is stacked.
      for (const source of drawing.modelSpace().ordered()) {
        if (source.type === "viewport" || !drawing.visible(source)) continue;
        if (!drawing.visibleAt(source, anno)) continue;
        if (frozenInViewport(e, source.layerId)) continue;
        const shown = drawing.displayed(source, anno);
        const look = forPlot(shown, appearance(shown, undefined, layerOf), layerOf);
        if (!look) continue;
        // The same physical tolerance the flat path uses — a §9 DIRECTED window
        // is still ink on the same sheet, and faceting one and not the other
        // would make an elevation coarser than the plan beside it.
        const tol = curveTolerance / Math.max(e.scale, 1e-6);
        for (const path of viewportLinework(shown, e, frame, tol)) {
          if (path.length < 2) continue;
          emit(
            {
              kind: "stroke",
              points: path,
              // ⚠ **THE THIRD CALL SITE, and the fix that added the other two
              // missed it.** §9's directed viewports emit their own projected
              // linework rather than going through `plotEntities`, so a drafter
              // with a linetype scale saw dashed hidden edges in an elevation on
              // screen and plotted them solid — while the plan viewport beside
              // it on the same sheet plotted them dashed. `plotLtscale.test.ts`
              // is the gate: no call site may hard-code this again.
              dashes: dashArrayFor(
                look.linetype.pattern,
                drawing.ltscale,
                1,
                minDash / Math.max(e.scale, 1e-6),
              ),
              lineweight: look.lineweight,
              color: look.color,
            },
            viewMatrix,
            e.scale,
          );
        }
      }
      sink.popClip();
      continue;
    }

    // Culled as well as clipped: the clip makes it CORRECT, the cull makes it
    // cheap, and a site plan in a small viewport should not emit the whole model.
    const region = viewportModelBounds(e);
    plotEntities(
      drawing.modelSpace().queryVisible(
        {
          selectable: () => true,
          // §9's VPOVERRIDES joins §8.8's annotative filter, and both are asked
          // through the SAME hook: "does this window show it" is one question
          // with two reasons it can be answered no.
          visible: (entity) =>
            drawing.visibleAt(entity, anno) && !frozenInViewport(e, entity.layerId),
          hits: () => false,
          touches: () => false,
        },
        region,
      ),
      matrix,
      e.scale,
      drawing.ltscale,
      // Annotative sizes come from THIS viewport's scale (§8.8), which is what
      // makes one label the same size on paper in a 1:50 detail and a 1:200 key
      // plan while its geometry is very different sizes in each. ⚠ A model plot
      // sizes them as model space shows them — `anno`.
      anno,
      layerOf,
      // §5.9 through a window: the model region this viewport shows, which is
      // the same rectangle the cull above already computed.
      region,
    );

    sink.popClip();
  }
  }
}
