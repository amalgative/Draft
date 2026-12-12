import { describe, expect, it } from "vitest";
import { activeLimits, drawGrid, zAxisPlanDirection, type GridColors } from "./grid";
import { rotatedAboutX, rotatedAboutZ, WORLD_UCS, type Ucs } from "../scene/ucs";
import type { CameraState } from "../viewport/camera";

/**
 * The grid's two halves (spec.md §2.3).
 *
 * The grid is canvas code and the engine is headless, so this drives it against
 * a RECORDING context: a stub that remembers the colour of every stroke. That is
 * enough to answer the only questions worth asking here — which parts were
 * drawn, and which were not — because each part strokes in a colour of its own.
 * Anything finer would be testing the canvas API rather than the decision.
 */
const COLORS: GridColors = {
  minor: "MINOR",
  major: "MAJOR",
  axisX: "AXIS-X",
  axisY: "AXIS-Y",
  axisZ: "AXIS-Z",
};

/** Records the `strokeStyle` in force at each `stroke()`, and nothing else. */
function recorder() {
  const strokes: string[] = [];
  const ctx = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    scale() {},
    translate() {},
    transform() {},
    setLineDash() {},
    stroke() {
      strokes.push(String(ctx.strokeStyle));
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, strokes };
}

/**
 * The world origin at the centre of a 400 × 300 pane.
 *
 * On screen, deliberately: the world path draws its axes only when the origin
 * falls inside the viewport, which is correct — an axis line off the edge is a
 * line nobody can see — and a camera looking somewhere else would have made
 * every axis assertion below pass by accident.
 */
const CAM: CameraState = { scale: 10, offsetX: 200, offsetY: 150 };

function drawn(ucs: Ucs, parts: { lattice: boolean; axes: boolean }): Set<string> {
  const { ctx, strokes } = recorder();
  drawGrid(ctx, CAM, 400, 300, COLORS, { spacing: 1, majorEvery: 10, minMinorPx: 8 }, ucs, 0, parts);
  return new Set(strokes);
}

describe("the lattice and the axes are independent", () => {
  for (const [name, ucs] of [
    ["the world frame", WORLD_UCS],
    ["a rotated frame", rotatedAboutZ(WORLD_UCS, 0.7)],
    ["a tilted frame", rotatedAboutX(WORLD_UCS, Math.PI / 3)],
  ] as const) {
    describe(name, () => {
      it("draws both when both are on", () => {
        const s = drawn(ucs, { lattice: true, axes: true });
        expect(s.has("MAJOR")).toBe(true);
        expect(s.has("AXIS-X")).toBe(true);
      });

      it("draws the AXES with the lattice off", () => {
        // The case the feature exists for: on a dense drawing the lattice is the
        // first thing a drafter turns off, and the axes are exactly what they
        // still want — where the frame's origin is and which way it faces.
        const s = drawn(ucs, { lattice: false, axes: true });
        expect(s.has("MINOR")).toBe(false);
        expect(s.has("MAJOR")).toBe(false);
        expect(s.has("AXIS-X")).toBe(true);
        expect(s.has("AXIS-Y")).toBe(true);
      });

      it("draws the LATTICE with the axes off", () => {
        const s = drawn(ucs, { lattice: true, axes: false });
        expect(s.has("MAJOR")).toBe(true);
        expect(s.has("AXIS-X")).toBe(false);
        expect(s.has("AXIS-Y")).toBe(false);
        expect(s.has("AXIS-Z")).toBe(false);
      });

      it("draws NOTHING with both off", () => {
        expect(drawn(ucs, { lattice: false, axes: false }).size).toBe(0);
      });
    });
  }
});

describe("the third axis line", () => {
  it("is drawn only for a TILTED frame", () => {
    // On the plan the frame's Z points at the viewer and projects to a point,
    // so there is no line — and a merely ROTATED frame is still on the plan,
    // which is the case that separates "not the world" from "tilted".
    expect(drawn(WORLD_UCS, { lattice: true, axes: true }).has("AXIS-Z")).toBe(false);
    expect(drawn(rotatedAboutZ(WORLD_UCS, 0.7), { lattice: true, axes: true }).has("AXIS-Z")).toBe(
      false,
    );
    expect(
      drawn(rotatedAboutX(WORLD_UCS, Math.PI / 3), { lattice: true, axes: true }).has("AXIS-Z"),
    ).toBe(true);
  });

  it("goes away with the axes, not with the lattice", () => {
    const tilted = rotatedAboutX(WORLD_UCS, Math.PI / 3);
    expect(drawn(tilted, { lattice: false, axes: true }).has("AXIS-Z")).toBe(true);
    expect(drawn(tilted, { lattice: true, axes: false }).has("AXIS-Z")).toBe(false);
  });

  it("points the way the plane leans, as a unit direction", () => {
    expect(zAxisPlanDirection(WORLD_UCS)).toBeNull();
    const dir = zAxisPlanDirection(rotatedAboutX(WORLD_UCS, Math.PI / 3))!;
    expect(Math.hypot(dir.x, dir.y)).toBeCloseTo(1, 12);
    // Tilting about X leans the normal toward −Y, so the line runs north–south.
    expect(Math.abs(dir.x)).toBeLessThan(1e-12);
  });
});

