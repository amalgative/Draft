import { describe, expect, it } from "vitest";
import { CommandSession } from "../../commands/session";
import { mviewCommand } from "../../commands/layout/layoutCommands";
import { Drawing } from "../scene/drawing";
import { makeLine, type ViewportEntity } from "../scene/entity";
import { makeViewportFields, viewportRect, type Layout } from "../scene/layout";
import { pt } from "../geometry/vec";
import { worldToScreen, type CameraState } from "../viewport/camera";
import { drawEntities, drawSelection, DEFAULT_STYLE } from "./entityRenderer";
import { crispFrameRect } from "./layoutRenderer";

/**
 * ⛔⛔ **A viewport draws its own frame on the sheet — VISIBLY** (drive of 2026-10-19).
 *
 * Driving 0.6.6, `MVIEW Fit` made a viewport that had "no frame of its own": the pixels along
 * its edge showed only the sheet's own line. Measured in WebKitGTK on the real renderer, the
 * cause was (ii) of the three asked about — DRAWN, but hidden by what it sat on:
 *
 * - it was not (i) undrawn: `drawEntities` stroked it every frame, in `sheetInk` black;
 * - it was not (iii) an invisible colour: §7.1's paper ink reaches it, and black on white;
 * - it WAS (ii): a 1 px line centred on an edge at a fraction of a pixel, which the canvas
 *   smears into two columns of 50 % grey, lying exactly on the paper's black edge (`Fit` on a
 *   sheet with no margins filled the paper until 2026-10-19; it now fills the dashed line) or
 *   on the dashed printable-area line. Measured at
 *   an integer camera offset: the frame's own column read 128 and the shared one alternated
 *   89 / 127 with the dashes — one dashed-looking line, and no window.
 *
 * Fixed in `drawViewportFrame`: a rectangular window's frame is stroked on WHOLE device pixels
 * just INSIDE its edge, AFTER the window's contents. The same WebKitGTK measurement now reads 0
 * (opaque black) down the frame's column at every offset and at DPR 1 and 2.
 *
 * And the selection HIGHLIGHT: `tracePath` had no case for a viewport, so a selected one showed
 * five grips and no outline. Recorded on a stub context, as `sheetHardwareFrame.test.ts` does.
 */

interface Stroke {
  readonly color: string;
  readonly width: number;
  readonly dash: readonly number[];
  readonly rects: readonly number[][];
  readonly points: readonly { x: number; y: number }[];
  /** `strokeRect` (the sheet's own edge and dashed line) or a traced path (the frame). */
  readonly via: "path" | "strokeRect";
}

function recorder(deviceScale = 1): { ctx: CanvasRenderingContext2D; strokes: Stroke[] } {
  const strokes: Stroke[] = [];
  let rects: number[][] = [];
  let points: { x: number; y: number }[] = [];
  const state = { strokeStyle: "", fillStyle: "", lineWidth: 1, dash: [] as number[] };
  const stack: (typeof state)[] = [];
  const ctx: Record<string, unknown> = {
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v: string) { state.strokeStyle = v; },
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v: string) { state.fillStyle = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v: number) { state.lineWidth = v; },
    globalAlpha: 1,
    canvas: { width: 2000, height: 2000 },
    getTransform: () => ({ a: deviceScale, d: deviceScale }),
    measureText: (s: string) => ({ width: s.length }),
    save: () => stack.push({ ...state, dash: [...state.dash] }),
    restore: () => Object.assign(state, stack.pop()),
    setLineDash: (d: number[]) => (state.dash = [...d]),
    beginPath: () => {
      rects = [];
      points = [];
    },
    rect: (x: number, y: number, w: number, h: number) => rects.push([x, y, w, h]),
    moveTo: (x: number, y: number) => points.push({ x, y }),
    lineTo: (x: number, y: number) => points.push({ x, y }),
    stroke: () =>
      strokes.push({ color: state.strokeStyle, width: state.lineWidth, dash: state.dash, rects, points, via: "path" }),
    strokeRect: (x: number, y: number, w: number, h: number) =>
      strokes.push({
        color: state.strokeStyle,
        width: state.lineWidth,
        dash: state.dash,
        rects: [[x, y, w, h]],
        points: [],
        via: "strokeRect",
      }),
  };
  const proxy = new Proxy(ctx, {
    get: (t, k) => (k in t ? t[k as string] : () => {}),
    set: (t, k, v) => ((t[k as string] = v), true),
  });
  return { ctx: proxy as unknown as CanvasRenderingContext2D, strokes };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

/** A Letter sheet with an `MVIEW Fit` viewport on it, made by the COMMAND, as the drive made it. */
async function fitted(): Promise<{ drawing: Drawing; layout: Layout; v: ViewportEntity }> {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  drawing.add(makeLine("m1", pt(200, 100), pt(300, 150), "0"));
  const layout = drawing.addLayout("Sheet1", { width: 11, height: 8.5 });
  drawing.setActiveSpace(layout.id);
  const running = session.run(mviewCommand);
  await settle();
  session.submitText("Fit");
  await settle();
  session.cancel();
  await running;
  const v = [...layout.space.all()].find((e): e is ViewportEntity => e.type === "viewport")!;
  expect(v, "MVIEW Fit made no viewport").toBeDefined();
  return { drawing, layout, v };
}

const STYLE = { ...DEFAULT_STYLE, paperUnit: "inches" as const };
const COLORS = { defaultStroke: "#e6e8ec", selection: "#00a2ff", canvasBackground: "#14161a" };
/** 80 px per inch, the paper's corner at a FRACTIONAL screen position — the case that smeared. */
const CAM: CameraState = { scale: 80, offsetX: 40.3, offsetY: 40.3 + 8.5 * 80 };

