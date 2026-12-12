import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, type Entity } from "../scene/entity";
import { makeDimensionFields, type DimType } from "../scene/dimension";
import { pt, type Point } from "../geometry/vec";
import { DEFAULT_STYLE, drawEntities, drawSelection } from "./entityRenderer";
import { selectionHighlightPasses } from "./selectionHighlight";

/**
 * A SELECTED dimension draws itself in the highlight colour, as a selected
 * line does — not a box round it (spec.md §6.11). Reported 2026-10-30: *"it
 * makes a blue box around the dimension rather than making the dim itself blue
 * (selected) highlight."*
 *
 * jsdom has no canvas, so a recording context stands in: what the highlight
 * strokes and fills, in which colour, compared with what the ordinary draw of
 * the same dimension strokes.
 */

type Op = { op: string; args: unknown[]; strokeStyle: string; fillStyle: string };

function recorder(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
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
    measureText: (s: string) => ({ width: s.length * 6, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
    getTransform: () => ({ a: 1, d: 1 }),
  };
  const saved: Record<string, unknown>[] = [];
  for (const op of [
    "translate", "rotate", "scale", "transform", "setTransform", "beginPath", "moveTo", "lineTo",
    "closePath", "arc", "ellipse", "rect", "clip", "fill", "stroke", "fillText", "strokeText",
    "fillRect", "strokeRect", "clearRect", "setLineDash", "bezierCurveTo", "quadraticCurveTo",
  ]) {
    ctx[op] = (...args: unknown[]) =>
      void ops.push({ op, args, strokeStyle: ctx.strokeStyle as string, fillStyle: ctx.fillStyle as string });
  }
  ctx.save = () => void saved.push({ strokeStyle: ctx.strokeStyle, fillStyle: ctx.fillStyle, lineWidth: ctx.lineWidth });
  ctx.restore = () => void Object.assign(ctx, saved.pop() ?? {});
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

const CAM = { scale: 4, offsetX: 300, offsetY: 300 };
const EVERYWHERE = { minX: -1e4, minY: -1e4, maxX: 1e4, maxY: 1e4 };
const SELECTION = "#00a2ff";
const COLORS = {
  defaultStroke: "#ffffff",
  selection: SELECTION,
  grip: "#0af",
  gripHot: "#f00",
  gripHover: "#f00",
  canvasBackground: "#14161a",
};

/** One of every dimension kind, leaders included — they share the path. */
const KINDS: [DimType, Point, Point, Point, Parameters<typeof makeDimensionFields>[4]][] = [
  ["linear", pt(0, 0), pt(40, 0), pt(17, 10), { axis: "horizontal" }],
  ["aligned", pt(0, 0), pt(30, 40), pt(-8, 6), {}],
  ["angular", pt(10, 0), pt(0, 10), pt(7, 7), { vertex: pt(0, 0) }],
  ["arclength", pt(10, 0), pt(0, 10), pt(9, 9), { vertex: pt(0, 0) }],
  ["radial", pt(10, 0), pt(10, 0), pt(20, 3), { vertex: pt(0, 0) }],
  ["diameter", pt(10, 0), pt(10, 0), pt(4, 1), { vertex: pt(0, 0) }],
  ["jogged", pt(10, 0), pt(30, 30), pt(20, 12), { vertex: pt(0, 0) }],
  ["ordinate", pt(12, 5), pt(0, 0), pt(12, 20), { axis: "horizontal" }],
  ["leader", pt(0, 0), pt(10, 8), pt(14, 8), { textOverride: "NOTE" }],
  ["centermark", pt(0, 0), pt(0, 0), pt(0, 0), { vertex: pt(0, 0) }],
  ["centerline", pt(0, 0), pt(0, 30), pt(0, 15), {}],
];

function withDimension(kind: (typeof KINDS)[number], paper = false): Drawing {
  const [dimType, o1, o2, lp, opts] = kind;
  const d = new Drawing("d", "D");
  if (paper) {
    const layout = d.addLayout("Sheet1", { width: 297, height: 210 });
    d.setActiveSpace(layout.id);
  }
  const id = d.nextId();
  d.add({ id, layerId: d.activeLayer, ...DEFAULT_APPEARANCE, ...makeDimensionFields(dimType, o1, o2, lp, opts) } as Entity);
  d.setSelection([id]);
  return d;
}

const segments = (ops: Op[]) =>
  ops.filter((o) => o.op === "moveTo" || o.op === "lineTo").map((o) => `${o.op}:${(o.args as number[]).map((n) => n.toFixed(3))}`);

for (const paper of [false, true]) {
  describe(`a selected dimension is highlighted ON ITS OWN STROKES — ${paper ? "on a sheet" : "in model space"}`, () => {
    for (const kind of KINDS) {
      it(`${kind[0]}: no box, and every line it draws is drawn again in the highlight colour`, () => {
        const drawing = withDimension(kind, paper);
        const sel = recorder();
        drawSelection(sel.ctx, CAM, drawing, COLORS, { hover: null, hot: null, hidden: true });
        // ⛔ The box.
        expect(sel.ops.filter((o) => o.op === "strokeRect"), "the highlight was a box").toHaveLength(0);
        const strokes = sel.ops.filter((o) => o.op === "stroke");
        expect(strokes.length, "the highlight stroked nothing").toBeGreaterThan(0);
        // ⚠ On white paper the dark theme's blue is drawn over a dark HALO
        // (`selectionHighlight.ts`); the blue is what is on top.
        const allowed = selectionHighlightPasses(SELECTION, paper ? "#ffffff" : COLORS.canvasBackground).map((p) => p.color);
        for (const s of strokes) expect(allowed).toContain(s.strokeStyle);
        expect(strokes[strokes.length - 1].strokeStyle).toBe(SELECTION);

        // The SAME strokes the dimension itself is drawn with, in the same places.
        const own = recorder();
        drawEntities(own.ctx, CAM, drawing, EVERYWHERE, COLORS, DEFAULT_STYLE);
        const ownSegments = new Set(segments(own.ops));
        const highlighted = segments(sel.ops);
        expect(highlighted.length).toBeGreaterThan(0);
        for (const s of highlighted) expect(ownSegments.has(s), `the highlight drew ${s}, which the dimension does not`).toBe(true);

        // The number, where it has one, lights too — in the highlight colour.
        const texts = sel.ops.filter((o) => o.op === "fillText" && o.fillStyle === SELECTION);
        const ownTexts = own.ops.filter((o) => o.op === "fillText");
        expect(texts.length).toBe(ownTexts.length);
      });
    }
  });
}

it("⚠ the dimension style's own text colour does not survive into the highlight", () => {
  const drawing = withDimension(KINDS[0]);
  const style = drawing.dimStyleFor(drawing.get([...drawing.selected][0]) as never);
  drawing.updateDimStyle(style.id, { textColor: "#ff00ff", lineColor: "#00ff00" });
  const sel = recorder();
  drawSelection(sel.ctx, CAM, drawing, COLORS, { hover: null, hot: null });
  const texts = sel.ops.filter((o) => o.op === "fillText");
  expect(texts.length).toBeGreaterThan(0);
  for (const t of texts) expect(t.fillStyle).toBe(SELECTION);
  for (const s of sel.ops.filter((o) => o.op === "stroke")) expect(s.strokeStyle).toBe(SELECTION);
});

it("⚠ a masked dimension's highlight paints no mask box over what is under its text", () => {
  const drawing = withDimension(KINDS[0]);
  const id = [...drawing.selected][0];
  drawing.replace({ ...(drawing.get(id) as Entity), background: true } as Entity);
  const sel = recorder();
  drawSelection(sel.ctx, CAM, drawing, COLORS, { hover: null, hot: null });
  expect(sel.ops.filter((o) => o.op === "fillRect" && o.fillStyle === COLORS.canvasBackground)).toHaveLength(0);
});
