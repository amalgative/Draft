import { describe, expect, test } from "vitest";
import {
  MAX_SCALE,
  visibleBounds,
  zoomAt,
  zoomCenter,
  zoomCenterThrough,
  type CameraState,
} from "./camera";

/**
 * ZOOM Center's arithmetic (spec.md §2.2), and `nX`'s — the 2D pane's half of
 * cards ZOOM-1 and ZOOM-3. The command's half is `commands/view/zoomOptions.test.ts`.
 *
 * ⚠ Each centring is asserted as WHAT THE PANE SHOWS (`visibleBounds`), not as
 * the camera's fields: an offset with its Y sign flipped is a camera that looks
 * plausible and centres on the mirror of the point.
 */

/** A camera that is NOT at the origin and NOT at scale 1, so no formula lands by accident. */
const cam: CameraState = { scale: 3.7, offsetX: -211, offsetY: 419 };
const W = 800;
const H = 500;

const middle = (c: CameraState, w = W, h = H) => {
  const v = visibleBounds(c, w, h);
  return { x: (v.minX + v.maxX) / 2, y: (v.minY + v.maxY) / 2, height: v.maxY - v.minY };
};

describe("zoomCenter", () => {
  test("a HEIGHT: the point is in the middle and exactly that much world shows top to bottom", () => {
    const got = zoomCenter(cam, { x: 12, y: -30 }, { height: 50 }, W, H)!;
    const m = middle(got);
    expect(m.x).toBeCloseTo(12, 9);
    expect(m.y).toBeCloseTo(-30, 9);
    expect(m.height).toBeCloseTo(50, 9);
  });

  test("a FACTOR multiplies the CURRENT magnification and moves the centre", () => {
    const got = zoomCenter(cam, { x: 5, y: 7 }, { factor: 2 }, W, H)!;
    expect(got.scale).toBeCloseTo(cam.scale * 2, 12);
    const m = middle(got);
    expect(m.x).toBeCloseTo(5, 9);
    expect(m.y).toBeCloseTo(7, 9);
  });

  test("`1X` re-centres without changing the zoom", () => {
    const got = zoomCenter(cam, { x: 5, y: 7 }, { factor: 1 }, W, H)!;
    expect(got.scale).toBe(cam.scale);
  });

  test("the scale clamp still holds", () => {
    expect(zoomCenter(cam, { x: 0, y: 0 }, { height: 1e-30 }, W, H)!.scale).toBe(MAX_SCALE);
  });

  test("⛔ no NaN camera: a bad height, factor, centre or pane keeps the camera", () => {
    for (const mag of [{ height: 0 }, { height: -1 }, { height: NaN }, { factor: 0 }, { factor: -2 }, { factor: Infinity }]) {
      expect(zoomCenter(cam, { x: 0, y: 0 }, mag, W, H), JSON.stringify(mag)).toBeNull();
    }
    expect(zoomCenter(cam, { x: NaN, y: 0 }, { factor: 2 }, W, H)).toBeNull();
    expect(zoomCenter(cam, { x: 0, y: 0 }, { factor: 2 }, 0, H)).toBeNull();
  });
});

describe("zoomCenterThrough", () => {
  test("through the SAME camera it is exactly zoomCenter", () => {
    const region = { x: 0, y: 0, w: W, h: H };
    for (const mag of [{ height: 50 }, { factor: 3 }]) {
      const a = zoomCenterThrough(cam, { x: 4, y: 9 }, mag, cam, region)!;
      const b = zoomCenter(cam, { x: 4, y: 9 }, mag, W, H)!;
      expect(a.scale).toBeCloseTo(b.scale, 12);
      expect(a.offsetX).toBeCloseTo(b.offsetX, 9);
      expect(a.offsetY).toBeCloseTo(b.offsetY, 9);
    }
  });

  test("⚠ through a DIFFERENT camera the centre and the height cross as pixels", () => {
    // `read` shows the model at 10 px/unit; `local` is a sheet at 2 px/unit,
    // offset inside the pane — the locked-viewport fallback's shape.
    const read: CameraState = { scale: 10, offsetX: 100, offsetY: 300 };
    const local: CameraState = { scale: 2, offsetX: 40, offsetY: 260 };
    const region = { x: 60, y: 30, w: 400, h: 300 };
    const got = zoomCenterThrough(read, { x: 5, y: 2 }, { height: 20 }, local, region)!;
    // The model point (5, 2) is pane pixel (150, 280); in `local`, region-relative
    // (90, 250), that is sheet point ((90-40)/2, (260-250)/2) = (25, 5).
    const m = middle(got, region.w, region.h);
    expect(m.x).toBeCloseTo(25, 9);
    expect(m.y).toBeCloseTo(5, 9);
    // 20 model units are 200 px at `read`, which is 100 sheet units at `local`.
    expect(m.height).toBeCloseTo(100, 9);
  });
});

describe("nX at the pane: zoomAt about the centre", () => {
  test("`2X` doubles the scale and keeps the middle of the pane where it was", () => {
    const before = middle(cam);
    const got = zoomAt(cam, W / 2, H / 2, 2);
    expect(got.scale).toBeCloseTo(cam.scale * 2, 12);
    const after = middle(got);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
    expect(after.height).toBeCloseTo(before.height / 2, 9);
  });
});
