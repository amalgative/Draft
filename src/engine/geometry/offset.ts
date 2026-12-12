import { t } from "../../i18n/t";
import { arcOf, ellipseOf, type Entity } from "../scene/entity";
import { curvesOf } from "./curveIntersect";
import { offsetCurveAsSpline, sideOfCurve, nearestOnCurve } from "./offsetCurve";
import { isFullEllipse } from "./ellipse";
import { offsetPolyline, polylineOffsetDistance } from "./offsetPolyline";
import { distanceTo as distanceToXLine, offsetXLine } from "./xline";
import { add, dist, isZero, normalize, perp, scale, sideOf, sub, type Point } from "./vec";

/**
 * OFFSET (spec.md §6.7) — a mathematically parallel copy at a given distance, on
 * the side the user clicked.
 *
 * The side is derived from the pick point rather than a sign, because that is how
 * the command reads to a drafter: "this far, over there".
 *
 * **The answer carries its REASON when it fails.** Every refusal here has a
 * different cause — a collapsed circle, an annotation with no parallel, a curve
 * bending tighter than the distance asked for — and a caller holding a bare
 * `null` can only report the one message, which is then wrong for most of them.
 * §6.7 requires a collapse to be surfaced rather than silently doing nothing;
 * saying WHICH collapse is what makes that useful.
 */
export type OffsetOutcome =
  | {
      ok: true;
      entity: Entity;
      /**
       * How far the result may sit from the TRUE offset, in drawing units.
       *
       * ⚠⚠ **ABSENT MEANS EXACT, and that is why it is optional rather than
       * zero.** A line, circle, arc or polyline offsets to its own kind exactly;
       * an ELLIPSE and a SPLINE cannot, because the exact offset of either is
       * not itself one — so both are fitted. **The absence carries the knowledge,
       * and no caller has to keep a list of which types are which.**
       *
       * ⚠ **It exists because a refusal could speak and a SUCCESS COULD NOT.**
       * Offsetting an ellipse has produced an approximating fit-point spline
       * since long before splines could be exact, and said nothing — §13.2's
       * rule about naming what was lost, broken by Draft against itself rather
       * than at an importer. The approximation is mathematically necessary; the
       * silence was not.
       */
      approximated?: number;
    }
  | { ok: false; reason: string };

const no = (reason: string): OffsetOutcome => ({ ok: false, reason });

/**
 * ⚠⚠ **A FUNCTION, because a translated string captured at module scope freezes
 * the language.**
 *
 * This was a module-level `const` holding the result of `t(...)` — resolved
 * once at IMPORT, in whatever language the app booted in, and therefore still
 * English on a French screen after the language toggle. Same defect as
 * `SETTINGS_TREE`'s mount-time cache and the menu tree built once in
 * `useState`; this was the import-time member of the family.
 *
 * ⚠ It reached FIVE call sites — a zero-length source, a circle offset through
 * its own centre, and three more — and it was the only one of its kind in the
 * codebase, which is exactly why nothing caught it. `i18n.test.ts` proves the
 * TRANSLATOR reads the language at call time; whether every CALL SITE does is a
 * different question, and `tools/noModuleScopeT.test.ts` now asks it.
 */
const collapsed = () => t("offset.refuse.collapse");

/**
 * What a derived entity inherits from its source — §6.8's rule for a trim split,
 * applied here for the same reason: an offset copy is the same drafting object
 * somewhere else.
 *
 * Spelled out rather than spread, because the source may be of a different TYPE
 * from the result (an ellipse offsets to a spline) and its geometry fields must
 * not ride along into a file. `consumedBy` is deliberately not inherited: the
 * copy is ordinary geometry even when the original is a solid's hidden profile.
 */
function inherited(e: Entity) {
  return {
    layerId: e.layerId,
    color: e.color,
    lineweight: e.lineweight,
    linetype: e.linetype,
    ...(e.elevation === undefined ? {} : { elevation: e.elevation }),
    ...(e.thickness === undefined ? {} : { thickness: e.thickness }),
  };
}

