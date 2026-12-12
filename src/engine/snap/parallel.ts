import { closestOnSegment, dist, dot, normalize, sub, type Point } from "../geometry/vec";
import { polylineSegments, type Entity, type EntityId } from "../scene/entity";

/**
 * §2.5's PARALLEL object snap — the fourteenth of the conventional set, and the
 * last one Draft lacked.
 *
 * **It answers "somewhere along the line through my last point that runs
 * parallel to THAT one".** Like Extension it fires where there is no geometry at
 * all, and unlike every characteristic-point type it needs two things the cursor
 * cannot supply: a BASE POINT to run from, and a REFERENCE whose direction to
 * copy.
 *
 * ⚠⚠ **ACQUISITION IS THE WHOLE DESIGN, and Draft's is not the conventional one —
 * for the second time.** Other CAD programs acquire a reference when the cursor
 * DWELLS on a line for about a second. `extension.ts` refused a dwell and gave the
 * reason: `findSnap` is a pure function of a drawing and a cursor position, and a
 * dwell would make it a function of TIME — untestable without a clock, and the first
 * thing in this engine that could not be driven from a coordinate.
 *
 * Extension's answer was to acquire when an endpoint snap FIRES. That rule does
 * not transfer: it would mean snapping to a line before you could go parallel to
 * it, which is a step other CAD programs do not ask for and which is most of the
 * gesture's value gone. **The ruling, 2026-09-01: acquire on HOVER** — the
 * reference is whatever entity the pickbox is over while a point is wanted. That is
 * position-dependent, not time-dependent, so it stays a function of a coordinate
 * and stays testable, and there is no new gesture to learn.
 *
 * ⚠ **A DIRECTION is acquired, not an entity.** A polyline has as many
 * directions as it has segments, and deciding which one later — when the cursor
 * has moved away, which is the entire point — would either re-pick by proximity
 * to a cursor that is no longer there or quietly take the first. The segment
 * under the cursor is known exactly once, at the moment of hover, so that is when
 * it is resolved.
 */

/** A direction a drafter has acquired by hovering, and where it came from. */
export interface ParallelRef {
  /** UNIT, and sign-free in use — a line has no preferred end. */
  readonly dir: Point;
  /** For feedback, and so re-hovering the same entity replaces rather than adds. */
  readonly entityId: EntityId;
}

/**
 * How many references to keep.
 *
 * ⚠ Deliberately SMALLER than Extension's three. Extension keeps a spare because
 * §2.5's reason for wanting it is finding where two extensions MEET, so two
 * acquisitions have a job to do together. Two parallels through one base point
 * either give the same line or two different lines through the same point, and
 * the second is just a second answer competing at the same tier. Two is enough
 * to switch reference without a clearing gesture; more is noise.
 */
export const MAX_PARALLEL_REFS = 2;

/** Remember `next`, most recent first, replacing any reference to the same entity. */
export function acquireParallel(
  current: readonly ParallelRef[],
  next: ParallelRef,
): readonly ParallelRef[] {
  return [next, ...current.filter((r) => r.entityId !== next.entityId)].slice(
    0,
    MAX_PARALLEL_REFS,
  );
}

/**
 * The direction of the straight element of `e` under `at`, or null.
 *
 * **Straight elements only**, and that is the honest limit rather than a
 * shortcut: an arc, a circle, an ellipse and a spline have a different tangent at
 * every point, so "parallel to that curve" names no single line. The conventional
 * Parallel is the same — it acquires linear segments. A curve returns null and
 * acquires nothing, which is why hovering one silently does nothing rather than
 * offering a direction that would be wrong a moment later.
 */
export function directionAt(e: Entity, at: Point): Point | null {
  switch (e.type) {
    case "line":
      return normalize(sub(e.b, e.a));
    // An XLINE and a RAY are one entity here, and its `dir` is already unit. A
    // ray's direction is signed and this snap's is not — a line has no preferred
    // end (see `parallelPoint`) — so the sign is carried and simply never read.
    case "xline":
      return normalize(e.dir);
    case "polyline": {
      // The segment nearest the cursor, resolved HERE and never again — see the
      // header. A bulged span is an arc and offers nothing.
      let best: Point | null = null;
      let bestD = Infinity;
      for (const seg of polylineSegments(e)) {
        if (seg.arc) continue;
        const c = closestOnSegment(at, seg.a, seg.b);
        if (c.distance < bestD) {
          bestD = c.distance;
          best = normalize(sub(seg.b, seg.a));
        }
      }
      return best;
    }
    default:
      return null;
  }
}

/**
 * The point on the line through `base` in direction `dir` that is nearest
 * `cursor` — or null when there is nothing useful to offer.
 *
 * ⚠ **A LINE, not a ray.** A drafter running parallel to a wall may be heading
 * either way along it, and a reference direction has no preferred end: the two
 * ends of a line are the same line. Restricting to one side would make the snap
 * depend on which end of the reference happened to be its `a`.
 *
 * ⚠ **Null AT the base point.** The projection there is the base itself, which is
 * the point the drafter has already placed — offering it would put a Parallel
 * marker on the previous point and let a tier-2 type answer a pick that means
 * "no distance at all". The threshold is a length rather than a fraction because
 * the alternative has no scale to be a fraction of.
 */
export function parallelPoint(base: Point, dir: Point, cursor: Point): Point | null {
  const u = normalize(dir);
  if (!u) return null;
  const t = dot(sub(cursor, base), u);
  const p = { x: base.x + u.x * t, y: base.y + u.y * t };
  return dist(p, base) < 1e-9 ? null : p;
}
