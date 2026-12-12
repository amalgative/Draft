import { arcFrom3Points, arcEnd, arcMidpoint, arcStart, bulgeToArc } from "./arc";
import { add, dist, isZero, normalizeAngle, sub, type Point } from "./vec";
import {
  closestParamOnEllipse,
  ellipseAt,
  ellipseEnd,
  ellipseFromAxes,
  ellipsePointAt,
  ellipseStart,
  isFullEllipse,
  minorRadius,
  QUADRANT_PARAMS,
} from "./ellipse";
import { arcOf, ellipseOf, type Entity } from "../scene/entity";
import { pageCorners, placePagePoint, placedCorners } from "../scene/underlay";
import { imageCorners } from "../scene/image";
import {
  applyComponentGrip,
  componentGripLabel,
  worldComponentGrips,
  type BlockLookup,
} from "../scene/worldComponentGrips";
import {
  cumulativeEdges,
  drawnHeightsOf,
  REMEASURE,
  tableGripPoints,
  worldToTable,
} from "../scene/tableEntity";
import { applyDimensionGrip, dimensionGrips, type DimGripKind } from "../dimension/dimensionGrips";
import {
  arrayGripLabel,
  arrayGrips,
  arrayParameterEdit,
  arrayParameterPlacements,
} from "../scene/arrayGrips";

/**
 * Grip editing (spec.md §6.11).
 *
 * The distinguishing property versus MOVE: grip edits are TARGETED. Dragging a
 * line's endpoint changes its length and angle while the far end stays put;
 * dragging its midpoint translates the whole line. So this cannot be expressed as
 * a uniform offset — each grip has its own meaning, which is exactly why it lives
 * in one tested place rather than being re-derived per entity in the view.
 */
export type GripRole =
  | "endpoint"
  /** Moves the WHOLE entity — a line's, an arc's, an elliptical arc's. */
  | "midpoint"
  /**
   * §6.11's polyline SPAN grip: moves one side and leaves the rest of the path
   * where it is.
   *
   * ⚠⚠ **This was `midpoint`, and the argument for reusing the word was half
   * right.** It said: "a LINE's midpoint grip moves the whole line, which is that
   * line's only span. A polyline's midpoint grip moves its span. One role, one
   * meaning." True of what the grip DOES locally — and the sentence went on to
   * conclude that `gripPick.ts` "excludes both for the same reason, since neither
   * is a point of the path", which is a criterion that appears nowhere in
   * `gripPick.ts`. **The rule there is about what the grip LEAVES ANCHORED**, and
   * by that rule these two are opposites: a line's midpoint anchors nothing, a
   * span grip anchors every vertex but two.
   *
   * **Two statements of one rule, in two files, and the reader of either comes
   * away correct** — the same shape as §11.3's stated-and-contradicted default.
   * What a drafter met, as reported: a line drawn to the middle of a
   * rectangle's side would not move with it, though a line drawn to its CORNER
   * would.
   */
  | "span"
  | "center"
  | "quadrant"
  | "vertex"
  /** The whole entity follows this grip — a construction line's through point. */
  | "through"
  /**
   * §6.10's parameter grip: dragging it changes a NUMBER, not a position.
   *
   * The one role whose grip does not move to where it is dropped, which is why
   * it needed a word of its own rather than a reused one. Everything else in
   * this vocabulary answers "which point of the geometry is this"; this answers
   * "which parameter does this handle stand for", and the entity decides.
   */
  | "parameter"
  /**
   * §8.12's table boundary grips: a COLUMN's right edge, or a ROW's bottom edge.
   *
   * Their own roles rather than "vertex", because a vertex is a point the
   * geometry passes through and these are edges of a lattice — and rather than
   * "parameter", which is §6.10's word for a handle that does NOT go where it is
   * dropped. These do: §8.12 says so in as many words, and the shape they are
   * drawn as follows the role.
   */
  | "columnEdge"
  | "rowEdge"
  /**
   * A dimension's LINE grip (§8.5): one of the two ends of the dimension line,
   * an angular dimension's arc, a radius's arrowhead on its curve, an
   * ordinate's leader end. Dragging it moves the dimension line, not a point of
   * a path — so it joins nothing, unlike the measured points, which are
   * `endpoint`s and follow a shared corner.
   */
  | "dimensionLine"
  /** A dimension's TEXT grip (§8.5). Joins nothing, for the same reason. */
  | "dimensionText";

/** Which role each of a dimension's grip kinds plays (see `dimensionGrips`). */
function dimensionGripRole(kind: DimGripKind): GripRole {
  switch (kind) {
    case "origin1":
    case "origin2":
    case "vertex":
      return "endpoint";
    case "text":
      return "dimensionText";
    // ⚠ `linePoint` keeps the `vertex` role it always had, for the kinds whose
    // grips are unchanged — a leader's, a centre mark's, a jogged radius's.
    case "linePoint":
      return "vertex";
    default:
      return "dimensionLine";
  }
}

