import { arcEnd, arcStart, arcSweep, pointAtAngle, type Arc } from "../geometry/arc";
import { angleTo, dist, dot, normalizeAngle, sub, type Point } from "../geometry/vec";
import { arcOf, type Entity, type EntityId } from "../scene/entity";

/**
 * §2.5's EXTENSION object snap — the one type in that section's list that was
 * never built.
 *
 * The note recording it said why, and it was right: "it needs a live tracking
 * vector off an endpoint rather than a candidate point near the cursor, which is
 * a different mechanism from every other type here." Every other type answers
 * "what characteristic point of this entity is near the cursor"; Extension
 * answers "the cursor is nowhere near any entity, and that is the point" — it
 * fires out in empty space, along an imaginary continuation of geometry the
 * cursor has left behind.
 *
 * ⚠ **ACQUISITION IS THE WHOLE DESIGN, and Draft's is not the conventional one.**
 * Other CAD programs acquire an endpoint when the cursor DWELLS on it for about a
 * second. Draft acquires it when **an endpoint snap actually fires there**, and the
 * reason is architectural rather than stylistic: `findSnap` is a pure function of a
 * drawing and a cursor position, and a dwell would make it a function of TIME —
 * untestable without a clock, and the first thing in this engine that could not be
 * driven from a coordinate.
 *
 * What it buys is that there is no new gesture to learn or to explain. A drafter
 * extending a wall passes the cursor over its end — which they already do, and
 * which already puts an Endpoint marker there — and then moves out along it. The
 * `entityId` those candidates have carried since the snap engine was written was
 * left there for this: its comment says "for feedback and for Extension later".
 *
 * ⚠ **Without a dwell, brushing past an endpoint acquires it**, and the answer is
 * not a timer but the RECENCY CAP below plus tier 3: a stray ray fires only when
 * the cursor is genuinely on it, is beyond the entity, and nothing better is near.
 */

/** An endpoint a snap has landed on, remembered so its entity can extend. */
export interface Acquisition {
  readonly at: Point;
  readonly entityId: EntityId;
}

/**
 * How many acquisitions to keep.
 *
 * ⚠ **A cap rather than a clear-on-move**, because two is the interesting number:
 * §2.5's whole reason for wanting Extension is finding where two extensions
 * MEET, and one acquisition cannot express that. Three leaves a spare so that
 * brushing a third endpoint on the way does not discard the pair being aimed
 * with. Beyond that the drawing fills with imaginary rays a drafter did not ask
 * for and cannot see the origin of.
 */
export const MAX_ACQUIRED = 3;

/**
 * Remember `next`, most recent first, dropping the oldest past the cap.
 *
 * Re-acquiring the same endpoint MOVES IT TO THE FRONT rather than adding a
 * duplicate — a drafter checking their aim by returning to the endpoint would
 * otherwise evict the other acquisition with a copy of this one.
 */
export function acquire(
  current: readonly Acquisition[],
  next: Acquisition,
): readonly Acquisition[] {
  const same = (a: Acquisition) => a.entityId === next.entityId && dist(a.at, next.at) < 1e-9;
  return [next, ...current.filter((a) => !same(a))].slice(0, MAX_ACQUIRED);
}

const TINY = 1e-9;

/** Is `p` one of the two ends of this line/segment, within tolerance? */
const isEnd = (p: Point, a: Point, b: Point): "a" | "b" | null =>
  dist(p, a) < 1e-6 ? "a" : dist(p, b) < 1e-6 ? "b" : null;

/**
 * The point on the extension of `e` beyond `at`, nearest `cursor` — or null.
 *
 * ⚠ **Strictly BEYOND the endpoint.** A projection that lands back along the
 * entity is not an extension of it; it is the Nearest snap, which exists, is its
 * own tier and is off by default. Returning it here would give a drafter a
 * tier-3 Nearest they never enabled.
 */
