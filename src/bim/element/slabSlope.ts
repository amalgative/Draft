/**
 * Sloped slabs & roof shape-editing (BIM 3.0 Phase B).
 *
 * Supports two slope definitions stored as opaque JSON on an element's `slabSlope` parameter:
 * 1. `arrow`: a directional slope arrow with tail/head elevation offsets (e.g. 2% plaza/ADA ramp).
 * 2. `points`: interior drain/ridge control points that fan-triangulate the slab boundary into
 *    exact tilted planar facets (tapered insulation / roof drainage).
 */

import type { Point } from "../../engine/geometry/vec";
import { makeCircle, makeLine, makeText, type Entity } from "../../engine/scene/entity";
import type { ParameterValue } from "./parameter";
import { normalisedBoundary } from "./floor";

export const SLAB_SLOPE_PARAMETER = "slabSlope";

export interface SlabSlopeArrow {
  readonly kind: "arrow";
  readonly tail: Point;
  readonly head: Point;
  readonly tailOffset: number;
  readonly headOffset: number;
}

export interface SlabShapePoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly elevationOffset: number;
}

export interface SlabShapeEdit {
  readonly kind: "points";
  readonly points: readonly SlabShapePoint[];
}

export type SlabSlopeSpec = SlabSlopeArrow | SlabShapeEdit;

export interface SlabFacet {
  readonly loop: Point[];
  readonly tiltAxis: { readonly x: number; readonly y: number; readonly z: number };
  readonly tiltAngle: number;
  readonly origin: Point;
  readonly originOffset: number;
}

export function readSlabSlope(value: ParameterValue): SlabSlopeSpec | null {
  if (typeof value !== "string" || !value.trim()) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  if (obj.kind === "arrow") {
    const tail = obj.tail as Partial<Point> | undefined;
    const head = obj.head as Partial<Point> | undefined;
    const tailOffset = obj.tailOffset;
    const headOffset = obj.headOffset;
    if (
      typeof tail?.x !== "number" || !Number.isFinite(tail.x) ||
      typeof tail?.y !== "number" || !Number.isFinite(tail.y) ||
      typeof head?.x !== "number" || !Number.isFinite(head.x) ||
      typeof head?.y !== "number" || !Number.isFinite(head.y) ||
      typeof tailOffset !== "number" || !Number.isFinite(tailOffset) ||
      typeof headOffset !== "number" || !Number.isFinite(headOffset)
    ) {
      return null;
    }
    if (Math.hypot(head.x - tail.x, head.y - tail.y) <= 1e-6) return null;
    return {
      kind: "arrow",
      tail: { x: tail.x, y: tail.y },
      head: { x: head.x, y: head.y },
      tailOffset,
      headOffset,
    };
  }

  if (obj.kind === "points" && Array.isArray(obj.points)) {
    const points: SlabShapePoint[] = [];
    for (const item of obj.points) {
      const p = item as Partial<SlabShapePoint>;
      if (
        typeof p?.id === "string" && p.id.trim().length > 0 &&
        typeof p?.x === "number" && Number.isFinite(p.x) &&
        typeof p?.y === "number" && Number.isFinite(p.y) &&
        typeof p?.elevationOffset === "number" && Number.isFinite(p.elevationOffset)
      ) {
        points.push({
          id: p.id.trim(),
          x: p.x,
          y: p.y,
          elevationOffset: p.elevationOffset,
        });
      }
    }
    if (points.length === 0) return null;
    return { kind: "points", points };
  }

  return null;
}

export function writeSlabSlope(spec: SlabSlopeSpec | null): string | null {
  if (!spec) return null;
  return JSON.stringify(spec);
}

export function slabSlopeGrade(arrow: SlabSlopeArrow): {
  grade: number;
  percent: number;
  angleRad: number;
  directionRad: number;
  run: number;
  rise: number;
} {
  const dx = arrow.head.x - arrow.tail.x;
  const dy = arrow.head.y - arrow.tail.y;
  const run = Math.hypot(dx, dy);
  const rise = arrow.headOffset - arrow.tailOffset;
  const grade = run > 1e-9 ? rise / run : 0;
  return {
    grade,
    percent: grade * 100,
    angleRad: Math.atan2(rise, run),
    directionRad: Math.atan2(dy, dx),
    run,
    rise,
  };
}

