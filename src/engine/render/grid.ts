import {
  type Bounds,
  type CameraState,
  screenToWorld,
  visibleBounds,
  worldToScreen,
} from "../viewport/camera";
import { normalize, type Point } from "../geometry/vec";
import type { GridLimits } from "../scene/drawing";
import { ISO_U, ISO_V } from "../snap/isometric";
import {
  fromUcs,
  isWorldUcs,
  planeToPlan,
  planToPlane,
  toUcs,
  WORLD_UCS,
  type Ucs,
} from "../scene/ucs";

/**
 * The infinite adaptive grid (spec.md §2.3).
 *
 * Only the lines crossing the current view are emitted, and the interval steps
 * up as the user zooms out so the grid never collapses into a solid field.
 * Minor lines fade out as they approach the density floor rather than popping.
 */
export interface GridStyle {
  /** Base world-space spacing at 1:1 — the drawing's nominal minor interval. */
  spacing: number;
  /** Every Nth minor line is a major line. */
  majorEvery: number;
  /** Minor lines stop being drawn below this on-screen spacing, in CSS px. */
  minMinorPx: number;
  /**
   * §2.3's ISOMETRIC lattice — three families of lines at 30°, 150° and 90°.
   *
   * Optional, and absent is the square grid, so every existing caller draws
   * exactly what it drew before. ⚠ It is NOT a rotation: a rotated grid is the
   * UCS (§16.3), and this is a different lattice, which is why §2.3 kept it as
   * an [OPEN] after the rotated half was already built.
   */
  isometric?: boolean;
  /**
   * §2.3's GRID LIMITS — confine the lattice to this rectangle in WORLD
   * coordinates, rather than drawing it to the view edge.
   *
   * Optional, and absent is the infinite grid, so every existing caller draws
   * exactly what it drew before.
   *
   * ⚠ **WORLD coordinates, not UCS.** A site boundary is a fact about the
   * drawing and stays where it was put when the frame turns — which is §16.1's
   * rule for stored geometry, and a limits rectangle is stored geometry that
   * happens not to be an entity. Storing it in the frame would make rotating the
   * UCS silently move the site.
   */
  limits?: Bounds;
}

export const DEFAULT_GRID: GridStyle = { spacing: 1, majorEvery: 10, minMinorPx: 8 };

export interface GridLevel {
  /** World-space interval between minor lines at this level. */
  minor: number;
  /** World-space interval between major lines at this level. */
  major: number;
  /** 0..1 — fade applied to minor lines as they approach the density floor. */
  minorAlpha: number;
}

/**
 * Pick the interval for the current zoom. Steps by powers of `majorEvery` so the
 * major lines of one level become the minor lines of the next — the grid appears
 * to telescope rather than to switch.
 */
export function gridLevel(cam: CameraState, style: GridStyle = DEFAULT_GRID): GridLevel {
  return gridLevelForScale(cam.scale, style);
}

/**
 * The same rule, given only the SCALE — screen pixels per world unit.
 *
 * Extracted for the 3D pane (§16.5), whose camera is a three.js
 * `OrthographicCamera` and has no `CameraState` to hand. ⚠ **A second copy of
 * the telescoping rule is what this avoids**, and it is the thing worth
 * avoiding: if the two panes stepped their intervals differently, the same
 * drawing would measure differently depending on which pane you read it in.
 * The 3D pane derives its scale from the orthographic half-height, and
 * everything below is shared.
 */
export function gridLevelForScale(scale: number, style: GridStyle = DEFAULT_GRID): GridLevel {
  const { spacing, majorEvery, minMinorPx } = style;
  // Smallest power-of-majorEvery multiple of `spacing` whose on-screen interval
  // clears the density floor.
  const needed = minMinorPx / (spacing * scale);
  const steps = needed <= 1 ? 0 : Math.ceil(Math.log(needed) / Math.log(majorEvery));
  const minor = spacing * Math.pow(majorEvery, steps);
  const px = minor * scale;
  // Fade in over the first 2x above the floor so a level change is not a pop.
  const minorAlpha = Math.min(1, Math.max(0, (px - minMinorPx) / minMinorPx));
  return { minor, major: minor * majorEvery, minorAlpha };
}

