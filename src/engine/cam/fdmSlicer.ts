import type { Drawing } from "../scene/drawing";
import { solidFacesOf, type SurfaceEntity } from "../scene/entity";
import type { Point3 } from "../scene/solid";
import { meshableSolids } from "../export/meshContent";
import { FDM_MATERIALS, type FdmPrintSettings } from "./fdmPrint";

export type FdmInfillPattern = "grid" | "rectilinear" | "gyroid";
export type FdmToolpathRole = "brim" | "wallOuter" | "wallInner" | "infill" | "support";

export interface FdmPathSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly role: FdmToolpathRole;
}

export interface FdmSlicedLayer {
  readonly index: number;
  readonly zMm: number;
  readonly segments: readonly FdmPathSegment[];
}

export interface FdmPlateItem {
  readonly id: string;
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
}

export interface FdmSliceResult {
  readonly layers: readonly FdmSlicedLayer[];
  readonly plateItems: readonly FdmPlateItem[];
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly fitsBed: boolean;
  readonly filamentMeters: number;
  readonly filamentGrams: number;
  readonly estimatedMinutes: number;
  readonly totalMoves: number;
  readonly bedOffsetX: number;
  readonly bedOffsetY: number;
}

interface Pt2 {
  x: number;
  y: number;
}

interface Tri3 {
  a: Point3;
  b: Point3;
  c: Point3;
}

interface RawBody {
  id: string;
  tris: Tri3[];
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

const SLICE_TOL = 0.05;
const MAX_PREVIEW_LAYERS = 400;
const PLATE_GAP_MM = 6;
const FILAMENT_AREA_MM2 = Math.PI * (1.75 / 2) * (1.75 / 2);

function makeBody(id: string, tris: Tri3[]): RawBody | null {
  if (tris.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const t of tris) {
    for (const p of [t.a, t.b, t.c]) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.z < minZ) minZ = p.z;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      if (p.z > maxZ) maxZ = p.z;
    }
  }
  if (!Number.isFinite(minX) || maxZ - minZ <= 1e-4) return null;
  return { id, tris, minX, minY, minZ, maxX, maxY, maxZ };
}

function extrudeLoopToTris(loop: readonly Pt2[], heightMm: number): Tri3[] {
  const tris: Tri3[] = [];
  if (loop.length < 3) return tris;
  const h = Math.max(0.5, heightMm);
  for (let i = 0; i < loop.length; i++) {
    const p0 = loop[i]!;
    const p1 = loop[(i + 1) % loop.length]!;
    const b0: Point3 = { x: p0.x, y: p0.y, z: 0 };
    const b1: Point3 = { x: p1.x, y: p1.y, z: 0 };
    const t0: Point3 = { x: p0.x, y: p0.y, z: h };
    const t1: Point3 = { x: p1.x, y: p1.y, z: h };
    tris.push({ a: b0, b: b1, c: t1 });
    tris.push({ a: b0, b: t1, c: t0 });
  }
  const f0 = loop[0]!;
  for (let i = 1; i + 1 < loop.length; i++) {
    const f1 = loop[i]!;
    const f2 = loop[i + 1]!;
    tris.push({
      a: { x: f0.x, y: f0.y, z: 0 },
      b: { x: f2.x, y: f2.y, z: 0 },
      c: { x: f1.x, y: f1.y, z: 0 },
    });
    tris.push({
      a: { x: f0.x, y: f0.y, z: h },
      b: { x: f1.x, y: f1.y, z: h },
      c: { x: f2.x, y: f2.y, z: h },
    });
  }
  return tris;
}

