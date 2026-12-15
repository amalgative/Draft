import {
  crossingNear,
  domainOf,
  isocurveAt,
  loopArea,
  nurbsSurface,
  pointAt,
  surfaceDomain,
  surfacePointAt,
  tessellate,
  traceCrossing,
  trimmedMesh,
  trimmedSurface,
  trimLoopsFromCurve,
  v2,
  v3,
  type Area,
  type Edge,
  type Loop,
  type NurbsCurve,
  type NurbsSurface,
  type Tolerance,
  type Vec2,
  type Vec3,
} from "@amalgative/geometry-kernel";
import { DEFAULT_APPEARANCE, makeSpline, type SplineEntity, type SurfaceEntity } from "../scene/entity";
import type { MeshCache } from "../scene/solid";
import { surfaceWorldLoops, type SurfaceFace, type SurfacePlacement } from "../scene/surface";
import {
  deserializeNurbsSurface,
  interpolatePointsNurbs,
  makeNurbsSurfaceEntity,
  rebuildNurbsSurface,
  serializeNurbsSurface,
  surfBlend,
  type NurbsResult,
  type SurfaceBoundaryEdge,
} from "./surfaceOps";

/** A 3D surface-surface intersection curve plus its parameter traces on both surfaces. */
export interface SurfaceIntersectionCurve {
  readonly curve3d: NurbsCurve;
  readonly points3d: readonly Vec3[];
  readonly uv1: readonly Vec2[];
  readonly uv2: readonly Vec2[];
  readonly closed: boolean;
}

const ok = <T>(value: T): NurbsResult<T> => ({ ok: true, value });
const fail = (reason: string): NurbsResult<never> => ({ ok: false, reason });

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Place a local NurbsSurface into world space using `SurfacePlacement`. */
export function transformNurbsSurfaceToWorld(
  surface: NurbsSurface,
  placement: SurfacePlacement,
  tol: Tolerance,
): NurbsResult<NurbsSurface> {
  const isIdentity =
    placement.at.x === 0 &&
    placement.at.y === 0 &&
    placement.rotation === 0 &&
    (placement.elevation ?? 0) === 0 &&
    !placement.tilt;
  if (isIdentity) return ok(surface);

  const worldLoops = surfaceWorldLoops(placement, surface.controls);
  const controls: Vec3[][] = worldLoops.map((row) => row.map((p) => v3(p.x, p.y, p.z)));
  const built = nurbsSurface(
    {
      degreeU: surface.degreeU,
      degreeV: surface.degreeV,
      knotsU: surface.knotsU,
      knotsV: surface.knotsV,
      controls,
      ...(surface.weights ? { weights: surface.weights } : {}),
    },
    tol,
  );
  if (!built.ok) return fail(built.refusal.key);
  return ok(built.value);
}

/** Extract world-space NurbsSurface faces from a `SurfaceEntity`. */
export function worldNurbsFaces(
  entity: SurfaceEntity,
  tol: Tolerance,
): NurbsResult<readonly NurbsSurface[]> {
  const out: NurbsSurface[] = [];
  for (const face of entity.faces) {
    const local = deserializeNurbsSurface(face.surface, tol);
    if (!local) return fail("face is not NURBS");
    const placed = transformNurbsSurfaceToWorld(local, entity, tol);
    if (!placed.ok) return placed;
    out.push(placed.value);
  }
  if (out.length === 0) return fail("empty surface");
  return ok(out);
}

function downsamplePoints(points: readonly Vec3[], maxCount: number): Vec3[] {
  const dedup: Vec3[] = [];
  for (const p of points) {
    if (dedup.length === 0 || dist3(dedup[dedup.length - 1]!, p) > 1e-6) {
      dedup.push(p);
    }
  }
  if (dedup.length <= maxCount) return dedup;
  const out: Vec3[] = [dedup[0]!];
  const step = (dedup.length - 1) / (maxCount - 1);
  for (let i = 1; i < maxCount - 1; i++) {
    out.push(dedup[Math.round(i * step)]!);
  }
  out.push(dedup[dedup.length - 1]!);
  return out;
}

