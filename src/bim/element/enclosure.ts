/**
 * Finding the walls that enclose a point (spec.md §6.1, §6.3, §9.1) — **Phase 4, slice 1.**
 *
 * **NEW in Build.** §6.1 says a floor is *"drawn as a boundary sketch on a level, **or picked
 * from bounding walls**"*; §6.3 says the same of a ceiling; §9.1's room *"is bounded by walls"*
 * and wants area and volume from exactly this loop.
 *
 * ⚠ **THREE SECTIONS ASK FOR THIS, SO IT LIVES ON ITS OWN.** Putting it in `floor.ts` would
 * mean a ceiling importing from floors and a room importing from either — and the first time
 * the loop-finding needed a fix it would be fixed for one of them. §9.1's *"a room that is not
 * fully enclosed is reported"* is the same computation returning null.
 *
 * ⚠ **It walks the PLANAR SUBDIVISION of the wall centre lines, rather than trying rectangles
 * or growing a region.** The face containing a point is a well-defined thing with a standard
 * traversal, and the alternatives all fail on the first L-shaped room: a bounding box is not a
 * boundary, and "the walls nearest the point" is not a loop.
 *
 * ⚠ **Centre lines, not wall faces.** A room's true boundary is the inner finish face, and
 * §9.1 will eventually want that for area. This returns the centre-line loop, which is the
 * topology; deriving the finish-face loop from it is a separate step and an honest one to defer
 * — a floor slab under a wall is usually drawn to the centre line anyway. **Stated so the area
 * a room reports is not quietly assumed to be the finished area.**
 */

import type { Point } from "../../engine/viewport/camera";
import type { ElementModel } from "./model";
import type { Element } from "./element";
import { JOIN_TOLERANCE } from "./join/junctions";

interface Node {
  readonly at: Point;
  readonly out: number[];
}

/** A directed half-edge: `from` → `to`, both node indices. */
interface HalfEdge {
  readonly from: number;
  readonly to: number;
  readonly angle: number;
  /** Which element drew it — §9.1 needs the wall to know how far to inset from it. */
  readonly elementId: string;
}

/**
 * Which elements count as bounding (§9.1: *"whether an element bounds is a parameter on the
 * element"*).
 *
 * ⚠ **Passed IN rather than decided here.** `enclosure.ts` knows about loops, not about what a
 * curtain wall is for — and §9.1's rule is a property of the element, which `room.ts` owns.
 * A floor picking its boundary passes nothing and gets every wall, which is §6.1's behaviour.
 */
export type BoundsPredicate = (element: Element) => boolean;

/** A loop, and which element drew each edge. */
export interface LoopEdges {
  readonly points: Point[];
  /** `walls[i]` drew the edge from `points[i]` to `points[i + 1]`. */
  readonly walls: string[];
}

function nodeKey(p: Point): string {
  // ⚠ Snapped to the join tolerance, so two walls that MEET share a node. Without this every
  // corner is two nodes a fraction apart and no loop ever closes — which looks exactly like a
  // room the user failed to draw properly.
  const q = Math.max(JOIN_TOLERANCE, 1e-6);
  return `${Math.round(p.x / q)},${Math.round(p.y / q)}`;
}

