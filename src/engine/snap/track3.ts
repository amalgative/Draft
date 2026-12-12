import { normalOf, solidEdgesOf, type Entity, type SolidEntity } from "../scene/entity";
import { place, planeFrame, rayPickOnPlane, type Point3, type Ray3 } from "../geometry/plane";
import { closestOnSegment, type Point } from "../geometry/vec";
import type { Projector } from "../render3d/pick3d";
import { directionAt } from "./parallel";
import { worldPathsOf } from "../render3d/wireframe";

/**
 * The TRACKING snaps in three dimensions — §2.5's Extension and Parallel,
 * §16.6's pane.
 *
 * **Both answer the same question and it is worth saying once**: *given a line in
 * space, which point on it is the drafter pointing at?* Extension's line runs out
 * beyond an endpoint the drafter acquired; Parallel's runs through the command's
 * previous point in a direction they acquired. Everything else about them is the
 * same, so the geometry lives here once and the two differ only in where their
 * line comes from and whether it is one-sided.
 *
 * ⚠⚠ **They were 2D-only until now, and the absence was stated rather than
 * refused.** §16.6's engine answers "what characteristic point of this entity is
 * near the cursor" plus the three types measured from a previous point; both
 * tracking types fire where there is no entity at all, so neither had a producer
 * here. A drafter picking in the 3D pane silently had twelve snaps where the 2D
 * pane had fourteen.
 *
 * ⚠ **The nearest point is found in SCREEN space**, like every other answer in
 * this pane: the aperture is a radius in pane pixels, and a track running away
 * from the camera would otherwise magnetize by world distance to a point the
 * drafter cannot see near their cursor.
 */

/** A direction acquired by hovering, for §2.5's PARALLEL. */
export interface ParallelRef3 {
  readonly dir: Point3;
  readonly entityId: string;
}

/** An endpoint a snap has landed on, with the way OUT of its entity. */
export interface Acquisition3 {
  readonly at: Point3;
  /** Away from the entity — the extension runs THIS way and not the other. */
  readonly dir: Point3;
  readonly entityId: string;
}

const len3 = (v: Point3) => Math.hypot(v.x, v.y, v.z);

/** Unit, or null when there is no direction to have. */
export function unit3(v: Point3): Point3 | null {
  const n = len3(v);
  return n > 1e-12 ? { x: v.x / n, y: v.y / n, z: v.z / n } : null;
}

/**
 * The point on the line `from + dir·t` whose PROJECTION is nearest `at`.
 *
 * ⚠⚠ **Exact under a PARALLEL projection, and §16.5 guarantees one.** An
 * orthographic camera is affine, so projecting `from + dir·t` gives
 * `s0 + t·(s1 − s0)` — the 3D parameter and the screen parameter are the same
 * number, and solving on screen solves in space. Under a perspective camera that
 * equality fails and this would answer a point near the right one rather than the
 * right one; the pane has no perspective mode, and if it ever gains one this is
 * the function that has to change rather than a caller.
 *
 * Returns the point and its parameter, because Extension needs to know which
 * SIDE of the acquisition it landed on and the caller cannot recover that from
 * the point alone without repeating the arithmetic.
 */
export function trackPoint3(
  from: Point3,
  dir: Point3,
  project: Projector,
  at: Point,
): { point: Point3; t: number } | null {
  const u = unit3(dir);
  if (!u) return null;
  const s0 = project(from);
  const s1 = project({ x: from.x + u.x, y: from.y + u.y, z: from.z + u.z });
  const dx = s1.x - s0.x;
  const dy = s1.y - s0.y;
  const d2 = dx * dx + dy * dy;
  // The track points at or away from the camera: it projects to a POINT, every
  // position on it lands on the same pixel, and there is no "nearest" to answer.
  // Refusing beats picking one arbitrarily, which would put a marker on a line
  // the drafter cannot see the length of.
  if (d2 < 1e-12) return null;
  const t = ((at.x - s0.x) * dx + (at.y - s0.y) * dy) / d2;
  return { point: { x: from.x + u.x * t, y: from.y + u.y * t, z: from.z + u.z * t }, t };
}

/** Straight-edged bodies, whose drawn segments are real edges — see `snap3d.ts`. */
const STRAIGHT_EDGED = new Set(["box", "wedge", "pyramid"]);