function distToSegment3(p: Vec3, a: Vec3, b: Vec3): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const vz = b.z - a.z;
  const len2 = vx * vx + vy * vy + vz * vz;
  if (len2 <= 1e-24) return dist3(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy + (p.z - a.z) * vz) / len2));
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy), p.z - (a.z + t * vz));
}

function pointNearPoly3(p: Vec3, poly: readonly Vec3[], tol: number): boolean {
  if (poly.length === 0) return false;
  if (poly.length === 1) return dist3(p, poly[0]!) <= tol;
  for (let i = 0; i + 1 < poly.length; i++) {
    if (distToSegment3(p, poly[i]!, poly[i + 1]!) <= tol) return true;
  }
  return false;
}

/** Intersect two exact NURBS surfaces into 3D NURBS curves and (u,v) trim traces. */
export function intersectNurbsSurfaces(
  s1: NurbsSurface,
  s2: NurbsSurface,
  tol: Tolerance,
): NurbsResult<readonly SurfaceIntersectionCurve[]> {
  const d1 = surfaceDomain(s1);
  const d2 = surfaceDomain(s2);
  const grid = 12;

  const sampleGrid = (s: NurbsSurface, d: { u: readonly [number, number]; v: readonly [number, number] }) => {
    const pts: { u: number; v: number; p: Vec3 }[] = [];
    let minX = Infinity,
      minY = Infinity,
      minZ = Infinity;
    let maxX = -Infinity,
      maxY = -Infinity,
      maxZ = -Infinity;
    for (let i = 0; i <= grid; i++) {
      const u = d.u[0] + ((d.u[1] - d.u[0]) * i) / grid;
      for (let j = 0; j <= grid; j++) {
        const v = d.v[0] + ((d.v[1] - d.v[0]) * j) / grid;
        const p = surfacePointAt(s, u, v);
        pts.push({ u, v, p });
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.z < minZ) minZ = p.z;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
        if (p.z > maxZ) maxZ = p.z;
      }
    }
    const diag = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ);
    return { pts, minX, minY, minZ, maxX, maxY, maxZ, diag };
  };

  const g1 = sampleGrid(s1, d1);
  const g2 = sampleGrid(s2, d2);
  const scale = Math.max(g1.diag, g2.diag, 1);
  const pad = Math.max(scale * 0.1, tol.tessellation * 10);

  if (
    g1.maxX + pad < g2.minX ||
    g2.maxX + pad < g1.minX ||
    g1.maxY + pad < g2.minY ||
    g2.maxY + pad < g1.minY ||
    g1.maxZ + pad < g2.minZ ||
    g2.maxZ + pad < g1.minZ
  ) {
    return fail("no intersection");
  }

  const pairs: { d: number; u1: number; v1: number; u2: number; v2: number }[] = [];
  const thresh = scale * 0.35;
  for (const a of g1.pts) {
    for (const b of g2.pts) {
      const d = dist3(a.p, b.p);
      if (d <= thresh) {
        pairs.push({ d, u1: a.u, v1: a.v, u2: b.u, v2: b.v });
      }
    }
  }
  pairs.sort((a, b) => a.d - b.d);

  const dupDist = Math.max(scale * 0.02, tol.tessellation * 10, 1e-3);
  const gapTol = Math.max(tol.modelling * 500, 1e-4);
  const results: SurfaceIntersectionCurve[] = [];

  const nearExisting = (p: Vec3): boolean =>
    results.some((c) => pointNearPoly3(p, c.points3d, dupDist));

  for (let k = 0; k < Math.min(pairs.length, 48); k++) {
    const seed = pairs[k]!;
    const hit = crossingNear(s1, s2, seed, tol, 40);
    if (!hit.ok || hit.value.gap > gapTol) continue;
    if (nearExisting(hit.value.point)) continue;

    const traced = traceCrossing(s1, s2, hit.value, tol, 2000);
    if (!traced.ok || traced.value.points.length < 2) continue;

    const pts3d = traced.value.points.map((q) => q.point);
    const uv1 = traced.value.points.map((q) => v2(q.u1, q.v1));
    const uv2 = traced.value.points.map((q) => v2(q.u2, q.v2));

    let fitInput = downsamplePoints(pts3d, 48);
    if (traced.value.closed && fitInput.length >= 2 && dist3(fitInput[0]!, fitInput[fitInput.length - 1]!) < 1e-5) {
      fitInput = fitInput.slice(0, -1);
    }
    if (fitInput.length < 2) continue;
    const fitRes = interpolatePointsNurbs(fitInput, traced.value.closed, tol);
    if (!fitRes.ok) continue;

    results.push({
      curve3d: fitRes.value,
      points3d: pts3d,
      uv1,
      uv2,
      closed: traced.value.closed,
    });
  }

  if (results.length === 0) return fail("no intersection");
  return ok(results);
}

