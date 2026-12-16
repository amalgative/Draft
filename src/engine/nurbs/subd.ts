import { nurbsSurface, v3, type NurbsSurface, type Tolerance, type Vec3 } from "@amalgative/geometry-kernel";
import { solidTopology } from "../render3d/subobject";
import {
  DEFAULT_APPEARANCE,
  type Entity,
  type SolidEntity,
  type SurfaceEntity,
} from "../scene/entity";
import type { Point3 } from "../scene/solid";
import type { SurfaceFace } from "../scene/surface";
import { defaultNurbsTol, makeNurbsSurfaceEntity, type NurbsResult } from "./surfaceOps";

export interface SerializedSubdCage {
  readonly kind: "subd";
  readonly vertices: readonly [number, number, number][];
  readonly faces: readonly (readonly number[])[];
  /** Undirected edge creases keyed `${Math.min(a,b)}:${Math.max(a,b)}` -> sharpness in [0, 1]. */
  readonly creases: Readonly<Record<string, number>>;
  /** Catmull-Clark display subdivision level (0..4, default 2). */
  readonly level: number;
}

type Pt = readonly [number, number, number];

function add(a: Pt, b: Pt): [number, number, number] {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub(a: Pt, b: Pt): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale(a: Pt, s: number): [number, number, number] {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function lerp(a: Pt, b: Pt, t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function dist2(a: Pt, b: Pt): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
}

/** Undirected edge key for SubD creases. */
export function subdEdgeKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export function readSubdCage(entity: SurfaceEntity): SerializedSubdCage | null {
  const raw = entity.faces[0]?.surface;
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<SerializedSubdCage>;
  if (r.kind !== "subd" || !Array.isArray(r.vertices) || !Array.isArray(r.faces)) return null;
  const level = typeof r.level === "number" && Number.isFinite(r.level) ? Math.max(0, Math.min(4, Math.round(r.level))) : 2;
  const creases: Record<string, number> = {};
  if (r.creases && typeof r.creases === "object") {
    for (const [k, v] of Object.entries(r.creases)) {
      if (typeof v === "number" && Number.isFinite(v) && v > 0) {
        creases[k] = Math.min(1, v);
      }
    }
  }
  return {
    kind: "subd",
    vertices: r.vertices.map((p) => [p[0], p[1], p[2]] as const),
    faces: r.faces.map((f) => [...f]),
    creases,
    level,
  };
}

export function isSubdSurface(entity: Entity): entity is SurfaceEntity {
  return entity.type === "surface" && readSubdCage(entity) !== null;
}

/** Create an outward-wound quad control cage for an axis-aligned box `[0..L] x [0..W] x [0..H]`. */
export function subdBoxCage(length: number, width: number, height: number, level = 2): SerializedSubdCage {
  const L = Math.max(1e-6, length);
  const W = Math.max(1e-6, width);
  const H = Math.max(1e-6, height);
  const vertices: [number, number, number][] = [
    [0, 0, 0],
    [L, 0, 0],
    [L, W, 0],
    [0, W, 0],
    [0, 0, H],
    [L, 0, H],
    [L, W, H],
    [0, W, H],
  ];
  const faces: number[][] = [
    [0, 3, 2, 1], // bottom (-Z)
    [4, 5, 6, 7], // top (+Z)
    [0, 1, 5, 4], // front (-Y)
    [1, 2, 6, 5], // right (+X)
    [2, 3, 7, 6], // back (+Y)
    [3, 0, 4, 7], // left (-X)
  ];
  return {
    kind: "subd",
    vertices,
    faces,
    creases: {},
    level: Math.max(0, Math.min(4, Math.round(level))),
  };
}

/** Extract a SubD control cage from a solid primitive or mesh. */
export function subdFromSolid(solid: SolidEntity, level = 2, tol = 0.05): SerializedSubdCage | null {
  const topo = solidTopology(solid, tol);
  if (topo.faces.length < 4 || topo.points.length < 4) return null;
  const baseZ = solid.elevation ?? 0;
  const vertices: [number, number, number][] = topo.points.map((p) => [
    p.x - solid.at.x,
    p.y - solid.at.y,
    p.z - baseZ,
  ]);
  const faces: number[][] = [];
  for (const f of topo.faces) {
    for (const poly of f.polys) {
      if (poly.length >= 3) faces.push([...poly]);
    }
  }
  if (faces.length < 4) return null;
  return {
    kind: "subd",
    vertices,
    faces,
    creases: {},
    level: Math.max(0, Math.min(4, Math.round(level))),
  };
}

/**
 * Perform one Catmull-Clark subdivision iteration preserving semi-sharp creases.
 */
export function catmullClarkStep(cage: SerializedSubdCage): SerializedSubdCage {
  const verts = cage.vertices;
  const faces = cage.faces;
  const nVerts = verts.length;

  // 1. Face points
  const facePts: [number, number, number][] = faces.map((f) => {
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (const vi of f) {
      const p = verts[vi]!;
      sx += p[0];
      sy += p[1];
      sz += p[2];
    }
    const n = Math.max(1, f.length);
    return [sx / n, sy / n, sz / n];
  });

  // 2. Build undirected edge records & vertex incidence
  interface EdgeRec {
    readonly a: number;
    readonly b: number;
    readonly faces: number[];
    readonly crease: number;
    edgeVertIdx: number;
  }
  const edgeMap = new Map<string, EdgeRec>();
  const vertFaces: number[][] = Array.from({ length: nVerts }, () => []);
  const vertEdges: EdgeRec[][] = Array.from({ length: nVerts }, () => []);

  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi]!;
    const m = f.length;
    for (let k = 0; k < m; k++) {
      const a = f[k]!;
      const b = f[(k + 1) % m]!;
      vertFaces[a]!.push(fi);
      const key = subdEdgeKey(a, b);
      let rec = edgeMap.get(key);
      if (!rec) {
        rec = {
          a: Math.min(a, b),
          b: Math.max(a, b),
          faces: [fi],
          crease: cage.creases[key] ?? 0,
          edgeVertIdx: -1,
        };
        edgeMap.set(key, rec);
        vertEdges[rec.a]!.push(rec);
        vertEdges[rec.b]!.push(rec);
      } else {
        rec.faces.push(fi);
      }
    }
  }

  // 3. New vertex positions
  const newVerts: [number, number, number][] = [];
  for (let vi = 0; vi < nVerts; vi++) {
    const v = verts[vi]!;
    const incEdges = vertEdges[vi]!;
    const incFaces = vertFaces[vi]!;
    if (incEdges.length === 0 || incFaces.length === 0) {
      newVerts.push([v[0], v[1], v[2]]);
      continue;
    }

    const sharpNeighbors: { other: number; weight: number }[] = [];
    for (const e of incEdges) {
      const isBoundary = e.faces.length !== 2;
      const w = isBoundary ? 1 : e.crease;
      if (w > 1e-6) {
        sharpNeighbors.push({ other: e.a === vi ? e.b : e.a, weight: w });
      }
    }

    // Smooth Catmull-Clark rule
    let smoothV: [number, number, number];
    if (incFaces.length === incEdges.length && incFaces.length >= 3) {
      const n = incFaces.length;
      let q: [number, number, number] = [0, 0, 0];
      for (const fi of incFaces) q = add(q, facePts[fi]!);
      q = scale(q, 1 / n);

      let r: [number, number, number] = [0, 0, 0];
      for (const e of incEdges) {
        r = add(r, scale(add(verts[e.a]!, verts[e.b]!), 0.5));
      }
      r = scale(r, 1 / n);

      smoothV = scale(add(add(q, scale(r, 2)), scale(v, n - 3)), 1 / n);
    } else {
      // Open boundary fallback average
      let sum: [number, number, number] = scale(v, 4);
      let wt = 4;
      for (const e of incEdges) {
        if (e.faces.length !== 2) {
          const other = verts[e.a === vi ? e.b : e.a]!;
          sum = add(sum, other);
          wt += 1;
        }
      }
      smoothV = scale(sum, 1 / wt);
    }

    if (sharpNeighbors.length >= 3) {
      const minW = Math.min(...sharpNeighbors.map((s) => s.weight));
      newVerts.push(minW >= 1 ? [v[0], v[1], v[2]] : lerp(smoothV, v, minW));
    } else if (sharpNeighbors.length === 2) {
      const s0 = sharpNeighbors[0]!;
      const s1 = sharpNeighbors[1]!;
      const avgW = 0.5 * (s0.weight + s1.weight);
      const creaseV = scale(
        add(add(verts[s0.other]!, verts[s1.other]!), scale(v, 6)),
        1 / 8,
      );
      newVerts.push(avgW >= 1 ? creaseV : lerp(smoothV, creaseV, avgW));
    } else {
      newVerts.push(smoothV);
    }
  }

  // 4. Edge points
  const nextCreases: Record<string, number> = {};
  for (const rec of edgeMap.values()) {
    const mid = scale(add(verts[rec.a]!, verts[rec.b]!), 0.5);
    let edgePt: [number, number, number];
    if (rec.faces.length !== 2 || rec.crease >= 1) {
      edgePt = mid;
    } else {
      const fSum = add(facePts[rec.faces[0]!]!, facePts[rec.faces[1]!]!);
      const smoothE = scale(add(add(verts[rec.a]!, verts[rec.b]!), fSum), 0.25);
      edgePt = rec.crease > 0 ? lerp(smoothE, mid, rec.crease) : smoothE;
    }
    rec.edgeVertIdx = newVerts.length;
    newVerts.push(edgePt);

    if (rec.crease > 0) {
      const childWeight = rec.crease >= 1 ? 1 : Math.max(0, rec.crease - 0.5);
      if (childWeight > 1e-6) {
        nextCreases[subdEdgeKey(rec.a, rec.edgeVertIdx)] = childWeight;
        nextCreases[subdEdgeKey(rec.b, rec.edgeVertIdx)] = childWeight;
      }
    }
  }

  // 5. Face center vertices & child quads
  const faceVertStart = newVerts.length;
  for (const fp of facePts) newVerts.push(fp);

  const newFaces: number[][] = [];
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi]!;
    const m = f.length;
    const fIdx = faceVertStart + fi;
    for (let k = 0; k < m; k++) {
      const vCur = f[k]!;
      const vNext = f[(k + 1) % m]!;
      const vPrev = f[(k - 1 + m) % m]!;
      const eNext = edgeMap.get(subdEdgeKey(vCur, vNext))!.edgeVertIdx;
      const ePrev = edgeMap.get(subdEdgeKey(vPrev, vCur))!.edgeVertIdx;
      newFaces.push([vCur, eNext, fIdx, ePrev]);
    }
  }

  return {
    kind: "subd",
    vertices: newVerts,
    faces: newFaces,
    creases: nextCreases,
    level: cage.level,
  };
}