/**
 * What each grip index means, parallel to `gripPoints(e)`.
 *
 * The two arrays MUST stay index-aligned; a mismatch would silently apply the
 * wrong mutation, so both derive from the same per-type switch.
 */
export function gripRoles(e: Entity, lookup?: BlockLookup): GripRole[] {
  // §17.6: a component's parameter handles, appended — index-aligned with
  // `gripPoints` because both append the same list in the same order.
  if (e.type === "blockref" && lookup) {
    return ["vertex", ...worldComponentGrips(e, lookup).map((): GripRole => "parameter")];
  }
  switch (e.type) {
    // One grip, the through point, and dragging it MOVES the line (§5.9).
    // There is nowhere natural to put a second: an infinite line has no end to
    // pull, and a handle at an arbitrary distance along it would be a position
    // invented by the renderer rather than a point the drafter made.
    case "xline":
    // A point's one grip moves it, which is the same role and the same reason:
    // there is nothing else about it to pull.
    case "point":
      return ["through"];
    // One grip here, the base point, and dragging it MOVES the solid. Its
    // PARAMETER and face grips (§16.9, 2026-09-29) are not in this list: they
    // run a command (`solidGripCommand`) rather than a grip stretch, and the
    // panes draw and find them through `ui/solidGripOverlay.ts`.
    case "table": {
      // Index-aligned with `gripPoints`: the anchor, then one per column
      // boundary and one per row boundary, excluding the anchor's own two
      // (spec.md §8.12).
      //
      // ⛔ It was INTERNAL boundaries only, so the last row and column had no
      // handle and could not be resized — see `tableGripPoints`, which states
      // why only one of the two dropped edges should have been.
      const colEdges = e.colWidths.length;
      const rowEdges = e.rowHeights.length;
      return [
        "through",
        ...Array<GripRole>(colEdges).fill("columnEdge"),
        ...Array<GripRole>(rowEdges).fill("rowEdge"),
      ];
    }
    case "surface":
      // Its one grip is its placement, so the role is the same as a solid's.
      return ["center"];
    case "solid":
      // "center" is already the role that means "dragging this moves the whole
      // object" — a circle's centre grip does exactly that. Reusing it keeps
      // the role vocabulary from growing a synonym.
      return ["center"];
    // §6.10's parameter grips. The base keeps `center` — dragging it moves the
    // array, as it always did — and every other handle edits a number.
    // ⚠ Mapped from `arrayGrips` rather than written out, because the count of
    // them DEPENDS ON THE PARAMETERS: a one-column grid has no column-spacing
    // handle, and a full ring has no fill handle. A hand-written list here would
    // be right for one array and index-misaligned for the next.
    case "array":
      return arrayGrips(e).map((g) => (g.kind === "base" ? "center" : "parameter"));
    case "line":
      return ["endpoint", "midpoint", "endpoint"];
    case "circle":
      return ["center", "quadrant", "quadrant", "quadrant", "quadrant"];
    case "arc":
      return ["endpoint", "midpoint", "endpoint", "center"];
    case "ellipse":
      // A closed ellipse grips like a circle and an elliptical ARC like an arc,
      // which is what `gripPoints` produces for each.
      return isFullEllipse(ellipseOf(e))
        ? ["center", "quadrant", "quadrant", "quadrant", "quadrant"]
        : ["endpoint", "midpoint", "endpoint", "center"];
    case "spline":
      // Every FIT POINT is a grip, and each is a vertex — the curve is redrawn
      // through wherever it is dragged to. ⚠ A control-vertex spline grips its
      // CONTROL points instead: they are what defines that curve, and they are
      // the only points of it a drafter can meaningfully move.
      return (e.nurbs ? e.nurbs.controls : e.points).map(() => "vertex");
    case "polyline":
      /**
       * Vertices, then one SPAN grip per span (spec.md §6.11).
       *
       * ⚠ **These were `midpoint` and are their own role now** — see the type,
       * where the argument is. The short of it: `midpoint` means "moves the whole
       * entity", a span grip moves one side of a path that stays put around it,
       * and `gripPick.ts` joins on exactly that distinction.
       */
      return [
        ...e.vertices.map((): GripRole => "vertex"),
        ...Array.from({ length: polySpanCount(e) }, (): GripRole => "span"),
      ];
    // ⚠ §5.14: VERTEX roles only, no span grips — matching `gripPoints`, which
    // offers no span midpoints for a region. A polyline offers those so a
    // straight run can be bent; a region's boundary is the result of a boolean,
    // and bending a side of it would make an area its operands cannot explain.
    case "region":
      return e.loops.flatMap((loop) => loop.map((): GripRole => "vertex"));
    case "text":
      // Its insertion point. Text is fixed-ratio — its size comes from `height`,
      // so there is no corner to stretch (that would be SCALE).
      return ["vertex"];
    case "blockref":
      return ["vertex"];
    case "viewport":
      return ["endpoint", "endpoint", "endpoint", "endpoint", "center"];
    case "hatch":
      // No grips: a hatch is defined by its boundary, not by points of its own.
      return [];
    case "dimension":
      // Per kind, from the one list `dimensionGrips` — see it for the set and
      // why. ⚠ The measured points are ENDPOINTS, so a corner both a line and
      // its dimension end on still moves as one (`gripPick.ts`); the dimension
      // line and the text are their own roles, because neither is a point of a
      // path and neither may join one.
      return dimensionGrips(e).map((g) => dimensionGripRole(g.kind));

    case "image":
      // Four corners, index-aligned with `gripPoints`' `imageCorners` — ENDPOINTS
      // rather than vertices, for the underlay's stated reason: dragging one
      // rescales the picture about the opposite corner.
      return imageCorners(e).map(() => "endpoint" as const);

    case "underlay":
      // Four corners, index-aligned with `gripPoints`' `placedCorners`. They are
      // ENDPOINTS rather than vertices because dragging one does not move a
      // point of a path — it rescales the page about the corner opposite, which
      // is what `applyGripStretch` does below.
      return ["endpoint", "endpoint", "endpoint", "endpoint"];
  }
}

