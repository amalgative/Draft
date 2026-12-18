/**
 * Grids (spec.md §2.2).
 *
 * **NEW in Build.** A grid line is a named vertical datum plane. Elements locate
 * against grid intersections and stay there when the grid moves — the same promise
 * §2.1 makes for levels, with the same confirmation.
 *
 * ⚠ **A grid's extent is 3D**: it exists between two levels and appears in every view
 * that cuts it. A grid modelled as a 2D line in a plan would be invisible in the
 * section that ought to show its bubble.
 */

import type { Point } from "../../../engine/viewport/camera";
import type { GridId, LevelId } from "../ids";

/**
 * The two naming sequences (spec.md §2.2).
 *
 * Letters one way, numbers the other, continuing automatically as lines are added.
 * ⚠ `I` and `O` are skipped, as every structural drawing convention does, because
 * they read as 1 and 0 on a printed sheet.
 */
export type GridSequence = "letter" | "number";

export interface Grid {
  readonly id: GridId;
  /** "A", "B", "1", "2" — from a sequence, but editable to anything. */
  name: string;
  /** Which sequence minted the name, so the next line in that direction continues it. */
  sequence: GridSequence;
  /** Straight grid: its two ends, in plan. Curved grids are §2.2 and are not Phase 0. */
  start: Point;
  end: Point;
  /** Bubble at the start end, the end end, both or neither — per view (§11.4). */
  bubbleStart: boolean;
  bubbleEnd: boolean;
  /**
   * The vertical extent (§2.2's "grid extents are 3D").
   *
   * Null at either end means *unbounded in that direction* — which is the common case
   * for a column grid that runs the whole height, and is why this is nullable rather
   * than defaulted to the lowest and highest levels. Defaulting would silently stop
   * the grid at whatever levels happened to exist when it was drawn.
   */
  bottomLevelId: LevelId | null;
  topLevelId: LevelId | null;
}

/** The letters a grid sequence uses. ⚠ No `I`, no `O` — they read as 1 and 0. */
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";

/**
 * The next name in a sequence, given the names already used.
 *
 * Letters run A…Z then AA…AZ, which is what a drawing does when a building outgrows
 * the alphabet. Numbers just count.
 */
export function nextGridName(sequence: GridSequence, existing: readonly string[]): string {
  const used = new Set(existing.map((n) => n.toUpperCase()));
  if (sequence === "number") {
    let n = 1;
    while (used.has(String(n))) n += 1;
    return String(n);
  }
  for (const a of LETTERS) if (!used.has(a)) return a;
  for (const a of LETTERS) for (const b of LETTERS) if (!used.has(a + b)) return a + b;
  // 576 grid lines in one direction. Reachable only by a script, and a thrown error
  // here would lose the model — so it degrades to a name that is ugly and unique.
  return `G${existing.length + 1}`;
}

/** Grids in name order within each sequence. Deterministic — invariant 11. */
export function sortedGrids(grids: readonly Grid[]): Grid[] {
  return [...grids].sort(
    (a, b) =>
      a.sequence.localeCompare(b.sequence) ||
      a.name.localeCompare(b.name, undefined, { numeric: true }) ||
      a.id.localeCompare(b.id),
  );
}
