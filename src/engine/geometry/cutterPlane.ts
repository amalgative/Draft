import { coplanar, normalOf, type Entity } from "../scene/entity";
import { planeFrame, planProjection } from "./plane";
import { invert } from "./mat";
import { projectBy, projectToPlan } from "../scene/project";

/**
 * Which entities may cut which (spec.md §6.8's apparent-intersection bullet,
 * resolved in §16.6).
 *
 * §6.8 says every visible entity is an implicit cutting edge, and that sentence
 * was written when every entity was on one plane. With §16.1's entity plane it is
 * no longer enough: a wall line and a roof line CROSS in the drawing pane and are
 * nowhere near each other in space, and trimming one against the other was
 * happening silently — the trim engine works in an entity's own coordinates, so a
 * cutter on another plane arrived as though it shared this one.
 *
 * §16.6 settles it in two parts, and both are here:
 *
 * 1. **By default, only COPLANAR entities cut.** "Silently trimming against
 *    something that isn't there is worse than a trim that doesn't happen."
 * 2. **With projection mode on**, entities that cross only in the view trim
 *    against the **view-plane projection**, and each entity **keeps its own plane
 *    and elevation** — "a wall line trimmed against a roof line seen in plan stays
 *    on the wall's plane".
 *
 * **The second is one affine map**, which is why it is cheap enough to be a
 * setting rather than a mode with its own code path. ⚠ It is applied with
 * `projectBy` and NOT with `transformEntityBy`: that one decomposes a matrix into
 * a uniform scale, a rotation and a translation — right for §7.4's block
 * references, and silently the IDENTITY for the anisotropic map between two
 * planes, which is what a foreshortened axis makes this. The 2D pane is a fixed top
 * view (§16.1), so the view plane IS the plan; `projectToPlan` already answers what
 * an entity looks like there, and the plan → target-plane map is the INVERSE of the
 * target's own `planProjection`. The cutter arrives in the target's coordinates
 * having never been moved in space: nothing about the cutter is edited, and the
 * target keeps the plane it was drawn on.
 */

/**
 * The cutters that may act on `target`, given the projection setting.
 *
 * A cutter coplanar with the target passes through untouched — the overwhelmingly
 * common case, and the one every existing drawing is. Anything else is either
 * dropped or projected.
 *
 * ⚠ The target itself is NOT filtered out: §6.8 requires a self-intersecting
 * polyline to trim against itself, and a thing is trivially coplanar with itself.
 */
export function cuttersFor(
  target: Entity,
  cutters: readonly Entity[],
  acrossPlanes: boolean,
): Entity[] {
  const out: Entity[] = [];
  // The map from the PLAN into the target's own plane, built once. Null when the
  // target's plane is edge-on to the plan — §16.3's case, where the whole plane
  // projects to a line and there is no inverse to speak of.
  const intoTarget = acrossPlanes ? planToTargetPlane(target) : null;
  for (const c of cutters) {
    if (coplanar(c, target)) {
      out.push(c);
      continue;
    }
    if (!intoTarget) continue;
    // What the cutter LOOKS like in the pane, read in the target's frame. Its own
    // geometry is untouched; this is a stand-in that exists for the length of one
    // trim.
    out.push(projectBy(projectToPlan(c), intoTarget));
  }
  return out;
}

/** The plan → target-plane map, or null when the target's plane is edge-on. */
function planToTargetPlane(target: Entity) {
  const f = planeFrame(normalOf(target));
  return invert(planProjection(f, target.elevation ?? 0));
}
