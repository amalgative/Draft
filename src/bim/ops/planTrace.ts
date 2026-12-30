import type { Point } from "../../engine/geometry/vec";
import type { Entity } from "../../engine/scene/entity";
import type { ElementModel } from "../element/model";
import type { Element } from "../element/element";
import {
  DISTANCE_PARAMETER,
  HEIGHT_PARAMETER,
  SILL_PARAMETER,
  WIDTH_PARAMETER,
} from "../element/opening";

/**
 * 2D Sketch / DXF Underlay -> Native BIM Auto-Trace engine (`BIMTRACE`).
 *
 * Converts 2D CAD lines, polylines, and door-swing arcs into joined native BIM
 * walls (with detected thickness snapped to standard wall types), hosted doors
 * and windows (recognised from collinear wall gaps & swing arcs), and closed
 * rooms (extracted via planar half-edge cycle detection).
 */

export interface PlanTraceOptions {
  readonly defaultWallThicknessMm?: number;
  readonly wallHeightMm?: number;
  readonly minWallLengthMm?: number;
  readonly snapToleranceMm?: number;
}

export interface PlanTraceResult {
  readonly wallsAdded: number;
  readonly doorsAdded: number;
  readonly windowsAdded: number;
  readonly roomsAdded: number;
}

interface Seg2D {
  readonly a: Point;
  readonly b: Point;
  readonly len: number;
  readonly ux: number;
  readonly uy: number;
}

interface ArcHint {
  readonly center: Point;
  readonly radius: number;
}

interface WallCandidate {
  start: Point;
  end: Point;
  thicknessMm: number;
  openings: { kind: "door" | "window"; distanceMm: number; widthMm: number }[];
}

const STANDARD_WALL_THICKNESSES = [100, 150, 200, 250, 300, 400] as const;

function snapThickness(mm: number): number {
  let best: number = STANDARD_WALL_THICKNESSES[0];
  let bestDiff = Infinity;
  for (const s of STANDARD_WALL_THICKNESSES) {
    const d = Math.abs(mm - s);
    if (d < bestDiff) {
      bestDiff = d;
      best = s;
    }
  }
  return best;
}

function makeSeg(a: Point, b: Point): Seg2D | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 10) return null;
  return { a, b, len, ux: dx / len, uy: dy / len };
}

function extractGeometry(entities: readonly Entity[]): { segs: Seg2D[]; arcs: ArcHint[] } {
  const segs: Seg2D[] = [];
  const arcs: ArcHint[] = [];
  for (const e of entities) {
    if (e.type === "line") {
      const s = makeSeg(e.a, e.b);
      if (s) segs.push(s);
    } else if (e.type === "polyline" && e.vertices.length >= 2) {
      const n = e.closed ? e.vertices.length : e.vertices.length - 1;
      for (let i = 0; i < n; i++) {
        const va = e.vertices[i]!;
        const vb = e.vertices[(i + 1) % e.vertices.length]!;
        const s = makeSeg({ x: va.x, y: va.y }, { x: vb.x, y: vb.y });
        if (s) segs.push(s);
      }
    } else if (e.type === "arc") {
      if (e.radius >= 500 && e.radius <= 1400) {
        arcs.push({ center: e.center, radius: e.radius });
      }
    }
  }
  return { segs, arcs };
}

function ensureWallType(model: ElementModel, thicknessMm: number): string {
  const name = `Traced ${thicknessMm} mm`;
  const existing = model
    .types()
    .filter((t) => t.category === "wall")
    .find((t) => Math.abs(Number(t.values.thickness ?? 0) - thicknessMm) <= 5);
  if (existing) return existing.id;
  const id = model.mint();
  model.addType({
    id,
    category: "wall",
    name,
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: thicknessMm },
  });
  return id;
}