function extractRawBodies(drawing: Drawing | undefined): RawBody[] {
  if (!drawing) return [];
  const bodies: RawBody[] = [];

  for (const solid of meshableSolids(drawing)) {
    const tris: Tri3[] = [];
    for (const face of solidFacesOf(solid, SLICE_TOL)) {
      if (face.length < 3) continue;
      const a = face[0]!;
      for (let i = 1; i + 1 < face.length; i++) {
        const b = face[i]!;
        const c = face[i + 1]!;
        tris.push({ a, b, c });
      }
    }
    const body = makeBody(solid.id, tris);
    if (body) bodies.push(body);
  }

  for (const e of drawing.modelSpace().all()) {
    if (e.type !== "surface" || !drawing.visible(e)) continue;
    const surf = e as SurfaceEntity;
    const tris: Tri3[] = [];
    for (const face of surf.faces) {
      const v = face.mesh.verts;
      const idx = face.mesh.tris;
      for (let i = 0; i + 2 < idx.length; i += 3) {
        const ia = idx[i]! * 3;
        const ib = idx[i + 1]! * 3;
        const ic = idx[i + 2]! * 3;
        tris.push({
          a: { x: v[ia]!, y: v[ia + 1]!, z: v[ia + 2]! },
          b: { x: v[ib]!, y: v[ib + 1]!, z: v[ib + 2]! },
          c: { x: v[ic]!, y: v[ic + 1]!, z: v[ic + 2]! },
        });
      }
    }
    const body = makeBody(surf.id, tris);
    if (body) bodies.push(body);
  }

  if (bodies.length > 0) return bodies;

  // Fallback for 2D-only drawings: extrude closed polylines and circles to 20 mm.
  for (const e of drawing.modelSpace().all()) {
    if (!drawing.visible(e)) continue;
    if (e.type === "polyline" && e.closed && e.vertices.length >= 3) {
      const loop = e.vertices.map((v) => ({ x: v.x, y: v.y }));
      const body = makeBody(e.id, extrudeLoopToTris(loop, 20));
      if (body) bodies.push(body);
    } else if (e.type === "circle" && e.radius > 0.05) {
      const segs = 32;
      const loop: Pt2[] = [];
      for (let i = 0; i < segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        loop.push({ x: e.center.x + Math.cos(ang) * e.radius, y: e.center.y + Math.sin(ang) * e.radius });
      }
      const body = makeBody(e.id, extrudeLoopToTris(loop, 20));
      if (body) bodies.push(body);
    }
  }
  return bodies;
}

