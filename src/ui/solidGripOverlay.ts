import type { Drawing } from "../engine/scene/drawing";
import type { Point3 } from "../engine/scene/solid";
import { gripArrowTip, solidGrips, type SolidGrip } from "../engine/scene/solidGrips";

/**
 * §6.11's grips on a SOLID, as the panes see them (owner, 2026-09-29).
 *
 * The panes only DRAW and FIND these; a click on one runs `solidGripCommand`,
 * which is where the edit, its live preview, typed values and snaps live. Kept
 * out of `DrawingView` and `View3D` so both panes answer "which grips, and which
 * one is under the cursor" identically.
 */

export interface PlacedGrip {
  readonly solidId: string;
  readonly grip: SolidGrip;
}

/** More selected solids than this draw no parameter grips: a sea of arrows helps nobody. */
const MAX_SOLIDS = 8;

/**
 * The grips on the selected solids — none while a command runs (§6.11: grips
 * are for "selecting an entity with no active command").
 */
export function selectedSolidGrips(drawing: Drawing, busy: boolean, planOnly: boolean): PlacedGrip[] {
  if (busy) return [];
  const out: PlacedGrip[] = [];
  let n = 0;
  for (const id of drawing.selected) {
    const e = drawing.get(id);
    if (!e || e.type !== "solid" || !drawing.visible(e)) continue;
    if (++n > MAX_SOLIDS) return [];
    for (const grip of solidGrips(e)) {
      if (planOnly && !grip.plan) continue;
      out.push({ solidId: id, grip });
    }
  }
  return out;
}

/** The grip nearest a screen point within `px`, or null. */
export function gripUnder(
  grips: readonly PlacedGrip[],
  toScreen: (p: Point3) => { x: number; y: number },
  at: { x: number; y: number },
  px: number,
): PlacedGrip | null {
  let best: PlacedGrip | null = null;
  let bestD = px;
  for (const g of grips) {
    const s = toScreen(g.grip.at);
    const d = Math.hypot(s.x - at.x, s.y - at.y);
    if (d <= bestD) {
      bestD = d;
      best = g;
    }
  }
  return best;
}

/**
 * Paint the grips: a DIAMOND at each (§6.10's shape for a grip that changes a
 * number rather than a position), and for a face, radius or height grip a short
 * ARROW along the way it drags — so a drafter can see which way "out" is before
 * pulling.
 */
export function paintSolidGrips(
  ctx: CanvasRenderingContext2D,
  grips: readonly PlacedGrip[],
  toScreen: (p: Point3) => { x: number; y: number },
  color: string,
  /** How long an arrow is, in WORLD units. */
  arrow: number,
  gripSizePx = 8,
  gripStyle: "hollow" | "filled" = "filled",
  gripLineWidthPx = 1.5,
): void {
  const strokeW = Math.max(1, Math.min(4, gripLineWidthPx));
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeW;
  ctx.setLineDash([]);
  for (const g of grips) {
    const s = toScreen(g.grip.at);
    if (g.grip.kind !== "corner") {
      const tip = toScreen(gripArrowTip(g.grip, arrow));
      if (Math.hypot(tip.x - s.x, tip.y - s.y) > 3) {
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(tip.x, tip.y);
        ctx.stroke();
      }
    }
    const r = Math.max(4, Math.min(24, gripSizePx)) * 0.625;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y - r);
    ctx.lineTo(s.x + r, s.y);
    ctx.lineTo(s.x, s.y + r);
    ctx.lineTo(s.x - r, s.y);
    ctx.closePath();
    if (gripStyle === "hollow") ctx.stroke();
    else ctx.fill();
  }
  ctx.restore();
}
