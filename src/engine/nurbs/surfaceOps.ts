import {
  domainOf,
  extrudeSurface,
  isocurveAt,
  nurbsCurve,
  nurbsSurface,
  pointAt,
  shellDefects,
  silhouette,
  surfaceDomain,
  surfaceJetAt,
  surfacePointAt,
  tessellate,
  tessellateSurface,
  tolerance,
  unitNormalAt,
  v3,
  weldToSolidMesh,
  type NurbsCurve,
  type NurbsSurface,
  type SolidMesh,
  type Tolerance,
  type Vec2,
  type Vec3,
} from "@amalgative/geometry-kernel";
import { arcSweep, bulgeToArc } from "../geometry/arc";
import { canonicalNormal, place, planeFrame, WORLD_NORMAL } from "../geometry/plane";
import { TAU, type Point } from "../geometry/vec";
import type { Point3 } from "../geometry/plane";
import { arcOf, DEFAULT_APPEARANCE, type Entity, type SolidEntity, type SurfaceEntity } from "../scene/entity";
import type { ImportedParams, MeshCache } from "../scene/solid";
import type { SurfaceFace } from "../scene/surface";

export type NurbsResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string };

const fail = (reason: string): NurbsResult<never> => ({ ok: false, reason });
const pass = <T>(value: T): NurbsResult<T> => ({ ok: true, value });

export function defaultNurbsTol(tol?: Tolerance): Tolerance {
  if (tol) return tol;
  const res = tolerance(1e-6, 1e-3);
  if (!res.ok) throw new Error("Failed to construct default tolerance");
  return res.value;
}

// ---------------------------------------------------------------------------
// Homogeneous 4D helpers (R^4 so rational weights stay exact)
// ---------------------------------------------------------------------------

interface H4 {
  x: number;
  y: number;
  z: number;
  w: number;
}

const toH = (p: Vec3, w = 1): H4 => ({ x: p.x * w, y: p.y * w, z: p.z * w, w });
const fromH = (h: H4): { pt: Vec3; w: number } => ({
  pt: v3(h.x / h.w, h.y / h.w, h.z / h.w),
  w: h.w,
});
const addH = (a: H4, b: H4): H4 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z, w: a.w + b.w });
const subH = (a: H4, b: H4): H4 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z, w: a.w - b.w });
const scaleH = (a: H4, s: number): H4 => ({ x: a.x * s, y: a.y * s, z: a.z * s, w: a.w * s });
const lerpH = (a: H4, b: H4, t: number): H4 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
  w: a.w + (b.w - a.w) * t,
});

function curveToH(c: NurbsCurve): H4[] {
  return c.controls.map((p, i) => toH(p, c.weights?.[i] ?? 1));
}

function hToCurve(
  degree: number,
  knots: readonly number[],
  pts: readonly H4[],
  tol: Tolerance,
): NurbsResult<NurbsCurve> {
  const controls: Vec3[] = [];
  const weights: number[] = [];
  let rational = false;
  for (const h of pts) {
    if (!(h.w > 0) || !Number.isFinite(h.w)) {
      return fail("Non-positive homogeneous weight while constructing NURBS curve");
    }
    if (Math.abs(h.w - 1) > 1e-11) rational = true;
    const d = fromH(h);
    controls.push(d.pt);
    weights.push(d.w);
  }
  const built = nurbsCurve(
    rational ? { degree, controls, knots: [...knots], weights } : { degree, controls, knots: [...knots] },
    tol,
  );
  return built.ok ? pass(built.value) : fail(built.refusal.key);
}

function hGridToSurface(
  degreeU: number,
  degreeV: number,
  knotsU: readonly number[],
  knotsV: readonly number[],
  grid: readonly (readonly H4[])[],
  tol: Tolerance,
): NurbsResult<NurbsSurface> {
  const controls: Vec3[][] = [];
  const weights: number[][] = [];
  let rational = false;
  for (const row of grid) {
    const cRow: Vec3[] = [];
    const wRow: number[] = [];
    for (const h of row) {
      if (!(h.w > 0) || !Number.isFinite(h.w)) {
        return fail("Non-positive homogeneous weight while constructing NURBS surface");
      }
      if (Math.abs(h.w - 1) > 1e-11) rational = true;
      const d = fromH(h);
      cRow.push(d.pt);
      wRow.push(d.w);
    }
    controls.push(cRow);
    weights.push(wRow);
  }
  const built = nurbsSurface(
    rational
      ? { degreeU, degreeV, controls, knotsU: [...knotsU], knotsV: [...knotsV], weights }
      : { degreeU, degreeV, controls, knotsU: [...knotsU], knotsV: [...knotsV] },
    tol,
  );
  return built.ok ? pass(built.value) : fail(built.refusal.key);
}

// ---------------------------------------------------------------------------
// Vector / matrix / B-spline basis utilities
// ---------------------------------------------------------------------------

const dist3 = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const add3 = (a: Vec3, b: Vec3): Vec3 => v3(a.x + b.x, a.y + b.y, a.z + b.z);
const sub3 = (a: Vec3, b: Vec3): Vec3 => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const scale3 = (a: Vec3, s: number): Vec3 => v3(a.x * s, a.y * s, a.z * s);
const dot3 = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross3 = (a: Vec3, b: Vec3): Vec3 =>
  v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const len3 = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
const norm3 = (a: Vec3): Vec3 | null => {
  const l = len3(a);
  return l > 1e-12 ? v3(a.x / l, a.y / l, a.z / l) : null;
};

function findSpan(degree: number, count: number, knots: readonly number[], u: number): number {
  const n = count - 1;
  if (u >= knots[n + 1]!) return n;
  if (u <= knots[degree]!) return degree;
  let low = degree;
  let high = n + 1;
  let mid = Math.floor((low + high) / 2);
  while (u < knots[mid]! || u >= knots[mid + 1]!) {
    if (u < knots[mid]!) high = mid;
    else low = mid;
    mid = Math.floor((low + high) / 2);
  }
  return mid;
}

function basisFuns(degree: number, knots: readonly number[], span: number, u: number): number[] {
  const N = new Array<number>(degree + 1).fill(0);
  const left = new Array<number>(degree + 1).fill(0);
  const right = new Array<number>(degree + 1).fill(0);
  N[0] = 1;
  for (let j = 1; j <= degree; j++) {
    left[j] = u - knots[span + 1 - j]!;
    right[j] = knots[span + j]! - u;
    let saved = 0;
    for (let r = 0; r < j; r++) {
      const denom = right[r + 1]! + left[j - r]!;
      const temp = denom === 0 ? 0 : N[r]! / denom;
      N[r] = saved + right[r + 1]! * temp;
      saved = left[j - r]! * temp;
    }
    N[j] = saved;
  }
  return N;
}

/** Dense Gaussian elimination with partial pivoting solving A * x = rhs (multi-column H4). */
function solveLinearH4(A: number[][], rhs: H4[]): H4[] | null {
  const n = A.length;
  const M = A.map((row) => [...row]);
  const B = rhs.map((h) => ({ ...h }));
  for (let i = 0; i < n; i++) {
    let pivot = i;
    let best = Math.abs(M[i]![i]!);
    for (let r = i + 1; r < n; r++) {
      const v = Math.abs(M[r]![i]!);
      if (v > best) {
        best = v;
        pivot = r;
      }
    }
    if (best < 1e-14) return null;
    if (pivot !== i) {
      [M[i], M[pivot]] = [M[pivot]!, M[i]!];
      [B[i], B[pivot]] = [B[pivot]!, B[i]!];
    }
    const diag = M[i]![i]!;
    for (let j = i; j < n; j++) M[i]![j]! /= diag;
    B[i] = scaleH(B[i]!, 1 / diag);
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = M[r]![i]!;
      if (Math.abs(factor) < 1e-16) continue;
      for (let j = i; j < n; j++) M[r]![j]! -= factor * M[i]![j]!;
      B[r] = subH(B[r]!, scaleH(B[i]!, factor));
    }
  }
  return B;
}

// ---------------------------------------------------------------------------
// Curve compatibility: normalization, knot insertion, degree elevation
// ---------------------------------------------------------------------------

/** Affinely normalize a clamped knot vector into `[0, 1]`. */
export function normalizeKnotVector(knots: readonly number[], degree: number, count: number): number[] {
  const lo = knots[degree]!;
  const hi = knots[count]!;
  const span = hi - lo;
  if (!(span > 0)) return [...knots];
  return knots.map((k, idx) => {
    if (idx <= degree && Math.abs(k - lo) <= 1e-12) return 0;
    if (idx >= count && Math.abs(k - hi) <= 1e-12) return 1;
    return (k - lo) / span;
  });
}

function multiplicityAt(knots: readonly number[], u: number, eps = 1e-11): { span: number; s: number } {
  let s = 0;
  let span = -1;
  for (let i = 0; i < knots.length; i++) {
    if (Math.abs(knots[i]! - u) <= eps) {
      s++;
      span = i;
    }
  }
  return { span, s };
}

/** Piegl & Tiller A5.1 knot insertion in homogeneous R^4 space. */
export function insertKnotCurve(
  curve: NurbsCurve,
  u: number,
  times: number,
  tol?: Tolerance,
): NurbsResult<NurbsCurve> {
  const t = defaultNurbsTol(tol ?? curve.tolerance);
  if (times <= 0) return pass(curve);
  const p = curve.degree;
  const n = curve.controls.length - 1;
  const UP = curve.knots;
  const [domLo, domHi] = domainOf(curve);
  const uClamped = Math.max(domLo, Math.min(domHi, u));

  const mult = multiplicityAt(UP, uClamped);
  const s = mult.s;
  let r = times;
  if (r + s > p) r = Math.max(0, p - s);
  if (r <= 0) return pass(curve);

  const k = s > 0 ? mult.span : findSpan(p, curve.controls.length, UP, uClamped);
  const mp = n + p + 1;
  const nq = n + r;
  const UQ = new Array<number>(mp + r + 1).fill(0);
  const Pw = curveToH(curve);
  const Qw = new Array<H4>(nq + 1);
  const Rw = new Array<H4>(p + 1);

  for (let i = 0; i <= k; i++) UQ[i] = UP[i]!;
  for (let i = 1; i <= r; i++) UQ[k + i] = uClamped;
  for (let i = k + 1; i <= mp; i++) UQ[i + r] = UP[i]!;

  for (let i = 0; i <= k - p; i++) Qw[i] = Pw[i]!;
  for (let i = k - s; i <= n; i++) Qw[i + r] = Pw[i]!;
  for (let i = 0; i <= p - s; i++) Rw[i] = Pw[k - p + i]!;

  let L = 0;
  for (let j = 1; j <= r; j++) {
    L = k - p + j;
    for (let i = 0; i <= p - j - s; i++) {
      const denom = UP[i + k + 1]! - UP[L + i]!;
      const alpha = denom === 0 ? 0 : (uClamped - UP[L + i]!) / denom;
      Rw[i] = addH(scaleH(Rw[i + 1]!, alpha), scaleH(Rw[i]!, 1 - alpha));
    }
    Qw[L] = Rw[0]!;
    Qw[k + r - j - s] = Rw[p - j - s]!;
  }
  for (let i = L + 1; i < k - s; i++) Qw[i] = Rw[i - L]!;

  return hToCurve(p, UQ, Qw, t);
}

/** Ensure curve is clamped over `[0, 1]`. */
function ensureClampedUnitCurve(curve: NurbsCurve, tol: Tolerance): NurbsResult<NurbsCurve> {
  const [lo, hi] = domainOf(curve);
  let cur = curve;
  const multLo = multiplicityAt(cur.knots, lo).s;
  if (multLo < cur.degree + 1) {
    const r = insertKnotCurve(cur, lo, cur.degree - multLo, tol);
    if (!r.ok) return r;
    cur = r.value;
    // Clone leading knot clamped to lo
  }
  const multHi = multiplicityAt(cur.knots, hi).s;
  if (multHi < cur.degree + 1) {
    const r = insertKnotCurve(cur, hi, cur.degree - multHi, tol);
    if (!r.ok) return r;
    cur = r.value;
  }
  // Slice off any outside knots beyond clamped multiplicity so domain sits at endpoints
  const p = cur.degree;
  const startIdx = cur.knots.findIndex((k) => k >= lo - 1e-11);
  let endIdx = cur.knots.length - 1;
  while (endIdx > startIdx && cur.knots[endIdx]! > hi + 1e-11) endIdx--;
  const needTrim = startIdx > 0 || endIdx < cur.knots.length - 1;
  if (needTrim) {
    const trimmedKnots = [
      ...new Array<number>(p + 1).fill(lo),
      ...cur.knots.slice(startIdx + multiplicityAt(cur.knots, lo).s, endIdx + 1 - multiplicityAt(cur.knots, hi).s),
      ...new Array<number>(p + 1).fill(hi),
    ];
    const ctrlOffset = Math.max(0, startIdx);
    const ctrlCount = trimmedKnots.length - p - 1;
    const sliceRes = hToCurve(p, trimmedKnots, curveToH(cur).slice(ctrlOffset, ctrlOffset + ctrlCount), tol);
    if (!sliceRes.ok) return sliceRes;
    cur = sliceRes.value;
  }
  const normKnots = normalizeKnotVector(cur.knots, cur.degree, cur.controls.length);
  return hToCurve(cur.degree, normKnots, curveToH(cur), tol);
}

const binomCache: number[][] = [];
function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  while (binomCache.length <= n) binomCache.push([]);
  const row = binomCache[n]!;
  if (row[k] === undefined) row[k] = binom(n - 1, k - 1) + binom(n - 1, k);
  return row[k]!;
}