function ensureOpeningType(
  model: ElementModel,
  category: "door" | "window",
  name: string,
  width: number,
  height: number,
  sillHeight: number,
): string {
  const existing = model.types().find((t) => t.category === category);
  if (existing) return existing.id;
  const id = model.mint();
  model.addType({
    id,
    category,
    name,
    parameters: [
      { name: WIDTH_PARAMETER, kind: "length", binding: "type" },
      { name: HEIGHT_PARAMETER, kind: "length", binding: "type" },
      { name: SILL_PARAMETER, kind: "length", binding: "type" },
    ],
    values: { width, height, sillHeight },
  });
  return id;
}

function ensureRoomType(model: ElementModel): string {
  const existing = model.types().find((t) => t.category === "room");
  if (existing) return existing.id;
  const id = model.mint();
  model.addType({
    id,
    category: "room",
    name: "Room",
    parameters: [],
    values: {},
  });
  return id;
}

/**
 * Extract bounded interior room polygons from a planar set of wall centerlines
 * using minimal half-edge face tracing.
 */
function detectRoomCentroids(walls: readonly WallCandidate[]): Point[] {
  if (walls.length < 3) return [];
  // Build unique snapped vertices (within 150 mm) and split segments at T-junctions.
  const verts: Point[] = [];
  const addVert = (p: Point): number => {
    for (let i = 0; i < verts.length; i++) {
      if (Math.hypot(verts[i]!.x - p.x, verts[i]!.y - p.y) <= 150) return i;
    }
    verts.push({ x: p.x, y: p.y });
    return verts.length - 1;
  };

  // First register all endpoints.
  for (const w of walls) {
    addVert(w.start);
    addVert(w.end);
  }
  // Split each wall at any interior vertex lying within 120 mm of its segment.
  const edgeSet = new Set<string>();
  const edges: [number, number][] = [];
  for (const w of walls) {
    const dx = w.end.x - w.start.x;
    const dy = w.end.y - w.start.y;
    const len = Math.hypot(dx, dy);
    if (len < 200) continue;
    const onWall: { vi: number; t: number }[] = [];
    for (let vi = 0; vi < verts.length; vi++) {
      const v = verts[vi]!;
      const t = ((v.x - w.start.x) * dx + (v.y - w.start.y) * dy) / (len * len);
      if (t < -0.02 || t > 1.02) continue;
      const px = w.start.x + dx * Math.max(0, Math.min(1, t));
      const py = w.start.y + dy * Math.max(0, Math.min(1, t));
      if (Math.hypot(v.x - px, v.y - py) <= 120) {
        onWall.push({ vi, t });
      }
    }
    onWall.sort((a, b) => a.t - b.t);
    for (let k = 0; k < onWall.length - 1; k++) {
      const u = onWall[k]!.vi;
      const v = onWall[k + 1]!.vi;
      if (u === v) continue;
      const key = u < v ? `${u}:${v}` : `${v}:${u}`;
      if (!edgeSet.has(key)) {
        edgeSet.add(key);
        edges.push([u, v]);
      }
    }
  }

  // Build adjacency sorted CCW by outgoing angle.
  const adj: { to: number; angle: number }[][] = Array.from({ length: verts.length }, () => []);
  for (const [u, v] of edges) {
    const a = verts[u]!;
    const b = verts[v]!;
    adj[u]!.push({ to: v, angle: Math.atan2(b.y - a.y, b.x - a.x) });
    adj[v]!.push({ to: u, angle: Math.atan2(a.y - b.y, a.x - b.x) });
  }
  for (const list of adj) list.sort((a, b) => a.angle - b.angle);

  const visited = new Set<string>();
  const rooms: Point[] = [];

  for (let u0 = 0; u0 < verts.length; u0++) {
    for (const e0 of adj[u0]!) {
      const startKey = `${u0}->${e0.to}`;
      if (visited.has(startKey)) continue;
      const cycle: number[] = [];
      let prev = u0;
      let curr = e0.to;
      let guard = 0;
      let closed = false;
      while (guard++ < 256) {
        const key = `${prev}->${curr}`;
        if (visited.has(key)) break;
        visited.add(key);
        cycle.push(prev);
        const list = adj[curr]!;
        if (list.length < 2) break;
        const backIdx = list.findIndex((x) => x.to === prev);
        if (backIdx < 0) break;
        // Turn sharpest right (previous entry in CCW order) to trace minimal CCW interior face.
        const nextEntry = list[(backIdx - 1 + list.length) % list.length]!;
        prev = curr;
        curr = nextEntry.to;
        if (prev === u0 && curr === e0.to) {
          closed = true;
          break;
        }
      }
      if (!closed || cycle.length < 3) continue;
      // Compute signed area (CCW > 0 is interior face; outer perimeter is CW < 0).
      let area2 = 0;
      let cx = 0;
      let cy = 0;
      for (let i = 0; i < cycle.length; i++) {
        const a = verts[cycle[i]!]!;
        const b = verts[cycle[(i + 1) % cycle.length]!]!;
        const cross = a.x * b.y - b.x * a.y;
        area2 += cross;
        cx += (a.x + b.x) * cross;
        cy += (a.y + b.y) * cross;
      }
      const areaMm2 = area2 * 0.5;
      if (areaMm2 >= 2_000_000 && areaMm2 <= 2_000_000_000) {
        const px = cx / (3 * area2);
        const py = cy / (3 * area2);
        if (Number.isFinite(px) && Number.isFinite(py)) {
          rooms.push({ x: Math.round(px), y: Math.round(py) });
        }
      }
    }
  }
  return rooms;
}

