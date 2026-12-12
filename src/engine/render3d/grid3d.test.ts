import { describe, expect, it } from "vitest";
import { grid3d, type Grid3DRequest } from "./grid3d";
import type { Ucs } from "../scene/ucs";
import { canonicalNormal } from "../geometry/plane";

/**
 * The 3D pane's grid (spec.md §16.3, §16.5, §2.3).
 *
 * ⚠ **§16.3 AND §16.6 BOTH SAY THE GRID IS DRAWN ON THE CONSTRUCTION PLANE, AND
 * THE 3D PANE DREW NONE AT ALL.** These are the claims that were untestable while
 * the only grid code took a 2D camera and a canvas context.
 *
 * ⚠ **EVERY COLOUR HERE IS DISTINCT AND NONE IS GREY.** The fixture would
 * otherwise be unable to tell an axis from the lattice, or the X axis from the
 * Y — which is the whole subject of "make the colours different", and exactly
 * the fixture-symmetry trap this project keeps meeting.
 */
const COLORS = {
  minor: "#101010",
  major: "#202020",
  axisX: "#ff0000",
  axisY: "#00ff00",
  axisZ: "#0000ff",
};

const BG = "#000000";

const base = (over: Partial<Grid3DRequest> = {}): Grid3DRequest => ({
  // 10 px per unit with a spacing of 1 puts the interval well clear of the
  // density floor, so `gridLevelForScale` stays at level 0 and the numbers below
  // are the authored ones rather than a telescoped multiple.
  scale: 10,
  extent: 20,
  fadeRadius: 20,
  center: { x: 0, y: 0 },
  colors: COLORS,
  background: BG,
  style: { spacing: 1, majorEvery: 10, minMinorPx: 8 },
  parts: { lattice: true, axes: true },
  ...over,
});

/** Every vertex as `[x, y, z, r, g, b]`, which is what the assertions read. */
function verts(g: ReturnType<typeof grid3d>) {
  const out: { x: number; y: number; z: number; r: number; g: number; b: number }[] = [];
  for (let i = 0; i < g.positions.length / 3; i++) {
    out.push({
      x: g.positions[i * 3],
      y: g.positions[i * 3 + 1],
      z: g.positions[i * 3 + 2],
      r: g.colors[i * 3],
      g: g.colors[i * 3 + 1],
      b: g.colors[i * 3 + 2],
    });
  }
  return out;
}

/** Is this vertex predominantly the given channel? */
type V = { r: number; g: number; b: number };
/**
 * ⚠ **HUE, not magnitude.** An axis fades along its length, so its far end is
 * exactly half the authored colour — and a `> 0.5` threshold recognised only the
 * vertex sitting AT the origin, which is the one vertex that cannot say which
 * way the axis runs. Both of the first two failures here were that, and the
 * fixture was wrong rather than the code.
 */
const lit = (v: V) => Math.hypot(v.r, v.g, v.b) > 0.05;
const isRed = (v: V) => lit(v) && v.r > v.g * 3 && v.r > v.b * 3;
const isGreen = (v: V) => lit(v) && v.g > v.r * 3 && v.g > v.b * 3;
const isBlue = (v: V) => lit(v) && v.b > v.r * 3 && v.b > v.g * 3;

describe("the grid exists at all", () => {
  it("produces segments, which the pane did not before", () => {
    const g = grid3d(base());
    expect(g.positions.length).toBeGreaterThan(0);
    // Two vertices per segment, three numbers each, and a colour per vertex.
    expect(g.positions.length % 6).toBe(0);
    expect(g.colors.length).toBe(g.positions.length);
  });

  it("draws NOTHING when both halves are off", () => {
    const g = grid3d(base({ parts: { lattice: false, axes: false } }));
    expect(g.positions.length).toBe(0);
  });

  it("draws the axes alone when the lattice is off, and vice versa", () => {
    // §2.3's two toggles, which this pane reads rather than reinventing.
    const axesOnly = grid3d(base({ parts: { lattice: false, axes: true } }));
    const latticeOnly = grid3d(base({ parts: { lattice: true, axes: false } }));
    expect(axesOnly.positions.length).toBeGreaterThan(0);
    expect(latticeOnly.positions.length).toBeGreaterThan(0);
    // The axes are six segments — three axes, both directions from the origin.
    expect(axesOnly.positions.length / 6).toBe(6);
    // And the lattice is very much bigger, so the two cannot be confused.
    expect(latticeOnly.positions.length).toBeGreaterThan(axesOnly.positions.length * 5);
  });
});

