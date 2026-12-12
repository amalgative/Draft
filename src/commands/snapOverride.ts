import { snapLabel, type SnapKind, type SnapOverride } from "../engine/snap/snap";
import { t } from "../i18n/t";

/**
 * The Shift+right-click object-snap override menu (spec.md §2.5).
 *
 * Choosing a type forces THAT type only for the next pick, ignoring the global
 * per-type toggles and even the master OSNAP toggle — `constrain` already
 * honours that, and `findSnap` already takes a single-type override. All that
 * was missing was a way to ask for one.
 *
 * As with the right-click menu, the contents are pure and live here so they can
 * be tested; DrawingView owns the event wiring and the one-shot lifetime.
 */

/**
 * Menu order, inherited from the conventional snap menu rather than derived.
 *
 * It is deliberately NOT the priority-tier order of §2.5: tiers exist to resolve
 * which snap wins when several are in range, which is a different question from
 * where a drafter's eye expects to find "Midpoint" in a list they have used for
 * years. Tier 1 of the familiarity principle applies — this is muscle memory,
 * and matching it is free.
 */
export const SNAP_MENU_ORDER: readonly SnapKind[] = [
  "endpoint",
  "midpoint",
  "intersection",
  // Beside the true Intersection, which is where a drafter looks for it and what
  // §16.6 means by ranking the two together.
  "apparent",
  "center",
  // Directly after Centre, where other CAD programs put it and where a drafter reaching
  // for "the middle of this thing" will look — the two answers differ only on a
  // shape that is not a circle, so they belong side by side.
  "gcenter",
  "quadrant",
  "tangent",
  "perpendicular",
  // Where other CAD programs put Parallel: after the two other snaps measured from the
  // last point, and above Node.
  "parallel",
  "node",
  // Where other CAD programs put Insertion in their own list, which is the point
  // of this ordering: it is muscle memory, and matching it is free.
  "insert",
  // ⚠ Extension goes ABOVE Nearest and below Insertion, which is where other CAD
  // programs put it — and forcing it is a real gesture rather than a curiosity: it says
  // "this pick is on the continuation of something", which is exactly when a
  // stray Endpoint or Nearest nearby would otherwise take it.
  "extension",
  "nearest",
];

export interface SnapOverrideItem {
  /** The type to force, or `"none"` to suppress snapping for the next pick. */
  kind: SnapOverride;
  label: string;
  checked: boolean;
  disabled: boolean;
  separatorBefore: boolean;
}

export interface SnapOverrideMenuState {
  /** The override already armed, if any. */
  current: SnapOverride | null;
  /**
   * Does the active request have a previous point? Perpendicular and Tangent are
   * computed relative to it (§2.5), so without one they cannot resolve.
   */
  hasBasePoint: boolean;
}

/** Types that need the command's previous point to mean anything (§2.5). */
const NEEDS_BASE_POINT: ReadonlySet<SnapKind> = new Set<SnapKind>([
  "perpendicular",
  "tangent",
]);

/**
 * Build the override menu.
 *
 * Perpendicular and Tangent are shown but DISABLED without a previous point,
 * rather than hidden. Hiding them would make the menu change shape between
 * prompts of the same command, so a drafter reaching for the fourth item down
 * would sometimes hit Tangent and sometimes Node. A greyed row keeps the
 * positions stable and says why the option is unavailable.
 */
export function snapOverrideMenu(state: SnapOverrideMenuState): SnapOverrideItem[] {
  const items: SnapOverrideItem[] = SNAP_MENU_ORDER.map((kind) => ({
    kind,
    label: snapLabel(kind),
    checked: state.current === kind,
    disabled: NEEDS_BASE_POINT.has(kind) && !state.hasBasePoint,
    separatorBefore: false,
  }));

  // "None" SUPPRESSES snapping for the next pick — it does not merely clear the
  // override. That is what makes it useful with OSNAP globally on, which is
  // exactly when a drafter reaches for it.
  items.push({
    kind: "none",
    label: t("snap.none.label"),
    checked: state.current === "none",
    disabled: false,
    separatorBefore: true,
  });

  return items;
}
