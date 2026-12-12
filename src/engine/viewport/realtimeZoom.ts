import { sameView, type SavedView } from "./viewHistory";

/**
 * ZOOM's REAL-TIME mode (spec.md §2.2) — Enter at ZOOM's first prompt, as in
 * other CAD programs: drag UP to zoom in, DOWN to zoom out, about the pane's
 * centre, until Enter keeps the view or Esc goes back to where it started.
 *
 * Pure, and tested here; the pane that drives it (`DrawingView`) is mounted in
 * `pointerReliability.test.tsx`. The pane's part is to call `RealtimeDrag.step`
 * on each pointer move and apply the ratio it returns, and `realtimeEnd` once.
 */

/**
 * The zoom a vertical drag of `dy` CSS px asks for, in a pane `paneH` px tall.
 *
 * **Half the pane's height doubles the magnification** — up for in, down for
 * out — as the conventional one does: its real-time zoom is 100% from the middle of the
 * window to its edge. Exponential rather than linear, so a drag down and back
 * up to where it began returns EXACTLY to the start (`2^a · 2^-a`), and a drag
 * twice as far is twice as many doublings rather than a factor that reaches
 * zero partway down the pane.
 *
 * ⚠ Screen Y points DOWN, so an upward drag is a NEGATIVE `dy`.
 * ⚠ 1 — no zoom — for a pane with no height (a hidden panel reports nothing)
 * or a distance that is not a number, so no NaN reaches the camera.
 */
export function realtimeFactor(dy: number, paneH: number): number {
  if (!(paneH >= 1) || !Number.isFinite(dy)) return 1;
  return 2 ** (-dy / (paneH / 2));
}

/**
 * One press-drag-release of real-time zoom.
 *
 * Each `step` returns the factor to apply ON TOP of what this drag has already
 * applied — so the pane can keep using the incremental `zoomAt` every other
 * gesture uses, and the view after any move is the start view zoomed by
 * `realtimeFactor` of the whole distance, not a sum of rounded steps.
 */
export class RealtimeDrag {
  private applied = 1;

  constructor(
    private readonly y0: number,
    private readonly paneH: number,
  ) {}

  step(y: number): number {
    const f = realtimeFactor(y - this.y0, this.paneH);
    const ratio = f / this.applied;
    this.applied = f;
    return ratio;
  }
}

/** A view and the history stack it belongs to — `viewHistory.ts`'s keys. */
export interface KeyedView {
  key: string;
  view: SavedView;
}

/**
 * How real-time mode ENDS: what to restore, and what to record for ZOOM
 * Previous.
 *
 * - **Enter keeps** the view, and the whole session — every drag, and any
 *   wheel notch in between, which the pane does not record while the mode is
 *   on — is ONE change: the view it started from.
 * - **Esc goes back** to the start view, and records nothing: nothing changed.
 * - ⚠ **Neither, if the drafter is no longer in the same space or window** —
 *   a tab switch or a double-click out of a viewport mid-mode. The start view
 *   belongs to a stack that is not on screen, and restoring it would move a
 *   view the drafter is not looking at.
 */
export function realtimeEnd(
  start: KeyedView,
  now: KeyedView,
  keep: boolean,
): { restore: SavedView | null; record: { key: string; before: SavedView; after: SavedView } | null } {
  if (start.key !== now.key) return { restore: null, record: null };
  if (keep) return { restore: null, record: { key: start.key, before: start.view, after: now.view } };
  return { restore: sameView(start.view, now.view) ? null : start.view, record: null };
}

/**
 * **Which drawings have a real-time ZOOM RUNNING** — the command's half of the
 * mode, which the pane's half answers to.
 *
 * ⛔⛔ **The pane's mode could outlive the command.** ZOOM tells the pane the
 * mode began and ended on `view:realtime`, and that event carries no drawing,
 * so it is gated to the ACTIVE document's pane (`paneViewGate.ts`) like every
 * other view event. A ZOOM that ended while its drawing was NOT in front — its
 * session cancelled by a driver, or from its own pane while a split kept another
 * tab active (not yet driven) — sent its end to a pane that ignored it, and the
 * drawing's pane stayed in real-time mode with no command running: **every left
 * press there was a zoom drag, for good** (reported 2026-10-07: a click did
 * nothing; measured in `pointerReliability.test.tsx`).
 *
 * ⚠ So the pane asks HERE before it treats a press as a zoom, and drops a mode
 * whose command has gone. The event still does the work when it arrives — the
 * keep's ZOOM Previous record, the cancel's way back — and this is only the
 * truth it can be checked against when it did not.
 *
 * ⚠ Keyed by DRAWING because sessions are per document: ZOOM can be in its
 * real-time prompt in two tabs at once, and ending one must not end the other.
 */
const running = new Set<string>();

/** ZOOM entered real-time mode on this drawing. */
export function realtimeBegins(drawingId: string): void {
  running.add(drawingId);
}

/** ZOOM's real-time mode on this drawing is over, however it ended. */
export function realtimeEnds(drawingId: string): void {
  running.delete(drawingId);
}

/** Is a real-time ZOOM running on this drawing? */
export function realtimeRunning(drawingId: string): boolean {
  return running.has(drawingId);
}