/**
 * What a STRETCH of this grip should be called in the undo list, or null to let
 * the grip mode name it.
 *
 * Null for every ordinary grip, because "Stretch" is exactly what those do. A
 * §6.10 parameter grip is the one that needs its own sentence: nothing about it
 * is a stretch, and the History panel is read to find a step to go back to.
 */
export function gripStretchLabel(e: Entity, index: number, lookup?: BlockLookup): string | null {
  if (e.type === "blockref") {
    // §6.10's finding, found by driving: a parameter drag landed in the History
    // panel as "Stretch", which is the grip MODE's name, and nothing was
    // stretched. A component's handles need the same sentence of their own.
    const grip = index > 0 ? worldComponentGrips(e, lookup)[index - 1] : undefined;
    return grip ? componentGripLabel(grip.key) : null;
  }
  if (e.type !== "array") return null;
  const grip = arrayGrips(e)[index];
  return grip && grip.kind !== "base" ? arrayGripLabel(grip.kind) : null;
}

/** Translate every coordinate of an entity by a delta. */
export function translateEntity(e: Entity, dx: number, dy: number): Entity {
  switch (e.type) {
    case "image":
      // The insertion point alone — `u`, `v` and the clip are all relative to it.
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };

    case "underlay":
      // The insertion point alone — everything else is relative to it.
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };

    case "xline":
    case "point":
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };
    case "surface":
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };
    case "solid":
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };
    case "table":
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };
    case "array":
      // The polar centre moves with the base point, for the reason
      // `transform.ts` gives: it is a world position, and an array left pointing
      // at where its centre used to be would swing round on the next recompute.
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
    case "circle":
      return { ...e, center: { x: e.center.x + dx, y: e.center.y + dy } };
    case "arc":
      return { ...e, center: { x: e.center.x + dx, y: e.center.y + dy } };
    case "ellipse":
      return { ...e, center: { x: e.center.x + dx, y: e.center.y + dy } };
    case "spline":
      /**
       * ⚠⚠ **The CONTROL NET moves too, and forgetting it is a defect this
       * spread would have hidden.** `{ ...e, points }` keeps `nurbs` untouched,
       * and `nurbs` is what every geometry path reads — so a control-vertex
       * spline would have "moved" only in the cache nothing looks at, and
       * snapped back on screen. Translating a NURBS by moving its controls is
       * exact, which is the same reason `project.ts` transforms them.
       */
      return {
        ...e,
        points: e.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
        ...(e.nurbs
          ? {
              nurbs: {
                ...e.nurbs,
                controls: e.nurbs.controls.map((p) => ({ x: p.x + dx, y: p.y + dy })),
              },
            }
          : {}),
      };
    case "polyline":
      return {
        ...e,
        vertices: e.vertices.map((v) => ({ x: v.x + dx, y: v.y + dy, bulge: v.bulge })),
      };
    case "region":
      return {
        ...e,
        loops: e.loops.map((loop) =>
          loop.map((v) => ({ x: v.x + dx, y: v.y + dy, bulge: v.bulge })),
        ),
      };
    case "text":
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy } };
    case "blockref":
      return { ...e, at: { x: e.at.x + dx, y: e.at.y + dy }, cachedBounds: undefined };
    case "viewport":
      return { ...e, center: { x: e.center.x + dx, y: e.center.y + dy } };
    case "hatch":
      return {
        ...e,
        patternOrigin: { x: e.patternOrigin.x + dx, y: e.patternOrigin.y + dy },
        loops: e.loops.map((l) => l.map((p) => ({ x: p.x + dx, y: p.y + dy }))),
      };
    case "dimension":
      return {
        ...e,
        origin1: { x: e.origin1.x + dx, y: e.origin1.y + dy },
        origin2: { x: e.origin2.x + dx, y: e.origin2.y + dy },
        linePoint: { x: e.linePoint.x + dx, y: e.linePoint.y + dy },
        ...(e.vertex ? { vertex: { x: e.vertex.x + dx, y: e.vertex.y + dy } } : {}),
        cachedBounds: undefined,
        // The text grip's cache translates exactly, and a MOVE grip's ghost and
        // a stale text grip would otherwise disagree until the next recompute.
        cachedTextAt: e.cachedTextAt
          ? { x: e.cachedTextAt.x + dx, y: e.cachedTextAt.y + dy }
          : undefined,
      };
  }
}

