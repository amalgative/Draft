import type { SnapOverride } from "./snap";

/**
 * The one-shot snap override a drafter has armed (spec.md §2.5, §16.6).
 *
 * "Choosing a type forces that type only, for the next pick, ignoring the global
 * toggles... The override survives cursor movement, so the marker previews the
 * forced type, and is consumed by the pick that follows."
 *
 * **Module state rather than a ref in a pane**, and the reason is the second pane.
 * It lived in `DrawingView` while there was one place to arm it from; §16.6 gives
 * the 3D pane point input, so it has a Shift+right-click too — and two refs would
 * be two answers to "what is armed", which is how a drafter arms Midpoint in one
 * pane and picks in the other and gets whatever the global toggles say. It is the
 * same shape §16.13's sub-selection already uses for the same reason.
 *
 * ⚠ **Armed once, consumed once.** `consume` is called at the moment a point is
 * COMMITTED and never while previewing — a cursor move would otherwise burn the
 * override before the drafter clicked, and the marker would show the forced type
 * for exactly one frame.
 */
let armed: SnapOverride | null = null;

/** What is armed, for the marker preview and for the menu's tick. */
export const currentOverride = (): SnapOverride | null => armed;

/** Arm a type — or `"none"`, which suppresses snapping for the next pick. */
export const armOverride = (o: SnapOverride | null): void => {
  armed = o;
};

/**
 * Take what is armed and disarm it.
 *
 * Returns what was armed so the caller can use it for the pick it is committing:
 * reading and clearing in one call is what stops a second consumer seeing an
 * override that has already been spent.
 */
export function consumeOverride(): SnapOverride | null {
  const was = armed;
  armed = null;
  return was;
}