function arrangePlate(
  bodies: readonly RawBody[],
  bedX: number,
  bedY: number,
  autoArrange: boolean,
): { tris: Tri3[]; plateItems: FdmPlateItem[]; widthMm: number; depthMm: number; heightMm: number; offsetX: number; offsetY: number } {
  if (bodies.length === 0) {
    return { tris: [], plateItems: [], widthMm: 0, depthMm: 0, heightMm: 0, offsetX: 0, offsetY: 0 };
  }

  const placed: { body: RawBody; dx: number; dy: number; dz: number }[] = [];
  if (autoArrange && bodies.length > 1) {
    const maxRowW = Math.max(40, bedX - 8);
    let cursorX = 0;
    let cursorY = 0;
    let rowH = 0;
    for (const b of bodies) {
      const bw = b.maxX - b.minX;
      const bd = b.maxY - b.minY;
      if (cursorX > 0 && cursorX + bw > maxRowW) {
        cursorX = 0;
        cursorY += rowH + PLATE_GAP_MM;
        rowH = 0;
      }
      placed.push({ body: b, dx: cursorX - b.minX, dy: cursorY - b.minY, dz: -b.minZ });
      cursorX += bw + PLATE_GAP_MM;
      if (bd > rowH) rowH = bd;
    }
  } else {
    let gMinZ = Infinity;
    for (const b of bodies) {
      if (b.minZ < gMinZ) gMinZ = b.minZ;
    }
    for (const b of bodies) {
      placed.push({ body: b, dx: 0, dy: 0, dz: -gMinZ });
    }
  }

  let uMinX = Infinity;
  let uMinY = Infinity;
  let uMaxX = -Infinity;
  let uMaxY = -Infinity;
  let uMaxZ = 0;
  for (const p of placed) {
    const bx0 = p.body.minX + p.dx;
    const by0 = p.body.minY + p.dy;
    const bx1 = p.body.maxX + p.dx;
    const by1 = p.body.maxY + p.dy;
    const bz1 = p.body.maxZ + p.dz;
    if (bx0 < uMinX) uMinX = bx0;
    if (by0 < uMinY) uMinY = by0;
    if (bx1 > uMaxX) uMaxX = bx1;
    if (by1 > uMaxY) uMaxY = by1;
    if (bz1 > uMaxZ) uMaxZ = bz1;
  }

  const widthMm = Math.max(0, uMaxX - uMinX);
  const depthMm = Math.max(0, uMaxY - uMinY);
  const heightMm = Math.max(0, uMaxZ);
  const offsetX = bedX / 2 - (uMinX + uMaxX) / 2;
  const offsetY = bedY / 2 - (uMinY + uMaxY) / 2;

  const tris: Tri3[] = [];
  const plateItems: FdmPlateItem[] = [];
  for (const p of placed) {
    const dx = p.dx + offsetX;
    const dy = p.dy + offsetY;
    const dz = p.dz;
    plateItems.push({
      id: p.body.id,
      minX: p.body.minX + dx,
      minY: p.body.minY + dy,
      minZ: p.body.minZ + dz,
      maxX: p.body.maxX + dx,
      maxY: p.body.maxY + dy,
      maxZ: p.body.maxZ + dz,
      dx,
      dy,
      dz,
    });
    for (const tri of p.body.tris) {
      tris.push({
        a: { x: tri.a.x + dx, y: tri.a.y + dy, z: tri.a.z + dz },
        b: { x: tri.b.x + dx, y: tri.b.y + dy, z: tri.b.z + dz },
        c: { x: tri.c.x + dx, y: tri.c.y + dy, z: tri.c.z + dz },
      });
    }
  }

  return { tris, plateItems, widthMm, depthMm, heightMm, offsetX, offsetY };
}

function quantKey(p: Pt2): string {
  return [Math.round(p.x * 1000), Math.round(p.y * 1000)].join(",");
}

function sliceTrianglesAtZ(tris: readonly Tri3[], z: number): Pt2[][] {
  const segs: [Pt2, Pt2][] = [];
  for (const tri of tris) {
    const pts = [tri.a, tri.b, tri.c];
    const hits: Pt2[] = [];
    for (let i = 0; i < 3; i++) {
      const p0 = pts[i]!;
      const p1 = pts[(i + 1) % 3]!;
      const below0 = p0.z < z;
      const below1 = p1.z < z;
      if (below0 === below1) continue;
      const t = (z - p0.z) / (p1.z - p0.z);
      hits.push({ x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t });
    }
    if (hits.length === 2) {
      const a = hits[0]!;
      const b = hits[1]!;
      if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-4) segs.push([a, b]);
    }
  }
  if (segs.length === 0) return [];

  // Chain segments into closed loops by quantized endpoint.
  const adj = new Map<string, number[]>();
  const addAdj = (k: string, idx: number) => {
    const list = adj.get(k);
    if (list) list.push(idx);
    else adj.set(k, [idx]);
  };
  const keys = segs.map(([a, b]) => [quantKey(a), quantKey(b)] as const);
  for (let i = 0; i < segs.length; i++) {
    addAdj(keys[i]![0], i);
    addAdj(keys[i]![1], i);
  }

  const used = new Uint8Array(segs.length);
  const loops: Pt2[][] = [];
  for (let start = 0; start < segs.length; start++) {
    if (used[start]) continue;
    used[start] = 1;
    const loop: Pt2[] = [segs[start]![0], segs[start]![1]];
    let curKey = keys[start]![1];
    const startKey = keys[start]![0];
    let guard = 0;
    while (curKey !== startKey && guard++ < segs.length + 2) {
      const neighbors = adj.get(curKey);
      if (!neighbors) break;
      let nextIdx = -1;
      for (const idx of neighbors) {
        if (!used[idx]) {
          nextIdx = idx;
          break;
        }
      }
      if (nextIdx === -1) break;
      used[nextIdx] = 1;
      const [ka, kb] = keys[nextIdx]!;
      const [pa, pb] = segs[nextIdx]!;
      if (ka === curKey) {
        loop.push(pb);
        curKey = kb;
      } else {
        loop.push(pa);
        curKey = ka;
      }
    }
    if (loop.length >= 4 && quantKey(loop[loop.length - 1]!) === quantKey(loop[0]!)) {
      loop.pop();
    }
    if (loop.length >= 3 && Math.abs(signedArea(loop)) > 1e-3) {
      if (signedArea(loop) < 0) loop.reverse();
      loops.push(loop);
    }
  }
  return loops;
}

