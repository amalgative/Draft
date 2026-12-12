import {
  nurbsSurface,
  surfaceDomain,
  surfaceJetAt,
  surfacePointAt,
  tolerance,
  trimmedMesh,
  trimmedSurface,
  type Area,
  type Loop,
  type NurbsSurface,
  type Tolerance,
  type Vec3,
} from "@amalgative/geometry-kernel";
import type { StepSurface } from "@amalgative/geometry-kernel";
import type { SurfaceFace } from "../engine/scene/surface";
import type { MeshCache } from "../engine/scene/solid";
import { scaleStepSurface } from "@amalgative/geometry-kernel";

/**
 * A `.3dm` Brep as the faces Draft holds — the half of `threeDmImport.ts`
 * that turns a boundary representation into something a drawing can show.
 *
 * ## ⚠⚠ THE ROUTE, AND THE MEASUREMENTS THAT DECIDED IT (2026-09-23)
 *
 * A Brep is the same kind of object a STEP solid is: faces on exact surfaces,
 * each cut to shape by trimming loops. Three routes were measured on the six
 * McNeel sample models and the 3DM library 8.32.2:
 *
 * ```
 * (a) the binding meshes it     ABSENT. `Mesh` has no createFromBrep — its only
 *                                statics are createFromSubDControlNet and the
 *                                three.js pair. openNURBS carries no mesher.
 * (c) the mesh the FILE stores  22 of 22 faces in v6_rhino_logo.3dm carry one;
 *                                0 of 7 in v7_my_brep and v7_my_trimmed_surface.
 * (b) the geometry kernel       the surface is readable (`toNurbsSurface`), the
 *                                3D edges are readable, and the 2D TRIM CURVES
 *                                ARE NOT: `BrepTrim` exposes only edgeIndex,
 *                                isReversed and two vertex indices.
 * ```
 *
 * ⚠ **So neither route is enough alone**: (c) refuses two of the three Brep
 * files, and (b) must RECOVER each trim in parameter space by inverting its 3D
 * edge onto the surface — which is well posed on an open surface and on a seam
 * that is walked by continuity, and not at a POLE, where every `u` is the same
 * point. The logo's surfaces are periodic and pole-bearing, trimmed across
 * both; it carries the file's meshes. So:
 *
 * - **every face carries a stored mesh** → the file's meshes are drawn, and
 *   their distance from the exact surface is MEASURED, not assumed;
 * - **otherwise** → the kernel meshes every face from its exact surface and a
 *   recovered trim, as it does a STEP face;
 * - **neither** → the Brep is refused, by name and reason.
 *
 * ⚠⚠ **Never a mixture within one body.** Measured: the stored meshes of all
 * six logo bodies are CLOSED under an exact weld — 0 edges used once, every one
 * used twice — because the file's mesher shares its edge samples between the
 * two faces of an edge. The kernel's faces are closed the same way, by the
 * shared edge points below. A body meshed half one way and half the other
 * shares neither, is not watertight, and has no plan outline to draw.
 *
 * ⚠ **The exact surface is kept on EVERY face in both routes** — it is the
 * file's own NURBS, as `SurfaceFace.surface` holds a STEP face's, in the
 * kernel's `{ kind: "nurbs" }` form so every consumer of a STEP face reads it.
 * Only the tessellation differs, and the report says which.
 */

/** The slice of a Brep this module reads. */
export interface ThreeDmBrep {
  isSolid: boolean;
  faces(): { count: number; get(i: number): ThreeDmBrepFace };
  edges(): { count: number; get(i: number): ThreeDmEdge };
}

interface ThreeDmEdge {
  domain: number[];
  pointAt(t: number): number[];
}

interface ThreeDmBrepFace {
  orientationIsReversed: boolean;
  underlyingSurface(): {
    toNurbsSurface(): ThreeDmNurbsSurface | null;
    isClosed(direction: number): boolean;
  } | null;
  getMesh(meshType: unknown): ThreeDmMesh | null | undefined;
  loops: {
    count: number;
    get(i: number): {
      /** ⚠ An enum MEMBER, `{ value }`: 1 outer, 2 inner — measured, openNURBS's own numbering. */
      loopType: { value?: number } | null;
      trims: { count: number; get(i: number): { edgeIndex: number; isReversed: boolean } };
    };
  };
}

interface ThreeDmNurbsSurface {
  degree(direction: number): number;
  knotsU(): { count: number; get(i: number): number };
  knotsV(): { count: number; get(i: number): number };
  points(): { countU: number; countV: number; get(u: number, v: number): number[] };
  pointAt(u: number, v: number): number[];
}

interface ThreeDmMesh {
  vertices(): { count: number; get(i: number): number[] };
  /** `[a, b, c, d]`, a triangle repeating `c` as `d` — openNURBS's quad-or-triangle. */
  faces(): { count: number; get(i: number): number[] };
}

/** openNURBS's `ON_BrepLoop::TYPE` — measured as `.value` on the corpus. */
const LOOP_OUTER = 1;
const LOOP_INNER = 2;

/**
 * Why a Brep was not placed. Each is a REASON a drafter can act on, and
 * `mergeThreeDm.ts` gives each its own sentence.
 *
 * - `pole` — a face is trimmed at a pole of its surface (a sphere's, a
 *   revolve's), where a 3D point names no single `(u, v)`.
 * - `trim` — a face's trimming could not be placed on its surface: an edge
 *   further from the face than the file's tolerance, a loop that does not
 *   close, or one wider than the surface's own period.
 * - `surface` — a face's surface could not be read, or read differently from
 *   the file's own evaluation of it.
 * - `mesh` — the kernel refused to mesh a face.
 */
export type BrepRefusal = "pole" | "trim" | "surface" | "mesh";