/** World-space coordinates of the grid lines crossing `view`, at `interval`. */
function linesIn(min: number, max: number, interval: number): number[] {
  const out: number[] = [];
  const start = Math.ceil(min / interval) * interval;
  // Guard against a pathological interval producing an unbounded loop.
  const count = Math.floor((max - start) / interval);
  if (!Number.isFinite(count) || count > 10_000) return out;
  for (let i = 0; i <= count; i++) out.push(start + i * interval);
  return out;
}

export interface GridColors {
  minor: string;
  major: string;
  axisX: string;
  axisY: string;
  axisZ: string;
}

/**
 * Which halves of §2.3's grid to draw.
 *
 * The LATTICE and the AXES are separate toggles because they answer different
 * questions and are wanted at different times: the lattice is a measuring aid a
 * drafter turns off the moment it competes with the drawing, while the axes say
 * where the current frame's origin is and which way it faces — which is worth
 * keeping precisely when the lattice is not.
 */
export interface GridParts {
  lattice: boolean;
  axes: boolean;
}

const BOTH: GridParts = { lattice: true, axes: true };

/**
 * The plan direction of the current frame's Z axis, or null when it has none.
 *
 * The 2D pane is a top view (§16.1), so a frame standing on the plan has its Z
 * pointing at the viewer: it projects to a point, and there is no line to draw.
 * A TILTED frame's Z leans, and the direction it leans in is what tells a
 * drafter at a glance which way their construction plane faces.
 *
 * Returned as a direction rather than drawn here so the decision — is there a
 * third axis, and where does it point — can be checked without a canvas.
 */
export function zAxisPlanDirection(u: Ucs): Point | null {
  return normalize({ x: u.normal.x, y: u.normal.y });
}

/**
 * The UCS-space bounds of the visible screen rectangle.
 *
 * `visibleBounds` answers this for the WORLD, where the screen rectangle is
 * axis-aligned and two corners are enough. Under a rotated frame it is not, so
 * all four corners have to be converted and boxed — two would give a rectangle
 * rotated off the view and leave a triangular wedge of the screen ungridded.
 *
 * Under a TILTED frame each corner is dropped onto the construction plane first
 * (§16.1), which is the same two-step conversion the constraint pipeline makes.
 * Null when the plane is EDGE-ON: the screen rectangle has no image on it, and a
 * grid drawn anyway would be every line on top of every other.
 */
function ucsView(cam: CameraState, w: number, h: number, u: Ucs, elev: number): Bounds | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of [
    screenToWorld(cam, 0, 0),
    screenToWorld(cam, w, 0),
    screenToWorld(cam, 0, h),
    screenToWorld(cam, w, h),
  ]) {
    const onPlane = planToPlane(u, elev, s);
    if (!onPlane) return null;
    const q = toUcs(u, onPlane);
    xs.push(q.x);
    ys.push(q.y);
  }
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/**
 * The linear part of the map from UCS coordinates to what the pane draws.
 *
 * Two turns and a projection collapse into four numbers, which is what lets the
 * grid go on being one `beginPath` of straight lines: the frame's own rotation
 * within its plane, then the plane's projection into plan (§16.1). On the world
 * plane it is the plain rotation the rotated-grid path has always used.
 *
 * The TRANSLATION is deliberately not included — the caller has already put the
 * canvas at the frame's origin, and folding the origin in twice is the classic
 * way to draw a grid one origin away from its own axes.
 */
