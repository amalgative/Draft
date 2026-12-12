/**
 * **Which 2D pane a view command is FOR** — and the rule that a pane which is
 * not it neither moves nor speaks.
 *
 * ⛔⛔ **Every mounted `DrawingView` applied every `view:*` event.** The events
 * carry no document: ZOOM, PAN, VIEW and IMPORT's closing ZOOM E all mean "the
 * drawing the drafter is looking at", and while there was one pane that was
 * whichever pane heard it. Since 2026-08-12 there is one pane PER OPEN DRAWING,
 * and dockview keeps a background tab's component MOUNTED with its element
 * detached — so a hidden tab fitted the active tab's ZOOM E into ZERO pixels,
 * kept that camera, and wrote it into the ONE store camera the status bar's
 * readout shows. Found by the PM driving the built app on 2026-10-03, the day
 * IMPORT began opening a tab per file: two imports, click back to the first,
 * an empty view, and a readout of the OTHER tab's zoom. ZOOM E there read 0×.
 *
 * ⛔ **And it was data damage, not only a picture.** When the hidden tab came
 * back, its resize recorded the zero-pixel camera as `Drawing.savedView` — the
 * view a SAVE writes and an OPEN reopens on. Measured: doors' saved view went
 * from a 16-unit window on its geometry to a 12,000-unit one with the geometry
 * in its corner (`hiddenTabViews.test.tsx`).
 *
 * The answer, for a pane showing `paneDrawingId`:
 * - **not the active document → ignore.** Its drawing was not the one asked
 *   about. Nothing is held either: a ZOOM Previous or a named view held for a
 *   size would land on the WRONG drawing when the tab came back.
 * - **the active document, with no pixels → hold**, and apply when the pane has
 *   a size — dockview lays a new tab out after its first render, and a window
 *   fitted into nothing is not a camera (the rule `pendingWindow` already had).
 * - **otherwise → act.**
 *
 * ⚠ Pure, and outside the component, so the rule is testable here; the WIRING
 * is tested by mounting two real panes (`hiddenTabViews.test.tsx`) and guarded
 * at the source (`paneViewGate.test.ts`: every `view:` listener goes through
 * `gated`).
 */

export type PaneViewAnswer = "act" | "hold" | "ignore";

/** A pane narrower or shorter than this has nothing to fit a view into. */
const MIN_PANE_PX = 2;

/**
 * ⚠⚠ **THE rule — the one definition of "the pane this is for".** A pane showing
 * `paneDrawingId` is a target of a document-less view command exactly when that
 * drawing is the active document. The 2D gate below and the 3D one
 * (`activeDocumentOnly`) both answer through it, so they cannot drift apart.
 */
export function isActiveDocumentPane(
  paneDrawingId: string,
  activeDrawingId: string | null,
): boolean {
  return paneDrawingId === activeDrawingId;
}

export function paneViewAnswer(
  paneDrawingId: string,
  activeDrawingId: string | null,
  w: number,
  h: number,
): PaneViewAnswer {
  if (!isActiveDocumentPane(paneDrawingId, activeDrawingId)) return "ignore";
  return w < MIN_PANE_PX || h < MIN_PANE_PX ? "hold" : "act";
}

/**
 * **The 3D pane's gate** — the same rule, without the hold.
 *
 * ⛔ Found beside the 2D defect on 2026-10-03 and fixed the same day: every
 * mounted `View3D` answered `view3d:preset`, `view:restore`, `view3d:glide` and
 * `view3d:orbit`. A preset or a glide with no pane id means "every 3D pane" by
 * design (§16.18's four-up turns together on `VIEW Top`), and `view:restore`
 * carried no filter at all — so `VIEW Front`, a named view, PLAN or `ORBIT
 * Level` in one tab re-aimed the 3D panes and corner views of EVERY open
 * drawing. A pane id still narrows to one pane; this narrows "every pane" to
 * every pane OF THE ACTIVE DRAWING, which is what the command was typed into.
 *
 * ⚠ **No hold, and deliberately.** The 2D pane holds because its camera is a
 * scale and an offset measured against its pixels, so a fit into none is no
 * camera. The 3D camera is world quantities (`Orbit`: angles, a target, a
 * half-height) and a preset applied with no pixels is the same preset — and a
 * pane of a drawing that is NOT active must not hold anything either, for the
 * 2D gate's reason: it would land on the wrong drawing when the tab came back.
 *
 * Pure, and outside the component, so the rule is testable here; the WIRING is
 * mounted in `hiddenTab3dViews.test.tsx` and guarded at the source
 * (`paneViewGate.test.ts`).
 */
export function activeDocumentOnly(
  paneDrawingId: string,
  activeDrawingId: () => string | null,
): <A>(fn: (payload: A) => void) => (payload: A) => void {
  return (fn) => (payload) => {
    if (isActiveDocumentPane(paneDrawingId, activeDrawingId())) fn(payload);
  };
}

export interface PaneViewGate {
  /**
   * Wrap a `view:*` listener so it runs only for the active document's pane,
   * and waits for a size when that pane has none.
   */
  gated<A>(fn: (payload: A) => void): (payload: A) => void;
  /**
   * May this pane write the SHARED camera (the readout) now? Only the active
   * document's, and only with a size — a hidden pane's camera is not what the
   * drafter is looking at, and one measured over no pixels is not a camera.
   */
  publishes(): boolean;
  /** Run what was held, in order, if the pane now has a size. */
  flush(): void;
  /** Forget what was held — the drawing was handed new contents. */
  drop(): void;
}

export function paneViewGate(
  paneDrawingId: string,
  size: () => { w: number; h: number },
  activeDrawingId: () => string | null,
): PaneViewGate {
  let held: (() => void)[] = [];
  const answer = (): PaneViewAnswer => {
    const { w, h } = size();
    return paneViewAnswer(paneDrawingId, activeDrawingId(), w, h);
  };
  const hasSize = (): boolean => {
    const { w, h } = size();
    return w >= MIN_PANE_PX && h >= MIN_PANE_PX;
  };
  return {
    gated: (fn) => (payload) => {
      const a = answer();
      if (a === "act") fn(payload);
      else if (a === "hold") held.push(() => fn(payload));
    },
    publishes: () => answer() === "act",
    flush: () => {
      // ⚠ Applied even if another tab has since been fronted: it was asked of
      // THIS drawing while it was the active one, and a size is the only thing
      // it was waiting for.
      if (!held.length || !hasSize()) return;
      const run = held;
      held = [];
      for (const fn of run) fn();
    },
    drop: () => {
      held = [];
    },
  };
}
