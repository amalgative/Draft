import {
  canonicalNormal,
  cross3,
  dot3,
  isWorldNormal,
  normalize3,
  place,
  planeFrame,
  unplace,
  type PlaneFrame,
  WORLD_NORMAL,
  type Point3,
} from "./plane";
import { angleTo, dist, isZero, rotate, sub, type Point, readableAngle } from "./vec";
import { arcEnd, arcStart } from "./arc";
import { transformEllipse } from "./ellipse";
import {
  arcOf,
  ellipseOf,
  isOnWorldPlane,
  normalOf,
  type DimensionEntity,
  type HatchEntity,
  type Entity,
  type SolidEntity,
  type SurfaceEntity,
  type SplineEntity,
  type SplineNurbs,
} from "../scene/entity";
import {
  placePagePoint,
  placementFromAxes,
  type UnderlayEntityFields,
} from "../scene/underlay";
import type { SurfaceFace } from "../scene/surface";
import {
  isUpright,
  NO_TILT,
  scalePrimitive,
  tiltAbout,
  tiltOfAxes,
  tiltThen,
  type ChamferParams,
  type FilletParams,
  type MeshCache,
  type Quaternion,
  type SolidPrimitive,
} from "../scene/solid";
import { chamferFaceSet, mirroredChamferSelection } from "../scene/chamfer";

/**
 * Entity transforms for the modify commands (spec.md §6.2–§6.5).
 *
 * Pure functions producing new entities — nothing mutates in place, so a command
 * can hand `before` and `after` arrays straight to ModifyEntitiesCommand.
 *
 * Arcs carry the subtlety throughout, because they are stored ALWAYS CCW:
 * rotation and uniform scale preserve orientation and so only shift parameters,
 * but reflection REVERSES it, which means swapping the endpoints rather than
 * reflecting each in place.
 */

/**
 * Apply a point map to every defining point of a dimension.
 *
 * A dimension is a set of points plus a style reference, so every transform is
 * the same walk — and doing it in one place is what stops MOVE, ROTATE, SCALE and
 * MIRROR each forgetting a different field.
 *
 * `measurement` is deliberately NOT recomputed here: it is a cache the
 * associativity pass owns (plan.md §3.10), and a transform that wrote it would be
 * a second source of truth that can disagree.
 */
function mapDimensionPoints(e: DimensionEntity, f: (p: Point) => Point): DimensionEntity {
  return {
    ...e,
    origin1: f(e.origin1),
    origin2: f(e.origin2),
    linePoint: f(e.linePoint),
    ...(e.vertex ? { vertex: f(e.vertex) } : {}),
    // The cached box no longer describes the moved entity; dropping it is
    // correct — bounds fall back to the defining points until the next recompute.
    cachedBounds: undefined,
    // The text grip's cache, dropped for the same reason. ⚠ `textAlong` is NOT
    // mapped: it is a fraction of the dimension's own line, which every one of
    // these maps carries with it (see the field).
    cachedTextAt: undefined,
  };
}

/**
 * The `pickPoint` patch for a transform that maps every point of a hatch.
 *
 * ⛔⛔ **No transform carried a pick-point hatch's CLICK until 2026-10-30.**
 * §7.6's pick-point hatch stores the click and re-runs its search from it
 * whenever anything near it changes, so the click is the one field that SAYS
 * where the hatch is. MOVE, COPY, ROTATE, SCALE and MIRROR mapped the loops and
 * the pattern and left the click behind. Measured: a COPY of a hatched room
 * filled the ORIGINAL room again, because the copy searched from the original
 * click; and after any of the others the fill stopped following its room — push
 * a wall out and the search, starting outside the room, found nothing and kept
 * the old outline. ALIGN, 3DMOVE and the grip modes go through these same
 * functions, so they were wrong the same way.
 *
 * ⚠ Absent stays absent: a hatch made from SELECTED boundaries has no click,
 * and must not grow one.
 */
function hatchPickPoint(e: HatchEntity, f: (p: Point) => Point): { pickPoint?: Point } {
  return e.pickPoint ? { pickPoint: f(e.pickPoint) } : {};
}

/**
 * The `nurbs` patch for a transform that maps every point of a spline.
 *
 * ⚠⚠ **Without this, MOVE, ROTATE, SCALE, MIRROR and STRETCH did NOTHING to an
 * imported curve.** `SplineEntity.nurbs` says it plainly — *"when `nurbs` is
 * set, it IS the curve and nothing derives geometry from `points`"* — so the
 * four cases below, which mapped `points` alone, were moving a field no geometry
 * path reads. **Measured by flattening before and after: the curve moved 0.000
 * for all five.**
 *
 * ⚠ **`points` moving is exactly what hid it.** The entity changed, so undo had
 * something to undo and nothing looked inert; the selection box did not move
 * because `entityBounds` reads `nurbs`. It failed as *"that object ignored me"*.
 *
 * ⚠ Both lists are mapped, not just the controls: `points` is documented as a
 * forward-compatibility courtesy — the sampled polyline an older build would
 * draw — so leaving it behind would make a moved curve draw in its old place
 * there. Knots and weights are invariant under everything here; a knot vector is
 * a parameterisation and a weight is a ratio.
 *
 * ⚠ Shaped after `project.ts`, which has mapped `nurbs.controls` since it
 * landed. The pattern did not need inventing — only applying.
 */
const nurbsUnder = (
  e: SplineEntity,
  f: (p: Point) => Point,
): { nurbs?: SplineNurbs } =>
  e.nurbs ? { nurbs: { ...e.nurbs, controls: e.nurbs.controls.map(f) } } : {};

export function translateEntity(e: Entity, dx: number, dy: number): Entity {
  switch (e.type) {
    case "point":
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };
    // A construction line moves by its through point; the direction is what
    // "translate" leaves alone (spec.md §5.9).
    case "xline":
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };
    // A solid moves by its base point; its parameters are local and untouched.
      case "surface":
        // Moves by its placement, as a solid does. ⚠ The FACES are in the
        // surface's own frame and never move — a translation that rewrote 11,236
        // stored coordinates would lose the file's exact numbers to rounding.
        return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };
    case "solid":
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };
    // An array moves by its base point too, and by its POLAR CENTRE with it: the
    // centre is a world position, so an array left pointing at where its centre
    // used to be would swing round as soon as anything touched it. Placements are
    // offsets and are unchanged; the path of a path array is a separate object
    // that moves on its own, which is what not consuming it means.
    case "array":
      return {
        ...e,
        at: { x: e.at.x + dx, y: e.at.y + dy },
        params:
          e.params.kind === "polar"
            ? { ...e.params, centre: { x: e.params.centre.x + dx, y: e.params.centre.y + dy } }
            : e.params,
      };
    case "line":
      return { ...e, a: { x: e.a.x + dx, y: e.a.y + dy }, b: { x: e.b.x + dx, y: e.b.y + dy } };
    case "spline": {
      // ⚠ BOTH the control net and the fit points. The comment here used to read
      // "only the points move — the curve is derived from them, so it follows",
      // which was true until `nurbs` landed and stopped being true without
      // anybody editing this line. The tangents are DIRECTIONS and a translation
      // does not turn anything.
      const t = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });
      return { ...e, points: e.points.map(t), ...nurbsUnder(e, t) };
    }
    // The major axis is a VECTOR from the centre and the parameters are relative
    // to it, so a translation touches neither — which is the payoff for storing
    // an axis vector rather than a length and a tilt angle.
    case "ellipse":
      return { ...e, center: { x: e.center.x + dx, y: e.center.y + dy } };
    case "circle":
    case "arc":
      return { ...e, center: { x: e.center.x + dx, y: e.center.y + dy } };
    case "polyline":
      return {
        ...e,
        vertices: e.vertices.map((v) => ({ x: v.x + dx, y: v.y + dy, bulge: v.bulge })),
      };
    // §5.14: the same map over every loop, holes included. A region whose outer
    // boundary moved and whose holes did not would be a different area.
    case "region":
      return {
        ...e,
        loops: e.loops.map((loop) =>
          loop.map((v) => ({ x: v.x + dx, y: v.y + dy, bulge: v.bulge })),
        ),
      };
    case "text":
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };
    case "table":
      // Everything else about a table is measured from `at` in its own frame, so
      // moving the anchor moves the whole grid and there is nothing else to
      // touch — the cached heights are lengths, not positions.
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };
    case "blockref":
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy }, cachedBounds: undefined };

    case "image":
      // Only the insertion point: `u` and `v` are the placement's linear part
      // and a translation does not touch it, and the clip is in the image's own
      // normalised space so it rides along untold.
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };

    case "underlay":
      // Only the insertion point. The page's size, rotation, scale and clip are
      // all expressed relative to it, so a move is one addition — the same
      // property that lets a block reference carry its clip without being told.
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };
    case "viewport":
      return { ...e, center: { x: e.center.x + dx, y: e.center.y + dy } };
    case "hatch":
      // The cached loops move with it. They will be re-derived from the boundary
      // on the next associativity pass anyway, but moving them keeps the hatch
      // drawn in the right place in the meantime — including for a hatch whose
      // boundary is gone and which has nothing left to re-derive from.
      //
      // ⚠⚠ **And the CLICK moves too** — see `hatchPickPoint`.
      return {
        ...e,
        patternOrigin: { x: e.patternOrigin.x + dx, y: e.patternOrigin.y + dy },
        loops: e.loops.map((l) => l.map((p) => ({ x: p.x + dx, y: p.y + dy }))),
        ...hatchPickPoint(e, (p) => ({ x: p.x + dx, y: p.y + dy })),
      };
    case "dimension":
      return mapDimensionPoints(e, (p) => ({ x: p.x + dx, y: p.y + dy }));
  }
}