function snapUvEndpointsToBoundary(uv: readonly Vec2[], s: NurbsSurface): Vec2[] {
  const d = surfaceDomain(s);
  const [uLo, uHi] = d.u;
  const [vLo, vHi] = d.v;
  const snapTolU = (uHi - uLo) * 1e-3;
  const snapTolV = (vHi - vLo) * 1e-3;
  const clampPoint = (p: Vec2): Vec2 => {
    let x = Math.min(uHi, Math.max(uLo, p.x));
    let y = Math.min(vHi, Math.max(vLo, p.y));
    const duLo = Math.abs(x - uLo);
    const duHi = Math.abs(x - uHi);
    const dvLo = Math.abs(y - vLo);
    const dvHi = Math.abs(y - vHi);
    const m = Math.min(duLo / Math.max(snapTolU, 1e-12), duHi / Math.max(snapTolU, 1e-12), dvLo / Math.max(snapTolV, 1e-12), dvHi / Math.max(snapTolV, 1e-12));
    if (m <= 1) {
      if (duLo <= snapTolU && duLo / snapTolU === m) x = uLo;
      else if (duHi <= snapTolU && duHi / snapTolU === m) x = uHi;
      else if (dvLo <= snapTolV && dvLo / snapTolV === m) y = vLo;
      else if (dvHi <= snapTolV) y = vHi;
    }
    return v2(x, y);
  };
  return uv.map((p, i) => (i === 0 || i === uv.length - 1 ? clampPoint(p) : p));
}

function polylineEdges(pts: readonly Vec2[]): Edge[] {
  const clean: Vec2[] = [];
  for (const p of pts) {
    if (clean.length === 0 || Math.hypot(clean[clean.length - 1]!.x - p.x, clean[clean.length - 1]!.y - p.y) > 1e-9) {
      clean.push(p);
    }
  }
  const edges: Edge[] = [];
  for (let i = 0; i < clean.length; i++) {
    const a = clean[i]!;
    const b = clean[(i + 1) % clean.length]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-12) {
      edges.push({ kind: "line", from: a, to: b });
    }
  }
  return edges;
}

function fullDomainLoop(s: NurbsSurface): Loop {
  const d = surfaceDomain(s);
  const u0 = d.u[0], u1 = d.u[1], v0 = d.v[0], v1 = d.v[1];
  return {
    edges: [
      { kind: "line", from: v2(u0, v0), to: v2(u1, v0) },
      { kind: "line", from: v2(u1, v0), to: v2(u1, v1) },
      { kind: "line", from: v2(u1, v1), to: v2(u0, v1) },
      { kind: "line", from: v2(u0, v1), to: v2(u0, v0) },
    ],
  };
}

function sampleLoop3D(s: NurbsSurface, loop: Loop): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  for (const e of loop.edges) {
    if (e.kind !== "line") continue;
    const steps = 16;
    for (let i = 0; i < steps; i++) {
      const f = i / steps;
      const u = e.from.x + (e.to.x - e.from.x) * f;
      const v = e.from.y + (e.to.y - e.from.y) * f;
      const p = surfacePointAt(s, u, v);
      out.push({ x: p.x, y: p.y, z: p.z });
    }
  }
  return out;
}

