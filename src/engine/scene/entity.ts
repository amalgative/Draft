import type { Bounds, Point } from "../viewport/camera";
import type { TextField, TextRun } from "./textRuns";
import {
  arcBounds,
  arcMidpoint,
  arcStart,
  arcEnd,
  bulgeToArc,
  circleBounds,
  pointAtAngle,
  pointOnArc,
  tessellateArc,
  type Arc,
} from "../geometry/arc";
import { arcIntersectsBox, segmentIntersectsBox } from "../geometry/intersect";
import {
  flattenSpline,
  pointOnSpline,
  splineBounds,
  type Spline,
} from "../geometry/spline";
import {
  closestOnEllipse,
  ellipseAt,
  ellipseBounds,
  ellipseEnd,
  ellipsePointAt,
  ellipseStart,
  flattenEllipse,
  isFullEllipse,
  QUADRANT_PARAMS,
  type Ellipse,
} from "../geometry/ellipse";
import { closestOnSegment, dist, eq, isZero, TAU } from "../geometry/vec";
import { sameTolerance, type Tolerance } from "../geometry/tolerance";
import {
  bsplineRefusal,
  defaultSampleTolerance,
  sampleBSplineWithin,
  type BSpline,
} from "../geometry/bspline";
import { isWorldNormal, sameNormal, WORLD_NORMAL } from "../geometry/plane";
import { crossesBox, distanceTo as distanceToXLine } from "../geometry/xline";
import { estimateTextWidth, LINE_SPACING, type TextStyle } from "./textStyle";
import { textGlyphCorners, textGlyphHit, textLineCount } from "./textExtent";
import type { DimensionEntityFields } from "./dimension";
import type { BlockRefEntityFields } from "./block";
import { placedCorners, type UnderlayEntityFields } from "./underlay";
import { imageCorners, type ImageEntityFields } from "./image";
import { worldComponentGrips, type BlockLookup } from "./worldComponentGrips";
import type { HatchEntityFields } from "./hatch";
import type { ViewportEntityFields } from "./layout";
import type { SolidEntityFields } from "./solid";
import {
  surfaceBounds,
  surfaceDistance,
  surfacePlan,
  type SurfaceEntityFields,
} from "./surface";
import type { ArrayEntityFields } from "./arrayEntity";
import {
  drawnHeightsOf,
  tableCorners,
  tableGripPoints,
  worldToTable,
  type TableEntityFields,
} from "./tableEntity";
import { arrayGrips } from "./arrayGrips";
import {
  applyTilt,
  featureEdges,
  isUpright,
  solidEdges,
  solidFaces,
  solidFootprint,
  solidOutlineHit,
  solidPlanBounds,
  type Point3,
} from "./solid";
import { viewportLoop, viewportRect } from "./layout";
import { loopsBounds } from "./hatch";
import { pointInLoop } from "../hatch/clip";
import { dimensionSpine } from "../dimension/linearGeometry";
import { dimensionGrips } from "../dimension/dimensionGrips";

/**
 * The entity model. Everything in a drawing is one of these.
 *
 * All coordinates are world space, Y-up, full double precision (plan.md §3.1,
 * §3.7 — round only at display, never on commit).
 *
 * Only `line` exists so far; the union grows per plan.md Phase 1.2. New types
 * add a variant here plus a `case` in the three exhaustive switches below, which
 * TypeScript will demand — that is deliberate, so a new entity type cannot ship
 * without bounds and hit-testing.
 */
export type EntityId = string;

/** Appearance that resolves through the layer unless overridden (spec.md §7.1). */
export const BY_LAYER = "ByLayer" as const;
export const BY_BLOCK = "ByBlock" as const;
export type Inherited<T> = T | typeof BY_LAYER | typeof BY_BLOCK;

/**
 * A colour that means "whatever reads against what is behind it" — the
 * conventional colour 7, which is white on a dark screen and BLACK on paper.
 *
 * ⚠⚠ **Without it the default layer plotted nearly invisible.** Layer 0 held the
 * literal `#d8dce3`, which is right on the dark model canvas and is pale grey on
 * a white sheet — on screen in paper space, and in the PDF. The drawing was
 * there; you simply could not read it. Nothing was wrong with any one of those
 * three facts.
 *
 * ⚠ **Only the DEFAULT is background-aware, and that is the whole design.** A
 * colour a drafter CHOSE is literal, always — pale yellow stays pale yellow, or
 * this becomes a renderer second-guessing a decision. The default is the only
 * colour that has to work on both surfaces, because it is the only one nobody
 * picked. A luminance heuristic over every colour would be the opposite: it
 * would darken the hatch someone deliberately made faint.
 *
 * It resolves through `AppearanceDefaults.color`, which each surface already
 * supplies correctly — `colors.defaultStroke` on screen, `#000000` in the plot —
 * so the machinery was in place and the default layer just never reached it.
 */
export const BY_BACKGROUND = "ByBackground" as const;

export interface EntityBase {
  readonly id: EntityId;
  /** Owning layer id. Appearance resolves through it unless overridden. */
  layerId: string;
  /** CSS colour, or ByLayer/ByBlock. */
  color: Inherited<string>;
  /** Lineweight in millimetres, or ByLayer/ByBlock (spec.md §7.3). */
  lineweight: Inherited<number>;
  /** Named linetype, or ByLayer/ByBlock (spec.md §7.2). */
  linetype: Inherited<string>;
  /**
   * How much of the background shows through this object — DXF's group 440,
   * DWG's `ENC` payload behind flag `0x2000`.
   *
   * 0 is opaque and 1 is invisible, which is the conventional "Transparency %"
   * over a hundred. **It is not an alpha and it is not `UnderlayEntity.fade`**,
   * which is one: the two run in opposite directions and a renderer that hands
   * this number to `globalAlpha` unconverted makes every opaque object vanish.
   *
   * ⚠ **ABSENT MEANS BYLAYER**, stored sparsely for `plotStyle`'s reason — a
   * drawing where nothing overrides its layer carries no field, so nothing
   * about its bytes or its equality changes because transparency exists.
   *
   * ⚠⚠ **`ByBlock` is the case that actually occurs.** Across the three real
   * drawings in the corpus, every one of the 1,231 entity-level 440 groups is
   * `0x01000000`, ByBlock, and **not one carries a literal value** — so an
   * implementation that read only the value form would decode the whole corpus
   * as "no transparency" and look right while reading nothing. The transparency
   * a drafter can actually see in those files is on a LAYER, one of 96, and it
   * reaches these entities through this field's ByLayer default.
   */
  transparency?: Inherited<number>;
  /**
   * A plot style of this object's own, overriding its layer's (spec.md §13.1b).
   *
   * ABSENT MEANS BYLAYER, stored sparsely exactly as `elevation` and `normal`
   * are — a drawing that never overrides one carries no field, and nothing about
   * its file or its equality changes because per-entity plot styles exist.
   *
   * ⚠ **The RESOLUTION for this was built and tested before the field existed.**
   * `effectivePlotStyle(table, layerStyleName, entityStyleName)` has taken the
   * third argument since plot styles landed, `plotStyle.test.ts` asserts that the
   * entity's wins over the layer's — and the only caller passed two arguments,
   * because no entity could carry a name. §13.1b recorded the feature as blocked
   * on the Properties palette; what it was actually missing was this line.
   *
   * It is a NAME, resolved against whichever table the layout plots through, so
   * an unknown name falls through to the layer's exactly as `findPlotStyle`
   * already handles a layer's unknown name.
   */
  plotStyle?: string;
  /**
   * The id of this object's own MATERIAL in the drawing's material table — see
   * `material.ts`. **Kept, not drawn**: nothing renders it until materials land
   * post-1.0 (`docs/internal/MATERIALS_SCOPE.md` §6).
   *
   * ⚠ **ABSENT MEANS "BY LAYER"**, stored sparsely for `plotStyle`'s reason, and
   * it is the 3DM authoring application's `MaterialFromLayer` exactly. Draft
   * layers carry no material yet, so by-layer currently resolves to none — the
   * importer REPORTS a 3DM layer that had one rather than folding it onto every
   * object here, which would turn one layer assignment into hundreds of object
   * ones on the way back out.
   *
   * ⚠ An ID and not a name: one 3DM model had five materials all named
   * `White`, each on a different object.
   */
  material?: string;
  /**
   * DRAW ORDER — which entity is on top where two of them cover the same paper.
   *
   * ABSENT MEANS 0, the ground floor, stored sparsely exactly as `elevation`,
   * `normal` and `plotStyle` are: a drawing where nobody has ever run DRAWORDER
   * carries no field about draw order, and nothing about its file, its DXF or
   * its equality changes because the feature exists.
   *
   * ⚠⚠ **It is only HALF the order, and the other half is ARRIVAL.** Almost
   * every entity in a real drawing sits at 0, so this number cannot break ties
   * on its own; `EntitySpace` keeps the arrival counter and
   * `drawOrder.ts` holds the comparator that reads both. Sorting on this field
   * alone gives an order that is stable within a session and different after a
   * reload, which is worse than having none.
   *
   * ⚠ A FLOAT, because "put this one just above that one" has to land strictly
   * between two existing values. `drawOrder.ts` explains what happens when the
   * floats between them run out — it is a real case, and it is handled rather
   * than hoped about.
   */
  order?: number;
  /**
   * The normal of the plane this entity's coordinates are expressed in
   * (spec.md §16.1, `plan.md` 4.10).
   *
   * ABSENT MEANS +Z — the WCS XY plane — so a purely 2D drawing carries no field
   * at all, exactly as `elevation` and `thickness` do, and nothing about its
   * file, its DXF or its equality changes because tilted planes exist.
   *
   * **The in-plane axes are DERIVED from it**, by DXF's arbitrary axis algorithm
   * in `geometry/plane.ts`, and are deliberately not stored: a plane has two
   * degrees of freedom and the third — rotation within the plane — is already
   * expressed in the coordinates below. Storing a frame would store state that
   * can disagree with the geometry it describes, and would make two entities a
   * drafter drew on ONE plane under differently-turned UCSs answer "not
   * coplanar". `plan.md` 4.10 records the alternatives and why each loses.
   *
   * The consequence, and it is the whole cost of the feature: **the points below
   * are IN-PLANE coordinates, not world coordinates.** They coincide for every
   * entity on the world plane, which is every entity in a 2D drawing.
   * `place`/`worldPathsOf` produce world 3D; `Drawing.displayed` produces what
   * the 2D pane draws, which is the plan PROJECTION.
   */
  normal?: Point3;
  /**
   * Distance from the entity's own plane along its NORMAL (spec.md §16.1, §16.8).
   *
   * ABSENT MEANS ZERO. Stored sparsely on purpose: a purely 2D drawing — which
   * is every drawing today — carries no elevation field at all, so nothing about
   * its file, its DXF or its equality changes because 3D exists.
   *
   * This is the whole of what Phase 4.0 adds to the entity model, and the shape
   * matters more than the field: an entity is PLANAR and holds its distance from
   * a plane. It does NOT gain a third ordinate per vertex. That is what keeps
   * the geometry kernel, TRIM, OFFSET and FILLET operating in two dimensions —
   * where they are correct and tested — instead of being rewritten as 3D
   * operations that would still be asked to work in a plane almost every time.
   * Genuinely non-planar geometry gets its own entity type when something needs
   * it (§16.1); it does not get bolted onto these.
   */
  elevation?: number;
  /**
   * ⚠⚠ **The entity is HIDDEN — DXF's group 60, and 57% to 76% of the real
   * drawings carry it.**
   *
   * Not a layer being off and not a layer frozen: **both of those are zero in
   * those files.** It is set on the entity, it is how a drafter parks working
   * geometry, and Draft read it nowhere — so the drawings came in with every
   * hidden object drawn, and went back out with no flag, so a consultant saw
   * them too.
   *
   * ⚠ **ABSENT MEANS VISIBLE**, stored sparsely for `elevation`'s reason: a
   * drawing with nothing hidden carries no field and its saved bytes do not
   * change.
   *
   * ⚠⚠ **NOT `consumedBy`, and not a general display-state mechanism.**
   * `consumedBy` hides an extrude's source *because of a relationship to another
   * entity*; this is a property of the entity itself, and putting the second in
   * the first is how a field ends up collecting what it was never about.
   *
   * ⚠ **Per-entity TRANSPARENCY does not belong here either** — it is
   * {@link EntityBase.transparency}, a number rather than a flag. **"It
   * generalises" is the assumption worth testing before it is made**; this
   * field is one flag, named for what it is.
   *
   * ⚠⚠ **This paragraph said transparency was `XDATA` under `AcCmTransparency`
   * with 30 of them, and BOTH halves were about LAYERS.** Measured on
   * `basement_v1.dxf`: the 30 `AcCmTransparency` xdata groups are on LAYER
   * records, and per-ENTITY transparency is group 440, of which that file
   * carries 836. A note giving a different read path AND a count twenty-seven
   * times too small is the kind of claim that retires a feature — the count
   * made it sound too rare to bother with, and the read path sent anyone who
   * did bother to the wrong parser.
   */
  hidden?: true;
  /**
   * Depth the entity is swept along its plane normal (spec.md §16.8).
   *
   * ABSENT MEANS ZERO, stored sparsely for the same reason as `elevation`: a
   * flat drawing carries no field.
   *
   * A thickened entity is a SURFACE, not a solid. A closed polyline with
   * thickness looks like a box in a shaded view and is not one: it has no
   * volume, it is not a valid boolean operand, and both of its sides are
   * visible. That difference is real and §16.8 refuses to hide it — EXTRUDE
   * (§16.11) is how a solid is made.
   *
   * May be NEGATIVE, extruding below the plane.
   *
   * Annotation is exempt. Text, dimensions and hatches are flat by definition,
   * so the property is not offered on them rather than offered and ignored.
   */
  thickness?: number;
  /**
   * The derived entity this one is the editable SOURCE of (spec.md §16.11).
   *
   * A profile handed to EXTRUDE is consumed, not deleted: it stays in the
   * drawing so the solid can be regenerated from it, and is hidden from view and
   * from selection so the drawing is not littered with a duplicate outline at
   * the base of every extrusion. Deleting it instead would throw away the thing
   * the user will want to edit; leaving it visible is the other bad option.
   *
   * ABSENT MEANS "ordinary geometry", stored sparsely like `elevation`, so
   * nothing about a drawing without solids changes.
   *
   * It is a plain back-pointer and NOT the dependency edge — §3.10's graph owns
   * that, in the other direction, and is rebuilt from the entities rather than
   * persisted. This field is what `visible` and `selectable` read.
   */
  consumedBy?: EntityId;
  /**
   * What GENERATED this entity, as a graph key (spec.md §17.3).
   *
   * A generator that makes geometry makes **entities in the drawing**. They draw,
   * snap, plot, export to DXF, appear in the 3D pane and can be selected — they
   * are not a preview of a drawing, they are the drawing. What they do not offer
   * is direct editing: §17.4 refuses that with a reason, and `DETACH` is the way
   * out.
   *
   * ABSENT MEANS "ordinary geometry", stored sparsely like `elevation` and
   * `consumedBy`, so a drawing with no generator in it is byte-identical to one
   * from before this existed.
   *
   * ⚠ **A GRAPH KEY, not an `EntityId` — and this is the difference from
   * `consumedBy` above.** `consumedBy` points at an entity, so it is an
   * `EntityId`. This points into §3.10's graph, whose namespaces are
   * `entity:`, `block:` and `node:` (§17.1) — so the value is `node:<id>`, and a
   * product built on this engine may add its own namespace beside those.
   *
   * ⚠ **Deliberately OPAQUE to everything in `engine/`.** Nothing here parses it
   * beyond its namespace prefix, and nothing here may: an entity that knew *what
   * kind of thing* generated it would be an entity carrying someone else's
   * semantics, and every consumer would start switching on it. A line in this
   * drawing is a line. `generatorNamespace` in `./generated.ts` is the only
   * reader, and all it produces is a noun for a message.
   *
   * It is not the dependency edge — §3.10's graph owns that, in the other
   * direction, and is rebuilt from the entities rather than persisted.
   */
  generatedBy?: string;
  /**
   * The name of the group this object is in (spec.md §7.7).
   *
   * ABSENT MEANS "in no group", stored sparsely like `elevation` and
   * `plotStyle`, so a drawing that never groups anything carries no field and
   * nothing about its file or its equality changes because groups exist.
   *
   * ⚠ **This IS the group.** There is no group table anywhere: a group is the
   * set of objects naming it, and its identity is that name. §7.7 argues the
   * whole decision, and three consequences fall out of it that a table would
   * have had to implement — erasing a member takes it out of its group and undo
   * puts it back, a group whose last member goes ceases to exist, and an object
   * is in at most one group so there is no cascade to define.
   */
  group?: string;
  /**
   * Is this entity sized in PAPER units rather than model units (spec.md §8.8)?
   *
   * ABSENT MEANS NO, stored sparsely like `elevation`: a drawing with no
   * annotative objects carries no field, so nothing about its file or its
   * equality changes because the feature exists.
   *
   * Only the four kinds §8.8 lists can be annotative — text, dimensions, hatches
   * and block references — and `canBeAnnotative` says so exhaustively rather
   * than by default, so a new entity type cannot quietly inherit a flag nothing
   * honours. A LINE is model geometry: it is a wall, and a wall does not change
   * size because the sheet does.
   */
  annotative?: boolean;
  /**
   * The annotation scales this entity participates in (spec.md §8.8).
   *
   * **ABSENT MEANS EVERY SCALE**, which is not the usual sparse-field default
   * and is chosen for a specific reason: it is what an annotative entity DID
   * before this field existed, so every drawing written by an earlier build
   * carries no list and behaves exactly as it did. A list that meant "none" or
   * "only the current one" would make those drawings' labels vanish on load.
   *
   * `ANNOTATIVE` stamps the current scale when it makes something annotative, so
   * anything created from now on has a real list and §8.8's other three features
   * — ANNOALLVISIBLE, ANNOAUTOSCALE and the selection ghosts — are not vacuous.
   * `OBJECTSCALE` is how a drafter adds and removes scales afterwards.
   *
   * Only meaningful with `annotative` set; `scalesOf` reads the two together so
   * no consumer has to remember that.
   */
  scales?: number[];
  /**
   * §8.8's PER-SCALE POSITION, as an OFFSET from the authored point.
   *
   * ⚠⚠ **An offset rather than a position, and that is the answer to the
   * question §8.8 raises and does not settle**: *"WHICH position. A text entity
   * has one insertion point, a dimension has three defining points and a line
   * point, and a hatch has none at all."* **A delta is well defined over all
   * three without enumerating them** — `translateEntity` already knows which
   * points each type has, so this reuses a solved question instead of answering
   * a new one.
   *
   * ⚠ **Sparse, and absent means "never nudged"**, which is what every drawing
   * written before this field existed carries. A list that meant "zero at every
   * scale" would be the same thing spelled expensively.
   *
   * ⚠⚠ **Only a GRIP writes one.** The format owner's own rule: *"you can only modify
   * the representation that matches the current annotation scale with grip
   * editing. Standard editing commands, such as MOVE and SCALE, cannot be used
   * to modify representations of an annotative object."* **So MOVE moves the
   * OBJECT and every one of `translateEntity`'s twelve callers keeps its current
   * behaviour** — `wblock`, the clipboard and the node graph are not a drafter
   * nudging a label and must not start recording offsets.
   *
   * ⚠ Not carried by every annotative type — see `canOffsetPerScale`. A
   * dimension's points belong to its associativity and a hatch has no position
   * at all.
   */
  scaleOffsets?: { scale: number; dx: number; dy: number }[];
}

