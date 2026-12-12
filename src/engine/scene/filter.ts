import type { Entity, EntityType } from "./entity";
import { t } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";

/**
 * Selection filters (spec.md §14 gap 7) — select-similar, select-by-layer and
 * quick-select.
 *
 * Its own module because "which objects are like this one" is a question with an
 * answer, and the two commands that ask it must not be able to disagree: SELECT
 * SIMILAR derives a filter from a seed object, QSELECT is given one directly, and
 * both then mean the same thing by it.
 *
 * **A filter is a set of properties that must ALL match**, and an absent property
 * matches everything. That is what makes one shape serve both commands: similar
 * is a filter with two fields filled in, quick-select is a filter with whichever
 * the drafter named.
 */
export interface Filter {
  type?: EntityType;
  layerId?: string;
  /** As stored, so `ByLayer` matches other ByLayer objects and not their layer's colour. */
  color?: string;
  linetype?: string;
}

/** Does this entity match every property the filter names? */
export function matchesFilter(e: Entity, f: Filter): boolean {
  if (f.type !== undefined && e.type !== f.type) return false;
  if (f.layerId !== undefined && e.layerId !== f.layerId) return false;
  if (f.color !== undefined && e.color !== f.color) return false;
  if (f.linetype !== undefined && e.linetype !== f.linetype) return false;
  return true;
}

/**
 * What makes an object "similar" to a seed — §14's select-similar.
 *
 * TYPE and LAYER, which is the conventional default and the reading a drafter means:
 * "the other doors on this layer", not "everything that happens to be a
 * polyline". Colour and linetype are deliberately NOT included — an object
 * overridden red is still one of the doors, and a filter that excluded it would
 * make the command useless exactly on the drawings that need it.
 */
export const similarTo = (e: Entity): Filter => ({ type: e.type, layerId: e.layerId });

/**
 * Every filter a set of seeds implies — one per distinct type-and-layer pair.
 *
 * Several seeds mean several filters rather than one widened filter: selecting a
 * door and a window and asking for similar should find doors and windows, not
 * everything on either of their layers.
 */
export function filtersFor(seeds: readonly Entity[]): Filter[] {
  const seen = new Map<string, Filter>();
  for (const e of seeds) {
    const f = similarTo(e);
    seen.set(`${f.type} ${f.layerId}`, f);
  }
  return [...seen.values()];
}

/** Everything that matches ANY of these filters. */
export function selectBy(
  entities: Iterable<Entity>,
  filters: readonly Filter[],
): Entity[] {
  // No guard for an empty list: `some` on one is already false, so no filters
  // selects nothing by construction rather than by a check that could drift from
  // it. Worth saying, because "no filters" and "a filter naming nothing" are
  // opposite answers — the second matches everything.
  const out: Entity[] = [];
  for (const e of entities) {
    if (filters.some((f) => matchesFilter(e, f))) out.push(e);
  }
  return out;
}

/** How a filter reads in a prompt, for the echo that says what was matched. */
export function describeFilter(f: Filter): string {
  const parts: string[] = [];
  // ⚠ The TYPE is the drafter's noun, not the stored token — `e.type` is
  // `"polyline"` in every language and this string is read, never matched.
  if (f.type) parts.push(entityTypeName(f.type));
  if (f.layerId) parts.push(t("filter.describe.onLayer", { name: f.layerId }));
  if (f.color) parts.push(t("filter.describe.colored", { color: f.color }));
  if (f.linetype) parts.push(t("filter.describe.linetype", { linetype: f.linetype }));
  // ⚠ The joiner is a WORD of the language, not punctuation the code owns.
  return parts.length ? parts.join(t("filter.describe.and")) : t("filter.describe.everything");
}
