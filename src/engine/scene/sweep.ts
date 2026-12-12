import { SECTION_TOLERANCE, type Tolerance } from "../geometry/tolerance";
import { t } from "../../i18n/t";
import { flatten, type Entity } from "./entity";
import type { Point } from "../geometry/vec";

/**
 * Sweeping a profile along a path (spec.md §16.11).
 *
 * Its own module for the reason `profile.ts` and `revolve.ts` are: the command
 * validates a path with it and §3.10's recompute pass re-derives the cached
 * stations with it, so the two cannot disagree about what a path IS.
 *
 * Only the half that needs to know what an ENTITY is lives here. The frame and
 * ring geometry sit in `solid.ts`, because `solid.ts` cannot import from a module
 * that reaches `entity.ts` — which imports `solid.ts` — without closing a runtime
 * cycle. The same split `profile.ts` has.
 */

/** Why an entity cannot be a sweep path, or null if it can. */
export function pathRefusal(e: Entity): string | null {
  switch (e.type) {
    case "point":
      return t("sweep.refuse.point");
    case "xline":
      // A sweep needs a path of finite LENGTH — the section is placed at
      // stations along it — and an infinite one has no stations to place at.
      return t("sweep.refuse.xline");
    case "line":
    case "arc":
    case "polyline":
      return null;
    // ⚠ §5.14's region is an AREA, and a path is a direction to travel in. This
    // is a permanent refusal rather than an unbuilt one: there is no sweep along
    // a region that anyone could later implement, because the question does not
    // have an answer. Its own sentence, since "a region" is what the drafter
    // selected and naming it is what makes the refusal actionable.
    case "region":
      return t("sweep.refuse.region");
    case "circle":
      // Legal and useful — a closed circular path sweeps a ring.
      return null;
    // A spline is the path a sweep most obviously wants: a handrail, a road, a
    // duct. Both forms are curves, so both are paths.
    case "spline":
      return null;
    // Both forms are curves, so both are paths: a closed ellipse sweeps an oval
    // ring and an elliptical arc an oval bend.
    case "ellipse":
      return null;
    case "surface":
      // Sweeping needs a profile to sweep. A sheet body is not one.
      return t("sweep.refuse.solid");
    case "solid":
      return t("sweep.refuse.solid");
    case "array":
      return t("sweep.refuse.array");
    case "hatch":
      return t("sweep.refuse.hatch");
    case "text":
    case "dimension":
      return t(e.type === "text" ? "sweep.refuse.text" : "sweep.refuse.dimension");
    case "table":
      return t("sweep.refuse.table");
    case "blockref":
      return t("sweep.refuse.blockref");
    case "viewport":
      return t("sweep.refuse.viewport");
    case "image":
      // ⚠ Pixels have no path to sweep along, and the refusal names no way out:
      // EXTRACT is the underlay's answer and it does not apply to a raster.
      return t("sweep.refuse.image");

    case "underlay":
      // Paint has no path to sweep along. The refusal points at EXTRACT, which
      // is §7.5b's own answer to "I need to use that geometry" — a refusal that
      // names the way out is worth more than one that only closes a door.
      return t("sweep.refuse.underlay");
  }
}

/** A path reduced to stations, and whether it closes on itself. */
export interface PathStations {
  points: Point[];
  closed: boolean;
}

/**
 * The path as world-space stations.
 *
 * Consecutive duplicates are dropped: a station repeated gives a zero-length
 * tangent, and a zero-length tangent has no direction to build a frame from —
 * which would put NaNs through every vertex downstream rather than merely
 * looking wrong.
 */
export function pathOf(
  e: Entity | undefined,
  tolerance: Tolerance = SECTION_TOLERANCE,
): PathStations | null {
  if (!e || pathRefusal(e)) return null;
  const [raw] = flatten(e, tolerance);
  if (!raw || raw.length < 2) return null;

  const points: Point[] = [];
  for (const p of raw) {
    const last = points[points.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-9) points.push({ ...p });
  }
  const first = points[0];
  const last = points[points.length - 1];
  const closed = points.length > 2 && Math.hypot(first.x - last.x, first.y - last.y) < 1e-9;
  if (closed) points.pop();
  return points.length >= 2 ? { points, closed } : null;
}
