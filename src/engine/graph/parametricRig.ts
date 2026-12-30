import type { Point } from "../geometry/vec";
import type { Entity, EntityId } from "../scene/entity";
import type { NodeGraph, NodeInstance, Wire } from "./nodeGraph";

export interface UpstreamNumberControl {
  readonly id: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly locked: boolean;
}

export interface UpstreamPointControl {
  readonly pointNodeId: string;
  readonly xNodeId: string;
  readonly yNodeId: string;
  readonly x: number;
  readonly y: number;
  readonly locked: boolean;
}

export interface UpstreamControls {
  readonly drawNodeId: string;
  readonly numbers: readonly UpstreamNumberControl[];
  readonly points: readonly UpstreamPointControl[];
}

export function suggestSliderBounds(value: number): { min: number; max: number; step: number } {
  if (!Number.isFinite(value) || value === 0) {
    return { min: -1000, max: 1000, step: 10 };
  }
  const abs = Math.abs(value);
  const step = abs >= 1000 ? 50 : abs >= 100 ? 10 : abs >= 10 ? 1 : 0.1;
  const span = Math.max(abs * 2, step * 20);
  const min = value < 0 ? Math.floor(-span / step) * step : 0;
  const max = Math.ceil(span / step) * step;
  return { min, max: max === min ? min + step * 20 : max, step };
}

/**
 * Extract the `draw` node id owning a graph-generated entity (`generatedBy: "node:<id>"`).
 */
export function drawNodeIdOfEntity(entity: Entity | undefined): string | null {
  if (!entity?.generatedBy || !entity.generatedBy.startsWith("node:")) return null;
  const id = entity.generatedBy.slice("node:".length);
  return id.length > 0 ? id : null;
}

/**
 * Walk wires upstream from `drawNodeId` and collect editable `number` sliders
 * and `point` X/Y handles (when a `point`'s `x`/`y` inputs are wired to `number` nodes).
 */
export function traceUpstreamControls(graph: NodeGraph, drawNodeId: string): UpstreamControls {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const reachable = new Set<string>();
  const stack = [drawNodeId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (reachable.has(id)) continue;
    reachable.add(id);
    for (const w of graph.wires) {
      if (w.to.node === id && !reachable.has(w.from.node)) {
        stack.push(w.from.node);
      }
    }
  }

  const points: UpstreamPointControl[] = [];
  const pointCoordIds = new Set<string>();

  for (const node of graph.nodes) {
    if (!reachable.has(node.id) || node.type !== "point") continue;
    const xWire = graph.wires.find((w) => w.to.node === node.id && w.to.socket === "x");
    const yWire = graph.wires.find((w) => w.to.node === node.id && w.to.socket === "y");
    if (!xWire || !yWire) continue;
    const xNode = byId.get(xWire.from.node);
    const yNode = byId.get(yWire.from.node);
    if (!xNode || xNode.type !== "number" || !yNode || yNode.type !== "number") continue;
    pointCoordIds.add(xNode.id);
    pointCoordIds.add(yNode.id);
    points.push({
      pointNodeId: node.id,
      xNodeId: xNode.id,
      yNodeId: yNode.id,
      x: Number(xNode.params.value ?? 0),
      y: Number(yNode.params.value ?? 0),
      locked: Boolean(node.locked || xNode.locked || yNode.locked),
    });
  }

  const numbers: UpstreamNumberControl[] = [];
  for (const node of graph.nodes) {
    if (!reachable.has(node.id) || node.type !== "number") continue;
    if (pointCoordIds.has(node.id)) continue;
    const val = Number(node.params.value ?? 0);
    const bounds = suggestSliderBounds(val);
    numbers.push({
      id: node.id,
      value: val,
      min: bounds.min,
      max: bounds.max,
      step: bounds.step,
      locked: Boolean(node.locked),
    });
  }

  return { drawNodeId, numbers, points };
}

