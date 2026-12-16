import type { ParamValue } from "../scene/block";
import type { IdentifiedRow, SystemDefinition } from "./systemDefinition";
import { resolvedValues } from "./systemParameters";

/**
 * 3D Reference Planes for `.amsys` System Definitions (*System Definition Spec* §4).
 *
 * Reference planes provide named datum/offset work planes inside a system's
 * `framework.reference_planes[]` table, optionally driven by a numeric system
 * parameter so flexing updates plane origins deterministically in history.
 */

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface ReferencePlaneRow extends IdentifiedRow {
  readonly id: string;
  readonly name: string;
  readonly origin: Vec3;
  readonly normal: Vec3;
  readonly strong?: boolean;
  readonly parameterId?: string;
  readonly offset?: number;
}

export interface ResolvedReferencePlane {
  readonly id: string;
  readonly name: string;
  readonly baseOrigin: Vec3;
  readonly origin: Vec3;
  readonly normal: Vec3;
  readonly offset: number;
  readonly strong: boolean;
  readonly parameterId?: string;
}

function isVec3(v: unknown): v is Vec3 {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.x === "number" && Number.isFinite(o.x) &&
    typeof o.y === "number" && Number.isFinite(o.y) &&
    typeof o.z === "number" && Number.isFinite(o.z)
  );
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len <= 1e-12) return { x: 0, y: 0, z: 1 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/** Read typed reference planes from `def.framework.reference_planes`. */
export function referencePlanesOf(def: SystemDefinition): ReferencePlaneRow[] {
  const out: ReferencePlaneRow[] = [];
  for (const row of def.framework.reference_planes) {
    if (!row || typeof row.id !== "string" || !row.id.trim()) continue;
    const r = row as Record<string, unknown>;
    const origin = isVec3(r.origin) ? r.origin : { x: 0, y: 0, z: 0 };
    const normal = isVec3(r.normal) ? normalizeVec3(r.normal) : { x: 0, y: 0, z: 1 };
    const name = typeof r.name === "string" && r.name.trim() ? r.name.trim() : row.id;
    const offset = typeof r.offset === "number" && Number.isFinite(r.offset) ? r.offset : 0;
    out.push({
      ...row,
      id: row.id,
      name,
      origin,
      normal,
      ...(typeof r.strong === "boolean" ? { strong: r.strong } : {}),
      ...(typeof r.parameterId === "string" && r.parameterId.trim()
        ? { parameterId: r.parameterId.trim() }
        : {}),
      offset,
    });
  }
  return out;
}

/** Resolve all reference planes at the current or supplied resolved parameter values. */
export function resolveReferencePlanes(
  def: SystemDefinition,
  resolved: Readonly<Record<string, ParamValue>> = resolvedValues(def),
): ResolvedReferencePlane[] {
  return referencePlanesOf(def).map((p) => {
    const boundVal = p.parameterId ? resolved[p.parameterId] : undefined;
    const offset = typeof boundVal === "number" && Number.isFinite(boundVal) ? boundVal : (p.offset ?? 0);
    const n = normalizeVec3(p.normal);
    return {
      id: p.id,
      name: p.name,
      baseOrigin: p.origin,
      origin: {
        x: p.origin.x + n.x * offset,
        y: p.origin.y + n.y * offset,
        z: p.origin.z + n.z * offset,
      },
      normal: n,
      offset,
      strong: p.strong === true,
      ...(p.parameterId ? { parameterId: p.parameterId } : {}),
    };
  });
}

/** Return a copy of `def` with `plane` appended to `framework.reference_planes`. */
export function addReferencePlane(def: SystemDefinition, plane: ReferencePlaneRow): SystemDefinition {
  return {
    ...def,
    framework: {
      ...def.framework,
      reference_planes: [...def.framework.reference_planes, plane],
    },
  };
}

/** Return a copy of `def` without reference plane `id`. */
export function removeReferencePlane(def: SystemDefinition, id: string): SystemDefinition {
  return {
    ...def,
    framework: {
      ...def.framework,
      reference_planes: def.framework.reference_planes.filter((r) => r.id !== id),
    },
  };
}

/** Build the 3 orthogonal datum planes (XY, XZ, YZ). */
export function defaultOriginPlanes(mintId: () => string): ReferencePlaneRow[] {
  return [
    { id: mintId(), name: "XY", origin: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 }, strong: true, offset: 0 },
    { id: mintId(), name: "XZ", origin: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, strong: true, offset: 0 },
    { id: mintId(), name: "YZ", origin: { x: 0, y: 0, z: 0 }, normal: { x: 1, y: 0, z: 0 }, strong: true, offset: 0 },
  ];
}

/** Build a reference plane aligned to an arbitrary face/point normal. */
export function createFaceAlignedPlane(
  origin: Vec3,
  normal: Vec3,
  name: string,
  mintId: () => string,
  offset = 0,
): ReferencePlaneRow {
  return {
    id: mintId(),
    name: name.trim() || "Plane",
    origin: { x: origin.x, y: origin.y, z: origin.z },
    normal: normalizeVec3(normal),
    offset,
  };
}

const activePlanes = new Map<string, string>();
const activeListeners = new Set<() => void>();

/** Active workplane reference-plane ID for a drawing, or `null` when World/detached. */
export function activeRefPlaneId(drawingId: string): string | null {
  return activePlanes.get(drawingId) ?? null;
}

/** Set or clear the active reference workplane for `drawingId` and notify subscribers. */
export function setActiveRefPlaneId(drawingId: string, planeId: string | null): void {
  const prev = activePlanes.get(drawingId) ?? null;
  if (planeId) activePlanes.set(drawingId, planeId);
  else activePlanes.delete(drawingId);
  if (prev !== (planeId ?? null)) {
    for (const fn of activeListeners) fn();
  }
}

/** Subscribe to active reference plane changes. */
export function onActiveRefPlaneChange(fn: () => void): () => void {
  activeListeners.add(fn);
  return () => {
    activeListeners.delete(fn);
  };
}
