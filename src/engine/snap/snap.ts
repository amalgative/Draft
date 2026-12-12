import type { Bounds } from "../viewport/camera";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import {
  angleOnArc,
  arcEnd,
  arcMidpoint,
  arcStart,
  pointAtAngle,
} from "../geometry/arc";
import { intersectEntities } from "../geometry/curveIntersect";
import { closestOnXLine } from "../geometry/xline";
import {
  add,
  angleTo,
  closestOnSegment,
  dist,
  isZero,
  normalize,
  perpendicularFoot,
  pt,
  scale,
  sub,
  type Point,
  samePointAt,
  reachOfPoints,
} from "../geometry/vec";
import type { Drawing } from "../scene/drawing";
import { extensionPoint, type Acquisition } from "./extension";
import { parallelPoint, type ParallelRef } from "./parallel";
import { flattenBlockRef, nestedInsertionPoints } from "../scene/blockGeometry";
import type { BlockDefinition } from "../scene/block";
import { arcOf, ellipseOf, polylineSegments, regionSegments, splineOf, type Entity, type PolySegment,
  splinePolyline,
  type FitPointSpline,
} from "../scene/entity";
import { surfacePlan } from "../scene/surface";
import { closestOnSpline, splineMidpoint } from "../geometry/spline";
import {
  closestOnEllipse,
  closestParamOnEllipse,
  ellipseEnd,
  ellipseLength,
  ellipsePointAt,
  ellipseStart,
  isFullEllipse,
  paramAtDistance,
  paramOnEllipse,
  QUADRANT_PARAMS,
} from "../geometry/ellipse";
import { solidFootprint } from "../scene/solid";
import { geometricCentreOf } from "../geometry/centroid";

/**
 * The object snap engine (spec.md §2.5).
 *
 * Pure and headless: given a drawing, a cursor position and an aperture, it
 * returns the point to snap to. No DOM, no camera — the caller converts its
 * screen-space aperture to world units first, which is what keeps snap feel
 * constant at any zoom.
 */
export type SnapKind =
  | "endpoint"
  | "midpoint"
  | "center"
  | "quadrant"
  | "node"
  /**
   * An object's characteristic INSERTION point (spec.md §2.5, §14 gap 10).
   *
   * Text has one and a block reference has one, and neither is an endpoint, a
   * node or a centre — which is why this had to be its own kind rather than
   * borrowed from a neighbour. A marker that said Node over a block's insertion
   * point would be lying about what it found, and §2.5 forbids exactly that.
   */
  | "insert"
  | "intersection"
  /**
   * §16.6's APPARENT INTERSECTION: where two entities cross IN THE CURRENT VIEW
   * but not in space.
   *
   * Its own kind rather than a flavour of Intersection, because the two are
   * different claims about the model — one says the curves meet, the other says
   * they only look as though they do — and §2.5 forbids a marker that lies about
   * what it found. §16.6 asks for a visually distinct marker for exactly that
   * reason, and it is off by default, like Nearest, because it fires wherever
   * anything overlaps anything.
   */
  | "apparent"
  | "perpendicular"
  | "tangent"
  /**
   * §2.5's EXTENSION: a point out along the imaginary continuation of a curve
   * the cursor has already left.
   *
   * The one type in §2.5's list that was never built, and the only one that is
   * not "a characteristic point of an entity near the cursor" — it fires where
   * there is no geometry at all. `extension.ts` holds the mechanism and the
   * acquisition rule that makes it reachable.
   */
  | "extension"
  /**
   * §2.5's GEOMETRIC CENTRE: the AREA CENTROID of a closed region.
   *
   * Its own kind and not a flavour of `center`, because the two are different
   * claims and coincide only on a circle: a centre is the point a curve is drawn
   * ABOUT, and a centroid is where a region would balance. On an L-shaped plate
   * they are a long way apart, and on a hatch with an island the centroid moves
   * while nothing has a centre at all. §2.5 forbids a marker that lies about what
   * it found, which is the same reason `apparent` is not a flavour of
   * `intersection`.
   */
  | "gcenter"
  /**
   * §2.5's PARALLEL: a point along the line through the command's previous point
   * that runs parallel to a reference the drafter has acquired.
   *
   * The second type after Extension that fires where there is NO GEOMETRY, and
   * the only one needing both a base point and a reference — see `parallel.ts`
   * for the acquisition rule, which is a hover rather than the conventional
   * dwell for the same reason Extension's is a snap rather than a dwell.
   */
  | "parallel"
  | "nearest";

/**
 * What a single pick's snapping is forced to (spec.md §2.5).
 *
 * `"none"` is NOT the same as null. Null means "no override — use the global
 * settings"; `"none"` means "snap to nothing for this one pick", which is what a
 * drafter wants when placing a point NEAR geometry that would otherwise
 * magnetize it. Collapsing the two would make the override menu's None entry a
 * no-op whenever OSNAP was on — precisely when it is reached for.
 */
export type SnapOverride = SnapKind | "none";

export interface SnapCandidate {
  point: Point;
  kind: SnapKind;
  /** Entity the snap came from, for feedback and for Extension later. */
  entityId?: string;
}

export type SnapSettings = Record<SnapKind, boolean>;

export const DEFAULT_SNAPS: SnapSettings = {
  endpoint: true,
  midpoint: true,
  center: true,
  quadrant: true,
  node: true,
  insert: true,
  intersection: true,
  // Off by default, as §16.6 says: it is meaningless while everything is coplanar
  // and, once it is not, it fires wherever two things overlap on screen.
  apparent: false,
  perpendicular: true,
  tangent: true,
  // ON by default, unlike the other two exceptions here, because it CANNOT fire
  // without an acquisition: a drafter who never lets an endpoint snap fire never
  // sees it, so there is no noise to defend against.
  extension: true,
  /**
   * ON, and this is a DEVIATION from other CAD programs that is worth stating
   * rather than inheriting.
   *
   * The argument for off is that it fires in the empty middle of a region. But
   * the aperture is twelve PIXELS, so it offers exactly one small target per
   * closed outline — which is precisely what `center` does for a circle, and
   * `center` has always shipped on. The two are the same shape of snap and a
   * drafter would have no way to predict that one of them needed turning on.
   */
  gcenter: true,
  /**
   * ON, on EXTENSION's precedent rather than the conventional default.
   *
   * The rule this file already states for Extension is "it CANNOT fire without
   * an acquisition, so a drafter who never acquires never sees it, and there is
   * no noise to defend against". Parallel needs *two* things before it can
   * produce anything — a hovered reference AND a base point — so it is quieter
   * still. Off would mean a drafter hovering a wall mid-command gets nothing and
   * has no way to guess which setting was withholding it.
   */
  parallel: true,
  // Off by default, exactly as in other CAD programs: Nearest fires anywhere
  // along a curve, so leaving it on makes precise picks feel mushy.
  nearest: false,
};