/** Piegl & Tiller A5.9 exact degree elevation from `p` to `targetDegree` in R^4. */
export function elevateDegreeCurve(
  curve: NurbsCurve,
  targetDegree: number,
  tol?: Tolerance,
): NurbsResult<NurbsCurve> {
  const tolOut = defaultNurbsTol(tol ?? curve.tolerance);
  const t = targetDegree - curve.degree;
  if (t < 0) return fail(`Cannot lower NURBS degree from ${curve.degree} to ${targetDegree}`);
  if (t === 0) return pass(curve);

  const clampedRes = ensureClampedUnitCurve(curve, tolOut);
  if (!clampedRes.ok) return clampedRes;
  return elevateDegreeExactA59(clampedRes.value, t, tolOut);
}

function elevateDegreeExactA59(c: NurbsCurve, t: number, tol: Tolerance): NurbsResult<NurbsCurve> {
  const p = c.degree;
  const n = c.controls.length - 1;
  const U = c.knots;
  const Pw = curveToH(c);
  const ph = p + t;
  const ph2 = Math.floor(ph / 2);

  const bezalfs: number[][] = Array.from({ length: ph + 1 }, () => new Array<number>(p + 1).fill(0));
  bezalfs[0]![0] = 1;
  bezalfs[ph]![p] = 1;
  for (let i = 1; i <= ph2; i++) {
    const inv = 1 / binom(ph, i);
    const mpi = Math.min(p, i);
    for (let j = Math.max(0, i - t); j <= mpi; j++) {
      bezalfs[i]![j] = inv * binom(p, j) * binom(t, i - j);
    }
  }
  for (let i = ph2 + 1; i < ph; i++) {
    const mpi = Math.min(p, i);
    for (let j = Math.max(0, i - t); j <= mpi; j++) {
      bezalfs[i]![j] = bezalfs[ph - i]![p - j]!;
    }
  }

  const m = n + p + 1;
  let mh = ph;
  let kind = ph + 1;
  let r = -1;
  let a = p;
  let b = p + 1;
  let cind = 1;
  let ua = U[0]!;

  const Qw: H4[] = [Pw[0]!];
  const Uh: number[] = new Array<number>(ph + 1).fill(ua);

  const bpts = new Array<H4>(p + 1);
  const nextbpts = new Array<H4>(p + 1);
  const ebpts = new Array<H4>(ph + 1);
  const alphas = new Array<number>(p);

  for (let i = 0; i <= p; i++) bpts[i] = Pw[i]!;

  while (b < m) {
    const i = b;
    while (b < m && Math.abs(U[b]! - U[b + 1]!) <= 1e-12) b++;
    const mul = b - i + 1;
    mh += mul + t;
    const ub = U[b]!;
    const oldr = r;
    r = p - mul;
    const lbz = oldr > 0 ? Math.floor((oldr + 2) / 2) : 1;
    const rbz = r > 0 ? ph - Math.floor((r + 1) / 2) : ph;

    if (r > 0) {
      const numer = ub - ua;
      for (let k = p; k > mul; k--) alphas[k - mul - 1] = numer / (U[a + k]! - ua);
      for (let j = 1; j <= r; j++) {
        const save = r - j;
        const s = mul + j;
        for (let k = p; k >= s; k--) {
          bpts[k] = lerpH(bpts[k - 1]!, bpts[k]!, alphas[k - s]!);
        }
        nextbpts[save] = bpts[p]!;
      }
    }

    for (let idx = lbz; idx <= ph; idx++) {
      let acc: H4 = { x: 0, y: 0, z: 0, w: 0 };
      const mpi = Math.min(p, idx);
      for (let j = Math.max(0, idx - t); j <= mpi; j++) {
        acc = addH(acc, scaleH(bpts[j]!, bezalfs[idx]![j]!));
      }
      ebpts[idx] = acc;
    }

    if (oldr > 1) {
      let first = kind - 2;
      let last = kind;
      const den = ub - ua;
      const bet = (ub - Uh[kind - 1]!) / den;
      for (let tr = 1; tr < oldr; tr++) {
        let ii = first;
        let jj = last;
        let kj = jj - kind + 1;
        while (jj - ii > tr) {
          if (ii < cind) {
            const alf = (ub - Uh[ii]!) / (ua - Uh[ii]!);
            Qw[ii] = lerpH(Qw[ii - 1]!, Qw[ii]!, alf);
          }
          if (jj >= lbz) {
            if (jj - tr <= kind - ph + oldr) {
              const gam = (ub - Uh[jj - tr]!) / den;
              ebpts[kj] = lerpH(ebpts[kj + 1]!, ebpts[kj]!, gam);
            } else {
              ebpts[kj] = lerpH(ebpts[kj + 1]!, ebpts[kj]!, bet);
            }
          }
          ii++;
          jj--;
          kj--;
        }
        first--;
        last++;
      }
    }

    if (a !== p) {
      for (let idx = 0; idx < ph - oldr; idx++) Uh[kind++] = ua;
    }
    for (let j = lbz; j <= rbz; j++) Qw[cind++] = ebpts[j]!;

    if (b < m) {
      for (let j = 0; j < r; j++) bpts[j] = nextbpts[j]!;
      for (let j = r; j <= p; j++) bpts[j] = Pw[b - p + j]!;
      a = b;
      b++;
      ua = ub;
    } else {
      for (let idx = 0; idx <= ph; idx++) Uh[kind + idx] = ub;
      break;
    }
  }

  return hToCurve(ph, Uh.slice(0, mh + 1), Qw.slice(0, mh - ph), tol);
}

/**
 * Make a list of NURBS curves compatible: normalized to `[0, 1]`, elevated to
 * their common maximum degree, and refined onto their common interior knot union.
 */
