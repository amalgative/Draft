import { arcMidpoint } from "./arc";
import { polylineSegments, type Entity, type PolyVertex } from "../scene/entity";
import type { Point } from "./vec";

/**
 * The AREA CENTROID of a closed region — §2.5's Geometric Centre snap.
 *
 * **Not the centre of the bounding box, and not the mean of the vertices.** Both
 * of those already exist in this codebase and neither is this quantity:
 * `profileBase` (`scene/profile.ts`) is the bounds centre and says in its own
 * docstring that it is *"deliberately the bounds centre rather than the true area
 * centroid"*, and `centroidOf` (`geometry/transform.ts`) is the mean of a set of
 * GRIP POINTS, which weights a densely-vertexed edge more heavily than a long
 * plain one. A snap that answered either would put the marker somewhere a
 * drafter measuring a section's centroid would be wrong to trust — and §2.5's
 * rule is that a marker must not lie about what it found.
 *
 * ⚠ **`massProperties` is a different quantity again.** It reports the VOLUME
 * centroid of 3D solids and takes `SolidEntity[]`; it cannot answer for a flat
 * closed outline, which is what this snap is for. The area machinery that
 * genuinely existed before this was `loopArea2` — twice the signed area — and
 * area alone is not a centroid: the first moments are the missing half.
 *
 * **Exact under BULGES**, which is the whole reason this is more than four lines.
 * A polyline span may be a circular arc, and a centroid taken from the chords
 * would be wrong by the circular segments — visibly so on a shape like a slot or
 * a filleted plate, where the arcs are most of the boundary. Each bulged span
 * therefore contributes its circular segment's own area and centroid, added or
 * subtracted by the sign of its sweep.
 */

/** A region's signed area and the centroid of that area, weighted together. */
export interface AreaMoment {
  /** SIGNED — positive when the loop is wound counter-clockwise. */
  area: number;
  centroid: Point;
}

/**
 * The straight-chord polygon's area and centroid, by the shoelace moments.
 *
 * ⚠ **It closes the loop itself**, for the reason `describeArea` records after
 * getting it wrong: `loopOf` drops the duplicated closing point and two of three
 * callers had already appended it, so the sum silently missed one edge and a
 * radius-10 circle came back as 313.9585 instead of 314.1593. One rule, one
 * place that knows it.
 */
export function polygonMoment(open: readonly Point[]): AreaMoment | null {
  if (open.length < 3) return null;
  const first = open[0];
  const last = open[open.length - 1];
  const loop =
    first.x === last.x && first.y === last.y ? open : [...open, first];
  if (loop.length < 4) return null;

  /**
   * ⚠⚠ **Measured about the loop's own first point, and without it this returns
   * NULL for a real square.** A 2-unit square at a coordinate of 1e9 gave
   * `a2 === 0` — every cross term cancelling to nothing — and the guard below
   * then refused it as enclosing no area. It encloses four.
   *
   * The shoelace term multiplies two coordinates together: at 1e9 the products
   * are ~1e18 and the square's contribution is ~1e0, eighteen orders below a
   * double's sixteen digits. Translation-invariant in exact arithmetic and not in
   * floating point.
   *
   * ⚠ The CENTROID is a position, so the origin comes back at the end; the AREA
   * is a measure and does not.
   */
  const o = loop[0];
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i + 1 < loop.length; i++) {
    const p = { x: loop[i].x - o.x, y: loop[i].y - o.y };
    const q = { x: loop[i + 1].x - o.x, y: loop[i + 1].y - o.y };
    const cross = p.x * q.y - q.x * p.y;
    a2 += cross;
    cx += (p.x + q.x) * cross;
    cy += (p.y + q.y) * cross;
  }
  // A loop that encloses no area has no centroid to name, and the division below
  // would answer with an infinity. A degenerate outline is refused rather than
  // approximated — the same ruling `profileLoop` makes about a profile with
  // fewer than three distinct points.
  if (a2 === 0) return null;
  return {
    area: a2 / 2,
    centroid: { x: cx / (3 * a2) + o.x, y: cy / (3 * a2) + o.y },
  };
}