/**
 * Collect unique upstream `point` world coordinates for the currently selected
 * graph-generated entities so the 2D canvas can render purple diamond gizmos.
 */
export function collectSelectedParametricPoints(
  graph: NodeGraph,
  selectedIds: ReadonlySet<EntityId>,
  lookup: (id: EntityId) => Entity | undefined,
): { readonly id: string; readonly point: Point; readonly locked: boolean }[] {
  const drawIds = new Set<string>();
  for (const id of selectedIds) {
    const drawId = drawNodeIdOfEntity(lookup(id));
    if (drawId) drawIds.add(drawId);
  }
  if (drawIds.size === 0) return [];
  const seen = new Set<string>();
  const out: { id: string; point: Point; locked: boolean }[] = [];
  for (const drawId of drawIds) {
    const controls = traceUpstreamControls(graph, drawId);
    for (const p of controls.points) {
      if (seen.has(p.pointNodeId)) continue;
      seen.add(p.pointNodeId);
      out.push({ id: p.pointNodeId, point: { x: p.x, y: p.y }, locked: p.locked });
    }
  }
  return out;
}

export interface BuildRigResult {
  readonly graph: NodeGraph;
  readonly addedNodes: number;
  readonly convertedIds: readonly EntityId[];
  readonly skippedCount: number;
}

function isAxisAlignedRect(e: Entity): { p0: Point; p1: Point } | null {
  if (e.type !== "polyline" || !e.closed || e.vertices.length !== 4) return null;
  if (e.vertices.some((v) => Math.abs(v.bulge ?? 0) > 1e-6)) return null;
  const xs = Array.from(new Set(e.vertices.map((v) => Math.round(v.x * 1e4) / 1e4)));
  const ys = Array.from(new Set(e.vertices.map((v) => Math.round(v.y * 1e4) / 1e4)));
  if (xs.length !== 2 || ys.length !== 2) return null;
  return {
    p0: { x: Math.min(xs[0]!, xs[1]!), y: Math.min(ys[0]!, ys[1]!) },
    p1: { x: Math.max(xs[0]!, xs[1]!), y: Math.max(ys[0]!, ys[1]!) },
  };
}

/**
 * Convert plain 2D entities (`line`, `circle`, axis-aligned `rectangle` polyline, `arc`)
 * into parametric `NodeGraph` subgraphs driven by editable `number` and `point` nodes.
 */
