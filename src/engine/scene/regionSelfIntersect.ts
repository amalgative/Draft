import { arcBounds, bulgeToArc, type Arc } from "../geometry/arc";
import { arcArc, lineArc, lineLine } from "../geometry/intersect";
import { dist, EPS, pt, type Point } from "../geometry/vec";

/**
 * Does a region's boundary cross itself? (spec.md §5.14)
 *
 * ⚠⚠ **Draft had no such check anywhere, and real drawings contain the shape.**
 * Of 34 real closed loops extracted from three production drawings, two are
 * self-intersecting — both hatch boundaries in `basement_v1.dxf`, at 2 and 5
 * distinct points — and `REGION` accepted one of them. What it produced was not
 * wrong so much as undefined: a figure-eight has no
 * consistent inside, so its area depends on which winding rule happens to run,
 * and the answer would then have propagated silently through `AREA`, `MASSPROP`
 * and every boolean taken against it.
 *
 * The refusal belongs HERE, at creation, rather than in the boolean: it is a
 * property of the one loop, it is asked once instead of once per operation, and
 * a drafter who is told "this boundary crosses itself" at the moment they pick
 * the object can see which object was meant. A boolean that failed later could
 * only say that something about one of its operands did not work.
 *
 * ⚠ **What this does NOT decide.** A loop that merely touches itself at a point
 * without crossing — two edges meeting tangentially, or a vertex landing on a
 * far edge — is reported by `selfIntersections` the same as a crossing. That is
 * deliberate: both make the interior ambiguous, and distinguishing them requires
 * a local winding argument that would be more delicate than the thing it saves.
 * Nesting and containment are NOT looked at either; a loop inside another loop
 * is two regions and an island question, which §5.14 answers elsewhere.
 */

/** A polyline vertex as `REGION` builds it — `bulge` makes the outgoing edge an arc. */
export interface LoopVertex {
  readonly x: number;
  readonly y: number;
  readonly bulge?: number;
}

/** Where a boundary met itself, and which two edges did it. */
export interface Crossing {
  readonly point: Point;
  /** Edge indices, `a < b`. Edge `i` leaves vertex `i`. */
  readonly edges: readonly [number, number];
}

/** One edge of the closed loop: the segment leaving vertex `i`, straight or arced. */
type Edge =
  | { readonly kind: "seg"; readonly a: Point; readonly b: Point }
  | { readonly kind: "arc"; readonly a: Point; readonly b: Point; readonly arc: Arc };

const edgesOf = (loop: readonly LoopVertex[]): Edge[] => {
  const n = loop.length;
  const out: Edge[] = [];
  for (let i = 0; i < n; i++) {
    const v = loop[i]!;
    const w = loop[(i + 1) % n]!;
    const a = pt(v.x, v.y);
    const b = pt(w.x, w.y);
    // ⚠ `bulgeToArc` returns null for an effectively straight bulge, and its own
    // comment says callers must treat that as a LINE rather than as a degenerate
    // arc. Taking it as an arc would put a radius of ~1e17 into `circleCircle`.
    const arc = v.bulge ? bulgeToArc(a, b, v.bulge) : null;
    out.push(arc ? { kind: "arc", a, b, arc } : { kind: "seg", a, b });
  }
  return out;
};

/**
 * The exact extent of an edge — the ARC's, not its chord's.
 *
 * ⚠⚠ **A chord's box is not an arc's box, and using one here would make the
 * broad phase below silently WRONG rather than slow.** A semicircle bulges a
 * full radius past the line joining its ends, so a pair whose chords do not
 * overlap can still cross. `arcBounds` accounts for the quadrant crossings and
 * is the same function the R-tree uses for picking.
 */
const boundsOf = (e: Edge) =>
  e.kind === "arc"
    ? arcBounds(e.arc)
    : {
        minX: Math.min(e.a.x, e.b.x),
        maxX: Math.max(e.a.x, e.b.x),
        minY: Math.min(e.a.y, e.b.y),
        maxY: Math.max(e.a.y, e.b.y),
      };

