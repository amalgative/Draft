import { describe, expect, test } from "vitest";
import {
  cornersToBounds,
  visibleBounds,
  windowHasArea,
  zoomWindow,
  zoomWindowThrough,
  type Bounds,
  type CameraState,
} from "./camera";
import { viewportCamera, viewportFromCamera, viewportScreenRect } from "../render/layoutRenderer";
import { makeViewportFields } from "../scene/layout";
import { pt } from "../geometry/vec";

/**
 * ZOOM Window's arithmetic (spec.md §2.2): the rectangle the drafter picked
 * becomes the view, WHOLE and CENTRED, with the pane's aspect deciding which
 * axis is tight.
 *
 * ⚠ Each fit is asserted two ways, and both are load-bearing. CONTAINS alone
 * passes a camera that shows far too much (a margin, or the looser axis fitted);
 * TIGHT alone passes one that fits the wrong axis and crops the window. A fit
 * that is right satisfies both at once, and nothing wrong satisfies both.
 */

/** A camera that is NOT at the origin and NOT at scale 1, so no formula lands by accident. */
const cam: CameraState = { scale: 3.7, offsetX: -211, offsetY: 419 };

function expectContainsAndTight(got: CameraState, win: Bounds, w: number, h: number): void {
  const v = visibleBounds(got, w, h);
  const eps = 1e-9 * Math.max(1, Math.abs(win.maxX), Math.abs(win.maxY));
  // The whole window is visible.
  expect(v.minX).toBeLessThanOrEqual(win.minX + eps);
  expect(v.maxX).toBeGreaterThanOrEqual(win.maxX - eps);
  expect(v.minY).toBeLessThanOrEqual(win.minY + eps);
  expect(v.maxY).toBeGreaterThanOrEqual(win.maxY - eps);
  // ...and one axis spans it EXACTLY — no margin, nothing wasted on the tight side.
  const tightX = Math.abs(v.maxX - v.minX - (win.maxX - win.minX)) < eps;
  const tightY = Math.abs(v.maxY - v.minY - (win.maxY - win.minY)) < eps;
  expect(tightX || tightY).toBe(true);
  // ...and it is CENTRED on the window.
  expect((v.minX + v.maxX) / 2).toBeCloseTo((win.minX + win.maxX) / 2, 9);
  expect((v.minY + v.maxY) / 2).toBeCloseTo((win.minY + win.maxY) / 2, 9);
}

describe("ZOOM Window — the fit", () => {
  test("a window WIDER than the pane fits its width; the height shows extra, split evenly", () => {
    const win = { minX: 1000, minY: 200, maxX: 1100, maxY: 250 }; // 2:1 in a 4:3 pane
    const got = zoomWindow(cam, win, 800, 600)!;
    expect(got.scale).toBeCloseTo(8, 12); // 800 px / 100 units
    expectContainsAndTight(got, win, 800, 600);
    const v = visibleBounds(got, 800, 600);
    expect(v.minX).toBeCloseTo(1000, 9);
    expect(v.maxX).toBeCloseTo(1100, 9);
    expect(v.minY).toBeCloseTo(225 - 37.5, 9); // 600 px / 8 = 75 units tall
    expect(v.maxY).toBeCloseTo(225 + 37.5, 9);
  });

  test("a window TALLER than the pane fits its height; the width shows extra", () => {
    const win = { minX: -40, minY: -300, maxX: 0, maxY: -240 }; // 2:3 in a 4:3 pane
    const got = zoomWindow(cam, win, 800, 600)!;
    expect(got.scale).toBeCloseTo(10, 12); // 600 px / 60 units
    expectContainsAndTight(got, win, 800, 600);
    const v = visibleBounds(got, 800, 600);
    expect(v.minY).toBeCloseTo(-300, 9);
    expect(v.maxY).toBeCloseTo(-240, 9);
    expect(v.minX).toBeCloseTo(-20 - 40, 9); // 800 px / 10 = 80 units wide
    expect(v.maxX).toBeCloseTo(-20 + 40, 9);
  });

  test("a PORTRAIT pane flips which axis is tight for the same window", () => {
    const win = { minX: 0, minY: 0, maxX: 90, maxY: 60 }; // 3:2
    expectContainsAndTight(zoomWindow(cam, win, 900, 600)!, win, 900, 600); // exact fit
    expectContainsAndTight(zoomWindow(cam, win, 300, 900)!, win, 300, 900);
    expect(zoomWindow(cam, win, 300, 900)!.scale).toBeCloseTo(300 / 90, 12);
  });

  test("the corners may be picked in any order", () => {
    const a = pt(7, -3);
    const b = pt(-5, 11);
    const want = { minX: -5, minY: -3, maxX: 7, maxY: 11 };
    expect(cornersToBounds(a, b)).toEqual(want);
    expect(cornersToBounds(b, a)).toEqual(want);
    expect(cornersToBounds(pt(-5, -3), pt(7, 11))).toEqual(want);
    expect(cornersToBounds(pt(7, 11), pt(-5, -3))).toEqual(want);
  });

  test("⛔ a window with no area is no window — null, never a camera", () => {
    const point = { minX: 5, minY: 5, maxX: 5, maxY: 5 };
    const flat = { minX: 0, minY: 3, maxX: 10, maxY: 3 };
    const thin = { minX: 2, minY: 0, maxX: 2, maxY: 10 };
    for (const b of [point, flat, thin]) {
      expect(windowHasArea(b)).toBe(false);
      expect(zoomWindow(cam, b, 800, 600)).toBeNull();
    }
    expect(windowHasArea({ minX: 0, minY: 0, maxX: NaN, maxY: 1 })).toBe(false);
    expect(windowHasArea({ minX: 0, minY: 0, maxX: Infinity, maxY: 1 })).toBe(false);
    // ⚠ The smallest real window is still a window: the clamp handles its scale.
    const tiny = { minX: 0, minY: 0, maxX: 1e-9, maxY: 1e-9 };
    expect(windowHasArea(tiny)).toBe(true);
    const z = zoomWindow(cam, tiny, 800, 600)!;
    expect(Number.isFinite(z.scale) && Number.isFinite(z.offsetX) && Number.isFinite(z.offsetY)).toBe(true);
  });

  test("a pane with no size keeps the camera rather than inventing one", () => {
    const win = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    expect(zoomWindow(cam, win, 0, 600)).toBeNull();
    expect(zoomWindow(cam, win, 800, 0)).toBeNull();
  });
});

