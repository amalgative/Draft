import { describe, expect, it } from "vitest";
import { drawEntities } from "./entityRenderer";
import { createDrawing } from "../scene/drawing";
import type { CameraState } from "../viewport/camera";
import type { RegionEntity } from "../scene/entity";

/**
 * §5.14's region has to be VISIBLE, which is not implied by anything else.
 *
 * ⚠⚠ **It shipped drawing nothing, and 7130 tests passed.** Adding `region` to
 * the `Entity` union made `tsc` name 15 files with exhaustive switches, and every
 * one had to be decided — bounds, hit-testing, grips, snapping, transforms, DXF,
 * the plot. `entityRenderer.ts` was NOT among them, because its switch has no
 * exhaustive check to force a case. So the entity had everything except a way to
 * see it, and the compiler's list looked like the work list.
 *
 * Driving the app is what found it: a circle converted to a region and the canvas
 * went blank except for its grips. This is the guard that would have found it
 * first, and it is deliberately about the PATH rather than about pixels — a
 * renderer that emits no `moveTo` cannot be drawing anything, whatever the
 * canvas would have shown.
 */
function recordingContext(): { ctx: CanvasRenderingContext2D; path: string[] } {
  const path: string[] = [];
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
    beginPath: () => void path.push("begin"),
    closePath: () => void path.push("close"),
    moveTo: (x: number, y: number) => void path.push(`M${Math.round(x)},${Math.round(y)}`),
    lineTo: (x: number, y: number) => void path.push(`L${Math.round(x)},${Math.round(y)}`),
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
    fill: noop,
    fillRect: noop,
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
  return { ctx, path };
}


const CAM: CameraState = { scale: 10, offsetX: 0, offsetY: 0 };
/** Everything in view — `drawEntities` culls against this. */
const VIEW = { minX: -1e4, minY: -1e4, maxX: 1e4, maxY: 1e4 };

const COLORS = {
  defaultStroke: "#d8dce3",
  canvasBackground: "#14161a",
  sheet: "#ffffff",
  sheetEdge: "#000000",
  sheetShadow: "rgba(0,0,0,0.35)",
  sheetMargin: "rgba(0,0,0,0.30)",
  sheetInk: "#000000",
  grip: "#ffffff",
  gripHot: "#ff0000",
};


/** A square with a square hole, and a circle written as two bulged semicircles. */
const squareWithHole: RegionEntity = {
  id: "r",
  layerId: "0",
  color: "#ff0000",
  lineweight: 0.25,
  linetype: "Continuous",
  type: "region",
  loops: [
    [
      { x: 0, y: 0, bulge: 0 },
      { x: 10, y: 0, bulge: 0 },
      { x: 10, y: 10, bulge: 0 },
      { x: 0, y: 10, bulge: 0 },
    ],
    [
      { x: 3, y: 3, bulge: 0 },
      { x: 6, y: 3, bulge: 0 },
      { x: 6, y: 6, bulge: 0 },
      { x: 3, y: 6, bulge: 0 },
    ],
  ],
};

const circleRegion: RegionEntity = {
  ...squareWithHole,
  loops: [
    [
      { x: -20, y: 0, bulge: 1 },
      { x: 20, y: 0, bulge: 1 },
    ],
  ],
};

function pathFor(e: RegionEntity): string[] {
  const d = createDrawing();
  d.add(e as never);
  const r = recordingContext();
  drawEntities(r.ctx, CAM, d, VIEW, COLORS as never);
  return r.path;
}

describe("§5.14 a region is drawn", () => {
  it("⚠⚠ emits a path at all — the defect was that it emitted none", () => {
    const path = pathFor(squareWithHole);
    expect(path.filter((c) => c.startsWith("M")).length).toBeGreaterThan(0);
    expect(path.filter((c) => c.startsWith("L")).length).toBeGreaterThan(0);
  });

  it("⚠ draws BOTH loops, so the hole appears", () => {
    // Two subpaths: a region drawn as its outer boundary alone would look
    // completely reasonable, which is why the count is asserted and not just
    // that something was drawn.
    const path = pathFor(squareWithHole);
    expect(path.filter((c) => c === "close")).toHaveLength(2);
    expect(path.filter((c) => c.startsWith("M"))).toHaveLength(2);
  });

  it("⚠ CLOSES every loop, unconditionally", () => {
    // A region has no open case. A loop left open leaves a visible gap along the
    // closing span, which is the sort of thing that reads as a rendering glitch.
    expect(pathFor(circleRegion).filter((c) => c === "close")).toHaveLength(1);
  });

  it("⚠⚠ a BULGED loop is drawn as a curve, not as its chord", () => {
    // The circle above is two semicircular spans. Drawn as chords it would be a
    // single horizontal line — which is very nearly what the canvas showed while
    // the case was missing, and would read as "the region is a line".
    const pts = pathFor(circleRegion).filter((c) => /^[ML]/.test(c));
    expect(pts.length, "a chord would give two points").toBeGreaterThan(20);
    // And it leaves the x-axis, which a chord between (-20,0) and (20,0) never does.
    const ys = pts.map((c) => Number(c.slice(1).split(",")[1]));
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(100);
  });
});
