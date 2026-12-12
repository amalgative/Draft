import { t } from "../../i18n/t";
/**
 * DRAW ORDER — which entity is on top when two of them cover the same paper.
 *
 * ⚠⚠ **Draft had none, and the screen and the plot disagreed about it.** Measured
 * 2026-08-13: `queryDisplayVisible` painted in R-TREE order (`rbush`'s internal
 * traversal) while `plotSheet` walked `space.all()`, which is a `Map` and so is
 * INSERTION order. The two agree up to about 40 entities in one region and
 * diverge from 50 — **so every synthetic fixture in this repo agreed and every
 * real drawing did not**, which is why nothing could fail.
 *
 * ⚠⚠ **R-tree order is not merely undefined, it is UNSTABLE.** Inserting one
 * entity 900 units away reordered a region it does not touch, because the tree
 * rebalanced. A drafter would see geometry change which side of a fill it was on
 * while drawing something else entirely, somewhere else entirely.
 *
 * ⚠ **It was already wrong for the one masking feature Draft has.** §8.2's text
 * background mask is an opaque fill drawn as part of the text, in the same single
 * pass — so it only hides what was painted BEFORE it. Probed over 41 drawings
 * that differed only in how much unrelated geometry they held, the mask landed
 * UNDER the line it exists to hide in one of them. Rare, silent, and exactly the
 * failure mode this repo is built to catch.
 *
 * ---
 *
 * ## The order is a PAIR, and it needs both halves
 *
 * `(order ?? 0)` first, then ARRIVAL. Neither half works alone:
 *
 * - **`order` alone cannot break ties.** Almost every entity in a real drawing
 *   never has a draw order set, so they all sit at 0 — and painting has to be
 *   deterministic anyway. Without a tie-break the sort is at the mercy of
 *   whatever `Array.prototype.sort` does with equal keys.
 * - **Arrival alone cannot express the OPERATION.** "Bring to front" against a
 *   pure arrival order means re-inserting the entity, which is a storage rewrite
 *   for what should be one number.
 *
 * ⚠ **Arrival survives a save because the file already stores it**: a
 * `DocumentDto` holds `entities` as an ARRAY, `serialize` writes them in paint
 * order and `deserialize` numbers them by index. The channel existed all along —
 * what was missing was anything honouring it.
 *
 * ## `order` is a FLOAT on purpose
 *
 * Front and back — the two drafters actually use in other CAD programs, and the two a
 * mask needs — are `max + 1` and `min − 1`, both O(1). "Above this one" has to land
 * strictly BETWEEN two existing values, and with integers there is frequently no
 * room. A midpoint always has room until the floats run out, which takes about
 * fifty splits of the same gap.
 *
 * ⚠⚠ **And when it does run out, that must not silently mean "no move".** The
 * midpoint of two adjacent doubles IS one of them, so the entity would land
 * exactly level with its reference and the tie-break would decide — arrival
 * order, which is the thing the drafter was trying to override. `place` reports
 * `renumber` in that case and the caller spreads the whole space back out. See
 * `PlacementResult`, and `drawOrder.test.ts` drives the exhaustion rather than
 * reasoning about it.
 */

import type { Entity, EntityId } from "./entity";

/** An entity's draw order, with this module's default applied. */
export function orderOf(e: { readonly order?: number }): number {
  return e.order ?? 0;
}

/**
 * The paint comparator: lower paints FIRST, so higher ends up on top.
 *
 * `arrival` answers where an entity came in — `EntitySpace` keeps that counter,
 * because it is a property of the space rather than of the entity.
 */
export function byDrawOrder(
  arrival: (id: EntityId) => number,
): (a: Entity, b: Entity) => number {
  return (a, b) => {
    const d = orderOf(a) - orderOf(b);
    // ⚠ Not `d || ...`: an order difference of exactly 0 is a genuine tie, but
    // so is `-0`, and `0 || x` and `-0 || x` both take the branch. They agree
    // here — this note exists so the next reader does not "simplify" it into a
    // form where NaN would also fall through silently.
    if (d !== 0) return d;
    return arrival(a.id) - arrival(b.id);
  };
}

/** Sort a copy into paint order. The input is never mutated. */
export function inDrawOrder(
  entities: readonly Entity[],
  arrival: (id: EntityId) => number,
): Entity[] {
  return [...entities].sort(byDrawOrder(arrival));
}

/** Where DRAWORDER can put things (spec.md §6.11, the conventional four). */
export type Placement = "front" | "back" | "above" | "under";