export interface LineEntity extends EntityBase {
  readonly type: "line";
  a: Point;
  b: Point;
}

/**
 * A POINT (spec.md §5.7): one coordinate and nothing else.
 *
 * **The one entity with no extent of its own**, which is what makes it different
 * from everything else here rather than a degenerate line. §5.7: "Points have no
 * dimension, so they are always drawn as a symbol" — the symbol's shape and size
 * are DRAWING-WIDE settings (`PDMODE`, `PDSIZE`), not fields on the entity, so
 * changing either "updates every point in the drawing immediately" without
 * touching a single one of them.
 *
 * That is also why it carries no size field a drafter could set per point: two
 * points at different sizes would be two symbols meaning the same thing, and the
 * Node snap (§2.5) would have to explain which it landed on.
 */
export interface PointEntity extends EntityBase {
  readonly type: "point";
  at: Point;
}

export interface CircleEntity extends EntityBase {
  readonly type: "circle";
  center: Point;
  radius: number;
}

/** Stored CCW from startAngle to endAngle, per the kernel convention. */
export interface ArcEntity extends EntityBase {
  readonly type: "arc";
  center: Point;
  radius: number;
  startAngle: number;
  endAngle: number;
}

/**
 * An ellipse or elliptical arc (spec.md §5.6).
 *
 * Stored as §5.6 specifies — centre, major axis endpoint RELATIVE to the centre,
 * and the minor/major ratio. `ellipse.ts` explains why the axis is a vector
 * rather than a length plus a tilt angle.
 *
 * `startParam`/`endParam` are PARAMETERS, not angles, and only equal angles on a
 * circle. §5.6 says "prompt for start and end angles", which is what the COMMAND
 * asks for and what the properties palette shows; the conversion happens at that
 * boundary. Storing parameters is what DXF does and what makes every consumer's
 * subdivision uniform — see the note at the top of `ellipse.ts`.
 */
export interface EllipseEntity extends EntityBase {
  readonly type: "ellipse";
  center: Point;
  major: Point;
  ratio: number;
  startParam?: number;
  endParam?: number;
}

/**
 * A spline (spec.md §5.8) — a smooth curve THROUGH its points.
 *
 * The points stored are the points the drafter picked, which is what makes
 * grips, snaps and SPLINEDIT obvious: every one of them is on the curve. See
 * `geometry/spline.ts` for why that is the representation rather than a control
 * net, and what it costs.
 *
 * Tangents are DIRECTIONS in radians, stored sparsely: absent means the natural
 * end condition, so a plain spline carries no tangent fields at all.
 */
/**
 * A NURBS, as a file describes one — control points the curve need not pass
 * through, a knot vector, and optional weights.
 *
 * ⚠⚠ **§5.8 refused this and a ruling reversed that on 2026-09-03**, on a
 * measurement rather than a preference: §13.2 decided how to read an incoming
 * spline on the premise that *"most splines a drafter drew in another CAD tool"*
 * carry fit points. Counted straight out of the DXF across three of the real
 * drawings — **16 of 10,194 do. 0.16%.** The case §13.2 treats as the common one
 * essentially never fires, and the fallback it calls an approximation is
 * everything.
 *
 * §5.8's reasoning was never wrong, and it still holds for what it was about:
 * a curve a DRAFTER draws is a curve through their points, and CV grips sit in
 * empty space. What it did not cover is a curve that ARRIVES already being a
 * NURBS, where the choice is not between two models but between the file's
 * curve and an approximation of it.
 */
export interface SplineNurbs {
  readonly degree: number;
  /** The control net. Not on the curve, except at a clamped end. */
  readonly controls: Point[];
  readonly knots: number[];
  /** Absent means all 1 — a polynomial spline rather than a rational one. */
  readonly weights?: number[];
}

export interface SplineEntity extends EntityBase {
  readonly type: "spline";
  /**
   * §5.8's fit points, and **meaningless when `nurbs` is present.**
   *
   * ⚠⚠ Two representations on one entity is how a drawing comes to disagree with
   * itself, so the rule is single-source rather than hopeful: **when `nurbs` is
   * set, it IS the curve** and nothing derives geometry from `points`. The
   * compiler enforces it — `splineOf`, the fit-point view, takes a
   * `FitPointSpline`, so every site that could be handed a control-vertex spline
   * has to say what it does about one.
   */
  points: Point[];
  closed: boolean;
  startTangent?: number;
  endTangent?: number;
  /** Present when this curve is a NURBS in its own right. See `SplineNurbs`. */
  nurbs?: SplineNurbs;
}

/**
 * A spline that is §5.8's interpolating curve through fit points.
 *
 * ⚠ The narrowing is the point: `splineOf` cannot be handed a control-vertex
 * spline by accident, so adding `nurbs` did not silently give 21 consumers a
 * curve they would have read as fit points and drawn wrong.
 */
export type FitPointSpline = SplineEntity & { nurbs?: undefined };

/**
 * A construction line (spec.md §5.9) — infinite in both directions, or in one.
 *
 * **XLINE and RAY are ONE type with a flag**, because they are the same geometry
 * with one end: splitting them would double every exhaustive switch to say the
 * same thing twice. `ray` is sparse — absent means infinite both ways, which is
 * the commoner of the two and keeps an xline's file free of a field about rays.
 *
 * The direction is a unit VECTOR rather than an angle, for the reason
 * `ellipse.ts` gives about its major axis: a vector has no wrap, transforms by
 * the same matrix as everything else, and cannot drift out of step with itself.
 */
export interface XLineEntity extends EntityBase {
  readonly type: "xline";
  /** A point the line passes through; for a RAY, the end it starts at. */
  at: Point;
  /** Unit direction. A ray runs from `at` this way and not the other. */
  dir: Point;
  /** Absent means an XLINE, infinite both ways. */
  ray?: boolean;
}

/**
 * A polyline vertex. `bulge` describes the curvature of the segment FOLLOWING
 * this vertex (spec.md §5.2) — zero is straight, ±1 a semicircle, sign gives
 * direction. The last vertex's bulge applies to the closing segment when
 * `closed` is set, and is ignored otherwise.
 */
export interface PolyVertex extends Point {
  bulge: number;
}

export interface PolylineEntity extends EntityBase {
  readonly type: "polyline";
  vertices: PolyVertex[];
  closed: boolean;
  /** World-space rendered width (spec.md §5.2) — NOT lineweight, which is screen-space. */
  width?: number;
}

/**
 * §5.14's REGION — a closed AREA, as opposed to a closed curve.
 *
 * ⚠⚠ **`loops[0]` is the outer boundary and every loop after it is a HOLE.** That
 * is the one thing neither a polyline nor `BOUNDARY` can express, and it is the
 * whole reason this entity exists rather than being a third name for a closed
 * polyline: subtract a circle from a square and the result is an area with a
 * hole in it, which no single polyline can hold.
 *
 * ⚠ **The loops are `PolyVertex[]`, exactly as a polyline's are**, so a bulge
 * carries an arc and every existing routine that walks a closed polyline can walk
 * a region's boundary unchanged. A region whose loop segments were a new shape
 * would have needed its own hit-testing, its own flattening and its own DXF
 * writer, all of them second implementations of things §5.2 already does.
 *
 * ⚠ **No repeated closing point**, the arrangement's own convention and
 * `BOUNDARY`'s: the last vertex joins the first, and its bulge carries that
 * closing segment. Closing the array as well leaves a zero-length segment that
 * grips can select and OFFSET divides by.
 *
 * ⚠ **One entity is one CONNECTED area.** A union of two shapes that do not touch
 * produces two regions rather than one entity with two faces — the drafter can
 * select and move them independently, which is what they would expect of two
 * separate things, and the alternative needs a face concept nothing else in Draft
 * has.
 */
export interface RegionEntity extends EntityBase {
  readonly type: "region";
  /** Outer boundary first, then holes. Each closed, none repeating its first point. */
  loops: PolyVertex[][];
}

/** Horizontal and vertical placement of text relative to its insertion point. */
export type TextHAlign = "left" | "center" | "right";
export type TextVAlign = "baseline" | "bottom" | "middle" | "top";

/**
 * Text (spec.md §8.2). ONE entity for both single- and multi-line: giving it a
 * `wrapWidth` makes it wrap, which is why there is no TEXT/MTEXT split (§0.1).
 */
