import { worldToScreen, type CameraState } from "../viewport/camera";
import { applyDashes, clipToRegion, islandLoops, spanPoints } from "../hatch/clip";
import { generateLines } from "../hatch/pattern";
import { resolvePattern, type PatternLookup } from "../hatch/resolve";
import {
  gradientGeometry,
  gradientStops,
  loopsBounds,
  type HatchEntityFields,
  type HatchGradient,
} from "../scene/hatch";
import type { Point } from "../geometry/vec";

/** Build a CanvasGradient in canvas pixel space from any mapped point converter. */
export function createCanvasHatchGradient(
  ctx: CanvasRenderingContext2D,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  gradient: HatchGradient,
  toCanvas: (p: Point) => Point,
): CanvasGradient {
  const geom = gradientGeometry(bounds, gradient);
  const stops = gradientStops(gradient);
  let cg: CanvasGradient;
  if (geom.radial) {
    const c0 = toCanvas(geom.p0);
    const cCenter = toCanvas(geom.center);
    const cEdge = toCanvas(geom.p1);
    const r = Math.max(1e-3, Math.hypot(cEdge.x - cCenter.x, cEdge.y - cCenter.y));
    cg = ctx.createRadialGradient(c0.x, c0.y, 0, cCenter.x, cCenter.y, r);
  } else {
    const a = toCanvas(geom.p0);
    const b = toCanvas(geom.p1);
    cg = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
  }
  for (const s of stops) cg.addColorStop(s.offset, s.color);
  return cg;
}

/**
 * Hatch rendering (spec.md §7.6).
 *
 * Pattern lines are generated in WORLD space and clipped to the boundary there,
 * not clipped on the canvas: a canvas clip would still rasterise every line
 * across the whole region and then throw most of it away, and the spans are
 * needed as geometry anyway for the eventual DXF and PDF export.
 */

/**
 * Below this many screen pixels between pattern lines, the hatch is drawn as a
 * flat wash instead.
 *
 * Zoomed out, a 3mm pattern is sub-pixel: drawing it produces a solid smear that
 * costs thousands of strokes to arrive at. A single translucent fill looks the
 * same and costs one. (Other CAD programs simply refuse to draw the pattern at that
 * point, which leaves a blank where a filled region should be.)
 */
const MIN_PATTERN_SPACING_PX = 3;

export function drawHatch(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  e: HatchEntityFields,
  color: string,
  lineWidthPx: number,
  /**
   * The patterns available to this hatch, and the multiplier the SHIPPED table
   * needs to be in this drawing's space.
   *
   * ⛔⛔ **REQUIRED, AND PLACED BEFORE `background` FOR THAT REASON.** Without
   * `own`, a pattern the drawing carries itself renders as a solid blob. Without
   * `libraryScale`, every shipped pattern renders 25.4x too coarse on an inch
   * drawing. Both were true here, both were silent, and an optional parameter
   * with a sane-looking default is how each of them survived.
   */
  patterns: { readonly own?: PatternLookup; readonly libraryScale: number },
  /**
   * What §7.6a's mask is filled with — "matching the viewport background", the
   * same phrase and the same value §8.2's text mask resolves through.
   *
   * ⚠ Optional, and its absence means "no background to match" — the mask is
   * then SKIPPED rather than guessed at, exactly as the text mask is. Filling a
   * guessed colour would put a visible block on the drawing, which is the one
   * thing a mask must never do.
   */
  background?: string,
): void {
  if (!e.loops.length) return;
  const region = loopsBounds(e.loops);
  if (!region) return;

  /**
   * ⛔ The region §7.6's island mode leaves — what the fill, the wash AND the
   * pattern all cover (`islandLoops`). Filling `e.loops` even-odd here was
   * `normal` whatever the hatch said: a solid `ignore` or `outer` hatch drew
   * holes the pattern would not have, and the DXF and DWG files did not either.
   */
  const covered = islandLoops(e.loops, e.islandMode);
  const path = (loops: readonly (readonly { x: number; y: number }[])[] = covered) => {
    ctx.beginPath();
    for (const loop of loops) {
      loop.forEach((p, i) => {
        const s = worldToScreen(cam, p.x, p.y);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.closePath();
    }
  };

  /**
   * §7.6a's WIPEOUT — decided BEFORE the pattern is looked up, because a
   * masking hatch never draws one whatever `patternName` says. Hatching with
   * the background colour would draw background-coloured lines across the
   * drawing, which is a different and worse thing than a mask.
   */
  if (e.mask) {
    if (!background) return;
    ctx.save();
    ctx.fillStyle = background;
    // ⚠ A mask's loops are its outer boundary alone already (`hatchLoops`).
    path(e.loops);
    ctx.fill("evenodd");
    ctx.restore();
    return;
  }

  if (e.gradient) {
    ctx.save();
    ctx.fillStyle = createCanvasHatchGradient(ctx, region, e.gradient, (p) =>
      worldToScreen(cam, p.x, p.y),
    );
    path();
    ctx.fill("evenodd");
    ctx.restore();
    return;
  }

  const pattern = resolvePattern(e.patternName, patterns);
  // An unknown pattern name fills solid rather than drawing nothing: a blank
  // region reads as "no hatch here", which is a different drawing.
  if (!pattern || !pattern.lines.length) {
    ctx.save();
    ctx.fillStyle = e.solidColor ?? color;
    path();
    // Even-odd over the island mode's loops — exactly the clipper's region.
    ctx.fill("evenodd");
    ctx.restore();
    return;
  }

  const spacingPx = Math.min(...pattern.lines.map((l) => Math.abs(l.deltaY))) *
    Math.abs(e.patternScale) *
    cam.scale;

  if (spacingPx < MIN_PATTERN_SPACING_PX) {
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = color;
    path();
    ctx.fill("evenodd");
    ctx.restore();
    return;
  }

  const { lines } = generateLines(pattern, region, {
    scale: e.patternScale,
    angle: e.patternAngle,
    origin: e.patternOrigin,
  });

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidthPx;
  ctx.lineCap = "round"; // so a zero-length dot dash paints at all
  ctx.setLineDash([]);
  ctx.beginPath();

  for (const line of lines) {
    for (const span of clipToRegion(line, covered)) {
      for (const piece of applyDashes(span, line.dashes)) {
        const [a, b] = spanPoints(line, piece);
        const p = worldToScreen(cam, a.x, a.y);
        const q = worldToScreen(cam, b.x, b.y);
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
      }
    }
  }

  ctx.stroke();
  ctx.restore();
}
