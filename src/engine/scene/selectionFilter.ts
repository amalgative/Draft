import type { Entity, EntityType } from "./entity";
import { t } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";

/**
 * §3.3's adjustable selection criteria.
 *
 * §3.3's three EXCLUSIONS are absolute rules — a locked layer, an invisible
 * layer, a consumed solid source. These are the layer on top of them: what a
 * drafter has chosen to restrict selection to, in a drawing full of overlapping
 * trades.
 *
 * **It restricts SELECTION, not the drawing.** Filtered-out objects still draw,
 * still snap, and are still reachable by every command that points at one thing
 * — TRIM's cutting edge, FILLET's second curve. That is why this is a separate
 * predicate rather than a fourth clause inside `Drawing.selectable`: a filter
 * excluding circles must not make TRIM refuse to trim against one.
 *
 * Headless and pure, so every question about what a filter admits is answerable
 * without a drawing, a click or a React tree.
 */
export interface SelectionFilter {
  /** Entity `type` values. Empty means any type. */
  types: readonly string[];
  /** Layer ids. Empty means any layer. */
  layers: readonly string[];
  /** Colours AS STORED, so `ByLayer` is its own value (§7.1). Empty means any. */
  colors: readonly string[];
}

export const EMPTY_FILTER: SelectionFilter = { types: [], layers: [], colors: [] };

/**
 * Does this filter restrict anything at all?
 *
 * ⚠ **An empty criterion restricts NOTHING**, which is the opposite of §3.4's
 * QSELECT, where naming nothing selects nothing. The reason is stated in §3.3:
 * an empty filter that excluded everything would make the feature's OFF state
 * indistinguishable from a drawing that had vanished.
 */
export const filterIsEmpty = (f: SelectionFilter): boolean =>
  !f.types.length && !f.layers.length && !f.colors.length;

/**
 * Does this entity pass?
 *
 * Within a criterion the values are OR; across criteria they are AND — §3.4's
 * rule for QSELECT, and the same rule here for the same reason.
 */
export function passesFilter(e: Entity, f: SelectionFilter): boolean {
  if (f.types.length && !f.types.includes(e.type)) return false;
  if (f.layers.length && !f.layers.includes(e.layerId)) return false;
  // Compared as STORED: §7.1 makes "ByLayer" and the layer's actual colour two
  // different things, and a filter that resolved one to the other could not
  // express "everything that overrides its layer".
  if (f.colors.length && !f.colors.includes(String(e.color))) return false;
  return true;
}

/** One line saying what the filter admits, for the prompt and the panel. */
export function describeFilter(f: SelectionFilter): string {
  if (filterIsEmpty(f)) return t("filter.describe.noRestrictions");
  // ⚠ `" or "` and `", "` are JOINING WORDS of the language, not punctuation
  // the code owns — the same rule `xref.describe.*` had to be rebuilt for.
  const or = t("filter.describe.or");
  const parts: string[] = [];
  // ⚠ Types are STORED tokens here (`presentValues` reads `e.type` as a string
  // and `passesFilter` compares them), so they are resolved for reading only.
  if (f.types.length)
    parts.push(f.types.map((x) => entityTypeName(x as EntityType)).join(or));
  if (f.layers.length) parts.push(t("filter.describe.onLayers", { values: f.layers.join(or) }));
  if (f.colors.length) parts.push(t("filter.describe.inColors", { values: f.colors.join(or) }));
  return parts.join(t("filter.describe.and"));
}

/**
 * The values actually PRESENT among these entities, for each criterion.
 *
 * §3.3: only values present in the drawing are offered — a type list containing
 * "viewport" in a drawing with none is a list of guesses to scroll past. This is
 * the same judgement QSELECT already makes, and it is made here so both surfaces
 * make it identically.
 */
export function presentValues(entities: Iterable<Entity>): {
  types: string[];
  layers: string[];
  colors: string[];
} {
  const types = new Set<string>();
  const layers = new Set<string>();
  const colors = new Set<string>();
  for (const e of entities) {
    types.add(e.type);
    layers.add(e.layerId);
    colors.add(String(e.color));
  }
  return {
    types: [...types].sort(),
    layers: [...layers].sort(),
    colors: [...colors].sort(),
  };
}

/**
 * Drop values the drawing no longer has.
 *
 * A filter naming a layer that has since been renamed or purged would silently
 * admit nothing, and "my picks stopped working" is the least diagnosable bug
 * this feature could produce. Pruning is not a silent correction either — the
 * caller reports what it dropped.
 */
export function pruneFilter(
  f: SelectionFilter,
  present: ReturnType<typeof presentValues>,
): { filter: SelectionFilter; dropped: string[] } {
  const dropped: string[] = [];
  const keep = (values: readonly string[], from: readonly string[], what: string) =>
    values.filter((v) => {
      if (from.includes(v)) return true;
      dropped.push(`${what} ${v}`);
      return false;
    });
  return {
    filter: {
      types: keep(f.types, present.types, "type"),
      layers: keep(f.layers, present.layers, "layer"),
      colors: keep(f.colors, present.colors, "color"),
    },
    dropped,
  };
}