/**
 * One bulged span's CIRCULAR SEGMENT — the crescent between the chord and the
 * arc.
 *
 * The chord polygon above has already counted the region up to the chord, so
 * this is exactly what is left over: added where the arc bulges outward from a
 * counter-clockwise loop, subtracted where it bulges in. The sign falls out of
 * the sweep rather than being decided by a test, because `(Δ − sin Δ)` is an ODD
 * function — the same trick `bulgeToArc` uses to land the centre on the right
 * side without a special case for each quadrant.
 *
 * ⚠ **The `d → r` limit is real and is guarded.** Both the numerator and the
 * denominator vanish as the sweep goes to zero (`sin³(Δ/2) ~ (Δ/2)³` against
 * `Δ − sin Δ ~ Δ³/6`), and the true limit is the radius itself — the segment
 * collapses onto the arc. Computed naively that is 0/0, which would put a NaN
 * into the moment and poison the whole answer for one nearly-straight span.
 */
export function arcSegmentMoment(
  a: Point,
  b: Point,
  bulge: number,
  arc: { center: Point; radius: number; startAngle: number; endAngle: number },
): AreaMoment | null {
  void a;
  void b;
  const sweep = 4 * Math.atan(bulge);
  const r = arc.radius;
  if (!(r > 0) || sweep === 0) return null;

  const area = (r * r * (sweep - Math.sin(sweep))) / 2;

  // The centroid lies on the bisector, and the arc's own midpoint is what names
  // that direction — taken from `arcMidpoint` rather than rebuilt from the
  // angles, so a bulge of either sign is handled by the accessor that already
  // knows the arc is stored counter-clockwise.
  const m = arcMidpoint(arc);
  const dx = m.x - arc.center.x;
  const dy = m.y - arc.center.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return null;

  const half = Math.abs(sweep) / 2;
  const denom = Math.abs(sweep) - Math.sin(Math.abs(sweep));
  const s = Math.sin(half);
  // See the note above: the segment degenerates onto the arc, at the radius.
  const d = denom > 1e-12 ? (4 * r * s * s * s) / (3 * denom) : r;

  return {
    area,
    centroid: { x: arc.center.x + (dx / len) * d, y: arc.center.y + (dy / len) * d },
  };
}

/**
 * The exact moment of ONE closed loop of `PolyVertex`, arcs included.
 *
 * ⚠ Extracted from the polyline branch below rather than written for §5.14, and
 * that is the point: a region's loops are `PolyVertex[]` on exactly a polyline's
 * terms, so the arithmetic that was already exact for one closed polyline is
 * exact for each of a region's loops with nothing added.
 *
 * ⚠⚠ **A null chord polygon is NOT a refusal**, and the case that makes the
 * difference is a circle written as two half-turn bulges: its chords collapse to
 * a line of no area and every square unit lives in the two circular segments.
 * Refusing on the chords would answer null for the roundest shape a loop can be.
 */
function loopMoment(vertices: readonly PolyVertex[]): AreaMoment | null {
  const base = polygonMoment(vertices.map((v) => ({ x: v.x, y: v.y })));
  const parts: AreaMoment[] = base ? [base] : [];
  for (const seg of polylineSegments({ vertices, closed: true })) {
    if (!seg.arc || !seg.bulge) continue;
    const m = arcSegmentMoment(seg.a, seg.b, seg.bulge, seg.arc);
    if (m) parts.push(m);
  }
  return merge(parts);
}

/**
 * Sum weighted moments into one; null when they cancel to no area at all.
 *
 * ⚠ Returns the AREA as well as the centroid, because a region's hole has to be
 * subtracted by MAGNITUDE and that needs the loop's own area in hand — see the
 * region branch below for why a winding cannot be assumed instead.
 */
function merge(parts: readonly AreaMoment[]): AreaMoment | null {
  let area = 0;
  let mx = 0;
  let my = 0;
  for (const p of parts) {
    area += p.area;
    mx += p.area * p.centroid.x;
    my += p.area * p.centroid.y;
  }
  // A figure-eight whose halves cancel, or an island exactly as large as its
  // outer loop, has no centroid — and a marker placed at the resulting infinity
  // would be the clearest possible case of §2.5's lie.
  if (Math.abs(area) < 1e-12) return null;
  return { area, centroid: { x: mx / area, y: my / area } };
}

