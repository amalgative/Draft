import { describe, expect, test } from "vitest";
import { Drawing } from "../scene/drawing";
import { drawEntities, type WindowGrid } from "./entityRenderer";
import { defaultLayers } from "../scene/layer";
import { PAPER_SIZES, makeViewportFields } from "../scene/layout";
import { DEFAULT_APPEARANCE, type ViewportEntity } from "../scene/entity";
import { WORLD_UCS, rotatedAboutX } from "../scene/ucs";
import { pt } from "../geometry/vec";

/**
 * §2.3's GRID under a §9-ACTIVATED window — the first of the two gaps space
 * activation left, and the one whose fix its own note named.
 *
 * ⚠ **The symptom the note describes is not the symptom the app has**, and
 * checking that was the design work. It said the grid under an active window "is
 * still the SHEET's, in paper units". It is not: `drawSheet` fills the paper
 * OPAQUE, so the sheet's grid never reaches the paper at all and a drafter
 * editing the model through a window had NO grid — a worse bug wearing a milder
 * description. **A spec note is a claim about behaviour and ages exactly as badly
 * as any other**; this is the third one this branch has had to correct.
 *
 * Every test here is therefore about where the lattice lands: paper coordinates
 * and model coordinates are different numbers, and the whole feature is that the
 * lines inside the frame are the second kind.
 */
type Op = { op: string; args: number[]; strokeStyle: string; globalAlpha: number };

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
        globalAlpha: ctx.globalAlpha as number,
      });
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

const MINOR = "#111111";
const MAJOR = "#222222";
const AXIS_X = "#ff0000";
const AXIS_Y = "#00ff00";
const AXIS_Z = "#0000ff";

const CAM = { scale: 4, offsetX: 100, offsetY: 400 };
const EVERYWHERE = { minX: -1e4, minY: -1e4, maxX: 1e4, maxY: 1e4 };
const COLORS = {
  defaultStroke: "#ffffff", selection: "#0af", grip: "#0af", gripHot: "#f00", gripHover: "#f00",
};

const GRID: WindowGrid = {
  colors: { minor: MINOR, major: MAJOR, axisX: AXIS_X, axisY: AXIS_Y, axisZ: AXIS_Z },
  style: { spacing: 1, majorEvery: 10, minMinorPx: 8 },
  parts: { lattice: true, axes: true },
  size: { w: 800, h: 600 },
};

const STYLE = {
  ltscale: 1,
  showLineweights: false,
  continuousPolylinePattern: false,
  pointStyle: "cross" as const,
  pointSize: { mode: "relative" as const, value: 5 },
};

/**
 * A sheet with ONE window at a round scale, so a model coordinate's screen
 * position can be written down rather than derived.
 *
 * ⚠ **Scale 0.25 and a target well away from the origin.** At 1:1 with a target
 * at (0, 0) the window camera and the paper camera agree, and every assertion
 * below would pass against a build that never drew the second grid at all.
 */
function sheet(): { d: Drawing; vp: ViewportEntity } {
  const d = new Drawing("d", "D");
  d.setLayers(defaultLayers());
  const layout = d.addLayout("Sheet", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);
  const vp: ViewportEntity = {
    id: d.nextId(), layerId: "0", ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(12, 9), 16, 12, { target: pt(200, 140), scale: 0.25 }),
  };
  d.add(vp);
  return { d, vp };
}

function paint(d: Drawing, grid: WindowGrid = GRID): Op[] {
  const { ctx, ops } = recordingContext();
  drawEntities(ctx, CAM, d, EVERYWHERE, COLORS, { ...STYLE, windowGrid: grid });
  return ops;
}

/**
 * The same paint with NO `windowGrid` key at all — every other caller of the
 * renderer.
 *
 * ⚠ **A separate function rather than `paint(d, undefined)`**, which is how this
 * test first failed: passing `undefined` explicitly to a parameter that has a
 * default TAKES the default, so the "draws none" test was painting the grid and
 * asserting it was absent. The absence being tested is the absence of a
 * PROPERTY, and the only way to write that is not to write it.
 */
function paintNoGrid(d: Drawing): Op[] {
  const { ctx, ops } = recordingContext();
  drawEntities(ctx, CAM, d, EVERYWHERE, COLORS, STYLE);
  return ops;
}

/** Every `moveTo` drawn in a colour, with the alpha it was drawn at. */
function strokesIn(ops: Op[], color: string): Op[] {
  return ops.filter((o) => o.op === "moveTo" && o.strokeStyle === color);
}

