/**
 * The 2D camera — sole owner of the world <-> screen mapping.
 *
 * World space (canonical, plan.md §3.1): unbounded, Y-UP, double precision, no
 * page and no origin offset. Screen space: CSS pixels of the viewport element,
 * origin top-left, Y-DOWN.
 *
 * THE WORLD IS THREE-DIMENSIONAL (spec.md §16.1). The WCS is right-handed with
 * X east, Y north and Z UP, out of the plan toward the viewer — the usual CAD
 * convention, and DXF's, which is why it is not negotiable. This camera is a
 * fixed orthographic TOP view of that world, looking down −Z.
 *
 * Two consequences worth stating where the mapping lives:
 *
 * - Nothing here changes when 3D arrives. A top view of a world whose geometry
 *   sits at Z = 0 is exactly the 2D drawing this file already maps, so there is
 *   no "2D mode" to leave — the 2D pane IS a camera onto the same world.
 * - An entity's elevation (its Z, `Entity.elevation`) does not affect this
 *   projection at all. That is correct for a top view and is why elevation can
 *   land ahead of any 3D rendering.
 *
 * The Y-flip lives ONLY here. Every command, snap, hit-test and exporter reads
 * world space and never re-flips.
 *
 * `offset` is the screen position of the world origin, so:
 *   screen.x = offset.x + world.x * scale
 *   screen.y = offset.y - world.y * scale
 */
export interface CameraState {
  /** Screen pixels per world unit. */
  scale: number;
  /** Screen (CSS px) position of the world origin. */
  offsetX: number;
  offsetY: number;
}

/**
 * Zoom limits. Far wider than a page-based editor needs: a site plan in
 * millimetres and a detail in fractions of an inch live in the same drawing.
 * The bounds exist to stop float precision collapsing, not to constrain drawing.
 */
export const MIN_SCALE = 1e-6;
export const MAX_SCALE = 1e7;

export const clampScale = (s: number): number =>
  Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

export interface Point {
  x: number;
  y: number;
}

/** An axis-aligned bounding box in world space. */
export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** World -> screen (CSS px). */
export function worldToScreen(cam: CameraState, x: number, y: number): Point {
  return { x: cam.offsetX + x * cam.scale, y: cam.offsetY - y * cam.scale };
}

/** Screen (CSS px) -> world. */
export function screenToWorld(cam: CameraState, sx: number, sy: number): Point {
  return { x: (sx - cam.offsetX) / cam.scale, y: (cam.offsetY - sy) / cam.scale };
}

/** Convert a screen-space distance (px) to world units at the current zoom. */
export const screenToWorldDist = (cam: CameraState, px: number): number => px / cam.scale;

/** Convert a world distance to screen pixels at the current zoom. */
export const worldToScreenDist = (cam: CameraState, d: number): number => d * cam.scale;

/** Pan by a screen-space delta. */
export const pan = (cam: CameraState, dx: number, dy: number): CameraState => ({
  ...cam,
  offsetX: cam.offsetX + dx,
  offsetY: cam.offsetY + dy,
});

/**
 * Cursor-anchored zoom (spec.md §2.2): the world point under (mouseX, mouseY) —
 * screen CSS px — stays under it while the world scales around it.
 *
 * Both axes reduce to the same form despite the Y-flip: solving
 * `offset' - worldY * scale' = mouseY` for the new offset gives
 * `mouseY + (offset - mouseY) * k`, matching X.
 */
export function zoomAt(
  cam: CameraState,
  mouseX: number,
  mouseY: number,
  factor: number,
): CameraState {
  const scale = clampScale(cam.scale * factor);
  const k = scale / cam.scale; // may differ from `factor` when clamped
  return {
    scale,
    offsetX: mouseX + (cam.offsetX - mouseX) * k,
    offsetY: mouseY + (cam.offsetY - mouseY) * k,
  };
}

/** Set an absolute zoom level, keeping the given screen anchor stationary. */
export function zoomTo(
  cam: CameraState,
  anchorX: number,
  anchorY: number,
  targetScale: number,
): CameraState {
  return zoomAt(cam, anchorX, anchorY, clampScale(targetScale) / cam.scale);
}

/**
 * Frame a world-space bounding box in a viewport of (w, h) CSS px, centered,
 * with a screen-space margin. This is ZOOM EXTENTS (spec.md §2.2).
 *
 * Degenerate boxes (a single point, or a perfectly horizontal/vertical line)
 * have zero extent on an axis, which would divide to Infinity — those axes fall
 * back to the other axis's scale, and a fully degenerate box keeps the current
 * scale and merely centers.
 */