/**
 * Priority tiers. LOWER wins ties.
 *
 * spec.md §2.5 says the snap "mathematically closest to the cursor" wins, which
 * is not sufficient on its own: Nearest returns a point ON the curve, so it is
 * almost always closer than that curve's endpoint and would swallow every other
 * type. Real CAD resolves this with type priority, so distance only decides
 * WITHIN a tier. Endpoints and intersections beat the derived snaps; Nearest is
 * the fallback of last resort.
 *
 * This tiering is a deliberate refinement of the spec, not an accident — see the
 * note in spec.md §2.5.
 */
export const PRIORITY: Record<SnapKind, number> = {
  endpoint: 0,
  intersection: 0,
  midpoint: 1,
  center: 1,
  quadrant: 1,
  node: 1,
  // An insertion point is an EXACT, authored position — the point the object was
  // placed by — so it belongs with endpoints rather than with the derived snaps.
  // It also has to beat Nearest, or a label's insertion point would lose to any
  // line passing near it.
  insert: 0,
  // §16.6: "ranks in tier 1 with Intersection when on" — this table's tier 0.
  apparent: 0,
  perpendicular: 2,
  tangent: 2,
  // ⚠ Tier 2 with the other two DERIVED snaps, and §2.5's tier table gains a row
  // for it — the same kind of stated refinement the tiering itself is. An
  // extension point is not on any geometry, so it must never beat one that is;
  // and it must beat Nearest, or a stray curve passing through the ray would
  // take a pick aimed along it. Near the acquired endpoint the two compete and
  // the ENDPOINT wins on tier, which is what a drafter aiming at it means.
  extension: 2,
  // Tier 1, WITH `center`, and for the reason that pairs them: neither point is
  // on the geometry it belongs to, and both are exact positions the drafter
  // means deliberately. Tier 0 would let a plate's centroid beat a corner of the
  // plate, which is never what a pick aimed at the corner means.
  gcenter: 1,
  // Tier 2 with the other snaps that answer a point NOT ON any geometry —
  // Perpendicular, Tangent and Extension. It must never beat a real point under
  // the cursor, and it must beat Nearest, or a stray curve crossing the parallel
  // track would take a pick aimed along it.
  parallel: 2,
  nearest: 3,
};

/**
 * Characteristic points of an entity, by snap type.
 *
 * In the entity's OWN coordinates, which is what lets §16.6's 3D snapping share
 * it: `snap3d` places each one through the entity's plane frame and gets a true
 * world point, where the 2D pane reads the same numbers as plan coordinates.
 */
