import { t } from "../../i18n/t";
import { arcSweep, arcToBulge, bulgeToArc, pointAtAngle, type Arc } from "./arc";
import { lineArc, lineCircle, lineLine } from "./intersect";
import {
  angleTo,
  closestOnSegment,
  dist,
  EPS,
  isZero,
  normalizeAngle,
  sub,
  TAU,
  type Point,
} from "./vec";
import {
  arcOf,
  ellipseOf,
  entityBounds,
  polylineSegments,
  type Entity,
  type EntityId,
  type XLineEntity,
} from "../scene/entity";
import { curvesOf, intersectCurves } from "./curveIntersect";
import { bsplineOf } from "../scene/entity";
import type { Bounds } from "../viewport/camera";
import {
  bsplinePointAt,
  continuationReach,
  continueBSpline,
  domainOf,
  reverseBSpline,
  splitBSpline,
  type BSpline,
} from "./bspline";
import { closestParamOnEllipse, ellipseSweep, isFullEllipse } from "./ellipse";
import { trimPolyline } from "./trimPolyline";

/**
 * TRIM and EXTEND (spec.md §6.8).
 *
 * The shape of the problem is the same for both, and is entirely about
 * PARAMETERS rather than points:
 *
 *   1. Express the target as a 1-D parameter domain (t ∈ [0,1] for a line, a
 *      relative angle in [0, sweep] for an arc).
 *   2. Map every intersection with every cutter into that domain.
 *   3. Find the pair of parameters BRACKETING the user's click.
 *   4. Remove (trim) or reach for (extend) that span.
 *
 * Doing it in parameter space is what makes the click-side resolution fall out
 * for free — "which piece did they mean" becomes "which two values surround
 * theirs", with no geometric case analysis.
 */

/** What a trim does to the target. The caller turns this into history commands. */
export type TrimOutcome =
  | { kind: "modified"; entity: Entity }
  | { kind: "split"; pieces: [Entity, Entity] }
  | { kind: "deleted" }
  | { kind: "none"; reason: string };

/** Deduplicate sorted parameters that are within tolerance of each other. */
function dedupe(values: number[], tol: number): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (!out.length || Math.abs(v - out[out.length - 1]) > tol) out.push(v);
  }
  return out;
}

/**
 * Parameters along a LINE target where cutters cross it.
 *
 * Cutters are bounded (a cutter only cuts where it actually is), and the target
 * is bounded too for trimming. Self-intersections are excluded by id.
 */
function lineCutParams(
  a: Point,
  b: Point,
  cutters: readonly Entity[],
  selfId: EntityId | null,
  boundedTarget: boolean,
): number[] {
  const out: number[] = [];
  for (const c of cutters) {
    if (c.id === selfId) continue;
    switch (c.type) {
      case "line": {
        const h = lineLine(a, b, c.a, c.b, boundedTarget, true);
        if (h) out.push(h.t1);
        break;
      }
      case "circle": {
        for (const h of lineCircle(a, b, c.center, c.radius, boundedTarget)) out.push(h.t1);
        break;
      }
      case "arc": {
        for (const h of lineArc(a, b, arcOf(c), boundedTarget)) out.push(h.t1);
        break;
      }
      case "polyline": {
        for (const seg of polylineSegments(c)) {
          if (seg.arc) {
            for (const h of lineArc(a, b, seg.arc, boundedTarget)) out.push(h.t1);
          } else {
            const h = lineLine(a, b, seg.a, seg.b, boundedTarget, true);
            if (h) out.push(h.t1);
          }
        }
        break;
      }
    }
  }
  return out;
}

/** Intersection ANGLES on a circle/arc target where cutters cross it. */
function arcCutAngles(
  arc: Arc,
  cutters: readonly Entity[],
  selfId: EntityId | null,
): number[] {
  const out: number[] = [];
  const push = (p: Point) => out.push(angleTo(arc.center, p));
  for (const c of cutters) {
    if (c.id === selfId) continue;
    switch (c.type) {
      case "line":
        for (const h of lineCircle(c.a, c.b, arc.center, arc.radius, true)) push(h.point);
        break;
      case "circle":
      case "arc": {
        const other =
          c.type === "circle"
            ? { center: c.center, radius: c.radius, startAngle: 0, endAngle: 0 }
            : arcOf(c);
        // Circle-vs-circle intersections, then filtered to the cutter's own sweep.
        for (const h of circleHits(arc, other)) push(h);
        break;
      }
      case "polyline":
        for (const seg of polylineSegments(c)) {
          if (seg.arc) {
            for (const h of circleHits(arc, seg.arc)) push(h);
          } else {
            for (const h of lineCircle(seg.a, seg.b, arc.center, arc.radius, true)) push(h.point);
          }
        }
        break;
    }
  }
  return out;
}

/** Points where the target circle meets another arc, respecting the OTHER's sweep. */
function circleHits(target: Arc, other: Arc): Point[] {
  const d = dist(target.center, other.center);
  if (isZero(d)) return [];
  const r1 = target.radius;
  const r2 = other.radius;
  if (d > r1 + r2 + EPS || d < Math.abs(r1 - r2) - EPS) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h2 = Math.max(0, r1 * r1 - a * a);
  const h = Math.sqrt(h2);
  const ux = (other.center.x - target.center.x) / d;
  const uy = (other.center.y - target.center.y) / d;
  const bx = target.center.x + ux * a;
  const by = target.center.y + uy * a;
  const cands = isZero(h)
    ? [{ x: bx, y: by }]
    : [
        { x: bx - uy * h, y: by + ux * h },
        { x: bx + uy * h, y: by - ux * h },
      ];
  // A full circle (start === end) cuts everywhere on it; an arc only on its sweep.
  const otherFull = normalizeAngle(other.endAngle - other.startAngle) === 0;
  return cands.filter((p) => {
    if (otherFull) return true;
    const rel = normalizeAngle(angleTo(other.center, p) - other.startAngle);
    return rel <= arcSweep(other) + EPS;
  });
}

/**
 * Find the two parameters bracketing `at` within `[lo, hi]`.
 *
 * Returns the span to remove. `null` when no cut bounds the click on either side,
 * which per spec.md §6.8 means IGNORE — deleting a whole entity because the user
 * clicked a part of it with no intersections is hostile.
 */