/**
 * §2.3's GRID LIMITS — confine the LATTICE to a rectangle, and not the axes.
 *
 * The recorder above answers "which parts were drawn"; this one has to answer
 * "was this stroke inside the clip", which is the whole decision and is a fact
 * about NESTING rather than about colour. It tracks save/restore depth and
 * whether a clip is in force at each stroke.
 *
 * ⚠ **The axes being OUTSIDE the clip is the assertion that matters.** §2.3
 * makes the lattice and the axes separate toggles because they answer different
 * questions: the lattice measures, so confining it to the site is the point,
 * while the axes say where the frame's origin is — and one stopping at a site
 * boundary would say the frame stops there. A clip drawn round both would look
 * almost right and be wrong about the thing the feature is for.
 */
function clipRecorder() {
  const strokes: { color: string; clipped: boolean }[] = [];
  const clipPaths: [number, number][][] = [];
  let path: [number, number][] = [];
  let clipped = false;
  const stack: boolean[] = [];
  const ctx = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    save() {
      stack.push(clipped);
    },
    restore() {
      clipped = stack.pop() ?? false;
    },
    beginPath() {
      path = [];
    },
    closePath() {},
    moveTo(x: number, y: number) {
      path.push([x, y]);
    },
    lineTo(x: number, y: number) {
      path.push([x, y]);
    },
    clip() {
      clipPaths.push(path);
      clipped = true;
    },
    scale() {},
    translate() {},
    transform() {},
    setLineDash() {},
    stroke() {
      strokes.push({ color: String(ctx.strokeStyle), clipped });
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, strokes, clipPaths };
}

const LIMITS = { minX: -5, minY: -2, maxX: 8, maxY: 6 };

function withLimits(
  limits: typeof LIMITS | undefined,
  extra: { isometric?: boolean } = {},
  ucs: Ucs = WORLD_UCS,
) {
  const r = clipRecorder();
  drawGrid(
    r.ctx,
    CAM,
    400,
    300,
    COLORS,
    { spacing: 1, majorEvery: 10, minMinorPx: 8, limits, ...extra },
    ucs,
    0,
    { lattice: true, axes: true },
  );
  return r;
}

const LATTICE = new Set(["MINOR", "MAJOR"]);
const AXES = new Set(["AXIS-X", "AXIS-Y"]);

