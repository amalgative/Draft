/**
 * Stairs (spec.md §7.1) — **Phase 4, slice 3.**
 *
 * **NEW in Build.** Named in Phase 4's exit gate: *"stairs between two levels"*.
 *
 * ⚠ **THE ARITHMETIC IS SOLVED, NOT TYPED.** §7.1: *"driven by level-to-level height, riser
 * count, riser height and tread depth, with the arithmetic solved and shown live — change the
 * level, the stair re-solves and reports its new riser height."* So the **rise is read from the
 * levels every time**, exactly as a wall's height is (§4.1, invariant 4), and the riser height
 * is derived from it. A stored riser height would be a number that stopped being true the first
 * time somebody moved a floor — which is the whole failure the element layer exists to prevent.
 *
 * ⚠ **CODE LIMITS ARE CHECKED AND REPORTED, NEVER ENFORCED**, and §7.1 argues the case itself:
 * *"a designer working a problem needs to hold an intermediate state, and a tool that forbids it
 * gets worked around by a tool that does not check at all."* `codeCheckFailed` is a **Warning**,
 * which by §0.6's definition blocks nothing. This is the same judgement §12.5 makes about
 * publishing with open Errors, and §4.3 about an unsolvable join.
 *
 * ⚠ **The rule set is CONFIGURABLE and lives on the project**, for the reason §9.1's boundary
 * rule does: a model whose stairs were checked against different codes is a model nobody can
 * defend. The default is UK Approved Document K for a private stair, named as such —
 * **a default is not a fact about the world, and one that pretends to be is worse than none.**
 *
 * ⚠ **It became configurable on 2026-07-31, on the user's call, and it was not before.** This
 * header claimed *"configurable and lives on the project"* from the day it was written while
 * `checkStair`'s `rules` parameter defaulted to `AD_K_PRIVATE` and **no caller ever passed
 * anything else** — so every stair in every project was checked against a private-stair code
 * whatever the building was. `ROADMAP.md` recorded the gap; the header did not, and read as
 * though it were already true. **That is the family's "a spec clause cited as though
 * implementation followed" pattern, appearing in a file's own doc comment.**
 *
 * ⚠ **PROJECT-WIDE, not per stair**, on §9.1's precedent and for its stated reason. The
 * alternative is real and was refused: a building genuinely can hold a private stair and an
 * escape stair under different clauses, and a per-stair override would serve it — at the cost
 * that two stairs on one drawing could be checked against different codes with nothing on the
 * sheet saying so. If that trade is wanted later it is a per-instance parameter *defaulting to
 * the project's*, not a replacement for it.
 */

import type { Element } from "./element";
import type { ElementModel } from "./model";
import type { Issue } from "./issue";
import { levelAbove } from "./datum/level";

export const RISER_COUNT_PARAMETER = "riserCount";
export const TREAD_DEPTH_PARAMETER = "treadDepth";
export const WIDTH_PARAMETER = "width";
/** §7.1's explicit rise, for a stair that does not run level to level. */
export const RISE_PARAMETER = "rise";
/** Multi-run stair shape parameters (all optional; default is straight). */
export const STAIR_SHAPES = ["straight", "lShape", "uShape", "winder"] as const;
export type StairShape = (typeof STAIR_SHAPES)[number];
export const STAIR_SHAPE_PARAMETER = "stairShape";
export const STAIR_CONSTRUCTIONS = [
  "closedTimberStringer",
  "openSteelMonoStringer",
  "monolithicConcrete",
] as const;
export type StairConstruction = (typeof STAIR_CONSTRUCTIONS)[number];
export const STAIR_CONSTRUCTION_PARAMETER = "stairConstruction";
export const LANDING_DEPTH_PARAMETER = "landingDepth";
export const TURN_DIRECTION_PARAMETER = "turnDirection";
export const WELL_GAP_PARAMETER = "wellGap";
export const SPLIT_RISER_PARAMETER = "splitRiser";

export function readStairConstruction(model: ElementModel, element: Element): StairConstruction {
  const raw =
    element.parameters[STAIR_CONSTRUCTION_PARAMETER] ??
    model.type(element.typeId)?.values[STAIR_CONSTRUCTION_PARAMETER];
  return typeof raw === "string" && (STAIR_CONSTRUCTIONS as readonly string[]).includes(raw)
    ? (raw as StairConstruction)
    : "closedTimberStringer";
}