export interface TextEntity extends EntityBase {
  readonly type: "text";
  /** Insertion point, interpreted per the alignment fields. */
  at: Point;
  content: string;
  /**
   * §8.2's INLINE PER-RUN FORMATTING, as RANGES into `content`.
   *
   * ⚠⚠ **`content` above stays the characters and the single source of truth.**
   * A run names `[from, to)` within it and carries only formatting, so a run can
   * be wrong about where a format starts and **can never be wrong about what the
   * drawing says**. A run holding its own copy of the text could be.
   *
   * ⚠ **Absent means exactly today's behaviour**, which is what makes this
   * widening safe by construction: a consumer that never asks reads the same
   * plain string it reads now. The widening cannot change the meaning of a line
   * that ignores it — see `textRuns.ts` for the consumer census, and for why a
   * grep of `.content` named 17 files and was wrong in both directions.
   *
   * ⚠ Measured: 13 of the corpus's 356 MTEXTs carry these, and they are the title
   * blocks and the NOT FOR CONSTRUCTION stamp.
   */
  runs?: TextRun[];
  /**
   * §8.2's FIELDS — spans of `content` whose characters are GENERATED.
   *
   * ⚠⚠ **Absent is exactly today's behaviour**, the same property that made
   * `runs` safe to add: a consumer that never asks reads the same plain string,
   * so widening cannot change the meaning of a line that ignores it.
   *
   * ⚠ **Separate from `runs` because a run is FORMATTING and a field is
   * PROVENANCE**, and `normaliseRuns` merges adjacent runs with equal formatting
   * — two adjacent fields with identical formatting must never merge into one.
   * The run model's central operation is actively wrong for fields.
   *
   * ⚠⚠ **`content` still says what the drawing says.** A field names a range and
   * an expression; the characters in `content` are the LAST EVALUATED value, and
   * that cache is the file format's rather than ours — DXF stores it beside the
   * field code, so a drawing whose field Draft cannot evaluate still renders
   * what it last said instead of nothing.
   */
  fields?: TextField[];
  /** Height in DRAWING units — text scales with the model, not the screen. */
  height: number;
  /** Rotation in radians, CCW. */
  rotation: number;
  styleId: string;
  hAlign: TextHAlign;
  vAlign: TextVAlign;
  /**
   * Wrap width in drawing units. Absent means a single line of any length; set
   * means word-wrap to this width.
   */
  wrapWidth?: number;
  /**
   * §8.2's BACKGROUND MASK — "a solid fill behind themselves, matching the
   * viewport background, so geometry passing behind stays readable".
   *
   * A BOOLEAN rather than a colour, because that sentence says what the colour
   * is: the background of wherever the text is being drawn. Storing one would
   * let a drafter set a mask that matches the screen and prints as a grey block
   * on white paper — the one thing a mask must never do is become visible.
   *
   * Absent means off, so a drawing that never uses one carries no field about
   * masking, the same rule `elevation` and `normal` follow.
   */
  background?: boolean;
  /**
   * §7.4's ATTRIBUTE tag — the name of a per-instance value, present only on a
   * text that is a PLACEHOLDER.
   *
   * **An attribute definition IS a text entity with a tag**, which is the whole
   * design and the reason this is one optional field rather than an entity type.
   * §7.4 asks for "a text entity inside a definition that knows it is a
   * placeholder"; a tag is what knowing that means, and everything else an
   * attribute needs — style, height, rotation, alignment, the background mask,
   * annotative scaling, grips, DXF, plotting — is already true of text. The same
   * question §7.5, §7.7 and §8.11 each turned on: not "what entity is this" but
   * "which existing entity is this a KIND of".
   *
   * The text's own `content` is the DEFAULT VALUE and the tag is the prompt. The
   * reference application keeps three fields — tag, prompt, default — and the third
   * is a genuine narrowing recorded in §7.4: two of them would have to be authored,
   * and a drafter who wants a different prompt is asking for a different tag.
   *
   * Absent on every ordinary text, so nothing about a drawing without attributes
   * changes.
   */
  tag?: string;
  /**
   * §7.4's attribute MODES — what INSERT does about this tag.
   *
   * §7.4 names four: constant, invisible, preset and verify, "each a flag on the
   * definition and none of which changes what an attribute IS". They are TWO
   * AXES rather than four flags, which is why they are two fields:
   *
   * - **Constant, Preset and Verify are three answers to one question** — what
   *   happens when INSERT reaches this tag. Constant never asks and never lets
   *   the value differ; Preset never asks and takes the default, which stays
   *   editable afterwards; Verify asks twice. A drafter cannot mean two of those
   *   at once, so this is one field on §10.5's rule: three mutually exclusive
   *   positions are ONE field, not three booleans that can disagree.
   * - **Invisible is about DISPLAY** and is orthogonal to all three: an invisible
   *   attribute is still asked for, still stored and still edited — it just draws
   *   nothing. An invisible room number that could not be authored, or a constant
   *   one that could not be hidden, would be a narrowing nobody asked for.
   *
   * Absent means the ordinary case — asked once, drawn — so a drawing whose
   * attributes take no modes carries no field about modes.
   */
  attMode?: "constant" | "preset" | "verify";
  /** §7.4's INVISIBLE mode. Absent means drawn, which is what an attribute does. */
  attInvisible?: boolean;
  /**
   * A horizontal STRETCH of this text's glyphs, multiplying its style's width
   * factor — what a text becomes inside a block reference scaled `{x:2, y:1}`
   * (spec.md §7.4).
   *
   * ⚠⚠ **RELATIVE to the style, not a width factor of its own**, and that is
   * forced rather than chosen: the transform that produces it runs inside the
   * block walk, which has no text-style table, so it cannot know the style's
   * factor to replace. A multiplier composes without knowing it. DXF's TEXT
   * group 41 is the ABSOLUTE factor, and the writers compute it from the style
   * (`effectiveTextStyle`).
   *
   * ⚠ **Absent means 1**, stored sparsely like `elevation`, so every text that
   * was never stretched carries no field and its file does not change.
   */
  stretch?: number;
  /**
   * A SLANT of this text's glyphs beyond its style's oblique: the top of a glyph
   * one text-height tall moves `lean` text-heights along the baseline. What a
   * rotated text becomes under a non-uniform scale, where the up-stroke no
   * longer stays perpendicular to the baseline.
   *
   * A ratio rather than an angle for `stretch`'s reason — it composes with the
   * style's oblique by ADDING, whatever that oblique is. Absent means 0.
   */
  lean?: number;
}

/**
 * A dimension (spec.md §8.5–8.7).
 *
 * Its measured geometry lives in `dimension.ts` — the entity is that shape plus
 * the appearance every entity carries, so the annotation module can be reasoned
 * about (and tested) without dragging in the whole entity union.
 */
export interface DimensionEntity extends EntityBase, DimensionEntityFields {}

/**
 * A block reference (spec.md §7.4) — an instance of a named definition.
 *
 * It carries no geometry of its own: everything it draws comes from the
 * definition, transformed. That is what the entity model has to express, and why
 * bounds and hit-testing for it need the definition table rather than the entity
 * alone.
 */
export interface BlockRefEntity extends EntityBase, BlockRefEntityFields {}

/**
 * A hatch (spec.md §7.6) — a filled region, derived from its boundary loops.
 *
 * Unlike a block reference, everything it needs to draw its own extent is on the
 * entity: the loops are cached there, so bounds and picking work headlessly.
 */
export interface HatchEntity extends EntityBase, HatchEntityFields {}

/**
 * A viewport (spec.md §9) — a window in a layout looking into model space.
 *
 * It lives in a layout's space and its geometry is a rectangle in PAPER
 * coordinates. What it shows is model space, which is why it is an entity rather
 * than a property of the layout: it can be moved, copied and erased like
 * anything else on the sheet.
 */
export interface ViewportEntity extends EntityBase, ViewportEntityFields {}

/**
 * A parametric solid (spec.md §16.9) — the first entity that is genuinely
 * three-dimensional rather than a plane with a distance from the origin.
 *
 * It carries its PARAMETERS, not a mesh: the mesh is derived and regenerable,
 * which is what makes the solid editable and what lets a later build
 * re-tessellate a saved file more finely without loss.
 */
export interface SolidEntity extends EntityBase, SolidEntityFields {}

/**
 * An associative array (spec.md §6.10) — one entity that draws many.
 *
 * Like a solid, it carries its PARAMETERS and derives the rest; like a block
 * reference, what it draws lives somewhere this module cannot see, so its bounds
 * come from a cache that `Drawing` refreshes.
 */
export interface ArrayEntity extends EntityBase, ArrayEntityFields {}

/**
 * §8.12's TABLE. Its fields live in `tableEntity.ts`, whose every function is
 * pure arithmetic on them and which imports nothing from this module — so the
 * switches below can call into it without closing a cycle.
 */
export interface TableEntity extends EntityBase, TableEntityFields {}

/**
 * §7.5b's UNDERLAY — a sheet of paint traced over, held as one object.
 *
 * Like a block reference, what it draws lives somewhere this module cannot see;
 * unlike one, what lives there is not geometry and never becomes any. Its fields
 * live in `underlay.ts`, which imports nothing from this module.
 */
export interface UnderlayEntity extends EntityBase, UnderlayEntityFields {}

/** §7.5c's raster image. See `scene/image.ts` for why the placement is two vectors. */
export interface ImageEntity extends EntityBase, ImageEntityFields {}

/**
 * A SURFACE (spec.md §16.17) — a sheet body, and NOT a solid with a defect.
 *
 * ⚠⚠ **BOTH were ruled on 2026-09-07**: a solid's faces keep the exact surfaces
 * they lie on, and this standalone kind exists for geometry that is not a solid
 * at all. An open shell has no inside, so **every question assuming one must
 * refuse rather than answer zero** — see `refusesVolume`.
 *
 * ⚠ It holds what a STEP file states: per face, the exact surface, the triangles
 * standing in for it, and the trimming rings. **The rings are not recoverable
 * from the triangles**, which is why they are carried.
 */
export interface SurfaceEntity extends EntityBase, SurfaceEntityFields {}

export type Entity =
  | LineEntity
  | PointEntity
  | CircleEntity
  | ArcEntity
  | EllipseEntity
  | SplineEntity
  | XLineEntity
  | PolylineEntity
  | RegionEntity
  | TextEntity
  | DimensionEntity
  | BlockRefEntity
  | HatchEntity
  | ViewportEntity
  | SolidEntity
  | ArrayEntity
  | TableEntity
  | UnderlayEntity
  | ImageEntity
  | SurfaceEntity;
export type EntityType = Entity["type"];

/** Default appearance for a freshly drawn entity: everything from the layer. */
export const DEFAULT_APPEARANCE = {
  color: BY_LAYER,
  lineweight: BY_LAYER,
  linetype: BY_LAYER,
} satisfies Pick<EntityBase, "color" | "lineweight" | "linetype">;

/**
 * Format a handle as an id. Handles are per-drawing monotonic integers
 * (plan.md §3.11) rendered as hex, matching the CAD convention and keeping ids
 * short in files.
 *
 * Ids are minted by the owning Drawing, NOT by a module-global counter — a
 * session counter would restart at zero on load and collide freshly drawn
 * entities with ids already in the reopened file.
 */
export const formatHandle = (handle: number): EntityId => handle.toString(16).toUpperCase();

/** Parse a handle id back to its numeric value, or null if malformed. */
export function parseHandle(id: EntityId): number | null {
  if (!/^[0-9A-F]+$/i.test(id)) return null;
  const n = parseInt(id, 16);
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * The AUTHOR half of an id, or null for an unscoped one (`plan.md` 7.1a).
 *
 * ⚠ **Ids are per-drawing monotonic handles, and two drafters mint the same one
 * for different entities** — which makes every merge in `spec.md` §18 meaningless
 * unless a handle says WHO minted it. An author-scoped id is `<tag>-<hex>`: the
 * hex is exactly the sequence it always was, and the tag is what stops two
 * sequences from colliding when the logs meet.
 *
 * ⚠ **Unscoped stays legal, and every existing drawing is unscoped.** A file
 * written before this carries bare hex, which is unique within that file and
 * ambiguous only across authors — precisely what §18.2 says the fix cannot
 * retroactively repair. Nothing changes for a drawing with one author.
 */
export function parseAuthorTag(id: EntityId): string | null {
  const at = id.indexOf("-");
  return at > 0 ? id.slice(0, at) : null;
}

/** The sequence half of an id, author-scoped or not. */
export function parseScopedHandle(id: EntityId): number | null {
  const at = id.indexOf("-");
  return parseHandle(at > 0 ? id.slice(at + 1) : id);
}

/**
 * A tag is short, lower-case alphanumeric, and CONTAINS NO `-`, because the
 * hyphen is what separates it from the sequence. Checked rather than assumed:
 * a tag with a hyphen would make `parseAuthorTag` return half of itself and
 * `parseScopedHandle` parse the rest as hex, which is a collision that looks
 * like a valid id.
 */
export const isAuthorTag = (tag: string): boolean => /^[a-z0-9]{2,8}$/.test(tag);

const TAG_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
/** The longest `isAuthorTag` allows, because every character is entropy. */
const TAG_LENGTH = 8;

/**
 * A tag for a document that has never been shared (`spec.md` §18.5).
 *
 * ⚠⚠ **This is what stops two drafters who each drew BEFORE sharing from losing
 * one side's drawing**, and it is the whole of §18.2's *"identity is the thing to
 * fix FIRST"*. The server grants a tag at SHARE, which is after every id in an
 * offline drawing has already been minted — so two drawings that each started
 * empty both spell their first line `1`, and a merge keyed on the id treats them
 * as one entity. Measured live before this existed: six lines drawn between two
 * drawings, **three** in each afterwards, no error and no conflict.
 *
 * ⚠ **§18.5 sanctions it in its own sentence** — *"the tag stays client-settable
 * for the offline case: a drafter who has never connected still needs unique
 * ids"* — while the sentence above it says a client does not invent its own tag.
 * Both are kept: a client invents one so it is never UNSCOPED, and the server's
 * still wins the moment it arrives (`shareCommands.ts`'s `onIdentity`), because a
 * server tag is stable per person across sessions and a minted one is not.
 *
 * ⚠ **Random rather than a counter**, unlike the server's `draftTagAt`. A counter
 * needs somewhere to count, and the only durable place a client has is the
 * drawing being created — which is the one thing that cannot already know how
 * many drawings exist. 8 characters of base 36 is ~41 bits; what has to stay
 * distinct is the handful of drawings that ever meet in one room, not every
 * drawing ever made.
 *
 * ⚠ **It cannot collide with a server tag in practice.** Those are
 * `n.toString(36).padStart(2, "0")` from a per-room counter — `00`, `01`, `02` —
 * so a minted tag would have to be the 2.8-trillionth one the room handed out.
 */
export function mintAuthorTag(): string {
  const out: string[] = [];
  // ⚠ Rejection rather than `% 36`, which would make the first four letters
  // slightly likelier than the rest. The bias is small and the fix is one line;
  // an id scheme is the wrong place to leave a known non-uniformity.
  const limit = 256 - (256 % TAG_ALPHABET.length);
  const bytes = new Uint8Array(TAG_LENGTH * 2);
  while (out.length < TAG_LENGTH) {
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b >= limit) continue;
      out.push(TAG_ALPHABET[b % TAG_ALPHABET.length]);
      if (out.length === TAG_LENGTH) break;
    }
  }
  return out.join("");
}