/**
 * §9: a window picked THROUGH an activated viewport on a sheet.
 *
 * ⚠ Paper camera, window centre, target and plot scale all deliberately away
 * from 0 and 1 — see `viewportInverse.test.ts` for why each of those is
 * load-bearing.
 */
describe("ZOOM Window on a sheet", () => {
  const paper: CameraState = { scale: 8, offsetX: 137, offsetY: 219 };
  const v = makeViewportFields(pt(12, 8), 20, 12, { target: pt(50, 20), scale: 1 / 48 });
  const r = viewportScreenRect(paper, v);
  const region = { x: r.x, y: r.y, w: r.width, h: r.height };
  const through = viewportCamera(paper, v);
  const local = (c: CameraState): CameraState => ({
    ...c,
    offsetX: c.offsetX - region.x,
    offsetY: c.offsetY - region.y,
  });
  const global = (c: CameraState): CameraState => ({
    ...c,
    offsetX: c.offsetX + region.x,
    offsetY: c.offsetY + region.y,
  });

  test("in paper space the window is paper units, fitted to the whole pane", () => {
    const win = { minX: 2, minY: 3, maxX: 26, maxY: 9 }; // a title-block strip
    const got = zoomWindowThrough(paper, win, paper, { x: 0, y: 0, w: 1200, h: 800 })!;
    expectContainsAndTight(got, win, 1200, 800);
    expect(got.scale).toBeCloseTo(1200 / 24, 9);
  });

  test("through an activated viewport, a MODEL window is fitted to the WINDOW, not the pane", () => {
    const win = { minX: 300, minY: -100, maxX: 700, maxY: 60 };
    const got = zoomWindowThrough(through, win, local(through), region)!;
    const back = viewportFromCamera(paper, v, global(got));
    expect(back.target.x).toBeCloseTo(500, 6);
    expect(back.target.y).toBeCloseTo(-20, 6);
    const perModelPx = back.scale * paper.scale;
    expect(perModelPx).toBeCloseTo(Math.min(region.w / 400, region.h / 160), 9);
  });

  test("⚠ a LOCKED viewport's fallback frames the SHEET under the same rectangle", () => {
    // The corners were read through the viewport, in model units; the fallback
    // moves the paper camera. What it must frame is the paper the drafter
    // dragged over — so the model window is carried across on SCREEN.
    const win = { minX: 300, minY: -100, maxX: 700, maxY: 60 };
    const got = global(zoomWindowThrough(through, win, local(paper), region)!);
    // Where those model corners sat on paper before the zoom.
    const toPaper = (x: number, y: number) => {
      const sx = through.offsetX + x * through.scale;
      const sy = through.offsetY - y * through.scale;
      return { x: (sx - paper.offsetX) / paper.scale, y: (paper.offsetY - sy) / paper.scale };
    };
    const a = toPaper(win.minX, win.minY);
    const b = toPaper(win.maxX, win.maxY);
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    // That paper centre now sits at the centre of the region.
    const sx = got.offsetX + cx * got.scale;
    const sy = got.offsetY - cy * got.scale;
    expect(sx).toBeCloseTo(region.x + region.w / 2, 6);
    expect(sy).toBeCloseTo(region.y + region.h / 2, 6);
    expect(got.scale).toBeCloseTo(
      Math.min(region.w / Math.abs(b.x - a.x), region.h / Math.abs(b.y - a.y)),
      6,
    );
  });
});