export function characteristicPoints(
  e: Entity,
  want: SnapSettings,
  /**
   * The block table, for snapping INSIDE a reference (spec.md §14 gap 10).
   *
   * Optional, and the module still works without it — but with it, a door
   * symbol's hinge becomes snappable, which is routine drafting and was the
   * stated other half of that gap.
   */
  blocks?: (id: string) => BlockDefinition | undefined,
  /** Guards a definition that references itself, directly or through a chain. */
  depth = 0,
  /**
   * §6.10's ARRAY items, resolved by the caller.
   *
   * ⚠ A function rather than the drawing, exactly as `PlotContext.arrayItems`
   * is and for the same reason: this module is deliberately free of `Drawing`,
   * and an array's sources are ENTITIES IN THE TABLE rather than a definition,
   * so `blocks` cannot reach them. Absent, an array offers nothing — which is
   * the honest answer for a caller that cannot resolve one.
   */
  items?: (e: Entity) => Entity[],
): SnapCandidate[] {
  const out: SnapCandidate[] = [];
  const push = (kind: SnapKind, point: Point) => {
    if (want[kind]) out.push({ point, kind, entityId: e.id });
  };

  switch (e.type) {
    // §2.5's NODE, and until §5.7's point entity existed nothing produced one:
    // the kind was in the table, in the tier list and in the tooltip labels, and
    // no candidate could ever be generated for it. A snap type that can never
    // fire is the same defect as a command with no behaviour behind it.
    case "point":
      push("node", e.at);
      break;

    /**
     * §5.9's construction lines: an XLINE offers NOTHING and a RAY offers its
     * START. One entity type, two answers.
     *
     * ⚠⚠ **They were ONE case because `closestOnXLine` serves both** — which is
     * right for NEAREST, where the question is "what point on this is closest",
     * and wrong here, where the question is "what point does this entity HAVE".
     * An xline is infinite in both directions and has none: no endpoint, no
     * midpoint, no centre, nothing to be the middle of. A ray has exactly one,
     * and it is not arguable — `at` is where it begins, a drafter who draws a ray
     * from a corner expects to snap back to it, and it is the only characteristic
     * point the entity owns. Two cases sharing an IMPLEMENTATION is not two cases
     * sharing an ANSWER.
     *
     * ⚠ **The xline's emptiness is written as a decision, not left as a
     * fallthrough**, because `[]` and "no case" are indistinguishable from the
     * return value alone — which is exactly how §5.14's region went unsnappable
     * for a day. The gate carries a ray as the control for that reason.
     *
     * Measured before this: a ray offered `nearest` and nothing else, so its own
     * origin was the one point on it a drafter could not snap to.
     */
    case "xline":
      if (e.ray) push("endpoint", { ...e.at });
      break;

    case "line":
      push("endpoint", e.a);
      push("endpoint", e.b);
      push("midpoint", { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 });
      break;

    case "circle":
      push("center", e.center);
      for (const a of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
        push("quadrant", pointAtAngle(e.center, e.radius, a));
      }
      break;

    case "arc": {
      const arc = arcOf(e);
      push("endpoint", arcStart(arc));
      push("endpoint", arcEnd(arc));
      push("midpoint", arcMidpoint(arc));
      push("center", e.center);
      // Only quadrants the sweep actually reaches — offering a snap to a point
      // that is not on the arc is worse than offering none.
      for (const a of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
        if (angleOnArc(arc, a)) push("quadrant", pointAtAngle(e.center, e.radius, a));
      }
      break;
    }

    case "ellipse": {
      const el = ellipseOf(e);
      push("center", e.center);
      // QUADRANTS are the ends of the AXES (§2.5). On a tilted ellipse those are
      // not the compass points of its bounding box, and the axis ends are the
      // ones that belong to the shape rather than to the coordinate system it
      // happens to be drawn in.
      for (const q of QUADRANT_PARAMS) {
        if (paramOnEllipse(el, q)) push("quadrant", ellipsePointAt(el, q));
      }
      if (!isFullEllipse(el)) {
        push("endpoint", ellipseStart(el));
        push("endpoint", ellipseEnd(el));
        // The MIDPOINT of an arc means the point half its LENGTH along, not half
        // its parameter — those are different points on an ellipse, and the
        // parameter one drifts towards the ends of the minor axis. A marker
        // labelled Midpoint sitting somewhere other than the middle is exactly
        // what §2.5 forbids.
        push("midpoint", ellipsePointAt(el, paramAtDistance(el, ellipseLength(el) / 2)));
      }
      break;
    }

    case "spline": {
      if (e.nurbs) {
        /**
         * ⚠⚠ **A control point is NOT an endpoint snap**, and this is exactly
         * §5.8's objection made good rather than argued away: a CV spline's
         * control net is mostly not on the curve, so offering those as snaps
         * would put a marker labelled Endpoint in empty space. What a drafter
         * can snap to here is what is actually ON the curve — its two ends, and
         * its midpoint by LENGTH.
         */
        const pts = splinePolyline(e, 0);
        const first = pts[0];
        const last = pts[pts.length - 1];
        if (first) push("endpoint", { ...first });
        if (last && pts.length > 1) push("endpoint", { ...last });
        const mid = midpointAlong(pts);
        if (mid) push("midpoint", mid);
        break;
      }
      const s = splineOf(e as FitPointSpline);
      // Every FIT POINT is an endpoint the drafter placed, so every one is
      // snappable — which is what makes a spline as easy to build against as a
      // polyline. The ends are among them already.
      for (const p of e.points) push("endpoint", { ...p });
      // The MIDPOINT is half the LENGTH along, not half the parameter — those
      // are different points on unevenly spaced fit points, and a marker
      // labelled Midpoint sitting elsewhere is what §2.5 forbids.
      if (e.points.length >= 2) push("midpoint", splineMidpoint(s));
      break;
    }

    case "solid": {
      // The plan footprint's corners and edge midpoints. A drafter positioning
      // against a column in plan is snapping to exactly these.
      for (const f of solidFootprint(e.at, e.rotation, e.primitive)) {
        for (let i = 0; i + 1 < f.length; i++) {
          push("endpoint", f[i]);
          push("midpoint", { x: (f[i].x + f[i + 1].x) / 2, y: (f[i].y + f[i + 1].y) / 2 });
        }
      }
      push("center", { ...e.at });
      break;
    }

    case "viewport":
      // Its corners are a sheet-layout concern, not geometry to snap to. Offering
      // them would make every snap near a viewport edge ambiguous between the
      // frame and the model geometry showing through it.
      break;

    case "hatch": {
      // Its OUTLINE still offers nothing: that belongs to the boundary entities,
      // which offer their own, and duplicating them here would make every snap
      // near a hatched region ambiguous between the fill and the geometry.
      //
      // ⚠ Its GEOMETRIC CENTRE is the exception, and it is the one point no
      // boundary entity can offer: the centroid of the filled REGION, islands
      // subtracted. A hatch is the only entity that knows which loops are holes
      // (§7.6 stores the outer boundary first), so if this did not answer, the
      // point would exist nowhere.
      const g = geometricCentreOf(e);
      if (g) push("gcenter", g);
      break;
    }

    case "blockref":
      // Its INSERTION point, which is what the reference is positioned by and
      // the point another one should line up with.
      //
      push("insert", { ...e.at });
      // And its CONTENTS, placed: a door symbol's hinge is an endpoint of the
      // geometry inside the definition, and snapping to it is routine. Every
      // candidate keeps the REFERENCE's id rather than the definition entity's,
      // because the definition's entities are not in the drawing and an id
      // pointing at one would dangle.
      //
      // ⚠⚠ Through `flattenBlockRef`, THE walk — not a walk of its own. This
      // was one: `def.entities` placed by `transformEntityBy`, nested references
      // re-placed level by level. Under a reference scaled `{x:2, y:1}` it
      // offered a circle's quadrants where the drawn ELLIPSE's are not, and it
      // never saw XCLIP, a component's own contents or an attribute's value — a
      // snap marker on geometry the screen does not show, which §2.5 forbids in
      // its most literal form. The walk bounds its own depth, so a definition
      // that contains itself still terminates.
      if (blocks && depth < 4) {
        for (const part of flattenBlockRef(e, blocks)) {
          for (const c of characteristicPoints(part, want, blocks, depth + 1, items)) {
            out.push({ ...c, entityId: e.id });
          }
        }
        // A NESTED reference's insertion point is a point a drafter aligns to,
        // exactly as the outer one is — placed through the same composed maps.
        // ⚠ AFTER the geometry: the two share a tier, and where an inner symbol
        // sits exactly on an endpoint the endpoint is the truer name for it —
        // the order the old walk gave, which a test pins.
        for (const at of nestedInsertionPoints(e, blocks)) push("insert", at);
      }
      break;

    case "text":
      // Text's insertion point — the one characteristic point it has, and the
      // one a drafter aligns a label to.
      push("insert", { ...e.at });
      break;

    case "table":
      // §8.12: the insertion point, on text's terms — it is the corner a drafter
      // puts a schedule against, and the point they align the next one to.
      //
      // ⚠ **Its GRID LINES offer nothing**, and that is the dimension's rule
      // below applied to a second entity rather than a shortcut. A table's grid
      // is the densest set of endpoints and intersections in a drawing, and
      // every one of them is annotation — snapping geometry to them is exactly
      // how a drawing acquires measurements of its own labels. §8.12 writes the
      // rule down as a rule about ANNOTATION, which it always was; this file is
      // where it had been living, unstated, as a fact about dimensions.
      push("insert", { ...e.at });
      break;

    case "dimension":
      // A dimension offers none, and not for want of a type: snapping to
      // annotation rather than to the geometry it annotates is how a drawing
      // acquires measurements of its own labels.
      break;

    case "polyline": {
      for (const v of e.vertices) push("endpoint", { x: v.x, y: v.y });
      // §2.5's GEOMETRIC CENTRE, offered only where there is a region to have
      // one — `geometricCentreOf` refuses an open polyline rather than closing it
      // to find an answer, because the closing edge would be one the drafter
      // never drew.
      const g = geometricCentreOf(e);
      if (g) push("gcenter", g);
      for (const seg of polylineSegments(e)) {
        if (seg.arc) {
          push("midpoint", arcMidpoint(seg.arc));
          push("center", seg.arc.center);
        } else {
          push("midpoint", { x: (seg.a.x + seg.b.x) / 2, y: (seg.a.y + seg.b.y) / 2 });
        }
      }
      break;
    }

    /**
     * §6.10's ARRAY offers what its ITEMS offer, placed.
     *
     * ⚠⚠ **It offered NOTHING, and a block reference offers everything.** The
     * two are the same shape of object — one entity standing for many copies of
     * some geometry — and `case "blockref"` has recursed into its definition
     * since §14's gap 10, on the argument that "a door symbol's hinge is an
     * endpoint of the geometry inside the definition, and snapping to it is
     * routine". Every word of that is true of an arrayed door. Measured before
     * this: an array of a line and a circle resolved to four items and answered
     * no endpoint, no centre, no quadrant, no midpoint and no nearest.
     *
     * ⚠ Every candidate keeps the ARRAY's id, exactly as a reference's contents
     * keep the reference's: the items are TRANSIENT — never in the entity table,
     * never in the spatial index — so an id pointing at one would dangle.
     *
     * ⚠ The same depth cap as a block's, for the same reason rather than by
     * copying: a source that contained its own array would otherwise walk
     * forever, and a cap turns an unbounded walk into a shallow one instead of
     * trusting the table to be acyclic.
     */
    case "array":
      if (items && depth < 4) {
        for (const item of items(e)) {
          for (const c of characteristicPoints(item, want, blocks, depth + 1, items)) {
            out.push({ ...c, entityId: e.id });
          }
        }
      }
      break;

    /**
     * §5.14's REGION offers what its BOUNDARY offers, hole loops included.
     *
     * ⚠⚠ **This case was MISSING, and both the register and `58deaf4`'s own
     * commit message said snapping shipped.** That message reads "bounds,
     * hit-testing, box intersection, flattening, snapping, transforms and the
     * DXF writer are each one line, because every one already knew how to walk a
     * closed polyline" — and it was one line in the two `regionSegments` helpers
     * that serve Nearest and Perpendicular, and NO lines here. Measured against
     * an identical closed polyline as a control, a region offered Nearest and
     * nothing else: no Endpoint on its own corners, no Midpoint on its own
     * edges. A missing case does not fail `tsc` here because the switch is
     * followed by a return, so nothing enumerated the work.
     *
     * ⚠ A HOLE's edge offers the same points as the outer boundary's, which is
     * the rule §5.14 already follows everywhere else: `hitTest` picks a region on
     * its hole edge, and every loop has grips so a hole can be reshaped. A hole a
     * drafter can pick and drag but cannot snap to would be the odd one out.
     */
    case "region": {
      for (const loop of e.loops) for (const v of loop) push("endpoint", { x: v.x, y: v.y });
      // The area centroid, holes subtracted — see `geometricCentreOf`, which is
      // exact rather than tessellated because a region's loops carry bulges.
      const g = geometricCentreOf(e);
      if (g) push("gcenter", g);
      for (const seg of regionSegments(e)) {
        if (seg.arc) {
          push("midpoint", arcMidpoint(seg.arc));
          push("center", seg.arc.center);
        } else {
          push("midpoint", { x: (seg.a.x + seg.b.x) / 2, y: (seg.a.y + seg.b.y) / 2 });
        }
      }
      break;
    }
  }
  return out;
}

