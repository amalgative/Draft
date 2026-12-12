import { describe, expect, test } from "vitest";
import { Drawing } from "../scene/drawing";
import { drawEntities } from "./entityRenderer";
import { defaultLayers, type Layer } from "../scene/layer";
import { PAPER_SIZES, makeViewportFields } from "../scene/layout";
import { DEFAULT_APPEARANCE, makeLine, type ViewportEntity } from "../scene/entity";
import { withOverride } from "../scene/vpOverride";
import { pt } from "../geometry/vec";

/**
 * §9's VPOVERRIDES, through the RENDERER — because "a layer may be frozen in
 * viewport 1, visible in viewport 2, and visible in model space, simultaneously"
 * is a claim about what is PAINTED, and nothing else can check it.
 *
 * ⚠ **Two viewports in every fixture, showing the SAME model.** §9's sentence is
 * about simultaneity: with one window, "frozen here" and "frozen everywhere" are
 * the same picture, and a build that simply hid the layer would pass.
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

const WALL_GREEN = "#00ff00";
const GRID_BLUE = "#8888ff";

/**
 * A sheet with TWO windows onto one model line on `A-WALL`, plus a second line
 * on `A-GRID` that no test ever overrides — the control that says a change was
 * about the layer named and not about the window.
 */
function twoWindows() {
  const d = new Drawing("d", "D");
  const wall: Layer = {
    ...defaultLayers()[0], id: "A-WALL", name: "A-WALL",
    color: WALL_GREEN, lineweight: 0.5,
  };
  const grid: Layer = {
    ...defaultLayers()[0], id: "A-GRID", name: "A-GRID",
    color: GRID_BLUE, lineweight: 0.13,
  };
  d.setLayers([...defaultLayers(), wall, grid]);

  const wallLine = makeLine(d.nextId(), pt(0, 0), pt(40, 0), "A-WALL");
  const gridLine = makeLine(d.nextId(), pt(0, 10), pt(40, 10), "A-GRID");
  d.add(wallLine);
  d.add(gridLine);

  const layout = d.addLayout("Sheet", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);

  // ⚠ Well apart in PAPER x, so which window drew a stroke is decidable from
  // the stroke's own screen position. Overlapping windows would make every
  // assertion below a count rather than a location.
  const left: ViewportEntity = {
    id: d.nextId(), layerId: "0", ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(6, 6), 10, 8, { target: pt(20, 5), scale: 0.2 }),
  };
  const right: ViewportEntity = {
    id: d.nextId(), layerId: "0", ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(26, 6), 10, 8, { target: pt(20, 5), scale: 0.2 }),
  };
  d.add(left);
  d.add(right);
  return { d, left, right, wallLine, gridLine };
}

const CAM = { scale: 4, offsetX: 100, offsetY: 400 };
const EVERYWHERE = { minX: -1e4, minY: -1e4, maxX: 1e4, maxY: 1e4 };
const COLORS = {
  defaultStroke: "#ffffff", selection: "#0af", grip: "#0af", gripHot: "#f00", gripHover: "#f00",
};

function paint(d: Drawing): Op[] {
  const { ctx, ops } = recordingContext();
  drawEntities(ctx, CAM, d, EVERYWHERE, COLORS);
  return ops;
}

/** Screen x of a window's centre, which is what tells the two apart. */
const centreX = (v: ViewportEntity) => CAM.offsetX + v.center.x * CAM.scale;

/** The strokes drawn in a colour, and which side of the sheet they landed on. */
function strokesIn(ops: Op[], color: string): { x: number; width: number }[] {
  const out: { x: number; width: number }[] = [];
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].op !== "moveTo" || ops[i].strokeStyle !== color) continue;
    out.push({ x: ops[i].args[0], width: ops[i].lineWidth });
  }
  return out;
}

describe("frozen HERE and visible THERE, simultaneously (spec.md §9)", () => {
  test("one window loses the layer and the other keeps it", () => {
    const { d, left } = twoWindows();

    const before = strokesIn(paint(d), WALL_GREEN);
    // Both windows draw it to begin with, or the assertion below is vacuous.
    expect(before).toHaveLength(2);

    d.replace({ ...left, layerOverrides: withOverride(undefined, "A-WALL", { frozen: true }) });
    const after = strokesIn(paint(d), WALL_GREEN);

    expect(after).toHaveLength(1);
    // And it is the RIGHT window that kept it — the one not overridden.
    expect(after[0].x).toBeGreaterThan(centreX(left));

    // The control: the layer nobody overrode is still drawn in both.
    expect(strokesIn(paint(d), GRID_BLUE)).toHaveLength(2);
  });

  test("and MODEL space still shows it — the override belongs to the window", () => {
    const { d, left } = twoWindows();
    d.replace({ ...left, layerOverrides: withOverride(undefined, "A-WALL", { frozen: true }) });
    d.setActiveSpace("model");
    expect(strokesIn(paint(d), WALL_GREEN)).toHaveLength(1);
  });
});