describe("the grid inside an active window is the MODEL's", () => {
  test("nothing is drawn until a window is ACTIVATED", () => {
    // A sheet full of finished drawings should not sprout a lattice in every
    // frame: §2.3's grid is an aid for where you are drawing.
    const { d } = sheet();
    expect(strokesIn(paint(d), MINOR)).toHaveLength(0);
    expect(strokesIn(paint(d), AXIS_X)).toHaveLength(0);
  });

  test("activating one draws it, and its ORIGIN is the model's", () => {
    const { d, vp } = sheet();
    d.activateViewport(vp.id);
    const ops = paint(d);

    // The X axis is the line y = 0 in whatever space the grid was drawn in, so
    // its screen y is the whole claim. Through the window: model (·, 0) sits at
    // paper y = center.y + (0 − target.y) × scale = 9 + (−140 × 0.25) = −26,
    // which is screen y = offsetY − (−26 × 4) = 504 — and 504.5 on the canvas,
    // because `drawGrid`'s world path snaps to the half-pixel grid to keep a 1px
    // line crisp. Asserted WITH the half pixel rather than to a tolerance that
    // would swallow it: it is a real property of the lines, and rounding it away
    // here would let a change that dropped the snap pass.
    const axis = strokesIn(ops, AXIS_X);
    expect(axis).toHaveLength(1);
    expect(axis[0].args[1]).toBeCloseTo(504.5, 6);
    // ⚠ And NOT the paper's own y = 0, which is where a grid drawn through the
    // sheet's camera would have put it. The two are 104 px apart, so this is a
    // real discrimination rather than a tolerance.
    expect(axis[0].args[1]).not.toBeCloseTo(CAM.offsetY, 0);
  });

  test("the lattice's SPACING is model units, and GRIDUNIT is the same setting", () => {
    // The other half of "which space". ⚠ Asserted on the MAJOR interval, because
    // §2.3's level solver has already promoted the minor one: 1 model unit at
    // scale 0.25 on a 4× camera is 1 screen px, under `minMinorPx`, so the
    // lattice steps up to 10 and 100 model units. That promotion is the feature
    // working — the SAME `spacing: 1` reads as model units here and as paper
    // units on the sheet, which is the whole answer to "whose spacing".
    const { d, vp } = sheet();
    d.activateViewport(vp.id);
    // ⚠ The VERTICAL lines only. `drawGrid` emits `moveTo(sx, 0)` for a vertical
    // and `moveTo(0, sy)` for a horizontal, so reading `args[0]` off both gives a
    // run of zeroes that sorts to the front and makes the first step 0 — which is
    // how this assertion first failed.
    const xs = strokesIn(paint(d), MAJOR)
      .filter((o) => o.args[1] === 0)
      .map((o) => o.args[0])
      .sort((a, b) => a - b);
    expect(xs.length).toBeGreaterThan(1);
    const step = xs[1] - xs[0];
    // 100 model units × 0.25 window scale × 4 camera = 100 px. Through the
    // SHEET's own camera the identical style promotes to the same 100 PAPER
    // units and steps 400, so the two are four times apart and this number
    // could only have come from the window.
    expect(step).toBeCloseTo(100, 6);
  });

  test("it is drawn INSIDE the window's clip, under the model geometry", () => {
    // The ordering claim: a lattice painted after the geometry would sit on top
    // of the drawing, and one painted outside the clip would cover the sheet.
    const { d, vp } = sheet();
    d.activateViewport(vp.id);
    const ops = paint(d);
    const clip = ops.findIndex((o) => o.op === "clip");
    const grid = ops.findIndex((o) => o.op === "moveTo" && o.strokeStyle === MINOR);
    const restore = ops.length - 1 - [...ops].reverse().findIndex((o) => o.op === "restore");
    expect(clip).toBeGreaterThanOrEqual(0);
    expect(grid).toBeGreaterThan(clip);
    expect(grid).toBeLessThan(restore);
  });
});

