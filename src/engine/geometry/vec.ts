import type { Point } from "../viewport/camera";

export type { Point };

/**
 * Vector primitives and — more importantly — the tolerance policy for the whole
 * kernel.
 *
 * plan.md §3.7 rejects rounding coordinates on commit (`toFixed(4)`), because it
 * destroys precision on large-coordinate site plans while not actually solving
 * the float-comparison problem it was aimed at. This module is the replacement:
 * store full doubles, and compare with an explicit epsilon.
 */

/**
 * Absolute tolerance for coordinates near the origin, in world units.
 *
 * Chosen well below any plausible drafting precision (a micron in a
 * millimetre-unit drawing) but far above double-rounding noise.
 */
export const EPS = 1e-9;

/** One ulp of a double at magnitude 1, i.e. 2^-52. */
export const ULP = 2.220446049250313e-16;

/**
 * FOUR ulps, the measured worst case for placing a point that ought to be exact.
 *
 * ⚠ Measured, not chosen: `lineLine` reconstructs a shared corner to within ONE
 * ulp at every scale — worst of 0.71 to 0.99 ulps over 180 configurations each at
 * 1e3 through 1e12, flat across nine orders — and the perpendicular foot's
 * round trip through `closestOnSegment` lands at 0.6 to 1.5 ulps over the same
 * span. Four is that worst case with margin, and it is ONE constant for both
 * because it is one fact about doubles rather than two judgements about drawings.
 */
export const SAME_POINT_ULPS = 4;

/**
 * How far apart two points may be and still be the same point, at a given reach.
 *
 * ⚠⚠ **A REPRESENTABILITY FLOOR, not a modelling tolerance, and the difference is
 * the whole point.** A flat `t` compares points that can never be closer than one
 * ulp of their own coordinates, so above `t / 2^-52` — 4.5e6 for `EPS`, which is
 * 4.5 km drawn in millimetres — "are these the same point" can never answer yes
 * and a corner reads as a crossing. This says how close two doubles CAN be; a
 * modelling tolerance says how close is close enough to count. Draft removed a
 * scale-RELATIVE tolerance from `regionSelfIntersect` for merging two genuine
 * crossings 0.002 apart at 1e7, and this is five orders below that harm.
 *
 * ⚠⚠ **`reach` is the largest coordinate the COMPUTATION ran on, never the
 * magnitude of the answer, and that mistake was live for one commit.** A corner
 * sitting at the origin of a drawing 1e7 across has coordinates near zero, so a
 * floor taken from the compared points collapses to a flat `EPS` exactly there —
 * and every fixture that verified it had its vertices out at radius `s`, so all
 * of them agreed with the wrong version. The error in placing a point comes from
 * the size of the numbers it was computed from, not from the size of its answer.
 *
 * ⚠ A FLOOR, so below about 1.1e6 `EPS` is the larger and nothing changes.
 */
export const samePointAt = (reach: number): number =>
  Math.max(EPS, SAME_POINT_ULPS * ULP * Math.abs(reach));

/** The largest coordinate magnitude among some points — a `reach` for the above. */
export const reachOfPoints = (...ps: readonly Point[]): number => {
  let m = 0;
  for (const p of ps) {
    const a = Math.abs(p.x);
    const b = Math.abs(p.y);
    if (a > m) m = a;
    if (b > m) m = b;
  }
  return m;
};

/**
 * Compare two scalars for geometric equality.
 *
 * SCALE-RELATIVE, deliberately: a drawing in millimetres on a state-plane
 * coordinate system has values in the millions, where doubles carry ~1e-10
 * relative precision and a fixed absolute epsilon of 1e-9 would call distinct
 * points equal — or, worse, call equal points distinct after a transform. Mixing
 * an absolute floor (for values near zero, where relative comparison degenerates)
 * with a relative term handles both ends of the range.
 */
