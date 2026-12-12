import { arcToBulge, bulgeToArc, type Arc } from "./arc";
import { arcArc, lineArc, lineLine } from "./intersect";
import {
  add,
  closestOnSegment,
  cross,
  dist,
  isZero,
  normalize,
  perp,
  scale,
  sideOf,
  sub,
  type Point,
} from "./vec";
import { polylineSegments, type PolylineEntity, type PolyVertex } from "../scene/entity";

/**
 * Offsetting a POLYLINE (spec.md §6.7) — the case that needs a real algorithm.
 *
 * Offsetting each span independently is the easy part. The work is REBUILDING THE
 * CORNERS: adjacent offset spans no longer meet, so each junction has to be
 * re-derived from where the two offset spans actually intersect. A naive
 * per-vertex offset (move each vertex along its own normal) looks correct on
 * convex shapes and is visibly wrong on any reflex corner, which is why this is
 * a separate module rather than a few lines in `offsetEntity`.
 *
 * Corners are MITRED — offset spans are extended or trimmed to their true
 * intersection, matching other CAD programs and §6.7 ("the corners rebuilt from the new
 * intersections of the offset segments"). Where a corner opens up so far that
 * the spans no longer intersect at all, the junction is dropped, which is also
 * what collapses an over-offset inward corner correctly.
 *
 * **A mitre is CAPPED, and without the cap it runs away.** On the convex side of
 * a corner the two offset spans diverge, so the sharper the corner the further
 * out they meet: a 10° V offset by 1 mitres to a point 11.5 away, pointing back
 * past the vertex it came from. That is not a preference for a different join
 * style, it is a spike — the true parallel curve there is an arc of the offset
 * radius, and the mitre is a straight-line stand-in that only resembles it while
 * the corner is blunt.
 *
 * Beyond the limit the corner is BEVELLED — cut straight across. Bevel rather
 * than round, and the reason is CONTINUITY: at exactly the limit the bevel and
 * the mitre are the same point, and the cut opens smoothly as the corner
 * sharpens. Rounding instead would be the geometrically true offset and would
 * JUMP — a corner a hair inside the limit is a long sharp point and a hair
 * outside it a full arc, from an input the drafter changed by nothing.
 *
 * **The cap applies to the CONVEX side only**, and getting that wrong would
 * introduce the bug it exists to remove. Offset the same 10° V INWARD and the
 * junction is 11.5 out along the bisector again — but there it is the true
 * parallel curve, because the offset genuinely eats that far into the notch.
 * The two cases are told apart by which way the path turns relative to the side
 * being offset: toward it, the spans overlap and the junction TRIMS them; away
 * from it, they diverge and the junction EXTENDS them, which is the only case
 * that can run away.
 */

/**
 * How far a mitre may run, as a multiple of the offset distance.
 *
 * Four, which is SVG's `stroke-miterlimit` default and the same trade-off: it
 * bevels corners sharper than about 29° and leaves everything blunter alone, so
 * no ordinary drawing sees it. A fixed constant rather than a setting — §0.1
 * drops sysvar soup, and a number nobody can name a reason to change is not a
 * preference.
 */
const MITRE_LIMIT = 4;

/** One span of the source polyline, already offset, before corner repair. */
interface Span {
  a: Point;
  b: Point;
  /** Present for a curved span; `a`/`b` are its endpoints. */
  arc: Arc | null;
  /** Traversal direction for a curved span, taken from the source bulge sign. */
  ccw: boolean;
}

/** Offset one span. `s` is +1 to the left of travel, −1 to the right. */
function offsetSpan(
  a: Point,
  b: Point,
  arc: Arc | null,
  bulge: number,
  distance: number,
  s: number,
): Span | null {
  if (!arc) {
    const dir = normalize(sub(b, a));
    if (!dir) return null;
    const n = scale(perp(dir), distance * s);
    return { a: add(a, n), b: add(b, n), arc: null, ccw: true };
  }

  // A curved span offsets to a CONCENTRIC arc. Whether the radius grows or
  // shrinks depends on which side of travel the centre is on: offsetting toward
  // the centre shrinks, away from it grows.
  // For a span traversed CCW the centre lies to the LEFT of travel, and to the
  // RIGHT for a CW one. Deriving it from the traversal direction rather than from
  // sideOf(centre, chord) matters: on a semicircle the centre sits exactly on the
  // chord, so the chord test returns 0 and every semicircle would offset the
  // wrong way.
  const ccw = bulge > 0;
  const centreIsLeft = ccw;
  const towardCentre = (s === 1) === centreIsLeft;
  const radius = towardCentre ? arc.radius - distance : arc.radius + distance;
  // Collapsed through its own centre — this span vanishes.
  if (radius <= 0) return null;

  const scaleFrom = (p: Point): Point => {
    const d = normalize(sub(p, arc.center));
    if (!d) return p;
    return add(arc.center, scale(d, radius));
  };
  return {
    a: scaleFrom(a),
    b: scaleFrom(b),
    arc: { ...arc, radius },
    ccw,
  };
}

