import { visibleBounds, worldToScreen, type Bounds, type CameraState } from "../viewport/camera";
import { underlayPaint } from "./underlayRaster";
import { placedCorners } from "../scene/underlay";
import { imageCorners } from "../scene/image";
import { imagePaint, type ImagePaint } from "./imageRaster";
import type { ImageEntity, UnderlayEntity } from "../scene/entity";
import type { Point } from "../geometry/vec";
import { clipToBox as clipXLine } from "../geometry/xline";
import type { Drawing } from "../scene/drawing";
import type { Entity } from "../scene/entity";
import { ellipseOf, entityBounds, flatten, gripPoints, polylineSegments } from "../scene/entity";
import { thicknessPlanPaths } from "../scene/project";
import {
  ellipseSweep,
  ellipseTilt,
  majorRadius,
  minorRadius,
} from "../geometry/ellipse";
import { resolveAppearance, resolveOwners, type ResolvedAppearance } from "../scene/appearance";
import { layerVisible } from "../scene/layer";
import { effectiveTextStyle } from "../scene/textStyle";
import { drawnBlockParts, worldClipLoop } from "../scene/blockGeometry";
import { tableGridEntities, tableParts } from "../scene/tableGeometry";
import { frozenInViewport, lookupInViewport, type LayerLookup } from "../scene/vpOverride";
import { drawHatch } from "./hatchRenderer";
import { sameScale, scalesOf } from "../scene/annotative";
import {
  drawSheet,
  drawViewportFrame,
  viewportCamera,
  viewportCullBounds,
  viewportScreenRect,
  traceViewport,
} from "./layoutRenderer";
import { MODEL_SPACE, viewportLoop } from "../scene/layout";
import { sheetMargins } from "../scene/plotPresets";
import type { BaseUnit } from "../units/units";
import {
  viewportFrame,
  viewportLinework,
} from "./viewportProjection";
import { gripRoles } from "../geometry/gripEdit";
import { componentGripPillText, worldComponentGrips } from "../scene/worldComponentGrips";
import { isHotGrip, type GripTarget } from "../geometry/gripPick";
import { drawGrid, type GridColors, type GridParts, type GridStyle } from "./grid";
import { dashArrayFor, lineweightToPixels } from "../scene/linetype";
import { drawText } from "./textRenderer";
import { drawDimension } from "./dimensionRenderer";
import { selectionHighlightPasses } from "./selectionHighlight";
import { dimensionGeometry, measurementKind } from "../dimension/geometry";

/**
 * Draws committed geometry onto the static layer, and selection/grips onto the
 * dynamic layer.
 *
 * Only entities intersecting the view are drawn — the R-tree does the culling, so
 * cost scales with what is on screen rather than with drawing size. That is the
 * whole reason Canvas 2D is sufficient here (plan.md §2 A3).
 */
export interface RenderColors {
  /** Fallback when a layer lookup fails. */
  defaultStroke: string;
  /**
   * The highlight of EVERY selection — a noun-verb one and a command's pending
   * pick alike (`selectionHighlight.ts`). ⚠ There was a `pending` colour beside
   * it, grey, for the second; it is gone rather than unused, so the two looks
   * cannot be brought back apart by one caller passing it.
   */
  selection: string;
  /** A grip at rest (§6.11). `--grip` / GRIPCOLOR — never the accent. */
  grip: string;
  /** The hot grip's fill. `--grip-hot` — never `--danger`. */
  gripHot: string;
  /** The ring around a hovered grip. `--grip-hover` — never `--danger`. */
  gripHover: string;
  /**
   * What §8.2's background mask is filled with — "matching the viewport
   * background".
   *
   * On screen that is the canvas; inside a §9 viewport on a sheet it is the
   * PAPER, and on a plot it is the paper too. Which is why it travels with the
   * colours rather than being read from the theme by the text renderer: the
   * answer is a property of the surface being drawn on, and only the caller
   * knows which surface that is.
   *
   * Optional, and its absence means "no background to match" — the mask is then
   * skipped rather than guessed at.
   */
  canvasBackground?: string;
  /** Layout only (spec.md §9): the sheet, its edge, and a viewport frame. */
  sheet?: string;
  sheetEdge?: string;
  sheetShadow?: string;
  /**
   * §13.1's printable area — where the plot actually stops.
   *
   * A sheet is not printable to its own edge, and a drafter putting a title
   * block against the paper's edge has no way to know that from a plain white
   * rectangle. `drawSheet`'s docstring promised this line long before anything
   * drew it.
   */
  sheetMargin?: string;
  /**
   * What §7.1's `BY_BACKGROUND` resolves to ON PAPER — black.
   *
   * Not `defaultStroke`, which is the dark canvas's: the same drawing is drawn
   * on two backgrounds, and the default layer has to read on both.
   */
  sheetInk?: string;
  viewportFrame?: string;
  /** The frame of §9's ACTIVATED viewport, which reads as a mode. */
  viewportActive?: string;
}

/** Drawing-wide appearance settings (spec.md §7.2, §7.3). */
export interface RenderStyle {
  /** LTSCALE — global linetype pattern multiplier. */
  ltscale: number;
  /** LWT — whether true lineweights are shown. */
  showLineweights: boolean;
  /**
   * PLINEGEN. False restarts the dash pattern at every vertex, which guarantees a
   * solid mark at each corner; true runs it continuously along the whole polyline,
   * where a corner may land in a gap and read as open (spec.md §7.2).
   */
  continuousPolylinePattern: boolean;
  /**
   * PDMODE — the shape every POINT renders as (spec.md §5.7).
   *
   * Drawing-wide rather than per-entity, which is §5.7's own decision: "changing
   * either updates every point in the drawing immediately".
   */
  pointStyle: PointStyle;
  /** PDSIZE — how big that symbol is, and in what units (spec.md §5.7). */
  pointSize: PointSize;
  /**
   * §2.3's grid, to be drawn inside the ACTIVE window (spec.md §9).
   *
   * ⚠ **An optional bundle rather than a renderer decision, because the grid is
   * a DRAFTING SETTING and the renderer has no access to one.** Everything else
   * in `RenderStyle` arrived here for the same reason — LTSCALE, LWT, PDMODE are
   * all settings the UI reads and the renderer obeys — so the grid under a
   * window is the fifth of a kind rather than a new kind.
   *
   * Absent means no grid, which is what every non-interactive caller wants: the
   * PLOT goes down its own path and never sees this, and a test that does not
   * pass it gets the picture the renderer drew before §9's activation existed.
   */
  windowGrid?: WindowGrid;
  /**
   * The unit a sheet's paper is in — the drawing's base unit — so `drawSheet`'s
   * quarter-INCH hardware frame is drawn a quarter inch in (fix/066-small-five).
   * Absent is inches, the unit that 0.25 was written in; it drew a quarter of a
   * MILLIMETRE on every millimetre sheet before this field existed.
   */
  paperUnit?: BaseUnit;
  /** Grip grab-point square size, screen px (`GRIPSIZE`, default `GRIP_PX`). */
  gripSizePx?: number;
  /** Whether resting grips render hollow (outlined) or filled (`GRIPSTYLE`). */
  gripStyle?: "hollow" | "filled";
  /** Grip outline thickness in screen px (`GRIPWIDTH`, default 1.5). */
  gripLineWidthPx?: number;
  /** Optional sub-pixel LOD threshold in screen px (0 or omitted = draw everything). */
  minEntityPx?: number;
}

/**
 * What drawing §2.3's grid through a window needs that the renderer cannot know.
 *
 * The CANVAS SIZE is in here for a reason worth stating: `drawGrid` decides which
 * lines exist from the camera and the canvas, and the canvas the model camera
 * covers is the whole pane — the window is a CLIP over it, not a smaller canvas.
 * Sizing the grid to the window's rectangle instead would draw a lattice that
 * ends at the frame and slides when the sheet is panned.
 */
export interface WindowGrid {
  colors: GridColors;
  style: GridStyle;
  parts: GridParts;
  /** The pane, in CSS px — not the window. */
  size: { w: number; h: number };
}

/** §5.7's five named shapes. */
export const POINT_STYLES = ["dot", "cross", "x", "circle-cross", "square"] as const;
export type PointStyle = (typeof POINT_STYLES)[number];

/**
 * §5.7's size, "a value plus an explicit MODE, rather than the conventional sign trick".
 *
 * `relative` is a percentage of viewport height and is the DEFAULT, so a point
 * stays the same visual size at any zoom; `absolute` is world units, so it grows
 * and shrinks with the drawing. Two fields rather than a signed number because a
 * sign is not a mode — it is a rule to remember, and §0.1's whole argument is
 * that carrying another program's habits is not the same as carrying its usefulness.
 */
