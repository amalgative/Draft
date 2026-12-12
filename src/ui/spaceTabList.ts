import type { StringKey } from "../i18n/catalog";
import { MODEL_SPACE, type SpaceId } from "../engine/scene/layout";
import type { Drawing } from "../engine/scene/drawing";

/**
 * The MODEL + SHEET tabs, as data (spec.md §9, §11.4).
 *
 * ⚠ **Paper space was fully built and had no visible surface at all.** Layouts,
 * viewports, per-viewport scales and cameras, layer overrides, PAGESETUP and
 * plotting were all there, and the only way to reach a sheet was to know that
 * `LAYOUT Set` exists. `drawing.layouts()` had exactly ONE reader in the whole
 * UI — §14 gap 4's plot preview — so a drafter could not see that a sheet
 * existed, let alone that they could make another.
 *
 * A separate module from the component for the reason every table here is: the
 * ORDER, the labels and which tab is current are decisions worth asserting, and a
 * React component is not the place to assert them from.
 */

export interface SpaceTab {
  /** What `setSpace` takes. */
  space: SpaceId;
  /**
   * ⚠⚠ CANONICAL, and the fallback. `labelKey` beside it is what RENDERS —
   * but ONLY the model tab has one. A sheet's label is the layout's NAME,
   * which is a drafter's own text and must never be translated.
   */
  label: string;
  readonly labelKey?: StringKey;
  /** True for the one the drawing is in. */
  active: boolean;
  /**
   * Can it be closed? The model cannot — it is not a sheet, it is the drawing.
   *
   * ⚠ The LAST sheet can be, deliberately: §13.1a's plot commands make one when
   * there are none, so a drawing with no sheets is a state the app now recovers
   * from by itself. Forbidding it would be protecting the drafter from something
   * that is no longer a problem.
   */
  closable: boolean;
}

/**
 * Model first, then the sheets in the order the drawing holds them.
 *
 * ⚠ **NOT sorted by name.** `layouts()` is insertion order, which is the order a
 * drafter made them in and the order a set of drawings is issued in — A-101
 * before A-102 because that is how they were created. Alphabetical would put
 * "Sheet 10" between "Sheet 1" and "Sheet 2".
 */
export function spaceTabs(drawing: Drawing): SpaceTab[] {
  const active = drawing.activeSpace;
  return [
    {
      space: MODEL_SPACE,
      label: "Model",
      labelKey: "spaceTabs.model",
      active: active === MODEL_SPACE,
      closable: false,
    },
    ...drawing.layouts().map((l) => ({
      space: l.id,
      label: l.name,
      active: active === l.id,
      closable: true,
    })),
  ];
}