const hitsBetween = (p: Edge, q: Edge): Point[] => {
  if (p.kind === "seg" && q.kind === "seg") {
    const h = lineLine(p.a, p.b, q.a, q.b);
    return h ? [h.point] : [];
  }
  if (p.kind === "seg") return lineArc(p.a, p.b, (q as Extract<Edge, { kind: "arc" }>).arc).map((h) => h.point);
  if (q.kind === "seg") return lineArc(q.a, q.b, p.arc).map((h) => h.point);
  return arcArc(p.arc, q.arc).map((h) => h.point);
};

/**
 * A length below which two points are the same point.
 *
 * ⚠⚠ **This was scale-relative, on a rationale that measurement refuted.** The
 * claim was that endpoint hits lose precision far from the origin. Straight
 * edges do not: `lineLine` reconstructs a shared endpoint EXACTLY — measured
 * error 0 at 1e5, 1e6 and 1e7, and 2.7e-15 at the origin. The arc path does
 * drift, since it goes through `circleCircle` and `angleOnArc` rather than one
 * division — 1.1e-13 at 1e3, 1.5e-11 at 1e5, 2.6e-10 at 1e6 — but every one of
 * those is inside a fixed `EPS`, and past roughly 6e6 the arc hits stop being
 * returned at all rather than arriving displaced.
 *
 * So the scaling bought nothing that could be demonstrated: mutating it to a
 * flat `EPS` passed the entire suite. **And it cost something that could.** At
 * 1e7 the scaled tolerance is 1e-2, and two genuinely distinct crossings 0.002
 * apart collapsed into one — a boundary reported as crossing itself in five
 * places instead of six, with the tolerance quietly deciding which. A guard that
 * merges real findings to be safe about imaginary ones is the wrong trade, so it
 * is flat.
 *
 * ⚠ **The real limit is not the tolerance and is not fixed by changing it.**
 * Beyond roughly 6e6, arc-to-arc crossings go undetected because the two circles
 * no longer meet within `circleCircle`'s own tolerance.
 * Arcs are good to about 1e6 — four orders of
 * magnitude above the largest coordinate in the real corpus, which is 571.
 *
 * ⚠⚠ **"Exact for straight edges at any scale" stood here and was FALSE.** It
 * generalised from single measurements — error 0 at 1e5, 1e6 and 1e7 — and those
 * were three configurations, not three scales. Sweeping 40 rotations across 5-,
 * 7- and 9-sided clean polygons, 5 of 120 are reported as crossing themselves at
 * 1e7 and 110 of 120 at 1e7.5, every false crossing sitting on a CORNER. A
 * ten-kilometre site plan drawn in millimetres is 1e7, so `REGION` refused a
 * legitimate boundary and named a cause that was not there.
 *
 * ⚠ Refuted the same way the scale-relative rationale above it was: by sweeping
 * the parameter instead of sampling it. One measurement of a shape whose
 * arithmetic happens to be favourable reads exactly like a proof.
 */
const SAME_POINT = EPS;

/** One ulp of a double at magnitude 1, i.e. 2^-52. */
const ULP = 2.220446049250313e-16;

/**
 * How far apart two points may be and still be the same point, given what the
 * coordinates can express.
 *
 * ⚠⚠ **A REPRESENTABILITY FLOOR, and NOT the scale-relative modelling tolerance
 * this file removed.** That one was `EPS` times the scale — 1e-2 at 1e7 — and it
 * merged two genuine crossings 0.002 apart, deciding a boundary had five
 * self-intersections instead of six. This is four ULPS: 8.9e-9 at 1e7, five
 * orders below the harm that killed the old one. The distinction is the whole
 * point. A modelling tolerance says how close is close enough to count; this
 * says how close two doubles CAN be, and the second is a property of the number
 * rather than a judgement about the drawing.
 *
 * ⚠ FOUR is measured, not chosen. `lineLine` reconstructs a shared corner to
 * within ONE ulp at every scale — worst of 0.71 to 0.99 ulps over 180
 * configurations each at 1e3 through 1e12, flat across nine orders. That says
 * the arithmetic is already as good as doubles allow and the residue is
 * representation alone. Four is that worst case with margin.
 *
 * ⚠ A floor, so below about 1.1e6 `EPS` is the larger of the two and nothing
 * changes. The real corpus reaches 571 and is untouched.
 */
const CORNER_ULPS = 4;
const samePoint = (reach: number): number => Math.max(SAME_POINT, CORNER_ULPS * ULP * reach);