export interface PointSize {
  mode: "relative" | "absolute";
  value: number;
}

export const DEFAULT_POINT_STYLE: PointStyle = "cross";
export const DEFAULT_POINT_SIZE: PointSize = { mode: "relative", value: 5 };

export const DEFAULT_STYLE: RenderStyle = {
  ltscale: 1,
  showLineweights: true,
  continuousPolylinePattern: false,
  pointStyle: DEFAULT_POINT_STYLE,
  pointSize: { ...DEFAULT_POINT_SIZE },
  gripSizePx: 8,
  gripStyle: "filled",
  gripLineWidthPx: 1.5,
};

/**
 * The symbol's half-width in SCREEN pixels (spec.md §5.7).
 *
 * Relative is a percentage of the viewport HEIGHT, which is what makes it
 * independent of zoom; absolute is world units through the camera scale, which
 * is what makes it grow with the drawing. The floor of one pixel is not
 * cosmetic: a symbol rounded to zero would make a point that is selectable,
 * snappable and invisible.
 */
/**
 * The canvas's height in the units this context DRAWS in.
 *
 * ⚠ **Not `canvas.height`**, and driving is what found it: `CanvasStack` calls
 * `setTransform(dpr, 0, 0, dpr, 0, 0)`, so every coordinate passed to the
 * context is a CSS pixel — while `canvas.height` is the BACKING STORE height,
 * which is `dpr` times larger. Feeding one into a formula whose answer is used
 * as the other made §5.7's "percentage of viewport height" mean twice that on
 * any retina screen. Read back off the transform rather than from
 * `devicePixelRatio`, so it stays right for whoever scaled the context and
 * needs no `window` inside the engine.
 */
export function cssHeight(ctx: CanvasRenderingContext2D): number {
  const scale = ctx.getTransform().d || 1;
  return ctx.canvas.height / scale;
}

export function pointRadiusPx(size: PointSize, cam: CameraState, viewportHeightPx: number): number {
  const px =
    size.mode === "relative"
      ? (viewportHeightPx * size.value) / 100 / 2
      : (size.value * cam.scale) / 2;
  return Math.max(1, px);
}

/** The default lineweight for an entity whose layer has vanished. */
const FALLBACK_LINEWEIGHT_MM = 0.25;

/**
 * Sub-pixel tessellation tolerance in world units.
 *
 * Curves are flattened to within a third of a screen pixel, so they read as smooth
 * at any zoom while the segment count stays proportional to what is actually
 * visible — a fixed segment count is both wasteful when zoomed out and visibly
 * faceted when zoomed in.
 */
const curveTolerance = (cam: CameraState): number => 0.33 / cam.scale;

/**
 * Colour, transparency, dash array (screen px) and stroke width (screen px) for
 * an entity.
 */
function look(
  drawing: Drawing,
  e: Entity,
  colors: RenderColors,
  style: RenderStyle,
  cam: CameraState,
  /** The placing reference's appearance, for entities drawn from inside a block. */
  fromBlock?: ResolvedAppearance,
  /**
   * How to look a LAYER up (spec.md §9's VPOVERRIDES).
   *
   * Absent is the drawing's own table, which is what model space and a sheet's
   * own geometry draw through. A VIEWPORT passes its table PATCHED, and that is
   * the whole feature — the same layer drawn through two windows can be two
   * colours, and neither is the drawing's.
   */
  layerOf?: LayerLookup,
): { color: string; transparency: number; dash: number[]; width: number } {
  const a = resolveAppearance(
    e,
    (layerOf ?? ((id) => drawing.layer(id)))(e.layerId),
    {
      color: colors.defaultStroke,
      lineweight: FALLBACK_LINEWEIGHT_MM,
    },
    fromBlock,
  );
  return {
    color: a.color,
    /** §7.1's resolved transparency, carried through unconverted — see `strokeOne`. */
    transparency: a.transparency,
    // Dash lengths are WORLD units scaled by LTSCALE, then converted to pixels, so
    // the pattern grows and shrinks with the drawing rather than staying a fixed
    // pixel size (spec.md §7.2).
    dash: dashArrayFor(a.linetype.pattern, style.ltscale, cam.scale),
    // Lineweight is SCREEN-space: constant apparent thickness at every zoom
    // (spec.md §7.3). Contrast a polyline's global width, which is world-space.
    width: lineweightToPixels(a.lineweight, style.showLineweights),
  };
}

/** The view grown by a margin, so a clipped line reaches past the edge. */
const padded = (b: Bounds): Bounds => {
  const m = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.1 + 1;
  return { minX: b.minX - m, minY: b.minY - m, maxX: b.maxX + m, maxY: b.maxY + m };
};

/**
 * Trace an entity's path. Does not stroke — the caller sets style first.
 *
 * **This switch is NOT exhaustive to the compiler**, because the function
 * returns void: a missing case is silently nothing drawn. That is exactly how
 * every SOLID was invisible in this pane from the BOX commit until 2026-07-25,
 * with bounds, picking and snapping all working — so anything added to `Entity`
 * has to be added here by hand, and the entry below is why the note is here.
 */
