import type { Point } from "../../engine/viewport/camera";
import type { ElementModel } from "./model";
import { resolveWallThicknessMm } from "../views/annotation";

export interface BimListeningDim {
  readonly id: string;
  readonly elementId: string;
  readonly kind: "wallLength" | "wallToWall" | "openingFromStart" | "openingFromEnd";
  readonly from: Point;
  readonly to: Point;
  readonly valueMm: number;
  readonly refElementId?: string;
}

const MAX_WALL_PAIR_MM = 20000;

/**
 * Compute temporary interactive ("listening") dimensions for the active single-element selection.
 */
export function computeListeningDims(
  model: ElementModel,
  selectedElementIds: ReadonlySet<string>,
): BimListeningDim[] {
  if (selectedElementIds.size !== 1) return [];
  const [elementId] = selectedElementIds;
  if (!elementId) return [];
  const el = model.element(elementId);
  if (!el) return [];

  if (el.category === "wall" && el.location?.kind === "line") {
    const out: BimListeningDim[] = [];
    const { start, end } = el.location;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    if (len <= 1e-6) return out;
    out.push({
      id: `ldim:${el.id}:len`,
      elementId: el.id,
      kind: "wallLength",
      from: { ...start },
      to: { ...end },
      valueMm: len,
    });

    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const halfA = resolveWallThicknessMm(model, el) / 2;

    let best: { otherId: string; signedNormal: number; clearDist: number } | null = null;
    for (const other of model.elements()) {
      if (other.id === el.id || other.category !== "wall" || other.level !== el.level) continue;
      if (other.location?.kind !== "line") continue;
      const odx = other.location.end.x - other.location.start.x;
      const ody = other.location.end.y - other.location.start.y;
      const olen = Math.hypot(odx, ody);
      if (olen <= 1e-6) continue;
      const dot = (ux * odx + uy * ody) / olen;
      if (Math.abs(dot) <= 0.99) continue;

      const omid = {
        x: (other.location.start.x + other.location.end.x) / 2,
        y: (other.location.start.y + other.location.end.y) / 2,
      };
      const signed = (omid.x - mid.x) * nx + (omid.y - mid.y) * ny;
      const halfB = resolveWallThicknessMm(model, other) / 2;
      const clearDist = Math.abs(signed) - halfA - halfB;
      if (clearDist <= 0 || clearDist > MAX_WALL_PAIR_MM) continue;
      if (!best || clearDist < best.clearDist) {
        best = { otherId: other.id, signedNormal: signed, clearDist };
      }
    }

    if (best) {
      const sign = best.signedNormal >= 0 ? 1 : -1;
      const from = { x: mid.x + nx * sign * halfA, y: mid.y + ny * sign * halfA };
      const to = { x: from.x + nx * sign * best.clearDist, y: from.y + ny * sign * best.clearDist };
      out.push({
        id: `ldim:${el.id}:w2w:${best.otherId}`,
        elementId: el.id,
        kind: "wallToWall",
        from,
        to,
        valueMm: best.clearDist,
        refElementId: best.otherId,
      });
    }
    return out;
  }

  if (
    (el.category === "door" || el.category === "window" || el.category === "opening") &&
    el.host.kind === "element"
  ) {
    const wall = model.element(el.host.id);
    if (!wall || wall.location?.kind !== "line") return [];
    const { start, end } = wall.location;
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    if (len <= 1e-6) return [];
    const raw = el.parameters["distance"];
    const dist = typeof raw === "number" && Number.isFinite(raw) ? raw : len / 2;
    const t = Math.max(0, Math.min(1, dist / len));
    const centre = { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
    return [
      {
        id: `ldim:${el.id}:start`,
        elementId: el.id,
        kind: "openingFromStart",
        from: { ...start },
        to: centre,
        valueMm: dist,
        refElementId: wall.id,
      },
      {
        id: `ldim:${el.id}:end`,
        elementId: el.id,
        kind: "openingFromEnd",
        from: centre,
        to: { ...end },
        valueMm: Math.max(0, len - dist),
        refElementId: wall.id,
      },
    ];
  }

  return [];
}

/**
 * Apply an edited listening-dimension value back onto the underlying BIM element parameter/location.
 */
export function applyListeningDim(
  model: ElementModel,
  dim: BimListeningDim,
  nextMm: number,
): { ok: boolean; refusal?: string } {
  if (!Number.isFinite(nextMm) || nextMm <= 0) {
    return { ok: false, refusal: "invalid_distance" };
  }
  const el = model.element(dim.elementId);
  if (!el) return { ok: false, refusal: "missing_element" };

  if (dim.kind === "wallLength") {
    if (el.location?.kind !== "line") return { ok: false, refusal: "no_line" };
    const { start, end } = el.location;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    if (len <= 1e-6) return { ok: false, refusal: "zero_length" };
    const ux = dx / len;
    const uy = dy / len;
    el.location = {
      kind: "line",
      start: { ...start },
      end: { x: start.x + ux * nextMm, y: start.y + uy * nextMm },
    };
    return { ok: true };
  }

  if (dim.kind === "wallToWall") {
    if (el.location?.kind !== "line" || !dim.refElementId) {
      return { ok: false, refusal: "missing_ref" };
    }
    const ref = model.element(dim.refElementId);
    if (!ref || ref.location?.kind !== "line") {
      return { ok: false, refusal: "missing_ref" };
    }
    const { start, end } = el.location;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    if (len <= 1e-6) return { ok: false, refusal: "zero_length" };
    const nx = -dy / len;
    const ny = dx / len;
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const rmid = {
      x: (ref.location.start.x + ref.location.end.x) / 2,
      y: (ref.location.start.y + ref.location.end.y) / 2,
    };
    const signed = (rmid.x - mid.x) * nx + (rmid.y - mid.y) * ny;
    const sign = signed >= 0 ? 1 : -1;
    const halfA = resolveWallThicknessMm(model, el) / 2;
    const halfB = resolveWallThicknessMm(model, ref) / 2;
    const targetCenterDist = nextMm + halfA + halfB;
    const shift = Math.abs(signed) - targetCenterDist;
    const sx = nx * sign * shift;
    const sy = ny * sign * shift;
    el.location = {
      kind: "line",
      start: { x: start.x + sx, y: start.y + sy },
      end: { x: end.x + sx, y: end.y + sy },
    };
    return { ok: true };
  }

  // openingFromStart / openingFromEnd
  if (el.host.kind !== "element") return { ok: false, refusal: "no_host" };
  const wall = model.element(el.host.id);
  if (!wall || wall.location?.kind !== "line") return { ok: false, refusal: "no_line" };
  const len = Math.hypot(
    wall.location.end.x - wall.location.start.x,
    wall.location.end.y - wall.location.start.y,
  );
  const rawW = el.parameters["width"] ?? model.type(el.typeId)?.values["width"];
  const width = typeof rawW === "number" && Number.isFinite(rawW) ? rawW : 900;
  const halfW = Math.min(len / 2, width / 2);
  const desired = dim.kind === "openingFromStart" ? nextMm : len - nextMm;
  el.parameters["distance"] = Math.max(halfW, Math.min(len - halfW, desired));
  return { ok: true };
}