function bracket(
  params: readonly number[],
  at: number,
  lo: number,
  hi: number,
): { from: number; to: number } | null {
  let below = -Infinity;
  let above = Infinity;
  for (const p of params) {
    if (p <= lo + EPS || p >= hi - EPS) continue; // endpoints are not cuts
    if (p < at && p > below) below = p;
    if (p > at && p < above) above = p;
  }
  if (below === -Infinity && above === Infinity) return null;
  return {
    from: below === -Infinity ? lo : below,
    to: above === Infinity ? hi : above,
  };
}

/**
 * The parameters along an ELLIPSE target where cutters cross it, relative to
 * its own start, and the click's parameter alongside.
 *
 * `intersectCurves` reports `u ∈ [0,1]` across the sweep, which is exactly the
 * relative measure `bracket` wants — so an ellipse needs no angle arithmetic of
 * its own, unlike an arc, whose cutters arrive as absolute angles.
 */
function ellipseCuts(
  e: Extract<Entity, { type: "ellipse" }>,
  cutters: readonly Entity[],
  click: Point,
): { cuts: number[]; at: number; sweep: number } {
  const shape = ellipseOf(e);
  const [curve] = curvesOf(e);
  const cuts: number[] = [];
  for (const c of cutters) {
    if (c.id === e.id) continue; // an entity does not cut itself
    for (const other of curvesOf(c)) {
      for (const h of intersectCurves(curve, other)) cuts.push(h.u);
    }
  }
  const sweep = ellipseSweep(shape);
  const start = shape.startParam ?? 0;
  // The click's own position along the sweep, in the same 0..1 measure.
  const at = normalizeAngle(closestParamOnEllipse(shape, click) - start) / sweep;
  return { cuts: dedupe(cuts, 1e-9), at: Math.max(0, Math.min(1, at)), sweep };
}

/**
 * TRIM an ellipse or elliptical arc.
 *
 * The same shape as `trimArc`, and for the same reason: a sub-range of an
 * ellipse IS an ellipse — an elliptical arc with new parameters — so trimming
 * one changes two numbers rather than producing a different kind of thing. That
 * is exactly what a SPLINE cannot do, which is why this exists and that refuses.
 */
function trimEllipse(
  e: Extract<Entity, { type: "ellipse" }>,
  cutters: readonly Entity[],
  click: Point,
  nextId: () => EntityId,
): TrimOutcome {
  const shape = ellipseOf(e);
  const { cuts, at, sweep } = ellipseCuts(e, cutters, click);
  const start = shape.startParam ?? 0;
  const param = (u: number) => start + sweep * u;

  if (isFullEllipse(shape)) {
    // A closed ellipse has no ends, so the click's span wraps: removing one
    // span from a closed curve always leaves exactly ONE arc, however many
    // other cuts there are.
    if (cuts.length < 2) {
      return { kind: "none", reason: t("trim.refuse.ellipseNeedsTwo") };
    }
    let before = -Infinity;
    let after = Infinity;
    for (const c of cuts) {
      if (c <= at && c > before) before = c;
      if (c > at && c < after) after = c;
    }
    if (before === -Infinity) before = cuts[cuts.length - 1];
    if (after === Infinity) after = cuts[0];
    return {
      kind: "modified",
      entity: { ...e, startParam: param(after), endParam: param(before) },
    };
  }

  const span = bracket(cuts, at, 0, 1);
  if (!span) return { kind: "none", reason: t("trim.refuse.arcNoBound") };

  const startsAtEnd = span.from <= EPS;
  const endsAtEnd = span.to >= 1 - EPS;
  // ⚠ **UNREACHABLE, and kept rather than deleted.** `startsAtEnd` needs
  // `below === -Infinity` and `endsAtEnd` needs `above === Infinity`, and
  // `bracket` returns null when both are — so this line cannot run. The cause is
  // its deliberate rule that "endpoints are not cuts": a cutter through both ends
  // bounds the whole entity and still trims nothing, which `trimNoCutters.test.ts`
  // asserts. §6.8's "no intersections" [OPEN] weighed ignoring the click against
  // DELETING the whole entity; deleting was never what this kernel did.
  //
  // Kept because it is the honest answer if that rule ever changes, and deleting
  // it would silently make a future endpoint-counts-as-a-cut change return a
  // zero-length entity instead of nothing.
  if (startsAtEnd && endsAtEnd) return { kind: "deleted" };
  if (startsAtEnd) return { kind: "modified", entity: { ...e, startParam: param(span.to) } };
  if (endsAtEnd) return { kind: "modified", entity: { ...e, endParam: param(span.from) } };

  // A cut out of the MIDDLE leaves two arcs. The original keeps the first and a
  // NEW id takes the second, which is what TRIM does to a line and an arc too —
  // without it both pieces would be the same entity and the drawing would hold
  // one of them twice.
  return {
    kind: "split",
    pieces: [
      { ...e, endParam: param(span.from) },
      { ...e, id: nextId(), startParam: param(span.to) },
    ],
  };
}

/**
 * EXTEND an elliptical arc to the nearest boundary past the end aimed at.
 *
 * An arc reaches further round its own ellipse — the shape does not change,
 * only how much of it is drawn — which is why this is expressible at all. A
 * CLOSED ellipse has nothing to extend: it already goes all the way round.
 */