function tracePath(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  e: Entity,
  style: RenderStyle = DEFAULT_STYLE,
): void {
  switch (e.type) {
    case "point": {
      // §5.7: "points have no dimension, so they are always drawn as a symbol".
      // The symbol is traced as a PATH like everything else here, so a point
      // takes its layer's colour, lineweight and linetype without one line of
      // special handling in the caller.
      const c = worldToScreen(cam, e.at.x, e.at.y);
      const r = pointRadiusPx(style.pointSize, cam, cssHeight(ctx));
      switch (style.pointStyle) {
        case "dot":
          // A filled dot would need a fill rather than a stroke, which would be
          // the one entity in this pane that does not honour its lineweight. A
          // very short stroke reads as a dot and stays a stroke.
          ctx.moveTo(c.x - 0.5, c.y);
          ctx.lineTo(c.x + 0.5, c.y);
          break;
        case "cross":
          ctx.moveTo(c.x - r, c.y);
          ctx.lineTo(c.x + r, c.y);
          ctx.moveTo(c.x, c.y - r);
          ctx.lineTo(c.x, c.y + r);
          break;
        case "x":
          ctx.moveTo(c.x - r, c.y - r);
          ctx.lineTo(c.x + r, c.y + r);
          ctx.moveTo(c.x + r, c.y - r);
          ctx.lineTo(c.x - r, c.y + r);
          break;
        case "circle-cross":
          ctx.moveTo(c.x - r, c.y);
          ctx.lineTo(c.x + r, c.y);
          ctx.moveTo(c.x, c.y - r);
          ctx.lineTo(c.x, c.y + r);
          ctx.moveTo(c.x + r, c.y);
          ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
          break;
        case "square":
          ctx.moveTo(c.x - r, c.y - r);
          ctx.lineTo(c.x + r, c.y - r);
          ctx.lineTo(c.x + r, c.y + r);
          ctx.lineTo(c.x - r, c.y + r);
          ctx.closePath();
          break;
      }
      break;
    }
    case "xline": {
      // CLIPPED to the visible rectangle, which is the only finite thing an
      // infinite line has to draw (spec.md §5.9). Clipped in WORLD space rather
      // than left to the canvas: a line thousands of screens long still has to
      // become two numbers, and canvas coordinates far outside the surface lose
      // precision long before they are discarded.
      const view = visibleBounds(cam, ctx.canvas.width, ctx.canvas.height);
      const seg = clipXLine(e, padded(view));
      if (!seg) break;
      const a = worldToScreen(cam, seg[0].x, seg[0].y);
      const b = worldToScreen(cam, seg[1].x, seg[1].y);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      break;
    }
    case "line": {
      const a = worldToScreen(cam, e.a.x, e.a.y);
      const b = worldToScreen(cam, e.b.x, e.b.y);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      break;
    }
    case "circle": {
      // Canvas draws true arcs, so circles and arcs never need tessellating for
      // display — only polyline bulge spans do.
      const c = worldToScreen(cam, e.center.x, e.center.y);
      ctx.arc(c.x, c.y, e.radius * cam.scale, 0, Math.PI * 2);
      break;
    }
    case "arc": {
      const c = worldToScreen(cam, e.center.x, e.center.y);
      // Screen Y is flipped, which mirrors angular direction: a CCW sweep in world
      // space is a CLOCKWISE sweep on the canvas. Negating the angles and passing
      // anticlockwise=true renders the arc the user drew.
      ctx.arc(c.x, c.y, e.radius * cam.scale, -e.startAngle, -e.endAngle, true);
      break;
    }
    case "ellipse": {
      // Canvas draws true ellipses, so this needs no tessellation either — and
      // canvas's start/end angles are eccentric angles, i.e. the same PARAMETERS
      // the entity stores, so there is no conversion here.
      //
      // Screen Y is flipped, which mirrors both the tilt and the sweep
      // direction: the rotation negates and the parameters negate, exactly as
      // the arc case above does with its angles.
      const el = ellipseOf(e);
      const c = worldToScreen(cam, e.center.x, e.center.y);
      const start = e.startParam ?? 0;
      ctx.ellipse(
        c.x,
        c.y,
        majorRadius(el) * cam.scale,
        minorRadius(el) * cam.scale,
        -ellipseTilt(el),
        -start,
        -(start + ellipseSweep(el)),
        true,
      );
      break;
    }
    case "spline":
    case "polyline": {
      for (const span of flatten(e, curveTolerance(cam))) {
        if (span.length < 2) continue;
        span.forEach((p, i) => {
          const q = worldToScreen(cam, p.x, p.y);
          if (i === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        });
        if (e.closed) ctx.closePath();
      }
      break;
    }
    /**
     * §5.14's region — one closed path per loop, outer boundary and holes alike.
     *
     * ⚠⚠ **This switch is NOT exhaustive-checked, and that is how the region
     * shipped invisible.** Adding the type to `Entity` made `tsc` name 15 files
     * with exhaustive switches, every one of which had to be decided; this file
     * was not among them, because nothing here forces a case to exist. The
     * entity had bounds, hit-testing, grips, snapping, transforms and DXF —
     * everything except a way to SEE it — and 7130 tests passed. Driving the app
     * is what found it: a circle converted to a region and the canvas went blank
     * except for its grips.
     *
     * ⚠ `closePath` on every loop, unconditionally: a region's loops are closed
     * by definition, so unlike a polyline there is no open case to carry.
     */
    case "region": {
      for (const loop of flatten(e, curveTolerance(cam))) {
        if (loop.length < 2) continue;
        loop.forEach((p, i) => {
          const q = worldToScreen(cam, p.x, p.y);
          if (i === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        });
        ctx.closePath();
      }
      break;
    }

    case "surface": {
      // ⚠⚠ **THE BRANCH NOTHING IN THE COMPILER ASKS FOR.** Adding `surface` to
      // the union produced 32 errors in 17 files and this file was NOT one of
      // them — the fourth entity type in a row whose renderer `tsc` would not
      // demand. `rendererCensus.test.ts` is what asks, and it is the only thing
      // standing between a new kind and shipping invisible, which this
      // repository has done twice.
      //
      // ⚠ Its trimming RINGS, through `flatten`, exactly as the solid below goes
      // through `flatten`: what is picked and what is drawn must come from one
      // place. Drawing the triangles instead would show the tessellation's own
      // interior seams, which are not edges of the part.
      for (const loop of flatten(e, curveTolerance(cam))) {
        if (loop.length < 2) continue;
        loop.forEach((p, i) => {
          const q = worldToScreen(cam, p.x, p.y);
          if (i === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        });
        // ⚠ CLOSED, unlike a solid's footprint loops: a trimming ring is a closed
        // curve and `flatten` does not repeat its first point, so an unclosed
        // stroke would leave every face with one edge missing.
        const first = loop[0];
        const q = worldToScreen(cam, first.x, first.y);
        ctx.lineTo(q.x, q.y);
      }
      break;
    }

    case "solid": {
      // Its PLAN footprint — one loop for a box or a cylinder, two for a cone
      // frustum whose top is a second concentric circle (spec.md §16.10).
      //
      // Walked as loops rather than dispatched per primitive kind: `flatten`
      // already decides what a solid looks like in plan, and asking a second
      // place to decide is how the outline that is picked stops matching the
      // one that is drawn.
      for (const loop of flatten(e, curveTolerance(cam))) {
        if (loop.length < 2) continue;
        loop.forEach((p, i) => {
          const q = worldToScreen(cam, p.x, p.y);
          if (i === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        });
      }
      break;
    }

    case "viewport": {
      // ⛔ **A SELECTED VIEWPORT HAD NO HIGHLIGHT** until 2026-10-19: this switch
      // had no case for it, so `drawSelection` stroked an empty path and the
      // drafter saw five grips on the sheet with nothing between them. Its
      // window's loop — the one the frame, the clip and the pick all use — so
      // the highlight lies on the border a click picks it by.
      viewportLoop(e).forEach((p, i) => {
        const q = worldToScreen(cam, p.x, p.y);
        if (i === 0) ctx.moveTo(q.x, q.y);
        else ctx.lineTo(q.x, q.y);
      });
      ctx.closePath();
      break;
    }
  }
}

/**
 * §7.5b's UNDERLAY: a cached raster blitted under the drawing.
 *
 * ⚠⚠ **NOTHING IN THE COMPILER ASKS FOR THIS FUNCTION.** Adding `underlay` to
 * the `Entity` union produced 31 errors in 16 files and this file was not one of
 * them — the dispatch above returns void, so a missing branch is silently
 * nothing drawn. That is how every SOLID was invisible from the BOX commit until
 * 2026-07-25 and how §5.14's REGION shipped drawing nothing with 7,130 tests
 * green. ⚠ **The two comments warning about it were already in this file both
 * times, which is why `rendererCensus.test.ts` exists and this comment does not
 * pretend to be the guard.**
 *
 * ⚠ The page is drawn in IMAGE space — x right, y down, one unit per page unit —
 * and the transform below carries it to the screen. Composing one matrix rather
 * than computing four corners is what makes the CLIP free: the boundary is in
 * page coordinates, so it goes through the same map as the paint it clips,
 * exactly as §7.5's xclip does one level up.
 */
function drawUnderlay(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  e: UnderlayEntity,
  frameColor: string,
): void {
  // ⚠ PIXELS PER PAGE UNIT — the zoom and the entity's own scale, together. The
  // painter is asked once per distinct value and the answer is cached against
  // it, which is the whole §7.5b trade: a pan is a blit, a zoom is the expense.
  const paint = underlayPaint(e, cam.scale * e.scale);
  if (!paint) {
    drawUnderlayPlaceholder(ctx, cam, e, frameColor);
    return;
  }

  const s = cam.scale * e.scale;
  const fx = e.mirrored ? -1 : 1;
  const cos = Math.cos(e.rotation);
  const sin = Math.sin(e.rotation);
  // The image's top-left is the page's TOP-left, which is page (0, height) —
  // canvas y grows downward and page y grows upward, so the vertical axis
  // reverses here rather than anywhere else.
  const origin = worldToScreen(
    cam,
    e.at.x - e.size.height * e.scale * sin,
    e.at.y + e.size.height * e.scale * cos,
  );
  ctx.save();
  // ⚠ `transform`, not `setTransform`: the canvas already carries the device
  // pixel ratio, and replacing the matrix outright would draw the page at one
  // physical pixel per CSS pixel on every HiDPI screen.
  ctx.transform(s * fx * cos, -s * fx * sin, s * sin, s * cos, origin.x, origin.y);
  if (e.clip?.enabled && e.clip.loop.length >= 3) {
    ctx.beginPath();
    e.clip.loop.forEach((q: Point, i: number) => {
      // Page coordinates into image coordinates: the same vertical reversal.
      const y = e.size.height - q.y;
      if (i === 0) ctx.moveTo(q.x, y);
      else ctx.lineTo(q.x, y);
    });
    ctx.closePath();
    ctx.clip();
  }
  // ⚠ §7.5b's FADE, and it must be restored — a leaked alpha would grey every
  // entity drawn after this one, which reads as "the drawing has gone faint"
  // rather than as anything to do with underlays.
  const alpha = ctx.globalAlpha;
  /**
   * ⚠ MULTIPLIED, unlike `strokeOne`'s assignment, because these are two
   * different quantities rather than one inherited twice: the incoming alpha is
   * §7.1's TRANSPARENCY, a property of the object, and `fade` is how much of
   * the drawing's attention the reference takes. An underlay at 50% fade on a
   * 50% transparent layer is a quarter as strong as an opaque one at full fade,
   * and assigning here would silently discard whichever of the two arrived
   * second.
   */
  ctx.globalAlpha = alpha * e.fade;
  ctx.drawImage(paint, 0, 0, e.size.width, e.size.height);
  ctx.globalAlpha = alpha;
  ctx.restore();
}

/**
 * What an underlay draws when there is no paint — an unresolved file, or a build
 * with no page reader wired.
 *
 * ⚠ **A FRAME, not nothing.** Drawing nothing would make a missing file
 * indistinguishable from a detached underlay, and would leave the drafter with
 * nothing on screen to select in order to fix the path — while the entity went
 * on bounding, picking and plotting exactly where it always had. §7.5's rule
 * that a drawing whose reference server is down does not rearrange itself
 * applies to what is visible as much as to what is stored.
 */
function drawUnderlayPlaceholder(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  e: UnderlayEntity,
  color: string,
): void {
  drawPlaceholderFrame(ctx, cam, placedCorners(e), color);
}

/**
 * A dashed frame with its diagonals — the stand-in for a rectangle of paint or
 * pixels that could not be resolved.
 *
 * ⚠⚠ **ONE implementation, because there are now two callers.** An image draws
 * it for the reason an unresolved underlay does, and the comment below already
 * called it *"the convention for a missing image everywhere it appears"* — a
 * second copy is how the two would eventually differ in weight or dash and read
 * as a rendering fault rather than as one convention.
 */
/**
 * Blit a decoded picture into the parallelogram `at`, `u` and `v` describe.
 *
 * ⚠⚠ **A parallelogram, not a rectangle** — `u` and `v` are independent, so the
 * placement can carry per-axis scale, shear and reflection, and the canvas
 * transform takes all of it without this function deciding what the pair
 * decomposes to. **That is the whole reason the entity holds two vectors**, and
 * decomposing here to call `rotate`/`scale` would throw away exactly what was
 * kept.
 *
 * ⚠ The vertical axis reverses here rather than anywhere else: canvas y grows
 * downward and the drawing's grows upward, so the image's top-left is the
 * placement's `at + v`.
 */
function drawImagePaint(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  e: ImageEntity,
  paint: ImagePaint,
): void {
  const o = worldToScreen(cam, e.at.x + e.v.x, e.at.y + e.v.y);
  const ux = worldToScreen(cam, e.at.x + e.u.x + e.v.x, e.at.y + e.u.y + e.v.y);
  const vx = worldToScreen(cam, e.at.x, e.at.y);
  ctx.save();
  /**
   * ⚠ The two screen-space edges as the transform's basis, divided by the
   * bitmap's own pixel size — so a 640-pixel picture and a 6,400-pixel one of
   * the same thing land in the same place.
   */
  ctx.setTransform(
    (ux.x - o.x) / paint.width,
    (ux.y - o.y) / paint.width,
    (vx.x - o.x) / paint.height,
    (vx.y - o.y) / paint.height,
    o.x,
    o.y,
  );
  ctx.drawImage(paint, 0, 0);
  ctx.restore();
}

function drawPlaceholderFrame(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  corners: readonly { x: number; y: number }[],
  color: string,
): void {
  const cs = corners.map((c) => worldToScreen(cam, c.x, c.y));
  ctx.save();
  ctx.strokeStyle = color;
  // ⚠⚠ **BOTH SET EXPLICITLY, and neither was.** The canvas carries `lineWidth`
  // and the dash pattern from whatever was drawn last, so the placeholder's
  // appearance depended on DRAW ORDER — heavy behind a heavy line, dashed behind
  // a dashed one, and different again when the underlay was alone on the sheet.
  // A frame that changes weight depending on its neighbours reads as a rendering
  // fault rather than as a placeholder.
  //
  // ⚠ DASHED on purpose, and not inherited: a dashed outline is what §7.5's
  // block thumbnail already draws for a reference it cannot resolve, so a
  // drafter meets one convention for "this is a stand-in" rather than two.
  // Screen-space rather than world-space, because it is a UI mark and not
  // geometry — it must not thin out as the drawing is zoomed away from.
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  cs.forEach((q, i) => (i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
  ctx.closePath();
  // The diagonals, so an empty frame is not mistaken for a rectangle somebody
  // drew. This is the convention for a missing image everywhere it appears.
  ctx.moveTo(cs[0].x, cs[0].y);
  ctx.lineTo(cs[2].x, cs[2].y);
  ctx.moveTo(cs[1].x, cs[1].y);
  ctx.lineTo(cs[3].x, cs[3].y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Stroke one entity with its resolved appearance.
 *
 * A DASHED polyline is the one case that cannot be a single path: with PLINEGEN
 * off, each span needs its own path so the pattern restarts at every vertex and
 * corners are always solid.
 */
function strokeEntity(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  drawing: Drawing,
  entity: Entity,
  colors: RenderColors,
  style: RenderStyle,
  fromBlock?: ResolvedAppearance,
  /**
   * The scale annotative entities are sized at (spec.md §8.8). Absent means the
   * drawing's current annotation scale, which is what model space shows; a
   * VIEWPORT passes its own, and that is the whole feature — the same entity
   * drawn through two viewports at different scales is a different size in each.
   */
  annoScale?: number,
  /** §9's per-viewport layer patch. See `look`. */
  layerOf?: LayerLookup,
): void {
  /**
   * ⚠⚠ **`try`/`finally` rather than a save at the top and a restore at the
   * bottom**, because `strokeOne` has ten early returns and a leaked alpha
   * greys the whole drawing from that point on — the exact failure
   * `drawUnderlay` records having shipped once already. A restore reached by
   * one route out of eleven is not a restore.
   */
  const prior = ctx.globalAlpha;
  try {
    strokeOne(ctx, cam, drawing, entity, colors, style, fromBlock, annoScale, layerOf);
  } finally {
    ctx.globalAlpha = prior;
  }
}

function strokeOne(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  drawing: Drawing,
  entity: Entity,
  colors: RenderColors,
  style: RenderStyle,
  fromBlock?: ResolvedAppearance,
  annoScale?: number,
  layerOf?: LayerLookup,
): void {
  const e = drawing.displayed(entity, annoScale);
  const l = look(drawing, e, colors, style, cam, fromBlock, layerOf);
  /**
   * §7.1's TRANSPARENCY, resolved through ByLayer/ByBlock like every other
   * property and converted here — the model stores transparency and a canvas
   * wants ALPHA, and they run in opposite directions.
   *
   * ⚠⚠ **ASSIGNED, NOT MULTIPLIED INTO THE ALPHA ALREADY SET.** The first
   * version of this line was `prior * (1 - l.transparency)`, reasoning that a
   * reference should dim what it contains — and it SQUARES the common case: a
   * block at 0.5 sets alpha 0.5, then every part inside it resolves ByBlock to
   * 0.5 as well and lands at 0.25. The inheritance has already happened, in
   * `resolveAppearance`; applying it a second time here is applying it twice.
   * An entity that OVERRIDES its reference wins outright, which is what an
   * override means and what other CAD programs do.
   */
  ctx.globalAlpha = 1 - l.transparency;

  // Text is FILLED, not stroked, so it takes its own path entirely — linetype and
  // lineweight do not apply to glyphs.
  if (e.type === "text") {
    // The text's own stretch and lean (§7.4) fold into the style it draws with.
    drawText(ctx, cam, e, effectiveTextStyle(drawing.textStyle(e.styleId), e), l.color, colors.canvasBackground);
    return;
  }

  if (e.type === "image") {
    /**
     * ⚠⚠ **THE PICTURE WHEN THERE IS ONE, AND THE PLACEHOLDER WHEN THERE IS
     * NOT — and the second is not a fallback, it is a tested state.**
     *
     * A painter answers null for a file that has moved, a format the runtime
     * will not decode, a decode still running, and a build with no painter at
     * all. **All four draw the frame**, which is what says WHERE the picture is:
     * an entity that draws nothing cannot be found, selected or deleted, and
     * `rendererCensus` exists because this repository shipped that twice.
     *
     * ⚠ The definition is looked up rather than carried, because the PATH is
     * shared between placements and the geometry is not — `u` and `v` are edge
     * vectors precisely so that bounds, picking and grips need no lookup at all.
     * Only the paint does.
     */
    const def = drawing.imageDef(e.definitionId);
    const paint = def ? imagePaint(def) : null;
    if (!paint) {
      drawPlaceholderFrame(ctx, cam, imageCorners(e), l.color);
      return;
    }
    drawImagePaint(ctx, cam, e, paint);
    return;
  }

  if (e.type === "underlay") {
    drawUnderlay(ctx, cam, e, l.color);
    return;
  }

  if (e.type === "hatch") {
    // ⚠ The background travels the same way it does for §8.2's text mask, one
    // line above: only the CALLER knows which surface is being drawn on — the
    // dark model canvas, or the white paper of a sheet.
    // ⚠ `drawing` last: a hatch may name a pattern the DRAWING defines rather
    // than one the shipped library has, and without it those render as a solid
    // blob — the pattern is parsed, stored and round-tripped correctly and
    // still invisible as itself.
    drawHatch(
      ctx,
      cam,
      e,
      l.color,
      l.width,
      { own: (n) => drawing.patternDefinition(n), libraryScale: drawing.patternUnitScale },
      colors.canvasBackground,
    );
    return;
  }

  if (e.type === "blockref") {
    // The resolved appearance of the reference that placed each part becomes
    // its ByBlock source (spec.md §7.4) — which is how one definition draws in a
    // different colour at every insertion. ⚠ The reference that placed IT: in a
    // nested block that is the inner one, resolved through the outer — see
    // `resolveOwners`. The layer-0 rule has already put each part on the layer
    // it draws as (`flattenBlockRef`).
    const layers: LayerLookup = layerOf ?? ((id) => drawing.layer(id));
    const defaults = { color: colors.defaultStroke, lineweight: FALLBACK_LINEWEIGHT_MM };
    // Siblings share one owners array, so each chain resolves once.
    const sources = new Map<readonly Entity[], ResolvedAppearance | undefined>();
    for (const { part, owners } of drawnBlockParts(e, (id) => drawing.block(id))) {
      /**
       * ⚠ §7.1's table, for a part as for anything else: a part on a layer that
       * is OFF or FROZEN is not drawn. The reference's own layer is asked by
       * whoever drew the reference; its PARTS' layers were asked by nobody, so a
       * door whose swing was on a frozen layer still drew its swing. A layer-0
       * part is on the reference's layer by now, so layer 0's own state no
       * longer hides it — the conventional rule.
       */
      const partLayer = layers(part.layerId);
      if (partLayer && !layerVisible(partLayer, layers)) continue;
      if (!sources.has(owners)) sources.set(owners, resolveOwners(owners, layers, defaults, fromBlock));
      strokeEntity(ctx, cam, drawing, part, colors, style, sources.get(owners), annoScale, layerOf);
    }
    return;
  }

  if (e.type === "array") {
    // Drawn as its ITEMS, each through the ordinary path — so an array of solids
    // shades, an array of dimensions measures, and an array of blocks resolves
    // its definitions, all without this branch knowing about any of them. The
    // ARRAY's own appearance wins, for the reason a block reference's does:
    // the items are not in the drawing and have no layer of their own to
    // resolve through.
    const own = resolveAppearance(e, drawing.layer(e.layerId), {
      color: colors.defaultStroke,
      lineweight: FALLBACK_LINEWEIGHT_MM,
    });
    for (const item of drawing.arrayItems(e)) {
      strokeEntity(ctx, cam, drawing, item, colors, style, own, annoScale, layerOf);
    }
    return;
  }

  if (e.type === "table") {
    // §8.12's ONE WALK, and then each part through the ORDINARY path — so the
    // grid strokes with the table's linetype and lineweight, and a cell is drawn
    // by exactly the code that draws a text entity: the same font resolution,
    // the same fill-not-stroke rule, the same background mask.
    //
    // ⚠ **This dispatch is not exhaustive to the compiler** (see `tracePath`'s
    // note), so a table with no branch here would have bounds, picking,
    // snapping, grips, plotting and DXF all working while drawing NOTHING —
    // which is precisely what happened to every solid for two months. The branch
    // is the whole defence, and it is why this comment is here.
    const own = resolveAppearance(e, drawing.layer(e.layerId), {
      color: colors.defaultStroke,
      lineweight: FALLBACK_LINEWEIGHT_MM,
    });
    const parts = tableParts(e, drawing.tableStyleFor(e, annoScale), drawing.textStyleOf);
    for (const part of [...tableGridEntities(e, parts.lines), ...parts.texts]) {
      strokeEntity(ctx, cam, drawing, part, colors, style, own, annoScale, layerOf);
    }
    return;
  }

  if (e.type === "dimension") {
    const dimStyle = drawing.dimStyleFor(e, annoScale);
    const geometry = dimensionGeometry(
      e,
      dimStyle,
      drawing.formatMeasurement(e.measurement, dimStyle, measurementKind(e)),
    );
    // Null means the dimension is degenerate — coincident origins on an aligned
    // dimension. Drawing nothing beats drawing a zero-length artefact that cannot
    // be selected to fix.
    if (geometry) {
      drawDimension(
        ctx,
        cam,
        e,
        geometry,
        dimStyle,
        drawing.textStyle(dimStyle.textStyleId),
        dimStyle.lineColor ?? l.color,
        /**
         * ⚠⚠ **The one finding in the screen-vs-plot audit where the SCREEN is
         * the wrong side.** This was `Math.max(1, lineweight * 4)` — a
         * hand-rolled millimetres-to-pixels factor where every other entity goes
         * through `lineweightToPixels`, whose factor is `96 / 25.4 = 3.7795`.
         * Two consequences: dimension lines rendered about 5.8% heavier than
         * geometry of the same nominal weight, and — the one a drafter would
         * notice — **they stayed heavy when LWT was turned off** while
         * everything else dropped to a hairline. "LWT off for crisp drafting"
         * left the dimensions fat.
         *
         * The plot side was already correct, which is why this surfaced from
         * comparing them rather than from looking at either alone.
         */
        dimStyle.lineweight === null
          ? l.width
          : lineweightToPixels(dimStyle.lineweight, style.showLineweights),
        colors.canvasBackground,
      );
    }
    return;
  }

  ctx.strokeStyle = l.color;
  ctx.lineWidth = l.width;
  ctx.setLineDash(l.dash);
  // Round caps let a zero-length "dot" dash paint at all, and keep a thick
  // lineweight from looking chopped at its ends (spec.md §7.3 caps and joints).
  ctx.lineCap = l.dash.length ? "round" : "butt";
  ctx.lineJoin = "round";

  if (e.type === "polyline" && l.dash.length && !style.continuousPolylinePattern) {
    // PLINEGEN = 0: restart the pattern per span.
    const tol = curveTolerance(cam);
    for (const seg of polylineSegments(e)) {
      const sub: Entity = seg.arc
        ? { ...e, type: "polyline", vertices: [{ ...seg.a, bulge: seg.bulge }, { ...seg.b, bulge: 0 }], closed: false }
        : { ...e, type: "polyline", vertices: [{ ...seg.a, bulge: 0 }, { ...seg.b, bulge: 0 }], closed: false };
      ctx.beginPath();
      for (const span of flatten(sub, tol)) {
        span.forEach((p, i) => {
          const q = worldToScreen(cam, p.x, p.y);
          if (i === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        });
      }
      ctx.stroke();
    }
    return;
  }

  ctx.beginPath();
  tracePath(ctx, cam, e, style);
  /**
   * §16.8's THICKNESS, in the plan (`plan.md` 4.10(b)).
   *
   * ⚠⚠ **From `entity`, the SOURCE — not from `e`.** `e` is `displayed(entity)`,
   * which has already been projected: its normal is spent and folded into the
   * coordinates, so `isOnWorldPlane(e)` is true for everything that reaches here
   * and the sweep would compute as empty every time. The plane the sweep runs
   * along only exists on the unprojected entity.
   *
   * ⚠ Nothing is added for a flat entity, and that is not a fast path — the
   * sweep runs along world Z there, straight at this camera, so it projects onto
   * the curve `tracePath` has just traced. See `thicknessPlanPaths`.
   *
   * ⚠ Traced into the SAME path as the base curve so it takes the entity's
   * colour, lineweight and linetype without a second `look` — a thickened
   * entity is one object, and its sweep is not a different kind of line.
   */
  for (const span of thicknessPlanPaths(entity, curveTolerance(cam))) {
    span.forEach((p, i) => {
      const q = worldToScreen(cam, p.x, p.y);
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    });
  }
  ctx.stroke();
}

/**
 * Paint all visible geometry within `view`.
 *
 * In MODEL space this is exactly what it says. In a LAYOUT it draws the sheet,
 * the sheet's own geometry, and then — inside each viewport, clipped to its
 * window — model space through that viewport's camera (spec.md §9).
 */
export function drawEntities(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  drawing: Drawing,
  view: Bounds,
  colors: RenderColors,
  style: RenderStyle = DEFAULT_STYLE,
): void {
  const layout =
    drawing.activeSpace === MODEL_SPACE ? undefined : drawing.layout(drawing.activeSpace);

  ctx.save();

  if (layout) {
    // ⚠ The paper's UNIT, so the quarter-inch hardware frame is a quarter inch;
    // absent is inches, the unit that number was written in.
    drawSheet(ctx, cam, layout.paper, style.paperUnit ?? "inches", {
      sheet: colors.sheet ?? "#ffffff",
      edge: colors.sheetEdge ?? "#000000",
      shadow: colors.sheetShadow ?? "rgba(0,0,0,0.35)",
      margin: colors.sheetMargin ?? "rgba(0,0,0,0.30)",
    }, sheetMargins(drawing, layout));
    /**
     * ⚠⚠ **PAPER IS A DIFFERENT BACKGROUND, and everything drawn on it takes the
     * sheet's ink.** `defaultStroke` is the dark canvas's light grey; on a white
     * sheet it is nearly invisible, which is exactly how the default layer used
     * to plot. §7.1's `BY_BACKGROUND` resolves through `AppearanceDefaults.color`
     * and this is the one line that tells it which background it is on.
     *
     * ⚠ It reaches VIEWPORT contents too, and must: the model seen through a
     * window is on the paper, so it is paper's ink. That is also what makes the
     * screen agree with the plot, which resolves the same sentinel to `#000000`.
     */
    /**
     * ⚠⚠ **AND THE BACKGROUND ITSELF, which the line above did not switch.**
     * The comment overhead says "PAPER IS A DIFFERENT BACKGROUND" and then
     * corrected only the INK. `canvasBackground` is what §8.2's text mask and
     * §7.6a's wipeout are FILLED with — and on a sheet it was still the dark
     * model canvas's `#14161a`, so a masked note on a white sheet painted a
     * near-black box over the drawing, on screen, while the same note plotted
     * correctly in paper white.
     *
     * ⚠ Found while building the wipeout, which fills through the same field —
     * so this was a live §8.2 defect that predates masking regions entirely.
     * **The screen-vs-plot seam again: both halves internally correct, nothing
     * comparing them.**
     */
    colors = {
      ...colors,
      defaultStroke: colors.sheetInk ?? "#000000",
      canvasBackground: colors.sheet ?? "#ffffff",
    };
  }

  // The space the pane DRAWS, which is the sheet even while §9's activation has
  // made the EDIT space the model — "the sheet stays visible".
  //
  // Consecutive-run fast-path batching: adjacent plain 2D solid lines sharing
  // the same `(color, width)` draw inside one `beginPath()...stroke()` call
  // without altering draw order or any appearance rule.
  const minPx = style.minEntityPx ?? 0;
  let batchOpen = false;
  let batchColor = "";
  let batchWidth = -1;
  const flushLineBatch = () => {
    if (!batchOpen) return;
    ctx.stroke();
    batchOpen = false;
  };

  for (const e of drawing.queryDisplayVisible(view)) {
    if (e.type === "viewport") {
      flushLineBatch();
      drawViewport(ctx, cam, drawing, e, colors, style);
      continue;
    }
    if (
      e.type === "line" &&
      !e.normal &&
      !e.thickness &&
      !e.transparency &&
      !e.annotative
    ) {
      if (minPx > 0) {
        const dx = Math.abs(e.b.x - e.a.x) * cam.scale;
        const dy = Math.abs(e.b.y - e.a.y) * cam.scale;
        if (dx < minPx && dy < minPx) continue;
      }
      const l = look(drawing, e, colors, style, cam);
      if (l.dash.length === 0 && l.transparency === 0) {
        if (!batchOpen || l.color !== batchColor || l.width !== batchWidth) {
          flushLineBatch();
          ctx.strokeStyle = l.color;
          ctx.lineWidth = l.width;
          ctx.setLineDash([]);
          ctx.lineCap = "butt";
          ctx.lineJoin = "round";
          ctx.beginPath();
          batchColor = l.color;
          batchWidth = l.width;
          batchOpen = true;
        }
        const qa = worldToScreen(cam, e.a.x, e.a.y);
        const qb = worldToScreen(cam, e.b.x, e.b.y);
        ctx.moveTo(qa.x, qa.y);
        ctx.lineTo(qb.x, qb.y);
        continue;
      }
    }
    flushLineBatch();
    if (minPx > 0 && e.type !== "text" && e.type !== "point" && e.type !== "xline") {
      const b = drawing.drawnBounds(e);
      if ((b.maxX - b.minX) * cam.scale < minPx && (b.maxY - b.minY) * cam.scale < minPx) {
        continue;
      }
    }
    strokeEntity(ctx, cam, drawing, e, colors, style);
  }
  flushLineBatch();

  ctx.restore();
}

/**
 * Stroke ready-made polylines with an entity's own appearance (spec.md §9's
 * directed viewport).
 *
 * The projected counterpart of `strokeEntity`: the geometry has already been
 * decided — §16.4's direction reduced it to linework — and what is left is the
 * part of drawing an entity that is about the entity rather than its shape. So
 * colour, linetype and lineweight come through the SAME `look` every other
 * entity's do, which is what makes a projected elevation read as the drawing it
 * came from rather than as a wireframe dump.
 *
 * ⚠ Dashes are computed from the camera as usual, and that is correct rather than
 * lucky: the model camera inside a viewport already carries the plot scale, so a
 * hidden linetype in a 1:48 window is scaled by the same rule §7.2's PSLTSCALE
 * states for a plan viewport.
 */
function strokePaths(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  drawing: Drawing,
  entity: Entity,
  paths: readonly { x: number; y: number }[][],
  colors: RenderColors,
  style: RenderStyle,
  annoScale?: number,
  layerOf?: LayerLookup,
): void {
  const l = look(drawing, drawing.displayed(entity, annoScale), colors, style, cam, undefined, layerOf);
  ctx.save();
  ctx.strokeStyle = l.color;
  ctx.lineWidth = l.width;
  ctx.setLineDash(l.dash);
  ctx.beginPath();
  for (const path of paths) {
    if (path.length < 2) continue;
    for (let i = 0; i < path.length; i++) {
      const q = worldToScreen(cam, path[i].x, path[i].y);
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

/** One viewport: its frame, and the model geometry showing through it. */
function drawViewport(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  drawing: Drawing,
  v: Extract<Entity, { type: "viewport" }>,
  colors: RenderColors,
  style: RenderStyle,
): void {
  const active = drawing.activeViewport === v.id;
  drawViewportContents(ctx, cam, drawing, v, colors, style, active);
  // ⚠ The frame LAST, over what the window shows: it is stroked on the pixels
  // just inside the window's edge (`drawViewportFrame`), so drawn first it would
  // be painted over by any model line that reached the edge.
  drawViewportFrame(
    ctx,
    cam,
    v,
    active ? (colors.viewportActive ?? colors.selection) : (colors.viewportFrame ?? colors.defaultStroke),
    active,
  );
}

/** What a viewport shows through its window, clipped to it — everything but its frame. */
function drawViewportContents(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  drawing: Drawing,
  v: Extract<Entity, { type: "viewport" }>,
  colors: RenderColors,
  style: RenderStyle,
  active: boolean,
): void {
  if (!v.on) return;

  const rect = viewportScreenRect(cam, v);
  // A degenerate window would make the clip region empty and the save/restore
  // pointless work.
  if (!(rect.width > 0.5 && rect.height > 0.5)) return;

  ctx.save();
  // Clipped to the WINDOW: model geometry must not spill onto the sheet around
  // it, which is the entire reason a viewport is a window rather than a hole.
  //
  // To the LOOP, not the rectangle, which is the whole of §9's "model geometry
  // is clipped to that shape" on screen — the shape came out of `viewportLoop`,
  // so the clip and the frame stroked above it are one path.
  traceViewport(ctx, cam, v);
  ctx.clip();

  const modelCam = viewportCamera(cam, v);
  // §9's VPOVERRIDES: this window's layer table, patched. Built ONCE per
  // viewport rather than per entity — the common case returns the drawing's own
  // layer object unchanged, so the whole cost of the feature on a sheet that
  // uses none of it is one closure.
  const layerOf = lookupInViewport(v, (id) => drawing.layer(id));
  const frame = viewportFrame(v);
  if (frame) {
    // §9's DIRECTED viewport: linework projected along the view, not entities
    // drawn through a second camera. See `viewportProjection.ts` for why those are
    // different jobs — and note the culling goes with them: a 2D model box cannot
    // say what an elevation shows, because geometry above and below the box
    // projects into the window. So this walks model space, which is what "the
    // whole model contributes to a projection" costs.
    // ⚠ `ordered()`, so a projected elevation stacks the way the model does.
    for (const e of drawing.modelSpace().ordered()) {
      if (e.type === "viewport" || !drawing.visible(e)) continue;
      if (!drawing.visibleAt(e, v.scale)) continue;
      if (frozenInViewport(v, e.layerId)) continue;
      const paths = viewportLinework(e, v, frame, curveTolerance(modelCam));
      if (!paths.length) continue;
      strokePaths(ctx, modelCam, drawing, e, paths, colors, style, v.scale, layerOf);
    }
    ctx.restore();
    return;
  }
  // §2.3's GRID, under the ACTIVE window only (spec.md §9).
  //
  // ⚠ **Whose spacing was the open question, and the answer is that there is
  // only one.** GRIDUNIT is drawing-wide, and the camera is what decides what a
  // unit looks like — so the same setting draws paper-unit lines on the sheet
  // and MODEL-unit lines through the window, which is exactly the distinction a
  // drafter editing through a window needs and no second setting to keep in
  // step. On the UCS and at the current elevation, like model space's own,
  // because through an active window this IS model space.
  //
  // Drawn UNDER the model geometry and inside the clip, so it stops at the
  // frame. Active-only: a lattice in every window would be noise on a sheet
  // whose windows are finished drawings.
  //
  // ⚠ Unreachable from the DIRECTED branch above, and that is `activateViewport`
  // refusing a directed window rather than an accident — a lattice on the UCS
  // plane means nothing in a view projected along some other direction.
  if (active && style.windowGrid) {
    const g = style.windowGrid;
    drawGrid(
      ctx,
      modelCam,
      g.size.w,
      g.size.h,
      g.colors,
      g.style,
      drawing.ucs.current,
      drawing.currentElevation,
      g.parts,
    );
  }
  for (const e of drawing.queryModelVisible(viewportCullBounds(v))) {
    // A viewport inside a viewport is not a thing: model space has none, but
    // guarding keeps a hand-edited file from recursing.
    if (e.type === "viewport") continue;
    // ANNOALLVISIBLE, asked at the VIEWPORT's scale (§8.8): "an annotative
    // entity is hidden entirely in a viewport whose scale it does not support".
    // The cull above filtered at the DRAWING's scale, which is the right
    // question for model space and the wrong one for a sheet — so a viewport
    // showing 1:100 drops the labels that belong only at 1:50, while model
    // space, and the viewport beside it at 1:50, keep them.
    if (!drawing.visibleAt(e, v.scale)) continue;
    // §9's VPOVERRIDES: frozen in THIS window, whatever the drawing says. Asked
    // beside the annotative filter above because it is the same kind of question
    // — what this particular window shows — and asked HERE rather than inside
    // the layer lookup because a frozen layer draws nothing at all, which is not
    // something an appearance can express.
    if (frozenInViewport(v, e.layerId)) continue;
    // At the VIEWPORT's scale, not the drawing's: §8.8's "the same entity may be
    // visible simultaneously through two viewports at different scales, and must
    // render correctly in both".
    strokeEntity(ctx, modelCam, drawing, e, colors, style, undefined, v.scale, layerOf);
  }
  ctx.restore();
}

/**
 * Paint selection highlight and grips.
 *
 * Grips are drawn at a fixed SCREEN size on world-space anchors (spec.md §6.11),
 * so they stay 8px whatever the zoom.
 */
export const GRIP_PX = 8;

/** Which grip the cursor is over, and which is being edited. */
export interface GripState {
  hover: { entityId: string; index: number } | null;
  /**
   * The hot grips, per entity.
   *
   * ⚠ **A LIST of entities, not one**, since 2026-08-01: a grip drag can span
   * entities, because two lines meeting at a point are a CORNER and dragging it
   * must move both. Drawing only the first one hot would show one line's end
   * lit while both were about to move.
   */
  hot: readonly GripTarget[] | null;
  /**
   * Draw the highlight and NO grips — a command is running (spec.md §6.11:
   * grips appear on "selecting an entity with no active command").
   *
   * ⚠ Found by driving EXTRUDE: the profile picked at its selection prompt
   * showed grips, and a click on one at the height prompt made it HOT — a grip
   * STRETCH of the very outline being extruded, started in the middle of the
   * command, which the next Esc then cooled instead of cancelling.
   */
  hidden?: boolean;
}

/**
 * The translucent outline of every OTHER supported scale (spec.md §8.8).
 *
 * Outlines rather than full geometry, and that is the decision worth recording:
 * a ghost drawn as real text would put four legible labels on top of each other
 * and make the selection unreadable, where four nested boxes say "this is one
 * object at four sizes" at a glance. It is what the feature is for.
 *
 * Skipped entirely in the ordinary case — nothing selected is annotative, or
 * what is has no list — so a drawing that does not use §8.8 pays one loop.
 */
function drawAnnotativeGhosts(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  drawing: Drawing,
  colors: RenderColors,
): void {
  const current = drawing.annotationScale;
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1;
  ctx.strokeStyle = colors.selection;
  // Dashed, so a ghost cannot be mistaken for the solid highlight of the size
  // that is actually current — they are the same colour on purpose, since they
  // are the same object.
  ctx.setLineDash([4, 3]);
  for (const id of drawing.selected) {
    const source = drawing.get(id);
    if (!source || !drawing.visible(source)) continue;
    const scales = scalesOf(source);
    if (!scales) continue;
    for (const s of scales) {
      if (sameScale(s, current)) continue;
      const b = entityBounds(drawing.displayed(source, s));
      const tl = worldToScreen(cam, b.minX, b.maxY);
      const br = worldToScreen(cam, b.maxX, b.minY);
      ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
    }
  }
  ctx.restore();
}

export function drawSelection(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  drawing: Drawing,
  colors: RenderColors,
  grips?: GripState,
  // Needed only for §5.7's point symbol, whose shape and size are drawing-wide:
  // a highlighted point has to trace the SAME symbol as the unhighlighted one,
  // and the default would draw a cross over a square.
  style: RenderStyle = DEFAULT_STYLE,
): void {
  if (!drawing.selected.size) return;
  ctx.save();
  /**
   * ⛔⛔ **ONE look for a selection, however it was made** — `selectionHighlight.ts`.
   * A command's pending pick (picked at its "Select objects" prompt, or a
   * preselection it took) was drawn GREY here, `grips.hidden ? pending :
   * selection`; reported 2026-10-30 as "just slightly gray". `hidden` still
   * hides the grips below — a command is running — and nothing else.
   *
   * ⚠ The passes depend on the SURFACE the highlight is drawn over: the canvas
   * in model space, the paper on a sheet. Where the selection colour cannot
   * clear 3:1 on it, a halo goes underneath.
   */
  const surface =
    drawing.activeSpace === MODEL_SPACE ? colors.canvasBackground : (colors.sheet ?? "#ffffff");
  const passes = selectionHighlightPasses(colors.selection, surface);
  const core = passes[passes.length - 1];
  ctx.lineWidth = core.width;
  ctx.strokeStyle = core.color;
  // The highlight is deliberately SOLID regardless of the entity's linetype: its
  // job is to show what is selected, and a dashed highlight on dashed geometry is
  // hard to tell from the geometry itself.
  ctx.setLineDash([]);

  // §8.8's SELECTION GHOSTS, under the highlight so they never obscure it:
  // "selecting an annotative entity in model space shows the active scale solid
  // plus translucent outlines at every other supported scale". It is the one
  // place a drafter can SEE that a label is a set of sizes rather than one, and
  // the one place they can tell at a glance which scales it belongs at.
  drawAnnotativeGhosts(ctx, cam, drawing, colors);

  for (const id of drawing.selected) {
    const source = drawing.get(id);
    if (!source || !drawing.visible(source)) continue;
    // Resolved like everything else that measures an entity (§8.8): a highlight
    // drawn round the paper-size box of an annotative label would be a box
    // nowhere near the glyphs it is supposed to be highlighting.
    const e = drawing.displayed(source);
    if (e.type === "dimension") {
      /**
       * ⛔⛔ **A selected dimension was a BOX**, drawn round `entityBounds` like
       * a text's, because it has "no single stroked path to highlight".
       * Reported 2026-10-30: *"it makes a blue box around the dimension rather
       * than making the dim itself blue"*. A dimension IS strokes — extension
       * lines, a dimension line or arc, arrowheads, a number — and the
       * renderer already draws every one of them from `dimensionGeometry`; the
       * highlight draws the same picture again in the highlight colour, as a
       * selected line is its own path again. Every kind, leaders included
       * (a leader is a dimension kind), in model space and on a sheet alike —
       * this function is both.
       *
       * ⚠ The style's own TEXT colour is cleared, or the number would keep it
       * and only the lines would light; and §8.2's mask is not drawn, so the
       * highlight cannot paint a background box over the geometry under the
       * text — the very box this replaces.
       */
      const dimStyle = drawing.dimStyleFor(e);
      const geometry = dimensionGeometry(
        e,
        dimStyle,
        drawing.formatMeasurement(e.measurement, dimStyle, measurementKind(e)),
      );
      if (geometry) {
        for (const pass of passes) {
          drawDimension(
            ctx,
            cam,
            // ⚠ No mask colour is passed (the last argument), which is what
            // keeps §8.2's mask out of the highlight — `drawText` paints a mask
            // only in a colour it is given.
            e,
            geometry,
            { ...dimStyle, textColor: null },
            drawing.textStyle(dimStyle.textStyleId),
            pass.color,
            pass.width,
          );
        }
      }
      continue;
    }
    if (e.type === "text") {
      // No single stroked path to highlight, so outline the box the entity
      // occupies — which is close to what it picks by.
      const b = entityBounds(e);
      const tl = worldToScreen(cam, b.minX, b.maxY);
      const br = worldToScreen(cam, b.maxX, b.minY);
      for (const pass of passes) {
        ctx.strokeStyle = pass.color;
        ctx.lineWidth = pass.width;
        ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      }
      continue;
    }
    ctx.beginPath();
    tracePath(ctx, cam, e, style);
    for (const pass of passes) {
      ctx.strokeStyle = pass.color;
      ctx.lineWidth = pass.width;
      ctx.stroke();
    }

    /**
     * §7.5's CLIPPING BOUNDARY, drawn while the reference is selected.
     *
     * Other CAD programs make this a setting (XCLIPFRAME) and Draft does not need
     * one: a frame that is always on is furniture on every plot, and one that is
     * always off makes a clipped reference unexplainable — a drafter sees geometry
     * stopping at a line that is not there. Tying it to SELECTION answers both,
     * and needs no setting, no command and nothing to discover: the way to ask
     * "why does this stop here" is to click it.
     *
     * DASHED, unlike everything else in this function, and the exception is the
     * point: the boundary is not geometry. It does not plot, it cannot be
     * snapped to, and drawing it solid in the selection colour would make it
     * look like part of what was selected.
     */
    if (source.type === "blockref") {
      const loop = worldClipLoop(source, drawing.block(source.definitionId));
      if (loop) {
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        loop.forEach((p, i) => {
          const s = worldToScreen(cam, p.x, p.y);
          if (i === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x, s.y);
        });
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  const gripPx = Math.max(4, Math.min(24, style.gripSizePx ?? GRIP_PX));
  const gripHollow = style.gripStyle === "hollow";
  const gripLinePx = Math.max(1, Math.min(4, style.gripLineWidthPx ?? 1.5));
  const half = gripPx / 2;
  for (const id of grips?.hidden ? [] : drawing.selected) {
    const source = drawing.get(id);
    if (!source || !drawing.visible(source)) continue;
    // Grips only where a drag would mean something (§16.1): the HIGHLIGHT above
    // still draws, because a selection a drafter cannot see is worse than one
    // they cannot drag, and `Drawing.grippable` says which is which.
    if (!drawing.grippable(source)) continue;
    const e = drawing.displayed(source);
    // §6.10's PARAMETER grips are drawn as DIAMONDS rather than squares, and the
    // shape is the whole of the feedback: every other grip goes where it is
    // dropped, and these change a number instead. A drafter who cannot tell them
    // apart before dragging finds out by dragging, which is the one way to learn
    // it that costs an undo.
    //
    // A diamond rather than the conventional arrow because an arrow claims a
    // DIRECTION, and this function is handed positions with no vocabulary for
    // which way a handle points. Saying "not a position" honestly beats saying "that way"
    // and being wrong on the row axis of a rotated grid.
    // §17.6: the block table, so a COMPONENT's parameter handles are drawn.
    // The same lookup `DrawingView` hit-tests with — the two must see the same
    // list or a drafter clicks a diamond and gets a different parameter.
    const blocks = (bid: string) => drawing.block(bid);
    const roles = gripRoles(e, blocks);
    const compGrips = source.type === "blockref" && e.type === "blockref" ? worldComponentGrips(e, blocks) : [];
    const compDef = source.type === "blockref" ? blocks(source.definitionId) : undefined;
    const drawDiamond = (p: { x: number; y: number }, size: number) => {
      const r = size * 0.72;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - r);
      ctx.lineTo(p.x + r, p.y);
      ctx.lineTo(p.x, p.y + r);
      ctx.lineTo(p.x - r, p.y);
      ctx.closePath();
    };
    const fillGrip = (p: { x: number; y: number }, size: number, parameter: boolean) => {
      if (!parameter) {
        ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
        return;
      }
      drawDiamond(p, size);
      ctx.fill();
    };
    const strokeGrip = (p: { x: number; y: number }, size: number, parameter: boolean) => {
      if (!parameter) {
        ctx.strokeRect(p.x - size / 2, p.y - size / 2, size, size);
        return;
      }
      drawDiamond(p, size);
      ctx.stroke();
    };
    gripPoints(e, blocks).forEach((g, i) => {
      const p = worldToScreen(cam, g.x, g.y);
      const isHot = isHotGrip(grips?.hot ?? null, id, i);
      const isHover = grips?.hover?.entityId === id && grips.hover.index === i;
      const param = roles[i] === "parameter";
      const compGrip = param && i > 0 ? compGrips[i - 1] : undefined;
      if (compGrip && (isHot || isHover)) {
        // Subtle dashed axis guide + live `<label> = <value>` pill for dynamic block flexing.
        const guideLen = 30;
        const sx = compGrip.dir.x * guideLen;
        const sy = -compGrip.dir.y * guideLen;
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = isHot ? colors.gripHot : colors.gripHover;
        ctx.beginPath();
        ctx.moveTo(p.x - sx, p.y - sy);
        ctx.lineTo(p.x + sx, p.y + sy);
        ctx.stroke();

        const pill = componentGripPillText(compDef, compGrip);
        ctx.setLineDash([]);
        ctx.font = "600 11px system-ui, sans-serif";
        const tw = typeof ctx.measureText === "function" ? ctx.measureText(pill).width : pill.length * 6.5;
        const pw = Math.ceil(tw) + 12;
        const ph = 18;
        const px = p.x - pw * 0.5;
        const py = p.y - gripPx - ph - 4;
        ctx.fillStyle = colors.canvasBackground ?? "#14161a";
        ctx.strokeStyle = isHot ? colors.gripHot : colors.grip;
        ctx.lineWidth = 1.25;
        ctx.fillRect(px, py, pw, ph);
        ctx.strokeRect(px, py, pw, ph);
        ctx.fillStyle = colors.defaultStroke;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(pill, p.x, py + ph * 0.5 + 0.5);
        ctx.restore();
      }
      // Hot grips read red and filled, hovered grips are enlarged and outlined —
      // distinct enough to tell at a glance which state a grip is in, which is the
      // whole point of the feedback (spec.md §6.11).
      if (isHot) {
        ctx.fillStyle = colors.gripHot;
        fillGrip(p, gripPx, param);
      } else if (isHover) {
        ctx.lineWidth = gripHollow ? gripLinePx + 0.5 : 1;
        ctx.strokeStyle = colors.gripHover;
        if (gripHollow) {
          strokeGrip(p, gripPx + 2, param);
        } else {
          ctx.fillStyle = colors.grip;
          fillGrip(p, gripPx + 2, param);
          if (param) ctx.stroke();
          else ctx.strokeRect(p.x - half - 1.5, p.y - half - 1.5, gripPx + 3, gripPx + 3);
        }
      } else if (gripHollow) {
        ctx.lineWidth = gripLinePx;
        ctx.strokeStyle = colors.grip;
        strokeGrip(p, gripPx, param);
      } else {
        ctx.fillStyle = colors.grip;
        fillGrip(p, gripPx, param);
      }
    });
  }
  ctx.restore();
}