/** Subdivide a SubD cage `steps` times and triangulate into indexed mesh + control-cage rings. */
export function evaluateSubdCage(
  cage: SerializedSubdCage,
  levelOverride?: number,
): { verts: number[]; tris: number[]; rings: Point3[][]; subdivided: SerializedSubdCage } {
  const steps = Math.max(0, Math.min(4, Math.round(levelOverride ?? cage.level)));
  let cur = cage;
  for (let s = 0; s < steps; s++) {
    cur = catmullClarkStep(cur);
  }

  const verts: number[] = [];
  for (const p of cur.vertices) verts.push(p[0], p[1], p[2]);

  const tris: number[] = [];
  for (const f of cur.faces) {
    for (let i = 1; i + 1 < f.length; i++) {
      tris.push(f[0]!, f[i]!, f[i + 1]!);
    }
  }

  // Wireframe rings show the editable coarse control cage outline
  const rings: Point3[][] = cage.faces.map((f) =>
    f.map((vi) => {
      const p = cage.vertices[vi]!;
      return { x: p[0], y: p[1], z: p[2] };
    }),
  );

  return { verts, tris, rings, subdivided: cur };
}

export function makeSubdSurfaceEntity(
  id: string,
  cage: SerializedSubdCage,
  name: string,
  layerId: string,
  placement?: Pick<SurfaceEntity, "at" | "rotation" | "elevation" | "tilt">,
): SurfaceEntity {
  const { verts, tris, rings } = evaluateSubdCage(cage);
  const face: SurfaceFace = {
    faceId: 1,
    surface: cage,
    mesh: { verts, tris },
    rings,
    worstDeviation: 0,
    boundaryLimited: false,
  };
  return {
    id,
    type: "surface",
    layerId,
    ...DEFAULT_APPEARANCE,
    at: placement?.at ? { ...placement.at } : { x: 0, y: 0 },
    rotation: placement?.rotation ?? 0,
    ...(placement?.elevation !== undefined ? { elevation: placement.elevation } : {}),
    ...(placement?.tilt ? { tilt: { ...placement.tilt } } : {}),
    faces: [face],
    file: "SubD",
    name,
  };
}