function barycentric2D(
  p: Point,
  a: Point,
  b: Point,
  c: Point,
): [number, number, number] | null {
  const v0x = b.x - a.x;
  const v0y = b.y - a.y;
  const v1x = c.x - a.x;
  const v1y = c.y - a.y;
  const v2x = p.x - a.x;
  const v2y = p.y - a.y;
  const den = v0x * v1y - v1x * v0y;
  if (Math.abs(den) <= 1e-9) return null;
  const v = (v2x * v1y - v1x * v2y) / den;
  const w = (v0x * v2y - v2x * v0y) / den;
  const u = 1 - v - w;
  return [u, v, w];
}

function primaryShapePoint(points: readonly SlabShapePoint[]): SlabShapePoint {
  if (points.length === 1) return points[0]!;
  const n = points.length;
  return {
    id: points[0]!.id,
    x: points.reduce((s, p) => s + p.x, 0) / n,
    y: points.reduce((s, p) => s + p.y, 0) / n,
    elevationOffset: points.reduce((s, p) => s + p.elevationOffset, 0) / n,
  };
}

export function evaluateSlabOffsetAt(
  spec: SlabSlopeSpec,
  p: Point,
  boundary?: readonly Point[],
): number {
  if (spec.kind === "arrow") {
    const dx = spec.head.x - spec.tail.x;
    const dy = spec.head.y - arrowTailY(spec);
    const lenSq = dx * dx + dy * dy;
    if (!(lenSq > 1e-9)) return spec.tailOffset;
    const t = ((p.x - spec.tail.x) * dx + (p.y - spec.tail.y) * dy) / lenSq;
    return spec.tailOffset + t * (spec.headOffset - spec.tailOffset);
  }

  // Exact match on a control point.
  for (const pt of spec.points) {
    if (Math.hypot(p.x - pt.x, p.y - pt.y) <= 1e-6) return pt.elevationOffset;
  }

  // Single interior point with a boundary: exact planar triangle interpolation.
  if (spec.points.length === 1 && boundary && boundary.length >= 3) {
    const norm = normalisedBoundary(boundary);
    const c = spec.points[0]!;
    for (let i = 0; i < norm.length; i += 1) {
      const a = norm[i]!;
      const b = norm[(i + 1) % norm.length]!;
      const bc = barycentric2D(p, a, b, c);
      if (!bc) continue;
      const [u, v, w] = bc;
      if (u >= -1e-6 && v >= -1e-6 && w >= -1e-6) {
        return w * c.elevationOffset;
      }
    }
  }

  // Fallback / multi-point: inverse-distance weighted (1 / d^2).
  let num = 0;
  let den = 0;
  for (const pt of spec.points) {
    const dSq = (p.x - pt.x) ** 2 + (p.y - pt.y) ** 2;
    if (dSq <= 1e-12) return pt.elevationOffset;
    const w = 1 / dSq;
    num += w * pt.elevationOffset;
    den += w;
  }
  return den > 0 ? num / den : 0;
}

function arrowTailY(spec: SlabSlopeArrow): number {
  return spec.tail.y;
}