/** Rotate about `origin` by `angle` radians, CCW positive (spec.md §6.3). */
export function rotateEntity(e: Entity, origin: Point, angle: number): Entity {
  switch (e.type) {
    // The position turns and nothing else does: §5.7's symbol is drawn from a
    // drawing-wide setting, so there is no orientation on the entity for a
    // rotation to reach. A rotated cross is still the same cross.
    case "point":
      return { ...e, at: rotate(e.at, origin, angle) };
    // BOTH parts turn: the through point about the origin, and the direction
    // about ITSELF. Turning the point alone would slide an infinite line round
    // the pivot while it stubbornly kept its original bearing.
    case "xline":
      return {
        ...e,
        at: rotate(e.at, origin, angle),
        dir: rotate(e.dir, { x: 0, y: 0 }, angle),
      };
    // Both parts rotate: the base point about the origin, and the solid's OWN
    // rotation by the same angle. Moving the point alone would slide the box
    // around the origin while it stubbornly kept facing its original way.
    case "array": {
      // The base point turns about the origin, and the array's own ORIENTATION
      // turns with it — a grid that moved without turning would slide round the
      // origin while stubbornly keeping its original bearing. Which field holds
      // that orientation differs by type, and a path array has none: it follows
      // its path, and the path turns on its own.
      const at = rotate(e.at, origin, angle);
      if (e.params.kind === "rectangular") {
        return { ...e, at, params: { ...e.params, angle: e.params.angle + angle } };
      }
      if (e.params.kind === "polar") {
        return { ...e, at, params: { ...e.params, centre: rotate(e.params.centre, origin, angle) } };
      }
      return { ...e, at };
    }
    case "surface":
    case "solid":
      // An UPRIGHT solid turns by its own plan bearing, which is what
      // `rotation` is. A TILTED one cannot: `rotation` is applied BEFORE the
      // tilt, so adding to it turns the body about an axis that has since been
      // tipped somewhere else. Composing the tilt with a world-Z rotation is the
      // same operation for an upright body and the right one for a tilted body,
      // and the branch keeps the simple case reading simply.
      //
      // ⚠ A SURFACE is placed by the same frame (`surfaceWorldLoops`), so it
      // takes the same rule — it has carried a tilt since the ruling of
      // 2026-10-06, and a plan bearing alone turned a tilted one about its
      // tipped local Z, exactly as it would a tilted solid.
      return isUpright(e.tilt)
        ? { ...e, at: rotate(e.at, origin, angle), rotation: e.rotation + angle }
        : {
            ...e,
            at: rotate(e.at, origin, angle),
            tilt: tiltThen(e.tilt as Quaternion, tiltAbout({ x: 0, y: 0, z: 1 }, angle)),
          };
    case "line":
      return { ...e, a: rotate(e.a, origin, angle), b: rotate(e.b, origin, angle) };
    case "circle":
      return { ...e, center: rotate(e.center, origin, angle) };
    case "arc":
      // Rotation preserves orientation, so the CCW sweep is unchanged and the
      // start/end angles simply shift with it.
      return {
        ...e,
        center: rotate(e.center, origin, angle),
        startAngle: e.startAngle + angle,
        endAngle: e.endAngle + angle,
      };
    case "spline":
      // Points turn about the pivot; the held tangents are DIRECTIONS and turn
      // by the same angle without picking up the pivot's offset.
      return {
        ...e,
        points: e.points.map((p) => rotate(p, origin, angle)),
        ...nurbsUnder(e, (p) => rotate(p, origin, angle)),
        ...(e.startTangent === undefined ? {} : { startTangent: e.startTangent + angle }),
        ...(e.endTangent === undefined ? {} : { endTangent: e.endTangent + angle }),
      };
    case "ellipse":
      // The axis vector turns about the ORIGIN, not about `origin` — it is a
      // direction, not a position. The parameters are unchanged for the same
      // reason bulges are: they are measured against the axis, which turned
      // with the shape.
      return {
        ...e,
        center: rotate(e.center, origin, angle),
        major: rotate(e.major, { x: 0, y: 0 }, angle),
      };
    case "polyline":
      return {
        ...e,
        // Bulges are unchanged: they encode sweep relative to their own chord,
        // which rotates with the geometry.
        vertices: e.vertices.map((v) => {
          const r = rotate(v, origin, angle);
          return { x: r.x, y: r.y, bulge: v.bulge };
        }),
      };
    case "region":
      return {
        ...e,
        loops: e.loops.map((loop) =>
          loop.map((v) => {
            const r = rotate(v, origin, angle);
            return { x: r.x, y: r.y, bulge: v.bulge };
          }),
        ),
      };
    case "text":
      // Both the insertion point AND the text's own rotation turn.
      return { ...e, at: rotate(e.at, origin, angle), rotation: e.rotation + angle };

    case "table":
      // Text's rule exactly: the anchor turns and so does the frame everything
      // is laid out in, which is what keeps a rotated table a table rather than
      // a sheared one.
      return { ...e, at: rotate(e.at, origin, angle), rotation: e.rotation + angle };

    case "viewport":
      // Only the window MOVES. A rotated viewport would need a rotated view of
      // the model, which is a view twist — a separate property this build does
      // not carry, so rotating one keeps it axis-aligned rather than pretending.
      return { ...e, center: rotate(e.center, origin, angle) };

    case "hatch":
      return {
        ...e,
        patternOrigin: rotate(e.patternOrigin, origin, angle),
        // The pattern turns WITH the region, so a rotated detail keeps its
        // hatching at the same angle relative to the geometry.
        patternAngle: e.patternAngle + angle,
        ...(e.gradient ? { gradient: { ...e.gradient, angle: e.gradient.angle + angle } } : {}),
        loops: e.loops.map((l) => l.map((p) => rotate(p, origin, angle))),
        ...hatchPickPoint(e, (p) => rotate(p, origin, angle)),
      };

    case "blockref":
      // Both the insertion point and the reference's own rotation turn — the
      // half-done version leaves a rotated symbol still standing upright.
      return {
        ...e,
        at: rotate(e.at, origin, angle),
        rotation: e.rotation + angle,
        cachedBounds: undefined,
      };

    case "image":
      // ⚠ The corner as a POINT and the two edges as VECTORS — a vector turns
      // about the origin rather than about `origin`, which is the whole
      // difference between rotating a placement and translating it as well.
      return {
        ...e,
        at: rotate(e.at, origin, angle),
        u: rotate(e.u, { x: 0, y: 0 }, angle),
        v: rotate(e.v, { x: 0, y: 0 }, angle),
      };

    case "underlay":
      // The same two halves as a block reference's, and the same half-done
      // failure if only one is applied: the page would orbit the origin while
      // staying square to the world.
      return { ...e, at: rotate(e.at, origin, angle), rotation: e.rotation + angle };

    case "dimension": {
      const turned = mapDimensionPoints(e, (p) => rotate(p, origin, angle));
      // A LINEAR dimension's axis is world-locked, so rotating one by anything
      // other than a right angle would leave it measuring an X delta across a
      // sloped span. Converting to `aligned` keeps it measuring the same thing it
      // measured before the rotation, which is what the drafter asked for.
      // An ORDINATE (§8.9) is world-axis-locked in exactly the same way, so it
      // takes the same quarter-turn swap — an X ordinate turned a right angle is
      // a Y ordinate of the turned geometry, and that is simply true.
      if (e.dimType !== "linear" && e.dimType !== "ordinate") return turned;
      const quarter = Math.abs(((angle / (Math.PI / 2)) % 1)) < 1e-9;
      if (quarter) {
        const flips = Math.round(angle / (Math.PI / 2)) % 2 !== 0;
        return flips
          ? { ...turned, axis: e.axis === "vertical" ? "horizontal" : "vertical" }
          : turned;
      }
      // Only a LINEAR dimension has an aligned form to become. There is no
      // aligned ordinate — an ordinate names a world axis, and a coordinate
      // measured along a direction that is not one is not a thing §8.9 defines.
      // So an ordinate turned off the axes keeps measuring the WORLD ordinate of
      // its rotated feature from its rotated datum, which is a true statement
      // about the turned drawing rather than the old number preserved. Recorded
      // in §8.9 rather than left to be discovered.
      if (e.dimType === "ordinate") return turned;
      return { ...turned, dimType: "aligned" as const };
    }
  }
}

/**
 * Uniform scale about `origin` (spec.md §6.4). X and Y factors are always equal.
 *
 * `factor` must be positive; the commands reject zero and negative values, so
 * this never has to reason about a reflection disguised as a scale.
 */
export function scaleEntity(e: Entity, origin: Point, factor: number): Entity {
  const sp = (p: Point): Point => ({
    x: origin.x + (p.x - origin.x) * factor,
    y: origin.y + (p.y - origin.y) * factor,
  });
  switch (e.type) {
    // Only the position. A point has no size to scale — §5.7 gives it none, and
    // the symbol's size is `PDSIZE`, which belongs to the drawing.
    case "point":
      return { ...e, at: sp(e.at) };
    // The through point scales; the DIRECTION does not, because a direction has
    // no length to scale. A ray scaled about a distant origin therefore moves
    // and keeps its bearing, which is what scaling a half-line means.
    case "xline":
      return { ...e, at: sp(e.at) };
    case "array": {
      // Every LENGTH scales and no ANGLE does: the spacings and the polar centre
      // are distances, while the fill angle, the item count and the grid bearing
      // are not. A path array's spacing scales for the same reason, and its
      // divide COUNT does not — five posts stay five posts on a path three times
      // longer, which is what dividing a path means.
      const params = e.params;
      return {
        ...e,
        at: sp(e.at),
        params:
          params.kind === "rectangular"
            ? {
                ...params,
                columnSpacing: params.columnSpacing * factor,
                rowSpacing: params.rowSpacing * factor,
              }
            : params.kind === "polar"
              ? { ...params, centre: sp(params.centre) }
              : params.rule.kind === "measure"
                ? { ...params, rule: { ...params.rule, spacing: params.rule.spacing * factor } }
                : params,
      };
    }
    // Uniform, so every dimension scales — INCLUDING the height, which is the
    // one a purely 2D reading would forget. A box scaled 2x in plan but not in
    // height is not the same box.
      case "surface":
        // ⚠⚠ ONLY THE PLACEMENT SCALES, and that is a REFUSAL in disguise worth
        // stating: a surface's faces are the file's exact geometry — a cylinder
        // of a stated radius — and scaling them would make the stored radius
        // disagree with the stored triangles. Moving the whole thing is honest;
        // resizing it needs a decision nobody has made. See `refusesVolume` for
        // the same principle where it is enforced rather than deferred.
        return { ...e, at: sp(e.at) };
    case "solid":
      return {
        ...e,
        at: sp(e.at),
        primitive: scalePrimitive(e.primitive, factor),
      };
    // Elevation is deliberately NOT scaled. It is a POSITION in Z, and the
    // scale origin is a 2D point with no Z component, so there is no defined
    // centre to scale it about. Height is a DIMENSION and does scale. Guessing
    // z = 0 as the centre would silently move every raised solid in a drawing
    // whenever someone scaled it.
    case "line":
      return { ...e, a: sp(e.a), b: sp(e.b) };
    case "circle":
      return { ...e, center: sp(e.center), radius: e.radius * factor };
    case "arc":
      // Angles are invariant under a positive uniform scale.
      return { ...e, center: sp(e.center), radius: e.radius * factor };
    case "spline":
      // A uniform scale leaves every ANGLE alone, so the tangents are carried
      // across untouched — the same reason an arc's angles are. ⚠ Weights are
      // ratios and knots a parameterisation, so a scale touches neither.
      return { ...e, points: e.points.map(sp), ...nurbsUnder(e, sp) };
    case "ellipse":
      // The RATIO is invariant — that is what makes this a uniform scale — and
      // so are the parameters. Only the axis length changes.
      return { ...e, center: sp(e.center), major: { x: e.major.x * factor, y: e.major.y * factor } };
    case "polyline":
      return {
        ...e,
        // Bulge is a ratio (tan of a quarter of the sweep), so it is scale-invariant.
        vertices: e.vertices.map((v) => {
          const q = sp(v);
          return { x: q.x, y: q.y, bulge: v.bulge };
        }),
        width: e.width === undefined ? undefined : e.width * factor,
      };
    case "region":
      return {
        ...e,
        loops: e.loops.map((loop) =>
          loop.map((v) => {
            const q = sp(v);
            return { x: q.x, y: q.y, bulge: v.bulge };
          }),
        ),
      };
    case "viewport":
      // The window grows; the view scale does NOT, so a bigger window simply
      // shows more of the model at the same plotted scale. Scaling the view with
      // it would silently change what the sheet plots at.
      return { ...e, center: sp(e.center), width: e.width * factor, height: e.height * factor };

    case "hatch":
      // The pattern scales with the region, so hatch density stays constant
      // relative to the geometry rather than getting denser as it grows.
      return {
        ...e,
        patternOrigin: sp(e.patternOrigin),
        patternScale: e.patternScale * factor,
        loops: e.loops.map((l) => l.map((p) => sp(p))),
        ...hatchPickPoint(e, sp),
      };

    case "blockref":
      // The reference's own scale multiplies: scaling an inserted symbol by 2
      // makes it twice as big, whatever it was inserted at.
      return {
      ...e,
      at: sp(e.at),
      // ⚠ BOTH axes by the same factor — SCALE is uniform even where the
      // reference is not, so a mirrored block stays mirrored when it is enlarged.
      scale: { x: e.scale.x * factor, y: e.scale.y * factor },
      cachedBounds: undefined,
    };

    case "image":
      // ⚠ The edges multiply and the corner maps. The DEFINITION's pixel size is
      // untouched — it is a fact about the file, and scaling a drawing must not
      // rewrite how many pixels a photograph has.
      return {
        ...e,
        at: sp(e.at),
        u: { x: e.u.x * factor, y: e.u.y * factor },
        v: { x: e.v.x * factor, y: e.v.y * factor },
      };

    case "underlay":
      // Multiplies, like a block reference's. `size` is the page's own extent in
      // page units and is a FACT about the file, so it is never touched here —
      // scaling a drawing must not rewrite what the PDF measures.
      return { ...e, at: sp(e.at), scale: e.scale * factor };

    case "dimension":
      // The points scale; the style (text height, arrow size) does not, because it
      // is annotation and belongs to the sheet rather than the model. The
      // measurement changes, and the recompute pass is what updates it.
      return mapDimensionPoints(e, sp);

    case "text":
      // Height scales with the geometry; a wrap width is a world length so it
      // scales too. Rotation is unaffected by a uniform scale.
      return {
        ...e,
        at: sp(e.at),
        height: e.height * factor,
        ...(e.wrapWidth === undefined ? {} : { wrapWidth: e.wrapWidth * factor }),
      };

    case "table":
      // ⚠ **The GRID scales and the TEXT does not**, which follows the DIMENSION
      // above rather than the text beside it — and the two precedents genuinely
      // disagree, so which one applies is a decision rather than a lookup. A
      // table's text heights live in its STYLE (spec.md §8.12), and a style's
      // sizes "belong to the sheet rather than the model", which is the sentence
      // the dimension case is built on.
      //
      // ⚠ **Which is why the per-cell height OVERRIDES do not scale either**,
      // though they sit on the entity where scaling them would be easy. They are
      // text heights, and a scale that grew the overridden cells' text while
      // leaving every other cell's alone would make the same table scale two
      // ways. One rule, wherever the number is stored.
      return {
        ...e,
        at: sp(e.at),
        colWidths: e.colWidths.map((w) => w * factor),
        rowHeights: e.rowHeights.map((h) => h * factor),
        ...(e.drawnHeights ? { drawnHeights: e.drawnHeights.map((h) => h * factor) } : {}),
      };
  }
}

