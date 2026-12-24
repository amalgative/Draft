/**
 * Pure 3D gizmo geometry and screen-space hit-testing for Render Studio:
 * - Section-box wireframe edges + 6 draggable face handles
 * - Scene light markers (point star, spot cone, area rectangle + normal)
 */

import type { Point3 } from "../scene/solid";
import type { SceneLightSpec, SectionBoxState } from "./lightingRig";

export interface SceneBounds3 {
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

export type SectionBoxAxis = "x" | "y" | "z";

export interface SectionBoxHandle {
  readonly axis: SectionBoxAxis;
  readonly sign: -1 | 1;
  readonly point: Point3;
  readonly color: string;
}

export type PointProjector3 = (p: Point3) => { x: number; y: number } | null;

const MIN_SECTION_SPAN = 0.04;

const AXIS_COLOR: Readonly<Record<SectionBoxAxis, string>> = {
  x: "#ef4444",
  y: "#22c55e",
  z: "#3b82f6",
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** World-space box extents derived from normalized 0..1 section-box coordinates. */
export function sectionBoxWorldExtents(
  box: SectionBoxState,
  bounds: SceneBounds3,
): SceneBounds3 {
  const minX = lerp(bounds.minX, bounds.maxX, clamp(box.minX, 0, 1));
  const maxX = lerp(bounds.minX, bounds.maxX, clamp(box.maxX, 0, 1));
  const minY = lerp(bounds.minY, bounds.maxY, clamp(box.minY, 0, 1));
  const maxY = lerp(bounds.minY, bounds.maxY, clamp(box.maxY, 0, 1));
  const minZ = lerp(bounds.minZ, bounds.maxZ, clamp(box.minZ, 0, 1));
  const maxZ = lerp(bounds.minZ, bounds.maxZ, clamp(box.maxZ, 0, 1));
  return {
    minX: Math.min(minX, maxX),
    maxX: Math.max(minX, maxX),
    minY: Math.min(minY, maxY),
    maxY: Math.max(minY, maxY),
    minZ: Math.min(minZ, maxZ),
    maxZ: Math.max(minZ, maxZ),
  };
}

/** The 12 edges of the active section box in world coordinates. */
export function sectionBoxWireframeEdges(
  box: SectionBoxState,
  bounds: SceneBounds3,
): [Point3, Point3][] {
  const e = sectionBoxWorldExtents(box, bounds);
  const c: Point3[] = [
    { x: e.minX, y: e.minY, z: e.minZ },
    { x: e.maxX, y: e.minY, z: e.minZ },
    { x: e.maxX, y: e.maxY, z: e.minZ },
    { x: e.minX, y: e.maxY, z: e.minZ },
    { x: e.minX, y: e.minY, z: e.maxZ },
    { x: e.maxX, y: e.minY, z: e.maxZ },
    { x: e.maxX, y: e.maxY, z: e.maxZ },
    { x: e.minX, y: e.maxY, z: e.maxZ },
  ];
  const pairs: readonly [number, number][] = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  return pairs.map(([a, b]) => [c[a]!, c[b]!]);
}

/** The 6 face-center draggable handles (±X red, ±Y green, ±Z blue). */
export function sectionBoxHandles(
  box: SectionBoxState,
  bounds: SceneBounds3,
): SectionBoxHandle[] {
  const e = sectionBoxWorldExtents(box, bounds);
  const midX = (e.minX + e.maxX) * 0.5;
  const midY = (e.minY + e.maxY) * 0.5;
  const midZ = (e.minZ + e.maxZ) * 0.5;
  return [
    { axis: "x", sign: -1, point: { x: e.minX, y: midY, z: midZ }, color: AXIS_COLOR.x },
    { axis: "x", sign: 1, point: { x: e.maxX, y: midY, z: midZ }, color: AXIS_COLOR.x },
    { axis: "y", sign: -1, point: { x: midX, y: e.minY, z: midZ }, color: AXIS_COLOR.y },
    { axis: "y", sign: 1, point: { x: midX, y: e.maxY, z: midZ }, color: AXIS_COLOR.y },
    { axis: "z", sign: -1, point: { x: midX, y: midY, z: e.minZ }, color: AXIS_COLOR.z },
    { axis: "z", sign: 1, point: { x: midX, y: midY, z: e.maxZ }, color: AXIS_COLOR.z },
  ];
}

/** Slide one face of the section box by a world-space delta, clamped to preserve min span. */
export function applySectionBoxHandleDrag(
  box: SectionBoxState,
  bounds: SceneBounds3,
  axis: SectionBoxAxis,
  sign: -1 | 1,
  worldDelta: number,
): SectionBoxState {
  const span =
    axis === "x"
      ? bounds.maxX - bounds.minX
      : axis === "y"
        ? bounds.maxY - bounds.minY
        : bounds.maxZ - bounds.minZ;
  if (!(span > 1e-6) || !Number.isFinite(worldDelta)) return box;
  const normDelta = worldDelta / span;
  if (axis === "x") {
    if (sign < 0) return { ...box, minX: clamp(box.minX + normDelta, 0, box.maxX - MIN_SECTION_SPAN) };
    return { ...box, maxX: clamp(box.maxX + normDelta, box.minX + MIN_SECTION_SPAN, 1) };
  }
  if (axis === "y") {
    if (sign < 0) return { ...box, minY: clamp(box.minY + normDelta, 0, box.maxY - MIN_SECTION_SPAN) };
    return { ...box, maxY: clamp(box.maxY + normDelta, box.minY + MIN_SECTION_SPAN, 1) };
  }
  if (sign < 0) return { ...box, minZ: clamp(box.minZ + normDelta, 0, box.maxZ - MIN_SECTION_SPAN) };
  return { ...box, maxZ: clamp(box.maxZ + normDelta, box.minZ + MIN_SECTION_SPAN, 1) };
}

/** 3D visual marker segments for point, spot, and area scene lights. */
export function sceneLightMarkerSegments(
  light: SceneLightSpec,
  scale = 1,
): [Point3, Point3][] {
  const s = Math.max(0.1, scale);
  const o: Point3 = { x: light.x, y: light.y, z: light.z };
  if (light.kind === "point") {
    const r = s * 0.6;
    const d = r * 0.707;
    return [
      [{ x: o.x - r, y: o.y, z: o.z }, { x: o.x + r, y: o.y, z: o.z }],
      [{ x: o.x, y: o.y - r, z: o.z }, { x: o.x, y: o.y + r, z: o.z }],
      [{ x: o.x, y: o.y, z: o.z - r }, { x: o.x, y: o.y, z: o.z + r }],
      [{ x: o.x - d, y: o.y - d, z: o.z }, { x: o.x + d, y: o.y + d, z: o.z }],
      [{ x: o.x - d, y: o.y + d, z: o.z }, { x: o.x + d, y: o.y - d, z: o.z }],
    ];
  }
  if (light.kind === "spot") {
    const tx = light.targetX ?? light.x;
    const ty = light.targetY ?? light.y;
    const tz = light.targetZ ?? light.z - s * 2;
    let dx = tx - o.x;
    let dy = ty - o.y;
    let dz = tz - o.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) {
      dx = 0;
      dy = 0;
      dz = -1;
    } else {
      dx /= len;
      dy /= len;
      dz /= len;
    }
    const coneLen = s * 1.4;
    const halfRad = ((light.angleDeg ?? 35) * Math.PI) / 180 * 0.5;
    const radius = Math.max(s * 0.25, Math.tan(Math.min(1.1, halfRad)) * coneLen);
    // Construct orthonormal basis (u, v) perpendicular to (dx, dy, dz).
    const ref: Point3 = Math.abs(dz) > 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
    let ux = dy * ref.z - dz * ref.y;
    let uy = dz * ref.x - dx * ref.z;
    let uz = dx * ref.y - dy * ref.x;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen;
    uy /= uLen;
    uz /= uLen;
    const vx = dy * uz - dz * uy;
    const vy = dz * ux - dx * uz;
    const vz = dx * uy - dy * ux;
    const rim: Point3[] = [];
    const base: Point3 = { x: o.x + dx * coneLen, y: o.y + dy * coneLen, z: o.z + dz * coneLen };
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const ca = Math.cos(ang) * radius;
      const sa = Math.sin(ang) * radius;
      rim.push({
        x: base.x + ux * ca + vx * sa,
        y: base.y + uy * ca + vy * sa,
        z: base.z + uz * ca + vz * sa,
      });
    }
    return [
      [o, rim[0]!], [o, rim[1]!], [o, rim[2]!], [o, rim[3]!],
      [rim[0]!, rim[1]!], [rim[1]!, rim[2]!], [rim[2]!, rim[3]!], [rim[3]!, rim[0]!],
    ];
  }
  // Area light: horizontal rectangle + downward normal arrow
  const hw = s * 0.7;
  const hh = s * 0.45;
  const c0: Point3 = { x: o.x - hw, y: o.y - hh, z: o.z };
  const c1: Point3 = { x: o.x + hw, y: o.y - hh, z: o.z };
  const c2: Point3 = { x: o.x + hw, y: o.y + hh, z: o.z };
  const c3: Point3 = { x: o.x - hw, y: o.y + hh, z: o.z };
  const nEnd: Point3 = { x: o.x, y: o.y, z: o.z - s * 0.85 };
  return [
    [c0, c1], [c1, c2], [c2, c3], [c3, c0],
    [c0, c2], [c1, c3],
    [o, nEnd],
  ];
}

