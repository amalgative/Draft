import type { Point } from "./vec";

/**
 * 2D affine transforms, for nested block references (spec.md §7.4).
 *
 * A reference places a definition with an insertion point, a rotation and a
 * scale; a definition may contain further references, to any depth. Drawing one
 * therefore means composing transforms down the tree, and composition is the
 * whole reason this exists rather than passing three loose parameters around —
 * "rotate then translate" and "translate then rotate" differ, and a per-call
 * argument list makes that ordering a decision every caller re-makes.
 *
 * Row-vector convention: `p' = p · M`, so `compose(a, b)` means apply `a` first.
 *
 *   | a  b  0 |
 *   | c  d  0 |
 *   | e  f  1 |
 */
export interface Mat {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export const IDENTITY: Mat = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** Scale about the origin, then rotate, then translate to `at`. */
export function fromTRS(at: Point, rotation: number, scale: number | { x: number; y: number }): Mat {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  /**
   * ⚠⚠ **PER-AXIS, and `Mat` could always express it** — this function was the
   * only narrowing between a block reference and the transform pipeline. Nothing
   * downstream changed when §7.4's scale widened, because a 2×3 affine has
   * carried an unequal x and y since it was written.
   *
   * ⚠ A scalar still means both axes, so the five callers that pass a viewport
   * or an annotation scale are untouched.
   */
  const sx = typeof scale === "number" ? scale : scale.x;
  const sy = typeof scale === "number" ? scale : scale.y;
  return {
    a: sx * cos,
    b: sx * sin,
    c: -sy * sin,
    d: sy * cos,
    e: at.x,
    f: at.y,
  };
}

/** `compose(a, b)` applies `a` first, then `b`. */
export function compose(m: Mat, n: Mat): Mat {
  return {
    a: m.a * n.a + m.b * n.c,
    b: m.a * n.b + m.b * n.d,
    c: m.c * n.a + m.d * n.c,
    d: m.c * n.b + m.d * n.d,
    e: m.e * n.a + m.f * n.c + n.e,
    f: m.e * n.b + m.f * n.d + n.f,
  };
}

export function applyToPoint(m: Mat, p: Point): Point {
  return { x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f };
}

/**
 * The uniform scale factor a transform applies to lengths.
 *
 * Derived from the matrix rather than tracked alongside it, so a composed chain
 * of references reports the scale it actually applies — which is what a circle's
 * radius and a text height have to be multiplied by.
 */
/**
 * The inverse, or null when `m` collapses space.
 *
 * General rather than a TRS-only inverse, because a general one is four lines
 * and a special-cased one is a claim about every caller — including the ones
 * written later. A null result is a real answer: a zero scale maps the plane to
 * a point, and no map back from a point exists.
 */
export function invert(m: Mat): Mat | null {
  const det = m.a * m.d - m.b * m.c;
  if (det === 0 || !Number.isFinite(det)) return null;
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det,
  };
}

export function scaleOf(m: Mat): number {
  return Math.hypot(m.a, m.b);
}

/** The rotation a transform applies, in radians. */
export function rotationOf(m: Mat): number {
  return Math.atan2(m.b, m.a);
}

/**
 * Whether the transform mirrors — a negative determinant.
 *
 * ⚠ **DXF import produces one, as of 2026-09-05.** This said *"nothing produces
 * one yet (INSERT takes a positive scale)"*, which was true when written and
 * false by the end of the same day: codes 41/42 are now read per axis, and 76
 * of the real drawings' references carry `-1`. MIRROR produces one too — see the blockref
 * case in `transform.ts`.
 *
 * ⚠⚠ The comment mattered, because `blockGeometry.transformEntityBy` USED this
 * question and the answer it assumed: bounds and arc handling under a reflection
 * were wrong exactly as predicted here, silently, for as long as the sentence
 * saying it could not happen stayed above the code.
 */
export function isMirrored(m: Mat): boolean {
  return m.a * m.d - m.b * m.c < 0;
}
