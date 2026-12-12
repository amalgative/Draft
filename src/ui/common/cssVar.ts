/**
 * A CSS custom property's current value, with a fallback.
 *
 * Shared rather than duplicated because both panes read the same theme
 * variables and a second copy would be the place one of them drifts: the 3D
 * pane's selection highlight has to be the colour the 2D pane draws with, or a
 * selection made in one reads as something else in the other.
 */
export function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}