function rebuildSubdEntity(entity: SurfaceEntity, nextCage: SerializedSubdCage): SurfaceEntity {
  const { verts, tris, rings } = evaluateSubdCage(nextCage);
  return {
    ...entity,
    faces: [
      {
        faceId: 1,
        surface: nextCage,
        mesh: { verts, tris },
        rings,
        worstDeviation: 0,
        boundaryLimited: false,
      },
    ],
  };
}

/** Displace a single vertex of a SubD control cage by `delta`. */
export function subdMoveVertex(
  entity: SurfaceEntity,
  vertexIndex: number,
  delta: Point3,
): NurbsResult<SurfaceEntity> {
  const cage = readSubdCage(entity);
  if (!cage) return { ok: false, reason: "entity is not a SubD surface" };
  if (!Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= cage.vertices.length) {
    return { ok: false, reason: "vertex index out of range" };
  }
  const nextVerts = cage.vertices.map((p, i) =>
    i === vertexIndex
      ? ([p[0] + delta.x, p[1] + delta.y, p[2] + delta.z] as [number, number, number])
      : p,
  );
  return { ok: true, value: rebuildSubdEntity(entity, { ...cage, vertices: nextVerts }) };
}

/** Set crease sharpness in `[0, 1]` on edge `(edgeA, edgeB)` or all edges (`edgeA === -1`). */
export function subdSetCrease(
  entity: SurfaceEntity,
  edgeA: number,
  edgeB: number,
  sharpness: number,
): NurbsResult<SurfaceEntity> {
  const cage = readSubdCage(entity);
  if (!cage) return { ok: false, reason: "entity is not a SubD surface" };
  if (!Number.isFinite(sharpness) || sharpness < 0 || sharpness > 1) {
    return { ok: false, reason: "crease weight must be between 0 and 1" };
  }

  const nextCreases: Record<string, number> = { ...cage.creases };
  if (edgeA === -1) {
    for (const f of cage.faces) {
      for (let k = 0; k < f.length; k++) {
        const key = subdEdgeKey(f[k]!, f[(k + 1) % f.length]!);
        if (sharpness <= 1e-6) delete nextCreases[key];
        else nextCreases[key] = sharpness;
      }
    }
  } else {
    if (
      !Number.isInteger(edgeA) ||
      !Number.isInteger(edgeB) ||
      edgeA < 0 ||
      edgeB < 0 ||
      edgeA >= cage.vertices.length ||
      edgeB >= cage.vertices.length ||
      edgeA === edgeB
    ) {
      return { ok: false, reason: "invalid SubD edge vertices" };
    }
    const key = subdEdgeKey(edgeA, edgeB);
    const exists = cage.faces.some((f) => {
      for (let k = 0; k < f.length; k++) {
        if (subdEdgeKey(f[k]!, f[(k + 1) % f.length]!) === key) return true;
      }
      return false;
    });
    if (!exists) return { ok: false, reason: "edge does not exist on SubD cage" };
    if (sharpness <= 1e-6) delete nextCreases[key];
    else nextCreases[key] = sharpness;
  }

  return { ok: true, value: rebuildSubdEntity(entity, { ...cage, creases: nextCreases }) };
}

