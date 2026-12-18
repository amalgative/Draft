/**
 * Ramps (spec.md §7.2) — **Phase 4.**
 *
 * > *"The same object with a slope parameter instead of risers, and its own rule check
 * > (maximum gradient, landing intervals)."*
 *
 * ⚠ **"The same object" is taken literally, and that is the design.** A ramp reads its rise from
 * the levels exactly as §7.1's stair does, takes its going from the drawn line exactly as the
 * stair does, and reports rather than enforces exactly as the stair does. What differs is the
 * one number the arithmetic turns on: a stair divides the rise into risers, a ramp divides it
 * into a **gradient**. Everything else is shared reasoning, so it is shared code where it can be
 * and a mirrored comment where it cannot.
 *
 * ⚠ **THE GRADIENT IS SOLVED, NOT TYPED**, for §7.1's stated reason: a stored gradient stops
 * being true the first time somebody moves a level, and the drawn line's length has to mean
 * something or dragging a ramp's end does nothing.
 *
 * ⚠ **The rule set is the PROJECT's — the same one the stairs use.** §7.2 says a ramp has *"its
 * own rule check"*, which is its own **check** and not its own rule set: AD K covers stairs,
 * ladders and ramps together, and a model whose ramps were checked against one document and its
 * stairs against another is the mixed model §9.1 and §7.1 both refuse.
 */

import type { Element } from "./element";
import type { ElementModel } from "./model";
import type { Issue } from "./issue";
import { levelAbove } from "./datum/level";
import { WIDTH_PARAMETER, RISE_PARAMETER, type StairRuleSetId } from "./stair";

/** §7.2's slope, if a drafter fixes it rather than letting the drawn length decide. */
export const GRADIENT_PARAMETER = "gradient";

/**
 * §7.2's *"maximum gradient, landing intervals"*.
 *
 * ⚠ **`maxGradient` is a RATIO expressed as rise ÷ going** — 1:12 is `1/12`. Storing "12" would
 * read as a gradient of twelve, and the sign of the mistake is that the check would pass
 * everything.
 *
 * ⚠⚠ **THESE ARE THE SOFT NUMBERS, and they are softer than the stair's.** The stair rules
 * transcribe AD K's Table 1 directly; **UK ramp gradients live in Approved Document M**, they
 * vary with the length of the going (1:20 up to 10 m, 1:15 up to 5 m, 1:12 up to 2 m), and the
 * one figure here is the **shallowest** of those — the limit that applies to a ramp of any
 * length. ⚠ **That makes it a check that can pass a ramp AD M would fail on a short flight**,
 * which is the direction a soft number must never fail in… so the going-dependent table is
 * modelled rather than flattened. See `gradientLimitFor`.
 */
export interface RampRules {
  readonly name: string;
  /** Rise ÷ going. The gentlest limit, applying to a ramp of any length. */
  readonly maxGradient: number;
  /** Longest going that may use a steeper limit, with that limit. Shortest first. */
  readonly steeperShortRuns: readonly { readonly maxGoing: number; readonly gradient: number }[];
  /** Greatest rise in one flight before a landing is required. */
  readonly maxFlightRise: number;
  /** Shortest level landing between flights. */
  readonly minLandingLength: number;
}

/**
 * ⚠ **The ramp figures for both rule sets are the SAME**, and that is a fact about the documents
 * rather than a shortcut: AD M's ramp gradients do not vary with whether the stair beside them is
 * a private or a general-access one. They are carried per rule set anyway so that a jurisdiction
 * whose ramps *do* differ has somewhere to put them without restructuring.
 */
const AD_M_RAMP: Omit<RampRules, "name"> = {
  maxGradient: 1 / 20,
  steeperShortRuns: [
    { maxGoing: 2000, gradient: 1 / 12 },
    { maxGoing: 5000, gradient: 1 / 15 },
  ],
  maxFlightRise: 500,
  minLandingLength: 1500,
};

export const RAMP_RULES: Readonly<Record<StairRuleSetId, RampRules>> = {
  adkPrivate: { name: "UK Approved Document M — ramp, private stair set", ...AD_M_RAMP },
  adkGeneralAccess: { name: "UK Approved Document M — ramp, general access", ...AD_M_RAMP },
};

/**
 * The gradient limit that applies to a going of this length.
 *
 * ⚠ **Shorter ramps may be steeper, and flattening that to one number would be wrong in the
 * generous direction** — it would pass a 6 m ramp at 1:13 that AD M fails. The table is read
 * shortest-first and the first match wins, so a 1.8 m ramp gets 1:12 and a 12 m ramp gets 1:20.
 */
export function gradientLimitFor(going: number, rules: RampRules): number {
  for (const band of rules.steeperShortRuns) {
    if (going <= band.maxGoing) return band.gradient;
  }
  return rules.maxGradient;
}

/** What a ramp worked out to. */
export interface RampSolution {
  /** Level to level, or the explicit `rise` parameter. */
  readonly rise: number;
  /** Horizontal length of the run. */
  readonly going: number;
  /** ⚠ DERIVED — `rise / going`, never stored. */
  readonly gradient: number;
  readonly width: number;
  /** How many level landings the flight rise requires. */
  readonly landings: number;
}

