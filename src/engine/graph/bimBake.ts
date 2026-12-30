import type { Point } from "../geometry/vec";
import type { BlockDefinition } from "../scene/block";
import type { Entity, EntityId } from "../scene/entity";
import { profileLoop } from "../scene/profile";
import { evaluationOrder, type NodeGraph } from "./nodeGraph";
import { nodeTypeOf } from "./nodeTypes";
import { itemAt, matchLengths, value, type Value } from "./values";

/**
 * Pure plain-JSON specs extracted from `bim*` nodes in a `NodeGraph`.
 * Zero `src/bim/` imports — `src/bim/loader.ts` consumes these lazily to create
 * native schedulable `.ambd` BIM elements.
 */
export interface ParametricWallSpec {
  readonly sourceKey: string;
  readonly start: Point;
  readonly end: Point;
  readonly height: number;
  readonly thickness: number;
  readonly baseElevation: number;
}

export interface ParametricFloorSpec {
  readonly sourceKey: string;
  readonly points: readonly Point[];
  readonly thickness: number;
  readonly elevation: number;
}

export interface ParametricColumnSpec {
  readonly sourceKey: string;
  readonly point: Point;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly baseElevation: number;
}

export interface ParametricBeamSpec {
  readonly sourceKey: string;
  readonly start: Point;
  readonly end: Point;
  readonly width: number;
  readonly depth: number;
  readonly elevation: number;
}

export interface ParametricRoofSpec {
  readonly sourceKey: string;
  readonly points: readonly Point[];
  readonly slope: number;
  readonly overhang: number;
  readonly thickness: number;
  readonly elevation: number;
}

export interface ParametricCurtainWallSpec {
  readonly sourceKey: string;
  readonly start: Point;
  readonly end: Point;
  readonly height: number;
  readonly spacing: number;
  readonly thickness: number;
  readonly baseElevation: number;
}

export interface ParametricRoomSpec {
  readonly sourceKey: string;
  readonly point: Point;
  readonly name: string;
  readonly number: string;
}

export interface ParametricBimSpecs {
  readonly walls: readonly ParametricWallSpec[];
  readonly floors: readonly ParametricFloorSpec[];
  readonly columns: readonly ParametricColumnSpec[];
  readonly beams: readonly ParametricBeamSpec[];
  readonly roofs: readonly ParametricRoofSpec[];
  readonly curtainWalls: readonly ParametricCurtainWallSpec[];
  readonly rooms: readonly ParametricRoomSpec[];
}

export function isBimBridgeNodeType(type: string): boolean {
  return (
    type === "bimWallFromCurve" ||
    type === "bimFloorFromCurve" ||
    type === "bimColumnFromPoint" ||
    type === "bimBeamFromCurve" ||
    type === "bimRoofFromCurve" ||
    type === "bimCurtainWallFromCurve" ||
    type === "bimRoomFromCurve"
  );
}

export function graphHasBimNodes(graph: NodeGraph): boolean {
  return graph.nodes.some((n) => isBimBridgeNodeType(n.type));
}

function curveToSegments(e: Entity): { start: Point; end: Point }[] {
  if (e.type === "line") {
    return [{ start: { x: e.a.x, y: e.a.y }, end: { x: e.b.x, y: e.b.y } }];
  }
  if (e.type === "polyline" && e.vertices.length >= 2) {
    const segs: { start: Point; end: Point }[] = [];
    for (let i = 0; i < e.vertices.length - 1; i++) {
      const a = e.vertices[i]!;
      const b = e.vertices[i + 1]!;
      segs.push({ start: { x: a.x, y: a.y }, end: { x: b.x, y: b.y } });
    }
    if (e.closed && e.vertices.length >= 3) {
      const last = e.vertices[e.vertices.length - 1]!;
      const first = e.vertices[0]!;
      segs.push({ start: { x: last.x, y: last.y }, end: { x: first.x, y: first.y } });
    }
    return segs;
  }
  const loop = profileLoop(e);
  if (!loop || loop.length < 2) return [];
  const segs: { start: Point; end: Point }[] = [];
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    segs.push({ start: { x: a.x, y: a.y }, end: { x: b.x, y: b.y } });
  }
  return segs;
}

function loopCentroid(loop: readonly Point[]): Point {
  let twiceA = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    const cross = a.x * b.y - b.x * a.y;
    twiceA += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(twiceA) > 1e-6) {
    return { x: cx / (3 * twiceA), y: cy / (3 * twiceA) };
  }
  return {
    x: loop.reduce((s, p) => s + p.x, 0) / loop.length,
    y: loop.reduce((s, p) => s + p.y, 0) / loop.length,
  };
}