function buildTrimmedEntityFromArea(
  surface: NurbsSurface,
  area: Area,
  id: string,
  name: string,
  layerId: string,
  tol: Tolerance,
): NurbsResult<SurfaceEntity> {
  const ts = trimmedSurface(surface, area, tol);
  if (!ts.ok) return fail(ts.refusal.key);
  const meshRes = trimmedMesh(ts.value, tol);
  if (!meshRes.ok) return fail(meshRes.refusal.key);
  const rawMesh = meshRes.value.met ? meshRes.value.mesh : meshRes.value.coarse;
  const verts: number[] = [];
  for (const p of rawMesh.positions) verts.push(p.x, p.y, p.z);
  const tris: number[] = [];
  for (const tri of rawMesh.triangles) tris.push(tri[0], tri[1], tri[2]);
  const mesh: MeshCache = { verts, tris };

  const rings = [area.outer, ...area.holes].map((l) => sampleLoop3D(surface, l));
  const face: SurfaceFace = {
    faceId: 1,
    surface: serializeNurbsSurface(surface),
    mesh,
    rings,
    worstDeviation: meshRes.value.worstDeviation,
    boundaryLimited: !meshRes.value.met && meshRes.value.stoppedBecause === "noSplittableEdge",
  };
  return ok({
    id,
    type: "surface",
    layerId,
    ...DEFAULT_APPEARANCE,
    file: "",
    name,
    at: { x: 0, y: 0 },
    rotation: 0,
    faces: [face],
  });
}

function areaForSide(
  target: NurbsSurface,
  crossing: SurfaceIntersectionCurve,
  keepSide: 0 | 1,
  tol: Tolerance,
): NurbsResult<Area> {
  if (!crossing.closed) {
    const snapped = snapUvEndpointsToBoundary(crossing.uv1, target);
    const loopsRes = trimLoopsFromCurve(target, snapped, tol);
    if (!loopsRes.ok) return fail(loopsRes.refusal.key);
    return ok({ outer: loopsRes.value.loops[keepSide], holes: [] });
  }
  // Closed curve strictly inside domain: keepSide === 0 is outer domain with hole, keepSide === 1 is inner island.
  const rawEdges = polylineEdges(crossing.uv1);
  const rawLoop: Loop = { edges: rawEdges };
  if (rawLoop.edges.length < 3 || Math.abs(loopArea(rawLoop)) < 1e-10) {
    return fail("degenerate closed trim loop");
  }
  const ccwLoop: Loop =
    loopArea(rawLoop) >= 0
      ? rawLoop
      : { edges: [...rawEdges].reverse().map((e) => (e.kind === "line" ? { kind: "line", from: e.to, to: e.from } : e)) };
  if (keepSide === 1) return ok({ outer: ccwLoop, holes: [] });
  const cwHole: Loop = {
    edges: [...ccwLoop.edges].reverse().map((e) => (e.kind === "line" ? { kind: "line", from: e.to, to: e.from } : e)),
  };
  return ok({ outer: fullDomainLoop(target), holes: [cwHole] });
}

/** Trim a `SurfaceEntity` against a cutting `SurfaceEntity`, keeping side 0 or 1. */
export function trimNurbsSurface(
  target: SurfaceEntity,
  cutter: SurfaceEntity,
  keepSide: 0 | 1,
  id: string,
  layerId: string,
  tol: Tolerance,
): NurbsResult<SurfaceEntity> {
  const tFaces = worldNurbsFaces(target, tol);
  if (!tFaces.ok) return tFaces;
  const cFaces = worldNurbsFaces(cutter, tol);
  if (!cFaces.ok) return cFaces;

  const s1 = tFaces.value[0]!;
  const s2 = cFaces.value[0]!;
  const xRes = intersectNurbsSurfaces(s1, s2, tol);
  if (!xRes.ok) return xRes;

  const areaRes = areaForSide(s1, xRes.value[0]!, keepSide, tol);
  if (!areaRes.ok) return areaRes;

  return buildTrimmedEntityFromArea(s1, areaRes.value, id, target.name || "Surface", layerId, tol);
}