/**
 * Apply a Stretch to one grip, returning the modified entity — or null when the
 * result would be degenerate and should be rejected rather than committed.
 *
 * Arc endpoint and midpoint drags recompute the arc through three points using
 * the kernel, which keeps the "arc still passes through the points the user can
 * see" property without any special-case sign handling here.
 */
export function applyGripStretch(
  e: Entity,
  index: number,
  to: Point,
  lookup?: BlockLookup,
): Entity | null {
  // §17.6: index 0 is still the insertion point; anything past it is a
  // parameter.
  //
  // ⚠ No `&& lookup` here, and there was one until a mutant showed it could not
  // fail: without the table there are no parameter handles to find, so
  // `applyComponentGrip` returns null on its own — the same null this used to
  // reach by falling through to the switch below. Two ways of saying no is one
  // more thing to believe than the code needs.
  if (e.type === "blockref" && index > 0) {
    return applyComponentGrip(e, lookup, index - 1, to);
  }
  const roles = gripRoles(e);
  const role = roles[index];
  if (!role) return null;

  switch (e.type) {
    case "table": {
      if (role === "through") return translateEntity(e, to.x - e.at.x, to.y - e.at.y);
      // A boundary grip: read the drop in the TABLE's own frame, so a rotated
      // table's columns widen along the table rather than along the world.
      const local = worldToTable(e, to);
      if (role === "columnEdge") {
        // The grip sits on the right edge of column `i`, so the drop sets that
        // column's width: the edge goes where it is dropped and every column
        // beyond it is carried along, which is what §8.12 means by "the table's
        // overall width changes with it".
        const i = index - 1;
        const left = cumulativeEdges(e.colWidths)[i];
        const width = local.x - left;
        // ⚠ REFUSED rather than clamped when it would invert. `applyGripStretch`
        // returns null for "would be degenerate", and the drag is then not
        // committed — a column of zero or negative width is a grid line drawn on
        // top of another, which is §9's VPCLIP trap (two objects on one outline)
        // waiting to happen inside one entity.
        if (!(width > 1e-9)) return null;
        const colWidths = [...e.colWidths];
        colWidths[i] = width;
        return { ...e, colWidths, ...REMEASURE };
      }
      // A row edge: the same, down the left side. The AUTHORED height is what is
      // set; the cache is dropped so the minimum rule is re-applied — dragging a
      // row shorter than its own text puts it back where the text needs it,
      // rather than silently cutting the text off.
      // ⚠ The column run is `colWidths.length` long now, not `length - 1`: the
      // outer edge gained a grip, so this offset moved with it. The three places
      // that must agree are named in `tableGripPoints`.
      const i = index - 1 - e.colWidths.length;
      const top = cumulativeEdges(drawnHeightsOf(e))[i];
      const height = local.y - top;
      if (!(height > 1e-9)) return null;
      const rowHeights = [...e.rowHeights];
      rowHeights[i] = height;
      return { ...e, rowHeights, ...REMEASURE };
    }
    // Its single grip is a move: the line keeps its direction and passes
    // through wherever the grip is dropped (§5.9).
    case "xline":
    case "point":
      return { ...e, at: { ...to } };
    // Its single grip is a move; dragging it repositions the base point. There
    // is nothing to "stretch" — a solid is parameters, not vertices (§16.13).
    case "surface":
      return { ...e, at: { ...to } };
    case "solid":
      return { ...e, at: { ...to } };
    case "array": {
      const grip = arrayGrips(e)[index];
      if (!grip) return null;
      // Through `translateEntity` rather than by setting `at`, so the polar
      // centre comes along — the one thing an array carries that a solid does not.
      if (grip.kind === "base") return translateEntity(e, to.x - e.at.x, to.y - e.at.y);
      // §6.10's parameter grip. The placements are regenerated here, for
      // ARRAYEDIT's stated reason and one stronger: this runs on every pointer
      // move, so a count dragged down through zero must leave the array alone
      // rather than blink out of existence on the way past.
      const params = arrayParameterEdit(e, grip.kind, to);
      if (!params) return null;
      const placements = arrayParameterPlacements(e.at, params);
      if (!placements) return null;
      return { ...e, params, placements, cachedBounds: undefined };
    }
    case "line": {
      if (role === "midpoint") {
        // Midpoint drag translates the whole line: length and angle are preserved.
        const mid = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
        const d = sub(to, mid);
        return translateEntity(e, d.x, d.y);
      }
      // Endpoint drag moves only that end; the other is anchored.
      const other = index === 0 ? e.b : e.a;
      if (isZero(dist(other, to))) return null; // zero-length line
      return index === 0 ? { ...e, a: { ...to } } : { ...e, b: { ...to } };
    }

    case "circle": {
      if (role === "center") {
        const d = sub(to, e.center);
        return translateEntity(e, d.x, d.y);
      }
      // Quadrant drag changes the radius; the centre stays anchored.
      const r = dist(e.center, to);
      if (isZero(r)) return null;
      return { ...e, radius: r };
    }

    case "arc": {
      const arc = arcOf(e);
      if (role === "center") {
        const d = sub(to, e.center);
        return translateEntity(e, d.x, d.y);
      }
      const s = arcStart(arc);
      const m = arcMidpoint(arc);
      const en = arcEnd(arc);
      // Rebuild through the three visible points, substituting the dragged one.
      const tri: [Point, Point, Point] =
        index === 0 ? [to, m, en] : index === 1 ? [s, to, en] : [s, m, to];
      const rebuilt = arcFrom3Points(tri[0], tri[1], tri[2]);
      // Collinear or coincident picks have no arc — reject rather than emit
      // something degenerate.
      if (!rebuilt || isZero(rebuilt.radius)) return null;
      return {
        ...e,
        center: rebuilt.center,
        radius: rebuilt.radius,
        startAngle: rebuilt.startAngle,
        endAngle: rebuilt.endAngle,
      };
    }

    case "ellipse": {
      const el = ellipseOf(e);
      if (role === "center") {
        const d = sub(to, e.center);
        return translateEntity(e, d.x, d.y);
      }

      if (isFullEllipse(el)) {
        // Grips 1 and 3 are the MAJOR axis ends and grips 2 and 4 the minor's.
        // Dragging a major end sets the axis outright — length AND direction, so
        // the ellipse turns with it, which is what makes the drag feel direct.
        // Dragging a minor end can only change a DISTANCE: its direction is
        // fixed perpendicular to the major axis, so a drag off that line is
        // read as its distance from the centre.
        //
        // Both go through `ellipseFromAxes`, which sorts — dragging the minor
        // end past the major length swaps which axis is which, rather than
        // storing a ratio above 1 that every consumer would read inside out.
        const onMajor = index === 1 || index === 3;
        const next = onMajor
          ? ellipseFromAxes(e.center, to, minorRadius(el))
          : ellipseFromAxes(e.center, ellipsePointAt(el, 0), dist(e.center, to));
        if (!next) return null;
        return { ...e, major: next.major, ratio: next.ratio };
      }

      // An ARC. Its midpoint drag MOVES it rather than rebuilding through three
      // points the way an arc's does: five points determine an ellipse, so three
      // do not, and a "rebuild" from them would be picking one of infinitely
      // many answers.
      if (role === "midpoint") {
        const d = sub(to, ellipseAt(el, 0.5));
        return translateEntity(e, d.x, d.y);
      }
      // An END drag re-parameterises: the ellipse itself is unchanged and the
      // sweep now stops at wherever the cursor projects onto it. Moving the
      // point off the curve instead would need the ellipse to change shape, and
      // which of its five degrees of freedom should absorb that is not a
      // question one dragged point can answer.
      const param = closestParamOnEllipse(el, to);
      const start = index === 0 ? param : (e.startParam ?? 0);
      const end = index === 0 ? (e.endParam ?? 0) : param;
      // A zero sweep reads as a FULL ellipse everywhere below, so a drag that
      // closed the arc would silently turn it into one.
      if (isZero(normalizeAngle(end - start))) return null;
      return { ...e, startParam: start, endParam: end };
    }

    case "spline": {
      // Move the dragged FIT POINT; the curve is re-solved through it. Nothing
      // is cached, so there is nothing to invalidate — the whole benefit of
      // storing the points rather than a control net.
      if (e.nurbs) {
        /**
         * ⚠⚠ A control-vertex spline's grips ARE its control points, and moving
         * one moves that control — the curve follows without being re-solved,
         * because a NURBS is defined by its net rather than fitted to it.
         *
         * ⚠ §5.8's objection stands and is why this is the only editing offered:
         * a control point is not on the curve, so a drafter dragging one is
         * shaping rather than placing. Nothing here pretends otherwise, and
         * SPLINEDIT — whose every option names a point ON the curve — still
         * refuses.
         */
        if (index < 0 || index >= e.nurbs.controls.length) return null;
        const controls = e.nurbs.controls.map((p, i) => (i === index ? { ...to } : { ...p }));
        return { ...e, nurbs: { ...e.nurbs, controls } };
      }
      if (index < 0 || index >= e.points.length) return null;
      const points = e.points.map((p, i) => (i === index ? { ...to } : { ...p }));
      // Two coincident fit points give a zero-length span, which the solve
      // divides by. Refused rather than committed as a NaN curve.
      if (points.some((p, i) => i > 0 && isZero(dist(points[i - 1], p)))) return null;
      return { ...e, points };
    }

    case "text":
      // The only grip moves the insertion point, so a stretch IS a move.
      return index === 0 ? { ...e, at: { ...to } } : null;

    case "viewport": {
      // Index 4 is the centre: dragging it moves the window. A corner resizes it
      // about the OPPOSITE corner, which is what makes the drag feel anchored.
      if (index === 4) return { ...e, center: { ...to } };
      if (index < 0 || index > 3) return null;
      const r = {
        minX: e.center.x - e.width / 2,
        minY: e.center.y - e.height / 2,
        maxX: e.center.x + e.width / 2,
        maxY: e.center.y + e.height / 2,
      };
      const opposite = [
        { x: r.maxX, y: r.maxY },
        { x: r.minX, y: r.maxY },
        { x: r.minX, y: r.minY },
        { x: r.maxX, y: r.minY },
      ][index];
      const width = Math.abs(to.x - opposite.x);
      const height = Math.abs(to.y - opposite.y);
      // A collapsed viewport shows nothing and cannot be grabbed again.
      if (isZero(width) || isZero(height)) return null;
      return {
        ...e,
        width,
        height,
        center: { x: (to.x + opposite.x) / 2, y: (to.y + opposite.y) / 2 },
      };
    }

    case "hatch":
      return null; // no grips to stretch

    case "blockref":
      // Its only grip moves the insertion point, so a stretch IS a move.
      return index === 0 ? { ...e, at: { ...to }, cachedBounds: undefined } : null;

    case "dimension":
      // Per kind — `dimensionGrips` says what each grip is and what dragging it
      // does, and `applyDimensionGrip` does it.
      return applyDimensionGrip(e, index, to);

    /**
     * §5.14: a flat index across the loops, in `gripPoints`' own order — outer
     * boundary first, then each hole.
     *
     * ⚠ No span grips, so there is no index past the vertices to interpret. A
     * region has exactly as many grips as it has vertices, which is what makes
     * the flat index unambiguous.
     *
     * ⚠ Refuses a drag that collapses either span meeting the moved vertex, the
     * same degeneracy the polyline case below refuses and for the same reason: a
     * zero-length span leaves a neighbouring bulge arc undefined.
     */
    case "region": {
      if (index < 0) return null;
      let i = index;
      for (let li = 0; li < e.loops.length; li++) {
        const loop = e.loops[li];
        if (i >= loop.length) {
          i -= loop.length;
          continue;
        }
        const moved = loop.map((v, k) => (k === i ? { x: to.x, y: to.y, bulge: v.bulge } : v));
        const n = moved.length;
        for (const j of [(i - 1 + n) % n, (i + 1) % n]) {
          if (j !== i && isZero(dist(moved[i], moved[j]))) return null;
        }
        return { ...e, loops: e.loops.map((l, k) => (k === li ? moved : l)) };
      }
      return null;
    }
    case "polyline": {
      const vs = e.vertices;
      if (index < 0) return null;

      /**
       * §6.11's SPAN grips: the indices past the vertices move a whole side.
       *
       * ⚠ **Both endpoints by the SAME delta**, which is what makes a rectangle's
       * side push and pull instead of shearing. Reported in use: grip-editing a
       * rectangle did not hold its form — because a rectangle is a closed
       * four-vertex polyline and only its CORNERS had grips, so the only edit
       * available turned it into an irregular quadrilateral. (That is the
       * conventional behaviour for a corner too; what was missing is the side
       * grip other CAD programs also have.)
       *
       * ⚠ **The delta is measured from the span's own midpoint**, not from where
       * the pointer happens to be: the grip is a handle ON the side, so the side
       * follows it exactly. For a BULGED span that midpoint is on the arc, and
       * moving both ends by one delta carries the arc rigidly — the bulge is
       * unchanged, which is the definition of pushing a curved side across.
       */
      if (index >= vs.length) {
        const span = index - vs.length;
        // ⚠ NOT load-bearing, and recorded as such rather than left looking as
        // if it were: the lookup below returns undefined for the same indices, so
        // a mutation deleting this changes no answer. It stays because it says
        // what the range IS, where `!from` only says something was missing.
        if (span >= polySpanCount(e)) return null;
        const from = polySpanMidpoints(e)[span];
        if (!from) return null;
        const d = sub(to, from);
        const a = span;
        const b = (span + 1) % vs.length;
        const moved = vs.map((v, i) =>
          i === a || i === b ? { x: v.x + d.x, y: v.y + d.y, bulge: v.bulge } : v,
        );
        // A side pushed onto its neighbour collapses the spans either side of it,
        // which is the same degeneracy a vertex drag refuses below.
        for (const i of [a, b]) {
          for (const j of [(i - 1 + vs.length) % vs.length, (i + 1) % vs.length]) {
            if (j !== a && j !== b && isZero(dist(moved[i], moved[j]))) return null;
          }
        }
        return { ...e, vertices: moved };
      }

      if (index >= vs.length) return null;
      const next = vs.map((v, i) => (i === index ? { x: to.x, y: to.y, bulge: v.bulge } : v));
      // A span collapsing to zero length would make its bulge arc undefined.
      const prevI = (index - 1 + vs.length) % vs.length;
      const nextI = (index + 1) % vs.length;
      const touches: number[] = [];
      if (index > 0 || e.closed) touches.push(prevI);
      if (index < vs.length - 1 || e.closed) touches.push(nextI);
      for (const t of touches) {
        if (isZero(dist(next[index], next[t]))) return null;
      }
      return { ...e, vertices: next };
    }

    case "image": {
      /**
       * ⚠⚠ Dragging a corner rescales the picture about the corner opposite —
       * the underlay's operation below, and **NOT uniform**, which is the one
       * place the two differ.
       *
       * An underlay projects the drag onto the diagonal because `scale` is one
       * number and following both axes would silently pick one. `u` and `v` are
       * independent, so an image can honour both — a scanned detail stretched to
       * fit a known width AND a known height is a real thing to want, and the
       * placement can express it.
       */
      const cs = imageCorners(e);
      const i = index % 4;
      const opposite = cs[(i + 2) % 4];
      const du = { x: cs[1].x - cs[0].x, y: cs[1].y - cs[0].y };
      const dv = { x: cs[3].x - cs[0].x, y: cs[3].y - cs[0].y };
      const lu = Math.hypot(du.x, du.y);
      const lv = Math.hypot(dv.x, dv.y);
      if (!(lu > 0) || !(lv > 0)) return null;
      // The drag, resolved onto the picture's own axes.
      const wx = to.x - opposite.x;
      const wy = to.y - opposite.y;
      const su = (wx * du.x + wy * du.y) / (lu * lu);
      const sv = (wx * dv.x + wy * dv.y) / (lv * lv);
      if (!(Math.abs(su) > 0) || !(Math.abs(sv) > 0)) return null;
      const u = { x: du.x * su, y: du.y * su };
      const v = { x: dv.x * sv, y: dv.y * sv };
      // ⚠ `at` is the corner the drag did NOT move, walked back along the new
      // edges — so the opposite corner stays exactly put, which is the whole
      // contract of a corner drag.
      const at = {
        x: opposite.x - (i === 1 || i === 2 ? u.x : 0) - (i === 2 || i === 3 ? v.x : 0),
        y: opposite.y - (i === 1 || i === 2 ? u.y : 0) - (i === 2 || i === 3 ? v.y : 0),
      };
      return { ...e, at, u, v };
    }

    case "underlay": {
      // Dragging a corner RESCALES the page about the corner opposite, which
      // stays put. That is the operation §7.5b's premise depends on — a drafter
      // scales an underlay so a known dimension on it measures correctly — and
      // it is why an underlay carries corner grips at all.
      //
      // ⚠ UNIFORM, and the drag is PROJECTED onto the original diagonal rather
      // than followed. `scale` is one number, so the page's proportions are
      // fixed; a drag that is followed in both axes would silently pick one of
      // them, and which one it picked would depend on the direction of the
      // gesture. Projecting means an off-axis drag scales by the component that
      // is actually along the diagonal, and the page never changes shape.
      const cs = placedCorners(e);
      const opp = cs[(index + 2) % 4];
      if (!opp) return null;
      const d0 = { x: cs[index].x - opp.x, y: cs[index].y - opp.y };
      const len0 = Math.hypot(d0.x, d0.y);
      if (isZero(len0)) return null;
      const along = ((to.x - opp.x) * d0.x + (to.y - opp.y) * d0.y) / (len0 * len0);
      // Zero or negative would collapse the page or turn it inside out. A
      // reflection is MIRROR's job, and it has a field of its own to record it
      // in; arriving at one by dragging a corner through its opposite would be a
      // mirror nothing wrote down.
      if (!(along > 0)) return null;
      const scale = e.scale * along;
      // Re-anchor so the opposite corner is exactly where it was. Recomputing
      // `at` rather than nudging it keeps the fixed corner fixed to the last
      // bit, so a long drag does not creep.
      const held = pageCorners(e.size)[(index + 2) % 4];
      const lin = placePagePoint(
        { at: { x: 0, y: 0 }, rotation: e.rotation, scale, mirrored: e.mirrored },
        held,
      );
      return { ...e, at: { x: opp.x - lin.x, y: opp.y - lin.y }, scale };
    }
  }
}