/**
 * The 3D direction of the straight element of `e` under the cursor, or null.
 *
 * ⚠ **The refusal is the 2D engine's, reused rather than restated.** A planar
 * entity's direction is `directionAt`'s answer in the entity's own coordinates,
 * placed through its plane frame — so an arc, a circle and a spline decline here
 * for exactly the reason they decline there, and the two panes cannot come to
 * disagree about what is straight.
 *
 * ⚠⚠ **A SOLID is the case the 2D rule cannot express**, because its edges are
 * genuinely three-dimensional and none of them is in any entity's plan. Only
 * bodies bounded by planes offer one: on a cylinder a drawn segment is a FACET,
 * and acquiring a facet's direction would let a drafter run "parallel to" a line
 * that is an artefact of the tessellation — the same rule §16.6 states about
 * snapping to facet vertices, applied to directions.
 *
 * ⚠ `place(d, f, 0)` converts a direction rather than a point: `place` is linear
 * in both arguments and carries no origin, so the elevation term is what would
 * have moved it and zero is what leaves it a direction.
 */
export function direction3At(
  e: Entity,
  ray: Ray3,
  project: Projector,
  at: Point,
  tolerance: number,
): Point3 | null {
  if (e.type === "solid") {
    if (!STRAIGHT_EDGED.has((e as SolidEntity).primitive.kind)) return null;
    let best: Point3 | null = null;
    let bestD = Infinity;
    for (const edge of solidEdgesOf(e as SolidEntity, tolerance)) {
      for (let i = 0; i + 1 < edge.length; i++) {
        const a = project(edge[i]);
        const b = project(edge[i + 1]);
        const d = closestOnSegment(at, a, b).distance;
        if (d < bestD) {
          bestD = d;
          best = {
            x: edge[i + 1].x - edge[i].x,
            y: edge[i + 1].y - edge[i].y,
            z: edge[i + 1].z - edge[i].z,
          };
        }
      }
    }
    return best ? unit3(best) : null;
  }

  const f = planeFrame(normalOf(e));
  const z = e.elevation ?? 0;
  const inPlane = rayPickOnPlane(ray, f, z);
  if (!inPlane) return null;
  const d2 = directionAt(e, inPlane);
  return d2 ? unit3(place(d2, f, 0)) : null;
}

/**
 * The direction OUT of `e` beyond the endpoint `at` — §2.5's Extension, in space.
 *
 * ⚠⚠ **Computed rather than stored, because in three dimensions the way out of an
 * edge is not recoverable from the endpoint alone.** The 2D engine can re-derive
 * it from the entity because a plan entity's ends are two numbers; here the same
 * endpoint may be the end of any of several drawn paths.
 *
 * ⚠ **STRAIGHT elements only, and CURVES ARE REFUSED** — the same rule
 * `direction3At` follows and for a sharper reason. An arc's extension is its own
 * continuation, which is a circular path, not the tangent at its end; offering
 * the tangent would put the marker somewhere the curve is provably not going.
 * The 2D engine solves arcs properly (`extension.ts`); this one declines them
 * rather than answering wrongly, and that is a stated absence.
 *
 * ⚠ Only from a path's OWN END. An interior vertex of a polyline has geometry on
 * both sides, so there is nothing to extend past — that is the Nearest snap's
 * territory.
 */
export function outwardAt(e: Entity, at: Point3, tolerance: number): Point3 | null {
  if (e.type === "solid") {
    if (!STRAIGHT_EDGED.has((e as SolidEntity).primitive.kind)) return null;
  } else if (e.type !== "line" && e.type !== "xline" && e.type !== "polyline") {
    return null;
  }
  const near = (p: Point3) =>
    Math.abs(p.x - at.x) < 1e-6 && Math.abs(p.y - at.y) < 1e-6 && Math.abs(p.z - at.z) < 1e-6;
  for (const path of worldPathsOf(e, tolerance)) {
    if (path.length < 2) continue;
    if (near(path[0])) {
      const b = path[1];
      return unit3({ x: path[0].x - b.x, y: path[0].y - b.y, z: path[0].z - b.z });
    }
    const last = path.length - 1;
    if (near(path[last])) {
      const b = path[last - 1];
      return unit3({ x: path[last].x - b.x, y: path[last].y - b.y, z: path[last].z - b.z });
    }
  }
  return null;
}
