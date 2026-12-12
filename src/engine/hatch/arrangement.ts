import { lineLine } from "../geometry/intersect";
import { dist, type Point } from "../geometry/vec";
import type { Loop } from "./clip";

/**
 * The planar subdivision a pick-point hatch boundary is found in (spec.md §7.6).
 *
 * §7.6 states both the problem and the shape of the answer: "clicking inside an
 * enclosed area discovers the smallest closed loop containing that point... it is
 * a planar-subdivision problem — split every visible edge at its intersections,
 * then walk the face containing the click". This module is that, and nothing
 * else — it knows about segments and cycles, not about entities or hatches, so
 * the geometry can be checked without a drawing in the way.
 *
 * **It works on SEGMENTS, not curves.** Every input arrives already flattened by
 * the entity module's own `flatten`, which is what makes a hatched circle have
 * exactly the facets the circle is drawn with. A separate curve-aware
 * arrangement would be more accurate and would disagree with the outline it is
 * supposed to fill, which is the worse error.
 *
 * **Every cycle it returns is COUNTER-CLOCKWISE**, i.e. a bounded face. The
 * clockwise traversals — the same faces seen from outside, and the unbounded
 * face — are dropped, because "the smallest closed loop containing a point" is a
 * statement about bounded regions and keeping both orientations would double
 * every answer.
 */

export interface Segment {
  a: Point;
  b: Point;
}

/**
 * How near two points must be to become one node.
 *
 * This is §7.6's GAP TOLERANCE, and it is the same number for a reason worth
 * stating: "where boundary lines don't quite meet, a tolerance setting virtually
 * extends them to force a closed loop" and "two endpoints that are nearly the
 * same point are the same node" are the same operation seen from two ends. A
 * separate setting for each would let a drafter set them inconsistently and get
 * a boundary that closes at one corner and not the next.
 *
 * Zero is a legal value and means "the lines must actually meet".
 */
export const DEFAULT_GAP_TOLERANCE = 0;

/**
 * The floor under the weld distance, and NOT a gap tolerance.
 *
 * The two are different things and conflating them cost an afternoon. A gap
 * tolerance is about the DRAWING — walls a drafter did not quite join. This is
 * about the TESSELLATOR: a closed curve's flattened path ends where it began,
 * but `cos(2π)` is not `cos(0)`, so the two ends differ by about 1e-16 and a
 * weld at exactly zero leaves a circle as an OPEN chain of facets. It then walks
 * as a dangling edge — down and back, zero area, no face — and an island
 * silently disappears.
 *
 * So the floor exists to close curves that are already closed, and the drafter's
 * tolerance is layered on top of it. Absolute rather than scale-relative because
 * the arrangement has no scale to be relative to; at 1e-7 it is a tenth of a
 * micron in a millimetre drawing and still far above double-rounding noise on
 * coordinates in the millions.
 */
export const WELD_FLOOR = 1e-7;

/**
 * ⛔ **PINNED DEFECT — an absolute floor against a length-proportional error.**
 *
 * `WELD_FLOOR` is in drawing units; the error in a crossing computed along a
 * segment grows with that segment's LENGTH. Where they meet, two nodes that are
 * the same point fail to weld and a face silently disappears — measured to survive
 * at half-length 1e8, **vanish at 1e9, and return at 1e10**, so it is not a
 * threshold anything can guard with a comparison.
 *
 * ⚠ Nothing in Draft reaches it: ordinary geometry is unaffected at every
 * coordinate magnitude tried, up to 1e12. It needs a segment whose length dwarfs
 * what it crosses, and only §5.9's xline-as-boundary work would create one.
 *
 * ▶ `arrangementLongSegment.test.ts` holds the measurements and the reproduction.
 * **If that file starts failing, this was fixed** — delete it and this note.
 */

/**
 * Split every segment where it crosses another, and weld near-coincident
 * endpoints into shared nodes.
 *
 * O(n²) in the segment count, with a bounding-box reject first — which is what
 * makes it usable rather than fast. The caller caps the input, because the
 * honest failure for a drafter who clicked in the middle of a site plan is "too
 * much geometry here, select the boundary instead" rather than a frozen tab.
 */
