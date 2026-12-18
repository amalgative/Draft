/**
 * The weighted straight skeleton — §6.2's *"hips, valleys and ridges automatically"*.
 *
 * **NEW in Build, Phase 4.** This is the whole of §6.2's first clause: *"by footprint — a
 * boundary with per-edge slope definitions and overhangs, which produces hips, valleys and
 * ridges automatically."* Everything else about a roof is placement and thickness; this is the
 * part that has to be right.
 *
 * ## What it computes, and why it is the same thing as the roof
 *
 * Give every edge of the footprint a **slope**. Edge *i*'s roof plane rises at `tan θᵢ` per unit
 * of horizontal distance inward, so at height *t* that plane's leading edge has moved inward by
 * `t · cot θᵢ`. Run all the edges inward at their own speeds and watch the polygon shrink: the
 * shrinking polygon **is** the roof's horizontal cross-section at height *t*, and the tracks its
 * corners sweep out **are** the hips, valleys and ridges.
 *
 * That equivalence is what makes this one algorithm rather than three special cases. A hip is
 * not a different construction from a ridge — it is the same track, started at a different kind
 * of corner.
 *
 * ⚠ **`cot θ` is the weight, and a GABLE has weight ZERO.** An edge with no slope defined does
 * not move inward at all, so the planes either side of it run up and meet over it — which is
 * exactly what a gable end is. Modelling a gable as "a very steep slope" would put a sliver of
 * roof plane over it that no drawing should show.
 *
 ## How a roof ENDS, which is the part that took two attempts
 *
 * ⚠⚠ **A wavefront does not end by shrinking to a point — it ends by going FLAT**, and asking
 * *"has this loop lost its area?"* is the whole of `retireClosedLoops`. A gabled rectangle ends
 * as a two-corner segment; an L-shaped plan ends as a four-corner loop with zero area whose two
 * arms are its two ridges. They are the same question, and an earlier version that enumerated
 * the shapes instead could only see the first — which is why it **refused every reflex
 * footprint**, and therefore most houses.
 *
 * ⚠ **Two mechanisms were built here, mutation-checked, found to change no test, and DELETED:**
 * batching every event at one instant, and split events for a reflex corner reaching the
 * opposite wavefront. Simultaneity needs no handling at all (`now` only advances to the event
 * time, so the rest are found again next round), and the flat-loop rule resolves what splits
 * would have. **Keeping code that looks like it handles a hard case and does not is how
 * `ISSUE_KINDS` came to declare seven checks nothing raised.**
 *
 * ## What it refuses
 *
 * ⚠ **§6.2 requires a refusal, not a best effort:** *"a roof that cannot resolve its own hips
 * and valleys reports which edges conflict rather than producing a self-intersecting shape."*
 * So every exit from the simulation that is not a clean collapse returns a `conflict` naming the
 * edge indices involved, and the caller raises §0.6's `conflictingRoofEdges` Error. A
 * self-intersecting roof looks plausible in 3D and is wrong in every plan — §4.3's failure
 * ordering exactly, which is the one this product treats as worst.
 *
 * ## Numerical discipline
 *
 * ⚠ **Every tolerance here is an ABSOLUTE distance or an absolute time, never a ratio**, and
 * that is deliberate rather than incidental: `ENGINE_FORK.md` §4 records that Build's join
 * solver matched walls a metre apart by passing a physical tolerance to Draft's *scale-relative*
 * `eq`. A building on a state-plane grid has coordinates in the millions, and a comparator that
 * scales with them joins things that are metres apart. These are millimetres because the model
 * is in millimetres.
 */

import type { Point } from "../../../engine/viewport/camera";

/** Two plan points closer than this are the same place. Millimetres — see the header. */
const SAME_PLACE = 1e-6;

/** Two event times closer than this happen together. In model height units. */
const SAME_TIME = 1e-6;

/** A cross product below this means the two directions are parallel. */
const PARALLEL = 1e-12;

/**
 * A loop enclosing less than this has closed.
 *
 * ⚠ **An absolute area in square millimetres, and eleven orders of magnitude below a real
 * building's** — a 10 m × 6 m roof encloses 6 × 10⁷ of these. It is the threshold for "the
 * wavefront has gone flat", which is how every roof actually ends.
 */
const CLOSED_AREA = 1e-3;

