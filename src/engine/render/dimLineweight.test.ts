import { describe, expect, test } from "vitest";
import { Drawing } from "../scene/drawing";
import { DEFAULT_STYLE, drawEntities } from "./entityRenderer";
import { DEFAULT_APPEARANCE, type Entity } from "../scene/entity";
import { makeDimensionFields } from "../scene/dimension";
import { DEFAULT_DIM_STYLE_ID } from "../scene/dimStyle";
import { lineweightToPixels } from "../scene/linetype";
import { pt } from "../geometry/vec";

/**
 * A dimension's LINES are weighted like every other line (spec.md §7.3).
 *
 * ⚠⚠ **The one finding in the screen-vs-plot audit where the SCREEN was the
 * wrong side.** Dimension lineweight went through a hand-rolled
 * `Math.max(1, mm * 4)` while everything else went through
 * `lineweightToPixels`, whose factor is `96 / 25.4 = 3.7795`. So dimension lines
 * drew about 5.8% heavier than geometry of the same nominal weight — and, the
 * part a drafter would actually notice, **they stayed heavy when LWT was turned
 * off** while everything else dropped to a hairline. "LWT off for crisp
 * drafting" left the dimensions fat.
 *
 * The plot side was already right, which is why this surfaced from comparing the
 * two renderers rather than from looking at either one alone.
 */

type Op = { op: string; args: number[]; strokeStyle: string; lineWidth: number };

function recordingContext(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
  const ops: Op[] = [];
  const ctx: Record<string, unknown> = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    globalAlpha: 1,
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
      void ops.push({
        op,
        args,
        strokeStyle: ctx.strokeStyle as string,
        lineWidth: ctx.lineWidth as number,
      });
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

const CAM = { scale: 4, offsetX: 100, offsetY: 400 };
const EVERYWHERE = { minX: -1e4, minY: -1e4, maxX: 1e4, maxY: 1e4 };
const COLORS = {
  defaultStroke: "#ffffff", selection: "#0af", grip: "#0af", gripHot: "#f00", gripHover: "#f00",
};

const DIM_MM = 0.5;

function dimensionOnly(): Drawing {
  const d = new Drawing("d", "D");
  // A weight on the STYLE, which is the branch that had its own arithmetic. A
  // null one falls through to the layer's and was never in question.
  d.updateDimStyle(DEFAULT_DIM_STYLE_ID, { lineweight: DIM_MM });
  d.add({
    id: d.nextId(),
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeDimensionFields("linear", pt(0, 0), pt(40, 0), pt(20, 10)),
    styleId: DEFAULT_DIM_STYLE_ID,
  } as Entity);
  return d;
}

function widthsWith(showLineweights: boolean): number[] {
  const { ctx, ops } = recordingContext();
  drawEntities(ctx, CAM, dimensionOnly(), EVERYWHERE, COLORS, {
    ...DEFAULT_STYLE,
    showLineweights,
  });
  return ops.filter((o) => o.op === "moveTo").map((o) => o.lineWidth);
}

describe("a dimension's lineweight", () => {
  test("⚠ uses the same millimetre-to-pixel conversion as every other entity", () => {
    const widths = widthsWith(true);
    expect(widths.length, "the dimension drew nothing").toBeGreaterThan(0);
    // 0.5 mm is 1.89 px through `lineweightToPixels`, and was 2 px through the
    // hand-rolled ×4 — close enough to look right and wrong by 5.8%.
    const expected = lineweightToPixels(DIM_MM, true);
    expect(widths.some((w) => Math.abs(w - expected) < 1e-9)).toBe(true);
    expect(widths.some((w) => Math.abs(w - DIM_MM * 4) < 1e-9)).toBe(false);
  });

  test("⚠⚠ drops to a hairline when LWT is off, as everything else does", () => {
    // The defect a drafter would meet: §7.3's "off draws everything hairline for
    // crisp drafting" left the dimensions at full weight, so turning LWT off
    // made them the HEAVIEST thing on the drawing.
    for (const w of widthsWith(false)) expect(w).toBe(1);
  });
});
