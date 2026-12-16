import { DEFAULT_VIEW, PRESET_VIEWS, type ViewAngles } from "./views";
import type { ClipPlaneState, ProjectionMode } from "./lightingRig";

/**
 * Where each pane is looking, right now (spec.md §16.4, §16.14).
 *
 * A module-level singleton for the same reason the boolean kernel is one: a pane
 * owns its camera and nothing else can reach into it, but FLATSHOT and VIEW are
 * COMMANDS — §16.14 defines FLATSHOT as projecting "the current 3D view", and
 * §16.4's Save has to record a camera it cannot see. Somewhere has to hold that
 * fact where both can reach it.
 *
 * Not in `settingsStore`: a camera is not a setting. It is not saved, it is not
 * a preference, and it changes on every drag.
 *
 * The default matters as much as the value. A drafter who has never opened the
 * 3D pane can still run FLATSHOT, and what they get is a projection from the
 * default view rather than a refusal — which is the same answer the pane would
 * have given them had they opened it.
 */

/** A point in world space. Local so the engine's 3D types stay where they are. */
export interface ViewTarget {
  x: number;
  y: number;
  z: number;
}

/**
 * A camera as a NAMED VIEW records it (spec.md §16.4).
 *
 * World quantities only. The 2D pane's own camera is a scale plus a pixel
 * offset, which depends on how big the pane is — saving that would restore a
 * different view on a different window, so what is stored is what the camera
 * MEANS: where it looks and how much it sees.
 *
 * `halfHeight` rather than a width or a scale, because it is what both panes
 * already have in common: the 3D pane's orthographic frustum is defined by it,
 * and the 2D pane's visible height is twice it whatever the pane's aspect is.
 */
export interface ViewCamera extends ViewAngles {
  target: ViewTarget;
  /** Half the VERTICAL extent of the view, in world units. */
  halfHeight: number;
  projection?: ProjectionMode;
  fov?: number;
  clipPlane?: ClipPlaneState;
}

/** The 2D pane's window: it is a fixed top view, so it has no direction. */
export interface Window2d {
  centre: { x: number; y: number };
  halfHeight: number;
  /**
   * The pane's width over its height — what a model plot of DISPLAY needs to
   * know how wide the view is (added 2026-10-06). ⚠ Optional: a named view and
   * the saved view store a half-height only, and stay portable for it.
   */
  aspect?: number;
}

const DEFAULT_HALF_HEIGHT = 100;

let angles: ViewAngles = PRESET_VIEWS[DEFAULT_VIEW];
let pane2d: Window2d | null = null;

/**
 * Every open 3D pane's camera, by pane id, and which one is ACTIVE
 * (spec.md §16.18).
 *
 * A MAP rather than one slot, and that is what §16.18's four-up forces. With one
 * pane a single slot was right and simpler; with three, whichever repainted last
 * would win, and `VIEW Save` and FLATSHOT would record an arbitrary pane. Nothing
 * about that failure is loud — it produces a plausible camera from the wrong
 * view.
 */
const panes = new Map<string, ViewCamera>();
let activePaneId: string | null = null;

/**
 * ⛔ **Which DRAWING each pane shows** — and why a command must ask by drawing.
 *
 * One document pane per open drawing since 2026-08-12, each with its corner
 * view, and dockview keeps a background tab's pane MOUNTED: its camera stays in
 * `panes`, and if the drafter last clicked it, it stays ACTIVE. So in the tab in
 * front, `VIEW Save` recorded — into THIS drawing's file — the camera of a
 * drawing in another tab, and PLAN, `ORBIT Level`, `UCS View` and FLATSHOT
 * worked from it (measured 2026-10-03, `hiddenTab3dViews.test.tsx`). Each of
 * those has its drawing in hand; asked with it, these answer from that
 * drawing's panes only.
 *
 * ⚠ A pane published WITHOUT a drawing (every caller before this, and the unit
 * tests that drive this module directly) belongs to whichever drawing asks —
 * the answer this module always gave, so nothing that predates it changes.
 */
const paneDrawing = new Map<string, string | undefined>();
/** The direction 3D was last looked from, per drawing — `angles`, scoped. */
const anglesByDrawing = new Map<string, ViewAngles>();

const showsDrawing = (paneId: string, drawingId: string | undefined): boolean => {
  if (drawingId === undefined) return true;
  const shown = paneDrawing.get(paneId);
  return shown === undefined || shown === drawingId;
};

/** The 2D pane's id in the active-viewport record — it has no other. */
export const DRAWING_PANE = "drawing";
/** The pane CHOSEN as active, per drawing (`""` for a pane of no drawing). */
const chosen = new Map<string, string>();
const drawingKey = (drawingId: string | undefined): string => drawingId ?? "";

