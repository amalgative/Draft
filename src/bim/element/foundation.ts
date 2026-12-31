/**
 * Structural foundations: isolated pad footings, strip footings under walls, and mat slabs.
 */

import type { Point } from "../../engine/geometry/vec";
import { columnAt } from "./column";
import type { Element } from "./element";
import { signedArea } from "./floor";
import type { ElementModel } from "./model";

export const FOUNDATION_KINDS = ["pad", "strip", "slab", "pileCap"] as const;
export type FoundationKind = (typeof FOUNDATION_KINDS)[number];

export const FOUNDATION_KIND_PARAMETER = "foundationKind";
export const FOUNDATION_WIDTH_PARAMETER = "width";
export const FOUNDATION_DEPTH_PARAMETER = "depth";
export const FOUNDATION_THICKNESS_PARAMETER = "thickness";
export const FOUNDATION_COLUMN_PARAMETER = "columnId";
export const PILE_COUNT_PARAMETER = "pileCount";
export const PILE_DIAMETER_PARAMETER = "pileDiameterMm";
export const PILE_LENGTH_PARAMETER = "pileLengthMm";

export const DEFAULT_PAD = { width: 1500, depth: 1500, thickness: 500 } as const;
export const DEFAULT_PILE_CAP = {
  width: 1800,
  depth: 1800,
  thickness: 650,
  pileCount: 4,
  pileDiameterMm: 400,
  pileLengthMm: 4500,
} as const;
export const DEFAULT_STRIP = { width: 600, thickness: 300 } as const;
export const DEFAULT_SLAB_THICKNESS = 400;