/**
 * High-detail spotlight illumination cone (4 rim rays + base octagon ring)
 * aimed toward `targetX/Y/Z` using `angleDeg` and `distance`.
 */
export function spotLightConeSegments(
  light: SceneLightSpec,
): { readonly a: Point3; readonly b: Point3 }[] {
  const o: Point3 = { x: light.x, y: light.y, z: light.z };
  const tx = light.targetX ?? light.x;
  const ty = light.targetY ?? light.y;
  const tz = light.targetZ ?? light.z - Math.max(1000, light.distance * 0.25);
  let dx = tx - o.x;
  let dy = ty - o.y;
  let dz = tz - o.z;
  const rawLen = Math.hypot(dx, dy, dz);
  if (rawLen < 1e-6) {
    dx = 0;
    dy = 0;
    dz = -1;
  } else {
    dx /= rawLen;
    dy /= rawLen;
    dz /= rawLen;
  }
  const coneLen = Math.max(100, light.distance > 0 ? light.distance : rawLen || 2000);
  const halfRad = ((light.angleDeg ?? 35) * Math.PI) / 180 * 0.5;
  const radius = Math.max(25, Math.tan(Math.min(1.2, halfRad)) * coneLen);
  const ref: Point3 = Math.abs(dz) > 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
  let ux = dy * ref.z - dz * ref.y;
  let uy = dz * ref.x - dx * ref.z;
  let uz = dx * ref.y - dy * ref.x;
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;
  const vx = dy * uz - dz * uy;
  const vy = dz * ux - dx * uz;
  const vz = dx * uy - dy * ux;
  const base: Point3 = { x: o.x + dx * coneLen, y: o.y + dy * coneLen, z: o.z + dz * coneLen };
  const sides = 8;
  const ring: Point3[] = [];
  for (let i = 0; i < sides; i++) {
    const ang = (i * Math.PI * 2) / sides;
    const ca = Math.cos(ang) * radius;
    const sa = Math.sin(ang) * radius;
    ring.push({
      x: base.x + ux * ca + vx * sa,
      y: base.y + uy * ca + vy * sa,
      z: base.z + uz * ca + vz * sa,
    });
  }
  const out: { readonly a: Point3; readonly b: Point3 }[] = [];
  for (let i = 0; i < sides; i += 2) {
    out.push({ a: o, b: ring[i]! });
  }
  for (let i = 0; i < sides; i++) {
    out.push({ a: ring[i]!, b: ring[(i + 1) % sides]! });
  }
  return out;
}