/** Permanently refine the SubD control cage by `steps` Catmull-Clark iterations (1 or 2). */
export function subdSubdivideCage(entity: SurfaceEntity, steps = 1): NurbsResult<SurfaceEntity> {
  const cage = readSubdCage(entity);
  if (!cage) return { ok: false, reason: "entity is not a SubD surface" };
  const sCount = Math.max(1, Math.min(2, Math.round(steps)));
  let next = cage;
  for (let s = 0; s < sCount; s++) next = catmullClarkStep(next);
  return { ok: true, value: rebuildSubdEntity(entity, next) };
}

/** Update the Catmull-Clark display smoothness level (0..4). */
export function subdSetLevel(entity: SurfaceEntity, level: number): NurbsResult<SurfaceEntity> {
  const cage = readSubdCage(entity);
  if (!cage) return { ok: false, reason: "entity is not a SubD surface" };
  if (!Number.isInteger(level) || level < 0 || level > 4) {
    return { ok: false, reason: "level 0..4" };
  }
  return { ok: true, value: rebuildSubdEntity(entity, { ...cage, level }) };
}

/**
 * Remove two open or solid faces `faceA` and `faceB` (with equal corner counts)
 * and bridge them with `segments` quad tube rings.
 */
export function subdBridgeFaces(
  entity: SurfaceEntity,
  faceA: number,
  faceB: number,
  segments = 1,
): NurbsResult<SurfaceEntity> {
  const cage = readSubdCage(entity);
  if (!cage) return { ok: false, reason: "entity is not a SubD surface" };
  if (
    !Number.isInteger(faceA) ||
    !Number.isInteger(faceB) ||
    faceA < 0 ||
    faceB < 0 ||
    faceA >= cage.faces.length ||
    faceB >= cage.faces.length ||
    faceA === faceB
  ) {
    return { ok: false, reason: "bridge requires two distinct valid face indices" };
  }
  const loopA = cage.faces[faceA]!;
  const loopB = cage.faces[faceB]!;
  if (loopA.length < 3 || loopA.length !== loopB.length) {
    return { ok: false, reason: "bridged faces must have the same vertex count" };
  }

  const segs = Math.max(1, Math.min(8, Math.round(segments)));
  const n = loopA.length;

  // Align reversed loopB to loopA so outward winding flows continuously through the tunnel/bridge
  const revB = [...loopB].reverse();
  let bestShift = 0;
  let bestScore = Infinity;
  for (let shift = 0; shift < n; shift++) {
    let score = 0;
    for (let k = 0; k < n; k++) {
      score += dist2(cage.vertices[loopA[k]!]!, cage.vertices[revB[(k + shift) % n]!]!);
    }
    if (score < bestScore) {
      bestScore = score;
      bestShift = shift;
    }
  }
  const alignedB = Array.from({ length: n }, (_, k) => revB[(k + bestShift) % n]!);

  const nextVerts = cage.vertices.map((p) => [p[0], p[1], p[2]] as [number, number, number]);
  const rings: number[][] = [[...loopA]];
  for (let s = 1; s < segs; s++) {
    const f = s / segs;
    const ring: number[] = [];
    for (let k = 0; k < n; k++) {
      const pa = cage.vertices[loopA[k]!]!;
      const pb = cage.vertices[alignedB[k]!]!;
      ring.push(nextVerts.length);
      nextVerts.push(lerp(pa, pb, f));
    }
    rings.push(ring);
  }
  rings.push(alignedB);

  const nextFaces = cage.faces
    .filter((_, idx) => idx !== faceA && idx !== faceB)
    .map((f) => [...f]);
  for (let s = 0; s < segs; s++) {
    const r0 = rings[s]!;
    const r1 = rings[s + 1]!;
    for (let k = 0; k < n; k++) {
      const kn = (k + 1) % n;
      nextFaces.push([r0[k]!, r1[k]!, r1[kn]!, r0[kn]!]);
    }
  }

  return {
    ok: true,
    value: rebuildSubdEntity(entity, {
      ...cage,
      vertices: nextVerts,
      faces: nextFaces,
    }),
  };
}

