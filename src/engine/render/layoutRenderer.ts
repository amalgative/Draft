import { screenToWorld, worldToScreen, type Bounds, type CameraState } from "../viewport/camera";
import {
  isRectangularViewport,
  viewportLoop,
  viewportModelBounds,
  viewportRect,
  type ViewportEntityFields,
} from "../scene/layout";
import type { PaperSize } from "../scene/layout";
import { HARDWARE_MARGIN_INCHES, sheetPrintableRect } from "../scene/plotPresets";
import type { BaseUnit } from "../units/units";
import { noMargins, type PlotMargins } from "../../ui/common/plotDialogModel";
import { viewportFrame, viewportTargetInView } from "./viewportProjection";

/**
 * Layout (paper space) rendering (spec.md §9).
 *
 * A layout is drawn at 1:1 in paper units, so the paper camera is the ordinary
 * one. What is special is the VIEWPORT: inside its rectangle, model space is
 * drawn through a second camera whose scale is the paper camera's multiplied by
 * the viewport's plot scale.
 */

/**
 * The camera that draws MODEL space inside a viewport.
 *
 * Composition, not a separate render pass: `paper.scale × viewport.scale` is
 * pixels per model unit, and the offset is whatever puts the viewport's target
 * at the centre of its window on screen. Deriving it here means the renderer,
 * hit-testing and any future plot path all agree about where the model appears.
 */
export function viewportCamera(paper: CameraState, v: ViewportEntityFields): CameraState {
  const scale = paper.scale * (v.scale > 0 ? v.scale : 1);
  // Screen position of the window's centre, in the paper camera.
  const centre = worldToScreen(paper, v.center.x, v.center.y);
  // WHERE THE TARGET IS, in whatever coordinates the geometry will arrive in
  // (spec.md §9's view direction). For a plan viewport that is the target itself,
  // which is what it has always been. For a DIRECTED one the geometry arrives
  // projected, so the framing has to be the target's projection — otherwise the
  // window centres on a plan coordinate read as a view coordinate, and the sheet
  // is framed further from the chosen point the further the view is from a plan.
  const frame = viewportFrame(v);
  const at = frame ? viewportTargetInView(v, frame) : v.target;
  return {
    scale,
    // worldToScreen is `offset + world * scale` in X and `offset - world * scale`
    // in Y, so the offsets are what makes the target land on that centre.
    offsetX: centre.x - at.x * scale,
    offsetY: centre.y + at.y * scale,
  };
}

/**
 * The INVERSE of `viewportCamera`: what a viewport must store to be looked
 * through by `model` (spec.md §9's space activation).
 *
 * This is what makes navigating inside an activated viewport ordinary rather
 * than a second set of formulae. Every gesture the pane already knows — `pan`,
 * `zoomAt`, `fitBounds`, `windowCamera` — is applied to the viewport's own
 * camera, and this turns the camera it produces back into the two fields the
 * entity holds. A viewport's view IS a camera; the entity stores its inverse.
 *
 * The target is the model point at the window's CENTRE, which is what
 * `viewportCamera` puts there, and the scale is the pixels-per-model-unit
 * divided back out by the paper camera's own zoom — so zooming the SHEET, which
 * changes `paper.scale`, leaves the plotted scale alone.
 *
 * ⚠ Only meaningful for a PLAN viewport. A directed one frames its target's
 * PROJECTION (see `viewportCamera`), and a projection cannot be inverted to a
 * plan point — which is one of the reasons §9's activation refuses one.
 */
export function viewportFromCamera(
  paper: CameraState,
  v: ViewportEntityFields,
  model: CameraState,
): { target: { x: number; y: number }; scale: number } {
  const centre = worldToScreen(paper, v.center.x, v.center.y);
  return {
    target: screenToWorld(model, centre.x, centre.y),
    scale: paper.scale > 0 ? model.scale / paper.scale : v.scale,
  };
}

/**
 * §9's window as a SCREEN-space loop.
 *
 * The rectangle's four corners, or the boundary's own vertices — `viewportLoop`
 * decides, so the frame, the clip and the pointer cannot disagree about the
 * shape. Screen pixels rather than paper, because both consumers are canvas
 * paths and converting twice is how the outline and the clip drift by a pixel.
 */
export function viewportScreenLoop(
  paper: CameraState,
  v: ViewportEntityFields,
): { x: number; y: number }[] {
  return viewportLoop(v).map((p) => worldToScreen(paper, p.x, p.y));
}

/** Trace the window's outline on `ctx`. Does not stroke, fill or clip. */
export function traceViewport(
  ctx: CanvasRenderingContext2D,
  paper: CameraState,
  v: ViewportEntityFields,
): void {
  const loop = viewportScreenLoop(paper, v);
  ctx.beginPath();
  loop.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
}