/** Closest point on the entity to `p` — the Nearest snap. */
export function nearestOn(
  e: Entity,
  p: Point,
  /** §6.10's ARRAY items, resolved by the caller — see `characteristicPoints`. */
  items?: (e: Entity) => Entity[],
  depth = 0,
): Point | null {
  switch (e.type) {
    // A point is not a curve to find the nearest point ON. It is offered by the
    // NODE snap instead, which is its own tier-2 type (§2.5) and returns the
    // position exactly rather than a foot near it.
    case "point":
      return null;
    // The perpendicular foot on the line — or a RAY's START when the point is
    // behind it, which is the same rule a segment follows at its ends and is
    // what keeps the marker on geometry that exists (§2.5).
    case "xline":
      return closestOnXLine(e, p);
    // Snapped against its plan FOOTPRINT, which is what the 2D pane draws.
    // §16.6's true 3D snapping — a vertex or an edge of the body — lives in
    // `snap3d.ts` now, because it needs the pick ray and the pane's projector,
    // and because the answer there is a point in space rather than in plan.
    /**
     * §6.10's ARRAY is nearest to whichever of its ITEMS is nearest.
     *
     * ⚠⚠ **The recorded reason for returning null here has stopped being true.**
     * It read: "an array's geometry belongs to its sources and needs the drawing
     * to resolve, which this module does not have — the same position it is in
     * for a block reference. Snapping to array ITEMS is a real loss." That was
     * correct when written. It is not now: the items arrive as a RESOLVER passed
     * by the caller, exactly as `PlotContext.arrayItems` does, so no drawing is
     * needed and the loss it records is closed.
     *
     * ⚠ The same shape as `gcenter`'s tessellation argument and `AREA`'s
     * single-path rule — a reason that was true about the code it was written
     * beside, inherited by a state that arrived later. Here the sibling that
     * arrived is `characteristicPoints`' own array case, an hour before this one.
     */
    case "array": {
      if (!items || depth >= 4) return null;
      let near: Point | null = null;
      let bestD = Infinity;
      for (const item of items(e)) {
        const q = nearestOn(item, p, items, depth + 1);
        if (!q) continue;
        const d = dist(p, q);
        if (d < bestD) {
          bestD = d;
          near = q;
        }
      }
      return near;
    }
    case "surface": {
      // ⚠ NEAREST on its rings, as a solid snaps to its plan footprint. The rings
      // are the part's real edges; the triangles' interior seams are not.
      let bestP: Point | null = null;
      let bestDist = Infinity;
      // ⚠ CLOSED, as the renderer strokes it: a ring need not repeat its first
      // point, and the closing edge is as much an edge of the part as any.
      for (const ring of surfacePlan(e)) {
        for (let i = 0; i < ring.length; i++) {
          const q = closestOnSegment(p, ring[i], ring[(i + 1) % ring.length]).point;
          const d = dist(p, q);
          if (d < bestDist) { bestDist = d; bestP = q; }
        }
      }
      return bestP;
    }
    case "solid": {
      let best: Point | null = null;
      let bestD = Infinity;
      for (const f of solidFootprint(e.at, e.rotation, e.primitive)) {
        for (let i = 0; i + 1 < f.length; i++) {
          const c = closestOnSegment(p, f[i], f[i + 1]);
          if (c.distance < bestD) {
            bestD = c.distance;
            best = c.point;
          }
        }
      }
      return best;
    }
    case "line":
      return closestOnSegment(p, e.a, e.b).point;
    case "circle": {
      const dir = normalize(sub(p, e.center));
      if (!dir) return null; // cursor exactly at centre — no unique nearest
      return add(e.center, scale(dir, e.radius));
    }
    case "arc": {
      const arc = arcOf(e);
      const ang = angleTo(arc.center, p);
      if (angleOnArc(arc, ang)) return pointAtAngle(arc.center, arc.radius, ang);
      // Off the sweep: the nearest point is whichever endpoint is closer.
      const s = arcStart(arc);
      const en = arcEnd(arc);
      return dist(p, s) <= dist(p, en) ? s : en;
    }
    // Not the radial point — on an ellipse those differ by most of a quadrant,
    // and Nearest that landed on the radial one would visibly lag the cursor.
    case "ellipse":
      return closestOnEllipse(ellipseOf(e), p);
    case "spline":
      return e.nurbs
        ? nearestOnPolyline(splinePolyline(e, 0), p)
        : closestOnSpline(splineOf(e as FitPointSpline), p);
    case "text":
    case "dimension":
    case "table":
    case "blockref":
    case "hatch":
    case "viewport":
      return null; // no curve to be nearest to

    case "polyline":
      return nearestOnSegments(e, polylineSegments(e), p);
    // §5.14: the nearest point on ANY loop, holes included. A hole's edge is as
    // much the region's boundary as its outer one, and a drafter snapping to the
    // inside of a cut-out is doing the ordinary thing.
    case "region":
      return nearestOnSegments(e, regionSegments(e), p);

    case "image":
      // ⚠⚠ No snap, and DELIBERATELY rather than unbuilt — the underlay's
      // ruling below and its reason. Snapping needs vector geometry; an image
      // is pixels, and a stand-in frame would let a drafter snap to a rectangle
      // that is not in their drawing.
      return null;

    case "underlay":
      // ⚠⚠ §7.5b, and DELIBERATELY rather than unbuilt: "a drafter cannot snap
      // to an underlay's content". Snapping needs the vector geometry — the
      // 177,015 entities per sheet the underlay exists NOT to hold — so an
      // underlay that snapped would be carrying the cost it was created to
      // avoid while looking like it had avoided it.
      //
      // ⚠ The answer to "I need to snap to that" is EXTRACT, which produces real
      // entities that snap like anything else. §2.5's machinery must not be
      // extended here "for completeness"; if that ever changes it changes
      // because someone measured a bounded subset being held.
      //
      // ⚠ Stated explicitly even though it also falls out for free — `flatten`
      // returns nothing for an underlay, so `worldSnapCandidates` already offers
      // none. An emptiness that arrives by itself must still be written down as
      // a decision, or the next reader deletes it as an oversight.
      return null;
  }
}