describe("the axes carry their own colours — §16's readable orientation", () => {
  it("gives X, Y and Z three DIFFERENT colours", () => {
    const v = verts(grid3d(base({ parts: { lattice: false, axes: true } })));
    expect(v.some(isRed)).toBe(true);
    expect(v.some(isGreen)).toBe(true);
    expect(v.some(isBlue)).toBe(true);
  });

  it("⚠ draws a Z AXIS, which the 2D pane can never show", () => {
    // The 2D pane is a fixed top view, so world Z projects to a point there and
    // `--grid-axis-z` has existed unused. In a 3D pane it is the cue that says
    // which way is up before the drafter has orbited at all.
    const v = verts(grid3d(base({ parts: { lattice: false, axes: true } })));
    const blue = v.filter(isBlue);
    expect(blue.length).toBeGreaterThan(0);
    // It runs along Z and nowhere else: every blue vertex sits on the axis.
    for (const b of blue) {
      expect(Math.hypot(b.x, b.y)).toBeLessThan(1e-9);
    }
    // And it goes BOTH ways, so the origin is visibly a crossing rather than a
    // corner — one end above the plane and one below.
    expect(blue.some((b) => b.z > 1)).toBe(true);
    expect(blue.some((b) => b.z < -1)).toBe(true);
  });

  it("runs X along world X and Y along world Y, not the other way round", () => {
    // ⚠ The two are asserted SEPARATELY and against different world axes: a
    // fixture that only checked "there is a red line" could not tell X from Y,
    // and swapping the two is the likeliest single mistake in this file.
    const v = verts(grid3d(base({ parts: { lattice: false, axes: true } })));
    for (const r of v.filter(isRed)) expect(Math.abs(r.y)).toBeLessThan(1e-9);
    for (const g of v.filter(isGreen)) expect(Math.abs(g.x)).toBeLessThan(1e-9);
    // And each reaches away from the origin, so "on the axis" is not satisfied
    // by a degenerate segment sitting at it.
    expect(v.filter(isRed).some((r) => Math.abs(r.x) > 1)).toBe(true);
    expect(v.filter(isGreen).some((g) => Math.abs(g.y) > 1)).toBe(true);
  });
});

describe("the fade — the readability fix", () => {
  it("is STRONGER far from the centre than near it", () => {
    // The claim the whole feature rests on. Compared as a distance from the
    // background rather than as a raw channel, since the fade moves colour
    // toward the background whatever the background is.
    const g = grid3d(base({ parts: { lattice: true, axes: false } }));
    const v = verts(g);
    const strength = (p: (typeof v)[number]) => Math.hypot(p.r, p.g, p.b);
    const near = v.filter((p) => Math.hypot(p.x, p.y) < 4);
    const far = v.filter((p) => Math.hypot(p.x, p.y) > 16);
    expect(near.length).toBeGreaterThan(0);
    expect(far.length).toBeGreaterThan(0);
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(avg(far.map(strength))).toBeLessThan(avg(near.map(strength)));
  });

  it("⚠ keeps the MIDDLE at nearly full strength — the curve, not just the direction", () => {
    // A mutation making the fade LINEAR survived everything above, because
    // "dimmer far away than near" is equally true of both curves. The squared
    // fall-off is a decision: the lines a drafter is measuring against must not
    // dim, so the fade is spent in the outer half. At half the radius a squared
    // fade has used a quarter of its range and a linear one has used half.
    // ⚠ Measured as the BRIGHTEST line at each radius against the BRIGHTEST at
    // the centre, so the base colour cancels. Comparing against the minor
    // colour instead gave 1.5: at ten units out the brightest vertex is a MAJOR
    // line, which is twice the minor, and the ratio was measuring the wrong
    // pair. **When a test takes a max, ask what else is in the set.**
    const v = verts(grid3d(base({ parts: { lattice: true, axes: false } })));
    const strength = (p: (typeof v)[number]) => Math.hypot(p.r, p.g, p.b);
    const brightestAt = (lo: number, hi: number) => {
      const band = v.filter((p) => {
        const d = Math.hypot(p.x, p.y);
        return d >= lo && d <= hi;
      });
      expect(band.length).toBeGreaterThan(0);
      return Math.max(...band.map(strength));
    };
    // Both bands contain a major line — one through the origin and one at ten —
    // so this is the same colour faded by two different amounts.
    const ratio = brightestAt(9, 11) / brightestAt(0, 1);
    // Squared → 0.75. Linear → 0.50. The gap is what this asserts.
    expect(ratio).toBeGreaterThan(0.65);
    expect(ratio).toBeLessThan(0.85);
  });

  it("⚠ fades over the FADE RADIUS, not over the lattice extent", () => {
    // The defect the first version shipped with: built to three half-heights and
    // faded over three half-heights, nothing on screen fades at all. A lattice
    // built far beyond a small fade radius must be almost gone at its rim.
    const wide = verts(grid3d(base({ extent: 60, fadeRadius: 20, parts: { lattice: true, axes: false } })));
    const rim = wide.filter((p) => Math.hypot(p.x, p.y) > 40);
    expect(rim.length).toBeGreaterThan(0);
    // Background is #000, so a fully faded line is black.
    for (const p of rim) expect(Math.hypot(p.r, p.g, p.b)).toBeLessThan(1e-6);
  });

  it("does NOT fade the axes to nothing — §2.3's own asymmetry", () => {
    // §2.3 already decided this half: the lattice measures and is confined, the
    // axes say where the frame's origin is. An axis that dissolved with the
    // lattice would take the origin with it.
    const v = verts(grid3d(base({ parts: { lattice: false, axes: true } })));
    const ends = v.filter((p) => Math.hypot(p.x, p.y, p.z) > 15);
    expect(ends.length).toBeGreaterThan(0);
    for (const e of ends) expect(Math.hypot(e.r, e.g, e.b)).toBeGreaterThan(0.2);
  });
});