export function buildRigFromEntities(
  graph: NodeGraph,
  entities: readonly Entity[],
): BuildRigResult {
  const usedIds = new Set(graph.nodes.map((n) => n.id));
  const mint = (prefix: string): string => {
    let i = 1;
    while (usedIds.has(`${prefix}${i}`)) i++;
    const id = `${prefix}${i}`;
    usedIds.add(id);
    return id;
  };

  let baseY = 40;
  if (graph.nodes.length > 0) {
    baseY = Math.max(...graph.nodes.map((n) => n.at?.y ?? 40)) + 160;
  }

  let rigIdx = 1;
  while (graph.nodes.some((n) => n.group === `Rig ${rigIdx}`)) rigIdx++;

  const newNodes: NodeInstance[] = [];
  const newWires: Wire[] = [];
  const convertedIds: EntityId[] = [];
  let skippedCount = 0;

  const round = (v: number): number => Math.round(v * 1000) / 1000;

  for (const e of entities) {
    if (e.generatedBy) {
      skippedCount++;
      continue;
    }
    const group = `Rig ${rigIdx}`;
    const y = baseY;

    if (e.type === "line") {
      const x1 = mint("rx");
      const y1 = mint("ry");
      const p1 = mint("rp");
      const x2 = mint("rx");
      const y2 = mint("ry");
      const p2 = mint("rp");
      const ln = mint("rln");
      const dr = mint("rd");
      newNodes.push(
        { id: x1, type: "number", params: { value: round(e.a.x) }, at: { x: 20, y }, group },
        { id: y1, type: "number", params: { value: round(e.a.y) }, at: { x: 20, y: y + 70 }, group },
        { id: p1, type: "point", params: {}, at: { x: 220, y: y + 20 }, group },
        { id: x2, type: "number", params: { value: round(e.b.x) }, at: { x: 20, y: y + 150 }, group },
        { id: y2, type: "number", params: { value: round(e.b.y) }, at: { x: 20, y: y + 220 }, group },
        { id: p2, type: "point", params: {}, at: { x: 220, y: y + 170 }, group },
        { id: ln, type: "line", params: {}, at: { x: 420, y: y + 95 }, group },
        { id: dr, type: "draw", params: {}, at: { x: 620, y: y + 95 }, group },
      );
      newWires.push(
        { from: { node: x1, socket: "value" }, to: { node: p1, socket: "x" } },
        { from: { node: y1, socket: "value" }, to: { node: p1, socket: "y" } },
        { from: { node: x2, socket: "value" }, to: { node: p2, socket: "x" } },
        { from: { node: y2, socket: "value" }, to: { node: p2, socket: "y" } },
        { from: { node: p1, socket: "point" }, to: { node: ln, socket: "start" } },
        { from: { node: p2, socket: "point" }, to: { node: ln, socket: "end" } },
        { from: { node: ln, socket: "curve" }, to: { node: dr, socket: "curve" } },
      );
      convertedIds.push(e.id);
      baseY += 320;
      rigIdx++;
      continue;
    }

    if (e.type === "circle") {
      const cx = mint("rx");
      const cy = mint("ry");
      const cp = mint("rp");
      const rad = mint("rr");
      const ci = mint("rc");
      const dr = mint("rd");
      newNodes.push(
        { id: cx, type: "number", params: { value: round(e.center.x) }, at: { x: 20, y }, group },
        { id: cy, type: "number", params: { value: round(e.center.y) }, at: { x: 20, y: y + 70 }, group },
        { id: cp, type: "point", params: {}, at: { x: 220, y: y + 20 }, group },
        { id: rad, type: "number", params: { value: round(e.radius) }, at: { x: 220, y: y + 120 }, group },
        { id: ci, type: "circle", params: {}, at: { x: 420, y: y + 60 }, group },
        { id: dr, type: "draw", params: {}, at: { x: 620, y: y + 60 }, group },
      );
      newWires.push(
        { from: { node: cx, socket: "value" }, to: { node: cp, socket: "x" } },
        { from: { node: cy, socket: "value" }, to: { node: cp, socket: "y" } },
        { from: { node: cp, socket: "point" }, to: { node: ci, socket: "centre" } },
        { from: { node: rad, socket: "value" }, to: { node: ci, socket: "radius" } },
        { from: { node: ci, socket: "curve" }, to: { node: dr, socket: "curve" } },
      );
      convertedIds.push(e.id);
      baseY += 230;
      rigIdx++;
      continue;
    }

    const rect = isAxisAlignedRect(e);
    if (rect) {
      const x1 = mint("rx");
      const y1 = mint("ry");
      const p1 = mint("rp");
      const x2 = mint("rx");
      const y2 = mint("ry");
      const p2 = mint("rp");
      const rc = mint("rrect");
      const dr = mint("rd");
      newNodes.push(
        { id: x1, type: "number", params: { value: round(rect.p0.x) }, at: { x: 20, y }, group },
        { id: y1, type: "number", params: { value: round(rect.p0.y) }, at: { x: 20, y: y + 70 }, group },
        { id: p1, type: "point", params: {}, at: { x: 220, y: y + 20 }, group },
        { id: x2, type: "number", params: { value: round(rect.p1.x) }, at: { x: 20, y: y + 150 }, group },
        { id: y2, type: "number", params: { value: round(rect.p1.y) }, at: { x: 20, y: y + 220 }, group },
        { id: p2, type: "point", params: {}, at: { x: 220, y: y + 170 }, group },
        { id: rc, type: "rectangle", params: {}, at: { x: 420, y: y + 95 }, group },
        { id: dr, type: "draw", params: {}, at: { x: 620, y: y + 95 }, group },
      );
      newWires.push(
        { from: { node: x1, socket: "value" }, to: { node: p1, socket: "x" } },
        { from: { node: y1, socket: "value" }, to: { node: p1, socket: "y" } },
        { from: { node: x2, socket: "value" }, to: { node: p2, socket: "x" } },
        { from: { node: y2, socket: "value" }, to: { node: p2, socket: "y" } },
        { from: { node: p1, socket: "point" }, to: { node: rc, socket: "corner" } },
        { from: { node: p2, socket: "point" }, to: { node: rc, socket: "opposite" } },
        { from: { node: rc, socket: "curve" }, to: { node: dr, socket: "curve" } },
      );
      convertedIds.push(e.id);
      baseY += 320;
      rigIdx++;
      continue;
    }

    if (e.type === "arc") {
      const cx = mint("rx");
      const cy = mint("ry");
      const cp = mint("rp");
      const rad = mint("rr");
      const sDeg = mint("ra");
      const eDeg = mint("ra");
      const sAng = mint("rang");
      const eAng = mint("rang");
      const arc = mint("rarc");
      const dr = mint("rd");
      const toDeg = (radVal: number) => round((radVal * 180) / Math.PI);
      newNodes.push(
        { id: cx, type: "number", params: { value: round(e.center.x) }, at: { x: 20, y }, group },
        { id: cy, type: "number", params: { value: round(e.center.y) }, at: { x: 20, y: y + 70 }, group },
        { id: cp, type: "point", params: {}, at: { x: 220, y: y + 20 }, group },
        { id: rad, type: "number", params: { value: round(e.radius) }, at: { x: 220, y: y + 110 }, group },
        { id: sDeg, type: "number", params: { value: toDeg(e.startAngle) }, at: { x: 20, y: y + 170 }, group },
        { id: eDeg, type: "number", params: { value: toDeg(e.endAngle) }, at: { x: 20, y: y + 240 }, group },
        { id: sAng, type: "angle", params: {}, at: { x: 220, y: y + 180 }, group },
        { id: eAng, type: "angle", params: {}, at: { x: 220, y: y + 250 }, group },
        { id: arc, type: "arc", params: {}, at: { x: 420, y: y + 120 }, group },
        { id: dr, type: "draw", params: {}, at: { x: 620, y: y + 120 }, group },
      );
      newWires.push(
        { from: { node: cx, socket: "value" }, to: { node: cp, socket: "x" } },
        { from: { node: cy, socket: "value" }, to: { node: cp, socket: "y" } },
        { from: { node: sDeg, socket: "value" }, to: { node: sAng, socket: "degrees" } },
        { from: { node: eDeg, socket: "value" }, to: { node: eAng, socket: "degrees" } },
        { from: { node: cp, socket: "point" }, to: { node: arc, socket: "centre" } },
        { from: { node: rad, socket: "value" }, to: { node: arc, socket: "radius" } },
        { from: { node: sAng, socket: "angle" }, to: { node: arc, socket: "start" } },
        { from: { node: eAng, socket: "angle" }, to: { node: arc, socket: "end" } },
        { from: { node: arc, socket: "curve" }, to: { node: dr, socket: "curve" } },
      );
      convertedIds.push(e.id);
      baseY += 350;
      rigIdx++;
      continue;
    }

    skippedCount++;
  }

  return {
    graph: {
      nodes: [...graph.nodes, ...newNodes],
      wires: [...graph.wires, ...newWires],
    },
    addedNodes: newNodes.length,
    convertedIds,
    skippedCount,
  };
}
