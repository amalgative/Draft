import { describe, expect, test } from "vitest";
import { drawDimension } from "./dimensionRenderer";
import { defaultDimStyles } from "../scene/dimStyle";
import { defaultTextStyles } from "../scene/textStyle";
import { makeDimensionFields } from "../scene/dimension";
import { linearDimensionGeometry } from "../dimension/linearGeometry";
import { dimensionGeometry } from "../dimension/geometry";
import { DEFAULT_APPEARANCE, type DimensionEntity } from "../scene/entity";
import { pt } from "../geometry/vec";
import type { CameraState } from "../viewport/camera";

/**
 * The arrowhead ORIENTATION contract, pinned with a recording canvas.
 *
 * `DimArrow.angle` is the direction the TIP points. The renderer has to draw the
 * body BEHIND the tip; drawing it forward instead points every arrowhead the
 * opposite way. That shipped once, and it is invisible to the geometry tests —
 * they assert the angle, and the angle was right. Only the renderer disagreed
 * about what it meant.
 */
type Op = { op: string; args: number[] };

function recordingContext(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
  const ops: Op[] = [];
  const record =
    (op: string) =>
    (...args: number[]) =>
      void ops.push({ op, args });
  const ctx = {
    save: record("save"),
    restore: record("restore"),
    translate: record("translate"),
    rotate: record("rotate"),
    scale: record("scale"),
    transform: record("transform"),
    beginPath: record("beginPath"),
    moveTo: record("moveTo"),
    lineTo: record("lineTo"),
    closePath: record("closePath"),
    arc: record("arc"),
    fill: record("fill"),
    stroke: record("stroke"),
    fillText: record("fillText"),
    setLineDash: record("setLineDash"),
    measureText: (s: string) => ({ width: s.length }),
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
  } as unknown as CanvasRenderingContext2D;
  return { ctx, ops };
}

const cam: CameraState = { scale: 10, offsetX: 400, offsetY: 300 };

function render(o1 = pt(0, 0), o2 = pt(100, 0)) {
  const style = defaultDimStyles()[0];
  const entity: DimensionEntity = {
    id: "d1",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeDimensionFields("aligned", o1, o2, pt((o1.x + o2.x) / 2, 10)),
  };
  const geometry = dimensionGeometry(entity, style, "100")!;
  const { ctx, ops } = recordingContext();
  drawDimension(ctx, cam, entity, geometry, style, defaultTextStyles()[0], "#fff", 1);
  return { ops, geometry };
}

/**
 * Every FILLED triangle the renderer drew, as its three screen points — the
 * `moveTo`/`lineTo`/`lineTo` before each `closePath` + `fill`.
 */
function filledTriangles(ops: Op[]): { x: number; y: number }[][] {
  const out: { x: number; y: number }[][] = [];
  ops.forEach((o, i) => {
    if (o.op !== "fill" || ops[i - 1]?.op !== "closePath") return;
    const pts = ops.slice(i - 4, i - 1);
    if (pts.map((p) => p.op).join() !== "moveTo,lineTo,lineTo") return;
    out.push(pts.map((p) => ({ x: p.args[0]!, y: p.args[1]! })));
  });
  return out;
}

describe("arrowhead orientation", () => {
  test("the body is drawn BEHIND the tip, so the tip points along its angle", () => {
    const { ops, geometry } = render();
    const heads = filledTriangles(ops);
    expect(heads).toHaveLength(geometry.arrows.length);
    geometry.arrows.forEach((arrow, k) => {
      const [a, b, tip] = heads[k]!;
      // The tip is the arrow's point, through the camera.
      expect(tip).toEqual({ x: cam.offsetX + arrow.at.x * cam.scale, y: cam.offsetY - arrow.at.y * cam.scale });
      // ⚠ Screen Y is flipped: a world direction (cos, sin) is (cos, −sin) on
      // the canvas. Getting that wrong mirrors every head about the line.
      const dir = { x: Math.cos(arrow.angle), y: -Math.sin(arrow.angle) };
      for (const p of [a!, b!]) expect((p.x - tip!.x) * dir.x + (p.y - tip!.y) * dir.y).toBeLessThan(0);
    });
  });
});

/**
 * ⛔⛔ **THE REFERENCE APPLICATION'S PROPORTIONS, MEASURED IN SCREEN PIXELS.**
 * `Standard`'s head is 1.5 long; at 10 px per unit it must be 15 px long and 5 px
 * wide — a third of its length, the reference application's own, from its 2027
 * release (`arrowhead.ts`). Draft's was 10 px wide.
 */
describe("⛔ the closed filled head on screen is the reference application's: a third as wide as it is long", () => {
  test("15 px long, 5 px across the base, at 10 px per unit", () => {
    const { ops, geometry } = render();
    const heads = filledTriangles(ops);
    expect(heads).toHaveLength(2);
    heads.forEach((h, k) => {
      const [a, b, tip] = h as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
      const size = geometry.arrows[k]!.size * cam.scale;
      expect(size).toBe(15);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      expect(Math.hypot(mid.x - tip.x, mid.y - tip.y)).toBeCloseTo(15, 9);
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(5, 9);
    });
  });

  test("the dimension line's strokes stop at the two bases, 15 px inside the tips", () => {
    const { ops, geometry } = render();
    const xs = ops.filter((o) => o.op === "moveTo" || o.op === "lineTo").map((o) => o.args);
    const tips = geometry.arrows.map((a) => cam.offsetX + a.at.x * cam.scale);
    const lineY = cam.offsetY - geometry.arrows[0]!.at.y * cam.scale;
    // The stroked points on the dimension line's own row, arrowheads excluded.
    const heads = filledTriangles(ops).flat();
    const onLine = xs
      .filter(([x, y]) => Math.abs(y! - lineY) < 1e-9 && !heads.some((p) => p.x === x && p.y === y))
      .map(([x]) => x!);
    expect(Math.min(...onLine)).toBeCloseTo(Math.min(...tips) + 15, 9);
    expect(Math.max(...onLine)).toBeCloseTo(Math.max(...tips) - 15, 9);
  });
});

describe("arrowhead kinds", () => {
  test("nothing is drawn for an arrow style of none", () => {
    const style = { ...defaultDimStyles()[0], arrow: "none" as const };
    const entity: DimensionEntity = {
      id: "d1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("aligned", pt(0, 0), pt(100, 0), pt(50, 10)),
    };
    const geometry = linearDimensionGeometry(entity, style, "100")!;
    const { ctx, ops } = recordingContext();
    drawDimension(ctx, cam, entity, geometry, style, defaultTextStyles()[0], "#fff", 1);
    expect(ops.some((o) => o.op === "fill")).toBe(false);
  });
});

describe("dimension lines are drawn as annotation, not as geometry", () => {
  test("the dash pattern is cleared, so a dashed layer cannot dash the dimension", () => {
    // Inheriting the layer's linetype makes a dimension read as broken geometry.
    const { ops } = render();
    expect(ops.some((o) => o.op === "setLineDash")).toBe(true);
  });
});