/** Combine weighted moments; null when they cancel to no area at all. */
function combine(parts: readonly AreaMoment[]): Point | null {
  let area = 0;
  let mx = 0;
  let my = 0;
  for (const p of parts) {
    area += p.area;
    mx += p.area * p.centroid.x;
    my += p.area * p.centroid.y;
  }
  // A figure-eight whose halves cancel, or an island exactly as large as its
  // outer loop, has no centroid — and a marker placed at the resulting infinity
  // would be the clearest possible case of §2.5's lie.
  if (Math.abs(area) < 1e-12) return null;
  return { x: mx / area, y: my / area };
}

/**
 * §2.5's GEOMETRIC CENTRE for one entity, or null where the type has none.
 *
 * **A CLOSED polyline and a HATCH**, and the absences are stated rather than
 * silent:
 *
 * - an OPEN polyline bounds no region, and closing it to find a centroid would
 *   invent an edge the drafter did not draw;
 * - a CIRCLE and a full ELLIPSE have one, and it is exactly their centre — which
 *   the Centre snap already offers, in the same tier. Two markers on one point,
 *   one of them a second name for the other, is what the apparent-intersection
 *   note in `snap3d.ts` refuses for the same reason, so they are left to Centre;
 * - a closed SPLINE is a real gap. It needs a tessellation this module would have
 *   to choose a tolerance for, and a centroid that moved when the view zoomed
 *   would be worse than one that is absent.
 *
 * ⚠⚠ **§5.14's REGION was listed beside the spline as needing that same
 * tessellation, and it does not.** That sentence was written on 2026-09-01, three
 * days before `RegionEntity` existed, and it is about §16.11's TRACED bounded
 * area — a set of flattened points. §5.14's region holds `PolyVertex[]` loops
 * carrying bulges, so `loopMoment` answers it exactly with the arc machinery
 * already in this file, no tolerance chosen and nothing moving with the zoom.
 * The consequence of leaving it: §2.5 defines this snap as *"a closed REGION's
 * area centroid"* and a region was the one entity that did not offer it.
 * A rationale that stops being true when a sibling lands does not announce itself.
 */
export function geometricCentreOf(e: Entity): Point | null {
  if (e.type === "polyline") {
    if (!e.closed) return null;
    return loopMoment(e.vertices)?.centroid ?? null;
  }

  /**
   * §5.14: `loops[0]` is the outer boundary and every loop after it is a HOLE.
   *
   * ⚠⚠ **Holes are subtracted by MAGNITUDE, not by winding**, which is the rule
   * the hatch branch below already follows and for the same reason: nothing
   * promises a region's hole is wound opposite to its outer loop. A hole traced
   * the same way round would otherwise be ADDED to the area it removes, and the
   * marker would sit outside the material. `exactLoopArea`'s own tests carry a
   * co-wound hole for exactly this case.
   *
   * ⚠ Each loop is reduced to a single moment BEFORE its sign is taken. Taking
   * the magnitude of the chord polygon and of each arc segment separately would
   * be wrong — an inward bulge is a genuinely negative contribution to its own
   * loop, and flipping it would add the crescent the arc cuts away.
   */
  if (e.type === "region") {
    const [outer, ...holes] = e.loops;
    if (!outer) return null;
    const first = loopMoment(outer);
    if (!first) return null;
    const parts: AreaMoment[] = [{ area: Math.abs(first.area), centroid: first.centroid }];
    for (const hole of holes) {
      const m = loopMoment(hole);
      if (m) parts.push({ area: -Math.abs(m.area), centroid: m.centroid });
    }
    return combine(parts);
  }

  if (e.type === "hatch") {
    // §7.6 stores the OUTER boundary first and the islands after it, and the
    // loops are already flattened to points in world space — so the islands are
    // subtracted by MAGNITUDE rather than by winding. The cache does not promise
    // a consistent direction, and a hole that was traced the same way round as
    // its outer loop would otherwise be added to the region it removes.
    const loops = e.loops;
    if (!loops.length) return null;
    const outer = polygonMoment(loops[0]);
    if (!outer) return null;
    const parts: AreaMoment[] = [
      { area: Math.abs(outer.area), centroid: outer.centroid },
    ];
    for (let i = 1; i < loops.length; i++) {
      const hole = polygonMoment(loops[i]);
      if (hole) parts.push({ area: -Math.abs(hole.area), centroid: hole.centroid });
    }
    return combine(parts);
  }

  return null;
}