/** Split a `SurfaceEntity` into both trimmed halves along its intersection with a cutter. */
export function splitNurbsSurface(
  target: SurfaceEntity,
  cutter: SurfaceEntity,
  idA: string,
  idB: string,
  layerId: string,
  tol: Tolerance,
): NurbsResult<readonly [SurfaceEntity, SurfaceEntity]> {
  const a = trimNurbsSurface(target, cutter, 0, idA, layerId, tol);
  if (!a.ok) return a;
  const b = trimNurbsSurface(target, cutter, 1, idB, layerId, tol);
  if (!b.ok) return b;
  return ok([a.value, b.value]);
}

/** Intersect two SurfaceEntities and return 2D/elevation SplineEntities carrying exact NURBS data. */
export function intersectSurfaceEntities(
  a: SurfaceEntity,
  b: SurfaceEntity,
  nextId: () => string,
  layerId: string,
  tol: Tolerance,
): NurbsResult<readonly SplineEntity[]> {
  const fa = worldNurbsFaces(a, tol);
  if (!fa.ok) return fa;
  const fb = worldNurbsFaces(b, tol);
  if (!fb.ok) return fb;

  const splines: SplineEntity[] = [];
  for (const sa of fa.value) {
    for (const sb of fb.value) {
      const xs = intersectNurbsSurfaces(sa, sb, tol);
      if (!xs.ok) continue;
      for (const x of xs.value) {
        const pts2d = downsamplePoints(x.points3d, 64).map((p) => ({ x: p.x, y: p.y }));
        const z0 = x.points3d[0]?.z ?? 0;
        const flatZ = x.points3d.every((p) => Math.abs(p.z - z0) < 1e-6);
        const nurbs2d = {
          degree: x.curve3d.degree,
          controls: x.curve3d.controls.map((p) => ({ x: p.x, y: p.y })),
          knots: [...x.curve3d.knots],
          ...(x.curve3d.weights ? { weights: [...x.curve3d.weights] } : {}),
        };
        const sp = makeSpline(nextId(), { points: pts2d, closed: x.closed }, layerId, nurbs2d);
        splines.push(flatZ && z0 !== 0 ? { ...sp, elevation: z0 } : sp);
      }
    }
  }
  if (splines.length === 0) return fail("no intersection");
  return ok(splines);
}

/** Move or set one NURBS control vertex `(uIndex, vIndex)` on `faceIndex` and re-tessellate cleanly. */
export function editNurbsSurfaceControlPoint(
  entity: SurfaceEntity,
  faceIndex: number,
  uIndex: number,
  vIndex: number,
  vector: Vec3,
  mode: "delta" | "point",
  tol: Tolerance,
): NurbsResult<SurfaceEntity> {
  const facesRes = worldNurbsFaces(entity, tol);
  if (!facesRes.ok) return facesRes;
  const faces = [...facesRes.value];
  if (!Number.isInteger(faceIndex) || faceIndex < 0 || faceIndex >= faces.length) {
    return fail("face index out of range");
  }
  const target = faces[faceIndex]!;
  const nu = target.controls.length;
  const nv = target.controls[0]?.length ?? 0;
  if (!Number.isInteger(uIndex) || uIndex < 0 || uIndex >= nu || !Number.isInteger(vIndex) || vIndex < 0 || vIndex >= nv) {
    return fail("control vertex index out of range");
  }
  const nextControls = target.controls.map((row, iu) =>
    row.map((pt, iv) => {
      if (iu !== uIndex || iv !== vIndex) return v3(pt.x, pt.y, pt.z);
      return mode === "delta"
        ? v3(pt.x + vector.x, pt.y + vector.y, pt.z + vector.z)
        : v3(vector.x, vector.y, vector.z);
    }),
  );
  const rebuilt = nurbsSurface(
    {
      degreeU: target.degreeU,
      degreeV: target.degreeV,
      knotsU: target.knotsU,
      knotsV: target.knotsV,
      controls: nextControls,
      ...(target.weights ? { weights: target.weights } : {}),
    },
    tol,
  );
  if (!rebuilt.ok) return fail(rebuilt.refusal.key);
  faces[faceIndex] = rebuilt.value;

  const entRes = makeNurbsSurfaceEntity(
    entity.id,
    faces,
    entity.name || "Surface",
    entity.layerId,
    tol,
  );
  if (!entRes.ok) return entRes;
  return ok(copySurfaceAppearance(entity, entRes.value));
}

