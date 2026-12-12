import { evaluationOrder, type NodeGraph, type NodeInstance } from "../engine/graph/nodeGraph";
import { nodeTypeOf } from "../engine/graph/nodeTypes";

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

/**
 * Where each node sits: its own position if it has one, the derived slot if not.
 *
 * ⚠⚠ A graph is ALL derived or ALL placed, never a mixture — see
 * `NodeInstance.at`. `freezeLayout` is what makes that true, and this function
 * simply honours whatever it finds, so the two cannot drift apart.
 */
export function layoutGraph(graph: NodeGraph): Layout {
  const order = evaluationOrder(graph) ?? graph.nodes;
  const depth = new Map<string, number>();
  for (const n of order) {
    const incoming = graph.wires.filter((w) => w.to.node === n.id);
    const d = incoming.length
      ? Math.max(...incoming.map((w) => (depth.get(w.from.node) ?? 0) + 1))
      : 0;
    depth.set(n.id, d);
  }
  // ⚠ The next free Y per column, not a row INDEX: boxes differ in height, so a
  // row number times a constant would overlap a tall box with the one under it.
  const nextY = new Map<number, number>();
  const out = new Map<string, Placed>();
  // ⚠ In EVALUATION order, not the order the nodes happen to be stored in, so a
  // graph does not reshuffle its rows when a node is deleted from the middle.
  for (const n of order) {
    const d = depth.get(n.id) ?? 0;
    const y = nextY.get(d) ?? PAD_Y;
    const h = boxHeight(n);
    nextY.set(d, y + h + ROW_GAP);
    out.set(n.id, n.at ? { x: n.at.x, y: n.at.y, h } : { x: PAD_X + d * COL_W, y, h });
  }
  return out;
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

/** Every socket of a node, with where it is. */
export function socketsOf(
  node: NodeInstance,
  place: Placed,
): readonly { side: "in" | "out"; name: string; x: number; y: number }[] {
  const def = nodeTypeOf(node.type);
  if (!def) return [];
  return [
    ...def.inputs.map((s, i) => ({ side: "in" as const, name: s.name, ...socketPoint(place, "in", i) })),
    ...def.outputs.map((s, i) => ({ side: "out" as const, name: s.name, ...socketPoint(place, "out", i) })),
  ];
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
): { x: number; y: number } {
  return { x: client.x - rect.left - pan.x, y: client.y - rect.top - pan.y };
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