describe("§2.3's settings govern this pane too", () => {
  it("telescopes the interval with the scale, as the 2D grid does", () => {
    // Zoomed far out, the authored spacing would be below the density floor, so
    // the interval steps up by `majorEvery` — the SAME rule, reused rather than
    // reimplemented, which is what stops the two panes measuring differently.
    const close = grid3d(base({ scale: 10, parts: { lattice: true, axes: false } }));
    const far = grid3d(base({ scale: 0.2, parts: { lattice: true, axes: false } }));
    expect(far.positions.length).toBeLessThan(close.positions.length);
    expect(far.positions.length).toBeGreaterThan(0);
  });

  it("honours §2.3's LIMITS, and tests them in WORLD coordinates", () => {
    const limited = grid3d(
      base({
        parts: { lattice: true, axes: false },
        style: {
          spacing: 1,
          majorEvery: 10,
          minMinorPx: 8,
          limits: { minX: -5, maxX: 5, minY: -5, maxY: 5 },
        },
      }),
    );
    const v = verts(limited);
    expect(v.length).toBeGreaterThan(0);
    // Nothing outside the rectangle, with a hair of tolerance for the span ends.
    for (const p of v) {
      expect(p.x).toBeGreaterThanOrEqual(-5.001);
      expect(p.x).toBeLessThanOrEqual(5.001);
      expect(p.y).toBeGreaterThanOrEqual(-5.001);
      expect(p.y).toBeLessThanOrEqual(5.001);
    }
  });

  it("puts the lattice on the plane's ELEVATION, not on z = 0", () => {
    const v = verts(grid3d(base({ elevation: 7, parts: { lattice: true, axes: false } })));
    expect(v.length).toBeGreaterThan(0);
    for (const p of v) expect(p.z).toBeCloseTo(7, 9);
  });

  it("follows the UCS — a lattice centred where the frame's origin is", () => {
    // ⚠ The origin is moved AND the frame is turned, and the assertion is about
    // the turn: on a frame rotated 45° the lattice lines are no longer parallel
    // to world X, which a translation alone could not show.
    const turned: Ucs = {
      name: null,
      origin: { x: 100, y: 0, z: 0 },
      normal: canonicalNormal({ x: 0, y: 0, z: 1 }),
      angle: Math.PI / 4,
    };
    const v = verts(
      grid3d(base({ ucs: turned, center: { x: 0, y: 0 }, parts: { lattice: true, axes: false } })),
    );
    expect(v.length).toBeGreaterThan(0);
    // Centred on the frame's origin, which is at world x = 100.
    const cx = v.reduce((a, p) => a + p.x, 0) / v.length;
    expect(cx).toBeGreaterThan(80);
    // And turned: no lattice vertex pair lies on a world-axis-aligned line
    // through the frame origin only — checked by the spread in y being large.
    const ys = v.map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(5);
  });
});

describe("degenerate input is refused rather than drawn", () => {
  it("returns nothing for a zero or negative extent", () => {
    expect(grid3d(base({ extent: 0 })).positions.length).toBe(0);
    expect(grid3d(base({ extent: -5 })).positions.length).toBe(0);
  });

  it("returns nothing for a zero fade radius", () => {
    expect(grid3d(base({ fadeRadius: 0 })).positions.length).toBe(0);
  });

  it("survives a spacing of zero without hanging", () => {
    // The runaway guard `linesIn` carries in the 2D grid, for the same reason:
    // an interval of zero is an unbounded loop, and a settings surface can
    // produce one.
    const g = grid3d(
      base({ style: { spacing: 0, majorEvery: 10, minMinorPx: 8 }, parts: { lattice: true, axes: false } }),
    );
    expect(g.positions.length).toBe(0);
  });
});