function extendEllipse(
  e: Extract<Entity, { type: "ellipse" }>,
  cutters: readonly Entity[],
  click: Point,
): TrimOutcome {
  const shape = ellipseOf(e);
  if (isFullEllipse(shape)) {
    return { kind: "none", reason: t("extend.refuse.ellipseClosed") };
  }
  const sweep = ellipseSweep(shape);
  const start = shape.startParam ?? 0;

  // Which end did the drafter aim at? The one whose own parameter the click is
  // nearer to along the sweep — not the nearer POINT, which on a curve that
  // doubles back can be the far end.
  const at = normalizeAngle(closestParamOnEllipse(shape, click) - start) / sweep;
  const nearStart = at <= 0.5;

  // Search the WHOLE ellipse, then keep only the crossings beyond the end being
  // extended. The extension runs round the ellipse the arc is part of, which is
  // the ellipse equivalent of a line's infinite extension.
  const full: Extract<Entity, { type: "ellipse" }> = {
    ...e,
    startParam: undefined,
    endParam: undefined,
  };
  const [curve] = curvesOf(full);
  const params: number[] = [];
  for (const c of cutters) {
    if (c.id === e.id) continue;
    for (const other of curvesOf(c)) {
      for (const h of intersectCurves(curve, other)) params.push(h.u * TAU);
    }
  }

  // Distance ROUND the ellipse from the end being extended, in the direction
  // the extension goes: backwards from the start, forwards from the end.
  const from = nearStart ? start : start + sweep;
  const reach = params
    .map((p) => (nearStart ? normalizeAngle(from - p) : normalizeAngle(p - from)))
    // Strictly past the end, and not all the way round onto the arc itself.
    .filter((d) => d > EPS && d < TAU - sweep - EPS);
  if (!reach.length) return { kind: "none", reason: t("extend.refuse.noBoundary") };

  const nearest = Math.min(...reach);
  return {
    kind: "modified",
    entity: nearStart
      ? { ...e, startParam: start - nearest }
      : { ...e, endParam: start + sweep + nearest },
  };
}

/** TRIM a line target. */
function trimLine(
  e: Extract<Entity, { type: "line" }>,
  cutters: readonly Entity[],
  click: Point,
  nextId: () => EntityId,
): TrimOutcome {
  const params = dedupe(lineCutParams(e.a, e.b, cutters, e.id, true), 1e-9);
  const at = closestOnSegment(click, e.a, e.b).t;
  const span = bracket(params, at, 0, 1);
  if (!span) return { kind: "none", reason: t("trim.refuse.objectNoBound") };

  const pointAt = (u: number): Point => ({
    x: e.a.x + (e.b.x - e.a.x) * u,
    y: e.a.y + (e.b.y - e.a.y) * u,
  });

  const startsAtEnd = span.from <= EPS;
  const endsAtEnd = span.to >= 1 - EPS;

  // ⚠ **UNREACHABLE, and kept rather than deleted.** `startsAtEnd` needs
  // `below === -Infinity` and `endsAtEnd` needs `above === Infinity`, and
  // `bracket` returns null when both are — so this line cannot run. The cause is
  // its deliberate rule that "endpoints are not cuts": a cutter through both ends
  // bounds the whole entity and still trims nothing, which `trimNoCutters.test.ts`
  // asserts. §6.8's "no intersections" [OPEN] weighed ignoring the click against
  // DELETING the whole entity; deleting was never what this kernel did.
  //
  // Kept because it is the honest answer if that rule ever changes, and deleting
  // it would silently make a future endpoint-counts-as-a-cut change return a
  // zero-length entity instead of nothing.
  if (startsAtEnd && endsAtEnd) return { kind: "deleted" };
  if (startsAtEnd) return { kind: "modified", entity: { ...e, a: pointAt(span.to) } };
  if (endsAtEnd) return { kind: "modified", entity: { ...e, b: pointAt(span.from) } };

  // Trimmed in the middle: the original is replaced by the two outer pieces. Both
  // inherit its layer and appearance (spec.md §6.8 property preservation).
  return {
    kind: "split",
    pieces: [
      { ...e, b: pointAt(span.from) },
      { ...e, id: nextId(), a: pointAt(span.to) },
    ],
  };
}

/**
 * The parameter on a curve nearest a picked point, in the curve's own [0,1].
 *
 * ⚠ Through the `Curve` abstraction rather than a spline evaluator of its own —
 * `at` is the same function the intersector and the sampler use, so "where did
 * they click" and "where do the cutters cross" cannot answer in different
 * frames. A second evaluator is the thing that eventually disagrees.
 */
function closestParamOnCurve(curve: ReturnType<typeof curvesOf>[number], p: Point): number {
  const samples = curve.samples(0);
  let best = 0;
  let bestD = Infinity;
  for (const s of samples) {
    const d = (s.p.x - p.x) ** 2 + (s.p.y - p.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = s.u;
    }
  }
  // Refine within one sample step. The bracket only has to land in the right
  // span between two cutters, so this is about resolving a span rather than a
  // point — but a coarse sampling on a long curve can put the click on the
  // wrong side of a nearby cut, and that is a visibly wrong piece to delete.
  let step = samples.length > 1 ? 1 / (samples.length - 1) : 0.5;
  for (let i = 0; i < 40; i++) {
    step /= 2;
    for (const u of [best - step, best + step]) {
      if (u < 0 || u > 1) continue;
      const q = curve.at(u);
      const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = u;
      }
    }
  }
  return best;
}

/**
 * EXTEND a spline target, along the curve's OWN continuation.
 *
 * ⚠⚠ **Nothing is invented, which is why this is allowed where §5.8 refused.** A
 * clamped B-spline's end span is a polynomial defined everywhere; continuing it
 * RECOVERS what the curve already is. That is TRIM's argument at the other end,
 * and it keeps the house rule every sibling follows — a line extends along its
 * infinite line, an arc round its own circle, and a quarter-circle spline round
 * its own circle to machine precision.
 *
 * ## ⚠⚠ The search is EXHAUSTIVE, and it had to be
 *
 * `continuationReach` gives a PROVABLE limit: the Cauchy bound past which the
 * curve is permanently outside the cutters' box, and the first pole if it is
 * rational. **A search with a chosen cap would report "no boundary there" when it
 * meant "I did not look far enough"** — two facts through one sentence, and the
 * defect this repository fixed in the STEP path the same day. Line and arc EXTEND
 * are both exhaustive; this is not allowed to be the quiet sibling.
 */
