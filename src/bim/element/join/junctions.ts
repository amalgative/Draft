/**
 * Junction detection — the first half of B6.
 *
 * **NEW in Build.** Before two walls can clean up, something has to say *how* they meet.
 * §4.3 names three ways and requires all three to solve: **corners**, **tees** and
 * **crosses**.
 *
 * ⚠ **Detection is deterministic and pair-ordered by id, which is invariant 11's
 * foundation rather than a tidiness preference.** §4.3: *"the result does not depend on
 * which wall was drawn first. Two identical models built in different orders produce
 * identical joins. This is testable and is treated as a correctness requirement, not a
 * nicety."* Every pair is visited in sorted-id order and every junction records its members
 * in sorted-id order, so the junction *set* is a pure function of the model's content.
 */

import { dist, dot, lengthSq, normalize, perp, sub, type Point } from "../../../engine/geometry/vec";
import type { ElementId } from "../ids";
import type { LayerFunction } from "../wallType";

/**
 * How close two points must be to count as the same place.
 *
 * ⚠ **Generous on purpose — 0.1 model units, a tenth of a millimetre in a mm drawing.**
 * A drafter who snapped one wall to another's endpoint produces exact equality; one who
 * typed coordinates by hand may be a fraction out, and a corner that silently failed to
 * join because two points differed in the ninth decimal is the single most infuriating
 * failure this subsystem can produce. Draft's own `EPS` (1e-9) is a *numerical* tolerance
 * for arithmetic, not a modelling one for human input.
 *
 * ⚠ **It is a DISTANCE, and it must never be handed to `eq` or `pointsEqual` as their
 * epsilon.** This paragraph is here because it was, and the result was walls a metre apart
 * joining into a corner.
 *
 * Draft's `eq` is **scale-relative** by design (`vec.ts`): `diff <= eps * max(|a|,|b|)`,
 * so that a drawing on a state-plane grid with coordinates in the millions still compares
 * correctly at double precision. That is right for `EPS = 1e-9`, which is a *ratio*. Passing
 * a physical `0.1` into it multiplies the tolerance by the coordinate magnitude:
 *
 * | Two wall ends near | Effective tolerance | So walls this far apart "met" |
 * |---|---|---|
 * | x = 1,000 | 100 mm | 100 mm |
 * | x = 10,000 | 1,000 mm | **1 m** |
 * | x = 100,000 | 10,000 mm | **10 m** |
 *
 * ⚠ **Found by driving the app, not by a test** — a mass face was pushed to x = 9,016 beside
 * a wall starting at x = 10,000, and the solver reported them as an unsolvable collinear
 * corner. The existing join tests could not have caught it: they all build walls that
 * genuinely meet (where the comparison is exact either way) or that are far enough apart in
 * *relative* terms to fall outside even the inflated tolerance. The failure needs a gap that
 * is large absolutely and small relative to the coordinate — which is what a real model far
 * from the origin is, and what a fixture near the origin never is.
 *
 * ⚠ **This is Build's bug, not Draft's.** `vec.ts` is vendored and correct; `join/**` is new
 * code here (`ENGINE_FORK.md` §3), and it misused a vendored helper. Nothing goes upstream.
 */
export const JOIN_TOLERANCE = 0.1;

/**
 * Whether two points are the same place, to `JOIN_TOLERANCE`.
 *
 * ⚠ **An absolute distance, deliberately not `pointsEqual`.** See the note above — the whole
 * defect was one call to a scale-relative comparator with a physical tolerance. Naming this
 * function is what stops the next person reaching for `pointsEqual` again, because the
 * shorter call reads as though it means this.
 */
export function samePlace(a: Point, b: Point): boolean {
  return dist(a, b) <= JOIN_TOLERANCE;
}

/**
 * A wall reduced to what the join solver needs.
 *
 * ⚠ **Offsets, not a thickness — and the alignment is already baked in.** `solve.ts` knows
 * about §4.2's layer stack, §1.6's materials and §4.1's six location-line alignments; this
 * subsystem knows about *lines at signed offsets with a function between them*. Keeping
 * alignment out of here is what stops the join solver growing a second opinion about where a
 * wall sits.
 */