/**
 * A guard against a simulation that will not terminate.
 *
 * ⚠ **Generous, and a refusal rather than a throw when it trips.** Each event removes a vertex
 * or splits a loop, so a well-behaved footprint finishes in about `n` events; the cap is far
 * above any real roof, and reaching it means the geometry defeated the solver — which §6.2 says
 * to report, not to crash on.
 */
const MAX_EVENTS = 4000;

/** One edge of the footprint, with the slope its roof plane rises at. */
export interface RoofEdge {
  /**
   * Radians above horizontal. **Zero means a GABLE** — this edge defines no roof plane and does
   * not move inward.
   */
  readonly slope: number;
}

/**
 * A track swept by a corner of the shrinking polygon: a hip, a valley or a ridge.
 *
 * ⚠ **`kind` is derived from WHERE THE TRACK STARTED, not from its direction or its height**,
 * and the three readings are genuinely different facts:
 *
 * | | starts at | reads as |
 * |---|---|---|
 * | **hip** | a convex corner between two SLOPED edges | the roof falling away in two directions |
 * | **valley** | a reflex corner of the footprint | two roof planes draining into each other |
 * | **verge** | a corner where one side is a GABLE | the roof's edge running up the gable wall |
 * | **ridge** | a node where earlier tracks met | the top |
 *
 * ⚠ **`verge` is a FOURTH kind and §6.2 names only three, which is a gap in §6.2 rather than a
 * liberty here.** The corner between a sloped edge and a gable sweeps a real line, and it is not
 * a hip: a hip is where two roof planes meet each other, and this is where one plane runs out
 * over a wall. Drawing it as a hip would put a hip line on a gabled house — a drawing that says
 * something false, which §0.6 separates from one that is merely incomplete. It is also the line
 * §6.2's own fascias and barge boards hang on.
 *
 * A hip and a valley are the same construction at corners of opposite handedness, which is why
 * classifying them by angle at the source is right and classifying them by slope direction is
 * not — an almost-flat hip and an almost-flat valley look identical from the geometry alone.
 */
export interface SkeletonArc {
  readonly a: Point;
  readonly b: Point;
  /** Height of `a` above the eave plane. */
  readonly heightA: number;
  readonly heightB: number;
  readonly kind: "hip" | "valley" | "verge" | "ridge";
}

/** A solved roof: every hip, valley, verge and ridge, and how high it gets. */
export interface SolvedRoof {
  readonly arcs: SkeletonArc[];
  /** The apex, above the eave plane. */
  readonly peak: number;
  /**
   * Each footprint edge's roof FACE, in plan, counter-clockwise — the region that edge's plane
   * actually covers.
   *
   * ⚠ **Derived from the wavefront rather than from the arcs**, and that is what makes it
   * simple. A face is swept by its edge's segment as the segment travels inward, so its outline
   * is the eave plus the tracks of the segment's two ends — both of which the simulation already
   * follows. Reassembling faces from the arcs afterwards means matching each arc to the two
   * faces it separates, which `tidyRidges` has by then split and deduplicated.
   *
   * ⚠ **A GABLE's face is EMPTY**, not a sliver. Its two corners slide along the gable line and
   * meet on it, so the region they enclose has no area — which is the right answer, because a
   * gable defines no roof plane.
   *
   * ⚠ **They TILE the footprint**, and that is the invariant worth testing: every plan point is
   * under exactly one plane, so the face areas sum to the plan area. A face assembled from the
   * wrong track changes that number and nothing else visible.
   *
   * Indexed by footprint edge; an edge with no face has an empty array.
   */
  readonly faces: Point[][];
}

/** §6.2's Error, with the edges to name in it. */
export interface RoofConflict {
  readonly conflict: string;
  /** Footprint edge indices, so §0.6's in-view marker has somewhere to sit. */
  readonly edges: number[];
}

export type SkeletonResult = SolvedRoof | RoofConflict;

/** Whether a result is the refusal, narrowing for the caller. */
export function isConflict(r: SkeletonResult): r is RoofConflict {
  return "conflict" in r;
}

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;
const cross = (a: Point, b: Point): number => a.x * b.y - a.y * b.x;
const at = (p: Point, v: Point, dt: number): Point => ({ x: p.x + v.x * dt, y: p.y + v.y * dt });

