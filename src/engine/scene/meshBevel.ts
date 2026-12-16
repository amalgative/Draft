import { solidTopology, type SolidTopology, type TopoEdge, type TopoFace } from "../render3d/subobject";
import { chamferPlan } from "./chamfer";
import { solidFacesOf, type SolidEntity } from "./entity";
import type { MeshCache, Point3 } from "./solid";
import type { Point } from "../geometry/vec";

export interface MeshBevelOptions {
  readonly mode: "fillet" | "chamfer";
  /** Fillet radius (when mode is "fillet") or chamfer setback (when mode is "chamfer"). */
  readonly distance: number;
  /** Number of arc segments per filleted edge (1 for chamfer, default 6 for fillet). */
  readonly segments?: number;
  /** Optional indices into `solidTopology(source, tolerance).edges`. Omit to bevel all sharp edges. */
  readonly edgeIndices?: readonly number[];
  /** Minimum dihedral angle in degrees to treat an edge as sharp (default 12). */
  readonly minDihedralDeg?: number;
  /** Tolerance for `solidTopology` (default derived from solid extent). */
  readonly tolerance?: number;
}

export type MeshBevelFailureReason =
  | "empty"
  | "noSharpEdges"
  | "distanceNotPositive"
  | "tooLarge"
  | "nonManifold";

export type MeshBevelOutcome =
  | {
      readonly ok: true;
      readonly mesh: MeshCache;
      readonly plan: Point[][];
      readonly volume: number;
      readonly area: number;
      readonly beveledEdges: number;
    }
  | { readonly ok: false; readonly reason: MeshBevelFailureReason };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const sub3 = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const add3 = (a: Point3, b: Point3): Point3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const scale3 = (a: Point3, s: number): Point3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const dot3 = (a: Point3, b: Point3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross3 = (a: Point3, b: Point3): Point3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const len3 = (a: Point3): number => Math.hypot(a.x, a.y, a.z);
const unit3 = (a: Point3): Point3 | null => {
  const l = len3(a);
  return l > 1e-12 ? { x: a.x / l, y: a.y / l, z: a.z / l } : null;
};

const edgeKey = (a: number, b: number): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
const dirKey = (a: number, b: number): string => `${a}>${b}`;
const cornerKey = (faceIdx: number, vertIdx: number): string => `${faceIdx}:${vertIdx}`;

function defaultTopologyTolerance(source: SolidEntity): number {
  const faces = solidTopology(source, 0.05);
  if (faces.points.length === 0) return 0.05;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const p of faces.points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.z < minZ) minZ = p.z;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    if (p.z > maxZ) maxZ = p.z;
  }
  const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
  return Math.max(span * 1e-4, 1e-5);
}

/** Check mesh watertightness (every undirected edge has equal forward/reverse half-edge count) and signed volume/area. */
export function checkMeshWatertight(mesh: MeshCache): {
  watertight: boolean;
  openEdges: number;
  volume: number;
  area: number;
} {
  const { verts, tris } = mesh;
  if (tris.length < 12 || verts.length < 12) {
    return { watertight: false, openEdges: 0, volume: 0, area: 0 };
  }

  // Weld coincident spatial vertices so seam checks work regardless of vertex index layout.
  const spatialMap = new Map<string, number>();
  const spatialIdOf = new Int32Array(verts.length / 3);
  let nextId = 0;
  for (let i = 0; i < verts.length; i += 3) {
    const qx = Math.round(verts[i]! * 1e7);
    const qy = Math.round(verts[i + 1]! * 1e7);
    const qz = Math.round(verts[i + 2]! * 1e7);
    const key = `${qx},${qy},${qz}`;
    let id = spatialMap.get(key);
    if (id === undefined) {
      id = nextId++;
      spatialMap.set(key, id);
    }
    spatialIdOf[i / 3] = id;
  }

  const directedCount = new Map<string, number>();
  const undirectedSet = new Set<string>();
  let signedVol6 = 0;
  let totalArea = 0;

  for (let t = 0; t + 2 < tris.length; t += 3) {
    const i0 = tris[t]!;
    const i1 = tris[t + 1]!;
    const i2 = tris[t + 2]!;
    const p0: Point3 = { x: verts[i0 * 3]!, y: verts[i0 * 3 + 1]!, z: verts[i0 * 3 + 2]! };
    const p1: Point3 = { x: verts[i1 * 3]!, y: verts[i1 * 3 + 1]!, z: verts[i1 * 3 + 2]! };
    const p2: Point3 = { x: verts[i2 * 3]!, y: verts[i2 * 3 + 1]!, z: verts[i2 * 3 + 2]! };
    const e1 = sub3(p1, p0);
    const e2 = sub3(p2, p0);
    const cr = cross3(e1, e2);
    totalArea += 0.5 * len3(cr);
    signedVol6 += dot3(p0, cross3(p1, p2));

    const s0 = spatialIdOf[i0]!;
    const s1 = spatialIdOf[i1]!;
    const s2 = spatialIdOf[i2]!;
    for (const [a, b] of [[s0, s1], [s1, s2], [s2, s0]] as const) {
      if (a === b) continue;
      directedCount.set(`${a}>${b}`, (directedCount.get(`${a}>${b}`) ?? 0) + 1);
      undirectedSet.add(a < b ? `${a}|${b}` : `${b}|${a}`);
    }
  }

  let openEdges = 0;
  for (const uk of undirectedSet) {
    const [as, bs] = uk.split("|");
    const fwd = directedCount.get(`${as}>${bs}`) ?? 0;
    const rev = directedCount.get(`${bs}>${as}`) ?? 0;
    if (fwd !== rev || fwd === 0) openEdges++;
  }

  return {
    watertight: openEdges === 0,
    openEdges,
    volume: signedVol6 / 6,
    area: totalArea,
  };
}

interface HalfEdgeAdjacency {
  readonly halfEdgeFace: Map<string, number>;
  readonly edgeFaces: Map<string, [number, number]>;
  readonly sharpEdgeKeys: Set<string>;
}