/**
 * §7.1's *"configurable rule set"*.
 *
 * ⚠ **These are UK Approved Document K, private stair**, and they are named rather than left as
 * bare numbers so nobody reads them as universal. A practice in another jurisdiction changes
 * them; a stair checked against the wrong code and marked compliant is worse than one nobody
 * checked.
 */
export interface StairRules {
  readonly name: string;
  /** Maximum riser height. AD K private: 220. */
  readonly maxRiser: number;
  /** Minimum going (tread depth). AD K private: 220. */
  readonly minGoing: number;
  /** Maximum rise in one flight before a landing is required. AD K: 3600. */
  readonly maxFlightRise: number;
  /** §7.1's 2R+G check — the comfort rule. AD K: 550–700. */
  readonly minTwoRPlusG: number;
  readonly maxTwoRPlusG: number;
  /** Minimum clear width. Not in §7.1's list, but a stair has one and a schedule wants it. */
  readonly minWidth: number;
}

export const AD_K_PRIVATE: StairRules = {
  name: "UK Approved Document K — private stair",
  maxRiser: 220,
  minGoing: 220,
  maxFlightRise: 3600,
  minTwoRPlusG: 550,
  maxTwoRPlusG: 700,
  minWidth: 800,
};

/**
 * AD K's general-access stair — the other rule set §7.1's *"configurable"* now has to choose
 * between.
 *
 * ⚠ **A rise and a going, and nothing else changed.** AD K Table 1 varies the riser and going
 * by stair category; the 2R+G comfort band is the same for all of them, and the flight rise and
 * width here are carried over from the private set rather than invented — see the warning below.
 */
export const AD_K_GENERAL_ACCESS: StairRules = {
  name: "UK Approved Document K — general access stair",
  maxRiser: 170,
  minGoing: 250,
  maxFlightRise: 3600,
  minTwoRPlusG: 550,
  maxTwoRPlusG: 700,
  minWidth: 1000,
};

/**
 * ⚠ **THESE NUMBERS ARE ONE DOCUMENT'S TABLE, TRANSCRIBED, AND THEY WANT A REAL CHECK BEFORE
 * ANYONE RELIES ON THEM.**
 *
 * The riser, going and 2R+G figures are AD K's and are widely published. `maxFlightRise` and
 * `minWidth` are **not** clean readings of a single AD K clause — the flight limit interacts
 * with riser *counts* and changes of direction, and stair width in England is largely Part M's
 * question rather than Part K's. They are carried across from the private set, which shipped
 * with them on 2026-07-31, rather than being freshly invented here.
 *
 * **Why they ship anyway, when `io/convert`'s `.skp` version→year map was deliberately left
 * EMPTY for the same class of doubt:** that table had no user-visible statement of what it was,
 * so a wrong row would have been read as fact. Every message here **names its rule set**, which
 * is the whole point of `StairRules.name` — a stair reported against *"UK Approved Document K —
 * general access stair"* tells a drafter exactly what was checked and therefore exactly what to
 * doubt. §7.1's own position is that a check is worth more as a message than as a veto.
 *
 * ⚠ **AD K's THIRD category — the utility stair (190 rise / 250 going) — is deliberately not
 * here.** The user chose two rule sets on 2026-07-31 and this ships two. Adding it is one row
 * in the record below plus one line in `spec.md` §21; it is absent because nobody asked for it,
 * not because it is hard.
 *
 * ⚠ **No other jurisdiction is guessed at.** IBC, the Scottish technical handbooks and the
 * Irish TGDs all have their own numbers and none of them is a variation on these. A practice
 * outside England gets a wrong-code check reported as a compliant stair, which §7.1 calls worse
 * than no check — so the honest state is two named English rule sets and no pretence of more.
 */
export const STAIR_RULE_SETS = {
  adkPrivate: AD_K_PRIVATE,
  adkGeneralAccess: AD_K_GENERAL_ACCESS,
} as const;

export const STAIR_RULE_SET_IDS = ["adkPrivate", "adkGeneralAccess"] as const;

export type StairRuleSetId = (typeof STAIR_RULE_SET_IDS)[number];

/**
 * ⚠ **The default is `adkPrivate`, unchanged from what every stair was checked against before
 * anything could choose.** A default that moved would silently re-check every stair in every
 * existing model against a stricter code and fill §0.6's panel with warnings nobody caused.
 */
