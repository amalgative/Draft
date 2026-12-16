import {
  plotSheet,
  plotPageRect,
  strokeWidthPoints,
  POINTS_PER_INCH,
  inkOptions,
  type PlotInkOptions,
  type PaperRect,
  type PlotSink,
} from "./plotSheet";
import {
  deviceToPaper,
  fitCamera,
  paperToDevice,
  sheetCamera,
  zoomAt,
  type PlotPlacement,
  type PreviewCamera,
} from "../../ui/common/plotCamera";
import { faceOf, plotTextLayout, plotTextTransform } from "./plotText";
import { isEmptyFormat, type RunFormat } from "../scene/textRuns";
import { cssFont, underlineMetrics, type TextStyle } from "../scene/textStyle";
import type { PlotContext, PlotPrimitive, PlotRaster, PlotText } from "./plotGeometry";
import { placedCorners } from "../scene/underlay";
import { createCanvasHatchGradient } from "../render/hatchRenderer";
import { loopsBounds } from "../scene/hatch";
import type { Drawing } from "../scene/drawing";
import type { Layout } from "../scene/layout";
import type { Point } from "../geometry/vec";

/**
 * Painting a plotted sheet to a canvas — §14 gap 4's VISUAL plot preview.
 *
 * The second consumer of `plotSheet`'s decisions, and it exists so that "what
 * will be on the paper" is a question with one answer. The preflight report
 * (§13.1a) says what will not reach the paper; this SHOWS what will.
 *
 * ⚠ **Nothing here decides what is plotted.** Every entity, colour, weight and
 * clip arrives already resolved. What this file knows is a canvas: pixels, a
 * downward Y axis, and the browser's own font metrics.
 *
 * ⚠ **PHYSICAL sizes go through POINTS, not through the zoom.** A lineweight is
 * millimetres of ink (§7.3) and text below a point is dropped on the paper — so
 * both are computed from the sheet's physical size and then converted to pixels,
 * which is what lets the preview show a hairline as a hairline and keeps a
 * zoomed-in preview showing the same glyphs the PDF will contain.
 */

/**
 * ⚠⚠ **The camera itself is PORTABLE and lives in `ui/common/plotCamera.ts`.**
 *
 * Framing, panning and zooming a sheet of paper are the same arithmetic in
 * every application that previews a plot, and a shared preview component cannot
 * own its pan and zoom without them — `portable.test.ts` forbids it reaching in
 * here for them. So the one implementation sits on the portable side and this
 * module, which has always been where the rest of the app asks for a camera,
 * re-exports it under the names it always used. No call site moved.
 */
export { fitCamera, paperToDevice, deviceToPaper, zoomAt, type PlotPlacement, type PreviewCamera };

export { sheetRect, plotPageRect, type PaperRect } from "./plotSheet";

/** The paper a plot lands on, when it is not the sheet's own. */
export interface PlotPaper {
  width: number;
  height: number;
}

/**
 * The PAGE — the rectangle a plot actually produces, in paper units.
 *
 * ⚠⚠ **One answer, shared by the preview and by the camera that frames it.**
 * `fitCamera` needs this and so does the paint; two of them is how the preview
 * came to be framed on the SHEET while painting a piece of ARCH-A paper
 * somewhere off to one side. It matches `plotLayoutToPdf`'s page arithmetic
 * line for line — the paper when one is chosen, and the sheet scaled by the
 * output factor when there is not.
 */
export function plotPaperRect(
  layout: Layout,
  options: { window?: PaperRect; paper?: PlotPaper; outputScale?: number } = {},
): PaperRect {
  const sheet = plotPageRect(layout, options.window);
  if (options.paper) {
    return { min: { x: 0, y: 0 }, max: { x: options.paper.width, y: options.paper.height } };
  }
  const factor = scaleFactor(options.outputScale);
  return {
    min: sheet.min,
    max: {
      x: sheet.min.x + (sheet.max.x - sheet.min.x) * factor,
      y: sheet.min.y + (sheet.max.y - sheet.min.y) * factor,
    },
  };
}

/**
 * The output scale, refused rather than divided by.
 *
 * ⚠ `outputScaleProblem` already turns a factor of zero into a sentence in the
 * dialog, but the paint is reached by other routes and a zero here would put an
 * infinity into a camera centre — a blank preview with no error anywhere.
 */