/**
 * What `place` decided.
 *
 * ⚠ `renumber` is not an error. It means "the answer is right, but the space has
 * run out of room between these two values and should be spread out before the
 * next move" — see the module note. A caller that ignores it stays CORRECT and
 * merely risks the next `above`/`under` in the same gap being a no-op.
 */
export interface PlacementResult {
  /** The new `order` value for every moved entity. */
  readonly order: number;
  /** Whether the space should be renumbered before another move in this gap. */
  readonly renumber: boolean;
}

/**
 * The `order` value that puts `moving` where `how` says, relative to `others`.
 *
 * `others` is every entity in the space that is NOT moving — the caller filters,
 * because it is the one that knows what the drafter selected. Passing the moving
 * entities in would let a "bring to front" measure itself and creep upward by
 * one each time it was run.
 *
 * ⚠ **All the moving entities get the SAME value.** They keep their relative
 * order through the arrival tie-break, which is what other CAD programs do and what a
 * drafter means by "bring these to the front" — the selection travels as a group
 * rather than being flattened into whatever order it was picked in.
 */
export function place(
  how: Placement,
  others: readonly Entity[],
  reference?: Entity,
): PlacementResult {
  if (how === "front" || how === "back") {
    if (!others.length) return { order: 0, renumber: false };
    const values = others.map(orderOf);
    return how === "front"
      ? { order: Math.max(...values) + 1, renumber: false }
      : { order: Math.min(...values) - 1, renumber: false };
  }

  // ⚠ `above`/`under` without a reference is a caller bug, not a drafter one —
  // the command asks for the reference object before it gets here. Answering 0
  // would quietly drop the entity into the middle of the drawing.
  if (!reference) {
    throw new Error(t("draworder.refuse.needReference", { how }));
  }
  const at = orderOf(reference);

  /**
   * ⚠⚠ **A TIE WITH THE REFERENCE CANNOT BE EXPRESSED, and this is the COMMON
   * case rather than the exotic one.** In a drawing nobody has run DRAWORDER on,
   * every entity sits at 0 — so "above that one" has no number available: 0
   * leaves the mover below (arrival decides) and anything higher clears the
   * whole drawing, not just the reference.
   *
   * Found by driving the command: "put e0 above e3" in a six-line drawing sent
   * e0 to the very top, which is a plausible-looking wrong answer — it moved,
   * and it moved in the right direction.
   *
   * The caller renumbers and asks again; after that every order is distinct and
   * there is a midpoint to take.
   */
  // ⚠ The reference is ITSELF in `others` — it is not moving — so it must be
  // excluded or every call ties with itself and renumbers forever.
  if (others.some((e) => e.id !== reference.id && orderOf(e) === at)) {
    return { order: at, renumber: true };
  }

  /**
   * The nearest value on the side we are moving to, so the midpoint lands
   * BETWEEN the reference and its neighbour rather than on top of the
   * neighbour — which would only move the problem one entity along.
   */
  const neighbours = others
    .map(orderOf)
    .filter((v) => (how === "above" ? v > at : v < at));

  if (!neighbours.length) return { order: how === "above" ? at + 1 : at - 1, renumber: false };

  const near = how === "above" ? Math.min(...neighbours) : Math.max(...neighbours);
  const mid = at + (near - at) / 2;
  // ⚠⚠ **The exhaustion test is against BOTH ends, and it must be.** Testing
  // only `mid === at` misses the case where the midpoint rounds to the
  // NEIGHBOUR, which lands the entity on the wrong side of the very object the
  // drafter named.
  const exhausted = mid === at || mid === near;
  return exhausted ? { order: at, renumber: true } : { order: mid, renumber: false };
}

/**
 * Spread a space's orders back out to 0, 1, 2, … in their current paint order.
 *
 * The recovery `place` asks for. It changes what is STORED and nothing about
 * what is SEEN, which is the property that makes it safe to run whenever a gap
 * runs out.
 *
 * ⚠ Returns only the entities whose value actually changes, so a renumber of a
 * drawing that is already tidy is not a 50,000-entity undo step.
 */
export function renumbered(
  ordered: readonly Entity[],
): { readonly id: EntityId; readonly order: number }[] {
  const out: { id: EntityId; order: number }[] = [];
  ordered.forEach((e, i) => {
    if (orderOf(e) !== i) out.push({ id: e.id, order: i });
  });
  return out;
}