export interface BrepRead {
  readonly faces: SurfaceFace[];
  /** Every face's triangles, one after another, in the model's own frame. */
  readonly mesh: MeshCache;
  /** The FILE's claim that this Brep encloses a volume — `ON_Brep::IsSolid`. */
  readonly closed: boolean;
  /** Which tessellation is drawn. See the header. */
  readonly route: "fileMesh" | "kernel";
  /**
   * The largest distance MEASURED from the drawn triangles to the exact
   * surfaces. ⚠ For the file's meshes it is sampled at every vertex and every
   * triangle's centroid, so it is a LOWER BOUND on the true figure — good
   * evidence, not a proof.
   */
  readonly worstDeviation: number;
  /** Faces the kernel meshed coarser than asked (`met: false`). */
  readonly facesOverTolerance: number;
  /** A closed body whose file had its faces pointing in. See `readBrep`. */
  readonly turnedOutward: boolean;
}

export interface BrepTolerance {
  /** How far a mesh may sit from its surface, in the FILE's units. */
  readonly tessellation: number;
  /**
   * How far a Brep's edge may sit from the face it bounds and still be read as
   * lying on it — the file's own absolute tolerance, in its units.
   */
  readonly onSurface: number;
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const dist = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const v3 = (p: readonly number[]): Vec3 => ({ x: p[0] ?? 0, y: p[1] ?? 0, z: p[2] ?? 0 });
/** A spatial-hash key. ⚠ Not a template literal: the drafter-facing census reads those as prose. */
const cellKey = (a: number, b: number, c: number): string => [a, b, c].join(",");

/**
 * ⚠⚠ **openNURBS gives the REDUCED knot vector** — `threeDmImport.ts`'s A2,
 * for a surface. The first and last knots are duplicated to expand it. On a
 * PERIODIC surface those two are superfluous — they influence no point inside
 * the domain — so duplicating is as right there as on a clamped one; the
 * evaluation check in `surfaceOf` holds both cases to the file's own answer.
 */
function knotsOf(list: { count: number; get(i: number): number }, degree: number, controls: number): number[] {
  const raw: number[] = [];
  for (let i = 0; i < list.count; i++) raw.push(list.get(i));
  if (raw.length === degree + controls - 1 && raw.length > 0) {
    return [raw[0]!, ...raw, raw[raw.length - 1]!];
  }
  return raw;
}

/**
 * A face's surface as the kernel's NURBS, or null.
 *
 * ## ⛔⛔ CHECKED AGAINST THE FILE'S OWN EVALUATION, ON EVERY FACE
 *
 * Two assumptions sit between openNURBS's arrays and a surface — A2's reduced
 * knots and A3's WEIGHTED control points — and **a wrong guess at either does
 * not fail; it bends the surface.** A3 was wrong once already, for curves, and
 * survived because every fixture had `w = 1`. So the translation is not
 * trusted: the kernel's surface is evaluated at a 5×5 grid and compared with
 * `pointAt` from the binding, **an independent evaluator of the same data**. A
 * disagreement refuses the face rather than drawing the wrong one.
 */
function surfaceOf(n: ThreeDmNurbsSurface, tol: Tolerance): NurbsSurface | null {
  const degreeU = n.degree(0);
  const degreeV = n.degree(1);
  const pts = n.points();
  const controls: Vec3[][] = [];
  const weights: number[][] = [];
  let rational = false;
  let scale = 1;
  for (let i = 0; i < pts.countU; i++) {
    const row: Vec3[] = [];
    const wrow: number[] = [];
    for (let j = 0; j < pts.countV; j++) {
      const cp = pts.get(i, j);
      // ⚠⚠ A3: `[wx, wy, wz, w]`, pre-multiplied — divided here to become the
      // point it names. The check below is what says this is right.
      const w = cp[3] ?? 1;
      const p = w === 1 || w === 0 ? v3(cp) : v3([cp[0]! / w, cp[1]! / w, (cp[2] ?? 0) / w]);
      scale = Math.max(scale, Math.abs(p.x), Math.abs(p.y), Math.abs(p.z));
      row.push(p);
      wrow.push(w);
      if (Math.abs(w - 1) > 1e-12) rational = true;
    }
    controls.push(row);
    weights.push(wrow);
  }
  const built = nurbsSurface(
    {
      degreeU,
      degreeV,
      controls,
      knotsU: knotsOf(n.knotsU(), degreeU, pts.countU),
      knotsV: knotsOf(n.knotsV(), degreeV, pts.countV),
      ...(rational ? { weights } : {}),
    },
    tol,
  );
  if (!built.ok) return null;
  const s = built.value;
  const d = surfaceDomain(s);
  /**
   * ⚠ RELATIVE to the surface's size, because this is a check of arithmetic
   * and not of geometry: two evaluators of one set of numbers agree to a few
   * ulps of the coordinates, whatever units those are in. A wrong knot or an
   * undivided weight misses by a visible fraction of the part.
   */
  const limit = 1e-9 * scale;
  for (let a = 0; a <= 4; a++) {
    for (let b = 0; b <= 4; b++) {
      const u = d.u[0] + ((d.u[1] - d.u[0]) * a) / 4;
      const v = d.v[0] + ((d.v[1] - d.v[0]) * b) / 4;
      if (dist(surfacePointAt(s, u, v), v3(n.pointAt(u, v))) > limit) return null;
    }
  }
  return s;
}

/**
 * The nearest `(u, v)` on a surface to a point, by Newton from a seed.
 *
 * ⚠ Minimises `|S(u,v) − p|²`: the gradient is `(S−p)·Sᵤ, (S−p)·Sᵥ` and the
 * Hessian carries the second partials, which is why `surfaceJetAt` returning
 * them matters here. Clamped to the domain on an open direction; on a CLOSED
 * one it is wrapped for evaluation and the unwrapped value is kept, so a walk
 * along an edge can cross a seam without jumping a period.
 */
interface Inverter {
  readonly s: NurbsSurface;
  readonly d: { readonly u: readonly [number, number]; readonly v: readonly [number, number] };
  readonly closedU: boolean;
  readonly closedV: boolean;
  readonly grid: readonly { readonly u: number; readonly v: number; readonly at: Vec3 }[];
}

const wrap = (x: number, lo: number, hi: number): number => {
  const p = hi - lo;
  let y = (x - lo) % p;
  if (y < 0) y += p;
  return lo + y;
};

function inverter(s: NurbsSurface, closedU: boolean, closedV: boolean): Inverter {
  const d = surfaceDomain(s);
  // Seeds: four per span each way, capped, so a surface with many spans is
  // still seeded near every bump and a bilinear patch is not over-sampled.
  const nu = Math.min(64, Math.max(8, 4 * (s.controls.length - s.degreeU)));
  const nv = Math.min(64, Math.max(8, 4 * (s.controls[0]!.length - s.degreeV)));
  const grid: { u: number; v: number; at: Vec3 }[] = [];
  /**
   * ⚠⚠ **ONE SEED PER POINT IN SPACE, and a pole is why.** Every seed on a
   * pole's row is the same point, so a query near the pole found its four
   * nearest seeds all AT the pole, all four searches stalled on the domain's
   * edge, and a logo triangle measured 0.150 from a surface it is 0.005 from.
   * A seed repeating a position already taken is dropped.
   */
  const seen = new Set<string>();
  let scale = 0;
  for (const row of s.controls) for (const c of row) scale = Math.max(scale, Math.abs(c.x), Math.abs(c.y), Math.abs(c.z));
  const q = 1e-9 * (1 + scale);
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      const u = d.u[0] + ((d.u[1] - d.u[0]) * i) / nu;
      const v = d.v[0] + ((d.v[1] - d.v[0]) * j) / nv;
      const at = surfacePointAt(s, u, v);
      const key = cellKey(Math.round(at.x / q), Math.round(at.y / q), Math.round(at.z / q));
      if (seen.has(key)) continue;
      seen.add(key);
      grid.push({ u, v, at });
    }
  }
  return { s, d, closedU, closedV, grid };
}