/**
 * Walk `graph` topologically and collect plain-JSON specs for all `bim*` nodes.
 */
export function extractParametricBimSpecs(
  graph: NodeGraph,
  opts: {
    readonly layerId: string;
    readonly lookup?: (id: EntityId) => Entity | undefined;
    readonly definition?: (id: string) => BlockDefinition | undefined;
  },
): ParametricBimSpecs {
  const walls: ParametricWallSpec[] = [];
  const floors: ParametricFloorSpec[] = [];
  const columns: ParametricColumnSpec[] = [];
  const beams: ParametricBeamSpec[] = [];
  const roofs: ParametricRoofSpec[] = [];
  const curtainWalls: ParametricCurtainWallSpec[] = [];
  const rooms: ParametricRoomSpec[] = [];

  const order = evaluationOrder(graph);
  if (!order) return { walls, floors, columns, beams, roofs, curtainWalls, rooms };

  let seq = 1;
  const outputs = new Map<string, Value>();

  for (const node of order) {
    const def = nodeTypeOf(node.type);
    if (!def) continue;

    const inputs: Record<string, Value> = {};
    for (const socket of def.inputs) {
      const wire = graph.wires.find((w) => w.to.node === node.id && w.to.socket === socket.name);
      inputs[socket.name] = wire
        ? (outputs.get(`${wire.from.node}/${wire.from.socket}`) ?? value(socket.kind, []))
        : value(socket.kind, []);
    }
    const params = { ...(def.params ?? {}), ...node.params };

    if (node.type === "bimWallFromCurve") {
      const c = inputs.curve ?? value("curve", []);
      const h = inputs.height;
      const th = inputs.thickness;
      const wired = [c];
      if (h?.items.length) wired.push(h);
      if (th?.items.length) wired.push(th);
      const m = matchLengths(wired);
      const baseElevation = Number(params.baseElevation ?? 0);
      for (let i = 0; i < m.count; i++) {
        const e = itemAt(c, i) as Entity;
        const height = h?.items.length ? Number(itemAt(h, i)) : Number(params.height ?? 3000);
        const thickness = th?.items.length ? Number(itemAt(th, i)) : Number(params.thickness ?? 200);
        if (height <= 0 || thickness <= 0) continue;
        const segs = curveToSegments(e);
        for (let sIdx = 0; sIdx < segs.length; sIdx++) {
          const seg = segs[sIdx]!;
          walls.push({
            sourceKey: `${node.id}:wall:${i}:${sIdx}`,
            start: seg.start,
            end: seg.end,
            height,
            thickness,
            baseElevation,
          });
        }
      }
    } else if (node.type === "bimFloorFromCurve") {
      const c = inputs.curve ?? value("curve", []);
      const th = inputs.thickness;
      const hasTh = Boolean(th?.items.length);
      const m = matchLengths(hasTh ? [c, th!] : [c]);
      const elevation = Number(params.elevation ?? 0);
      for (let i = 0; i < m.count; i++) {
        const e = itemAt(c, i) as Entity;
        const loop = profileLoop(e);
        if (!loop || loop.length < 3) continue;
        const thickness = hasTh ? Number(itemAt(th!, i)) : Number(params.thickness ?? 250);
        if (thickness <= 0) continue;
        floors.push({
          sourceKey: `${node.id}:floor:${i}`,
          points: loop.map((p) => ({ x: p.x, y: p.y })),
          thickness,
          elevation,
        });
      }
    } else if (node.type === "bimColumnFromPoint") {
      const pts = inputs.point ?? value("point", []);
      const h = inputs.height;
      const hasH = Boolean(h?.items.length);
      const m = matchLengths(hasH ? [pts, h!] : [pts]);
      const width = Math.max(10, Number(params.width ?? 400));
      const depth = Math.max(10, Number(params.depth ?? 400));
      const baseElevation = Number(params.baseElevation ?? 0);
      for (let i = 0; i < m.count; i++) {
        const p = itemAt(pts, i) as Point;
        const height = hasH ? Number(itemAt(h!, i)) : Number(params.height ?? 3000);
        if (height <= 0) continue;
        columns.push({
          sourceKey: `${node.id}:column:${i}`,
          point: { x: p.x, y: p.y },
          width,
          depth,
          height,
          baseElevation,
        });
      }
    } else if (node.type === "bimBeamFromCurve") {
      const c = inputs.curve ?? value("curve", []);
      const d = inputs.depth;
      const hasD = Boolean(d?.items.length);
      const m = matchLengths(hasD ? [c, d!] : [c]);
      const width = Math.max(10, Number(params.width ?? 300));
      const elevation = Number(params.elevation ?? 3000);
      for (let i = 0; i < m.count; i++) {
        const e = itemAt(c, i) as Entity;
        const depth = hasD ? Number(itemAt(d!, i)) : Number(params.depth ?? 500);
        if (depth <= 0) continue;
        const segs = curveToSegments(e);
        for (let sIdx = 0; sIdx < segs.length; sIdx++) {
          const seg = segs[sIdx]!;
          beams.push({
            sourceKey: `${node.id}:beam:${i}:${sIdx}`,
            start: seg.start,
            end: seg.end,
            width,
            depth,
            elevation,
          });
        }
      }
    } else if (node.type === "bimRoofFromCurve") {
      const c = inputs.curve ?? value("curve", []);
      const sl = inputs.slope;
      const hasSl = Boolean(sl?.items.length);
      const m = matchLengths(hasSl ? [c, sl!] : [c]);
      const overhang = Math.max(0, Number(params.overhang ?? 450));
      const thickness = Math.max(10, Number(params.thickness ?? 250));
      const elevation = Number(params.elevation ?? 3000);
      for (let i = 0; i < m.count; i++) {
        const e = itemAt(c, i) as Entity;
        const loop = profileLoop(e);
        if (!loop || loop.length < 3) continue;
        const slope = hasSl ? Number(itemAt(sl!, i)) : Number(params.slope ?? 15);
        roofs.push({
          sourceKey: `${node.id}:roof:${i}`,
          points: loop.map((p) => ({ x: p.x, y: p.y })),
          slope,
          overhang,
          thickness,
          elevation,
        });
      }
    } else if (node.type === "bimCurtainWallFromCurve") {
      const c = inputs.curve ?? value("curve", []);
      const h = inputs.height;
      const sp = inputs.spacing;
      const wired = [c];
      if (h?.items.length) wired.push(h);
      if (sp?.items.length) wired.push(sp);
      const m = matchLengths(wired);
      const thickness = Math.max(20, Number(params.thickness ?? 120));
      const baseElevation = Number(params.baseElevation ?? 0);
      for (let i = 0; i < m.count; i++) {
        const e = itemAt(c, i) as Entity;
        const height = h?.items.length ? Number(itemAt(h, i)) : Number(params.height ?? 3200);
        const spacing = sp?.items.length ? Number(itemAt(sp, i)) : Number(params.spacing ?? 1500);
        if (height <= 0) continue;
        const segs = curveToSegments(e);
        for (let sIdx = 0; sIdx < segs.length; sIdx++) {
          const seg = segs[sIdx]!;
          curtainWalls.push({
            sourceKey: `${node.id}:curtainWall:${i}:${sIdx}`,
            start: seg.start,
            end: seg.end,
            height,
            spacing: Math.max(200, spacing),
            thickness,
            baseElevation,
          });
        }
      }
    } else if (node.type === "bimRoomFromCurve") {
      const c = inputs.curve ?? value("curve", []);
      const baseName = String(params.name ?? "Parametric Room").trim() || "Parametric Room";
      const baseNum = String(params.number ?? "101").trim() || "101";
      const parsedNum = Number.parseInt(baseNum, 10);
      for (let i = 0; i < c.items.length; i++) {
        const e = itemAt(c, i) as Entity;
        const loop = profileLoop(e);
        if (!loop || loop.length < 3) continue;
        rooms.push({
          sourceKey: `${node.id}:room:${i}`,
          point: loopCentroid(loop),
          name: c.items.length > 1 ? `${baseName} ${i + 1}` : baseName,
          number: Number.isFinite(parsedNum) ? String(parsedNum + i) : `${baseNum}-${i + 1}`,
        });
      }
    }

    const r = def.run({
      inputs,
      params,
      nextId: () => `bake_${seq++}`,
      layerId: opts.layerId,
      lookup: opts.lookup,
      definition: opts.definition,
    });
    if (r.refusal) break;
    for (const [k, v] of Object.entries(r.outputs ?? {})) {
      outputs.set(`${node.id}/${k}`, v);
    }
  }

  return { walls, floors, columns, beams, roofs, curtainWalls, rooms };
}