function buildAdjacency(topo: SolidTopology, minDihedralDeg: number): HalfEdgeAdjacency | null {
  const halfEdgeFace = new Map<string, number>();
  const edgeOwners = new Map<string, { face: number; a: number; b: number }[]>();

  for (let fi = 0; fi < topo.faces.length; fi++) {
    const face = topo.faces[fi]!;
    for (const [a, b] of face.boundary) {
      if (a === b) continue;
      const dk = dirKey(a, b);
      if (halfEdgeFace.has(dk)) return null;
      halfEdgeFace.set(dk, fi);
      const ek = edgeKey(a, b);
      const list = edgeOwners.get(ek);
      if (list) list.push({ face: fi, a, b });
      else edgeOwners.set(ek, [{ face: fi, a, b }]);
    }
  }

  const edgeFaces = new Map<string, [number, number]>();
  const sharpEdgeKeys = new Set<string>();
  const cosThresh = Math.cos((minDihedralDeg * Math.PI) / 180);

  for (const [ek, owners] of edgeOwners) {
    if (owners.length !== 2) return null;
    const o0 = owners[0]!;
    const o1 = owners[1]!;
    // Must be oppositely oriented on a manifold mesh.
    if (o0.a === o1.a && o0.b === o1.b) return null;
    edgeFaces.set(ek, [o0.face, o1.face]);
    const n0 = topo.faces[o0.face]!.normal;
    const n1 = topo.faces[o1.face]!.normal;
    if (dot3(n0, n1) < cosThresh) {
      sharpEdgeKeys.add(ek);
    }
  }

  return { halfEdgeFace, edgeFaces, sharpEdgeKeys };
}

function newellNormal3(pts: readonly Point3[]): { normal: Point3; mag: number } {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    nx += (a.y - b.y) * (a.z + b.z);
    ny += (a.z - b.z) * (a.x + b.x);
    nz += (a.x - b.x) * (a.y + b.y);
  }
  const mag = Math.hypot(nx, ny, nz);
  if (mag <= 1e-12) return { normal: { x: 0, y: 0, z: 1 }, mag: 0 };
  return { normal: { x: nx / mag, y: ny / mag, z: nz / mag }, mag };
}

/**
 * Fallback clean manifold topology builder for solids whose tessellation has
 * tiny float seams (e.g. loft/sweep rings) or T-junctions between resampled
 * side walls and un-resampled caps.
 */
function buildCleanTopology(source: SolidEntity, tol: number): SolidTopology {
  const raw = solidFacesOf(source, tol);
  if (raw.length === 0) return { points: [], faces: [], edges: [], vertices: [] };

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const loop of raw) {
    for (const p of loop) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.z < minZ) minZ = p.z;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      if (p.z > maxZ) maxZ = p.z;
    }
  }
  if (!Number.isFinite(minX)) return { points: [], faces: [], edges: [], vertices: [] };
  const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
  const weldEps = Math.max(span * 1e-7, 1e-7);
  const cellSize = weldEps * 4;
  const grid = new Map<string, number[]>();
  const points: Point3[] = [];

  const cellCoord = (v: number) => Math.floor(v / cellSize);
  const cellKey = (ix: number, iy: number, iz: number) => `${ix},${iy},${iz}`;

  const idOf = (p: Point3): number => {
    const cx = cellCoord(p.x);
    const cy = cellCoord(p.y);
    const cz = cellCoord(p.z);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = grid.get(cellKey(cx + dx, cy + dy, cz + dz));
          if (!bucket) continue;
          for (const idx of bucket) {
            const q = points[idx]!;
            if (Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) <= weldEps) {
              return idx;
            }
          }
        }
      }
    }
    const id = points.length;
    points.push({ x: p.x, y: p.y, z: p.z });
    const k = cellKey(cx, cy, cz);
    const bucket = grid.get(k);
    if (bucket) bucket.push(id);
    else grid.set(k, [id]);
    return id;
  };

  const polys: number[][] = [];
  for (const loop of raw) {
    const ids: number[] = [];
    for (const p of loop) {
      const id = idOf(p);
      if (ids.length === 0 || ids[ids.length - 1] !== id) ids.push(id);
    }
    if (ids.length > 1 && ids[ids.length - 1] === ids[0]) ids.pop();
    if (ids.length < 3) continue;
    const { mag } = newellNormal3(ids.map((id) => points[id]!));
    if (mag <= 1e-12) continue;
    polys.push(ids);
  }
  if (polys.length === 0) return { points, faces: [], edges: [], vertices: [] };

  // Split collinear T-junctions across all welded vertices.
  const tJuncTol = weldEps * 20;
  const splitPolys: number[][] = [];
  for (const poly of polys) {
    const expanded: number[] = [];
    const m = poly.length;
    for (let i = 0; i < m; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % m]!;
      expanded.push(a);
      const pa = points[a]!;
      const pb = points[b]!;
      const ab = sub3(pb, pa);
      const abSq = dot3(ab, ab);
      if (abSq > 1e-18) {
        const hits: { v: number; t: number }[] = [];
        for (let v = 0; v < points.length; v++) {
          if (v === a || v === b) continue;
          const pv = points[v]!;
          const t = dot3(sub3(pv, pa), ab) / abSq;
          if (t <= 1e-5 || t >= 1 - 1e-5) continue;
          const proj = add3(pa, scale3(ab, t));
          if (len3(sub3(pv, proj)) <= tJuncTol) {
            hits.push({ v, t });
          }
        }
        if (hits.length > 0) {
          hits.sort((h1, h2) => h1.t - h2.t);
          for (const h of hits) {
            if (expanded[expanded.length - 1] !== h.v) expanded.push(h.v);
          }
        }
      }
    }
    if (expanded.length > 1 && expanded[expanded.length - 1] === expanded[0]) expanded.pop();
    if (expanded.length >= 3) splitPolys.push(expanded);
  }

  // Triangulate non-planar polygons.
  const planarTol = Math.max(span * 1e-5, 1e-5);
  const finalPolys: number[][] = [];
  for (const poly of splitPolys) {
    if (poly.length === 3) {
      finalPolys.push(poly);
      continue;
    }
    const pts3 = poly.map((id) => points[id]!);
    const { normal, mag } = newellNormal3(pts3);
    if (mag <= 1e-12) continue;
    let cx = 0, cy = 0, cz = 0;
    for (const p of pts3) {
      cx += p.x;
      cy += p.y;
      cz += p.z;
    }
    const centroid = { x: cx / pts3.length, y: cy / pts3.length, z: cz / pts3.length };
    let maxDev = 0;
    for (const p of pts3) {
      const dev = Math.abs(dot3(sub3(p, centroid), normal));
      if (dev > maxDev) maxDev = dev;
    }
    if (maxDev <= planarTol) {
      finalPolys.push(poly);
    } else if (poly.length === 4) {
      const d02 = len3(sub3(points[poly[2]!]!, points[poly[0]!]!));
      const d13 = len3(sub3(points[poly[3]!]!, points[poly[1]!]!));
      if (d02 <= d13) {
        finalPolys.push([poly[0]!, poly[1]!, poly[2]!], [poly[0]!, poly[2]!, poly[3]!]);
      } else {
        finalPolys.push([poly[1]!, poly[2]!, poly[3]!], [poly[1]!, poly[3]!, poly[0]!]);
      }
    } else {
      for (let i = 1; i + 1 < poly.length; i++) {
        finalPolys.push([poly[0]!, poly[i]!, poly[i + 1]!]);
      }
    }
  }

  // Merge coplanar adjacent polygons into TopoFaces.
  const polyNormals = finalPolys.map((poly) => newellNormal3(poly.map((id) => points[id]!)).normal);
  const edgeToPolys = new Map<string, number[]>();
  for (let pi = 0; pi < finalPolys.length; pi++) {
    const poly = finalPolys[pi]!;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const ek = edgeKey(a, b);
      const list = edgeToPolys.get(ek);
      if (list) list.push(pi);
      else edgeToPolys.set(ek, [pi]);
    }
  }

  const coplanarDot = 1 - 1e-7;
  const planeEps = weldEps * 50;
  const visited = new Uint8Array(finalPolys.length);
  const faces: TopoFace[] = [];

  for (let seed = 0; seed < finalPolys.length; seed++) {
    if (visited[seed]) continue;
    visited[seed] = 1;
    const seedNormal = polyNormals[seed]!;
    const seedOrigin = points[finalPolys[seed]![0]!]!;
    const comp = [seed];
    const queue = [seed];

    while (queue.length > 0) {
      const cur = queue.shift()!;
      const poly = finalPolys[cur]!;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i]!;
        const b = poly[(i + 1) % poly.length]!;
        const nbrs = edgeToPolys.get(edgeKey(a, b)) ?? [];
        for (const nb of nbrs) {
          if (visited[nb]) continue;
          if (dot3(seedNormal, polyNormals[nb]!) < coplanarDot) continue;
          // Ensure shared edge is oppositely oriented in neighbor.
          const nbPoly = finalPolys[nb]!;
          let opp = false;
          for (let j = 0; j < nbPoly.length; j++) {
            if (nbPoly[j] === b && nbPoly[(j + 1) % nbPoly.length] === a) {
              opp = true;
              break;
            }
          }
          if (!opp) continue;
          // Ensure neighbor vertices lie on seed plane.
          let onPlane = true;
          for (const vid of nbPoly) {
            if (Math.abs(dot3(sub3(points[vid]!, seedOrigin), seedNormal)) > planeEps) {
              onPlane = false;
              break;
            }
          }
          if (!onPlane) continue;
          visited[nb] = 1;
          comp.push(nb);
          queue.push(nb);
        }
      }
    }

    const halfCount = new Map<string, { a: number; b: number; count: number }>();
    const facePolys: number[][] = [];
    const faceVertSet = new Set<number>();
    for (const pi of comp) {
      const poly = finalPolys[pi]!;
      facePolys.push(poly);
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i]!;
        const b = poly[(i + 1) % poly.length]!;
        faceVertSet.add(a);
        const dk = dirKey(a, b);
        const entry = halfCount.get(dk);
        if (entry) entry.count++;
        else halfCount.set(dk, { a, b, count: 1 });
      }
    }

    const boundary: [number, number][] = [];
    for (const entry of halfCount.values()) {
      const rev = halfCount.get(dirKey(entry.b, entry.a));
      const net = entry.count - (rev?.count ?? 0);
      for (let c = 0; c < net; c++) boundary.push([entry.a, entry.b]);
    }
    if (boundary.length < 3) continue;

    const facePts = [...faceVertSet];
    let cx = 0, cy = 0, cz = 0;
    for (const vid of facePts) {
      const p = points[vid]!;
      cx += p.x;
      cy += p.y;
      cz += p.z;
    }
    const centroid = {
      x: cx / facePts.length,
      y: cy / facePts.length,
      z: cz / facePts.length,
    };

    // Average polygon area normals for face normal.
    let nx = 0, ny = 0, nz = 0;
    for (const poly of facePolys) {
      const { normal, mag } = newellNormal3(poly.map((id) => points[id]!));
      nx += normal.x * mag;
      ny += normal.y * mag;
      nz += normal.z * mag;
    }
    const normal = unit3({ x: nx, y: ny, z: nz }) ?? seedNormal;

    faces.push({
      polys: facePolys,
      boundary,
      points: facePts,
      normal,
      centroid,
    });
  }

  const edgeSet = new Set<string>();
  const edges: TopoEdge[] = [];
  const vertSeen = new Set<number>();
  const vertices: number[] = [];
  for (const f of faces) {
    for (const [a, b] of f.boundary) {
      const ek = edgeKey(a, b);
      if (edgeSet.has(ek)) continue;
      edgeSet.add(ek);
      edges.push({ a, b });
      if (!vertSeen.has(a)) {
        vertSeen.add(a);
        vertices.push(a);
      }
      if (!vertSeen.has(b)) {
        vertSeen.add(b);
        vertices.push(b);
      }
    }
  }

  return { points, faces, edges, vertices };
}