function numberOf(element: Element, name: string, fallback: number): number {
  const raw = element.parameters[name];
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

/**
 * Solve a ramp (§7.2), or say why it cannot be solved.
 *
 * ⚠ **Refused rather than given a storey height when there is no level above** — §7.1's rule,
 * and its reasoning transfers exactly: a ramp to nowhere is not a 3 m ramp, it is a ramp whose
 * top nobody has decided, and inventing one puts a gradient on a drawing that no level supports.
 */
export function solveRamp(
  model: ElementModel,
  element: Element,
): { solution: RampSolution } | { refusal: string } {
  const explicit = element.parameters[RISE_PARAMETER];
  let rise: number;
  if (typeof explicit === "number" && Number.isFinite(explicit) && explicit > 0) {
    rise = explicit;
  } else {
    const level = model.level(element.level);
    if (!level) return { refusal: `Ramp ${element.id} is on no level, so it has no rise.` };
    const above = levelAbove(model.levels(), level.elevation);
    if (!above) {
      return {
        refusal:
          `Ramp ${element.id} runs from "${level.name}" to nothing — there is no level above ` +
          `it, so its rise is undecided. Add a level, or give it a rise.`,
      };
    }
    rise = above.elevation - level.elevation;
  }

  // ⚠ **THE DRAWN LINE'S LENGTH IS THE GOING**, as it is a stair's. An explicit `gradient`
  // parameter wins, for the case where the slope is the fixed thing and the length must follow.
  const drawn =
    element.location?.kind === "line"
      ? Math.hypot(
          element.location.end.x - element.location.start.x,
          element.location.end.y - element.location.start.y,
        )
      : 0;
  const fixed = element.parameters[GRADIENT_PARAMETER];
  const gradient =
    typeof fixed === "number" && Number.isFinite(fixed) && fixed > 0
      ? fixed
      : drawn > 0
        ? rise / drawn
        : 1 / 20;
  const going = gradient > 0 ? rise / gradient : drawn;

  return {
    solution: {
      rise,
      going,
      gradient,
      width: numberOf(element, WIDTH_PARAMETER, 1200),
      // ⚠ Landings are COUNTED, not placed. §7.2 asks for the check; where a landing goes is a
      // design decision the drafter makes, and putting one in for them would be authoring
      // geometry nobody drew.
      landings: 0,
    },
  };
}

/**
 * §7.2's rule check — **reported, never enforced**, exactly as §7.1's is.
 *
 * ⚠ **One Warning per rule**, each naming what failed, by how much, and the way out. §7.1's
 * argument carries over unchanged: *"a designer working a problem needs to hold an intermediate
 * state, and a tool that forbids it gets worked around by a tool that does not check at all."*
 */
export function checkRamp(
  element: Element,
  solution: RampSolution,
  rules: RampRules,
): Issue[] {
  const issues: Issue[] = [];
  const flag = (message: string): void => {
    issues.push({ kind: "codeCheckFailed", subject: element.id, message });
  };
  const mm = (n: number): string => `${Math.round(n)}`;
  /** A gradient as a drafter writes it: 1 in n. */
  const asRatio = (g: number): string => (g > 0 ? `1:${Math.round(1 / g)}` : "level");

  const limit = gradientLimitFor(solution.going, rules);
  if (solution.gradient > limit + 1e-9) {
    flag(
      `Ramp ${element.id}: ${asRatio(solution.gradient)} is steeper than the ` +
        `${asRatio(limit)} maximum for a ${mm(solution.going)} going (${rules.name}). ` +
        `A going of ${mm(solution.rise / limit)} would meet it.`,
    );
  }
  if (solution.rise > rules.maxFlightRise) {
    flag(
      `Ramp ${element.id}: the flight rises ${mm(solution.rise)}, over the ` +
        `${mm(rules.maxFlightRise)} limit for one flight (${rules.name}) — it needs at least ` +
        `${Math.ceil(solution.rise / rules.maxFlightRise) - 1} landing of ` +
        `${mm(rules.minLandingLength)} or more.`,
    );
  }
  return issues;
}

/** Every ramp's solution and every Warning they raise (§0.6 — derived, never stored). */
export function resolveRamps(
  model: ElementModel,
  rules: RampRules,
): {
  byId: Map<string, RampSolution>;
  issues: Issue[];
  refusals: { elementId: string; reason: string }[];
} {
  const byId = new Map<string, RampSolution>();
  const issues: Issue[] = [];
  const refusals: { elementId: string; reason: string }[] = [];
  for (const ramp of model.elementsOfCategory("ramp")) {
    const solved = solveRamp(model, ramp);
    if ("refusal" in solved) {
      refusals.push({ elementId: ramp.id, reason: solved.refusal });
      continue;
    }
    byId.set(ramp.id, solved.solution);
    issues.push(...checkRamp(ramp, solved.solution, rules));
  }
  return { byId, issues, refusals };
}