/**
 * Move several grips at once by a delta — Shift-selected multi-grip drag
 * (spec.md §6.11). Grips not in the set stay anchored.
 *
 * Applied sequentially so each mutation sees the previous one; returns null if any
 * step would be degenerate, so a multi-grip drag is all-or-nothing rather than
 * partially applied.
 */
export function applyMultiGripStretch(
  e: Entity,
  indices: readonly number[],
  dx: number,
  dy: number,
): Entity | null {
  const points = gripPointsOf(e);
  let out: Entity = e;
  for (const i of indices) {
    const from = points[i];
    if (!from) continue;
    const next = applyGripStretch(out, i, add(from, { x: dx, y: dy }));
    if (!next) return null;
    out = next;
  }
  return out;
}

/**
 * How many SPANS a polyline has: a closed one has a closing span, an open one
 * does not, and one with fewer than two vertices has none.
 *
 * ⚠ A third statement of that rule — `polylineSegments` is the first and
 * `gripPointsOf` below re-derives the positions. It stays local for the reason
 * the whole of `gripPointsOf` does (this module deliberately does not pull in the
 * entity module), and `gripSweep.test.ts` is what stops the copies drifting.
 */
function polySpanCount(e: { vertices: readonly unknown[]; closed: boolean }): number {
  if (e.vertices.length < 2) return 0;
  return e.closed ? e.vertices.length : e.vertices.length - 1;
}