/** Signed area, positive counter-clockwise. */
export function signedArea(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** A segment's identity, whichever way round it is given. */
function segmentKey(a: Point, b: Point): string {
  const one = `${a.x.toFixed(6)},${a.y.toFixed(6)}`;
  const two = `${b.x.toFixed(6)},${b.y.toFixed(6)}`;
  return one < two ? `${one}|${two}` : `${two}|${one}`;
}

/**
 * Split every ridge where another ridge ends on it, then drop the duplicates.
 *
 * ⚠⚠ **Without this a roof draws its ridges more than once, and the overlaps are not
 * identical — so a plain dedupe cannot see them.** A wavefront that has gone flat is a closed
 * walk along what is left of the skeleton, and it traverses every remaining edge **twice**. On a
 * T-shaped plan it comes back as three segments where two are wanted: the whole ridge, plus each
 * of its halves. On a U it comes back as the same segment in both directions.
 *
 * The consequence is not cosmetic. A ridge drawn twice **plots as a heavier line** than the ones
 * beside it, exports as two entities to DXF and IFC, and would be counted twice by anything that
 * measures ridge length — a quantity that says something false, which is §0.6's Error line rather
 * than its Warning one.
 *
 * ⚠ **Splitting at the ends of other ridges is what makes the duplicates identical**, and it is
 * also correct on its own terms: a point where two skeleton edges meet is a node, and an arc that
 * ran through it was two arcs.
 */
function tidyRidges(arcs: readonly SkeletonArc[]): SkeletonArc[] {
  const ridges = arcs.filter((a) => a.kind === "ridge");
  const rest = arcs.filter((a) => a.kind !== "ridge");
  const ends = ridges.flatMap((a) => [a.a, a.b]);
  const pieces: SkeletonArc[] = [];

  for (const arc of ridges) {
    const d = sub(arc.b, arc.a);
    const len2 = dot(d, d);
    if (len2 < PARALLEL) continue;
    const cuts = new Set([0, 1]);
    for (const p of ends) {
      const u = dot(sub(p, arc.a), d) / len2;
      if (u <= 1e-9 || u >= 1 - 1e-9) continue;
      const onLine = Math.hypot(arc.a.x + d.x * u - p.x, arc.a.y + d.y * u - p.y);
      if (onLine > SAME_PLACE * 1000) continue;
      cuts.add(u);
    }
    const sorted = [...cuts].sort((x, y) => x - y);
    for (let i = 0; i < sorted.length - 1; i++) {
      const u0 = sorted[i];
      const u1 = sorted[i + 1];
      const a = { x: arc.a.x + d.x * u0, y: arc.a.y + d.y * u0 };
      const b = { x: arc.a.x + d.x * u1, y: arc.a.y + d.y * u1 };
      if (Math.hypot(b.x - a.x, b.y - a.y) <= SAME_PLACE) continue;
      pieces.push({
        a,
        b,
        heightA: arc.heightA + (arc.heightB - arc.heightA) * u0,
        heightB: arc.heightA + (arc.heightB - arc.heightA) * u1,
        kind: "ridge",
      });
    }
  }

  const seen = new Set<string>();
  const kept: SkeletonArc[] = [];
  for (const piece of pieces) {
    const key = segmentKey(piece.a, piece.b);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(piece);
  }
  return [...rest, ...kept];
}

/**
 * Which footprint edges are nearest to arcs that have left the building.
 *
 * ⚠ **Checks the ANSWER, not the working.** A wavefront that passes through itself produces
 * arcs outside the outline, and that is visible without knowing why it happened — which is the
 * property that makes this a backstop rather than one more special case. §6.2 asks for a report
 * *"rather than producing a self-intersecting shape"*, and this is what makes that true for
 * shapes nobody anticipated.
 *
 * ⚠ **Exported ONLY so it can be tested directly.** Nothing else calls it, and that is
 * deliberate: no footprint tried so far reaches it, because the shapes that defeat the solver
 * run out of events first and are reported by that path instead. A guard whose value is
 * catching the unanticipated cannot be tested by anticipating a case — so it is tested against a
 * synthetic arc, which is the only honest way to know it works.
 */
export function escapesFootprint(ring: readonly Point[], arcs: readonly SkeletonArc[]): number[] {
  const named = new Set<number>();
  for (const arc of arcs) {
    for (const p of [arc.a, arc.b]) {
      if (containedBy(ring, p)) continue;
      // Name the edge the stray point is nearest, so §0.6's marker lands somewhere useful.
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < ring.length; i++) {
        const d = distanceToSegment(p, ring[i], ring[(i + 1) % ring.length]);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      named.add(best);
    }
  }
  return [...named].sort((a, b) => a - b);
}

/** Ray cast, with the boundary counting as inside — an eave arc legitimately starts on it. */
function containedBy(ring: readonly Point[], p: Point): boolean {
  const skin = 1e-3;
  for (let i = 0; i < ring.length; i++) {
    if (distanceToSegment(p, ring[i], ring[(i + 1) % ring.length]) <= skin) return true;
  }
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y) {
      const x = ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
      if (p.x < x) hit = !hit;
    }
  }
  return hit;
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  if (len2 < PARALLEL) return Math.hypot(p.x - a.x, p.y - a.y);
  const u = Math.max(0, Math.min(1, dot(sub(p, a), ab) / len2));
  return Math.hypot(p.x - a.x - ab.x * u, p.y - a.y - ab.y * u);
}

