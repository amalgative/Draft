/**
 * Levels (spec.md §2.1).
 *
 * **NEW in Build.** A level is a named horizontal datum with an elevation — the
 * building's vertical spine, and the reason §2 comes before everything else.
 *
 * ⚠ **Levels exist so that a model is REVISABLE rather than merely
 * three-dimensional** (invariant 4). Move a level and what is hosted on it moves.
 * That is the whole value, and it is the invariant that is expensive to add later
 * because it changes what every element *stores*.
 */

import type { LevelId } from "../ids";

export interface Level {
  readonly id: LevelId;
  name: string;
  /** Height above the project base point, in model units. */
  elevation: number;
  /**
   * Whether this level is a **story** (spec.md §2.1).
   *
   * A non-story level is a datum for a parapet or a soffit: it carries an elevation
   * and hosts nothing by default. Both exist because a building has more horizontal
   * datums than it has floors.
   */
  story: boolean;
  /**
   * Whether creating this level created a plan view.
   *
   * Defaults true for a story, and §2.1's reasoning is worth keeping: *a level
   * nobody can draw on is a line in an elevation.*
   */
  generatesPlan: boolean;
}

/**
 * What to do with hosted elements when a level moves (spec.md §2.1).
 *
 * ⚠ **This is asked once, at the moment of the move, and never guessed.** Both
 * answers are legitimate — raising a floor-to-floor height wants `move`, correcting a
 * survey datum wants `hold` — and §2.1's judgement is that guessing is worse than
 * asking. The type exists at Phase 0 so that the command that moves a level cannot be
 * written without answering it.
 */
export type LevelMoveMode =
  /** Elements travel with the level; their offsets from it are unchanged. */
  | "move"
  /** Elements stay where they are; their offsets from the level absorb the change. */
  | "hold";

/** A brand-new model's levels. Two, because one level cannot describe a storey height. */
export function defaultLevels(mint: () => LevelId): Level[] {
  return [
    { id: mint(), name: "Level 0", elevation: 0, story: true, generatesPlan: true },
    { id: mint(), name: "Level 1", elevation: 3000, story: true, generatesPlan: true },
  ];
}

/** Levels in elevation order, lowest first. Deterministic — invariant 11. */
export function sortedByElevation(levels: readonly Level[]): Level[] {
  return [...levels].sort((a, b) => a.elevation - b.elevation || a.id.localeCompare(b.id));
}

/**
 * The level immediately above `elevation`, or null if there is none.
 *
 * Used by "wall from this level to the next", which is how a wall's height is
 * actually specified (§4.1).
 */
export function levelAbove(levels: readonly Level[], elevation: number): Level | null {
  return sortedByElevation(levels).find((l) => l.elevation > elevation) ?? null;
}