function resolveManifoldTopology(
  source: SolidEntity,
  tol: number,
  minDihedralDeg: number,
): { topo: SolidTopology; adj: HalfEdgeAdjacency; rawTopo: SolidTopology; usedClean: boolean } | null {
  const rawTopo = solidTopology(source, tol);
  const rawAdj = buildAdjacency(rawTopo, minDihedralDeg);
  if (rawAdj) {
    return { topo: rawTopo, adj: rawAdj, rawTopo, usedClean: false };
  }
  const cleanTopo = buildCleanTopology(source, tol);
  if (cleanTopo.faces.length < 4 || cleanTopo.points.length < 4) return null;
  const cleanAdj = buildAdjacency(cleanTopo, minDihedralDeg);
  if (!cleanAdj) return null;
  return { topo: cleanTopo, adj: cleanAdj, rawTopo, usedClean: true };
}

/** Detect sharp edges on `source` whose dihedral angle exceeds `minDihedralDeg` (default 12 deg). */
export function detectSharpEdges(
  source: SolidEntity,
  tolerance?: number,
  minDihedralDeg = 12,
): { topo: SolidTopology; sharpEdgeIndices: number[] } {
  const tol = tolerance ?? defaultTopologyTolerance(source);
  const resolved = resolveManifoldTopology(source, tol, minDihedralDeg);
  if (!resolved) {
    return { topo: solidTopology(source, tol), sharpEdgeIndices: [] };
  }
  const { topo, adj } = resolved;
  const sharpEdgeIndices: number[] = [];
  for (let i = 0; i < topo.edges.length; i++) {
    const e = topo.edges[i]!;
    if (adj.sharpEdgeKeys.has(edgeKey(e.a, e.b))) sharpEdgeIndices.push(i);
  }
  return { topo, sharpEdgeIndices };
}