export const DEFAULT_STAIR_RULE_SET: StairRuleSetId = "adkPrivate";

/** Resolve a stored id to its rules, falling back to the default rather than throwing. */
export function stairRules(id: string | null | undefined): StairRules {
  return (STAIR_RULE_SETS as Record<string, StairRules>)[id ?? ""] ?? AD_K_PRIVATE;
}

/** What a stair worked out to. */
export interface StairSolution {
  /** Level to level, or the explicit `rise` parameter. */
  readonly rise: number;
  readonly riserCount: number;
  /** ⚠ DERIVED — `rise / riserCount`, never stored. */
  readonly riserHeight: number;
  readonly treadDepth: number;
  /** Risers minus one: the last tread is the landing you arrive on. */
  readonly treadCount: number;
  readonly width: number;
  /** Horizontal length of the flight. */
  readonly run: number;
}

function numberOf(element: Element, name: string, fallback: number): number {
  const raw = element.parameters[name];
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

/**
 * Solve a stair (§7.1), or say why it cannot be solved.
 *
 * ⚠ **The rise comes from the LEVELS unless it was given explicitly.** That is what makes
 * §7.1's *"change the level, the stair re-solves and reports its new riser height"* true by
 * construction rather than by a sync pass.
 */
export function solveStair(
  model: ElementModel,
  element: Element,
): { solution: StairSolution } | { refusal: string } {
  const explicit = element.parameters[RISE_PARAMETER];
  let rise: number;
  if (typeof explicit === "number" && Number.isFinite(explicit) && explicit > 0) {
    rise = explicit;
  } else {
    const level = model.level(element.level);
    if (!level) return { refusal: `Stair ${element.id} is on no level, so it has no rise.` };
    const above = levelAbove(model.levels(), level.elevation);
    if (!above) {
      // ⚠ Refused rather than given a storey height. A stair to nowhere is not a 3 m stair —
      // it is a stair whose top nobody has decided, and inventing one would put a riser height
      // on a drawing that no level supports.
      return {
        refusal:
          `Stair ${element.id} runs from "${level.name}" to nothing — there is no level above ` +
          `it, so its rise is undecided. Add a level, or give it a rise.`,
      };
    }
    rise = above.elevation - level.elevation;
  }

  const riserCount = Math.max(
    1,
    Math.round(numberOf(element, RISER_COUNT_PARAMETER, 0) || defaultRisers(rise)),
  );
  const width = numberOf(element, WIDTH_PARAMETER, 1000);
  const treadCount = Math.max(1, riserCount - 1);

  // ⚠ **THE DRAWN LINE IS THE WALKING LINE, AND ITS LENGTH IS THE GOING** — divided by the
  // treads, not stored per tread. A stair drawn 3 m long with 12 treads has a 250 going, and
  // moving the level changes the riser count, which changes the going, which is exactly §7.1's
  // *"the arithmetic solved and shown live"*. An explicit `treadDepth` parameter wins, for the
  // case where the going is the fixed thing and the length must follow.
  //
  // ⚠ The alternative — a drawn length that means nothing, with the run derived from a typed
  // going — makes dragging a stair's end do nothing at all, which reads as a broken tool.
  const drawn = element.location?.kind === "line"
    ? Math.hypot(
        element.location.end.x - element.location.start.x,
        element.location.end.y - element.location.start.y,
      )
    : 0;
  const treadDepth = numberOf(
    element,
    TREAD_DEPTH_PARAMETER,
    drawn > 0 ? drawn / treadCount : 250,
  );

  return {
    solution: {
      rise,
      riserCount,
      riserHeight: rise / riserCount,
      treadDepth,
      treadCount,
      width,
      run: treadCount * treadDepth,
    },
  };
}

/** Enough risers to land near 175 mm, which is a comfortable private stair. */
function defaultRisers(rise: number): number {
  return Math.max(1, Math.round(rise / 175));
}

/**
 * §7.1's code check — **reported, never enforced.**
 *
 * ⚠ **Every failure is one Warning naming what it failed and by how much.** A single "fails
 * code" would be useless: a stair 3 mm over on the going and one 80 mm over on the riser want
 * different responses, and §7.1 asks for *"flagged with what it failed"*.
 */
export function checkStair(
  element: Element,
  solution: StairSolution,
  rules: StairRules = AD_K_PRIVATE,
): Issue[] {
  // ⚠ `rules` keeps a default so a unit test can name its own rule set, but the APP must not
  // rely on it — `resolveStairs` passes the project's. A default that production code leans on
  // is how this became "configurable" in a doc comment and hardcoded in fact.
  const issues: Issue[] = [];
  const flag = (message: string): void => {
    issues.push({ kind: "codeCheckFailed", subject: element.id, message });
  };
  const mm = (n: number): string => `${Math.round(n)}`;

  if (solution.riserHeight > rules.maxRiser) {
    flag(
      `Stair ${element.id}: riser ${mm(solution.riserHeight)} exceeds the ${mm(rules.maxRiser)} ` +
        `maximum (${rules.name}). One more riser would give ${mm(solution.rise / (solution.riserCount + 1))}.`,
    );
  }
  if (solution.treadDepth < rules.minGoing) {
    flag(
      `Stair ${element.id}: going ${mm(solution.treadDepth)} is below the ${mm(rules.minGoing)} ` +
        `minimum (${rules.name}).`,
    );
  }
  if (solution.rise > rules.maxFlightRise) {
    flag(
      `Stair ${element.id}: the flight rises ${mm(solution.rise)}, over the ${mm(rules.maxFlightRise)} ` +
        `limit for one flight (${rules.name}) — it needs a landing.`,
    );
  }
  const twoRG = 2 * solution.riserHeight + solution.treadDepth;
  if (twoRG < rules.minTwoRPlusG || twoRG > rules.maxTwoRPlusG) {
    flag(
      `Stair ${element.id}: 2R+G is ${mm(twoRG)}, outside ${mm(rules.minTwoRPlusG)}–` +
        `${mm(rules.maxTwoRPlusG)} (${rules.name}) — it will not walk comfortably.`,
    );
  }
  if (solution.width < rules.minWidth) {
    flag(
      `Stair ${element.id}: ${mm(solution.width)} wide, under the ${mm(rules.minWidth)} minimum ` +
        `(${rules.name}).`,
    );
  }
  return issues;
}

/** Every stair's solution and every Warning they raise (§0.6 — derived, never stored). */
export function resolveStairs(model: ElementModel): {
  byId: Map<string, StairSolution>;
  issues: Issue[];
  refusals: { elementId: string; reason: string }[];
} {
  const byId = new Map<string, StairSolution>();
  const issues: Issue[] = [];
  const refusals: { elementId: string; reason: string }[] = [];
  // ⚠ Resolved ONCE, outside the loop — §7.1's rule set is the project's, so every stair in one
  // regeneration is checked against the same code by construction rather than by each call site
  // remembering to pass the same thing.
  const rules = stairRules(model.project.stairRuleSet);
  for (const stair of model.elementsOfCategory("stair")) {
    const solved = solveStair(model, stair);
    if ("refusal" in solved) {
      refusals.push({ elementId: stair.id, reason: solved.refusal });
      continue;
    }
    byId.set(stair.id, solved.solution);
    issues.push(...checkStair(stair, solved.solution, rules));
  }
  return { byId, issues, refusals };
}

export interface StairFlight {
  readonly start: { readonly x: number; readonly y: number };
  readonly end: { readonly x: number; readonly y: number };
  readonly dir: { readonly x: number; readonly y: number };
  readonly normal: { readonly x: number; readonly y: number };
  readonly bearing: number;
  readonly baseZ: number;
  readonly riserCount: number;
  readonly treadCount: number;
  readonly riserHeight: number;
  readonly treadDepth: number;
  readonly width: number;
  readonly run: number;
}

export interface StairLanding {
  readonly boundary: readonly { readonly x: number; readonly y: number }[];
  readonly elevationZ: number;
  readonly thickness: number;
}

export interface StairGeometry {
  readonly solution: StairSolution;
  readonly shape: StairShape;
  readonly flights: readonly StairFlight[];
  readonly landings: readonly StairLanding[];
}

export function solveStairGeometry(
  model: ElementModel,
  element: Element,
): { geometry: StairGeometry } | { refusal: string } {
  const loc = element.location;
  if (!loc || loc.kind !== "line") {
    return { refusal: `Stair ${element.id} has no run line to build from` };
  }
  const solved = solveStair(model, element);
  if ("refusal" in solved) return solved;
  const s = solved.solution;
  const baseZ = model.level(element.level)?.elevation ?? 0;

  const dx = loc.end.x - loc.start.x;
  const dy = loc.end.y - loc.start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return { refusal: `Stair ${element.id} has zero length` };
  const d = { x: dx / len, y: dy / len };
  const n = { x: -d.y, y: d.x };
  const bearing = Math.atan2(dy, dx);
  const rawShape =
    element.parameters[STAIR_SHAPE_PARAMETER] ??
    model.type(element.typeId)?.values[STAIR_SHAPE_PARAMETER];
  const shape: StairShape =
    rawShape === "lShape" || rawShape === "uShape" || rawShape === "winder"
      ? rawShape
      : "straight";

  if (shape === "straight" || s.riserCount < 2) {
    const run = s.treadCount * s.treadDepth;
    return {
      geometry: {
        solution: s,
        shape: "straight",
        flights: [
          {
            start: { x: loc.start.x, y: loc.start.y },
            end: { x: loc.start.x + d.x * run, y: loc.start.y + d.y * run },
            dir: d,
            normal: n,
            bearing,
            baseZ,
            riserCount: s.riserCount,
            treadCount: s.treadCount,
            riserHeight: s.riserHeight,
            treadDepth: s.treadDepth,
            width: s.width,
            run,
          },
        ],
        landings: [],
      },
    };
  }

  const landingDepth = numberOf(element, LANDING_DEPTH_PARAMETER, s.width);
  const turnSign = element.parameters[TURN_DIRECTION_PARAMETER] === "right" ? -1 : 1;
  const wellGap =
    typeof element.parameters[WELL_GAP_PARAMETER] === "number" &&
    Number.isFinite(element.parameters[WELL_GAP_PARAMETER]) &&
    (element.parameters[WELL_GAP_PARAMETER] as number) >= 0
      ? (element.parameters[WELL_GAP_PARAMETER] as number)
      : 150;
  const defaultSplit = Math.max(1, Math.floor(s.riserCount / 2));
  const rawSplit = element.parameters[SPLIT_RISER_PARAMETER];
  const r1 = Math.max(
    1,
    Math.min(
      s.riserCount - 1,
      typeof rawSplit === "number" && Number.isFinite(rawSplit)
        ? Math.round(rawSplit)
        : defaultSplit,
    ),
  );
  const r2 = s.riserCount - r1;
  const t1 = Math.max(1, r1);
  const t2 = Math.max(1, r2 - 1);
  const run1 = t1 * s.treadDepth;
  const run2 = t2 * s.treadDepth;
  const landingZ = baseZ + r1 * s.riserHeight;
  const thickness = Math.max(150, s.riserHeight);
  const half = s.width * 0.5;
  const at = (along: number, across: number) => ({
    x: loc.start.x + d.x * along + n.x * across,
    y: loc.start.y + d.y * along + n.y * across,
  });

  const f1: StairFlight = {
    start: { x: loc.start.x, y: loc.start.y },
    end: at(run1, 0),
    dir: d,
    normal: n,
    bearing,
    baseZ,
    riserCount: r1,
    treadCount: t1,
    riserHeight: s.riserHeight,
    treadDepth: s.treadDepth,
    width: s.width,
    run: run1,
  };

  if (shape === "lShape" || shape === "winder") {
    const turnDir = { x: n.x * turnSign, y: n.y * turnSign };
    const turnNormal = { x: -turnDir.y, y: turnDir.x };
    const landingBoundary = [
      at(run1, -half),
      at(run1 + landingDepth, -half),
      at(run1 + landingDepth, half),
      at(run1, half),
    ];
    const f2Start = at(run1 + landingDepth * 0.5, turnSign * half);
    const f2: StairFlight = {
      start: f2Start,
      end: { x: f2Start.x + turnDir.x * run2, y: f2Start.y + turnDir.y * run2 },
      dir: turnDir,
      normal: turnNormal,
      bearing: Math.atan2(turnDir.y, turnDir.x),
      baseZ: landingZ + (shape === "winder" ? s.riserHeight : 0),
      riserCount: r2,
      treadCount: t2,
      riserHeight: s.riserHeight,
      treadDepth: s.treadDepth,
      width: s.width,
      run: run2,
    };
    const landings =
      shape === "winder"
        ? [
            {
              boundary: [
                at(run1, -half),
                at(run1 + landingDepth, -half),
                at(run1 + landingDepth, 0),
                at(run1, half),
              ],
              elevationZ: landingZ,
              thickness,
            },
            {
              boundary: [
                at(run1 + landingDepth, 0),
                at(run1 + landingDepth, half),
                at(run1, half),
              ],
              elevationZ: landingZ + s.riserHeight,
              thickness,
            },
          ]
        : [{ boundary: landingBoundary, elevationZ: landingZ, thickness }];
    return {
      geometry: {
        solution: s,
        shape,
        flights: [f1, f2],
        landings,
      },
    };
  }

  // U-shape: wide landing + second flight returning parallel to Flight 1 offset by width + wellGap.
  const shift = turnSign * (s.width + wellGap);
  const nearEdge = turnSign > 0 ? -half : -half + shift;
  const farEdge = turnSign > 0 ? half + shift : half;
  const landingBoundary = [
    at(run1, nearEdge),
    at(run1 + landingDepth, nearEdge),
    at(run1 + landingDepth, farEdge),
    at(run1, farEdge),
  ];
  const backDir = { x: -d.x, y: -d.y };
  const backNormal = { x: -backDir.y, y: backDir.x };
  const f2Start = at(run1, shift);
  const f2: StairFlight = {
    start: f2Start,
    end: { x: f2Start.x + backDir.x * run2, y: f2Start.y + backDir.y * run2 },
    dir: backDir,
    normal: backNormal,
    bearing: Math.atan2(backDir.y, backDir.x),
    baseZ: landingZ,
    riserCount: r2,
    treadCount: t2,
    riserHeight: s.riserHeight,
    treadDepth: s.treadDepth,
    width: s.width,
    run: run2,
  };
  return {
    geometry: {
      solution: s,
      shape,
      flights: [f1, f2],
      landings: [{ boundary: landingBoundary, elevationZ: landingZ, thickness }],
    },
  };
}

/**
 * Automatically create or update an associative multi-story stairwell `shaft` opening
 * over `stair`'s plan footprint so upper floor slabs are cut cleanly around the stair.
 */
export function ensureStairwellShaftOpening(
  model: ElementModel,
  stair: Element,
): Element | null {
  const geomRes = solveStairGeometry(model, stair);
  if ("refusal" in geomRes) return null;
  const { flights, landings } = geomRes.geometry;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const f of flights) {
    const hw = f.width * 0.5;
    for (const endPt of [f.start, f.end]) {
      for (const sgn of [-1, 1]) {
        const px = endPt.x + f.normal.x * hw * sgn;
        const py = endPt.y + f.normal.y * hw * sgn;
        minX = Math.min(minX, px);
        minY = Math.min(minY, py);
        maxX = Math.max(maxX, px);
        maxY = Math.max(maxY, py);
      }
    }
  }
  for (const ld of landings) {
    for (const p of ld.boundary) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  if (!Number.isFinite(minX) || maxX - minX < 200 || maxY - minY < 200) return null;

  const existing = model
    .elementsOfCategory("opening")
    .find((o) => o.parameters.stairwellFor === stair.id);
  if (existing) model.deleteElement(existing.id);

  let shaftTypeId = model
    .types()
    .find((t) => t.category === "opening" && t.name === "Stairwell Shaft Cut")?.id;
  if (!shaftTypeId) {
    shaftTypeId = model.mint();
    model.addType({
      id: shaftTypeId,
      category: "opening",
      name: "Stairwell Shaft Cut",
      parameters: [],
      values: { shaft: true },
    });
  }

  const baseZ = model.level(stair.level)?.elevation ?? 0;
  const upper = levelAbove(model.levels(), baseZ);
  const spanH = Math.max(3200, (upper ? upper.elevation - baseZ : 3200) + 600);
  const el: Element = {
    id: model.mint(),
    category: "opening",
    typeId: shaftTypeId,
    host: { kind: "level", id: stair.level },
    level: stair.level,
    location: {
      kind: "boundary",
      points: [
        { x: minX, y: minY },
        { x: maxX, y: minY },
        { x: maxX, y: maxY },
        { x: minX, y: maxY },
      ],
    },
    parameters: {
      shaft: true,
      stairwellFor: stair.id,
      sillHeight: 200,
      height: spanH,
      width: Math.round(maxX - minX),
    },
  };
  if (model.addElement(el)) return null;
  return el;
}
