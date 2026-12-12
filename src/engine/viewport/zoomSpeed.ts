/**
 * How far one wheel gesture zooms (`spec.md` §2.2's wheel zoom).
 *
 * ⚠ **A SETTING rather than a constant, because the right answer is personal and
 * hardware-dependent.** It shipped as a hard-coded `1.1` — 10% per wheel event,
 * which is 7.3 notches to double the view and about 24 to reach 10×. On a
 * detented mouse that reads as a zoom that will not move; on a free-spinning
 * wheel it is fine. Nothing in the code could tell the two apart and nothing let
 * a drafter say which they had. Other CAD programs have had `ZOOMFACTOR` for
 * this reason.
 *
 * ⚠ **ONE module for both panes.** `DrawingView` and `View3D` each carried their
 * own `const ZOOM_STEP = 1.1`, which is the shape this project keeps finding: two
 * copies of one fact, each correct, nothing comparing them. Changing the 2D pane
 * alone would have left the 3D pane at the old speed and looked like a bug in
 * whichever one the drafter noticed second.
 */

/** The dial a drafter sets: 1 is very fine, 10 is very fast. */
export const ZOOM_SPEED_MIN = 1;
export const ZOOM_SPEED_MAX = 10;

/**
 * The shipped speed.
 *
 * ⚠ **5 is the middle of the dial and NOT the old behaviour**, which is a
 * deliberate departure from this project's usual rule that a new setting must
 * change nothing on the day it appears. That rule protects a drafter from a
 * surface moving under them for no reason; here the old value *was* the reported
 * defect, so shipping it as the default would preserve the bug and merely make
 * it configurable. The old 1.1 is still reachable — it sits between speeds 1 and
 * 2 — and every other speed is now reachable too, which it was not before.
 */
export const DEFAULT_ZOOM_SPEED = 5;

/** Per-step increment. Speed 5 lands on 1.30×; speed 1 on 1.06×, speed 10 on 1.60×. */
const PER_STEP = 0.06;

/**
 * Wheel deltas, per notch, for each `WheelEvent.deltaMode`.
 *
 * ⚠ **`deltaMode` has to be read rather than assumed.** A detented mouse in a
 * pixel-mode browser reports ±120; Firefox on Linux has historically reported
 * `DOM_DELTA_LINE` with ±3, and a page-mode event means ±1. Dividing all three
 * by 120 would make a line-mode wheel move the view by 2.5% of a notch and read
 * as a zoom that does nothing at all — the reported defect, considerably worse.
 */
const PIXELS_PER_NOTCH = 120;
const LINES_PER_NOTCH = 3;
const PAGES_PER_NOTCH = 1;

/**
 * The most one event may be worth.
 *
 * A flung trackpad or a kinetic-scroll burst can deliver a very large `deltaY`
 * in a single event, and unclamped that teleports the drawing to a scale the
 * drafter cannot find their way back from. Four notches is far more than a
 * deliberate gesture and far less than a fling.
 */
const MAX_NOTCHES = 4;

/** The multiplier ONE full notch applies at `speed`. */
export function zoomFactorFor(speed: number): number {
  const s = Math.min(ZOOM_SPEED_MAX, Math.max(ZOOM_SPEED_MIN, speed));
  return 1 + s * PER_STEP;
}

/**
 * How many notches a wheel event is worth, signed as the event is.
 *
 * ⚠ **The magnitude is USED, where it used to be discarded.** Every event was
 * one full step regardless of `deltaY`, so a 4px trackpad nudge zoomed exactly
 * as far as a full detent — and a high-resolution wheel that reports ten small
 * events per notch zoomed ten times as far as the notch it was meant to be.
 */
export function wheelNotches(deltaY: number, deltaMode = 0): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  const per =
    deltaMode === 1 ? LINES_PER_NOTCH : deltaMode === 2 ? PAGES_PER_NOTCH : PIXELS_PER_NOTCH;
  const notches = deltaY / per;
  return Math.min(MAX_NOTCHES, Math.max(-MAX_NOTCHES, notches));
}

/**
 * The scale multiplier for one wheel event: `>1` zooms in, `<1` zooms out.
 *
 * ⚠ **Scrolling UP (negative `deltaY`) zooms IN**, which is the convention every
 * CAD tool and every map uses and the one the pane already had.
 */
export function wheelZoomFactor(deltaY: number, deltaMode: number, speed: number): number {
  const notches = wheelNotches(deltaY, deltaMode);
  if (notches === 0) return 1;
  return Math.pow(zoomFactorFor(speed), -notches);
}
