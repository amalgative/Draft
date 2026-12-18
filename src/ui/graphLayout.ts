import { evaluationOrder, type NodeGraph, type NodeInstance, type Wire } from "../engine/graph/nodeGraph";
import { nodeTypeOf } from "../engine/graph/nodeTypes";
import type { NodeGroup } from "./nodePalette";

/**
 * Where the node editor puts things, and what is under the pointer (§17.7).
 *
 * ⚠⚠ **Separate from `GraphPane` because it is the part that can be WRONG and the
 * part a test can reach.** A canvas cannot be measured in vitest — jsdom does not
 * paint — so everything with an answer lives here as arithmetic, and the pane is
 * left holding only `ctx` calls and event wiring. The one defect this pane has
 * had so far was a routing one, found by looking at pixels; that is the cost of
 * every line that stays on the other side of this seam.
 *
 * ⚠⚠ **NODE POSITIONS ARE NOT STORED, so the layout is DERIVED.** Nodes sit in
 * columns by how far they are from a source — the same topological walk the
 * evaluator makes, so a graph reads left to right in the order it runs. That is a
 * real limitation and it is the honest one to have now: the moment a drafter can
 * DRAG a node, a position becomes authored data that has to be stored and
 * round-tripped, and adding a field to the schema before the gesture that writes
 * it exists would be guessing at its shape.
 */

export const COL_W = 210;
export const BOX_W = 132;
export const PAD_X = 40;
export const PAD_Y = 32;
/** Gap between one box's bottom and the next box's top. */
export const ROW_GAP = 44;
/** The title and id band at the top of a box, above the first socket. */
export const HEADER_H = 34;
/** One socket row. */
export const SOCKET_H = 17;
/** Baseline of the parameter line, below its box. */
export const PARAM_DY = 14;
/** How close the pointer has to be to a socket dot to mean it. */
export const SOCKET_R = 7;

export interface Placed {
  readonly x: number;
  readonly y: number;
  readonly h: number;
}
export type Layout = ReadonlyMap<string, Placed>;

/**
 * How tall a node's box is.
 *
 * ⚠ Driven by its SOCKET COUNT rather than fixed, because a socket a drafter
 * cannot aim at is a socket they cannot wire. An unknown type has no definition
 * and so no sockets, and still gets a row's worth of body so the box is a box.
 */
export function boxHeight(node: NodeInstance): number {
  const def = nodeTypeOf(node.type);
  const rows = Math.max(1, def?.inputs.length ?? 0, def?.outputs.length ?? 0);
  return HEADER_H + rows * SOCKET_H + 8;
}

/** Where each node sits if placed strictly by topological column/row (ignoring stored `.at`). */
export function derivedLayoutGraph(graph: NodeGraph): Layout {
  const order = evaluationOrder(graph) ?? graph.nodes;
  const depth = new Map<string, number>();
  for (const n of order) {
    const incoming = graph.wires.filter((w) => w.to.node === n.id);
    const d = incoming.length
      ? Math.max(...incoming.map((w) => (depth.get(w.from.node) ?? 0) + 1))
      : 0;
    depth.set(n.id, d);
  }
  const nextY = new Map<number, number>();
  const out = new Map<string, Placed>();
  for (const n of order) {
    const d = depth.get(n.id) ?? 0;
    const y = nextY.get(d) ?? PAD_Y;
    const h = boxHeight(n);
    nextY.set(d, y + h + ROW_GAP);
    out.set(n.id, { x: PAD_X + d * COL_W, y, h });
  }
  return out;
}

/**
 * Where each node sits: its own position if it has one, the derived slot if not.
 *
 * ⚠⚠ A graph is ALL derived or ALL placed, never a mixture — see
 * `NodeInstance.at`. `freezeLayout` is what makes that true, and this function
 * simply honours whatever it finds, so the two cannot drift apart.
 */
export function layoutGraph(graph: NodeGraph): Layout {
  const derived = derivedLayoutGraph(graph);
  const out = new Map<string, Placed>();
  for (const n of graph.nodes) {
    const base = derived.get(n.id);
    if (!base) continue;
    out.set(n.id, n.at ? { x: n.at.x, y: n.at.y, h: base.h } : base);
  }
  return out;
}

/** Axis-aligned bounding box of all laid-out node cards (including parameter footer band), or null if empty. */
export function graphBounds(
  at: Layout,
): { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of at.values()) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x + BOX_W > maxX) maxX = p.x + BOX_W;
    if (p.y + p.h + PARAM_DY > maxY) maxY = p.y + p.h + PARAM_DY;
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

