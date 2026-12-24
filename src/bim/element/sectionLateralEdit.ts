/**
 * Live Section & Elevation lateral editing helper (pure domain module).
 *
 * Allows shifting hosted doors, windows, openings, columns, and walls laterally
 * along the horizontal projection axis of a section or elevation view while
 * clamping hosted openings safely inside their host wall length.
 */

import type { ElementModel } from "./model";
import { DISTANCE_PARAMETER, WIDTH_PARAMETER } from "./opening";

export type LateralEditResult =
  | { readonly ok: true; readonly appliedDeltaMm: number; readonly newPositionMm: number }
  | { readonly ok: false; readonly refused: string };

/** Shift an element laterally by `deltaMm` (snapped to `snapMm`) inside a section/elevation. */
export function applySectionLateralEdit(
  model: ElementModel,
  elementId: string,
  deltaMm: number,
  snapMm = 50,
): LateralEditResult {
  const el = model.element(elementId);
  if (!el) return { ok: false, refused: "missing_element" };
  if (!Number.isFinite(deltaMm)) return { ok: false, refused: "invalid_delta" };

  const snappedDelta = snapMm > 0 ? Math.round(deltaMm / snapMm) * snapMm : Math.round(deltaMm);

  if (el.category === "door" || el.category === "window" || el.category === "opening") {
    if (el.host.kind !== "element") return { ok: false, refused: "not_hosted" };
    const host = model.element(el.host.id);
    if (!host?.location || host.location.kind !== "line") {
      return { ok: false, refused: "unsupported_host" };
    }
    const hostLen = Math.hypot(
      host.location.end.x - host.location.start.x,
      host.location.end.y - host.location.start.y,
    );
    const ty = model.type(el.typeId);
    const width = Number(el.parameters[WIDTH_PARAMETER] ?? ty?.values[WIDTH_PARAMETER] ?? 900);
    const minDist = Math.min(hostLen / 2, width / 2 + 50);
    const maxDist = Math.max(minDist, hostLen - width / 2 - 50);
    const prev = Number(el.parameters[DISTANCE_PARAMETER] ?? hostLen / 2);
    const next = Math.max(minDist, Math.min(maxDist, prev + snappedDelta));
    el.parameters[DISTANCE_PARAMETER] = Math.round(next);
    return {
      ok: true,
      appliedDeltaMm: Math.round(next - prev),
      newPositionMm: Math.round(next),
    };
  }

  if (el.location?.kind === "line") {
    const prevX = el.location.start.x;
    el.location = {
      kind: "line",
      start: { x: el.location.start.x + snappedDelta, y: el.location.start.y },
      end: { x: el.location.end.x + snappedDelta, y: el.location.end.y },
    };
    return {
      ok: true,
      appliedDeltaMm: snappedDelta,
      newPositionMm: Math.round(prevX + snappedDelta),
    };
  }

  return { ok: false, refused: "unsupported_category" };
}