/**
 * Nearest point on a run of polyline/region segments.
 *
 * ⚠ `base` is spread only to satisfy `Entity` when recursing for an arc span —
 * `nearestOn` reads a circle's geometry and nothing else off it. It is passed
 * rather than fabricated so the recursion cannot pick up a different layer or
 * appearance from the entity it is answering about.
 */
function nearestOnSegments(base: Entity, segs: readonly PolySegment[], p: Point): Point | null {
  let best: Point | null = null;
  let bestD = Infinity;
  for (const seg of segs) {
    const cand = seg.arc
      ? nearestOn(
          { ...base, type: "arc", center: seg.arc.center, radius: seg.arc.radius, startAngle: seg.arc.startAngle, endAngle: seg.arc.endAngle } as Entity,
          p,
        )
      : closestOnSegment(p, seg.a, seg.b).point;
    if (!cand) continue;
    const d = dist(p, cand);
    if (d < bestD) {
      bestD = d;
      best = cand;
    }
  }
  return best;
}

/** Perpendicular foot from `from` onto the entity — the Perpendicular snap. */
export function perpendicularOn(
  e: Entity,
  from: Point,
  /** §6.10's ARRAY items, resolved by the caller — see `characteristicPoints`. */
  items?: (e: Entity) => Entity[],
  depth = 0,
): Point[] {
  switch (e.type) {
    // No curve, so no foot. See `nearestOn`.
    case "point":
      return [];
    // A construction line has one perpendicular foot, and it is the nearest
    // point — the two coincide for a straight line, which is why this is not the
    // ambiguous case a footprint is.
    case "xline":
      return [closestOnXLine(e, from)].filter((p): p is Point => p !== null);
    // Perpendicular to WHICH of a footprint's four edges is ambiguous without a
    // pick, so it is not offered rather than guessed at (§2.5's rule that a
    // marker must not lie about what it found).
    //
    // ⚠⚠ **An ARRAY was grouped here and its reason was NOT this one.** A
    // solid's footprint is genuinely ambiguous; an array's items each answer for
    // themselves exactly as they do outside one, so the nearest foot among them
    // is no more ambiguous than the nearest foot among loose geometry. Two cases
    // sharing a `return null` is not two cases sharing a reason — the same trap
    // as one catalogue key serving two sentences.
    case "surface":
      // ⚠ No perpendicular foot, as a solid offers none: a foot is dropped onto a
      // CURVE, and a surface's rings are a boundary rather than a curve to measure
      // against.
      return [];
    case "solid":
      return [];
    /**
     * §6.10's ARRAY offers EVERY foot its items offer.
     *
     * ⚠ It no longer chooses among them: the cursor decides which span a pick
     * meant, and this function has never been told the cursor. See the note on
     * `perpendicularOnSegments`.
     */
    case "array": {
      if (!items || depth >= 4) return [];
      return items(e).flatMap((item) => perpendicularOn(item, from, items, depth + 1));
    }
    /**
     * ⚠⚠ **A LINE is a SEGMENT, and this used to offer a foot on its infinite
     * extension.** Measured, identical geometry: a line (0,0)→(10,0) with the
     * pick at (50,5) offered a foot at **(50,0)** — forty units past the end, in
     * empty space with no geometry under it — while a POLYLINE of those same two
     * points returned null. Every sibling withholds: a polyline and a region do,
     * an arc withholds off its sweep, an ellipse withholds off its own, and a
     * spline is not offered at all because folding back makes the answer
     * ambiguous. §5.6 states the rule outright — "Perpendicular is withheld when
     * the foot falls outside an arc's sweep, since an endpoint is not a
     * perpendicular foot" — and §2.5 forbids a marker that lies about what it
     * found. Draft's infinite entities are XLINE and RAY, which `case "xline"`
     * answers; this one is bounded.
     *
     * ⚠ Routed through the SAME helper the polyline and region cases use, rather
     * than repeating a containment test here — which also means the
     * representability floor that keeps this working past 1e7 is stated once.
     */
    case "line":
      return perpendicularOnSegments([{ a: e.a, b: e.b, bulge: 0, arc: null }], from);
    case "circle":
    case "arc": {
      // Perpendicular to a circle means along the radius through `from`.
      const dir = normalize(sub(from, e.center));
      if (!dir) return [];
      const near = add(e.center, scale(dir, e.radius));
      if (e.type === "circle") return [near];
      const arc = arcOf(e);
      return angleOnArc(arc, angleTo(arc.center, near)) ? [near] : [];
    }
    case "spline":
      // Not offered. The perpendicular foot from a point to a spline is the
      // same solve Nearest does — but a cubic can fold back, so there are
      // often SEVERAL feet, and picking one without a pick to disambiguate
      // would put the marker on whichever the search happened to find first.
      // §2.5 forbids a marker that lies about what it found; recorded in
      // spec.md §5.8.
      return [];
    case "ellipse": {
      // Perpendicular to an ellipse is NOT along the radius — the normal only
      // passes through the centre at the four axis ends. It is the same
      // condition the Nearest solve already answers: the foot of the
      // perpendicular from a point IS the nearest point on the curve.
      const el = ellipseOf(e);
      const foot = closestOnEllipse(el, from);
      // Off the sweep, `closestOnEllipse` returns an ENDPOINT, and an endpoint is
      // not a perpendicular foot. Offering it would put a Perpendicular marker
      // somewhere the angle is not ninety degrees, which §2.5 forbids.
      return paramOnEllipse(el, closestParamOnEllipse(el, from)) ? [foot] : [];
    }
    case "text":
    case "dimension":
    case "table":
    case "blockref":
    case "hatch":
    case "viewport":
      return []; // no curve to be nearest to

    case "polyline":
      return perpendicularOnSegments(polylineSegments(e), from);
    case "region":
      return perpendicularOnSegments(regionSegments(e), from);

    case "image":
      // No curve, and deliberately no stand-in for one — as below.
      return [];

    case "underlay":
      // §7.5b's no-snap ruling, as above. There is no curve, and there is
      // deliberately no stand-in for one.
      return [];
  }
}

