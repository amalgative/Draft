import { dist, dot, normalize, reachOfPoints, samePointAt, scale, sub, ccwSweep, type Point } from "./vec";
import { add } from "./vec";

/**
 * Chamfering against ARCS (spec.md §6.9, closing §1.7's last fillet gap).
 *
 * CHAMFER was straight lines only, and it was refused rather than guessed at for
 * a reason this module has to answer first: **a chamfer distance measured along
 * a CURVE is ambiguous.** §6.9 says "two distances" and, for two straight lines,
 * the distance along the entity and the straight distance from the corner are
 * the same number — so the question never came up.
 *
 * **Decided: ARC LENGTH along the entity.**
 *
 * The argument is the constraint each reading implies, not taste. For a line,
 * §6.9's rule is that the distance cannot exceed what is left of the segment
 * beyond the corner — chamfer 10 into a line with 6 to give is refused as too
 * large. Arc length keeps that rule word for word: the limit is the arc's own
 * remaining length. A CHORD replaces it with a different limit that depends on
 * curvature rather than on the entity — the longest chord from a point on a
 * circle of radius R is 2R, so `CHAMFER 10` against an arc of radius 3 would be
 * impossible however long that arc happened to be. A drafter told "10 is too
 * large" for a 40-unit arc has been told something about the maths, not about
 * their drawing.
 *
 * Arc length is also what the number MEANS on a curved edge: a fabricator cuts
 * material measured along the edge, and §5.7's DIVIDE and MEASURE already answer
 * "distance along a curve" with true length rather than with chords.
 *
 * The circular case needs no quadrature — arc length is `R·Δθ` — so the whole of
 * this is a step in angle rather than the Newton solve an ellipse would want.
 */

/** A curve a chamfer can be cut into. Arcs run CCW from start to end. */
export type ChamferCurve =
  | { kind: "line"; a: Point; b: Point }
  | {
      kind: "arc";
      centre: Point;
      radius: number;
      startAngle: number;
      endAngle: number;
    };

export type ChamferFailure =
  | "no-corner"
  | "too-large"
  | "degenerate"
  | "off-arc";

/** Where the chamfer cuts each curve, and the corner it was measured from. */
export interface ChamferSolution {
  at: Point;
  /** Step-back point on the first curve. */
  t1: Point;
  /** Step-back point on the second curve. */
  t2: Point;
}

const EPS = 1e-9;
const TAU = Math.PI * 2;

/** The arc's own sweep, with a full circle reading as 2π rather than 0. */
const arcSweep = (c: Extract<ChamferCurve, { kind: "arc" }>): number => {
  const s = ccwSweep(c.startAngle, c.endAngle);
  return s < EPS ? TAU : s;
};

const angleAt = (c: Extract<ChamferCurve, { kind: "arc" }>, p: Point): number =>
  Math.atan2(p.y - c.centre.y, p.x - c.centre.x);

const onArc = (c: Extract<ChamferCurve, { kind: "arc" }>, angle: number): boolean =>
  ccwSweep(c.startAngle, angle) <= arcSweep(c) + 1e-9;

const pointAt = (c: Extract<ChamferCurve, { kind: "arc" }>, angle: number): Point => ({
  x: c.centre.x + Math.cos(angle) * c.radius,
  y: c.centre.y + Math.sin(angle) * c.radius,
});

/** Every place two curves cross, as an unbounded pair of loci would. */
function crossings(c1: ChamferCurve, c2: ChamferCurve): Point[] {
  if (c1.kind === "line" && c2.kind === "line") {
    const d1 = normalize(sub(c1.b, c1.a));
    const d2 = normalize(sub(c2.b, c2.a));
    if (!d1 || !d2) return [];
    const denom = d1.x * d2.y - d1.y * d2.x;
    if (Math.abs(denom) < EPS) return [];
    const q = sub(c2.a, c1.a);
    const t = (q.x * d2.y - q.y * d2.x) / denom;
    return [add(c1.a, scale(d1, t))];
  }
  if (c1.kind === "arc" && c2.kind === "arc") return circleCircle(c1, c2);
  const line = c1.kind === "line" ? c1 : (c2 as Extract<ChamferCurve, { kind: "line" }>);
  const arc = c1.kind === "arc" ? c1 : (c2 as Extract<ChamferCurve, { kind: "arc" }>);
  return lineCircle(line, arc);
}

