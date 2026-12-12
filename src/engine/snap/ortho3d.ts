import type { Point } from "../geometry/vec";
import type { Projector } from "../render3d/pick3d";
import { place, type Point3 } from "../geometry/plane";
import {
  fromUcs,
  toUcs,
  ucsFrame,
  ucsPlane,
  ucsPlaneElevation,
  type Ucs,
} from "../scene/ucs";
import { applyPolar } from "./constrain";

/**
 * Ortho and Polar in the 3D pane — §16.6's rules 3 and 4 (spec.md §16.6, §2.4).
 *
 * **Ortho locks to the UCS X, Y or Z axis: three directions, not two.** §2.4's
 * dominant-axis rule generalises, and §16.6 says exactly how: it "is evaluated on
 * the *screen projections* of the three axes, so the axis the user is visibly
 * dragging along is the one that wins". That sentence is the whole design, and it
 * is why this needed the 3D pane's point input first — the rule is about where the
 * cursor is, and until a click there meant a coordinate there was no cursor to
 * constrain.
 *
 * **Why screen projections rather than world angles.** In a top view, UCS Z points
 * at the camera and projects to nothing: a drafter dragging up the screen means
 * +Y, and a rule comparing world directions would happily lock them to the axis
 * they cannot see, with one pixel of movement worth an unbounded distance along
 * it. So an axis whose projection has collapsed is not offered at all — the same
 * argument §16.3's edge-on limit makes about a plane, applied to a line.
 *
 * **The answer is computed in the UCS, not in the world.** The lock is along a UCS
 * axis, so X and Y move the point within the construction plane and leave §16.2's
 * Z absent exactly as an unconstrained pick does, while Z moves OFF the plane and
 * says so. Round-tripping through world coordinates would have made every
 * horizontal lock state an elevation it did not mean.
 */

/** Which UCS axis a lock is along. */
export type UcsAxis = 0 | 1 | 2;

export const UCS_AXIS_LABEL: Record<UcsAxis, string> = { 0: "X", 1: "Y", 2: "Z" };

export interface AxisLock {
  axis: UcsAxis;
  /** The locked point, in the construction plane's own frame. */
  point: Point;
  /** §16.2's Z, present only for a lock along the UCS Z axis. */
  z?: number;
  /** The base point in pane pixels, and the locked axis's direction there. */
  screenBase: { x: number; y: number };
  /** A UNIT screen direction, for drawing §2.4's tracking vector. */
  screenDir: { x: number; y: number };
}

/**
 * How short an axis's screen projection may get before it stops being offered,
 * in pixels per world unit of the reference length below.
 *
 * Not a tuned constant so much as the same statement `EDGE_ON_LIMIT` makes: below
 * this, a pixel of cursor movement is worth more than about 175 world units of
 * travel along the axis, and the answer has stopped being about the drawing.
 */
const MIN_SCREEN_PER_UNIT = 1 / 175;

/**
 * The world position of a UCS point at a given elevation off the UCS XY plane.
 *
 * §16.8's elevation is measured from that plane, and the plane itself sits at
 * `ucsPlaneElevation` along its own normal — so the two add, which is the same sum
 * `constructionElevation` makes for a committed entity.
 */
const worldOf = (u: Ucs, p: Point, z: number): Point3 =>
  place(fromUcs(u, p), ucsPlane(u), ucsPlaneElevation(u) + z);

/**
 * Lock the cursor to whichever UCS axis it is visibly being dragged along.
 *
 * `base` is the command's previous point, in the construction plane's frame;
 * `at` is the cursor in pane pixels. Null when no axis is usable — every one of
 * them edge-on to the view is possible in principle, and a degenerate drag of zero
 * pixels has no direction to judge.
 */
export function lockToUcsAxis(
  u: Ucs,
  elevation: number,
  base: Point,
  at: Point,
  project: Projector,
  /**
   * Consider this axis ONLY. A HEIGHT prompt (`DistanceRequest.height`) passes 2:
   * its answer is how far up the cursor is, so the cursor tracks the Z axis
   * whichever way it is dragged — and a view whose Z has collapsed (straight
   * down) gets null, which is the same refusal this function already makes
   * about an axis pointing at the camera.
   */
  only?: UcsAxis,
): AxisLock | null {
  const bu = toUcs(u, base);
  const screenBase = project(worldOf(u, bu, elevation));
  const drag = { x: at.x - screenBase.x, y: at.y - screenBase.y };
  if (Math.hypot(drag.x, drag.y) < 1e-9) return null;

  // Each axis is projected as ONE WORLD UNIT stepped from the base, which gives
  // both things this rule needs from one measurement: a screen DIRECTION to judge
  // the drag against, and a screen length per world unit to convert the drag back.
  // Under the pane's parallel projection that ratio is exact everywhere; under
  // §16.5's perspective mode it is the ratio at the base point, which is where the
  // drafter is working.
  const frame = ucsFrame(u);
  const axes: Point3[] = [frame.x, frame.y, frame.z];
  const base3 = worldOf(u, bu, elevation);

  let best: AxisLock | null = null;
  let bestAlong = 0;
  for (let i = 0; i < 3; i++) {
    if (only !== undefined && i !== only) continue;
    const a = axes[i];
    const tip = project({ x: base3.x + a.x, y: base3.y + a.y, z: base3.z + a.z });
    const dir = { x: tip.x - screenBase.x, y: tip.y - screenBase.y };
    const len = Math.hypot(dir.x, dir.y);
    // Collapsed to a point on screen: this is the axis pointing at the camera,
    // and locking to it would turn a pixel into an unbounded distance.
    if (len < MIN_SCREEN_PER_UNIT) continue;
    // The drag's component along this axis, in pixels, and how far that is in
    // world units — the same projection, read twice.
    const alongPx = (drag.x * dir.x + drag.y * dir.y) / len;
    const t = alongPx / len;
    if (only === undefined && Math.abs(alongPx) <= bestAlong) continue;
    bestAlong = Math.abs(alongPx);
    best = {
      axis: i as UcsAxis,
      // X and Y stay ON the construction plane, so they state no Z at all (§16.2);
      // Z moves off it and must.
      point:
        i === 2
          ? fromUcs(u, bu)
          : fromUcs(u, i === 0 ? { x: bu.x + t, y: bu.y } : { x: bu.x, y: bu.y + t }),
      ...(i === 2 ? { z: elevation + t } : {}),
      screenBase: { x: screenBase.x, y: screenBase.y },
      screenDir: { x: dir.x / len, y: dir.y / len },
    };
  }
  return best;
}

/**
 * Polar tracking, WITHIN the construction plane — §16.6's rule 4.
 *
 * The 2D rule unchanged (`applyPolar`), applied in UCS coordinates, which is what
 * "within the construction plane" means: the increments are bearings in the plane
 * the drafter is working on, and the answer never leaves it. Tracking OUT of the
 * plane is §16.6's own [OPEN] and probably wants an elevation-angle lock rather
 * than a change to these increments.
 *
 * Null when the cursor is outside the angular window, which is what distinguishes
 * polar from ortho: outside it the cursor is free.
 */
export function polarInPlane(
  u: Ucs,
  base: Point,
  onPlane: Point,
  incrementDeg: number,
  thresholdDeg: number,
): { point: Point; angle: number } | null {
  const r = applyPolar(toUcs(u, base), toUcs(u, onPlane), incrementDeg, thresholdDeg);
  return r ? { point: fromUcs(u, r.point), angle: r.angle } : null;
}
