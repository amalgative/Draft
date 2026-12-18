/**
 * Phase filters (spec.md §15.1) — **Phase 4.**
 *
 * > *"Every view has a phase and a phase filter, and the combination determines what is drawn
 * > and how: existing, demolished, new, temporary — **each with its own graphic override**."*
 *
 * ⚠ **The filter owns the override, not the view**, and §15.1's sentence is why: it says the
 * *combination* determines what is drawn **and how**. It also matches §11.3's rule for ordinary
 * filters — *"named, saved and reusable across views, because a filter written twice will
 * eventually be written differently"* — and a practice's demolition convention is exactly the
 * kind of thing that gets written twice.
 *
 * ⚠⚠ **Four filters ship, and they are the FOUR §15.1 NAMES — no more.** The clause names a
 * demolition plan, an existing-conditions plan and a proposed plan, and *"show all"* is the
 * identity, which cannot be a wrong guess. A fifth would be inventing a house style, which is the
 * §7.1 discipline (*"only rule sets somebody has actually transcribed are offered"*) applied to a
 * drawing convention.
 *
 * ⚠ **The GRAPHICS in them are defaults a practice changes, and they say so.** Demolished work
 * drawn dashed is near-universal and is still a convention rather than a fact — the same standing
 * as §7.3's 900 mm rail height. What is NOT a convention is which statuses each plan *shows*;
 * that falls out of what the plan is for, and the comments give the reasoning per row.
 *
 * ⚠ **`halftone` is set where the convention wants it and DOES NOT DRAW YET.** §11.4 lists it,
 * `EntityBase` has no field for it, and `applyViewGraphics` says why expressing it as a colour is
 * a decision that seam is not entitled to make. It is carried here rather than dropped so the
 * filter says what it means, and `ROADMAP.md` records that it is inert.
 */

import { PHASE_STATUSES, type PhaseStatus } from "../element/phase";
import type { GraphicOverride } from "./view";

/** What a filter does with one status: draw it (optionally overridden), or leave it out. */
export interface PhaseStatusRule {
  shown: boolean;
  /**
   * §15.1's *"its own graphic override"*.
   *
   * ⚠ **`GraphicOverride` minus its `target`**, because the target here IS the status. Reusing
   * the shape rather than declaring a parallel one is what keeps `applyViewGraphics` the single
   * place that turns an override into linework — a second override type would need a second
   * applier, and the two would drift.
   */
  override?: Omit<GraphicOverride, "target">;
}

export interface PhaseFilter {
  readonly id: string;
  name: string;
  byStatus: Record<PhaseStatus, PhaseStatusRule>;
}

const all = (rule: (s: PhaseStatus) => PhaseStatusRule): Record<PhaseStatus, PhaseStatusRule> =>
  Object.fromEntries(PHASE_STATUSES.map((s) => [s, rule(s)])) as Record<PhaseStatus, PhaseStatusRule>;

/** Show everything, unchanged. ⚠ The identity, and the only one that cannot be a wrong guess. */
export const PHASE_FILTER_SHOW_ALL = "phaseShowAll";
/** §15.1's *existing-conditions plan* — the building as found, before this phase's work. */
export const PHASE_FILTER_EXISTING = "phaseExisting";
/** §15.1's *demolition plan*. */
export const PHASE_FILTER_DEMOLITION = "phaseDemolition";
/** §15.1's *proposed plan* — the building as it will be when this phase is complete. */
export const PHASE_FILTER_PROPOSED = "phaseProposed";

/**
 * The four filters §15.1 names.
 *
 * ⚠ **Read the `shown` columns against what each drawing is FOR**, because that is where they
 * come from rather than from a preference:
 *
 * | | new | existing | demolished | temporary |
 * |---|---|---|---|---|
 * | **Show all** | ✓ | ✓ | ✓ | ✓ |
 * | **Existing conditions** | ✗ *(not built yet)* | ✓ | ✓ *(still standing when surveyed)* | ✗ |
 * | **Demolition** | ✗ *(not built yet)* | ✓ *(context)* | ✓ *(the subject)* | ✓ |
 * | **Proposed** | ✓ | ✓ | ✗ *(gone by then)* | ✗ |
 *
 * ⚠ **`demolished` is SHOWN on an existing-conditions plan**, which looks wrong for one second
 * and is right: an element demolished *in this phase* is still standing at the start of it, and
 * an existing-conditions survey that omitted the walls about to come down would be a survey of a
 * building nobody has ever seen.
 */
export function defaultPhaseFilters(): PhaseFilter[] {
  return [
    {
      id: PHASE_FILTER_SHOW_ALL,
      name: "Show all",
      byStatus: all(() => ({ shown: true })),
    },
    {
      id: PHASE_FILTER_EXISTING,
      name: "Existing conditions",
      byStatus: {
        new: { shown: false },
        existing: { shown: true },
        demolished: { shown: true },
        temporary: { shown: false },
      },
    },
    {
      id: PHASE_FILTER_DEMOLITION,
      name: "Demolition",
      byStatus: {
        new: { shown: false },
        // Context, and the convention is to drop it back. ⚠ `halftone` does not draw yet
        // (see the header), so the linetype is what actually distinguishes it today.
        existing: { shown: true, override: { halftone: true } },
        demolished: { shown: true, override: { linetype: "DASHED" } },
        temporary: { shown: true, override: { linetype: "DASHED" } },
      },
    },
    {
      id: PHASE_FILTER_PROPOSED,
      name: "Proposed",
      byStatus: {
        new: { shown: true },
        existing: { shown: true },
        demolished: { shown: false },
        temporary: { shown: false },
      },
    },
  ];
}

/** A filter's rule for a status, defaulting to shown — an unspecified status is not a hidden one. */
export function ruleFor(filter: PhaseFilter, status: PhaseStatus): PhaseStatusRule {
  return filter.byStatus[status] ?? { shown: true };
}
