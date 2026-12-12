import { describe, expect, test } from "vitest";
import { viewportCamera, viewportFromCamera, viewportScreenRect } from "./layoutRenderer";
import { makeViewportFields } from "../scene/layout";
import {
  fitBounds,
  pan,
  screenToWorld,
  windowCamera,
  worldToScreen,
  zoomAt,
  type CameraState,
} from "../viewport/camera";
import { pt } from "../geometry/vec";

/**
 * The camera a §9 viewport is looked THROUGH, and the two fields that produce
 * it — as a pair that round-trips.
 *
 * This is what makes navigating inside an activated viewport ordinary: every
 * gesture the pane already knows is applied to `viewportCamera`'s output, and
 * `viewportFromCamera` turns the result back into a target and a scale. If the
 * two ever disagree, a pan inside a window would drift and a zoom would rescale
 * the sheet.
 */

/**
 * ⚠ A paper camera that is NOT at the origin and NOT at scale 1, and a window
 * that is NOT centred on the paper origin, and a scale that is NOT 1.
 *
 * Every one of those is load-bearing. With `paper.scale === 1` the plot scale
 * and the pixels-per-model-unit are the same number, so "divide by the paper
 * zoom" and "do not" agree; with the window at the paper origin the target and
 * the window centre coincide, so a formula that forgot the centre still lands.
 */
const paper: CameraState = { scale: 8, offsetX: 137, offsetY: 219 };
const vp = () =>
  makeViewportFields(pt(12, 8), 20, 12, { target: pt(50, 20), scale: 1 / 48 });

/** The region a gesture happens in, and the local camera it happens to. */
function region(v = vp()) {
  const r = viewportScreenRect(paper, v);
  const cam = viewportCamera(paper, v);
  return {
    v,
    r,
    local: { ...cam, offsetX: cam.offsetX - r.x, offsetY: cam.offsetY - r.y },
    /** Put a region-local camera back into pane coordinates. */
    global: (c: CameraState): CameraState => ({
      ...c,
      offsetX: c.offsetX + r.x,
      offsetY: c.offsetY + r.y,
    }),
  };
}

describe("the pair", () => {
  test("round-trips: a camera left alone stores the fields it came from", () => {
    const v = vp();
    const back = viewportFromCamera(paper, v, viewportCamera(paper, v));
    expect(back.scale).toBeCloseTo(v.scale, 12);
    expect(back.target.x).toBeCloseTo(v.target.x, 9);
    expect(back.target.y).toBeCloseTo(v.target.y, 9);
  });

  test("the PLOT scale survives a zoom of the SHEET", () => {
    // The one number on a sheet that must never move by accident (§9). Zooming
    // the paper camera changes pixels-per-model-unit and must divide back out.
    const v = vp();
    const zoomedSheet = zoomAt(paper, 400, 300, 3);
    const back = viewportFromCamera(zoomedSheet, v, viewportCamera(zoomedSheet, v));
    expect(back.scale).toBeCloseTo(v.scale, 12);
  });

  test("the TARGET is the model point at the window's centre", () => {
    const v = vp();
    const cam = viewportCamera(paper, v);
    const centre = worldToScreen(paper, v.center.x, v.center.y);
    const at = screenToWorld(cam, centre.x, centre.y);
    expect(at.x).toBeCloseTo(v.target.x, 9);
    expect(at.y).toBeCloseTo(v.target.y, 9);
  });
});

describe("the gestures, expressed through the pair", () => {
  test("a PAN moves the target by the screen delta in MODEL units, and leaves the scale", () => {
    const { v, local, global } = region();
    const cam = viewportCamera(paper, v);
    const back = viewportFromCamera(paper, v, global(pan(local, 40, -25)));

    // Dragging the content right by 40 px moves the target LEFT by 40 px worth
    // of model, which at 8 px/paper-unit and 1:48 is 40 / (8/48) = 240 units.
    expect(back.target.x).toBeCloseTo(v.target.x - 40 / cam.scale, 9);
    // Screen Y points down where world Y points up, so the sign flips.
    expect(back.target.y).toBeCloseTo(v.target.y - 25 / cam.scale, 9);
    expect(back.scale).toBeCloseTo(v.scale, 12);
  });

  test("a ZOOM changes the plot scale by exactly the factor", () => {
    const { v, r, local, global } = region();
    const back = viewportFromCamera(
      paper,
      v,
      global(zoomAt(local, r.width / 2, r.height / 2, 2)),
    );
    expect(back.scale).toBeCloseTo(v.scale * 2, 12);
  });

  test("a zoom ANCHORED off-centre keeps the model point under the cursor still", () => {
    // The property, not the arithmetic: the anchor is what a wheel zoom is FOR,
    // and a fixture anchored at the centre could not tell a cursor-anchored
    // zoom from one that ignores its anchor.
    const { v, r, local, global } = region();
    const anchor = { x: r.width * 0.2, y: r.height * 0.8 };
    const before = screenToWorld(local, anchor.x, anchor.y);

    const moved = zoomAt(local, anchor.x, anchor.y, 1.7);
    const back = viewportFromCamera(paper, v, global(moved));

    const after = screenToWorld(viewportCamera(paper, { ...v, ...back }), anchor.x + r.x, anchor.y + r.y);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  test("ZOOM EXTENTS frames a model box in the WINDOW, not in the pane", () => {
    const { v, r, local, global } = region();
    // A box deliberately off the current target and not square, so a formula
    // that centred on the old target or fitted the wrong axis would show.
    const box = { minX: 300, minY: -100, maxX: 700, maxY: 60 };
    const back = viewportFromCamera(
      paper,
      v,
      global(fitBounds(local, box, r.width, r.height, 0)),
    );

    expect(back.target.x).toBeCloseTo((box.minX + box.maxX) / 2, 6);
    expect(back.target.y).toBeCloseTo((box.minY + box.maxY) / 2, 6);

    // And the box FITS: the tighter axis exactly spans the window, in paper
    // units per model unit.
    const perModelPx = back.scale * paper.scale;
    expect(Math.min(r.width / (box.maxX - box.minX), r.height / (box.maxY - box.minY))).toBeCloseTo(
      perModelPx,
      6,
    );
  });

  test("a restored named view sets the window's half-height, not the pane's", () => {
    const { v, r, local: _local, global } = region();
    const back = viewportFromCamera(
      paper,
      v,
      global(windowCamera(pt(400, 150), 250, r.width, r.height)),
    );
    expect(back.target.x).toBeCloseTo(400, 6);
    expect(back.target.y).toBeCloseTo(150, 6);
    // 250 model units above and below the centre span the window's HEIGHT.
    expect(back.scale * paper.scale).toBeCloseTo(r.height / 500, 9);
  });
});