const isWhole = (n: number) => Math.abs(n - Math.round(n)) < 1e-9;

describe("⛔ the renderer draws a viewport's frame, solid and on whole pixels", () => {
  for (const dpr of [1, 2]) {
    it(`at DPR ${dpr}: one solid paper-ink stroke covering whole device pixels, inside the window`, async () => {
      const { drawing, v } = await fitted();
      const { ctx, strokes } = recorder(dpr);
      drawEntities(ctx, CAM, drawing, { minX: -1, minY: -1, maxX: 12, maxY: 10 }, COLORS as never, STYLE);

      const frames = strokes.filter(
        (s) => s.via === "path" && s.rects.length === 1 && s.dash.length === 0 && s.color === "#000000",
      );
      const r = viewportRect(v);
      const tl = worldToScreen(CAM, r.minX, r.maxY);
      const br = worldToScreen(CAM, r.maxX, r.minY);
      // Its centre line within a pixel and a half-width of the window's edge.
      const near = 1.5;
      const frame = frames.find(
        ({ rects: [[x, y, w, h]] }) =>
          Math.abs(x - tl.x) <= near &&
          Math.abs(y - tl.y) <= near &&
          Math.abs(x + w - br.x) <= near &&
          Math.abs(y + h - br.y) <= near,
      );
      expect(frame, `no solid black frame round the window; strokes were ${JSON.stringify(strokes.map((s) => [s.color, s.dash, s.rects]))}`).toBeDefined();
      const [x, y, w, h] = frame!.rects[0]!;
      const n = frame!.width * dpr;
      expect(n, "the frame is at least one whole device pixel").toBeGreaterThanOrEqual(1);
      // The stroke's two edges on whole DEVICE pixels — the property that makes it opaque.
      for (const edge of [x - frame!.width / 2, y - frame!.width / 2, x + w + frame!.width / 2, y + h + frame!.width / 2]) {
        expect(isWhole(edge * dpr), `a frame edge at ${edge * dpr} device px is a fraction: it smears to grey`).toBe(true);
      }
      // INSIDE the window: never on the canvas outside the paper, never outside its clip.
      expect(x - frame!.width / 2).toBeGreaterThanOrEqual(tl.x - 1e-9);
      expect(y - frame!.width / 2).toBeGreaterThanOrEqual(tl.y - 1e-9);
      expect(x + w + frame!.width / 2).toBeLessThanOrEqual(br.x + 1e-9);
      expect(y + h + frame!.width / 2).toBeLessThanOrEqual(br.y + 1e-9);
    });
  }

  it("it is stroked AFTER the sheet's own edge and dashed line, and after what the window shows", async () => {
    const { drawing } = await fitted();
    const { ctx, strokes } = recorder(1);
    drawEntities(ctx, CAM, drawing, { minX: -1, minY: -1, maxX: 12, maxY: 10 }, COLORS as never, STYLE);
    const frameAt = strokes.findIndex(
      (s) => s.via === "path" && s.rects.length === 1 && s.dash.length === 0 && s.color === "#000000",
    );
    const dashed = strokes.findIndex((s) => s.dash.length > 0);
    const modelLine = strokes.findIndex((s) => s.points.length >= 2 && s.rects.length === 0);
    expect(frameAt, "no crisp frame stroke").toBeGreaterThan(-1);
    expect(dashed, "the sheet drew no dashed printable-area line").toBeGreaterThan(-1);
    expect(modelLine, "the window showed no model line").toBeGreaterThan(-1);
    expect(frameAt, "the frame is under the dashed line").toBeGreaterThan(dashed);
    expect(frameAt, "the model through the window paints over the frame").toBeGreaterThan(modelLine);
  });

  it("an ACTIVE window's heavier frame is whole pixels too (3 px at DPR 1, 6 at DPR 2)", () => {
    const v = { ...makeViewportFields({ x: 5, y: 4 }, 6, 4) } as never;
    expect(crispFrameRect(recorder(1).ctx, CAM, v, 3)!.lineWidth).toBe(3);
    expect(crispFrameRect(recorder(2).ctx, CAM, v, 3)!.lineWidth * 2).toBe(6);
  });

  it("a window too small on screen to hold its frame falls back to the exact path", () => {
    const tiny = { ...makeViewportFields({ x: 5, y: 4 }, 0.01, 0.01) } as never;
    expect(crispFrameRect(recorder(1).ctx, CAM, tiny, 1)).toBeNull();
  });
});

describe("⛔ a SELECTED viewport is highlighted along its border", () => {
  it("the highlight traces the window's four corners — it was an empty path", async () => {
    const { drawing, v } = await fitted();
    drawing.setSelection([v.id]);
    const { ctx, strokes } = recorder(1);
    drawSelection(ctx, CAM, drawing, { ...COLORS, grip: "#0af", gripHot: "#f00", gripHover: "#f00" } as never, {
      hover: null,
      hot: null,
    } as never);
    const outline = strokes.find((s) => s.points.length >= 4);
    expect(outline, "the selected viewport's highlight drew nothing").toBeDefined();
    const r = viewportRect(v);
    const corners = [
      worldToScreen(CAM, r.minX, r.minY),
      worldToScreen(CAM, r.maxX, r.minY),
      worldToScreen(CAM, r.maxX, r.maxY),
      worldToScreen(CAM, r.minX, r.maxY),
    ];
    for (const c of corners) {
      expect(outline!.points.some((p) => Math.hypot(p.x - c.x, p.y - c.y) < 1e-6), `no highlight at ${JSON.stringify(c)}`).toBe(true);
    }
  });
});
