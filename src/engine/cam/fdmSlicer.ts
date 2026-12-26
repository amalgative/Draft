import type { Drawing } from "../scene/drawing";
import { solidFacesOf, type SurfaceEntity } from "../scene/entity";
import type { Point3 } from "../scene/solid";
import { meshableSolids } from "../export/meshContent";
import { FDM_MATERIALS, type FdmPrintSettings } from "./fdmDefaults";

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

interface IndexedLoop {
  readonly loop: readonly Pt2[];
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

function indexLoop(loop: readonly Pt2[]): IndexedLoop {
  const bb = loopBounds(loop);
  return { loop, minX: bb.minX, minY: bb.minY, maxX: bb.maxX, maxY: bb.maxY };
}

function pointInLoopXY(px: number, py: number, loop: readonly Pt2[]): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i]!;
    const b = loop[j]!;
    if ((a.y > py) !== (b.y > py)) {
      const xInt = ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x;
      if (px < xInt) inside = !inside;
    }
  }
  return inside;
}

function pointInIndexedLoopsEvenOdd(px: number, py: number, loops: readonly IndexedLoop[]): boolean {
  let inside = false;
  for (let i = 0; i < loops.length; i++) {
    const il = loops[i]!;
    if (px < il.minX || px > il.maxX || py < il.minY || py > il.maxY) continue;
    if (pointInLoopXY(px, py, il.loop)) inside = !inside;
  }
  return inside;
}

function clusterIndexedLoops(loops: readonly IndexedLoop[]): IndexedLoop[][] {
  const n = loops.length;
  if (n <= 1) return n === 0 ? [] : [[loops[0]!]];
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!;
      x = parent[x]!;
    }
    return x;
  };
  for (let i = 0; i < n; i++) {
    const a = loops[i]!;
    for (let j = i + 1; j < n; j++) {
      const b = loops[j]!;
      if (a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY) {
        const ra = find(i);
        const rb = find(j);
        if (ra !== rb) parent[rb] = ra;
      }
    }
  }
  const map = new Map<number, IndexedLoop[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    let bucket = map.get(r);
    if (!bucket) {
      bucket = [];
      map.set(r, bucket);
    }
    bucket.push(loops[i]!);
  }
  return [...map.values()];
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
  if (t < 0 || t > 1) return null;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / denom;
  if (u >= 0 && u <= 1) return t;
  return null;
}

const CLIP_PARAMS_SCRATCH: number[] = [];

function clipSegmentToLoops(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  loops: readonly IndexedLoop[],
  role: FdmToolpathRole,
  out: FdmPathSegment[],
): void {
  const sMinX = x1 < x2 ? x1 : x2;
  const sMaxX = x1 > x2 ? x1 : x2;
  const sMinY = y1 < y2 ? y1 : y2;
  const sMaxY = y1 > y2 ? y1 : y2;

  let anyBoxHit = false;
  CLIP_PARAMS_SCRATCH.length = 0;
  for (let li = 0; li < loops.length; li++) {
    const il = loops[li]!;
    if (sMaxX < il.minX || sMinX > il.maxX || sMaxY < il.minY || sMinY > il.maxY) continue;
    anyBoxHit = true;
    const loop = il.loop;
    const len = loop.length;
    for (let i = 0; i < len; i++) {
      const a = loop[i]!;
      const b = loop[(i + 1) % len]!;
      // Fast edge AABB rejection before division
      const eMinX = a.x < b.x ? a.x : b.x;
      const eMaxX = a.x > b.x ? a.x : b.x;
      if (sMaxX < eMinX || sMinX > eMaxX) continue;
      const eMinY = a.y < b.y ? a.y : b.y;
      const eMaxY = a.y > b.y ? a.y : b.y;
      if (sMaxY < eMinY || sMinY > eMaxY) continue;
      const t = segParamIntersection(x1, y1, x2, y2, a.x, a.y, b.x, b.y);
      if (t !== null && t > 1e-6 && t < 1 - 1e-6) CLIP_PARAMS_SCRATCH.push(t);
    }
  }
  if (!anyBoxHit) return;

  // Fast path: segment crosses zero edges — test midpoint once without sorting.
  if (CLIP_PARAMS_SCRATCH.length === 0) {
    if (pointInIndexedLoopsEvenOdd((x1 + x2) * 0.5, (y1 + y2) * 0.5, loops)) {
      out.push({ x1, y1, x2, y2, role });
    }
    return;
  }

  CLIP_PARAMS_SCRATCH.push(0, 1);
  CLIP_PARAMS_SCRATCH.sort((a, b) => a - b);
  const dx = x2 - x1;
  const dy = y2 - y1;
  for (let i = 0; i + 1 < CLIP_PARAMS_SCRATCH.length; i++) {
    const t0 = CLIP_PARAMS_SCRATCH[i]!;
    const t1 = CLIP_PARAMS_SCRATCH[i + 1]!;
    if (t1 - t0 < 1e-4) continue;
    const tm = (t0 + t1) * 0.5;
    if (pointInIndexedLoopsEvenOdd(x1 + dx * tm, y1 + dy * tm, loops)) {
      out.push({
        x1: x1 + dx * t0,
        y1: y1 + dy * t0,
        x2: x1 + dx * t1,
        y2: y1 + dy * t1,
        role,
      });
    }
  }
}