describe("§2.3's grid limits", () => {
  it("clips the LATTICE and leaves the AXES unclipped", () => {
    const { strokes, clipPaths } = withLimits(LIMITS);
    expect(clipPaths).toHaveLength(1);

    const lattice = strokes.filter((s) => LATTICE.has(s.color));
    const axes = strokes.filter((s) => AXES.has(s.color));
    // The vacuity guard: neither claim below means anything if a part never drew.
    expect(lattice.length, "no lattice was drawn — the fixture proves nothing").toBeGreaterThan(0);
    expect(axes.length, "no axes were drawn — the fixture proves nothing").toBeGreaterThan(0);

    expect(lattice.every((s) => s.clipped)).toBe(true);
    expect(axes.some((s) => s.clipped)).toBe(false);
  });

  it("clips to the four projected CORNERS, not to a screen-aligned box", () => {
    const { clipPaths } = withLimits(LIMITS);
    // Screen y grows downward, so maxY maps to the SMALLER y. Writing the
    // expectation out by hand rather than through the projector is deliberate:
    // reusing `worldToScreen` here would pass even if the corners were paired
    // wrongly, since both sides would make the same mistake.
    expect(clipPaths[0]).toEqual([
      [200 + -5 * 10, 150 - -2 * 10],
      [200 + 8 * 10, 150 - -2 * 10],
      [200 + 8 * 10, 150 - 6 * 10],
      [200 + -5 * 10, 150 - 6 * 10],
    ]);
  });

  it("clips NOTHING when no limits are given", () => {
    // The other half of the first test, and what says `limits` is a feature
    // rather than something the grid always did.
    const { strokes, clipPaths } = withLimits(undefined);
    expect(clipPaths).toHaveLength(0);
    expect(strokes.every((s) => !s.clipped)).toBe(true);
    expect(strokes.length).toBeGreaterThan(0);
  });

  it("clips the ROTATED lattice too, in screen space and before its transform", () => {
    // ⚠ The rotated path installs a canvas transform of its own. The clip is set
    // BEFORE it, in screen space, which is what lets one function serve all three
    // lattices — a canvas clip is resolved against the transform in force when
    // `clip()` is called and does not move afterwards.
    const { strokes, clipPaths } = withLimits(LIMITS, {}, rotatedAboutZ(WORLD_UCS, 0.7));
    expect(clipPaths).toHaveLength(1);
    // Screen coordinates, so the SAME rectangle as the world case: a limits
    // rectangle is in world coordinates and does not turn with the frame.
    expect(clipPaths[0]).toEqual([
      [150, 170],
      [280, 170],
      [280, 90],
      [150, 90],
    ]);
    const lattice = strokes.filter((s) => LATTICE.has(s.color));
    expect(lattice.length).toBeGreaterThan(0);
    expect(lattice.every((s) => s.clipped)).toBe(true);
  });

  it("clips the ISOMETRIC lattice too", () => {
    // The third path, and the one most likely to be missed: it returns early
    // from the dispatch, so a limits check written inside the square-grid branch
    // would leave it alone.
    const { strokes, clipPaths } = withLimits(LIMITS, { isometric: true });
    expect(clipPaths).toHaveLength(1);
    const lattice = strokes.filter((s) => LATTICE.has(s.color));
    expect(lattice.length).toBeGreaterThan(0);
    expect(lattice.every((s) => s.clipped)).toBe(true);
  });

  it("draws NOTHING extra when both parts are off, limits or not", () => {
    const r = clipRecorder();
    drawGrid(
      r.ctx,
      CAM,
      400,
      300,
      COLORS,
      { spacing: 1, majorEvery: 10, minMinorPx: 8, limits: LIMITS },
      WORLD_UCS,
      0,
      { lattice: false, axes: false },
    );
    expect(r.strokes).toEqual([]);
    expect(r.clipPaths).toEqual([]);
  });

  it("does not clip the axes when the LATTICE alone is switched off", () => {
    // ⚠ A drafter with GRID off and AXES on must not pay for a clip that has
    // nothing to confine — and, more to the point, must not have their axes
    // clipped by it.
    const r = clipRecorder();
    drawGrid(
      r.ctx,
      CAM,
      400,
      300,
      COLORS,
      { spacing: 1, majorEvery: 10, minMinorPx: 8, limits: LIMITS },
      WORLD_UCS,
      0,
      { lattice: false, axes: true },
    );
    expect(r.clipPaths).toHaveLength(0);
    expect(r.strokes.length).toBeGreaterThan(0);
    expect(r.strokes.every((s) => !s.clipped)).toBe(true);
  });
});

/**
 * Which limits reach the style — §2.3's three states collapsing to two.
 *
 * ⚠ **This is a function because it was a ternary inside a React component, and
 * a mutation proved nothing could reach it there.** Ignoring `on` leaves a
 * drafter unable to switch limits off: the command reports the change, the
 * drawing holds it, and the grid goes on being clipped. Only a source sweep
 * could have caught that; here it is an ordinary assertion.
 */
describe("activeLimits", () => {
  const RECT = { minX: -5, minY: -2, maxX: 8, maxY: 6 };

  it("passes the rectangle through when limits are ON", () => {
    expect(activeLimits({ ...RECT, on: true })).toEqual(RECT);
  });

  it("passes NOTHING when they are set but switched off", () => {
    expect(activeLimits({ ...RECT, on: false })).toBeUndefined();
  });

  it("passes nothing when none were ever set", () => {
    expect(activeLimits(null)).toBeUndefined();
    expect(activeLimits(undefined)).toBeUndefined();
  });

  it("hands over a PLAIN rectangle, without the flag riding along", () => {
    // ⚠ `GridStyle.limits` is a `Bounds`, and a stray `on` inside it would be a
    // shape the renderer never asked for and every `toEqual` would disagree
    // about — the same reason §6.13's JOIN strips a vertex to a point before
    // handing it to `makeLine`.
    expect(Object.keys(activeLimits({ ...RECT, on: true })!).sort()).toEqual([
      "maxX",
      "maxY",
      "minX",
      "minY",
    ]);
  });
});