/**
 * Trace 2D CAD lines, polylines, and door-swing arcs into native BIM walls,
 * hosted doors & windows, and closed rooms.
 */
export function tracePlanToBim(
  model: ElementModel,
  entities: readonly Entity[],
  levelId: string,
  opts: PlanTraceOptions = {},
): PlanTraceResult {
  const defaultThickness = opts.defaultWallThicknessMm ?? 200;
  const wallHeight = opts.wallHeightMm ?? 3000;
  const minWallLen = opts.minWallLengthMm ?? 400;
  const snapTol = opts.snapToleranceMm ?? 150;

  const { segs, arcs } = extractGeometry(entities);
  if (segs.length === 0) {
    return { wallsAdded: 0, doorsAdded: 0, windowsAdded: 0, roomsAdded: 0 };
  }

  // Step 1: Pair parallel double-line walls (80..500 mm separation, >= 300 mm overlap).
  const used = new Array<boolean>(segs.length).fill(false);
  const candidates: WallCandidate[] = [];

  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    const s1 = segs[i]!;
    if (s1.len < minWallLen) continue;
    let bestJ = -1;
    let bestDist = Infinity;
    let bestMidStart: Point | null = null;
    let bestMidEnd: Point | null = null;

    for (let j = i + 1; j < segs.length; j++) {
      if (used[j]) continue;
      const s2 = segs[j]!;
      if (s2.len < minWallLen) continue;
      const cross = Math.abs(s1.ux * s2.uy - s1.uy * s2.ux);
      if (cross > 0.07) continue; // > ~4 deg
      // Perpendicular distance from s2.a to line s1.
      const perp = Math.abs((s2.a.x - s1.a.x) * -s1.uy + (s2.a.y - s1.a.y) * s1.ux);
      if (perp < 80 || perp > 500) continue;
      // Longitudinal overlap along s1's axis.
      const t2a = (s2.a.x - s1.a.x) * s1.ux + (s2.a.y - s1.a.y) * s1.uy;
      const t2b = (s2.b.x - s1.a.x) * s1.ux + (s2.b.y - s1.a.y) * s1.uy;
      const lo = Math.max(0, Math.min(t2a, t2b));
      const hi = Math.min(s1.len, Math.max(t2a, t2b));
      if (hi - lo < 300) continue;
      if (perp < bestDist) {
        bestDist = perp;
        bestJ = j;
        const signedPerp = (s2.a.x - s1.a.x) * -s1.uy + (s2.a.y - s1.a.y) * s1.ux;
        const nx = -s1.uy * (signedPerp * 0.5);
        const ny = s1.ux * (signedPerp * 0.5);
        const tStart = Math.min(0, Math.min(t2a, t2b));
        const tEnd = Math.max(s1.len, Math.max(t2a, t2b));
        bestMidStart = { x: s1.a.x + s1.ux * tStart + nx, y: s1.a.y + s1.uy * tStart + ny };
        bestMidEnd = { x: s1.a.x + s1.ux * tEnd + nx, y: s1.a.y + s1.uy * tEnd + ny };
      }
    }

    if (bestJ >= 0 && bestMidStart && bestMidEnd) {
      used[i] = true;
      used[bestJ] = true;
      candidates.push({
        start: bestMidStart,
        end: bestMidEnd,
        thicknessMm: snapThickness(bestDist),
        openings: [],
      });
    }
  }

  // Promote remaining standalone segments >= minWallLen (skipping short perpendicular end caps <= 520 mm).
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    const s = segs[i]!;
    if (s.len < minWallLen) continue;
    if (s.len <= 520 && candidates.length > 0) continue;
    candidates.push({
      start: { ...s.a },
      end: { ...s.b },
      thicknessMm: defaultThickness,
      openings: [],
    });
  }

  // Step 2: Detect collinear opening gaps (600..2600 mm) and merge into continuous host walls + doors/windows.
  const merged = new Array<boolean>(candidates.length).fill(false);
  const finalWalls: WallCandidate[] = [];

  for (let i = 0; i < candidates.length; i++) {
    if (merged[i]) continue;
    const base = { ...candidates[i]!, openings: [...candidates[i]!.openings] };
    merged[i] = true;

    let grew = true;
    while (grew) {
      grew = false;
      const dx = base.end.x - base.start.x;
      const dy = base.end.y - base.start.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-3) break;
      const ux = dx / len;
      const uy = dy / len;

      for (let j = 0; j < candidates.length; j++) {
        if (merged[j]) continue;
        const other = candidates[j]!;
        const odx = other.end.x - other.start.x;
        const ody = other.end.y - other.start.y;
        const olen = Math.hypot(odx, ody);
        if (olen < 1e-3) continue;
        const cross = Math.abs(ux * (ody / olen) - uy * (odx / olen));
        if (cross > 0.055) continue;
        const perp = Math.abs((other.start.x - base.start.x) * -uy + (other.start.y - base.start.y) * ux);
        if (perp > 60) continue;

        const ts = (other.start.x - base.start.x) * ux + (other.start.y - base.start.y) * uy;
        const te = (other.end.x - base.start.x) * ux + (other.end.y - base.start.y) * uy;
        const oMin = Math.min(ts, te);
        const oMax = Math.max(ts, te);

        let gapStart = 0;
        let gapEnd = 0;
        let newStart = base.start;
        let newEnd = base.end;
        let shiftBase = 0;

        if (oMin > len + 550 && oMin < len + 2650) {
          gapStart = len;
          gapEnd = oMin;
          newEnd = { x: base.start.x + ux * oMax, y: base.start.y + uy * oMax };
        } else if (oMax < -550 && oMax > -2650) {
          gapStart = oMax;
          gapEnd = 0;
          shiftBase = -oMin;
          newStart = { x: base.start.x + ux * oMin, y: base.start.y + uy * oMin };
        } else {
          continue;
        }

        const gapWidth = Math.round(gapEnd - gapStart);
        const gapMidT = (gapStart + gapEnd) * 0.5;
        const gapMid = { x: base.start.x + ux * gapMidT, y: base.start.y + uy * gapMidT };
        const hasSwingArc = arcs.some(
          (arc) =>
            Math.hypot(arc.center.x - gapMid.x, arc.center.y - gapMid.y) <= gapWidth * 1.15 &&
            Math.abs(arc.radius - gapWidth) <= 350,
        );
        const kind: "door" | "window" = hasSwingArc || gapWidth <= 1050 ? "door" : "window";

        if (shiftBase > 0) {
          for (const op of base.openings) op.distanceMm += shiftBase;
        }
        base.openings.push({
          kind,
          distanceMm: Math.round(gapMidT + shiftBase),
          widthMm: gapWidth,
        });
        base.start = newStart;
        base.end = newEnd;
        merged[j] = true;
        grew = true;
        break;
      }
    }
    finalWalls.push(base);
  }

  // Step 3: Snap near-meeting wall endpoints cleanly.
  for (let i = 0; i < finalWalls.length; i++) {
    for (let j = i + 1; j < finalWalls.length; j++) {
      const wi = finalWalls[i]!;
      const wj = finalWalls[j]!;
      const pairs: [Point, Point][] = [
        [wi.start, wj.start],
        [wi.start, wj.end],
        [wi.end, wj.start],
        [wi.end, wj.end],
      ];
      for (const [pa, pb] of pairs) {
        const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
        if (d > 1e-3 && d <= snapTol) {
          const mx = (pa.x + pb.x) * 0.5;
          const my = (pa.y + pb.y) * 0.5;
          pa.x = mx;
          pa.y = my;
          pb.x = mx;
          pb.y = my;
        }
      }
    }
  }

  // Step 4: Emit native BIM walls, hosted doors & windows, and closed rooms.
  let wallsAdded = 0;
  let doorsAdded = 0;
  let windowsAdded = 0;

  for (const w of finalWalls) {
    if (Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y) < minWallLen) continue;
    const typeId = ensureWallType(model, w.thicknessMm);
    const wallId = model.mint();
    const wallEl: Element = {
      id: wallId,
      category: "wall",
      typeId,
      host: { kind: "level", id: levelId },
      level: levelId,
      location: { kind: "line", start: { ...w.start }, end: { ...w.end } },
      parameters: wallHeight !== 3000 ? { height: wallHeight } : {},
    };
    if (model.addElement(wallEl)) continue;
    wallsAdded++;

    for (const op of w.openings) {
      const isDoor = op.kind === "door";
      const opTypeId = ensureOpeningType(
        model,
        op.kind,
        isDoor ? "Single Flush 900x2100" : "Fixed 1200x1200",
        op.widthMm,
        isDoor ? 2100 : 1200,
        isDoor ? 0 : 900,
      );
      const opEl: Element = {
        id: model.mint(),
        category: op.kind,
        typeId: opTypeId,
        host: { kind: "element", id: wallId },
        level: levelId,
        parameters: {
          [DISTANCE_PARAMETER]: op.distanceMm,
          [WIDTH_PARAMETER]: op.widthMm,
          ...(isDoor ? {} : { [SILL_PARAMETER]: 900 }),
        },
      };
      if (!model.addElement(opEl)) {
        if (isDoor) doorsAdded++;
        else windowsAdded++;
      }
    }
  }

  let roomsAdded = 0;
  const existingRooms = model.elementsOfCategory("room");
  const roomCentroids = detectRoomCentroids(finalWalls);
  if (roomCentroids.length > 0) {
    const roomTypeId = ensureRoomType(model);
    let roomNum = existingRooms.length + 1;
    for (const c of roomCentroids) {
      const duplicate = existingRooms.some((r) => {
        if (r.location?.kind !== "line") return false;
        return Math.hypot(r.location.start.x - c.x, r.location.start.y - c.y) <= 500;
      });
      if (duplicate) continue;
      const roomEl: Element = {
        id: model.mint(),
        category: "room",
        typeId: roomTypeId,
        host: { kind: "level", id: levelId },
        level: levelId,
        location: { kind: "line", start: { ...c }, end: { ...c } },
        parameters: { name: `Room ${roomNum}`, number: String(100 + roomNum) },
      };
      if (!model.addElement(roomEl)) {
        roomsAdded++;
        roomNum++;
      }
    }
  }

  return { wallsAdded, doorsAdded, windowsAdded, roomsAdded };
}
