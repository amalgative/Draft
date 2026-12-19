/**
 * Design Options (Track 1 Phase 4).
 *
 * Non-destructive alternative modeling sets inside a single `.ambd` model.
 * Elements with no `designOptionId` belong to the Main Model and remain visible
 * across every option view. Elements assigned to an option are shown only when
 * that option is active in the view's override (or the project's active option /
 * primary option fallback).
 */

import type { Element } from "./element";

export const DESIGN_OPTION_PARAMETER = "designOptionId";

export interface DesignOption {
  readonly id: string;
  name: string;
}

export interface DesignOptionSet {
  readonly id: string;
  name: string;
  primaryOptionId: string;
  options: DesignOption[];
}

export function elementOptionId(element: Element): string | null {
  const raw = element.parameters[DESIGN_OPTION_PARAMETER];
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

/**
 * Determine whether an element is visible given the model's design option sets,
 * project-level active options, and optional per-view overrides.
 */
export function isElementVisibleInOptions(
  element: Element,
  sets: readonly DesignOptionSet[],
  activeBySet: ReadonlyMap<string, string>,
  viewOverrides?: Readonly<Record<string, string>>,
): boolean {
  const optId = elementOptionId(element);
  if (!optId || sets.length === 0) return true;
  for (const set of sets) {
    if (!set.options.some((o) => o.id === optId)) continue;
    const chosen =
      viewOverrides?.[set.id] ?? activeBySet.get(set.id) ?? set.primaryOptionId;
    return optId === chosen;
  }
  // Orphaned option id — fail-open so elements never silently vanish.
  return true;
}