function ucsToPlanLinear(u: Ucs, elev: number): [number, number, number, number] {
  const o = planeToPlan(u, elev, fromUcs(u, { x: 0, y: 0 }));
  const x = planeToPlan(u, elev, fromUcs(u, { x: 1, y: 0 }));
  const y = planeToPlan(u, elev, fromUcs(u, { x: 0, y: 1 }));
  return [x.x - o.x, x.y - o.y, y.x - o.x, y.y - o.y];
}

/**
 * Paint the grid and the axes onto a canvas already set to CSS-px space.
 * Drawn back-to-front: minor, major, then the X and Y axes on top.
 *
 * **The grid is drawn on the UCS plane** (spec.md §2.3, §16.3) — it is the
 * visible form of the construction plane, and a grid still aligned to the world
 * while the drafter types in a rotated frame would be actively misleading.
 *
 * The WORLD case keeps its own code path rather than going through a canvas
 * transform: half-pixel snapping is what makes a 1px line crisp instead of a
 * two-pixel blur, and it only works while the lines are axis-aligned on screen.
 * §16.3's promise is that a 2D drawing sees no change at all, and this is what
 * makes that literally true rather than nearly true.
 */
export function drawGrid(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  w: number,
  h: number,
  colors: GridColors,
  style: GridStyle = DEFAULT_GRID,
  ucs: Ucs = WORLD_UCS,
  elevation = 0,
  parts: GridParts = BOTH,
): void {
  // REDUNDANT IN OUTCOME, and kept as an early-out rather than for correctness:
  // both paths below gate every stroke on `parts` anyway, so removing this
  // changes nothing a test can see (a mutation pass confirmed it). What it saves
  // is the work BEFORE the gates — four screen-to-plane conversions and a
  // zoom-level solve, on every repaint, for a drafter who has turned both off.
  if (!parts.lattice && !parts.axes) return;

  // §2.3's GRID LIMITS: the lattice is confined to a rectangle rather than drawn
  // to the view edge.
  //
  // ⚠ **THE LATTICE IS CLIPPED AND THE AXES ARE NOT**, which is the whole of the
  // decision and why it needs no new drawing code. §2.3 already makes them
  // separate toggles because they answer different questions: the lattice
  // MEASURES, so confining it to the site is exactly the point; the axes say
  // where the current frame's origin is and which way it faces, and an axis line
  // stopping at a site boundary would say the frame stops there.
  //
  // So this is two calls to the dispatch below with the `parts` that already
  // exist, rather than a limits parameter threaded through three lattice paths.
  if (style.limits && (parts.lattice || parts.axes)) {
    if (parts.lattice) {
      ctx.save();
      clipToLimits(ctx, cam, style.limits);
      dispatchGrid(ctx, cam, w, h, colors, style, ucs, elevation, LATTICE_ONLY);
      ctx.restore();
    }
    if (parts.axes) {
      dispatchGrid(ctx, cam, w, h, colors, style, ucs, elevation, AXES_ONLY);
    }
    return;
  }
  dispatchGrid(ctx, cam, w, h, colors, style, ucs, elevation, parts);
}

/**
 * Confine subsequent painting to the limits rectangle.
 *
 * ⚠ **The clip is set in SCREEN space, before any of the lattice paths install
 * their own transform** — and that is what makes one function serve all three.
 * A canvas clip is resolved against the transform in force when `clip()` is
 * called and does not move afterwards, so the rotated and isometric paths can go
 * on setting up whatever frame they like underneath it.
 *
 * The four corners are projected individually rather than two of them boxed: the
 * rectangle is in WORLD coordinates, and under a rotated view a world rectangle
 * is not screen-axis-aligned. Boxing two corners would clip to something larger
 * than the drafter asked for, and only under a rotated frame — the worst kind of
 * wrong, since it looks right in the case everyone tests.
 */
