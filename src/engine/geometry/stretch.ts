import type { Bounds } from "../viewport/camera";
import { arcEnd, arcStart, arcToBulge, bulgeToArc } from "./arc";
import { angleTo, dist, isZero, type Point } from "./vec";
import { arcOf, type Entity } from "../scene/entity";
import { pointInPolygon } from "../scene/lasso";
import { translateEntity } from "./transform";

/**
 * STRETCH (spec.md §6.6).
 *
 * The distinguishing property versus MOVE: STRETCH moves VERTICES, not objects.
 * Vertices inside the crossing window shift by the delta; those outside stay put.
 * An entity wholly inside therefore moves entirely — which is why a plain WINDOW
 * selection degenerates to MOVE, and that is correct behaviour rather than a bug.
 *
 * Curved geometry keeps its CURVATURE DEFINITION while its endpoints move: a
 * polyline span keeps its bulge, and a standalone arc is converted to bulge form,
 * moved, and rebuilt. Bulge is `tan(sweep/4)` — a shape ratio, not a length — so
 * preserving it is exactly what "maintain the mathematical curvature definition"
 * asks for, and it makes arcs and polyline spans behave identically.
 */

/**
 * Is this vertex CAUGHT by the selection window? — in the entity's own
 * coordinates (§16.1).
 *
 * ⚠ **A predicate rather than a box, and that is the whole of §16.6's last
 * item.** §6.6 says "entities crossed by the boundary move only the vertices
 * that fall inside", and a `Bounds` is one way to answer that, not the question.
 * The 2D pane drags a rectangle in the construction PLANE, which is a box; the
 * 3D pane drags a rectangle in PIXELS sweeping a FRUSTUM, which is not — and
 * handing the pixel rectangle over as a world box would move the wrong vertices
 * with great confidence, which is why STRETCH from that pane used to do nothing.
 *
 * Both are "does this vertex fall inside what the drafter dragged". ONE answer,
 * two producers, and the producers are genuinely different geometry.
 */
export type Capture = (p: Point) => boolean;

/** The plan box the 2D pane drags — §6.6's crossing window, unchanged. */
export const boxCapture =
  (box: Bounds): Capture =>
  (p) =>
    p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;

/** The plan polygon a typed `CP` / `WP` sweeps — the same question as the box. */
export const polygonCapture =
  (polygon: readonly Point[]): Capture =>
  (p) =>
    pointInPolygon(p, polygon);

/**
 * Stretch one entity. Returns null when nothing about it changes, so callers can
 * skip untouched entities rather than recording no-op history.
 */
