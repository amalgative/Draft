import { applyToPoint, type Mat } from "../geometry/mat";
import { planeFrame, planProjection } from "../geometry/plane";
import { transformEllipse } from "../geometry/ellipse";
import { transformSpline } from "../geometry/spline";
import { normalize, pt, type Point } from "../geometry/vec";
import {
  arcOf,
  ellipseOf,
  isOnWorldPlane,
  normalOf,
  polylineSegments,
  loopAsPolyline,
  entityBounds,
  splineOf,
  type Entity,
  type PolyVertex,
  type FitPointSpline,
} from "./entity";
import { tessellateArc } from "../geometry/arc";
import { thicknessEdgesOf } from "../render3d/wireframe";

/**
 * What the 2D pane sees of an entity that is not on the world plane
 * (spec.md §16.1, `plan.md` 4.10).
 *
 * The 2D pane is a fixed TOP VIEW (§3.1, §16.1): it does not stop drawing an
 * entity because the entity is tilted, it draws the entity's **projection**. So
 * do its bounds, its spatial index entry, its hit test and its marquee test —
 * all four, because a click has to hit what it can see, and an entity indexed
 * where it is not drawn is a selection bug that appears only at some zooms.
 *
 * **The projection is an AFFINE map** (see `planProjection`), and that single
 * fact is what keeps this from being a tessellator. The affine image of a line
 * is a line, of a circle or an ellipse an ellipse, of an interpolating spline
 * the spline through the mapped points. So a circle on a sloping roof projects
 * to a real ellipse a drafter can pick at any zoom, not to a ring of facets.
 *
 * **The projected entity keeps its id**, so selection, highlight and the
 * properties palette all still name the entity the drafter clicked. It is a
 * display object and nothing writes it back: its `normal` and `elevation` are
 * dropped, because the projection has already consumed them.
 *
 * *(What is NOT expressible affinely is recorded case by case below, and every
 * one of the approximations is reachable only through a foreign file — Draft
 * itself refuses to CREATE annotation, blocks or arrays on a tilted construction
 * plane (§16.3), which is `plan.md` 4.10(b).)*
 */
export function projectToPlan(e: Entity): Entity {
  // The fast path, and it is most of the point: a drawing that never leaves the
  // plan pays one undefined check per entity and gets the identical object back.
  if (isOnWorldPlane(e)) return e;
  return projectBy(e, planProjection(planeFrame(normalOf(e)), e.elevation ?? 0));
}

/**
 * What an entity's THICKNESS draws in the PLAN — the swept copy and its
 * verticals, projected (spec.md §16.8, `plan.md` 4.10(b)).
 *
 * ⚠⚠ **EMPTY on the world plane, and that is correct rather than unbuilt.** The
 * sweep runs along the entity's own normal, so for a flat entity it runs along
 * world Z — straight at the 2D pane's camera — and every swept point lands
 * exactly on the point it came from. A plan view of a thickened flat entity IS
 * the entity, and drawing the sweep would just paint the same pixels again. This
 * is why `thickness` was invisible in plan for as long as every entity was flat,
 * and why nobody had noticed it was never drawn.
 *
 * ⚠ On a TILTED plane the sweep gains an in-plan component and the projection
 * stops being degenerate — a thickened line on a sloping roof draws as a band in
 * plan, not as a line. That is the case this function exists for.
 *
 * ⚠ The 2D pane is a fixed top-down orthographic camera, so projecting a world
 * point is dropping z. Nothing here re-derives the sweep: it comes from
 * `thicknessEdgesOf`, the same function the 3D pane draws, so the two panes
 * cannot disagree about which way a thickened entity stands up.
 */
export function thicknessPlanPaths(e: Entity, tolerance: number): Point[][] {
  if ((e.thickness ?? 0) === 0 || isOnWorldPlane(e)) return [];
  return thicknessEdgesOf(e, tolerance).map((path) => path.map((p) => ({ x: p.x, y: p.y })));
}

/**
 * The entity with its plane spent.
 *
 * A projected entity is ON the world plane — the projection has consumed both
 * the normal and the elevation, folding the second into the map's translation.
 * Clearing them is what stops a projected entity from being projected again,
 * and it is why `isOnWorldPlane` reads the field rather than comparing normals.
 */
const flat = <T extends Entity>(e: T): T => ({ ...e, normal: undefined, elevation: undefined });

/**
 * An entity under an arbitrary AFFINE map, in its own coordinates.
 *
 * Exported because the map runs both ways: `projectToPlan` above sends an entity
 * into the pane, and §6.8's cross-plane trimming sends the pane's image back INTO
 * another entity's plane (`geometry/cutterPlane.ts`). ⚠ `transformEntityBy` cannot
 * do the second — it decomposes a matrix into a UNIFORM scale, a rotation and a
 * translation, which is right for §7.4's block references and silently the
 * identity for the anisotropic map between two planes.
 */