/**
 * Offset an ellipse or a spline, both of which come back as a SPLINE.
 *
 * Neither has an offset of its own kind — see `offsetCurve.ts` for why, and for
 * the two ways an offset can fail to exist at all. The one thing decided here is
 * that a CIRCULAR ellipse (`ratio` exactly 1) is not special-cased into an
 * ellipse: its offset really would be one, but a drafter cannot see the
 * difference between a ratio of 1 and one of 0.9999, and a command that hands
 * back a different KIND of object across a boundary that fine is a worse
 * surprise than an approximation nobody can measure.
 */
function offsetToSpline(e: Entity, distance: number, through: Point): OffsetOutcome {
  const [curve] = curvesOf(e);
  if (!curve) return no(collapsed());
  const closed =
    e.type === "ellipse" ? isFullEllipse(ellipseOf(e)) : e.type === "spline" ? e.closed : false;

  const side = sideOfCurve(curve, through);
  if (side === 0) return no(t("offset.refuse.pickSideCurve"));

  const result = offsetCurveAsSpline(curve, distance * side, closed);
  if (!result.ok) return no(result.reason);
  const { spline } = result;
  return {
    ok: true,
    // ⚠ The tolerance the FIT was held to, carried out rather than re-derived.
    approximated: result.tolerance,
    entity: {
      ...inherited(e),
      id: e.id,
      type: "spline",
      points: spline.points,
      closed: spline.closed,
      ...(spline.startTangent === undefined ? {} : { startTangent: spline.startTangent }),
      ...(spline.endTangent === undefined ? {} : { endTangent: spline.endTangent }),
    },
  };
}

/**
 * A point on each side of a curve, `distance` away from it.
 *
 * §6.7's `Both` needs two `through` points and the drafter supplies none — the
 * whole convenience is not having to pick a side. They are derived from the
 * curve itself: a station at the middle of the run, its tangent, and the
 * perpendicular either way.
 *
 * ⚠ The MIDDLE curve of the run rather than the first. A polyline's first
 * segment can be degenerate or tangent to its neighbour in ways the middle of a
 * long run is not, and the two points only have to be on opposite sides — they
 * are inputs to `offsetEntity`'s own side test, not the answer.
 *
 * ⚠⚠ Returns `null` rather than guessing when the curve has no direction at
 * that station. A zero derivative means the perpendicular is arbitrary, and an
 * arbitrary perpendicular would put BOTH points on the same side — which
 * `offsetEntity` would faithfully honour, drawing the same offset twice and
 * reporting two successes. Refusing is the honest answer.
 */
export function bothSidePoints(e: Entity, distance: number): [Point, Point] | null {
  const curves = curvesOf(e);
  if (!curves.length) return null;
  const c = curves[curves.length >> 1];
  const p = c.at(0.5);
  const d = c.deriv(0.5);
  // `normalize` refuses a zero vector rather than dividing by its length, so
  // this is the same guard the comment above describes, taken from the one
  // function that already owns it instead of repeated with its own epsilon.
  const unit = normalize(perp(d));
  if (!unit) return null;

  /**
   * ⚠⚠ **The step is NOT the offset distance, and using it was a real defect.**
   *
   * These points only say WHICH SIDE — `offsetEntity` is given the distance
   * separately and reads nothing but the side from them. Stepping the full
   * distance breaks on a closed curve that bends tighter than it: offsetting a
   * radius-2 circle by 5, the inward point overshoots the centre by 3 and lands
   * OUTSIDE, so both points test as outward and the command draws the same
   * circle twice while reporting two successes. Caught by the `Both` test for
   * exactly the failure this function's own comment warned about.
   *
   * Half the local radius of curvature keeps the step inside the bend. A
   * straight piece has no curvature, so `r` is infinite and the step is simply
   * the distance — the case that always worked.
   */
  const dd = c.deriv2(0.5);
  const speed = Math.hypot(d.x, d.y);
  const cross = Math.abs(d.x * dd.y - d.y * dd.x);
  const r = cross > 0 ? (speed * speed * speed) / cross : Infinity;
  const step = Math.min(distance, r / 2);
  const n = scale(unit, step);
  return [add(p, n), sub(p, n)];
}