function scaleFactor(outputScale: number | undefined): number {
  const factor = outputScale ?? 1;
  return Number.isFinite(factor) && factor > 0 ? factor : 1;
}

/**
 * Re-size a CSS font string to a pixel height.
 *
 * `cssFont` bakes the WORLD height into the string it builds, which is the right
 * thing for the screen renderer and the wrong size here — so the number is
 * replaced rather than the family being re-derived, and the weight, slant and
 * family a text style chose all survive.
 */
export function fontAtSize(font: string, px: number): string {
  const sized = font.replace(/(\d*\.?\d+)px/, `${px}px`);
  // A string with no size in it is not one `cssFont` produced; rather than draw
  // at whatever the canvas last had, fall back to a plain sized font.
  return sized === font && !/\d+px/.test(font) ? `${px}px sans-serif` : sized;
}

/** An image a sink can draw synchronously, with its own pixel size. */
export type PlotDrawable = CanvasImageSource & { width: number; height: number };

export interface PlotCanvasOptions {
  /** How many POINTS one paper unit is — the sheet's physical size. */
  pointsPerPaperUnit?: number;
  /**
   * What every lineweight is multiplied by — see `PlotOptions.scaleLineweights`.
   *
   * ⚠ The PREVIEW floors ink at one pixel and the PDF does not, so a scaled-down
   * weight stops thinning on screen before it stops thinning on paper. That is
   * the existing hairline rule and it is right for a screen; it does mean the
   * preview cannot show the difference between 0.09 mm and 0.05 mm.
   */
  weightScale?: number;
  /**
   * The colour of the paper.
   *
   * A PARAMETER rather than a token lookup, on the rule §8.2 already follows: a
   * mask matches the surface it is drawn on, and here that surface is whatever
   * the preview painted the sheet.
   */
  paperColor?: string;
  /**
   * The decoded page for a raster primitive.
   *
   * ⚠ Prepared before the walk, exactly as `plotPdf` prepares its faces:
   * decoding bytes is async and `draw` is not. Absent, a raster draws nothing —
   * the honest answer for a caller that did not prepare one, and the same shape
   * as an absent `arrayItems`.
   */
  image?: (r: PlotRaster) => PlotDrawable | null;
  /**
   * The page for one underlay entity — see `PlotContext.underlayImage`.
   *
   * ⚠⚠ **BOTH of these, or the preview and the paper come apart.** `image`
   * resolves a primitive to something drawable; this decides whether the
   * primitive is emitted at all. A preview given only `image` would draw no
   * underlays while the PDF drew them, which §13.1b says a preview must never
   * do — and it would look like the plot had invented a background.
   */
  underlayImage?: PlotContext["underlayImage"];
}

/**
 * The canvas sink: paper units in, pixels out.
 *
 * Exported for its own tests — a recording context can be handed a sink and
 * asked what it drew, which is the only way to assert that a hairline is a
 * hairline and that a mask lands under its glyphs rather than over them.
 */
