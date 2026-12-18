import { describe, expect, it } from "vitest";
import {
  BOX_W,
  PARAM_DY,
  SOCKET_R,
  boxHeight,
  clearanceUnder,
  derivedLayoutGraph,
  fitViewport,
  graphBounds,
  hitTest,
  hitWire,
  layoutGraph,
  paneToGraph,
  socketPoint,
  socketsOf,
  wireControlPoints,
} from "./graphLayout";
import type { NodeGraph } from "../engine/graph/nodeGraph";

/**
 * The node pane's LAYOUT and its wire routing (§17.7).
 *
 * ⚠⚠ What is tested here is the arithmetic, because a canvas cannot be measured
 * in vitest — jsdom does not paint. The painting itself was verified against
 * real pixels in the preview, and that is where the routing defect below was
 * found: it had already passed everything a test file could ask.
 */

const graph = (n: number, wires: NodeGraph["wires"] = []): NodeGraph => ({
  nodes: Array.from({ length: n }, (_, i) => ({ id: `n${i + 1}`, type: "number", params: {} })),
  wires,
});
const wire = (from: string, to: string) => ({
  from: { node: from, socket: "value" },
  to: { node: to, socket: "start" },
});

describe("where the nodes go", () => {
  it("puts a chain in one row, a column per link", () => {
    const g = graph(4, [wire("n1", "n2"), wire("n2", "n3"), wire("n3", "n4")]);
    const at = layoutGraph(g);
    const xs = [...at.values()].map((p) => p.x);
    expect(new Set(xs).size).toBe(4);
    expect([...at.values()].map((p) => p.y)).toEqual([32, 32, 32, 32]);
    // Left to right in EVALUATION order, which is the point of laying it out
    // this way rather than storing positions: a graph reads in the order it runs.
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });

  it("stacks nodes that owe nothing to each other", () => {
    const at = layoutGraph(graph(3));
    expect(new Set([...at.values()].map((p) => p.x)).size).toBe(1);
    expect(new Set([...at.values()].map((p) => p.y)).size).toBe(3);
  });
});

describe("⚠⚠ a wire that skips a column", () => {
  /**
   * The defect this exists for: drawn flat, a wire from column 0 to column 3
   * ran at its own row's height straight UNDER the boxes in between and was
   * invisible. Four wires, three visible — and the one it hid was where a
   * circle's radius came from. Nothing in a test file saw it; a rendering did.
   */
  const g = graph(4, [wire("n1", "n2"), wire("n2", "n3"), wire("n3", "n4"), wire("n1", "n4")]);
  const at = layoutGraph(g);
  const p = (id: string) => at.get(id)!;

  it("is routed below every box it crosses", () => {
    const under = clearanceUnder(at, p("n1").x + BOX_W, p("n4").x);
    expect(under).not.toBeNull();
    for (const id of ["n2", "n3"]) {
      // Below the box AND below its parameter line, which is what sits in the
      // band under a box and is the thing a wire through it would strike.
      expect(under!).toBeGreaterThan(p(id).y + at.get(id)!.h + PARAM_DY);
    }
  });

  it("but a wire between NEIGHBOURS still goes straight across", () => {
    // ⚠ The negative half. Bowing every wire would hide the defect by making
    // the picture uniformly wrong instead of uniformly right, and this is the
    // case that says the routing is conditional rather than always-on.
    expect(clearanceUnder(at, p("n1").x + BOX_W, p("n2").x)).toBeNull();
    expect(clearanceUnder(at, p("n2").x + BOX_W, p("n3").x)).toBeNull();
  });

  it("clears the LOWEST box in a crossed column, not the first one", () => {
    // ⚠ Two nodes in the middle column, the second one a row further down. A
    // clearance taken from whichever node was found first would cut through it.
    const tall: NodeGraph = {
      nodes: [
        { id: "a", type: "number", params: {} },
        { id: "m1", type: "number", params: {} },
        { id: "m2", type: "number", params: {} },
        { id: "z", type: "number", params: {} },
      ],
      wires: [wire("a", "m1"), wire("a", "m2"), wire("m1", "z"), wire("a", "z")],
    };
    const t = layoutGraph(tall);
    const under = clearanceUnder(t, t.get("a")!.x + BOX_W, t.get("z")!.x);
    const lowest = Math.max(t.get("m1")!.y, t.get("m2")!.y);
    expect(t.get("m2")!.y).toBeGreaterThan(t.get("m1")!.y);
    expect(under!).toBeGreaterThan(lowest + t.get("m2")!.h + PARAM_DY);
  });
});