function toVec3(p: Pt): Vec3 {
  return v3(p[0], p[1], p[2]);
}

function quadPatchFromPoints(
  p00: Pt,
  p10: Pt,
  p20: Pt,
  p01: Pt,
  p11: Pt,
  p21: Pt,
  p02: Pt,
  p12: Pt,
  p22: Pt,
  tol: Tolerance,
): NurbsResult<NurbsSurface> {
  // Convert 3x3 interpolated grid into biquadratic Bezier controls so Q(0..1, 0..1)
  // passes through all 9 smoothed surface samples (edges + center) accurately.
  const midCtrl = (a: Pt, m: Pt, b: Pt): Pt => sub(scale(m, 2), scale(add(a, b), 0.5));
  const uRow0 = [p00, midCtrl(p00, p10, p20), p20] as const;
  const uRow1 = [p01, midCtrl(p01, p11, p21), p21] as const;
  const uRow2 = [p02, midCtrl(p02, p12, p22), p22] as const;

  const controls: Vec3[][] = [];
  for (let i = 0; i < 3; i++) {
    const c0 = uRow0[i]!;
    const c1 = uRow1[i]!;
    const c2 = uRow2[i]!;
    controls.push([
      toVec3(c0),
      toVec3(midCtrl(c0, c1, c2)),
      toVec3(c2),
    ]);
  }

  const built = nurbsSurface(
    {
      degreeU: 2,
      degreeV: 2,
      knotsU: [0, 0, 0, 1, 1, 1],
      knotsV: [0, 0, 0, 1, 1, 1],
      controls,
    },
    tol,
  );
  return built.ok ? { ok: true, value: built.value } : { ok: false, reason: built.refusal.key };
}