/**
 * ⚠⚠ **GAUSS–NEWTON WITH A BACKTRACKING STEP, and the full Newton step it
 * replaced measured 15.6 on a surface its points lie ON.** On the logo's
 * periodic bicubics the true Hessian — which carries `(S−p)·Sᵤᵤ` — is not
 * positive away from the answer, and a pure Newton step walked UPHILL from a
 * seed 0.2 away and settled on a far point. Gauss–Newton drops those terms, so
 * its step always descends; the backtracking keeps it from overshooting; and
 * because the points asked about lie on the surface the residual at the answer
 * is zero, which is exactly where Gauss–Newton converges as fast as Newton.
 */
function newton(inv: Inverter, p: Vec3, u0: number, v0: number): { u: number; v: number; gap: number } {
  const { s, d } = inv;
  const spanU = d.u[1] - d.u[0];
  const spanV = d.v[1] - d.v[0];
  const clampU = (x: number): number => (inv.closedU ? x : Math.max(d.u[0], Math.min(d.u[1], x)));
  const clampV = (x: number): number => (inv.closedV ? x : Math.max(d.v[0], Math.min(d.v[1], x)));
  const evalAt = (u: number, v: number): Vec3 =>
    surfacePointAt(
      s,
      inv.closedU ? wrap(u, d.u[0], d.u[1]) : u,
      inv.closedV ? wrap(v, d.v[0], d.v[1]) : v,
    );
  let u = clampU(u0);
  let v = clampV(v0);
  let gap = dist(evalAt(u, v), p);
  for (let it = 0; it < 60 && gap > 0; it++) {
    const j = surfaceJetAt(
      s,
      inv.closedU ? wrap(u, d.u[0], d.u[1]) : u,
      inv.closedV ? wrap(v, d.v[0], d.v[1]) : v,
    );
    const r = sub(j.point, p);
    const g1 = dot(r, j.du);
    const g2 = dot(r, j.dv);
    const a11 = dot(j.du, j.du);
    const a12 = dot(j.du, j.dv);
    const a22 = dot(j.dv, j.dv);
    const det = a11 * a22 - a12 * a12;
    let su: number;
    let sv: number;
    if (det > 1e-24 * (a11 + a22) * (a11 + a22)) {
      su = -(g1 * a22 - g2 * a12) / det;
      sv = -(a11 * g2 - a12 * g1) / det;
    } else {
      /**
       * ⚠⚠ **A POLE.** One partial vanishes, every `u` there is the same point,
       * and the system has no solution — so the step is taken along the
       * surviving direction alone, and a nudge off the singular row lets the
       * next iteration see both again. Without it a point near a pole stopped
       * AT the pole: measured 0.57 on a logo face whose points are within 0.03.
       */
      if (a11 >= a22) {
        su = a11 > 0 ? -g1 / a11 : 0;
        sv = (d.v[0] + d.v[1]) / 2 > v ? spanV * 1e-4 : -spanV * 1e-4;
      } else {
        sv = a22 > 0 ? -g2 / a22 : 0;
        su = (d.u[0] + d.u[1]) / 2 > u ? spanU * 1e-4 : -spanU * 1e-4;
      }
    }
    let k = 1;
    let moved = false;
    for (let half = 0; half < 30; half++, k /= 2) {
      const nu = clampU(u + k * su);
      const nv = clampV(v + k * sv);
      const ng = dist(evalAt(nu, nv), p);
      if (ng < gap) {
        u = nu;
        v = nv;
        gap = ng;
        moved = true;
        break;
      }
    }
    if (!moved) break;
    if (Math.abs(k * su) <= 1e-15 * (1 + Math.abs(spanU)) && Math.abs(k * sv) <= 1e-15 * (1 + Math.abs(spanV))) {
      break;
    }
  }
  return { u, v, gap };
}

