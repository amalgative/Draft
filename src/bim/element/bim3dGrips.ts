/**
 * Interactive 3D BIM manipulation handles & live 3D section-box sync (pure domain module).
 *
 * Emits world-space drag handles for selected walls, doors, windows, curtain walls,
 * stairs, and railings, applies snapped level/parameter edits, and derives normalized
 * `SectionBoxState` bounds from any active BIM plan, callout, section, or elevation view.
 */

import type { BoxBounds3D, SectionBoxState } from "../../engine/render3d/lightingRig";
import { DEFAULT_SECTION_BOX } from "../../engine/render3d/lightingRig";
import type { Element } from "./element";
import type { ElementModel } from "./model";
import { DISTANCE_PARAMETER, HEIGHT_PARAMETER, SILL_PARAMETER } from "./opening";
import type { View } from "../views/view";

export interface Bim3dHandle {
  readonly id: string;
  readonly kind:
    | "wallHeight"
    | "wallEnd"
    | "openingHead"
    | "openingSill"
    | "linearEnd"
    | "columnHeight"
    | "beamEnd"
    | "slabElevation";
  readonly elementId: string;
  readonly at: { readonly x: number; readonly y: number; readonly z: number };
  readonly axis: "z" | "xy";
  readonly end?: "start" | "end";
}

function readNum(raw: unknown, fallback: number): number {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
}

function openingWorldXY(model: ElementModel, opening: Element): { x: number; y: number } | null {
  if (opening.host.kind !== "element") return null;
  const host = model.element(opening.host.id);
  if (!host || !host.location) return null;
  if (host.location.kind === "line") {
    const { start, end } = host.location;
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    if (len < 1e-6) return null;
    const rawD = opening.parameters[DISTANCE_PARAMETER] ?? model.type(opening.typeId)?.values[DISTANCE_PARAMETER];
    const distAlong = typeof rawD === "number" && Number.isFinite(rawD) ? rawD : len / 2;
    const frac = Math.max(0, Math.min(1, distAlong / len));
    return {
      x: start.x + (end.x - start.x) * frac,
      y: start.y + (end.y - start.y) * frac,
    };
  }
  if (host.location.kind === "arc") {
    const { center, radius, startAngle, endAngle } = host.location;
    const sweep = endAngle - startAngle;
    const len = Math.abs(sweep) * radius;
    if (len < 1e-6) return null;
    const rawD = opening.parameters[DISTANCE_PARAMETER] ?? model.type(opening.typeId)?.values[DISTANCE_PARAMETER];
    const distAlong = typeof rawD === "number" && Number.isFinite(rawD) ? rawD : len / 2;
    const frac = Math.max(0, Math.min(1, distAlong / len));
    const ang = startAngle + frac * sweep;
    return { x: center.x + Math.cos(ang) * radius, y: center.y + Math.sin(ang) * radius };
  }
  return null;
}