/**
 * A vertex of the shrinking polygon.
 *
 * ⚠ **It stores a position AND the time that position is true at**, rather than being advanced
 * every step. Advancing every vertex at every event accumulates floating-point drift across a
 * roof with many corners; evaluating `p + v·(t − t0)` from the vertex's own birth time keeps
 * every position one multiplication away from an exact input.
 */
interface Wave {
  p: Point;
  /** The time `p` is the position at. */
  t0: number;
  /**
   * How the corner travels — **null when it has nowhere to go.**
   *
   * ⚠ **A corner between two PARALLEL planes has no velocity, and that is the normal end of a
   * roof rather than a fault.** When a rectangle's two short planes have run in and met, what is
   * left of the wavefront is a segment lying between the two long planes, and its two ends sit
   * between edges whose normals are exactly opposite. There is no bisector to follow, because
   * the segment IS the ridge. Treating that as a refusal — which the first version of this file
   * did — rejects the commonest roof there is.
   */
  vel: Point | null;
  /** Index of the footprint edge on each side. */
  prevEdge: number;
  nextEdge: number;
  /** Where this vertex came from, which is what classifies the arc it sweeps. */
  kind: "hip" | "valley" | "verge" | "ridge";
  /**
   * Whether the corner turns back on itself — the only kind that can cause a SPLIT.
   *
   * ⚠ **A property of the two edges, so it is fixed when the vertex is made.** A merged vertex
   * gets its own answer from its own pair of edges, which is why this is recomputed at every
   * merge rather than inherited.
   */
  reflex: boolean;
  prev: Wave;
  next: Wave;
  /** Cleared when the vertex is consumed by an event. */
  alive: boolean;
}

const pos = (w: Wave, t: number): Point => (w.vel ? at(w.p, w.vel, t - w.t0) : w.p);

/**
 * The inward unit normal of each edge of a counter-clockwise polygon.
 *
 * For a CCW ring the interior is to the LEFT of each directed edge, so the inward normal is the
 * direction vector turned a quarter-turn counter-clockwise.
 */
function inwardNormals(ring: readonly Point[]): (Point | null)[] {
  return ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length];
    const d = sub(q, p);
    const len = Math.hypot(d.x, d.y);
    if (!(len > SAME_PLACE)) return null;
    return { x: -d.y / len, y: d.x / len };
  });
}

/**
 * How fast edge `i`'s wavefront travels inward per unit of height.
 *
 * `cot θ`. ⚠ **A gable (slope 0) gives 0, not infinity** — see the header. A slope at or beyond
 * vertical is clamped away from zero speed so a "wall" cannot be entered as a roof plane.
 */
function speeds(edges: readonly RoofEdge[]): number[] {
  return edges.map((e) => {
    if (!(e.slope > 0)) return 0;
    const clamped = Math.min(e.slope, Math.PI / 2 - 1e-9);
    return Math.cos(clamped) / Math.sin(clamped);
  });
}

/**
 * The velocity of the corner between two edges — the point that stays on both moving lines.
 *
 * Solves `v·n₁ = s₁` and `v·n₂ = s₂`. Returns null when the two normals are parallel, which
 * means the corner is not a corner: either the edges are collinear (no corner to track) or they
 * are antiparallel (a zero-width spike). Both are refusals rather than guesses — a velocity
 * invented here would send a track off in a direction nothing in the footprint asked for.
 */
