import { t } from "../../i18n/t";
import type { Point } from "../geometry/vec";

/**
 * Lofting a stack of cross-sections into a solid (spec.md §16.11).
 *
 * Its own module for the reason `profile.ts`, `revolve.ts` and `sweep.ts` are:
 * the command validates a stack with it and §3.10's recompute pass re-derives the
 * cached sections with it, so the two cannot disagree about what a loft IS.
 *
 * Unlike those three it needs no knowledge of entities at all — a stack is loops
 * and heights — so `solid.ts` can import it directly rather than having the
 * geometry half copied across the cycle boundary.
 *
 * **The one genuinely new problem is the CORRESPONDENCE.** Every other solid
 * sweeps one section, so its rings all have the same vertices by construction. A
 * loft's sections are different outlines with different vertex counts, and
 * stitching them means deciding which point of one ring joins which point of the
 * next. That decision — not the stitching — is what makes a square-to-circle loft
 * come out straight or twisted.
 */

/** Two heights closer than this are the same height. */
const SAME_HEIGHT = 1e-9;

/**
 * Why this stack of section heights cannot be lofted, or null if it can.
 *
 * **Sections must run in ONE direction.** A stack that doubles back — up, then
 * down — produces a body that passes through itself, which is the same thing
 * §16.11 refuses a revolve for when its profile crosses its own axis, and for the
 * same reason: no mesh boolean can be trusted with a self-intersecting solid
 * afterwards. Refusing at creation puts the error where the cause is.
 *
 * Descending is fine. §16.11 says "in order", not "upward", and a drafter working
 * down from a roof plan is ordering sections just as deliberately as one working
 * up from a floor.
 */
export function stackRefusal(heights: readonly number[]): string | null {
  if (heights.length < 2) {
    return "a loft needs at least two cross-sections — one outline is a profile, not a body.";
  }
  let direction = 0;
  for (let i = 1; i < heights.length; i++) {
    const step = heights[i] - heights[i - 1];
    if (Math.abs(step) < SAME_HEIGHT) {
      return t("loft.refuse.sharedElevation");
    }
    const sign = step > 0 ? 1 : -1;
    if (direction === 0) direction = sign;
    else if (sign !== direction) {
      return t("loft.refuse.doubleBack");
    }
  }
  return null;
}

/**
 * A closed loop measured by arc length, so it can be sampled at any fraction of
 * the way round.
 *
 * Arc length rather than the vertex index, because the two rings being matched
 * have different vertex counts and an index means nothing between them. Arc
 * length is the one parameterisation every outline shares.
 */
interface Ring {
  /** The loop's DISTINCT vertices — the repeated closing point removed. */
  pts: readonly Point[];
  /** Distance from `pts[0]` to each vertex; `cum[n]` is the whole perimeter. */
  cum: number[];
  /** Bounds centre and reach, for comparing two rings of different size. */
  centre: Point;
  reach: number;
}