/**
 * An id as a DRAFTER should read it: the author tag only when it is somebody else's.
 *
 * ⚠⚠ **Found by driving, and it is a cost `createDrawing`'s tag introduced.** Every
 * new drawing is author-scoped now, so `VDIFF`'s list read
 *
 * ```
 *   line 2tvt97pj-1: a, b
 *   line 2tvt97pj-2: a, b
 *   line 2tvt97pj-3: added
 * ```
 *
 * where it used to read `line 1`. **The tag is identical on every row** — it is this
 * drawing's own — so it carries no information at all in the single-author case and
 * costs eight characters on every line a drafter reads. No test could see that; the
 * ids are correct and the strings are built exactly as intended.
 *
 * ⚠ **It is NOT dropped unconditionally, because the case it exists for is real.**
 * After a merge a drawing holds ids under two authors, and *which* is precisely
 * §18.2's question — so a handle that came from a peer keeps its tag and stands out,
 * which is the only time the prefix means anything.
 *
 * ⚠ **`own` is the drawing's tag, passed in rather than read.** This module knows
 * nothing about a `Drawing` and must not start: `entity.ts` is what the file loader,
 * the exporters and 300 fixtures build on.
 */
export function displayHandle(id: EntityId, own: string): string {
  const tag = parseAuthorTag(id);
  return tag !== null && tag === own ? id.slice(tag.length + 1) : id;
}

/**
 * Construct a line with default (ByLayer) appearance. The caller supplies the
 * id — commands get one from `ctx.nextId()`, which draws from the drawing's
 * handle sequence.
 */
export function makeLine(id: EntityId, a: Point, b: Point, layerId: string): LineEntity {
  return { id, type: "line", a: { ...a }, b: { ...b }, layerId, ...DEFAULT_APPEARANCE };
}

/** Factories for the remaining primitives. */
export function makeCircle(
  id: EntityId,
  center: Point,
  radius: number,
  layerId: string,
): CircleEntity {
  return { id, type: "circle", center: { ...center }, radius, layerId, ...DEFAULT_APPEARANCE };
}

/** A point at `at` (spec.md §5.7). */
export function makePoint(id: EntityId, at: Point, layerId: string): PointEntity {
  return { id, type: "point", at: { ...at }, layerId, ...DEFAULT_APPEARANCE };
}

export function makeSpline(
  id: EntityId,
  s: Spline,
  layerId: string,
  /**
   * The NURBS this curve IS, when a file described one.
   *
   * ⚠ `s.points` is still required alongside it, and is the sampled polyline in
   * that case. It is NOT a second source of truth — no geometry path reads it
   * when `nurbs` is set — but it means an older Draft, or anything reading the
   * stored JSON without knowing about `nurbs`, gets a curve rather than an
   * empty one. A forward-compatibility courtesy, stated so nobody later
   * "fixes" the duplication by trusting it.
   */
  nurbs?: SplineNurbs,
): SplineEntity {
  return {
    id,
    type: "spline",
    points: s.points.map((p) => ({ ...p })),
    closed: s.closed,
    // Sparse, like every other optional field: a plain spline's file says
    // nothing about tangents rather than carrying two absent-meaning numbers.
    ...(s.startTangent === undefined ? {} : { startTangent: s.startTangent }),
    ...(s.endTangent === undefined ? {} : { endTangent: s.endTangent }),
    ...(nurbs ? { nurbs } : {}),
    layerId,
    ...DEFAULT_APPEARANCE,
  };
}

export function makeEllipse(id: EntityId, e: Ellipse, layerId: string): EllipseEntity {
  return {
    id,
    type: "ellipse",
    center: { ...e.center },
    major: { ...e.major },
    ratio: e.ratio,
    // Written only when it is an ARC. A closed ellipse carries no parameter
    // fields at all, so `isFullEllipse` reads the absence rather than a pair of
    // numbers that happen to be equal — and so a saved file for a plain ellipse
    // has nothing in it about sweeps.
    ...(e.startParam === undefined || e.endParam === undefined
      ? {}
      : { startParam: e.startParam, endParam: e.endParam }),
    layerId,
    ...DEFAULT_APPEARANCE,
  };
}

export function makeArc(id: EntityId, arc: Arc, layerId: string): ArcEntity {
  return {
    id,
    type: "arc",
    center: { ...arc.center },
    radius: arc.radius,
    startAngle: arc.startAngle,
    endAngle: arc.endAngle,
    layerId,
    ...DEFAULT_APPEARANCE,
  };
}

export function makePolyline(
  id: EntityId,
  vertices: readonly PolyVertex[],
  closed: boolean,
  layerId: string,
): PolylineEntity {
  return {
    id,
    type: "polyline",
    vertices: vertices.map((v) => ({ x: v.x, y: v.y, bulge: v.bulge })),
    closed,
    layerId,
    ...DEFAULT_APPEARANCE,
  };
}

export function makeText(
  id: EntityId,
  at: Point,
  content: string,
  height: number,
  layerId: string,
  opts: {
    rotation?: number;
    styleId?: string;
    /** §8.2's background mask. Absent is off. */
    background?: boolean;
    hAlign?: TextHAlign;
    vAlign?: TextVAlign;
    wrapWidth?: number;
    /** §7.4's attribute tag — makes this text a per-instance placeholder. */
    tag?: string;
    /** §7.4's modes. Meaningless without a tag, and refused below without one. */
    attMode?: "constant" | "preset" | "verify";
    attInvisible?: boolean;
  } = {},
): TextEntity {
  return {
    id,
    type: "text",
    at: { ...at },
    content,
    height,
    rotation: opts.rotation ?? 0,
    styleId: opts.styleId ?? "Standard",
    hAlign: opts.hAlign ?? "left",
    vAlign: opts.vAlign ?? "baseline",
    ...(opts.wrapWidth !== undefined ? { wrapWidth: opts.wrapWidth } : {}),
    // Written only when TRUE, so a drawing that never masks carries no field
    // about masking — the rule `elevation` and `normal` already follow.
    ...(opts.background ? { background: true } : {}),
    // Sparse for the same reason: an ordinary text carries no field about being
    // an attribute (§7.4).
    ...(opts.tag ? { tag: opts.tag } : {}),
    // ⚠ Modes are written only ALONGSIDE a tag. A mode on an ordinary text is a
    // flag nothing reads — every consumer asks about the tag first — and one
    // stored anyway would survive a save and a load to be read the day a drafter
    // gave that text a tag, which is the worst moment to inherit a setting.
    ...(opts.tag && opts.attMode ? { attMode: opts.attMode } : {}),
    ...(opts.tag && opts.attInvisible ? { attInvisible: true } : {}),
    layerId,
    ...DEFAULT_APPEARANCE,
  };
}

/**
 * The un-rotated box a text entity PICKS by, relative to its insertion point.
 *
 * Width is ESTIMATED (see estimateTextWidth) because the headless engine has no
 * canvas to measure with — the column when the text has one, else the average.
 * Picking keeps that width: whether a click on a word that overflows its column
 * selects the text is its own question, and this does not answer it.
 *
 * ⛔ **The LINE COUNT is not estimated any more.** It was
 * `max(paragraphs, ceil(widest paragraph ÷ column))` — so a single word wider
 * than its column (`ABC` in a narrow box) counted as two or three lines, and the
 * text picked, and framed, an empty band below itself as tall as the lines it
 * never drew; and a note of several wrapped paragraphs counted only the widest,
 * so its later lines were outside the box. The count now comes from the layout
 * the paper uses (`textLineCount`).
 */
export function textLocalBox(
  e: TextEntity,
  style?: TextStyle,
): { minX: number; minY: number; maxX: number; maxY: number } {
  return textBoxOfLines(e, textLineCount(e, style));
}

/**
 * The OLD estimate, kept for the one reader that sizes geometry by it.
 *
 * ⚠⚠ **A table's row heights are derived from this** (`tableGeometry.ts`), and
 * those heights are DRAWN — a table row is as tall as this says its text needs.
 * Switching that reader to the real layout would re-flow the rows of every
 * table in every saved drawing, which is a decision about tables, not about
 * extents; it stays on the estimate it was built on until somebody makes it.
 */
export function estimatedTextBox(e: TextEntity): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const lines = e.content.split("\n");
  const widest = Math.max(...lines.map((l) => estimateTextWidth(l, e.height, e.stretch ?? 1)), 0);
  // With a wrap width, the line count is estimated from the total text length.
  const wrapped =
    e.wrapWidth !== undefined && e.wrapWidth > 0
      ? Math.max(lines.length, Math.ceil(widest / e.wrapWidth))
      : lines.length;
  return textBoxOfLines(e, wrapped);
}

/** The box for a text of `count` lines, aligned about its insertion point. */
function textBoxOfLines(
  e: TextEntity,
  count: number,
): { minX: number; minY: number; maxX: number; maxY: number } {
  const lines = e.content.split("\n");
  const widest = Math.max(
    // ⚠ A text's own STRETCH (§7.4's non-uniform block) widens what it draws,
    // so it widens what it picks and bounds by — the style's factor is not in
    // reach here and never was; the entity's own is.
    ...lines.map((l) => estimateTextWidth(l, e.height, e.stretch ?? 1)),
    0,
  );
  const width = e.wrapWidth !== undefined ? Math.max(e.wrapWidth, 0) : widest;
  const height = Math.max(1, count) * e.height * LINE_SPACING;

  const dx =
    e.hAlign === "center" ? -width / 2 : e.hAlign === "right" ? -width : 0;
  // The insertion point sits on the FIRST line's baseline unless told otherwise,
  // so the box extends downward from it by default.
  const dy =
    e.vAlign === "bottom"
      ? 0
      : e.vAlign === "middle"
        ? -height / 2
        : e.vAlign === "top"
          ? -height
          : -e.height * 0.22 - (height - e.height * LINE_SPACING); // baseline
  return { minX: dx, minY: dy, maxX: dx + width, maxY: dy + height };
}

/**
 * A text's world extent: the box it picks by AND the glyphs it draws.
 *
 * ⛔⛔ **This was the pick box alone, and the pick box is the COLUMN** — so a
 * word wider than its column drew past the extent, and ZOOM Extents and a plot's
 * Fit framed the column and cut the word off (found by driving, 2026-10-07; see
 * `textExtent.ts`). The glyphs are laid out by the paper's own layout and
 * measured in the face the PDF draws them in, through the text's rotation,
 * width factor and oblique; the box is kept beside them so the R-tree still
 * holds everything `hitTest` accepts.
 *
 * `style` is the text's own style when the caller can see the style table —
 * `Drawing` can and does; this module cannot, and falls back to the shipped
 * Standard style (the entity's own stretch and lean still apply).
 */