function extendSpline(
  e: Extract<Entity, { type: "spline" }>,
  cutters: readonly Entity[],
  click: Point,
): TrimOutcome {
  // ⚠ The 0.16%: §5.8's fit-point sentence is true of these and of nothing else.
  if (!e.nurbs) return { kind: "none", reason: t("extend.refuse.spline") };
  const others = cutters.filter((c) => c.id !== e.id);
  if (!others.length) return { kind: "none", reason: t("extend.refuse.noBoundary") };

  const s = bsplineOf(e.nurbs);
  const [lo, hi] = domainOf(s);
  // ⚠ Which end, as `line` reads `nearA` and `arc` reads `nearStart`.
  const nearStart = dist(click, bsplinePointAt(s, lo)) <= dist(click, bsplinePointAt(s, hi));
  // ⚠⚠ Reversed for the near end, so ONE search serves both directions. Two
  // mirrored searches is two places for "the first boundary that way" to drift.
  const forward = nearStart ? reverseBSpline(s) : s;
  const [, fwdHi] = domainOf(forward);

  const asEntity = (b: BSpline): Entity =>
    ({
      ...e,
      nurbs: {
        degree: b.degree,
        controls: b.controls,
        knots: b.knots,
        ...(b.weights ? { weights: b.weights } : {}),
      },
    }) as Entity;

  /** The result, back in the original orientation and at the original parameters. */
  const grow = (to: number): TrimOutcome => {
    const grown = continueBSpline(forward, to);
    if (!grown) return { kind: "none", reason: t("extend.refuse.noBoundary") };
    if (!nearStart) return { kind: "modified", entity: asEntity(grown) };
    // ⚠ Reversing alone reflects about the GROWN domain, which moves the
    // untouched portion. Translating back is what keeps its parameters.
    const flipped = reverseBSpline(grown);
    const shift = lo - (to - fwdHi) - domainOf(flipped)[0];
    return {
      kind: "modified",
      entity: asEntity({ ...flipped, knots: flipped.knots.map((k) => k + shift) }),
    };
  };

  let box: Bounds | null = null;
  for (const c of others) {
    const b = entityBounds(c);
    box =
      box === null
        ? { ...b }
        : {
            minX: Math.min(box.minX, b.minX),
            minY: Math.min(box.minY, b.minY),
            maxX: Math.max(box.maxX, b.maxX),
            maxY: Math.max(box.maxY, b.maxY),
          };
  }
  if (!box) return { kind: "none", reason: t("extend.refuse.noBoundary") };

  const reach = continuationReach(forward, box);
  // ⚠⚠ TWO DIFFERENT FACTS, and one sentence for both would be a lie in whichever
  // case it was not written for. A pole means the boundary is met only on the far
  // side of the curve's own infinity — reachable in the algebra, not a shape that
  // can be drawn — which is not "no boundary in that direction".
  if (!(reach.limit > fwdHi) && !(reach.boxLimit > fwdHi)) {
    return { kind: "none", reason: t("extend.refuse.noBoundary") };
  }

  /**
   * ⚠⚠ **SEARCHED IN PIECES, and that is a defect this had before it was
   * measured.** Extending straight to `reach.limit` and intersecting once MISSES
   * crossings: near a pole the continuation sweeps thousands of units, so
   * `Curve.samples` spends its budget on the excursion and a crossing early in
   * the extension falls between samples.
   *
   * ⚠ Measured on a rational quadratic with `w = 2`, pole at 1.366. The curve
   * passes `x = 10` at `t ≈ 1.31` while still inside the cutter's extent, and the
   * single-shot search answered **"the boundary is past your curve's infinity"**
   * — a confident refusal about a crossing that was right there. **The exhaustive
   * PARAMETER range was correct and did not save it: resolution WITHIN the range
   * is a second way to miss, and it needed its own answer.**
   *
   * So each step searches only what is NEW since the last, split off with
   * `splitBSpline`. Every piece is short, so every piece samples properly, and
   * the first step that finds anything holds the nearest crossing.
   */
  const searchBetween = (from: number, to: number): number | null => {
  let searchedTo = from;
  for (let k = 1; k <= 40; k++) {
    // ⚠⚠ EACH STEP HALVES WHAT REMAINS, rather than doubling what is done. The
    // first version doubled and was FINE near the start and COARSE near the
    // limit — backwards, because the curve moves fastest approaching a pole, so
    // the coarse pieces landed exactly where the geometry was wildest. Measured:
    // `w = 2` reached `x = 10` and still missed `x = 100`, which it passes at
    // `t ≈ 1.361` against a pole at 1.366. Halving the remainder puts the fine
    // pieces where the motion is.
    const step = Math.min(from + (to - from) * (1 - 2 ** -k), to);
    if (!(step > searchedTo)) continue;
    const grownTo = continueBSpline(forward, step);
    if (!grownTo) break;
    const halves = splitBSpline(grownTo, searchedTo);
    const piece = halves ? halves[1] : grownTo;
    const [pLo, pHi] = domainOf(piece);
    const pieceCurve = curvesOf(asEntity(piece))[0];
    if (!pieceCurve) break;
    const found: number[] = [];
    for (const c of others) {
      for (const other of curvesOf(c)) {
        for (const x of intersectCurves(pieceCurve, other)) found.push(pLo + (pHi - pLo) * x.u);
      }
    }
    const hits = found.filter((u) => u > from + EPS).sort((a, b) => a - b);
    if (hits.length) return hits[0];
    searchedTo = step;
  }
  return null;
  };

  const reachable = searchBetween(fwdHi, reach.limit);
  if (reachable !== null) return grow(reachable);

  /**
   * ⚠⚠ **WHICH REFUSAL, and the first version of this got it wrong.** It said
   * "through infinity" whenever the curve HAD a pole — so a boundary that simply
   * is not there got a confident sentence about a branch it was never on.
   * **Same two-facts-one-sentence defect this function was built to avoid, one
   * level down and in my own code.**
   *
   * ⚠ So the far branch is actually searched before that claim is made. It is
   * only true if the boundary is genuinely out there past the pole.
   */
  if (reach.poleAt !== null && reach.boxLimit > reach.poleAt) {
    const pastPole = searchBetween(reach.poleAt, reach.boxLimit);
    if (pastPole !== null) return { kind: "none", reason: t("extend.refuse.splineThroughInfinity") };
  }
  return { kind: "none", reason: t("extend.refuse.noBoundary") };
}