function signedArea(loop: readonly Pt2[]): number {
  let sum = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

function loopBounds(loop: readonly Pt2[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of loop) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function offsetLoop(loop: readonly Pt2[], dist: number): Pt2[] | null {
  if (loop.length < 3 || Math.abs(dist) < 1e-6) return loop.map((p) => ({ ...p }));
  const ccw = signedArea(loop) >= 0 ? 1 : -1;
  // Positive dist shrinks inward for CCW outer loops.
  const n = loop.length;
  const out: Pt2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = loop[(i - 1 + n) % n]!;
    const cur = loop[i]!;
    const next = loop[(i + 1) % n]!;
    const e1x = cur.x - prev.x;
    const e1y = cur.y - prev.y;
    const l1 = Math.hypot(e1x, e1y) || 1;
    const e2x = next.x - cur.x;
    const e2y = next.y - cur.y;
    const l2 = Math.hypot(e2x, e2y) || 1;
    const n1x = (-e1y / l1) * ccw;
    const n1y = (e1x / l1) * ccw;
    const n2x = (-e2y / l2) * ccw;
    const n2y = (e2x / l2) * ccw;
    let mx = n1x + n2x;
    let my = n1y + n2y;
    const ml = Math.hypot(mx, my);
    if (ml < 1e-4) {
      out.push({ x: cur.x + n1x * dist, y: cur.y + n1y * dist });
      continue;
    }
    mx /= ml;
    my /= ml;
    const dot = mx * n1x + my * n1y;
    const scale = dot > 0.25 ? Math.min(3, 1 / dot) : 1;
    out.push({ x: cur.x + mx * dist * scale, y: cur.y + my * dist * scale });
  }
  const origArea = signedArea(loop);
  const nextArea = signedArea(out);
  if (origArea * nextArea <= 0 || Math.abs(nextArea) < 0.05) return null;
  if (dist > 0 && Math.abs(nextArea) >= Math.abs(origArea)) return null;
  return out;
}

function pointInLoop(p: Pt2, loop: readonly Pt2[]): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i]!;
    const b = loop[j]!;
    if ((a.y > p.y) !== (b.y > p.y)) {
      const xInt = ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
      if (p.x < xInt) inside = !inside;
    }
  }
  return inside;
}

function pointInLoopsEvenOdd(p: Pt2, loops: readonly (readonly Pt2[])[]): boolean {
  let inside = false;
  for (const loop of loops) {
    if (pointInLoop(p, loop)) inside = !inside;
  }
  return inside;
}

function emitLoopSegments(loop: readonly Pt2[], role: FdmToolpathRole, out: FdmPathSegment[]): void {
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    out.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, role });
  }
}

function segParamIntersection(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): number | null {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-10) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / denom;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return t;
  return null;
}

