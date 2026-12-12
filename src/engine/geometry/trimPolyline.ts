import { t } from "../../i18n/t";
import { arcSweep, arcToBulge, type Arc } from "./arc";
import { lineArc, lineLine } from "./intersect";
import {
  angleTo,
  closestOnSegment,
  dist,
  EPS,
  isZero,
  normalizeAngle,
  type Point,
} from "./vec";
import {
  arcOf,
  polylineSegments,
  type Entity,
  type EntityId,
  type PolylineEntity,
  type PolySegment,
  type PolyVertex,
} from "../scene/entity";

/**
 * Trimming a POLYLINE (spec.md §6.8).
 *
 * The parameter-space idea from `trim.ts` generalises: instead of `t ∈ [0,1]` on a
 * line or an angle on an arc, the domain is CUMULATIVE LENGTH along the polyline.
 * Map every cutter intersection into that domain, bracket the click, and remove
 * the span between.
 *
 * The extra work over a single-span target is splitting a BULGED span at an
 * interior point. Bulge encodes the sweep (`tan(sweep/4)`), so cutting one span in
 * two means recomputing a bulge for each half from its own sub-sweep — copying the
 * original to both halves would double the curvature.
 */

/** A position along a polyline. */
export interface PolyParam {
  /** Index into `polylineSegments`. */
  span: number;
  /** 0..1 along that span, by arc length. */
  t: number;
  /** Cumulative length from the polyline's start. */
  s: number;
  point: Point;
}

const spanLength = (seg: PolySegment): number =>
  seg.arc ? seg.arc.radius * arcSweep(seg.arc) : dist(seg.a, seg.b);

/** Where along a bulged span does `p` fall, as a 0..1 sweep fraction? */
function arcFraction(seg: PolySegment, p: Point): number {
  const arc = seg.arc!;
  const sweep = arcSweep(arc);
  if (isZero(sweep)) return 0;
  // Traversal direction: a positive bulge runs CCW, matching the stored arc.
  const ccw = seg.bulge > 0;
  const from = angleTo(arc.center, seg.a);
  const here = angleTo(arc.center, p);
  const rel = ccw ? normalizeAngle(here - from) : normalizeAngle(from - here);
  return Math.min(1, Math.max(0, rel / sweep));
}

/** Nearest position on the polyline to `p`. */
export function paramAtPoint(e: PolylineEntity, p: Point): PolyParam | null {
  const segs = polylineSegments(e);
  if (!segs.length) return null;

  let best: PolyParam | null = null;
  let bestD = Infinity;
  let cumulative = 0;

  segs.forEach((seg, i) => {
    const len = spanLength(seg);
    let point: Point;
    let t: number;
    if (seg.arc) {
      // Project radially onto the arc, then clamp to the sweep.
      const ang = angleTo(seg.arc.center, p);
      const candidate = {
        x: seg.arc.center.x + seg.arc.radius * Math.cos(ang),
        y: seg.arc.center.y + seg.arc.radius * Math.sin(ang),
      };
      t = arcFraction(seg, candidate);
      point = pointOnSpan(seg, t);
    } else {
      const c = closestOnSegment(p, seg.a, seg.b);
      t = c.t;
      point = c.point;
    }
    const d = dist(p, point);
    if (d < bestD) {
      bestD = d;
      best = { span: i, t, s: cumulative + len * t, point };
    }
    cumulative += len;
  });

  return best;
}

/** The point at parameter `t` along one span. */
function pointOnSpan(seg: PolySegment, t: number): Point {
  if (!seg.arc) {
    return { x: seg.a.x + (seg.b.x - seg.a.x) * t, y: seg.a.y + (seg.b.y - seg.a.y) * t };
  }
  const arc = seg.arc;
  const sweep = arcSweep(arc);
  const ccw = seg.bulge > 0;
  const from = angleTo(arc.center, seg.a);
  const ang = ccw ? from + sweep * t : from - sweep * t;
  return { x: arc.center.x + arc.radius * Math.cos(ang), y: arc.center.y + arc.radius * Math.sin(ang) };
}

