import { describe, expect, it } from "vitest";
import { drawEntities } from "./entityRenderer";
import { createDrawing } from "../scene/drawing";
import { makeText } from "../scene/entity";
import { makeHatchFields } from "../scene/hatch";
import type { CameraState } from "../viewport/camera";

/**
 * ⚠⚠ **WHAT A MASK IS FILLED WITH ON A SHEET, on screen.**
 *
 * §8.2's text mask and §7.6a's wipeout both fill with `RenderColors
 * .canvasBackground` — "matching the viewport background". `drawEntities`
 * switches the drawing's INK when the space is a layout, under a comment reading
 * *"PAPER IS A DIFFERENT BACKGROUND, and everything drawn on it takes the
 * sheet's ink"* — and for a long time it switched **only the ink**.
 *
 * So on a sheet the background stayed the dark model canvas's `#14161a`, and a
 * masked note painted a near-black box across the white paper **on screen**,
 * while the same note plotted correctly in paper white. Both halves internally
 * correct; nothing comparing them. The screen-vs-plot seam, again.
 *
 * ⚠ Found while building the wipeout, which fills through the same field — so
 * the defect predates masking regions and belonged to §8.2 all along.
 */

type Fill = { fill: string };

function recordingContext(): { ctx: CanvasRenderingContext2D; fills: Fill[] } {
  const fills: Fill[] = [];
  const noop = () => {};
  const ctx = {
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    transform: noop,
    setTransform: noop,
    setLineDash: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    ellipse: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    rect: noop,
    stroke: noop,
    clip: noop,
    strokeText: noop,
    strokeRect: noop,
    roundRect: noop,
    arcTo: noop,
    createPattern: () => null,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    resetTransform: noop,
    fillText: noop,
    drawImage: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    fill: () => void fills.push({ fill: ctx.fillStyle as string }),
    fillRect: () => void fills.push({ fill: ctx.fillStyle as string }),
    measureText: (s: string) => ({ width: s.length }),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    canvas: { width: 800, height: 600 },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, fills };
}

const CAM: CameraState = { scale: 10, offsetX: 0, offsetY: 0 };
/** Everything in view — `drawEntities` culls against this. */
const VIEW = { minX: -1e4, minY: -1e4, maxX: 1e4, maxY: 1e4 };

/** The two backgrounds, kept distinct so a mix-up cannot read as a pass. */
const CANVAS_BG = "#14161a";
const SHEET = "#ffffff";

const COLORS = {
  defaultStroke: "#d8dce3",
  canvasBackground: CANVAS_BG,
  sheet: SHEET,
  sheetEdge: "#000000",
  sheetShadow: "rgba(0,0,0,0.35)",
  sheetMargin: "rgba(0,0,0,0.30)",
  sheetInk: "#000000",
  grip: "#ffffff",
  gripHot: "#ff0000",
};

const LOOP = [
  { x: 0, y: 0 },
  { x: 5, y: 0 },
  { x: 5, y: 5 },
  { x: 0, y: 5 },
];

const maskHatch = () => ({
  id: "w",
  layerId: "0",
  color: "#ff0000",
  lineweight: 0.25,
  linetype: "Continuous",
  ...makeHatchFields([], [LOOP], { patternName: "SOLID" }),
  mask: true,
});

/** Draw one entity in model space, and the same one on a sheet. */
function fillsFor(entity: unknown): { model: string[]; sheet: string[] } {
  const dm = createDrawing();
  dm.add(entity as never);
  const rm = recordingContext();
  drawEntities(rm.ctx, CAM, dm, VIEW, COLORS as never);

  const ds = createDrawing();
  const layout = ds.layouts()[0];
  layout.space.put(entity as never);
  ds.setActiveSpace(layout.id);
  const rs = recordingContext();
  drawEntities(rs.ctx, CAM, ds, VIEW, COLORS as never);

  return {
    model: rm.fills.map((f) => f.fill),
    sheet: rs.fills.map((f) => f.fill),
  };
}

describe("§7.6a's wipeout fills with the surface it is ON", () => {
  it("fills with the dark canvas in model space", () => {
    const { model } = fillsFor(maskHatch());
    expect(model).toContain(CANVAS_BG);
  });

  it("⚠⚠ fills with the PAPER on a sheet, not the model canvas", () => {
    const { sheet } = fillsFor(maskHatch());
    expect(sheet).toContain(SHEET);
    // The whole defect: a near-black box across white paper.
    expect(sheet).not.toContain(CANVAS_BG);
  });
});

describe("§8.2's text mask, which had the same defect all along", () => {
  const masked = () => makeText("t", { x: 1, y: 1 }, "ROOM 1", 2, "0", { background: true });

  it("masks with the dark canvas in model space", () => {
    expect(fillsFor(masked()).model).toContain(CANVAS_BG);
  });

  it("⚠⚠ masks with the PAPER on a sheet", () => {
    const { sheet } = fillsFor(masked());
    expect(sheet).toContain(SHEET);
    expect(sheet).not.toContain(CANVAS_BG);
  });
});