export function makeCurvesCompatible(
  curves: readonly NurbsCurve[],
  tol?: Tolerance,
): NurbsResult<NurbsCurve[]> {
  if (curves.length === 0) return pass([]);
  const t = defaultNurbsTol(tol ?? curves[0]!.tolerance);

  const normalized: NurbsCurve[] = [];
  let maxDeg = 1;
  for (const c of curves) {
    const r = ensureClampedUnitCurve(c, t);
    if (!r.ok) return r;
    normalized.push(r.value);
    if (r.value.degree > maxDeg) maxDeg = r.value.degree;
  }

  const elevated: NurbsCurve[] = [];
  for (const c of normalized) {
    const r = elevateDegreeCurve(c, maxDeg, t);
    if (!r.ok) return r;
    elevated.push(r.value);
  }

  // Merge interior knots (strictly inside (0, 1)) taking max multiplicity across all curves
  const interior = new Map<number, number>();
  const keyFor = (u: number): number => {
    for (const existing of interior.keys()) {
      if (Math.abs(existing - u) <= 1e-10) return existing;
    }
    return u;
  };

  for (const c of elevated) {
    const counts = new Map<number, number>();
    for (let i = c.degree + 1; i < c.knots.length - c.degree - 1; i++) {
      const k = keyFor(c.knots[i]!);
      if (k <= 1e-10 || k >= 1 - 1e-10) continue;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    for (const [k, mult] of counts) {
      const prev = interior.get(k) ?? 0;
      if (mult > prev) interior.set(k, mult);
    }
  }

  const sortedKnots = [...interior.entries()].sort((a, b) => a[0] - b[0]);
  const out: NurbsCurve[] = [];
  for (let c of elevated) {
    for (const [u, targetMult] of sortedKnots) {
      const curMult = multiplicityAt(c.knots, u, 1e-10).s;
      if (curMult < targetMult) {
        const ins = insertKnotCurve(c, u, targetMult - curMult, t);
        if (!ins.ok) return ins;
        c = ins.value;
      }
    }
    out.push(c);
  }
  return pass(out);
}

// ---------------------------------------------------------------------------
// Curve construction & Draft Entity -> GeoK NurbsCurve conversion
// ---------------------------------------------------------------------------

/** Build an exact rational quadratic NURBS arc/ellipse in any 3D plane frame. */
export function buildConicNurbsCurve(
  center: Vec3,
  xAxis: Vec3,
  yAxis: Vec3,
  rx: number,
  ry: number,
  startAngle: number,
  sweepAngle: number,
  tol: Tolerance,
): NurbsResult<NurbsCurve> {
  if (!(rx > 0 && ry > 0)) return fail("Elliptical/circular radius must be positive");
  let sweep = sweepAngle;
  if (Math.abs(sweep) <= 1e-12) return fail("Zero sweep arc cannot form a curve");
  const narcs = Math.max(1, Math.min(4, Math.ceil(Math.abs(sweep) / (Math.PI / 2))));
  const dtheta = sweep / narcs;
  const wm = Math.cos(dtheta / 2);

  const onEllipse = (ang: number): Vec3 =>
    add3(center, add3(scale3(xAxis, rx * Math.cos(ang)), scale3(yAxis, ry * Math.sin(ang))));
  const tanDir = (ang: number): Vec3 =>
    sub3(scale3(xAxis, -rx * Math.sin(ang)), scale3(yAxis, ry * Math.cos(ang)));

  const controls: Vec3[] = [];
  const weights: number[] = [];

  let theta = startAngle;
  let P0 = onEllipse(theta);
  let T0 = tanDir(theta);
  controls.push(P0);
  weights.push(1);

  for (let i = 1; i <= narcs; i++) {
    const theta2 = startAngle + i * dtheta;
    const P2 = onEllipse(theta2);
    const T2 = tanDir(theta2);
    // Intersection of rays P0 + a*T0 and P2 + b*T2 in the (xAxis, yAxis) plane:
    const midAngle = theta + dtheta / 2;
    const scaleSec = 1 / Math.cos(dtheta / 2);
    const P1 = onEllipse(midAngle);
    const offset = sub3(P1, center);
    const Pm = add3(center, scale3(offset, scaleSec));
    void T0;
    void T2;
    controls.push(Pm, P2);
    weights.push(wm, 1);
    theta = theta2;
    P0 = P2;
    T0 = T2;
  }

  const knots: number[] = [0, 0, 0];
  for (let i = 1; i < narcs; i++) {
    const k = i / narcs;
    knots.push(k, k);
  }
  knots.push(1, 1, 1);

  const built = nurbsCurve({ degree: 2, controls, knots, weights }, tol);
  return built.ok ? pass(built.value) : fail(built.refusal.key);
}

/** Fit an open or closed smooth cubic NURBS curve interpolating 3D points (Piegl A9.1). */
export function interpolatePointsNurbs(
  points: readonly Vec3[],
  closed = false,
  tol?: Tolerance,
): NurbsResult<NurbsCurve> {
  const t = defaultNurbsTol(tol);
  if (points.length < 2) return fail("Need at least two points to interpolate a curve");
  const pts = closed ? [...points, points[0]!] : [...points];
  if (pts.length === 2) {
    const built = nurbsCurve({ degree: 1, controls: pts, knots: [0, 0, 1, 1] }, t);
    return built.ok ? pass(built.value) : fail(built.refusal.key);
  }

  const m = pts.length - 1;
  const p = Math.min(3, m);
  // Centripetal chord parameterization
  const u = new Array<number>(pts.length).fill(0);
  let total = 0;
  for (let k = 1; k < pts.length; k++) {
    total += Math.sqrt(Math.max(dist3(pts[k - 1]!, pts[k]!), 1e-12));
    u[k] = total;
  }
  if (!(total > 0)) return fail("Coincident interpolation points cannot define a curve");
  for (let k = 1; k < pts.length; k++) u[k]! /= total;
  u[m] = 1;

  // Averaged interior knots (Piegl Eq 9.8)
  const U = new Array<number>(m + p + 2).fill(0);
  for (let i = 0; i <= p; i++) U[i] = 0;
  for (let i = m + 1; i <= m + p + 1; i++) U[i] = 1;
  for (let j = 1; j <= m - p; j++) {
    let sum = 0;
    for (let i = j; i < j + p; i++) sum += u[i]!;
    U[j + p] = sum / p;
  }

  const A = Array.from({ length: pts.length }, () => new Array<number>(pts.length).fill(0));
  for (let k = 0; k < pts.length; k++) {
    const span = findSpan(p, pts.length, U, u[k]!);
    const N = basisFuns(p, U, span, u[k]!);
    for (let i = 0; i <= p; i++) A[k]![span - p + i] = N[i]!;
  }
  const solved = solveLinearH4(A, pts.map((q) => toH(q, 1)));
  if (!solved) return fail("Singular linear system during curve interpolation");
  return hToCurve(p, U, solved, t);
}

/** Concatenate contiguous clamped NURBS segments into a single curve on `[0, 1]`. */
function concatenateSegments(segments: readonly NurbsCurve[], tol: Tolerance): NurbsResult<NurbsCurve> {
  if (segments.length === 0) return fail("Empty segment list");
  if (segments.length === 1) return ensureClampedUnitCurve(segments[0]!, tol);

  let maxDeg = 1;
  for (const s of segments) if (s.degree > maxDeg) maxDeg = s.degree;

  const elevated: NurbsCurve[] = [];
  for (const s of segments) {
    const r = elevateDegreeCurve(s, maxDeg, tol);
    if (!r.ok) return r;
    elevated.push(r.value);
  }

  const p = maxDeg;
  const nSeg = elevated.length;
  const controls: H4[] = [];
  const knots: number[] = new Array<number>(p + 1).fill(0);

  for (let sIdx = 0; sIdx < nSeg; sIdx++) {
    const seg = elevated[sIdx]!;
    const segH = curveToH(seg);
    const u0 = sIdx / nSeg;
    const u1 = (sIdx + 1) / nSeg;
    if (sIdx === 0) {
      controls.push(...segH);
    } else {
      controls.push(...segH.slice(1));
    }
    // Internal knots inside this segment (mapped from [0,1] -> [u0,u1])
    for (let i = p + 1; i < seg.knots.length - p - 1; i++) {
      knots.push(u0 + seg.knots[i]! * (u1 - u0));
    }
    if (sIdx < nSeg - 1) {
      // Corner C0 multiplicity = p
      for (let m = 0; m < p; m++) knots.push(u1);
    }
  }
  for (let i = 0; i <= p; i++) knots.push(1);

  return hToCurve(p, knots, controls, tol);
}

/** Convert any Draft 2D/planar curve entity into an exact 3D world-space `NurbsCurve`. */
export function entityToNurbsCurve(entity: Entity, tol?: Tolerance): NurbsResult<NurbsCurve> {
  const t = defaultNurbsTol(tol);
  const f = planeFrame(canonicalNormal(entity.normal ?? WORLD_NORMAL));
  const z = entity.elevation ?? 0;
  const world = (p: Point): Vec3 => {
    const w = place(p, f, z);
    return v3(w.x, w.y, w.z);
  };
  const xAxis = v3(f.x.x, f.x.y, f.x.z);
  const yAxis = v3(f.y.x, f.y.y, f.y.z);

  switch (entity.type) {
    case "line": {
      const built = nurbsCurve(
        { degree: 1, controls: [world(entity.a), world(entity.b)], knots: [0, 0, 1, 1] },
        t,
      );
      return built.ok ? pass(built.value) : fail(built.refusal.key);
    }
    case "circle":
      return buildConicNurbsCurve(world(entity.center), xAxis, yAxis, entity.radius, entity.radius, 0, TAU, t);
    case "arc": {
      const sweep = arcSweep(arcOf(entity));
      return buildConicNurbsCurve(
        world(entity.center),
        xAxis,
        yAxis,
        entity.radius,
        entity.radius,
        entity.startAngle,
        sweep > 0 ? sweep : TAU,
        t,
      );
    }
    case "ellipse": {
      const lenMajor = Math.hypot(entity.major.x, entity.major.y);
      if (!(lenMajor > 0 && entity.ratio > 0)) return fail("Degenerate ellipse axes");
      const dirX = { x: entity.major.x / lenMajor, y: entity.major.y / lenMajor };
      const dirY = { x: -dirX.y, y: dirX.x };
      const eX = add3(scale3(xAxis, dirX.x), scale3(yAxis, dirX.y));
      const eY = add3(scale3(xAxis, dirY.x), scale3(yAxis, dirY.y));
      const rx = lenMajor;
      const ry = lenMajor * entity.ratio;
      const start = entity.startParam ?? 0;
      let sweep = TAU;
      if (entity.startParam !== undefined && entity.endParam !== undefined) {
        let s = (entity.endParam - entity.startParam) % TAU;
        if (s < 0) s += TAU;
        sweep = s > 1e-12 ? s : TAU;
      }
      return buildConicNurbsCurve(world(entity.center), eX, eY, rx, ry, start, sweep, t);
    }
    case "spline": {
      if (entity.nurbs) {
        const controls = entity.nurbs.controls.map(world);
        const knots = normalizeKnotVector(entity.nurbs.knots, entity.nurbs.degree, controls.length);
        const built = nurbsCurve(
          entity.nurbs.weights
            ? { degree: entity.nurbs.degree, controls, knots, weights: [...entity.nurbs.weights] }
            : { degree: entity.nurbs.degree, controls, knots },
          t,
        );
        return built.ok ? pass(built.value) : fail(built.refusal.key);
      }
      return interpolatePointsNurbs(entity.points.map(world), entity.closed, t);
    }
    case "polyline": {
      const verts = entity.vertices;
      if (verts.length < 2) return fail("Polyline has fewer than 2 vertices");
      const segs: NurbsCurve[] = [];
      const count = entity.closed ? verts.length : verts.length - 1;
      for (let i = 0; i < count; i++) {
        const v0 = verts[i]!;
        const v1 = verts[(i + 1) % verts.length]!;
        if (Math.hypot(v1.x - v0.x, v1.y - v0.y) <= t.modelling) continue;
        if (Math.abs(v0.bulge) > 1e-7) {
          const arc = bulgeToArc(v0, v1, v0.bulge);
          if (arc) {
            const ccw = v0.bulge > 0;
            const start = ccw ? arc.startAngle : arc.endAngle;
            const sweep = ccw ? arcSweep(arc) : -arcSweep(arc);
            const cRes = buildConicNurbsCurve(
              world(arc.center),
              xAxis,
              yAxis,
              arc.radius,
              arc.radius,
              start,
              sweep,
              t,
            );
            if (!cRes.ok) return cRes;
            segs.push(cRes.value);
            continue;
          }
        }
        const lineRes = nurbsCurve(
          { degree: 1, controls: [world(v0), world(v1)], knots: [0, 0, 1, 1] },
          t,
        );
        if (!lineRes.ok) return fail(lineRes.refusal.key);
        segs.push(lineRes.value);
      }
      return concatenateSegments(segs, t);
    }
    default:
      return fail(`Unsupported entity type for NURBS curve conversion: ${entity.type}`);
  }
}

// ---------------------------------------------------------------------------
// Exact NURBS Surface Constructors
// ---------------------------------------------------------------------------

/** Extrude a NURBS curve along `vector`. */
export function surfExtrude(
  curve: NurbsCurve,
  vector: Vec3,
  tol?: Tolerance,
): NurbsResult<NurbsSurface> {
  const t = defaultNurbsTol(tol ?? curve.tolerance);
  if (!(len3(vector) > t.modelling)) return fail("Extrusion vector has zero length");
  const res = extrudeSurface(curve, vector, t);
  return res.ok ? pass(res.value) : fail(res.refusal.key);
}

/** Revolve any 3D NURBS curve around an arbitrary 3D axis `(axisOrigin, axisDir)` by `sweepRadians`. */
export function surfRevolve(
  curve: NurbsCurve,
  axisOrigin: Vec3,
  axisDir: Vec3,
  sweepRadians: number,
  tol?: Tolerance,
): NurbsResult<NurbsSurface> {
  const t = defaultNurbsTol(tol ?? curve.tolerance);
  const axis = norm3(axisDir);
  if (!axis) return fail("Revolution axis direction is zero");
  if (!(Math.abs(sweepRadians) > 1e-9)) return fail("Revolution angle is zero");
  const clampedSweep =
    Math.abs(sweepRadians) >= TAU ? (sweepRadians > 0 ? TAU : -TAU) : sweepRadians;

  const narcs = Math.max(1, Math.min(4, Math.ceil(Math.abs(clampedSweep) / (Math.PI / 2))));
  const dtheta = clampedSweep / narcs;
  const wm = Math.cos(dtheta / 2);

  // Rotate vector p about `axis` by `angle`
  const rotAboutAxis = (p: Vec3, angle: number): Vec3 => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const axP = cross3(axis, p);
    const axDotP = dot3(axis, p);
    return add3(add3(scale3(p, c), scale3(axP, s)), scale3(axis, axDotP * (1 - c)));
  };

  // U goes around revolution (degree 2, 2*narcs + 1 rows); V follows curve
  const nCols = curve.controls.length;
  const grid: H4[][] = [];
  const knotsU: number[] = [0, 0, 0];
  for (let k = 1; k < narcs; k++) {
    const u = k / narcs;
    knotsU.push(u, u);
  }
  knotsU.push(1, 1, 1);

  const offsets = curve.controls.map((pt) => sub3(pt, axisOrigin));
  const wV = curve.controls.map((_, j) => curve.weights?.[j] ?? 1);

  const secScale = 1 / Math.cos(dtheta / 2);
  const pushRing = (angle: number, rowW: number) => {
    const row: H4[] = [];
    for (let j = 0; j < nCols; j++) {
      const off = offsets[j]!;
      const axial = scale3(axis, dot3(axis, off));
      const radial = sub3(off, axial);
      const rRot = rotAboutAxis(radial, angle);
      const pWorld = add3(axisOrigin, add3(axial, rowW < 1 - 1e-12 ? scale3(rRot, secScale) : rRot));
      row.push(toH(pWorld, wV[j]! * rowW));
    }
    grid.push(row);
  };

  pushRing(0, 1);
  for (let i = 0; i < narcs; i++) {
    const aMid = (i + 0.5) * dtheta;
    const aEnd = (i + 1) * dtheta;
    pushRing(aMid, wm);
    pushRing(aEnd, 1);
  }

  const normKnotsV = normalizeKnotVector(curve.knots, curve.degree, nCols);
  return hGridToSurface(2, curve.degree, knotsU, normKnotsV, grid, t);
}

/** Ruled surface between two arbitrary NURBS curves (auto-compatible). */
export function surfRuled(
  curveA: NurbsCurve,
  curveB: NurbsCurve,
  tol?: Tolerance,
): NurbsResult<NurbsSurface> {
  const t = defaultNurbsTol(tol ?? curveA.tolerance);
  const compat = makeCurvesCompatible([curveA, curveB], t);
  if (!compat.ok) return compat;
  const [c0, c1] = compat.value;
  const grid = c0!.controls.map((p, i) => [
    toH(p, c0!.weights?.[i] ?? 1),
    toH(c1!.controls[i]!, c1!.weights?.[i] ?? 1),
  ]);
  return hGridToSurface(c0!.degree, 1, c0!.knots, [0, 0, 1, 1], grid, t);
}

function loftWithParams(
  sections: readonly NurbsCurve[],
  opts?: { readonly degreeV?: number; readonly closedV?: boolean; readonly vParams?: readonly number[] },
  tol?: Tolerance,
): NurbsResult<{ surface: NurbsSurface; vParams: number[] }> {
  if (sections.length < 2) return fail("Loft requires at least two section curves");
  const t = defaultNurbsTol(tol ?? sections[0]!.tolerance);
  if (sections.length === 2 && !opts?.closedV && !opts?.vParams) {
    const r = surfRuled(sections[0]!, sections[1]!, t);
    return r.ok ? pass({ surface: r.value, vParams: [0, 1] }) : r;
  }

  const workSections = opts?.closedV ? [...sections, sections[0]!] : [...sections];
  const compatRes = makeCurvesCompatible(workSections, t);
  if (!compatRes.ok) return compatRes;
  const compat = compatRes.value;

  const kCount = compat.length;
  const nU = compat[0]!.controls.length;
  const degreeU = compat[0]!.degree;
  const knotsU = compat[0]!.knots;

  const m = kCount - 1;
  const degreeV = Math.min(opts?.degreeV ?? 3, m);

  let vk: number[];
  if (opts?.vParams && opts.vParams.length === kCount) {
    vk = [...opts.vParams];
  } else {
    vk = new Array<number>(kCount).fill(0);
    const colTotal = new Array<number>(kCount).fill(0);
    for (let col = 0; col < nU; col++) {
      let sum = 0;
      const dists = [0];
      for (let r = 1; r < kCount; r++) {
        sum += Math.sqrt(Math.max(dist3(compat[r - 1]!.controls[col]!, compat[r]!.controls[col]!), 1e-12));
        dists.push(sum);
      }
      if (sum > 0) {
        for (let r = 1; r < kCount; r++) colTotal[r]! += dists[r]! / sum / nU;
      }
    }
    for (let r = 1; r < m; r++) vk[r] = colTotal[r]!;
    vk[m] = 1;
    for (let r = 1; r < kCount; r++) {
      if (vk[r]! <= vk[r - 1]!) {
        for (let q = 0; q < kCount; q++) vk[q] = q / m;
        break;
      }
    }
  }

  const knotsV = new Array<number>(m + degreeV + 2).fill(0);
  for (let i = m + 1; i <= m + degreeV + 1; i++) knotsV[i] = 1;
  for (let j = 1; j <= m - degreeV; j++) {
    let s = 0;
    for (let i = j; i < j + degreeV; i++) s += vk[i]!;
    knotsV[j + degreeV] = s / degreeV;
  }

  const A = Array.from({ length: kCount }, () => new Array<number>(kCount).fill(0));
  for (let r = 0; r < kCount; r++) {
    const span = findSpan(degreeV, kCount, knotsV, vk[r]!);
    const N = basisFuns(degreeV, knotsV, span, vk[r]!);
    for (let i = 0; i <= degreeV; i++) A[r]![span - degreeV + i] = N[i]!;
  }

  const grid: H4[][] = [];
  for (let col = 0; col < nU; col++) {
    const rhs = compat.map((c) => toH(c.controls[col]!, c.weights?.[col] ?? 1));
    const solved = solveLinearH4(A, rhs);
    if (!solved) return fail("Singular linear system while solving loft surface");
    grid.push(solved);
  }

  const surfRes = hGridToSurface(degreeU, degreeV, knotsU, knotsV, grid, t);
  return surfRes.ok ? pass({ surface: surfRes.value, vParams: vk }) : surfRes;
}

/** Solve dense real linear system A * x = b for Gaussian/RBF interpolation weights. */
function solveRealLinear(A: number[][], rhs: readonly number[]): number[] | null {
  const n = A.length;
  const M = A.map((row) => [...row]);
  const b = [...rhs];
  for (let i = 0; i < n; i++) {
    let pivot = i;
    let best = Math.abs(M[i]![i]!);
    for (let r = i + 1; r < n; r++) {
      const v = Math.abs(M[r]![i]!);
      if (v > best) {
        best = v;
        pivot = r;
      }
    }
    if (best < 1e-12) return null;
    if (pivot !== i) {
      [M[i], M[pivot]] = [M[pivot]!, M[i]!];
      [b[i], b[pivot]] = [b[pivot]!, b[i]!];
    }
    const diag = M[i]![i]!;
    for (let j = i; j < n; j++) M[i]![j]! /= diag;
    b[i]! /= diag;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = M[r]![i]!;
      if (Math.abs(factor) < 1e-15) continue;
      for (let j = i; j < n; j++) M[r]![j]! -= factor * M[i]![j]!;
      b[r]! -= factor * b[i]!;
    }
  }
  return b;
}

