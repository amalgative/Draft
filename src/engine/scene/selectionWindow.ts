import type { Bounds, Point } from "../viewport/camera";
import type { Point3 } from "../geometry/plane";

/**
 * The AREA a selection was swept with, kept beside the ids it produced.
 *
 * §6.6's STRETCH is the reader: which vertices move depends on what the window
 * CAUGHT, and that is not derivable from the id list. Every other command reads
 * the ids and ignores this.
 *
 * Exactly one of the three shapes is set, and they are three producers of one
 * question — does this point fall inside what the drafter swept:
 *
 * - `box` — a plan rectangle: a 2D marquee, or a typed `W` / `C`;
 * - `polygon` — a plan polygon: a typed `WP` / `CP` (a FENCE is a line, not an
 *   area, and records none);
 * - `worldCapture` — the 3D pane's marquee, which is a rectangle in PIXELS
 *   sweeping a frustum and so can only be answered as a predicate on a WORLD
 *   point (§16.6; see `stretch.ts`'s `Capture`).
 */
export interface SelectionWindow {
  readonly crossing: boolean;
  /** The plan box a 2D marquee or a typed `W` / `C` swept. */
  readonly box?: Bounds;
  /** The plan polygon a typed `WP` / `CP` swept, in the order it was given. */
  readonly polygon?: readonly Point[];
  /**
   * §16.6's answer for the 3D pane: is this WORLD point inside the rectangle the
   * drafter dragged? The projector it closes over is FROZEN at the moment of the
   * drag, so orbiting afterwards cannot change which vertices the window caught.
   */
  readonly worldCapture?: (p: Point3) => boolean;
}