describe("§9's NON-RECTANGULAR window, on the canvas", () => {
  /** The clip path traced immediately before a `clip()` call. */
  function clipPaths(ops: Op[]): { x: number; y: number }[][] {
    const out: { x: number; y: number }[][] = [];
    let current: { x: number; y: number }[] = [];
    for (const o of ops) {
      if (o.op === "beginPath") current = [];
      else if (o.op === "moveTo" || o.op === "lineTo") current.push({ x: o.args[0], y: o.args[1] });
      else if (o.op === "clip") out.push(current);
    }
    return out;
  }

  test("the CLIP is the boundary, not the rectangle around it", () => {
    const { d, left } = twoWindows();
    // An L-shaped window: NOT convex, so a bounding box cannot stand in for it.
    const r = { minX: 1, minY: 2, maxX: 11, maxY: 10 };
    const L = [
      pt(r.minX, r.minY), pt(r.maxX, r.minY), pt(r.maxX, 6),
      pt(6, 6), pt(6, r.maxY), pt(r.minX, r.maxY),
    ];
    d.replace({ ...left, boundary: L, center: pt(6, 6), width: 10, height: 8 });

    const paths = clipPaths(paint(d));
    // Six points, in screen coordinates, for the window that has six.
    const six = paths.find((p) => p.length === 6);
    expect(six, "no six-point clip path was traced").toBeDefined();
    expect(six![0]).toEqual({
      x: CAM.offsetX + r.minX * CAM.scale,
      y: CAM.offsetY - r.minY * CAM.scale,
    });
    // The other window is still clipped to its four corners, so the shape
    // belongs to the viewport that carries it.
    expect(paths.filter((p) => p.length === 4).length).toBeGreaterThanOrEqual(1);
  });

  test("the MODEL still draws inside a clipped window", () => {
    // ⚠ The assertion the two above cannot make: tracing the right clip path
    // proves nothing about what is drawn through it. Found by driving — a
    // circular window came out EMPTY.
    const { d, left } = twoWindows();
    const before = strokesIn(paint(d), WALL_GREEN);
    expect(before).toHaveLength(2);

    d.replace({
      ...left,
      boundary: [pt(1, 2), pt(11, 2), pt(11, 10), pt(1, 10)],
      center: pt(6, 6),
      width: 10,
      height: 8,
    });
    // The boundary is the window's own rectangle, so NOTHING about what is
    // visible has changed — only the route the clip takes to say so.
    expect(strokesIn(paint(d), WALL_GREEN)).toHaveLength(2);
  });

  test("an unclipped window CLIPS on its four points, and its frame is within a pixel inside them", () => {
    const { d } = twoWindows();
    const ops = paint(d);
    const clips = clipPaths(ops);
    expect(clips.length).toBeGreaterThan(0);
    expect(clips.every((p) => p.length === 4)).toBe(true);
    // ⚠⚠ **Changed 2026-10-19, deliberately.** This asserted NO `rect` at all,
    // because the frame and the clip were one path. The drive of 2026-10-19 found
    // that one path made the frame a two-column grey smear that vanished into the
    // sheet's own lines (`viewportFrameVisible.test.ts`), so a RECTANGULAR window's
    // frame is now a `rect` on whole pixels. The drift this guarded against is now
    // BOUNDED instead of forbidden: each frame `rect` lies inside a clip path, its
    // stroke's outer edge no more than one pixel in from the clip's edge.
    const frames = ops.filter((o) => o.op === "rect");
    expect(frames).toHaveLength(clips.length);
    for (const f of frames) {
      const [x, y, w, h] = f.args as [number, number, number, number];
      const half = f.lineWidth / 2;
      const outer = { l: x - half, t: y - half, r: x + w + half, b: y + h + half };
      const fits = clips.some((c) => {
        const l = Math.min(...c.map((p) => p.x));
        const r = Math.max(...c.map((p) => p.x));
        const t = Math.min(...c.map((p) => p.y));
        const b = Math.max(...c.map((p) => p.y));
        const within = (inner: number, edge: number, dir: 1 | -1) =>
          dir * (inner - edge) >= -1e-9 && dir * (inner - edge) <= 1 + 1e-9;
        return within(outer.l, l, 1) && within(outer.t, t, 1) && within(outer.r, r, -1) && within(outer.b, b, -1);
      });
      expect(fits, `frame rect ${JSON.stringify(f.args)} is not within a pixel inside any window's clip`).toBe(true);
    }
  });
});

describe("colour and lineweight per window", () => {
  test("the same line is two colours on one sheet", () => {
    const { d, left } = twoWindows();
    d.replace({ ...left, layerOverrides: withOverride(undefined, "A-WALL", { color: "#ff0000" }) });
    const ops = paint(d);

    const red = strokesIn(ops, "#ff0000");
    const green = strokesIn(ops, WALL_GREEN);
    expect(red).toHaveLength(1);
    expect(green).toHaveLength(1);
    // Red on the LEFT, green on the right: the override went to the window that
    // carries it, and one entity produced both.
    expect(red[0].x).toBeLessThan(centreX(left) + 40);
    expect(green[0].x).toBeGreaterThan(centreX(left));
  });

  test("lineweight overrides too, and the untouched window keeps the layer's", () => {
    const { d, left } = twoWindows();
    d.replace({
      ...left,
      layerOverrides: withOverride(undefined, "A-WALL", { lineweight: 2 }),
    });
    const drawn = strokesIn(paint(d), WALL_GREEN).sort((a, b) => a.x - b.x);
    expect(drawn).toHaveLength(2);
    // Thicker on the left, the layer's own on the right. Compared rather than
    // asserted absolutely, because the pixel width is a screen-space conversion
    // this test has no business restating.
    expect(drawn[0].width).toBeGreaterThan(drawn[1].width);
  });
});