export function projectBy(e: Entity, m: Mat): Entity {
  const p = (q: Point): Point => applyToPoint(m, q);
  /** The linear part alone — for DIRECTIONS, which do not translate. */
  const dir = (v: Point): Point => pt(v.x * m.a + v.y * m.c, v.x * m.b + v.y * m.d);

  switch (e.type) {
    case "point":
      return { ...flat(e), at: p(e.at) };
    /**
     * §5.14's region maps LOOP BY LOOP, with exactly the polyline case's caveat
     * below: a straight loop maps vertex by vertex, and a bulged one is
     * tessellated because a projected circular arc is elliptical and a bulge can
     * only describe a circular one.
     *
     * ⚠ Every loop is tessellated at ONE tolerance, derived from the whole
     * region rather than per loop. A hole tessellated finer than the boundary it
     * sits in would be smooth against a faceted outline — the mismatch reads as
     * a rendering fault, and the two are the same entity.
     */
    case "region":
      return { ...flat(e), loops: regionLoopsUnder(e, p) };
    case "line":
      return { ...flat(e), a: p(e.a), b: p(e.b) };

    case "circle":
      // A circle projects to an ELLIPSE — exactly, and this is the case that
      // decides the whole design. Returning a different entity TYPE from the
      // one stored is not a compromise: it is what the projection of a circle
      // is, and it is why the 2D pane can pick a tilted circle against true
      // mathematics rather than against however round the tessellator felt.
      return {
        ...flat(e),
        type: "ellipse",
        ...transformEllipse({ center: e.center, major: pt(e.radius, 0), ratio: 1 }, m),
      };

    case "arc": {
      // The same, as an elliptical arc. An arc's angles ARE parameters on the
      // circle it lies on (`ellipse.ts` — they coincide only there), so they
      // hand straight to `transformEllipse`, which maps the endpoints and
      // re-reads their parameters on the image rather than trying to transform
      // the angles.
      const a = arcOf(e);
      return {
        ...flat(e),
        type: "ellipse",
        ...transformEllipse(
          {
            center: a.center,
            major: pt(a.radius, 0),
            ratio: 1,
            startParam: a.startAngle,
            endParam: a.endAngle,
          },
          m,
        ),
      };
    }

    case "ellipse":
      return { ...flat(e), ...transformEllipse(ellipseOf(e), m) };

    case "spline":
      // §5.8's spline is the C² curve through its points, and the solve that
      // produces it is LINEAR in those points — so the affine image of the
      // curve is the curve through the mapped points, exactly, for a natural or
      // a closed spline.
      //
      // A CLAMPED end (§5.8's tangent option) is the one place this is an
      // approximation rather than an identity: the held direction maps, but the
      // solver re-derives its magnitude from the chord in the frame it finds
      // itself in, and a shear changes that chord. The difference is confined
      // to the first and last span of a curve the 2D pane cannot edit anyway.
      /**
       * ⚠⚠ A control-vertex spline transforms through its CONTROL NET, and that
       * is EXACT rather than a convenience: an affine map of a NURBS is the
       * NURBS through the mapped control points, with the knots and weights
       * unchanged. Resampling it would throw away the definition the file gave
       * us at the first move — which is the whole thing this work is for.
       */
      if (e.nurbs) {
        return {
          ...flat(e),
          points: e.points.map((q) => applyToPoint(m, q)),
          nurbs: { ...e.nurbs, controls: e.nurbs.controls.map((q) => applyToPoint(m, q)) },
        };
      }
      return { ...flat(e), ...transformSpline(splineOf(e as FitPointSpline), m) };

    case "xline": {
      const d = normalize(dir(e.dir));
      // The direction can vanish, and only in one arrangement: an EDGE-ON plane
      // (§16.3) whose construction line runs straight up it. The whole line
      // then projects to a single point, and a zero-length line is what that
      // is — honest, and safe for every consumer, where a zero-`dir` xline
      // would put a NaN through `distanceTo`.
      if (!d) {
        const at = p(e.at);
        return { ...flat(e), type: "line", a: at, b: { ...at } };
      }
      return { ...flat(e), at: p(e.at), dir: d };
    }

    case "polyline": {
      // A polyline of straight spans maps vertex by vertex, exactly. A BULGED
      // span does not: its arc projects to an ELLIPTICAL arc, and a bulge can
      // only describe a circular one — this is the one entity in §5 whose
      // projection its own type cannot hold.
      //
      // So it is tessellated, and the tolerance is derived from the entity's
      // own size rather than from a constant. That is the rule `intersectsBox`
      // already follows for splines and ellipses, for the same reason: a fixed
      // tolerance is either wasteful on a door handle or visible on a site
      // plan. What makes it honest here is that the SAME projected polyline is
      // what gets drawn, indexed and picked, so the three cannot disagree —
      // the facets are the entity, as far as the 2D pane is concerned.
      if (e.vertices.every((v) => (v.bulge ?? 0) === 0)) {
        return { ...flat(e), vertices: e.vertices.map((v) => ({ ...p(v), bulge: 0 })) };
      }
      const tol = Math.max(polylineSpan(e) / 4096, 1e-9);
      const vertices: PolyVertex[] = [];
      const push = (q: Point) => {
        const prev = vertices[vertices.length - 1];
        if (prev && prev.x === q.x && prev.y === q.y) return;
        vertices.push({ ...q, bulge: 0 });
      };
      for (const seg of polylineSegments(e)) {
        if (!seg.arc) {
          push(p(seg.a));
          push(p(seg.b));
          continue;
        }
        // Stored CCW, so a negative bulge traverses its arc backwards — the
        // same correction `flatten` makes, and for the same reason.
        const span = tessellateArc(seg.arc, tol);
        for (const q of seg.bulge < 0 ? [...span].reverse() : span) push(p(q));
      }
      // The closing span has already been walked, so the vertex list is open
      // and repeating the first point would draw the last span twice.
      if (e.closed && vertices.length > 1) vertices.pop();
      return { ...flat(e), vertices };
    }

    case "hatch":
      // The LOOPS are cached point rings, so they project exactly — which is
      // what bounds and the inside-ness test that picks a hatch are made of.
      // The pattern's own lines are generated in plan from those loops rather
      // than projected from the plane, so a hatch on a slope shows its pattern
      // at the plan spacing rather than the foreshortened one. Recorded in
      // §7.6; unreachable from Draft, which refuses to hatch a tilted plane.
      return {
        ...flat(e),
        patternOrigin: p(e.patternOrigin),
        loops: e.loops.map((l) => l.map(p)),
        // The click is a point of the hatch like any other — mapped with it.
        ...(e.pickPoint ? { pickPoint: p(e.pickPoint) } : {}),
      };

    case "text":
      // Text is the one shape a shear genuinely destroys: the projection of a
      // glyph box is a parallelogram, and §8.2's entity holds a height and a
      // rotation, not a frame. The insertion point moves and the glyphs stay
      // upright — an approximation, and the honest one, since the alternative
      // is to draw a label nowhere near where it is.
      return { ...flat(e), at: p(e.at) };

    case "table":
      // Text's answer, one level up: a table's cells are laid out in a frame
      // that holds a rotation and no shear, so a projection that skewed one
      // would have nowhere to store the result. The anchor moves, the grid stays
      // rectangular, and the cached heights are dropped so the next derive
      // measures them against the projected geometry.
      return { ...flat(e), at: p(e.at), drawnHeights: undefined };

    case "blockref":
      // Same shape of answer, same reason: a reference's transform is a
      // rotation and a UNIFORM scale (§7.4), which cannot express the shear.
      // The cache is dropped so bounds fall back to the projected insertion
      // point rather than reporting the un-projected extent.
      return { ...flat(e), at: p(e.at), cachedBounds: undefined };

    case "array":
      // Placements are offsets in the entity's own plane and the sources are
      // separate entities carrying their own planes, so the base point and the
      // polar centre are what there is to project here.
      return {
        ...flat(e),
        at: p(e.at),
        params:
          e.params.kind === "polar" ? { ...e.params, centre: p(e.params.centre) } : e.params,
        cachedBounds: undefined,
      };

    case "dimension":
      // The defining points project exactly; the decoration built from them —
      // arrows, text, extension overshoot — is §8.5 STYLE geometry generated in
      // plan, so it comes out unforeshortened. Same class of approximation as
      // text, and unreachable for the same reason.
      return {
        ...flat(e),
        origin1: p(e.origin1),
        origin2: p(e.origin2),
        linePoint: p(e.linePoint),
        ...(e.vertex ? { vertex: p(e.vertex) } : {}),
        cachedBounds: undefined,
      };

    case "viewport":
      // Paper space. A layout's geometry is on the sheet, which has one plane
      // and always will — §9's viewport rectangle is in paper coordinates and
      // there is no construction plane to tilt it off.
      return e;

    case "surface":
      // ⚠ Genuinely three-dimensional, as a solid is: its faces sit in space and
      // it has no single entity plane to project through. Returned UNCHANGED, as
      // a solid is — the 2D pane asks it for its own plan outline instead.
      return e;
    case "solid":
      // A solid is genuinely three-dimensional and carries a QUATERNION rather
      // than a normal (`plan.md` 4.10 — two representations, for two different
      // things). It has no entity plane to project through, and every consumer
      // in the 2D pane already asks it for its own tilted plan silhouette.
      return e;

    case "image":
      // ⚠⚠ Returned UNCHANGED, and unlike the underlay below this is UNBUILT
      // rather than impossible — the distinction is worth recording because the
      // two placements differ. A page's placement is a similarity transform and
      // genuinely cannot express the parallelogram a tilted plane projects to;
      // an image's `u` and `v` ARE a parallelogram, so the honest answer exists
      // and is simply not written yet.
      return e;

    case "underlay":
      // ⚠ Returned UNCHANGED, and this is a real limitation stated rather than
      // an oversight. A page on a tilted plane projects to a PARALLELOGRAM, and
      // §7.5b's placement — a point, an angle, one scale factor and a flip — is
      // a similarity transform, which cannot express one. There is no honest
      // value to return here, so the placement is left alone rather than
      // silently squared up into something the drafter did not draw.
      //
      // An underlay on the world plane, which is every underlay a drafter has
      // attached so far, never reaches this switch at all — `projectToPlan`
      // returns it on its fast path.
      return e;
  }
}