function lineCircle(
  line: Extract<ChamferCurve, { kind: "line" }>,
  arc: Extract<ChamferCurve, { kind: "arc" }>,
): Point[] {
  const d = normalize(sub(line.b, line.a));
  if (!d) return [];
  const f = sub(line.a, arc.centre);
  const b = dot(f, d);
  const c = dot(f, f) - arc.radius * arc.radius;
  const disc = b * b - c;
  if (disc < -EPS) return [];
  const root = Math.sqrt(Math.max(0, disc));
  const ts = root < EPS ? [-b] : [-b - root, -b + root];
  return ts.map((t) => add(line.a, scale(d, t)));
}

function circleCircle(
  a: Extract<ChamferCurve, { kind: "arc" }>,
  b: Extract<ChamferCurve, { kind: "arc" }>,
): Point[] {
  const between = sub(b.centre, a.centre);
  const d = Math.hypot(between.x, between.y);
  if (d < EPS || d > a.radius + b.radius + EPS || d < Math.abs(a.radius - b.radius) - EPS) {
    return [];
  }
  const x = (d * d + a.radius * a.radius - b.radius * b.radius) / (2 * d);
  const h2 = a.radius * a.radius - x * x;
  const h = Math.sqrt(Math.max(0, h2));
  const mid = add(a.centre, scale({ x: between.x / d, y: between.y / d }, x));
  if (h < EPS) return [mid];
  const perp = { x: -between.y / d, y: between.x / d };
  return [add(mid, scale(perp, h)), add(mid, scale(perp, -h))];
}

/**
 * The corner the two picks are pointing at.
 *
 * Two curves can cross twice, so a chamfer needs the picks to choose the corner
 * as well as the sides — §6.9 already gives the rule ("the pick points on each
 * entity determine which quadrant is filleted") and this is the same rule one
 * step earlier. The crossing NEAREST BOTH picks is the one being pointed at from
 * both sides; nearest to one of them alone would be decided by whichever pick
 * happened to be sloppier.
 */
export function chamferCorner(
  c1: ChamferCurve,
  c2: ChamferCurve,
  p1: Point,
  p2: Point,
): Point | null {
  let best: Point | null = null;
  let bestScore = Infinity;
  for (const x of crossings(c1, c2)) {
    const score = dist(x, p1) + dist(x, p2);
    if (score < bestScore) {
      bestScore = score;
      best = x;
    }
  }
  return best;
}

/**
 * The point `distance` from `at` along `curve`, in the direction of `pick`.
 *
 * Returns a failure rather than a point when the curve has less than that to
 * give on the picked side — the same rule §6.9 applies to a line, applied to
 * length along a curve.
 */
export function stepBack(
  curve: ChamferCurve,
  at: Point,
  pick: Point,
  distance: number,
): Point | ChamferFailure {
  if (distance < 0) return "degenerate";

  if (curve.kind === "line") {
    const dir = normalize(sub(curve.b, curve.a));
    if (!dir) return "degenerate";
    // The pick direction SNAPPED onto the line, so a sloppy pick still yields an
    // exact direction rather than one a fraction off.
    const toward = dot(sub(pick, at), dir) >= 0 ? dir : scale(dir, -1);
    const keep = dot(sub(curve.a, at), toward) > 0 ? curve.a : curve.b;
    if (distance > dist(at, keep) + 1e-9) return "too-large";
    return add(at, scale(toward, distance));
  }

  const cornerAngle = angleAt(curve, at);
  if (!onArc(curve, cornerAngle)) return "off-arc";
  const pickAngle = angleAt(curve, pick);
  if (!onArc(curve, pickAngle)) return "off-arc";
  if (curve.radius < EPS) return "degenerate";

  // Which way round the circle the picked side lies, and how much arc is there
  // to give on it. The kept portion runs from the corner past the pick to that
  // end, so the step comes off the corner end of it — the same shape as a
  // line's, where the pick decides which tail goes.
  const ccwOfCorner = ccwSweep(cornerAngle, curve.endAngle);
  const goingCcw = ccwSweep(cornerAngle, pickAngle) <= ccwOfCorner + 1e-9;
  const available = goingCcw ? ccwOfCorner : ccwSweep(curve.startAngle, cornerAngle);
  // Arc length is R·Δθ — the whole of why this needs no quadrature.
  const step = distance / curve.radius;
  if (step > available + 1e-9) return "too-large";
  return pointAt(curve, cornerAngle + (goingCcw ? step : -step));
}

