/**
 * Parametric beam systems: parallel joist/beam runs filling a closed structural bay.
 */

import type { Point } from "../../engine/geometry/vec";
import type { Element } from "./element";
import type { ElementModel } from "./model";

export const BEAM_SYSTEM_PARAMETER = "beamSystem";
export const BEAM_SYSTEM_SPACING_PARAMETER = "spacing";
export const BEAM_SYSTEM_ANGLE_PARAMETER = "directionAngle";
export const DEFAULT_BEAM_SYSTEM_SPACING = 1200;

export interface BeamSystemRun {
  readonly a: Point;
  readonly b: Point;
  readonly length: number;
}

/** Whether an element is a multi-joist beam system rather than a single beam. */
export function isBeamSystem(element: Element): boolean {
  return element.category === "beam" && element.parameters[BEAM_SYSTEM_PARAMETER] === true;
}

/** Compute sorted structural beam runs across a closed bay boundary at regular spacing. */
export function beamSystemRuns(
  model: ElementModel,
  element: Element,
): { runs: BeamSystemRun[] } | { refusal: string } {
  const loc = element.location;
  if (!loc || loc.kind !== "boundary" || loc.points.length < 3) {
    return { refusal: `Beam system ${element.id} requires a closed boundary with at least three corners.` };
  }

  const typeVals = model.type(element.typeId)?.values ?? {};
  const rawSpacing = element.parameters[BEAM_SYSTEM_SPACING_PARAMETER] ?? typeVals[BEAM_SYSTEM_SPACING_PARAMETER];
  const spacing =
    typeof rawSpacing === "number" && Number.isFinite(rawSpacing) && rawSpacing > 0
      ? rawSpacing
      : DEFAULT_BEAM_SYSTEM_SPACING;
  if (!(spacing > 1)) {
    return { refusal: `Beam system ${element.id} spacing must be positive.` };
  }

  const rawAngle = element.parameters[BEAM_SYSTEM_ANGLE_PARAMETER] ?? typeVals[BEAM_SYSTEM_ANGLE_PARAMETER];
  const angle = typeof rawAngle === "number" && Number.isFinite(rawAngle) ? rawAngle : 0;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const nx = -dy;
  const ny = dx;

  const pts = loc.points;
  let minN = Infinity;
  let maxN = -Infinity;
  for (const p of pts) {
    const nVal = p.x * nx + p.y * ny;
    if (nVal < minN) minN = nVal;
    if (nVal > maxN) maxN = nVal;
  }

  const spanN = maxN - minN;
  if (!(spanN > spacing * 0.25)) {
    return { refusal: `Beam system ${element.id} bay width is too narrow for joist spacing.` };
  }

  const count = Math.floor(spanN / spacing);
  const runs: BeamSystemRun[] = [];
  const margin = (spanN - Math.max(0, count - 1) * spacing) / 2;

  for (let i = 0; i < Math.max(1, count); i += 1) {
    const offsetN = minN + (count > 0 ? margin + i * spacing : spanN / 2);
    const hits: { u: number; pt: Point }[] = [];

    for (let k = 0; k < pts.length; k += 1) {
      const p1 = pts[k]!;
      const p2 = pts[(k + 1) % pts.length]!;
      const n1 = p1.x * nx + p1.y * ny - offsetN;
      const n2 = p2.x * nx + p2.y * ny - offsetN;
      // Half-open vertex rule prevents double-counting shared corners.
      if ((n1 <= 0 && n2 > 0) || (n2 <= 0 && n1 > 0)) {
        const s = -n1 / (n2 - n1);
        const pt = { x: p1.x + (p2.x - p1.x) * s, y: p1.y + (p2.y - p1.y) * s };
        hits.push({ u: pt.x * dx + pt.y * dy, pt });
      }
    }

    hits.sort((lhs, rhs) => lhs.u - rhs.u);
    for (let h = 0; h + 1 < hits.length; h += 2) {
      const a = hits[h]!.pt;
      const b = hits[h + 1]!.pt;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length > 1e-6) runs.push({ a, b, length });
    }
  }

  if (!runs.length) {
    return { refusal: `Beam system ${element.id} produced no framing runs inside its boundary.` };
  }
  return { runs };
}