/** Each span's midpoint, on the ARC where the span is bulged. */
function polySpanMidpoints(e: Extract<Entity, { type: "polyline" }>): Point[] {
  const vs = e.vertices;
  const out: Point[] = [];
  for (let i = 0; i < polySpanCount(e); i++) {
    const a = vs[i];
    const b = vs[(i + 1) % vs.length];
    const bulge = a.bulge ?? 0;
    const arc = isZero(bulge) ? null : bulgeToArc(a, b, bulge);
    out.push(arc ? arcMidpoint(arc) : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }
  return out;
}

/** Local import indirection so gripEdit does not pull the whole entity module. */
function gripPointsOf(e: Entity): Point[] {
  switch (e.type) {
    case "xline":
    // ⚠ Beside these: one grip, its placement, and dragging it moves the
    // whole object.
    case "surface":
    case "solid":
    case "array":
    case "point":
      return [{ ...e.at }];
    case "table":
      // ⚠ **The SECOND copy of `gripPoints`'s answer**, and the duplication is
      // older than tables — this module keeps its own to avoid pulling the whole
      // entity module in. `gripSweep.test.ts` is the gate that makes the two
      // agree for every entity type; nothing checked it before, which is exactly
      // how two copies of one rule drift.
      return tableGripPoints(e);
    case "line":
      return [e.a, { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 }, e.b];
    case "circle": {
      const q = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((a) => ({
        x: e.center.x + e.radius * Math.cos(a),
        y: e.center.y + e.radius * Math.sin(a),
      }));
      return [e.center, ...q];
    }
    case "arc": {
      const arc = arcOf(e);
      return [arcStart(arc), arcMidpoint(arc), arcEnd(arc), e.center];
    }
    case "spline":
      return e.points.map((p) => ({ ...p }));
    case "ellipse": {
      // MUST match `gripPoints` in entity.ts index for index — the two arrays
      // and `gripRoles` are read together, and a mismatch applies the wrong
      // mutation silently.
      const el = ellipseOf(e);
      if (isFullEllipse(el)) {
        return [e.center, ...QUADRANT_PARAMS.map((q) => ellipsePointAt(el, q))];
      }
      return [ellipseStart(el), ellipseAt(el, 0.5), ellipseEnd(el), e.center];
    }
    case "polyline":
      // Vertices, then span midpoints — the SECOND copy of `gripPoints`'s answer,
      // which `gripSweep.test.ts` exists to keep equal to the first.
      return [...e.vertices.map((v) => ({ x: v.x, y: v.y })), ...polySpanMidpoints(e)];
    // The second copy of `gripPoints`'s region answer, kept equal by the same
    // test. Every vertex of every loop, in loop order, and no span midpoints.
    case "region":
      return e.loops.flatMap((loop) => loop.map((v) => ({ x: v.x, y: v.y })));
    case "text":
      return [e.at];
    case "blockref":
      return [e.at];
    case "hatch":
      return [];
    case "viewport": {
      const hw = e.width / 2;
      const hh = e.height / 2;
      return [
        { x: e.center.x - hw, y: e.center.y - hh },
        { x: e.center.x + hw, y: e.center.y - hh },
        { x: e.center.x + hw, y: e.center.y + hh },
        { x: e.center.x - hw, y: e.center.y + hh },
        { ...e.center },
      ];
    }
    case "dimension":
      return dimensionGrips(e).map((g) => g.at);
    case "image":
      // Index-aligned with `gripRoles` and with `entity.ts`'s `gripPoints`, all
      // three reading the one `imageCorners`.
      return imageCorners(e);

    case "underlay":
      // Index-aligned with `gripRoles` and with `entity.ts`'s `gripPoints`, all
      // three reading the one `placedCorners`.
      return placedCorners(e);
  }
}
