import { place, type Point3 } from "../geometry/plane";
import type { Point } from "../geometry/vec";
import {
  DEFAULT_GRID,
  gridLevelForScale,
  type GridColors,
  type GridParts,
  type GridStyle,
} from "../render/grid";
import { fromUcs, ucsPlane, ucsPlaneElevation, WORLD_UCS, type Ucs } from "../scene/ucs";
import { rgbOf } from "./wireframe";

/**
 * The 3D pane's grid (spec.md §16.3, §16.5, §16.6, and §2.3 for the settings).
 *
 * ⚠ **§16.3 AND §16.6 BOTH SAY "THE GRID IS DRAWN ON [THE CONSTRUCTION PLANE]",
 * AND THE 3D PANE DREW NO GRID AT ALL.** Not a faint one, not a wrong one —
 * there was no `GridHelper`, no `drawGrid` call, and nothing in the scene but
 * the ViewCube over an empty background. The clause was true of the 2D pane and
 * of nothing else, which is the "a requirement met on one of its two surfaces is
 * half met" shape again.
 *
 * **This is geometry for the SCENE, not for the chrome canvas**, and the reason
 * is the one thing that decides where a 3D grid lives: the chrome layer sits
 * OVER the WebGL canvas (that is what makes it right for a snap marker), so a
 * grid drawn there would paint across the solids it is supposed to lie under.
 * A grid is not a marker; it is the floor.
 *
 * **A PURE function returning line segments**, so the part of this that can be
 * wrong is testable without WebGL, a DOM or React — the same split §16.6's
 * projector and ray already use, and the note that goes with them: *the
 * untestable part of a pane is smaller than the pane.*
 */

/** A grid ready to hand to a `LineSegments`: xyz pairs, and a colour per vertex. */
export interface Grid3D {
  /** `[x, y, z, x, y, z, …]` — two vertices per segment. */
  positions: Float32Array;
  /** `[r, g, b, …]`, 0..1, one triple per vertex. Carries the fade. */
  colors: Float32Array;
}

export interface Grid3DRequest {
  /** Screen pixels per world unit, so §2.3's interval rule can be reused. */
  scale: number;
  /** Half-width of the lattice, in world units, measured from `center`. */
  extent: number;
  /**
   * Where the lattice has faded to nothing — the radius of what is being LOOKED
   * AT, not how far the lattice is built.
   *
   * ⚠ **THESE TWO ARE DIFFERENT NUMBERS AND CONFLATING THEM IS WHY THE FIRST
   * VERSION WAS UNREADABLE.** The lattice has to be built well beyond the view
   * so it still fills the frame when the camera looks along the plane; the fade
   * has to COMPLETE inside the view or it never visibly happens. Built to three
   * half-heights and faded over three half-heights, the strongest fade anywhere
   * on screen is `(1/3)² ≈ 0.11` — which is no fade, and gives the uniform mesh
   * that reads as a wall.
   */
  fadeRadius: number;
  /** Where the lattice is centred — the camera's target, in UCS coordinates. */
  center: Point;
  ucs?: Ucs;
  /** §16.8's current elevation, above the frame's own plane. */
  elevation?: number;
  colors: GridColors;
  /**
   * The pane's background.
   *
   * ⚠ **A PARAMETER, not a theme lookup**, which is a rule this project has
   * already written down once: the fade below works by moving a line's colour
   * TOWARDS the surface it is drawn on, and a module that looked the surface up
   * itself would be wrong the moment it is drawn on a different one.
   */
  background: string;
  style?: GridStyle;
  parts?: GridParts;
}

/**
 * ⚠ **`rgbOf` is REUSED rather than re-written**, and it was a second copy of
 * this rule before that: `wireframe.ts` has parsed `#rgb`/`#rrggbb` for this
 * pane since it was built, including the decision that an unparseable colour
 * comes back WHITE so it reads as "wrong color" instead of "missing geometry".
 * Two parsers would eventually disagree about a malformed token.
 */