/**
 * The whole chamfer: the corner, and where it cuts each curve.
 *
 * Distances are in the order the curves are given, matching §6.9's "first
 * distance applies to the first entity picked".
 */
export function chamferBetween(
  c1: ChamferCurve,
  c2: ChamferCurve,
  p1: Point,
  p2: Point,
  d1: number,
  d2: number,
): { ok: true; result: ChamferSolution } | { ok: false; reason: ChamferFailure } {
  const at = chamferCorner(c1, c2, p1, p2);
  if (!at) return { ok: false, reason: "no-corner" };

  const t1 = stepBack(c1, at, p1, d1);
  if (typeof t1 === "string") return { ok: false, reason: t1 };
  const t2 = stepBack(c2, at, p2, d2);
  if (typeof t2 === "string") return { ok: false, reason: t2 };
  // Zero distances on both sides is §6.9's clean-corner tool and is handled by
  // the caller; here it would be a connector of no length.
  //
  // ⚠ `d1`/`d2` keep a flat `EPS`: those are LENGTHS a drafter typed, and "is
  // the distance you asked for zero" is a question about their number rather
  // than about where the corner sits. Only the point comparison needs a floor.
  if (dist(t1, t2) < samePointAt(chamferReach(c1, c2, at)) && (d1 > EPS || d2 > EPS)) {
    return { ok: false, reason: "degenerate" };
  }
  return { ok: true, result: { at, t1, t2 } };
}

/**
 * The magnitudes a chamfer's arithmetic runs on — the `reach` for `samePointAt`.
 *
 * ⚠⚠ **A flat tolerance here put a spurious zero-length LINE into the drawing.**
 * §6.9's clean-corner tool is a chamfer of 0 and 0, which must add NOTHING: both
 * step-backs land on the corner and the caller adds a connector only if they
 * differ. For two LINES they are equal to the bit — `stepBack` returns
 * `add(at, scale(dir, 0))`, which is `at` exactly, 120/120 at every scale. The
 * ARC branch recomputes the point from an angle, so it lands ulps away, and past
 * 4.5e6 that exceeds the tolerance: measured over 120 rotations, `dist(t1, t2)`
 * cleared 1e-9 in **6 of 120 at 1e7 and 56 of 120 at 1e7.5**, so CHAMFER added a
 * zero-length line to a drawing that had asked it to add nothing.
 *
 * ⚠ An arc's reach is its centre PLUS its radius, not its centre: the points are
 * `centre + r·u`, so that is the magnitude the arithmetic reaches even when the
 * centre is at the origin. Taking the centre alone would collapse the floor to
 * `EPS` for a large arc drawn about the origin — the same shape of mistake as
 * deriving a floor from the compared points.
 *
 * ⚠ Exported so `CHAMFER`'s own connector test uses this rule rather than a
 * second one: the two decide the same question and disagreeing would mean the
 * command adds a connector the geometry says is not there.
 */
export const chamferReach = (c1: ChamferCurve, c2: ChamferCurve, at: Point): number =>
  Math.max(reachOfPoints(at), curveReach(c1), curveReach(c2));

const curveReach = (c: ChamferCurve): number =>
  c.kind === "line" ? reachOfPoints(c.a, c.b) : reachOfPoints(c.centre) + Math.abs(c.radius);
