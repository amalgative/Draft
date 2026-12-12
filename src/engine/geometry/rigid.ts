import type { Point3, Quaternion } from "../scene/solid";
import { NO_TILT } from "../scene/solid";

/**
 * Fitting a placement to matched points — §16.13's ALIGN.
 *
 * "Pick up to three source-destination point pairs and move, rotate and
 * optionally scale the selection to match. One pair is a move, two a move and
 * rotate, three a full 3D placement."
 *
 * Its own module and not part of the command, for the reason `profile.ts` and
 * `loft.ts` are: what a set of point pairs MEANS is a geometry question with an
 * answer, and it should be checkable without a prompt in the way.
 */

/**
 * A similarity: scale, then turn, then move.
 *
 * `p' = scale · R(p) + move`. Written this way round because it is the order the
 * three are computed in and the order they are applied in — a translation fitted
 * before the rotation it has to survive would be wrong by however far the body
 * is from the origin.
 */
export interface Placement {
  rotation: Quaternion;
  move: Point3;
  scale: number;
}

export const IDENTITY: Placement = {
  rotation: NO_TILT,
  move: { x: 0, y: 0, z: 0 },
  scale: 1,
};

const sub = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const cross = (a: Point3, b: Point3): Point3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const dot = (a: Point3, b: Point3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const length = (a: Point3): number => Math.hypot(a.x, a.y, a.z);

function unit(v: Point3): Point3 | null {
  const len = length(v);
  return len > 1e-12 ? { x: v.x / len, y: v.y / len, z: v.z / len } : null;
}

/** Turn a point by a quaternion, about the origin. */
export function turn(p: Point3, q: Quaternion): Point3 {
  const tx = 2 * (q.y * p.z - q.z * p.y);
  const ty = 2 * (q.z * p.x - q.x * p.z);
  const tz = 2 * (q.x * p.y - q.y * p.x);
  return {
    x: p.x + q.w * tx + (q.y * tz - q.z * ty),
    y: p.y + q.w * ty + (q.z * tx - q.x * tz),
    z: p.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

/** Apply a whole placement to a point. */
export const place = (p: Point3, m: Placement): Point3 => {
  const r = turn(p, m.rotation);
  return {
    x: r.x * m.scale + m.move.x,
    y: r.y * m.scale + m.move.y,
    z: r.z * m.scale + m.move.z,
  };
};

/** The shortest rotation taking one direction onto another. */
function rotationBetween(from: Point3, to: Point3): Quaternion {
  const a = unit(from);
  const b = unit(to);
  if (!a || !b) return NO_TILT;
  const d = Math.max(-1, Math.min(1, dot(a, b)));
  if (d > 1 - 1e-12) return NO_TILT;
  if (d < -1 + 1e-12) {
    // Exactly opposite: every axis perpendicular to `a` is a half turn that
    // works, and there is no shortest one. Any perpendicular will do, but it has
    // to BE perpendicular — crossing with whichever world axis `a` is least
    // aligned to is what guarantees that.
    const axis =
      Math.abs(a.x) < 0.9
        ? unit(cross(a, { x: 1, y: 0, z: 0 }))
        : unit(cross(a, { x: 0, y: 1, z: 0 }));
    return axis ? { x: axis.x, y: axis.y, z: axis.z, w: 0 } : NO_TILT;
  }
  const axis = cross(a, b);
  // The half-angle form: no trigonometry, and no cancellation near either end.
  const q = { x: axis.x, y: axis.y, z: axis.z, w: 1 + d };
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

/** An orthonormal frame from three points, or null if they are collinear. */
function frameOf(a: Point3, b: Point3, c: Point3): [Point3, Point3, Point3] | null {
  const u = unit(sub(b, a));
  if (!u) return null;
  const w = unit(cross(u, sub(c, a)));
  // Collinear: three points on a line describe no plane, so there is no third
  // direction and no unique placement. Refused rather than guessed at.
  if (!w) return null;
  return [u, cross(w, u), w];
}

/** The quaternion of a rotation given by where it sends three orthonormal axes. */
function quaternionOf(m: [Point3, Point3, Point3]): Quaternion {
  // Column-major: m[i] is where basis vector i lands.
  const [x, y, z] = m;
  const trace = x.x + y.y + z.z;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    return { w: s / 4, x: (y.z - z.y) / s, y: (z.x - x.z) / s, z: (x.y - y.x) / s };
  }
  // Away from the trace-positive case the divisor above collapses, so the
  // largest diagonal term is used instead — the standard branch, and the reason
  // a half turn does not come back as a quaternion of zeros.
  if (x.x > y.y && x.x > z.z) {
    const s = Math.sqrt(1 + x.x - y.y - z.z) * 2;
    return { w: (y.z - z.y) / s, x: s / 4, y: (y.x + x.y) / s, z: (z.x + x.z) / s };
  }
  if (y.y > z.z) {
    const s = Math.sqrt(1 + y.y - x.x - z.z) * 2;
    return { w: (z.x - x.z) / s, x: (y.x + x.y) / s, y: s / 4, z: (z.y + y.z) / s };
  }
  const s = Math.sqrt(1 + z.z - x.x - y.y) * 2;
  return { w: (x.y - y.x) / s, x: (z.x + x.z) / s, y: (z.y + y.z) / s, z: s / 4 };
}

/**
 * The placement that carries each source point onto its destination.
 *
 * One pair is a MOVE. Two are a move and a turn — and only a turn about the axis
 * perpendicular to both, because two points say nothing about the roll around
 * the line joining them. Three are a full placement, and the third pair is
 * exactly what pins that roll down.
 *
 * `scale` widens it from a rigid motion to a similarity, which §16.13 offers for
 * the two-pair case: the ratio of the two spans. It is what fits a symbol to an
 * opening that is not the size it was drawn at.
 *
 * Returns null when the pairs describe no placement — a zero-length span, or
 * three points on a line, which describe no plane and so leave the roll free.
 */
export function placementFor(
  pairs: readonly { from: Point3; to: Point3 }[],
  scaled = false,
): Placement | null {
  if (!pairs.length || pairs.length > 3) return null;
  const [p1, p2, p3] = pairs;

  if (pairs.length === 1) {
    return { ...IDENTITY, move: sub(p1.to, p1.from) };
  }

  if (pairs.length === 2) {
    const from = sub(p2.from, p1.from);
    const to = sub(p2.to, p1.to);
    const lenFrom = length(from);
    if (lenFrom < 1e-12 || length(to) < 1e-12) return null;
    const rotation = rotationBetween(from, to);
    const scale = scaled ? length(to) / lenFrom : 1;
    return withPivot(rotation, scale, p1.from, p1.to);
  }

  const src = frameOf(p1.from, p2.from, p3.from);
  const dst = frameOf(p1.to, p2.to, p3.to);
  if (!src || !dst) return null;
  // R takes the source frame onto the destination frame: R = F_dst · F_srcᵀ, and
  // the columns of that product are where the world axes land.
  const columns: [Point3, Point3, Point3] = [
    combine(dst, src[0].x, src[1].x, src[2].x),
    combine(dst, src[0].y, src[1].y, src[2].y),
    combine(dst, src[0].z, src[1].z, src[2].z),
  ];
  const rotation = quaternionOf(columns);
  const scale = scaled ? length(sub(p2.to, p1.to)) / length(sub(p2.from, p1.from)) : 1;
  return withPivot(rotation, scale, p1.from, p1.to);
}

/** `a·f[0] + b·f[1] + c·f[2]`, which is one column of a frame product. */
const combine = (f: [Point3, Point3, Point3], a: number, b: number, c: number): Point3 => ({
  x: f[0].x * a + f[1].x * b + f[2].x * c,
  y: f[0].y * a + f[1].y * b + f[2].y * c,
  z: f[0].z * a + f[1].z * b + f[2].z * c,
});

/**
 * The translation that pins a rotation so one source point lands on its
 * destination.
 *
 * Fitted AFTER the rotation, which is the whole reason it is computed rather
 * than taken as the difference of the two points: a body turned about the world
 * origin has already swung a long way if it is a long way out, and the move has
 * to account for where the turn left it.
 */
function withPivot(rotation: Quaternion, scale: number, from: Point3, to: Point3): Placement {
  const spun = turn(from, rotation);
  return {
    rotation,
    scale,
    move: {
      x: to.x - spun.x * scale,
      y: to.y - spun.y * scale,
      z: to.z - spun.z * scale,
    },
  };
}

/**
 * The turn about world Z this placement is, if that is all it is.
 *
 * A placement whose rotation is about Z alone is expressible for ANY entity —
 * §16.1's 2D geometry included, which stays in its plane and simply turns within
 * it. One about any other axis is expressible only for a solid, which has
 * somewhere to keep an orientation (§16.13). Null says "this one leaves the
 * plane", and the command turns that into a refusal a drafter can act on.
 */
export function planarAngle(m: Placement): number | null {
  const q = m.rotation;
  return Math.abs(q.x) < 1e-9 && Math.abs(q.y) < 1e-9 ? 2 * Math.atan2(q.z, q.w) : null;
}