function readPositiveNum(model: ElementModel, element: Element, key: string, fallback: number): number {
  const tv = model.type(element.typeId)?.values[key];
  const raw = element.parameters[key] ?? tv;
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

export function foundationKindOf(model: ElementModel, element: Element): FoundationKind {
  const raw =
    element.parameters[FOUNDATION_KIND_PARAMETER] ??
    model.type(element.typeId)?.values[FOUNDATION_KIND_PARAMETER];
  if (raw === "strip" || raw === "slab" || raw === "pileCap") return raw;
  return "pad";
}

export function foundationPileConfig(
  model: ElementModel,
  element: Element,
): { pileCount: 2 | 4; pileDiameterMm: number; pileLengthMm: number } {
  const rawCount =
    element.parameters[PILE_COUNT_PARAMETER] ??
    model.type(element.typeId)?.values[PILE_COUNT_PARAMETER];
  const pileCount: 2 | 4 = Number(rawCount) === 2 ? 2 : 4;
  const pileDiameterMm = readPositiveNum(
    model,
    element,
    PILE_DIAMETER_PARAMETER,
    DEFAULT_PILE_CAP.pileDiameterMm,
  );
  const pileLengthMm = readPositiveNum(
    model,
    element,
    PILE_LENGTH_PARAMETER,
    DEFAULT_PILE_CAP.pileLengthMm,
  );
  return { pileCount, pileDiameterMm, pileLengthMm };
}

function rectLoop(center: Point, width: number, depth: number): Point[] {
  const hw = width / 2;
  const hd = depth / 2;
  return [
    { x: center.x - hw, y: center.y - hd },
    { x: center.x + hw, y: center.y - hd },
    { x: center.x + hw, y: center.y + hd },
    { x: center.x - hw, y: center.y + hd },
  ];
}

/** Resolve a foundation's plan footprint loop and bottom/top elevations. */
export function resolveFoundation(
  model: ElementModel,
  element: Element,
): { loop: Point[]; base: number; top: number; center?: Point } | { refusal: string } {
  const baseOffset =
    typeof element.parameters.baseOffset === "number" && Number.isFinite(element.parameters.baseOffset)
      ? element.parameters.baseOffset
      : 0;
  const levelZ = (model.level(element.level)?.elevation ?? 0) + baseOffset;
  const kind = foundationKindOf(model, element);

  if (kind === "pad" || kind === "pileCap") {
    const defW = kind === "pileCap" ? DEFAULT_PILE_CAP.width : DEFAULT_PAD.width;
    const defD = kind === "pileCap" ? DEFAULT_PILE_CAP.depth : DEFAULT_PAD.depth;
    const defT = kind === "pileCap" ? DEFAULT_PILE_CAP.thickness : DEFAULT_PAD.thickness;
    const width = readPositiveNum(model, element, FOUNDATION_WIDTH_PARAMETER, defW);
    const depth = readPositiveNum(model, element, FOUNDATION_DEPTH_PARAMETER, defD);
    const thickness = readPositiveNum(model, element, FOUNDATION_THICKNESS_PARAMETER, defT);

    const colId =
      typeof element.parameters[FOUNDATION_COLUMN_PARAMETER] === "string"
        ? element.parameters[FOUNDATION_COLUMN_PARAMETER]
        : element.host.kind === "element"
          ? element.host.id
          : null;

    let center: Point | null = null;
    if (colId) {
      const col = model.element(colId);
      if (!col || col.category !== "column") {
        return { refusal: `Pad footing ${element.id} references a column that no longer exists.` };
      }
      const res = columnAt(model, col);
      if ("refusal" in res) return res;
      center = res.at;
    } else if (element.location?.kind === "line") {
      center = { ...element.location.start };
    }

    if (!center) {
      return { refusal: `Pad footing ${element.id} has no column or placement point.` };
    }
    return {
      loop: rectLoop(center, width, depth),
      base: levelZ - thickness,
      top: levelZ,
      center,
    };
  }

  if (kind === "strip") {
    const width = readPositiveNum(model, element, FOUNDATION_WIDTH_PARAMETER, DEFAULT_STRIP.width);
    const thickness = readPositiveNum(
      model,
      element,
      FOUNDATION_THICKNESS_PARAMETER,
      DEFAULT_STRIP.thickness,
    );

    let start: Point | null = null;
    let end: Point | null = null;
    if (element.host.kind === "element") {
      const wall = model.element(element.host.id);
      if (!wall || wall.category !== "wall" || wall.location?.kind !== "line") {
        return { refusal: `Strip footing ${element.id} references a host wall with no straight run.` };
      }
      start = wall.location.start;
      end = wall.location.end;
    } else if (element.location?.kind === "line") {
      start = element.location.start;
      end = element.location.end;
    }

    if (!start || !end) {
      return { refusal: `Strip footing ${element.id} has no host wall or path line.` };
    }
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    if (!(len > 1e-6)) {
      return { refusal: `Strip footing ${element.id} has zero length.` };
    }
    const nx = (-dy / len) * (width / 2);
    const ny = (dx / len) * (width / 2);
    const loop: Point[] = [
      { x: start.x - nx, y: start.y - ny },
      { x: end.x - nx, y: end.y - ny },
      { x: end.x + nx, y: end.y + ny },
      { x: start.x + nx, y: start.y + ny },
    ];
    return {
      loop: signedArea(loop) >= 0 ? loop : [...loop].reverse(),
      base: levelZ - thickness,
      top: levelZ,
    };
  }

  const loc = element.location;
  if (!loc || loc.kind !== "boundary" || loc.points.length < 3) {
    return { refusal: `Foundation slab ${element.id} requires a closed boundary with at least three corners.` };
  }
  const area = Math.abs(signedArea(loc.points));
  if (!(area > 1e-6)) {
    return { refusal: `Foundation slab ${element.id} boundary encloses no area.` };
  }
  const thickness = readPositiveNum(
    model,
    element,
    FOUNDATION_THICKNESS_PARAMETER,
    DEFAULT_SLAB_THICKNESS,
  );
  const loop = signedArea(loc.points) >= 0 ? [...loc.points] : [...loc.points].reverse();
  return {
    loop,
    base: levelZ - thickness,
    top: levelZ,
  };
}