export interface WallGeom {
  readonly id: ElementId;
  readonly start: Point;
  readonly end: Point;
  /**
   * Layer-boundary offsets from the location line, **exterior (+perp) first, descending**.
   * `length === functions.length + 1` — a three-layer wall has four boundaries, the outermost
   * two being its faces.
   */
  readonly boundaries: readonly number[];
  /** The function of the layer between `boundaries[i]` and `boundaries[i + 1]` (§4.2). */
  readonly functions: readonly LayerFunction[];
  /** Optional per-layer join priority (`length === functions.length`, 1 = strongest, 5 = weakest). */
  readonly priorities?: readonly number[];
}

/** A one-layer wall — what everything was before §4.2's stack existed. */
export function singleLayer(
  id: ElementId,
  start: Point,
  end: Point,
  half: number,
  fn: LayerFunction = "structure",
): WallGeom {
  return { id, start, end, boundaries: [half, -half], functions: [fn] };
}

/** The wall's outermost offsets — its body, for clipping. */
export function bodySpan(wall: WallGeom): { high: number; low: number } {
  return {
    high: wall.boundaries[0],
    low: wall.boundaries[wall.boundaries.length - 1],
  };
}

/** Which end of a wall is at a junction, or `through` when it passes by. */
export type JunctionEnd = "start" | "end" | "through";

export interface JunctionMember {
  readonly id: ElementId;
  readonly at: JunctionEnd;
}

export type JunctionKind =
  /** Two ends meet — an L. Both walls stop, and their faces mitre. */
  | "corner"
  /** One wall's end lands on another's interior — a T. The through wall wins. */
  | "tee"
  /** Two interiors cross — an X. Both run through and both are interrupted. */
  | "cross";

export interface Junction {
  readonly kind: JunctionKind;
  readonly point: Point;
  /** Always two, in sorted-id order — see the note on determinism above. */
  readonly members: readonly [JunctionMember, JunctionMember];
}

/** A stable key for a junction, for overrides and for reporting. */
export function junctionKey(j: Junction): string {
  const [a, b] = j.members;
  return `${a.id}@${a.at}|${b.id}@${b.at}`;
}

/** The parameter of `p` projected onto the segment `a`→`b`, in [0,1] for interior points. */
function paramOn(a: Point, b: Point, p: Point): number | null {
  const ab = sub(b, a);
  const len2 = lengthSq(ab);
  if (len2 === 0) return null;
  return dot(sub(p, a), ab) / len2;
}

/** Is `p` on the segment, strictly between its ends? */
function onInterior(a: Point, b: Point, p: Point): boolean {
  const t = paramOn(a, b, p);
  if (t === null) return false;
  const len = dist(a, b);
  // Expressed as a DISTANCE along the line rather than as a fraction, so the tolerance
  // means the same thing on a 300 mm wall and a 30 m one.
  if (t * len <= JOIN_TOLERANCE || (1 - t) * len <= JOIN_TOLERANCE) return false;
  const ab = sub(b, a);
  const foot = { x: a.x + ab.x * t, y: a.y + ab.y * t };
  return dist(foot, p) <= JOIN_TOLERANCE;
}

/** Where two segments' interiors cross, or null. */
function interiorCrossing(w: WallGeom, v: WallGeom): Point | null {
  const p = w.start;
  const r = sub(w.end, w.start);
  const q = v.start;
  const s = sub(v.end, v.start);
  const rxs = r.x * s.y - r.y * s.x;
  if (Math.abs(rxs) < 1e-12) return null; // parallel or collinear
  const qp = sub(q, p);
  const t = (qp.x * s.y - qp.y * s.x) / rxs;
  const u = (qp.x * r.y - qp.y * r.x) / rxs;
  const lenW = dist(w.start, w.end);
  const lenV = dist(v.start, v.end);
  // Strictly interior on BOTH, by distance — an endpoint touch is a corner or a tee, and
  // classifying it as a cross would trim a wall that should have mitred.
  if (t * lenW <= JOIN_TOLERANCE || (1 - t) * lenW <= JOIN_TOLERANCE) return null;
  if (u * lenV <= JOIN_TOLERANCE || (1 - u) * lenV <= JOIN_TOLERANCE) return null;
  return { x: p.x + r.x * t, y: p.y + r.y * t };
}

