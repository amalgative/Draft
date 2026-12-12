/**
 * A floating window's geometry — where it may sit and how small it may get.
 *
 * ⚠⚠ **Separate from the component because it is the part that can be WRONG.**
 * A frame that can be dragged off screen is unrecoverable without editing a
 * settings file by hand, and a frame that can be resized to nothing has no grip
 * left to resize it BY. Both are arithmetic, and arithmetic belongs where a test
 * can reach it — the same seam `graphLayout.ts` keeps for the node editor.
 *
 * ⚠ §16.5's corner 3D window is anchored to `right: 12, bottom: 44` and only
 * resizes; this is the movable kind, positioned by its top-left, so the rules
 * below have nothing to inherit from it. What IS inherited is the drag shape:
 * local state drives the render, a ref decides what is stored — see the note on
 * `Corner3DPane`'s `dragLatest`, which was found by driving.
 */

export interface WindowBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Below this a pane shows nothing useful and its own grip stops being aimable. */
export const MIN_WIDTH = 260;
export const MIN_HEIGHT = 180;

/**
 * ⚠⚠ **The window is held WHOLLY inside the viewport** (decided 2026-09-02).
 *
 * It could hang off the left, right and bottom until then, and the note here
 * argued that parking one half off an edge was deliberate — that only the title
 * bar needed to stay grabbable, `KEEP_VISIBLE` pixels of it. The request was for the
 * edges locked to the viewport instead, and the simpler promise is the better
 * one: a window that cannot leave the screen needs no rule about how much of it
 * must remain, and there is nothing to explain to anybody.
 *
 * The old constant is gone rather than left at zero, so nothing reads as if a
 * partial-visibility rule still applied.
 */

/** The title bar's height, which is also the smallest slice that must show. */
export const TITLE_H = 28;

export const DEFAULT_BOX: WindowBox = { x: 96, y: 88, width: 560, height: 380 };

/**
 * Never smaller than the floor, never bigger than the viewport, never a
 * fraction of a pixel.
 *
 * ⚠ The viewport CAP is what makes "wholly inside" achievable at all: a window
 * wider than the screen cannot have both edges in it, and capping the size is
 * the only answer that does not simply give up on one of them.
 *
 * ⚠ The floor wins over the cap. On a viewport narrower than `MIN_WIDTH` there
 * is no legal size, and a window too small to hold its own resize grip is worse
 * than one that overflows a very small window.
 */
export function clampSize(
  width: number,
  height: number,
  vw = Infinity,
  vh = Infinity,
): { width: number; height: number } {
  return {
    width: Math.round(Math.max(MIN_WIDTH, Math.min(width, vw))),
    height: Math.round(Math.max(MIN_HEIGHT, Math.min(height, vh))),
  };
}

/**
 * Hold the window wholly inside a viewport of `vw` by `vh`.
 *
 * ⚠ `Math.max(0, ...)` on the far edge, so a window larger than the viewport —
 * which `clampSize`'s floor allows on a very small screen — is pinned at the
 * origin rather than given a negative position.
 */
export function clampPosition(box: WindowBox, vw: number, vh: number): WindowBox {
  return {
    ...box,
    x: Math.round(Math.min(Math.max(box.x, 0), Math.max(0, vw - box.width))),
    y: Math.round(Math.min(Math.max(box.y, 0), Math.max(0, vh - box.height))),
  };
}

/**
 * A whole box made legal at once.
 *
 * ⚠⚠ **A move and a resize need OPPOSITE treatment at an edge, which is why the
 * gesture is a parameter rather than something to infer.**
 *
 * Dragging a window against the right edge must stop it, keeping its size —
 * shrinking it as the pointer travelled would be alarming. Resizing it wider at
 * the right edge must stop the SIZE, keeping its position — clamping the
 * position instead would slide the whole window leftwards out from under the
 * hand. One rule cannot do both, and guessing from the numbers alone is not
 * possible: the same illegal box arrives from either gesture.
 */
export function clampBox(
  box: WindowBox,
  vw: number,
  vh: number,
  gesture: "move" | "resize" = "move",
): WindowBox {
  if (gesture === "resize") {
    // The position is where the drafter put it; the size stops at the edge.
    const at = clampPosition({ ...box, width: MIN_WIDTH, height: MIN_HEIGHT }, vw, vh);
    return { ...at, ...clampSize(box.width, box.height, vw - at.x, vh - at.y) };
  }
  const size = clampSize(box.width, box.height, vw, vh);
  return clampPosition({ ...box, ...size }, vw, vh);
}