function clipSegmentToLoops(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  loops: readonly (readonly Pt2[])[],
  role: FdmToolpathRole,
  out: FdmPathSegment[],
): void {
  const params: number[] = [0, 1];
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i]!;
      const b = loop[(i + 1) % loop.length]!;
      const t = segParamIntersection(x1, y1, x2, y2, a.x, a.y, b.x, b.y);
      if (t !== null && t > 1e-6 && t < 1 - 1e-6) params.push(t);
    }
  }
  params.sort((a, b) => a - b);
  for (let i = 0; i + 1 < params.length; i++) {
    const t0 = params[i]!;
    const t1 = params[i + 1]!;
    if (t1 - t0 < 1e-4) continue;
    const tm = (t0 + t1) / 2;
    const mx = x1 + (x2 - x1) * tm;
    const my = y1 + (y2 - y1) * tm;
    if (pointInLoopsEvenOdd({ x: mx, y: my }, loops)) {
      out.push({
        x1: x1 + (x2 - x1) * t0,
        y1: y1 + (y2 - y1) * t0,
        x2: x1 + (x2 - x1) * t1,
        y2: y1 + (y2 - y1) * t1,
        role,
      });
    }
  }
}

function generateDiagonalLines(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  spacing: number,
  angleDeg: number,
  loops: readonly (readonly Pt2[])[],
  out: FdmPathSegment[],
): void {
  const sp = Math.max(0.4, spacing);
  const rad = (angleDeg * Math.PI) / 180;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const diag = Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) / 2 + sp;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const vx = -uy;
  const vy = ux;
  const count = Math.min(250, Math.ceil((diag * 2) / sp));
  for (let k = -Math.floor(count / 2); k <= Math.ceil(count / 2); k++) {
    const off = k * sp;
    const px = cx + vx * off;
    const py = cy + vy * off;
    clipSegmentToLoops(px - ux * diag, py - uy * diag, px + ux * diag, py + uy * diag, loops, "infill", out);
  }
}

function generateGyroidLines(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  spacing: number,
  zMm: number,
  loops: readonly (readonly Pt2[])[],
  out: FdmPathSegment[],
): void {
  const sp = Math.max(0.8, spacing);
  const w = bounds.maxX - bounds.minX;
  const d = bounds.maxY - bounds.minY;
  const amp = sp * 0.35;
  const freq = (Math.PI * 2) / Math.max(3, sp * 2.2);
  const zPhase = zMm * 0.45;
  const stepX = Math.max(1.2, sp * 0.4);
  const rows = Math.min(180, Math.ceil(d / sp) + 1);
  for (let r = 0; r < rows; r++) {
    const baseY = bounds.minY + r * sp;
    const cols = Math.min(180, Math.ceil(w / stepX));
    let px = bounds.minX;
    let py = baseY + Math.sin(px * freq + zPhase + r * 0.9) * amp;
    for (let c = 1; c <= cols; c++) {
      const nx = Math.min(bounds.maxX, bounds.minX + c * stepX);
      const ny = baseY + Math.sin(nx * freq + zPhase + r * 0.9) * amp;
      clipSegmentToLoops(px, py, nx, ny, loops, "infill", out);
      px = nx;
      py = ny;
    }
  }
}

function distToLoopEdge(p: Pt2, loop: readonly Pt2[]): number {
  let minD = Infinity;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    const d = Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
    if (d < minD) minD = d;
  }
  return minD;
}

function hasSupportBelow(p: Pt2, lowerLoops: readonly (readonly Pt2[])[], margin: number): boolean {
  if (lowerLoops.length === 0) return false;
  if (pointInLoopsEvenOdd(p, lowerLoops)) return true;
  for (const loop of lowerLoops) {
    if (distToLoopEdge(p, loop) <= margin) return true;
  }
  return false;
}

/**
 * Slice the visible 3D solids/surfaces (or closed 2D profiles) in `drawing` into
 * real layered FDM toolpaths with concentric walls, clipped infill, optional brim,
 * and overhang support struts.
 */