/**
 * From the FOUR nearest seeds on the grid, keeping the closest answer.
 *
 * ⚠ Four because one is not enough where a surface folds back toward itself
 * — a seam, a pole, a tight bend — and the nearest seed can sit in the basin
 * of a point that is merely close. Each search can only OVERSTATE a distance
 * (it ends at a local minimum), so the smallest of four is the best of four.
 */
function invertFresh(inv: Inverter, p: Vec3): { u: number; v: number; gap: number } {
  const SEEDS = 4;
  const best: { d: number; g: (typeof inv.grid)[number] }[] = [];
  for (const g of inv.grid) {
    const dd = (g.at.x - p.x) ** 2 + (g.at.y - p.y) ** 2 + (g.at.z - p.z) ** 2;
    if (best.length < SEEDS || dd < best[best.length - 1]!.d) {
      best.push({ d: dd, g });
      best.sort((a, b) => a.d - b.d);
      if (best.length > SEEDS) best.pop();
    }
  }
  let out = { u: inv.grid[0]!.u, v: inv.grid[0]!.v, gap: Infinity };
  for (const { g } of best) {
    const hit = newton(inv, p, g.u, g.v);
    if (hit.gap < out.gap) out = hit;
    if (out.gap === 0) break;
  }
  return out;
}

/**
 * From the last answer first — a mesh's vertices are listed near each other —
 * and from the grid only when that lands further off than `enough`.
 *
 * ⚠ The shortcut can only OVERSTATE a distance, never hide one, and only by as
 * much as `enough`; the full search runs whenever it matters.
 */
function invertNear(
  inv: Inverter,
  p: Vec3,
  last: { u: number; v: number } | null,
  enough: number,
): { u: number; v: number; gap: number } {
  if (last) {
    const hit = newton(inv, p, last.u, last.v);
    if (hit.gap <= enough) return hit;
  }
  return invertFresh(inv, p);
}

/**
 * The period image of `x` nearest `near`, on a closed direction.
 *
 * ⚠ This is what walks a seam: a point at `u = 0` and one at `u = 2π` are the
 * same point, and the one the loop MEANT is the one adjacent to where it was.
 */
const nearestImage = (x: number, near: number, period: number): number =>
  x + Math.round((near - x) / period) * period;

/** An edge sampled once, and shared by both faces that meet along it. */
interface EdgeSamples {
  readonly at: readonly Vec3[];
}

/**
 * ⚠⚠ **ONE sampling per EDGE, not one per face**, and it is what makes the body
 * watertight. Two faces meeting along an edge take their boundary vertices from
 * this list — verbatim, through `trimmedMesh`'s `shared` — so the two sides of
 * the edge are the SAME points and an exact weld closes them. Sampling per face
 * gives each side its own points and a crack between them.
 *
 * ⚠ Bisected until every chord is within a QUARTER of the tessellation
 * tolerance of the curve's own midpoint, so the kernel, which checks the same
 * chord on each face's surface, has no reason to split it — and a split made on
 * one side only is a crack.
 */
function sampleEdge(e: ThreeDmEdge, tess: number): EdgeSamples | null {
  const d = e.domain;
  if (!d || d.length < 2 || !(d[1]! > d[0]!)) return null;
  const at = (t: number): Vec3 => v3(e.pointAt(t));
  const start = 8;
  let ts: number[] = [];
  for (let i = 0; i <= start; i++) ts.push(d[0]! + ((d[1]! - d[0]!) * i) / start);
  let pts = ts.map(at);
  for (let round = 0; round < 16; round++) {
    const nt: number[] = [ts[0]!];
    const np: Vec3[] = [pts[0]!];
    let split = false;
    for (let i = 0; i + 1 < ts.length; i++) {
      const tm = (ts[i]! + ts[i + 1]!) / 2;
      const pm = at(tm);
      const chord = {
        x: (pts[i]!.x + pts[i + 1]!.x) / 2,
        y: (pts[i]!.y + pts[i + 1]!.y) / 2,
        z: (pts[i]!.z + pts[i + 1]!.z) / 2,
      };
      if (dist(chord, pm) > tess / 4) {
        nt.push(tm);
        np.push(pm);
        split = true;
      }
      nt.push(ts[i + 1]!);
      np.push(pts[i + 1]!);
    }
    ts = nt;
    pts = np;
    if (!split) break;
    if (ts.length > 8192) return null;
  }
  return { at: pts };
}

/** One trimming loop, as the 3D points the edges give it, in the trim's direction. */
interface LoopPoints {
  readonly outer: boolean;
  readonly at: Vec3[];
  /** It walks a POLE — a trim with no edge. See `loopsOf`. */
  readonly singular: boolean;
}

type Refused = { ok: false; refusal: BrepRefusal };

/**
 * A face's loops as chains of shared edge samples.
 *
 * ⚠ A trim runs along its edge or against it (`isReversed`), and a loop is the
 * trims end to end — so each trim's samples are reversed where the flag says
 * and the point shared by consecutive trims is taken once.
 */