function copySurfaceAppearance(base: SurfaceEntity, built: SurfaceEntity): SurfaceEntity {
  return {
    ...built,
    color: base.color,
    linetype: base.linetype,
    lineweight: base.lineweight,
    ...(base.transparency !== undefined ? { transparency: base.transparency } : {}),
    ...(base.plotStyle !== undefined ? { plotStyle: base.plotStyle } : {}),
    ...(base.material !== undefined ? { material: base.material } : {}),
  };
}

/** Rebuild every NURBS face of a `SurfaceEntity` to the target UV degrees and CV grid counts. */
export function rebuildSurfaceEntity(
  entity: SurfaceEntity,
  opts: {
    readonly degreeU: number;
    readonly degreeV: number;
    readonly countU: number;
    readonly countV: number;
  },
  tol: Tolerance,
): NurbsResult<SurfaceEntity> {
  const facesRes = worldNurbsFaces(entity, tol);
  if (!facesRes.ok) return facesRes;
  const rebuiltFaces: NurbsSurface[] = [];
  for (const face of facesRes.value) {
    const r = rebuildNurbsSurface(face, opts, tol);
    if (!r.ok) return r;
    rebuiltFaces.push(r.value);
  }
  const entRes = makeNurbsSurfaceEntity(entity.id, rebuiltFaces, entity.name || "Surface", entity.layerId, tol);
  if (!entRes.ok) return entRes;
  return ok(copySurfaceAppearance(entity, entRes.value));
}

/** Extract a single exact U or V isocurve from face 0 of a `SurfaceEntity` as a NURBS `SplineEntity`. */
export function extractSurfaceIsocurve(
  entity: SurfaceEntity,
  fixed: "u" | "v",
  normalizedParam: number,
  id: string,
  layerId: string,
  tol: Tolerance,
): NurbsResult<SplineEntity> {
  if (!Number.isFinite(normalizedParam) || normalizedParam < 0 || normalizedParam > 1) {
    return fail("Isocurve parameter must lie in [0, 1]");
  }
  const facesRes = worldNurbsFaces(entity, tol);
  if (!facesRes.ok) return facesRes;
  const s = facesRes.value[0]!;
  const dom = surfaceDomain(s);
  const param =
    fixed === "u"
      ? dom.u[0] + (dom.u[1] - dom.u[0]) * normalizedParam
      : dom.v[0] + (dom.v[1] - dom.v[0]) * normalizedParam;
  const isoRes = isocurveAt(s, fixed, param, tol);
  if (!isoRes.ok) return fail(isoRes.refusal.key);
  const curve = isoRes.value;
  const ts = tessellate(curve, tol);
  if (!ts.ok) return fail(ts.refusal.key);
  const pts3d = ts.value.samples.map((sample) => sample.p);
  if (pts3d.length < 2) return fail("Degenerate isocurve");

  const pts2d = downsamplePoints(pts3d, 64).map((p) => ({ x: p.x, y: p.y }));
  const z0 = pts3d[0]!.z;
  const flatZ = pts3d.every((p) => Math.abs(p.z - z0) < 1e-6);
  const closed = dist3(pts3d[0]!, pts3d[pts3d.length - 1]!) <= Math.max(tol.modelling * 10, 1e-6);
  const nurbs2d = {
    degree: curve.degree,
    controls: curve.controls.map((p) => ({ x: p.x, y: p.y })),
    knots: [...curve.knots],
    ...(curve.weights ? { weights: [...curve.weights] } : {}),
  };
  const sp = makeSpline(id, { points: pts2d, closed }, layerId, nurbs2d);
  return ok(flatZ && z0 !== 0 ? { ...sp, elevation: z0 } : sp);
}