export interface Arrangement {
  /** Welded node positions, indexed by node id. */
  nodes: Point[];
  /** Undirected edges as node-id pairs. No duplicates, no self-loops. */
  edges: [number, number][];
}

export function buildArrangement(
  segments: readonly Segment[],
  gap = DEFAULT_GAP_TOLERANCE,
): Arrangement {
  // 1. Every crossing parameter per segment, so each is cut once into all its
  //    pieces rather than repeatedly re-split.
  const cuts: number[][] = segments.map(() => []);
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    for (let j = i + 1; j < segments.length; j++) {
      const t = segments[j];
      // Bounding-box reject before the arithmetic: most pairs in a drawing are
      // nowhere near each other, and this is the inner loop of an O(n²).
      if (
        Math.min(s.a.x, s.b.x) > Math.max(t.a.x, t.b.x) ||
        Math.max(s.a.x, s.b.x) < Math.min(t.a.x, t.b.x) ||
        Math.min(s.a.y, s.b.y) > Math.max(t.a.y, t.b.y) ||
        Math.max(s.a.y, s.b.y) < Math.min(t.a.y, t.b.y)
      ) {
        continue;
      }
      const hit = lineLine(s.a, s.b, t.a, t.b);
      if (!hit) continue;
      // Interior crossings only. A hit AT an endpoint needs no cut — the weld
      // below is what joins those.
      //
      // This OVERLAPS the collapsed-piece drop further down, and a mutation pass
      // proved it: remove either one and everything still passes, remove both
      // and a face is lost. They are not the same guard, though. This one stops
      // the zero-length piece being GENERATED, at every shared corner in the
      // drawing, which is most of them; the other catches a piece that collapses
      // for any reason, including one shorter than the weld tolerance in the
      // middle of a segment, which this cannot see. Kept as a filter and a
      // guard rather than merged into one that is neither.
      if (hit.t1 > 1e-9 && hit.t1 < 1 - 1e-9) cuts[i].push(hit.t1);
      if (hit.t2 > 1e-9 && hit.t2 < 1 - 1e-9) cuts[j].push(hit.t2);
    }
  }

  // 2. Weld. A grid keyed by the tolerance turns "is there a node near here"
  //    into a lookup over nine buckets instead of a scan over every node.
  const nodes: Point[] = [];
  const buckets = new Map<string, number[]>();
  const weld = Math.max(gap, WELD_FLOOR);
  const cell = weld * 2;
  const key = (ix: number, iy: number) => `${ix},${iy}`;
  const nodeAt = (p: Point): number => {
    const ix = Math.floor(p.x / cell);
    const iy = Math.floor(p.y / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const n of buckets.get(key(ix + dx, iy + dy)) ?? []) {
          if (dist(nodes[n], p) <= weld) return n;
        }
      }
    }
    const id = nodes.length;
    nodes.push({ ...p });
    const k = key(ix, iy);
    const list = buckets.get(k);
    if (list) list.push(id);
    else buckets.set(k, [id]);
    return id;
  };

  // 3. Emit the pieces as edges between welded nodes.
  const edges: [number, number][] = [];
  const seen = new Set<string>();
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const ts = [0, ...cuts[i].sort((x, y) => x - y), 1];
    for (let k = 0; k + 1 < ts.length; k++) {
      const p = lerp(s.a, s.b, ts[k]);
      const q = lerp(s.a, s.b, ts[k + 1]);
      const u = nodeAt(p);
      const v = nodeAt(q);
      // A piece whose ends welded together has collapsed — it was shorter than
      // the gap tolerance. Dropping it is right: it cannot be part of a face
      // boundary, and keeping it would put a self-loop in the walk.
      if (u === v) continue;
      const id = u < v ? `${u}:${v}` : `${v}:${u}`;
      if (seen.has(id)) continue;
      seen.add(id);
      edges.push([u, v]);
    }
  }
  return { nodes, edges };
}