function facetTiltFromTriangle(
  a: Point,
  za: number,
  b: Point,
  zb: number,
  c: Point,
  zc: number,
): { tiltAxis: { x: number; y: number; z: number }; tiltAngle: number } {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = zb - za;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const vz = zc - za;

  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  if (nz < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const len = Math.hypot(nx, ny, nz);
  if (!(len > 1e-9)) {
    return { tiltAxis: { x: 1, y: 0, z: 0 }, tiltAngle: 0 };
  }
  nx /= len;
  ny /= len;
  nz /= len;
  const tiltAngle = Math.acos(Math.max(-1, Math.min(1, nz)));
  const axisLen = Math.hypot(nx, ny);
  if (!(axisLen > 1e-9)) {
    return { tiltAxis: { x: 1, y: 0, z: 0 }, tiltAngle: 0 };
  }
  // Axis = (0,0,1) x (nx,ny,nz) normalized = (-ny, nx, 0) / axisLen
  return {
    tiltAxis: { x: -ny / axisLen, y: nx / axisLen, z: 0 },
    tiltAngle,
  };
}

/**
 * Triangulate or orient a sloped slab into planar tilted extrusion facets.
 */
export function triangulateSlopedSlab(
  boundary: readonly Point[],
  spec: SlabSlopeSpec,
): SlabFacet[] {
  const norm = normalisedBoundary(boundary);
  if (norm.length < 3) return [];

  if (spec.kind === "arrow") {
    const info = slabSlopeGrade(spec);
    const dirX = Math.cos(info.directionRad);
    const dirY = Math.sin(info.directionRad);
    // For slope ascending along (dirX, dirY), tilt about (-dirY, dirX, 0) by -angleRad
    // so local +Z tilts opposite the slope direction.
    const origin = norm[0]!;
    return [
      {
        loop: norm,
        tiltAxis: { x: -dirY, y: dirX, z: 0 },
        tiltAngle: -info.angleRad,
        origin,
        originOffset: evaluateSlabOffsetAt(spec, origin, norm),
      },
    ];
  }

  const center = primaryShapePoint(spec.points);
  const centerPt: Point = { x: center.x, y: center.y };
  const facets: SlabFacet[] = [];

  for (let i = 0; i < norm.length; i += 1) {
    const a = norm[i]!;
    const b = norm[(i + 1) % norm.length]!;
    const triArea = Math.abs((b.x - a.x) * (centerPt.y - a.y) - (centerPt.x - a.x) * (b.y - a.y)) / 2;
    if (!(triArea > 1e-3)) continue;
    const { tiltAxis, tiltAngle } = facetTiltFromTriangle(
      a,
      0,
      b,
      0,
      centerPt,
      center.elevationOffset,
    );
    facets.push({
      loop: [a, b, centerPt],
      tiltAxis,
      tiltAngle,
      origin: a,
      originOffset: 0,
    });
  }

  return facets;
}

/**
 * Emit plan-view slope arrow or drain valley/ridge symbols tagged with `generatedBy: key`.
 */
export function emitSlabSlopePlanEntities(
  elementId: string,
  key: string,
  boundary: readonly Point[],
  spec: SlabSlopeSpec,
  textHeight: number,
): Entity[] {
  const out: Entity[] = [];
  const layer = "0";

  if (spec.kind === "arrow") {
    const { percent, directionRad, run } = slabSlopeGrade(spec);
    const headLen = Math.max(120, Math.min(run * 0.25, textHeight * 2.2));
    out.push({
      ...makeLine(`${elementId}:slope:shaft`, spec.tail, spec.head, layer),
      generatedBy: key,
    });
    const wing = (delta: number) => ({
      x: spec.head.x - Math.cos(directionRad + delta) * headLen,
      y: spec.head.y - Math.sin(directionRad + delta) * headLen,
    });
    out.push({
      ...makeLine(`${elementId}:slope:a0`, spec.head, wing(0.45), layer),
      generatedBy: key,
    });
    out.push({
      ...makeLine(`${elementId}:slope:a1`, spec.head, wing(-0.45), layer),
      generatedBy: key,
    });
    const mid = {
      x: (spec.tail.x + spec.head.x) / 2,
      y: (spec.tail.y + spec.head.y) / 2 + textHeight * 0.6,
    };
    const label = `${percent.toFixed(1)}%`;
    out.push({
      ...makeText(`${elementId}:slope:txt`, mid, label, textHeight, layer, {
        hAlign: "center",
        vAlign: "bottom",
      }),
      generatedBy: key,
    });
    return out;
  }

  const norm = normalisedBoundary(boundary);
  const center = primaryShapePoint(spec.points);
  const cPt: Point = { x: center.x, y: center.y };

  norm.forEach((p, idx) => {
    out.push({
      ...makeLine(`${elementId}:drain:v${idx}`, p, cPt, layer),
      linetype: "DASHED",
      generatedBy: key,
    });
  });
  out.push({
    ...makeCircle(`${elementId}:drain:pt`, cPt, Math.max(60, textHeight * 0.6), layer),
    generatedBy: key,
  });
  const sign = center.elevationOffset > 0 ? "+" : "";
  const offLabel = `${sign}${Math.round(center.elevationOffset)} mm`;
  out.push({
    ...makeText(
      `${elementId}:drain:txt`,
      { x: cPt.x + textHeight * 0.9, y: cPt.y + textHeight * 0.4 },
      offLabel,
      textHeight,
      layer,
    ),
    generatedBy: key,
  });
  return out;
}
