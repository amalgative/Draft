/**
 * ⛔⛔ **The status bar at a narrow width — fix/125, 2026-10-31.** The owner: fix
 * now. Measured at 900 px on main: the toggles ran off the bar's right end, taking
 * LWT and the settings gear with them — the gear being the one door to the chrome
 * a drafter may have hidden.
 *
 * The rule, in priority order:
 *   1. The **readouts** (coordinates, zoom, layer, scale) keep their room — they
 *      never shrink; they are what a drafter reads while drawing.
 *   2. The **gear** is ALWAYS visible, at the bar's right end.
 *   3. The **toggles** take what is left, in their order; those that do not fit
 *      go behind a `»` (just before the gear), LAST first, its menu one On / Off
 *      row each — the same pattern as the activity bar's row (fix/124).
 *   4. With the **activity bar at the Bottom** (fix/124), the free middle keeps
 *      room for a few of its buttons and its own `»` (`RAIL_KEEP_PX`) before the
 *      toggles are given the rest; the rail's row then overflows into its own `»`
 *      inside that room. Both stay reachable at any width.
 */

/** The free middle kept for the activity bar's row when it sits in the bar: four buttons and its ». */
export const RAIL_KEEP_BUTTONS = 4;

/**
 * How many toggles fit: as many as their measured widths allow in `room` px, each
 * after a `gap`, leaving space for the `»` (`more` px) when not all fit.
 */
export function fitToggles(widths: readonly number[], room: number, gap: number, more: number): number {
  const total = widths.reduce((s, w) => s + w + gap, 0);
  if (total <= room) return widths.length;
  let used = more + gap;
  let n = 0;
  for (const w of widths) {
    if (used + w + gap > room) break;
    used += w + gap;
    n++;
  }
  return n;
}

/**
 * The room the toggles have: the bar's inner right edge, minus the gear and its
 * gap, minus where the readouts end, the free middle's minimum and its gaps.
 */
export function toggleRoom(geo: {
  barInnerRight: number;
  gearWidth: number;
  readoutsEnd: number;
  middleMin: number;
  gap: number;
}): number {
  return Math.max(0, geo.barInnerRight - geo.gearWidth - geo.gap - (geo.readoutsEnd + geo.gap + geo.middleMin + geo.gap));
}
