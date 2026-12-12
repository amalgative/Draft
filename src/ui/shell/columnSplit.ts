/**
 * How the DEFAULT layout divides the right-hand column between Layers (and the
 * Sheet panel, which tabs with it) on top and the Properties / History stack
 * below (fix/066-small-five).
 *
 * ⚠⚠ **It was an even split, by default rather than by decision.** `addPanel`
 * with `direction: "below"` and no `initialHeight` makes dockview DISTRIBUTE
 * the column, so the stack got half: 232 px of a 463 px dock on a 1436 × 771
 * window (measured in the real app, headless) — under its 280 floor, while the
 * stack holds the panels with the most rows (every property of the selection,
 * every step of History).
 *
 * The stack now takes a SHARE of the column, `STACK_SHARE`, raised to
 * `STACK_FLOOR`; on a column too short for both that and Layers'
 * `LAYERS_FLOOR` the split is left to dockview. A drafter's own drag is never
 * re-applied over — this is the shipped arrangement only, used when the
 * default layout is built (first run, WSRESET).
 *
 * ⚠ Pure, over a number, so it is testable without a dock; `App.tsx` reads the
 * dock's height and makes the one `setSize` call.
 */

/** The stack's share of the column when both floors are already met. */
export const STACK_SHARE = 0.55;
/** What the Properties / History stack needs to be worth having open. */
export const STACK_FLOOR = 280;
/** What Layers needs: its tab, its header row and a few layers. */
export const LAYERS_FLOOR = 160;

/**
 * The heights of the column's two groups, or null to leave dockview's even
 * split — on a column with no room for both floors, where any other choice
 * starves one panel to feed the other.
 *
 * ⚠ At `LAYERS_FLOOR + STACK_FLOOR` and above both floors hold: the stack is at
 * least `STACK_FLOOR`, and its share is at most `column - LAYERS_FLOOR` there
 * (0.55 × 440 = 242 ≤ 280).
 */
export function defaultColumnSplit(column: number): { layers: number; stack: number } | null {
  if (!Number.isFinite(column) || column < LAYERS_FLOOR + STACK_FLOOR) return null;
  const stack = Math.max(Math.round(column * STACK_SHARE), STACK_FLOOR);
  return { layers: column - stack, stack };
}