/** Collect 3D direct-manipulation handles for the currently selected BIM elements. */
export function collectBim3dHandles(
  model: ElementModel,
  selectedElementIds: ReadonlySet<string>,
): Bim3dHandle[] {
  const out: Bim3dHandle[] = [];
  for (const id of selectedElementIds) {
    const el = model.element(id);
    if (!el) continue;
    const baseElev = model.level(el.level)?.elevation ?? 0;
    const ty = model.type(el.typeId);

    if (el.category === "wall" && el.location?.kind === "line") {
      const h = readNum(el.parameters.height ?? ty?.values.height, 3000);
      out.push(
        {
          id: `3d:${id}:height`,
          kind: "wallHeight",
          elementId: id,
          at: {
            x: (el.location.start.x + el.location.end.x) / 2,
            y: (el.location.start.y + el.location.end.y) / 2,
            z: baseElev + h,
          },
          axis: "z",
        },
        {
          id: `3d:${id}:start`,
          kind: "wallEnd",
          elementId: id,
          at: { x: el.location.start.x, y: el.location.start.y, z: baseElev + h },
          axis: "xy",
          end: "start",
        },
        {
          id: `3d:${id}:end`,
          kind: "wallEnd",
          elementId: id,
          at: { x: el.location.end.x, y: el.location.end.y, z: baseElev + h },
          axis: "xy",
          end: "end",
        },
      );
      continue;
    }

    if (el.category === "column" && el.location?.kind === "line") {
      const h = readNum(el.parameters.height ?? ty?.values.height, 3000);
      out.push({
        id: `3d:${id}:colHeight`,
        kind: "columnHeight",
        elementId: id,
        at: { x: el.location.start.x, y: el.location.start.y, z: baseElev + h },
        axis: "z",
      });
      continue;
    }

    if (el.category === "beam" && el.location?.kind === "line") {
      const zOff = readNum(el.parameters.elevation ?? ty?.values.elevation, 3000);
      out.push(
        {
          id: `3d:${id}:beamStart`,
          kind: "beamEnd",
          elementId: id,
          at: { x: el.location.start.x, y: el.location.start.y, z: baseElev + zOff },
          axis: "xy",
          end: "start",
        },
        {
          id: `3d:${id}:beamEnd`,
          kind: "beamEnd",
          elementId: id,
          at: { x: el.location.end.x, y: el.location.end.y, z: baseElev + zOff },
          axis: "xy",
          end: "end",
        },
      );
      continue;
    }

    if ((el.category === "floor" || el.category === "roof") && el.location?.kind === "boundary") {
      const pts = el.location.points;
      if (pts.length > 0) {
        const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
        const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
        const offset = readNum(el.parameters.heightOffset ?? el.parameters.elevationOffset, 0);
        out.push({
          id: `3d:${id}:slabElev`,
          kind: "slabElevation",
          elementId: id,
          at: { x: cx, y: cy, z: baseElev + offset },
          axis: "z",
        });
      }
      continue;
    }

    if (el.category === "door" || el.category === "window") {
      const xy = openingWorldXY(model, el);
      if (!xy) continue;
      const sillDefault = el.category === "window" ? 900 : 0;
      const hDefault = el.category === "window" ? 1200 : 2100;
      const sill = readNum(el.parameters[SILL_PARAMETER] ?? ty?.values[SILL_PARAMETER], sillDefault);
      const h = readNum(el.parameters[HEIGHT_PARAMETER] ?? ty?.values[HEIGHT_PARAMETER], hDefault);
      out.push({
        id: `3d:${id}:head`,
        kind: "openingHead",
        elementId: id,
        at: { x: xy.x, y: xy.y, z: baseElev + sill + h },
        axis: "z",
      });
      if (el.category === "window") {
        out.push({
          id: `3d:${id}:sill`,
          kind: "openingSill",
          elementId: id,
          at: { x: xy.x, y: xy.y, z: baseElev + sill },
          axis: "z",
        });
      }
      continue;
    }

    if (
      (el.category === "curtainWall" || el.category === "stair" || el.category === "railing") &&
      el.location?.kind === "line"
    ) {
      out.push(
        {
          id: `3d:${id}:start`,
          kind: "linearEnd",
          elementId: id,
          at: { x: el.location.start.x, y: el.location.start.y, z: baseElev },
          axis: "xy",
          end: "start",
        },
        {
          id: `3d:${id}:end`,
          kind: "linearEnd",
          elementId: id,
          at: { x: el.location.end.x, y: el.location.end.y, z: baseElev },
          axis: "xy",
          end: "end",
        },
      );
    }
  }
  return out;
}

function snapZWithLevels(
  model: ElementModel,
  rawZ: number,
  snapMm: number,
): { z: number; levelName?: string } {
  let bestLevelZ: number | null = null;
  let bestLevelName: string | undefined;
  let bestDist = 150;
  for (const lvl of model.levels()) {
    const d = Math.abs(rawZ - lvl.elevation);
    if (d <= bestDist) {
      bestDist = d;
      bestLevelZ = lvl.elevation;
      bestLevelName = lvl.name;
    }
  }
  if (bestLevelZ !== null) return { z: bestLevelZ, levelName: bestLevelName };
  return { z: snapMm > 0 ? Math.round(rawZ / snapMm) * snapMm : Math.round(rawZ) };
}

/** Apply a snapped 3D handle drag directly back onto the BIM element's parameters or location. */
export function applyBim3dHandleDrag(
  model: ElementModel,
  handle: Bim3dHandle,
  nextWorld: { readonly x: number; readonly y: number; readonly z: number },
  snapMm = 50,
):
  | { ok: true; param: string; valueMm: number; snappedLevel?: string }
  | { ok: false; refused: string } {
  const el = model.element(handle.elementId);
  if (!el) return { ok: false, refused: "missing_element" };
  const baseElev = model.level(el.level)?.elevation ?? 0;
  const ty = model.type(el.typeId);

  if (handle.kind === "wallHeight" || handle.kind === "columnHeight") {
    const snap = snapZWithLevels(model, nextWorld.z, snapMm);
    const nextH = Math.max(300, Math.round(snap.z - baseElev));
    el.parameters.height = nextH;
    return { ok: true, param: "height", valueMm: nextH, snappedLevel: snap.levelName };
  }

  if (handle.kind === "slabElevation") {
    const snap = snapZWithLevels(model, nextWorld.z, snapMm);
    const nextOff = Math.round(snap.z - baseElev);
    el.parameters.heightOffset = nextOff;
    return { ok: true, param: "offset", valueMm: nextOff, snappedLevel: snap.levelName };
  }

  if (handle.kind === "openingHead") {
    const snap = snapZWithLevels(model, nextWorld.z, snapMm);
    const sillDefault = el.category === "window" ? 900 : 0;
    const sill = readNum(el.parameters[SILL_PARAMETER] ?? ty?.values[SILL_PARAMETER], sillDefault);
    const nextH = Math.max(300, Math.round(snap.z - baseElev - sill));
    el.parameters[HEIGHT_PARAMETER] = nextH;
    return { ok: true, param: "head", valueMm: nextH, snappedLevel: snap.levelName };
  }

  if (handle.kind === "openingSill") {
    const snap = snapZWithLevels(model, nextWorld.z, snapMm);
    const prevSill = readNum(el.parameters[SILL_PARAMETER] ?? ty?.values[SILL_PARAMETER], 900);
    const prevH = readNum(el.parameters[HEIGHT_PARAMETER] ?? ty?.values[HEIGHT_PARAMETER], 1200);
    const fixedHead = prevSill + prevH;
    const nextSill = Math.max(0, Math.min(fixedHead - 200, Math.round(snap.z - baseElev)));
    el.parameters[SILL_PARAMETER] = nextSill;
    el.parameters[HEIGHT_PARAMETER] = Math.max(200, fixedHead - nextSill);
    return { ok: true, param: "sill", valueMm: nextSill, snappedLevel: snap.levelName };
  }

  if (
    (handle.kind === "linearEnd" || handle.kind === "wallEnd" || handle.kind === "beamEnd") &&
    el.location?.kind === "line"
  ) {
    const sx = snapMm > 0 ? Math.round(nextWorld.x / snapMm) * snapMm : Math.round(nextWorld.x);
    const sy = snapMm > 0 ? Math.round(nextWorld.y / snapMm) * snapMm : Math.round(nextWorld.y);
    const other = handle.end === "start" ? el.location.end : el.location.start;
    const nextLen = Math.hypot(sx - other.x, sy - other.y);
    if (nextLen < 200) {
      return { ok: false, refused: "too_short" };
    }
    el.location = {
      kind: "line",
      start: handle.end === "start" ? { x: sx, y: sy } : el.location.start,
      end: handle.end === "end" ? { x: sx, y: sy } : el.location.end,
    };
    return { ok: true, param: "length", valueMm: Math.round(nextLen) };
  }

  return { ok: false, refused: "unsupported_handle" };
}