function uniqueSortedParams(values: readonly number[], eps = 1e-4): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    const clamped = Math.max(0, Math.min(1, v));
    if (out.length === 0 || clamped - out[out.length - 1]! > eps) {
      out.push(clamped);
    }
  }
  if (out.length > 0) {
    out[0] = 0;
    out[out.length - 1] = 1;
  }
  return out;
}

function averagedKnots(params: readonly number[], degree: number): number[] {
  const m = params.length - 1;
  const knots = new Array<number>(m + degree + 2).fill(0);
  for (let i = m + 1; i <= m + degree + 1; i++) knots[i] = 1;
  for (let j = 1; j <= m - degree; j++) {
    let s = 0;
    for (let i = j; i < j + degree; i++) s += params[i]!;
    knots[j + degree] = s / degree;
  }
  return knots;
}

function curveTangentAt(c: NurbsCurve, lo: number, hi: number, s: number): Vec3 {
  const span = hi - lo;
  const h = Math.max(span * 1e-5, 1e-7);
  const u0 = Math.max(lo, s - h);
  const u1 = Math.min(hi, s + h);
  const p0 = pointAt(c, u0);
  const p1 = pointAt(c, u1);
  if (!p0.ok || !p1.ok) return v3(1, 0, 0);
  return norm3(sub3(p1.value, p0.value)) ?? v3(1, 0, 0);
}

function rotateParallelTransport(vec: Vec3, fromT: Vec3, toT: Vec3): Vec3 {
  const ax = cross3(fromT, toT);
  const sinA = len3(ax);
  if (sinA < 1e-11) return dot3(fromT, toT) >= 0 ? vec : scale3(vec, -1);
  const axis = scale3(ax, 1 / sinA);
  const cosA = Math.max(-1, Math.min(1, dot3(fromT, toT)));
  return add3(
    add3(scale3(vec, cosA), scale3(cross3(axis, vec), sinA)),
    scale3(axis, dot3(axis, vec) * (1 - cosA)),
  );
}

function minDistToCurve(pt: Vec3, c: NurbsCurve): number {
  const [lo, hi] = domainOf(c);
  let best = Infinity;
  for (let k = 0; k <= 16; k++) {
    const u = lo + ((hi - lo) * k) / 16;
    const r = pointAt(c, u);
    if (r.ok) best = Math.min(best, dist3(pt, r.value));
  }
  return best;
}

function orientGuideToSections(
  guide: NurbsCurve,
  first: NurbsCurve,
  last: NurbsCurve,
  t: Tolerance,
): NurbsResult<NurbsCurve> {
  const [gLo, gHi] = domainOf(guide);
  const p0 = pointAt(guide, gLo);
  const p1 = pointAt(guide, gHi);
  if (!p0.ok) return fail(p0.refusal.key);
  if (!p1.ok) return fail(p1.refusal.key);
  const direct = minDistToCurve(p0.value, first) + minDistToCurve(p1.value, last);
  const reversed = minDistToCurve(p1.value, first) + minDistToCurve(p0.value, last);
  if (reversed + 1e-6 < direct) {
    return reverseCurve(guide, t);
  }
  return pass(guide);
}

function loftWithCenterline(
  sections: readonly NurbsCurve[],
  centerline: NurbsCurve,
  opts: { readonly degreeV?: number; readonly closedV?: boolean } | undefined,
  t: Tolerance,
): NurbsResult<NurbsSurface> {
  const compatRes = makeCurvesCompatible(sections, t);
  if (!compatRes.ok) return compatRes;
  const compat = compatRes.value;
  const kCount = compat.length;
  const nU = compat[0]!.controls.length;
  const degU = compat[0]!.degree;
  const knotsU = compat[0]!.knots;

  // Express each section in its centroid + Newell-normal orthonormal frame
  const localSections: { local: Vec3[]; weights?: number[] }[] = [];
  for (const sec of compat) {
    const pts = sec.controls;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const p of pts) {
      cx += p.x;
      cy += p.y;
      cz += p.z;
    }
    const center = v3(cx / pts.length, cy / pts.length, cz / pts.length);

    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = sub3(pts[i]!, center);
      const b = sub3(pts[(i + 1) % pts.length]!, center);
      const c = cross3(a, b);
      nx += c.x;
      ny += c.y;
      nz += c.z;
    }
    const secNormal = norm3(v3(nx, ny, nz)) ?? v3(0, 0, 1);
    const seed = Math.abs(secNormal.z) < 0.9 ? v3(0, 0, 1) : v3(1, 0, 0);
    const e1 = norm3(cross3(seed, secNormal)) ?? v3(1, 0, 0);
    const e2 = cross3(secNormal, e1);

    const local = pts.map((p) => {
      const d = sub3(p, center);
      return v3(dot3(d, e1), dot3(d, e2), dot3(d, secNormal));
    });
    localSections.push({ local, weights: sec.weights ? [...sec.weights] : undefined });
  }

  const [cLo, cHi] = domainOf(centerline);
  const kStations = Math.max(9, kCount * 4, centerline.controls.length * 3);
  let T = curveTangentAt(centerline, cLo, cHi, cLo);
  const seed = Math.abs(T.z) < 0.9 ? v3(0, 0, 1) : v3(1, 0, 0);
  let curN = norm3(cross3(seed, T))!;
  let prevT = T;

  const evalLocal = (sNorm: number, ctrlIdx: number): { pt: Vec3; w: number } => {
    const scaled = Math.max(0, Math.min(kCount - 1, sNorm * (kCount - 1)));
    const idx = Math.min(kCount - 2, Math.floor(scaled));
    const f = scaled - idx;
    const a = localSections[idx]!;
    const b = localSections[idx + 1]!;
    const pa = a.local[ctrlIdx]!;
    const pb = b.local[ctrlIdx]!;
    const wa = a.weights?.[ctrlIdx] ?? 1;
    const wb = b.weights?.[ctrlIdx] ?? 1;
    return {
      pt: add3(scale3(pa, 1 - f), scale3(pb, f)),
      w: wa * (1 - f) + wb * f,
    };
  };

  const stationCurves: NurbsCurve[] = [];
  for (let i = 0; i < kStations; i++) {
    const f = i / (kStations - 1);
    const u = cLo + f * (cHi - cLo);
    const originRes = pointAt(centerline, u);
    if (!originRes.ok) return fail(originRes.refusal.key);
    const Ti = curveTangentAt(centerline, cLo, cHi, u);
    if (i > 0) {
      const rot = rotateParallelTransport(curN, prevT, Ti);
      curN = norm3(sub3(rot, scale3(Ti, dot3(rot, Ti)))) ?? curN;
    }
    const Ni = curN;
    const Bi = cross3(Ti, Ni);
    prevT = Ti;

    const controls: Vec3[] = [];
    const weights: number[] = [];
    let rational = false;
    for (let ci = 0; ci < nU; ci++) {
      const { pt: lc, w } = evalLocal(f, ci);
      if (Math.abs(w - 1) > 1e-12) rational = true;
      controls.push(
        add3(
          originRes.value,
          add3(add3(scale3(Ni, lc.x), scale3(Bi, lc.y)), scale3(Ti, lc.z)),
        ),
      );
      weights.push(w);
    }

    const sec = nurbsCurve(
      rational
        ? { degree: degU, controls, knots: knotsU, weights }
        : { degree: degU, controls, knots: knotsU },
      t,
    );
    if (!sec.ok) return fail(sec.refusal.key);
    stationCurves.push(sec.value);
  }

  const degV = Math.min(opts?.degreeV ?? 3, kStations - 1);
  const vParams = stationCurves.map((_, i) => i / (kStations - 1));
  const res = loftWithParams(stationCurves, { degreeV: degV, closedV: opts?.closedV, vParams }, t);
  return res.ok ? pass(res.value.surface) : res;
}

function loftWithGuides(
  sections: readonly NurbsCurve[],
  guides: readonly NurbsCurve[],
  opts: { readonly degreeV?: number; readonly closedV?: boolean } | undefined,
  t: Tolerance,
): NurbsResult<NurbsSurface> {
  const baseRes = loftWithParams(sections, opts, t);
  if (!baseRes.ok) return baseRes;
  const { surface: baseSurf, vParams } = baseRes.value;
  const dom = surfaceDomain(baseSurf);
  const uSpan = dom.u[1] - dom.u[0];
  const vSpan = dom.v[1] - dom.v[0];
  const evalBase = (uNorm: number, vNorm: number): Vec3 =>
    surfacePointAt(
      baseSurf,
      dom.u[0] + uNorm * uSpan,
      dom.v[0] + vNorm * vSpan,
    );

  // Orient guides from first section to last section and find their anchor u_g in [0, 1]
  const orientedGuides: { curve: NurbsCurve; lo: number; hi: number; uAnchor: number }[] = [];
  for (const rawGuide of guides) {
    const orientRes = orientGuideToSections(rawGuide, sections[0]!, sections[sections.length - 1]!, t);
    if (!orientRes.ok) return orientRes;
    const g = orientRes.value;
    const [lo, hi] = domainOf(g);

    let bestU = 0;
    let bestErr = Infinity;
    for (let ku = 0; ku <= 64; ku++) {
      const uNorm = ku / 64;
      let err = 0;
      for (const vp of vParams) {
        const bp = evalBase(uNorm, vp);
        const gp = pointAt(g, lo + vp * (hi - lo));
        if (!gp.ok) return fail(gp.refusal.key);
        err += dist3(bp, gp.value);
      }
      if (err < bestErr) {
        bestErr = err;
        bestU = uNorm;
      }
    }
    orientedGuides.push({ curve: g, lo, hi, uAnchor: bestU });
  }

  // Merge anchors into U and V parameter stations so guides and sections lie directly on sample rows/cols
  const minU = Math.max(9, baseSurf.controls.length * 2);
  const rawU: number[] = [];
  for (let i = 0; i < minU; i++) rawU.push(i / (minU - 1));
  for (const g of orientedGuides) rawU.push(g.uAnchor);
  const uStations = uniqueSortedParams(rawU, 1e-4);

  const minV = Math.max(9, sections.length * 3, baseSurf.controls[0]!.length * 2);
  const rawV: number[] = [...vParams];
  for (let j = 0; j < minV; j++) rawV.push(j / (minV - 1));
  const vStations = uniqueSortedParams(rawV, 1e-4);

  // Build smooth Gaussian RBF blending functions phi_g(u) satisfying phi_g(u_h) = delta_{gh}
  const nG = orientedGuides.length;
  const sigma = 0.35;
  const kernel = (a: number, b: number) => Math.exp(-((a - b) / sigma) * ((a - b) / sigma));
  const basisAtU = (u: number): number[] => {
    if (nG === 1) return [kernel(u, orientedGuides[0]!.uAnchor)];
    const K = Array.from({ length: nG }, (_, i) =>
      Array.from({ length: nG }, (_, j) =>
        kernel(orientedGuides[i]!.uAnchor, orientedGuides[j]!.uAnchor) + (i === j ? 1e-6 : 0),
      ),
    );
    const rhs = orientedGuides.map((g) => kernel(u, g.uAnchor));
    return solveRealLinear(K, rhs) ?? orientedGuides.map(() => 1 / nG);
  };

  // Sample target surface positions P(u_i, v_j) and fit each row using shared uStations & knotsU
  const mU = uStations.length;
  const degU = Math.min(3, mU - 1);
  const knotsU = averagedKnots(uStations, degU);
  const Au = Array.from({ length: mU }, () => new Array<number>(mU).fill(0));
  for (let k = 0; k < mU; k++) {
    const span = findSpan(degU, mU, knotsU, uStations[k]!);
    const N = basisFuns(degU, knotsU, span, uStations[k]!);
    for (let i = 0; i <= degU; i++) Au[k]![span - degU + i] = N[i]!;
  }

  const phiGrid = uStations.map((u) => basisAtU(u));
  const stationCurves: NurbsCurve[] = [];

  for (const vNorm of vStations) {
    const deltas: Vec3[] = [];
    for (const g of orientedGuides) {
      const gp = pointAt(g.curve, g.lo + vNorm * (g.hi - g.lo));
      if (!gp.ok) return fail(gp.refusal.key);
      deltas.push(sub3(gp.value, evalBase(g.uAnchor, vNorm)));
    }

    const rowPts: H4[] = [];
    for (let iu = 0; iu < mU; iu++) {
      let pt = evalBase(uStations[iu]!, vNorm);
      const weightsG = phiGrid[iu]!;
      for (let ig = 0; ig < nG; ig++) {
        pt = add3(pt, scale3(deltas[ig]!, weightsG[ig]!));
      }
      rowPts.push(toH(pt, 1));
    }

    const solvedRow = solveLinearH4(Au, rowPts);
    if (!solvedRow) return fail("Singular U interpolation matrix in guided loft");
    const rowCurve = hToCurve(degU, knotsU, solvedRow, t);
    if (!rowCurve.ok) return rowCurve;
    stationCurves.push(rowCurve.value);
  }

  const degV = Math.min(opts?.degreeV ?? 3, vStations.length - 1);
  const finalRes = loftWithParams(
    stationCurves,
    { degreeV: degV, closedV: opts?.closedV, vParams: vStations },
    t,
  );
  return finalRes.ok ? pass(finalRes.value.surface) : finalRes;
}

/**
 * Skin / loft a smooth NURBS surface through `sections` (`>= 2` curves), optionally
 * constrained along one or more `guides` curves or a single `centerline` spine curve.
 */