/** Reflect a single point across the line through a1→a2. */
export function reflectPoint(p: Point, a1: Point, a2: Point): Point {
  const d = sub(a2, a1);
  const len2 = d.x * d.x + d.y * d.y;
  if (isZero(len2)) return { ...p };
  // Project onto the axis, then step the same distance through it again.
  const t = ((p.x - a1.x) * d.x + (p.y - a1.y) * d.y) / len2;
  const foot = { x: a1.x + d.x * t, y: a1.y + d.y * t };
  return { x: 2 * foot.x - p.x, y: 2 * foot.y - p.y };
}

/**
 * A tilt reflected in the VERTICAL plane through a mirror axis.
 *
 * `M·R·M⁻¹` is the rotation about the reflected axis by the negated angle, which
 * for a unit quaternion is exactly this: reflect the vector part in the plane,
 * negate it, and keep the scalar. The plane is vertical because §6.5's mirror
 * axis lies in the construction plane, so its normal has no Z.
 */
function reflectTilt(tilt: Quaternion | undefined, axisAngle: number): Quaternion | undefined {
  if (isUpright(tilt)) return tilt;
  const q = tilt as Quaternion;
  const nx = -Math.sin(axisAngle);
  const ny = Math.cos(axisAngle);
  const d = 2 * (q.x * nx + q.y * ny);
  return { x: -(q.x - d * nx), y: -(q.y - d * ny), z: -q.z, w: q.w };
}

/**
 * A surface's faces reflected in its OWN local Y — what `mirrorPrimitive` does
 * to a solid's local geometry, and for the same reason: `at`, `rotation` and
 * `tilt` place the faces exactly as they place a solid's.
 *
 * ⚠ The mesh is flipped with its winding reversed (`mirrorMesh`); the rings are
 * flipped AND reversed, so each keeps its sense — an outer ring and a hole stay
 * told apart the way they were read.
 */
function mirrorSurfaceFaces(faces: readonly SurfaceFace[]): SurfaceFace[] {
  return faces.map((f) => ({
    ...f,
    mesh: mirrorMesh(f.mesh),
    rings: f.rings.map((ring) => ring.map((q) => ({ x: q.x, y: -q.y, z: q.z })).reverse()),
  }));
}

/** A loop flipped in local Y. */
const flipLoopY = (loop: readonly Point[]): Point[] => loop.map((q) => ({ x: q.x, y: -q.y }));

/** An angle in [0, 2π), or undefined for exactly 0 — the sparse form a stored angle takes. */
const sparseAngle = (a: number): number | undefined => {
  const r = a % (2 * Math.PI);
  const n = r < 0 ? r + 2 * Math.PI : r;
  return n === 0 ? undefined : n;
};

/**
 * A stored MESH reflected in local Y: every vertex flipped AND every triangle
 * turned back round.
 *
 * A mesh is chiral, and it is the one cache that cannot right itself. Every
 * other cache is re-wound where it is read — `ringOf` normalises an extrusion's
 * loop, `loftLoops` a loft's sections — because an outline has a winding that
 * can be recomputed from its own area. A triangle's cannot: flipping the
 * vertices reflects the body and inverts every normal with it, so each
 * triangle has to be turned back round here. Without it a mirrored mesh body
 * is lit from within, and its signed volume goes negative while the wireframe
 * looks perfect.
 */
function mirrorMesh(m: MeshCache): MeshCache {
  const verts = m.verts.slice();
  for (let i = 1; i < verts.length; i += 3) verts[i] = -verts[i];
  const tris = m.tris.slice();
  for (let i = 0; i + 2 < tris.length; i += 3) {
    [tris[i + 1], tris[i + 2]] = [tris[i + 2], tris[i + 1]];
  }
  return { verts, tris };
}

/**
 * A solid's primitive, reflected in its OWN local frame — and whether that
 * reflection was in local X rather than local Y, which the caller pays for with
 * half a turn of `rotation` (`R(θ)·Fy = R(θ+π)·Fx`).
 *
 * ⚠⚠ **Exhaustive, and that is the point of it being a function.** MIRROR
 * flipped an extrusion's loop and a boolean's mesh and nothing else, so a
 * FILLET, a CHAMFER and an IMPORTED body — three more meshes — came out of a
 * mirror as the original turned round: right-looking on anything symmetric,
 * keeping its handedness on anything that is not. A kind added to
 * `SolidPrimitive` is a compile error here rather than a fourth.
 *
 * The kinds returned unchanged are symmetric in local Y, so their parameters
 * already describe their own reflection: a box, a wedge (centred on its width,
 * sloping along its length), the bodies of revolution about local Z, and a
 * revolution about local X — every plane through its axis is a mirror of it.
 */
export function mirrorPrimitive(p: SolidPrimitive): { primitive: SolidPrimitive; halfTurn: boolean } {
  const same = { primitive: p, halfTurn: false };
  switch (p.kind) {
    case "box":
    case "cylinder":
    case "cone":
    case "wedge":
    case "sphere":
    case "torus":
    case "revolution":
      return same;

    case "pyramid":
      // ⚠ The base polygon has a vertex on local +Y (`polygonLoop`), so it is
      // symmetric in local X always and in local Y only when it has an EVEN
      // number of sides. Flipped in Y, a five-sided pyramid comes out turned a
      // tenth of a turn — every vertex where an edge's midpoint should be, and
      // nothing a parameter could say about it. Flipped in X it is itself, and
      // the half turn puts the frame back the right way round.
      //
      // ⚠ `polygonLoop`'s own rounding, so the parity is the one that is drawn.
      return Math.max(3, Math.round(p.sides)) % 2 === 1 ? { primitive: p, halfTurn: true } : same;

    case "extrusion":
      // An extrusion's cached section is CHIRAL, and `rotation` cannot express
      // a reflection — so reflecting the frame alone leaves a mirrored L-shape
      // still facing its original way. The regenerate from the mirrored profile
      // agrees; this is what keeps a DETACHED extrusion right too.
      return {
        halfTurn: false,
        primitive: {
          ...p,
          loop: flipLoopY(p.loop),
          // The slide is in the same local frame as the loop, so it flips with
          // it. An oblique extrusion whose lean was left alone would come out
          // of a mirror leaning the same way as its original.
          slide: p.slide && { x: p.slide.x, y: -p.slide.y },
          // §16.11's region pick is in that same local frame, so it flips with
          // the loop too. Left alone, a mirrored region solid would look right
          // until the next wall moved and then regenerate as whatever is at the
          // un-mirrored click — which on a symmetrical plan is a different room
          // that looks plausible.
          region: p.region && { ...p.region, pick: { x: p.region.pick.x, y: -p.region.pick.y } },
        },
      };

    case "sweep":
      // A SWEEP is chiral in BOTH of its caches, and in two different frames.
      // The path lies in the local plan frame and flips in local Y like an
      // extrusion's loop. The section does not: its `x` runs ACROSS the path
      // and its `y` is world Z, which a mirror in the plan leaves alone — so it
      // is the across-coordinate that negates.
      //
      // Left alone, a mirrored sweep came out with its section on the same side
      // of the path it started on: an L-shaped handrail mirrored across a stair
      // kept its tall leg to the same hand. It was invisible to every test here
      // because `sectionFrame` centres a section on its own extent, so the plan
      // bounds are symmetric whatever the shape, and the volume is unchanged by
      // a reflection that is wrong.
      return {
        halfTurn: false,
        primitive: {
          ...p,
          path: flipLoopY(p.path),
          // Negated AND REVERSED. `SweepParams.section` is counter-clockwise by
          // invariant — `profileLoop` produces CCW and `sectionFrame` only
          // translates — and the sweep's faces take their outward direction
          // from it. A reflection reverses orientation, so negating alone
          // leaves a loop that is geometrically right and wound backwards, and
          // the body comes out inside out: correct in wireframe, negative in
          // volume, and lit from within the moment it is shaded. Reversing the
          // order is what puts the winding back, and it is the same repair
          // `ringOf` makes for an extrusion — made here instead of at read
          // time because the cap triangulation indexes `section` directly and
          // must not disagree with the rings about which way round it runs.
          section: p.section.map((q) => ({ x: -q.x, y: q.y })).reverse(),
          // In the section's frame, so it negates with it.
          basePoint: p.basePoint && { x: -p.basePoint.x, y: p.basePoint.y },
          // A reflection reverses handedness: a right-handed spiral has to come
          // out of a mirror left-handed. The taper has no hand and is untouched.
          twist: p.twist === undefined ? undefined : -p.twist,
          // ⚠⚠ And the ROLL, for the regenerate (`SweepParams.roll`): the next
          // time the mirrored profile is read, the axis that runs across the
          // path is the reflection of the old one turned half round —
          // `π − roll` in this local frame — or the section comes back the hand
          // it was before the mirror. Measured: REVOLVE, LOFT and EXTRUDE
          // mirrored with their sources were right, a SWEEP was not
          // (fix/066-tilted-followups). Unaligned sweeps read no roll.
          ...(p.aligned ? { roll: sparseAngle(Math.PI - (p.roll ?? 0)) } : {}),
        },
      };

    case "loft":
      // Every section of a loft is chiral in exactly the way an extrusion's
      // loop is, and for the same reason.
      return {
        halfTurn: false,
        primitive: { ...p, sections: p.sections.map((s) => ({ ...s, loop: flipLoopY(s.loop) })) },
      };

    case "boolean":
      return {
        halfTurn: false,
        primitive: {
          ...p,
          mesh: mirrorMesh(p.mesh),
          plan: p.plan.map(flipLoopY),
          // A SLICE's plane reflects with the body it cut. Its normal is a
          // direction in the same local frame the vertices are in, so it flips
          // in Y with them; the offset is measured along that normal and so
          // does not change.
          plane: p.plane && { ...p.plane, normal: { ...p.plane.normal, y: -p.plane.normal.y } },
        },
      };

    case "fillet":
      // ⚠ The CONSUMED SOURCE is not here to flip: MIRROR carries it as an
      // operand of its own (`consumedSourcesOf`) and it comes through this
      // function on its own account, flipped in the same local Y — so the
      // fillet's mesh and its source's shape stay in one frame, which is what
      // rebuild-on-open (`filletRepair.ts`) compares them in.
      return { halfTurn: false, primitive: { ...p, mesh: mirrorMesh(p.mesh), plan: p.plan.map(flipLoopY) } };

    case "chamfer":
      // ⚠⚠ `base` and `edges` are NOT reflected here, and they cannot be: they
      // are the geometry KERNEL's names for faces of the SOURCE (`s0|top`),
      // which this entity does not carry. MIRROR re-finds them on the mirrored
      // source after this (`alignMirroredToSources`, 2026-10-20), because a
      // chamfer is now made again from them when its source is edited. A
      // mirror that does not carry the source (a grip) leaves them true of the
      // source it left behind.
      return { halfTurn: false, primitive: { ...p, mesh: mirrorMesh(p.mesh), plan: p.plan.map(flipLoopY) } };

    case "imported":
      // ⚠⚠ `faces` is NOT reflected: each `surface` is the file's exact
      // geometry held OPAQUELY (`SurfaceFace.surface: unknown`), and Draft does
      // not re-derive it. After a mirror the mesh — the source of truth for
      // drawing — is the reflection, and the exact faces still describe the
      // body as it was read. Nothing reads them back into geometry today.
      return { halfTurn: false, primitive: { ...p, mesh: mirrorMesh(p.mesh), plan: p.plan.map(flipLoopY) } };
  }
}