export class CanvasSink implements PlotSink {
  private readonly pixelsPerPoint: number;
  private readonly paperColor: string;
  /** What every lineweight is multiplied by — the PDF sink's `weightScale`. */
  private readonly weightScale: number;
  /** See `PlotCanvasOptions.image` — prepared before the walk. */
  private readonly image?: (r: PlotRaster) => PlotDrawable | null;

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly cam: PreviewCamera,
    options: PlotCanvasOptions = {},
  ) {
    this.pixelsPerPoint = cam.scale / (options.pointsPerPaperUnit ?? POINTS_PER_INCH);
    this.paperColor = options.paperColor ?? "#ffffff";
    // ⚠ ONE unless asked, so every preview ever drawn is unchanged.
    this.weightScale = options.weightScale ?? 1;
    this.image = options.image;
  }

  private at = (p: Point): Point => paperToDevice(this.cam, p);

  /** A paper length in pixels. */
  private length = (n: number): number => n * this.cam.scale;

  /**
   * A lineweight in millimetres as pixels of ink.
   *
   * Through the plot's own points rule, so the preview and the PDF agree about
   * what a hairline is; then floored at one pixel, because a stroke thinner than
   * a pixel is antialiased towards invisible and a drafter would read it as a
   * line that is not going to plot.
   */
  private inkWidth = (mm: number): number =>
    Math.max(strokeWidthPoints(mm) * this.weightScale * this.pixelsPerPoint, 1);

  /**
   * §7.1's TRANSPARENCY, applied ONCE for every shape rather than in each arm.
   *
   * ⚠⚠ **A canvas alpha is a state, and `drawOne` has five early returns** —
   * three of which `save()` and two of which do not — so setting it inside the
   * dispatch would have leaked on some primitives and not others, which reads
   * as *the drawing goes faint after one particular object*. `try`/`finally`
   * around the whole dispatch is the only restore reached by every route.
   *
   * ⚠ The conversion lives here and in `plotPdf`, and nowhere between: a
   * primitive carries TRANSPARENCY, a device wants ALPHA, and the two run in
   * opposite directions.
   */
  draw(primitive: PlotPrimitive): void {
    const transparency = primitive.transparency ?? 0;
    if (transparency === 0) {
      this.drawOne(primitive);
      return;
    }
    const prior = this.ctx.globalAlpha;
    try {
      this.ctx.globalAlpha = prior * (1 - transparency);
      this.drawOne(primitive);
    } finally {
      this.ctx.globalAlpha = prior;
    }
  }

  private drawOne(primitive: PlotPrimitive): void {
    if (primitive.kind === "stroke") {
      const pts = primitive.points.map(this.at);
      if (pts.length < 2) return;
      this.ctx.save();
      this.ctx.strokeStyle = primitive.color;
      this.ctx.lineWidth = this.inkWidth(primitive.lineweight);
      this.ctx.setLineDash(primitive.dashes.map(this.length));
      this.ctx.beginPath();
      this.ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) this.ctx.lineTo(pts[i].x, pts[i].y);
      this.ctx.stroke();
      this.ctx.restore();
      return;
    }

    if (primitive.kind === "fill") {
      // EVEN-ODD, which is where this differs from the PDF sink and is the same
      // decision: §7.6's clipper does not care which way a boundary was drawn, so
      // the PDF writer imposes a winding to get nonzero holes and the canvas asks
      // for the rule that needs no winding at all. A hatched wall with an opening
      // must come out with the opening in it, not painted over.
      this.ctx.save();
      const bounds = primitive.gradient ? loopsBounds(primitive.loops) : null;
      this.ctx.fillStyle =
        primitive.gradient && bounds
          ? createCanvasHatchGradient(this.ctx, bounds, primitive.gradient, this.at)
          : primitive.color;
      this.ctx.beginPath();
      for (const loop of primitive.loops) {
        const pts = loop.map(this.at);
        if (pts.length < 3) continue;
        this.ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) this.ctx.lineTo(pts[i].x, pts[i].y);
        this.ctx.closePath();
      }
      this.ctx.fill("evenodd");
      this.ctx.restore();
      return;
    }

    if (primitive.kind === "raster") {
      this.drawRaster(primitive);
      return;
    }
    if (primitive.kind === "text") {
      this.drawText(primitive);
      return;
    }
    // ⚠⚠ **THE TAIL USED TO ASSUME TEXT.** Every sink here is a chain of `if`s,
    // and whatever fell past them went to the text path unchecked.
    //
    // ⚠ **This sink was in fact already safe, and it is worth saying WHY rather
    // than leaving the guard looking redundant.** Measured 2026-09-06 by adding
    // a fourth member and reverting: the tail hands the whole primitive to a
    // function typed `PlotText`, and `PlotText | PlotRaster` is not assignable
    // to `PlotText` — the `kind` discriminant alone settles it, whatever fields
    // the new member has. **The protection is the parameter type, not the
    // property reads.** A tail that used the fields inline, or one typed loosely
    // enough to take either, would have had none.
    //
    // ⚠⚠ `plotSheet`'s transform had NONE, and that is the case this rule
    // exists for: it spreads the primitive into an object literal, so a
    // text-shaped member compiled clean there while failing in all three sinks.
    //
    // ⚠ Compile-time only, and deliberately not a throw: `PlotPrimitive` is
    // closed, so this is unreachable at runtime, and a sink that crashes mid
    // sheet is worse than one that omits a shape. The value is that adding a
    // member fails HERE, by name, in every sink at once.
    const never: never = primitive;
    void never;
  }

  /**
   * A raster page (§7.5b's underlay), placed to agree with the PDF exactly.
   *
   * ⚠⚠ **Built from the same four placed corners the PDF sink and `plotExtents`
   * use**, rather than a translate/rotate/scale of its own. §13.1b says a
   * preview must never differ from the paper, and two placements written
   * separately are two chances to differ — which is the defect this file already
   * carries a comment about for monochrome.
   *
   * ⚠ The image's own top-left is its (0,0), and the page's is its BOTTOM-left,
   * so the matrix is anchored at `c3` with a negated second axis. That single
   * sign is the whole of the flip between the two coordinate senses.
   */
  private drawRaster(r: PlotRaster): void {
    const image = this.image?.(r);
    if (!image || !image.width || !image.height) return;
    const [c0, c1, , c3] = placedCorners(r).map(this.at);
    this.ctx.save();
    // ⚠ MULTIPLIED, so an underlay on a transparent layer is dimmed by both.
    // `fade` and §7.1's transparency are two different quantities — see
    // `PlotRaster.transparency` — and assigning here would drop whichever
    // arrived second, which is the defect `entityRenderer` records fixing.
    this.ctx.globalAlpha = this.ctx.globalAlpha * r.fade;
    this.ctx.setTransform(
      (c1.x - c0.x) / image.width,
      (c1.y - c0.y) / image.width,
      -(c3.x - c0.x) / image.height,
      -(c3.y - c0.y) / image.height,
      c3.x,
      c3.y,
    );
    this.ctx.drawImage(image, 0, 0);
    this.ctx.restore();
  }

  pushClip(loop: readonly Point[]): void {
    // The save comes FIRST and unconditionally: `plotSheet` pairs every push
    // with a pop, so a degenerate loop that skipped it would restore a state
    // somebody else pushed and clip the rest of the sheet to a viewport.
    this.ctx.save();
    if (loop.length < 3) return;
    const pts = loop.map(this.at);
    this.ctx.beginPath();
    this.ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) this.ctx.lineTo(pts[i].x, pts[i].y);
    this.ctx.closePath();
    this.ctx.clip();
  }

  popClip(): void {
    this.ctx.restore();
  }

  private drawText(t: PlotText): void {
    const size = this.length(t.height);
    const at = this.at(t.at);

    this.ctx.save();
    this.ctx.translate(at.x, at.y);
    // ⚠ NEGATED. The rotation is counter-clockwise in world and on a PDF page,
    // and a canvas's Y axis points down — so the same angle turns the other way
    // here. Getting this wrong mirrors every rotated title-block note.
    this.ctx.rotate(-t.rotation);
    /**
     * §8.2's width factor and oblique angle, in the text's own frame — the same
     * two lines the screen applies at `textRenderer.ts:98`, from the same
     * shared numbers.
     *
     * ⚠ **After the rotation and before anything is measured or drawn**, so the
     * mask shears and stretches with the glyphs for free. Both are omitted from
     * the layout on purpose: the screen measures in UNSCALED font units and
     * draws inside the scaled frame, and a plot that scaled the measurements
     * too would place its lines somewhere the screen never does.
     *
     * ⚠ **The shear is NOT flipped for the canvas's Y-down frame.** The
     * rotation above is negated because it is an angle about the origin; this
     * is a shear along X per unit of Y, and the sign the screen uses is already
     * in canvas coordinates — `textRenderer` applies the identical matrix to
     * the identical Y-down context.
     */
    const shape = plotTextTransform(t);
    if (shape.active) this.ctx.transform(shape.scaleX, 0, shape.shear, 1, 0, 0);
    this.ctx.font = fontAtSize(t.font, size);
    this.ctx.textAlign = "left";
    this.ctx.textBaseline = "alphabetic";

    /**
     * §8.2's per-run face, in the canvas's own idiom.
     *
     * ⚠⚠ **Set before measuring AND before drawing, from one function.** A bold
     * face is wider, so measuring in the base font and painting in a bold one
     * would place every following segment by the wrong advance — the same trap
     * `plotPdf` records for style-level bold, one level down.
     *
     * ⚠ The unformatted case returns the base font untouched, so a sheet with
     * no runs on it produces byte-identical canvas state to the one it produced
     * before runs existed.
     */
    const segmentFont = (format: RunFormat, px: number): string => {
      if (isEmptyFormat(format)) return fontAtSize(t.font, px);
      const face = faceOf(t, format);
      return cssFont(
        { font: face.family, bold: face.bold, italic: face.italic } as TextStyle,
        px,
      );
    };

    const layout = plotTextLayout(t, size, (line, px, format) => {
      this.ctx.font = segmentFont(format ?? {}, px);
      return this.ctx.measureText(line).width;
    });

    // §8.2's mask, in the colour of the paper — the surface it is drawn on. Not
    // affected by monochrome, which is about the INK; the sink never sees that
    // choice anyway, because `plotSheet` has already applied it to the colours.
    if (layout.mask) {
      this.ctx.fillStyle = this.paperColor;
      // The box is Y-UP in the text's frame and the frame is now Y-DOWN, so its
      // top edge is the one to anchor from.
      this.ctx.fillRect(
        layout.mask.x,
        -(layout.mask.y + layout.mask.height),
        layout.mask.width,
        layout.mask.height,
      );
    }

    this.ctx.fillStyle = t.color;
    for (const line of layout.lines) {
      for (const seg of line.segments) {
        // ⚠ The font is re-set per segment because measuring above left it on
        // whichever segment was measured last. Cheap, and the alternative is a
        // rule about ordering that a later edit would break silently.
        this.ctx.font = segmentFont(seg.format, seg.size);
        const x = line.dx + seg.dx;
        const baseline = -line.dy;
        this.ctx.fillText(seg.text, x, baseline);
        /**
         * §8.2's underline. ⚠ **This frame is Y-DOWN** — the sink flips it so
         * the glyphs sit the right way up — so "below the baseline" ADDS the
         * offset here and SUBTRACTS it on the PDF page, which is Y-up. That is
         * the whole difference between the two sinks, and it is why
         * `underlineMetrics` returns an unsigned distance.
         */
        if (faceOf(t, seg.format).underline) {
          const { offset, weight } = underlineMetrics(seg.size);
          this.ctx.fillRect(x, baseline + offset, this.ctx.measureText(seg.text).width, weight);
        }
      }
    }
    this.ctx.restore();
  }
}