export function fitBounds(
  cam: CameraState,
  b: Bounds,
  w: number,
  h: number,
  margin = 24,
): CameraState {
  const bw = b.maxX - b.minX;
  const bh = b.maxY - b.minY;
  const availW = Math.max(1, w - margin * 2);
  const availH = Math.max(1, h - margin * 2);

  const sx = bw > 0 ? availW / bw : Infinity;
  const sy = bh > 0 ? availH / bh : Infinity;
  let scale = Math.min(sx, sy);
  if (!Number.isFinite(scale)) scale = cam.scale; // fully degenerate box
  scale = clampScale(scale);

  /**
   * ⚠⚠ **A SEATBELT, NOT THE FIX.** The fix for infinite geometry is in
   * `extents()`, which excludes it; this is here because **a NaN camera should
   * not be reachable from ANY bounds**, and the next entity that reports
   * something exotic will not be a construction line.
   *
   * ⚠ The guard above already refuses a non-finite SCALE — and computed the
   * CENTRE unguarded, which is the half that destroys the camera. A camera with
   * a sane scale and a NaN offset renders nothing, reports `NaN, NaN` as the
   * cursor position, and cannot be recovered by zooming or panning, because
   * every later camera is derived from this one. **A partial guard reads as a
   * considered one.**
   */
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return { ...cam, scale };
  return {
    scale,
    offsetX: w / 2 - cx * scale,
    offsetY: h / 2 + cy * scale,
  };
}

/** The world-space rectangle currently visible in a (w, h) CSS px viewport. */
export function visibleBounds(cam: CameraState, w: number, h: number): Bounds {
  const tl = screenToWorld(cam, 0, 0);
  const br = screenToWorld(cam, w, h);
  // Y is flipped, so the screen's top-left is the world's top-LEFT (max Y).
  return { minX: tl.x, minY: br.y, maxX: br.x, maxY: tl.y };
}

/** A camera showing the world origin at the center of a (w, h) viewport. */
export function initialCamera(w: number, h: number, scale = 1): CameraState {
  return { scale: clampScale(scale), offsetX: w / 2, offsetY: h / 2 };
}

/**
 * What a NAMED VIEW records about this camera (spec.md §16.4): where it looks
 * and how much it sees, in WORLD units.
 *
 * The camera's own fields — a scale and a pixel offset — are meaningless in a
 * file, because both depend on how big the pane happened to be when it was
 * saved.
 */
export function viewWindow(
  cam: CameraState,
  w: number,
  h: number,
): { centre: Point; halfHeight: number } {
  const b = visibleBounds(cam, w, h);
  return {
    centre: { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 },
    halfHeight: (b.maxY - b.minY) / 2,
  };
}

/**
 * The camera that shows `halfHeight` world units above and below `center`.
 *
 * Fitted by HEIGHT alone rather than to a box, and that is what makes a view
 * portable: the 3D pane's orthographic frustum is defined by a half-height too,
 * so one number restores the same vertical extent in either pane and on any
 * window. Fitting a box instead would let the pane's aspect ratio decide, and
 * the same view would show a different amount in a tall window than in a wide
 * one.
 */
export function windowCamera(
  centre: Point,
  halfHeight: number,
  w: number,
  h: number,
): CameraState {
  const scale = clampScale(halfHeight > 0 ? h / (2 * halfHeight) : MAX_SCALE);
  return {
    scale,
    offsetX: w / 2 - centre.x * scale,
    offsetY: h / 2 + centre.y * scale,
  };
}

/**
 * The window two picked corners describe, whichever way they were dragged.
 *
 * ZOOM Window (spec.md §2.2) takes its corners in any order — up-left, down-right,
 * or typed with the larger coordinate first — so the box is built from the two
 * rather than assuming which one is the minimum.
 */
export function cornersToBounds(a: Point, b: Point): Bounds {
  return {
    minX: Math.min(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxX: Math.max(a.x, b.x),
    maxY: Math.max(a.y, b.y),
  };
}

/**
 * Does a window enclose any AREA at all?
 *
 * ⚠ One definition, read by both halves: ZOOM refuses with a sentence on it and
 * `zoomWindow` returns no camera on it, so the command and the fit cannot
 * disagree about which windows exist. Written as `> 0` rather than `=== 0` so a
 * NaN side fails as well, and an infinite one is refused by name.
 *
 * ⚠ No epsilon. A window a millionth of a unit across is still a window the
 * drafter asked for, and the scale clamp decides how far in that can go; only a
 * window with literally no area has no answer.
 */
export function windowHasArea(b: Bounds): boolean {
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  return w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h);
}

