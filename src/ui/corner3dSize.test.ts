import { describe, expect, it } from "vitest";
import {
  CORNER3D_DEFAULT,
  CUBE_TOP_PX,
  MIN_WIDTH_PX,
  PRESET_TOP_PX,
  PRESET_WIDGET_H_PX,
  clampCorner3dSize,
  minCorner3dSize,
} from "./corner3dSize";
import { useSettingsStore } from "../state/settingsStore";

/**
 * §16.5's corner panel is resizable, and this is the arithmetic that says how
 * small. The component itself cannot be rendered here — it lazy-loads three.js —
 * so the clamp is the part that has to be testable, which is why it is its own
 * module.
 */

describe("the floor tracks the ViewCube", () => {
  it("is 112px lower with the cube hidden — the whole reason it is not a constant", () => {
    // Not "smaller": the exact difference is the offset `View3D` gives the
    // preset widget when the cube is above it, so a change to that offset that
    // forgot this file would show up here as a number nobody chose.
    const shown = minCorner3dSize(true).height;
    const hidden = minCorner3dSize(false).height;
    expect(shown - hidden).toBe(CUBE_TOP_PX - PRESET_TOP_PX);
    expect(shown - hidden).toBe(112);
  });

  it("leaves the preset widget's last row INSIDE the pane, which is what clipped", () => {
    // The defect the original 360×300 was chosen against: at 320×240 "the bottom
    // row of presets fell off the pane". Stated as the property rather than as a
    // number, so it survives the widget changing height.
    for (const showCube of [true, false]) {
      const inner = minCorner3dSize(showCube).height - 20 /* title */ - 2 /* border */;
      const widgetBottom = (showCube ? CUBE_TOP_PX : PRESET_TOP_PX) + PRESET_WIDGET_H_PX;
      expect(widgetBottom).toBeLessThanOrEqual(inner);
    }
  });
});

describe("clamping", () => {
  it("refuses to go below the floor, and lets anything above it through", () => {
    expect(clampCorner3dSize(10, 10, true)).toEqual(minCorner3dSize(true));
    expect(clampCorner3dSize(900, 700, true)).toEqual({ width: 900, height: 700 });
  });

  it("⚠ REPLACES a non-finite size rather than clamping it", () => {
    // `NaN` compares false against every bound, so `Math.max(min, NaN)` is `NaN`
    // and the panel would get `width: NaNpx` — which CSS drops, collapsing it.
    // Reachable without a bug in Draft at all: the settings file is hand-editable.
    expect(clampCorner3dSize(Number.NaN, Number.NaN, false)).toEqual(
      clampCorner3dSize(CORNER3D_DEFAULT.width, CORNER3D_DEFAULT.height, false),
    );
    expect(clampCorner3dSize(Number.POSITIVE_INFINITY, 400, false).width).toBe(
      CORNER3D_DEFAULT.width,
    );
  });

  it("rounds, because a CSS pixel from a pointer delta is not an integer", () => {
    expect(clampCorner3dSize(420.6, 380.2, false)).toEqual({ width: 421, height: 380 });
  });

  it("⚠⚠ raises an UNTOUCHED panel when the cube is switched on", () => {
    // The reason the clamp runs on read. A panel sized comfortably with the cube
    // hidden is below the floor the moment `VIEWCUBE` puts the cube back, and
    // there is no drag in flight to correct it.
    const roomy = minCorner3dSize(false);
    // ⚠⚠ THIS LINE IS THE TEST. Without it the case is vacuous: if the two floors
    // were ever equal, "the clamp raises it to the cube floor" is satisfied by
    // the clamp doing NOTHING. Found by mutation — making `minCorner3dSize`
    // ignore `showCube` left this passing, and only one of nine tests noticed.
    expect(roomy.height).toBeLessThan(minCorner3dSize(true).height);

    expect(clampCorner3dSize(roomy.width, roomy.height, false)).toEqual(roomy);
    expect(clampCorner3dSize(roomy.width, roomy.height, true).height).toBe(
      minCorner3dSize(true).height,
    );
  });
});

describe("the shipped default", () => {
  it("clears its own floor in the WORST case — the cube shown", () => {
    // ⚠ This is the check that catches a stale `PRESET_WIDGET_H_PX`. That
    // constant is measured from the running app, so nothing recomputes it when
    // the widget grows; if it is ever re-measured larger than the default can
    // hold, the default is what has to move, and this says so.
    const floor = minCorner3dSize(true);
    expect(CORNER3D_DEFAULT.height).toBeGreaterThanOrEqual(floor.height);
    expect(CORNER3D_DEFAULT.width).toBeGreaterThanOrEqual(floor.width);
  });

  it("is what the store actually ships, not a second copy of it", () => {
    const shipped = useSettingsStore.getState().drafting;
    expect(shipped.corner3dWidth).toBe(CORNER3D_DEFAULT.width);
    expect(shipped.corner3dHeight).toBe(CORNER3D_DEFAULT.height);
  });

  it("keeps the width floor below the default, or the panel could never shrink", () => {
    expect(MIN_WIDTH_PX).toBeLessThan(CORNER3D_DEFAULT.width);
  });
});