const mix = (
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/**
 * How far a point is into the fade, 0 at the centre and 1 at the rim.
 *
 * ⚠ **THE FADE IS THE READABILITY FIX, and it is not decoration.** An unfaded
 * lattice drawn to a hard edge is exactly what makes a 3D grid unreadable: seen
 * at a grazing angle the far rows converge until they are a solid field, and the
 * eye cannot tell the floor from the model standing on it. Fading radially means
 * the grid is legible where the drafter is working and dissolves before it can
 * turn into a wall.
 *
 * SQUARED, so the middle stays at full strength and the fall-off happens in the
 * outer half. Linear fades the lines a drafter is actually measuring against.
 */
const fadeAt = (d: number, extent: number): number => {
  if (extent <= 0) return 1;
  const t = Math.min(1, Math.max(0, d / extent));
  return t * t;
};

/** Values `v` where the lattice has a line, within ±extent of `c`. */
function ticks(c: number, extent: number, interval: number): number[] {
  // ⚠ NOT load-bearing, and a mutation deleting it survives — the count guard
  // below subsumes every case it catches: a zero interval makes `count`
  // infinite, a negative one makes it negative so the loop never runs, and a NaN
  // one fails `isFinite`. It stays as an early-out that says what it means, and
  // because the guard below is about a RUNAWAY LOOP rather than about a
  // nonsensical interval — if that one is ever retuned, this is the one that
  // still refuses a spacing of zero.
  if (!(interval > 0) || !Number.isFinite(interval)) return [];
  const count = Math.floor((2 * extent) / interval);
  // The same runaway guard `linesIn` carries in the 2D grid, for the same reason.
  if (!Number.isFinite(count) || count > 4000) return [];
  const start = Math.ceil((c - extent) / interval) * interval;
  const out: number[] = [];
  for (let i = 0; i <= count; i++) out.push(start + i * interval);
  return out;
}

/**
 * Build the construction plane's lattice and axes as world-space segments.
 *
 * **The SETTINGS are §2.3's, deliberately and without a second surface.**
 * Spacing, the major interval, the density floor, the LIMITS rectangle and the
 * lattice/axes toggles all come from the same `GridStyle` and `GridParts` the 2D
 * pane uses, so `GRIDUNIT`, `LIMITS` and the F7/F-key toggles govern both panes
 * and there is nothing new to learn or to keep in step. §11.1's rule about a
 * settings surface never being the only way to change something is satisfied by
 * the commands that already exist.
 */
export function grid3d(req: Grid3DRequest): Grid3D {
  const {
    scale,
    extent,
    fadeRadius,
    center,
    ucs = WORLD_UCS,
    elevation = 0,
    colors,
    background,
    style = DEFAULT_GRID,
    parts = { lattice: true, axes: true },
  } = req;

  const empty: Grid3D = { positions: new Float32Array(0), colors: new Float32Array(0) };
  if (!parts.lattice && !parts.axes) return empty;
  if (!(extent > 0) || !Number.isFinite(extent)) return empty;
  if (!(fadeRadius > 0) || !Number.isFinite(fadeRadius)) return empty;

  const level = gridLevelForScale(scale, style);
  const frame = ucsPlane(ucs);
  const height = ucsPlaneElevation(ucs) + elevation;
  const bg = rgbOf(background);
  const minorBase = rgbOf(colors.minor);
  const majorBase = rgbOf(colors.major);

  const pos: number[] = [];
  const col: number[] = [];

  /** A UCS point onto the construction plane, in world coordinates. */
  const world = (u: number, v: number): Point3 =>
    place(fromUcs(ucs, { x: u, y: v }), frame, height);

  /**
   * ⚠ **The LIMITS test is in WORLD coordinates**, because §2.3 stores the
   * rectangle there and says why: a site boundary is a fact about the drawing
   * and must not move when the frame turns. Testing it in UCS coordinates would
   * make rotating the UCS drag the site boundary around with it.
   */
  const withinLimits = (w: Point3): boolean => {
    const l = style.limits;
    if (!l) return true;
    return w.x >= l.minX && w.x <= l.maxX && w.y >= l.minY && w.y <= l.maxY;
  };

  const seg = (a: Point3, b: Point3, base: [number, number, number], da: number, db: number) => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
    const ca = mix(base, bg, fadeAt(da, fadeRadius));
    const cb = mix(base, bg, fadeAt(db, fadeRadius));
    col.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2]);
  };

  if (parts.lattice) {
    // Minor lines carry §2.3's own level fade as well as the radial one, so a
    // level change telescopes instead of popping — the 2D rule, reused whole.
    const minorCol = mix(minorBase, bg, 1 - level.minorAlpha);

    for (const [interval, base] of [
      [level.minor, minorCol],
      [level.major, majorBase],
    ] as const) {
      if (interval === level.minor && level.minorAlpha <= 0) continue;
      for (const u of ticks(center.x, extent, interval)) {
        // A minor tick that is also a major one is drawn only as the major.
        if (interval === level.minor && isMultiple(u, level.major)) continue;
        emitSpan(u, true, base);
      }
      for (const v of ticks(center.y, extent, interval)) {
        if (interval === level.minor && isMultiple(v, level.major)) continue;
        emitSpan(v, false, base);
      }
    }
  }

  /**
   * One lattice line, split into spans so the radial fade varies ALONG it and so
   * §2.3's limits can cut it. A single segment end to end would take one colour
   * per end and cross the limits rectangle regardless.
   */
  function emitSpan(at: number, alongU: boolean, base: [number, number, number]): void {
    const step = (2 * extent) / SPAN_STEPS;
    for (let i = 0; i < SPAN_STEPS; i++) {
      const t0 = center[alongU ? "y" : "x"] - extent + i * step;
      const t1 = t0 + step;
      const a = alongU ? world(at, t0) : world(t0, at);
      const b = alongU ? world(at, t1) : world(t1, at);
      if (!withinLimits(a) || !withinLimits(b)) continue;
      const c = center;
      const da = Math.hypot(alongU ? at - c.x : t0 - c.x, alongU ? t0 - c.y : at - c.y);
      const db = Math.hypot(alongU ? at - c.x : t1 - c.x, alongU ? t1 - c.y : at - c.y);
      seg(a, b, base, da, db);
    }
  }

  if (parts.axes) {
    /**
     * ⚠ **THE AXES ARE WHERE "different colors" EARNS ITS KEEP**, and the Z one
     * is the whole point: the 2D pane is a fixed top view, so it can draw X and Y
     * and can never draw Z at all. In a 3D pane the vertical axis is the cue that
     * tells you which way is up before you have orbited — and it is drawn in the
     * `--grid-axis-z` token that has existed, unused by this pane, all along.
     *
     * Axes are NOT faded to nothing and NOT clipped by the limits rectangle:
     * §2.3 already decided that half, and for the reason it gives — the lattice
     * measures and is confined, the axes say where the frame's origin is, and an
     * axis stopping at a site boundary would claim the frame stops there.
     */
    const axisSpan = extent;
    const o = world(0, 0);
    const ax = world(axisSpan, 0);
    const axm = world(-axisSpan, 0);
    const ay = world(0, axisSpan);
    const aym = world(0, -axisSpan);
    const zEnd = place(fromUcs(ucs, { x: 0, y: 0 }), frame, height + axisSpan);
    const zEndm = place(fromUcs(ucs, { x: 0, y: 0 }), frame, height - axisSpan);

    const axisColor = (hex: string) => rgbOf(hex);
    // Half the fade the lattice gets, so an axis stays readable to its end
    // without becoming the brightest thing on screen.
    const AXIS_FADE = 0.5;
    const axisSeg = (a: Point3, b: Point3, hex: string) => {
      const base = axisColor(hex);
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
      const near = mix(base, bg, 0);
      const far = mix(base, bg, AXIS_FADE);
      col.push(near[0], near[1], near[2], far[0], far[1], far[2]);
    };

    axisSeg(o, ax, colors.axisX);
    axisSeg(o, axm, colors.axisX);
    axisSeg(o, ay, colors.axisY);
    axisSeg(o, aym, colors.axisY);
    axisSeg(o, zEnd, colors.axisZ);
    axisSeg(o, zEndm, colors.axisZ);
  }

  return { positions: new Float32Array(pos), colors: new Float32Array(col) };
}

/**
 * How many pieces a lattice line is cut into.
 *
 * The fade is per VERTEX, so a line drawn as one segment could only fade from
 * one end to the other — which is not what a radial fade looks like. Sixteen is
 * enough that the gradient reads as smooth and small enough that the whole grid
 * stays a few thousand segments.
 */
const SPAN_STEPS = 16;

/** Is `v` a multiple of `interval`, within floating-point reach? */
function isMultiple(v: number, interval: number): boolean {
  if (!(interval > 0)) return false;
  const r = Math.abs(v / interval);
  return Math.abs(r - Math.round(r)) < 1e-6;
}