/**
 * ZOOM Window (spec.md §2.2): the camera that shows the window WHOLE, centred,
 * in a (w, h) CSS px pane.
 *
 * The pane's aspect decides which axis is tight: a window wider than the pane
 * fills its width and shows extra above and below, split evenly; a taller one
 * fills its height. That is `fitBounds` with NO margin — EXTENTS pads so the
 * outermost linework is not drawn on the pane's edge, but a window is the
 * drafter's own rectangle, and padding it would show them less than they
 * framed.
 *
 * Null — the camera is kept — for a window with no area, or a pane with no size
 * to fit into: a hidden dock panel reports nothing, and a window fitted into
 * nothing is not a camera (the pane's `pendingWindow` note is the same lesson).
 */
export function zoomWindow(
  cam: CameraState,
  b: Bounds,
  w: number,
  h: number,
): CameraState | null {
  if (!windowHasArea(b) || !(w >= 1) || !(h >= 1)) return null;
  return fitBounds(cam, b, w, h, 0);
}

/**
 * ZOOM Window through whatever camera the corners were READ with.
 *
 * `read` is the camera the pointer went through when the corners were picked —
 * the model camera inside an activated viewport, the paper camera on a sheet,
 * the only camera in model space. `local` is the camera being moved, with its
 * offsets local to `region` (the pane, or the activated window inside it).
 *
 * ⚠⚠ **The window crosses on SCREEN, not in world units**, and the reason is
 * the locked viewport. There the pane's gesture falls back to moving the SHEET
 * (spec.md §9), so `local` is the paper camera while the corners are model
 * coordinates — framing model numbers with a paper camera would fly off to
 * wherever those numbers happen to be on the sheet. Carrying the rectangle
 * across as the pixels the drafter dragged over is right for both: when `read`
 * and `local` are the same camera it is a round trip, and when they differ it
 * frames the paper under the rectangle.
 */
export function zoomWindowThrough(
  read: CameraState,
  b: Bounds,
  local: CameraState,
  region: { x: number; y: number; w: number; h: number },
): CameraState | null {
  if (!windowHasArea(b)) return null;
  const p = worldToScreen(read, b.minX, b.minY);
  const q = worldToScreen(read, b.maxX, b.maxY);
  const a = screenToWorld(local, p.x - region.x, p.y - region.y);
  const c = screenToWorld(local, q.x - region.x, q.y - region.y);
  return zoomWindow(local, cornersToBounds(a, c), region.w, region.h);
}

/**
 * ZOOM Center's answer to *"magnification or height"* (spec.md §2.2): a HEIGHT
 * of world to show top to bottom, or a FACTOR on the current magnification
 * (`2X`).
 */
export type CenterMagnification = { height: number } | { factor: number };

/**
 * ZOOM Center: the camera that puts `centre` in the middle of a (w, h) CSS px
 * pane, at the magnification `mag` asks for.
 *
 * A height is fitted by HEIGHT alone, as `windowCamera` fits a named view —
 * the pane's width then shows whatever that magnification reaches, which is
 * what the classic option means by a height. A factor multiplies the CURRENT
 * scale, so `2X` here and `2X` at ZOOM's first prompt agree.
 *
 * Null — the camera is kept — for a pane with no size, or a height or factor
 * that is not a positive finite number: the command refuses those in words, and
 * this is the seatbelt `fitBounds` describes, so no NaN camera is reachable.
 */
export function zoomCenter(
  cam: CameraState,
  centre: Point,
  mag: CenterMagnification,
  w: number,
  h: number,
): CameraState | null {
  if (!(w >= 1) || !(h >= 1)) return null;
  if (!Number.isFinite(centre.x) || !Number.isFinite(centre.y)) return null;
  let scale: number;
  if ("height" in mag) {
    if (!(mag.height > 0) || !Number.isFinite(mag.height)) return null;
    scale = h / mag.height;
  } else {
    if (!(mag.factor > 0) || !Number.isFinite(mag.factor)) return null;
    scale = cam.scale * mag.factor;
  }
  scale = clampScale(scale);
  return {
    scale,
    offsetX: w / 2 - centre.x * scale,
    offsetY: h / 2 + centre.y * scale,
  };
}

/**
 * ZOOM Center through whatever camera the centre was READ with — the crossing
 * `zoomWindowThrough` makes, for its reason: inside a LOCKED viewport the pane
 * falls back to moving the sheet, so the centre crosses as the PIXEL the
 * drafter picked, and a height as the pixels it spans. When `read` and `local`
 * are one camera, both are round trips.
 */
export function zoomCenterThrough(
  read: CameraState,
  centre: Point,
  mag: CenterMagnification,
  local: CameraState,
  region: { x: number; y: number; w: number; h: number },
): CameraState | null {
  const s = worldToScreen(read, centre.x, centre.y);
  const c = screenToWorld(local, s.x - region.x, s.y - region.y);
  const crossed: CenterMagnification =
    "height" in mag ? { height: (mag.height * read.scale) / local.scale } : mag;
  return zoomCenter(local, c, crossed, region.w, region.h);
}
