import { solidTopology, type SolidTopology } from "../render3d/subobject";
import { meshEdit, meshSolid } from "./meshEdit";
import type { SolidEntity } from "./entity";
import type { Point3 } from "./solid";

export type ShellOutcome =
  | { readonly ok: true; readonly solid: SolidEntity; readonly removedFaces: number }
  | { readonly ok: false; readonly reason: string };

export type DraftOutcome =
  | { readonly ok: true; readonly solid: SolidEntity; readonly draftedFaces: number }
  | { readonly ok: false; readonly reason: string };

function dot3(a: Point3, b: Point3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function sub3(a: Point3, b: Point3): Point3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function add3(a: Point3, b: Point3): Point3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scale3(a: Point3, s: number): Point3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function cross3(a: Point3, b: Point3): Point3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function norm3(v: Point3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function unit3(v: Point3): Point3 | null {
  const len = norm3(v);
  if (len <= 1e-12) return null;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

interface PlaneConstraint {
  readonly normal: Point3;
  readonly offset: number;
}

/**
 * Solve the least-squares / exact linear system `n_k · delta = b_k` for one vertex's
 * shell offset vector `delta`. Keeps rim vertices coplanar on removed faces (`b_k = 0`)
 * and shifts kept faces inward by wall thickness (`b_k = -thickness`).
 */
function solveVertexOffset(constraints: readonly PlaneConstraint[], maxStep: number): Point3 {
  if (constraints.length === 0) return { x: 0, y: 0, z: 0 };

  if (constraints.length === 1) {
    const c = constraints[0]!;
    return scale3(c.normal, c.offset);
  }

  // Exact 2-plane intersection in span{n0, n1}
  if (constraints.length === 2) {
    const a = constraints[0]!;
    const b = constraints[1]!;
    const d = dot3(a.normal, b.normal);
    const det = 1 - d * d;
    if (det > 1e-8) {
      const c1 = (a.offset - d * b.offset) / det;
      const c2 = (b.offset - d * a.offset) / det;
      const candidate = add3(scale3(a.normal, c1), scale3(b.normal, c2));
      const len = norm3(candidate);
      return len > maxStep ? scale3(candidate, maxStep / len) : candidate;
    }
    const avgOffset = 0.5 * (a.offset + b.offset);
    return scale3(a.normal, avgOffset);
  }

  // Normal equations (A^T A) delta = A^T rhs with tiny Tikhonov regularization for coplanar redundancy.
  let m00 = 0;
  let m01 = 0;
  let m02 = 0;
  let m11 = 0;
  let m12 = 0;
  let m22 = 0;
  let r0 = 0;
  let r1 = 0;
  let r2 = 0;

  for (const { normal: n, offset: rhs } of constraints) {
    m00 += n.x * n.x;
    m01 += n.x * n.y;
    m02 += n.x * n.z;
    m11 += n.y * n.y;
    m12 += n.y * n.z;
    m22 += n.z * n.z;
    r0 += n.x * rhs;
    r1 += n.y * rhs;
    r2 += n.z * rhs;
  }

  const solve3x3 = (eps: number): Point3 | null => {
    const a00 = m00 + eps;
    const a11 = m11 + eps;
    const a22 = m22 + eps;
    const aug = [
      [a00, m01, m02, r0],
      [m01, a11, m12, r1],
      [m02, m12, a22, r2],
    ];
    for (let col = 0; col < 3; col++) {
      let piv = col;
      let best = Math.abs(aug[col]![col]!);
      for (let row = col + 1; row < 3; row++) {
        const v = Math.abs(aug[row]![col]!);
        if (v > best) {
          best = v;
          piv = row;
        }
      }
      if (best < 1e-10) return null;
      if (piv !== col) [aug[col], aug[piv]] = [aug[piv]!, aug[col]!];
      const diag = aug[col]![col]!;
      for (let k = col; k < 4; k++) aug[col]![k]! /= diag;
      for (let row = 0; row < 3; row++) {
        if (row === col) continue;
        const factor = aug[row]![col]!;
        for (let k = col; k < 4; k++) {
          aug[row]![k]! -= factor * aug[col]![k]!;
        }
      }
    }
    return { x: aug[0]![3]!, y: aug[1]![3]!, z: aug[2]![3]! };
  };

  let sol = solve3x3(0);
  if (!sol || !Number.isFinite(sol.x) || !Number.isFinite(sol.y) || !Number.isFinite(sol.z)) {
    sol = solve3x3(1e-6);
  }
  if (!sol) {
    // Fallback weighted average along average kept normal
    let sum = { x: 0, y: 0, z: 0 };
    let w = 0;
    for (const c of constraints) {
      if (c.offset !== 0) {
        sum = add3(sum, scale3(c.normal, c.offset));
        w++;
      }
    }
    return w > 0 ? scale3(sum, 1 / w) : { x: 0, y: 0, z: 0 };
  }

  const len = norm3(sol);
  return len > maxStep ? scale3(sol, maxStep / len) : sol;
}

/**
 * Select faces for SHELL by standard preset position ("top", "bottom", or "none").
 */
export function selectShellFaces(
  topo: SolidTopology,
  mode: "top" | "bottom" | "none",
): number[] {
  if (mode === "none" || topo.faces.length === 0) return [];
  if (mode === "top") {
    let bestZ = -Infinity;
    const candidates: number[] = [];
    for (let i = 0; i < topo.faces.length; i++) {
      const f = topo.faces[i]!;
      if (f.normal.z > 0.9) {
        if (f.centroid.z > bestZ + 1e-6) {
          bestZ = f.centroid.z;
          candidates.length = 0;
          candidates.push(i);
        } else if (Math.abs(f.centroid.z - bestZ) <= 1e-6) {
          candidates.push(i);
        }
      }
    }
    if (candidates.length > 0) return candidates;
    // Fallback to highest centroid face if tilted
    let topIdx = 0;
    for (let i = 1; i < topo.faces.length; i++) {
      if (topo.faces[i]!.centroid.z > topo.faces[topIdx]!.centroid.z) topIdx = i;
    }
    return [topIdx];
  }

  let bestZ = Infinity;
  const candidates: number[] = [];
  for (let i = 0; i < topo.faces.length; i++) {
    const f = topo.faces[i]!;
    if (f.normal.z < -0.9) {
      if (f.centroid.z < bestZ - 1e-6) {
        bestZ = f.centroid.z;
        candidates.length = 0;
        candidates.push(i);
      } else if (Math.abs(f.centroid.z - bestZ) <= 1e-6) {
        candidates.push(i);
      }
    }
  }
  if (candidates.length > 0) return candidates;
  let botIdx = 0;
  for (let i = 1; i < topo.faces.length; i++) {
    if (topo.faces[i]!.centroid.z < topo.faces[botIdx]!.centroid.z) botIdx = i;
  }
  return [botIdx];
}

/**
 * Select all nearly-vertical side faces relative to `pullDir` for DRAFTFACE.
 */
export function selectDraftSideFaces(topo: SolidTopology, pullDir: Point3): number[] {
  const uPull = unit3(pullDir);
  if (!uPull) return [];
  const out: number[] = [];
  for (let i = 0; i < topo.faces.length; i++) {
    const f = topo.faces[i]!;
    if (Math.abs(dot3(f.normal, uPull)) < 0.25) out.push(i);
  }
  return out;
}

/**
 * Hollow out `solid` with a uniform inward wall `thickness`, removing the faces
 * listed in `openFaceIndices` and stitching clean coplanar rim walls.
 */
export function shellSolidMesh(
  solid: SolidEntity,
  thickness: number,
  openFaceIndices: readonly number[],
  tol = 0.05,
): ShellOutcome {
  if (!Number.isFinite(thickness) || thickness <= 1e-9) {
    return { ok: false, reason: "thickness must be positive" };
  }

  const topo = solidTopology(solid, tol);
  if (topo.faces.length < 4 || topo.points.length < 4) {
    return { ok: false, reason: "solid has too few faces to shell" };
  }

  const removedSet = new Set<number>();
  for (const idx of openFaceIndices) {
    if (Number.isInteger(idx) && idx >= 0 && idx < topo.faces.length) {
      removedSet.add(idx);
    }
  }
  if (removedSet.size >= topo.faces.length) {
    return { ok: false, reason: "cannot remove every face of the solid" };
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const p of topo.points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.z < minZ) minZ = p.z;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    if (p.z > maxZ) maxZ = p.z;
  }
  const dx = maxX - minX;
  const dy = maxY - minY;
  const dz = maxZ - minZ;

  // Check thickness against kept opposing wall spans along principal axes.
  const hasPosX = topo.faces.some((f, i) => !removedSet.has(i) && f.normal.x > 0.9);
  const hasNegX = topo.faces.some((f, i) => !removedSet.has(i) && f.normal.x < -0.9);
  const hasPosY = topo.faces.some((f, i) => !removedSet.has(i) && f.normal.y > 0.9);
  const hasNegY = topo.faces.some((f, i) => !removedSet.has(i) && f.normal.y < -0.9);
  const hasPosZ = topo.faces.some((f, i) => !removedSet.has(i) && f.normal.z > 0.9);
  const hasNegZ = topo.faces.some((f, i) => !removedSet.has(i) && f.normal.z < -0.9);

  if (
    (hasPosX && hasNegX && thickness * 2 >= dx - 1e-6) ||
    (hasPosY && hasNegY && thickness * 2 >= dy - 1e-6) ||
    (hasPosZ && hasNegZ && thickness * 2 >= dz - 1e-6) ||
    (removedSet.size === 0 && thickness * 2 >= Math.min(dx, dy, dz) - 1e-6) ||
    thickness >= Math.max(dx, dy, dz) - 1e-6
  ) {
    return { ok: false, reason: "wall thickness exceeds solid thickness" };
  }

  // Collect deduplicated plane constraints per welded vertex
  const vertexConstraints: PlaneConstraint[][] = topo.points.map(() => []);
  for (let fi = 0; fi < topo.faces.length; fi++) {
    const face = topo.faces[fi]!;
    const removed = removedSet.has(fi);
    const offset = removed ? 0 : -thickness;
    for (const vi of face.points) {
      const list = vertexConstraints[vi]!;
      const dup = list.find(
        (c) => dot3(c.normal, face.normal) > 0.9999 && Math.abs(c.offset - offset) < 1e-6,
      );
      if (!dup) {
        list.push({ normal: face.normal, offset });
      }
    }
  }

  const maxStep = Math.max(thickness * 3, thickness);
  const innerPoints = topo.points.map((p, vi) =>
    add3(p, solveVertexOffset(vertexConstraints[vi]!, maxStep)),
  );

  const nVerts = topo.points.length;
  const combinedPoints = [...topo.points, ...innerPoints];
  const combinedPolys: number[][] = [];

  for (let fi = 0; fi < topo.faces.length; fi++) {
    const face = topo.faces[fi]!;
    if (!removedSet.has(fi)) {
      for (const poly of face.polys) {
        combinedPolys.push([...poly]);
        combinedPolys.push([...poly].reverse().map((idx) => idx + nVerts));
      }
    } else {
      for (const [a, b] of face.boundary) {
        const pa = combinedPoints[a]!;
        const pb = combinedPoints[b]!;
        const paIn = combinedPoints[a + nVerts]!;
        const pbIn = combinedPoints[b + nVerts]!;
        const e1 = sub3(pb, pa);
        const e2 = sub3(paIn, pa);
        const areaVec = cross3(e1, e2);
        if (norm3(areaVec) <= 1e-12 && norm3(cross3(sub3(pbIn, pb), sub3(paIn, pb))) <= 1e-12) {
          continue;
        }
        if (dot3(areaVec, face.normal) >= 0) {
          combinedPolys.push([a, b, b + nVerts, a + nVerts]);
        } else {
          combinedPolys.push([b, a, a + nVerts, b + nVerts]);
        }
      }
    }
  }

  return {
    ok: true,
    solid: meshSolid(solid, combinedPoints, combinedPolys),
    removedFaces: removedSet.size,
  };
}

/**
 * Taper selected faces of `solid` by `angleRad` about `pullDir`, keeping the
 * neutral plane anchored at `neutralOffset` (defaults to minimum projection of
 * drafted vertices along `pullDir`).
 */
export function draftSolidFaces(
  solid: SolidEntity,
  faceIndices: readonly number[],
  angleRad: number,
  pullDir: Point3,
  neutralOffset?: number,
  tol = 0.05,
): DraftOutcome {
  if (!Number.isFinite(angleRad) || Math.abs(angleRad) <= 1e-6) {
    return { ok: false, reason: "draft angle must be non-zero" };
  }
  const maxRad = (85 * Math.PI) / 180;
  if (Math.abs(angleRad) >= maxRad) {
    return { ok: false, reason: "draft angle must be strictly less than 85 degrees" };
  }
  const uPull = unit3(pullDir);
  if (!uPull) {
    return { ok: false, reason: "pull direction must be non-zero" };
  }

  const topo = solidTopology(solid, tol);
  const validFaces: number[] = [];
  for (const idx of faceIndices) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= topo.faces.length) continue;
    const f = topo.faces[idx]!;
    if (Math.abs(dot3(f.normal, uPull)) < 0.99 && !validFaces.includes(idx)) {
      validFaces.push(idx);
    }
  }
  if (validFaces.length === 0) {
    return { ok: false, reason: "no draftable faces for this pull direction" };
  }

  const targetSet = new Set<number>();
  const vertexNormals = new Map<number, Point3[]>();
  for (const fi of validFaces) {
    const face = topo.faces[fi]!;
    const proj = dot3(face.normal, uPull);
    const horiz = unit3(sub3(face.normal, scale3(uPull, proj)));
    if (!horiz) continue;
    for (const vi of face.points) {
      targetSet.add(vi);
      let list = vertexNormals.get(vi);
      if (!list) {
        list = [];
        vertexNormals.set(vi, list);
      }
      if (!list.some((prev) => dot3(prev, horiz) > 0.999)) {
        list.push(horiz);
      }
    }
  }

  if (targetSet.size === 0) {
    return { ok: false, reason: "no draftable faces for this pull direction" };
  }

  let baseOffset = neutralOffset;
  if (baseOffset === undefined || !Number.isFinite(baseOffset)) {
    baseOffset = Infinity;
    for (const vi of targetSet) {
      const h = dot3(topo.points[vi]!, uPull);
      if (h < baseOffset) baseOffset = h;
    }
  }

  const tanAngle = Math.tan(angleRad);
  const displacements = new Map<number, Point3>();
  for (const [vi, normals] of vertexNormals) {
    const p = topo.points[vi]!;
    const height = dot3(p, uPull) - baseOffset;
    if (Math.abs(height) <= 1e-12 || normals.length === 0) {
      displacements.set(vi, { x: 0, y: 0, z: 0 });
      continue;
    }

    let dir: Point3;
    if (normals.length === 1) {
      dir = normals[0]!;
    } else if (normals.length === 2) {
      const h0 = normals[0]!;
      const h1 = normals[1]!;
      const denom = 1 + dot3(h0, h1);
      if (denom > 1e-4) {
        const miter = scale3(add3(h0, h1), 1 / denom);
        const mLen = norm3(miter);
        dir = mLen > 2.5 ? scale3(miter, 2.5 / mLen) : miter;
      } else {
        dir = h0;
      }
    } else {
      let avg = { x: 0, y: 0, z: 0 };
      for (const n of normals) avg = add3(avg, n);
      dir = unit3(avg) ?? normals[0]!;
    }

    displacements.set(vi, scale3(dir, height * tanAngle));
  }

  const drafted = meshEdit(solid, topo, targetSet, (p) => {
    // Match exact vertex index in targetSet via coordinate lookup
    for (const vi of targetSet) {
      const q = topo.points[vi]!;
      if (q.x === p.x && q.y === p.y && q.z === p.z) {
        return add3(p, displacements.get(vi)!);
      }
    }
    return p;
  });

  return {
    ok: true,
    solid: drafted,
    draftedFaces: validFaces.length,
  };
}