export function sliceDrawingForFdm(
  drawing: Drawing | undefined,
  settings: FdmPrintSettings,
): FdmSliceResult {
  const rawBodies = extractRawBodies(drawing);
  const arranged = arrangePlate(rawBodies, settings.bedX, settings.bedY, settings.autoArrange);
  const fitsBed =
    arranged.widthMm <= settings.bedX &&
    arranged.depthMm <= settings.bedY &&
    arranged.heightMm <= settings.bedZ;

  if (arranged.tris.length === 0 || arranged.heightMm <= 0) {
    return {
      layers: [],
      plateItems: [],
      widthMm: 0,
      depthMm: 0,
      heightMm: 0,
      fitsBed: true,
      filamentMeters: 0,
      filamentGrams: 0,
      estimatedMinutes: 0,
      totalMoves: 0,
      bedOffsetX: 0,
      bedOffsetY: 0,
    };
  }

  const layerH = Math.max(0.05, settings.layerHeightMm);
  const totalLayers = Math.max(1, Math.min(MAX_PREVIEW_LAYERS, Math.ceil(arranged.heightMm / layerH)));
  const rawContours: Pt2[][][] = [];
  for (let i = 0; i < totalLayers; i++) {
    const zSlice = (i + 0.5) * layerH;
    rawContours.push(sliceTrianglesAtZ(arranged.tris, zSlice));
  }

  // Overhang support propagation (top-down).
  const supportMasks: Set<string>[] = Array.from({ length: totalLayers }, () => new Set<string>());
  const supStep = Math.max(3, settings.nozzleMm * 10);
  if (settings.supports && totalLayers > 1) {
    const globalMinX = arranged.plateItems.reduce((m, p) => Math.min(m, p.minX), Infinity);
    const globalMaxX = arranged.plateItems.reduce((m, p) => Math.max(m, p.maxX), -Infinity);
    const globalMinY = arranged.plateItems.reduce((m, p) => Math.min(m, p.minY), Infinity);
    const globalMaxY = arranged.plateItems.reduce((m, p) => Math.max(m, p.maxY), -Infinity);
    const nx = Math.min(64, Math.max(1, Math.ceil((globalMaxX - globalMinX) / supStep)));
    const ny = Math.min(64, Math.max(1, Math.ceil((globalMaxY - globalMinY) / supStep)));
    for (let i = totalLayers - 1; i >= 1; i--) {
      const upper = rawContours[i]!;
      const lower = rawContours[i - 1]!;
      if (upper.length === 0) continue;
      for (let gx = 0; gx < nx; gx++) {
        const px = globalMinX + (gx + 0.5) * supStep;
        for (let gy = 0; gy < ny; gy++) {
          const py = globalMinY + (gy + 0.5) * supStep;
          const key = `${gx},${gy}`;
          const pt: Pt2 = { x: px, y: py };
          const neededFromAbove = supportMasks[i]!.has(key);
          const insideUpper = pointInLoopsEvenOdd(pt, upper);
          if ((insideUpper || neededFromAbove) && !hasSupportBelow(pt, lower, layerH * 1.15)) {
            supportMasks[i - 1]!.add(key);
          }
        }
      }
    }
    supportMasks.forEach((mask, li) => {
      // Remove cells already inside solid geometry at layer li.
      const loops = rawContours[li]!;
      if (loops.length === 0) return;
      for (const key of [...mask]) {
        const [gxS, gyS] = key.split(",");
        const pt: Pt2 = {
          x: globalMinX + (Number(gxS) + 0.5) * supStep,
          y: globalMinY + (Number(gyS) + 0.5) * supStep,
        };
        if (pointInLoopsEvenOdd(pt, loops)) mask.delete(key);
      }
    });
  }

  const globalMinX = arranged.plateItems.reduce((m, p) => Math.min(m, p.minX), Infinity);
  const globalMinY = arranged.plateItems.reduce((m, p) => Math.min(m, p.minY), Infinity);

  const layers: FdmSlicedLayer[] = [];
  let totalExtrudeLen = 0;
  let totalMoves = 0;

  for (let i = 0; i < totalLayers; i++) {
    const zMm = Math.round((i + 1) * layerH * 1000) / 1000;
    const loops = rawContours[i]!;
    const segs: FdmPathSegment[] = [];

    // Brim on layer 0.
    if (i === 0 && settings.brim && loops.length > 0) {
      for (const loop of loops) {
        if (signedArea(loop) <= 0) continue;
        for (let b = 1; b <= 3; b++) {
          const br = offsetLoop(loop, -b * settings.nozzleMm * 1.1);
          if (br) emitLoopSegments(br, "brim", segs);
        }
      }
    }

    // Overhang supports.
    const supMask = supportMasks[i]!;
    if (supMask.size > 0) {
      for (const key of supMask) {
        const [gxS, gyS] = key.split(",");
        const cx = globalMinX + (Number(gxS) + 0.5) * supStep;
        const cy = globalMinY + (Number(gyS) + 0.5) * supStep;
        const half = supStep * 0.42;
        segs.push({ x1: cx - half, y1: cy - half, x2: cx + half, y2: cy - half, role: "support" });
        segs.push({ x1: cx + half, y1: cy - half, x2: cx + half, y2: cy + half, role: "support" });
        segs.push({ x1: cx + half, y1: cy + half, x2: cx - half, y2: cy + half, role: "support" });
      }
    }

    // Concentric walls.
    const infillBounds: Pt2[][] = [];
    for (const loop of loops) {
      const outer = offsetLoop(loop, settings.nozzleMm * 0.5) ?? loop;
      emitLoopSegments(outer, "wallOuter", segs);
      let prev = outer;
      for (let w = 1; w < settings.wallLoops; w++) {
        const inner = offsetLoop(prev, settings.nozzleMm);
        if (!inner) break;
        emitLoopSegments(inner, "wallInner", segs);
        prev = inner;
      }
      const fillLoop = offsetLoop(prev, settings.nozzleMm * 0.4);
      if (fillLoop) infillBounds.push(fillLoop);
    }

    // Solid bottom/top skins or interior infill.
    if (infillBounds.length > 0) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const l of infillBounds) {
        const bb = loopBounds(l);
        if (bb.minX < minX) minX = bb.minX;
        if (bb.minY < minY) minY = bb.minY;
        if (bb.maxX > maxX) maxX = bb.maxX;
        if (bb.maxY > maxY) maxY = bb.maxY;
      }
      const bounds = { minX, minY, maxX, maxY };
      const isSkin = i < 2 || i >= totalLayers - 2;
      if (isSkin) {
        generateDiagonalLines(bounds, Math.max(0.4, settings.nozzleMm * 1.15), i % 2 === 0 ? 45 : -45, infillBounds, segs);
      } else if (settings.infillPct > 0) {
        const spacing = settings.nozzleMm / Math.max(0.05, Math.min(1, settings.infillPct / 100));
        if (settings.infillPattern === "grid") {
          generateDiagonalLines(bounds, spacing * 1.4, 45, infillBounds, segs);
          generateDiagonalLines(bounds, spacing * 1.4, -45, infillBounds, segs);
        } else if (settings.infillPattern === "gyroid") {
          generateGyroidLines(bounds, spacing, zMm, infillBounds, segs);
        } else {
          generateDiagonalLines(bounds, spacing, i % 2 === 0 ? 45 : -45, infillBounds, segs);
        }
      }
    }

    for (const s of segs) {
      totalExtrudeLen += Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    }
    totalMoves += segs.length;
    layers.push({ index: i, zMm, segments: segs });
  }

  const extrudeVolMm3 = totalExtrudeLen * settings.nozzleMm * layerH;
  const filamentMeters = Math.round((extrudeVolMm3 / FILAMENT_AREA_MM2 / 1000) * 100) / 100;
  const mat = FDM_MATERIALS.find((m) => m.id === settings.materialId) ?? FDM_MATERIALS[0];
  const filamentGrams = Math.round((extrudeVolMm3 / 1000) * mat.densityGCm3 * 10) / 10;
  const estimatedMinutes = Math.max(1, Math.round((totalExtrudeLen / Math.max(10, settings.printSpeedMmS) / 60) * 1.35));

  return {
    layers,
    plateItems: arranged.plateItems,
    widthMm: Math.round(arranged.widthMm * 10) / 10,
    depthMm: Math.round(arranged.depthMm * 10) / 10,
    heightMm: Math.round(arranged.heightMm * 10) / 10,
    fitsBed,
    filamentMeters,
    filamentGrams,
    estimatedMinutes,
    totalMoves,
    bedOffsetX: Math.round(arranged.offsetX * 100) / 100,
    bedOffsetY: Math.round(arranged.offsetY * 100) / 100,
  };
}