/**
 * The largest coordinate the loop reaches, which is what its arithmetic runs at.
 *
 * ⚠⚠ **NOT the magnitude of the two points being compared, and that mistake was
 * live for one commit.** A corner sitting AT the origin of a drawing 1e7 across
 * has coordinates near zero, so a floor derived from the points themselves
 * collapsed back to a flat `EPS` exactly there — and the corner, reconstructed
 * 2.1e-9 away by the arc path, was reported as a crossing. Every fixture that
 * verified the floor had its vertices out at radius `s`; none had one on the
 * origin, so all of them agreed with the wrong version.
 *
 * The error in placing a point comes from the size of the numbers the
 * computation ran on, not from the size of its answer.
 */
const reachOf = (loop: readonly LoopVertex[]): number => {
  let m = 0;
  for (const v of loop) {
    const a = Math.abs(v.x);
    const b = Math.abs(v.y);
    if (a > m) m = a;
    if (b > m) m = b;
  }
  return m;
};

/**
 * How far from the vertex two CONSECUTIVE edges share a hit between them is still
 * that vertex.
 *
 * ⚠⚠ **Farther where the two are TANGENT there — measured, because a filleted
 * outline was reported as crossing itself.** A line meeting an arc along its
 * tangent (a fillet, a slot's end, a kerf's round corner) is a circle and a line
 * at distance r from its centre, and `lineArc` finds that meeting from a square
 * root of a difference that should be zero: an error ε in the distance moves the
 * hit √(2rε) along the line. Measured 2026-09-23 on a 10 × 10 square with 0.1
 * fillets: the hit landed 6.0e-9 from the corner, past `EPS`, and PROFILEOUT
 * refused a drawn part as "crosses itself" — while the same shape with 1.0
 * fillets happened to round exactly and passed.
 *
 * ⚠ Safe to widen, and ONLY here: a line tangent to a circle meets it at ONE
 * point, and two circles tangent to each other meet at one point too, so two
 * consecutive edges tangent at their shared vertex have no OTHER meeting near it
 * to hide. Edges meeting at an angle keep the representability floor exactly as
 * before.
 */
function jointReach(prev: Edge, next: Edge, at: Point, near: number): number {
  const dir = (e: Edge): Point | null => {
    if (e.kind === "seg") {
      const l = dist(e.a, e.b);
      return l > 0 ? pt((e.b.x - e.a.x) / l, (e.b.y - e.a.y) / l) : null;
    }
    const l = dist(at, e.arc.center);
    return l > 0 ? pt(-(at.y - e.arc.center.y) / l, (at.x - e.arc.center.x) / l) : null;
  };
  const u = dir(prev);
  const w = dir(next);
  if (!u || !w || Math.abs(u.x * w.y - u.y * w.x) > TANGENT_SIN) return near;
  const r = Math.max(prev.kind === "arc" ? prev.arc.radius : 0, next.kind === "arc" ? next.arc.radius : 0);
  // Four times the √(2rε) displacement, ε taken as the floor itself.
  return Math.max(near, 4 * Math.sqrt(2 * r * near));
}

/**
 * Two directions this close to parallel are tangent — the sine of the angle.
 * Fillets and kerf corners are built tangent and arrive within rounding of it.
 */
const TANGENT_SIN = 1e-9;

/**
 * Every place the closed loop meets itself, excluding the corners where
 * consecutive edges are SUPPOSED to meet.
 *
 * ⚠ Adjacent edges are filtered by DISTANCE from the vertex they share, not
 * skipped as a pair. A long arc can leave a vertex, curl round and cross its own
 * neighbour somewhere else entirely, and skipping the pair would miss it — which
 * is the whole difference between a boundary check and a corner check.
 */