/** Unit tangent at a span's start (`atEnd` false) or end, along travel. */
function tangentOf(span: Span, atEnd: boolean): Point | null {
  if (!span.arc) return normalize(sub(span.b, span.a));
  const radial = normalize(sub(atEnd ? span.b : span.a, span.arc.center));
  if (!radial) return null;
  // Travelling CCW the tangent is the radius turned a quarter turn CCW; CW is
  // the other way.
  return span.ccw ? perp(radial) : scale(perp(radial), -1);
}

/**
 * Do the two offset spans DIVERGE at this corner — the convex side, where a
 * mitre extends both spans and can therefore run away?
 *
 * Decided from which way the path turns relative to the side being offset: a
 * left turn offset to the left puts the offset INSIDE the turn, where the spans
 * overlap and the junction trims them. That case is the true parallel curve
 * however far out it lands, and capping it would be a bug rather than a fix.
 */
function divergent(prev: Span, next: Span, side: number): boolean {
  const d1 = tangentOf(prev, true);
  const d2 = tangentOf(next, false);
  if (!d1 || !d2) return false;
  const turn = cross(d1, d2);
  // A straight-through joint has no corner to mitre, so nothing to cap either.
  if (isZero(turn)) return false;
  return Math.sign(turn) !== side;
}

/**
 * Where do two offset spans meet? Returns the candidate nearest `hint` — the
 * original corner — because a line/arc pair can meet in two places and only one
 * of them is the corner the user is looking at.
 */
