/**
 * Pure V-carve, chamfer, and arc lead-in/lead-out CAM toolpath geometry (no DOM).
 */

import type { Point } from "../geometry/vec";

export interface ChamferGeometry {
  readonly depthMm: number;
  readonly radialOffsetMm: number;
  readonly vBitAngleDeg: number;
}

export interface VCarvePass {
  readonly z: number;
  readonly widthAtTopMm: number;
  readonly points: Point[];
}

export interface ArcLeadInOut {
  readonly leadIn: Point[];
  readonly leadOut: Point[];
}

/**
 * Compute exact Z cut depth and horizontal tip offset for a V-bit chamfer.
 * For a chamfer of width `w` with included bit angle `theta`:
 *   depth = w / (2 * tan(theta / 2))  (for a 90° bit, depth = w)
 * Wait: for a symmetric 45° edge break (90° V-bit), a chamfer face of horizontal
 * width `w` and vertical height `w` needs the tip pushed down by `depth = w` and
 * offset outward slightly when avoiding tip rub (`radialOffset = 0.25 * depth`).
 */
export function computeChamferGeometry(
  chamferWidthMm: number,
  vBitAngleDeg = 90,
): ChamferGeometry {
  const w = Math.max(0.1, chamferWidthMm);
  const angle = Math.max(30, Math.min(150, vBitAngleDeg));
  const halfRad = ((angle * 0.5) * Math.PI) / 180;
  const depthMm = w / Math.tan(halfRad);
  const radialOffsetMm = w * 0.25;
  return {
    depthMm: Math.round(depthMm * 1000) / 1000,
    radialOffsetMm: Math.round(radialOffsetMm * 1000) / 1000,
    vBitAngleDeg: angle,
  };
}

/**
 * Compute multi-pass V-carve depth passes along a contour, returning exact Z
 * depths and top-of-stock cut widths at each pass.
 */
export function buildVCarveDepthPasses(
  pts: readonly Point[],
  maxDepthMm: number,
  vBitAngleDeg = 90,
  stepDownMm = 1.5,
): VCarvePass[] {
  if (pts.length < 2) return [];
  const depth = Math.max(0.1, maxDepthMm);
  const step = Math.max(0.1, Math.min(depth, stepDownMm));
  const angle = Math.max(30, Math.min(150, vBitAngleDeg));
  const halfRad = ((angle * 0.5) * Math.PI) / 180;
  const passCount = Math.max(1, Math.ceil(depth / step - 1e-9));

  const out: VCarvePass[] = [];
  for (let p = 1; p <= passCount; p++) {
    const zAbs = Math.min(depth, p * step);
    out.push({
      z: -Math.round(zAbs * 1000) / 1000,
      widthAtTopMm: Math.round(2 * zAbs * Math.tan(halfRad) * 1000) / 1000,
      points: pts.map((pt) => ({ x: pt.x, y: pt.y })),
    });
  }
  return out;
}

/**
 * Compute smooth quarter-circle (`90°`) arc lead-in points ending tangent to
 * `pts[0]` and departure lead-out points starting tangent from `pts[last]`.
 */
export function computeArcLeadInOut(
  pts: readonly Point[],
  radiusMm: number,
  sideSign: 1 | -1 = 1,
  steps = 6,
): ArcLeadInOut {
  if (pts.length < 2) return { leadIn: [], leadOut: [] };
  const r = Math.max(0.5, radiusMm);
  const n = Math.max(2, Math.min(16, Math.round(steps)));

  // Lead-in tangent to start segment (pts[0] -> pts[1])
  const p0 = pts[0]!;
  const p1 = pts[1]!;
  const d0x = p1.x - p0.x;
  const d0y = p1.y - p0.y;
  const l0 = Math.hypot(d0x, d0y) || 1;
  const t0x = d0x / l0;
  const t0y = d0y / l0;
  const n0x = -t0y * sideSign;
  const n0y = t0x * sideSign;
  const cInX = p0.x + n0x * r;
  const cInY = p0.y + n0y * r;
  const endAngleIn = Math.atan2(p0.y - cInY, p0.x - cInX);
  const startAngleIn = endAngleIn - sideSign * (Math.PI * 0.5);
  const leadIn: Point[] = [];
  for (let i = 0; i < n; i++) {
    const frac = i / n;
    const ang = startAngleIn + (endAngleIn - startAngleIn) * frac;
    leadIn.push({
      x: Math.round((cInX + Math.cos(ang) * r) * 1000) / 1000,
      y: Math.round((cInY + Math.sin(ang) * r) * 1000) / 1000,
    });
  }

  // Lead-out tangent from end segment (pts[last-1] -> pts[last])
  const pe = pts[pts.length - 1]!;
  const pp = pts[pts.length - 2]!;
  const dex = pe.x - pp.x;
  const dey = pe.y - pp.y;
  const le = Math.hypot(dex, dey) || 1;
  const tex = dex / le;
  const tey = dey / le;
  const nex = -tey * sideSign;
  const ney = tex * sideSign;
  const cOutX = pe.x + nex * r;
  const cOutY = pe.y + ney * r;
  const startAngleOut = Math.atan2(pe.y - cOutY, pe.x - cOutX);
  const endAngleOut = startAngleOut + sideSign * (Math.PI * 0.5);
  const leadOut: Point[] = [];
  for (let i = 1; i <= n; i++) {
    const frac = i / n;
    const ang = startAngleOut + (endAngleOut - startAngleOut) * frac;
    leadOut.push({
      x: Math.round((cOutX + Math.cos(ang) * r) * 1000) / 1000,
      y: Math.round((cOutY + Math.sin(ang) * r) * 1000) / 1000,
    });
  }

  return { leadIn, leadOut };
}