function loopsOf(
  face: ThreeDmBrepFace,
  edgeAt: (i: number) => EdgeSamples | null,
  onSurface: number,
): { ok: true; value: LoopPoints[] } | Refused {
  const out: LoopPoints[] = [];
  for (let l = 0; l < face.loops.count; l++) {
    const loop = face.loops.get(l);
    const type = loop.loopType?.value;
    if (type !== LOOP_OUTER && type !== LOOP_INNER) return { ok: false, refusal: "trim" };
    const at: Vec3[] = [];
    let singular = false;
    for (let k = 0; k < loop.trims.count; k++) {
      const trim = loop.trims.get(k);
      /**
       * ⚠⚠ A trim with no edge is a SINGULAR trim: the side of the domain a
       * pole collapses to a point. It adds nothing to the 3D ring — the trims
       * either side of it already meet at the pole — so it is skipped here and
       * FLAGGED: its `u` is every `u`, so the kernel route, which needs the
       * loop in parameters, cannot recover it and declines the face.
       */
      if (trim.edgeIndex < 0) {
        singular = true;
        continue;
      }
      const samples = edgeAt(trim.edgeIndex);
      if (!samples) return { ok: false, refusal: "trim" };
      const run = trim.isReversed ? [...samples.at].reverse() : [...samples.at];
      if (at.length) {
        // The previous trim must end where this one starts.
        if (dist(at[at.length - 1]!, run[0]!) > onSurface) return { ok: false, refusal: "trim" };
        run.shift();
      }
      for (const p of run) at.push(p);
    }
    if (at.length < 3) return { ok: false, refusal: "trim" };
    if (dist(at[0]!, at[at.length - 1]!) > onSurface) return { ok: false, refusal: "trim" };
    at.pop(); // the closing point is the first
    out.push({ outer: type === LOOP_OUTER, at, singular });
  }
  if (out.filter((o) => o.outer).length !== 1) return { ok: false, refusal: "trim" };
  return { ok: true, value: out };
}

/**
 * A loop's points as parameters on the surface, or null when they are not on it.
 *
 * ⚠⚠ **Walked by CONTINUITY.** Each point is found from the last one's `(u, v)`,
 * and on a closed direction the period image nearest the last is taken — so a
 * loop walking along one side of a seam stays on that side instead of flicking
 * across. Then the whole loop is shifted by whole periods into the domain,
 * which a loop wider than one period cannot be; that is refused.
 */
function parametersOf(inv: Inverter, at: readonly Vec3[], onSurface: number): { x: number; y: number }[] | null {
  const { d } = inv;
  const pu = d.u[1] - d.u[0];
  const pv = d.v[1] - d.v[0];
  const uv: { x: number; y: number }[] = [];
  let prev: { u: number; v: number } | null = null;
  for (const p of at) {
    let hit: { u: number; v: number; gap: number } = prev
      ? newton(inv, p, prev.u, prev.v)
      : invertFresh(inv, p);
    if (hit.gap > onSurface) hit = invertFresh(inv, p);
    if (hit.gap > onSurface) return null;
    let u: number = inv.closedU ? wrap(hit.u, d.u[0], d.u[1]) : hit.u;
    let v: number = inv.closedV ? wrap(hit.v, d.v[0], d.v[1]) : hit.v;
    if (prev && inv.closedU) u = nearestImage(u, prev.u, pu);
    if (prev && inv.closedV) v = nearestImage(v, prev.v, pv);
    prev = { u, v };
    uv.push({ x: u, y: v });
  }
  const eps = 1e-9 * (1 + Math.abs(pu) + Math.abs(pv));
  /** The whole periods that bring a loop's `lo` end into the domain, or null. */
  const fit = (vals: readonly number[], lo: number, period: number): number | null => {
    // ⚠ A loop, not `Math.min(...vals)`: a spread passes every sample as an
    // argument, and a long trim is thousands of them.
    let min = Infinity;
    let max = -Infinity;
    for (const x of vals) {
      if (x < min) min = x;
      if (x > max) max = x;
    }
    if (max - min > period + eps) return null;
    return Math.ceil((lo - eps - min) / period) * period;
  };
  if (inv.closedU) {
    const shift = fit(uv.map((q) => q.x), d.u[0], pu);
    if (shift === null) return null;
    for (const q of uv) q.x += shift;
  }
  if (inv.closedV) {
    const shift = fit(uv.map((q) => q.y), d.v[0], pv);
    if (shift === null) return null;
    for (const q of uv) q.y += shift;
  }
  // ⚠ Clamped only by the rounding a period shift leaves — anything further
  // out than `eps` was refused above or by the kernel's own domain check.
  for (const q of uv) {
    q.x = Math.max(d.u[0], Math.min(d.u[1], q.x));
    q.y = Math.max(d.v[0], Math.min(d.v[1], q.y));
  }
  return uv;
}

const loopOf = (uv: readonly { x: number; y: number }[]): Loop => ({
  edges: uv.map((p, i) => ({ kind: "line" as const, from: p, to: uv[(i + 1) % uv.length]! })),
});

/** Flat arrays from the kernel's `{x,y,z}` positions, each triangle as given or reversed. */
function flatten(
  positions: readonly Vec3[],
  triangles: readonly (readonly [number, number, number])[],
  reverse: boolean,
): { verts: number[]; tris: number[] } {
  const verts: number[] = [];
  for (const p of positions) verts.push(p.x, p.y, p.z);
  const tris: number[] = [];
  for (const t of triangles) {
    if (reverse) tris.push(t[0], t[2], t[1]);
    else tris.push(t[0], t[1], t[2]);
  }
  return { verts, tris };
}

/**
 * Whether the kernel's triangles face along `Sᵤ × Sᵥ`.
 *
 * ⚠ ASKED of the mesh rather than assumed from the kernel: the largest triangle's
 * normal is compared with the surface normal at its centroid's parameters. A
 * convention assumed here would be wrong on every face at once, and the body's
 * volume would come out negative — measurable, but only by someone looking.
 */
