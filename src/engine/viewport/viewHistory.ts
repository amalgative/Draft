import { viewWindow, windowCamera, type CameraState, type Point } from "./camera";

/**
 * ZOOM Previous's VIEW HISTORY (spec.md §2.2) — the views a pane showed before
 * each ZOOM or pan, newest last, so `ZOOM P` can walk back through them.
 *
 * ⚠⚠ **The 2D pane kept no history at all before this** (`plan.md`'s "ZOOM's
 * classic options" census: *"There is no view history to stand on"*). It held
 * ONE camera, in a ref, and every gesture overwrote it. So Previous is a history
 * first and an option second, and the history is this file — pure, and tested
 * here, because `DrawingView` is mounted by no test.
 *
 * ## What is kept, and by what key
 *
 * - **One stack per SPACE, and one per VIEWPORT on a sheet.** Model space and
 *   each sheet have their own pane camera, and other CAD programs keep a history per
 *   viewport too: zooming through a sheet's window and then saying `ZOOM P` on
 *   the sheet must not undo the window's zoom, and the other way round.
 *   `historyKey` builds the key; `historyKeyFor` says which one a drawing is
 *   in NOW.
 * - **Bounded at ten**, as the conventional history is. The OLDEST falls off.
 * - **Per drawing** (`viewHistoryFor`), which is per PANE: a drawing has at most
 *   one 2D pane (`App.tsx`'s *"ONE OR THE OTHER, never both"*), so the drawing's
 *   id names the pane. Held at module level rather than in the pane so that a
 *   COMMAND can read it — `ZOOM P` refuses in words when there is nothing to go
 *   back to, and a history only the pane could see could not say so.
 *
 * ## What one entry is
 *
 * A pane's camera is a scale and a PIXEL offset, which mean nothing once the
 * pane is resized, so a pane view is kept as what it SHOWS — a centre and a
 * half-height in world units, the form a named view uses (`viewWindow` /
 * `windowCamera`). A viewport's view is kept as the two fields the entity
 * itself stores, its target and its scale — exact, and restorable without any
 * pane at all.
 *
 * ## ⚠ One change, one entry — and a run of wheel notches is ONE change
 *
 * The entry recorded is the view BEFORE a change. A ZOOM option or a named view
 * is one change (`note` with no run). A wheel spin is twenty notches, and twenty
 * entries would push every earlier view off a ten-deep stack in a single flick —
 * so notches arriving within `WHEEL_SETTLE_MS` of each other are a RUN, and a
 * run records only the view it started from. A middle-button drag is a run too,
 * with no idle limit: it ends when the button comes up.
 *
 * ⚠ A change that changed NOTHING is not recorded — an Extents when already at
 * the extents would otherwise leave an entry equal to the view on screen, and
 * the next `ZOOM P` would appear to do nothing.
 */

/** How many views a stack keeps — the conventional ten. */
export const VIEW_HISTORY_LIMIT = 10;

/**
 * How long the wheel may rest before the next notch starts a NEW change, in ms.
 *
 * Half a second: shorter than the pause between two deliberate zooms, longer
 * than the gap between notches of one spin (a detent wheel spun by hand reports
 * every 20–60 ms).
 */
export const WHEEL_SETTLE_MS = 500;

/** A view a pane or a viewport showed — see the module note for the two forms. */
export type SavedView =
  | { kind: "pane"; centre: Point; halfHeight: number }
  | { kind: "viewport"; id: string; target: Point; scale: number };

/**
 * A continuous gesture: every `note` carrying the same `id`, for the same key,
 * within `idleMs` of the previous one, is part of ONE change.
 */
export interface ViewRun {
  id: string;
  /** Milliseconds, from any monotonic clock the caller uses consistently. */
  now: number;
  /** The rest that ends the run. `Infinity` for a drag, which ends on release. */
  idleMs: number;
}

/** Exactly the same view — no tolerance, because "nothing changed" is exact. */
export function sameView(a: SavedView, b: SavedView): boolean {
  if (a.kind === "pane" && b.kind === "pane") {
    return a.centre.x === b.centre.x && a.centre.y === b.centre.y && a.halfHeight === b.halfHeight;
  }
  if (a.kind === "viewport" && b.kind === "viewport") {
    return a.id === b.id && a.target.x === b.target.x && a.target.y === b.target.y && a.scale === b.scale;
  }
  return false;
}

/** What a pane's camera shows, as a history entry. */
export function paneView(cam: CameraState, w: number, h: number): SavedView {
  const { centre, halfHeight } = viewWindow(cam, w, h);
  return { kind: "pane", centre, halfHeight };
}