/**
 * A MIRROR's results with every fillet and chamfer put back into its SOURCE's
 * local frame — `after[i]` is `before[i]` mirrored, and the sources travel in
 * the same batch (`withSources`).
 *
 * ⚠⚠ **`mirrorPrimitive` flips a fillet's mesh in local Y, and cannot do
 * otherwise: it never sees the source.** For every source kind but one that is
 * the flip its source takes too, so the fillet's mesh stays the source's shape
 * rounded, in one shared frame — which is what OPEN's repairs compare them in
 * and, since 2026-10-20, what a fillet is ROUNDED AGAIN from when its source is
 * edited (`rederivedFromSources`). The one is a pyramid with an ODD number of
 * sides, which is flipped in X and turned half round. Its fillet came out of
 * the mirror in the right place in the world and half a turn from its source in
 * its own frame — so the regenerate the source's own replacement triggers,
 * inside this very MIRROR, rounded the source unturned and the five-sided body
 * swung round to point the way it pointed before (measured).
 *
 * ⚠ The repair is a change of frame only: `R(θ)·L = R(θ + π)·(R(π)·L)`, so the
 * mesh and plan are turned half round about local Z and the bearing takes the
 * half turn back. Nothing in the world moves — for a tilted body too, since a
 * tilt is applied after the bearing.
 */
export function alignMirroredToSources(before: readonly Entity[], after: readonly Entity[]): Entity[] {
  const sourceBefore = new Map<string, Entity>();
  for (const e of before) sourceBefore.set(e.id, e);
  const sourceAfter = new Map<string, Entity>();
  for (const e of after) sourceAfter.set(e.id, e);
  return after.map((e) => {
    if (e.type !== "solid" || (e.primitive.kind !== "fillet" && e.primitive.kind !== "chamfer")) return e;
    const src = sourceBefore.get(e.primitive.sourceId);
    if (!src || src.type !== "solid") return e;
    const halfTurn = mirrorPrimitive(src.primitive).halfTurn;
    const named = renamedOnMirror(e, src, sourceAfter.get(e.primitive.sourceId), halfTurn);
    if (!halfTurn) return named;
    const p = named.primitive as FilletParams | ChamferParams;
    const verts = p.mesh.verts.map((v, i) => (i % 3 === 2 ? v : -v));
    return {
      ...named,
      rotation: named.rotation + Math.PI,
      primitive: {
        ...p,
        mesh: { verts, tris: [...p.mesh.tris] },
        plan: p.plan.map((loop) => loop.map((q) => ({ x: -q.x, y: -q.y }))),
      },
    };
  });
}

/**
 * A mirrored CHAMFER with its face and edge names re-found on its mirrored
 * source (`mirroredChamferSelection`, decided 2026-10-20) — `mirrorPrimitive`
 * carries them across unchanged, and after a mirror they named the face the
 * bevel was on BEFORE it. A chamfer is made again from its names when its
 * source is edited, so stale ones would bevel the reflected edge.
 *
 * ⚠ Names that cannot be re-found keep what they were and LOSE the record of
 * the source's faces, so the chamfer keeps its body rather than trusting them.
 * A record is renewed only where there was one: a chamfer made before records
 * existed stays unrecorded.
 */
function renamedOnMirror(e: SolidEntity, srcBefore: SolidEntity, srcAfter: Entity | undefined, halfTurn: boolean): SolidEntity {
  const p = e.primitive;
  if (p.kind !== "chamfer") return e;
  const { sourceFaces, ...unrecorded } = p;
  const sel =
    srcAfter?.type === "solid"
      ? mirroredChamferSelection(srcBefore.primitive, srcAfter.primitive, halfTurn, p.base, p.edges)
      : null;
  if (!sel || srcAfter?.type !== "solid") return { ...e, primitive: unrecorded };
  const faces = sourceFaces ? chamferFaceSet(srcAfter.primitive) : null;
  return { ...e, primitive: { ...unrecorded, base: sel.base, edges: sel.edges, ...(faces ? { sourceFaces: faces } : {}) } };
}

/**
 * Mirror across the axis a1→a2 (spec.md §6.5).
 *
 * Reflection reverses orientation, which is where the two non-obvious cases come
 * from:
 *
 * - An ARC stored CCW from start to end becomes, after reflection, a CW traversal
 *   of the reflected endpoints. Re-expressed as CCW that is the arc from the
 *   reflected END to the reflected START — so the endpoints swap. Reflecting each
 *   angle in place instead yields the COMPLEMENTARY arc, which looks plausible on
 *   a symmetric arc and is visibly wrong on any other.
 * - A POLYLINE bulge encodes a signed sweep, so every bulge negates. Vertex order
 *   is untouched: the polyline still runs v0→v1→…, it is each span's curvature
 *   direction that flips.
 */
export function mirrorEntity(e: Entity, a1: Point, a2: Point): Entity {
  const rp = (p: Point) => reflectPoint(p, a1, a2);
  switch (e.type) {
    case "point":
      return { ...e, at: rp(e.at) };
    case "xline":
      return {
        ...e,
        at: rp(e.at),
        // Reflected about the ORIGIN rather than the axis: a direction has no
        // position, and putting it through the point reflection would add the
        // axis's own offset to a unit vector.
        dir: reflectPoint(e.dir, { x: 0, y: 0 }, sub(a2, a1)),
      };
    case "array": {
      // A reflection reverses HANDEDNESS, and each type keeps its handedness
      // somewhere different. A polar array's sweep direction is its `fill`, so
      // that negates — a ring reflected must run the other way round or it is not
      // a reflection. A rectangular grid's bearing reflects like any direction,
      // and its ROW spacing negates because rows are defined as ninety degrees
      // anticlockwise from columns, which a mirror turns into ninety clockwise.
      const axis = Math.atan2(a2.y - a1.y, a2.x - a1.x);
      const at = rp(e.at);
      if (e.params.kind === "rectangular") {
        return {
          ...e,
          at,
          params: {
            ...e.params,
            angle: 2 * axis - e.params.angle,
            rowSpacing: -e.params.rowSpacing,
          },
        };
      }
      if (e.params.kind === "polar") {
        return { ...e, at, params: { ...e.params, centre: rp(e.params.centre), fill: -e.params.fill } };
      }
      // A path array follows a path that reflects on its own, so there is nothing
      // here to reverse — the placements re-derive from wherever the path ends up.
      return { ...e, at };
    }
    // The mirror axis lies in the XY plane, so height is untouched and only the
    // plan orientation reflects. Reflecting a direction negates its angle about
    // the axis: rotation becomes 2*axisAngle − rotation.
      case "surface":
        // ⚠⚠ Mirrored by placement and bearing AND by its faces reflected in
        // local Y — a solid's own rule (`mirrorPrimitive`), since `at` and
        // `rotation` place the faces exactly as they place a solid's local
        // geometry. Placement and bearing alone are a ROTATION, and an
        // L-shaped sheet came back the original turned round, not its mirror
        // image: 4 of its 7 outline points off the reflection (measured,
        // fix/066-tilted-ucs-solids).
        //
        // ⚠ The mesh is the drawing's, flipped with its winding reversed; the
        // rings are the outline. Each face's `surface` is NOT reflected: it is
        // the file's exact geometry held OPAQUELY, as an imported solid's
        // `faces` are, and after a mirror it describes the face as it was read.
        // Nothing reads it back into geometry today.
        return {
          ...e,
          at: rp(e.at),
          rotation: 2 * Math.atan2(a2.y - a1.y, a2.x - a1.x) - e.rotation,
          // Conjugated as a solid's is (`reflectTilt`): its frame is a solid's,
          // so a mirrored tilted sheet must lean the reflected way too.
          ...(isUpright(e.tilt) ? {} : { tilt: reflectTilt(e.tilt, Math.atan2(a2.y - a1.y, a2.x - a1.x)) }),
          faces: mirrorSurfaceFaces(e.faces),
        };
    case "solid": {
      const axis = Math.atan2(a2.y - a1.y, a2.x - a1.x);
      // ⚠⚠ ONE rule for every kind: the primitive is reflected in its OWN frame
      // (`mirrorPrimitive`), and the frame is carried across the mirror. The
      // frame change works through (local' = R(−rot')·M·R(rot)·local) to a flip
      // in local Y whatever the axis — or, for the one kind that is symmetric
      // in local X and not in Y, to a flip in X and half a turn more.
      const { primitive, halfTurn } = mirrorPrimitive(e.primitive);
      return {
        ...e,
        at: rp(e.at),
        rotation: 2 * axis - e.rotation + (halfTurn ? Math.PI : 0),
        // A reflection is NOT a rotation, so a tilt cannot simply be carried
        // across one. Conjugating it is: reflecting a rotation about a plane
        // gives the rotation about the reflected axis, turning the other way —
        // which as a quaternion is the vector part reflected and then negated,
        // with the scalar part untouched. Left alone, a mirrored tilted body
        // leans the same way as its original, which is the one thing a mirror
        // must never do.
        tilt: reflectTilt(e.tilt, axis),
        primitive,
      };
    }
    case "line":
      return { ...e, a: rp(e.a), b: rp(e.b) };
    case "circle":
      return { ...e, center: rp(e.center) };
    case "arc": {
      const arc = arcOf(e);
      const centre = rp(e.center);
      // Swap: reflected end becomes the new start.
      const newStart = rp(arcEnd(arc));
      const newEnd = rp(arcStart(arc));
      return {
        ...e,
        center: centre,
        startAngle: angleTo(centre, newStart),
        endAngle: angleTo(centre, newEnd),
      };
    }
    case "spline": {
      // The points reflect, and so do the held TANGENTS — a direction reflects
      // about the axis like any other. Carried across unchanged, a mirrored
      // spline would leave its held end curving the way the original did, which
      // is the same class of bug the arc case above fixes by swapping ends.
      //
      // The point ORDER is untouched: the curve still runs p0→p1→…, and it is
      // the shape between them that reflects.
      const axis = Math.atan2(a2.y - a1.y, a2.x - a1.x);
      const flip = (t: number) => 2 * axis - t;
      return {
        ...e,
        points: e.points.map(rp),
        ...nurbsUnder(e, rp),
        ...(e.startTangent === undefined ? {} : { startTangent: flip(e.startTangent) }),
        ...(e.endTangent === undefined ? {} : { endTangent: flip(e.endTangent) }),
      };
    }
    case "ellipse": {
      // Routed through `transformEllipse` rather than reflected field by field.
      // A reflection can turn the major axis into the minor one — reflect a 2:1
      // ellipse in a line at 60° to its axis and the images of the two axes are
      // no longer even perpendicular — so the axes have to be RE-DERIVED, which
      // is exactly what that function does. It also swaps an arc's endpoints,
      // for the same reason the arc case above does.
      //
      // The matrix comes from `reflectPoint` itself, on the origin and the two
      // unit vectors, rather than from re-derived trigonometry: one definition of
      // the mirror, so the ellipse cannot reflect about a slightly different line
      // than everything else in this switch.
      const o = rp({ x: 0, y: 0 });
      const ex = rp({ x: 1, y: 0 });
      const ey = rp({ x: 0, y: 1 });
      const out = transformEllipse(ellipseOf(e), {
        a: ex.x - o.x,
        b: ex.y - o.y,
        c: ey.x - o.x,
        d: ey.y - o.y,
        e: o.x,
        f: o.y,
      });
      return {
        ...e,
        center: out.center,
        major: out.major,
        ratio: out.ratio,
        startParam: out.startParam,
        endParam: out.endParam,
      };
    }
    case "polyline":
      return {
        ...e,
        vertices: e.vertices.map((v) => {
          const q = rp(v);
          return { x: q.x, y: q.y, bulge: -v.bulge };
        }),
      };
    // ⚠ Bulges negate, exactly as a polyline's do — a reflection reverses the
    // sense of every sweep. The WINDING of each loop reverses with it, which
    // nothing here relies on: the fill rule is even-odd (§7.6), so a hole is a
    // hole because it is enclosed, not because it runs the other way round.
    case "region":
      return {
        ...e,
        loops: e.loops.map((loop) =>
          loop.map((v) => {
            const q = rp(v);
            return { x: q.x, y: q.y, bulge: -v.bulge };
          }),
        ),
      };
    case "viewport":
      return { ...e, center: rp(e.center) };

    case "hatch": {
      const mirrorAngle = 2 * Math.atan2(a2.y - a1.y, a2.x - a1.x);
      return {
        ...e,
        patternOrigin: rp(e.patternOrigin),
        patternAngle: mirrorAngle - e.patternAngle,
        ...(e.gradient ? { gradient: { ...e.gradient, angle: mirrorAngle - e.gradient.angle } } : {}),
        loops: e.loops.map((l) => l.map((p) => rp(p))),
        ...hatchPickPoint(e, rp),
      };
    }

    case "blockref": {
      // ⚠⚠ **THE CONTENTS ARE MIRRORED NOW, AND THE COMMENT THAT SAID THEY WERE
      // NOT WAS TRUE UNTIL THE DAY IT WASN'T.** It read: *"that would need a
      // negative scale factor, which this build does not carry"*. `BlockScale`
      // was widened to per-axis on 2026-09-05, so the build carries one — and
      // a sentence that was a correct account of yesterday is exactly the shape
      // that stops the next reader checking.
      //
      // The algebra, because "negate y" deserves a reason rather than a claim.
      // Reflection about a line at angle φ is `F(φ) = R(2φ)·diag(1,-1)`, and
      // `diag(1,-1)·R(r) = R(-r)·diag(1,-1)`, so
      //
      //   F(φ)·R(r)·S(sx,sy) = R(2φ−r)·S(sx,−sy)
      //
      // — the same rotation this case always computed, and the y factor
      // negated. It is an involution: mirroring twice restores both.
      //
      // ⚠ This is §7.4's import defect on the MIRROR command. 76 of the corpus's
      // references arrived rotated instead of reflected because a placement
      // could not express a flip; a drafter mirroring a reference in Draft got
      // the identical wrong answer from the other direction.
      const phi = Math.atan2(a2.y - a1.y, a2.x - a1.x);
      return {
        ...e,
        at: rp(e.at),
        rotation: 2 * phi - e.rotation,
        scale: { x: e.scale.x, y: -e.scale.y },
        cachedBounds: undefined,
      };
    }

    case "image": {
      /**
       * ⚠⚠ **A REFLECTION FALLS OUT, WITH NO FLAG AND NO DECOMPOSITION** — and
       * this is what the two-vector placement was chosen for.
       *
       * The underlay below needs a `mirrored` boolean and a `placementFromAxes`
       * round trip because `at` + `rotation` + a POSITIVE uniform scale cannot
       * express a flip. `u` and `v` are the linear part itself, so reflecting
       * them IS the reflection: an orientation-reversing map applied to two
       * vectors gives two reflected vectors and there is nothing left over.
       *
       * ⚠ Reflected as `image(p) − image(origin)` rather than by a closed form,
       * for the reason the underlay's comment gives: a formula is the kind of
       * thing that is right for axis-aligned mirror lines and wrong for the
       * rest.
       */
      const o = rp(e.at);
      const eu = rp({ x: e.at.x + e.u.x, y: e.at.y + e.u.y });
      const ev = rp({ x: e.at.x + e.v.x, y: e.at.y + e.v.y });
      return {
        ...e,
        at: o,
        u: { x: eu.x - o.x, y: eu.y - o.y },
        v: { x: ev.x - o.x, y: ev.y - o.y },
      };
    }

    case "underlay": {
      // ⚠⚠ A GENUINE REFLECTION, not a rotation that resembles one.
      //
      // The block reference case immediately above cannot do this and says so;
      // §7.4's own comment records what happens when a placement cannot express
      // a flip and MIRROR is asked for one anyway — "76 references across two of
      // the three real drawings are mirrors, and every one arrived ROTATED instead
      // of reflected, silently". `underlay.ts`'s `mirrored` exists so that this
      // case has a truthful answer available.
      //
      // ⚠ The FRAME is reflected and the placement read back off it, rather than
      // a closed form for "the mirrored rotation". A formula is the kind of
      // thing that is right for axis-aligned mirror lines and wrong for the
      // rest, which is a fixture blindness this codebase has paid for more than
      // once; reflecting three points is correct for every axis by construction.
      const o = rp(placePagePoint(e, { x: 0, y: 0 }));
      const px = rp(placePagePoint(e, { x: 1, y: 0 }));
      const py = rp(placePagePoint(e, { x: 0, y: 1 }));
      const f = placementFromAxes(
        { x: px.x - o.x, y: px.y - o.y },
        { x: py.x - o.x, y: py.y - o.y },
      );
      return {
        ...e,
        at: o,
        rotation: f.rotation,
        // Sparse, on `cachedBounds`' model: mirroring a mirrored underlay back
        // REMOVES the field rather than leaving `false` in the file, so a
        // drawing that has been mirrored twice is byte-identical to one that
        // never was.
        mirrored: f.mirrored ? true : undefined,
      };
    }

    case "dimension":
      // Mirrored like any other point set. Its text re-derives its own readable
      // orientation from the mirrored geometry (§8.5), so there is nothing to
      // correct here the way there is for a text entity.
      //
      // ⚠ One field is not a point: an ANGULAR (or arc-length) dimension's moved
      // text, a fraction of the sweep from the leg it STARTS at. A reflection
      // reverses the sweep, so the start is now the other leg, and the same
      // place on the mirrored arc is the complementary fraction. A linear
      // dimension's fraction runs between its two extension lines, which the
      // reflection carries in order, and needs nothing.
      if ((e.dimType === "angular" || e.dimType === "arclength") && e.textAlong !== undefined) {
        return { ...mapDimensionPoints(e, rp), textAlong: 1 - e.textAlong };
      }
      return mapDimensionPoints(e, rp);

    case "text": {
      // Text STAYS READABLE through a mirror (spec.md §6.5). Its position
      // reflects, and its baseline direction reflects — but a reflected baseline
      // pointing leftwards would read upside-down, so it is flipped a further
      // 180 degrees to keep it left-to-right. The conventional MIRRTEXT=1 (literally
      // backwards glyphs) is deliberately not carried over (spec.md §0.1).
      const axisAngle = Math.atan2(a2.y - a1.y, a2.x - a1.x);
      // The reflected baseline direction, folded back into the readable half —
      // the same rule dimension text uses (spec.md §8.5), so it lives in one place.
      const rotation = readableAngle(2 * axisAngle - e.rotation);
      return { ...e, at: rp(e.at), rotation };
    }

    case "table": {
      // A table mirrors the way TEXT does and for the same reason: it must stay
      // READABLE (spec.md §6.5). Its anchor reflects and its frame is folded back
      // into the readable half, so a mirrored schedule still reads left to right
      // with its first column on the left.
      //
      // ⚠ **The consequence, stated rather than hidden: the mirrored table does
      // not occupy the reflected rectangle.** It extends right and down from the
      // reflected anchor, so it lands one table-width across from where a true
      // reflection would put it. That is exactly the approximation a left-aligned
      // TEXT already makes — the alternative is a table whose columns run
      // right-to-left, which is a mirror image of a schedule rather than a
      // schedule.
      const axisAngle = Math.atan2(a2.y - a1.y, a2.x - a1.x);
      return { ...e, at: rp(e.at), rotation: readableAngle(2 * axisAngle - e.rotation) };
    }
  }
}