export function offsetEntity(e: Entity, distance: number, through: Point): OffsetOutcome {
  if (!(distance > 0)) return no(t("offset.validate.distance"));

  switch (e.type) {
    // A point has no curve to run parallel to, and "a point 5 away" names a
    // circle of candidates rather than one — the same shape of refusal an array
    // gets below, with a different reason.
    case "point":
      return no(t("offset.refuse.point"));
    // An array has no curve of its own to run parallel to; what it draws belongs
    // to its sources. Offsetting the SOURCE and re-arraying is the operation a
    // drafter wanting this actually means, and it is two commands they already
    // have.
    case "array":
      return no(t("offset.refuse.array"));
    /**
     * ⚠ Offsetting an AREA is a real operation and Draft cannot do it yet — this
     * is an unbuilt refusal, not a boundary, and it says so. Running every loop
     * of a region parallel is not the same as offsetting each loop separately:
     * the holes must move the OTHER way to grow the area, adjacent loops can
     * collide and merge, and a small hole vanishes entirely. That is the same
     * machinery as the booleans, and it arrives with them.
     */
    case "region":
      return no(t("offset.refuse.region"));
    // OFFSET makes a parallel CURVE. A solid is a volume, and "a box 5 units
    // outside this box" is a different operation with a different name — the
    // shell of §16.13, which is not built. Refused rather than approximated.
    case "surface":
      // ⚠ Refused for the solid's own reason: an offset of a sheet body is a
      // different surface, not a curve beside it.
      return no(t("offset.refuse.solid"));
    case "solid":
      return no(t("offset.refuse.solid"));
    case "xline": {
      // A parallel construction line, which is what offsetting an infinite line
      // means and is the only entity here whose offset is the SAME type however
      // far it goes: there is no radius to collapse through.
      const out = offsetXLine(e, distance, through);
      return out
        ? { ok: true, entity: { ...e, at: out.at } }
        : no(t("offset.refuse.pickSideXline"));
    }
    case "line": {
      const dir = normalize(sub(e.b, e.a));
      if (!dir) return no(collapsed()); // zero-length source
      // sideOf gives +1 left of a→b, −1 right; the left normal is perp(dir).
      const s = sideOf(through, e.a, e.b);
      // A click exactly on the line has no side — refuse rather than guess.
      if (s === 0) return no(t("offset.refuse.pickSideLine"));
      const n = scale(perp(dir), distance * s);
      return { ok: true, entity: { ...e, a: add(e.a, n), b: add(e.b, n) } };
    }

    // Neither of these has an offset of its own kind: the offset of a conic is a
    // degree-8 curve and the offset of a cubic is not a cubic. Both are
    // APPROXIMATED by a spline, which is what §5.8 exists for, and both can fail
    // to have an offset at all — `offsetCurve.ts` holds the whole of it.
    case "ellipse":
    case "spline":
      return offsetToSpline(e, distance, through);
    case "circle": {
      // Outward when the pick is outside the circle, inward when inside.
      const outward = dist(through, e.center) > e.radius;
      const radius = outward ? e.radius + distance : e.radius - distance;
      if (radius <= 0) return no(collapsed()); // collapsed through the centre
      return { ok: true, entity: { ...e, radius } };
    }

    case "arc": {
      const arc = arcOf(e);
      const outward = dist(through, arc.center) > arc.radius;
      const radius = outward ? arc.radius + distance : arc.radius - distance;
      if (radius <= 0) return no(collapsed());
      // Angles are unchanged: a concentric arc spans the same sweep.
      return { ok: true, entity: { ...e, radius } };
    }

    case "polyline": {
      // Delegated: offsetting a polyline needs per-span offsets plus corner
      // rebuilding (mitre joins), which is a genuinely separate algorithm.
      const out = offsetPolyline(e, distance, through);
      return out ? { ok: true, entity: out } : no(collapsed());
    }

    case "viewport":
      return no(t("offset.refuse.viewport"));
    case "hatch":
      // Offsetting a fill has no meaning. Offset the BOUNDARY and the hatch
      // follows it, which is what associativity is for.
      return no(t("offset.refuse.hatch"));
    case "blockref":
      // A block parallel to a block is not a thing. EXPLODE first, then offset
      // the geometry that comes out.
      return no(t("offset.refuse.block"));
    case "dimension":
      // Offsetting an annotation has no meaning — a dimension parallel to a
      // dimension measures nothing.
      return no(t("offset.refuse.dimension"));
    case "text":
      // Offset means "a parallel copy at a distance", which text has no notion of.
      return no(t("offset.refuse.text"));
    case "table":
      // The same refusal, and not because a grid has no parallel — it plainly
      // does. A table is ANNOTATION (spec.md §8.12), so its grid lines are not
      // geometry, which is the same reading that gives it no `flatten` path.
      return no(t("offset.refuse.table"));
    case "image":
      // Paint, not geometry — the underlay's answer below and its reason.
      return no(t("offset.refuse.image"));

    case "underlay":
      // The same reading again, one step further out: an underlay is not even
      // Draft's own annotation, it is another document's paint.
      return no(t("offset.refuse.underlay"));
  }
}