function alongSurfaceNormal(inv: Inverter, verts: readonly number[], tris: readonly number[]): boolean {
  let best = -1;
  let bestArea = -1;
  for (let i = 0; i + 2 < tris.length; i += 3) {
    const a = v3(verts.slice(tris[i]! * 3, tris[i]! * 3 + 3));
    const b = v3(verts.slice(tris[i + 1]! * 3, tris[i + 1]! * 3 + 3));
    const c = v3(verts.slice(tris[i + 2]! * 3, tris[i + 2]! * 3 + 3));
    const n = cross(sub(b, a), sub(c, a));
    const area = Math.hypot(n.x, n.y, n.z);
    if (area > bestArea) {
      bestArea = area;
      best = i;
    }
  }
  if (best < 0) return true;
  const a = v3(verts.slice(tris[best]! * 3, tris[best]! * 3 + 3));
  const b = v3(verts.slice(tris[best + 1]! * 3, tris[best + 1]! * 3 + 3));
  const c = v3(verts.slice(tris[best + 2]! * 3, tris[best + 2]! * 3 + 3));
  const n = cross(sub(b, a), sub(c, a));
  const centroid = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3, z: (a.z + b.z + c.z) / 3 };
  const hit = invertFresh(inv, centroid);
  const j = surfaceJetAt(
    inv.s,
    inv.closedU ? wrap(hit.u, inv.d.u[0], inv.d.u[1]) : hit.u,
    inv.closedV ? wrap(hit.v, inv.d.v[0], inv.d.v[1]) : hit.v,
  );
  return dot(n, cross(j.du, j.dv)) >= 0;
}

/**
 * The largest distance from a mesh to its surface, measured at every vertex
 * and every triangle's centroid.
 *
 * ⚠⚠ **A LOWER BOUND, and named as one.** A triangle's worst point is usually
 * near its centroid on a convex patch and need not be; sampling two points of
 * each triangle finds the error that exists, never more than exists.
 */
function measuredDeviation(
  inv: Inverter,
  verts: readonly number[],
  tris: readonly number[],
  enough: number,
): number {
  let worst = 0;
  let last: { u: number; v: number } | null = null;
  const at = (i: number): Vec3 => ({ x: verts[i * 3]!, y: verts[i * 3 + 1]!, z: verts[i * 3 + 2]! });
  const measure = (p: Vec3): void => {
    const hit = invertNear(inv, p, last, enough);
    last = hit;
    worst = Math.max(worst, hit.gap);
  };
  for (let i = 0; i < verts.length / 3; i++) measure(at(i));
  for (let i = 0; i + 2 < tris.length; i += 3) {
    const a = at(tris[i]!);
    const b = at(tris[i + 1]!);
    const c = at(tris[i + 2]!);
    measure({ x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3, z: (a.z + b.z + c.z) / 3 });
  }
  return worst;
}

/** The mesh a face carries in the file, as flat arrays, or null. */
function storedMesh(face: ThreeDmBrepFace, meshType: unknown): { verts: number[]; tris: number[] } | null {
  const m = face.getMesh(meshType);
  if (!m) return null;
  const vs = m.vertices();
  const fs = m.faces();
  if (!vs.count || !fs.count) return null;
  const verts: number[] = [];
  for (let i = 0; i < vs.count; i++) {
    const p = vs.get(i);
    verts.push(p[0] ?? 0, p[1] ?? 0, p[2] ?? 0);
  }
  const tris: number[] = [];
  for (let i = 0; i < fs.count; i++) {
    const q = fs.get(i);
    tris.push(q[0]!, q[1]!, q[2]!);
    // ⚠ openNURBS writes a triangle as a quad whose last two corners are one.
    if (q[3] !== undefined && q[3] !== q[2]) tris.push(q[0]!, q[2]!, q[3]!);
  }
  return { verts, tris };
}

/**
 * Read one Brep.
 *
 * ⚠ **All or nothing**, on `readStepFaces`'s rule: a body missing a face is a
 * shell with a hole in it — not a lesser solid but one with no inside — and
 * nothing downstream would say so.
 */