/** Compute centered pan + zoom to fit `bounds` inside a canvas of size `width × height`. */
export function fitViewport(
  bounds: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number } | null,
  width: number,
  height: number,
  padding = 48,
): { readonly pan: { readonly x: number; readonly y: number }; readonly zoom: number } {
  if (!bounds || width <= 0 || height <= 0) return { pan: { x: 0, y: 0 }, zoom: 1 };
  const bw = Math.max(1, bounds.maxX - bounds.minX);
  const bh = Math.max(1, bounds.maxY - bounds.minY);
  const availW = Math.max(40, width - padding * 2);
  const availH = Math.max(40, height - padding * 2);
  const zoom = Math.max(0.35, Math.min(1.5, Math.min(availW / bw, availH / bh)));
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return {
    zoom,
    pan: {
      x: width / 2 - cx * zoom,
      y: height / 2 - cy * zoom,
    },
  };
}

/** Where one socket's dot is. `side` is which edge it hangs off. */
export function socketPoint(
  place: Placed,
  side: "in" | "out",
  index: number,
): { x: number; y: number } {
  return {
    x: side === "in" ? place.x : place.x + BOX_W,
    y: place.y + HEADER_H + index * SOCKET_H + SOCKET_H / 2,
  };
}

/** Every socket of a node, with where it is and its value kind. */
export function socketsOf(
  node: NodeInstance,
  place: Placed,
): readonly { side: "in" | "out"; name: string; kind: string; x: number; y: number }[] {
  const def = nodeTypeOf(node.type);
  if (!def) return [];
  return [
    ...def.inputs.map((s, i) => ({
      side: "in" as const,
      name: s.name,
      kind: s.kind,
      ...socketPoint(place, "in", i),
    })),
    ...def.outputs.map((s, i) => ({
      side: "out" as const,
      name: s.name,
      kind: s.kind,
      ...socketPoint(place, "out", i),
    })),
  ];
}

const SOCKET_COLORS: Readonly<Record<string, string>> = {
  number: "#2dd4bf",
  angle: "#14b8a6",
  point: "#f59e0b",
  vector: "#fb923c",
  curve: "#38bdf8",
  solid: "#a78bfa",
  surface: "#c084fc",
};

/** Consistent semantic stroke/badge color per node socket data type. */
export function socketKindColor(kind: string): string {
  return SOCKET_COLORS[kind] ?? "#94a3b8";
}

const GROUP_HEADER_TINTS: Readonly<Record<NodeGroup, string>> = {
  values: "rgba(45, 212, 191, 0.16)",
  points: "rgba(245, 158, 11, 0.16)",
  curves: "rgba(56, 189, 248, 0.16)",
  modify: "rgba(99, 102, 241, 0.18)",
  output: "rgba(167, 139, 250, 0.22)",
};

/** Category header fill tint matching palette shelf groups. */
export function groupHeaderColor(group: NodeGroup): string {
  return GROUP_HEADER_TINTS[group];
}

/** Shared cubic Bezier control points for routing a wire between `s1` and `s2`. */
export function wireControlPoints(
  at: Layout,
  s1: { readonly x: number; readonly y: number },
  s2: { readonly x: number; readonly y: number },
): readonly [
  { readonly x: number; readonly y: number },
  { readonly x: number; readonly y: number },
  { readonly x: number; readonly y: number },
  { readonly x: number; readonly y: number },
] {
  const bend = Math.max(24, Math.abs(s2.x - s1.x) / 2);
  const under = clearanceUnder(at, s1.x, s2.x);
  if (under === null) {
    return [
      s1,
      { x: s1.x + bend, y: s1.y },
      { x: s2.x - bend, y: s2.y },
      s2,
    ];
  }
  return [
    s1,
    { x: s1.x + bend, y: under },
    { x: s2.x - bend, y: under },
    s2,
  ];
}