/**
 * §5.14's region loops under an affine map — exact for straight loops, and
 * tessellated where a bulge is, because the image of a circular arc is an
 * ELLIPTICAL one and a bulge can only describe the circular kind.
 *
 * ⚠ Every loop is tessellated at ONE tolerance, derived from the whole region
 * rather than per loop. A hole tessellated finer than the boundary it sits in
 * would be smooth against a faceted outline — the mismatch reads as a rendering
 * fault, and the two are the same entity.
 *
 * ⚠ Exported because TWO maps need it: §16.1's plan projection above, and a
 * block reference scaled unequally (`blockGeometry.ts`). A region is the one
 * entity whose arcs neither can split out into ellipses — its loops bound an
 * AREA with holes, and an area is not a list of curves.
 */
export function regionLoopsUnder(
  e: Extract<Entity, { type: "region" }>,
  p: (q: Point) => Point,
): PolyVertex[][] {
  if (e.loops.every((loop) => loop.every((v) => (v.bulge ?? 0) === 0))) {
    return e.loops.map((loop) => loop.map((v) => ({ ...p(v), bulge: 0 })));
  }
  const box = entityBounds(e);
  const tol = Math.max(Math.max(box.maxX - box.minX, box.maxY - box.minY) / 4096, 1e-9);
  return e.loops.map((loop) => {
    const out: PolyVertex[] = [];
    const push = (q: Point) => {
      const prev = out[out.length - 1];
      if (prev && prev.x === q.x && prev.y === q.y) return;
      out.push({ ...q, bulge: 0 });
    };
    for (const seg of polylineSegments(loopAsPolyline(loop))) {
      if (!seg.arc) {
        push(p(seg.a));
        push(p(seg.b));
        continue;
      }
      const span = tessellateArc(seg.arc, tol);
      for (const q of seg.bulge < 0 ? [...span].reverse() : span) push(p(q));
    }
    // Every loop is closed, so the closing span has been walked and repeating
    // the first point would draw the last span twice.
    if (out.length > 1) out.pop();
    return out;
  });
}

/** The larger side of a polyline's vertex extent — a scale for its tolerance. */
function polylineSpan(e: Extract<Entity, { type: "polyline" }>): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const v of e.vertices) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  }
  return Math.max(maxX - minX, maxY - minY, 0);
}


/**
 * A PLACEHOLDER, shown as what it is (spec.md §7.4).
 *
 * A text carrying a tag is an attribute definition. Inside a block it is replaced
 * by the reference's value, in `flattenBlockRef`, which drops the tag on the way
 * out — so a text that STILL has one when it reaches the screen is one being
 * authored, sitting loose in the drawing before any definition contains it. It
 * shows its TAG, which is what other CAD programs do and what makes authoring legible: a
 * placeholder displaying its default value looks exactly like ordinary text, and
 * a drafter cannot tell the two apart at the moment they most need to.
 *
 * Applied in `Drawing.displayed`, beside annotative scaling and §16.1's plan
 * projection, because it is the same kind of step: what the entity IS versus what
 * is DRAWN for it. Bounds, hit-testing and grips read through it too, so the tag a
 * drafter sees is the tag they can pick and move.
 */
export function asAuthored(e: Entity): Entity {
  return e.type === "text" && e.tag ? { ...e, content: e.tag } : e;
}