/** The id the single 3D pane used before there could be more than one. */
export const MAIN_3D_PANE = "view3d";

/**
 * The direction 3D was last looked from — by a pane of `drawingId` when one is
 * named (see `paneDrawing`), and by any pane otherwise. A drawing none of whose
 * panes has moved gets the DEFAULT view, which is what its pane would open on,
 * rather than another drawing's direction.
 */
export const currentView = (drawingId?: string): ViewAngles =>
  drawingId === undefined ? angles : (anglesByDrawing.get(drawingId) ?? PRESET_VIEWS[DEFAULT_VIEW]);

/**
 * Called by a 3D pane whenever its camera moves, and with null when it closes.
 *
 * `angles` follows whichever pane last moved rather than the active one, because
 * it answers "what direction is 3D being looked from" for consumers that predate
 * panes being plural. `currentCamera` below is the one that has to be exact.
 */
export const setCurrentView = (
  v: ViewCamera | null,
  paneId = MAIN_3D_PANE,
  drawingId?: string,
): void => {
  if (!v) {
    if (panes.has(paneId)) queueMicrotask(changed);
    // The id is NOT cleared from `activePaneId` here, and a mutation pass showed
    // why it need not be: `activePane()` already refuses to name a pane that is
    // not open, so clearing it would be a second guard on the same fact and
    // cannot change an answer. What it would change is a pane that closes and
    // REOPENS — it becomes active again, which is the friendlier of the two.
    panes.delete(paneId);
    paneDrawing.delete(paneId);
    return;
  }
  // NO ROLL here, deliberately. `angles` is read by one consumer — §16.14's
  // FLATSHOT — and a projection is placed UPRIGHT on the sheet: nobody wants a
  // rolled elevation because the camera happened to be tipped when they ran it.
  // The roll belongs to the CAMERA, which `panes` carries, and not to "which
  // direction is 3D being looked from", which is all this answers.
  angles = { azimuth: v.azimuth, elevation: v.elevation };
  // ⚠ Only a NEW pane changes who is active; a camera move must not, or every
  // orbit frame would re-render every pane that shows the border.
  const arriving = !panes.has(paneId);
  if (drawingId !== undefined) anglesByDrawing.set(drawingId, angles);
  paneDrawing.set(paneId, drawingId);
  // Copied FIELD BY FIELD rather than spread, so nothing a pane happens to be
  // carrying leaks into what a command reads — and that is exactly why the ROLL
  // had to be added here by hand when §16.5's free orbit arrived. It was
  // published by the pane and dropped on the way through, so `ORBIT Level`
  // reported an already-level view of a camera standing on its side.
  panes.set(paneId, {
    azimuth: v.azimuth,
    elevation: v.elevation,
    roll: v.roll,
    halfHeight: v.halfHeight,
    target: { ...v.target },
  });
  // The first pane to appear is active until something says otherwise, so a
  // drafter who opens one pane and saves a view never has to click it first.
  if (activePaneId === null) activePaneId = paneId;
  // ⚠ Deferred: a pane registers from inside its own draw, and a listener
  // re-rendering synchronously there would re-enter it.
  if (arriving) queueMicrotask(changed);
};

/**
 * Which pane commands act on (spec.md §16.18).
 *
 * §16.4 rejected following FOCUS for named views, because a save whose content
 * depends on where the pointer last was is a coin flip. That objection was about
 * INVISIBILITY, not about focus — and §16.18 answers it by drawing a BORDER on
 * the active viewport, which is what every CAD application with tiled viewports
 * does and for this reason. The drafter chose the pane and can see which.
 */
export const setActivePane = (
  paneId: string,
  /** Whose pane — read from the pane's own registration when not given. */
  drawingId: string | undefined = paneDrawing.get(paneId),
): void => {
  const before = activeViewport(drawingId);
  // `activePaneId` stays the last 3D pane chosen: `activePane()` and VS's
  // `styleTarget` act on a 3D pane, and the 2D pane has no visual style.
  if (paneId !== DRAWING_PANE) activePaneId = paneId;
  chosen.set(drawingKey(drawingId), paneId);
  if (activeViewport(drawingId) !== before) changed();
};

/**
 * ⚠⚠ **THE ACTIVE VIEWPORT — the one pane with the border, per drawing (decided
 * 2026-10-06).** Either a 3D pane's id or `DRAWING_PANE`, the 2D pane.
 *
 * ONE answer read by everything that follows the active pane: each pane's
 * BORDER, `currentCamera` (so VIEW Save, PLAN, ORBIT Level and UCS View) and a
 * model plot's "Current viewport" (`pointedPane`). Until 2026-10-06 the 2D pane
 * could not be active — it drew no border and clicking it changed nothing — so
 * in a four-up, VIEW Save recorded the last 3D pane clicked while the drafter
 * was drawing in the 2D pane, which is §16.4's coin flip back again.
 *
 * In order: the pane last CHOSEN in this drawing, while it is still there (the
 * 2D pane is there while it is mounted); else the 3D rule that predates this
 * (`paneFor`: the active 3D pane, else any open one); else the 2D pane.
 */
