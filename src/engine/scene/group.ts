import type { Entity, EntityId } from "./entity";

/**
 * Groups (spec.md §7.7) — a named set of objects that selects as one.
 *
 * **There is no group table, and this file is what a table would have been.**
 * Membership is a field on the object (`Entity.group`), so a group is exactly
 * the set of objects naming it; everything here is a question asked of the
 * entities rather than of a registry that could disagree with them. §7.7 argues
 * the decision — what it buys is that erase, undo, save and load need no group
 * code at all.
 *
 * Pure functions over an entity iterable, for the same reason `selectionFilter`
 * is: they answer questions the Drawing asks on its own entities, and keeping
 * them out of `drawing.ts` keeps that file inside `plan.md` §3.9's size budget.
 */

/**
 * The comparison key for a name.
 *
 * §7.7 makes group names unique CASE-INSENSITIVELY, as §7.4 does for blocks —
 * so `Stair` and `stair` are one group, and whichever spelling reached the
 * drawing first is the one it is called.
 */
export const groupKey = (name: string): string => name.trim().toLowerCase();

/** Is this object in a group? Narrowed, so callers get a `string` after it. */
export const isGrouped = (e: Entity): e is Entity & { group: string } =>
  typeof e.group === "string" && e.group.trim() !== "";

/**
 * Every group name in use, as SPELLED, in first-seen order.
 *
 * First-seen rather than sorted because the caller that shows them to a drafter
 * is answering "which groups are there" about a drawing they are looking at, and
 * because sorting is the caller's business if it wants it.
 */
export function groupNames(entities: Iterable<Entity>): string[] {
  const seen = new Map<string, string>();
  for (const e of entities) {
    if (!isGrouped(e)) continue;
    const key = groupKey(e.group);
    if (!seen.has(key)) seen.set(key, e.group.trim());
  }
  return [...seen.values()];
}

/** The objects in `name`, in iteration order. Empty when no such group exists. */
export function membersOf(entities: Iterable<Entity>, name: string): Entity[] {
  const key = groupKey(name);
  const out: Entity[] = [];
  for (const e of entities) if (isGrouped(e) && groupKey(e.group) === key) out.push(e);
  return out;
}

/**
 * A name nothing is using — `Group1`, `Group2`, …
 *
 * The FIRST free number rather than one past the highest: a drafter who groups,
 * ungroups and groups again should get `Group1` back rather than watching the
 * numbers climb past what is in the drawing. Nothing depends on the number being
 * stable, because §7.7 makes the name the identity and a generated one is meant
 * to be renamed.
 */
export function generatedGroupName(entities: Iterable<Entity>): string {
  const taken = new Set(groupNames(entities).map(groupKey));
  for (let n = 1; ; n++) {
    const candidate = `Group${n}`;
    if (!taken.has(groupKey(candidate))) return candidate;
  }
}

/**
 * Expand a selection to whole groups (spec.md §7.7, §3.5).
 *
 * The ids arrive in their original order and each group's other members follow
 * the member that pulled them in, so a caller reporting "n found" counts the
 * same objects a drafter watched highlight.
 *
 * ⚠ **The walk is skipped entirely when nothing picked is grouped**, which is
 * every pick in a drawing with no groups in it. Selection runs on every click,
 * and a scan of the whole space per click is a cost a drawing that never used
 * this feature must not pay.
 */
export function withGroupMembers(
  ids: Iterable<EntityId>,
  lookup: (id: EntityId) => Entity | undefined,
  all: () => Iterable<Entity>,
  /**
   * May this member be ADDED? §3.3's absolute rules, per member (§7.7): a group
   * spanning a locked or frozen layer arrives PARTIAL.
   *
   * ⚠ It governs the members expansion brings, never the ids handed in — those
   * came from a pick that had already answered the question. And the check has
   * to be HERE rather than left to the drawing's selection getter: the session
   * hands a command the ids IT collected, so an unselectable member added here
   * reaches MOVE even though nothing ever highlighted it.
   */
  admits: (e: Entity) => boolean = () => true,
): EntityId[] {
  const picked = [...ids];
  const wanted = new Set<string>();
  for (const id of picked) {
    const e = lookup(id);
    if (e && isGrouped(e)) wanted.add(groupKey(e.group));
  }
  if (!wanted.size) return picked;

  const byGroup = new Map<string, EntityId[]>();
  for (const e of all()) {
    if (!isGrouped(e)) continue;
    const key = groupKey(e.group);
    if (!wanted.has(key) || !admits(e)) continue;
    const list = byGroup.get(key);
    if (list) list.push(e.id);
    else byGroup.set(key, [e.id]);
  }

  const out: EntityId[] = [];
  const added = new Set<EntityId>();
  const push = (id: EntityId) => {
    if (added.has(id)) return;
    added.add(id);
    out.push(id);
  };
  for (const id of picked) {
    push(id);
    const e = lookup(id);
    if (e && isGrouped(e)) for (const member of byGroup.get(groupKey(e.group)) ?? []) push(member);
  }
  return out;
}

/** An entity with no membership — the field REMOVED, not set to undefined. */
export function ungrouped<T extends Entity>(e: T): T {
  if (e.group === undefined) return e;
  const { group: _dropped, ...rest } = e;
  return rest as T;
}

/**
 * What a COPY of grouped objects belongs to (spec.md §7.7).
 *
 * A copy of a WHOLE group is a group of its own, under a generated name; a copy
 * of SOME of one is loose geometry. The distinction is the drafter's intent: a
 * copied assembly is another assembly, and one handrail copied out of a stair is
 * not another stair.
 *
 * `originals` are the objects the command operated on and `clones` are their
 * copies — in any order, since the membership travels on the clone's own field.
 * `all` is every object the group could have members among, which is what makes
 * "whole" answerable at all.
 */
export function regroupCopies(
  originals: readonly Entity[],
  clones: readonly Entity[],
  all: Iterable<Entity>,
): Entity[] {
  if (!clones.some(isGrouped)) return [...clones];

  // MATERIALISED once, because it is walked twice below and a caller handing in
  // a generator would find the second walk empty — every group would look
  // untaken and every copy would be handed `Group1`.
  const everything = [...all];
  const copied = new Set(originals.filter(isGrouped).map((e) => e.id));
  const counts = new Map<string, number>();
  const covered = new Map<string, number>();
  for (const e of everything) {
    if (!isGrouped(e)) continue;
    const key = groupKey(e.group);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (copied.has(e.id)) covered.set(key, (covered.get(key) ?? 0) + 1);
  }

  // Names are minted against the drawing AND against each other: two groups
  // copied in one MIRROR must not both be handed `Group3`, which is what
  // generating each from the drawing alone would do.
  const taken = new Set(groupNames(everything).map(groupKey));
  const fresh = new Map<string, string>();
  for (const [key, count] of counts) {
    if (covered.get(key) !== count) continue;
    for (let n = 1; ; n++) {
      const candidate = `Group${n}`;
      if (taken.has(groupKey(candidate))) continue;
      taken.add(groupKey(candidate));
      fresh.set(key, candidate);
      break;
    }
  }

  return clones.map((c) => {
    if (!isGrouped(c)) return c;
    const name = fresh.get(groupKey(c.group));
    return name ? { ...c, group: name } : ungrouped(c);
  });
}