describe("it is MODEL space's own grid, on the UCS", () => {
  test("a rotated UCS turns the lattice inside the window too", () => {
    // §2.3/§16.3: the grid is the visible form of the CONSTRUCTION PLANE, and
    // through an active window the construction plane is the model's. A grid
    // still aligned to the world while the drafter types in a tilted frame
    // would be actively misleading — inside a viewport just as outside one.
    const { d, vp } = sheet();
    d.activateViewport(vp.id);
    // The world path draws axis-aligned lines and snaps them to the half pixel;
    // the rotated path goes through a canvas TRANSFORM instead. Which path ran
    // is therefore visible without measuring an angle.
    expect(paint(d).some((o) => o.op === "transform")).toBe(false);
    d.setUcs(rotatedAboutX(WORLD_UCS, Math.PI / 6));
    expect(paint(d).some((o) => o.op === "transform")).toBe(true);
  });

  test("and the drawing's ELEVATION moves it", () => {
    // ⚠ A mutation forcing the elevation to 0 SURVIVED, and the fixture was
    // why: on the world UCS `drawGrid` never reads it — the plane is z = 0
    // whatever the elevation says. It is load-bearing only under a TILTED
    // frame, where the plane's origin projects to a different point in plan for
    // every height, which is exactly where a drafter needs the lattice to
    // follow them.
    const { d, vp } = sheet();
    d.activateViewport(vp.id);
    d.setUcs(rotatedAboutX(WORLD_UCS, Math.PI / 6));

    const originOf = (ops: Op[]) => {
      const i = ops.findIndex((o) => o.op === "transform");
      // The `translate` immediately before the frame's own map is the plane
      // origin, in screen pixels.
      const t = [...ops.slice(0, i)].reverse().find((o) => o.op === "translate");
      return t!.args;
    };

    const flat = originOf(paint(d));
    d.currentElevation = 40;
    const raised = originOf(paint(d));
    expect(raised).not.toEqual(flat);
  });
});

describe("what turns it off", () => {
  test("no `windowGrid` at all draws none — the plot's picture is unchanged", () => {
    const { d, vp } = sheet();
    d.activateViewport(vp.id);
    const ops = paintNoGrid(d);
    expect(strokesIn(ops, MINOR)).toHaveLength(0);
    expect(strokesIn(ops, AXIS_X)).toHaveLength(0);
    // The window itself is still drawn, or "no grid" and "no viewport" would be
    // the same assertion.
    expect(ops.some((o) => o.op === "clip")).toBe(true);
  });

  test("§2.3's two toggles are independent here as everywhere else", () => {
    const { d, vp } = sheet();
    d.activateViewport(vp.id);

    const latticeOnly = paint(d, { ...GRID, parts: { lattice: true, axes: false } });
    expect(strokesIn(latticeOnly, MINOR).length).toBeGreaterThan(0);
    expect(strokesIn(latticeOnly, AXIS_X)).toHaveLength(0);

    const axesOnly = paint(d, { ...GRID, parts: { lattice: false, axes: true } });
    expect(strokesIn(axesOnly, MINOR)).toHaveLength(0);
    expect(strokesIn(axesOnly, AXIS_X)).toHaveLength(1);
  });

  test("deactivating puts it away again", () => {
    // The pair for "activating draws it": without this, a build that drew the
    // grid in every window on a sheet passes every test above.
    const { d, vp } = sheet();
    d.activateViewport(vp.id);
    expect(strokesIn(paint(d), AXIS_X)).toHaveLength(1);
    d.deactivateViewport();
    expect(strokesIn(paint(d), AXIS_X)).toHaveLength(0);
  });

  test("a window that is OFF draws neither model nor grid", () => {
    // `on: false` returns before the clip, so the grid must be after it — this
    // is the assertion that says so rather than the code order saying it.
    const { d, vp } = sheet();
    d.activateViewport(vp.id);
    d.replace({ ...d.get(vp.id)!, on: false } as ViewportEntity);
    expect(strokesIn(paint(d), AXIS_X)).toHaveLength(0);
  });
});

describe("two windows on one sheet", () => {
  test("only the ACTIVE one gets a lattice", () => {
    // ⚠ The simultaneity claim, and the reason the fixture needs a second
    // window: with one, "the active window" and "a window" are the same thing.
    const { d, vp } = sheet();
    const other: ViewportEntity = {
      id: d.nextId(), layerId: "0", ...DEFAULT_APPEARANCE,
      ...makeViewportFields(pt(30, 9), 16, 12, { target: pt(200, 140), scale: 0.25 }),
    };
    d.add(other);
    d.activateViewport(vp.id);

    const axes = strokesIn(paint(d), AXIS_X);
    expect(axes).toHaveLength(1);
    // And it is the one that was activated: the two windows are 18 paper units
    // apart, so the clip each grid landed in is decidable from its own x.
    const axisY = axes[0].args[1];
    expect(axisY).toBeCloseTo(504.5, 6);
  });
});