export function readBrep(
  brep: ThreeDmBrep,
  meshType: unknown,
  tol: BrepTolerance,
): { ok: true; value: BrepRead } | Refused {
  const kt = tolerance(Math.min(1e-7, tol.onSurface / 10), tol.tessellation);
  if (!kt.ok) return { ok: false, refusal: "surface" };
  const faceCount = brep.faces().count;
  if (!faceCount) return { ok: false, refusal: "surface" };

  const edgeCache = new Map<number, EdgeSamples | null>();
  const edgeAt = (i: number): EdgeSamples | null => {
    if (!edgeCache.has(i)) {
      const edges = brep.edges();
      edgeCache.set(i, i >= 0 && i < edges.count ? sampleEdge(edges.get(i), tol.tessellation) : null);
    }
    return edgeCache.get(i) ?? null;
  };

  // Read every face's surface first: both routes keep it.
  const faces = brep.faces();
  const read: { face: ThreeDmBrepFace; inv: Inverter; loops: LoopPoints[] | null }[] = [];
  for (let i = 0; i < faceCount; i++) {
    const face = faces.get(i);
    const under = face.underlyingSurface();
    const n = under?.toNurbsSurface();
    const s = n ? surfaceOf(n, kt.value) : null;
    if (!under || !s) return { ok: false, refusal: "surface" };
    read.push({ face, inv: inverter(s, under.isClosed(0), under.isClosed(1)), loops: null });
  }

  /**
   * The rings every face carries, whichever route draws it.
   *
   * ⚠⚠ **A face whose loops do not join is REFUSED on either route**, and the
   * stored-mesh route could draw it — but `SurfaceFace.rings` is the one thing
   * about a face that is not recoverable from its triangles, and a face placed
   * without it would be missing its edges with nothing said. Measured: every
   * loop of every Brep in the corpus joins, poles included.
   */
  for (const r of read) {
    const loops = loopsOf(r.face, edgeAt, tol.onSurface);
    if (!loops.ok) return loops;
    r.loops = loops.value;
  }

  const stored = read.map((r) => storedMesh(r.face, meshType));
  const allStored = stored.every((m) => m !== null);

  const out: SurfaceFace[] = [];
  const body: { verts: number[]; tris: number[] } = { verts: [], tris: [] };
  let worstDeviation = 0;
  let facesOverTolerance = 0;
  const append = (m: { verts: number[]; tris: number[] }): void => {
    const base = body.verts.length / 3;
    for (const x of m.verts) body.verts.push(x); // ⚠ not a spread: a face is tens of thousands of numbers
    for (const t of m.tris) body.tris.push(t + base);
  };

  for (let i = 0; i < read.length; i++) {
    const r = read[i]!;
    const rings = (r.loops ?? []).map((l) => l.at.map((p) => ({ x: p.x, y: p.y, z: p.z })));
    let mesh: { verts: number[]; tris: number[] };
    let deviation: number;
    let boundaryLimited = false;
    if (allStored) {
      // ⚠ The file's own mesh already faces the way the FACE does — measured:
      // all six logo bodies have positive volume without any flip.
      mesh = stored[i]!;
      deviation = measuredDeviation(r.inv, mesh.verts, mesh.tris, tol.tessellation / 10);
    } else {
      if (!r.loops) return { ok: false, refusal: "trim" };
      if (r.loops.some((l) => l.singular)) return { ok: false, refusal: "pole" };
      const loops: { outer: boolean; uv: { x: number; y: number }[]; at: Vec3[] }[] = [];
      for (const l of r.loops) {
        const uv = parametersOf(r.inv, l.at, tol.onSurface);
        if (!uv) return { ok: false, refusal: "trim" };
        loops.push({ outer: l.outer, uv, at: l.at });
      }
      const outer = loops.find((l) => l.outer)!;
      const area: Area = {
        outer: loopOf(outer.uv),
        holes: loops.filter((l) => !l.outer).map((l) => loopOf(l.uv)),
      };
      const trimmed = trimmedSurface(r.inv.s, area, kt.value);
      if (!trimmed.ok) return { ok: false, refusal: "trim" };
      /**
       * ⚠⚠ The outer loop's boundary vertices ARE the shared edge samples, handed
       * to the kernel verbatim — one pair per segment — so the kernel neither
       * re-samples nor re-evaluates them. See `sampleEdge`.
       *
       * ⚠ **Redundant with `snapToEdges` on the outer loop, and measured so:**
       * removing this alone fails no test, because the snap then puts the same
       * vertices on the same samples; removing both fails the cylinder and the
       * bored extrusion as open. It is kept because it is the one of the two that
       * holds by CONSTRUCTION rather than by a distance threshold.
       */
      const shared = new Map<number, { frac: number[]; at: Vec3[] }>();
      outer.at.forEach((p, k) => shared.set(k, { frac: [0, 1], at: [p, outer.at[(k + 1) % outer.at.length]!] }));
      const meshed = trimmedMesh(trimmed.value, kt.value, shared);
      if (!meshed.ok) return { ok: false, refusal: "mesh" };
      const m = meshed.value.met ? meshed.value.mesh : meshed.value.coarse;
      if (!meshed.value.met) {
        facesOverTolerance++;
        boundaryLimited = meshed.value.stoppedBecause === "noSplittableEdge";
      }
      const plain = flatten(m.positions, m.triangles, false);
      const along = alongSurfaceNormal(r.inv, plain.verts, plain.tris);
      // ⚠ Outward is `Sᵤ × Sᵥ` unless the face says it is reversed.
      mesh = flatten(m.positions, m.triangles, along === r.face.orientationIsReversed);
      deviation = meshed.value.worstDeviation;
    }
    worstDeviation = Math.max(worstDeviation, deviation);
    append(mesh);
    out.push({
      faceId: i,
      /**
       * ⚠ `periods` since kernel `e364a1f` (pin `6f75b29`): the kernel's own
       * `nurbs` variant carries one, and a descriptor built here without it is
       * not the form "every consumer of a STEP face reads". SurfaceFace.surface
       * is `unknown`, so tsc cannot see the omission. The kernel decides
       * closure from the geometry (`nurbsPeriods`, not exported); this reader
       * already decided it from the file's `isClosed` for its own inverter, and
       * the period is the kernel's rule — exactly `hi − lo` of the domain.
       */
      surface: {
        kind: "nurbs",
        id: i,
        surface: r.inv.s,
        periods: {
          u: r.inv.closedU ? r.inv.d.u[1] - r.inv.d.u[0] : null,
          v: r.inv.closedV ? r.inv.d.v[1] - r.inv.d.v[0] : null,
        },
      },
      mesh,
      rings,
      worstDeviation: deviation,
      boundaryLimited,
    });
  }

  if (!allStored) snapToEdges(body, out, edgeCache, tol.onSurface);

  /**
   * ⚠⚠ **A CLOSED body is turned to face OUTWARD, whichever way its file had
   * it.** Measured: `v7_my_brep.3dm`'s twisted box — written by openNURBS's own
   * example code — has every face pointing IN, and read as-is it has a volume
   * of −749.008. A closed shell has one inside, so outward is not a choice
   * this reader makes but the only reading of "closed" there is: a body's
   * triangles are counter-clockwise seen from OUTSIDE — the kernel's `Mesh`
   * says so — and this one's were not. ⚠ MASSPROP would not have shown it: it
   * reports the volume ABSOLUTE. The logo's six bodies measure positive and are
   * left alone.
   *
   * ⚠ An OPEN Brep is never flipped: a sheet has no inside to point away from,
   * and its face orientation is the file's to state.
   */
  let flipped = false;
  if (brep.isSolid && signedVolume(body) < 0) {
    flipped = true;
    reverseAll(body.tris);
    for (const f of out) reverseAll(f.mesh.tris);
  }

  return {
    ok: true,
    value: {
      faces: out,
      mesh: body,
      closed: brep.isSolid,
      route: allStored ? "fileMesh" : "kernel",
      worstDeviation,
      facesOverTolerance,
      turnedOutward: flipped,
    },
  };
}