function junction(prev: Span, next: Span, hint: Point): Point | null {
  const candidates: Point[] = [];

  if (!prev.arc && !next.arc) {
    // Unbounded both ways: a mitred corner may lie beyond either span's end.
    const h = lineLine(prev.a, prev.b, next.a, next.b, false, false);
    if (h) candidates.push(h.point);
  } else if (prev.arc && !next.arc) {
    for (const h of lineArc(next.a, next.b, prev.arc, false)) candidates.push(h.point);
  } else if (!prev.arc && next.arc) {
    for (const h of lineArc(prev.a, prev.b, next.arc, false)) candidates.push(h.point);
  } else if (prev.arc && next.arc) {
    // Full circles here, so the sweep filter does not reject a valid corner that
    // sits just outside both offset arcs' current extents.
    const full = (x: Arc): Arc => ({ ...x, startAngle: 0, endAngle: 0 });
    for (const h of arcArc(full(prev.arc), full(next.arc))) candidates.push(h.point);
  }

  if (!candidates.length) return null;
  let best = candidates[0];
  let bestD = dist(best, hint);
  for (const c of candidates.slice(1)) {
    const d = dist(c, hint);
    if (d < bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}

/**
 * Offset a polyline by `distance`, toward the side `through` falls on.
 *
 * Returns null when the result would be degenerate — fewer than two surviving
 * vertices, or a source that is not a usable polyline.
 */
export function offsetPolyline(
  e: PolylineEntity,
  distance: number,
  through: Point,
): PolylineEntity | null {
  if (!(distance > 0)) return null;
  const segs = polylineSegments(e);
  if (!segs.length) return null;

  // Which side is the pick on? Decided against the span the pick is genuinely
  // nearest, so the answer is meaningful for a shape that wraps around the pick.
  //
  // Measured PERPENDICULARLY, not to the endpoints: endpoint distance ties on any
  // symmetric shape (a square picked at its centre-right is equidistant from two
  // corners), and the tie-break would then decide the offset direction
  // arbitrarily.
  let side = 0;
  let bestD = Infinity;
  for (const seg of segs) {
    if (seg.arc) {
      const d = Math.abs(dist(through, seg.arc.center) - seg.arc.radius);
      if (d >= bestD) continue;
      bestD = d;
      // A curved span's side must be decided RADIALLY, not against its chord: for
      // any semicircle the centre lies exactly ON the chord, so `sideOf` returns
      // 0 there and cannot tell shrink from grow. Inside the circle means toward
      // the centre, and for a CCW span the centre is to the LEFT of travel.
      const towardCentre = dist(through, seg.arc.center) < seg.arc.radius;
      const ccw = seg.bulge > 0;
      side = towardCentre === ccw ? 1 : -1;
    } else {
      const d = closestOnSegment(through, seg.a, seg.b).distance;
      if (d >= bestD) continue;
      bestD = d;
      side = sideOf(through, seg.a, seg.b);
    }
  }
  if (side === 0) return null; // pick collinear with the nearest span

  const spans: (Span | null)[] = segs.map((seg) =>
    offsetSpan(seg.a, seg.b, seg.arc, seg.bulge, distance, side),
  );
  // Spans that collapsed through their own centre are gone; the corners either
  // side of the gap will be rebuilt against whatever survives.
  const live = spans.filter((s): s is Span => s !== null);
  if (!live.length) return null;

  // Repair each junction between consecutive surviving spans. A junction that
  // is NOT repaired — because the offsets never meet, or because the mitre ran
  // past its limit — leaves both spans at their own ends and is bevelled: the
  // vertex builder emits both, so the corner is cut straight across.
  const n = live.length;
  const last = e.closed ? n : n - 1;
  const bevelled = new Array<boolean>(n).fill(false);
  for (let i = 0; i < last; i++) {
    const prev = live[i];
    const next = live[(i + 1) % n];
    // The original corner, used to disambiguate multiple intersections.
    const hint = prev.b;
    const at = junction(prev, next, hint);
    if (!at || (divergent(prev, next, side) && dist(at, hint) > MITRE_LIMIT * distance)) {
      bevelled[i] = true;
      continue;
    }
    prev.b = at;
    next.a = at;
  }

  // Rebuild vertices. A curved span's bulge must be RECOMPUTED, not copied: its
  // endpoints moved during corner repair, so its sweep — and therefore its bulge —
  // changed, even though the radius did not.
  const vertices: PolyVertex[] = [];
  for (let i = 0; i < live.length; i++) {
    const span = live[i];
    let bulge = 0;
    if (span.arc) {
      if (isZero(dist(span.a, span.b))) continue; // span vanished during repair
      bulge = arcToBulge(span.arc, span.a, span.b, span.ccw);
    }
    vertices.push({ x: span.a.x, y: span.a.y, bulge });
    // A bevelled junction needs this span's OWN end as a vertex too: without it
    // the run would go straight from this span's start to the next span's, which
    // redirects the whole span rather than cutting its corner.
    if (bevelled[i]) vertices.push({ x: span.b.x, y: span.b.y, bulge: 0 });
  }
  // An open polyline needs its final endpoint too; a closed one wraps.
  if (!e.closed) {
    const tail = live[live.length - 1];
    vertices.push({ x: tail.b.x, y: tail.b.y, bulge: 0 });
  }

  // Drop consecutive duplicates left by collapsed spans.
  const cleaned: PolyVertex[] = [];
  for (const v of vertices) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || dist(prev, v) > 1e-9) cleaned.push(v);
  }
  if (cleaned.length < 2) return null;

  return { ...e, vertices: cleaned };
}

/** Perpendicular distance from `through` to the nearest span — Through mode. */
export function polylineOffsetDistance(e: PolylineEntity, through: Point): number | null {
  let best = Infinity;
  for (const seg of polylineSegments(e)) {
    if (seg.arc) {
      best = Math.min(best, Math.abs(dist(through, seg.arc.center) - seg.arc.radius));
    } else {
      const dir = normalize(sub(seg.b, seg.a));
      if (!dir) continue;
      const nrm = perp(dir);
      best = Math.min(
        best,
        Math.abs((through.x - seg.a.x) * nrm.x + (through.y - seg.a.y) * nrm.y),
      );
    }
  }
  return Number.isFinite(best) && !isZero(best) ? best : null;
}

export { bulgeToArc };