/**
 * Every junction in a set of walls.
 *
 * ⚠ **A pair produces at most ONE junction**, and the order of the tests below is the
 * classification: an endpoint coincidence is a corner even if the walls also happen to
 * overlap, and an endpoint-on-interior is a tee even though it is geometrically also a
 * crossing. Getting that order wrong would trim a wall that should have mitred, which is
 * §4.3's *"plausible wrong result"*.
 */
export function findJunctions(walls: readonly WallGeom[]): Junction[] {
  const sorted = [...walls].sort((a, b) => a.id.localeCompare(b.id));
  const out: Junction[] = [];

  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      const a = sorted[i];
      const b = sorted[j];

      // 1. Corner — any pair of ends in the same place.
      let corner: Junction | null = null;
      for (const ae of ["start", "end"] as const) {
        for (const be of ["start", "end"] as const) {
          if (corner) continue;
          if (samePlace(a[ae], b[be])) {
            corner = {
              kind: "corner",
              point: a[ae],
              members: [
                { id: a.id, at: ae },
                { id: b.id, at: be },
              ],
            };
          }
        }
      }
      if (corner) {
        out.push(corner);
        continue;
      }

      // 2. Tee — one wall's end on the other's interior.
      let tee: Junction | null = null;
      for (const ae of ["start", "end"] as const) {
        if (!tee && onInterior(b.start, b.end, a[ae])) {
          tee = {
            kind: "tee",
            point: a[ae],
            members: [
              { id: a.id, at: ae },
              { id: b.id, at: "through" },
            ],
          };
        }
      }
      for (const be of ["start", "end"] as const) {
        if (!tee && onInterior(a.start, a.end, b[be])) {
          tee = {
            kind: "tee",
            point: b[be],
            members: [
              { id: a.id, at: "through" },
              { id: b.id, at: be },
            ],
          };
        }
      }
      if (tee) {
        out.push(tee);
        continue;
      }

      // 3. Cross — both interiors.
      const x = interiorCrossing(a, b);
      if (x) {
        out.push({
          kind: "cross",
          point: x,
          members: [
            { id: a.id, at: "through" },
            { id: b.id, at: "through" },
          ],
        });
      }
    }
  }
  // Sorted by key so the LIST, not just its contents, is order-independent.
  return out.sort((p, q) => junctionKey(p).localeCompare(junctionKey(q)));
}

/**
 * The direction a wall leaves a junction in, and whether that is its stored direction.
 *
 * ⚠ **The `forward` flag is what makes face pairing possible.** A wall's faces are offset
 * from its STORED direction (start→end), which has nothing to do with which end happens to
 * be at this junction — so "which face is on the left of the corner" depends on both. See
 * `joinWalls.ts`.
 */
export function rayFrom(
  wall: WallGeom,
  at: JunctionEnd,
): { dir: Point; forward: boolean } | null {
  if (at === "through") return null;
  const from = at === "start" ? wall.start : wall.end;
  const to = at === "start" ? wall.end : wall.start;
  const dir = normalize(sub(to, from));
  if (!dir) return null;
  // `forward` = the ray points the same way the wall is stored.
  return { dir, forward: at === "start" };
}

/** The outward normal of a wall's stored direction — the `+half` side, which is face `f0`. */
export function faceNormal(wall: WallGeom): Point | null {
  const dir = normalize(sub(wall.end, wall.start));
  return dir ? perp(dir) : null;
}