export function surfLoft(
  sections: readonly NurbsCurve[],
  opts?: {
    readonly degreeV?: number;
    readonly closedV?: boolean;
    readonly guides?: readonly NurbsCurve[];
    readonly centerline?: NurbsCurve;
  },
  tol?: Tolerance,
): NurbsResult<NurbsSurface> {
  const t = defaultNurbsTol(tol ?? sections[0]?.tolerance);
  if (sections.length < 2) return fail("Loft requires at least two section curves");
  if (opts?.centerline) {
    return loftWithCenterline(sections, opts.centerline, opts, t);
  }
  if (opts?.guides && opts.guides.length > 0) {
    return loftWithGuides(sections, opts.guides, opts, t);
  }
  const r = loftWithParams(sections, opts, t);
  return r.ok ? pass(r.value.surface) : r;
}

/** Sweep `profile` along `rail` using parallel-transport (Bishop) frames, optionally between 2 rails. */
export function surfSweep(
  profile: NurbsCurve,
  rail: NurbsCurve,
  opts?: { readonly rail2?: NurbsCurve; readonly stations?: number },
  tol?: Tolerance,
): NurbsResult<NurbsSurface> {
  const t = defaultNurbsTol(tol ?? rail.tolerance);
  const kStations = Math.max(9, opts?.stations ?? rail.controls.length * 3);

  const [rLo, rHi] = domainOf(rail);
  const rail2 = opts?.rail2;
  const [r2Lo, r2Hi] = rail2 ? domainOf(rail2) : [0, 1];

  // Finite difference tangent along curve
  const tangentAt = (c: NurbsCurve, lo: number, hi: number, s: number): Vec3 => {
    const span = hi - lo;
    const h = Math.max(span * 1e-5, 1e-7);
    const u0 = Math.max(lo, s - h);
    const u1 = Math.min(hi, s + h);
    const p0 = pointAt(c, u0);
    const p1 = pointAt(c, u1);
    if (!p0.ok || !p1.ok) return v3(1, 0, 0);
    return norm3(sub3(p1.value, p0.value)) ?? v3(1, 0, 0);
  };

  // Evaluate initial frame at rail start
  const pStartRes = pointAt(rail, rLo);
  if (!pStartRes.ok) return fail(pStartRes.refusal.key);
  const R0 = pStartRes.value;
  let T = tangentAt(rail, rLo, rHi, rLo);
  const seed = Math.abs(T.z) < 0.9 ? v3(0, 0, 1) : v3(1, 0, 0);
  let N = norm3(cross3(seed, T))!;
  let B = cross3(T, N);

  const p2Start = rail2 ? pointAt(rail2, r2Lo) : null;
  if (rail2 && p2Start && !p2Start.ok) return fail(p2Start.refusal.key);
  const baseWidth = rail2 && p2Start && p2Start.ok ? dist3(R0, p2Start.value) : 1;

  // Express each profile control point in initial frame (origin R0, axes N, B, T)
  const localCoords = profile.controls.map((pt) => {
    const d = sub3(pt, R0);
    return { u: dot3(d, N), v: dot3(d, B), w: dot3(d, T) };
  });

  // Rotation-minimizing parallel transport rotation helper
  const rotateVec = (vec: Vec3, fromT: Vec3, toT: Vec3): Vec3 => {
    const ax = cross3(fromT, toT);
    const sinA = len3(ax);
    if (sinA < 1e-11) return dot3(fromT, toT) >= 0 ? vec : scale3(vec, -1);
    const axis = scale3(ax, 1 / sinA);
    const cosA = Math.max(-1, Math.min(1, dot3(fromT, toT)));
    return add3(
      add3(scale3(vec, cosA), scale3(cross3(axis, vec), sinA)),
      scale3(axis, dot3(axis, vec) * (1 - cosA)),
    );
  };

  const sections: NurbsCurve[] = [];
  let prevT = T;
  let curN = N;
  for (let i = 0; i < kStations; i++) {
    const f = i / (kStations - 1);
    const s = rLo + f * (rHi - rLo);
    const ri = pointAt(rail, s);
    if (!ri.ok) return fail(ri.refusal.key);
    const Ti = tangentAt(rail, rLo, rHi, s);
    if (i > 0) {
      curN = norm3(sub3(rotateVec(curN, prevT, Ti), scale3(Ti, dot3(rotateVec(curN, prevT, Ti), Ti)))) ?? curN;
    }
    let Ni = curN;
    let Bi = cross3(Ti, Ni);
    let scale = 1;

    if (rail2) {
      const s2 = r2Lo + f * (r2Hi - r2Lo);
      const r2i = pointAt(rail2, s2);
      if (!r2i.ok) return fail(r2i.refusal.key);
      const spanVec = sub3(r2i.value, ri.value);
      const wNow = len3(spanVec);
      if (wNow > t.modelling && baseWidth > t.modelling) {
        scale = wNow / baseWidth;
        const proj = sub3(spanVec, scale3(Ti, dot3(spanVec, Ti)));
        const nSpan = norm3(proj);
        if (nSpan) {
          Ni = nSpan;
          Bi = cross3(Ti, Ni);
        }
      }
    }

    const mapped = localCoords.map((lc) =>
      add3(
        ri.value,
        add3(
          add3(scale3(Ni, lc.u * scale), scale3(Bi, lc.v * scale)),
          scale3(Ti, lc.w),
        ),
      ),
    );
    const sec = nurbsCurve(
      profile.weights
        ? { degree: profile.degree, controls: mapped, knots: profile.knots, weights: profile.weights }
        : { degree: profile.degree, controls: mapped, knots: profile.knots },
      t,
    );
    if (!sec.ok) return fail(sec.refusal.key);
    sections.push(sec.value);
    prevT = Ti;
  }

  return surfLoft(sections, { degreeV: Math.min(3, kStations - 1) }, t);
}

/** Reverse a NURBS curve parameter orientation on its clamped domain. */
export function reverseCurve(c: NurbsCurve, tol?: Tolerance): NurbsResult<NurbsCurve> {
  const t = defaultNurbsTol(tol ?? c.tolerance);
  const [lo, hi] = domainOf(c);
  const controls = [...c.controls].reverse();
  const weights = c.weights ? [...c.weights].reverse() : undefined;
  const knots = [...c.knots].reverse().map((k) => lo + hi - k);
  const built = nurbsCurve(
    weights ? { degree: c.degree, controls, knots, weights } : { degree: c.degree, controls, knots },
    t,
  );
  return built.ok ? pass(built.value) : fail(built.refusal.key);
}

/** Helper to refine every row or column of a surface H4 net onto target knots/degree. */
function resampleSurfaceUV(
  s: NurbsSurface,
  targetDegU: number,
  targetKnotsU: readonly number[],
  targetDegV: number,
  targetKnotsV: readonly number[],
  tol: Tolerance,
): NurbsResult<H4[][]> {
  // First elevate & refine each column (along U)
  const rows = s.controls.length;
  const cols = s.controls[0]!.length;
  const colCurves: NurbsCurve[] = [];
  for (let j = 0; j < cols; j++) {
    const pts = Array.from({ length: rows }, (_, i) => s.controls[i]![j]!);
    const ws = s.weights ? Array.from({ length: rows }, (_, i) => s.weights![i]![j]!) : undefined;
    const raw = nurbsCurve(
      ws ? { degree: s.degreeU, controls: pts, knots: s.knotsU, weights: ws } : { degree: s.degreeU, controls: pts, knots: s.knotsU },
      tol,
    );
    if (!raw.ok) return fail(raw.refusal.key);
    let c = raw.value;
    const elev = elevateDegreeCurve(c, targetDegU, tol);
    if (!elev.ok) return elev;
    c = elev.value;
    for (let k = targetDegU + 1; k < targetKnotsU.length - targetDegU - 1; k++) {
      const u = targetKnotsU[k]!;
      let targetMult = 0;
      for (let m = targetDegU + 1; m < targetKnotsU.length - targetDegU - 1; m++) {
        if (Math.abs(targetKnotsU[m]! - u) <= 1e-10) targetMult++;
      }
      const curMult = multiplicityAt(c.knots, u, 1e-10).s;
      if (curMult < targetMult) {
        const ins = insertKnotCurve(c, u, targetMult - curMult, tol);
        if (!ins.ok) return ins;
        c = ins.value;
      }
    }
    colCurves.push(c);
  }

  // Next elevate & refine each row (along V)
  const newRows = colCurves[0]!.controls.length;
  const outGrid: H4[][] = [];
  for (let i = 0; i < newRows; i++) {
    const pts = colCurves.map((c) => c.controls[i]!);
    const ws = colCurves.some((c) => c.weights !== undefined)
      ? colCurves.map((c) => c.weights?.[i] ?? 1)
      : undefined;
    const raw = nurbsCurve(
      ws ? { degree: s.degreeV, controls: pts, knots: s.knotsV, weights: ws } : { degree: s.degreeV, controls: pts, knots: s.knotsV },
      tol,
    );
    if (!raw.ok) return fail(raw.refusal.key);
    let c = raw.value;
    const elev = elevateDegreeCurve(c, targetDegV, tol);
    if (!elev.ok) return elev;
    c = elev.value;
    for (let k = targetDegV + 1; k < targetKnotsV.length - targetDegV - 1; k++) {
      const v = targetKnotsV[k]!;
      let targetMult = 0;
      for (let m = targetDegV + 1; m < targetKnotsV.length - targetDegV - 1; m++) {
        if (Math.abs(targetKnotsV[m]! - v) <= 1e-10) targetMult++;
      }
      const curMult = multiplicityAt(c.knots, v, 1e-10).s;
      if (curMult < targetMult) {
        const ins = insertKnotCurve(c, v, targetMult - curMult, tol);
        if (!ins.ok) return ins;
        c = ins.value;
      }
    }
    outGrid.push(curveToH(c));
  }
  return pass(outGrid);
}

/** Transpose U and V axes of a NURBS surface. */
function transposeSurface(s: NurbsSurface, tol: Tolerance): NurbsResult<NurbsSurface> {
  const rows = s.controls.length;
  const cols = s.controls[0]!.length;
  const controls = Array.from({ length: cols }, (_, j) =>
    Array.from({ length: rows }, (_, i) => s.controls[i]![j]!),
  );
  const weights = s.weights
    ? Array.from({ length: cols }, (_, j) => Array.from({ length: rows }, (_, i) => s.weights![i]![j]!))
    : undefined;
  const built = nurbsSurface(
    weights
      ? { degreeU: s.degreeV, degreeV: s.degreeU, controls, knotsU: s.knotsV, knotsV: s.knotsU, weights }
      : { degreeU: s.degreeV, degreeV: s.degreeU, controls, knotsU: s.knotsV, knotsV: s.knotsU },
    tol,
  );
  return built.ok ? pass(built.value) : fail(built.refusal.key);
}

function curveEnds(c: NurbsCurve): [Vec3, Vec3] {
  const [lo, hi] = domainOf(c);
  const p0 = pointAt(c, lo);
  const p1 = pointAt(c, hi);
  return [p0.ok ? p0.value : c.controls[0]!, p1.ok ? p1.value : c.controls[c.controls.length - 1]!];
}

/** Bilinear NURBS Coons patch interpolating 4 boundary curves (`c0, c1` along U; `d0, d1` along V). */
export function surfCoonsPatch(
  uBottom: NurbsCurve,
  uTop: NurbsCurve,
  vLeft: NurbsCurve,
  vRight: NurbsCurve,
  tol?: Tolerance,
): NurbsResult<NurbsSurface> {
  const t = defaultNurbsTol(tol ?? uBottom.tolerance);
  const cornerTol = Math.max(t.tessellation * 2, 1e-3);

  // Align orientations so corners meet:
  // uBottom(0) == vLeft(0), uBottom(1) == vRight(0), uTop(0) == vLeft(1), uTop(1) == vRight(1)
  let c0 = uBottom;
  let c1 = uTop;
  let d0 = vLeft;
  let d1 = vRight;

  const [c0a, c0b] = curveEnds(c0);
  const [d0a, d0b] = curveEnds(d0);
  if (dist3(c0a, d0a) > cornerTol) {
    if (dist3(c0a, d0b) <= cornerTol) {
      const r = reverseCurve(d0, t);
      if (!r.ok) return r;
      d0 = r.value;
    } else if (dist3(c0b, d0a) <= cornerTol) {
      const r = reverseCurve(c0, t);
      if (!r.ok) return r;
      c0 = r.value;
    } else if (dist3(c0b, d0b) <= cornerTol) {
      const rc = reverseCurve(c0, t);
      const rd = reverseCurve(d0, t);
      if (!rc.ok || !rd.ok) return fail("Failed to align boundary curves");
      c0 = rc.value;
      d0 = rd.value;
    } else {
      return fail("Boundary curves uBottom and vLeft do not share a corner within tolerance");
    }
  }

  const [sc0a, sc0b] = curveEnds(c0);
  const [sd0a, sd0b] = curveEnds(d0);
  const [d1a, d1b] = curveEnds(d1);
  if (dist3(sc0b, d1a) > cornerTol) {
    if (dist3(sc0b, d1b) <= cornerTol) {
      const r = reverseCurve(d1, t);
      if (!r.ok) return r;
      d1 = r.value;
    } else {
      return fail("Boundary curve vRight does not meet end of uBottom within tolerance");
    }
  }
  const [sd1a, sd1b] = curveEnds(d1);
  const [c1a, c1b] = curveEnds(c1);
  if (dist3(sd0b, c1a) > cornerTol) {
    if (dist3(sd0b, c1b) <= cornerTol) {
      const r = reverseCurve(c1, t);
      if (!r.ok) return r;
      c1 = r.value;
    } else {
      return fail("Boundary curve uTop does not meet end of vLeft within tolerance");
    }
  }
  const [sc1a, sc1b] = curveEnds(c1);
  void sc0a;
  void sd0a;
  void sd1a;
  void sc1a;
  if (dist3(sc1b, sd1b) > cornerTol) {
    return fail("Boundary curves uTop and vRight do not meet at corner within tolerance");
  }

  const suRes = surfRuled(c0, c1, t);
  if (!suRes.ok) return suRes;
  const svRawRes = surfRuled(d0, d1, t);
  if (!svRawRes.ok) return svRawRes;
  const svRes = transposeSurface(svRawRes.value, t);
  if (!svRes.ok) return svRes;

  const su = suRes.value;
  const sv = svRes.value;

  // Bilinear corner tensor product matching exact averaged corners
  const s00 = scale3(add3(sc0a, sd0a), 0.5);
  const s10 = scale3(add3(sc0b, sd1a), 0.5);
  const s01 = scale3(add3(sc1a, sd0b), 0.5);
  const s11 = scale3(add3(sc1b, sd1b), 0.5);
  const stRes = nurbsSurface(
    {
      degreeU: 1,
      degreeV: 1,
      controls: [
        [s00, s01],
        [s10, s11],
      ],
      knotsU: [0, 0, 1, 1],
      knotsV: [0, 0, 1, 1],
    },
    t,
  );
  if (!stRes.ok) return fail(stRes.refusal.key);

  const degU = su.degreeU;
  const knotsU = su.knotsU;
  const degV = sv.degreeV;
  const knotsV = sv.knotsV;

  const hSu = resampleSurfaceUV(su, degU, knotsU, degV, knotsV, t);
  const hSv = resampleSurfaceUV(sv, degU, knotsU, degV, knotsV, t);
  const hSt = resampleSurfaceUV(stRes.value, degU, knotsU, degV, knotsV, t);
  if (!hSu.ok) return hSu;
  if (!hSv.ok) return hSv;
  if (!hSt.ok) return hSt;

  const gSu = hSu.value;
  const gSv = hSv.value;
  const gSt = hSt.value;
  const rows = gSu.length;
  const cols = gSu[0]!.length;

  const blended: H4[][] = [];
  for (let i = 0; i < rows; i++) {
    const row: H4[] = [];
    for (let j = 0; j < cols; j++) {
      row.push(subH(addH(gSu[i]![j]!, gSv[i]![j]!), gSt[i]![j]!));
    }
    blended.push(row);
  }
  return hGridToSurface(degU, degV, knotsU, knotsV, blended, t);
}