/** Every point where a cutter crosses the polyline, as parameters. */
function cutParams(
  e: PolylineEntity,
  cutters: readonly Entity[],
): PolyParam[] {
  const segs = polylineSegments(e);
  const hits: Point[] = [];

  for (const c of cutters) {
    if (c.id === e.id) continue; // never cut against itself
    const cutterSegs: { a: Point; b: Point }[] = [];
    const cutterArcs: Arc[] = [];
    if (c.type === "line") cutterSegs.push({ a: c.a, b: c.b });
    else if (c.type === "circle")
      cutterArcs.push({ center: c.center, radius: c.radius, startAngle: 0, endAngle: 0 });
    else if (c.type === "arc") cutterArcs.push(arcOf(c));
    else if (c.type === "polyline") {
      for (const s of polylineSegments(c)) {
        if (s.arc) cutterArcs.push(s.arc);
        else cutterSegs.push({ a: s.a, b: s.b });
      }
    }

    for (const seg of segs) {
      if (seg.arc) {
        for (const cs of cutterSegs) {
          for (const h of lineArc(cs.a, cs.b, seg.arc, true)) hits.push(h.point);
        }
        for (const ca of cutterArcs) {
          for (const h of arcArcHits(seg.arc, ca)) hits.push(h);
        }
      } else {
        for (const cs of cutterSegs) {
          const h = lineLine(seg.a, seg.b, cs.a, cs.b, true, true);
          if (h) hits.push(h.point);
        }
        for (const ca of cutterArcs) {
          for (const h of lineArc(seg.a, seg.b, ca, true)) hits.push(h.point);
        }
      }
    }
  }

  const params: PolyParam[] = [];
  for (const h of hits) {
    const p = paramAtPoint(e, h);
    // Only keep hits that genuinely land ON the polyline, not merely on the
    // infinite extension of one of its spans.
    if (p && dist(p.point, h) < 1e-6) params.push(p);
  }
  params.sort((a, b) => a.s - b.s);

  // Deduplicate coincident cuts, which duplicate cutters would otherwise produce.
  const out: PolyParam[] = [];
  for (const p of params) {
    if (!out.length || Math.abs(p.s - out[out.length - 1].s) > 1e-9) out.push(p);
  }
  return out;
}

/** Arc-vs-arc intersection points, respecting both sweeps. */
function arcArcHits(a: Arc, b: Arc): Point[] {
  const d = dist(a.center, b.center);
  if (isZero(d)) return [];
  if (d > a.radius + b.radius + EPS || d < Math.abs(a.radius - b.radius) - EPS) return [];
  const x = (a.radius * a.radius - b.radius * b.radius + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a.radius * a.radius - x * x));
  const ux = (b.center.x - a.center.x) / d;
  const uy = (b.center.y - a.center.y) / d;
  const bx = a.center.x + ux * x;
  const by = a.center.y + uy * x;
  const cands = isZero(h)
    ? [{ x: bx, y: by }]
    : [
        { x: bx - uy * h, y: by + ux * h },
        { x: bx + uy * h, y: by - ux * h },
      ];
  const onSweep = (arc: Arc, p: Point): boolean => {
    const full = isZero(normalizeAngle(arc.endAngle - arc.startAngle));
    if (full) return true;
    return normalizeAngle(angleTo(arc.center, p) - arc.startAngle) <= arcSweep(arc) + EPS;
  };
  return cands.filter((p) => onSweep(a, p) && onSweep(b, p));
}

/**
 * Vertices for the sub-polyline from `from` to `to`, walking forward and wrapping
 * when the source is closed.
 *
 * Bulges on the two partial end spans are recomputed from their own sub-sweeps.
 */
function subPolyline(
  e: PolylineEntity,
  from: PolyParam,
  to: PolyParam,
): PolyVertex[] {
  const segs = polylineSegments(e);
  const n = segs.length;
  const out: PolyVertex[] = [];

  /** Bulge for the piece of a span between two parameters. */
  const partialBulge = (seg: PolySegment, t0: number, t1: number): number => {
    if (!seg.arc) return 0;
    const p0 = pointOnSpan(seg, t0);
    const p1 = pointOnSpan(seg, t1);
    // arcToBulge measures the sweep between two points in a stated direction;
    // the span's own traversal direction is what the sign must follow.
    return arcToBulge(seg.arc, p0, p1, seg.bulge > 0);
  };

  // First vertex: the cut point, carrying the remainder of its span.
  if (from.span === to.span && from.s <= to.s) {
    // Both cuts inside one span — a single piece.
    out.push({ ...from.point, bulge: partialBulge(segs[from.span], from.t, to.t) });
    out.push({ ...to.point, bulge: 0 });
    return out;
  }

  out.push({ ...from.point, bulge: partialBulge(segs[from.span], from.t, 1) });

  // Whole vertices between the two cuts.
  let i = (from.span + 1) % n;
  const guard = n + 1;
  for (let step = 0; step < guard; step++) {
    if (i === to.span) break;
    const seg = segs[i];
    out.push({ x: seg.a.x, y: seg.a.y, bulge: seg.bulge });
    i = (i + 1) % n;
    if (!e.closed && i === 0) break; // open polylines do not wrap
  }

  // The span the second cut lands in: its start vertex, then the cut point.
  const endSeg = segs[to.span];
  out.push({ x: endSeg.a.x, y: endSeg.a.y, bulge: partialBulge(endSeg, 0, to.t) });
  out.push({ ...to.point, bulge: 0 });
  return out;
}