export function activeViewport(drawingId?: string): string {
  const c = chosen.get(drawingKey(drawingId));
  if (c === DRAWING_PANE && (drawingId === undefined || has2dPane(drawingId))) return DRAWING_PANE;
  if (c !== undefined && c !== DRAWING_PANE && panes.has(c) && showsDrawing(c, drawingId)) return c;
  return paneFor(drawingId) ?? DRAWING_PANE;
}

/**
 * Whether the 2D pane of this drawing should DRAW the border: it is the active
 * viewport AND a 3D pane of the same drawing is open beside it. ⚠ Alone, the
 * 2D pane is trivially the one in use, and a frame round the only pane is noise.
 */
export function drawingPaneBordered(drawingId: string): boolean {
  if (activeViewport(drawingId) !== DRAWING_PANE) return false;
  for (const id of panes.keys()) if (showsDrawing(id, drawingId)) return true;
  return false;
}

/** Told whenever `activeViewport` may answer differently — the panes' borders. */
const listeners = new Set<() => void>();

export const onActiveViewportChange = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

function changed(): void {
  for (const fn of [...listeners]) fn();
}

export const activePane = (): string | null =>
  activePaneId !== null && panes.has(activePaneId) ? activePaneId : null;

/**
 * The pane a command acting on `drawingId` should read — the ACTIVE pane when it
 * shows that drawing, and otherwise the first open pane that does, or null.
 *
 * ⚠ Not `activePane()`: that is the one pane with a border, and it may be a pane
 * of a drawing in another tab (`paneDrawing`). A command typed into this drawing
 * must not record, or work from, that one.
 */
export const paneFor = (drawingId: string | undefined): string | null => {
  const active = activePane();
  if (active !== null && showsDrawing(active, drawingId)) return active;
  for (const id of panes.keys()) if (showsDrawing(id, drawingId)) return id;
  return null;
};

/** Test seam: what one pane last published, or null when it is not open. */
export const paneCamera = (paneId: string): ViewCamera | null => {
  const c = panes.get(paneId);
  return c ? { ...c, target: { ...c.target } } : null;
};

/** How many 3D panes are open — what tells a command a four-up is in force. */
export const openPaneCount = (): number => panes.size;

/**
 * Which drawings have a 2D pane MOUNTED, counted by drawing id.
 *
 * ⚠⚠ **ZOOM's only listener is the 2D pane**, and a document's pane swaps 2D
 * for 3D or the node graph IN PLACE (`App`'s one-or-the-other note) — so with
 * 3D in front, `ZOOM` prompted, took the answer, emitted it to nobody and said
 * nothing. Measured 2026-09-24: View3D subscribes to none of `view:command`,
 * `view:setZoom` or `view:zoomWindow` — nor of the three ZOOM's classic options
 * added on 2026-10-02, `view:zoomBy`, `view:fitBounds` and `view:zoomCenter`.
 * The command asks here first and refuses with a sentence instead.
 *
 * ⚠ The same shape as the 3D panes' `setCurrentView(null)`: the pane says it
 * exists and says when it goes, and the command reads the fact rather than the
 * shell's dockview params, which a command must not need (`bus.ts`, `pane:mode`).
 * A COUNT, not a set, so a remount that overlaps an unmount cannot drop it.
 */
const panes2d = new Map<string, number>();

/** Called by a 2D pane on mount; the returned function is its unmount. */
export function open2dPane(drawingId: string): () => void {
  panes2d.set(drawingId, (panes2d.get(drawingId) ?? 0) + 1);
  queueMicrotask(changed);
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    const n = (panes2d.get(drawingId) ?? 0) - 1;
    if (n > 0) panes2d.set(drawingId, n);
    else panes2d.delete(drawingId);
    queueMicrotask(changed);
  };
}

/** Is a 2D pane showing this drawing — is there anything for ZOOM to move? */
export const has2dPane = (drawingId: string): boolean => panes2d.has(drawingId);

/** Called by the 2D pane whenever its camera moves. */
export const setCurrentWindow = (w: Window2d): void => {
  pane2d = {
    centre: { ...w.centre },
    halfHeight: w.halfHeight,
    ...(w.aspect !== undefined ? { aspect: w.aspect } : {}),
  };
};

