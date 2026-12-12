import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { defaultLayers } from "../scene/layer";
import { DEFAULT_APPEARANCE, makeLine, makeText, type Entity } from "../scene/entity";
import { makeDimensionFields } from "../scene/dimension";
import { pt } from "../geometry/vec";
import { contrastRatio, THEME_PRESETS, type ThemePreset } from "../../theme/themes";
import { drawSelection } from "./entityRenderer";
import { HIGHLIGHT_PX, MIN_HIGHLIGHT_CONTRAST, selectionHighlightPasses } from "./selectionHighlight";

/**
 * ONE selection highlight, whichever way the selection was made (spec.md §6.1),
 * readable on both surfaces the drawing has.
 *
 * Reported 2026-10-30: *"when I select an item for, say, the MOVE command, can
 * you make it more apparent that it is selected? Currently it is just slightly
 * gray."*
 */

const CANVAS = "#14161a";
const PAPER = "#ffffff";

describe("the selection colour reads on the canvas and on paper, in every theme", () => {
  for (const preset of Object.keys(THEME_PRESETS) as ThemePreset[]) {
    const selection = THEME_PRESETS[preset].selection;
    for (const [where, surface] of [["the canvas", CANVAS], ["a sheet", PAPER]] as const) {
      it(`${preset} on ${where}`, () => {
        const passes = selectionHighlightPasses(selection, surface);
        const core = passes[passes.length - 1];
        // The core is always the selection colour, at the width a highlight has.
        expect(core).toEqual({ color: selection, width: HIGHLIGHT_PX });
        if (contrastRatio(selection, surface) >= MIN_HIGHLIGHT_CONTRAST) {
          expect(passes, "a halo where none was needed").toHaveLength(1);
        } else {
          // Under 3:1 on its own: a wider halo underneath that does clear it.
          expect(passes).toHaveLength(2);
          expect(passes[0].width).toBeGreaterThan(core.width);
          expect(contrastRatio(passes[0].color, surface)).toBeGreaterThanOrEqual(MIN_HIGHLIGHT_CONTRAST);
        }
      });
    }
  }

  it("⚠ the measured case: the dark theme's blue on white paper is under 3:1, and gets the halo", () => {
    expect(contrastRatio(THEME_PRESETS.dark.selection, PAPER)).toBeLessThan(3);
    expect(selectionHighlightPasses(THEME_PRESETS.dark.selection, PAPER)).toHaveLength(2);
    expect(contrastRatio(THEME_PRESETS.dark.selection, CANVAS)).toBeGreaterThan(6);
  });

  it("⚠ the grey this replaces stood 3.3:1 off the canvas — the dark theme's blue stands twice that", () => {
    expect(contrastRatio("#676a70", CANVAS)).toBeLessThan(3.5);
    expect(contrastRatio(THEME_PRESETS.dark.selection, CANVAS)).toBeGreaterThan(2 * contrastRatio("#676a70", CANVAS) - 0.2);
  });
});

type Op = { op: string; strokeStyle: string; fillStyle: string; lineWidth: number; dash: string };