/**
 * TRIM a spline target.
 *
 * ⚠⚠ **§5.8's refusal stays, and is now aimed only where its argument is true.**
 * *"A sub-range of a curve through its points is not a curve through any subset
 * of them"* is a statement about FIT POINTS. It is not true of a NURBS, which
 * knot insertion splits into two curves of the same degree that ARE the original
 * over their halves — nothing re-fitted, nothing approximated.
 *
 * ⚠ **Measured: 16 of the corpus's 10,194 splines carry fit points — 0.16%**, all
 * sixteen in `basement_v1`. The other 10,178 were refused for a reason that was
 * never about them.
 *
 * ⚠⚠ **The intersector's `u` is NORMALISED to [0,1]; the knot domain may be
 * anything.** `nurbsCurve` maps `u` to `lo + (hi−lo)·u`, so a cut parameter
 * handed straight to `splitBSpline` would be a different place on every curve
 * whose knots are not already [0,1]. Bracketing happens in the normalised frame
 * and the map to knots is explicit.
 */
function trimSpline(
  e: Extract<Entity, { type: "spline" }>,
  cutters: readonly Entity[],
  click: Point,
  nextId: () => EntityId,
): TrimOutcome {
  // ⚠ The 0.16%. `nurbs` absent IS `FitPointSpline`, and §5.8's sentence is
  // exactly right about it.
  if (!e.nurbs) return { kind: "none", reason: t("trim.refuse.spline") };

  const curve = curvesOf(e)[0];
  if (!curve) return { kind: "none", reason: t("trim.refuse.spline") };

  const params: number[] = [];
  for (const c of cutters) {
    if (c.id === e.id) continue;
    for (const other of curvesOf(c)) {
      for (const x of intersectCurves(curve, other)) params.push(x.u);
    }
  }
  const span = bracket(dedupe(params, 1e-9), closestParamOnCurve(curve, click), 0, 1);
  if (!span) return { kind: "none", reason: t("trim.refuse.objectNoBound") };

  const s = bsplineOf(e.nurbs);
  const [lo, hi] = domainOf(s);
  const knot = (u: number): number => lo + (hi - lo) * u;
  const piece = (b: BSpline, id?: EntityId): Entity =>
    ({
      ...e,
      ...(id === undefined ? {} : { id }),
      nurbs: {
        degree: b.degree,
        controls: b.controls,
        knots: b.knots,
        ...(b.weights ? { weights: b.weights } : {}),
      },
    }) as Entity;

  const startsAtEnd = span.from <= EPS;
  const endsAtEnd = span.to >= 1 - EPS;
  if (startsAtEnd && endsAtEnd) return { kind: "deleted" };

  if (startsAtEnd) {
    const cut = splitBSpline(s, knot(span.to));
    return cut ? { kind: "modified", entity: piece(cut[1]) } : { kind: "none", reason: t("trim.refuse.objectNoBound") };
  }
  if (endsAtEnd) {
    const cut = splitBSpline(s, knot(span.from));
    return cut ? { kind: "modified", entity: piece(cut[0]) } : { kind: "none", reason: t("trim.refuse.objectNoBound") };
  }

  // ⚠ Two splits of the ORIGINAL rather than one split of a half. Chaining would
  // re-derive the second cut's parameter inside a curve whose domain has already
  // changed, which is the same frame mistake one level down.
  const first = splitBSpline(s, knot(span.from));
  const second = splitBSpline(s, knot(span.to));
  if (!first || !second) return { kind: "none", reason: t("trim.refuse.objectNoBound") };
  return { kind: "split", pieces: [piece(first[0]), piece(second[1], nextId())] };
}

/** TRIM a circle or arc target. */
function trimArc(
  e: Extract<Entity, { type: "arc" | "circle" }>,
  cutters: readonly Entity[],
  click: Point,
  nextId: () => EntityId,
): TrimOutcome {
  const isCircle = e.type === "circle";
  const arc: Arc = isCircle
    ? { center: e.center, radius: e.radius, startAngle: 0, endAngle: 0 }
    : arcOf(e);
  const sweep = arcSweep(arc);

  const rel = (ang: number) => normalizeAngle(ang - arc.startAngle);
  const angles = dedupe(
    arcCutAngles(arc, cutters, e.id)
      .map(rel)
      .filter((r) => r <= sweep + EPS),
    1e-9,
  );
  const at = rel(angleTo(arc.center, click));

  if (isCircle) {
    // A circle has no endpoints, so the click's span wraps: find the cut before
    // and after it cyclically. Removing one span from a closed curve always
    // leaves exactly ONE arc, however many other cuts exist.
    if (angles.length < 2) {
      return { kind: "none", reason: t("trim.refuse.circleNeedsTwo") };
    }
    let before = -Infinity;
    let after = Infinity;
    for (const a of angles) {
      if (a <= at && a > before) before = a;
      if (a > at && a < after) after = a;
    }
    // Wrap around when the click sits outside the outermost pair.
    if (before === -Infinity) before = angles[angles.length - 1];
    if (after === Infinity) after = angles[0];

    const startAngle = arc.startAngle + after;
    const endAngle = arc.startAngle + before;
    // The survivor runs from the cut AFTER the click round to the cut BEFORE it —
    // a circle becomes an arc, which is the whole point.
    return {
      kind: "modified",
      entity: {
        ...e,
        type: "arc",
        center: e.center,
        radius: e.radius,
        startAngle,
        endAngle,
      } as Entity,
    };
  }

  const span = bracket(angles, at, 0, sweep);
  if (!span) return { kind: "none", reason: t("trim.refuse.arcNoBound") };

  const startsAtEnd = span.from <= EPS;
  const endsAtEnd = span.to >= sweep - EPS;
  // ⚠ **UNREACHABLE, and kept rather than deleted.** `startsAtEnd` needs
  // `below === -Infinity` and `endsAtEnd` needs `above === Infinity`, and
  // `bracket` returns null when both are — so this line cannot run. The cause is
  // its deliberate rule that "endpoints are not cuts": a cutter through both ends
  // bounds the whole entity and still trims nothing, which `trimNoCutters.test.ts`
  // asserts. §6.8's "no intersections" [OPEN] weighed ignoring the click against
  // DELETING the whole entity; deleting was never what this kernel did.
  //
  // Kept because it is the honest answer if that rule ever changes, and deleting
  // it would silently make a future endpoint-counts-as-a-cut change return a
  // zero-length entity instead of nothing.
  if (startsAtEnd && endsAtEnd) return { kind: "deleted" };
  if (startsAtEnd) {
    return { kind: "modified", entity: { ...e, startAngle: arc.startAngle + span.to } };
  }
  if (endsAtEnd) {
    return { kind: "modified", entity: { ...e, endAngle: arc.startAngle + span.from } };
  }
  return {
    kind: "split",
    pieces: [
      { ...e, endAngle: arc.startAngle + span.from },
      { ...e, id: nextId(), startAngle: arc.startAngle + span.to },
    ],
  };
}