/**
 * EVERY perpendicular foot onto a run of polyline/region segments.
 *
 * ⚠⚠ **It used to return the ONE foot nearest `from`, and that threw away the
 * only thing the drafter had said.** A perpendicular pick means "drop a foot
 * from my previous point onto THAT edge", and the edge is named by the CURSOR —
 * the aperture is around the cursor and the entity under it is the one indicated.
 * Choosing by distance from the BASE ignores the pick entirely.
 *
 * Measured, a two-span open polyline `(0,0)→(40,0)→(40,20)` with the cursor at
 * `(20, 0.3)` over the straight run and the base at `(44,14)` beside the upright:
 * it answered `(40, 14)` — the upright's foot, **24.2 units from the cursor** —
 * and `findSnap` then discarded it for falling outside a 1.5 aperture, so the
 * drafter pointed at an edge and received **nothing at all**. Being told your
 * pick was wrong when it was right is worse than being told nothing is there.
 *
 * ⚠ **No curvature is needed**, which surprised me: two straight spans are
 * enough, so this was never about arcs and the array case merely inherited it.
 *
 * ⚠ **The fix is to stop choosing here rather than to pass the cursor down.**
 * `tangentsOn`, the function immediately beside this one at both call sites,
 * has always returned every candidate and let `findSnap` rank them by aperture
 * and distance to the cursor. This now does the same: the function that cannot
 * know the cursor stops deciding, and the one that does decide already exists.
 */
function perpendicularOnSegments(segs: readonly PolySegment[], from: Point): Point[] {
  const feet: Point[] = [];
  for (const seg of segs) {
    if (seg.arc) continue;
    const foot = perpendicularFoot(from, seg.a, seg.b);
    if (!foot) continue;
    /**
     * Must land within the span, not on its infinite extension.
     *
     * ⚠⚠ **A flat `1e-9` here silently returned ANOTHER EDGE's foot on a large
     * drawing.** `closestOnSegment` re-derives its `t` from `foot` rather than
     * from `from`, and `foot − a` is quantised once `a` is large — so a foot
     * genuinely inside the span misses its own re-projection by about one ulp of
     * the coordinates. Sweeping 120 rotations of a square with the pick at an
     * edge MIDPOINT: the correct foot was rejected 1/120 at 1e7 and 15/120 at
     * 1e7.5, with `t` never once clamped, so the clamp was never the cause.
     *
     * The harm is not the rejection. `perpendicularOn` takes the best over every
     * edge, so a region whose right edge was refused answered with a DIFFERENT
     * edge's foot — 13/120 at 1e8, wrong by exactly one side length. §2.5 forbids
     * a marker that lies about what it found, and a lost snap is an annoyance
     * where a confidently wrong one is a drafter drawing to the wrong place.
     *
     * ⚠ The reach is the SEGMENT's and the pick's, not the foot's: a foot near
     * the origin of a large drawing has small coordinates and would take a floor
     * that collapsed to `EPS` exactly where the error is largest.
     */
    const along = closestOnSegment(foot, seg.a, seg.b);
    if (dist(along.point, foot) > samePointAt(reachOfPoints(seg.a, seg.b, from))) continue;
    feet.push(foot);
  }
  return feet;
}

/**
 * Tangent points from `from` to a circle or arc — the Tangent snap.
 *
 * With `from` outside the circle there are two; inside, none. The construction is
 * the right triangle from-tangent-centre, right-angled at the tangent point, so
 * the half-angle at the centre is acos(r / |from − centre|).
 */
export function tangentsOn(
  e: Entity,
  from: Point,
  /** §6.10's ARRAY items, resolved by the caller — see `characteristicPoints`. */
  items?: (e: Entity) => Entity[],
  depth = 0,
): Point[] {
  /**
   * §6.10's ARRAY offers every tangent its ITEMS offer.
   *
   * ⚠ The last of the four snap paths to learn about arrays, after
   * `characteristicPoints`, `nearestOn` and `perpendicularOn`. An arrayed circle
   * had no tangent at all, which is the shape §14's gap 10 already settled for a
   * block reference: one entity standing for many copies of some geometry offers
   * what those copies offer.
   *
   * ⚠ No choice is made among them — every tangent is a candidate and the caller
   * ranks by aperture and cursor, exactly as this function has always behaved for
   * the two tangents of a single circle.
   */
  if (e.type === "array") {
    if (!items || depth >= 4) return [];
    return items(e).flatMap((item) => tangentsOn(item, from, items, depth + 1));
  }
  /**
   * §2.5's TANGENT is a property of a SPAN, not of an entity (Draft PM's ruling).
   *
   * ⚠⚠ **A polyline with a curved span offered NO tangent at all**, while the
   * identical arc standing alone offered two — measured with the circle as the
   * control. A snap that silently does not fire is a working snap that appears
   * broken, and `tangentsOn` was the LAST of the four snap paths still reading
   * whole entities: `characteristicPoints`, `nearestOn` and `perpendicularOn`
   * have all walked `polylineSegments`/`regionSegments` for some time.
   *
   * ⚠ **Line spans answer NOTHING, deliberately.** A tangent from an external
   * point to a straight segment is either undefined or the segment itself, and
   * neither is a snap point — offering the nearest endpoint instead would be a
   * marker quietly substituting a different point, which §2.5 forbids.
   *
   * ⚠⚠ **The cursor picks the span, and this function is never told the cursor**
   * — so it returns EVERY arc span's tangents and `findSnap` ranks them by
   * aperture and cursor distance, exactly as it already does for the two tangents
   * of a single circle. That is the same resolution `perpendicularOnSegments`
   * reached this morning: the function that cannot know the cursor stops
   * deciding, and the one that already decides needs no new argument.
   */
  if (e.type === "polyline") return tangentsOnSegments(polylineSegments(e), from);
  if (e.type === "region") return tangentsOnSegments(regionSegments(e), from);
  if (e.type !== "circle" && e.type !== "arc") return [];
  const pts = tangentsToCircle(e.center, e.radius, from);
  if (e.type === "circle") return pts;
  const arc = arcOf(e);
  return pts.filter((p) => angleOnArc(arc, angleTo(arc.center, p)));
}