/**
 * Convert a SubD `SurfaceEntity` into a smooth multi-patch NURBS `SurfaceEntity`,
 * preserving placement and appearance while upgrading every quad patch to degree 2x2 NURBS.
 */
export function subdToNurbs(
  entity: SurfaceEntity,
  id: string,
  layerId: string,
  tol?: Tolerance,
): NurbsResult<SurfaceEntity> {
  const cage = readSubdCage(entity);
  if (!cage) return { ok: false, reason: "entity is not a SubD surface" };
  const t = defaultNurbsTol(tol);

  // Run at least 1 step so all faces are quads, plus 1 refinement step whose 2x2
  // sub-quads supply the 3x3 smoothed samples for each parent quad's biquadratic patch.
  const allQuads = cage.faces.every((f) => f.length === 4);
  const quadCage = allQuads ? cage : catmullClarkStep(cage);
  const fine = catmullClarkStep(quadCage);

  const patches: NurbsSurface[] = [];
  const nParentQuads = quadCage.faces.length;
  // Wait: in catmullClarkStep on a pure-quad cage, each parent quad produces 4 sub-quads in order!
  for (let fi = 0; fi < nParentQuads; fi++) {
    const q0 = fine.faces[fi * 4 + 0]!; // corners [v0, e01, fc, e30]
    const q1 = fine.faces[fi * 4 + 1]!; // corners [v1, e12, fc, e01]
    const q2 = fine.faces[fi * 4 + 2]!; // corners [v2, e23, fc, e12]
    const q3 = fine.faces[fi * 4 + 3]!; // corners [v3, e30, fc, e23]

    const v0 = fine.vertices[q0[0]!]!;
    const e01 = fine.vertices[q0[1]!]!;
    const v1 = fine.vertices[q1[0]!]!;
    const e30 = fine.vertices[q0[3]!]!;
    const fc = fine.vertices[q0[2]!]!;
    const e12 = fine.vertices[q1[1]!]!;
    const v3 = fine.vertices[q3[0]!]!;
    const e23 = fine.vertices[q2[1]!]!;
    const v2 = fine.vertices[q2[0]!]!;

    const patchRes = quadPatchFromPoints(v0, e01, v1, e30, fc, e12, v3, e23, v2, t);
    if (!patchRes.ok) return patchRes;
    patches.push(patchRes.value);
  }

  const res = makeNurbsSurfaceEntity(id, patches, `${entity.name} NURBS`, layerId, t);
  if (!res.ok) return res;
  return {
    ok: true,
    value: {
      ...res.value,
      at: { ...entity.at },
      rotation: entity.rotation,
      ...(entity.elevation !== undefined ? { elevation: entity.elevation } : {}),
      ...(entity.tilt ? { tilt: { ...entity.tilt } } : {}),
      color: entity.color,
      lineweight: entity.lineweight,
      linetype: entity.linetype,
      ...(entity.material !== undefined ? { material: entity.material } : {}),
    },
  };
}