/** The viewport's window in SCREEN pixels, for clipping. */
export function viewportScreenRect(
  paper: CameraState,
  v: ViewportEntityFields,
): { x: number; y: number; width: number; height: number } {
  const r = viewportRect(v);
  const topLeft = worldToScreen(paper, r.minX, r.maxY);
  const bottomRight = worldToScreen(paper, r.maxX, r.minY);
  return {
    x: topLeft.x,
    y: topLeft.y,
    width: bottomRight.x - topLeft.x,
    height: bottomRight.y - topLeft.y,
  };
}

/** The model-space region a viewport shows, for culling. */
export function viewportCullBounds(v: ViewportEntityFields): Bounds {
  return viewportModelBounds(v);
}

/**
 * The unprintable border every plotter has, in INCHES.
 *
 * A quarter of an inch, which is the conventional hardware margin and what
 * §13.1's page setup assumes. **In paper units rather than pixels**, for the
 * reason §13.1a's curve tolerance had to move: a margin measured on the DEVICE
 * would grow and shrink as the drafter zoomed, and this is a fact about the
 * sheet rather than about the view of it.
 *
 * ⚠⚠ **INCHES, and `drawSheet` drew it as SHEET units** until
 * fix/066-small-five — a quarter of a MILLIMETRE on a millimetre sheet, while
 * the plot side fitted to 6.35 mm. It is converted now, by the plot side's own
 * `hardwareMargin` (through `sheetPrintableRect`), so the frame on screen and
 * the fit on paper are one number.
 */
export const PRINTABLE_MARGIN = HARDWARE_MARGIN_INCHES;

/**
 * Draw the sheet itself: the paper, its edge, and a printable-area margin.
 *
 * The sheet is drawn as an actual filled rectangle rather than by recolouring the
 * whole canvas, because a layout is a physical object with edges — the drafter
 * needs to see where the paper stops.
 *
 * ⚠⚠ **The margin was in this docstring and in nothing else.** The sentence
 * above has named three things since the function was written and drew two of
 * them. A plain white rectangle tells a drafter the paper's edge is the limit,
 * so a title block laid against it is one that plots cropped — and the first
 * time they find out is from a print. **A promise in a comment reads exactly like
 * a description of the code**, which is why nobody re-read it; this is the third
 * comment this session found outliving its own subject.
 */
export function drawSheet(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  paper: PaperSize,
  /** The unit the paper is in — the drawing's — which the quarter INCH is converted to. */
  base: BaseUnit,
  colors: { sheet: string; edge: string; shadow: string; margin?: string },
  /**
   * The sheet's OWN non-printing border (decided 2026-10-06: bleed means
   * margins), in paper units. ⚠ ONE dashed frame, never two, or a drafter is
   * left guessing which one counts: per side the tighter of this and the
   * hardware margin (`sheetPrintableRect`, 2026-10-19). Margins wider than the
   * quarter inch — the usual case — are drawn exactly as they were.
   */
  margins?: PlotMargins,
): void {
  const topLeft = worldToScreen(cam, 0, paper.height);
  const bottomRight = worldToScreen(cam, paper.width, 0);
  const w = bottomRight.x - topLeft.x;
  const h = bottomRight.y - topLeft.y;

  ctx.save();
  // A drop shadow, so the sheet reads as sitting ON the background rather than
  // being a differently-coloured region of it.
  ctx.fillStyle = colors.shadow;
  ctx.fillRect(topLeft.x + 4, topLeft.y + 4, w, h);
  ctx.fillStyle = colors.sheet;
  ctx.fillRect(topLeft.x, topLeft.y, w, h);
  ctx.strokeStyle = colors.edge;
  ctx.lineWidth = 1;
  ctx.strokeRect(topLeft.x + 0.5, topLeft.y + 0.5, w, h);

  /**
   * ⛔⛔ **The dashed line is `sheetPrintableRect`** — the rectangle `MVIEW Fit`
   * and the presets fill (`viewportArrangement.printableArea` reads the same
   * function), so a window placed by them sits exactly on this line (ruled
   * 2026-10-19, "Inside the dashed line"). Per side, the tighter of the sheet's
   * margin and the hardware quarter inch. The dash says which applies: [6, 3]
   * when the sheet has margins, [4, 4] for the hardware border alone.
   */
  if (colors.margin) {
    const r = sheetPrintableRect(paper, margins, base);
    const a = worldToScreen(cam, r.minX, r.maxY);
    const b = worldToScreen(cam, r.maxX, r.minY);
    // ⚠ Skipped when it would invert on screen: at a far zoom the inset can
    // exceed half the width, and the rectangle would then draw a box larger
    // than the paper it describes.
    if (b.x - a.x > 0 && b.y - a.y > 0) {
      ctx.strokeStyle = colors.margin;
      if (!noMargins(margins)) {
        ctx.setLineDash([6, 3]);
        ctx.strokeRect(a.x + 0.5, a.y + 0.5, b.x - a.x, b.y - a.y);
      } else {
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      }
    }
  }
  ctx.restore();
}