/** Which side of a line a point falls on, exposed for the command's feedback. */
export { sideOf };

/**
 * Offset distance implied by a pick, for the "Through" mode where the user drags
 * rather than typing a distance (spec.md §6.7).
 */
export function offsetDistanceThrough(e: Entity, through: Point): number | null {
  switch (e.type) {
    case "point":
    // ⚠ Beside the three below and for their reason: no curve to measure an
    // offset from. A surface's rings are the file's trimming, not a profile.
    case "surface":
    case "solid":
    case "array":
    case "table":
    // ⚠ A region HAS a curve to measure from, unlike the four above. It is here
    // because `offsetEntity` refuses it, and a Through-mode distance for an
    // operation that will then refuse would be feedback for something that is
    // not going to happen.
    case "region":
      // None has a curve to measure a perpendicular from — see `offsetEntity`.
      return null;
    case "ellipse":
    case "spline": {
      // The perpendicular distance to the true curve, found generically. Both
      // used to return null because there was nothing to offset TO; now that
      // there is, Through mode works on them like anything else.
      const [curve] = curvesOf(e);
      if (!curve) return null;
      const d = nearestOnCurve(curve, through).distance;
      return isZero(d) ? null : d;
    }
    case "xline":
      // The perpendicular distance to the line — which for a RAY is measured to
      // its start when the pick is behind it, so Through mode cannot produce a
      // distance the offset would then ignore.
      return isZero(distanceToXLine(e, through)) ? null : distanceToXLine(e, through);
    case "line": {
      const dir = normalize(sub(e.b, e.a));
      if (!dir) return null;
      // Perpendicular distance from the pick to the infinite line.
      const n = perp(dir);
      return Math.abs((through.x - e.a.x) * n.x + (through.y - e.a.y) * n.y);
    }
    case "circle":
    case "arc": {
      const d = Math.abs(dist(through, e.center) - e.radius);
      return isZero(d) ? null : d;
    }
    case "polyline":
      return polylineOffsetDistance(e, through);
    case "text":
    case "dimension":
    case "blockref":
    case "hatch":
    case "viewport":
    // Paint has no parallel at a distance. `offsetEntity` gives the reason a
    // drafter reads; this function only has to say there is no distance to
    // infer from a pick.
    case "image":
      return null;

    case "underlay":
      return null;
  }
}