const lerp = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/**
 * Every bounded face of the arrangement, as a counter-clockwise loop.
 *
 * The walk is the standard one: from a directed edge, at its head node take the
 * next outgoing edge CLOCKWISE from the reversed incoming direction. That traces
 * the face lying to the LEFT of each directed edge, so a bounded face comes out
 * counter-clockwise and the unbounded one comes out clockwise — which is exactly
 * the test used to tell them apart, with no separate notion of "outside".
 *
 * Dangling edges (a line with a free end inside a region) are walked down and
 * back, contributing zero area and no spurious face. That falls out of the rule
 * rather than needing a special case: at a node with one edge, the only
 * clockwise choice is the way you came.
 */
export function faces(arr: Arrangement): Loop[] {
  const { nodes, edges } = arr;
  // Outgoing half-edges per node, sorted by angle — the sort is what makes
  // "next clockwise" a lookup rather than a search.
  const out: { to: number; angle: number; half: number }[][] = nodes.map(() => []);
  edges.forEach(([u, v], i) => {
    out[u].push({ to: v, angle: Math.atan2(nodes[v].y - nodes[u].y, nodes[v].x - nodes[u].x), half: i * 2 });
    out[v].push({ to: u, angle: Math.atan2(nodes[u].y - nodes[v].y, nodes[u].x - nodes[v].x), half: i * 2 + 1 });
  });
  for (const list of out) list.sort((a, b) => a.angle - b.angle);

  // Where each half-edge sits in its tail node's sorted ring, so the walk can
  // step to the neighbour without searching.
  const slot = new Map<number, { node: number; index: number }>();
  nodes.forEach((_, n) => out[n].forEach((e, i) => slot.set(e.half, { node: n, index: i })));

  const headOf = (half: number): number => (half % 2 === 0 ? edges[half >> 1][1] : edges[half >> 1][0]);
  const twin = (half: number): number => half ^ 1;

  const visited = new Set<number>();
  const loops: Loop[] = [];
  for (let start = 0; start < edges.length * 2; start++) {
    if (visited.has(start)) continue;
    const cycle: number[] = [];
    let half = start;
    // A cap, not a condition: a malformed arrangement must not spin forever, and
    // no genuine face has more half-edges than the arrangement has.
    for (let guard = 0; guard <= edges.length * 2; guard++) {
      if (visited.has(half)) break;
      visited.add(half);
      cycle.push(half);
      const back = twin(half);
      const at = slot.get(back)!;
      const ring = out[at.node];
      // One step CLOCKWISE from the way we came in.
      const next = ring[(at.index - 1 + ring.length) % ring.length];
      half = next.half;
      if (half === start) break;
    }
    const loop = cycle.map((h) => nodes[headOf(h)]);
    // Counter-clockwise means BOUNDED, by the left-of rule above. The clockwise
    // traversals are the same faces seen from outside plus the unbounded face,
    // and keeping them would double every answer.
    //
    // It also does the work a minimum-length check would: a cycle of one or two
    // half-edges is a dangling edge walked down and back, and its area is
    // exactly zero. There WAS such a check; a mutation pass showed it could not
    // change an answer, so it went rather than being tested around.
    if (signedArea(loop) > 0) loops.push(loop.map((p) => ({ ...p })));
  }
  return loops;
}

/** Twice the signed area — positive when the loop runs counter-clockwise. */
export function signedArea(loop: Loop): number {
  // ⚠⚠ About the loop's own first point. Raw shoelace multiplies two absolute
  // coordinates together, so past about 1e9 the products swamp the shape and this
  // returns exactly 0 -- losing the SIGN, which is the only thing it is used for.
  // See `layout.ts:loopArea` for the measurements; six accumulators in this
  // repository shared the defect.
  if (loop.length < 3) return 0;
  const o = loop[0];
  let sum = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    sum += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
  }
  return sum / 2;
}
