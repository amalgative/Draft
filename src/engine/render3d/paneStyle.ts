import { activePane, drawingPaneBordered, MAIN_3D_PANE, paneFor } from "./currentView";
import type { VisualStyle } from "./visualStyle";

/**
 * Which visual style each 3D pane is showing (spec.md §16.7, §16.18).
 *
 * **The third of §16.18's three de-singletonings, and the last.** The other two —
 * one camera slot, and preset events with no pane id — were dealt with when the
 * four-up landed; this one was recorded there as "the separable one" and left.
 * §16.7 has said since it was written that a style is "current per pane and per
 * viewport", and a four-up is what makes it matter: the elevations want Wireframe
 * and the isometric wants Shaded, which is the whole reason to look at all four
 * at once.
 *
 * **Beside `currentView` rather than inside it**, because that module answers
 * where a pane is LOOKING and this answers how it is DRAWN — but keyed by the
 * same pane ids, and reading `activePane()` from it so there is one answer to
 * "which pane does a command act on".
 *
 * **No fallback lives here.** A pane with no entry answers null and the CALLER
 * resolves it, because the default is a persisted preference in the settings
 * store and the engine may not read that (`plan.md` §3.2). It is also why
 * `initPaneStyle` exists: a pane captures the default WHEN IT OPENS, so a later
 * `VS` in another pane cannot reach back and change it.
 */
const styles = new Map<string, VisualStyle>();

/** The style this pane is showing, or null when it has not been told. */
export const paneStyle = (paneId: string): VisualStyle | null => styles.get(paneId) ?? null;

export const setPaneStyle = (paneId: string, style: VisualStyle): void => {
  styles.set(paneId, style);
};

/**
 * Give a pane its opening style, without disturbing one it already has.
 *
 * ⚠ **Capturing it at open time is what keeps panes independent.** If an unset
 * pane resolved to the store's default at every read, then `VS` in pane 1 —
 * which writes that default so the field stays settable by a command (§11.1) —
 * would visibly change pane 3 as well. That is the four-up failing at exactly
 * the thing it exists for.
 */
export const initPaneStyle = (paneId: string, fallback: VisualStyle): VisualStyle => {
  const existing = styles.get(paneId);
  if (existing) return existing;
  styles.set(paneId, fallback);
  return fallback;
};

/** Forget a pane, as it closes. */
export const forgetPaneStyle = (paneId: string): void => {
  styles.delete(paneId);
};

/**
 * The pane a style command acts on, and its current style (spec.md §16.18).
 *
 * The ACTIVE pane when one is open. With no 3D pane at all there is nothing to
 * act on — and `MAIN_3D_PANE` is the answer rather than null, so a `VS` typed
 * before the pane is opened is remembered by the pane that opens next rather
 * than dropped.
 */
export const styleTarget = (drawingId?: string): string =>
  // ⚠ By DRAWING when the caller has one: the active pane may be a pane of a
  // drawing in another tab, and `VS` typed here must not restyle that one
  // (`currentView.ts`, `paneDrawing`).
  (drawingId === undefined ? activePane() : paneFor(drawingId)) ?? MAIN_3D_PANE;

/**
 * ⚠⚠ **Whether a style command must REFUSE: the 2D pane is the active viewport**
 * (decided 2026-10-06) — the drafter clicked it, it has the border, and a 3D pane
 * of this drawing is open beside it.
 *
 * Since the 2D pane could be active, `styleTarget` above still answered the
 * LAST 3D pane clicked, so `VS` restyled a pane the drafter was not in while
 * the border sat on the one they were. §16.7 makes the 2D pane Wireframe full
 * stop, so there is nothing to restyle there: the command says which pane to
 * click instead. Every door that STYLES "the current pane" asks this one
 * question — `VS`, `HIDE`, the status-bar chip, `VIEW Restore`'s style.
 *
 * ⚠ With NO 3D pane open the 2D pane is active only by default, nothing can be
 * clicked instead, and `VS` keeps its older meaning: the style the next 3D pane
 * opens with (`styleTarget`'s `MAIN_3D_PANE`).
 */
export const styleRefusedFor2d = (drawingId: string): boolean => drawingPaneBordered(drawingId);

/** Test seam: forget every pane's style. */
export const resetPaneStyles = (): void => {
  styles.clear();
};