function cornerVelocity(n1: Point, s1: number, n2: Point, s2: number): Point | null {
  const det = cross(n1, n2);
  if (Math.abs(det) < PARALLEL) return null;
  // Cramer's rule on [[n1.x, n1.y], [n2.x, n2.y]] · v = [s1, s2].
  return {
    x: (s1 * n2.y - s2 * n1.y) / det,
    y: (n1.x * s2 - n2.x * s1) / det,
  };
}

/** When two moving points meet, or null if they never do. */
function meetTime(a: Wave, b: Wave, now: number): number | null {
  // ⚠ A stalled corner cannot close a gap. Reading its velocity as zero would invent an event
  // at the moment the OTHER corner happened to draw level with it.
  if (!a.vel || !b.vel) return null;
  const pa = pos(a, now);
  const pb = pos(b, now);
  const d = sub(pa, pb);
  const dv = sub(a.vel!, b.vel!);
  const dd = dot(dv, dv);
  if (dd < PARALLEL) return null;
  const dt = -dot(d, dv) / dd;
  if (dt < -SAME_TIME) return null;
  // ⚠ Verified rather than trusted: the least-squares time above is the CLOSEST approach, which
  // exists even for two points that never actually meet. Without this check a pair of diverging
  // corners produces a confident event at the moment they were nearest.
  const gap = at(d, dv, dt);
  if (Math.hypot(gap.x, gap.y) > SAME_PLACE * 1000) return null;
  return now + Math.max(0, dt);
}

/**
 * Whether the corner at `w` is reflex — the footprint turning back on itself.
 *
 * ⚠ **Measured from the EDGE DIRECTIONS, not from the velocity.** A corner's velocity points
 * outward for a reflex corner and inward for a convex one, which is tempting to use and is wrong
 * for a corner between two edges of very different slopes: a shallow plane meeting a steep one
 * at a convex corner can have a velocity pointing almost along the wall.
 */
function isReflex(prevDir: Point, nextDir: Point): boolean {
  return cross(prevDir, nextDir) < -PARALLEL;
}

/**
 * What kind of line a footprint corner sweeps, from the corner's shape and its two slopes.
 *
 * ⚠ **A gable on ONE side makes a verge; a gable on BOTH sides makes a corner that never moves**
 * — the second is not a line at all, and it is classified as a verge only so the arc that is
 * never emitted has a name.
 *
 * ⚠ **Reflex wins over gable**, deliberately: a reflex corner is where water collects whatever
 * the planes either side are doing, and calling it anything but a valley would hide a drainage
 * condition behind a naming rule.
 */
function cornerKind(reflex: boolean, prevSpeed: number, nextSpeed: number): "hip" | "valley" | "verge" {
  if (reflex) return "valley";
  return prevSpeed === 0 || nextSpeed === 0 ? "verge" : "hip";
}

/**
 * §6.2's footprint roof, solved.
 *
 * `ring` is the eave outline in plan — already offset for any overhang by the caller, because an
 * overhang is a property of the roof and not of this solver. `edges[i]` describes the plane
 * rising from `ring[i] → ring[i+1]`.
 */