/** Find the closest section-box handle within radiusPx on screen. */
export function hitScreenHandle(
  handles: readonly SectionBoxHandle[],
  projector: PointProjector3,
  screenPt: { readonly x: number; readonly y: number },
  radiusPx = 12,
): SectionBoxHandle | null {
  let best: SectionBoxHandle | null = null;
  let bestDist = radiusPx;
  for (const h of handles) {
    const p = projector(h.point);
    if (!p) continue;
    const d = Math.hypot(p.x - screenPt.x, p.y - screenPt.y);
    if (d <= bestDist) {
      bestDist = d;
      best = h;
    }
  }
  return best;
}

/** Find the closest scene light marker within radiusPx on screen. */
export function hitSceneLight(
  lights: readonly SceneLightSpec[],
  projector: PointProjector3,
  screenPt: { readonly x: number; readonly y: number },
  radiusPx = 14,
): SceneLightSpec | null {
  let best: SceneLightSpec | null = null;
  let bestDist = radiusPx;
  for (const light of lights) {
    const p = projector({ x: light.x, y: light.y, z: light.z });
    if (!p) continue;
    const d = Math.hypot(p.x - screenPt.x, p.y - screenPt.y);
    if (d <= bestDist) {
      bestDist = d;
      best = light;
    }
  }
  return best;
}