function ringOf(loop: readonly Point[]): Ring | null {
  const pts = loop.slice(0, -1);
  if (pts.length < 3) return null;
  const cum = [0];
  for (let i = 0; i < pts.length; i++) {
    const b = pts[(i + 1) % pts.length];
    cum.push(cum[i] + Math.hypot(b.x - pts[i].x, b.y - pts[i].y));
  }
  if (!(cum[pts.length] > 0)) return null;
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  const centre = {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
  const reach = Math.max(...pts.map((q) => Math.hypot(q.x - centre.x, q.y - centre.y)));
  return { pts, cum, centre, reach: reach > 0 ? reach : 1 };
}

/** The point a fraction `u` of the way round, wrapping. */
function sampleAt(r: Ring, u: number): Point {
  const n = r.pts.length;
  const total = r.cum[n];
  // `u − floor(u)` rather than `u % 1`, which keeps the sign of its operand: an
  // offset accumulated past 1 and one that has gone below 0 both have to land in
  // [0, 1), and a negative parameter would extrapolate off the first segment
  // instead of wrapping onto the last.
  const d = (u - Math.floor(u)) * total;
  // Linear rather than binary: a section has tens of vertices, and the walk is
  // the same order of work as the interpolation it feeds.
  let i = 0;
  while (i + 1 < n && r.cum[i + 1] <= d) i++;
  const span = r.cum[i + 1] - r.cum[i];
  const f = span > 0 ? (d - r.cum[i]) / span : 0;
  const a = r.pts[i];
  const b = r.pts[(i + 1) % n];
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}

/** Where each vertex falls as a fraction of the way round. */
const vertexParams = (r: Ring): number[] =>
  r.pts.map((_, i) => r.cum[i] / r.cum[r.pts.length]);

/**
 * How many points two rings are compared at when choosing where to start each.
 *
 * Only the OFFSET is decided at this resolution, not the mesh — so this is the
 * angular precision of the twist, not of the body. 64 puts an exactly-aligned
 * stack, a quarter turn and an eighth turn all on the grid, which covers the
 * cases a drafter draws deliberately.
 */
const PROBE = 64;

/** A ring sampled evenly by arc length from `offset`, centred and normalised. */
function probe(r: Ring, offset: number): Point[] {
  const out: Point[] = [];
  for (let k = 0; k < PROBE; k++) {
    const q = sampleAt(r, offset + k / PROBE);
    out.push({ x: (q.x - r.centre.x) / r.reach, y: (q.y - r.centre.y) / r.reach });
  }
  return out;
}

/**
 * Total squared travel between two rings' corresponding points.
 *
 * Both are centred on their own outline and scaled to their own reach by `probe`
 * first, so this measures how far the correspondence has to TWIST rather than how
 * far apart or how differently sized the two sections are — which is what lets
 * `TIE` below be one fixed number rather than a fraction of whatever the drawing
 * happens to be measured in.
 */
function travel(a: readonly Point[], b: readonly Point[]): number {
  let sum = 0;
  for (let k = 0; k < PROBE; k++) {
    const dx = a[k].x - b[k].x;
    const dy = a[k].y - b[k].y;
    sum += dx * dx + dy * dy;
  }
  return sum;
}

/**
 * How much better a candidate offset has to be to win.
 *
 * Because `probe` normalises, this is dimensionless: it rejects any improvement
 * smaller than roughly a hundred-thousandth of a radian of twist, at any drawing
 * scale. A guard against a rounding-sized "improvement" flipping the
 * correspondence, not against an exact tie — the cost compares where the sample
 * POINTS land, so even a perfectly round section scores a rotation of itself
 * above zero.
 */
const TIE = 1e-9 * PROBE;

/**
 * Where to start sampling `next` so it lines up with `prev`.
 *
 * **The offset that costs the least travel.** Two identical sections stacked one
 * above the other score exactly zero at the offset that maps each vertex onto its
 * twin, so they come out with no twist at all — which is the case that matters,
 * because it is what a drafter drawing a plan and copying it upward expects.
 *
 * The candidates are the even divisions of the perimeter, plus `next`'s own
 * VERTICES. Both sets earn their place. Vertices are what put a corner over a
 * corner when two outlines have matching ones; even divisions are what a square
 * lofted onto a square TURNED 45° needs, where the answer is a corner over the
 * middle of an edge and no vertex of either section is anywhere near it.
 *
 * Ties, and improvements too small to be one, go to the offset already in hand.
 */
function offsetFor(prev: Ring, prevOffset: number, next: Ring): number {
  const target = probe(prev, prevOffset);
  const candidates = [
    ...Array.from({ length: PROBE }, (_, s) => prevOffset + s / PROBE),
    ...vertexParams(next),
  ];
  let best = candidates[0];
  let bestCost = travel(target, probe(next, best));
  for (const o of candidates.slice(1)) {
    const cost = travel(target, probe(next, o));
    if (cost < bestCost - TIE) {
      best = o;
      bestCost = cost;
    }
  }
  return best;
}

/** Parameters closer than this are the same parameter. */
const SAME_PARAM = 1e-7;

/**
 * Resample every section onto ONE shared correspondence: `n` arrays of equal
 * length, where index `k` of each is the point that joins to index `k` of the
 * next.
 *
 * Loops come in closed (the first point repeated) and go out OPEN, because every
 * consumer walks them modulo their length.
 *
 * Two decisions, and the body's shape hangs off both:
 *
 * - **Where each ring starts** is chosen to minimise the twist between it and the
 *   one below (see `offsetFor`). Get this wrong and a square lofted to a circle
 *   spirals, which is the classic way a ruled loft looks broken.
 * - **Where the samples fall** is the UNION of every section's own vertex
 *   parameters, not an even division. An even division would land between a
 *   square's corners and shave them off — the section that goes into the loft
 *   would not be the section the drafter drew. Taking the union costs a few extra
 *   points per ring and preserves every corner of every section exactly, because
 *   each ring's own vertices are in the set by construction.
 *
 * Returns null if any section is degenerate, which callers treat as "keep the
 * last good geometry" the way a revolve does.
 */
export function alignSections(loops: readonly (readonly Point[])[]): Point[][] | null {
  const rings: Ring[] = [];
  for (const loop of loops) {
    const r = ringOf(loop);
    if (!r) return null;
    rings.push(r);
  }
  if (rings.length < 2) return null;

  const offsets = [0];
  for (let i = 1; i < rings.length; i++) {
    offsets.push(offsetFor(rings[i - 1], offsets[i - 1], rings[i]));
  }

  const shared: number[] = [];
  for (let i = 0; i < rings.length; i++) {
    for (const u of vertexParams(rings[i])) {
      shared.push((((u - offsets[i]) % 1) + 1) % 1);
    }
  }
  shared.sort((a, b) => a - b);
  const params: number[] = [];
  for (const u of shared) {
    const last = params[params.length - 1];
    if (last === undefined || u - last > SAME_PARAM) params.push(u);
  }
  // The first and last can also be duplicates of each other ACROSS the wrap,
  // which the linear sweep above cannot see. A guard rather than a case the
  // fixtures reach: it takes two sections whose parameters agree to within a
  // rounding error of the wrap point, and what it prevents is a duplicated
  // column of zero-area faces rather than a wrong shape.
  if (params.length > 1 && params[0] + 1 - params[params.length - 1] <= SAME_PARAM) {
    params.pop();
  }
  if (params.length < 3) return null;

  return rings.map((r, i) => params.map((u) => sampleAt(r, u + offsets[i])));
}