function normClamp(value: number, lo: number, hi: number): number {
  const span = Math.max(1e-3, hi - lo);
  return Math.max(0, Math.min(1, (value - lo) / span));
}

/**
 * Derive a normalized `[0..1]` 3D `SectionBoxState` matching an active BIM plan,
 * callout, elevation, or section view against the given world-space scene bounds.
 */
export function sectionBoxForBimView(
  model: ElementModel,
  view: View,
  bounds: BoxBounds3D,
  padMm = 600,
): SectionBoxState {
  let minX = 0;
  let maxX = 1;
  let minY = 0;
  let maxY = 1;
  let minZ = 0;
  let maxZ = 1;

  if (view.cropBox && (view.type === "callout" || view.type === "elevation" || view.type === "plan")) {
    const bx0 = Math.min(view.cropBox.minX, view.cropBox.maxX) - padMm;
    const bx1 = Math.max(view.cropBox.minX, view.cropBox.maxX) + padMm;
    const by0 = Math.min(view.cropBox.minY, view.cropBox.maxY) - padMm;
    const by1 = Math.max(view.cropBox.minY, view.cropBox.maxY) + padMm;
    minX = normClamp(bx0, bounds.minX, bounds.maxX);
    maxX = normClamp(bx1, bounds.minX, bounds.maxX);
    minY = normClamp(by0, bounds.minY, bounds.maxY);
    maxY = normClamp(by1, bounds.minY, bounds.maxY);
  }

  if (view.type === "section" && view.sectionCut) {
    const sx0 = Math.min(view.sectionCut.start.x, view.sectionCut.end.x) - padMm;
    const sx1 = Math.max(view.sectionCut.start.x, view.sectionCut.end.x) + padMm;
    const sy0 = Math.min(view.sectionCut.start.y, view.sectionCut.end.y) - padMm;
    const sy1 = Math.max(view.sectionCut.start.y, view.sectionCut.end.y) + padMm;
    minX = normClamp(sx0, bounds.minX, bounds.maxX);
    maxX = normClamp(sx1, bounds.minX, bounds.maxX);
    minY = normClamp(sy0, bounds.minY, bounds.maxY);
    maxY = normClamp(sy1, bounds.minY, bounds.maxY);
  }

  if ((view.type === "plan" || view.type === "reflectedCeilingPlan") && view.level) {
    const sorted = model.levels().slice().sort((a, b) => a.elevation - b.elevation);
    const idx = sorted.findIndex((l) => l.id === view.level);
    if (idx >= 0) {
      const floorZ = sorted[idx]!.elevation;
      const nextZ = sorted[idx + 1]?.elevation ?? floorZ + 3200;
      const cutZ = view.viewRange?.cutPlaneMm ? floorZ + view.viewRange.cutPlaneMm : nextZ;
      minZ = normClamp(floorZ - 100, bounds.minZ, bounds.maxZ);
      maxZ = normClamp(Math.max(floorZ + 400, cutZ), bounds.minZ, bounds.maxZ);
    }
  }

  if (maxX - minX < 0.04) maxX = Math.min(1, minX + 0.04);
  if (maxY - minY < 0.04) maxY = Math.min(1, minY + 0.04);
  if (maxZ - minZ < 0.04) maxZ = Math.min(1, minZ + 0.04);

  return {
    ...DEFAULT_SECTION_BOX,
    enabled: true,
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
  };
}
