/**
 * Phases (spec.md §15.1) — **Phase 4.**
 *
 * **NEW in Build.** §15.1 is four bullets and the third one is the whole claim:
 *
 * > *"A demolition plan is a view setting, not a drawing. So is an existing-conditions plan and
 * > a proposed plan, **from one model**."*
 *
 * ⚠⚠ **So a phase is NOT a way of having several models in one file.** It is time, attached to
 * each element, and every plan a refurbishment set contains is the same elements read at a
 * different moment. Getting that backwards — a "demolition layer" holding its own copies of the
 * walls being removed — is exactly the copy B7 refuses, and it goes stale for B7's reason.
 *
 * ⚠ **A model with NO phases behaves exactly as it did before phases existed**, and that is a
 * decision rather than an accident. `phaseCreated` is optional and absent means *unphased*; a
 * view with no phase has no opinion about time. The alternative — inventing a default phase and
 * back-filling every element into it — would be guessing at a name §15.1 does not give, and
 * would make turning phasing on a migration rather than a setting.
 *
 * ⚠ **An UNPHASED element is shown in a phased view, deliberately fail-OPEN.** An element that
 * makes no claim about time cannot be excluded on time grounds, and the alternative is worse in
 * a way that matters: a drafter who adds their first phase and finds every plan blank concludes
 * the tool is broken. This is not a permission decision — nothing is protected by hiding a wall —
 * so it does not inherit the fail-closed discipline the family uses for grants.
 *
 * ⚠ **Ordering is by `order`, NEVER by id, name or insertion.** Every question a phase answers
 * is a comparison — *was this built before the view's moment?* — so a phase with no place in the
 * sequence answers nothing. Levels get their order from an elevation; a phase has no such
 * coordinate, so it is authored.
 *
 * ⚠ **The NAMES are shared vocabulary with Manage** (§15.1, §18.3, `plan.md` §7.3): *"a Build
 * phase and a Manage phase are the same thing, or colouring a model by schedule status is a
 * lie."* Nothing here enforces that — it cannot, since Manage is another repo — but it is why
 * a phase's name is authored rather than generated, and it is recorded in `FAMILY_LOG.md`.
 */

import type { Element } from "./element";

export type PhaseId = string;

/** A named, ordered stage of the work (§15.1). Project-wide, like a level. */
export interface Phase {
  readonly id: PhaseId;
  name: string;
  /**
   * Where this phase sits in the sequence. Lower is earlier.
   *
   * ⚠ **An explicit number rather than an array index**, so a phase can be inserted between two
   * existing ones without renumbering anything that refers to them. Ties are broken by name so
   * the order is still total — invariant 11 wants a deterministic answer, and two phases sharing
   * an order is a thing a drafter can author.
   */
  order: number;
}

/** Phases in their authored order. Deterministic — invariant 11. */
export function sortedPhases(phases: readonly Phase[]): Phase[] {
  return [...phases].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

/**
 * §15.1's four states, which are what a phase filter and a graphic override are keyed on.
 *
 * ⚠ **These are DERIVED from an element's two phases and the view's one**, never stored. An
 * element is not "demolished"; it is demolished *as read from a particular moment*, and the same
 * wall is `new` in one plan and `existing` in the next. Storing the status would be storing the
 * answer to a question the view asks.
 */
export const PHASE_STATUSES = ["new", "existing", "demolished", "temporary"] as const;

export type PhaseStatus = (typeof PHASE_STATUSES)[number];

export const PHASE_STATUS_LABELS: Readonly<Record<PhaseStatus, string>> = {
  new: "New",
  existing: "Existing",
  demolished: "Demolished",
  temporary: "Temporary",
};

/** Which phase an element was created in. Instance-level; absent means unphased. */
export const PHASE_CREATED_PARAMETER = "phaseCreated";
/** Which phase it is demolished in, if any. Instance-level. */
export const PHASE_DEMOLISHED_PARAMETER = "phaseDemolished";

/** An element's two phases, read off its instance parameters. */
export function phasesOf(element: Element): { created?: PhaseId; demolished?: PhaseId } {
  const created = element.parameters[PHASE_CREATED_PARAMETER];
  const demolished = element.parameters[PHASE_DEMOLISHED_PARAMETER];
  return {
    ...(typeof created === "string" && created ? { created } : {}),
    ...(typeof demolished === "string" && demolished ? { demolished } : {}),
  };
}

/**
 * How an element reads from a given moment (§15.1), or `null` when it is not there at all.
 *
 * ⚠⚠ **`null` is a FIFTH answer and it is not one of §15.1's four**, which is easy to miss
 * because §15.1 lists four and stops. A wall created in phase 3 does not exist in a phase-1 plan,
 * and a wall demolished in phase 1 does not exist in a phase-3 plan — neither is `new`,
 * `existing`, `demolished` or `temporary`. Folding either into one of the four would put a wall
 * on a drawing of a building that did not have it yet.
 *
 * ⚠ **`temporary` must be tested FIRST.** An element created and demolished in the same phase
 * satisfies the tests for both `new` and `demolished`, and whichever is checked first would win
 * silently — so the order is the behaviour, not a style.
 *
 * ⚠ **Comparison is on ORDER, never on id.** Two phases are only earlier and later; ids sort
 * alphabetically and would give a sequence nobody authored.
 */
export function phaseStatusOf(
  element: Element,
  viewPhase: Phase,
  orderOf: (id: PhaseId) => number | undefined,
): PhaseStatus | null {
  const { created, demolished } = phasesOf(element);
  // ⚠ An unphased element makes no claim about time, so no moment can exclude it. See the
  // header: fail-OPEN, and the reason it is not the family's usual fail-closed.
  if (created === undefined && demolished === undefined) return "existing";

  const createdAt = created !== undefined ? orderOf(created) : undefined;
  const demolishedAt = demolished !== undefined ? orderOf(demolished) : undefined;
  const now = viewPhase.order;

  // ⚠ A phase id that names no phase is treated as UNSET rather than as an error. A phase
  // deleted while elements still referred to it must not make those elements vanish from every
  // drawing — the model is recoverable, and a wall nobody can see is not.
  if (createdAt !== undefined && createdAt > now) return null;
  if (demolishedAt !== undefined && demolishedAt < now) return null;
  if (createdAt !== undefined && demolishedAt !== undefined && createdAt === now && demolishedAt === now) {
    return "temporary";
  }
  if (demolishedAt !== undefined && demolishedAt === now) return "demolished";
  if (createdAt !== undefined && createdAt === now) return "new";
  return "existing";
}