/**
 * The two tangent points from `from` to a whole circle, or none when it is
 * inside or on it.
 *
 * ⚠ EXTRACTED rather than copied for the span walk below — the construction is
 * the right triangle from-tangent-centre, right-angled at the tangent point, so
 * the half-angle at the centre is `acos(r / |from − centre|)`. Two copies of that
 * are two places for it to drift, which is the argument `loopMoment` was
 * extracted on.
 */
function tangentsToCircle(centre: Point, radius: number, from: Point): Point[] {
  const d = dist(from, centre);
  if (d <= radius) return []; // inside or on: no tangent exists
  const base = angleTo(centre, from);
  const half = Math.acos(radius / d);
  return [pointAtAngle(centre, radius, base + half), pointAtAngle(centre, radius, base - half)];
}

/**
 * Every tangent point from `from` to the ARC spans of a run of segments.
 *
 * ⚠ A straight span contributes nothing — see the note on `tangentsOn`. ⚠ Each
 * arc's tangents are filtered to that arc's own SWEEP: a tangent to the circle a
 * span lies on, at an angle the span does not reach, is a point on no geometry
 * the drafter can see, which is the same rule the `arc` case applies.
 */
function tangentsOnSegments(segs: readonly PolySegment[], from: Point): Point[] {
  const out: Point[] = [];
  for (const seg of segs) {
    if (!seg.arc) continue;
    for (const p of tangentsToCircle(seg.arc.center, seg.arc.radius, from)) {
      if (angleOnArc(seg.arc, angleTo(seg.arc.center, p))) out.push(p);
    }
  }
  return out;
}

/** Half the LENGTH along a polyline — §2.5's rule, not half the vertex count. */
function midpointAlong(pts: readonly Point[]): Point | null {
  if (pts.length < 2) return null;
  let total = 0;
  for (let i = 0; i + 1 < pts.length; i++) total += dist(pts[i], pts[i + 1]);
  let want = total / 2;
  for (let i = 0; i + 1 < pts.length; i++) {
    const d = dist(pts[i], pts[i + 1]);
    if (want <= d) {
      const f = d === 0 ? 0 : want / d;
      return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * f, y: pts[i].y + (pts[i + 1].y - pts[i].y) * f };
    }
    want -= d;
  }
  return { ...pts[pts.length - 1] };
}

/** The nearest point on a polyline — the Nearest snap, for a sampled curve. */
function nearestOnPolyline(pts: readonly Point[], p: Point): Point {
  let best = pts[0] ?? p;
  let bd = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const c = closestOnSegment(p, pts[i], pts[i + 1]);
    if (c.distance < bd) {
      bd = c.distance;
      best = c.point;
    }
  }
  return { ...best };
}

/** Pairwise intersections among the candidate entities — the Intersection snap. */
function intersectionsAmong(entities: readonly Entity[]): Point[] {
  // Every PAIR, through `intersectEntities` — which keeps the exact line/arc
  // solvers and reaches for the general curve path only when one side is an
  // ellipse or a spline.
  //
  // This used to be four hand-written loops over segments and arcs, and the
  // consequence was quiet: an ellipse or a spline contributed NOTHING, so the
  // Intersection snap simply had no candidates near one and the drafter got the
  // next-best snap without being told why. Dispatching in one place is what
  // makes "which pairs are supported" a question with one answer.
  const out: Point[] = [];
  for (let i = 0; i < entities.length; i++) {
    for (let j = i + 1; j < entities.length; j++) {
      out.push(...intersectEntities(entities[i], entities[j]));
    }
  }
  return out;
}

/**
 * The settings a one-shot type OVERRIDE means: that type and nothing else
 * (spec.md §2.5).
 *
 * Shared with §16.6's 3D snapping rather than restated there — an override that
 * forced Endpoint in one pane and everything in the other would be the same
 * class of defect as the two lists of pickable request kinds.
 */
export const onlySnap = (kind: SnapKind): SnapSettings =>
  ({
    ...Object.fromEntries(Object.keys(DEFAULT_SNAPS).map((k) => [k, false])),
    [kind]: true,
  }) as SnapSettings;

export interface SnapQuery {
  /** Raw cursor position in world space. */
  cursor: Point;
  /** Aperture radius in WORLD units (caller converts from screen px). */
  aperture: number;
  /** Which types are active. */
  enabled: SnapSettings;
  /**
   * The command's previous point, when there is one. Perpendicular and Tangent
   * are only meaningful relative to it, so they are skipped without one.
   */
  basePoint?: Point | null;
  /** Restrict to a single type — a Shift+right-click override (spec.md §2.5). */
  override?: SnapKind | null;
  /**
   * Endpoints an earlier snap has landed on, for §2.5's EXTENSION.
   *
   * ⚠ **State, in an engine that has none.** Every other input here describes
   * the present cursor; this one is a memory, and it is the price of the one
   * snap type that fires where there is no geometry. It is held by the SESSION
   * and passed in rather than kept here, so `findSnap` stays a pure function of
   * its arguments — which is the same reason the acquisition rule is "a snap
   * fired" rather than "the cursor dwelled".
   */
  acquired?: readonly Acquisition[];
  /**
   * Directions the drafter has acquired by HOVERING, for §2.5's PARALLEL.
   *
   * ⚠ The same shape and the same reason as `acquired` above: state, held by the
   * pane and passed in, so `findSnap` stays a pure function of its arguments.
   * `parallel.ts` records why the acquisition is a hover rather than the
   * conventional dwell — a dwell would make this engine a function of TIME.
   */
  parallelRefs?: readonly ParallelRef[];
}