/**
 * TRIM the clicked part of `target` against `cutters`.
 *
 * In Quick mode the caller passes every visible entity as a cutter (spec.md §6.8);
 * the target excludes itself by id, so a self-intersecting shape still trims
 * against its own other spans only once polylines are supported here.
 */
export function trimEntity(
  target: Entity,
  cutters: readonly Entity[],
  click: Point,
  nextId: () => EntityId,
): TrimOutcome {
  switch (target.type) {
    // Nothing to cut: §6.6 trims a curve BETWEEN cutters, and a point has no
    // stretch between anything. A drafter who picked one gets the refusal the
    // caller composes rather than a silent no-op.
    case "point":
      return { kind: "none", reason: t("trim.refuse.point") };
    /**
     * ⚠⚠ §5.14's region is an AREA, and TRIM cuts a curve between cutters. Its
     * boundary is the RESULT of the booleans that made it, so cutting a piece
     * out of that boundary would leave an area its own operands no longer
     * explain — the shape would still draw, and nothing about it would say why
     * it no longer matched what it was built from. SUBTRACT is what removing
     * part of a region means.
     */
    case "region":
      return { kind: "none", reason: t("trim.refuse.region") };
    case "xline":
      return trimXLine(target, cutters, click, nextId);
    // An array is one entity that draws many, and trimming one item of it is not
    // something the array can express — §6.10's answer to wanting that is to edit
    // the source or to explode. Refused with the reason rather than trimming
    // every item at once, which is the other thing a drafter might have meant and
    // the more destructive of the two.
    case "array":
      return {
        kind: "none",
        reason: t("trim.refuse.array"),
      };
    // A solid is a volume, not line work. TRIM cutting one would have to mean
    // SLICE (§16.13), which is a different command with a plane rather than a
    // curve, so this refuses rather than doing something adjacent.
    case "surface":
      // ⚠ TRIM cuts a curve between cutters. A surface is an area, and cutting a
      // piece from it is SLICE's question with a plane — a different command.
      return { kind: "none", reason: t("trim.refuse.solid") };
    case "solid":
      return { kind: "none", reason: t("trim.refuse.solid") };
    // Trimming needs the parameters where the cutters CROSS, and an ellipse
    // crossed with anything but a straight line is a quartic — a whole
    // intersection family (ellipse × arc, × ellipse, × bulged span) that does
    // not exist yet. Supporting only the line case would be worse than none: a
    // drafter would learn that TRIM works on ellipses and then find it silently
    // does nothing against a circle. Recorded in spec.md §5.6.
    case "ellipse":
      return trimEllipse(target, cutters, click, nextId);
    // NOT an intersection problem, which is worth being exact about: the
    // crossings are computable now (`curveIntersect.ts` finds them, and the
    // Intersection snap uses them). What a trimmed spline is NOT is a SPLINE:
    // this one is defined by the C² curve through its fit points, and an
    // arbitrary sub-range of that curve is not the curve through any subset of
    // them. Cutting one would mean re-fitting — a different curve wearing the
    // same points — which is the sort of silent substitution §5.8 exists to
    // avoid. Recorded there.
    case "spline":
      return trimSpline(target, cutters, click, nextId);
    case "line":
      return trimLine(target, cutters, click, nextId);
    case "circle":
    case "arc":
      return trimArc(target, cutters, click, nextId);
    case "polyline":
      // Delegated: the same parameter-space idea, but the domain is cumulative
      // length along the polyline and bulged spans must be split.
      return trimPolyline(target, cutters, click, nextId);
    case "text":
      return { kind: "none", reason: t("trim.refuse.text") };
    case "table":
      return { kind: "none", reason: t("trim.refuse.table") };
    case "dimension":
      return { kind: "none", reason: t("trim.refuse.dimension") };
    case "blockref":
      return { kind: "none", reason: t("trim.refuse.block") };
    case "hatch":
      return { kind: "none", reason: t("trim.refuse.hatch") };
    case "viewport":
      return { kind: "none", reason: t("trim.refuse.viewport") };
    case "image":
      // ⚠ Pixels, not geometry — and unlike the underlay below the refusal
      // names NO way out, because EXTRACT pulls VECTOR geometry out of a PDF
      // page and a raster has none.
      return { kind: "none", reason: t("trim.refuse.image") };

    case "underlay":
      // §7.5b: paint, not geometry. The refusal names EXTRACT, which is the
      // command that turns the part a drafter wants into something trimmable.
      return { kind: "none", reason: t("trim.refuse.underlay") };
  }
}

/** One span of a polyline as a standalone line, for the extender to work on. */
const makeSpanLine = (from: Entity, a: Point, b: Point) => ({
  ...from,
  type: "line" as const,
  a: { x: a.x, y: a.y },
  b: { x: b.x, y: b.y },
});

/**
 * EXTEND the end of `target` nearest the click out to the closest boundary.
 *
 * The mathematical inverse of trim: the target becomes UNBOUNDED so hits beyond
 * its current endpoint are found, and the nearest one past that end wins.
 */