describe("what is under the pointer", () => {
  const g: NodeGraph = {
    nodes: [
      { id: "a", type: "number", params: {} },
      { id: "b", type: "point", params: {} },
    ],
    wires: [],
  };
  const at = layoutGraph(g);
  const a = at.get("a")!;
  const b = at.get("b")!;

  it("finds a socket by its dot, and names which side it is", () => {
    const out = socketPoint(a, "out", 0);
    expect(hitTest(g, at, out)).toEqual({ kind: "socket", node: "a", socket: "value", side: "out" });
    const inn = socketPoint(b, "in", 1);
    expect(hitTest(g, at, inn)).toEqual({ kind: "socket", node: "b", socket: "y", side: "in" });
  });

  it("finds the body between the sockets", () => {
    expect(hitTest(g, at, { x: a.x + BOX_W / 2, y: a.y + 6 })).toEqual({ kind: "node", node: "a" });
  });

  it("finds nothing in the gap between two boxes", () => {
    expect(hitTest(g, at, { x: a.x + BOX_W / 2, y: a.y + a.h + 20 })).toBeNull();
    expect(hitTest(g, at, { x: a.x - 40, y: a.y })).toBeNull();
  });

  /**
   * ⚠⚠ The half of a socket dot that overlaps its own box.
   *
   * A dot straddles the edge, so testing boxes first would make the OUTER half
   * connect and the INNER half select — a control that works in one direction
   * only, and one a drafter would read as the drag "sometimes not taking".
   */
  it("⚠⚠ prefers a socket to the body it sits on top of", () => {
    const inn = socketPoint(b, "in", 0);
    const inside = { x: inn.x + SOCKET_R - 1, y: inn.y };
    // Genuinely over the box, so this is the conflict and not a near miss.
    expect(inside.x).toBeGreaterThan(b.x);
    expect(inside.x).toBeLessThan(b.x + BOX_W);
    expect(hitTest(g, at, inside)).toEqual({ kind: "socket", node: "b", socket: "x", side: "in" });
  });

  /**
   * ⚠⚠ Both directions, and the second one is the finding.
   *
   * Written first with only the LATER node's box over an earlier node's socket.
   * A one-loop version that returns a body hit unless it has already seen a
   * socket passes that — it happens to have seen the socket first — and loses
   * the socket whenever the covering box comes EARLIER in the list. One instance
   * is not a dimension: the mutant survived, and this is the case that kills it.
   */
  it("⚠⚠ prefers ANY node's socket to ANY node's body, whichever is found first", () => {
    const later = socketPoint(a, "out", 0);
    const overlapped = new Map(at);
    // `b`'s box (found second) laid over `a`'s dot (found first).
    overlapped.set("b", { x: later.x - BOX_W / 2, y: later.y - 10, h: b.h });
    expect(hitTest(g, overlapped, later)).toEqual({
      kind: "socket", node: "a", socket: "value", side: "out",
    });

    const earlier = socketPoint(b, "in", 0);
    const covered = new Map(at);
    // `a`'s box (found FIRST) laid over `b`'s dot (found second).
    covered.set("a", { x: earlier.x - BOX_W / 2, y: earlier.y - 10, h: a.h });
    expect(g.nodes[0].id).toBe("a");
    expect(hitTest(g, covered, earlier)).toEqual({
      kind: "socket", node: "b", socket: "x", side: "in",
    });
  });
});

describe("how tall a box is", () => {
  it("grows with the socket count, so every socket can be aimed at", () => {
    const one = boxHeight({ id: "x", type: "number", params: {} });
    const two = boxHeight({ id: "y", type: "point", params: {} });
    expect(two).toBeGreaterThan(one);
  });

  it("⚠ gives an UNKNOWN type a body anyway", () => {
    // It has no definition and so no sockets. A zero-height box is not a box,
    // and a node that round-trips from a newer version must still be visible —
    // §17.8's whole point is that it survives, and it cannot survive invisibly.
    const h = boxHeight({ id: "z", type: "voronoi", params: {} });
    expect(h).toBeGreaterThan(0);
    expect(socketsOf({ id: "z", type: "voronoi", params: {} }, { x: 0, y: 0, h })).toEqual([]);
  });
});