/**
 * Gordon curve-network NURBS surface (`S = S_U + S_V - S_UV`) through
 * intersecting `uCurves` (`>= 2`) and `vCurves` (`>= 2`).
 */
export function surfNetwork(
  uCurves: readonly NurbsCurve[],
  vCurves: readonly NurbsCurve[],
  tol?: Tolerance,
): NurbsResult<NurbsSurface> {
  if (uCurves.length < 2 || vCurves.length < 2) {
    return fail("Curve network requires at least two U curves and two V curves");
  }
  const t = defaultNurbsTol(tol ?? uCurves[0]!.tolerance);

  const suRes = loftWithParams(uCurves, undefined, t);
  if (!suRes.ok) return suRes;
  const svRawRes = loftWithParams(vCurves, undefined, t);
  if (!svRawRes.ok) return svRawRes;
  const svRes = transposeSurface(svRawRes.value.surface, t);
  if (!svRes.ok) return svRes;

  const vParams = suRes.value.vParams; // parameter values along V where uCurves sit
  const uParams = svRawRes.value.vParams; // parameter values along U where vCurves sit
  const uCount = uCurves.length;
  const vCount = vCurves.length;

  const interCurves: NurbsCurve[] = [];
  for (let j = 0; j < uCount; j++) {
    const vVal = vParams[j]!;
    const uc = uCurves[j]!;
    const [uLo, uHi] = domainOf(uc);
    const pts: Vec3[] = [];
    for (let i = 0; i < vCount; i++) {
      const uVal = uParams[i]!;
      const vc = vCurves[i]!;
      const [vLo, vHi] = domainOf(vc);
      const pu = pointAt(uc, uLo + uVal * (uHi - uLo));
      const pv = pointAt(vc, vLo + vVal * (vHi - vLo));
      if (!pu.ok || !pv.ok) return fail("Failed to evaluate curve network intersection");
      pts.push(scale3(add3(pu.value, pv.value), 0.5));
    }
    const cr = interpolatePointsNurbs(pts, false, t);
    if (!cr.ok) return cr;
    interCurves.push(cr.value);
  }
  const stRes = loftWithParams(interCurves, { degreeV: Math.min(3, uCount - 1), vParams }, t);
  if (!stRes.ok) return stRes;

  const su = suRes.value.surface;
  const sv = svRes.value;
  const st = stRes.value.surface;

  // Build union degree/knots across (su, sv, st) in U and V by making boundary isocurves compatible
  const isoU: NurbsCurve[] = [];
  const isoV: NurbsCurve[] = [];
  for (const surf of [su, sv, st]) {
    const du = surfaceDomain(surf);
    const iu = isocurveAt(surf, "v", du.v[0], t);
    const iv = isocurveAt(surf, "u", du.u[0], t);
    if (!iu.ok || !iv.ok) return fail("Failed to extract surface isocurves for Gordon blend");
    isoU.push(iu.value);
    isoV.push(iv.value);
  }
  const compatU = makeCurvesCompatible(isoU, t);
  const compatV = makeCurvesCompatible(isoV, t);
  if (!compatU.ok) return compatU;
  if (!compatV.ok) return compatV;

  const targetDegU = compatU.value[0]!.degree;
  const targetKnotsU = compatU.value[0]!.knots;
  const targetDegV = compatV.value[0]!.degree;
  const targetKnotsV = compatV.value[0]!.knots;

  const hSu = resampleSurfaceUV(su, targetDegU, targetKnotsU, targetDegV, targetKnotsV, t);
  const hSv = resampleSurfaceUV(sv, targetDegU, targetKnotsU, targetDegV, targetKnotsV, t);
  const hSt = resampleSurfaceUV(st, targetDegU, targetKnotsU, targetDegV, targetKnotsV, t);
  if (!hSu.ok) return hSu;
  if (!hSv.ok) return hSv;
  if (!hSt.ok) return hSt;

  const blended: H4[][] = [];
  for (let i = 0; i < hSu.value.length; i++) {
    const row: H4[] = [];
    for (let j = 0; j < hSu.value[0]!.length; j++) {
      row.push(subH(addH(hSu.value[i]![j]!, hSv.value[i]![j]!), hSt.value[i]![j]!));
    }
    blended.push(row);
  }
  return hGridToSurface(targetDegU, targetDegV, targetKnotsU, targetKnotsV, blended, t);
}

/** Evaluate safe unit normal on `s` at `(u, v)`, falling back slightly inward at degenerate poles. */
export function safeSurfaceNormalAt(s: NurbsSurface, u: number, v: number, tol: Tolerance): Vec3 {
  const res = unitNormalAt(s, u, v, tol);
  if (res.ok) return res.value;
  const d = surfaceDomain(s);
  const epsU = (d.u[1] - d.u[0]) * 1e-3;
  const epsV = (d.v[1] - d.v[0]) * 1e-3;
  const uIn = u <= d.u[0] + epsU ? d.u[0] + epsU : u >= d.u[1] - epsU ? d.u[1] - epsU : u;
  const vIn = v <= d.v[0] + epsV ? d.v[0] + epsV : v >= d.v[1] - epsV ? d.v[1] - epsV : v;
  const retry = unitNormalAt(s, uIn, vIn, tol);
  if (retry.ok) return retry.value;
  const j = surfaceJetAt(s, uIn, vIn);
  return norm3(cross3(j.du, j.dv)) ?? v3(0, 0, 1);
}

/** Offset a NURBS surface along its normal by signed `distance`, fitting a smooth NURBS surface. */
export function surfOffset(
  surface: NurbsSurface,
  distance: number,
  tol?: Tolerance,
): NurbsResult<NurbsSurface> {
  const t = defaultNurbsTol(tol ?? surface.tolerance);
  if (Math.abs(distance) <= t.modelling) return pass(surface);
  const dom = surfaceDomain(surface);
  const nu = Math.max(surface.controls.length + 2, 9);
  const nv = Math.max(surface.controls[0]!.length + 2, 9);

  const vSections: NurbsCurve[] = [];
  for (let j = 0; j < nv; j++) {
    const v = dom.v[0] + (j / (nv - 1)) * (dom.v[1] - dom.v[0]);
    const rowPts: Vec3[] = [];
    for (let i = 0; i < nu; i++) {
      const u = dom.u[0] + (i / (nu - 1)) * (dom.u[1] - dom.u[0]);
      const p = surfacePointAt(surface, u, v);
      const n = safeSurfaceNormalAt(surface, u, v, t);
      rowPts.push(add3(p, scale3(n, distance)));
    }
    const cRes = interpolatePointsNurbs(rowPts, false, t);
    if (!cRes.ok) return cRes;
    vSections.push(cRes.value);
  }
  return surfLoft(vSections, { degreeV: Math.min(3, nv - 1) }, t);
}

export type SurfaceBoundaryEdge = "u0" | "u1" | "v0" | "v1";

/**
 * Rebuild a NURBS surface to uniform interior knots and exact target degrees
 * `(degreeU, degreeV)` and control-grid counts `(countU, countV)` via separable
 * 2-pass global B-spline surface interpolation over `[0, 1] x [0, 1]`.
 */
export function rebuildNurbsSurface(
  surface: NurbsSurface,
  opts: {
    readonly degreeU: number;
    readonly degreeV: number;
    readonly countU: number;
    readonly countV: number;
  },
  tol?: Tolerance,
): NurbsResult<NurbsSurface> {
  const t = defaultNurbsTol(tol ?? surface.tolerance);
  const { degreeU, degreeV, countU, countV } = opts;
  if (
    !Number.isInteger(degreeU) ||
    !Number.isInteger(degreeV) ||
    degreeU < 1 ||
    degreeU > 7 ||
    degreeV < 1 ||
    degreeV > 7
  ) {
    return fail("Surface rebuild degrees must be integers between 1 and 7");
  }
  if (
    !Number.isInteger(countU) ||
    !Number.isInteger(countV) ||
    countU < degreeU + 1 ||
    countV < degreeV + 1 ||
    countU > 64 ||
    countV > 64
  ) {
    return fail("Surface rebuild CV counts must be at least degree + 1 and at most 64");
  }

  const dom = surfaceDomain(surface);
  const uParams = Array.from({ length: countU }, (_, i) => (countU === 1 ? 0 : i / (countU - 1)));
  const vParams = Array.from({ length: countV }, (_, j) => (countV === 1 ? 0 : j / (countV - 1)));

  const buildAveragedKnots = (params: readonly number[], degree: number): number[] => {
    const n = params.length - 1;
    const knots = new Array<number>(n + degree + 2).fill(0);
    for (let i = n + 1; i <= n + degree + 1; i++) knots[i] = 1;
    for (let j = 1; j <= n - degree; j++) {
      let s = 0;
      for (let i = j; i < j + degree; i++) s += params[i]!;
      knots[j + degree] = s / degree;
    }
    return knots;
  };

  const knotsU = buildAveragedKnots(uParams, degreeU);
  const knotsV = buildAveragedKnots(vParams, degreeV);

  const buildCollocMatrix = (params: readonly number[], degree: number, knots: readonly number[]): number[][] => {
    const count = params.length;
    const A = Array.from({ length: count }, () => new Array<number>(count).fill(0));
    for (let r = 0; r < count; r++) {
      const span = findSpan(degree, count, knots, params[r]!);
      const N = basisFuns(degree, knots, span, params[r]!);
      for (let k = 0; k <= degree; k++) A[r]![span - degree + k] = N[k]!;
    }
    return A;
  };

  const Au = buildCollocMatrix(uParams, degreeU, knotsU);
  const Av = buildCollocMatrix(vParams, degreeV, knotsV);

  // Sample Q[i][j] uniformly across the source surface's parameter domain.
  const sampled: H4[][] = [];
  for (let i = 0; i < countU; i++) {
    const u = dom.u[0] + uParams[i]! * (dom.u[1] - dom.u[0]);
    const row: H4[] = [];
    for (let j = 0; j < countV; j++) {
      const v = dom.v[0] + vParams[j]! * (dom.v[1] - dom.v[0]);
      row.push(toH(surfacePointAt(surface, u, v), 1));
    }
    sampled.push(row);
  }

  // Pass 1: solve along U for each sampled column j.
  const tempR: H4[][] = Array.from({ length: countU }, () => new Array<H4>(countV));
  for (let j = 0; j < countV; j++) {
    const rhs = Array.from({ length: countU }, (_, i) => sampled[i]![j]!);
    const col = solveLinearH4(Au, rhs);
    if (!col) return fail("Singular U interpolation matrix while rebuilding surface");
    for (let i = 0; i < countU; i++) tempR[i]![j] = col[i]!;
  }

  // Pass 2: solve along V for each solved row i.
  const grid: H4[][] = [];
  for (let i = 0; i < countU; i++) {
    const rowSolved = solveLinearH4(Av, tempR[i]!);
    if (!rowSolved) return fail("Singular V interpolation matrix while rebuilding surface");
    grid.push(rowSolved);
  }

  return hGridToSurface(degreeU, degreeV, knotsU, knotsV, grid, t);
}

interface BoundaryJet {
  readonly dir: Vec3;
  readonly d2: Vec3;
  readonly speed: number;
}

/**
 * Compute outward unit tangent, cross-boundary second partial derivative, and
 * parameter speed along `edge` at normalized coordinate `tAlong` in `[0, 1]`.
 */