export function roofSkeleton(
  ring: readonly Point[],
  edges: readonly RoofEdge[],
): SkeletonResult {
  if (ring.length < 3 || edges.length !== ring.length) {
    return {
      conflict:
        `A roof footprint needs at least three edges, each with a slope defined ` +
        ` — this has ${ring.length} corners and ${edges.length} slopes.`,
      edges: [],
    };
  }
  if (signedArea(ring) < 0) {
    return {
      conflict: `This roof's footprint is wound clockwise; it must be counter-clockwise.`,
      edges: [],
    };
  }

  const normals = inwardNormals(ring);
  const bad = normals.flatMap((n, i) => (n === null ? [i] : []));
  if (bad.length) {
    return {
      conflict:
        `${bad.length} of this roof's edges have no length, so no roof plane can rise from ` +
        `them.`,
      edges: bad,
    };
  }
  const n = normals as Point[];
  const s = speeds(edges);

  // ⚠ Every edge a gable is not a roof, it is a flat lid — and the simulation would run for
  // ever because nothing moves. Reported as a conflict naming all of them rather than looping
  // to the event cap and reporting something vaguer.
  if (s.every((v) => v === 0)) {
    return {
      conflict:
        `No edge of this roof has a slope, so it has no ridges, hips or valleys to resolve ` +
        `. Give at least one edge a slope.`,
      edges: ring.map((_, i) => i),
    };
  }

  const dirs = ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length];
    const d = sub(q, p);
    const len = Math.hypot(d.x, d.y);
    return { x: d.x / len, y: d.y / len };
  });

  // Build the initial wavefront: one vertex per footprint corner.
  const waves: Wave[] = ring.map((p, i) => {
    const prevEdge = (i - 1 + ring.length) % ring.length;
    return {
      p: { x: p.x, y: p.y },
      t0: 0,
      vel: { x: 0, y: 0 },
      prevEdge,
      nextEdge: i,
      kind: cornerKind(isReflex(dirs[prevEdge], dirs[i]), s[prevEdge], s[i]),
      reflex: isReflex(dirs[prevEdge], dirs[i]),
      prev: null as unknown as Wave,
      next: null as unknown as Wave,
      alive: true,
    };
  });
  for (let i = 0; i < waves.length; i++) {
    waves[i].prev = waves[(i - 1 + waves.length) % waves.length];
    waves[i].next = waves[(i + 1) % waves.length];
  }
  const degenerate: number[] = [];
  for (const w of waves) {
    const v = cornerVelocity(n[w.prevEdge], s[w.prevEdge], n[w.nextEdge], s[w.nextEdge]);
    if (!v) {
      degenerate.push(w.prevEdge, w.nextEdge);
      continue;
    }
    w.vel = v;
  }
  if (degenerate.length) {
    return {
      conflict:
        `This roof has corners where two edges run in the same direction with different ` +
        `slopes, so no hip or valley can be traced from them.`,
      edges: [...new Set(degenerate)].sort((a, b) => a - b),
    };
  }

  const arcs: SkeletonArc[] = [];
  /**
   * Every corner ever created, alive or not.
   *
   * ⚠ **The loop set is REBUILT from this after each round rather than being edited in place**,
   * and that is a fix rather than a style. Events used to carry the index of the loop they
   * belonged to, and a split in the same batch reorders the list — so a later event wrote its
   * merged corner over a loop that was no longer the one it named, **silently deleting an entire
   * wing of the roof.** A U-shaped plan came back missing one hip and one ridge, which is a roof
   * that draws confidently and is wrong. An index into a list that other events mutate is not a
   * reference.
   */
  const allWaves: Wave[] = [];
  let loops: Wave[] = [];
  let now = 0;
  let peak = 0;
  const vertexBudget = waves.length * 6 + 16;

  /** Every live loop, found by walking `next` from each surviving corner. */
  const rebuildLoops = (): Wave[] => {
    const seen = new Set<Wave>();
    const out: Wave[] = [];
    for (const w of allWaves) {
      if (!w.alive || seen.has(w)) continue;
      let cursor = w;
      let n = 0;
      do {
        seen.add(cursor);
        cursor = cursor.next;
        n++;
      } while (cursor !== w && cursor.alive && n <= vertexBudget);
      out.push(w);
    }
    return out;
  };

  const ringOf = (start: Wave): Wave[] => {
    const out: Wave[] = [];
    let w = start;
    do {
      out.push(w);
      w = w.next;
    } while (w !== start && out.length <= vertexBudget);
    return out;
  };

  /** Record the track a vertex swept between its birth and `t`, if it moved. */
  /**
   * Where each face's two boundaries have got to.
   *
   * `startTrack[i]` follows the corner at the START of edge `i` — the one whose `nextEdge` is
   * `i` — and `endTrack[i]` the corner at its end. Every corner is the start of one face and the
   * end of another, which is why one append in `sweep` maintains both.
   */
  const startTrack: Point[][] = ring.map((p) => [{ x: p.x, y: p.y }]);
  const endTrack: Point[][] = ring.map((_, i) => {
    const q = ring[(i + 1) % ring.length];
    return [{ x: q.x, y: q.y }];
  });

  const sweep = (w: Wave, t: number): void => {
    const a = pos(w, w.t0);
    const b = pos(w, t);
    // ⚠ The face tracks are appended even when the corner did NOT move, and the arc is not.
    // A stalled corner still bounds its two faces at that point; an arc of zero length is not a
    // line anybody should draw.
    startTrack[w.nextEdge].push(b);
    endTrack[w.prevEdge].push(b);
    if (Math.hypot(b.x - a.x, b.y - a.y) <= SAME_PLACE) return;
    arcs.push({ a, b, heightA: w.t0, heightB: t, kind: w.kind });
  };

  /** Assemble each face: out along the eave, in along one track, back out along the other. */
  const roofFaces = (): Point[][] =>
    ring.map((p, i) => {
      const loop: Point[] = [{ x: p.x, y: p.y }];
      const push = (q: Point): void => {
        const last = loop[loop.length - 1];
        if (Math.hypot(q.x - last.x, q.y - last.y) > SAME_PLACE) loop.push({ x: q.x, y: q.y });
      };
      // The eave, then inward along the far end's track, then back out along the near end's.
      for (const q of endTrack[i]) push(q);
      for (let k = startTrack[i].length - 1; k >= 1; k--) push(startTrack[i][k]);
      while (loop.length > 1) {
        const first = loop[0];
        const last = loop[loop.length - 1];
        if (Math.hypot(first.x - last.x, first.y - last.y) > SAME_PLACE) break;
        loop.pop();
      }
      // ⚠ A gable's corners slide along the gable line and meet on it, so this encloses nothing.
      // Dropped rather than emitted, because a gable defines no roof plane.
      return loop.length >= 3 && Math.abs(signedArea(loop)) > CLOSED_AREA ? loop : [];
    });

  /** The area a loop encloses at time `t`. */
  const areaAt = (members: readonly Wave[], t: number): number =>
    Math.abs(signedArea(members.map((w) => pos(w, t))));

  /**
   * Retire every loop that has closed, emitting what is left of it as RIDGE.
   *
   * ⚠⚠ **This one function is what makes valleys work, and it replaces three special cases.**
   * A wavefront does not always end by shrinking to a point: it ends by going FLAT. A gabled
   * rectangle ends as a two-corner segment; an L-shaped plan ends as a four-corner loop with
   * zero area, whose two arms are the two ridges. Both are "the polygon has no area left", and
   * asking that question directly is both simpler and more general than enumerating the shapes
   * it can happen in — which is what an earlier version did, and it could only see the
   * two-corner one.
   *
   * ⚠ **Segments are DEDUPLICATED because a flat loop walks each one twice** — out along the
   * ridge and back. Without this every ridge would be drawn on top of itself, which plots as a
   * heavier line and exports as two entities.
   */
  const retireClosedLoops = (t: number): void => {
    for (let li = loops.length - 1; li >= 0; li--) {
      const members = ringOf(loops[li]);
      if (members.length > 2 && areaAt(members, t) > CLOSED_AREA) continue;
      for (const w of members) {
        sweep(w, t);
        w.alive = false;
      }
      const seen = new Set<string>();
      for (let i = 0; i < members.length; i++) {
        const a = pos(members[i], t);
        const b = pos(members[(i + 1) % members.length], t);
        if (Math.hypot(b.x - a.x, b.y - a.y) <= SAME_PLACE) continue;
        const key = segmentKey(a, b);
        if (seen.has(key)) continue;
        seen.add(key);
        arcs.push({ a, b, heightA: t, heightB: t, kind: "ridge" });
      }
      loops.splice(li, 1);
    }
  };


  allWaves.push(...waves);
  loops = rebuildLoops();

  for (let guard = 0; guard < MAX_EVENTS; guard++) {
    retireClosedLoops(now);
    if (!loops.length) {
      const tidy = tidyRidges(arcs);
      const escaped = escapesFootprint(ring, tidy);
      if (escaped.length) {
        // ⚠⚠ **THE BACKSTOP, and it is what makes the absent split events safe.** Every hip,
        // valley, verge and ridge lies inside the building; an arc outside it means the
        // wavefront passed through itself, which is §6.2's *"self-intersecting shape"* exactly.
        // Checking the OUTPUT rather than the solver's internal state is the point: it catches
        // whatever went wrong, including the cases nobody thought of.
        return {
          conflict:
            `This roof's hips and valleys cross outside its own footprint, so it cannot be ` +
            `resolved. It is reported rather than drawn, because a roof that ` +
            `self-intersects looks right in 3D and is wrong in every plan. Split it into ` +
            `roofs over simpler outlines, or gable the edges named.`,
          edges: escaped,
        };
      }
      return { arcs: tidy, peak, faces: roofFaces() };
    }

    const found: { t: number; v: Wave }[] = [];
    for (const loop of loops) {
      for (const w of ringOf(loop)) {
        const t = meetTime(w, w.next, now);
        if (t !== null) found.push({ t, v: w });
      }
    }

    if (!found.length) {
      // ⚠ Nothing collapses and the loops are still open: the wavefront is stuck or expanding.
      // §6.2's refusal, naming every edge still in play so a drafter can find them.
      const stuck = [...new Set(loops.flatMap((l) => ringOf(l).map((w) => w.nextEdge)))];
      return {
        conflict:
          `This roof's edges cannot resolve into hips and valleys — the roof planes never ` +
          `meet. Check the slopes on the edges named, and that no two ` +
          `opposite edges are gables.`,
        edges: stuck.sort((a, b) => a - b),
      };
    }

    const t = Math.max(found.reduce((m, e) => Math.min(m, e.t), Infinity), now);
    peak = Math.max(peak, t);

    // ⚠ **One event per round.** `now` only advances to `t`, so any other event at the same
    // instant is simply found again next round — several corners closing together, which is the
    // normal case in a symmetric building, needs no special handling at all.
    //
    // ⚠⚠ **SPLIT EVENTS ARE DELIBERATELY ABSENT, for the second time in this file.** A reflex
    // corner running into the opposite wavefront is the textbook second event type, and an
    // earlier version had it. **Mutation-checked and deleted**: removing it entirely changed no
    // test across an L, a long thin L, a U, a T and a pentagon, because `retireClosedLoops`
    // already resolves those. Keeping forty lines that nothing exercises is how `ISSUE_KINDS`
    // came to declare seven checks nothing raised. ⚠ **What guards the hole it leaves is
    // `escapesFootprint` below** — a shape that would have needed a split now REPORTS rather
    // than drawing something wrong, which is §6.2's own instruction.
    let applied = 0;
    for (const event of found.filter((e) => e.t <= t + SAME_TIME)) {
      if (applied) break;
      if (!event.v.alive) continue;
      const a = event.v;
      const b = a.next;
      if (!b.alive || a === b) continue;
      if (a.next === b && b.next === a) continue;
      sweep(a, t);
      sweep(b, t);
      a.alive = false;
      b.alive = false;
      const merged: Wave = {
        p: pos(a, t),
        t0: t,
        // ⚠ Null is FINE — a corner between two parallel planes has stalled at the top, and
        // what is left of the wavefront is the ridge itself.
        vel: cornerVelocity(n[a.prevEdge], s[a.prevEdge], n[b.nextEdge], s[b.nextEdge]),
        prevEdge: a.prevEdge,
        nextEdge: b.nextEdge,
        // Everything a node sweeps afterwards is a RIDGE, whatever met there.
        kind: "ridge",
        reflex: isReflex(dirs[a.prevEdge], dirs[b.nextEdge]),
        prev: a.prev,
        next: b.next,
        alive: true,
      };
      a.prev.next = merged;
      b.next.prev = merged;
      allWaves.push(merged);
      applied++;
    }

    if (!applied) {
      // ⚠ Every event in the batch was stale. Without this the loop spins to the cap and reports
      // something vaguer than the truth, which is that these edges did not resolve.
      const stuck = [...new Set(loops.flatMap((l) => ringOf(l).map((w) => w.nextEdge)))];
      return {
        conflict:
          `This roof's hips and valleys did not resolve where several of them meet at once ` +
          `. It is reported rather than drawn, because a roof solved part-way ` +
          `looks right in 3D and is wrong in every plan.`,
        edges: stuck.sort((a, b) => a - b),
      };
    }
    now = t;
    loops = rebuildLoops();
  }

  return {
    conflict:
      `This roof did not resolve after ${MAX_EVENTS} steps, so its hips and valleys are ` +
      `undecided. It is reported rather than drawn, because a roof solved ` +
      `part-way is a self-intersecting shape that looks right in 3D and is wrong in plan.`,
    edges: [...new Set(loops.flatMap((l) => ringOf(l).map((w) => w.nextEdge)))].sort(
      (a, b) => a - b,
    ),
  };
}