export function stretchEntity(
  e: Entity,
  inside: Capture,
  dx: number,
  dy: number,
): Entity | null {
  if (isZero(dx) && isZero(dy)) return null;
  const shift = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });

  switch (e.type) {
    // A point moves if it is caught and never deforms — it has no second vertex
    // to leave anchored, so §6.6's stretch and a move are the same thing on one.
    //
    // ⚠⚠ **It moved UNCONDITIONALLY until 2026-10-30.** With one crossing
    // window that could not show — a point is only ever selected by being
    // inside it — but a point picked by a click, or caught by another sweep,
    // was carried along by a window it was nowhere near.
    case "point":
      return inside(e.at) ? { ...e, at: shift(e.at) } : null;
    // FIXED-RATIO, like a circle (§6.6): it moves if its through point is
    // captured and never deforms. There is no second point to drag an infinite
    // line by, so "stretch" and "move" are the same operation on one.
    case "xline":
      return inside(e.at) ? { ...e, at: shift(e.at) } : null;
    // A solid is not a vertex list, so STRETCH cannot deform it (§16.13). It is
    // a fixed-ratio object like text and a block reference: it MOVES if and only
    // if its base point is inside the crossing window (spec.md §6.6).
    case "surface":
      // ⚠ A FIXED-RATIO object, like a solid: its vertices are the file's
      // geometry rather than points a drafter placed, so a stretch window can
      // move the whole thing and must not deform it.
      return inside(e.at) ? { ...e, at: shift(e.at) } : null;
    case "solid":
      return inside(e.at) ? { ...e, at: shift(e.at) } : null;
    // An array is a fixed-ratio object for the same reason, and for one more: its
    // items are DERIVED, so there are no vertices to catch in a window. Stretching
    // its base point moves the whole array, which is what §6.6 does with every
    // object it cannot deform.
    case "array":
      return inside(e.at) ? { ...e, at: shift(e.at) } : null;
    case "line": {
      const moveA = inside(e.a);
      const moveB = inside(e.b);
      if (!moveA && !moveB) return null;
      const a = moveA ? shift(e.a) : e.a;
      const b = moveB ? shift(e.b) : e.b;
      // Stretching both ends is a translation, which is fine and expected.
      if (isZero(dist(a, b))) return null; // would collapse
      return { ...e, a, b };
    }

    case "circle":
      // A circle has no stretchable vertices — it is a fixed-ratio object, so it
      // moves only if its CENTRE is captured (spec.md §6.6). Stretching its
      // quadrants would change the radius, which is SCALE, not STRETCH.
      return inside(e.center) ? translateEntity(e, dx, dy) : null;

    case "spline": {
      // Like a POLYLINE rather than like a circle: the defining points are real
      // vertices, so the ones inside the window move and the rest anchor —
      // which is what §6.6 means by stretching a curve.
      //
      // ⚠⚠ **For an imported curve those points are the CONTROL NET, not the fit
      // points.** `SplineEntity.nurbs` says "when `nurbs` is set, it IS the curve
      // and nothing derives geometry from `points`" — so stretching the fit
      // points alone moved a field no geometry path reads and the curve did not
      // move at all. Measured at 0.000 before this, alongside MOVE, ROTATE,
      // SCALE and MIRROR.
      //
      // ⚠ Weights and knots are untouched: a stretch is affine on the control
      // net, and NURBS are affine-invariant. Scaling the weights instead would
      // change a rational curve's SHAPE while every structural check still
      // passed.
      if (e.nurbs) {
        const controls = e.nurbs.controls.map((p) => (inside(p) ? shift(p) : p));
        if (!controls.some((p, i) => p !== e.nurbs!.controls[i])) return null;
        // ⚠ `points` follows by the same test rather than being left stale: it is
        // the sampled polyline an older build would draw, so a curve stretched
        // here must not go on drawing its old shape there.
        return {
          ...e,
          nurbs: { ...e.nurbs, controls },
          points: e.points.map((p) => (inside(p) ? shift(p) : p)),
        };
      }
      const moved = e.points.map((p) => (inside(p) ? shift(p) : p));
      if (!moved.some((p, i) => p !== e.points[i])) return null;
      // A stretch that pulled two fit points together would leave a zero-length
      // span for the solve to divide by.
      if (moved.some((p, i) => i > 0 && isZero(dist(moved[i - 1], p)))) return null;
      return { ...e, points: moved };
    }

    case "ellipse":
      // The circle rule, and NOT the arc rule below, even for an elliptical arc.
      // A circular arc can follow a dragged endpoint because a new radius is
      // still a circle; an ellipse cannot, since moving one end off the curve
      // leaves four other degrees of freedom with nothing to determine them.
      // So it is a fixed-ratio object: it moves if its centre is captured.
      return inside(e.center) ? translateEntity(e, dx, dy) : null;

    case "arc": {
      const arc = arcOf(e);
      const start = arcStart(arc);
      const end = arcEnd(arc);
      const moveStart = inside(start);
      const moveEnd = inside(end);

      // Neither endpoint captured: the arc moves only if its centre is, matching
      // the circle rule.
      if (!moveStart && !moveEnd) {
        return inside(arc.center) ? translateEntity(e, dx, dy) : null;
      }
      if (moveStart && moveEnd) return translateEntity(e, dx, dy);

      // One endpoint moves. Convert to bulge form, move it, rebuild: the bulge
      // is preserved so the curvature definition survives the endpoint change.
      const bulge = arcToBulge(arc, start, end, true);
      const newStart = moveStart ? shift(start) : start;
      const newEnd = moveEnd ? shift(end) : end;
      if (isZero(dist(newStart, newEnd))) return null;

      const rebuilt = bulgeToArc(newStart, newEnd, bulge);
      if (!rebuilt) return null; // degenerated to straight
      return {
        ...e,
        center: rebuilt.center,
        radius: rebuilt.radius,
        startAngle: angleTo(rebuilt.center, newStart),
        endAngle: angleTo(rebuilt.center, newEnd),
      };
    }

    case "viewport":
      // Moves as a unit when its centre is captured, like any other fixed-shape
      // object. Stretching its corners is a grip edit, not a STRETCH.
      return inside(e.center) ? translateEntity(e, dx, dy) : null;

    case "hatch": {
      // An ASSOCIATIVE hatch follows the geometry it fills through the
      // associativity pass (§7.6), so a stretch that moves the boundary reaches
      // it there. Moving its loops here as well would apply the change twice.
      if (!e.pickPoint && e.boundaryIds.length) return null;
      // ⚠ A PICK-POINT hatch re-runs its search from the stored click, so the
      // click is its defining point: it moves when the window caught it, and the
      // walls it finds there decide the rest.
      const pick = e.pickPoint && inside(e.pickPoint) ? shift(e.pickPoint) : e.pickPoint;
      // A hatch with no boundary to follow HAS only its loops, so they are its
      // vertices: the ones inside move, which is a polyline's rule. A pick-point
      // hatch's loops move the same way so it draws right until the search runs.
      const loops = e.loops.map((loop) => loop.map((p) => (inside(p) ? shift(p) : p)));
      const movedLoop = loops.some((loop, i) => loop.some((p, k) => p !== e.loops[i]![k]));
      if (!movedLoop && pick === e.pickPoint) return null;
      // Wholly caught is a MOVE, so the pattern travels with it rather than the
      // fill sliding under a moved outline.
      const whole = e.loops.every((loop) => loop.every((p) => inside(p)));
      return {
        ...e,
        loops,
        ...(pick ? { pickPoint: pick } : {}),
        ...(whole ? { patternOrigin: shift(e.patternOrigin) } : {}),
      };
    }

    case "blockref":
      // A fixed-ratio object: it moves only if its INSERTION POINT is captured
      // (spec.md §6.6). Stretching its contents would mean editing the
      // definition, which every other reference to it shares.
      return inside(e.at) ? translateEntity(e, dx, dy) : null;

    case "image":
      // ⚠ Never DEFORMED, for the underlay's reason below, and NOT because the
      // shape cannot express it — `u` and `v` could hold a stretched image. A
      // picture deformed by a window drag would misrepresent what it is a
      // picture OF, and resizing it is the corner grip.
      //
      // ⚠ But it MOVES when its insertion corner is caught, which is the rule
      // for every fixed-ratio object here (§6.6). It returned null outright until
      // 2026-10-30, so a plan stretched with its reference picture inside the
      // window left the picture behind.
      return inside(e.at) ? translateEntity(e, dx, dy) : null;

    case "underlay":
      // The same rule and the same reason: a page has fixed proportions, and
      // deforming one would misrepresent the document being traced. Resizing it
      // is the corner GRIP, which scales uniformly — that is the distinction
      // §6.6 draws for a viewport two cases above.
      return inside(e.at) ? translateEntity(e, dx, dy) : null;

    case "dimension": {
      // ⚠⚠ **Its DEFINITION POINTS stretch one by one**, which is the
      // conventional associative stretch: the measured points inside the window
      // move and the measurement follows (re-measured by `Drawing`'s derive
      // pass), and the dimension line moves if its point is inside. Until
      // 2026-10-30 this moved the WHOLE dimension when the line point was caught
      // and nothing otherwise — so a window over the right end of a dimensioned
      // wall stretched the wall and left a free dimension reading the old
      // length, and a window over only the line point dragged both measured
      // points off what they measured.
      //
      // ⚠ An ATTACHED end moves by the same rule, and is NOT skipped. The
      // associativity pass (§8.4) then reconciles it: when the geometry it
      // measures was stretched too, the end is already where that pass would put
      // it and nothing more happens — which is how MOVE treats a whole
      // dimension. Skipping it instead looks safer and is not: the pass sees the
      // attached end jump, re-expresses the line point in the moved baseline's
      // frame, and a line point this stretch had ALREADY moved goes twice as far.
      const move = (p: Point): Point => (inside(p) ? shift(p) : p);
      const origin1 = move(e.origin1);
      const origin2 = move(e.origin2);
      const vertex = e.vertex ? move(e.vertex) : undefined;
      const linePoint = move(e.linePoint);
      if (
        origin1 === e.origin1 &&
        origin2 === e.origin2 &&
        vertex === e.vertex &&
        linePoint === e.linePoint
      ) {
        return null;
      }
      return {
        ...e,
        origin1,
        origin2,
        linePoint,
        ...(vertex ? { vertex } : {}),
        // The cached box describes the old shape; the derive pass rebuilds it.
        cachedBounds: undefined,
      };
    }
    case "text":
      // A fixed-ratio object: it moves only if its INSERTION POINT is captured,
      // and is never deformed (spec.md §6.6).
      return inside(e.at) ? translateEntity(e, dx, dy) : null;

    case "table":
      // The same rule and the same reason. A crossing window over three columns
      // of a schedule catches those columns' CELLS, and there is no reading of
      // §6.6 under which the answer is "make those columns wider" — a table's
      // shape is authored, not stretched into. It moves when its anchor is
      // caught, and the column-width GRIP is what changes a column.
      return inside(e.at) ? translateEntity(e, dx, dy) : null;

    case "polyline": {
      let changed = false;
      const vertices = e.vertices.map((v) => {
        if (!inside(v)) return v;
        changed = true;
        // Bulge is untouched: it describes the span's shape relative to its own
        // chord, so it follows the moved endpoints automatically.
        return { x: v.x + dx, y: v.y + dy, bulge: v.bulge };
      });
      if (!changed) return null;
      // Reject a stretch that collapses any span to zero length, which would make
      // a neighbouring bulge arc undefined.
      const n = vertices.length;
      const spans = e.closed ? n : n - 1;
      for (let i = 0; i < spans; i++) {
        if (isZero(dist(vertices[i], vertices[(i + 1) % n]))) return null;
      }
      return { ...e, vertices };
    }
    /**
     * §5.14: the same per-vertex rule over every loop, holes included.
     *
     * ⚠ STRETCH is offered where TRIM is refused, and the difference is real: a
     * stretch MOVES boundary points and leaves the area's structure — its loop
     * count, which loop is outer, what encloses what — exactly as it was. A trim
     * cuts the boundary open. Moving a wall is not the same as removing it.
     */
    case "region": {
      let changed = false;
      const loops = e.loops.map((loop) =>
        loop.map((v) => {
          if (!inside(v)) return v;
          changed = true;
          return { x: v.x + dx, y: v.y + dy, bulge: v.bulge };
        }),
      );
      if (!changed) return null;
      // Every loop is closed, so every loop has as many spans as vertices.
      for (const loop of loops) {
        for (let i = 0; i < loop.length; i++) {
          if (isZero(dist(loop[i], loop[(i + 1) % loop.length]))) return null;
        }
      }
      return { ...e, loops };
    }
  }
}

/**
 * Stretch a set, dropping entities nothing happened to.
 *
 * Returns the before/after pairs a single set-replacement needs, so the whole
 * stretch is one undoable step.
 */
export function stretchEntities(
  entities: readonly Entity[],
  /**
   * What one entity becomes, or null when nothing about it changes.
   *
   * ⚠⚠ **A per-entity TRANSFORM rather than a shared `dx, dy`**, and §6.6
   * across planes is why. The capture test was already per entity — a vertex is
   * two numbers in the entity's own plane, so a 3D window has to place it in the
   * world before asking (§16.1). Once STRETCH crossed planes the DELTA became
   * per entity too: two entities on different planes see different in-plane
   * components of one world vector. And a whole-captured entity moving out of
   * its plane is a TRANSLATION rather than a stretch, which is a different
   * function entirely — so the caller decides, and this collects.
   */
  transform: (e: Entity) => Entity | null,
): { before: Entity[]; after: Entity[] } {
  const before: Entity[] = [];
  const after: Entity[] = [];
  for (const e of entities) {
    const next = transform(e);
    if (!next) continue;
    before.push(e);
    after.push(next);
  }
  return { before, after };
}
