import type { Point } from "../geometry/vec";
import { profilePoint, type ProfilePoint } from "./solid";

/**
 * Turning a 2D profile into a revolve's SECTION (spec.md §16.11).
 *
 * Its own module for the same reason `profile.ts` is: the command validates a
 * profile against an axis with it, and §3.10's recompute pass re-derives the
 * cached section with it. Two callers, one answer — otherwise a profile could be
 * accepted at creation and refused at every regenerate.
 */

/** Distance below which a point counts as ON the axis rather than near it. */
const ON_AXIS = 1e-9;

/**
 * The profile expressed relative to an axis: `t` along it, `r` out from it.
 *
 * Returns null when the profile CROSSES the axis. §16.11 refuses that case, and
 * the reason is worth keeping next to the check: revolving a shape through its
 * own axis produces a body that passes through itself, and no mesh boolean can be
 * trusted with one afterwards. Refusing at creation puts the error where the
 * cause is.
 *
 * A profile lying entirely on the FAR side is not an error — the axis has no
 * preferred side — so the direction is flipped to bring it round rather than
 * making the drafter re-pick the two points the other way.
 */
export function sectionOf(
  loop: readonly Point[],
  origin: Point,
  rotation: number,
): ProfilePoint[] | null {
  /**
   * ⚠⚠ **The far side is the near side with `r` negated — NOT the axis turned
   * round.** `t` is ALWAYS measured along `rotation`, because that is the
   * direction the solid's axis is built along (`revolutionAxis`). This flipped
   * the axis direction instead, so `t` was measured one way and built the
   * other: a profile on the RIGHT of its axis — REVOLVE Y on an outline right
   * of the Y axis, or two axis points typed top to bottom — revolved to the
   * body mirrored ALONG the axis, which does not pass through its own profile
   * (11.7 off for REVOLVE Y on an L; measured, fix/066-tilted-followups). And
   * every REVOLVE'd solid MIRRORED with its profile regenerated so, because a
   * mirror moves the profile to the other side of the reflected axis.
   *
   * Negating `r` is a reflection of the (t, r) plane, so the order is reversed
   * too: the section keeps its winding, which the faces take their outward
   * direction from. Points on the axis are fixed by it.
   */
  const project = (flip: boolean): ProfilePoint[] => {
    const s = flip ? -1 : 1;
    const dx = Math.cos(rotation);
    const dy = Math.sin(rotation);
    const out = loop.map((p) => {
      const ox = p.x - origin.x;
      const oy = p.y - origin.y;
      const r = s * (ox * -dy + oy * dx);
      // ⚠ `profilePoint(alongAxis, outFromAxis)` — the one constructor, so the
      // brand is applied where the geometric meaning is actually known: `t` is
      // the projection onto the axis direction, `r` the perpendicular.
      return profilePoint({
        alongAxis: ox * dx + oy * dy,
        // Snapped to exactly zero so `revolveFaces` sees an on-axis point as a
        // POLE and emits a triangle there, rather than a sliver quad from a
        // radius of 1e-17.
        outFromAxis: Math.abs(r) < ON_AXIS ? 0 : r,
      });
    });
    return flip ? out.reverse() : out;
  };

  let section = project(false);
  const min = Math.min(...section.map((p) => p.r));
  const max = Math.max(...section.map((p) => p.r));
  if (min < -ON_AXIS && max > ON_AXIS) return null; // crosses the axis
  if (max <= ON_AXIS) section = project(true); // entirely on the far side
  // Degenerate: the whole profile sits on the axis, so there is nothing to sweep.
  return section.some((p) => p.r > ON_AXIS) ? section : null;
}

/**
 * ⚠⚠ **The FAR-SIDE section an earlier build stored — kept ONLY to recognise
 * it** (`profileSolidRepair.ts`; decided 2026-10-06: rebuild on open). Never a
 * builder: it is the defect `sectionOf` no longer has.
 *
 * Until fix/066-tilted-followups a profile on the RIGHT of its axis was
 * projected along the axis turned round — `t` and `r` both negated, in the
 * profile's own order — and the body was then built along the axis it had, so
 * it came out flipped end for end. Null where the old rule and today's agree:
 * a profile on the near side, or one crossing or lying on the axis.
 *
 * Written out from the code it replaced (`sectionOf` before b55a5819), not
 * derived from today's, so a change to one cannot move the other; the
 * arithmetic is the old code's, operation for operation, so a section that
 * build stored compares equal to the bit.
 */
export function farSideSectionBefore066(
  loop: readonly Point[],
  origin: Point,
  rotation: number,
): ProfilePoint[] | null {
  const dx = -Math.cos(rotation);
  const dy = -Math.sin(rotation);
  // The old rule's own test, on its unflipped projection.
  const near = loop.map((p) => (p.x - origin.x) * -Math.sin(rotation) + (p.y - origin.y) * Math.cos(rotation));
  if (Math.max(...near) > ON_AXIS || !near.some((r) => r < -ON_AXIS)) return null;
  return loop.map((p) => {
    const ox = p.x - origin.x;
    const oy = p.y - origin.y;
    const r = ox * -dy + oy * dx;
    return profilePoint({ alongAxis: ox * dx + oy * dy, outFromAxis: Math.abs(r) < ON_AXIS ? 0 : r });
  });
}