/**
 * Draw a viewport's frame.
 *
 * A LOCKED viewport is drawn differently, because "why won't this zoom" is the
 * question a locked viewport exists to answer and the drafter has to be able to
 * see the answer (§9).
 *
 * An ACTIVE one is drawn heavier, for the same reason the status bar grows a
 * MODEL button beside it: §9's activation is a mode, and a mode with no sign of
 * being in it is a trap — a click that edits the model instead of the sheet
 * looks exactly like a click that edits the sheet until something moves.
 */
export function drawViewportFrame(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  v: ViewportEntityFields,
  color: string,
  active = false,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.setLineDash(v.locked ? [6, 3] : []);
  const width = active ? 3 : 1;
  /**
   * ⛔⛔ **A RECTANGULAR window's frame is stroked on WHOLE DEVICE PIXELS, just
   * INSIDE its edge** (fixed 2026-10-19, `feat/067-sheet-panel-icons`).
   *
   * Driving 0.6.6 found a viewport with "no frame of its own": `MVIEW Fit` on a
   * sheet. The frame WAS drawn — it was centred on the window's edge at whatever
   * fraction of a pixel the camera put it, so a 1 px black line became two
   * columns of 50 % grey, and on the sheet those two columns sat exactly on the
   * paper's own edge or on the dashed printable-area line. Measured in
   * WebKitGTK on the real renderer: the frame and the dashed line merged into one
   * dashed-looking stroke, and nothing on the screen said "a window starts here".
   *
   * Snapped, the frame is an opaque line that covers the dashed line under it,
   * and it sits INSIDE the window, so a window filling the paper draws its frame
   * on the paper rather than on the dark canvas round it.
   *
   * ⚠ A §9 BOUNDARY (a clipped window) keeps the exact path: snapping a diagonal
   * or a tessellated circle would put the frame up to a pixel off its own clip
   * along every edge that is not vertical or horizontal — the reason the old
   * half-pixel offset was removed for every shape. A rectangle's frame is now at
   * most one pixel INSIDE its clip edge, never outside it, and it is stroked
   * AFTER the window's contents (`drawViewport`), so nothing seen through the
   * window paints over it.
   */
  const crisp = isRectangularViewport(v) ? crispFrameRect(ctx, cam, v, width) : null;
  if (crisp) {
    ctx.lineWidth = crisp.lineWidth;
    ctx.beginPath();
    ctx.rect(crisp.x, crisp.y, crisp.w, crisp.h);
    ctx.stroke();
  } else {
    ctx.lineWidth = width;
    traceViewport(ctx, cam, v);
    ctx.stroke();
  }
  ctx.restore();
}

/** Device pixels per CSS pixel on `ctx` — `CanvasStack` scales by the DPR; 1 when it cannot say. */
function deviceScale(ctx: CanvasRenderingContext2D): number {
  const m = typeof ctx.getTransform === "function" ? ctx.getTransform() : undefined;
  const k = m && typeof m.a === "number" ? Math.abs(m.a) : 1;
  return k > 0 ? k : 1;
}

/**
 * A rectangular viewport's frame as a path on whole device pixels: `cssWidth`
 * rounded to whole device pixels, covering the pixels just INSIDE the window's
 * edge. Null when the window is too small on screen to hold its own frame, so
 * the caller falls back to the exact path rather than drawing an inverted box.
 *
 * Exported for its test (`viewportFrameVisible.test.ts`).
 */
export function crispFrameRect(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  v: ViewportEntityFields,
  cssWidth: number,
): { x: number; y: number; w: number; h: number; lineWidth: number } | null {
  const r = viewportRect(v);
  const tl = worldToScreen(cam, r.minX, r.maxY);
  const br = worldToScreen(cam, r.maxX, r.minY);
  const k = deviceScale(ctx);
  const n = Math.max(1, Math.round(cssWidth * k));
  // ⚠ A hair of slack, so an edge that is a whole pixel up to floating-point
  // noise is not pushed a whole pixel further in.
  const left = Math.ceil(tl.x * k - 1e-6);
  const top = Math.ceil(tl.y * k - 1e-6);
  const right = Math.floor(br.x * k + 1e-6);
  const bottom = Math.floor(br.y * k + 1e-6);
  if (right - left < 2 * n || bottom - top < 2 * n) return null;
  return {
    x: (left + n / 2) / k,
    y: (top + n / 2) / k,
    w: (right - left - n) / k,
    h: (bottom - top - n) / k,
    lineWidth: n / k,
  };
}