export function selfIntersections(loop: readonly LoopVertex[]): Crossing[] {
  const n = loop.length;
  if (n < 3) return [];
  const edges = edgesOf(loop);
  const near = samePoint(reachOf(loop));
  const tol = near;
  const out: Crossing[] = [];

  /**
   * ⚠⚠ **A SWEEP, because the honest version of this check is O(n^2) and AREA
   * is an interactive command.** `closedLoop` tessellates a circle to 1571
   * points at its measurement tolerance, and a hatch boundary goes well past
   * that. Measured on the plain double loop: 275 ms at 1571 points and **1.1
   * seconds at 3000** — a pause a drafter would feel on a command whose whole
   * job is to answer instantly.
   *
   * Edges are visited in order of their left edge, against an active set holding
   * only those whose extent has not yet ended. **It skips nothing that could
   * intersect** — two boxes that do not overlap cannot contain a crossing — so
   * this is the same answer, not an approximation of it. The same 17 tests pass
   * either way, which is the point: the sweep was added under them.
   */
  const box = edges.map(boundsOf);
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => box[a]!.minX - box[b]!.minX);
  const active: number[] = [];

  for (const i of order) {
    const bi = box[i]!;
    // Retire everything that ends before this edge begins.
    for (let k = active.length - 1; k >= 0; k--) {
      if (box[active[k]!]!.maxX < bi.minX - tol) active.splice(k, 1);
    }
    for (const j of active) {
      const bj = box[j]!;
      if (bj.minY > bi.maxY + tol || bi.minY > bj.maxY + tol) continue;
      const [lo, hi] = i < j ? [i, j] : [j, i];

      // Points these two edges legitimately share. Consecutive edges share one
      // vertex; with n === 3 the first and last share TWO, so this is a list —
      // each with how far from it a hit is still that vertex (`jointReach`).
      const shared: { at: Point; reach: number }[] = [];
      if (hi === lo + 1) shared.push({ at: edges[hi]!.a, reach: jointReach(edges[lo]!, edges[hi]!, edges[hi]!.a, near) });
      if (lo === 0 && hi === n - 1) {
        shared.push({ at: edges[lo]!.a, reach: jointReach(edges[hi]!, edges[lo]!, edges[lo]!.a, near) });
      }

      for (const p of hitsBetween(edges[lo]!, edges[hi]!)) {
        if (shared.some((sp) => dist(p, sp.at) <= sp.reach)) continue;
        /**
         * ⚠⚠ **DEDUPLICATED BY POINT, and the corpus is why.** A boundary in
         * `basement_v1.dxf` revisits one location at three separate vertices,
         * so six edges pass through it and every PAIR of them reports a hit:
         * 16 hits at 5 distinct points. A count of edge pairs is a number about
         * the encoding, not about the drawing — it moves when a vertex is split
         * and says nothing a drafter could act on. An independent crossing
         * count, written from scratch and ignoring arcs entirely, agrees on 5
         * and on the other loop's 2 only once this collapse is done.
         */
        if (out.some((c) => dist(c.point, p) <= near)) continue;
        out.push({ point: p, edges: [lo, hi] });
      }
    }
    active.push(i);
  }
  // ⚠ Sorted, because the sweep visits pairs in x order rather than index order
  // and callers read `edges` — an unordered result would make the same drawing
  // report its crossings differently depending on where they sit on the page.
  out.sort((a, b) => a.edges[0] - b.edges[0] || a.edges[1] - b.edges[1]);
  return out;
}

/**
 * Whether every coordinate in the loop is a real number.
 *
 * ⚠⚠ **A PRECONDITION of `selfIntersections`, published here because callers
 * cannot infer it.** Every comparison against a NaN is false, so the crossing
 * test does not fail on one — it produces garbage and reports crossings that are
 * not there. Measured: a triangle with one NaN x came back as "crosses itself at
 * 3 places", which refuses the right object for entirely the wrong reason, and
 * sends a drafter to redraw a boundary that is fine.
 *
 * ⚠ It lives beside the detector rather than at each door because the reason is
 * the detector's: a caller has no way to know that this particular check is the
 * one that degrades silently on a non-finite input rather than throwing.
 *
 * The geometry-kernel session found four of these in its own paths, and the
 * useful half of what it reported was WHY: its curve path had refused a
 * non-finite coordinate since the beginning, and the area and fillet paths were
 * written later and simply never got it. Not a decision — the older sibling
 * having been written first.
 */
export const loopIsFinite = (loop: readonly LoopVertex[]): boolean =>
  loop.every(
    (v) => Number.isFinite(v.x) && Number.isFinite(v.y) && (v.bulge === undefined || Number.isFinite(v.bulge)),
  );

/** Whether the boundary crosses or touches itself anywhere. */
export const isSelfIntersecting = (loop: readonly LoopVertex[]): boolean =>
  selfIntersections(loop).length > 0;
