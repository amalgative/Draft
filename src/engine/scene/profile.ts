import { SECTION_TOLERANCE, type Tolerance } from "../geometry/tolerance";
import { t, tPlural } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";
import { flatten, type Entity } from "./entity";
import { eq, type Point } from "../geometry/vec";
import { loopIsFinite, selfIntersections } from "./regionSelfIntersect";

/**
 * What counts as a PROFILE for §16.11's solid-making commands.
 *
 * Its own module rather than a method on `Drawing` or a branch inside EXTRUDE,
 * because two callers need exactly the same answer and must not be able to
 * disagree: the command validates a selection with it, and the associativity
 * pass re-derives the cached section with it. If those two ever diverged, a
 * profile could be accepted at creation and rejected at every regenerate, or
 * worse, silently regenerate as something else.
 */

/**
 * Why an entity cannot be a profile, or null if it can.
 *
 * A REASON rather than a boolean: §16.11 requires closed profiles to be
 * "refused with that reason rather than silently producing something booleans
 * cannot use", and a refusal a drafter cannot act on is barely better than a
 * silent one.
 */
function profileKindRefusal(e: Entity): string | null {
  switch (e.type) {
    case "point":
      return t("profile.refuse.point");
    case "xline":
      // An infinite line encloses nothing; there is no area to extrude.
      return t("profile.refuse.xline");
    case "circle":
      return null;
    // A CLOSED ellipse is a genuine profile — extruding one gives an elliptical
    // cylinder, which is exactly the body a circle's profile gives with one
    // radius changed. An elliptical ARC is open, like a circular arc.
    case "ellipse":
      return e.startParam === undefined || e.endParam === undefined
        ? null
        : t("profile.refuse.ellipticalArc");
    case "spline":
      // A CLOSED spline is a genuine profile — it bounds an area, and the ear
      // clipper works on its flattened loop like any other outline.
      return e.closed
        ? null
        : t("profile.refuse.openSpline");
    /**
     * ⚠⚠ **A region of ONE loop is a legal profile; one with holes is not**, and
     * the refusal is about silent loss rather than about unbuilt work.
     * `profileLoop` below reads `flatten(e)[0]` — the FIRST loop — so a region
     * with holes would extrude to a solid body with its holes quietly filled in.
     * That is a solid the drafter did not ask for and nothing would say so.
     *
     * ⚠ Refusing only the holed case rather than the type is what keeps this
     * honest in the other direction too: a region with no holes IS a closed
     * area, `flatten` gives exactly one chain for it, and there is nothing to
     * lose. Refusing it as well would be a rule about the entity's NAME.
     */
    case "region":
      return e.loops.length > 1 ? t("profile.refuse.regionHoles") : null;
    case "polyline":
      return e.closed
        ? null
        : // ⚠⚠ This said "Close it with PEDIT", and **PEDIT is not a command in this
          // app** — measured against `registry.all()`, not against a grep for
          // `aliases:`, which misses the ones registered dynamically. JOIN is the
          // remedy and it was RUN before being written here: three sides of a square
          // plus a closing segment, selected and joined, gives one polyline with
          // `closed=true` and `profileRefusal` back to null.
          // `instructionsNameRealCommands.test.ts` is the gate over the whole class.
          t("profile.refuse.openPolyline");
    case "line":
    case "arc":
      return t("profile.refuse.open", { type: entityTypeName(e.type) });
    case "surface":
      // ⚠ A surface is already the thing a profile would become, one dimension
      // up. Refused with the solid's sentence rather than inventing a second.
      return t("profile.refuse.alreadySolid");
    case "solid":
      return t("profile.refuse.alreadySolid");
    case "array":
      return t("profile.refuse.array");
    case "hatch":
      return t("profile.refuse.hatch");
    case "text":
    case "dimension":
      return t(e.type === "text" ? "profile.refuse.text" : "profile.refuse.dimension");
    case "table":
      // Its outline is a rectangle and it still refuses, for the reason the two
      // above give: annotation is not geometry to build a solid from.
      return t("profile.refuse.table");
    case "blockref":
      return t("profile.refuse.blockref");
    case "viewport":
      return t("profile.refuse.viewport");
    case "image":
      // A picture is a rectangle and still refuses, for the underlay's reason
      // below: what encloses an area has to be geometry, and pixels are not.
      return t("profile.refuse.image");

    case "underlay":
      // A page is a rectangle and still refuses, for the reason the table case
      // gives: what encloses the area has to be geometry, and paint is not.
      return t("profile.refuse.underlay");
  }
}