function boundaryJetOutward(
  surface: NurbsSurface,
  edge: SurfaceBoundaryEdge,
  tAlong: number,
  fallbackDir: Vec3,
): BoundaryJet {
  const dom = surfaceDomain(surface);
  const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
  const epsU = (dom.u[1] - dom.u[0]) * 1e-4;
  const epsV = (dom.v[1] - dom.v[0]) * 1e-4;
  let u: number;
  let v: number;
  let sign: number;
  let useU: boolean;
  if (edge === "u0" || edge === "u1") {
    useU = true;
    u = edge === "u0" ? dom.u[0] + epsU : dom.u[1] - epsU;
    v = clamp(dom.v[0] + tAlong * (dom.v[1] - dom.v[0]), dom.v[0], dom.v[1]);
    sign = edge === "u0" ? -1 : 1;
  } else {
    useU = false;
    u = clamp(dom.u[0] + tAlong * (dom.u[1] - dom.u[0]), dom.u[0], dom.u[1]);
    v = edge === "v0" ? dom.v[0] + epsV : dom.v[1] - epsV;
    sign = edge === "v0" ? -1 : 1;
  }
  const jet = surfaceJetAt(surface, u, v);
  const rawD1 = scale3(useU ? jet.du : jet.dv, sign);
  const speed = len3(rawD1);
  if (speed <= 1e-9) {
    return {
      dir: norm3(fallbackDir) ?? v3(1, 0, 0),
      d2: v3(0, 0, 0),
      speed: 1,
    };
  }
  return {
    dir: scale3(rawD1, 1 / speed),
    d2: useU ? jet.duu : jet.dvv,
    speed,
  };
}

/**
 * Blend smoothly between two surface boundary edges with `G1` tangent continuity
 * (cubic Bezier across the blend) or `G2` curvature continuity (quintic Bezier
 * matching both first and second cross-boundary derivatives).
 */
export function surfBlend(
  surfaceA: NurbsSurface,
  edgeA: SurfaceBoundaryEdge,
  surfaceB: NurbsSurface,
  edgeB: SurfaceBoundaryEdge,
  opts?: { readonly continuity?: "G1" | "G2"; readonly bulge?: number; readonly flipB?: boolean },
  tol?: Tolerance,
): NurbsResult<NurbsSurface> {
  const t = defaultNurbsTol(tol ?? surfaceA.tolerance);
  const continuity = opts?.continuity ?? "G1";
  const bulge = opts?.bulge ?? 1.0;
  if (!Number.isFinite(bulge) || bulge <= 0.01 || bulge > 10) {
    return fail("Blend bulge factor must be finite and within (0.01, 10]");
  }

  const domA = surfaceDomain(surfaceA);
  const domB = surfaceDomain(surfaceB);
  const isoParam = (dom: { u: readonly [number, number]; v: readonly [number, number] }, e: SurfaceBoundaryEdge) => {
    switch (e) {
      case "u0":
        return { fixed: "u" as const, param: dom.u[0] };
      case "u1":
        return { fixed: "u" as const, param: dom.u[1] };
      case "v0":
        return { fixed: "v" as const, param: dom.v[0] };
      case "v1":
        return { fixed: "v" as const, param: dom.v[1] };
    }
  };

  const specA = isoParam(domA, edgeA);
  const specB = isoParam(domB, edgeB);
  const isoA = isocurveAt(surfaceA, specA.fixed, specA.param, t);
  if (!isoA.ok) return fail(isoA.refusal.key);
  const isoB = isocurveAt(surfaceB, specB.fixed, specB.param, t);
  if (!isoB.ok) return fail(isoB.refusal.key);

  const cA = isoA.value;
  let cB = isoB.value;
  let flippedB = false;

  const [aLo, aHi] = domainOf(cA);
  const [bLo, bHi] = domainOf(cB);
  const evalOrCtrl = (c: NurbsCurve, u: number, fallbackIdx: number): Vec3 => {
    const p = pointAt(c, u);
    return p.ok ? p.value : c.controls[fallbackIdx]!;
  };
  if (opts?.flipB === true) {
    flippedB = true;
  } else if (opts?.flipB === undefined) {
    const a0 = evalOrCtrl(cA, aLo, 0);
    const a1 = evalOrCtrl(cA, aHi, cA.controls.length - 1);
    const b0 = evalOrCtrl(cB, bLo, 0);
    const b1 = evalOrCtrl(cB, bHi, cB.controls.length - 1);
    const direct = dist3(a0, b0) + dist3(a1, b1);
    const reversed = dist3(a0, b1) + dist3(a1, b0);
    if (reversed + 1e-6 < direct) flippedB = true;
  }

  if (flippedB) {
    const rev = reverseCurve(cB, t);
    if (!rev.ok) return rev;
    cB = rev.value;
  }

  const compatRes = makeCurvesCompatible([cA, cB], t);
  if (!compatRes.ok) return compatRes;
  const [compatA, compatB] = compatRes.value;
  const nU = compatA!.controls.length;
  const degU = compatA!.degree;
  const knotsU = compatA!.knots;

  let maxGap = 0;
  for (let i = 0; i < nU; i++) {
    maxGap = Math.max(maxGap, dist3(compatA!.controls[i]!, compatB!.controls[i]!));
  }
  if (maxGap <= 1e-9) {
    return fail("Blend boundary edges are already coincident");
  }

  const greville = (knots: readonly number[], p: number, count: number): number[] => {
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      let s = 0;
      for (let j = 1; j <= p; j++) s += knots[i + j]!;
      out.push(p > 0 ? s / p : i / Math.max(1, count - 1));
    }
    return out;
  };
  const gParams = greville(knotsU, degU, nU);

  const grid: H4[][] = [];
  for (let i = 0; i < nU; i++) {
    const pA = compatA!.controls[i]!;
    const pB = compatB!.controls[i]!;
    const wA = compatA!.weights?.[i] ?? 1;
    const wB = compatB!.weights?.[i] ?? 1;
    const chordAB = sub3(pB, pA);
    const chordBA = sub3(pA, pB);
    const tNorm = Math.max(0, Math.min(1, gParams[i]!));
    const jetA = boundaryJetOutward(surfaceA, edgeA, tNorm, chordAB);
    const jetB = boundaryJetOutward(surfaceB, edgeB, flippedB ? 1 - tNorm : tNorm, chordBA);
    const d = Math.max(dist3(pA, pB), t.modelling);

    if (continuity === "G2") {
      const alpha = bulge * d;
      const lamA = alpha / jetA.speed;
      const lamB = alpha / jetB.speed;
      const r1 = add3(pA, scale3(jetA.dir, alpha / 5));
      const r4 = add3(pB, scale3(jetB.dir, alpha / 5));
      let accelA = scale3(jetA.d2, (lamA * lamA) / 20);
      const lenAccA = len3(accelA);
      if (lenAccA > 0.75 * d) accelA = scale3(accelA, (0.75 * d) / lenAccA);
      let accelB = scale3(jetB.d2, (lamB * lamB) / 20);
      const lenAccB = len3(accelB);
      if (lenAccB > 0.75 * d) accelB = scale3(accelB, (0.75 * d) / lenAccB);
      const r2 = add3(add3(pA, scale3(jetA.dir, (2 * alpha) / 5)), accelA);
      const r3 = add3(add3(pB, scale3(jetB.dir, (2 * alpha) / 5)), accelB);
      grid.push([toH(pA, wA), toH(r1, wA), toH(r2, wA), toH(r3, wB), toH(r4, wB), toH(pB, wB)]);
    } else {
      const s1 = (bulge * d) / 3;
      const r1 = add3(pA, scale3(jetA.dir, s1));
      const r2 = add3(pB, scale3(jetB.dir, s1));
      grid.push([toH(pA, wA), toH(r1, wA), toH(r2, wB), toH(pB, wB)]);
    }
  }

  const degV = continuity === "G2" ? 5 : 3;
  const knotsV =
    continuity === "G2"
      ? [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1]
      : [0, 0, 0, 0, 1, 1, 1, 1];

  return hGridToSurface(degU, degV, knotsU, knotsV, grid, t);
}

// ---------------------------------------------------------------------------
// Draft SurfaceEntity <-> GeoK NURBS & Watertight Solid Bridges
// ---------------------------------------------------------------------------

export interface SerializedNurbsSurface {
  readonly kind: "nurbs";
  readonly degreeU: number;
  readonly degreeV: number;
  readonly controls: readonly (readonly Vec3[])[];
  readonly knotsU: readonly number[];
  readonly knotsV: readonly number[];
  readonly weights?: readonly (readonly number[])[];
}

export function serializeNurbsSurface(s: NurbsSurface): SerializedNurbsSurface {
  return {
    kind: "nurbs",
    degreeU: s.degreeU,
    degreeV: s.degreeV,
    controls: s.controls.map((row) => row.map((p) => ({ x: p.x, y: p.y, z: p.z }))),
    knotsU: [...s.knotsU],
    knotsV: [...s.knotsV],
    ...(s.weights ? { weights: s.weights.map((row) => [...row]) } : {}),
  };
}

export function deserializeNurbsSurface(raw: unknown, tol?: Tolerance): NurbsSurface | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<SerializedNurbsSurface>;
  if (
    typeof r.degreeU !== "number" ||
    typeof r.degreeV !== "number" ||
    !Array.isArray(r.controls) ||
    !Array.isArray(r.knotsU) ||
    !Array.isArray(r.knotsV)
  ) {
    return null;
  }
  const built = nurbsSurface(
    r.weights
      ? {
          degreeU: r.degreeU,
          degreeV: r.degreeV,
          controls: r.controls,
          knotsU: r.knotsU,
          knotsV: r.knotsV,
          weights: r.weights,
        }
      : {
          degreeU: r.degreeU,
          degreeV: r.degreeV,
          controls: r.controls,
          knotsU: r.knotsU,
          knotsV: r.knotsV,
        },
    defaultNurbsTol(tol),
  );
  return built.ok ? built.value : null;
}

/** Tessellate a `NurbsSurface` and extract its boundary loop into a Draft `SurfaceFace`. */
export function nurbsToSurfaceFace(
  surf: NurbsSurface,
  faceId: number,
  tol?: Tolerance,
): NurbsResult<SurfaceFace> {
  const t = defaultNurbsTol(tol ?? surf.tolerance);
  const tRes = tessellateSurface(surf, t);
  if (!tRes.ok) return fail(tRes.refusal.key);
  const sm = tRes.value.met ? tRes.value.mesh : tRes.value.coarse;
  const boundaryLimited = !tRes.value.met;

  const verts: number[] = [];
  for (const p of sm.positions) verts.push(p.x, p.y, p.z);
  const tris: number[] = [];
  for (const tri of sm.triangles) tris.push(tri[0], tri[1], tri[2]);

  const d = surfaceDomain(surf);
  const sampleEdge = (fixed: "u" | "v", param: number, reverse = false): Point3[] => {
    const ic = isocurveAt(surf, fixed, param, t);
    if (!ic.ok) return [];
    const ts = tessellate(ic.value, t);
    if (!ts.ok) return [];
    const pts = ts.value.samples.map((s) => ({ x: s.p.x, y: s.p.y, z: s.p.z }));
    return reverse ? pts.reverse() : pts;
  };
  const e0 = sampleEdge("v", d.v[0], false);
  const e1 = sampleEdge("u", d.u[1], false);
  const e2 = sampleEdge("v", d.v[1], true);
  const e3 = sampleEdge("u", d.u[0], true);
  const ring: Point3[] = [];
  for (const edge of [e0, e1, e2, e3]) {
    for (let i = 0; i < edge.length; i++) {
      const p = edge[i]!;
      const prev = ring[ring.length - 1];
      if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z) > t.modelling) {
        ring.push(p);
      }
    }
  }
  if (ring.length > 1) {
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    if (Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z) <= t.modelling) {
      ring.pop();
    }
  }

  return pass({
    faceId,
    surface: serializeNurbsSurface(surf),
    mesh: { verts, tris },
    rings: ring.length >= 3 ? [ring] : [],
    worstDeviation: sm.worstDeviation,
    boundaryLimited,
  });
}

/** Package one or more NURBS surfaces into a Draft `SurfaceEntity`. */
export function makeNurbsSurfaceEntity(
  id: string,
  surfaces: readonly NurbsSurface[],
  name: string,
  layerId: string,
  tol?: Tolerance,
): NurbsResult<SurfaceEntity> {
  const faces: SurfaceFace[] = [];
  for (let i = 0; i < surfaces.length; i++) {
    const fRes = nurbsToSurfaceFace(surfaces[i]!, i + 1, tol);
    if (!fRes.ok) return fRes;
    faces.push(fRes.value);
  }
  return pass({
    id,
    type: "surface",
    layerId,
    ...DEFAULT_APPEARANCE,
    at: { x: 0, y: 0 },
    rotation: 0,
    file: "",
    name,
    faces,
  });
}

