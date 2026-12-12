import {
  fitBounds,
  initialCamera,
  viewWindow,
  windowCamera,
  type Bounds,
  type CameraState,
  type Point,
} from "./camera";
import type { Drawing } from "../scene/drawing";

/**
 * **Where the 2D pane looks when a drawing is OPENED** — the ruling,
 * 2026-10-02: reopen the saved view, as other CAD programs do.
 *
 * Until then every drawing — OPEN, the recent list, crash recovery — came up
 * centred on the world origin at a fixed zoom, and a building drawn a kilometre
 * from it opened looking empty. Now, in this order:
 *
 * 1. **the view it was SAVED with**, when it was taken on the space the drawing
 *    reopens on (`Drawing.savedView`);
 * 2. otherwise **ZOOM Extents** — an older `.amdr`, or one saved before anybody
 *    moved the camera — so nothing opens looking empty;
 * 3. otherwise, with nothing to frame, **the origin** at the zoom a brand-new
 *    drawing has always started at.
 *
 * ⚠⚠ **Pure, and outside `DrawingView`, because that component is not
 * executable here** — there is no component-render harness in this repository.
 * Everything the pane DECIDES is in this file and tested by
 * `openingView.test.ts`; what is left in the component is the wiring that hands
 * it the pane's size and applies the camera it answers.
 */

/** The zoom a brand-new drawing has always opened at (px per world unit). */
export const NEW_DRAWING_SCALE = 40;

/** What a pane does when it first shows a drawing's contents. */
export type Opening =
  | { readonly kind: "saved"; readonly centre: Point; readonly halfHeight: number }
  | { readonly kind: "extents"; readonly bounds: Bounds }
  | { readonly kind: "origin" };

/**
 * The opening for this drawing as it stands — decided ONCE, when it is opened.
 *
 * ⚠⚠ **Decided once and kept, never re-asked on a resize.** A brand-new drawing
 * a drafter has been drawing in without touching the wheel is still "origin":
 * re-asking would answer "extents" the moment it held a line, and the next
 * window resize would throw the view at it.
 *
 * ⚠ The saved view is honoured only on the space it was TAKEN on: a window on a
 * sheet is in paper units, and applying it to the model (or to another sheet)
 * would frame nothing in particular.
 */
export function openingFor(drawing: Drawing): Opening {
  const saved = drawing.savedView;
  if (saved && saved.space === drawing.activeSpace) {
    return { kind: "saved", centre: { ...saved.centre }, halfHeight: saved.halfHeight };
  }
  const bounds = drawing.extents();
  return bounds ? { kind: "extents", bounds } : { kind: "origin" };
}

/**
 * The camera an opening gives a pane of `w` x `h` CSS px.
 *
 * ⚠ `windowCamera` for a saved view — the same function `VIEW Restore` uses, so
 * a reopened drawing and a restored named view cannot come to disagree about
 * what a window means. `fitBounds` for extents — the same call `ZOOM Extents`
 * makes, with its margin.
 */
export function openingCamera(opening: Opening, w: number, h: number): CameraState {
  switch (opening.kind) {
    case "saved":
      return windowCamera(opening.centre, opening.halfHeight, w, h);
    case "extents":
      return fitBounds(initialCamera(w, h, NEW_DRAWING_SCALE), opening.bounds, w, h);
    case "origin":
      return initialCamera(w, h, NEW_DRAWING_SCALE);
  }
}

/**
 * One pane's half of the bargain: frame each opening, and record each move.
 *
 * ⚠⚠ **The opening is RE-APPLIED on every resize until the drafter moves the
 * camera**, which is the rule the origin always had: dockview lays out after
 * mount and the first `ResizeObserver` callback reports a placeholder size, so
 * latching onto the first usable size would strand the view off-centre.
 *
 * ⚠⚠ **Nothing is recorded until the camera is MOVED.** While the opening still
 * stands, the drawing's saved view is already what is on screen — or, for the
 * extents fallback, nothing was saved and the next open will fall back again.
 * Recording the opening would turn a fallback into a saved view taken at
 * whatever placeholder size the pane happened to report first.
 */
export class OpeningView {
  /** The `Drawing.openings` last framed; -1 frames whatever is there at mount. */
  private seen = -1;
  private opening: Opening = { kind: "origin" };
  /** Has the drafter (or a ZOOM, a pan, a restored view) moved the camera? */
  moved = false;

  constructor(private readonly drawing: Drawing) {}

  /**
   * Take a new opening if the drawing has been given new contents since the
   * last one — call on mount and on every change. True when it did, and the
   * camera should be re-framed.
   */
  refresh(): boolean {
    if (this.drawing.openings === this.seen) return false;
    this.seen = this.drawing.openings;
    this.opening = openingFor(this.drawing);
    this.moved = false;
    return true;
  }

  /** What the pane is opening on — for tests and for the wiring's echo. */
  get current(): Opening {
    return this.opening;
  }

  /**
   * The camera for a pane of this size while the opening stands, or null once
   * the camera has been moved (or there is no size to fit into yet).
   */
  settle(w: number, h: number): CameraState | null {
    if (this.moved || w < 2 || h < 2) return null;
    return openingCamera(this.opening, w, h);
  }

  /**
   * Note what the pane now shows, into the drawing — what the next SAVE writes.
   *
   * ⚠ Only once MOVED (see the class note), and only with a size: a hidden
   * dock panel reports nothing, and a window measured over no pixels is not a
   * view. ⚠ The space is read NOW, so a pan after switching to a sheet records
   * a view of the sheet.
   */
  record(cam: CameraState, w: number, h: number): void {
    if (!this.moved || w < 2 || h < 2) return;
    this.drawing.savedView = { space: this.drawing.activeSpace, ...viewWindow(cam, w, h) };
  }
}