/**
 * Why an entity's OUTLINE cannot be a profile, independent of its type.
 *
 * ⚠⚠ **A profile that crosses itself was accepted exactly as a square was.**
 * `profileKindRefusal` asks what an entity IS; nothing asked what its boundary
 * DOES, so a bowtie polyline extruded to a body whose volume is computed from a
 * loop with no consistent inside. The same defect AREA had — it reported
 * `0.0000` for that shape — and the same one `REGION` had before §5.14 grew this
 * check.
 *
 * ⚠ **Each type is checked in its cheapest EXACT form, not by tessellating
 * everything.** A polyline is checked on its authored vertices, bulges and all,
 * so a crossing arc is caught without approximating it — and without paying to
 * flatten on a path the associativity pass re-runs on every regenerate. A circle
 * and a closed ellipse cannot cross themselves at all and are skipped by
 * argument rather than by measurement.
 *
 * ⚠ It must NOT call `profileLoop`, which calls this — the flattening is done
 * here directly for that reason.
 */
function profileOutlineRefusal(e: Entity): string | null {
  /**
   * ⚠⚠ **Circles and ellipses are checked on their DEFINING NUMBERS, and this
   * gap existed for two hours because the check was written per-kind.** The
   * outline test below skips them on a sound argument — a circle cannot cross
   * itself — and the finite test silently inherited that skip, which is a
   * different question entirely. Measured: a circle with a NaN radius passed
   * `profileRefusal` AND returned a loop from `profileLoop`, so EXTRUDE would
   * have built a body out of NaN. An ellipse with a NaN major passed the refusal
   * while `profileLoop` returned null — accepted at creation and rejected at
   * every regenerate, which the header of this module says the two must never
   * do.
   *
   * ⚠ Their own fields rather than a flattened outline, because this runs on
   * every regenerate and tessellating a circle to answer "are these numbers
   * real" would be paying a loop's cost for four scalars.
   *
   * The geometry-kernel session named the shape after finding three of its own
   * within an hour of writing the fix that had the same asymmetry: **a check
   * written where the bug was found is a check the sibling paths do not have,
   * and only asking puts them in view.**
   */
  if (e.type === "circle") {
    return Number.isFinite(e.radius) && Number.isFinite(e.center.x) && Number.isFinite(e.center.y)
      ? null
      : t("profile.refuse.notFinite");
  }
  if (e.type === "ellipse") {
    return Number.isFinite(e.ratio) &&
      Number.isFinite(e.center.x) &&
      Number.isFinite(e.center.y) &&
      Number.isFinite(e.major.x) &&
      Number.isFinite(e.major.y)
      ? null
      : t("profile.refuse.notFinite");
  }

  let ring: readonly { x: number; y: number; bulge?: number }[] | null = null;

  if (e.type === "polyline") {
    ring = e.vertices.map((v) => ({ x: v.x, y: v.y, bulge: v.bulge }));
  } else if (e.type === "spline" || e.type === "region") {
    const [path] = flatten(e, PROFILE_OUTLINE_TOLERANCE);
    if (path && path.length >= 3) {
      const first = path[0]!;
      const last = path[path.length - 1]!;
      ring = eq(first.x, last.x) && eq(first.y, last.y) ? path.slice(0, -1) : path;
    }
  }

  if (!ring || ring.length < 3) return null;
  // ⚠ Same precondition as AREA's, and for the same reason: the crossing test
  // does not fail on a NaN, it reports crossings that are not there. A profile
  // carrying one is refused for what is actually wrong with it.
  if (!loopIsFinite(ring)) return t("profile.refuse.notFinite");
  const crossings = selfIntersections(ring);
  return crossings.length > 0
    ? tPlural("profile.refuse.selfIntersecting", crossings.length, { count: crossings.length })
    : null;
}

/**
 * ⚠ Coarser than `profileLoop`'s default, deliberately. This asks a yes/no
 * question about gross shape, not for the outline a body is built from, and a
 * crossing survives a coarse tessellation — it is a feature of the curve, not of
 * the sampling. Finer would cost the regenerate pass for no change in answer.
 */
const PROFILE_OUTLINE_TOLERANCE = 0.05;