export function textBounds(e: TextEntity, style?: TextStyle): Bounds {
  const b = textLocalBox(e, style);
  const cos = Math.cos(e.rotation);
  const sin = Math.sin(e.rotation);
  const corners: Point[] = [
    { x: b.minX, y: b.minY },
    { x: b.maxX, y: b.minY },
    { x: b.maxX, y: b.maxY },
    { x: b.minX, y: b.maxY },
  ].map((c) => ({ x: e.at.x + c.x * cos - c.y * sin, y: e.at.y + c.x * sin + c.y * cos }));
  corners.push(...textGlyphCorners(e, style));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * The plane an entity's coordinates are in (spec.md §16.1).
 *
 * Absence is the world plane, and this is the ONE place that reading is made —
 * so a consumer cannot accidentally treat a missing field as "unknown" and go
 * looking for a frame that was never stored.
 *
 * ⚠⚠ **A SOLID or a SURFACE is ALWAYS on the world plane, whatever `normal` it
 * carries.** Neither is planar: each is placed by `at`, `elevation` and its own
 * orientation (`rotation` and `tilt`, for both), all in the WORLD, and
 * nothing that draws either reads a normal. Yet one could carry a normal —
 * `stampForCommit` put the tilted UCS's on every solid committed while the UCS
 * was tilted, and ROTATE's flat path wrote one — and every reader of THIS
 * function then took it as the plane the body's coordinates were in. Measured
 * (fix/066-tilted-ucs-solids): a box carrying a stray normal was MOVED, SCALED
 * and ROTATED in that plane's frame — 54 of 54 fixtures wrong for each, and a
 * plan ROTATE of 90° left it where it was — and it lost its grips in plan.
 * Files saved by those builds still hold the field; read here, it is inert.
 */
export const normalOf = (e: Entity): Point3 =>
  e.type === "solid" || e.type === "surface" ? WORLD_NORMAL : (e.normal ?? WORLD_NORMAL);

/**
 * Is this entity on the WCS XY plane — the state every 2D drawing is in?
 *
 * The guard on every fast path added by §16.1: a drawing that never leaves the
 * plan must pay nothing at all for tilted planes, and must behave identically.
 *
 * ⚠ True of every solid and surface, for the reason `normalOf` gives.
 */
export const isOnWorldPlane = (e: Entity): boolean =>
  e.type === "solid" || e.type === "surface" || e.normal === undefined || isWorldNormal(e.normal);

/**
 * Does this entity hold a 3D ORIENTATION — a `tilt` — so that a turn out of
 * the plan has somewhere to be stored?
 *
 * ⚠ A SOLID, and since the ruling of 2026-10-06 a SURFACE: both are placed
 * by `at`, `elevation`, `rotation` and `tilt`, composed the one way
 * (`applyTilt` about the base point). Everything else is planar (§16.1), so a
 * placement that leaves its plane is refused for it. ALIGN, 3DROTATE, ROTATE3D
 * and the 3D gizmo ask THIS rather than `type === "solid"`, which is how a
 * surface was told *"only solids hold a 3D orientation"* after it held one.
 */
export const holdsOrientation = (e: Entity): e is SolidEntity | SurfaceEntity =>
  e.type === "solid" || e.type === "surface";

/**
 * Are these two entities genuinely coplanar (spec.md §16.1)?
 *
 * Same normal AND same elevation, both compared exactly — see `canonicalNormal`
 * for why exactness is the requirement rather than a shortcut. TRIM, FILLET,
 * §7.6's boundary detection and §16.6's apparent intersection all ask this.
 */
export const coplanar = (a: Entity, b: Entity): boolean =>
  sameNormal(normalOf(a), normalOf(b)) && (a.elevation ?? 0) === (b.elevation ?? 0);

/** Read an ArcEntity as a kernel Arc. */
export const arcOf = (e: ArcEntity): Arc => ({
  center: e.center,
  radius: e.radius,
  startAngle: e.startAngle,
  endAngle: e.endAngle,
});

/** Is `p` within `tol` of this polyline? */
function onPolyline(pts: readonly Point[], p: Point, tol: number): boolean {
  for (let i = 0; i + 1 < pts.length; i++) {
    if (closestOnSegment(p, pts[i], pts[i + 1]).distance <= tol) return true;
  }
  return false;
}

/** The `BSpline` a control-vertex spline IS. */
export const bsplineOf = (n: SplineNurbs): BSpline => ({
  degree: n.degree,
  controls: n.controls,
  knots: n.knots,
  ...(n.weights ? { weights: n.weights } : {}),
});

/**
 * Any spline as a polyline within `tolerance` — the ONE place the two kinds
 * meet.
 *
 * ⚠⚠ Every geometry consumer routes through this rather than branching on
 * `nurbs` itself, because **a branch repeated in nine places is nine chances to
 * forget one**, and the one forgotten reads a control net as fit points and
 * draws a curve through points the file never touched. That is exactly the trap
 * §13.2 says the resampling code existed to avoid, and it would have been
 * re-opened by the fix for it.
 *
 * ⚠ A malformed NURBS falls back to the fit points rather than throwing. It
 * cannot normally occur — the importer refuses one — but a hand-edited file can
 * carry anything, and a drawing that opens missing one curve beats one that
 * does not open.
 */
/**
 * ⚠⚠ A relative tolerance is passed to the sampler as ZERO, which is its own
 * signal to use `defaultSampleTolerance` — a thousandth of the control net's
 * diagonal. **A spline has no radius to scale against, and its sampler already
 * had the relative answer**; handing it an absolute number was what overrode it.
 */
export function splinePolyline(e: SplineEntity, tolerance: Tolerance): Point[] {
  if (typeof tolerance !== "number") {
    if (!e.nurbs) return flattenSpline(splineOf(e as FitPointSpline), 0);
    const rel = bsplineOf(e.nurbs);
    return bsplineRefusal(rel)
      ? [...e.points]
      : sampleBSplineWithin(rel, defaultSampleTolerance(rel)).points;
  }
  return splinePolylineAbsolute(e, tolerance);
}

function splinePolylineAbsolute(e: SplineEntity, tolerance: number): Point[] {
  if (!e.nurbs) return flattenSpline(splineOf(e as FitPointSpline), tolerance);
  const s = bsplineOf(e.nurbs);
  if (bsplineRefusal(s)) return [...e.points];
  return sampleBSplineWithin(s, tolerance > 0 ? tolerance : defaultSampleTolerance(s)).points;
}

/**
 * Bounds of a control-vertex spline, from its CONTROL HULL.
 *
 * ⚠⚠ **This sampled the curve first, and that was 63× the cost for no benefit.**
 * A rational B-spline with positive weights lies inside the convex hull of its
 * control points, so the hull's box is a GUARANTEED superset — exact, not a
 * heuristic, and O(n) with no evaluation at all.
 *
 * §5.8 took exact bounds from the derivative's roots specifically so the R-tree
 * is not inflated by a hull, and that concern is right in principle. Measured on
 * 6,740 splines from a real drawing: **the hull is at worst 1.01× the tight box
 * and on average 0.998× it** — under 1.0 because the sampled version had to pad
 * by its own tolerance. Real drafting splines are gentle, so their hulls hug
 * them. **190 ms → 3 ms** across that drawing.
 *
 * ⚠ A pathological curve — one control far from the rest — would inflate more,
 * and that is acceptable in a way looseness elsewhere would not be: an R-tree
 * box only has to CONTAIN the entity, and a slightly loose one costs a little
 * selectivity rather than a wrong answer.
 */
function nurbsBounds(e: SplineEntity, n: SplineNurbs): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const q of n.controls) {
    if (q.x < minX) minX = q.x;
    if (q.y < minY) minY = q.y;
    if (q.x > maxX) maxX = q.x;
    if (q.y > maxY) maxY = q.y;
  }
  // A net with no controls cannot occur past `bsplineRefusal`, but a
  // hand-edited file can carry anything and an empty box beats an infinite one.
  if (!Number.isFinite(minX)) {
    const p = e.points[0] ?? { x: 0, y: 0 };
    return { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
  }
  return { minX, minY, maxX, maxY };
}

/** Read a fit-point SplineEntity as a kernel Spline. */
export const splineOf = (e: FitPointSpline): Spline => ({
  points: e.points,
  closed: e.closed,
  startTangent: e.startTangent,
  endTangent: e.endTangent,
});

/** Read an EllipseEntity as a kernel Ellipse. */
export const ellipseOf = (e: EllipseEntity): Ellipse => ({
  center: e.center,
  major: e.major,
  ratio: e.ratio,
  startParam: e.startParam,
  endParam: e.endParam,
});

/**
 * One span of a polyline: its two endpoints, and the arc it describes when the
 * leading vertex carries a bulge.
 *
 * Every polyline operation walks these — bounds, hit-testing, selection,
 * rendering, length. Centralising the traversal is what keeps the closed-vs-open
 * wraparound from being re-derived (and got wrong) in each of them.
 */
export interface PolySegment {
  a: Point;
  b: Point;
  bulge: number;
  /** Null for a straight span. */
  arc: Arc | null;
}

/**
 * §5.14's region loops as closed polylines, so every routine that already walks
 * a polyline walks a region too.
 *
 * ⚠⚠ **This is the whole reason a region's loops are `PolyVertex[]`.** Bounds,
 * hit-testing, box intersection, flattening, snapping, transforms and the DXF
 * writer are each ONE line for a region because each already knew how to do the
 * job for a closed polyline. A loop shape of its own would have needed all of
 * them written a second time, and the second copies would have disagreed with
 * the first the day a bulge convention changed.
 *
 * ⚠ `closed: true` always. A region loop that did not close would not bound an
 * area, so there is no open case to carry — the openness of a polyline is not a
 * property a region has.
 */
export const loopAsPolyline = (loop: readonly PolyVertex[]) =>
  ({ vertices: loop, closed: true }) as const;

/**
 * The box round a run of polyline/region segments, or null when there are none.
 *
 * ⚠ A bulged span reaches OUTSIDE the hull of its endpoints, so this is the
 * union of per-span boxes rather than of the vertex coordinates. Extracted when
 * §5.14's region needed the same answer: a second copy would have disagreed with
 * this one the first time a bulge convention changed, which is precisely the
 * argument `loopAsPolyline` above is built on.
 */