function clipToLimits(ctx: CanvasRenderingContext2D, cam: CameraState, limits: Bounds): void {
  const corners: [number, number][] = [
    [limits.minX, limits.minY],
    [limits.maxX, limits.minY],
    [limits.maxX, limits.maxY],
    [limits.minX, limits.maxY],
  ];
  ctx.beginPath();
  corners.forEach(([x, y], i) => {
    const p = worldToScreen(cam, x, y);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.clip();
}

const LATTICE_ONLY: GridParts = { lattice: true, axes: false };
const AXES_ONLY: GridParts = { lattice: false, axes: true };

/**
 * Which limits a `GridStyle` should carry, given what the drawing holds.
 *
 * Three states collapse to two: never set and set-but-switched-off both mean an
 * infinite lattice, and only a rectangle that is ON confines anything.
 *
 * ⚠ **A function rather than a ternary at the call site, because the call site is
 * a React component and nothing can reach into one.** Written inline, a wiring
 * that forgot `on` would leave a drafter unable to turn limits off — the command
 * would report the change, the drawing would hold it, and the grid would go on
 * being clipped. A mutation proved exactly that gap, and only a source sweep
 * could have caught it there. Here it is an ordinary assertion.
 */
export function activeLimits(limits: GridLimits | null | undefined): Bounds | undefined {
  return limits && limits.on
    ? { minX: limits.minX, minY: limits.minY, maxX: limits.maxX, maxY: limits.maxY }
    : undefined;
}

/** Pick the lattice for the current style and frame. Three paths, one chooser. */
function dispatchGrid(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  w: number,
  h: number,
  colors: GridColors,
  style: GridStyle,
  ucs: Ucs,
  elevation: number,
  parts: GridParts,
): void {
  // §2.3's ISOMETRIC lattice, which is a different lattice rather than a turned
  // one — so it is its own path rather than a parameter on the square grid's.
  if (style.isometric) {
    return drawIsometricGrid(ctx, cam, w, h, colors, style, parts);
  }
  if (!isWorldUcs(ucs)) {
    return drawRotatedGrid(ctx, cam, w, h, colors, style, ucs, elevation, parts);
  }
  const view: Bounds = visibleBounds(cam, w, h);
  const { minor, major, minorAlpha } = gridLevel(cam, style);

  const paint = (interval: number, color: string, alpha: number) => {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const x of linesIn(view.minX, view.maxX, interval)) {
      // Snap to the half-pixel grid so a 1px line renders crisp, not blurred.
      const sx = Math.round(worldToScreen(cam, x, 0).x) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
    }
    for (const y of linesIn(view.minY, view.maxY, interval)) {
      const sy = Math.round(worldToScreen(cam, 0, y).y) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
    }
    ctx.stroke();
    ctx.restore();
  };

  if (parts.lattice) {
    paint(minor, colors.minor, minorAlpha);
    paint(major, colors.major, 1);
  }
  if (!parts.axes) return;

  // World axes, drawn last so they read above the grid.
  const origin = worldToScreen(cam, 0, 0);
  ctx.save();
  ctx.lineWidth = 1;
  if (origin.y >= 0 && origin.y <= h) {
    ctx.strokeStyle = colors.axisX;
    ctx.beginPath();
    const sy = Math.round(origin.y) + 0.5;
    ctx.moveTo(0, sy);
    ctx.lineTo(w, sy);
    ctx.stroke();
  }
  if (origin.x >= 0 && origin.x <= w) {
    ctx.strokeStyle = colors.axisY;
    ctx.beginPath();
    const sx = Math.round(origin.x) + 0.5;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, h);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * The grid under a rotated frame.
 *
 * Everything is computed in UCS coordinates and drawn through a canvas
 * transform, so the ONE thing that decides where a line goes is the frame —
 * there is no second place that could disagree about it. The lines come out
 * anti-aliased rather than pixel-crisp, which is the honest cost of drawing a
 * rotated grid at all and is why the world case above is kept separate.
 */
function drawRotatedGrid(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  w: number,
  h: number,
  colors: GridColors,
  style: GridStyle,
  u: Ucs,
  elev: number,
  parts: GridParts,
): void {
  const view = ucsView(cam, w, h, u, elev);
  if (!view) return;
  const { minor, major, minorAlpha } = gridLevel(cam, style);

  const originPlan = planeToPlan(u, elev, fromUcs(u, { x: 0, y: 0 }));
  const origin = worldToScreen(cam, originPlan.x, originPlan.y);
  const [ax, ay, bx, by] = ucsToPlanLinear(u, elev);
  ctx.save();
  ctx.translate(origin.x, origin.y);
  // Scale first: screen Y grows downward, so the world-to-canvas step flips it —
  // the same correction the text and ellipse renderers make. The frame's own
  // map then goes on top, as a general 2×2 rather than a rotation, because a
  // tilted plane shears and foreshortens as well as turning.
  ctx.scale(cam.scale, -cam.scale);
  ctx.transform(ax, ay, bx, by, 0, 0);
  // Line widths are in the transformed space now, so a 1px line is 1/scale wide.
  ctx.lineWidth = 1 / cam.scale;

  const paint = (interval: number, color: string, alpha: number) => {
    if (alpha <= 0) return;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (const x of linesIn(view.minX, view.maxX, interval)) {
      ctx.moveTo(x, view.minY);
      ctx.lineTo(x, view.maxY);
    }
    for (const y of linesIn(view.minY, view.maxY, interval)) {
      ctx.moveTo(view.minX, y);
      ctx.lineTo(view.maxX, y);
    }
    ctx.stroke();
  };

  if (parts.lattice) {
    paint(minor, colors.minor, minorAlpha);
    paint(major, colors.major, 1);
  }

  // The FRAME's axes, not the world's — under a UCS these are the lines a
  // drafter is measuring from, and drawing the world's instead would put the
  // one highlighted pair somewhere nothing is measured from.
  if (parts.axes) {
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.strokeStyle = colors.axisX;
    ctx.moveTo(view.minX, 0);
    ctx.lineTo(view.maxX, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.strokeStyle = colors.axisY;
    ctx.moveTo(0, view.minY);
    ctx.lineTo(0, view.maxY);
    ctx.stroke();
  }
  ctx.restore();

  // The Z AXIS, in SCREEN space rather than through the transform above — it is
  // the one axis that does not lie in the plane the transform maps, so it has
  // no coordinates there. Drawn only when the frame is tilted enough to give it
  // a plan direction (§2.3); on the plan it projects to a point.
  const zDir = parts.axes ? zAxisPlanDirection(u) : null;
  if (!zDir) return;
  ctx.save();
  ctx.strokeStyle = colors.axisZ;
  ctx.lineWidth = 1;
  // Screen Y grows downward, so the world direction's Y negates. A diagonal of
  // the viewport is always long enough to cross it from any interior point.
  const reach = Math.hypot(w, h);
  ctx.beginPath();
  ctx.moveTo(origin.x - zDir.x * reach, origin.y + zDir.y * reach);
  ctx.lineTo(origin.x + zDir.x * reach, origin.y - zDir.y * reach);
  ctx.stroke();
  ctx.restore();
}


/**
 * §2.3's ISOMETRIC lattice — three families of lines through one set of points.
 *
 * ⚠ **The families are `u`, `v` and `u + v`, and the third is what makes it look
 * like isometric paper.** Drawing two rhombic families alone gives a grid whose
 * verticals are missing; drawing a vertical family at an independently chosen
 * spacing gives one whose verticals pass BETWEEN the snap points. Both look
 * nearly right and neither is a lattice a drafter can count squares on.
 *
 * Each family is drawn by walking the lattice index across the view: for a
 * direction `d` and its lattice offset, the lines are the set `k·offset + t·d`,
 * and the range of `k` that can reach the view is solved rather than guessed at,
 * so zooming out does not silently stop drawing lines at the edges.
 */
function drawIsometricGrid(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  w: number,
  h: number,
  colors: GridColors,
  style: GridStyle,
  parts: GridParts,
): void {
  const view = visibleBounds(cam, w, h);
  const { minor, major, minorAlpha } = gridLevel(cam, style);

  /** Lines parallel to `dir`, spaced `step` apart along `normal`. */
  const family = (dir: Point, step: number): [Point, Point][] => {
    const normal = { x: -dir.y, y: dir.x };
    // How far along the normal the view's four corners reach: the extreme two
    // bound every line that can cross the view.
    const corners: Point[] = [
      { x: view.minX, y: view.minY },
      { x: view.maxX, y: view.minY },
      { x: view.minX, y: view.maxY },
      { x: view.maxX, y: view.maxY },
    ];
    const along = corners.map((c) => c.x * normal.x + c.y * normal.y);
    const lo = Math.floor(Math.min(...along) / step);
    const hi = Math.ceil(Math.max(...along) / step);
    // A diagonal of the view is long enough to cross it from any offset.
    const reach = Math.hypot(view.maxX - view.minX, view.maxY - view.minY);
    const mid = { x: (view.minX + view.maxX) / 2, y: (view.minY + view.maxY) / 2 };
    const out: [Point, Point][] = [];
    // ⚠ A ceiling on the count, for the same reason the square grid fades: an
    // absurd zoom-out must not ask the canvas for a hundred thousand strokes.
    if (hi - lo > 4000) return out;
    for (let k = lo; k <= hi; k++) {
      const d = k * step - (mid.x * normal.x + mid.y * normal.y);
      const base = { x: mid.x + normal.x * d, y: mid.y + normal.y * d };
      out.push([
        { x: base.x - dir.x * reach, y: base.y - dir.y * reach },
        { x: base.x + dir.x * reach, y: base.y + dir.y * reach },
      ]);
    }
    return out;
  };

  const VERT: Point = { x: 0, y: 1 };
  const paint = (interval: number, color: string, alpha: number): void => {
    if (alpha <= 0) return;
    // The spacing BETWEEN parallel lines is not the lattice spacing: the rows of
    // a rhombic lattice sit `s·sin 60°` apart across the 30° families, and `s`
    // apart across the verticals (because the vertical step is `u + v`, whose
    // length is exactly `s`). Using one number for both draws a grid that is too
    // coarse in one direction and too fine in the other.
    const diagonal = interval * Math.sin(Math.PI / 3);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const [dir, step] of [
      [ISO_U, diagonal],
      [ISO_V, diagonal],
      [VERT, interval],
    ] as [Point, number][]) {
      for (const [a, b] of family(dir, step)) {
        const sa = worldToScreen(cam, a.x, a.y);
        const sb = worldToScreen(cam, b.x, b.y);
        ctx.moveTo(sa.x, sa.y);
        ctx.lineTo(sb.x, sb.y);
      }
    }
    ctx.stroke();
    ctx.restore();
  };

  if (parts.lattice) {
    paint(minor, colors.minor, minorAlpha);
    paint(major, colors.major, 1);
  }
  if (!parts.axes) return;

  // The AXES are the world's still, because they say where the origin is and
  // which way the frame faces (§2.3) — a question the drawing style does not
  // change. An isometric grid is a way of DRAWING, not a coordinate system.
  const origin = worldToScreen(cam, 0, 0);
  ctx.save();
  ctx.lineWidth = 1;
  if (origin.y >= 0 && origin.y <= h) {
    ctx.strokeStyle = colors.axisX;
    ctx.beginPath();
    const sy = Math.round(origin.y) + 0.5;
    ctx.moveTo(0, sy);
    ctx.lineTo(w, sy);
    ctx.stroke();
  }
  if (origin.x >= 0 && origin.x <= w) {
    ctx.strokeStyle = colors.axisY;
    ctx.beginPath();
    const sx = Math.round(origin.x) + 0.5;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, h);
    ctx.stroke();
  }
  ctx.restore();
}