function traceFaceLoops(face: TopoFace): number[][] {
  const adj = new Map<number, number[]>();
  for (const [a, b] of face.boundary) {
    if (a === b) continue;
    const list = adj.get(a);
    if (list) list.push(b);
    else adj.set(a, [b]);
  }
  const loops: number[][] = [];
  const used = new Set<string>();
  for (const [startA, startB] of face.boundary) {
    if (startA === startB || used.has(dirKey(startA, startB))) continue;
    const loop: number[] = [startA];
    used.add(dirKey(startA, startB));
    let curr = startB;
    while (curr !== startA) {
      loop.push(curr);
      const nexts = adj.get(curr) ?? [];
      let picked: number | undefined;
      for (const n of nexts) {
        if (!used.has(dirKey(curr, n))) {
          picked = n;
          used.add(dirKey(curr, n));
          break;
        }
      }
      if (picked === undefined) break;
      curr = picked;
      if (loop.length > face.boundary.length + 2) break;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

function planeBasis(normal: Point3): { u: Point3; v: Point3 } {
  const ref = Math.abs(normal.x) < 0.8 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  const u = unit3(cross3(normal, ref)) ?? { x: 1, y: 0, z: 0 };
  const v = unit3(cross3(normal, u)) ?? { x: 0, y: 1, z: 0 };
  return { u, v };
}

function signedArea2D(pts: readonly Point[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return 0.5 * a;
}

function pointInTri2D(p: Point, a: Point, b: Point, c: Point): boolean {
  const c1 = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  const c2 = (c.x - b.x) * (p.y - b.y) - (c.y - b.y) * (p.x - b.x);
  const c3 = (a.x - c.x) * (p.y - c.y) - (a.y - c.y) * (p.x - c.x);
  return c1 >= -1e-10 && c2 >= -1e-10 && c3 >= -1e-10;
}

/** Ear-clipping triangulation for a simple 2D polygon (assumed CCW when outward). */
function triangulateSimpleLoop(vertIndices: readonly number[], coords2D: readonly Point[]): [number, number, number][] {
  const n = vertIndices.length;
  if (n < 3) return [];
  if (n === 3) return [[vertIndices[0]!, vertIndices[1]!, vertIndices[2]!]];

  const idxList = vertIndices.map((_, i) => i);
  const out: [number, number, number][] = [];
  let guard = 0;
  const maxSteps = n * n + 8;

  while (idxList.length > 3 && guard++ < maxSteps) {
    let clipped = false;
    const m = idxList.length;
    for (let i = 0; i < m; i++) {
      const i0 = idxList[(i + m - 1) % m]!;
      const i1 = idxList[i]!;
      const i2 = idxList[(i + 1) % m]!;
      const a = coords2D[i0]!;
      const b = coords2D[i1]!;
      const c = coords2D[i2]!;
      const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      if (cross <= 1e-11) continue;
      let contains = false;
      for (let j = 0; j < m; j++) {
        const ij = idxList[j]!;
        if (ij === i0 || ij === i1 || ij === i2) continue;
        if (pointInTri2D(coords2D[ij]!, a, b, c)) {
          contains = true;
          break;
        }
      }
      if (!contains) {
        out.push([vertIndices[i0]!, vertIndices[i1]!, vertIndices[i2]!]);
        idxList.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }

  if (idxList.length === 3) {
    out.push([vertIndices[idxList[0]!]!, vertIndices[idxList[1]!]!, vertIndices[idxList[2]!]!]);
  } else if (idxList.length > 3) {
    const anchor = vertIndices[idxList[0]!]!;
    for (let i = 1; i + 1 < idxList.length; i++) {
      out.push([anchor, vertIndices[idxList[i]!]!, vertIndices[idxList[i + 1]!]!]);
    }
  }
  return out;
}

/** Merge a clockwise hole loop into a CCW outer loop at a mutual visible bridge, then ear-clip. */
function bridgeHolesAndTriangulate(
  outerIndices: readonly number[],
  outerPts: readonly Point[],
  holes: readonly { indices: readonly number[]; pts: readonly Point[] }[],
): [number, number, number][] {
  if (holes.length === 0) return triangulateSimpleLoop(outerIndices, outerPts);
  let mergedIdx = [...outerIndices];
  let mergedPts = [...outerPts];

  // Process holes from rightmost vertex descending so bridges stay clear.
  const sorted = [...holes].sort((a, b) => {
    const maxA = Math.max(...a.pts.map((p) => p.x));
    const maxB = Math.max(...b.pts.map((p) => p.x));
    return maxB - maxA;
  });

  for (const h of sorted) {
    if (h.indices.length < 3) continue;
    let hi = 0;
    for (let k = 1; k < h.pts.length; k++) {
      if (h.pts[k]!.x > h.pts[hi]!.x) hi = k;
    }
    const hp = h.pts[hi]!;
    let oi = 0;
    let bestDist = Infinity;
    for (let k = 0; k < mergedPts.length; k++) {
      const mp = mergedPts[k]!;
      if (mp.x < hp.x - 1e-9) continue;
      const d = Math.hypot(mp.x - hp.x, mp.y - hp.y);
      if (d < bestDist) {
        bestDist = d;
        oi = k;
      }
    }
    const nextIdx: number[] = [];
    const nextPts: Point[] = [];
    for (let k = 0; k <= oi; k++) {
      nextIdx.push(mergedIdx[k]!);
      nextPts.push(mergedPts[k]!);
    }
    for (let s = 0; s <= h.indices.length; s++) {
      const idx = (hi + s) % h.indices.length;
      nextIdx.push(h.indices[idx]!);
      nextPts.push(h.pts[idx]!);
    }
    for (let k = oi; k < mergedIdx.length; k++) {
      nextIdx.push(mergedIdx[k]!);
      nextPts.push(mergedPts[k]!);
    }
    mergedIdx = nextIdx;
    mergedPts = nextPts;
  }

  return triangulateSimpleLoop(mergedIdx, mergedPts);
}

/**
 * Watertight polyhedral edge fillet/chamfer over ANY closed manifold `SolidEntity`
 * with sharp edges (`sweep`, `loft`, tapered/sheared `extrusion`, `boolean`,
 * chained `fillet`/`chamfer`, `imported`, and primitives).
 */
export function bevelSolidMesh(source: SolidEntity, opts: MeshBevelOptions): MeshBevelOutcome {
  if (!(opts.distance > 0) || !Number.isFinite(opts.distance)) {
    return { ok: false, reason: "distanceNotPositive" };
  }
  const tol = opts.tolerance ?? defaultTopologyTolerance(source);
  const minDihedralDeg = opts.minDihedralDeg ?? 12;
  const segments = opts.mode === "chamfer" ? 1 : clamp(Math.round(opts.segments ?? 6), 1, 16);

  const resolved = resolveManifoldTopology(source, tol, minDihedralDeg);
  if (!resolved) {
    const rawTopo = solidTopology(source, tol);
    if (rawTopo.faces.length < 4 || rawTopo.points.length < 4) {
      return { ok: false, reason: "empty" };
    }
    return { ok: false, reason: "nonManifold" };
  }
  const { topo, adj, rawTopo, usedClean } = resolved;
  if (topo.faces.length < 4 || topo.points.length < 4) {
    return { ok: false, reason: "empty" };
  }

  let beveledKeys: Set<string>;
  if (opts.edgeIndices !== undefined) {
    beveledKeys = new Set<string>();
    const mapTol = Math.max(tol * 10, 1e-4);
    for (const idx of opts.edgeIndices) {
      if (!usedClean) {
        const te = topo.edges[idx];
        if (!te) continue;
        const ek = edgeKey(te.a, te.b);
        if (adj.sharpEdgeKeys.has(ek)) beveledKeys.add(ek);
      } else {
        const re = rawTopo.edges[idx] ?? topo.edges[idx];
        if (!re) continue;
        const ra = (rawTopo.edges[idx] ? rawTopo.points[re.a] : topo.points[re.a])!;
        const rb = (rawTopo.edges[idx] ? rawTopo.points[re.b] : topo.points[re.b])!;
        let bestEk: string | null = null;
        let bestErr = mapTol * 2;
        for (const ce of topo.edges) {
          const ca = topo.points[ce.a]!;
          const cb = topo.points[ce.b]!;
          const err1 = len3(sub3(ra, ca)) + len3(sub3(rb, cb));
          const err2 = len3(sub3(ra, cb)) + len3(sub3(rb, ca));
          const err = Math.min(err1, err2);
          if (err <= bestErr) {
            bestErr = err;
            bestEk = edgeKey(ce.a, ce.b);
          }
        }
        if (bestEk && adj.sharpEdgeKeys.has(bestEk)) beveledKeys.add(bestEk);
      }
    }
  } else {
    beveledKeys = new Set(adj.sharpEdgeKeys);
  }

  if (beveledKeys.size === 0) {
    return { ok: false, reason: "noSharpEdges" };
  }

  // Compute setback distances along each beveled face/edge and verify edge lengths.
  const edgeSetbackByFace = new Map<string, number>(); // key = `${faceIdx}:${ek}`
  const edgeCosHalf = new Map<string, number>();

  for (const ek of beveledKeys) {
    const pair = adj.edgeFaces.get(ek);
    if (!pair) continue;
    const [as, bs] = ek.split("|");
    const va = Number(as);
    const vb = Number(bs);
    const len = len3(sub3(topo.points[vb]!, topo.points[va]!));
    if (len <= 1e-9 || opts.distance > 0.48 * len) {
      return { ok: false, reason: "tooLarge" };
    }
    const [fA, fB] = pair;
    const nA = topo.faces[fA]!.normal;
    const nB = topo.faces[fB]!.normal;
    const dotN = clamp(dot3(nA, nB), -0.99999, 0.99999);
    // Exterior turn angle theta between normals = acos(dotN); interior dihedral phi = pi - theta.
    const halfTheta = 0.5 * Math.acos(dotN);
    const halfPhi = 0.5 * (Math.PI - Math.acos(dotN));
    const tanHalfPhi = Math.max(0.05, Math.tan(halfPhi));
    const setback = opts.mode === "chamfer" ? opts.distance : opts.distance / tanHalfPhi;
    if (!Number.isFinite(setback) || setback <= 0 || setback > 0.48 * len) {
      return { ok: false, reason: "tooLarge" };
    }
    edgeSetbackByFace.set(`${fA}:${ek}`, setback);
    edgeSetbackByFace.set(`${fB}:${ek}`, setback);
    edgeCosHalf.set(ek, clamp(Math.cos(halfTheta), 0.1, 1));
  }

  // Vertex pool in world space; converted to local space at end.
  const outPoints: Point3[] = [];
  const allocVertex = (p: Point3): number => {
    const idx = outPoints.length;
    outPoints.push(p);
    return idx;
  };
  const sharedUntouchedVert = new Map<number, number>();
  const vertHasBeveledEdge = new Set<number>();
  for (const ek of beveledKeys) {
    const [as, bs] = ek.split("|");
    vertHasBeveledEdge.add(Number(as));
    vertHasBeveledEdge.add(Number(bs));
  }
  const untouchedVertexIndex = (origV: number): number => {
    let idx = sharedUntouchedVert.get(origV);
    if (idx === undefined) {
      idx = allocVertex(topo.points[origV]!);
      sharedUntouchedVert.set(origV, idx);
    }
    return idx;
  };

  // Compute inset corner positions and vertex indices for each (face, boundaryVertex).
  const cornerVertIdx = new Map<string, number>();
  const cornerPos = new Map<string, Point3>();
  const cornerSetback = new Map<string, number>(); // max setback at this (face, vert)
  const faceLoops: number[][][] = [];
  const faceBases: { origin: Point3; u: Point3; v: Point3 }[] = [];

  for (let fi = 0; fi < topo.faces.length; fi++) {
    const face = topo.faces[fi]!;
    const loops = traceFaceLoops(face);
    faceLoops.push(loops);
    const origin = topo.points[face.points[0]!]!;
    const basis = planeBasis(face.normal);
    faceBases.push({ origin, ...basis });

    const proj2D = (p: Point3): Point => {
      const d = sub3(p, origin);
      return { x: dot3(d, basis.u), y: dot3(d, basis.v) };
    };
    const lift3D = (q: Point): Point3 =>
      add3(origin, add3(scale3(basis.u, q.x), scale3(basis.v, q.y)));

    for (const loop of loops) {
      const m = loop.length;
      const pts2 = loop.map((vi) => proj2D(topo.points[vi]!));
      // Loop normal matches face.normal -> signedArea > 0 is CCW.
      const areaSign = signedArea2D(pts2) >= 0 ? 1 : -1;

      for (let i = 0; i < m; i++) {
        const vPrev = loop[(i + m - 1) % m]!;
        const vCurr = loop[i]!;
        const vNext = loop[(i + 1) % m]!;
        const sPrev = edgeSetbackByFace.get(`${fi}:${edgeKey(vPrev, vCurr)}`) ?? 0;
        const sNext = edgeSetbackByFace.get(`${fi}:${edgeKey(vCurr, vNext)}`) ?? 0;
        const ck = cornerKey(fi, vCurr);

        if (sPrev === 0 && sNext === 0) {
          if (!vertHasBeveledEdge.has(vCurr)) {
            cornerPos.set(ck, topo.points[vCurr]!);
            cornerVertIdx.set(ck, untouchedVertexIndex(vCurr));
            cornerSetback.set(ck, 0);
          } else {
            cornerPos.set(ck, topo.points[vCurr]!);
            cornerVertIdx.set(ck, untouchedVertexIndex(vCurr));
            cornerSetback.set(ck, 0);
          }
          continue;
        }

        const pPrev = pts2[(i + m - 1) % m]!;
        const pCurr = pts2[i]!;
        const pNext = pts2[(i + 1) % m]!;
        const d1x = pCurr.x - pPrev.x;
        const d1y = pCurr.y - pPrev.y;
        const l1 = Math.hypot(d1x, d1y);
        const d2x = pNext.x - pCurr.x;
        const d2y = pNext.y - pCurr.y;
        const l2 = Math.hypot(d2x, d2y);
        if (l1 <= 1e-12 || l2 <= 1e-12) return { ok: false, reason: "tooLarge" };

        const u1x = d1x / l1, u1y = d1y / l1;
        const u2x = d2x / l2, u2y = d2y / l2;
        // Inward 2D normal for CCW outer (areaSign > 0) is (-uy, ux); reversed for CW holes.
        const n1x = -u1y * areaSign, n1y = u1x * areaSign;
        const n2x = -u2y * areaSign, n2y = u2x * areaSign;

        const a1x = pCurr.x + n1x * sPrev;
        const a1y = pCurr.y + n1y * sPrev;
        const a2x = pCurr.x + n2x * sNext;
        const a2y = pCurr.y + n2y * sNext;

        const det = u1x * u2y - u1y * u2x;
        let q: Point;
        if (Math.abs(det) > 1e-8) {
          const t = ((a2x - a1x) * u2y - (a2y - a1y) * u2x) / det;
          q = { x: a1x + u1x * t, y: a1y + u1y * t };
        } else {
          const avg = 0.5 * (sPrev + sNext);
          q = { x: pCurr.x + n1x * avg, y: pCurr.y + n1y * avg };
        }

        const p3 = lift3D(q);
        cornerPos.set(ck, p3);
        cornerVertIdx.set(ck, allocVertex(p3));
        cornerSetback.set(ck, Math.max(sPrev, sNext));
      }
    }
  }

  // Precompute vertex->incident face ring so we know for each vertex touched by beveled edges
  // whether it is a 3-face corner with exactly 1 beveled edge (coplanar end-cap substitution).
  const vertIncidentEdges = new Map<number, number[]>();
  for (const face of topo.faces) {
    for (const [a, b] of face.boundary) {
      if (a === b) continue;
      let list = vertIncidentEdges.get(a);
      if (!list) {
        list = [];
        vertIncidentEdges.set(a, list);
      }
      if (!list.includes(b)) list.push(b);
    }
  }

  const getVertRing = (vIdx: number): { ringFaces: number[]; ringEdgesAfterFace: number[]; beveledCount: number } | null => {
    const startNbr = vertIncidentEdges.get(vIdx)?.[0];
    if (startNbr === undefined) return null;
    const ringFaces: number[] = [];
    const ringEdgesAfterFace: number[] = [];
    let curF = adj.halfEdgeFace.get(dirKey(vIdx, startNbr));
    if (curF === undefined) return null;
    const seenF = new Set<number>();
    for (let step = 0; step < 64; step++) {
      if (seenF.has(curF)) break;
      seenF.add(curF);
      ringFaces.push(curF);
      const outEdge = topo.faces[curF]!.boundary.find(([a]) => a === vIdx);
      if (!outEdge) break;
      const nextNbr = outEdge[1];
      ringEdgesAfterFace.push(nextNbr);
      const nextFace = adj.halfEdgeFace.get(dirKey(nextNbr, vIdx));
      if (nextFace === undefined) break;
      curF = nextFace;
      if (curF === ringFaces[0]) break;
    }
    if (ringFaces.length < 3 || curF !== ringFaces[0]) return null;
    let beveledCount = 0;
    for (const nbr of ringEdgesAfterFace) {
      if (beveledKeys.has(edgeKey(vIdx, nbr))) beveledCount++;
    }
    return { ringFaces, ringEdgesAfterFace, beveledCount };
  };

  // For vertices with 3 faces and exactly 1 beveled edge (e.g., 1-edge box fillet),
  // map cornerKey(fEnd, vIdx) -> { prevNbr, nextNbr, arcIndicesInOrderFromPrevToNext } so fEnd replaces vIdx cleanly.
  const singleBevelReplacement = new Map<
    string,
    { prevNbr: number; nextNbr: number; arc: number[] }
  >();
  const vertRings = new Map<number, NonNullable<ReturnType<typeof getVertRing>>>();
  for (const vIdx of vertHasBeveledEdge) {
    const ring = getVertRing(vIdx);
    if (ring) vertRings.set(vIdx, ring);
  }

  // Track corner arcs per beveled half-edge endpoint: key = `${vertexIdx}:${fromFace}>${toFace}` -> vertexIndex[] (inclusive of fromCorner and toCorner)
  const outTris: number[] = [];
  const emitTri = (a: number, b: number, c: number) => {
    if (a === b || b === c || c === a) return;
    outTris.push(a, b, c);
  };
  const edgeArcCache = new Map<string, number[]>();

  const getOrBuildArc = (vIdx: number, fromFace: number, toFace: number, ek: string): number[] => {
    const key = `${vIdx}:${fromFace}>${toFace}`;
    const existing = edgeArcCache.get(key);
    if (existing) return existing;
    const rev = edgeArcCache.get(`${vIdx}:${toFace}>${fromFace}`);
    if (rev) {
      const reversed = [...rev].reverse();
      edgeArcCache.set(key, reversed);
      return reversed;
    }

    const iA = cornerVertIdx.get(cornerKey(fromFace, vIdx))!;
    const iB = cornerVertIdx.get(cornerKey(toFace, vIdx))!;
    const pA = cornerPos.get(cornerKey(fromFace, vIdx))!;
    const pB = cornerPos.get(cornerKey(toFace, vIdx))!;
    const vPos = topo.points[vIdx]!;
    const w = edgeCosHalf.get(ek) ?? 0.70710678;

    const indices: number[] = [iA];
    for (let s = 1; s < segments; s++) {
      const t = s / segments;
      const omt = 1 - t;
      const w0 = omt * omt;
      const w1 = 2 * t * omt * w;
      const w2 = t * t;
      const denom = w0 + w1 + w2;
      const pt3: Point3 = {
        x: (w0 * pA.x + w1 * vPos.x + w2 * pB.x) / denom,
        y: (w0 * pA.y + w1 * vPos.y + w2 * pB.y) / denom,
        z: (w0 * pA.z + w1 * vPos.z + w2 * pB.z) / denom,
      };
      indices.push(allocVertex(pt3));
    }
    indices.push(iB);
    edgeArcCache.set(key, indices);
    edgeArcCache.set(`${vIdx}:${toFace}>${fromFace}`, [...indices].reverse());
    return indices;
  };

  // Emit beveled edge strips first so `edgeArcCache` is populated for every corner.
  for (const ek of beveledKeys) {
    const pair = adj.edgeFaces.get(ek)!;
    const [fA, fB] = pair;
    // Find directed edge (u -> v) in face fA so we orient strip outward.
    const edgeAB = topo.faces[fA]!.boundary.find(([a, b]) => edgeKey(a, b) === ek);
    if (!edgeAB) return { ok: false, reason: "nonManifold" };
    const [u, v] = edgeAB;

    const arcU = getOrBuildArc(u, fA, fB, ek);
    const arcV = getOrBuildArc(v, fA, fB, ek);
    const expectedOut = add3(topo.faces[fA]!.normal, topo.faces[fB]!.normal);

    for (let k = 0; k < segments; k++) {
      const a0 = arcU[k]!;
      const a1 = arcU[k + 1]!;
      const b0 = arcV[k]!;
      const b1 = arcV[k + 1]!;
      const triN = cross3(sub3(outPoints[a1]!, outPoints[a0]!), sub3(outPoints[b0]!, outPoints[a0]!));
      if (dot3(triN, expectedOut) >= 0) {
        emitTri(a0, a1, b1);
        emitTri(a0, b1, b0);
      } else {
        emitTri(a0, b1, a1);
        emitTri(a0, b0, b1);
      }
    }
  }

  // Record 1-beveled-edge end-cap replacements for 3-face vertices so the third face cleanly stitches onto the arc.
  for (const [vIdx, ring] of vertRings) {
    if (ring.ringFaces.length !== 3 || ring.beveledCount !== 1) continue;
    const bevIdx = ring.ringEdgesAfterFace.findIndex((nbr) => beveledKeys.has(edgeKey(vIdx, nbr)));
    if (bevIdx < 0) continue;
    const fA = ring.ringFaces[bevIdx]!;
    const fB = ring.ringFaces[(bevIdx + 1) % 3]!;
    const fC = ring.ringFaces[(bevIdx + 2) % 3]!;
    const nbrBevel = ring.ringEdgesAfterFace[bevIdx]!;
    const nbrBC = ring.ringEdgesAfterFace[(bevIdx + 1) % 3]!;
    const nbrCA = ring.ringEdgesAfterFace[(bevIdx + 2) % 3]!;
    const ek = edgeKey(vIdx, nbrBevel);
    const arcAtoB = getOrBuildArc(vIdx, fA, fB, ek);
    // fC visits nbrCA -> vIdx -> nbrBC or nbrBC -> vIdx -> nbrCA?
    // Since outgoing edge from vIdx on fC is ringEdgesAfterFace[(bevIdx+2)%3] = nbrCA,
    // fC walks nbrBC -> vIdx -> nbrCA!
    // And fB borders fC along nbrBC (c(fB, vIdx)), fA borders fC along nbrCA (c(fA, vIdx)).
    // Therefore fC replaces vIdx with arc from fB -> fA!
    singleBevelReplacement.set(cornerKey(fC, vIdx), {
      prevNbr: nbrBC,
      nextNbr: nbrCA,
      arc: [...arcAtoB].reverse(),
    });
  }

  // Emit each inset planar face with T-junction synchronization and 1-edge arc end-caps.
  for (let fi = 0; fi < topo.faces.length; fi++) {
    const loops = faceLoops[fi]!;
    const { origin, u, v } = faceBases[fi]!;
    const to2D = (p: Point3): Point => {
      const d = sub3(p, origin);
      return { x: dot3(d, u), y: dot3(d, v) };
    };

    const loopEntries: { indices: number[]; pts: Point[]; area: number }[] = [];
    for (const loop of loops) {
      const m = loop.length;
      const expanded: number[] = [];
      for (let i = 0; i < m; i++) {
        const a = loop[i]!;
        const b = loop[(i + 1) % m]!;
        const ek = edgeKey(a, b);
        const repA = singleBevelReplacement.get(cornerKey(fi, a));
        if (repA) {
          for (const vId of repA.arc) expanded.push(vId);
        } else {
          const cA = cornerVertIdx.get(cornerKey(fi, a))!;
          expanded.push(cA);

          if (!beveledKeys.has(ek)) {
            const pair = adj.edgeFaces.get(ek)!;
            const otherFi = pair[0] === fi ? pair[1] : pair[0];
            // Skip if neighbor endpoint `a` was already absorbed by `otherFi`'s replacement or self-replacement
            if (!singleBevelReplacement.has(cornerKey(otherFi, a))) {
              const pEdgeStart = topo.points[a]!;
              const dirAB = sub3(topo.points[b]!, pEdgeStart);
              const edgeLen = len3(dirAB);
              if (edgeLen > 1e-12) {
                const cOtherA = cornerVertIdx.get(cornerKey(otherFi, a))!;
                const cOtherB = cornerVertIdx.get(cornerKey(otherFi, b))!;
                const cSelfB = cornerVertIdx.get(cornerKey(fi, b))!;
                const tSelfA = dot3(sub3(outPoints[cA]!, pEdgeStart), dirAB) / (edgeLen * edgeLen);
                const tSelfB = dot3(sub3(outPoints[cSelfB]!, pEdgeStart), dirAB) / (edgeLen * edgeLen);
                const tOtherA = dot3(sub3(outPoints[cOtherA]!, pEdgeStart), dirAB) / (edgeLen * edgeLen);
                const tOtherB = dot3(sub3(outPoints[cOtherB]!, pEdgeStart), dirAB) / (edgeLen * edgeLen);
                if (cOtherA !== cA && tOtherA > tSelfA + 1e-8 && tOtherA < tSelfB - 1e-8) {
                  expanded.push(cOtherA);
                }
                if (cOtherB !== cSelfB && !singleBevelReplacement.has(cornerKey(otherFi, b)) && tOtherB > tSelfA + 1e-8 && tOtherB < tSelfB - 1e-8) {
                  expanded.push(cOtherB);
                }
              }
            }
          }
        }
      }

      // Deduplicate consecutive identical indices
      const cleanIdx: number[] = [];
      for (const idx of expanded) {
        if (cleanIdx.length === 0 || cleanIdx[cleanIdx.length - 1] !== idx) cleanIdx.push(idx);
      }
      if (cleanIdx.length > 1 && cleanIdx[0] === cleanIdx[cleanIdx.length - 1]) cleanIdx.pop();
      if (cleanIdx.length < 3) return { ok: false, reason: "tooLarge" };

      const origArea = signedArea2D(loop.map((vi) => to2D(topo.points[vi]!)));
      const pts2 = cleanIdx.map((vi) => to2D(outPoints[vi]!));
      const newArea = signedArea2D(pts2);
      if (Math.abs(origArea) > 1e-10) {
        if (origArea > 0 && newArea <= 1e-10) return { ok: false, reason: "tooLarge" };
        if (origArea < 0 && newArea >= -1e-10) return { ok: false, reason: "tooLarge" };
      }
      loopEntries.push({ indices: cleanIdx, pts: pts2, area: newArea });
    }

    const outers = loopEntries.filter((l) => l.area >= 0);
    const holes = loopEntries.filter((l) => l.area < 0);
    if (outers.length === 0 && loopEntries.length > 0) {
      // Degenerate orientation check
      for (const l of loopEntries) {
        for (const t of triangulateSimpleLoop(l.indices, l.pts)) emitTri(t[0], t[1], t[2]);
      }
    } else if (outers.length === 1) {
      for (const t of bridgeHolesAndTriangulate(outers[0]!.indices, outers[0]!.pts, holes)) {
        emitTri(t[0], t[1], t[2]);
      }
    } else {
      for (const o of outers) {
        for (const t of triangulateSimpleLoop(o.indices, o.pts)) emitTri(t[0], t[1], t[2]);
      }
    }
  }

  // Emit corner caps around every vertex touched by >= 2 beveled edges (or deg != 3).
  for (const vIdx of vertHasBeveledEdge) {
    const ring = vertRings.get(vIdx);
    if (!ring) continue;
    const { ringFaces, ringEdgesAfterFace, beveledCount } = ring;
    if (ringFaces.length === 3 && beveledCount === 1) continue;

    // Collect closed boundary vertex cycle of the corner polygon around vIdx
    const cycle: number[] = [];
    for (let i = 0; i < ringFaces.length; i++) {
      const fA = ringFaces[i]!;
      const fB = ringFaces[(i + 1) % ringFaces.length]!;
      const nbr = ringEdgesAfterFace[i]!;
      const ek = edgeKey(vIdx, nbr);
      if (beveledKeys.has(ek)) {
        const arc = getOrBuildArc(vIdx, fA, fB, ek);
        for (let k = 0; k < arc.length - 1; k++) cycle.push(arc[k]!);
      } else {
        const cA = cornerVertIdx.get(cornerKey(fA, vIdx))!;
        const cB = cornerVertIdx.get(cornerKey(fB, vIdx))!;
        cycle.push(cA);
        if (cB !== cA && cB !== cycle[cycle.length - 1]) {
          // Non-beveled edge with one end shifted: connect cA -> cB
          cycle.push(cB);
        }
      }
    }

    // Remove consecutive duplicates cleanly.
    const cleanCycle: number[] = [];
    for (const idx of cycle) {
      if (cleanCycle.length === 0 || cleanCycle[cleanCycle.length - 1] !== idx) cleanCycle.push(idx);
    }
    if (cleanCycle.length > 1 && cleanCycle[0] === cleanCycle[cleanCycle.length - 1]) cleanCycle.pop();
    // Filter out any tiny degenerate backtracks if unique count >= 3
    if (cleanCycle.length < 3) continue;

    // Compute expected outward normal at vertex V (average of touching face normals)
    let nx = 0, ny = 0, nz = 0;
    for (const fi of ringFaces) {
      const n = topo.faces[fi]!.normal;
      nx += n.x;
      ny += n.y;
      nz += n.z;
    }
    const outNormal = unit3({ x: nx, y: ny, z: nz }) ?? { x: 0, y: 0, z: 1 };

    // Ensure cleanCycle winds CCW when viewed from outNormal.
    const basis = planeBasis(outNormal);
    const origin = outPoints[cleanCycle[0]!]!;
    const pts2 = cleanCycle.map((idx) => {
      const d = sub3(outPoints[idx]!, origin);
      return { x: dot3(d, basis.u), y: dot3(d, basis.v) };
    });
    const ordered = signedArea2D(pts2) >= 0 ? cleanCycle : [...cleanCycle].reverse();

    if (ordered.length === 3) {
      emitTri(ordered[0]!, ordered[1]!, ordered[2]!);
    } else if (opts.mode === "chamfer") {
      const orderedPts = ordered.map((idx) => {
        const d = sub3(outPoints[idx]!, origin);
        return { x: dot3(d, basis.u), y: dot3(d, basis.v) };
      });
      for (const t of triangulateSimpleLoop(ordered, orderedPts)) {
        emitTri(t[0], t[1], t[2]);
      }
    } else {
      // Smooth fillet corner patch: blend cycle centroid slightly toward original corner position
      let cx = 0, cy = 0, cz = 0;
      for (const idx of ordered) {
        const q = outPoints[idx]!;
        cx += q.x;
        cy += q.y;
        cz += q.z;
      }
      const centroid = { x: cx / ordered.length, y: cy / ordered.length, z: cz / ordered.length };
      const vOrig = topo.points[vIdx]!;
      const centerPos: Point3 = {
        x: centroid.x * 0.72 + vOrig.x * 0.28,
        y: centroid.y * 0.72 + vOrig.y * 0.28,
        z: centroid.z * 0.72 + vOrig.z * 0.28,
      };
      const centerIdx = allocVertex(centerPos);
      for (let i = 0; i < ordered.length; i++) {
        emitTri(centerIdx, ordered[i]!, ordered[(i + 1) % ordered.length]!);
      }
    }
  }

  // Convert vertices to entity local frame (`at`, `elevation`) with rotation/tilt baked into verts.
  const base: Point3 = { x: source.at.x, y: source.at.y, z: source.elevation ?? 0 };
  const verts: number[] = [];
  for (const q of outPoints) {
    verts.push(q.x - base.x, q.y - base.y, q.z - base.z);
  }
  const mesh: MeshCache = { verts, tris: outTris };
  const check = checkMeshWatertight(mesh);
  if (!check.watertight || check.volume <= 0) {
    return { ok: false, reason: "nonManifold" };
  }

  return {
    ok: true,
    mesh,
    plan: chamferPlan(mesh),
    volume: check.volume,
    area: check.area,
    beveledEdges: beveledKeys.size,
  };
}
