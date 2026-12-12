import { directionAt } from "../snap/parallel";
import { nearestOn } from "../snap/snap";
import type { Entity } from "./entity";
import type { Point } from "../geometry/vec";

/**
 * §7.4's ALIGNMENT — the last of the conventional dynamic-block parameters.
 *
 * A door dropped near a wall turns to lie along it. Other CAD programs call
 * this an alignment parameter and make it part of a dynamic block; here it is a
 * property of ANY block definition, because there is no technical reason to
 * withhold it from a plain symbol and every reason a drafter would want it —
 * the symbols this helps most are exactly the ones too simple to be components.
 *
 * ⚠⚠ **Nothing here is new machinery.** The direction of a straight thing at a
 * point is §5.7's PARALLEL snap's own question, already answered by
 * `directionAt`, and how far away that thing is is `nearestOn`'s. Alignment is
 * those two composed and an `atan2`; a second answer to "which way does this
 * run" is the thing worth avoiding, because the day they disagreed a symbol
 * would sit at an angle no snap could reproduce.
 *
 * ⚠ **The definition is assumed drawn along +X.** That is the convention every
 * symbol library already follows and it is what the conventional alignment parameter
 * does at its default base angle; a per-definition base angle is a field nobody
 * has asked for yet, and adding it before the gesture that sets it exists would
 * be guessing at its shape.
 */

/**
 * Which way the geometry near `at` runs, as an angle, or null when nothing
 * straight is close enough.
 *
 * ⚠ **Kept UPRIGHT.** A line has no preferred end — `directionAt` says so in as
 * many words — so the angle is folded into (-90°, 90°]: a symbol placed along a
 * wall drawn right-to-left must not arrive upside down, and there is nothing in
 * an unsigned direction that could tell it which way the drafter meant.
 */
export function alignmentAt(
  entities: Iterable<Entity>,
  at: Point,
  tolerance: number,
): number | null {
  let bestD = tolerance;
  let bestDir: Point | null = null;
  for (const e of entities) {
    /**
     * ⚠ A curve is CHECKED FOR A DIRECTION BEFORE IT CAN CLAIM `bestD`, because
     * a circle is nearer than the wall behind it just as often as not: one that
     * took the slot and only then turned out to have no direction would leave
     * the symbol unaligned beside a wall it is plainly touching.
     *
     * ⚠⚠ The comment here first said "before the distance is taken", which is
     * stronger than the truth and a mutant proved it: moving the check below the
     * distance changes nothing so long as it stays above the assignment. What
     * matters is the ASSIGNMENT, and saying so is the difference between a rule
     * a reader can apply and one they will preserve by superstition.
     */
    const dir = directionAt(e, at);
    if (!dir) continue;
    const near = nearestOn(e, at);
    if (!near) continue;
    const d = Math.hypot(near.x - at.x, near.y - at.y);
    if (d >= bestD) continue;
    bestD = d;
    bestDir = dir;
  }
  return bestDir ? upright(Math.atan2(bestDir.y, bestDir.x)) : null;
}

/** Fold an angle into (-90°, 90°], which is the same symbol the other way up. */
export function upright(angle: number): number {
  const HALF = Math.PI / 2;
  let a = angle;
  // Normalised into (-PI, PI] first, so the fold below is one step rather than
  // a loop over however many turns an accumulated rotation has picked up.
  a = Math.atan2(Math.sin(a), Math.cos(a));
  if (a > HALF) a -= Math.PI;
  else if (a <= -HALF) a += Math.PI;
  return a;
}