function generateDiagonalLines(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  spacing: number,
  angleDeg: number,
  loops: readonly IndexedLoop[],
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
  loops: readonly IndexedLoop[],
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
    const rowMinY = baseY - amp;
    const rowMaxY = baseY + amp;
    // Skip entire gyroid row if no loop in this cluster overlaps its Y band.
    let rowHits = false;
    for (let li = 0; li < loops.length; li++) {
      const il = loops[li]!;
      if (rowMaxY >= il.minY && rowMinY <= il.maxY) {
        rowHits = true;
        break;
      }
    }
    if (!rowHits) continue;
    const cols = Math.min(180, Math.ceil(w / stepX));
    const phase = zPhase + r * 0.9;
    let px = bounds.minX;
    let py = baseY + Math.sin(px * freq + phase) * amp;
    for (let c = 1; c <= cols; c++) {
      const nx = Math.min(bounds.maxX, bounds.minX + c * stepX);
      const ny = baseY + Math.sin(nx * freq + phase) * amp;
      clipSegmentToLoops(px, py, nx, ny, loops, "infill", out);
      px = nx;
      py = ny;
    }
  }
}

function distToLoopEdgeSq(px: number, py: number, loop: readonly Pt2[]): number {
  let minD2 = Infinity;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len2)) : 0;
    const ex = px - (a.x + dx * t);
    const ey = py - (a.y + dy * t);
    const d2 = ex * ex + ey * ey;
    if (d2 < minD2) minD2 = d2;
  }
  return minD2;
}

function hasSupportBelow(px: number, py: number, lowerLoops: readonly IndexedLoop[], margin: number): boolean {
  if (lowerLoops.length === 0) return false;
  if (pointInIndexedLoopsEvenOdd(px, py, lowerLoops)) return true;
  const m2 = margin * margin;
  for (let i = 0; i < lowerLoops.length; i++) {
    const il = lowerLoops[i]!;
    if (px < il.minX - margin || px > il.maxX + margin || py < il.minY - margin || py > il.maxY + margin) {
      continue;
    }
    if (distToLoopEdgeSq(px, py, il.loop) <= m2) return true;
  }
  return false;
}