/** Chain silhouette edges (unordered `[Vec2, Vec2]` pairs) into closed 2D plan loops. */
function silhouetteToPlanLoops(mesh: SolidMesh, tol: Tolerance): Point[][] {
  const sRes = silhouette(mesh, v3(0, 0, 1), tol);
  if (!sRes.ok || sRes.value.edges.length === 0) return [];
  const edges = sRes.value.edges;
  const unused = new Set<number>(edges.map((_, i) => i));
  const keyOf = (p: Vec2) => `${Math.round(p.x * 1e5)},${Math.round(p.y * 1e5)}`;
  const byStart = new Map<string, number[]>();
  for (let i = 0; i < edges.length; i++) {
    const k = keyOf(edges[i]![0]);
    const list = byStart.get(k);
    if (list) list.push(i);
    else byStart.set(k, [i]);
  }
  const loops: Point[][] = [];
  while (unused.size > 0) {
    const firstIdx = unused.values().next().value as number;
    unused.delete(firstIdx);
    const first = edges[firstIdx]!;
    const startKey = keyOf(first[0]);
    const loop: Point[] = [{ x: first[0].x, y: first[0].y }];
    let curEnd = first[1];
    while (keyOf(curEnd) !== startKey) {
      loop.push({ x: curEnd.x, y: curEnd.y });
      const candidates = byStart.get(keyOf(curEnd)) ?? [];
      const nextIdx = candidates.find((idx) => unused.has(idx));
      if (nextIdx === undefined) break;
      unused.delete(nextIdx);
      curEnd = edges[nextIdx]![1];
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

function meshSignedVolume(mesh: SolidMesh): number {
  let vol = 0;
  for (const [ia, ib, ic] of mesh.triangles) {
    const a = mesh.vertices[ia]!;
    const b = mesh.vertices[ib]!;
    const c = mesh.vertices[ic]!;
    vol +=
      (a.x * (b.y * c.z - b.z * c.y) -
        a.y * (b.x * c.z - b.z * c.x) +
        a.z * (b.x * c.y - b.y * c.x)) /
      6;
  }
  return vol;
}

function orientConsistentShell(
  triangles: readonly (readonly [number, number, number])[],
): [number, number, number][] {
  if (triangles.length === 0) return [];
  const out = triangles.map(([a, b, c]) => [a, b, c] as [number, number, number]);
  const edgeMap = new Map<string, number[]>();
  const key = (u: number, v: number) => (u < v ? `${u}:${v}` : `${v}:${u}`);
  for (let i = 0; i < out.length; i++) {
    const [a, b, c] = out[i]!;
    for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
      const k = key(u, v);
      const list = edgeMap.get(k);
      if (list) list.push(i);
      else edgeMap.set(k, [i]);
    }
  }
  const hasDir = (tri: [number, number, number], u: number, v: number) =>
    (tri[0] === u && tri[1] === v) ||
    (tri[1] === u && tri[2] === v) ||
    (tri[2] === u && tri[0] === v);

  const visited = new Uint8Array(out.length);
  for (let start = 0; start < out.length; start++) {
    if (visited[start]) continue;
    visited[start] = 1;
    const queue = [start];
    for (let q = 0; q < queue.length; q++) {
      const tIdx = queue[q]!;
      const [a, b, c] = out[tIdx]!;
      for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
        const neighbors = edgeMap.get(key(u, v)) ?? [];
        for (const nb of neighbors) {
          if (visited[nb]) continue;
          visited[nb] = 1;
          const triNb = out[nb]!;
          // Two consistently oriented adjacent faces traverse their shared edge in opposite directions
          if (hasDir(triNb, u, v)) {
            out[nb] = [triNb[0], triNb[2], triNb[1]];
          }
          queue.push(nb);
        }
      }
    }
  }
  return out;
}

function finalizeWatertightSolid(
  positions: readonly Vec3[],
  triangles: readonly (readonly [number, number, number])[],
  id: string,
  layerId: string,
  name: string,
  placement: Pick<SurfaceEntity, "at" | "rotation" | "elevation" | "tilt">,
  tol: Tolerance,
): NurbsResult<SolidEntity> {
  // Snap positions to 1e-6 precision before exact welding to close tiny ulp gaps
  const snap = (x: number) => Math.round(x * 1e6) / 1e6;
  const snapped = positions.map((p) => v3(snap(p.x), snap(p.y), snap(p.z)));
  let welded = weldToSolidMesh({ positions: snapped, triangles });

  const defects = shellDefects({ positions: welded.vertices, triangles: welded.triangles });
  const openCount = defects.filter((d) => d.kind === "openEdge").length;
  const nonManifoldCount = defects.filter((d) => d.kind === "nonManifold").length;
  if (openCount > 0 || nonManifoldCount > 0) {
    return fail(
      `Resulting mesh is not watertight (${openCount} open edges, ${nonManifoldCount} non-manifold edges)`,
    );
  }

  const orientedTris = orientConsistentShell(welded.triangles);
  welded = { vertices: welded.vertices, triangles: orientedTris };
  if (meshSignedVolume(welded) < 0) {
    welded = {
      vertices: welded.vertices,
      triangles: welded.triangles.map(([a, b, c]) => [a, c, b] as const),
    };
  }

  const verts: number[] = [];
  for (const p of welded.vertices) verts.push(p.x, p.y, p.z);
  const tris: number[] = [];
  for (const [a, b, c] of welded.triangles) tris.push(a, b, c);
  const meshCache: MeshCache = { verts, tris };
  const plan = silhouetteToPlanLoops(welded, tol);

  const primitive: ImportedParams = {
    kind: "imported",
    mesh: meshCache,
    plan,
    file: "",
    name,
    closed: true,
  };

  return pass({
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    ...(placement.elevation !== undefined ? { elevation: placement.elevation } : {}),
    at: { ...placement.at },
    rotation: placement.rotation,
    ...(placement.tilt ? { tilt: { ...placement.tilt } } : {}),
    primitive,
  });
}

/**
 * Thicken a `SurfaceEntity` by signed `thickness` along its normals into a
 * watertight `SolidEntity`.
 */
export function thickenSurfaceToSolid(
  surfaceEntity: SurfaceEntity,
  thickness: number,
  id: string,
  layerId: string,
  tol?: Tolerance,
): NurbsResult<SolidEntity> {
  const t = defaultNurbsTol(tol);
  if (!(Math.abs(thickness) > t.modelling)) {
    return fail("Thickness must be non-zero");
  }
  if (surfaceEntity.faces.length === 0) {
    return fail("Surface has no faces to thicken");
  }

  const allPos: Vec3[] = [];
  const allTris: [number, number, number][] = [];

  for (const face of surfaceEntity.faces) {
    const nurbs = deserializeNurbsSurface(face.surface, t);
    if (nurbs) {
      // Exact matched-grid NURBS offset slab -> watertight by construction
      const dom = surfaceDomain(nurbs);
      const nu = Math.max(8, Math.min(32, nurbs.controls.length * 4));
      const nv = Math.max(8, Math.min(32, nurbs.controls[0]!.length * 4));

      const baseOffset = allPos.length;
      const topIdx = (i: number, j: number) => baseOffset + i * (nv + 1) + j;
      const botOffset = baseOffset + (nu + 1) * (nv + 1);
      const botIdx = (i: number, j: number) => botOffset + i * (nv + 1) + j;

      const tops: Vec3[] = [];
      const bots: Vec3[] = [];
      for (let i = 0; i <= nu; i++) {
        const u = dom.u[0] + (i / nu) * (dom.u[1] - dom.u[0]);
        for (let j = 0; j <= nv; j++) {
          const v = dom.v[0] + (j / nv) * (dom.v[1] - dom.v[0]);
          const p = surfacePointAt(nurbs, u, v);
          const n = safeSurfaceNormalAt(nurbs, u, v, t);
          tops.push(p);
          bots.push(add3(p, scale3(n, thickness)));
        }
      }
      allPos.push(...tops, ...bots);

      // Top & flipped bottom grids
      for (let i = 0; i < nu; i++) {
        for (let j = 0; j < nv; j++) {
          const a = topIdx(i, j);
          const b = topIdx(i + 1, j);
          const c = topIdx(i + 1, j + 1);
          const d = topIdx(i, j + 1);
          allTris.push([a, b, c], [a, c, d]);

          const ba = botIdx(i, j);
          const bb = botIdx(i + 1, j);
          const bc = botIdx(i + 1, j + 1);
          const bd = botIdx(i, j + 1);
          allTris.push([ba, bc, bb], [ba, bd, bc]);
        }
      }

      // Stitch perimeter side quads in consistent outward cycle around domain boundary
      const addWall = (p0: number, p1: number, q1: number, q0: number) => {
        allTris.push([p0, q0, q1], [p0, q1, p1]);
      };
      for (let i = 0; i < nu; i++) {
        // j = 0: u increases
        addWall(topIdx(i, 0), topIdx(i + 1, 0), botIdx(i + 1, 0), botIdx(i, 0));
        // j = nv: u decreases
        addWall(topIdx(i + 1, nv), topIdx(i, nv), botIdx(i, nv), botIdx(i + 1, nv));
      }
      for (let j = 0; j < nv; j++) {
        // i = nu: v increases
        addWall(topIdx(nu, j), topIdx(nu, j + 1), botIdx(nu, j + 1), botIdx(nu, j));
        // i = 0: v decreases
        addWall(topIdx(0, j + 1), topIdx(0, j), botIdx(0, j), botIdx(0, j + 1));
      }
    } else {
      // Fallback for imported non-NURBS analytic face meshes: smooth vertex-normal offset slab
      const { verts, tris } = face.mesh;
      const vCount = Math.floor(verts.length / 3);
      if (vCount === 0 || tris.length < 3) continue;
      const basePts: Vec3[] = [];
      for (let k = 0; k < vCount; k++) {
        basePts.push(v3(verts[3 * k]!, verts[3 * k + 1]!, verts[3 * k + 2]!));
      }
      const vNorms: Vec3[] = Array.from({ length: vCount }, () => v3(0, 0, 0));
      const edgeCounts = new Map<string, { a: number; b: number; count: number }>();
      for (let k = 0; k + 2 < tris.length; k += 3) {
        const ia = tris[k]!;
        const ib = tris[k + 1]!;
        const ic = tris[k + 2]!;
        const n = cross3(sub3(basePts[ib]!, basePts[ia]!), sub3(basePts[ic]!, basePts[ia]!));
        vNorms[ia] = add3(vNorms[ia]!, n);
        vNorms[ib] = add3(vNorms[ib]!, n);
        vNorms[ic] = add3(vNorms[ic]!, n);
        for (const [u, w] of [[ia, ib], [ib, ic], [ic, ia]] as const) {
          const key = u < w ? `${u}:${w}` : `${w}:${u}`;
          const prev = edgeCounts.get(key);
          if (prev) prev.count++;
          else edgeCounts.set(key, { a: u, b: w, count: 1 });
        }
      }
      const topOff = allPos.length;
      const botOff = topOff + vCount;
      allPos.push(...basePts);
      for (let k = 0; k < vCount; k++) {
        const unitN = norm3(vNorms[k]!) ?? v3(0, 0, 1);
        allPos.push(add3(basePts[k]!, scale3(unitN, thickness)));
      }
      for (let k = 0; k + 2 < tris.length; k += 3) {
        const ia = tris[k]!;
        const ib = tris[k + 1]!;
        const ic = tris[k + 2]!;
        allTris.push([topOff + ia, topOff + ib, topOff + ic]);
        allTris.push([botOff + ia, botOff + ic, botOff + ib]);
      }
      for (const e of edgeCounts.values()) {
        if (e.count === 1) {
          allTris.push(
            [topOff + e.a, botOff + e.a, botOff + e.b],
            [topOff + e.a, botOff + e.b, topOff + e.b],
          );
        }
      }
    }
  }

  return finalizeWatertightSolid(
    allPos,
    allTris,
    id,
    layerId,
    `${surfaceEntity.name || "Surface"} (Thickened)`,
    {
      at: surfaceEntity.at,
      rotation: surfaceEntity.rotation,
      elevation: surfaceEntity.elevation,
      tilt: surfaceEntity.tilt,
    },
    t,
  );
}

/**
 * Stitch multiple `SurfaceEntity` sheets together by welding coincident edges
 * and verifying zero open or non-manifold edges, producing a watertight `SolidEntity`.
 */
export function stitchSurfacesToSolid(
  surfaceEntities: readonly SurfaceEntity[],
  id: string,
  layerId: string,
  tol?: Tolerance,
): NurbsResult<SolidEntity> {
  const t = defaultNurbsTol(tol);
  if (surfaceEntities.length === 0) return fail("Select at least one surface to stitch");

  const positions: Vec3[] = [];
  const triangles: [number, number, number][] = [];

  for (const s of surfaceEntities) {
    const cos = Math.cos(s.rotation);
    const sin = Math.sin(s.rotation);
    const z0 = s.elevation ?? 0;
    const toWorld = (px: number, py: number, pz: number): Vec3 => {
      let wx = s.at.x + px * cos - py * sin;
      let wy = s.at.y + px * sin + py * cos;
      let wz = z0 + pz;
      if (s.tilt) {
        const dx = wx - s.at.x;
        const dy = wy - s.at.y;
        const dz = wz - z0;
        const { x: qx, y: qy, z: qz, w: qw } = s.tilt;
        const ix = qw * dx + qy * dz - qz * dy;
        const iy = qw * dy + qz * dx - qx * dz;
        const iz = qw * dz + qx * dy - qy * dx;
        const iw = -qx * dx - qy * dy - qz * dz;
        wx = s.at.x + ix * qw + iw * -qx + iy * -qz - iz * -qy;
        wy = s.at.y + iy * qw + iw * -qy + iz * -qx - ix * -qz;
        wz = z0 + iz * qw + iw * -qz + ix * -qy - iy * -qx;
      }
      return v3(wx, wy, wz);
    };
    for (const face of s.faces) {
      const base = positions.length;
      const { verts, tris } = face.mesh;
      for (let i = 0; i + 2 < verts.length; i += 3) {
        positions.push(toWorld(verts[i]!, verts[i + 1]!, verts[i + 2]!));
      }
      for (let i = 0; i + 2 < tris.length; i += 3) {
        triangles.push([base + tris[i]!, base + tris[i + 1]!, base + tris[i + 2]!]);
      }
    }
  }

  return finalizeWatertightSolid(
    positions,
    triangles,
    id,
    layerId,
    "Sculpted Solid",
    { at: { x: 0, y: 0 }, rotation: 0 },
    t,
  );
}
