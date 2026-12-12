import type { PolyVertex } from "../scene/entity";
import type { Point } from "./vec";

/**
 * FILLET's **Polyline** option — "applies to every vertex of a selected polyline
 * at once" (spec.md §6.9).
 *
 * The one place a fillet is not a pick-driven operation: there is no click to
 * choose a quadrant with, because every corner is being rounded and the answer at
 * each is the only one that keeps the polyline continuous — the arc INSIDE the
 * turn. That makes this simpler than the pick-driven case rather than harder, and
 * it is why it can be arithmetic on vertices instead of a solver.
 *
 * **A rounded corner becomes a BULGED SPAN**, not a separate arc entity. The
 * polyline stays one object, which is the whole reason a drafter reaches for this
 * rather than filleting a dozen corners by hand — and bulge is the representation
 * §5.2 already uses for exactly this.
 */

const EPS = 1e-9;

/** A vertex that could not be rounded, and why — for the command's report. */
export interface PolylineFilletResult {
  vertices: PolyVertex[];
  /** How many corners were rounded. */
  rounded: number;
  /** How many were left alone because the radius would not fit. */
  skipped: number;
}

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const len = (a: Point) => Math.hypot(a.x, a.y);

/**
 * Round every corner of a polyline to `radius`.
 *
 * A corner is SKIPPED, not refused, when the radius will not fit between its
 * neighbours — other CAD programs do the same, and it is what makes the option
 * usable on a real outline where three corners are generous and one is tight.
 * The count comes back so the command can say so.
 *
 * **Corners whose spans are already curved are skipped too.** Filleting into an
 * existing arc means solving for tangency against a curve whose own tangent
 * points then move, which is the pick-driven solver's problem and not this one's:
 * doing it here would change spans this function has already rounded.
 */
export function filletPolylineVertices(
  vertices: readonly PolyVertex[],
  closed: boolean,
  radius: number,
): PolylineFilletResult {
  const n = vertices.length;
  if (n < 3 || !(radius > EPS)) {
    return { vertices: vertices.map((v) => ({ ...v })), rounded: 0, skipped: 0 };
  }

  const out: PolyVertex[] = [];
  let rounded = 0;
  let skipped = 0;

  // An OPEN polyline keeps its first and last vertices: they are ends, not
  // corners, and there is nothing on the far side to round against.
  const first = closed ? 0 : 1;
  const last = closed ? n : n - 1;

  if (!closed) out.push({ ...vertices[0] });

  for (let i = first; i < last; i++) {
    const here = vertices[i % n];
    const prev = vertices[(i - 1 + n) % n];
    const next = vertices[(i + 1) % n];

    // The span ARRIVING at this vertex is `prev`'s bulge; the one leaving is
    // this vertex's own. Either being curved puts the corner out of scope.
    const arriving = prev.bulge;
    const leaving = here.bulge;
    if (Math.abs(arriving) > EPS || Math.abs(leaving) > EPS) {
      out.push({ ...here });
      skipped++;
      continue;
    }

    const back = sub(prev, here);
    const forward = sub(next, here);
    const lb = len(back);
    const lf = len(forward);
    if (lb < EPS || lf < EPS) {
      out.push({ ...here });
      skipped++;
      continue;
    }
    const ub = { x: back.x / lb, y: back.y / lb };
    const uf = { x: forward.x / lf, y: forward.y / lf };

    // The interior angle at the corner. Straight through or doubled back leaves
    // nothing to round: one has no corner, the other has no interior.
    const cos = Math.max(-1, Math.min(1, ub.x * uf.x + ub.y * uf.y));
    const angle = Math.acos(cos);
    if (angle < EPS || Math.abs(angle - Math.PI) < EPS) {
      out.push({ ...here });
      skipped++;
      continue;
    }

    const setback = radius / Math.tan(angle / 2);
    // HALF the neighbouring span, not all of it: the corner at the other end of
    // that span is being rounded too, and two fillets that each ate the whole
    // span would overlap. Halving is what lets a rectangle be rounded in one
    // pass without its corners fighting.
    const roomBack = closed || i > 1 ? lb / 2 : lb;
    const roomForward = closed || i < last - 1 ? lf / 2 : lf;
    if (setback > roomBack - EPS || setback > roomForward - EPS) {
      out.push({ ...here });
      skipped++;
      continue;
    }

    const start = { x: here.x + ub.x * setback, y: here.y + ub.y * setback };
    const end = { x: here.x + uf.x * setback, y: here.y + uf.y * setback };

    // The fillet sweeps the EXTERIOR angle — what is left of a straight line
    // after the corner turns — and bulge is the tangent of a quarter of it. Its
    // SIGN is the direction of the turn: the cross product of the incoming and
    // outgoing directions, which is positive when the polyline turns left.
    const cross = -ub.x * uf.y + ub.y * uf.x;
    const sweep = Math.PI - angle;
    const bulge = Math.tan(sweep / 4) * (cross >= 0 ? 1 : -1);

    // The bulge belongs to the span LEAVING the first new vertex, which is the
    // fillet arc; the second new vertex carries whatever the original corner's
    // outgoing span had, which for a straight corner is nothing.
    out.push({ x: start.x, y: start.y, bulge });
    out.push({ x: end.x, y: end.y, bulge: leaving });
    rounded++;
  }

  if (!closed) out.push({ ...vertices[n - 1] });
  return { vertices: out, rounded, skipped };
}