/** What the 2D pane last published, or null — DISPLAY for a model plot. */
export const current2dWindow = (): Window2d | null =>
  pane2d ? { ...pane2d, centre: { ...pane2d.centre } } : null;

/**
 * Each 3D pane's width over height, published beside its camera — a camera is
 * a half-HEIGHT, and plotting what a pane shows needs its width too.
 */
const aspects = new Map<string, number>();

export const setPaneAspect = (paneId: string, aspect: number | null): void => {
  if (aspect === null || !(aspect > 0)) aspects.delete(paneId);
  else aspects.set(paneId, aspect);
};

export const paneAspect = (paneId: string): number | null => aspects.get(paneId) ?? null;

/**
 * Where each pane sits ON SCREEN, in CSS pixels — what "All four, tiled as on
 * screen" tiles by (decided 2026-10-06: it matches the on-screen split sizes).
 *
 * ⚠ The panes' OWN rectangles rather than dockview's split tree: the tree is
 * the shell's private structure (nested branches, sashes, a fifth panel the
 * drafter docked beside them), while four rectangles are the fact a page has
 * to reproduce — and their union is the four-up however it was split. Keyed
 * by a 3D pane's id, or `drawingPaneRectKey` for a drawing's 2D pane.
 */
export interface PaneRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const rects = new Map<string, PaneRect>();

export const drawingPaneRectKey = (drawingId: string): string => `${DRAWING_PANE}:${drawingId}`;

export const setPaneRect = (key: string, rect: PaneRect | null): void => {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) rects.delete(key);
  else rects.set(key, { left: rect.left, top: rect.top, width: rect.width, height: rect.height });
};

export const paneRect = (key: string): PaneRect | null => {
  const r = rects.get(key);
  return r ? { ...r } : null;
};

/**
 * What a model plot's "Current viewport" plots: the ACTIVE VIEWPORT, the pane
 * with the border (`activeViewport`). ⚠ It was a separate record until
 * 2026-10-06, with no border of its own — two answers to "which pane"; the
 * ruling made the border and this one source.
 */
export const pointedPane = (drawingId: string): string => activeViewport(drawingId);

/** True when `paneId` is open and shows this drawing. */
export const paneShows = (paneId: string, drawingId: string | undefined): boolean =>
  panes.has(paneId) && showsDrawing(paneId, drawingId);

/**
 * The camera a named view should record.
 *
 * **The ACTIVE 3D pane's when one is open, and the 2D pane's window otherwise** —
 * and the second case needs no special direction, because §16.1 says the 2D pane
 * IS a top view of the same world. So one record covers every pane and there is
 * no "which pane was this saved from" tag to carry.
 *
 * **This is §16.4's rule AMENDED by §16.18 rather than reversed.** §16.4
 * rejected following focus, on the grounds that a save whose content depends on
 * where the pointer last was is a coin flip — and with one 3D pane there was a
 * principled answer that needed no focus at all. A four-up removes that answer:
 * three panes, no rule but "the one you are working in". What makes focus
 * acceptable now is that §16.18 draws a BORDER on the active viewport, so the
 * thing being followed is visible and chosen rather than invisible. With a single
 * 3D pane this returns exactly what it always did.
 */
export function currentCamera(drawingId?: string): ViewCamera {
  // The ACTIVE pane when one is open, falling back to any open pane so that a
  // drafter who has never clicked into one still gets a camera rather than the
  // 2D window (spec.md §16.18) — of `drawingId`'s panes when one is named.
  // ⚠ The ACTIVE VIEWPORT — the pane with the border. When that is the 2D
  // pane, the record is the 2D window even with 3D panes open: a four-up whose
  // border is on the 2D pane must not save the isometric beside it.
  const id = activeViewport(drawingId);
  const pane3d = id === DRAWING_PANE ? undefined : panes.get(id);
  if (pane3d) return { ...pane3d, target: { ...pane3d.target } };
  const top = PRESET_VIEWS.top;
  return {
    azimuth: top.azimuth,
    elevation: top.elevation,
    halfHeight: pane2d?.halfHeight ?? DEFAULT_HALF_HEIGHT,
    target: { x: pane2d?.centre.x ?? 0, y: pane2d?.centre.y ?? 0, z: 0 },
  };
}

/** Test seam: forget what the panes have published. */
export function resetCurrentView(): void {
  angles = PRESET_VIEWS[DEFAULT_VIEW];
  panes.clear();
  paneDrawing.clear();
  anglesByDrawing.clear();
  activePaneId = null;
  pane2d = null;
  aspects.clear();
  rects.clear();
  // ⚠ Not `panes2d`: a 2D pane still MOUNTED in a test survives a reset, as
  // it always has — ZOOM reads it.
  chosen.clear();
}