export function boundsOfSegments(segs: readonly PolySegment[]): Bounds | null {
  if (!segs.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const seg of segs) {
    const b = seg.arc
      ? arcBounds(seg.arc)
      : {
          minX: Math.min(seg.a.x, seg.b.x),
          minY: Math.min(seg.a.y, seg.b.y),
          maxX: Math.max(seg.a.x, seg.b.x),
          maxY: Math.max(seg.a.y, seg.b.y),
        };
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * One run of segments as a chain of points, arcs tessellated to `tolerance`.
 *
 * ⚠ Arcs are stored CCW, so a negative-bulge span traverses its stored arc
 * backwards — walked in reverse here to keep the chain continuous. Duplicate
 * joins are dropped so consumers get a clean chain.
 */
export function flattenSegments(segs: readonly PolySegment[], tolerance: Tolerance): Point[] {
  const pts: Point[] = [];
  for (const seg of segs) {
    // ⚠ Each bulged span against ITS OWN radius: a polyline can mix a 0.5-unit
    // fillet with a 50-unit sweep, and one number for both is wrong for one.
    const span = seg.arc
      ? tessellateArc(seg.arc, tolerance)
      : [seg.a, seg.b];
    const ordered = seg.arc && seg.bulge < 0 ? [...span].reverse() : span;
    for (const p of ordered) {
      const prev = pts[pts.length - 1];
      if (!prev || !(eq(prev.x, p.x) && eq(prev.y, p.y))) pts.push(p);
    }
  }
  return pts;
}

/** Every segment of every loop — outer boundary first, then the holes. */
export const regionSegments = (e: RegionEntity): PolySegment[] =>
  e.loops.flatMap((loop) => polylineSegments(loopAsPolyline(loop)));

export function polylineSegments(e: {
  readonly vertices: readonly PolyVertex[];
  readonly closed: boolean;
}): PolySegment[] {
  const vs = e.vertices;
  const out: PolySegment[] = [];
  if (vs.length < 2) return out;
  const last = e.closed ? vs.length : vs.length - 1;
  for (let i = 0; i < last; i++) {
    const a = vs[i];
    const b = vs[(i + 1) % vs.length];
    const bulge = a.bulge ?? 0;
    out.push({ a, b, bulge, arc: isZero(bulge) ? null : bulgeToArc(a, b, bulge) });
  }
  return out;
}

/**
 * The midpoint of each span — §6.11's push/pull grips.
 *
 * ⚠ **ON the span, which for a bulged one means on the ARC and not on the
 * chord.** §6.11's ellipse note gives the rule in as many words: "a grip that is
 * not on the entity is a grip a drafter cannot find". A bulged span's chord
 * midpoint can be a long way off the curve.
 *
 * Through `polylineSegments`, so "which spans does a polyline have" — and in
 * particular whether a CLOSED one has a closing span — is answered in one place.
 */
export function polylineSpanMidpoints(e: {
  readonly vertices: readonly PolyVertex[];
  readonly closed: boolean;
}): Point[] {
  return polylineSegments(e).map((seg) =>
    seg.arc
      ? arcMidpoint(seg.arc)
      : { x: (seg.a.x + seg.b.x) / 2, y: (seg.a.y + seg.b.y) / 2 },
  );
}

/** Total length along a polyline, following arc spans as arcs. */
export function polylineLength(e: PolylineEntity): number {
  let total = 0;
  for (const seg of polylineSegments(e)) {
    total += seg.arc ? seg.arc.radius * Math.abs(4 * Math.atan(seg.bulge)) : dist(seg.a, seg.b);
  }
  return total;
}

/** Bounds of a dimension's defining points, before any style decoration. */
function dimensionPointBounds(e: DimensionEntity): Bounds {
  const points: Point[] = [e.origin1, e.origin2, e.linePoint];
  if (e.vertex) points.push(e.vertex);
  const spine = dimensionSpine(e);
  if (spine) points.push(spine[0], spine[1]);
  return {
    minX: Math.min(...points.map((p) => p.x)),
    minY: Math.min(...points.map((p) => p.y)),
    maxX: Math.max(...points.map((p) => p.x)),
    maxY: Math.max(...points.map((p) => p.y)),
  };
}

/**
 * A solid's world geometry, WITH its tilt applied (spec.md §16.13).
 *
 * **This is the API a solid goes through**, and it lives here rather than in
 * `solid.ts` because a tilt belongs to the ENTITY: the per-kind functions answer
 * for an upright body from its parameters, and an orientation is a frame property
 * they know nothing about. Every consumer that draws, exports, cuts or projects a
 * solid comes through these two, so a tilted body cannot come out turned in one
 * view and upright in another.
 */
export const solidFacesOf = (e: SolidEntity, tolerance?: number): Point3[][] =>
  applyTilt(
    solidFaces(e.at, e.elevation ?? 0, e.rotation, e.primitive, tolerance),
    e.at,
    e.elevation ?? 0,
    e.tilt,
  );

export const solidEdgesOf = (e: SolidEntity, tolerance?: number): Point3[][] =>
  applyTilt(
    solidEdges(e.at, e.elevation ?? 0, e.rotation, e.primitive, tolerance),
    e.at,
    e.elevation ?? 0,
    e.tilt,
  );

/**
 * What a TILTED solid draws in plan: its silhouette from above.
 *
 * An upright body's plan outline is a curve somebody wrote down — a circle, a
 * rectangle, a cached section — and every one of those is exact. A tilted body's
 * is not: tip a cylinder and its outline becomes a stadium that is no
 * primitive's parameter; tip a box and it becomes a hexagon. So it is derived
 * from the FACES, which is the only place the answer exists once a body leaves
 * upright.
 *
 * SEGMENTS rather than closed loops, which is honest rather than lazy: a
 * silhouette is a set of edges, and joining them into rings would be inventing a
 * topology to look tidy. Every consumer of a footprint here walks point pairs.
 */
function tiltedPlan(e: SolidEntity, tolerance?: number): Point[][] {
  return featureEdges(solidFacesOf(e, tolerance), { x: 0, y: 0, z: 1 }).map((edge) =>
    edge.map((p) => ({ x: p.x, y: p.y })),
  );
}

/** The entity's axis-aligned bounding box in world space. */
export function entityBounds(e: Entity): Bounds {
  switch (e.type) {
    case "point":
      // A DEGENERATE box, and deliberately so: §5.7 gives a point no dimension,
      // and the symbol it draws as is a screen-space or drawing-wide size that
      // this module cannot see. Bounding the SYMBOL would make the extent depend
      // on a setting, so ZOOM EXTENTS would move when PDSIZE changed.
      return { minX: e.at.x, minY: e.at.y, maxX: e.at.x, maxY: e.at.y };
    case "xline": {
      // GENUINELY INFINITE (spec.md §5.9), and that is what it gets rather than
      // a large finite box that would be a lie a drafter could zoom past. The
      // R-tree treats it as a candidate for every query, which is CORRECT — an
      // infinite line may cross any box — and the narrow phase rejects. ZOOM
      // EXTENTS excludes construction lines for the same reason, in `extents`.
      const forward = { x: e.dir.x >= 0, y: e.dir.y >= 0 };
      if (!e.ray) {
        return { minX: -Infinity, minY: -Infinity, maxX: Infinity, maxY: Infinity };
      }
      // A ray is half-infinite: bounded behind its start on any axis it moves
      // along, and unbounded ahead. An axis it does not move along is bounded
      // at the start on BOTH sides, which is what makes a horizontal ray's box
      // a half-plane strip rather than a quadrant.
      return {
        minX: e.dir.x === 0 ? e.at.x : forward.x ? e.at.x : -Infinity,
        maxX: e.dir.x === 0 ? e.at.x : forward.x ? Infinity : e.at.x,
        minY: e.dir.y === 0 ? e.at.y : forward.y ? e.at.y : -Infinity,
        maxY: e.dir.y === 0 ? e.at.y : forward.y ? Infinity : e.at.y,
      };
    }
    case "line":
      return {
        minX: Math.min(e.a.x, e.b.x),
        minY: Math.min(e.a.y, e.b.y),
        maxX: Math.max(e.a.x, e.b.x),
        maxY: Math.max(e.a.y, e.b.y),
      };
    case "circle":
      return circleBounds(e.center, e.radius);
    case "arc":
      return arcBounds(arcOf(e));
    case "ellipse":
      return ellipseBounds(ellipseOf(e));
    case "spline":
      return e.nurbs ? nurbsBounds(e, e.nurbs) : splineBounds(splineOf(e as FitPointSpline));
    case "text":
      // Rotated text: the box AND the glyphs, through the text's own frame —
      // `textBounds` says why the box alone was not enough.
      return textBounds(e);
    case "polyline": {
      const box = boundsOfSegments(polylineSegments(e));
      if (box) return box;
      // A single-vertex (or empty) polyline still needs a valid box.
      const v = e.vertices[0];
      return v
        ? { minX: v.x, minY: v.y, maxX: v.x, maxY: v.y }
        : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    }
    case "region": {
      // ⚠ The OUTER loop alone would do, since holes are inside it by
      // construction — but only while that invariant holds, and nothing enforces
      // it on a region read from a file somebody else wrote. Taking every loop
      // costs one pass and cannot be wrong.
      const box = boundsOfSegments(regionSegments(e));
      if (box) return box;
      const v = e.loops[0]?.[0];
      return v
        ? { minX: v.x, minY: v.y, maxX: v.x, maxY: v.y }
        : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    }

    case "viewport":
      return viewportRect(e);
    case "surface": {
      // ⚠ The PLAN extent of its trimming rings, on a solid's own argument: the
      // 2D pane is a top view and the R-tree indexes plan extents. An empty
      // surface has NO extent rather than a zero-sized box at the origin, which
      // would put it in every query near 0,0.
      const b = surfaceBounds(e);
      return b ?? { minX: e.at.x, minY: e.at.y, maxX: e.at.x, maxY: e.at.y };
    }
    case "solid":
      // The PLAN extent. The 2D pane is a top view (§16.1), and the R-tree it
      // feeds indexes plan extents — a solid's height belongs to the 3D view,
      // which computes its own bounds.
      //
      // EXACT, not derived from the tessellated footprint: a faceted circle
      // falls inside the true one by up to the sagitta, and geometry indexed
      // slightly smaller than it draws is a picking bug that appears only at
      // some zooms (§16.9).
      // A TILTED body's plan extent is no primitive's parameter, so it comes
      // from the geometry — exact all the same, since the extreme of a projected
      // body is the extreme of its own vertices.
      if (!isUpright(e.tilt)) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        let any = false;
        for (const face of solidFacesOf(e)) {
          for (const q of face) {
            if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
            if (q.x < minX) minX = q.x;
            if (q.x > maxX) maxX = q.x;
            if (q.y < minY) minY = q.y;
            if (q.y > maxY) maxY = q.y;
            any = true;
          }
        }
        return any
          ? { minX, minY, maxX, maxY }
          : { minX: e.at.x, minY: e.at.y, maxX: e.at.x, maxY: e.at.y };
      }
      return solidPlanBounds(e.at, e.rotation, e.primitive);

    case "hatch": {
      const b = loopsBounds(e.loops);
      // A hatch whose boundary has gone leaves an empty loop set. A degenerate
      // box at the origin would drag ZOOM EXTENTS across the whole drawing, so
      // it reports nothing instead.
      return b ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    }

    case "blockref":
      // From the cache: what a reference draws lives in the definition table,
      // which this module deliberately does not see. With no cache yet, the
      // insertion point alone is a degenerate but valid box — the reference is
      // still findable, just not by its full extent, until the next recompute.
      return (
        e.cachedBounds ?? { minX: e.at.x, minY: e.at.y, maxX: e.at.x, maxY: e.at.y }
      );

    case "array":
      // The same contract, for the same reason: an array draws its SOURCES at
      // every placement, and the sources live in the drawing this module cannot
      // see. `Drawing` refreshes the cache on every recompute.
      return e.cachedBounds ?? { minX: e.at.x, minY: e.at.y, maxX: e.at.x, maxY: e.at.y };

    case "table": {
      // The four corners of the OUTLINE, transformed — a rotated rectangle's
      // axis-aligned bounds are not derivable from two of them, which is the
      // same reason `text` transforms all four.
      //
      // No cache is consulted for the WIDTH: a table's columns are authored
      // numbers. Its drawn HEIGHTS may exceed the authored ones when a cell
      // wrapped, and `drawnHeightsOf` is where that is read — one accessor, so
      // bounds, picking and the renderer cannot disagree about how tall a table
      // is (spec.md §8.12).
      const corners = tableCorners(e);
      return {
        minX: Math.min(...corners.map((c) => c.x)),
        minY: Math.min(...corners.map((c) => c.y)),
        maxX: Math.max(...corners.map((c) => c.x)),
        maxY: Math.max(...corners.map((c) => c.y)),
      };
    }

    case "dimension": {
      const box = dimensionPointBounds(e);
      // Union with the cached drawn extents when present: the text and the
      // extension-line overshoot reach past the defining points, and how far is a
      // STYLE question this module cannot see. Union rather than replace, so a
      // stale cache can only over-cover — never lose the entity.
      const c = e.cachedBounds;
      return c
        ? {
            minX: Math.min(box.minX, c.minX),
            minY: Math.min(box.minY, c.minY),
            maxX: Math.max(box.maxX, c.maxX),
            maxY: Math.max(box.maxY, c.maxY),
          }
        : box;
    }

    case "image": {
      // ⚠ The placed corners, boxed — and NOTHING is looked up, which is the
      // whole reason `u` and `v` are edge vectors rather than the format's
      // per-pixel ones. An image whose file has moved bounds exactly where it
      // always did, which is what stops a missing file rearranging the drawing.
      const cs = imageCorners(e);
      const xs = cs.map((c) => c.x);
      const ys = cs.map((c) => c.y);
      return {
        minX: Math.min(...xs),
        minY: Math.min(...ys),
        maxX: Math.max(...xs),
        maxY: Math.max(...ys),
      };
    }

    case "underlay": {
      // The placed page's own four corners, boxed.
      //
      // ⚠ COMPUTED, not cached, and that is the difference from a block
      // reference's. A reference's extent lives in the definition table this
      // module cannot see, so it has to be handed one; an underlay's extent is
      // `size`, `at`, `rotation` and `scale`, every one of them on the entity.
      // Nothing is looked up, so nothing can be stale — and an underlay whose
      // file has gone unresolved bounds exactly where it always did, which is
      // what stops a missing reference rearranging the drawing around it.
      //
      // NOT the raster's pixel size: a zoom changes how finely the page is
      // painted and must not change where the drawing thinks it is.
      const cs = placedCorners(e);
      const xs = cs.map((c) => c.x);
      const ys = cs.map((c) => c.y);
      return {
        minX: Math.min(...xs),
        minY: Math.min(...ys),
        maxX: Math.max(...xs),
        maxY: Math.max(...ys),
      };
    }
  }
}

/**
 * Is `p` on a text? Its BOX, or any of its drawn LINES.
 *
 * Text picks by its box, not its glyph outlines — clicking the whitespace inside
 * a word must select it, which is how every CAD tool behaves. The box is the
 * column (or the estimated width) over the lines the text really lays out to.
 *
 * ⚠⚠ **And by every line it DRAWS, the overflow included** (decided 2026-10-07):
 * a word too long for its column draws past the box, and the extents already
 * framed it — so a click on its last letters selecting nothing was the one
 * place the drawing disagreed with what was on screen. `textGlyphHit` boxes each
 * line where it draws, so the empty band below a word that never wrapped is
 * still a miss.
 *
 * `style` is the text's own style when the caller can see the table (`Drawing`
 * passes it); absent, the shipped Standard style.
 */
export function textHitTest(e: TextEntity, p: Point, tol: number, style?: TextStyle): boolean {
  const b = textLocalBox(e, style);
  const cos = Math.cos(-e.rotation);
  const sin = Math.sin(-e.rotation);
  const dx = p.x - e.at.x;
  const dy = p.y - e.at.y;
  const local = { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
  const inBox =
    local.x >= b.minX - tol &&
    local.x <= b.maxX + tol &&
    local.y >= b.minY - tol &&
    local.y <= b.maxY + tol;
  return inBox || textGlyphHit(e, p, tol, style);
}

/** Shortest distance from p to segment a-b. Zero when p lies on the segment. */
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  return closestOnSegment(p, a, b).distance;
}

/**
 * Is `p` within `tol` of the entity? `tol` is in WORLD units — the caller
 * converts the screen-space pickbox (spec.md §3.1) through the camera, so the
 * pick tolerance stays a constant number of pixels at any zoom.
 *
 * Curves are tested against their true mathematics, never a tessellation: a
 * faceted approximation makes the pick tolerance vary with zoom in a way that
 * feels arbitrary to a drafter.
 */
export function hitTest(e: Entity, p: Point, tol: number): boolean {
  switch (e.type) {
    case "point":
      // Picked by the pick APERTURE alone. The symbol may be drawn larger than
      // the aperture, but picking by what is drawn would mean a point became
      // easier to click when PDSIZE grew — and §3.1's pickbox is the one rule
      // that keeps picking feeling the same everywhere.
      return dist(p, e.at) <= tol;
    case "xline":
      // The perpendicular distance to the whole line, or to a RAY's start when
      // the pick is behind it — the same rule a segment follows at its ends.
      return distanceToXLine(e, p) <= tol;
    case "line":
      return distanceToSegment(p, e.a, e.b) <= tol;
    case "circle":
      // Picking a circle means picking its perimeter, not its interior.
      return Math.abs(dist(e.center, p) - e.radius) <= tol;
    case "arc":
      return pointOnArc(arcOf(e), p, tol);
    case "ellipse":
      // Against the true curve, not a tessellation — `closestOnEllipse` is the
      // Newton solve, which is what keeps the pick tolerance a constant number
      // of pixels at any zoom (the rule this whole switch follows).
      return dist(p, closestOnEllipse(ellipseOf(e), p)) <= tol;
    case "spline":
      // Against the true curve — `closestOnSpline` refines by Newton on each
      // span, so the pick tolerance stays a constant number of pixels at any
      // zoom rather than tracking whatever tessellation happened to be current.
      // ⚠ A control-vertex spline is picked against its own curve, sampled to a
      // TENTH of the pick tolerance so what decides a hit is the curve rather
      // than the chords standing in for it. Not Newton, as the fit-point path
      // is — a polyline that fine is inside the tolerance by an order of
      // magnitude, and the cost is paid once per pick rather than per span.
      return e.nurbs
        ? onPolyline(splinePolyline(e, tol / 10), p, tol)
        : pointOnSpline(splineOf(e as FitPointSpline), p, tol);
    case "polyline":
      return polylineSegments(e).some((seg) =>
        seg.arc ? pointOnArc(seg.arc, p, tol) : distanceToSegment(p, seg.a, seg.b) <= tol,
      );
    // §5.14 picks by its BOUNDARY, holes included — the same decision `solid`
    // takes below and `circle` takes above. A region that swallowed every click
    // inside it would make anything drawn within it unselectable, and the edge
    // of a hole is as much a part of the region as its outer edge.
    case "region":
      return regionSegments(e).some((seg) =>
        seg.arc ? pointOnArc(seg.arc, p, tol) : distanceToSegment(p, seg.a, seg.b) <= tol,
      );
    case "surface":
      // ⚠ By its OUTLINE, as a solid picks by its plan outline and a circle by
      // its perimeter rather than its disc. A surface that swallowed every click
      // inside its extent would make anything drawn within it unselectable.
      return surfaceDistance(p, e) <= tol;
    case "solid":
      // Picks by its plan OUTLINE, as a circle picks by its perimeter rather
      // than its disc. A solid that swallowed every click inside its plan
      // extent would make anything drawn within it unselectable. Exact for the
      // same reason the bounds are.
      if (!isUpright(e.tilt)) {
        return tiltedPlan(e).some((seg) => distanceToSegment(p, seg[0], seg[1]) <= tol);
      }
      return solidOutlineHit(e.at, e.rotation, e.primitive, p, tol);

    case "viewport": {
      // Picks by its BORDER, not its interior: clicking inside a viewport is how
      // you reach the model geometry it shows, so treating the whole window as a
      // target would make that impossible.
      //
      // Through §9's LOOP, so a circular window is picked on its circle and not
      // on the rectangle around it — the border a drafter can SEE has to be the
      // border they can click, which is the rule XCLIP's frame already follows.
      const loop = viewportLoop(e);
      for (let i = 0; i < loop.length; i++) {
        const a = loop[i];
        const b = loop[(i + 1) % loop.length];
        if (closestOnSegment(p, a, b).distance <= tol) return true;
      }
      return false;
    }

    case "hatch": {
      // Picks anywhere INSIDE the filled region, which is what a hatch looks
      // like — its outline is not the thing, the fill is. Islands are holes, so
      // a click in one falls through to whatever is underneath.
      if (!e.loops.length) return false;
      if (!pointInLoop(p, e.loops[0])) return false;
      for (let i = 1; i < e.loops.length; i++) {
        if (e.islandMode !== "ignore" && pointInLoop(p, e.loops[i])) return false;
      }
      return true;
    }

    case "blockref": {
      // Box-level only. Picking by the reference's actual GEOMETRY needs the
      // definition table, so `Drawing.pick` refines this — an L-shaped block must
      // not swallow a click in its empty corner.
      const b = entityBounds(e);
      return (
        p.x >= b.minX - tol && p.x <= b.maxX + tol && p.y >= b.minY - tol && p.y <= b.maxY + tol
      );
    }

    case "table": {
      // ⚠ **By the whole outline INCLUDING the interior** (spec.md §8.12), the
      // way text picks by its box rather than by its glyphs: clicking the white
      // space inside a schedule has to select it. Tested in the table's own
      // frame, so a rotated table picks exactly as an upright one does — and it
      // is NOT the axis-aligned bounds, which for a rotated table would take
      // clicks well outside it.
      const local = worldToTable(e, p);
      const width = e.colWidths.reduce((a, b) => a + b, 0);
      const height = drawnHeightsOf(e).reduce((a, b) => a + b, 0);
      return (
        local.x >= -tol && local.x <= width + tol && local.y >= -tol && local.y <= height + tol
      );
    }

    case "array": {
      // Box-level only, and an array's box is mostly EMPTY — a 10 by 10 grid of
      // small objects is one huge rectangle of which the items occupy a few
      // percent. `Drawing.pick` refines it against the real items, and it matters
      // far more here than it does for a block reference.
      const b = entityBounds(e);
      return (
        p.x >= b.minX - tol && p.x <= b.maxX + tol && p.y >= b.minY - tol && p.y <= b.maxY + tol
      );
    }

    case "dimension": {
      // Picks by the dimension LINE and the extension lines — the parts a drafter
      // actually aims at. The measured points themselves usually sit on the
      // geometry being measured, so picking there would fight with selecting it.
      const spine = dimensionSpine(e);
      if (spine && distanceToSegment(p, spine[0], spine[1]) <= tol) return true;
      if (spine) {
        for (const [origin, onLine] of [
          [e.origin1, spine[0]],
          [e.origin2, spine[1]],
        ] as const) {
          if (distanceToSegment(p, origin, onLine) <= tol) return true;
        }
      }
      return false;
    }

    case "text":
      return textHitTest(e, p, tol);

    case "image": {
      /**
       * ⚠⚠ **ITS FRAME, on the underlay's ruling below and for a WEAKER version
       * of the same reason** — which is why it is stated rather than inherited.
       *
       * An underlay picks by its frame because it is a sheet to trace ON and
       * picking by interior would make every click on empty space select the
       * background. An image is CONTENT rather than a backdrop, so that argument
       * is thinner — but a photograph placed under a plan is used the same way,
       * and a full-bleed image that swallowed every click would be the same
       * defect arriving by a different door.
       *
       * ⚠ The reference application picks an image by its frame too, and
       * `IMAGEFRAME` exists precisely because the frame is the handle.
       */
      const cs = imageCorners(e);
      for (let i = 0; i < cs.length; i++) {
        if (distanceToSegment(p, cs[i], cs[(i + 1) % cs.length]) <= tol) return true;
      }
      return false;
    }

    case "underlay": {
      // ⚠⚠ ITS FRAME, NOT ITS INTERIOR — the one genuinely contentious decision
      // in this entity, so the reason is recorded rather than assumed.
      //
      // A hatch picks anywhere inside, because the fill IS the object (see its
      // case above). An underlay looks like the same kind of thing and has to
      // behave the opposite way: it is a sheet to draw ON, it usually covers
      // everything the drafter is working over, and picking by interior would
      // mean every click on empty space selects the background. Tracing — the
      // entire purpose — would be unusable, and it would read as "selection is
      // broken" rather than as a choice anybody made.
      //
      // The frame is also how it is reached to move, scale, clip or detach, so
      // nothing about it becomes unselectable by this.
      const cs = placedCorners(e);
      for (let i = 0; i < cs.length; i++) {
        const a = cs[i];
        const b = cs[(i + 1) % cs.length];
        if (closestOnSegment(p, a, b).distance <= tol) return true;
      }
      return false;
    }
  }
}

/**
 * The points a grip would be generated at (spec.md §6.11).
 *
 * ⚠ `lookup` is §17.6's: a component reference's PARAMETER handles are APPENDED
 * after its insertion point, so every existing index is unchanged and a caller
 * without one sees a prefix rather than a different list. See
 * `worldComponentGrips.ts` for why that property is the whole safety argument.
 */
export function gripPoints(e: Entity, lookup?: BlockLookup): Point[] {
  if (e.type === "blockref" && lookup) {
    return [e.at, ...worldComponentGrips(e, lookup).map((g) => ({ ...g.at }))];
  }
  switch (e.type) {
    case "point":
      // ONE grip, at the point itself, which moves it. There is nothing else
      // about a point to drag.
      return [e.at];
    case "xline":
      // ONE grip, the through point, which MOVES the line. A second grip for
      // the direction would have to sit at some arbitrary distance along an
      // infinite line — there is no natural place for it, and a grip whose
      // position is a rendering decision is not a grip. Turning one is ROTATE's
      // job, which is where a drafter already reaches for an angle.
      return [e.at];
    case "line":
      return [e.a, { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 }, e.b];
    case "circle":
      // Centre plus the four quadrants — dragging a quadrant changes the radius.
      return [
        e.center,
        ...[0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((a) =>
          pointAtAngle(e.center, e.radius, a),
        ),
      ];
    case "arc": {
      const arc = arcOf(e);
      return [arcStart(arc), arcMidpoint(arc), arcEnd(arc), e.center];
    }
    case "ellipse": {
      const el = ellipseOf(e);
      // Centre plus the four AXIS ends, mirroring a circle's centre-plus-
      // quadrants. A closed ellipse gets exactly those; an arc gets its two
      // ends and its midpoint instead, mirroring an arc — the axis ends of an
      // arc are mostly not on it, and a grip that is not on the entity is a
      // grip a drafter cannot find.
      if (isFullEllipse(el)) {
        return [e.center, ...QUADRANT_PARAMS.map((q) => ellipsePointAt(el, q))];
      }
      return [ellipseStart(el), ellipseAt(el, 0.5), ellipseEnd(el), e.center];
    }
    case "spline":
      // The FIT POINTS themselves, which is the whole payoff of storing what
      // the drafter picked: every grip is a point they chose and can see, and
      // dragging one moves the curve through the new position.
      //
      // ⚠⚠ A control-vertex spline has no fit points, so its grips are its
      // CONTROL points. That is §5.8's objection realised rather than dodged —
      // those grips DO sit off the curve — and it is offered anyway because for
      // a curve that arrived as a NURBS there is nothing else to take hold of.
      // They are grips only: `snapPoints` still refuses to call them endpoints.
      return (e.nurbs ? e.nurbs.controls : e.points).map((p) => ({ ...p }));
    case "polyline":
      // Vertices FIRST, then one midpoint per span (spec.md §6.11).
      return [...e.vertices.map((v) => ({ x: v.x, y: v.y })), ...polylineSpanMidpoints(e)];
    // ⚠ §5.14: every vertex of every loop, holes included, in loop order — so
    // dragging one reshapes the area it belongs to. NOT span midpoints: a
    // polyline offers those so a straight run can be bent, and a region's
    // boundary is the RESULT of a boolean. Adding a vertex to it by dragging a
    // midpoint would make an area its operands no longer explain.
    case "region":
      return e.loops.flatMap((loop) => loop.map((v) => ({ x: v.x, y: v.y })));
    case "text":
      // One grip at the insertion point. Text is a fixed-ratio object: dragging a
      // corner would be SCALE, and its size is set by height, not by a box.
      return [e.at];

    case "table": {
      // §8.12: the insertion point, then one per column boundary along the top
      // edge and one per row boundary down the left edge, excluding the anchor's
      // own two. ⛔ It was INTERNAL boundaries only, which left the last row and
      // column with no handle — see `tableGripPoints` for why only one of the two
      // dropped edges should have been.
      //
      // ⚠ **Internal only.** A grip on the outer edges would sit exactly on the
      // corner grip and on nothing a drag could change — the outer edge of the
      // first column IS the insertion point, and moving it is what the move grip
      // already does. `cumulativeEdges` returns both ends, so both ends are what
      // gets sliced off here.
      //
      // ⚠ **These are ordinary square STRETCH grips, not §6.10's parameter
      // diamonds.** §6.10's are diamonds precisely because the handle does not go
      // where it is dropped; a column boundary goes exactly where it is dragged,
      // so it must not borrow the shape that means the opposite.
      return tableGripPoints(e);
    }

    case "surface":
      // Its placement, which moves it. ⚠ The FACES get no grips: they are the
      // file's geometry rather than something a drafter authored, and a grip
      // that edited an imported surface would be editing the wrong thing.
      return [{ ...e.at }];
    case "solid":
      // The base centre, which moves it. Its PARAMETERS get grips of their own
      // once there is a surface to edit them from (§16.9, §14 gap 8) — a corner
      // grip that silently changed length and width together would be worse
      // than none.
      return [{ ...e.at }];

    case "viewport": {
      // Corners and centre, so a viewport can be resized and moved on the sheet.
      //
      // §9's boundary is EDITED here and nowhere else, which is the whole of the
      // "boundary entity that can then be edited" its note reached for: a
      // clipped window's grips are its loop's own vertices, so the shape is
      // dragged directly rather than by finding and re-picking the polyline it
      // came from. A tessellated circle has a great many of them, which is
      // honest — that is what the window is now.
      return [...viewportLoop(e).map((p) => ({ ...p })), { ...e.center }];
    }

    case "hatch":
      // No grips. A hatch is defined by its BOUNDARY: dragging a point of it
      // would either desynchronise the fill from the geometry it belongs to, or
      // silently edit the boundary entity — and the second is what selecting the
      // boundary is for.
      return [];

    case "blockref":
      // One grip, at the insertion point. A reference is a fixed-ratio object:
      // dragging a corner would be SCALE (spec.md §6.11).
      return [{ ...e.at }];

    case "array":
      // The base point, which MOVES the array, plus §6.10's PARAMETER GRIPS —
      // the arrows that change a count or a spacing by dragging. Both come from
      // `arrayGrips`, which is the one place their positions and their meanings
      // are decided together; `gripRoles` maps the same list, so the two arrays
      // this function has to stay index-aligned with cannot drift apart.
      return arrayGrips(e).map((g) => ({ ...g.at }));

    case "dimension":
      // Per kind, from `dimensionGrips` — for a linear dimension the two
      // measured points, the two ends of the dimension line and the text. The
      // one list `gripRoles` and `applyGripStretch` read too, so the three stay
      // index-aligned.
      return dimensionGrips(e).map((g) => g.at);

    case "image":
      // ⚠ The four placed corners, as the underlay's are. Dragging one is how an
      // image is scaled to make a known dimension on it measure correctly —
      // a scanned detail placed at the size it was drawn at.
      return imageCorners(e).map((c) => ({ ...c }));

    case "underlay":
      // The four placed corners. Dragging one is how an underlay is scaled to
      // make a known dimension on the page measure correctly, which is the
      // operation §7.5b's whole "trace over it" premise depends on.
      //
      // ⚠ The corners rather than the insertion point alone, which is what a
      // block reference offers: a reference's shape comes from its definition
      // and has no corners to speak of, while an underlay is a rectangle and
      // its corners are exactly where a drafter reaches for.
      return placedCorners(e);
  }
}

/**
 * Which grip of `e` is its CENTRE, or null when it has none.
 *
 * ⚠⚠ **It is not grip 0, and a comment in two commands said it was for six
 * days.** `gripPoints` puts the centre FIRST on the closed curves (circle, full
 * ellipse) and LAST on the open ones (arc, elliptical arc), because an open
 * curve leads with the three grips that are actually ON it. `DIMRADIUS`,
 * `DIMDIAMETER` and `CENTERMARK` all bound their `refVertex` to grip 0 and were
 * right about the circle, so every test of that binding passed — none of them
 * used an arc. On an arc the dimension's vertex jumped the full radius, from the
 * centre to the start point, on the FIRST `recomputeDimension` pass.
 *
 * Ask here rather than restating the layout at each call site: this function and
 * `gripPoints` sit together and are changed together, and
 * `centerGripIndex.test.ts` resolves the answer back through `gripPoints` for
 * every centre-bearing type, so the two cannot drift apart again.
 */
export function centerGripIndex(e: Entity): number | null {
  switch (e.type) {
    case "circle":
      return 0;
    case "arc":
      return 3;
    case "ellipse":
      // Closed leads with the centre; an elliptical arc ends with it, exactly as
      // `gripPoints` builds them.
      return isFullEllipse(ellipseOf(e)) ? 0 : 3;
    case "viewport":
      // Its centre is declared in `layout.ts`, not here, which is why a grep of
      // this file for centre-bearing types missed it once. `gripPoints` appends
      // it after the whole clipping loop, so the index is the loop's length —
      // answering it keeps this function TOTAL over every entity that has a
      // centre, and a total function needs no exclusion list to go stale.
      return viewportLoop(e).length;
    default:
      return null;
  }
}

/** Does the box fully contain the entity? (Window selection, spec.md §3.1.) */
export function containedBy(e: Entity, box: Bounds): boolean {
  const b = entityBounds(e);
  return b.minX >= box.minX && b.maxX <= box.maxX && b.minY >= box.minY && b.maxY <= box.maxY;
}

/**
 * Does the entity actually touch the box? The exact narrow phase for CROSSING
 * selection (spec.md §3.1).
 *
 * Without this a bounding-box overlap counts as a hit, which over-selects for
 * diagonals and for arcs whose box is far larger than the curve.
 */
export function intersectsBox(e: Entity, box: Bounds): boolean {
  switch (e.type) {
    case "point":
      return (
        e.at.x >= box.minX && e.at.x <= box.maxX && e.at.y >= box.minY && e.at.y <= box.maxY
      );
    case "xline":
      // Clipped rather than bounds-tested: an xline's bounds are infinite, so a
      // box test would catch every marquee anywhere in the drawing.
      return crossesBox(e, box);
    case "line":
      return segmentIntersectsBox(e.a, e.b, box);
    case "circle":
      return arcIntersectsBox({ center: e.center, radius: e.radius, startAngle: 0, endAngle: 0 }, box);
    case "arc":
      return arcIntersectsBox(arcOf(e), box);
    case "spline": {
      // Flattened to the BOX's own scale, like the ellipse below and for the
      // same reason: a facet finer than the box cannot cross it without a
      // vertex landing near enough, and a coarser one could step over it.
      const span = Math.max(box.maxX - box.minX, box.maxY - box.minY);
      const pts = splinePolyline(e, Math.max(span / 64, 1e-9));
      for (let i = 0; i + 1 < pts.length; i++) {
        if (segmentIntersectsBox(pts[i], pts[i + 1], box)) return true;
      }
      return false;
    }
    case "ellipse": {
      // No closed form worth writing for ellipse × box, so this walks the
      // flattened curve — but at a tolerance derived from the BOX, not from a
      // constant: a facet finer than the box cannot cross it without a vertex
      // landing near enough, and a facet coarser than the box could skip it.
      const span = Math.max(box.maxX - box.minX, box.maxY - box.minY);
      const pts = flattenEllipse(ellipseOf(e), Math.max(span / 64, 1e-9));
      for (let i = 0; i + 1 < pts.length; i++) {
        if (segmentIntersectsBox(pts[i], pts[i + 1], box)) return true;
      }
      return false;
    }
    case "polyline":
      return polylineSegments(e).some((seg) =>
        seg.arc ? arcIntersectsBox(seg.arc, box) : segmentIntersectsBox(seg.a, seg.b, box),
      );
    case "region":
      return regionSegments(e).some((seg) =>
        seg.arc ? arcIntersectsBox(seg.arc, box) : segmentIntersectsBox(seg.a, seg.b, box),
      );
    case "surface": {
      // ⚠ CLOSED, as the renderer strokes it and `surfaceDistance` picks it: a
      // ring need not repeat its first point, and walking only i → i+1 left a
      // crossing box over the closing edge of a square face selecting nothing.
      for (const ring of surfacePlan(e)) {
        for (let i = 0; i < ring.length; i++) {
          if (segmentIntersectsBox(ring[i], ring[(i + 1) % ring.length], box)) return true;
        }
      }
      return false;
    }
    case "solid": {
      for (const f of isUpright(e.tilt)
        ? solidFootprint(e.at, e.rotation, e.primitive)
        : tiltedPlan(e)) {
        for (let i = 0; i + 1 < f.length; i++) {
          if (segmentIntersectsBox(f[i], f[i + 1], box)) return true;
        }
      }
      return false;
    }

    case "viewport":
    case "hatch": {
      const b = entityBounds(e);
      return !(b.maxX < box.minX || b.minX > box.maxX || b.maxY < box.minY || b.minY > box.maxY);
    }

    case "blockref": {
      const b = entityBounds(e);
      return !(b.maxX < box.minX || b.minX > box.maxX || b.maxY < box.minY || b.minY > box.maxY);
    }

    case "dimension": {
      const spine = dimensionSpine(e);
      if (spine && segmentIntersectsBox(spine[0], spine[1], box)) return true;
      if (spine) {
        if (segmentIntersectsBox(e.origin1, spine[0], box)) return true;
        if (segmentIntersectsBox(e.origin2, spine[1], box)) return true;
      }
      // Fall back to the box, which covers the text and any cached decoration.
      const b = entityBounds(e);
      return !(b.maxX < box.minX || b.minX > box.maxX || b.maxY < box.minY || b.minY > box.maxY);
    }

    case "text": {
      // Box-vs-box against the entity's own (rotated-and-bounded) extent.
      const b = entityBounds(e);
      return !(b.maxX < box.minX || b.minX > box.maxX || b.maxY < box.minY || b.minY > box.maxY);
    }

    case "array": {
      // Bounds-level, matching `hitTest` — and refined by `Drawing` for the same
      // reason, since a window over one corner of a big array must not take it.
      const b = entityBounds(e);
      return !(b.maxX < box.minX || b.minX > box.maxX || b.maxY < box.minY || b.minY > box.maxY);
    }

    case "table": {
      // Bounds-level, matching text's. A table is a filled rectangle as far as
      // selection is concerned (§8.12's picking rule), so unlike an array there
      // is nothing sparse inside it for a refinement to find — the box IS the
      // entity.
      const b = entityBounds(e);
      return !(b.maxX < box.minX || b.minX > box.maxX || b.maxY < box.minY || b.minY > box.maxY);
    }

    case "image": {
      // Its FRAME, matching `hitTest`'s ruling above, for that ruling's reason.
      const cs = imageCorners(e);
      for (let i = 0; i < cs.length; i++) {
        if (segmentIntersectsBox(cs[i], cs[(i + 1) % cs.length], box)) return true;
      }
      return false;
    }

    case "underlay": {
      // Its FRAME, matching `hitTest`'s ruling above — an underlay covering the
      // whole drawing must not be dragged into every crossing selection made on
      // top of it. Window selection is refined by the caller from the bounds, as
      // it is for every other entity.
      const cs = placedCorners(e);
      for (let i = 0; i < cs.length; i++) {
        if (segmentIntersectsBox(cs[i], cs[(i + 1) % cs.length], box)) return true;
      }
      return false;
    }
  }
}

/**
 * Flatten an entity to polylines for rendering. Arc spans are tessellated to the
 * supplied world-space tolerance, which the caller derives from the current zoom
 * so curves stay smooth without over-subdividing when zoomed out.
 */
/**
 * ⚠⚠ **The flattened geometry of the LAST tolerance asked for, per entity.**
 *
 * Measured on the three real drawings: spline evaluation is **93–96% of all
 * geometry preparation**, and the renderer calls `flatten` inside its draw switch
 * on every `requestAnimationFrame` with no cache — 1,769 splines in
 * `basement_v1.dxf`, 6,740 in `6200-004 GUEST ROOM.dxf`, ~155 ms per pass.
 *
 * ⚠ **`pan()` changes `offsetX`/`offsetY` and leaves `scale` untouched**, and
 * `curveTolerance` is `0.33 / cam.scale` — so while panning, every spline is
 * re-evaluated to an *identical* result every frame. That is the whole of what
 * this removes. Zoom changes the tolerance continuously and still misses, which
 * is why one entry is kept rather than a map per entity: bounded memory, and the
 * hit rate follows the interaction rather than the history.
 *
 * ⚠ **Keyed on the ENTITY OBJECT, which needs no invalidation.** `Drawing.replace`
 * derives a new object and `put`s it, and every field is `readonly` — so an edited
 * entity is a *different* object and misses by construction. A `WeakMap` also lets
 * an erased entity's geometry be collected without anyone clearing it.
 *
 * ⚠⚠ **The result is FROZEN, and that is the guard rather than an optimisation.**
 * A cache handing the same array to 67 call sites is safe only while none of them
 * mutates it; freezing turns a silent corruption into a loud throw. Only the
 * arrays are frozen, not each `Point` — that is O(paths) rather than O(points),
 * and a caller mutating a shared point is already violating `readonly`.
 */
/**
 * What a SOLID's plan footprint is flattened at.
 *
 * ⚠ The literal `0.01` this path received before the section tolerance became
 * relative, pinned here so it is a decision with a name rather than a constant
 * that drifted. See the `solid` case below.
 */
const PLAN_TOLERANCE = 0.01;

const flattenCache = new WeakMap<Entity, { tolerance: Tolerance; paths: Point[][] }>();

export function flatten(e: Entity, tolerance: Tolerance): Point[][] {
  const hit = flattenCache.get(e);
  // ⚠ By VALUE, not identity: a caller that builds its own `{ ofRadius }`
  // would otherwise miss the cache on every entity, every frame.
  if (hit && sameTolerance(hit.tolerance, tolerance)) return hit.paths;
  const paths = flattenUncached(e, tolerance);
  for (const p of paths) Object.freeze(p);
  Object.freeze(paths);
  flattenCache.set(e, { tolerance, paths });
  return paths;
}

function flattenUncached(e: Entity, tolerance: Tolerance): Point[][] {
  switch (e.type) {
    case "point":
      // NOTHING, and for the reason an xline gives below rather than because a
      // point is small: `flatten` answers "what PATH does this draw", and a
      // point draws no path — its symbol is a rendering of a setting, not
      // geometry. Trim, fillet, join and the hatch boundary walker all read
      // this, and every one of them would be wrong to see a cross here.
      return [];
    case "xline":
      // NOTHING, deliberately. `flatten` answers "what path does this draw",
      // and every consumer of it — trim, fillet, join, the 3D pane, the hatch
      // boundary walker — would take a clipped stand-in for the real geometry
      // and produce an answer that depends on where the camera happened to be.
      // Drawing clips it (`clipToBox`); intersecting it uses the true infinite
      // line (`asLongSegment`); neither goes through here.
      return [];
    case "line":
      return [[e.a, e.b]];
    case "circle":
      return [
        tessellateArc({ center: e.center, radius: e.radius, startAngle: 0, endAngle: TAU }, tolerance),
      ];
    case "arc": {
      const arc = arcOf(e);
      return [tessellateArc(arc, tolerance)];
    }
    case "ellipse":
      return [flattenEllipse(ellipseOf(e), tolerance)];
    case "spline":
      return [splinePolyline(e, tolerance)];
    case "polyline": {
      const pts = flattenSegments(polylineSegments(e), tolerance);
      return pts.length ? [pts] : [];
    }
    // ⚠ ONE CHAIN PER LOOP, which is what `Point[][]` was always for. A region
    // flattened to a single chain would join its outer boundary to its holes
    // with a segment crossing the area, and TRIM, FILLET and JOIN all read this.
    case "region":
      return e.loops
        .map((loop) => flattenSegments(polylineSegments(loopAsPolyline(loop)), tolerance))
        .filter((chain) => chain.length > 0);
    case "surface":
      // ⚠ Its RINGS, which are the outline a plan view draws. Deliberately not
      // the triangles: `flatten` also feeds trim, fillet and join, and a
      // tessellation's interior seams are not edges of the part.
      return surfacePlan(e);
    case "solid":
      // Its PLAN footprint — several loops for a frustum, whose top circle is a
      // second concentric outline. Deliberately only the footprint: `flatten`
      // also feeds trim, fillet and join, and those must not be handed a solid's
      // silhouette as though it were line work they could cut.
      /**
       * ⚠⚠ **The caller's own tolerance is PASSED THROUGH, and hard-coding it
       * here was a real regression caught by `plotParity`.** The plotter hands
       * this branch `ctx.tolerance` so a small cylinder facets as finely as the
       * arcs beside it; substituting a constant reinstated exactly the defect
       * that test was written for — *"a solid used the default 0.1 DRAWING
       * units, so a small cylinder plotted a visible polygon"*.
       *
       * ⚠ A RELATIVE tolerance has nothing to resolve against here — a box has
       * no radius — so it falls back to the literal this path used before.
       * Stated as a limit: making a solid's PLAN scale-relative is a separate
       * change from making the section that BAKES into it relative.
       */
      const planTolerance = typeof tolerance === "number" ? tolerance : PLAN_TOLERANCE;
      return isUpright(e.tilt)
        ? solidFootprint(e.at, e.rotation, e.primitive, planTolerance)
        : tiltedPlan(e, planTolerance);

    case "viewport":
      // Its border is drawn by the layout renderer, which knows it is a frame
      // rather than geometry. Offering it here would let TRIM cut a viewport.
      return [];

    case "hatch":
      // A hatch has no stroked path of its own — what it draws is generated from
      // its pattern, and the boundary it fills belongs to other entities.
      return [];

    case "blockref":
      // A reference's paths belong to its definition, and expanding them needs
      // the definition table. `flattenBlockRef` is that walk; returning nothing
      // here keeps this module honest about what it can see.
      return [];

    case "array":
      // An array's paths belong to its SOURCES, and expanding them needs the
      // drawing. `arrayItems` is that walk. Returning nothing also keeps TRIM,
      // FILLET and JOIN off it, which is right for a second reason: cutting one
      // item of an array is not a thing an array can express, and §6.10's answer
      // to wanting that is to edit the source or explode.
      return [];

    case "text":
    case "dimension":
    case "table":
      // Annotation has no stroked path to offer. A dimension DOES draw lines, and
      // so does a TABLE — its whole grid — but flatten feeds trim, fillet and
      // join, operations that must not treat an annotation as geometry to cut.
      // Returning nothing keeps every path-based consumer correct by omission
      // rather than by special case; all three draw through their own renderer
      // branch. §8.12 states the rule for a table in as many words.
      return [];

    case "image":
      // ⚠⚠ NOTHING, and deliberately — the underlay's answer below, for the
      // identical reason: an image draws PAINT, not a path. There is no geometry
      // here to trim against, offset from, join to or hatch inside, and a
      // stand-in rectangle would be a lie every consumer would believe.
      return [];

    case "underlay":
      // ⚠⚠ NOTHING, and deliberately — the same answer, for the same stated
      // reason, that `point` and `xline` get above: `flatten` answers "what PATH
      // does this draw", and every consumer would be wrong to see a stand-in.
      //
      // An underlay draws PAINT, not a path. There is no geometry here to trim
      // against, offset from, join to or hatch inside; the 177,015 entities a
      // page would flatten to are precisely what §7.5b exists not to hold. The
      // answer to "I need to snap to that" is EXTRACT, which produces real
      // entities that then flatten like anything else.
      //
      // ⚠ This is also how §7.5b's no-snap ruling reaches the twelve modules
      // that call `flatten` without one of them being told underlays exist —
      // `worldSnapCandidates` tests drawn geometry, gets nothing, and offers
      // nothing. The explicit refusal in `snap.ts` states the same decision
      // where a reader of the snap code will look for it.
      return [];
  }
}