export function eq(a: number, b: number, eps = EPS): boolean {
  if (a === b) return true; // fast path, and handles ±Infinity
  const diff = Math.abs(a - b);
  if (diff <= eps) return true;
  return diff <= eps * Math.max(Math.abs(a), Math.abs(b));
}

/** Is `a` effectively zero? */
export const isZero = (a: number, eps = EPS): boolean => Math.abs(a) <= eps;

export const pt = (x: number, y: number): Point => ({ x, y });

export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });
export const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;
/** 2D cross product (z of the 3D cross) — sign gives orientation. */
export const cross = (a: Point, b: Point): number => a.x * b.y - a.y * b.x;

export const lengthSq = (a: Point): number => a.x * a.x + a.y * a.y;
export const length = (a: Point): number => Math.hypot(a.x, a.y);
export const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);
export const distSq = (a: Point, b: Point): number => lengthSq(sub(b, a));

export const pointsEqual = (a: Point, b: Point, eps = EPS): boolean =>
  eq(a.x, b.x, eps) && eq(a.y, b.y, eps);

/** Unit vector, or null for a zero-length input (caller must handle it). */
export function normalize(a: Point): Point | null {
  const len = length(a);
  if (isZero(len)) return null;
  return { x: a.x / len, y: a.y / len };
}

/** Rotate 90° counter-clockwise — the left-hand normal. */
export const perp = (a: Point): Point => ({ x: -a.y, y: a.x });

/** Rotate `p` about `origin` by `angle` radians (CCW). */
export function rotate(p: Point, origin: Point, angle: number): Point {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  return {
    x: origin.x + dx * c - dy * s,
    y: origin.y + dx * s + dy * c,
  };
}

/** Direction of `b` from `a`, in radians, 0 = East, CCW positive. */
export const angleTo = (a: Point, b: Point): number => Math.atan2(b.y - a.y, b.x - a.x);

export const TAU = Math.PI * 2;

/** Normalize an angle into [0, 2π). */
export function normalizeAngle(a: number): number {
  const r = a % TAU;
  return r < 0 ? r + TAU : r;
}

/**
 * CCW sweep from `from` to `to`, in [0, 2π).
 *
 * ⚠ **Named `ccwSweep`, not `sweepFrom`, which is what both copies were called.**
 * `sweepCommand.ts` exports its OWN `sweepFrom` — the solid a profile makes along
 * a path — and two exported functions of one name in one codebase is the "name
 * that reads right over a mechanism that is not" this project keeps paying for.
 * It already cost something small: the sweep's caller-counter read 11 callers for
 * the solid one by counting these. It pairs with `arcSweep` in `arc.ts`.
 *
 * ⚠⚠ **ONE definition because there were TWO, and they had DRIFTED.**
 * `chamferCurve.ts` and `filletCurve.ts` each carried a private `sweepFrom` under
 * the identical doc comment, one computing it with `%` and the other by
 * subtracting `2π` in a `while` loop. Found 2026-08-14 by a comment sweep, whose
 * count of `sweepFrom`'s callers read 11 because of them.
 *
 * ⚠ **Measured before they were merged, over a range where a difference MUST
 * show** rather than assumed equivalent — that is the whole reason to look:
 * - In the domain these are actually used in (arc angles and `atan2` results,
 *   so within a couple of turns), **400,000 random pairs agreed EXACTLY** —
 *   max difference 0. So this was never a live defect, and is not sold as one.
 * - Beyond a few turns the loop accumulates rounding: **7.0e-5 rad apart** at
 *   1e5 turns, and at 1e7 radians it took **1,559 µs against 1.07 µs**, because
 *   `while` is O(n) where `%` is one operation.
 * - They part company for a delta below TAU's own ULP (~8.9e-16): the `%` form
 *   reads a FULL TURN, the loop reads ZERO. The `%` form is the one that agrees
 *   with this kernel's convention elsewhere — `arcSweep` maps a zero span to
 *   `TAU` deliberately — and both call sites guard that case anyway, which is
 *   why merging them is observably a no-op.
 *
 * ⚠⚠ **AND THAT NO-OP WAS A/B'd AGAINST THE PRE-MERGE MODULES, not argued.** The
 * `f4a1d55` copies of `chamferCurve.ts`/`filletCurve.ts` were run beside the
 * current ones over 12,000 randomised line/arc cases: **1,155 chamfer solutions
 * and 1,536 arc trims agreed to 12 decimal places**, with vacuity guards so an
 * all-null run could not pass as agreement.
 * ⚠ **The harness was teeth-checked, and the FIRST attempt had no teeth:** adding
 * `1e-7` here changed NOTHING, because every use of this function is a
 * COMPARISON (`toPick <= toTangent`, `angle <= span + EPS`) and a uniform shift
 * lands on both sides. Reversing the direction failed it immediately, which is
 * the check that counts. ⚠ That cancellation is also an independent reason the
 * sub-ULP difference above cannot surface: the callers only ever compare sweeps.
 * ⚠ It also showed `filletBetween` never reaches this function at all — its uses
 * are inside `arcTrimmedTo` and `angleWithin` — so any future A/B should not
 * count that one as evidence.
 */