export function extendEntity(
  target: Entity,
  cutters: readonly Entity[],
  click: Point,
): TrimOutcome {
  switch (target.type) {
    // A point has no end to lengthen toward a boundary.
    case "point":
      return { kind: "none", reason: t("extend.refuse.point") };
    // The inverse of TRIM's refusal, for the same reason: a region's boundary is
    // closed, so there is no end to lengthen. UNION is what growing one means.
    case "region":
      return { kind: "none", reason: t("extend.refuse.region") };
    case "xline":
      return extendXLine(target, cutters, click);
    case "surface":
      return { kind: "none", reason: t("extend.refuse.solid") };
    case "solid":
      return { kind: "none", reason: t("extend.refuse.solid") };
    case "array":
      return {
        kind: "none",
        reason: t("extend.refuse.array"),
      };
    // The same missing intersection family TRIM needs — extending is the inverse
    // operation over the same parameters.
    case "ellipse":
      return extendEllipse(target, cutters, click);
    /**
     * ⚠⚠ **EXTEND ALONG THE CURVE'S OWN CONTINUATION, and the key that used to
     * live here is deleted in the same commit.** It read *"a spline has no shape
     * beyond its ends, so there is nothing there to extend along"* — **written
     * three hours before this, correct when written, and refuted by the thing
     * that replaced it.** A clamped B-spline's end span is a polynomial defined
     * everywhere; its continuation is not invented, it is recovered.
     *
     * ⚠ **A refusal that outlives its reason tells a drafter they cannot do a
     * thing they can do, and nothing fails when it does.** That is the harder
     * direction, so it goes out with its consumer rather than being left to be
     * noticed.
     */
    case "spline":
      return extendSpline(target, cutters, click);
    case "line": {
      // Which end did the user aim at?
      const nearA = dist(click, target.a) <= dist(click, target.b);
      const params = lineCutParams(target.a, target.b, cutters, target.id, false);
      // ⚠ The curve parameter is `u`, not `t`. This block bound `const t` and a
      // filter parameter `t`, and the moment the refusal became
      // `t("extend.refuse.noBoundary")` the call resolved to a NUMBER. tsc
      // caught this one because a number is not callable; `noShadowedT` caught
      // the eleven others, which is the case its header calls invisible to tsc.
      // Extending past `a` means u < 0; past `b` means u > 1.
      const candidates = params.filter((u) => (nearA ? u < -EPS : u > 1 + EPS));
      if (!candidates.length) {
        return { kind: "none", reason: t("extend.refuse.noBoundary") };
      }
      // Nearest boundary = the candidate closest to the endpoint being extended.
      const u = nearA ? Math.max(...candidates) : Math.min(...candidates);
      const d = sub(target.b, target.a);
      const p = { x: target.a.x + d.x * u, y: target.a.y + d.y * u };
      return { kind: "modified", entity: nearA ? { ...target, a: p } : { ...target, b: p } };
    }

    case "arc": {
      const arc = arcOf(target);
      const sweep = arcSweep(arc);
      if (sweep >= TAU - EPS) {
        return { kind: "none", reason: t("extend.refuse.closedCurve") };
      }
      const startPt = pointAtAngle(arc.center, arc.radius, arc.startAngle);
      const endPt = pointAtAngle(arc.center, arc.radius, arc.endAngle);
      const nearStart = dist(click, startPt) <= dist(click, endPt);

      // Cuts anywhere on the arc's circle, expressed relative to the sweep.
      const rels = dedupe(
        arcCutAngles(arc, cutters, target.id).map((a) => normalizeAngle(a - arc.startAngle)),
        1e-9,
      ).filter((r) => r > sweep + EPS); // strictly beyond the current sweep

      if (!rels.length) return { kind: "none", reason: t("extend.refuse.noBoundary") };

      if (nearStart) {
        // Extending backwards from the start: the nearest cut is the LARGEST
        // relative angle, since going back from 0 wraps toward 2π.
        const r = Math.max(...rels);
        return { kind: "modified", entity: { ...target, startAngle: arc.startAngle + r } };
      }
      const r = Math.min(...rels);
      return { kind: "modified", entity: { ...target, endAngle: arc.startAngle + r } };
    }

    case "circle":
      return { kind: "none", reason: t("extend.refuse.circle") };
    case "polyline": {
      // §1.7's gap. A polyline extends at its ENDS, so a closed one has nowhere
      // to go — and the end SPAN is a line or an arc, which this function already
      // knows how to extend. So it is built from that rather than beside it: the
      // span is lifted into a temporary entity, extended by the branch above, and
      // the answer written back into the vertex list. Two implementations of
      // "where does this reach" could disagree; one cannot.
      if (target.closed) {
        return { kind: "none", reason: t("extend.refuse.closedPolyline") };
      }
      const vs = target.vertices;
      if (vs.length < 2) return { kind: "none", reason: t("extend.refuse.polylineTooShort") };

      const atStart = dist(click, vs[0]) <= dist(click, vs[vs.length - 1]);
      // The span at that end, and the vertex whose position the extension moves.
      const i = atStart ? 0 : vs.length - 2;
      const moving = atStart ? 0 : vs.length - 1;
      const a = vs[i];
      const b = vs[i + 1];
      const bulge = a.bulge;

      // The temporary carries the POLYLINE's id, so the cutters exclude the
      // polyline itself exactly as a line excludes itself.
      const span: Entity = bulge
        ? (() => {
            const arc = bulgeToArc(a, b, bulge);
            return arc
              ? ({ ...target, type: "arc", ...arc } as unknown as Entity)
              : (makeSpanLine(target, a, b) as Entity);
          })()
        : (makeSpanLine(target, a, b) as Entity);

      // Aimed at the outer end of that span, whichever end of the polyline it is.
      const aim = atStart ? a : b;
      const out = extendEntity(span, cutters, aim);
      if (out.kind !== "modified") return out;

      const next = [...vs.map((v) => ({ ...v }))];
      if (out.entity.type === "line") {
        const p = atStart ? out.entity.a : out.entity.b;
        next[moving] = { ...next[moving], x: p.x, y: p.y };
      } else if (out.entity.type === "arc") {
        const arc = arcOf(out.entity);
        const p = atStart
          ? pointAtAngle(arc.center, arc.radius, arc.startAngle)
          : pointAtAngle(arc.center, arc.radius, arc.endAngle);
        next[moving] = { ...next[moving], x: p.x, y: p.y };
        // The BULGE has to be recomputed, not carried: the span's sweep changed,
        // and bulge is the tangent of a quarter of it. Left alone, the extended
        // span would keep the old curvature and miss the boundary it was
        // extended to.
        next[i] = {
          ...next[i],
          bulge: arcToBulge(arc, next[i], next[i + 1], bulge > 0),
        };
      }
      return { kind: "modified", entity: { ...target, vertices: next } };
    }
    case "text":
      return { kind: "none", reason: t("extend.refuse.text") };
    case "table":
      return { kind: "none", reason: t("extend.refuse.table") };
    case "dimension":
      return { kind: "none", reason: t("extend.refuse.dimension") };
    case "blockref":
      return { kind: "none", reason: t("extend.refuse.block") };
    case "hatch":
      return { kind: "none", reason: t("extend.refuse.hatch") };
    case "viewport":
      return { kind: "none", reason: t("trim.refuse.viewport") };
    case "image":
      return { kind: "none", reason: t("extend.refuse.image") };

    case "underlay":
      return { kind: "none", reason: t("extend.refuse.underlay") };
  }
}