/** Apply a transform to many entities at once. */
export const mapEntities = (
  entities: readonly Entity[],
  fn: (e: Entity) => Entity,
): Entity[] => entities.map(fn);

/**
 * Clone entities with fresh ids, for COPY / MIRROR-keeping-source / ARRAY.
 *
 * Deep enough that the clone shares no mutable structure with its source
 * (spec.md §6.2) — a shallow copy would leave polyline vertex arrays aliased, so
 * later editing one would silently deform the other.
 */
/**
 * A profile id that resolves to nothing, marking an extrusion as DETACHED.
 *
 * A copy made without its profile has to point somewhere, and pointing at the
 * ORIGINAL profile is the one genuinely wrong answer: the section would be
 * re-derived in the copy's local frame from a profile still sitting where it
 * always was, so the copy's outline would jump back across the drawing on the
 * next edit. Detached keeps its cached section forever instead, which is the
 * same thing a dimension does when its reference goes.
 */
export const DETACHED_PROFILE = "";

export function cloneEntities(entities: readonly Entity[], nextId: () => string): Entity[] {
  const remap = new Map<string, string>();
  for (const e of entities) remap.set(e.id, nextId());
  return rewireClones(
    entities.map((e) => cloneOne(e, () => remap.get(e.id) as string)),
    remap,
  );
}

/**
 * Point cloned entities at each other rather than at their originals.
 *
 * The generic half of cloning a SET: an extrusion and the profile it consumed
 * reference one another by id, and a copy whose two halves still name the
 * originals is two objects wired into someone else's pair.
 */
function rewireClones(clones: Entity[], remap: Map<string, string>): Entity[] {
  return clones.map((c) => {
    // A consumed source whose owner was NOT cloned becomes ordinary visible
    // geometry, rather than an invisible orphan nothing can ever reach.
    const consumedBy = c.consumedBy ? remap.get(c.consumedBy) : undefined;
    const next = { ...c, consumedBy };
    if (next.type !== "solid") return rewireReferences(next, remap).entity;
    return { ...next, primitive: rewireInputs(next.primitive, remap) };
  });
}

/**
 * Point a copied hatch's boundary and a copied dimension's measured geometry at
 * the COPIES made in the same operation (§7.6, §8.4).
 *
 * ⛔⛔ **Neither was rewired until 2026-10-30**, though the clipboard's own note
 * said `cloneEntities` did "a dimension to its geometry, a hatch to its
 * boundary". Measured: a COPY of a hatched room put the copy's fill back on the
 * ORIGINAL room, and a copy of a dimensioned line drew its dimension on the
 * original line — each re-derived from the ids it still carried. EXPLODE did the
 * same with a definition's ids, which in the drawing can name anything.
 *
 * - **A boundary-by-selection hatch** (no click) follows its boundary or
 *   nothing: if EVERY boundary was copied it names the copies; if any was not,
 *   it becomes NON-associative and keeps the outline it has. Following the
 *   original walls is the one wrong answer — the copy would be rebuilt on top
 *   of them — and following half of them would draw half a room. `lost` says
 *   which happened, so a command can say so.
 * - **A pick-point hatch** is governed by its click; its ids only say what to
 *   WATCH, so the copied ones are renamed and the rest dropped.
 * - **A dimension's end** follows a copied object, or DETACHES and keeps its
 *   point — what it does when its geometry is erased (`recomputeDimension`).
 *
 * `remap` maps an original id to its copy's. Exported for EXPLODE, which mints
 * its ids part by part rather than through `cloneEntities`.
 */
export function rewireReferences(
  e: Entity,
  remap: ReadonlyMap<string, string>,
): { entity: Entity; lost: boolean } {
  if (e.type === "hatch") {
    if (!e.boundaryIds.length) return { entity: e, lost: false };
    const mapped = e.boundaryIds.map((id) => remap.get(id));
    const kept = mapped.filter((id): id is string => id !== undefined);
    if (e.pickPoint) return { entity: { ...e, boundaryIds: kept }, lost: false };
    const whole = kept.length === mapped.length;
    return { entity: { ...e, boundaryIds: whole ? kept : [] }, lost: !whole };
  }
  if (e.type === "dimension") {
    let next: DimensionEntity = e;
    for (const key of ["ref1", "ref2", "refVertex"] as const) {
      const ref = next[key];
      if (!ref) continue;
      const to = remap.get(ref.entityId);
      next = { ...next, [key]: to === undefined ? undefined : { ...ref, entityId: to } };
    }
    return { entity: next, lost: false };
  }
  return { entity: e, lost: false };
}

/**
 * Point an operation solid's inputs at the CLONES of them rather than at the
 * originals.
 *
 * Exhaustive over every primitive, not a test for the one kind that has a
 * profile: the parameter-only primitives are listed and returned untouched, so
 * adding an operation solid is a compile error here rather than a copy that
 * quietly stays wired into someone else's geometry.
 *
 * A CONSUMED input that was not cloned detaches. Pointing at the original is the
 * one genuinely wrong answer: the section would be re-derived in the clone's own
 * local frame from a profile still sitting where it always was, so the copy's
 * outline would jump back across the drawing on the next edit. Detached keeps its
 * cached geometry forever instead, which is what a dimension does when its
 * reference goes.
 */