/**
 * Draw a REGION of one sheet into a canvas of its own, for the shared preview.
 *
 * ⚠⚠ **Draft's half of the portable dialog's `render` adapter.** The component
 * in `ui/common/` owns the paper, the placement and the camera; it asks for the
 * part of the sheet a drafter can currently see, at exactly the pixels it will
 * occupy, and this is the only thing in that exchange that knows what a Drawing
 * is.
 *
 * ⚠ **A region at screen resolution, never the whole sheet at a capped size.**
 * The dialog promises that a hairline stays a hairline however far it is
 * zoomed; a magnified whole-sheet bitmap would quietly make that false.
 */
export function renderPlotSheet(
  drawing: Drawing,
  layout: Layout,
  area: PaperRect,
  widthPx: number,
  heightPx: number,
  options: PlotCanvasOptions & PlotInkOptions = {},
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(widthPx));
  canvas.height = Math.max(1, Math.round(heightPx));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser gave no 2D canvas to draw the preview on.");

  /**
   * The camera that puts exactly `area` in exactly this canvas.
   *
   * ⚠ NOT `fitCamera`, which leaves a margin and would draw the region slightly
   * small — a preview a fraction off the size the dialog is about to blit it
   * to. The scale comes from the width and the height agrees with it, because
   * the dialog asked for a canvas of the region's own aspect.
   */
  const cam: PreviewCamera = {
    scale: canvas.width / Math.max(area.max.x - area.min.x, 1e-9),
    center: { x: (area.min.x + area.max.x) / 2, y: (area.min.y + area.max.y) / 2 },
    width: canvas.width,
    height: canvas.height,
  };

  // ⚠ The paper is NOT painted here. The region arrives transparent and is
  // composited onto the page the dialog drew, which is what lets §8.2's masks
  // stay the colour of that paper rather than of an assumption made here.
  // ⚠ A hairline is never scaled — `PlotSheetOptions.lineweights`.
  const sinkOptions =
    options.lineweights === false ? { ...options, weightScale: 1 } : options;
  plotSheet(drawing, layout, new CanvasSink(ctx, cam, sinkOptions), {
    ...inkOptions(options),
    pointsPerPaperUnit: options.pointsPerPaperUnit,
    underlayImage: options.underlayImage,
  });
  return canvas;
}