function recorder(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
  const ops: Op[] = [];
  let dash = "";
  const ctx: Record<string, unknown> = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    globalAlpha: 1,
    canvas: { width: 800, height: 600 },
    measureText: (s: string) => ({ width: s.length * 6, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
    getTransform: () => ({ a: 1, d: 1 }),
    setLineDash: (d: number[]) => void (dash = d.join(",")),
  };
  const saved: Record<string, unknown>[] = [];
  for (const op of [
    "translate", "rotate", "scale", "transform", "setTransform", "beginPath", "moveTo", "lineTo",
    "closePath", "arc", "ellipse", "rect", "clip", "fill", "stroke", "fillText", "strokeText",
    "fillRect", "strokeRect", "clearRect", "bezierCurveTo", "quadraticCurveTo",
  ]) {
    ctx[op] = () =>
      void ops.push({
        op,
        strokeStyle: ctx.strokeStyle as string,
        fillStyle: ctx.fillStyle as string,
        lineWidth: ctx.lineWidth as number,
        dash,
      });
  }
  ctx.save = () => void saved.push({ strokeStyle: ctx.strokeStyle, fillStyle: ctx.fillStyle, lineWidth: ctx.lineWidth });
  ctx.restore = () => void Object.assign(ctx, saved.pop() ?? {});
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

const CAM = { scale: 4, offsetX: 300, offsetY: 300 };
const COLORS = {
  defaultStroke: "#ffffff",
  selection: THEME_PRESETS.dark.selection,
  grip: "#123456",
  gripHot: "#f00",
  gripHover: "#f00",
  canvasBackground: CANVAS,
};

function selected(paper: boolean): Drawing {
  const d = new Drawing("d", "D");
  d.setLayers(defaultLayers());
  if (paper) d.setActiveSpace(d.addLayout("Sheet1", { width: 297, height: 210 }).id);
  d.add(makeLine("L1", pt(0, 0), pt(10, 0), "0"));
  d.add(makeLine("L2", pt(0, 5), pt(10, 9), "0"));
  d.add(makeText("T", pt(2, 20), "NOTE", 2.5, "0"));
  d.add({
    id: "D",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeDimensionFields("linear", pt(0, 0), pt(10, 0), pt(5, -8), { axis: "horizontal" }),
  } as Entity);
  d.setSelection(["L1", "L2", "T", "D"]);
  return d;
}

/** The highlight's own strokes and fills — the grips (filled in `grip`) left out. */
const highlight = (ops: Op[]) =>
  ops
    .filter((o) => ["stroke", "strokeRect", "fill", "fillText"].includes(o.op) && o.fillStyle !== COLORS.grip)
    .map((o) => `${o.op} ${o.op === "stroke" || o.op === "strokeRect" ? o.strokeStyle : o.fillStyle} ${o.lineWidth} [${o.dash}]`);

for (const paper of [false, true]) {
  describe(`ONE look for a selection, made either way — ${paper ? "on a sheet" : "in model space"}`, () => {
    it("a command's pending pick draws exactly what a noun-verb selection draws", () => {
      const d = selected(paper);
      const idle = recorder();
      drawSelection(idle.ctx, CAM, d, COLORS, { hover: null, hot: null });
      const busy = recorder();
      // `hidden` is what the pane passes while a command runs (`session.isBusy`).
      drawSelection(busy.ctx, CAM, d, COLORS, { hover: null, hot: null, hidden: true });
      expect(highlight(busy.ops)).toEqual(highlight(idle.ops));
      expect(highlight(busy.ops).length).toBeGreaterThan(0);
      // ⚠ And the only difference is the grips.
      expect(idle.ops.some((o) => o.op === "fillRect" && o.fillStyle === COLORS.grip)).toBe(true);
      expect(busy.ops.some((o) => o.op === "fillRect" && o.fillStyle === COLORS.grip)).toBe(false);
    });

    it(paper ? "on white paper the blue is drawn over a dark halo" : "on the canvas the blue is drawn alone", () => {
      const d = selected(paper);
      const busy = recorder();
      drawSelection(busy.ctx, CAM, d, COLORS, { hover: null, hot: null, hidden: true });
      const strokes = busy.ops.filter((o) => o.op === "stroke" || o.op === "strokeRect");
      const styles = new Set(strokes.map((o) => `${o.strokeStyle}@${o.lineWidth}`));
      expect(styles.has(`${COLORS.selection}@${HIGHLIGHT_PX}`)).toBe(true);
      expect(styles.size).toBe(paper ? 2 : 1);
      if (paper) expect([...styles].some((s) => s.endsWith(`@${HIGHLIGHT_PX + 2}`))).toBe(true);
    });
  });
}