/**
 * A read body in another length unit — `threeDmImport.ts`'s A7.
 *
 * ## ⚠⚠ EVERYTHING THAT IS A LENGTH, AND NOTHING THAT IS NOT
 *
 * The body's mesh, every face's mesh, rings and exact surface, and both
 * measured deviations move by `k`. The surface goes through `scaleStepSurface`
 * — every face here is the kernel's `{ kind: "nurbs" }`, the form a STEP face
 * uses — which scales the control points and the surface's TOLERANCE and leaves
 * knots and weights alone; see the kernel's `step/scale.ts` for why that split is per field.
 *
 * ⛔ **The mesh and the surface move together or not at all**: a face whose
 * triangles are in inches and whose surface is in millimetres draws correctly
 * and answers every question about the exact geometry 25.4× wrong. That is the
 * defect `stepSurfaces.ts` records `84fe0afc` removing, and the test beside this
 * holds every face's mesh to its own surface after the conversion.
 *
 * ⚠ The triangle INDICES, the face and body counts, `closed`, `route` and
 * `turnedOutward` are not lengths. `k === 1` returns the read untouched.
 */
export function scaleBrepRead(read: BrepRead, k: number): BrepRead {
  if (k === 1) return read;
  const v = (p: { x: number; y: number; z: number }) => ({ x: p.x * k, y: p.y * k, z: p.z * k });
  return {
    ...read,
    faces: read.faces.map((face) => ({
      ...face,
      surface: scaleStepSurface(face.surface as StepSurface, k),
      mesh: { verts: face.mesh.verts.map((x) => x * k), tris: face.mesh.tris },
      rings: face.rings.map((ring) => ring.map(v)),
      worstDeviation: face.worstDeviation * k,
    })),
    mesh: { ...read.mesh, verts: read.mesh.verts.map((x) => x * k) },
    worstDeviation: read.worstDeviation * k,
  };
}

/** The volume a closed triangle mesh encloses — negative when it faces inward. */
export function signedVolume(m: { readonly verts: readonly number[]; readonly tris: readonly number[] }): number {
  let v = 0;
  const { verts: p, tris: t } = m;
  for (let i = 0; i + 2 < t.length; i += 3) {
    const a = t[i]! * 3;
    const b = t[i + 1]! * 3;
    const c = t[i + 2]! * 3;
    v +=
      p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) -
      p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) +
      p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!);
  }
  return v / 6;
}

function reverseAll(tris: number[]): void {
  for (let i = 0; i + 2 < tris.length; i += 3) {
    const b = tris[i + 1]!;
    tris[i + 1] = tris[i + 2]!;
    tris[i + 2] = b;
  }
}

/**
 * ⚠⚠ **Inner loops cannot be handed to the kernel verbatim** — `trimmedMesh`'s
 * `shared` keys the OUTER loop only — so a hole's vertices come back as the
 * surface evaluated at the recovered parameters: the edge's own point to within
 * the inversion's residual, which is a few ulps and not zero. That is a crack
 * an exact weld cannot close. So every vertex within a hair of an edge sample
 * is set TO that sample, in the face's mesh and in the body's alike.
 *
 * ⚠ The hair is a thousandth of the file's tolerance: far above the residual it
 * closes, far below any two distinct samples of one edge.
 */
function snapToEdges(
  body: { verts: number[] },
  faces: SurfaceFace[],
  edges: ReadonlyMap<number, EdgeSamples | null>,
  onSurface: number,
): void {
  const hair = onSurface / 1000;
  const cell = hair * 4;
  const grid = new Map<string, Vec3[]>();
  const key = (x: number, y: number, z: number): string =>
    cellKey(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell));
  for (const e of edges.values()) {
    for (const p of e?.at ?? []) {
      const k = key(p.x, p.y, p.z);
      const list = grid.get(k);
      if (list) list.push(p);
      else grid.set(k, [p]);
    }
  }
  const snap = (verts: number[]): void => {
    for (let i = 0; i < verts.length; i += 3) {
      const x = verts[i]!;
      const y = verts[i + 1]!;
      const z = verts[i + 2]!;
      const cx = Math.floor(x / cell);
      const cy = Math.floor(y / cell);
      const cz = Math.floor(z / cell);
      let hit: Vec3 | null = null;
      for (let a = -1; a <= 1 && !hit; a++)
        for (let b = -1; b <= 1 && !hit; b++)
          for (let c = -1; c <= 1 && !hit; c++)
            for (const p of grid.get(cellKey(cx + a, cy + b, cz + c)) ?? [])
              if (Math.hypot(p.x - x, p.y - y, p.z - z) <= hair) {
                hit = p;
                break;
              }
      if (hit) {
        verts[i] = hit.x;
        verts[i + 1] = hit.y;
        verts[i + 2] = hit.z;
      }
    }
  };
  snap(body.verts);
  for (const f of faces) snap(f.mesh.verts);
}