/**
 * Paint one layout onto a canvas exactly as it will be plotted.
 *
 * The paper is painted first — a real rectangle at its real size, because the
 * crop at the sheet's edge is one of the things a preview is FOR — and the
 * drawing is clipped to it, which is what a PDF's media box does to anything
 * hanging off the page.
 */
export function paintPlotPreview(
  ctx: CanvasRenderingContext2D,
  drawing: Drawing,
  layout: Layout,
  cam: PreviewCamera,
  options: PlotCanvasOptions &
    PlotInkOptions & {
    surfaceColor?: string;
    /**
     * §13.1a's plot WINDOW. Absent is the whole sheet.
     *
     * ⚠ The preview paints the PAGE, not the sheet with a rectangle on it: what
     * a windowed plot produces is a smaller piece of paper, and showing the
     * sheet with the crop marked would be a preview of something else.
     */
    window?: PaperRect;
    /**
     * The PAPER, when it is not the sheet, and the scale the sheet lands on it
     * at (added 2026-08-12).
     *
     * ⚠⚠ **Without these the preview lied.** The dialog gained a paper control
     * and a header reading `1:3 — NOT actual size` while this still painted the
     * sheet at full size — under a footer saying "This is what will be
     * written". Found by driving; nothing could have failed, because the
     * preview was still a correct picture of a different plot.
     */
    paper?: PlotPaper;
    outputScale?: number;
    /**
     * Where on the paper the plot sits, and whether weights scale with it
     * (added 2026-08-12).
     *
     * ⚠⚠ **Both reach the PICTURE, not only the file.** An offset that moved
     * the plot in the PDF while the preview kept centring it would be the paper
     * control's blank page again in a milder form: a correct picture of a
     * different plot, under a footer promising it is what will be written.
     */
    placement?: PlotPlacement;
    scaleLineweights?: boolean;
  } = {},
): void {
  const paperColor = options.paperColor ?? "#ffffff";
  const sheet = plotPageRect(layout, options.window);
  const factor = scaleFactor(options.outputScale);
  const page = plotPaperRect(layout, options);

  /**
   * ⚠⚠ **ONE camera, and the sheet's is DERIVED from it** — by the portable
   * `sheetCamera`, which the shared preview component places its own images
   * with. This used to be two cameras, the paper drawn through the view's and
   * the sheet through one centred on itself, on the claim that both were
   * centred in the view. The paper was not: it was painted at its own
   * coordinates while the camera was framed on the SHEET, so choosing ARCH-A
   * paper for an ARCH-D sheet put the two rectangles in different halves of the
   * canvas and the clip below removed the drawing entirely. Measured on the
   * running app: **zero ink inside the paper**, under a footer reading "This is
   * what will be written".
   */
  const sheetCam: PreviewCamera = sheetCamera(cam, page, sheet, factor, options.placement);

  ctx.save();
  ctx.clearRect(0, 0, cam.width, cam.height);
  if (options.surfaceColor) {
    ctx.fillStyle = options.surfaceColor;
    ctx.fillRect(0, 0, cam.width, cam.height);
  }

  const tl = paperToDevice(cam, { x: page.min.x, y: page.max.y });
  const br = paperToDevice(cam, { x: page.max.x, y: page.min.y });
  ctx.fillStyle = paperColor;
  ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);

  // Clipped to the PAPER, which is the media box: geometry off the sheet does
  // not reach the PDF either, and a preview that showed it would show a drawing
  // nobody will ever hold.
  ctx.save();
  ctx.beginPath();
  ctx.rect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
  ctx.clip();
  // ⚠ The same rule the PDF sink applies, from the same two inputs: the OUTPUT
  // scale or nothing. Deriving it here rather than accepting it ready-made is
  // deliberate — a caller that computed it once and passed it to one sink and
  // not the other is exactly how the picture and the file come apart.
  // ⚠ And never when lineweights are OFF — the PDF sink's rule, same inputs.
  const weightScale = options.scaleLineweights && options.lineweights !== false ? factor : 1;
  plotSheet(drawing, layout, new CanvasSink(ctx, sheetCam, { ...options, paperColor, weightScale }), {
    ...inkOptions(options),
    pointsPerPaperUnit: options.pointsPerPaperUnit,
    underlayImage: options.underlayImage,
  });
  ctx.restore();

  // The sheet's own edge, so the paper is visible against a light background.
  ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
  ctx.lineWidth = 1;
  ctx.strokeRect(tl.x + 0.5, tl.y + 0.5, br.x - tl.x - 1, br.y - tl.y - 1);
  ctx.restore();
}