/**
 * The parameters along a construction line where cutters cross it, in its OWN
 * parameter (distance from `at` along `dir`).
 *
 * Routed through `lineCutParams` on a stand-in segment rather than a second
 * intersection implementation: the segment is unbounded for the crossing test,
 * so which stand-in is used cannot change the answer — only the arithmetic that
 * maps the result back.
 */
function xlineCutParams(e: XLineEntity, cutters: readonly Entity[]): number[] {
  const reach = spanOf(cutters, e.at);
  const a = pointOnXLine(e, -reach);
  const b = pointOnXLine(e, reach);
  const params = lineCutParams(a, b, cutters, e.id, false)
    .map((u) => -reach + u * 2 * reach)
    // A RAY does not exist behind its start, so a cutter there crosses nothing.
    .filter((u) => !e.ray || u >= -EPS);
  return dedupe(params, 1e-9);
}

/** A reach that certainly covers every cutter, derived rather than constant. */
function spanOf(cutters: readonly Entity[], from: Point): number {
  let far = 1;
  for (const c of cutters) {
    const b = entityBounds(c);
    for (const x of [b.minX, b.maxX]) {
      for (const y of [b.minY, b.maxY]) {
        if (Number.isFinite(x) && Number.isFinite(y)) {
          far = Math.max(far, Math.hypot(x - from.x, y - from.y));
        }
      }
    }
  }
  return far * 2;
}

const pointOnXLine = (e: XLineEntity, t: number): Point => ({
  x: e.at.x + e.dir.x * t,
  y: e.at.y + e.dir.y * t,
});

/**
 * TRIM a construction line — **which CHANGES ITS TYPE** (spec.md §5.9).
 *
 * An xline cut once is a ray; a ray cut once is a line; an xline cut in the
 * middle is two rays. That is a deliberate departure from the rule that a
 * trimmed circle may not become an arc, and §5.9 gives the reason: a circle is
 * drawing content whose type is part of what was drawn, while a construction
 * line exists to be consumed, and cutting it back is the normal way to finish
 * with one rather than an edge case.
 */
function trimXLine(
  target: XLineEntity,
  cutters: readonly Entity[],
  click: Point,
  nextId: () => EntityId,
): TrimOutcome {
  const cuts = xlineCutParams(target, cutters);
  if (!cuts.length) {
    return { kind: "none", reason: t("trim.refuse.xlineNoCross") };
  }
  const at = (u: number) => pointOnXLine(target, u);
  const hit = (click.x - target.at.x) * target.dir.x + (click.y - target.at.y) * target.dir.y;

  // Which gap the click is in: before the first cut, between two, or past the
  // last — the same three cases a line has, with "before" and "past" unbounded.
  const after = cuts.filter((c) => c < hit).pop();
  const before = cuts.find((c) => c > hit);

  if (after !== undefined && before !== undefined) {
    // A bite out of the middle. An XLINE leaves two rays pointing away from each
    // other; a RAY leaves the finite piece before the cut plus a ray after it.
    const forward: XLineEntity = { ...target, id: nextId(), at: at(before), ray: true };
    const back: Entity = target.ray
      ? makeLineLike(target, target.at, at(after))
      : { ...target, at: at(after), dir: { x: -target.dir.x, y: -target.dir.y }, ray: true };
    return { kind: "split", pieces: [back, forward] };
  }

  if (before !== undefined) {
    // Clicked before everything: the head goes and what is left starts there.
    return { kind: "modified", entity: { ...target, at: at(before), ray: true } };
  }
  if (after !== undefined) {
    // Clicked past everything: the tail goes. A ray becomes a finite LINE; an
    // xline becomes a ray pointing back the way it came.
    return {
      kind: "modified",
      entity: target.ray
        ? makeLineLike(target, target.at, at(after))
        : { ...target, at: at(after), dir: { x: -target.dir.x, y: -target.dir.y }, ray: true },
    };
  }
  return { kind: "none", reason: t("trim.refuse.xlineNoCross") };
}

/** The same entity as a finite LINE, keeping everything but its geometry. */
function makeLineLike(e: XLineEntity, a: Point, b: Point): Entity {
  const { at: _at, dir: _dir, ray: _ray, type: _type, ...rest } = e;
  void _at;
  void _dir;
  void _ray;
  void _type;
  return { ...rest, type: "line", a: { ...a }, b: { ...b } };
}

/**
 * EXTEND a construction line.
 *
 * An XLINE is already everywhere, so there is nothing to extend and it says so.
 * A RAY has exactly one end — its start — and pushing that back to a crossing
 * behind it is the ordinary EXTEND operation; pushed past every crossing it
 * would become an xline, which EXTEND does not do because there is no boundary
 * to stop at and "extend to nothing" is not an edit.
 */
function extendXLine(
  target: XLineEntity,
  cutters: readonly Entity[],
  click: Point,
): TrimOutcome {
  if (!target.ray) {
    return { kind: "none", reason: t("extend.refuse.xlineInfinite") };
  }
  const reach = spanOf(cutters, target.at);
  const a = pointOnXLine(target, -reach);
  const b = pointOnXLine(target, reach);
  const behind = dedupe(
    lineCutParams(a, b, cutters, target.id, false)
      .map((u) => -reach + u * 2 * reach)
      .filter((u) => u < -EPS),
    1e-9,
  );
  if (!behind.length) {
    return { kind: "none", reason: t("extend.refuse.rayNothingBehind") };
  }
  void click;
  // The NEAREST crossing behind the start, which is where a drafter expects an
  // extension to stop — the same rule a line's extension follows.
  const to = behind[behind.length - 1];
  return { kind: "modified", entity: { ...target, at: pointOnXLine(target, to) } };
}