/** Is `p` inside the closed polygon? Ray casting, boundary excluded. */
export function pointInPolygon(p: Point, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    const straddles = a.y > p.y !== b.y > p.y;
    if (straddles && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function area(poly: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/**
 * The smallest closed loop of wall centre lines containing `at`, or null.
 *
 * ⚠ **Null is a real answer, not a failure** — §9.1 requires *"a room that is not fully
 * enclosed is reported"*, and the caller turns this into that report. Two quite different
 * situations produce it (the walls do not meet; the point is outside them) and the caller says
 * so, because a drafter needs to know which.
 */
export function enclosingLoop(
  model: ElementModel,
  at: Point,
  bounding?: BoundsPredicate,
): Point[] | null {
  return enclosingLoopEdges(model, at, bounding)?.points ?? null;
}

/**
 * The same walk, but saying which element drew each edge.
 *
 * ⚠ **§9.1 needs this and §6.1 does not**, which is why the simple signature stays: a room
 * measured to the *finish face* has to know how thick each bounding wall is, edge by edge, and
 * a floor picked from walls does not care.
 */
export function enclosingLoopEdges(
  model: ElementModel,
  at: Point,
  bounding?: BoundsPredicate,
): LoopEdges | null {
  const nodes: Node[] = [];
  const byKey = new Map<string, number>();
  const node = (p: Point): number => {
    const key = nodeKey(p);
    const found = byKey.get(key);
    if (found !== undefined) return found;
    const index = nodes.length;
    nodes.push({ at: { x: p.x, y: p.y }, out: [] });
    byKey.set(key, index);
    return index;
  };

  const edges: HalfEdge[] = [];
  const addEdge = (from: number, to: number, elementId: string): void => {
    if (from === to) return;
    const a = nodes[from].at;
    const b = nodes[to].at;
    nodes[from].out.push(edges.length);
    edges.push({ from, to, angle: Math.atan2(b.y - a.y, b.x - a.x), elementId });
  };

  const rawSegs: { a: Point; b: Point; elementId: string }[] = [];
  const candidateMap = new Map<string, Point>();
  const recordPt = (p: Point) => {
    const k = nodeKey(p);
    if (!candidateMap.has(k)) candidateMap.set(k, { x: p.x, y: p.y });
  };
  for (const wall of boundingElements(model, bounding)) {
    const loc = wall.location;
    if (!loc) continue;
    if (loc.kind === "line") {
      rawSegs.push({ a: loc.start, b: loc.end, elementId: wall.id });
      recordPt(loc.start);
      recordPt(loc.end);
    } else if (loc.kind === "arc" && loc.radius > 0 && Math.abs(loc.endAngle - loc.startAngle) > 1e-6) {
      const segs = Math.max(8, Math.ceil(Math.abs(loc.endAngle - loc.startAngle) / (Math.PI / 12)));
      let prev: Point = {
        x: loc.center.x + Math.cos(loc.startAngle) * loc.radius,
        y: loc.center.y + Math.sin(loc.startAngle) * loc.radius,
      };
      recordPt(prev);
      for (let s = 1; s <= segs; s += 1) {
        const theta = loc.startAngle + ((loc.endAngle - loc.startAngle) * s) / segs;
        const curr: Point = {
          x: loc.center.x + Math.cos(theta) * loc.radius,
          y: loc.center.y + Math.sin(theta) * loc.radius,
        };
        rawSegs.push({ a: prev, b: curr, elementId: wall.id });
        recordPt(curr);
        prev = curr;
      }
    }
  }
  // Split at crossing segments as well as T-junction endpoints so interior partitions form closed faces.
  for (let i = 0; i < rawSegs.length; i++) {
    const s1 = rawSegs[i]!;
    const dx1 = s1.b.x - s1.a.x;
    const dy1 = s1.b.y - s1.a.y;
    for (let j = i + 1; j < rawSegs.length; j++) {
      const s2 = rawSegs[j]!;
      const dx2 = s2.b.x - s2.a.x;
      const dy2 = s2.b.y - s2.a.y;
      const det = dx1 * dy2 - dy1 * dx2;
      if (Math.abs(det) <= 1e-9) continue;
      const ox = s2.a.x - s1.a.x;
      const oy = s2.a.y - s1.a.y;
      const t = (ox * dy2 - oy * dx2) / det;
      const u = (ox * dy1 - oy * dx1) / det;
      if (t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6) {
        recordPt({ x: s1.a.x + t * dx1, y: s1.a.y + t * dy1 });
      }
    }
  }
  const splitTol = Math.max(JOIN_TOLERANCE, 1e-3);
  const candidatePts = [...candidateMap.values()];
  for (const seg of rawSegs) {
    const dx = seg.b.x - seg.a.x;
    const dy = seg.b.y - seg.a.y;
    const lenSq = dx * dx + dy * dy;
    const len = Math.sqrt(lenSq);
    if (!(len > splitTol)) continue;
    const stops: { t: number; idx: number }[] = [
      { t: 0, idx: node(seg.a) },
      { t: 1, idx: node(seg.b) },
    ];
    for (const p of candidatePts) {
      const t = ((p.x - seg.a.x) * dx + (p.y - seg.a.y) * dy) / lenSq;
      if (t * len <= splitTol || (1 - t) * len <= splitTol) continue;
      const perpDist = Math.abs((p.x - seg.a.x) * dy - (p.y - seg.a.y) * dx) / len;
      if (perpDist <= splitTol) {
        stops.push({ t, idx: node(p) });
      }
    }
    stops.sort((x, y) => x.t - y.t);
    for (let k = 0; k + 1 < stops.length; k++) {
      const from = stops[k]!.idx;
      const to = stops[k + 1]!.idx;
      if (from === to) continue;
      addEdge(from, to, seg.elementId);
      addEdge(to, from, seg.elementId);
    }
  }
  if (!edges.length) return null;

  // Around each node, the outgoing edges sorted by angle — the traversal needs the ordering.
  for (const n of nodes) n.out.sort((x, y) => edges[x].angle - edges[y].angle);

  const twinOf = (e: number): number =>
    edges.findIndex((o, i) => i !== e && o.from === edges[e].to && o.to === edges[e].from);

  const visited = new Set<number>();
  let best: { loop: Point[]; walls: string[]; size: number } | null = null;

  for (let start = 0; start < edges.length; start++) {
    if (visited.has(start)) continue;
    const loopEdges: number[] = [];
    let e = start;
    // Walk the face. At each node, take the next edge CLOCKWISE from the one we came back
    // along — the standard planar-face traversal, which enumerates every face exactly once.
    for (let guard = 0; guard <= edges.length * 2; guard++) {
      if (visited.has(e)) break;
      visited.add(e);
      loopEdges.push(e);
      const twin = twinOf(e);
      if (twin < 0) break;
      const around = nodes[edges[e].to].out;
      const pos = around.indexOf(twin);
      if (pos < 0) break;
      e = around[(pos - 1 + around.length) % around.length];
      if (e === start) break;
    }
    if (loopEdges.length < 3) continue;
    if (edges[loopEdges[loopEdges.length - 1]].to !== edges[loopEdges[0]].from) continue;

    const loop = loopEdges.map((i) => nodes[edges[i].from].at);
    const walls = loopEdges.map((i) => edges[i].elementId);
    const size = Math.abs(area(loop));
    if (size < 1e-6) continue;
    if (!pointInPolygon(at, loop)) continue;
    // ⚠ The SMALLEST containing face. The outer face contains the point too — by walking the
    // whole thing the wrong way round — and picking it would make a floor swallow the building.
    if (!best || size < best.size) best = { loop, walls, size };
  }

  if (!best) return null;
  if (area(best.loop) >= 0) return { points: best.loop, walls: best.walls };
  // ⚠ Reversing the POINTS must reverse the wall labels the same way, or every edge would be
  // measured against the thickness of a different wall. The offset is because edge `i` runs
  // from point `i`: after reversal that edge is the one that used to precede point `i`.
  const points = [...best.loop].reverse();
  const walls = points.map(
    (_, i) => best.walls[(best.walls.length - 1 - i + best.walls.length - 1) % best.walls.length],
  );
  return { points, walls };
}

function boundingElements(model: ElementModel, bounding?: BoundsPredicate) {
  const walls = model.elementsOfCategory("wall");
  if (!bounding) return walls;
  // ⚠ Every category is offered to the predicate, not just walls — §9.1 names curtain walls
  // and low partitions, and a predicate that never sees them cannot include them.
  return model.elements().filter((e) => (e.location?.kind === "line" || e.location?.kind === "arc") && bounding(e));
}

/**
 * Wall ends that stop in mid-air, nearest to `at` first (§9.1's *"showing where the gap is"*).
 *
 * ⚠ **A HEURISTIC, and worth naming as one.** A dangling end — a node with exactly one edge —
 * is where a wall run stops, and an unenclosed room almost always has one nearby. It is not a
 * proof of where the leak is: two walls that cross without meeting leave no dangling end at
 * all. But a report that says only *"not enclosed"* leaves the drafter hunting a whole plan for
 * a 2 mm miss, and §9.1 asks for the marker to be **at the gap**.
 */
export function wallGaps(model: ElementModel, at: Point, bounding?: BoundsPredicate): Point[] {
  const degree = new Map<string, { at: Point; n: number }>();
  for (const wall of boundingElements(model, bounding)) {
    const loc = wall.location;
    if (!loc) continue;
    const pts: Point[] =
      loc.kind === "line"
        ? [loc.start, loc.end]
        : loc.kind === "arc"
          ? [
              {
                x: loc.center.x + Math.cos(loc.startAngle) * loc.radius,
                y: loc.center.y + Math.sin(loc.startAngle) * loc.radius,
              },
              {
                x: loc.center.x + Math.cos(loc.endAngle) * loc.radius,
                y: loc.center.y + Math.sin(loc.endAngle) * loc.radius,
              },
            ]
          : [];
    for (const p of pts) {
      const key = nodeKey(p);
      const found = degree.get(key);
      if (found) found.n += 1;
      else degree.set(key, { at: { x: p.x, y: p.y }, n: 1 });
    }
  }
  return [...degree.values()]
    .filter((d) => d.n === 1)
    .map((d) => d.at)
    .sort((p, q) => Math.hypot(p.x - at.x, p.y - at.y) - Math.hypot(q.x - at.x, q.y - at.y));
}

/**
 * Move every edge of a counter-clockwise loop inward by its own distance (§9.1's boundary rule).
 *
 * ⚠ **Per-edge distances, because the walls differ.** A room with a 300 mm external wall and a
 * 100 mm partition insets differently on those two sides, and a single offset would put the
 * finish face in the wrong place on one of them.
 *
 * ⚠ **The inward direction is asserted by a TEST, not by this comment.** For a counter-clockwise
 * loop the interior is to the left of travel, so the inward normal of `(dx, dy)` is `(-dy, dx)`
 * — and that is exactly the kind of claim that reads fine and ships upside down. `room.test.ts`
 * pins it against a known rectangle's area.
 *
 * Returns null when the inset eats the room, which is a real answer for a 100 mm cupboard drawn
 * between two 300 mm walls.
 */
export function insetLoop(points: readonly Point[], distances: readonly number[]): Point[] | null {
  const n = points.length;
  if (n < 3) return null;
  const lines: { p: Point; d: Point }[] = [];
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-9) return null;
    const d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const inward = { x: -d.y, y: d.x };
    const off = distances[i] ?? 0;
    lines.push({ p: { x: a.x + inward.x * off, y: a.y + inward.y * off }, d });
  }

  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const prev = lines[(i - 1 + n) % n];
    const cur = lines[i];
    const cross = prev.d.x * cur.d.y - prev.d.y * cur.d.x;
    // Parallel consecutive edges — collinear after the inset, so the corner is just the point.
    if (Math.abs(cross) < 1e-12) {
      out.push({ ...cur.p });
      continue;
    }
    const t =
      ((cur.p.x - prev.p.x) * cur.d.y - (cur.p.y - prev.p.y) * cur.d.x) / cross;
    out.push({ x: prev.p.x + prev.d.x * t, y: prev.p.y + prev.d.y * t });
  }

  // ⚠ **A COLLAPSED INSET IS DETECTED PER EDGE, NOT BY THE WINDING** — and the winding check
  // was what the first version used. It does not work: over-inset a rectangle and it inverts in
  // BOTH axes, which flips the winding twice and leaves the area cheerfully positive. A 100 mm
  // cupboard between two 300 mm walls came out as a valid 40,000 mm² room.
  //
  // An edge that has collapsed through the shape points the OTHER WAY from the edge it came
  // from, which is local, cheap and true regardless of how many axes inverted.
  for (let i = 0; i < n; i++) {
    const a = out[i];
    const b = out[(i + 1) % n];
    if ((b.x - a.x) * lines[i].d.x + (b.y - a.y) * lines[i].d.y <= 0) return null;
  }
  return area(out) > 1e-6 ? out : null;
}