/** The camera that shows a pane entry again in a (w, h) pane. */
export function paneCamera(
  v: Extract<SavedView, { kind: "pane" }>,
  w: number,
  h: number,
): CameraState {
  return windowCamera(v.centre, v.halfHeight, w, h);
}

/** A viewport's view, as a history entry — the entity's own two fields. */
export function viewportView(v: { id: string; target: Point; scale: number }): SavedView {
  return { kind: "viewport", id: v.id, target: { x: v.target.x, y: v.target.y }, scale: v.scale };
}

/**
 * The stack a view belongs to: a space, or a viewport in it.
 *
 * ⚠ The separator is a NUL, which no space id and no entity id contains, so a
 * sheet called `a|b` cannot collide with sheet `a`'s viewport `b`.
 */
export function historyKey(space: string, viewportId: string | null): string {
  return viewportId === null ? space : `${space}\u0000${viewportId}`;
}

/**
 * The stack a drawing's NEXT change would go to — the activated viewport's,
 * when the gesture would move it, and the space's otherwise.
 *
 * ⚠⚠ **A LOCKED viewport is the SPACE's**, and that is the pane's rule rather
 * than a choice made here: inside a locked window a pan or a zoom falls back to
 * moving the sheet (`DrawingView`'s `applyView`), so the view that changed — and
 * the one `ZOOM P` must restore — is the sheet's.
 */
export function historyKeyFor(d: {
  activeSpace: string;
  activeViewportEntity(): { id: string; locked: boolean } | null;
}): string {
  const v = d.activeViewportEntity();
  return historyKey(d.activeSpace, v && !v.locked ? v.id : null);
}

/**
 * The view on screen NOW, under the key a change to it would be recorded in —
 * the activated window's own fields when a gesture would move the window, and
 * the pane's camera otherwise. One rule with `historyKeyFor`, so the view and
 * its key cannot come from two different answers.
 */
export function viewNow(
  d: {
    activeSpace: string;
    activeViewportEntity(): { id: string; locked: boolean; target: Point; scale: number } | null;
  },
  paneCam: CameraState,
  w: number,
  h: number,
): { key: string; view: SavedView } {
  const v = d.activeViewportEntity();
  if (v && !v.locked) return { key: historyKey(d.activeSpace, v.id), view: viewportView(v) };
  return { key: historyKey(d.activeSpace, null), view: paneView(paneCam, w, h) };
}

export class ViewHistory {
  private readonly stacks = new Map<string, SavedView[]>();
  private run: { key: string; id: string; last: number } | null = null;

  constructor(readonly limit = VIEW_HISTORY_LIMIT) {}

  /**
   * A change happened under `key`: the view went from `before` to `after`.
   * Returns whether an entry was pushed.
   *
   * With a `run`, a note continuing the open run — same id, same key, within its
   * idle limit — pushes nothing: the run already recorded where it started.
   */
  note(key: string, before: SavedView, after: SavedView, run?: ViewRun): boolean {
    if (sameView(before, after)) return false;
    if (run) {
      const open = this.run;
      const continues =
        open !== null &&
        open.id === run.id &&
        open.key === key &&
        run.now - open.last <= run.idleMs;
      this.run = { key, id: run.id, last: run.now };
      if (continues) return false;
    } else {
      this.run = null;
    }
    const stack = this.stacks.get(key) ?? [];
    stack.push(before);
    while (stack.length > this.limit) stack.shift();
    this.stacks.set(key, stack);
    return true;
  }

  /**
   * Take the newest entry under `key`, or null when there is none.
   *
   * ⚠ Ends any open run: a wheel notch straight after `ZOOM P` is a new change,
   * and must record the view `ZOOM P` restored rather than fold into a run
   * that began before it.
   */
  previous(key: string): SavedView | null {
    this.run = null;
    const stack = this.stacks.get(key);
    return stack?.pop() ?? null;
  }

  /** How many views `key` can go back through. */
  depth(key: string): number {
    return this.stacks.get(key)?.length ?? 0;
  }

  /** End any open run — a drag's release. */
  endRun(): void {
    this.run = null;
  }

  clear(): void {
    this.stacks.clear();
    this.run = null;
  }
}

const histories = new Map<string, ViewHistory>();

/** The history of the pane showing drawing `id` — created on first use. */
export function viewHistoryFor(drawingId: string): ViewHistory {
  let h = histories.get(drawingId);
  if (!h) {
    h = new ViewHistory();
    histories.set(drawingId, h);
  }
  return h;
}

/**
 * Forget a drawing's views — OPEN handed the drawing new contents, and a view
 * of the old contents is not a "previous" view of these.
 */
export function forgetViewHistory(drawingId: string): void {
  histories.delete(drawingId);
}

/** ⚠ Tests only: every drawing's history, gone. */
export function resetViewHistories(): void {
  histories.clear();
}