/**
 * Why an entity cannot be a profile, or null if it can.
 *
 * Two questions, asked in order: what the entity IS, then what its boundary
 * DOES. The second was missing entirely until 2026-09-04.
 */
export function profileRefusal(e: Entity): string | null {
  return profileKindRefusal(e) ?? profileOutlineRefusal(e);
}

/**
 * The closed world-space outline of a profile, or null if it has none.
 *
 * The loop is CLOSED explicitly — the first point repeated at the end — because
 * every consumer downstream walks `i, i+1` pairs and a loop that merely returns
 * near its start leaves a hairline slit in the swept body.
 */
export function profileLoop(
  e: Entity | undefined,
  tolerance: Tolerance = SECTION_TOLERANCE,
): Point[] | null {
  if (!e || profileRefusal(e)) return null;

  const [path] = flatten(e, tolerance);
  if (!path || path.length < 3) return null;

  const loop = [...path];
  const first = { ...loop[0] };
  const last = loop[loop.length - 1];
  // A tessellated circle's last point is `eq` to its first but not IDENTICAL to
  // it — `sin(2π)` is not zero — so "close it only if it is open" leaves a loop
  // that misses by 1e-16 and a hairline slit down the swept body. Normalising
  // the closing point to the first one closes both cases with one rule.
  if (eq(first.x, last.x) && eq(first.y, last.y)) loop[loop.length - 1] = first;
  else loop.push(first);
  // Three DISTINCT points at minimum: a degenerate outline has no area to sweep,
  // and §16.10's rule that a degenerate solid is not a solid applies here too.
  if (loop.length < 4) return null;

  // NORMALISED TO COUNTER-CLOCKWISE. Nothing stops a drafter tracing a plan
  // clockwise, and every sweep downstream assumes CCW: the side faces take their
  // winding from the base loop, so a clockwise profile would build a solid that
  // is perfectly, entirely inside out — correct in wireframe, correct in volume
  // to the sign, and lit from within the moment it is shaded.
  return loopArea2(loop) < 0 ? loop.slice().reverse() : loop;
}

/**
 * A profile as a SWEEP's section, in its own 2D frame relative to its base point
 * (spec.md §16.11).
 *
 * When aligned, `x` becomes the across-path coordinate and `y` the out-of-plane
 * one — so a profile drawn in plan stands up perpendicular to the path, which is
 * what makes a swept circle a pipe rather than a smeared disc.
 *
 * The closing repeat is DROPPED. Every consumer walks the section modulo its
 * length, so a repeated first point would emit one degenerate face per station.
 */
export function sectionFrame(loop: readonly Point[], aligned: boolean): Point[] {
  void aligned;
  const base = profileBase(loop);
  const distinct =
    loop.length > 1 && eq(loop[0].x, loop[loop.length - 1].x) && eq(loop[0].y, loop[loop.length - 1].y)
      ? loop.slice(0, -1)
      : loop.slice();
  return distinct.map((q) => ({ x: q.x - base.x, y: q.y - base.y }));
}

/** Twice the signed area of a closed loop — positive when wound CCW. */
export function loopArea2(loop: readonly Point[]): number {
  /**
   * ⚠⚠ **About the loop's first point — see `layout.ts:loopArea` for the
   * measurements.** Raw shoelace returns ZERO for a centimetre square drawn at
   * 1e7, and this function backs the drafter-facing AREA command (§5.9): it
   * would have reported that a real shape has no area.
   *
   * ⚠ SIGNED, and the sign must survive — `orientedLoop` above uses it to decide
   * winding. Subtracting a constant point from every term is exactly
   * translation-invariant in real arithmetic, so the sign is untouched; what
   * changes is only how much precision is left to express it.
   */
  if (loop.length < 2) return 0;
  const o = loop[0]!;
  let sum = 0;
  for (let i = 0; i + 1 < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[i + 1]!;
    sum += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
  }
  return sum;
}

/**
 * The profile's centroid-ish base point: the centre of its extent.
 *
 * Used as the extrusion's `at`, so the solid has a sensible thing to rotate and
 * scale about and a Centre snap that lands somewhere a drafter would expect.
 * Deliberately the bounds centre rather than the true area centroid — for a
 * concave outline the area centroid can fall outside the profile entirely,
 * which makes ROTATE behave in a way nobody predicts.
 */
export function profileBase(loop: readonly Point[]): Point {
  const xs = loop.map((q) => q.x);
  const ys = loop.map((q) => q.y);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
}