function rewireInputs(p: SolidPrimitive, remap: Map<string, string>): SolidPrimitive {
  const consumed = (id: string) => remap.get(id) ?? DETACHED_PROFILE;
  switch (p.kind) {
    case "box":
    case "cylinder":
    case "cone":
    case "pyramid":
    case "wedge":
    case "sphere":
    case "torus":
      // Dimensions rather than inputs — there is nothing to point anywhere.
      return p;
    case "extrusion":
      return {
        ...p,
        profileId: consumed(p.profileId),
        // A region's sources are VISIBLE walls, not a consumed profile, so they
        // follow the rule SWEEP's path follows rather than the one above: remap
        // when they were copied too, and otherwise keep pointing at the
        // originals. Copy a plan and its massing together and the copy watches
        // the copied walls; copy the solid alone and it still watches the walls
        // it was found in — which is a live association to drawing content and
        // not a dangling reference.
        region: p.region && { ...p.region, sourceIds: p.region.sourceIds.map((id) => remap.get(id) ?? id) },
      };
    case "revolution":
      return { ...p, profileId: consumed(p.profileId) };
    case "sweep":
      return {
        ...p,
        profileId: consumed(p.profileId),
        // The PATH is not consumed (spec.md §16.11), so a copy made without it
        // keeps following the original — which is a live association to visible
        // drawing content, not a dangling reference. Two solids swept along one
        // centreline is exactly what a drafter copying a handrail wants.
        pathId: remap.get(p.pathId) ?? p.pathId,
      };
    case "loft":
      return { ...p, sections: p.sections.map((s) => ({ ...s, id: consumed(s.id) })) };
    case "imported":
      // ⚠ NOTHING TO REMAP, and that is a property of the kind rather than an
      // omission. A boolean points at its operands and a fillet at its source,
      // so a copy of either must point at the copy's own. An import points at no
      // entity in this drawing at all — only at a file — so a copy is complete
      // as it stands.
      return p;

    case "boolean":
      return { ...p, operandIds: p.operandIds.map(consumed) };
    case "fillet":
      // ⚠ The SOURCE is consumed exactly as a boolean's operands are, so a copy
      // must point at the copy's own source. Left unmapped, a copied fillet
      // would reference the ORIGINAL's source and regenerate from a body the
      // drafter is no longer editing — the association silently crossing over
      // to another object.
      return { ...p, sourceId: consumed(p.sourceId) };
    case "chamfer":
      // `fillet`'s rule: the source is consumed, so a copy points at its own.
      return { ...p, sourceId: consumed(p.sourceId) };
  }
}

/** One entity, deep-copied under a new id. */
function cloneOne(e: Entity, nextId: () => string): Entity {
  {
    const base = { ...e, id: nextId() };
    if (base.type === "polyline") {
      return { ...base, vertices: base.vertices.map((v) => ({ ...v })) };
    }
    if (base.type === "spline") {
      // Deep-copied point by point, for the same reason as a polyline: a
      // shallow copy would leave the clone sharing the original's point
      // objects, so dragging a grip on one would deform the other.
      return { ...base, points: base.points.map((p) => ({ ...p })) };
    }
    if (base.type === "line") {
      return { ...base, a: { ...base.a }, b: { ...base.b } };
    }
    if (base.type === "xline") {
      return { ...base, at: { ...base.at }, dir: { ...base.dir } };
    }
    if (base.type === "text") {
      return { ...base, at: { ...base.at } };
    }
    if (base.type === "blockref") {
      return { ...base, at: { ...base.at } };
    }
    if (base.type === "viewport") {
      return { ...base, center: { ...base.center }, target: { ...base.target } };
    }
    if (base.type === "hatch") {
      // Deep-copied loop by loop; a shallow copy would leave the clone sharing
      // point objects with its source.
      return { ...base, loops: base.loops.map((l) => l.map((p) => ({ ...p }))) };
    }
    if (base.type === "dimension") {
      // Deep-copied point by point. A shallow copy would leave the clone sharing
      // the original's point objects, so later editing one would deform the other.
      return mapDimensionPoints(base, (p) => ({ ...p }));
    }
    if (base.type === "surface") {
      // ⚠ Its own arm rather than falling through to the `center` tail, for the
      // reason `point` states: a surface has no `center` and the tail would build
      // an object with an undefined one.
      //
      // ⚠⚠ The FACES are shared, not copied, and that is deliberate where a
      // solid's primitive is cloned. Every field of a `SurfaceFace` is `readonly`
      // and nothing in Draft writes one — they are the FILE'S geometry, not
      // something an edit reshapes — so there is no mutation for a shallow share
      // to leak. Copying them would duplicate 11,236 vertices per copy of a part
      // this size to defend against a write that cannot happen.
      //
      // ⚠ If a surface ever gains an editable face, this becomes the defect this
      // function exists to prevent, and it has to become a deep copy that day.
      return {
        ...base,
        at: { ...base.at },
        // Copied as a solid's is, so the clone shares no object with its source.
        ...(base.tilt ? { tilt: { ...base.tilt } } : {}),
        faces: [...base.faces],
      };
    }

    if (base.type === "solid") {
      // Deep-copied for the same reason as a dimension: a shallow copy would
      // leave the clone sharing the original's point and parameter objects, so
      // editing one would deform the other.
      return {
        ...base,
        at: { ...base.at },
        tilt: base.tilt && { ...base.tilt },
        primitive: clonePrimitive(base.primitive),
      };
    }
    if (base.type === "array") {
      // Deep-copied for the same reason, and one more: the placements are a
      // CACHE, and a clone sharing it would have its items rewritten under it the
      // next time the original recomputed.
      return {
        ...base,
        at: { ...base.at },
        sourceIds: [...base.sourceIds],
        params:
          base.params.kind === "polar"
            ? { ...base.params, centre: { ...base.params.centre } }
            : base.params.kind === "path"
              ? { ...base.params, rule: { ...base.params.rule } }
              : { ...base.params },
        // ⚠⚠ SPREAD, not a field list. Naming the fields here is what made a
        // new one vanish on every array this clones — see `arrayEntity.ts`'s
        // rotated-grid map, which had the identical defect for the same reason.
        placements: base.placements.map((p) => ({ ...p, offset: { ...p.offset } })),
      };
    }
    if (base.type === "table") {
      // Deep-copied for the reason a dimension gives, one level further down: the
      // CELLS are an array of arrays and the OVERRIDES a map, so a shallow copy
      // would leave the clone sharing both — typing in one table's cell would
      // change the other's. The cached heights are copied too, being a cache the
      // original will rewrite.
      return {
        ...base,
        at: { ...base.at },
        colWidths: [...base.colWidths],
        rowHeights: [...base.rowHeights],
        cells: base.cells.map((row) => [...row]),
        ...(base.drawnHeights ? { drawnHeights: [...base.drawnHeights] } : {}),
        ...(base.overrides
          ? {
              overrides: Object.fromEntries(
                Object.entries(base.overrides).map(([k, v]) => [k, { ...v }]),
              ),
            }
          : {}),
      };
    }
    if (base.type === "point") {
      // Its own arm rather than falling through to the `center` tail below: a
      // point has no `center`, and the tail would have produced an object with
      // an undefined one.
      return { ...base, at: { ...base.at } };
    }
    if (base.type === "region") {
      // ⚠ §5.14's loops are ARRAYS OF ARRAYS, so a shallow spread would leave the
      // clone sharing every loop with its source — the defect this whole function
      // exists to prevent, one level deeper than it usually appears. Copied to the
      // vertex, because a vertex is an object too.
      return { ...base, loops: base.loops.map((loop) => loop.map((v) => ({ ...v }))) };
    }
    if (base.type === "image") {
      // ⚠ Its own arm for the underlay's reason below — an image has no
      // `center`, and every nested object is copied: `u` and `v` are points, and
      // the clip's LOOP is an array of them, so a shallow spread would leave a
      // cloned image sharing the boundary a drafter is about to drag.
      return {
        ...base,
        at: { ...base.at },
        u: { ...base.u },
        v: { ...base.v },
        ...(base.clip
          ? { clip: { ...base.clip, loop: base.clip.loop.map((q) => ({ ...q })) } }
          : {}),
      };
    }
    if (base.type === "underlay") {
      // Its own arm for the reason `point` has one — an underlay has no
      // `center` and the tail below would hand back an object with an undefined
      // one. Every nested object is copied: the clip's LOOP is an array of
      // points, so a shallow spread would leave a cloned underlay sharing the
      // boundary a drafter is about to drag.
      return {
        ...base,
        at: { ...base.at },
        source: { ...base.source },
        size: { ...base.size },
        ...(base.clip
          ? { clip: { ...base.clip, loop: base.clip.loop.map((q) => ({ ...q })) } }
          : {}),
      };
    }
    return { ...base, center: { ...base.center } };
  }
}

/**
 * Deep-copy a primitive's cached geometry, so a clone shares no array with its
 * source. Exhaustive for the same reason `rewireInputs` is.
 */
function clonePrimitive(p: SolidPrimitive): SolidPrimitive {
  switch (p.kind) {
    case "box":
    case "cylinder":
    case "cone":
    case "pyramid":
    case "wedge":
    case "sphere":
    case "torus":
      // Numbers only — the spread already copies every one of them.
      return { ...p };
    case "extrusion":
      return { ...p, loop: p.loop.map((q) => ({ ...q })) };
    case "revolution":
      return { ...p, section: p.section.map((q) => ({ ...q })) };
    case "sweep":
      return {
        ...p,
        section: p.section.map((q) => ({ ...q })),
        path: p.path.map((q) => ({ ...q })),
      };
    case "loft":
      return {
        ...p,
        sections: p.sections.map((s) => ({ ...s, loop: s.loop.map((q) => ({ ...q })) })),
      };
    case "imported":
      // Deep, for the reason the two below are: a shallow copy would share the
      // vertex arrays, and scaling one body would move the other.
      return {
        ...p,
        mesh: { verts: [...p.mesh.verts], tris: [...p.mesh.tris] },
        plan: p.plan.map((loop) => loop.map((q) => ({ ...q }))),
      };

    case "boolean":
      return {
        ...p,
        operandIds: [...p.operandIds],
        mesh: { verts: [...p.mesh.verts], tris: [...p.mesh.tris] },
        plan: p.plan.map((loop) => loop.map((q) => ({ ...q }))),
      };
    case "fillet":
      // Deep, for the same reason: a shallow copy would share the vertex arrays,
      // and scaling one body would move the other.
      return {
        ...p,
        mesh: { verts: [...p.mesh.verts], tris: [...p.mesh.tris] },
        plan: p.plan.map((loop) => loop.map((q) => ({ ...q }))),
      };
    case "chamfer":
      // Deep, as `fillet` — and the edge list too, which is an array, and the
      // record of the source's faces.
      return {
        ...p,
        edges: [...p.edges],
        ...(p.sourceFaces ? { sourceFaces: [...p.sourceFaces] } : {}),
        mesh: { verts: [...p.mesh.verts], tris: [...p.mesh.tris] },
        plan: p.plan.map((loop) => loop.map((q) => ({ ...q }))),
      };
  }
}

/** Centroid of the entities' combined grip points — a default base point. */
export function centroidOf(points: readonly Point[]): Point {
  if (!points.length) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const p of points) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / points.length, y: sy / points.length };
}

export { dist };

/**
 * Translate an entity by a WORLD vector, whatever plane the entity is on
 * (spec.md §16.1, `plan.md` 4.10(b)).
 *
 * ⚠⚠ **A translation is the one §6 transform that does not turn a plane**, and
 * that is why MOVE and COPY could be made to work across planes before ROTATE
 * and MIRROR could. The moved entity has the normal it started with, so its
 * frame is unchanged; the world delta decomposes exactly into two in-plane
 * components and one along the normal — and a displacement along the normal IS
 * an elevation. Nothing is re-derived and nothing is approximated.
 *
 * ⚠ **The entity keeps its own plane.** It is not brought onto the construction
 * plane, which would be a move that also rotated. That distinction is the whole
 * reason §16.1 has an entity carry a normal at all.
 *
 * ⚠ The world-plane case is the identity of the general one, but it is written
 * as a fast path rather than allowed to fall through: a drawing that never
 * leaves the plan must not pay for a frame it does not have, and — more
 * importantly — must produce byte-identical entities to what it did before.
 */