describe("⚠⚠ the pan term", () => {
  /**
   * A graph wider than the pane was unreachable until pan existed. The sign is
   * the whole risk: get it backwards and every hit test drifts by exactly how
   * far the drafter has scrolled, which reads as "the sockets stopped working"
   * and is invisible to anyone who has not panned.
   */
  it("subtracts, so a scrolled socket is still found where it is drawn", () => {
    const g: NodeGraph = { nodes: [{ id: "a", type: "number", params: {} }], wires: [] };
    const at = layoutGraph(g);
    const dot = socketPoint(at.get("a")!, "out", 0);
    const pan = { x: -160, y: 10 };
    const rect = { left: 24, top: 40 };
    // Where that dot ends up on screen once the graph has been panned.
    const onScreen = { x: dot.x + pan.x + rect.left, y: dot.y + pan.y + rect.top };
    expect(hitTest(g, at, paneToGraph(onScreen, rect, pan))).toEqual({
      kind: "socket", node: "a", socket: "value", side: "out",
    });
  });

  it("is not the identity — an unpanned reading of a panned pointer misses", () => {
    // The vacuity half: without this, a `paneToGraph` that ignored `pan`
    // entirely would pass the test above whenever the pan happened to be zero.
    const rect = { left: 0, top: 0 };
    expect(paneToGraph({ x: 100, y: 100 }, rect, { x: -160, y: 10 })).toEqual({ x: 260, y: 90 });
    expect(paneToGraph({ x: 100, y: 100 }, rect, { x: 0, y: 0 })).toEqual({ x: 100, y: 100 });
  });

  it("accounts for zoom alongside pan when converting client coordinates", () => {
    const rect = { left: 20, top: 30 };
    const pan = { x: 40, y: 50 };
    expect(paneToGraph({ x: 160, y: 180 }, rect, pan, 2)).toEqual({ x: 50, y: 50 });
  });
});

describe("zoom, fit, tidy layout & wire picking", () => {
  it("computes bounding box and centered fit viewport for a laid-out graph", () => {
    const g = graph(3, [wire("n1", "n2"), wire("n2", "n3")]);
    const at = derivedLayoutGraph(g);
    const bounds = graphBounds(at);
    expect(bounds).not.toBeNull();
    expect(bounds!.maxX).toBeGreaterThan(bounds!.minX);
    expect(bounds!.maxY).toBeGreaterThan(bounds!.minY);

    const fit = fitViewport(bounds, 800, 600);
    expect(fit.zoom).toBeGreaterThanOrEqual(0.35);
    expect(fit.zoom).toBeLessThanOrEqual(1.5);
    const cx = (bounds!.minX + bounds!.maxX) / 2;
    const cy = (bounds!.minY + bounds!.maxY) / 2;
    expect(cx * fit.zoom + fit.pan.x).toBeCloseTo(400, 6);
    expect(cy * fit.zoom + fit.pan.y).toBeCloseTo(300, 6);
  });

  it("picks an existing Bezier wire at its midpoint", () => {
    const g: NodeGraph = {
      nodes: [
        { id: "n1", type: "number", params: { value: 5 }, at: { x: 40, y: 40 } },
        { id: "n2", type: "circle", params: { radius: 2 }, at: { x: 280, y: 40 } },
      ],
      wires: [{ from: { node: "n1", socket: "value" }, to: { node: "n2", socket: "radius" } }],
    };
    const at = layoutGraph(g);
    const s1 = socketsOf(g.nodes[0]!, at.get("n1")!).find((s) => s.side === "out")!;
    const s2 = socketsOf(g.nodes[1]!, at.get("n2")!).find((s) => s.side === "in" && s.name === "radius")!;
    const [p0, p1, p2, p3] = wireControlPoints(at, s1, s2);
    const mid = {
      x: 0.125 * p0.x + 0.375 * p1.x + 0.375 * p2.x + 0.125 * p3.x,
      y: 0.125 * p0.y + 0.375 * p1.y + 0.375 * p2.y + 0.125 * p3.y,
    };
    expect(hitWire(g, at, mid, 6)).toEqual(g.wires[0]);
  });
});