/**
 * Find the best snap near the cursor, or null.
 *
 * Candidates come from the R-tree within the aperture, so cost tracks what is
 * under the cursor rather than drawing size — this runs on every pointer move.
 */
export function findSnap(drawing: Drawing, q: SnapQuery): SnapCandidate | null {
  const { cursor, aperture } = q;
  if (aperture <= 0) return null;

  const enabled: SnapSettings = q.override ? onlySnap(q.override) : q.enabled;

  const box: Bounds = {
    minX: cursor.x - aperture,
    minY: cursor.y - aperture,
    maxX: cursor.x + aperture,
    maxY: cursor.y + aperture,
  };
  // RESOLVED, which is what makes a snap land on what a drafter can see rather
  // than on what an entity happens to store (§8.8, §16.1): an annotative label
  // at the scale it is drawn, and geometry off the world plane as its plan
  // PROJECTION. Snapping to the stored coordinates of a tilted circle would put
  // the marker somewhere the circle is not.
  //
  // The point that comes back is therefore a PLAN point, and the session drops
  // it onto the current construction plane — which is exactly the rule that has
  // always governed elevation: snapping to a line at Z = 30 while drafting at
  // Z = 0 gives a point at Z = 0 under it.
  const near = drawing.queryVisible(box).map((e) => drawing.displayed(e));

  const candidates: SnapCandidate[] = [];

  // §2.5's EXTENSION, computed BEFORE the empty-neighbourhood early-out below —
  // which is the whole difference between this type and every other one. An
  // extension point is out in space where the R-tree finds nothing, so a
  // `near.length` check ahead of it would make the feature unreachable by
  // construction. (It was, for exactly that reason, until this note existed.)
  if (enabled.extension && q.acquired?.length) {
    for (const a of q.acquired) {
      const source = drawing.get(a.entityId);
      // Resolved like everything else that measures an entity (§8.8, §16.1), so
      // an extension leaves an annotative label or a tilted curve from where it
      // is DRAWN rather than from where it is stored.
      const p = source && drawing.visible(source)
        ? extensionPoint(drawing.displayed(source), a.at, cursor)
        : null;
      if (p) candidates.push({ point: p, kind: "extension", entityId: a.entityId });
    }
  }

  /**
   * §2.5's PARALLEL, and it is here for EXTENSION's reason rather than beside the
   * per-entity solvers below.
   *
   * ⚠⚠ It fires along a track through the base point, which is nowhere near any
   * entity — so the R-tree finds nothing and the `near.length` check on the next
   * line would make it unreachable by construction. That is exactly what happened
   * to Extension until the comment above existed; this is the same trap, two
   * types later, and the fix is to be computed before the early-out rather than
   * after it.
   *
   * ⚠ Per REFERENCE, not per entity: the reference was resolved to a direction at
   * the moment of hover, and the entity it came from may be far off screen by the
   * time the drafter is using it.
   */
  if (enabled.parallel && q.basePoint && q.parallelRefs?.length) {
    for (const r of q.parallelRefs) {
      const p = parallelPoint(q.basePoint, r.dir, cursor);
      if (p) candidates.push({ point: p, kind: "parallel", entityId: r.entityId });
    }
  }

  if (!near.length && !candidates.length) return null;

  /**
   * §6.10's ARRAY items, for the three consumers below.
   *
   * ⚠ Named once rather than repeated per call: three copies of one lambda is
   * three places for them to disagree about what an array resolves to, and the
   * whole defect being fixed here was two of these three answering differently.
   */
  const itemsOf = (x: Entity): Entity[] => (x.type === "array" ? drawing.arrayItems(x) : []);

  for (const e of near) {
    candidates.push(...characteristicPoints(e, enabled, (id) => drawing.block(id), 0, itemsOf));

    if (enabled.nearest) {
      const p = nearestOn(e, cursor, itemsOf);
      if (p) candidates.push({ point: p, kind: "nearest", entityId: e.id });
    }
    if (enabled.perpendicular && q.basePoint) {
      // ⚠ EVERY foot, ranked below by aperture and distance to the CURSOR —
      // the same shape as the tangent branch directly beneath, and the reason
      // is the same: the cursor names which edge the drafter meant.
      for (const p of perpendicularOn(e, q.basePoint, itemsOf)) {
        candidates.push({ point: p, kind: "perpendicular", entityId: e.id });
      }
    }
    if (enabled.tangent && q.basePoint) {
      for (const p of tangentsOn(e, q.basePoint, itemsOf)) {
        candidates.push({ point: p, kind: "tangent", entityId: e.id });
      }
    }
  }

  if (enabled.intersection) {
    for (const p of intersectionsAmong(near)) {
      candidates.push({ point: p, kind: "intersection" });
    }
  }

  // Only candidates the cursor is actually near, then priority tier, then
  // distance within the tier.
  let best: SnapCandidate | null = null;
  let bestKey = [Infinity, Infinity];
  for (const c of candidates) {
    const d = dist(cursor, c.point);
    if (d > aperture) continue;
    const key = [PRIORITY[c.kind], d];
    if (key[0] < bestKey[0] || (key[0] === bestKey[0] && key[1] < bestKey[1])) {
      best = c;
      bestKey = key;
    }
  }
  return best;
}

/**
 * Human-readable label for the snap tooltip, and for the Shift+right-click
 * override menu.
 *
 * ⚠⚠ **THIS WAS A THIRD COPY, and it is the one a drafter reads MOST.**
 * `snapCatalog.ts`'s header says *"there were two lists and they had already
 * drifted"* — it merged `OSNAPS`' list and the settings panel's. This one
 * survived that consolidation because it is in a different file with a
 * different name, and it feeds the **canvas marker**: the amber word beside the
 * cursor, seen on every single point a drafter picks.
 *
 * It had drifted too, in ENGLISH: this table said *"Apparent Intersection"*
 * where the catalogue says *"Apparent intersection"*. Nothing was broken enough
 * to notice — the same sentence `snapCatalog.ts` writes about its own pair.
 *
 * ⚠ Found by starting the app in French and hovering an endpoint: the settings
 * panel said *Extrémité* and the marker said *Endpoint*. **A fix named for the
 * lists it merged reads as complete.**
 *
 * ⚠ Resolved at CALL time, which it already was — the object literal was rebuilt
 * per call. A module-level table of `t(...)` results would have frozen at import.
 *
 * ⚠ DISPLAY only. The snap's identity is its `kind`, and the word a drafter
 * TYPES at a prompt comes from `keywordFor`, which stays canonical — translating
 * this must not reach either.
 */
export const snapLabel = (kind: SnapKind): string => t(`snap.${kind}.label` as StringKey);

export { isZero, pt };