export function translateEntityInWorld(e: Entity, delta: Point3): Entity {
  if (isOnWorldPlane(e)) {
    // The world frame's axes ARE x, y and z, so the decomposition below reduces
    // to reading the components off. Doing it directly keeps the plan path
    // exactly the arithmetic it always was.
    const moved = translateEntity(e, delta.x, delta.y);
    return delta.z === 0 ? moved : { ...moved, elevation: (e.elevation ?? 0) + delta.z };
  }
  const f = planeFrame(normalOf(e));
  const dx = delta.x * f.x.x + delta.y * f.x.y + delta.z * f.x.z;
  const dy = delta.x * f.y.x + delta.y * f.y.y + delta.z * f.y.z;
  const dz = delta.x * f.z.x + delta.y * f.z.y + delta.z * f.z.z;
  const moved = translateEntity(e, dx, dy);
  return dz === 0 ? moved : { ...moved, elevation: (e.elevation ?? 0) + dz };
}

/**
 * Scale an entity about a WORLD point, whatever plane the entity is on
 * (spec.md §16.1, `plan.md` 4.10(b)).
 *
 * ⚠⚠ **A uniform scale is the second transform that does not turn a plane**, so
 * it joins `translateEntityInWorld` rather than waiting for the frame maths
 * ROTATE and MIRROR need. Scaling preserves directions, so the entity's normal
 * is untouched and its frame is unchanged.
 *
 * What DOES move is the plane itself: a plane not through the scaling origin
 * gets nearer or further, which is an elevation. Both fall out of decomposing
 * the origin into the entity's own frame — the in-plane part becomes the
 * `scaleEntity` origin, and the normal part is what the elevation scales about.
 *
 * ⚠ Non-uniform scaling is NOT this function and never can be: it shears a
 * plane, so the result is not a planar entity with a normal at all. §6.4 refuses
 * it anyway.
 */
export function scaleEntityInWorld(e: Entity, origin: Point3, factor: number): Entity {
  if (isOnWorldPlane(e)) {
    const scaled = scaleEntity(e, { x: origin.x, y: origin.y }, factor);
    const h = e.elevation ?? 0;
    const h2 = origin.z + (h - origin.z) * factor;
    return h2 === 0 && e.elevation === undefined ? scaled : { ...scaled, elevation: h2 };
  }
  const f = planeFrame(normalOf(e));
  // The origin, read in the entity's own frame: two in-plane ordinates and one
  // along the normal.
  const ox = origin.x * f.x.x + origin.y * f.x.y + origin.z * f.x.z;
  const oy = origin.x * f.y.x + origin.y * f.y.y + origin.z * f.y.z;
  const oz = origin.x * f.z.x + origin.y * f.z.y + origin.z * f.z.z;
  const scaled = scaleEntity(e, { x: ox, y: oy }, factor);
  const h = e.elevation ?? 0;
  return { ...scaled, elevation: oz + (h - oz) * factor };
}

/**
 * Rodrigues' rotation, given the angle's cosine and sine already taken.
 *
 * `axis` must be a unit vector; every caller here normalises first.
 */
function turn(v: Point3, axis: Point3, cos: number, sin: number): Point3 {
  const k = dot3(axis, v) * (1 - cos);
  const c = cross3(axis, v);
  return {
    x: v.x * cos + c.x * sin + axis.x * k,
    y: v.y * cos + c.y * sin + axis.y * k,
    z: v.z * cos + c.z * sin + axis.z * k,
  };
}

/** A vector reflected in the plane through the origin with this unit normal. */
function reflect(v: Point3, m: Point3): Point3 {
  const d = 2 * dot3(v, m);
  return { x: v.x - d * m.x, y: v.y - d * m.y, z: v.z - d * m.z };
}

/**
 * Put an entity on a re-derived plane, dropping the field when it is the plan.
 *
 * ⚠ `undefined` and not `WORLD_NORMAL`: `isOnWorldPlane` reads the FIELD, and a
 * drawing that never leaves the plan must serialise exactly as it did. An entity
 * carrying an explicit world normal is a file that differs for a feature it
 * never used — the same rule `translateEntityInWorld` keeps about elevation.
 */
function onPlane(e: Entity, normal: Point3, elevation: number): Entity {
  const n = canonicalNormal(normal);
  const out = isWorldNormal(n) ? { ...e, normal: undefined } : { ...e, normal: n };
  return elevation === 0 && e.elevation === undefined ? out : { ...out, elevation };
}

/**
 * The in-plane rotation that carries one plane's derived frame onto another's,
 * plus the elevation shift, for a world map that has already been applied to the
 * axes (`plan.md` 4.10(b)).
 *
 * ⚠⚠ **This is the whole of why ROTATE and MIRROR waited**, and why the answer
 * is one function rather than a case per entity type. A rigid world map takes
 * the entity's frame to another orthonormal frame with the new normal, but
 * `planeFrame` hands back its own CANONICAL axes for that normal — and the two
 * differ by a single in-plane angle. So the induced map on an entity's own
 * coordinates is a plain 2D rotation (or, for a reflection, a plain 2D mirror),
 * which `rotateEntity` and `mirrorEntity` already do correctly for every type
 * they know: text keeps its bearing, an arc keeps its sweep, an ellipse keeps
 * its axis ratio. **Nothing is re-derived per entity type, so nothing can be
 * forgotten for one of them.**
 *
 * The value returned is `atan2` of the mapped X axis read in the new frame.
 * For a rotation that IS the in-plane rotation; for a reflection it is twice the
 * mirror line's bearing, which is the form a reflection matrix takes.
 */
function reframe(to: PlaneFrame, mappedX: Point3): number {
  return Math.atan2(dot3(mappedX, to.y), dot3(mappedX, to.x));
}

/**
 * Rotate an entity about a WORLD axis, whatever plane the entity is on
 * (spec.md §16.1, `plan.md` 4.10(b)).
 *
 * ⚠⚠ **The first §6 transform that TURNS a plane.** MOVE, COPY and SCALE could
 * cross planes as soon as §16.1 landed because none of them changes a normal;
 * this one does, so the entity's coordinates have to be re-expressed in the
 * frame `planeFrame` derives for the NEW normal. That re-expression is the
 * `reframe` angle above, and it is why the arbitrary-axis algorithm's
 * discontinuity (`plan.md` 4.10) costs nothing here: the angle is MEASURED
 * between the two frames rather than assumed to be the rotation's own, so a
 * normal that crosses DXF's 1/64 threshold — where the derived X axis jumps
 * about a quarter turn — produces a compensating jump in the angle and geometry
 * that does not move at all.
 *
 * ⚠ `origin` is a point ON the axis, in the world; `axis` is its direction, the
 * construction plane's normal for the ROTATE command.
 */
export function rotateEntityInWorld(
  e: Entity,
  origin: Point3,
  axis: Point3,
  angle: number,
): Entity {
  const a = normalize3(axis) ?? WORLD_NORMAL;
  // The plan case, written as a fast path for the reason the whole family is:
  // a drawing that never leaves it must produce byte-identical entities, and a
  // frame round trip through `place`/`unplace` is exact in maths and not in
  // floating point.
  if (isOnWorldPlane(e) && isWorldNormal(canonicalNormal(a))) {
    return rotateEntity(e, { x: origin.x, y: origin.y }, angle);
  }
  // ⚠⚠ A SOLID is not on a plane, so it does not go through the re-framing
  // below — the problem MIRROR had (`mirrorSolidInWorld`), found again here.
  // That path re-expresses a PLANAR entity in the frame of its turned plane;
  // for a solid it wrote a `normal` nothing reads and turned the body about the
  // wrong axis. Measured (fix/066-tilted-ucs-solids): 54 of 54 kind ×
  // placement fixtures wrong about a tilted axis, every one.
  //
  // ⚠⚠ A SURFACE is not on a plane either, and went through the re-framing
  // until it could hold a tilt (ruled 2026-10-06): its outline turned
  // by some in-plane angle and it carried a `normal` nothing reads — pinned as
  // known-wrong by fix/066-tilted-ucs-solids. It is placed by a solid's frame,
  // so it turns by a solid's rule.
  if (e.type === "solid" || e.type === "surface") return rotateSolidInWorld(e, origin, a, angle);
  const n = normalOf(e);
  const from = planeFrame(n);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const turned = canonicalNormal(turn(n, a, cos, sin));
  const to = planeFrame(turned);
  const phi = reframe(to, turn(from.x, a, cos, sin));
  // The base point read in BOTH frames. Rotating about its own image keeps the
  // arithmetic local to the geometry rather than routing it via the world
  // origin, which for a site plan is kilometres away.
  const before = unplace(origin, from);
  const after = unplace(origin, to);
  const spun = rotateEntity(e, before.point, phi);
  const slid = translateEntity(
    spun,
    after.point.x - before.point.x,
    after.point.y - before.point.y,
  );
  return onPlane(slid, turned, (e.elevation ?? 0) + (after.elevation - before.elevation));
}

/** `v` turned by the unit quaternion `q` — the rotation a solid's `tilt` applies. */
function spinBy(q: Quaternion, v: Point3): Point3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

/**
 * A SOLID mirrored in the world plane through `o` with unit normal `n` — any
 * plane, not only a vertical one (spec.md §16.1, §16.13).
 *
 * A solid is placed in 3D by its own frame — world = base + tilt·R(rotation)·
 * local — so its reflection is that frame's, worked directly: the base point
 * reflects, and `M·tilt·R(rot)·F` (F the local flip `mirrorPrimitive` made) is
 * a proper rotation again, re-split into a tilt and a bearing. Where the result
 * stands upright the bearing takes all of it and no tilt is written, so a body
 * that ends up the right way up stores what a plan MIRROR would have.
 */
function mirrorSolidInWorld<E extends SolidEntity | SurfaceEntity>(e: E, o: Point3, n: Point3): E {
  // ⚠ A SURFACE takes this too (ruled 2026-10-06): its frame is a
  // solid's, and its local geometry flips in Y as a solid's primitive does —
  // never with the half turn, which is one primitive kind's symmetry.
  const flipped =
    e.type === "solid"
      ? mirrorPrimitive(e.primitive)
      : { halfTurn: false, faces: mirrorSurfaceFaces(e.faces) };
  const halfTurn = flipped.halfTurn;
  const content = "primitive" in flipped ? { primitive: flipped.primitive } : { faces: flipped.faces };
  const baseZ = e.elevation ?? 0;
  const base = { x: e.at.x, y: e.at.y, z: baseZ };
  const d = 2 * ((base.x - o.x) * n.x + (base.y - o.y) * n.y + (base.z - o.z) * n.z);
  const placed = { x: base.x - d * n.x, y: base.y - d * n.y, z: base.z - d * n.z };

  const [c, s] = [Math.cos(e.rotation), Math.sin(e.rotation)];
  const q = isUpright(e.tilt) ? null : (e.tilt as Quaternion);
  // M·tilt·R(rot)·v, for a local direction v.
  const image = (v: Point3): Point3 => {
    const turned = { x: v.x * c - v.y * s, y: v.x * s + v.y * c, z: v.z };
    return reflect(q ? spinBy(q, turned) : turned, n);
  };
  // The local axes AFTER the flip: Fy keeps X and negates Y, Fx the reverse.
  const ex = image(halfTurn ? { x: -1, y: 0, z: 0 } : { x: 1, y: 0, z: 0 });
  const ey = image(halfTurn ? { x: 0, y: 1, z: 0 } : { x: 0, y: -1, z: 0 });
  const ez = image({ x: 0, y: 0, z: 1 });

  let rotation: number;
  let tilt: Quaternion | undefined;
  if (Math.abs(ez.z - 1) < 1e-12) {
    rotation = Math.atan2(ex.y, ex.x);
    tilt = undefined;
  } else {
    // Any bearing will do once there is a tilt; the plan formula's, read about
    // the world X axis, keeps a mirrored-twice body's bearing where it began.
    rotation = -e.rotation + (halfTurn ? Math.PI : 0);
    const [rc, rs] = [Math.cos(rotation), Math.sin(rotation)];
    // tilt = R'·R(−rotation), by its columns.
    const col0 = { x: rc * ex.x - rs * ey.x, y: rc * ex.y - rs * ey.y, z: rc * ex.z - rs * ey.z };
    const col1 = { x: rs * ex.x + rc * ey.x, y: rs * ex.y + rc * ey.y, z: rs * ex.z + rc * ey.z };
    tilt = tiltOfAxes(col0, col1, ez);
  }

  // ⚠ A `normal` is dropped, not reflected: a solid has no plane, and one left
  // on it by an earlier build's re-framing is a field nothing reads.
  const { normal: _n, ...rest } = e;
  const out = { ...rest, at: { x: placed.x, y: placed.y }, rotation, tilt, ...content } as E;
  if (tilt === undefined) delete out.tilt;
  return placed.z === 0 && e.elevation === undefined ? out : { ...out, elevation: placed.z };
}

