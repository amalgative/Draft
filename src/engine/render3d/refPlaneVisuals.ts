import {
  canonicalNormal,
  dot3,
  planeFrame,
  type PlaneFrame,
  type Point3,
  type Ray3,
} from "../geometry/plane";
import type { Ucs } from "../scene/ucs";
import type { ResolvedReferencePlane } from "../system/referencePlanes";

export interface RefPlaneVisual {
  readonly id: string;
  readonly name: string;
  readonly active: boolean;
  readonly origin: Point3;
  readonly normal: Point3;
  readonly basis: PlaneFrame;
  readonly corners: readonly [Point3, Point3, Point3, Point3];
  /** 4 perimeter segments = 24 floats (x1,y1,z1,x2,y2,z2 ...). */
  readonly borderSegments: Float32Array;
  /** Center normal tick segment = 6 floats. */
  readonly normalSegment: Float32Array;
}

function addScaled(o: Point3, ax: Point3, s: number): Point3 {
  return { x: o.x + ax.x * s, y: o.y + ax.y * s, z: o.z + ax.z * s };
}

function addScaled2(o: Point3, ax: Point3, su: number, ay: Point3, sv: number): Point3 {
  return {
    x: o.x + ax.x * su + ay.x * sv,
    y: o.y + ax.y * su + ay.y * sv,
    z: o.z + ax.z * su + ay.z * sv,
  };
}

/** Build a `Ucs` aligned to a resolved reference plane's origin and normal. */
export function ucsFromReferencePlane(plane: ResolvedReferencePlane): Ucs {
  return {
    name: plane.name,
    origin: { x: plane.origin.x, y: plane.origin.y, z: plane.origin.z },
    normal: canonicalNormal(plane.normal),
    angle: 0,
  };
}

/**
 * Compute world-space quads, borders, and normal indicators for every resolved
 * reference plane so `View3D` can render datum & workplanes deterministically.
 */
export function buildRefPlaneVisuals(
  planes: readonly ResolvedReferencePlane[],
  activeId: string | null,
  extent = 100,
): RefPlaneVisual[] {
  const half = Math.max(extent, 1);
  return planes.map((plane) => {
    const n = canonicalNormal(plane.normal);
    const basis = planeFrame(n);
    const o: Point3 = { x: plane.origin.x, y: plane.origin.y, z: plane.origin.z };
    const c0 = addScaled2(o, basis.x, -half, basis.y, -half);
    const c1 = addScaled2(o, basis.x, half, basis.y, -half);
    const c2 = addScaled2(o, basis.x, half, basis.y, half);
    const c3 = addScaled2(o, basis.x, -half, basis.y, half);
    const corners: readonly [Point3, Point3, Point3, Point3] = [c0, c1, c2, c3];
    const borderSegments = new Float32Array([
      c0.x, c0.y, c0.z, c1.x, c1.y, c1.z,
      c1.x, c1.y, c1.z, c2.x, c2.y, c2.z,
      c2.x, c2.y, c2.z, c3.x, c3.y, c3.z,
      c3.x, c3.y, c3.z, c0.x, c0.y, c0.z,
    ]);
    const tip = addScaled(o, basis.z, half * 0.25);
    const normalSegment = new Float32Array([o.x, o.y, o.z, tip.x, tip.y, tip.z]);
    return {
      id: plane.id,
      name: plane.name,
      active: activeId !== null && plane.id === activeId,
      origin: o,
      normal: basis.z,
      basis,
      corners,
      borderSegments,
      normalSegment,
    };
  });
}

/** Intersect a world 3D ray with an infinite plane `(origin, normal)`. */
export function intersectRayWithPlane(origin: Point3, normal: Point3, ray: Ray3): Point3 | null {
  const denom = dot3(ray.dir, normal);
  if (Math.abs(denom) <= 1e-9) return null;
  const diff: Point3 = {
    x: origin.x - ray.origin.x,
    y: origin.y - ray.origin.y,
    z: origin.z - ray.origin.z,
  };
  const dist = dot3(diff, normal) / denom;
  if (!Number.isFinite(dist) || dist < 0) return null;
  return addScaled(ray.origin, ray.dir, dist);
}

/** Project a cursor ray onto `plane`, with optional workplane grid increment snapping. */
export function snapPointOnReferencePlane(
  plane: ResolvedReferencePlane,
  ray: Ray3,
  gridStep?: number,
): Point3 | null {
  const n = canonicalNormal(plane.normal);
  const hit = intersectRayWithPlane(plane.origin, n, ray);
  if (!hit) return null;
  if (!gridStep || gridStep <= 0 || !Number.isFinite(gridStep)) return hit;
  const basis = planeFrame(n);
  const rel: Point3 = {
    x: hit.x - plane.origin.x,
    y: hit.y - plane.origin.y,
    z: hit.z - plane.origin.z,
  };
  const u = Math.round(dot3(rel, basis.x) / gridStep) * gridStep;
  const v = Math.round(dot3(rel, basis.y) / gridStep) * gridStep;
  return addScaled2(plane.origin, basis.x, u, basis.y, v);
}

/** Pick the closest visible reference plane quad bounded by `extent` along `ray`. */
export function pickRefPlaneAtRay(
  planes: readonly ResolvedReferencePlane[],
  ray: Ray3,
  extent = 100,
): { plane: ResolvedReferencePlane; point: Point3; distance: number } | null {
  const half = Math.max(extent, 1);
  let best: { plane: ResolvedReferencePlane; point: Point3; distance: number } | null = null;
  for (const plane of planes) {
    const n = canonicalNormal(plane.normal);
    const hit = intersectRayWithPlane(plane.origin, n, ray);
    if (!hit) continue;
    const basis = planeFrame(n);
    const rel: Point3 = {
      x: hit.x - plane.origin.x,
      y: hit.y - plane.origin.y,
      z: hit.z - plane.origin.z,
    };
    const u = dot3(rel, basis.x);
    const v = dot3(rel, basis.y);
    if (Math.abs(u) > half || Math.abs(v) > half) continue;
    const d = Math.hypot(hit.x - ray.origin.x, hit.y - ray.origin.y, hit.z - ray.origin.z);
    if (!best || d < best.distance) {
      best = { plane, point: hit, distance: d };
    }
  }
  return best;
}