const ROLE_TAG: Record<FdmToolpathRole, string> = {
  brim: "BRIM",
  support: "SUPPORT",
  wallInner: "WALL-INNER",
  wallOuter: "WALL-OUTER",
  infill: "FILL",
};

/**
 * Emit real Marlin G-code with role annotations, volumetric extrusion, and
 * travel retractions from a sliced `FdmSliceResult`.
 */
export function sliceToGcode(
  slice: FdmSliceResult,
  settings: FdmPrintSettings,
): { gcode: string; lineCount: number; layerCount: number } {
  const feed = Math.round(settings.printSpeedMmS * 60);
  const firstLayerFeed = Math.max(600, Math.round(feed * 0.5));
  const eFactor = (settings.nozzleMm * Math.max(0.05, settings.layerHeightMm)) / FILAMENT_AREA_MM2;
  const lines: string[] = [
    "; Amalgative Draft FDM Slicer",
    `; Size: ${slice.widthMm}x${slice.depthMm}x${slice.heightMm}mm`,
    `; Layers: ${slice.layers.length}, Pattern: ${settings.infillPattern}, Infill: ${settings.infillPct}%`,
    "G90",
    "M82",
    `M140 S${settings.bedTempC}`,
    `M104 S${settings.nozzleTempC}`,
    `M190 S${settings.bedTempC}`,
    `M109 S${settings.nozzleTempC}`,
    "G28",
    "G92 E0",
    "G1 Z2.0 F3000",
    "G1 X5 Y10 Z0.28 F3000",
    "G1 X5 Y100 Z0.28 F1500 E8",
    "G92 E0",
  ];

  let e = 0;
  let lastX = 5;
  let lastY = 100;
  let lastRole: FdmToolpathRole | null = null;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const r4 = (v: number) => Math.round(v * 10000) / 10000;

  for (const layer of slice.layers) {
    lines.push(`;LAYER:${layer.index}`);
    lines.push(`G1 Z${r2(layer.zMm)} F1800`);
    const layerFeed = layer.index === 0 ? firstLayerFeed : feed;
    lastRole = null;
    for (const seg of layer.segments) {
      if (seg.role !== lastRole) {
        lines.push(`;TYPE:${ROLE_TAG[seg.role]}`);
        lastRole = seg.role;
      }
      const gap = Math.hypot(seg.x1 - lastX, seg.y1 - lastY);
      if (gap > 0.25) {
        e = r4(e - 0.8);
        lines.push(`G1 E${e} F2700`);
        lines.push(`G0 X${r2(seg.x1)} Y${r2(seg.y1)} F6000`);
        e = r4(e + 0.8);
        lines.push(`G1 E${e} F2700`);
      }
      const len = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
      if (len <= 1e-4) continue;
      e = r4(e + len * eFactor);
      lines.push(["G1", "X" + r2(seg.x2), "Y" + r2(seg.y2), "E" + e, "F" + layerFeed].join(" "));
      lastX = seg.x2;
      lastY = seg.y2;
    }
  }

  lines.push(
    "M104 S0",
    "M140 S0",
    "G91",
    "G1 E-2 F2700",
    "G1 Z10 F3000",
    "G90",
    "G1 X0 Y200 F3000",
    "M84",
  );

  return {
    gcode: lines.join("\n"),
    lineCount: lines.length,
    layerCount: slice.layers.length,
  };
}