/**
 * A SOLID turned by `angle` about the WORLD axis through `o` with unit
 * direction `k` — any axis, not only a vertical one (spec.md §16.1, §16.13).
 *
 * The solid's own frame, worked directly as `mirrorSolidInWorld` works its
 * reflection: the base point turns about the axis, and the orientation
 * `tilt·R(rotation)` becomes `Q·tilt·R(rotation)` with Q the turn. A rotation
 * keeps handedness, so nothing in the primitive changes.
 *
 * Where the result stands upright — a turn about a vertical axis, or one that
 * brings a leaning body back up — the bearing takes all of it and no tilt is
 * written, so the body stores what a plan ROTATE would have. Otherwise the
 * bearing is kept and the turn goes into the tilt, which is what
 * `rotateEntity` does for a tilted body in plan.
 */
function rotateSolidInWorld<E extends SolidEntity | SurfaceEntity>(e: E, o: Point3, k: Point3, angle: number): E {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const base = { x: e.at.x - o.x, y: e.at.y - o.y, z: (e.elevation ?? 0) - o.z };
  const b = turn(base, k, cos, sin);
  const placed = { x: o.x + b.x, y: o.y + b.y, z: o.z + b.z };

  const q = tiltThen(isUpright(e.tilt) ? NO_TILT : (e.tilt as Quaternion), tiltAbout(k, angle));
  const ez = spinBy(q, { x: 0, y: 0, z: 1 });
  let rotation = e.rotation;
  let tilt: Quaternion | undefined = q;
  if (Math.abs(ez.z - 1) < 1e-12) {
    // Upright: the whole orientation is a bearing. Read it off the local X axis.
    const [c, s] = [Math.cos(e.rotation), Math.sin(e.rotation)];
    const ex = spinBy(q, { x: c, y: s, z: 0 });
    rotation = Math.atan2(ex.y, ex.x);
    tilt = undefined;
  }

  // ⚠ A `normal` is dropped, as MIRROR drops it: a solid has no plane, and one
  // left on it by an earlier build's stamp or re-framing is a field nothing reads.
  const { normal: _n, ...rest } = e;
  const out = { ...rest, at: { x: placed.x, y: placed.y }, rotation, tilt } as E;
  if (tilt === undefined) delete out.tilt;
  return placed.z === 0 && e.elevation === undefined ? out : { ...out, elevation: placed.z };
}

/**
 * Mirror an entity in a WORLD plane, whatever plane the entity is on
 * (spec.md §16.1, `plan.md` 4.10(b)).
 *
 * ⚠⚠ **A reflection REVERSES orientation, and that is not a detail.** The frame
 * it maps the entity's onto is LEFT-handed, so the induced 2D map has
 * determinant −1: it is a mirror in the plane, not a rotation of it. That is why
 * this calls `mirrorEntity` rather than `rotateEntity`, and it is what makes an
 * arc come out with its endpoints swapped — arcs are stored always-CCW, so a
 * reflection has to renumber them and this file's header says so.
 *
 * ⚠ `[[c, s], [s, −c]]` is a reflection about the line at HALF the measured
 * angle. Hence `phi / 2` below, and it is the one line here that is a formula
 * rather than a construction — pinned by a test that mirrors a known point.
 *
 * ⚠ **Two points and an axis, not a plane normal**, so the plan case can hand
 * `mirrorEntity` the drafter's own two points unchanged. Deriving a normal and
 * rebuilding a line from it describes the SAME line in different floating-point
 * numbers, and §16.1's rule is that a drawing which never leaves the plan
 * serialises exactly as it did. `a` and `b` are the picked points in the world;
 * `axis` is the construction plane's normal, the third direction the mirror
 * plane contains.
 */
export function mirrorEntityInWorld(
  e: Entity,
  a: Point3,
  b: Point3,
  axis: Point3,
): Entity {
  if (isOnWorldPlane(e) && isWorldNormal(canonicalNormal(axis))) {
    return mirrorEntity(e, { x: a.x, y: a.y }, { x: b.x, y: b.y });
  }
  const span = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const m = normalize3(cross3(span, axis));
  // Two coincident points, or a span along the axis itself: no mirror plane is
  // determined. The entity comes back untouched, which is what reflecting in
  // nothing is — the command refuses coincident points before reaching here.
  if (!m) return e;
  // ⚠⚠ A SOLID is not on a plane, so it does not go through the re-framing
  // below. That path re-expresses a PLANAR entity in the frame of its reflected
  // plane, and for a solid it wrote a `normal` — a field nothing that draws a
  // solid reads — and reflected the body in the wrong plane: on a tilted UCS a
  // mirrored box came back neither where nor which way the reflection put it.
  // ⚠ A SURFACE likewise — a solid's frame, so a solid's reflection, its faces
  // flipped in local Y where a solid's primitive is (`mirrorSurfaceFaces`).
  if (e.type === "solid" || e.type === "surface") return mirrorSolidInWorld(e, a, m);
  const origin = a;
  const n = normalOf(e);
  const from = planeFrame(n);
  const flipped = canonicalNormal(reflect(n, m));
  const to = planeFrame(flipped);
  const phi = reframe(to, reflect(from.x, m));
  const before = unplace(origin, from);
  const after = unplace(origin, to);
  const half = phi / 2;
  const axisEnd = {
    x: before.point.x + Math.cos(half),
    y: before.point.y + Math.sin(half),
  };
  const flippedEntity = mirrorEntity(e, before.point, axisEnd);
  const slid = translateEntity(
    flippedEntity,
    after.point.x - before.point.x,
    after.point.y - before.point.y,
  );
  return onPlane(slid, flipped, (e.elevation ?? 0) + (after.elevation - before.elevation));
}

/**
 * The two world endpoints of an entity that has exactly two, or null.
 *
 * ⚠ LINE and a TWO-VERTEX POLYLINE only. Both are planar under ANY motion of
 * either endpoint, because two points always lie in a plane — which is the whole
 * reason they can be stretched out of plane at all.
 */
function twoWorldEnds(e: Entity): { f: PlaneFrame; elev: number; w: [Point3, Point3] } | null {
  const pts =
    e.type === "line"
      ? [e.a, e.b]
      : e.type === "polyline" && e.vertices.length === 2
        ? [e.vertices[0]!, e.vertices[1]!]
        : null;
  if (!pts) return null;
  const f = planeFrame(normalOf(e));
  const elev = e.elevation ?? 0;
  return { f, elev, w: [place(pts[0]!, f, elev), place(pts[1]!, f, elev)] };
}

/**
 * A two-point entity STRETCHED out of its own plane (spec.md §6.6, §16.1).
 *
 * ⚠⚠ **§6.6 refused this for every entity, on a reason that is false for these
 * two.** The refusal says the result would be "off its own plane, which a
 * drawing cannot store" — and a drawing stores it perfectly well. Measured with
 * shipped behaviour: `rotateEntityInWorld` on a plan line, 45° about world X,
 * yields endpoints at world Z **0 and 7.071**, held as 2D coordinates plus a
 * normal. A line through two points is planar BY DEFINITION; moved out of plane
 * it is on a DIFFERENT plane, not on none. The rule was true of the union's
 * general member — a polyline of three or more vertices genuinely does go
 * non-planar — and was applied to members that cannot violate it.
 *
 * **The new plane is the one nearest the old**, which is Draft PM's ruling and
 * its reason is the drafter's: they moved a point, the entity belongs where they
 * put it, and the normal is bookkeeping that should change as little as
 * possible. Anything else turns a drag into a rotation nobody asked for.
 *
 *     d  = normalize(p1 − p0)      the new direction, in world
 *     n' = normalize(n − (n·d)d)   the old normal, less its component along d
 *
 * ⚠⚠ **NULL when `n` is parallel to `d`, and that is a POINT singularity rather
 * than a band — measured, not assumed.** Every residual `r > 0` between the
 * moving end and directly-above gives a definite answer; at exactly `r = 0`
 * there is none. And the limit does not converge: at `r = 1e-9`, six bearings
 * around the circle give six DIFFERENT planes, as far apart as they are at
 * `r = 1`. The answer is decided entirely by the direction of a vanishing
 * vector, so refusing needs no invented tolerance — `normalize3` returning null
 * IS the condition, and a chosen epsilon would only move an exact question.
 *
 * ⚠ Reachable, checked before the refusal was written: it needs the drafter to
 * drag the moving end to sit exactly over the fixed one, which a snap makes
 * ordinary.
 */
export function stretchTwoPointOutOfPlane(
  e: Entity,
  /** Which of the two ends the window caught. */
  moved: readonly [boolean, boolean],
  delta: Point3,
): Entity | null {
  const ends = twoWorldEnds(e);
  if (!ends) return null;
  const w: [Point3, Point3] = [
    moved[0] ? add3(ends.w[0], delta) : ends.w[0],
    moved[1] ? add3(ends.w[1], delta) : ends.w[1],
  ];
  const d = normalize3(sub3(w[1], w[0]));
  // A stretch that collapses the entity to a point has no direction and so no
  // plane; the caller refuses it exactly as it refuses the parallel case.
  if (!d) return null;
  const n = normalOf(e);
  const along = dot3(n, d);
  const next = normalize3({ x: n.x - d.x * along, y: n.y - d.y * along, z: n.z - d.z * along });
  if (!next) return null;

  const nf = planeFrame(canonicalNormal(next));
  const a = unplace(w[0], nf);
  const b = unplace(w[1], nf);
  /**
   * ⚠ Both endpoints land at the SAME elevation by construction — `n'` is
   * perpendicular to `d`, so the plane through `w[0]` with that normal contains
   * `w[1]` too. Asserted in the gate rather than trusted here.
   */
  if (e.type === "line") {
    return { ...e, a: a.point, b: b.point, normal: nf.z, elevation: a.elevation };
  }
  if (e.type === "polyline") {
    return {
      ...e,
      vertices: [
        { ...e.vertices[0]!, x: a.point.x, y: a.point.y },
        { ...e.vertices[1]!, x: b.point.x, y: b.point.y },
      ],
      normal: nf.z,
      elevation: a.elevation,
    };
  }
  return null;
}

const add3 = (a: Point3, b: Point3): Point3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub3 = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/**
 * A PAGE-space entity into the world, under an underlay's placement.
 *
 * ⚠⚠ **`PdfSheet.extractIn` returns geometry in the PDF's own coordinates** — a
 * stroke at page (20, 20) arrives as a polyline at (20, 20) — and EXTRACT
 * committed those onto the drawing untouched. A drafter tracing a sheet placed
 * at `at: (5, 7), scale: 2` got their geometry at the raw page numbers instead
 * of under the page they were pointing at. The rectangle went IN through
 * `unplacePagePoint`; this is the return trip, which did not exist.
 *
 * ⚠ **The composition is `placePagePoint`'s, entity-wise**: the flip is
 * innermost, then the scale, then the rotation, then the offset. Stated by
 * reusing the four transforms rather than by multiplying a matrix here, so a
 * type that gains a field — the way `spline` gained `nurbs` — is carried by the
 * code that already knows about it instead of by a second implementation that
 * would not.
 */
export function placePageEntity(
  u: Pick<UnderlayEntityFields, "at" | "rotation" | "scale" | "mirrored">,
  e: Entity,
): Entity {
  const origin: Point = { x: 0, y: 0 };
  // ⚠ About the page's OWN Y axis, before anything else touches it, which is
  // what makes `mirrored` survive a later rotation.
  let out = u.mirrored ? mirrorEntity(e, origin, { x: 0, y: 1 }) : e;
  if (u.scale !== 1) out = scaleEntity(out, origin, u.scale);
  if (u.rotation !== 0) out = rotateEntity(out, origin, u.rotation);
  return translateEntity(out, u.at.x, u.at.y);
}
