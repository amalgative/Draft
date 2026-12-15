import type { Point } from "../geometry/vec";
import type { Point3 } from "../geometry/plane";
import type { Entity } from "../scene/entity";

/**
 * What flows on a wire (spec.md §17.2).
 *
 * **LISTS, NEVER TREES.** §17.2 calls this the most consequential thing in the
 * section and a deliberate divergence from Grasshopper: *"a data tree is a
 * structure a drafter has to LEARN before they can draw"*. So a wire carries a
 * flat list and there is no branch structure to graft, flatten or picture.
 *
 * ⚠ **A scalar IS a one-item list**, represented that way rather than as a
 * separate case. One shape means `matchLengths` below is the only place that
 * knows about cardinality at all, and a node body never asks "is this a list".
 */
export type ValueKind =
  | "number"
  | "point"
  | "vector"
  | "angle"
  | "string"
  | "boolean"
  | "curve"
  | "surface"
  | "solid";

/** One value on one wire: a kind, and a flat list of items of that kind. */
export interface Value {
  readonly kind: ValueKind;
  readonly items: readonly unknown[];
}

export const value = (kind: ValueKind, items: readonly unknown[]): Value => ({ kind, items });
export const scalar = (kind: ValueKind, item: unknown): Value => ({ kind, items: [item] });

/** Typed readers — a node body says what it expects and gets it or throws. */
export const asNumbers = (v: Value): number[] => v.items as number[];
export const asPoints = (v: Value): Point[] => v.items as Point[];
export const asPoints3 = (v: Value): Point3[] => v.items as Point3[];
export const asEntities = (v: Value): Entity[] => v.items as Entity[];

/**
 * How many times a node with these inputs runs, and what it has to report.
 *
 * §17.2, taken LITERALLY: *"A list matches per-index, the shorter one is
 * exhausted and the longer one truncated, and a node reports when it truncated."*
 *
 * ⚠⚠ **A SINGLE VALUE DOES NOT BROADCAST — a ruling, 2026-09-01, reversing
 * the reading this shipped with that morning.** A radius of 5 against ten centres
 * draws ONE circle and reports the truncation; it does not draw ten.
 *
 * The first version broadcast, arguing that the strict reading gives a result
 * nobody wants and that §0's familiarity principle points at the tool this is
 * modelled on. The ruling read §17.2 as written — and it is written to be read that
 * way: it states ONE rule for matching, not a rule for lists plus an unstated
 * exception for scalars. **The reading that needs an exception nobody wrote down
 * is the reading that is wrong.**
 *
 * ⚠ **What it costs is real, and it is payable with what already exists.** Ten
 * circles of one radius need ten radii, which `series` produces with a step of
 * ZERO — `[5, 5, 5, …]`. That is §17.2's own bargain in miniature: *"paying it in
 * an explicit reusable thing is better than paying it in an invisible one."* A
 * scalar silently becoming ten values is exactly the invisible kind.
 *
 * ⚠ Decided in this ONE function, which is what made the reversal four lines
 * rather than an archaeology exercise. It stays that way.
 *
 * An EMPTY input is nothing to do — `min` gives zero and the node does not run.
 */
export interface Match {
  /** How many times the node body runs. */
  readonly count: number;
  /** True when a longer list was cut to a shorter one — §17.2's report. */
  readonly truncated: boolean;
}

export function matchLengths(inputs: readonly Value[]): Match {
  if (!inputs.length) return { count: 1, truncated: false };
  const lengths = inputs.map((v) => v.items.length);
  const count = Math.min(...lengths);
  return { count, truncated: lengths.some((n) => n !== count) };
}

/**
 * The item for run `i`.
 *
 * ⚠ A plain index. It used to broadcast a one-item input, which was the other
 * half of the reading `matchLengths` reversed — and under strict matching there
 * is nothing to broadcast: `i` is always below the SHORTEST input's length, so
 * every input has an item at it.
 */
export const itemAt = (v: Value, i: number): unknown => v.items[i];