export const ccwSweep = (from: number, to: number): number => normalizeAngle(to - from);

/** Signed smallest difference b − a, in (−π, π]. */
export function angleDiff(a: number, b: number): number {
  let d = normalizeAngle(b) - normalizeAngle(a);
  if (d > Math.PI) d -= TAU;
  if (d <= -Math.PI) d += TAU;
  return d;
}

/**
 * Shortest distance from p to segment a→b, plus where along it the nearest point
 * falls (`t` clamped to [0,1]).
 */
export function closestOnSegment(
  p: Point,
  a: Point,
  b: Point,
): { point: Point; t: number; distance: number } {
  const ab = sub(b, a);
  const len2 = lengthSq(ab);
  if (isZero(len2)) return { point: a, t: 0, distance: dist(p, a) };
  let t = dot(sub(p, a), ab) / len2;
  t = Math.max(0, Math.min(1, t));
  const point = add(a, scale(ab, t));
  return { point, t, distance: dist(p, point) };
}

/** Perpendicular foot of p on the INFINITE line through a and b, or null. */
export function perpendicularFoot(p: Point, a: Point, b: Point): Point | null {
  const ab = sub(b, a);
  const len2 = lengthSq(ab);
  if (isZero(len2)) return null;
  const t = dot(sub(p, a), ab) / len2;
  return add(a, scale(ab, t));
}

/**
 * Which side of the directed line a→b does p fall on?
 * +1 left, −1 right, 0 collinear (within tolerance).
 *
 * Used by OFFSET and FILLET to resolve the side the user clicked (spec.md §6.7,
 * §6.9). The tolerance scales with the operands so it behaves at any magnitude.
 */
export function sideOf(p: Point, a: Point, b: Point): -1 | 0 | 1 {
  const c = cross(sub(b, a), sub(p, a));
  const magnitude = length(sub(b, a)) * length(sub(p, a));
  if (Math.abs(c) <= EPS * Math.max(1, magnitude)) return 0;
  return c > 0 ? 1 : -1;
}

/**
 * Fold an angle into the half-turn a reader can actually read: (-90°, 90°].
 *
 * Text on a drawing reads from the bottom or the right of the sheet, never
 * upside down (spec.md §6.5, §8.5). A baseline pointing leftwards is turned a
 * further 180° so the glyphs run left-to-right; the line it labels is unchanged.
 *
 * Normalised on BOTH sides of the flip. Skipping the second pass leaves values
 * like 2π stored for text that reads horizontally, and repeated flips then walk
 * the number ever further from zero.
 */
export function readableAngle(a: number): number {
  const norm = (r: number): number => Math.atan2(Math.sin(r), Math.cos(r));
  const r = norm(a);
  return r > Math.PI / 2 || r <= -Math.PI / 2 ? norm(r + Math.PI) : r;
}
