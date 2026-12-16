import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { DEFAULT_STYLE, drawSelection, type RenderStyle } from "./entityRenderer";
import { defaultLayers } from "../scene/layer";
import { makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * ⚠⚠ Each grip STATE is painted from its OWN colour (§6.11) — 2026-09-28.
 *
 * The hover ring used to be stroked in `gripHot`, so it could not be set apart
 * from the hot fill; and all three were fed from the accent and danger. Here the
 * three colours are made distinct and the canvas calls are recorded, so a state
 * painted from the wrong member of `RenderColors` shows up as the wrong ink.
 */
type Op = { op: string; args: number[]; fill: string; stroke: string };

function recordingContext(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
  const ops: Op[] = [];
  const ctx: Record<string, unknown> = {
    strokeStyle: "", fillStyle: "", lineWidth: 1, font: "", textAlign: "left",
    textBaseline: "alphabetic", globalAlpha: 1,
    canvas: { width: 800, height: 600 },
    measureText: (s: string) => ({ width: s.length }),
    getTransform: () => ({ a: 1, d: 1 }),
  };
  for (const op of [
    "save", "restore", "translate", "rotate", "scale", "transform", "beginPath",
    "moveTo", "lineTo", "closePath", "arc", "ellipse", "rect", "clip", "fill",
    "stroke", "fillText", "strokeText", "fillRect", "strokeRect", "clearRect",
    "setLineDash", "bezierCurveTo", "quadraticCurveTo",
  ]) {
    ctx[op] = (...args: number[]) =>
      void ops.push({ op, args, fill: ctx.fillStyle as string, stroke: ctx.strokeStyle as string });
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

const CAM = { scale: 1, offsetX: 0, offsetY: 0 };
const COLORS = {
  defaultStroke: "#ffffff",
  selection: "#0000aa",
  grip: "#11aa11",
  gripHot: "#aa1111",
  gripHover: "#aaaa11",
};

function selectedLine(): Drawing {
  const d = new Drawing("d", "D");
  d.setLayers(defaultLayers());
  d.add(makeLine("L", pt(0, 0), pt(100, 0), "0"));
  d.setSelection(["L"]);
  return d;
}

function paint(
  grips?: Parameters<typeof drawSelection>[4],
  style?: RenderStyle,
): Op[] {
  const { ctx, ops } = recordingContext();
  drawSelection(ctx, CAM, selectedLine(), COLORS, grips, style);
  return ops;
}

describe("grip states each paint from their own colour", () => {
  it("a resting grip fills with `grip`, never the selection or the hot colour", () => {
    const fills = paint().filter((o) => o.op === "fillRect").map((o) => o.fill);
    expect(fills.length).toBeGreaterThan(0);
    expect(new Set(fills)).toEqual(new Set([COLORS.grip]));
  });

  it("a hot grip fills with `gripHot`", () => {
    const fills = paint({ hover: null, hot: [{ entityId: "L", indices: [0] }] })
      .filter((o) => o.op === "fillRect")
      .map((o) => o.fill);
    expect(fills).toContain(COLORS.gripHot);
    expect(fills.filter((f) => f === COLORS.gripHot)).toHaveLength(1);
  });

  it("⚠ a hovered grip's RING is `gripHover`, not `gripHot`", () => {
    const ops = paint({ hover: { entityId: "L", index: 0 }, hot: null });
    const rings = ops.filter((o) => o.op === "strokeRect");
    expect(rings).toHaveLength(1);
    expect(rings[0].stroke).toBe(COLORS.gripHover);
    // …and the hovered grip itself keeps the resting fill.
    expect(ops.filter((o) => o.op === "fillRect").every((o) => o.fill === COLORS.grip)).toBe(true);
  });

  it("draws hollow resting grips via strokeRect with no fillRect", () => {
    const ops = paint(undefined, { ...DEFAULT_STYLE, gripStyle: "hollow", gripLineWidthPx: 2.5 });
    expect(ops.filter((o) => o.op === "fillRect")).toHaveLength(0);
    const rects = ops.filter((o) => o.op === "strokeRect");
    expect(rects.length).toBeGreaterThan(0);
    expect(new Set(rects.map((o) => o.stroke))).toEqual(new Set([COLORS.grip]));
  });
});