/** Restore the full untrimmed NURBS parameter domain of every face on a `SurfaceEntity`. */
export function untrimNurbsSurface(entity: SurfaceEntity, tol: Tolerance): NurbsResult<SurfaceEntity> {
  const facesRes = worldNurbsFaces(entity, tol);
  if (!facesRes.ok) return facesRes;
  const entRes = makeNurbsSurfaceEntity(
    entity.id,
    facesRes.value,
    entity.name || "Surface",
    entity.layerId,
    tol,
  );
  if (!entRes.ok) return entRes;
  return ok(copySurfaceAppearance(entity, entRes.value));
}

/** Auto-pair the closest untwisted boundary edges of two surfaces and build a G1/G2 blend sheet. */
export function blendSurfaceEntities(
  a: SurfaceEntity,
  b: SurfaceEntity,
  opts: { readonly continuity?: "G1" | "G2"; readonly bulge?: number },
  id: string,
  layerId: string,
  tol: Tolerance,
): NurbsResult<SurfaceEntity> {
  const fa = worldNurbsFaces(a, tol);
  if (!fa.ok) return fa;
  const fb = worldNurbsFaces(b, tol);
  if (!fb.ok) return fb;
  const sa = fa.value[0]!;
  const sb = fb.value[0]!;

  const sampleEdge = (s: NurbsSurface, edge: SurfaceBoundaryEdge): Vec3[] | null => {
    const dom = surfaceDomain(s);
    const fixed = edge === "u0" || edge === "u1" ? "u" : "v";
    const param = edge === "u0" ? dom.u[0] : edge === "u1" ? dom.u[1] : edge === "v0" ? dom.v[0] : dom.v[1];
    const ic = isocurveAt(s, fixed, param, tol);
    if (!ic.ok) return null;
    const [lo, hi] = domainOf(ic.value);
    const pts: Vec3[] = [];
    for (let k = 0; k <= 8; k++) {
      const p = pointAt(ic.value, lo + ((hi - lo) * k) / 8);
      if (!p.ok) return null;
      pts.push(p.value);
    }
    return pts;
  };

  const edges: readonly SurfaceBoundaryEdge[] = ["u0", "u1", "v0", "v1"];
  const samplesA = edges.map((edge) => ({ edge, pts: sampleEdge(sa, edge) }));
  const samplesB = edges.map((edge) => ({ edge, pts: sampleEdge(sb, edge) }));

  let best: { edgeA: SurfaceBoundaryEdge; edgeB: SurfaceBoundaryEdge; flipB: boolean; score: number } | null = null;
  for (const ea of samplesA) {
    if (!ea.pts) continue;
    for (const eb of samplesB) {
      if (!eb.pts) continue;
      for (const flipB of [false, true]) {
        let sum = 0;
        const n = ea.pts.length;
        for (let k = 0; k < n; k++) {
          const pk = ea.pts[k]!;
          const qk = eb.pts[flipB ? n - 1 - k : k]!;
          sum += dist3(pk, qk);
        }
        if (sum <= 1e-6) continue;
        if (!best || sum < best.score) {
          best = { edgeA: ea.edge, edgeB: eb.edge, flipB, score: sum };
        }
      }
    }
  }
  if (!best) return fail("no separable boundary edge pair for blend");

  const blendRes = surfBlend(
    sa,
    best.edgeA,
    sb,
    best.edgeB,
    { ...opts, flipB: best.flipB },
    tol,
  );
  if (!blendRes.ok) return blendRes;
  return makeNurbsSurfaceEntity(id, [blendRes.value], "Surface Blend", layerId, tol);
}
