import { describe, expect, it } from "vitest";
import {
  clampBox,
  clampPosition,
  clampSize,
  DEFAULT_BOX,
  MIN_HEIGHT,
  MIN_WIDTH,
} from "./windowBox";

/**
 * A floating window's geometry.
 *
 * ⚠⚠ The two failures worth guarding are both unrecoverable from inside the
 * application: a window dragged off screen cannot be dragged back, and one
 * resized to nothing has no grip left to resize it by. Everything here is about
 * those, not about pixels looking right.
 */

const VW = 1200;
const VH = 800;

describe("how small it may get", () => {
  it("stops at the floor", () => {
    expect(clampSize(10, 10)).toEqual({ width: MIN_WIDTH, height: MIN_HEIGHT });
    expect(clampSize(-500, -500)).toEqual({ width: MIN_WIDTH, height: MIN_HEIGHT });
  });

  it("leaves a legal size alone, and rounds a fractional one", () => {
    expect(clampSize(600, 400)).toEqual({ width: 600, height: 400 });
    expect(clampSize(600.4, 400.6)).toEqual({ width: 600, height: 401 });
  });
});

describe("⚠⚠ where it may sit", () => {
  /**
   * ⚠⚠ **The window is held WHOLLY inside the viewport** (decided 2026-09-02).
   * It could hang off three edges until then, on the argument that parking one
   * half off an edge was deliberate and only the title bar needed to stay
   * grabbable. The request was for the edges locked instead, and the simpler promise
   * is the better one: a window that cannot leave the screen needs no rule
   * about how much of it must remain.
   */
  const box = { x: 100, y: 100, width: 400, height: 300 };

  it("leaves a window in the middle alone", () => {
    expect(clampPosition(box, VW, VH)).toEqual(box);
  });

  it("stops it at every edge, whole", () => {
    expect(clampPosition({ ...box, x: -5000 }, VW, VH).x).toBe(0);
    expect(clampPosition({ ...box, y: -5000 }, VW, VH).y).toBe(0);
    expect(clampPosition({ ...box, x: 5000 }, VW, VH).x).toBe(VW - box.width);
    expect(clampPosition({ ...box, y: 5000 }, VW, VH).y).toBe(VH - box.height);
  });

  it("⚠ and every edge lands INSIDE, which is the whole promise", () => {
    for (const [x, y] of [[-9999, -9999], [9999, 9999], [-9999, 9999], [9999, -9999]]) {
      const out = clampPosition({ ...box, x, y }, VW, VH);
      expect(out.x).toBeGreaterThanOrEqual(0);
      expect(out.y).toBeGreaterThanOrEqual(0);
      expect(out.x + out.width).toBeLessThanOrEqual(VW);
      expect(out.y + out.height).toBeLessThanOrEqual(VH);
    }
  });

  it("⚠ pins a window BIGGER than the viewport at the origin", () => {
    // `clampSize`'s floor wins over the viewport cap on a very small screen, so
    // a box too big to fit is possible and must not be given a negative x.
    const out = clampPosition({ x: 50, y: 50, width: 900, height: 700 }, 400, 300);
    expect(out).toMatchObject({ x: 0, y: 0 });
  });
});

describe("⚠⚠ a move and a resize give way at OPPOSITE edges", () => {
  /**
   * Dragging a window against the right edge must stop it and keep its SIZE —
   * shrinking it as the pointer travelled would be alarming. Resizing it wider
   * at that edge must stop the SIZE and keep its POSITION — clamping the
   * position instead would slide the window leftwards out from under the hand.
   * One rule cannot do both, and the same illegal box arrives from either
   * gesture, so the caller has to say which it is.
   */
  it("a MOVE keeps its size and stops at the edge", () => {
    const out = clampBox({ x: 5000, y: 20, width: 400, height: 300 }, VW, VH, "move");
    expect(out.width).toBe(400);
    expect(out.x).toBe(VW - 400);
  });

  it("a RESIZE keeps its position and stops growing", () => {
    const out = clampBox({ x: 700, y: 20, width: 5000, height: 300 }, VW, VH, "resize");
    expect(out.x).toBe(700);
    expect(out.width).toBe(VW - 700);
    expect(out.x + out.width).toBe(VW);
  });

  it("⚠ unless the position could not hold a minimum window at all", () => {
    /**
     * `x: 1000` in a 1200-wide viewport leaves 200px, and the floor is 260 — so
     * there is no size that fits there and the position HAS to give. It cannot
     * arise from a resize of a legal window, only from a stored box or a
     * viewport that shrank, and pulling back beats overflowing.
     *
     * ⚠ My first version of the test above used exactly this position and read
     * the pull-back as a defect. The fixture was the illegal thing.
     */
    const out = clampBox({ x: 1000, y: 20, width: 5000, height: 300 }, VW, VH, "resize");
    expect(out.x).toBe(VW - MIN_WIDTH);
  });

  it("⚠ and a resize still cannot go below the floor", () => {
    const out = clampBox({ x: 100, y: 100, width: 1, height: 1 }, VW, VH, "resize");
    expect(out).toMatchObject({ x: 100, y: 100, width: MIN_WIDTH, height: MIN_HEIGHT });
  });

  it("defaults to MOVE, which is what a load wants", () => {
    expect(clampBox({ x: 5000, y: 20, width: 400, height: 300 }, VW, VH)).toEqual(
      clampBox({ x: 5000, y: 20, width: 400, height: 300 }, VW, VH, "move"),
    );
  });

  it("caps the SIZE to the viewport, so both edges can be satisfied", () => {
    const out = clampBox({ x: 0, y: 0, width: 9999, height: 9999 }, VW, VH);
    expect(out.width).toBe(VW);
    expect(out.height).toBe(VH);
  });

  it("survives a viewport smaller than the window", () => {
    const out = clampBox({ x: 900, y: 700, width: 900, height: 700 }, 400, 300);
    expect(out.x).toBe(0);
    expect(out.y).toBe(0);
  });

  it("the default box is already legal on an ordinary screen", () => {
    expect(clampBox(DEFAULT_BOX, VW, VH)).toEqual(DEFAULT_BOX);
  });
});