export function extensionPoint(e: Entity, at: Point, cursor: Point): Point | null {
  switch (e.type) {
    case "line": {
      const end = isEnd(at, e.a, e.b);
      if (!end) return null;
      return rayPoint(end === "a" ? e.a : e.b, end === "a" ? e.b : e.a, cursor);
    }
    case "polyline": {
      // ⚠ Only the two FREE ENDS of an open polyline. An interior vertex has
      // geometry on both sides, so "beyond" names nothing — and a closed
      // polyline has no end at all. Other CAD programs extend from the same two.
      if (e.closed || e.vertices.length < 2) return null;
      const first = e.vertices[0];
      const last = e.vertices[e.vertices.length - 1];
      if (dist(at, first) < 1e-6) {
        // ⚠ A BULGED span is refused rather than extended as its chord. The
        // chord is not the curve, and a marker on it would be a straight ray
        // leaving a curved wall at the wrong angle — §2.5 forbids a marker that
        // lies about what it found. What would clear it is the same arc branch
        // below, reconstructed from the bulge.
        return first.bulge ? null : rayPoint(first, e.vertices[1], cursor);
      }
      if (dist(at, last) < 1e-6) {
        const prev = e.vertices[e.vertices.length - 2];
        return prev.bulge ? null : rayPoint(last, prev, cursor);
      }
      return null;
    }
    case "arc":
      return arcExtension(arcOf(e), at, cursor);
    // Everything else has no extension to offer, and each absence is a fact
    // rather than a gap: a CIRCLE and a closed ELLIPSE have no end to go beyond;
    // a SPLINE's continuation is not defined by anything the entity stores —
    // extrapolating a B-spline invents curvature the drafter never drew; and
    // text, a block reference, a hatch, a viewport, a solid and an array are not
    // curves. XLINE is already infinite.
    default:
      return null;
  }
}

/**
 * The point on the ray from `from`, directed away from `toward`, nearest the
 * cursor. Null when the cursor is on the wrong side.
 */
function rayPoint(from: Point, toward: Point, cursor: Point): Point | null {
  const back = sub(toward, from);
  const len = Math.hypot(back.x, back.y);
  if (len < TINY) return null;
  const dir = { x: -back.x / len, y: -back.y / len };
  const t = dot(sub(cursor, from), dir);
  if (t <= TINY) return null;
  return { x: from.x + dir.x * t, y: from.y + dir.y * t };
}

/**
 * An arc's extension: the same circle, continuing past the end the cursor left.
 *
 * A straight ray along the tangent was the other candidate and is wrong for the
 * reason §2.5 gives about markers: a drafter extending a curved wall means the
 * wall, and the tangent leaves it immediately.
 *
 * ⚠ **The continuation stops where the arc's own start begins.** Past that the
 * "extension" is the arc itself, and offering a point there would let Extension
 * return somewhere the geometry already is — an Endpoint or Nearest wearing the
 * wrong label.
 */
function arcExtension(arc: Arc, at: Point, cursor: Point): Point | null {
  const sweep = arcSweep(arc);
  // A full circle has no end to extend past. ⚠ REDUNDANT IN OUTCOME, and kept as
  // a statement rather than for correctness: a full sweep makes `gap` zero, and
  // the test below rejects everything against a zero gap anyway. A mutation pass
  // confirmed that removing it changes no answer. It stays because "a circle has
  // no end" is the reason, and deriving it from an arithmetic accident three
  // lines further down is how a later change loses it.

  const fromEnd = dist(at, arcEnd(arc)) < 1e-6;
  const fromStart = dist(at, arcStart(arc)) < 1e-6;
  if (!fromEnd && !fromStart) return null;

  const r = dist(cursor, arc.center);
  if (r < TINY) return null;
  const a = angleTo(arc.center, cursor);

  // How far round the gap the cursor is, measured in the direction the
  // extension runs: CCW onward from the arc's end, CW back from its start.
  const past = fromEnd
    ? normalizeAngle(a - arc.endAngle)
    : normalizeAngle(arc.startAngle - a);
  // `normalizeAngle` answers in (−π, π]; the gap runs the whole way round to the
  // other end, so a negative reading is behind the endpoint, on the arc.
  const gap = Math.PI * 2 - sweep;
  const forward = past < 0 ? past + Math.PI * 2 : past;
  if (forward <= TINY || forward >= gap) return null;

  return pointAtAngle(arc.center, arc.radius, a);
}