/** Serializable plate triangle payload suitable for Web Worker transfer. */
export interface FdmPlatePayload {
  /** Flat triangle vertex coordinates: `[ax,ay,az, bx,by,bz, cx,cy,cz, ...]` */
  readonly triCoords: Float32Array;
  readonly plateItems: readonly FdmPlateItem[];
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

/** Extract & arrange printable solids into a flat transferable payload for worker slicing. */
export function extractFdmPlatePayload(
  drawing: Drawing | undefined,
  settings: FdmPrintSettings,
): FdmPlatePayload {
  const rawBodies = extractRawBodies(drawing);
  const arranged = arrangePlate(rawBodies, settings.bedX, settings.bedY, settings.autoArrange);
  const triCoords = new Float32Array(arranged.tris.length * 9);
  for (let i = 0; i < arranged.tris.length; i++) {
    const t = arranged.tris[i]!;
    const o = i * 9;
    triCoords[o] = t.a.x;
    triCoords[o + 1] = t.a.y;
    triCoords[o + 2] = t.a.z;
    triCoords[o + 3] = t.b.x;
    triCoords[o + 4] = t.b.y;
    triCoords[o + 5] = t.b.z;
    triCoords[o + 6] = t.c.x;
    triCoords[o + 7] = t.c.y;
    triCoords[o + 8] = t.c.z;
  }
  return {
    triCoords,
    plateItems: arranged.plateItems,
    widthMm: arranged.widthMm,
    depthMm: arranged.depthMm,
    heightMm: arranged.heightMm,
    offsetX: arranged.offsetX,
    offsetY: arranged.offsetY,
  };
}

function sliceFlatTrianglesAtZ(
  triCoords: Float32Array,
  triIndices: readonly number[],
  z: number,
): Pt2[][] {
  const segs: [Pt2, Pt2][] = [];
  for (let k = 0; k < triIndices.length; k++) {
    const o = triIndices[k]! * 9;
    const ax = triCoords[o]!, ay = triCoords[o + 1]!, az = triCoords[o + 2]!;
    const bx = triCoords[o + 3]!, by = triCoords[o + 4]!, bz = triCoords[o + 5]!;
    const cx = triCoords[o + 6]!, cy = triCoords[o + 7]!, cz = triCoords[o + 8]!;
    let hCount = 0;
    let hx0 = 0, hy0 = 0, hx1 = 0, hy1 = 0;
    const b0 = az < z;
    const b1 = bz < z;
    const b2 = cz < z;
    if (b0 !== b1) {
      const t = (z - az) / (bz - az);
      hx0 = ax + (bx - ax) * t;
      hy0 = ay + (by - ay) * t;
      hCount = 1;
    }
    if (b1 !== b2) {
      const t = (z - bz) / (cz - bz);
      const hx = bx + (cx - bx) * t;
      const hy = by + (cy - by) * t;
      if (hCount === 0) {
        hx0 = hx; hy0 = hy; hCount = 1;
      } else {
        hx1 = hx; hy1 = hy; hCount = 2;
      }
    }
    if (b2 !== b0 && hCount < 2) {
      const t = (z - cz) / (az - cz);
      const hx = cx + (ax - cx) * t;
      const hy = cy + (ay - cy) * t;
      if (hCount === 0) {
        hx0 = hx; hy0 = hy; hCount = 1;
      } else {
        hx1 = hx; hy1 = hy; hCount = 2;
      }
    }
    if (hCount === 2) {
      const dx = hx1 - hx0;
      const dy = hy1 - hy0;
      if (dx * dx + dy * dy > 1e-8) {
        segs.push([{ x: hx0, y: hy0 }, { x: hx1, y: hy1 }]);
      }
    }
  }
  if (segs.length === 0) return [];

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

/**
 * Pure-data entry point: slice an already-extracted `FdmPlatePayload` into
 * layered toolpaths. Safe to call directly inside a Web Worker with zero DOM or
 * `Drawing` dependencies.
 */
export function slicePlatePayloadForFdm(
  payload: FdmPlatePayload,
  settings: FdmPrintSettings,
): FdmSliceResult {
  const fitsBed =
    payload.widthMm <= settings.bedX &&
    payload.depthMm <= settings.bedY &&
    payload.heightMm <= settings.bedZ;

  const triCount = Math.floor(payload.triCoords.length / 9);
  if (triCount === 0 || payload.heightMm <= 0) {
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
  const totalLayers = Math.max(1, Math.min(MAX_PREVIEW_LAYERS, Math.ceil(payload.heightMm / layerH)));

  // Z-bucket triangles by layer span so each layer only touches intersecting triangles.
  const layerBuckets: number[][] = Array.from({ length: totalLayers }, () => []);
  const tc = payload.triCoords;
  for (let ti = 0; ti < triCount; ti++) {
    const o = ti * 9;
    const az = tc[o + 2]!;
    const bz = tc[o + 5]!;
    const cz = tc[o + 8]!;
    const zMin = az < bz ? (az < cz ? az : cz) : (bz < cz ? bz : cz);
    const zMax = az > bz ? (az > cz ? az : cz) : (bz > cz ? bz : cz);
    const lStart = Math.max(0, Math.floor(zMin / layerH - 0.5));
    const lEnd = Math.min(totalLayers - 1, Math.ceil(zMax / layerH - 0.5));
    for (let li = lStart; li <= lEnd; li++) {
      layerBuckets[li]!.push(ti);
    }
  }

  const rawContours: IndexedLoop[][] = new Array(totalLayers);
  for (let i = 0; i < totalLayers; i++) {
    const zSlice = (i + 0.5) * layerH;
    const loops = sliceFlatTrianglesAtZ(tc, layerBuckets[i]!, zSlice);
    rawContours[i] = loops.map(indexLoop);
  }

  // Overhang support propagation (top-down) using compact typed Uint8Array masks.
  const globalMinX = payload.plateItems.reduce((m, p) => Math.min(m, p.minX), Infinity);
  const globalMaxX = payload.plateItems.reduce((m, p) => Math.max(m, p.maxX), -Infinity);
  const globalMinY = payload.plateItems.reduce((m, p) => Math.min(m, p.minY), Infinity);
  const globalMaxY = payload.plateItems.reduce((m, p) => Math.max(m, p.maxY), -Infinity);
  const supStep = Math.max(3, settings.nozzleMm * 10);
  const nx = Math.min(64, Math.max(1, Math.ceil((globalMaxX - globalMinX) / supStep)));
  const ny = Math.min(64, Math.max(1, Math.ceil((globalMaxY - globalMinY) / supStep)));
  const supportMasks: Uint8Array[] | null =
    settings.supports && totalLayers > 1
      ? Array.from({ length: totalLayers }, () => new Uint8Array(nx * ny))
      : null;

  if (supportMasks) {
    const supMargin = layerH * 1.15;
    for (let i = totalLayers - 1; i >= 1; i--) {
      const upper = rawContours[i]!;
      const lower = rawContours[i - 1]!;
      if (upper.length === 0) continue;
      const upperMask = supportMasks[i]!;
      const lowerMask = supportMasks[i - 1]!;
      // Compute active X/Y bounds for upper loops to skip empty cells rapidly.
      let uMinX = Infinity, uMaxX = -Infinity, uMinY = Infinity, uMaxY = -Infinity;
      for (let k = 0; k < upper.length; k++) {
        const il = upper[k]!;
        if (il.minX < uMinX) uMinX = il.minX;
        if (il.maxX > uMaxX) uMaxX = il.maxX;
        if (il.minY < uMinY) uMinY = il.minY;
        if (il.maxY > uMaxY) uMaxY = il.maxY;
      }
      for (let gx = 0; gx < nx; gx++) {
        const px = globalMinX + (gx + 0.5) * supStep;
        const xInUpper = px >= uMinX && px <= uMaxX;
        const rowOff = gx * ny;
        for (let gy = 0; gy < ny; gy++) {
          const idx = rowOff + gy;
          const neededFromAbove = upperMask[idx] === 1;
          const py = globalMinY + (gy + 0.5) * supStep;
          const insideUpper =
            xInUpper && py >= uMinY && py <= uMaxY && pointInIndexedLoopsEvenOdd(px, py, upper);
          if ((insideUpper || neededFromAbove) && !hasSupportBelow(px, py, lower, supMargin)) {
            lowerMask[idx] = 1;
          }
        }
      }
    }
    for (let li = 0; li < totalLayers; li++) {
      const loops = rawContours[li]!;
      if (loops.length === 0) continue;
      const mask = supportMasks[li]!;
      for (let gx = 0; gx < nx; gx++) {
        const px = globalMinX + (gx + 0.5) * supStep;
        const rowOff = gx * ny;
        for (let gy = 0; gy < ny; gy++) {
          const idx = rowOff + gy;
          if (mask[idx] === 1) {
            const py = globalMinY + (gy + 0.5) * supStep;
            if (pointInIndexedLoopsEvenOdd(px, py, loops)) mask[idx] = 0;
          }
        }
      }
    }
  }

  const layers: FdmSlicedLayer[] = [];
  let totalExtrudeLen = 0;
  let totalMoves = 0;

  for (let i = 0; i < totalLayers; i++) {
    const zMm = Math.round((i + 1) * layerH * 1000) / 1000;
    const loops = rawContours[i]!;
    const segs: FdmPathSegment[] = [];

    // Brim on layer 0.
    if (i === 0 && settings.brim && loops.length > 0) {
      for (const il of loops) {
        if (signedArea(il.loop) <= 0) continue;
        for (let b = 1; b <= 3; b++) {
          const br = offsetLoop(il.loop, -b * settings.nozzleMm * 1.1);
          if (br) emitLoopSegments(br, "brim", segs);
        }
      }
    }

    // Overhang supports.
    if (supportMasks) {
      const supMask = supportMasks[i]!;
      const half = supStep * 0.42;
      for (let gx = 0; gx < nx; gx++) {
        const rowOff = gx * ny;
        const cx = globalMinX + (gx + 0.5) * supStep;
        for (let gy = 0; gy < ny; gy++) {
          if (supMask[rowOff + gy] !== 1) continue;
          const cy = globalMinY + (gy + 0.5) * supStep;
          segs.push({ x1: cx - half, y1: cy - half, x2: cx + half, y2: cy - half, role: "support" });
          segs.push({ x1: cx + half, y1: cy - half, x2: cx + half, y2: cy + half, role: "support" });
          segs.push({ x1: cx + half, y1: cy + half, x2: cx - half, y2: cy + half, role: "support" });
        }
      }
    }

    // Concentric walls.
    const infillBounds: IndexedLoop[] = [];
    for (const il of loops) {
      const outer = offsetLoop(il.loop, settings.nozzleMm * 0.5) ?? [...il.loop];
      emitLoopSegments(outer, "wallOuter", segs);
      let prev = outer;
      for (let w = 1; w < settings.wallLoops; w++) {
        const inner = offsetLoop(prev, settings.nozzleMm);
        if (!inner) break;
        emitLoopSegments(inner, "wallInner", segs);
        prev = inner;
      }
      const fillLoop = offsetLoop(prev, settings.nozzleMm * 0.4);
      if (fillLoop) infillBounds.push(indexLoop(fillLoop));
    }

    // Solid bottom/top skins or interior infill — computed per independent part cluster!
    if (infillBounds.length > 0) {
      const clusters = clusterIndexedLoops(infillBounds);
      const isSkin = i < 2 || i >= totalLayers - 2;
      const skinSpacing = Math.max(0.4, settings.nozzleMm * 1.15);
      const infillSpacing = settings.nozzleMm / Math.max(0.05, Math.min(1, settings.infillPct / 100));
      for (let ci = 0; ci < clusters.length; ci++) {
        const cluster = clusters[ci]!;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let k = 0; k < cluster.length; k++) {
          const il = cluster[k]!;
          if (il.minX < minX) minX = il.minX;
          if (il.minY < minY) minY = il.minY;
          if (il.maxX > maxX) maxX = il.maxX;
          if (il.maxY > maxY) maxY = il.maxY;
        }
        const bounds = { minX, minY, maxX, maxY };
        if (isSkin) {
          generateDiagonalLines(bounds, skinSpacing, i % 2 === 0 ? 45 : -45, cluster, segs);
        } else if (settings.infillPct > 0) {
          if (settings.infillPattern === "grid") {
            generateDiagonalLines(bounds, infillSpacing * 1.4, 45, cluster, segs);
            generateDiagonalLines(bounds, infillSpacing * 1.4, -45, cluster, segs);
          } else if (settings.infillPattern === "gyroid") {
            generateGyroidLines(bounds, infillSpacing, zMm, cluster, segs);
          } else {
            generateDiagonalLines(bounds, infillSpacing, i % 2 === 0 ? 45 : -45, cluster, segs);
          }
        }
      }
    }

    for (let k = 0; k < segs.length; k++) {
      const s = segs[k]!;
      const dx = s.x2 - s.x1;
      const dy = s.y2 - s.y1;
      totalExtrudeLen += Math.sqrt(dx * dx + dy * dy);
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
    plateItems: payload.plateItems,
    widthMm: Math.round(payload.widthMm * 10) / 10,
    depthMm: Math.round(payload.depthMm * 10) / 10,
    heightMm: Math.round(payload.heightMm * 10) / 10,
    fitsBed,
    filamentMeters,
    filamentGrams,
    estimatedMinutes,
    totalMoves,
    bedOffsetX: Math.round(payload.offsetX * 100) / 100,
    bedOffsetY: Math.round(payload.offsetY * 100) / 100,
  };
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
  const payload = extractFdmPlatePayload(drawing, settings);
  return slicePlatePayloadForFdm(payload, settings);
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
      const gx = seg.x1 - lastX;
      const gy = seg.y1 - lastY;
      if (gx * gx + gy * gy > 0.0625) {
        e = r4(e - 0.8);
        lines.push(`G1 E${e} F2700`, `G0 X${r2(seg.x1)} Y${r2(seg.y1)} F6000`);
        e = r4(e + 0.8);
        lines.push(`G1 E${e} F2700`);
      }
      const dx = seg.x2 - seg.x1;
      const dy = seg.y2 - seg.y1;
      const lenSq = dx * dx + dy * dy;
      if (lenSq <= 1e-8) continue;
      e = r4(e + Math.sqrt(lenSq) * eFactor);
      lines.push("G1 X" + r2(seg.x2) + " Y" + r2(seg.y2) + " E" + e + " F" + layerFeed);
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