export type PolyTrimOutcome =
  | { kind: "modified"; entity: Entity }
  | { kind: "split"; pieces: [Entity, Entity] }
  | { kind: "deleted" }
  | { kind: "none"; reason: string };

/**
 * TRIM the clicked part of a polyline.
 *
 * A CLOSED polyline behaves like a circle: removing one span from a closed loop
 * always leaves exactly ONE open polyline, running from the cut after the click
 * round to the cut before it.
 */
export function trimPolyline(
  e: PolylineEntity,
  cutters: readonly Entity[],
  click: Point,
  nextId: () => EntityId,
): PolyTrimOutcome {
  const segs = polylineSegments(e);
  if (!segs.length) return { kind: "none", reason: t("trim.refuse.polylineNoSegments") };

  const params = cutParams(e, cutters);
  if (!params.length) {
    return { kind: "none", reason: t("trim.refuse.polylineNoBound") };
  }
  const at = paramAtPoint(e, click);
  if (!at) return { kind: "none", reason: t("trim.refuse.polylinePointNotFound") };

  const total = segs.reduce((sum, s) => sum + spanLength(s), 0);

  if (e.closed) {
    if (params.length < 2) {
      return { kind: "none", reason: t("trim.refuse.closedPolylineNeedsTwo") };
    }
    // Cyclic bracket, wrapping past the ends.
    let before = params[params.length - 1];
    let after = params[0];
    for (const p of params) {
      if (p.s <= at.s) before = p;
    }
    for (const p of params) {
      if (p.s > at.s) {
        after = p;
        break;
      }
    }
    // Survivor: from the cut AFTER the click round to the cut BEFORE it. The
    // result is OPEN — the loop has been broken.
    const vertices = subPolyline(e, after, before);
    if (vertices.length < 2) return { kind: "deleted" };
    return { kind: "modified", entity: { ...e, closed: false, vertices } };
  }

  // Open: bracket within [0, total].
  let lo: PolyParam | null = null;
  let hi: PolyParam | null = null;
  for (const p of params) {
    if (p.s <= EPS || p.s >= total - EPS) continue; // endpoint cuts are not cuts
    if (p.s < at.s && (!lo || p.s > lo.s)) lo = p;
    if (p.s > at.s && (!hi || p.s < hi.s)) hi = p;
  }
  if (!lo && !hi) {
    return { kind: "none", reason: t("trim.refuse.polylineNoBound") };
  }

  const startParam: PolyParam = { span: 0, t: 0, s: 0, point: { x: segs[0].a.x, y: segs[0].a.y } };
  const lastSeg = segs[segs.length - 1];
  const endParam: PolyParam = {
    span: segs.length - 1,
    t: 1,
    s: total,
    point: { x: lastSeg.b.x, y: lastSeg.b.y },
  };

  if (!lo && hi) {
    // The head is removed; keep from `hi` to the end.
    const vertices = subPolyline(e, hi, endParam);
    if (vertices.length < 2) return { kind: "deleted" };
    return { kind: "modified", entity: { ...e, vertices } };
  }
  if (lo && !hi) {
    const vertices = subPolyline(e, startParam, lo);
    if (vertices.length < 2) return { kind: "deleted" };
    return { kind: "modified", entity: { ...e, vertices } };
  }

  // Interior removal: two pieces, both inheriting layer and appearance.
  const head = subPolyline(e, startParam, lo!);
  const tail = subPolyline(e, hi!, endParam);
  if (head.length < 2 && tail.length < 2) return { kind: "deleted" };
  if (head.length < 2) return { kind: "modified", entity: { ...e, vertices: tail } };
  if (tail.length < 2) return { kind: "modified", entity: { ...e, vertices: head } };
  return {
    kind: "split",
    pieces: [
      { ...e, vertices: head },
      { ...e, id: nextId(), vertices: tail },
    ],
  };
}