function distToSegment(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Pick the closest wire whose Bezier path passes within `tol` graph units of `p`. */
export function hitWire(
  graph: NodeGraph,
  at: Layout,
  p: { readonly x: number; readonly y: number },
  tol = 8,
): Wire | null {
  let best: Wire | null = null;
  let bestDist = tol;
  const STEPS = 18;
  for (const wire of graph.wires) {
    const a = at.get(wire.from.node);
    const b = at.get(wire.to.node);
    const na = graph.nodes.find((n) => n.id === wire.from.node);
    const nb = graph.nodes.find((n) => n.id === wire.to.node);
    if (!a || !b || !na || !nb) continue;
    const s1 = socketsOf(na, a).find((s) => s.side === "out" && s.name === wire.from.socket);
    const s2 = socketsOf(nb, b).find((s) => s.side === "in" && s.name === wire.to.socket);
    if (!s1 || !s2) continue;
    const [p0, p1, p2, p3] = wireControlPoints(at, s1, s2);
    let prev = p0;
    for (let i = 1; i <= STEPS; i++) {
      const t = i / STEPS;
      const mt = 1 - t;
      const cur = {
        x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
        y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y,
      };
      const d = distToSegment({ x: p.x, y: p.y }, prev, cur);
      if (d <= bestDist) {
        bestDist = d;
        best = wire;
      }
      prev = cur;
    }
  }
  return best;
}

export type Hit =
  | { readonly kind: "socket"; readonly node: string; readonly socket: string; readonly side: "in" | "out" }
  | { readonly kind: "node"; readonly node: string }
  | null;

/**
 * What is under `p`.
 *
 * ⚠⚠ **Sockets are tested BEFORE bodies, and every socket before any body.** A
 * socket dot straddles its box's edge, so half of it is over the body; testing a
 * box first would mean the outer half of a dot connects and the inner half
 * selects, which is a control that works in one direction only. Two passes, not
 * one loop with an early return.
 *
 * ⚠ Later nodes win over earlier ones, matching the paint order — a box drawn on
 * top of another is the one a drafter is pointing at.
 */
export function hitTest(
  graph: NodeGraph,
  at: Layout,
  p: { x: number; y: number },
): Hit {
  let socket: Hit = null;
  let body: Hit = null;
  for (const n of graph.nodes) {
    const place = at.get(n.id);
    if (!place) continue;
    for (const s of socketsOf(n, place)) {
      if (Math.hypot(p.x - s.x, p.y - s.y) <= SOCKET_R) {
        socket = { kind: "socket", node: n.id, socket: s.name, side: s.side };
      }
    }
    if (p.x >= place.x && p.x <= place.x + BOX_W && p.y >= place.y && p.y <= place.y + place.h) {
      body = { kind: "node", node: n.id };
    }
  }
  return socket ?? body;
}

/**
 * How far below the boxes a wire spanning `x1`..`x2` has to run to clear them,
 * or `null` when it crosses nothing and can go straight across.
 *
 * ⚠⚠ The defect this exists for: drawn flat, a wire from column 0 to column 3
 * ran at its own row's height straight beneath the boxes in between and was
 * INVISIBLE — a graph whose fourth wire cannot be seen reads as a chain, and the
 * thing it hid was where a circle's radius came from. Found by looking at a
 * rendering; the pixel count was happy.
 *
 * ⚠ Measured from the LAYOUT rather than from a constant, so a tall column
 * pushes the wire further down instead of the wire cutting through its lowest
 * box. The band below a box holds its parameter line, which is why the clearance
 * is past that rather than past the box.
 */
export function clearanceUnder(at: Layout, x1: number, x2: number): number | null {
  let lowest: number | null = null;
  for (const p of at.values()) {
    // Strictly BETWEEN: the two ends of the wire are not obstacles.
    if (p.x < x1 || p.x + BOX_W > x2) continue;
    lowest = Math.max(lowest ?? 0, p.y + p.h + PARAM_DY);
  }
  return lowest === null ? null : lowest + 10;
}

/**
 * A pointer position in GRAPH coordinates.
 *
 * ⚠⚠ Here rather than inline in the pane for the reason the header gives: a sign
 * error in the pan term makes every hit test drift by exactly how far the
 * drafter has scrolled, which reads as "the sockets stopped working" and is
 * invisible until somebody pans. It is one line, and one line is the size of
 * thing that stays untested when it lives inside a component.
 */
export function paneToGraph(
  client: { x: number; y: number },
  rect: { left: number; top: number },
  pan: { x: number; y: number },
  zoom = 1,
): { x: number; y: number } {
  const s = zoom > 0 ? zoom : 1;
  return { x: (client.x - rect.left - pan.x) / s, y: (client.y - rect.top - pan.y) / s };
}

/**
 * Every node given the position the layout currently draws it at.
 *
 * ⚠⚠ **Called before the FIRST drag, and only then.** It is what keeps a graph
 * from being half derived and half placed: the moment a drafter moves one node,
 * every other node is pinned where it already appeared, so nothing jumps. A
 * layout that repacked its derived columns around an authored node would move
 * boxes the drafter never touched, which is the one thing a drag must not do.
 */
export function freezeLayout(graph: NodeGraph): NodeGraph {
  if (graph.nodes.every((n) => n.at)) return graph;
  const at = layoutGraph(graph);
  return {
    nodes: graph.nodes.map((n) => {
      const p = at.get(n.id);
      return p ? { ...n, at: { x: p.x, y: p.y } } : n;
    }),
    wires: graph.wires,
  };
}
