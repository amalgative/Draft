import { describe, expect, it } from "vitest";
import { drawSheet } from "./layoutRenderer";
import { Drawing } from "../scene/drawing";
import { drawEntities } from "./entityRenderer";
import { MODEL_SPACE } from "../scene/layout";

/**
 * The sheet's dashed HARDWARE frame — a quarter inch in from the paper's edge,
 * where a plotter cannot print (fix/066-small-five).
 *
 * ⚠⚠ **It was drawn 0.25 SHEET UNITS in, so on a millimetre sheet it was a
 * quarter of a MILLIMETRE** — on an A3 at 1 px/mm, a frame a quarter of a pixel
 * inside the edge, which reads as no frame at all, while the plot side fitted to
 * 6.35 mm (`hardwareMargin`). A drafter laying a title block against the paper
 * was told the paper's edge was the limit.
 *
 * Recorded on a stub context: the frame is the `strokeRect` drawn under the
 * [4, 4] dash.
 */

interface Rect { x: number; y: number; w: number; h: number }

function framed(run: (ctx: CanvasRenderingContext2D) => void): Rect | undefined {
  let dash: number[] = [];
  let frame: Rect | undefined;
  const ctx: Record<string, unknown> = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    canvas: { width: 1000, height: 1000 },
    measureText: (s: string) => ({ width: s.length }),
    getTransform: () => ({ a: 1, d: 1 }),
    setLineDash: (d: number[]) => (dash = d),
    strokeRect: (x: number, y: number, w: number, h: number) => {
      if (dash[0] === 4 && dash[1] === 4) frame = { x, y, w, h };
    },
  };
  return run(new Proxy(ctx, {
    get: (t, k) => (k in t ? t[k as string] : () => {}),
    set: (t, k, v) => ((t[k as string] = v), true),
  }) as unknown as CanvasRenderingContext2D), frame;
}

const COLORS = { sheet: "#fff", edge: "#000", shadow: "#0004", margin: "#0008" };
/** 2 px per sheet unit, the sheet's corner at the origin of the screen. */
const CAM = { scale: 2, offsetX: 0, offsetY: 500 };

describe("⛔ the hardware frame is a quarter INCH in, whatever the sheet's unit", () => {
  it("on a MILLIMETRE sheet (A3): 6.35 mm in — 12.7 px at 2 px/mm", () => {
    const f = framed((ctx) => drawSheet(ctx, CAM, { width: 420, height: 297 }, "millimeters", COLORS))!;
    expect(f, "no frame drawn").toBeDefined();
    expect(f.x).toBeCloseTo(6.35 * 2, 9);
    expect(f.w).toBeCloseTo((420 - 2 * 6.35) * 2, 9);
    expect(f.h).toBeCloseTo((297 - 2 * 6.35) * 2, 9);
  });

  it("on an INCH sheet (Letter): 0.25 in — half a pixel at 2 px/in", () => {
    const f = framed((ctx) => drawSheet(ctx, CAM, { width: 11, height: 8.5 }, "inches", COLORS))!;
    expect(f.x).toBeCloseTo(0.5, 12);
    expect(f.w).toBeCloseTo((11 - 0.5) * 2, 12);
  });

  it("⚠ through the CANVAS: a millimetre drawing's sheet tab draws it at 6.35 mm", () => {
    // The unit has to reach `drawSheet` from the renderer's caller; a frame right
    // in the function and lost on the way would still be a quarter-millimetre one.
    const d = new Drawing("d", "D");
    const sheet = d.addLayout("Sheet1", { width: 420, height: 297 });
    d.setActiveSpace(sheet.id);
    expect(d.activeSpace).not.toBe(MODEL_SPACE);
    const view = { minX: -10, minY: -10, maxX: 430, maxY: 310 };
    const f = framed((ctx) =>
      drawEntities(ctx, CAM, d, view, { defaultStroke: "#fff", selection: "#00f", sheetMargin: "#0008" } as never, {
        ltscale: 1,
        showLineweights: true,
        continuousPolylinePattern: false,
        pointStyle: 0 as never,
        pointSize: { mode: "relative", value: 5 } as never,
        paperUnit: "millimeters",
      }),
    )!;
    expect(f, "no frame drawn").toBeDefined();
    expect(f.x).toBeCloseTo(6.35 * 2, 9);
  });
});
