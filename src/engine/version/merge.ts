import { tPlural } from "../../i18n/t";
import type { Entity, EntityId } from "../scene/entity";
import { isGenerated } from "../scene/generated";
import {
  netChange,
  netTableChange,
  tableKey,
  type Delta,
  type Diff,
  type EntityChange,
  type TableChange,
  type TableDiff,
  type TableKind,
  type TableRecord,
} from "./versionLog";

/**
 * The merge engine — `spec.md` §18.3, `plan.md` 7.2b.
 *
 * ⚠ **A pure function over two delta chains and their fork point**, which is what
 * 7.2b requires and what §18.5's "the merge engine runs on the CLIENT" is for: a
 * drafter resolves a conflict by looking at a drawing, and that must work with no
 * connection. Nothing here touches a `Drawing`, a server or a socket.
 *
 * **Merging is per ENTITY, and per PROPERTY within one** (§18.3). Two drafters who
 * both moved the same wall conflict; one who moved it and one who put it on a layer
 * do not, and resolving the second as a conflict would make a merge a chore that
 * gets clicked through — which is how the real conflicts stop being read.
 *
 * ⚠⚠ **DERIVED GEOMETRY IS NOT MERGED, IT IS REGENERATED**, and that is the rule a
 * general-purpose merge gets wrong. A dimension merged property-by-property — its
 * text from one side, its measured point from the other — is a drawing that is wrong
 * in the way nobody checks, because both halves came from a real edit. Derived
 * entities never appear in `merged`; they appear in `regenerate`, and the pass that
 * already exists decides what they look like once the SOURCES are resolved.
 *
 * ⚠ **The NAME TABLES are merged here too, and by NAME rather than by handle**
 * (§18.3): two drafters who both add a layer called `WALLS` have added one layer.
 * The rules are the same table as the entities — one side only, both the same, both
 * different properties, both the same property — applied to a different key.
 *
 * ⚠⚠ **BLOCKS are still not merged, and that is a stated gap.** A block definition
 * CONTAINS entities, so it is a third thing rather than a fourth table, and folding
 * it in would mean merging geometry through a name key.
 *
 * ⚠ **Table changes ARE recorded now** — the paragraph that used to sit here said
 * nothing did, which stopped being true when `Command.versionDelta` and
 * `History.onExecuted` were built, and a stale warning is worse than none. The seam
 * is `history.execute`, which every command class already funnels through;
 * `tableRecording.test.ts` covers which kinds declare a `versionDelta` and
 * `restoreNameTables.test.ts` covers getting them back out again.
 */

/**
 * Two sides disagreed, and §18.4 says a drafter decides by pointing at geometry.
 *
 * ⚠ **`mine` or `theirs` being absent MEANS DELETED**, and is not "unknown". That is
 * the delete-versus-edit case §18.3 refuses to resolve silently either way: one
 * drafter erased a wall the other was still working on, and both readings destroy
 * somebody's afternoon.
 */
export interface Conflict {
  readonly id: EntityId;
  /** `property` — both changed the same property. `delete` — one erased, one edited. */
  readonly kind: "property" | "delete";
  /** The entity at the fork point. Absent when both sides ADDED this id. */
  readonly base?: Entity;
  /** My side's state. Absent means I deleted it. */
  readonly mine?: Entity;
  /** Their side's state. Absent means they deleted it. */
  readonly theirs?: Entity;
  /** For `property`, the property names that disagree — never the ones that agree. */
  readonly properties?: readonly string[];
}

/**
 * A derived entity the regeneration pass owns, and the state one side left it in.
 *
 * ⚠⚠ **The entity is carried, and it was not always** — `regenerate` used to be a
 * list of bare ids, which quietly collapsed two different situations into one:
 *
 *   - the entity ALREADY EXISTS on the receiving side (both branches moved a
 *     dimension that was there at the fork). Writing nothing is right: the drawing
 *     has it, and `Drawing.propagate` rebuilds its geometry when the sources land.
 *   - the entity does NOT exist on the receiving side (a branch ran `DIM` and the
 *     trunk did not). Writing nothing DELETES it. There was no conflict, no
 *     message and no trace — the drafter merged their branch and their dimension
 *     was simply not there, and "derived geometry is regenerated" had been read as
 *     "derived geometry is discarded".
 *
 * Regenerating something requires it to exist first: the generator graph is keyed
 * off the entity, so an entity that is never written is never regenerated either.
 * `mergeDelta` tells the two cases apart with the `current` reader it already takes.
 */
export interface RegenerateTarget {
  readonly id: EntityId;
  /**
   * The entity as one side left it. ⚠ **Its GEOMETRY is not authoritative** — the
   * regeneration pass overwrites that. What it carries that matters is the entity's
   * existence, its identity and the properties a generator does not own: its layer,
   * its `generatedBy` key, its group.
   */
  readonly entity: Entity;
}

/** What a merge produced, before anything is committed. */
export interface Merge {
  /** Entities to write. Never contains a derived entity — see `regenerate`. */
  readonly merged: readonly Entity[];
  /** Ids both sides erased, or one side erased and the other left alone. */
  readonly removed: readonly EntityId[];
  /**
   * Unresolved. ⚠ **A merge with any of these is not committed** (§18.4) — that is
   * enforced by `mergeDelta`, not promised in a comment.
   */
  readonly conflicts: readonly Conflict[];
  /**
   * Derived entities whose geometry the regeneration pass owns (§18.3, §17.3).
   * Reported rather than merged, and never counted as a conflict.
   */
  readonly regenerate: readonly RegenerateTarget[];
}

/** Structural equality. Entity values are plain data — this is what `.amdr` stores. */
function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function prop(e: Entity | undefined, k: string): unknown {
  return e === undefined ? undefined : (e as unknown as Record<string, unknown>)[k];
}

/**
 * `base` with `props` taken from `source`.
 *
 * ⚠ **An ABSENT property is applied as a deletion**, not skipped. Sparse fields are
 * the norm here — `elevation`, `group`, `annotative` and `generatedBy` all mean
 * something by being absent — so a merge that could only ever SET a property would
 * silently drop the side that cleared one, and `DETACH` is exactly that edit.
 */
function withProps(base: Entity, source: Entity, props: readonly string[]): Entity {
  const out = { ...(base as unknown as Record<string, unknown>) };
  for (const p of props) {
    const v = prop(source, p);
    if (v === undefined) delete out[p];
    else out[p] = v;
  }
  return out as unknown as Entity;
}

/** The state an entity ended in on one side, or undefined if that side deleted it. */
function endState(c: EntityChange | undefined): Entity | undefined {
  if (!c) return undefined;
  return c.kind === "removed" ? undefined : c.after;
}

/**
 * Merge two chains of work that diverged at a common point.
 *
 * `mine` and `theirs` are the deltas each side recorded SINCE the fork — which is
 * what a branch is (`plan.md` 7.2a: a branch is a name for a chain), and what a
 * queued offline session hands back on reconnect (§18.5).
 *
 * ⚠ **The fork state is read out of the deltas themselves** rather than passed in.
 * `netChange` already carries each touched entity as it was at the start of the run,
 * so the base for any contested id is in hand; an id neither side touched is not a
 * merge question and does not appear in the result at all. That is what keeps this a
 * function of two chains rather than of two chains and a whole drawing.
 */
export function mergeChains(mine: readonly Delta[], theirs: readonly Delta[]): Merge {
  return mergeDiffs(netChange(mine), netChange(theirs));
}

/** `mergeChains`, when the two nets are already computed. */
export function mergeDiffs(mine: Diff, theirs: Diff): Merge {
  const merged: Entity[] = [];
  const removed: EntityId[] = [];
  const conflicts: Conflict[] = [];
  const regenerate: RegenerateTarget[] = [];

  for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
    const m = mine.get(id);
    const th = theirs.get(id);
    // The fork state, from whichever side recorded it. Absent when both ADDED.
    const base = m?.before ?? th?.before;
    const mineEnd = endState(m);
    const theirsEnd = endState(th);

    // ── One side only ──────────────────────────────────────────────────────
    if (!m || !th) {
      const end = m ? mineEnd : theirsEnd;
      if (end === undefined) removed.push(id);
      else if (isGenerated(end)) regenerate.push({ id, entity: end });
      else merged.push(end);
      continue;
    }

    // ── Both sides agreed ──────────────────────────────────────────────────
    if (mineEnd === undefined && theirsEnd === undefined) {
      removed.push(id);
      continue;
    }
    if (same(mineEnd, theirsEnd)) {
      // "Changed on both, to the same value → takes it once."
      if (isGenerated(mineEnd!)) regenerate.push({ id, entity: mineEnd! });
      else merged.push(mineEnd!);
      continue;
    }

    // ── One deleted, the other did not ─────────────────────────────────────
    if (mineEnd === undefined || theirsEnd === undefined) {
      conflicts.push({ id, kind: "delete", base, mine: mineEnd, theirs: theirsEnd });
      continue;
    }

    // ── Both changed, differently ──────────────────────────────────────────
    // ⚠ `generatedBy` is settled BEFORE the derived shortcut below, because a side
    // that DETACHED is not making a claim about geometry — it is deciding the
    // entity is no longer the generator's to own, and regenerating over that would
    // undo the detach without telling anybody. §18.4 asks instead.
    if (!same(prop(mineEnd, "generatedBy"), prop(theirsEnd, "generatedBy"))) {
      conflicts.push({
        id,
        kind: "property",
        base,
        mine: mineEnd,
        theirs: theirsEnd,
        properties: ["generatedBy"],
      });
      continue;
    }

    // Derived on both sides: the regeneration pass decides, so there is nothing
    // here to merge and nothing to ask a drafter about.
    if (isGenerated(mineEnd)) {
      regenerate.push({ id, entity: mineEnd });
      continue;
    }

    const mineProps = m.properties ?? changedAgainst(base, mineEnd);
    const theirProps = th.properties ?? changedAgainst(base, theirsEnd);
    const contested = mineProps.filter(
      (p) => theirProps.includes(p) && !same(prop(mineEnd, p), prop(theirsEnd, p)),
    );

    if (contested.length) {
      conflicts.push({ id, kind: "property", base, mine: mineEnd, theirs: theirsEnd, properties: contested });
      continue;
    }

    // Disjoint properties — one moved the wall, the other put it on a layer.
    //
    // ⚠ **Written from the fork, and the first application is a no-op by
    // construction** — `mineProps` is every property that differs from `base`, so
    // applying it to `base` reproduces `mineEnd` exactly and the content of this
    // line is the SECOND application. It is spelled from `base` anyway because
    // that is what a merge IS, and because the equality quietly stops holding the
    // moment a property list is anything less than complete. **It is not a
    // safeguard and a test cannot make it fail** — said here rather than left for
    // a reader to work out, since a line that cannot fail otherwise reads as one
    // that is protecting something.
    if (base === undefined) {
      // Both ADDED this id with different content and no common ancestor. That is
      // §18.2's collision — two clients minting one handle — surfacing as a merge
      // question. There is no base to build from, so it is asked rather than guessed.
      conflicts.push({
        id,
        kind: "property",
        mine: mineEnd,
        theirs: theirsEnd,
        properties: [...new Set([...mineProps, ...theirProps])].sort(),
      });
      continue;
    }
    merged.push(withProps(withProps(base, mineEnd, mineProps), theirsEnd, theirProps));
  }

  return { merged, removed, conflicts, regenerate };
}

/** Property names differing between an optional base and an end state. */
function changedAgainst(base: Entity | undefined, end: Entity): string[] {
  const keys = new Set([
    ...(base ? Object.keys(base) : []),
    ...Object.keys(end as unknown as Record<string, unknown>),
  ]);
  return [...keys].filter((k) => !same(prop(base, k), prop(end, k))).sort();
}

/**
 * The one step that applies a merge, as a before/after pair.
 *
 * ⚠ **Returned rather than applied**, for `restoreTo`'s reason: it goes through the
 * ordinary commit path, so a merge is one undoable step and is recorded in the log
 * like any other work. A merge that wrote to the drawing directly would be the one
 * mutation in this system that history could not see.
 *
 * ⚠⚠ **Refuses while any conflict is unresolved** (§18.4: "a merge with conflicts is
 * not committed until they are resolved"). Structural rather than a promise — a
 * caller that forgot cannot half-apply a merge and leave the drawing in a state no
 * command produced.
 *
 * `current` supplies the drawing's present state, because the merge knows what
 * CHANGED and only the drawing knows what is there now.
 */
export function mergeDelta(
  m: Merge,
  current: (id: EntityId) => Entity | undefined,
): { before: Entity[]; after: Entity[] } {
  if (m.conflicts.length) {
    throw new Error(
      `refusing to commit a merge with ${tPlural("count.unresolvedConflicts", m.conflicts.length)}`,
    );
  }
  const before: Entity[] = [];
  const after: Entity[] = [];
  for (const e of m.merged) {
    const now = current(e.id);
    if (now) before.push(now);
    after.push(e);
  }
  for (const id of m.removed) {
    const now = current(id);
    // Already gone on this side: erasing it again is not a step.
    if (now) before.push(now);
  }
  /**
   * ⚠⚠ **Derived entities the receiving drawing does not have are WRITTEN**, and
   * only those. Regenerating something requires it to exist: the generator graph is
   * keyed off the entity, so a dimension a branch created and this side never saw
   * has nothing to regenerate FROM. Skipping it unconditionally — which is what
   * this did while `regenerate` was a list of bare ids — silently deleted it, with
   * no conflict and no message.
   *
   * ⚠ **And an entity this side already HAS is still left alone**, which is the
   * half that was right all along. `Drawing.propagate` runs inside the mutation, so
   * once the sources land the pass rebuilds its geometry — taking one side's copy
   * would freeze a value the next pass overwrites anyway.
   */
  for (const r of m.regenerate) {
    if (current(r.id)) continue;
    after.push(r.entity);
  }
  return { before, after };
}

/**
 * Resolve one conflict by choosing a side, yielding a merge with it settled.
 *
 * ⚠ **`null` is a real choice — "the deletion wins"** — and is why this takes an
 * entity-or-null rather than an entity. §18.4's surface is a drafter pointing at one
 * of two drawn states, and when one side erased the wall, one of those two states is
 * its absence.
 */
export function resolve(m: Merge, id: EntityId, choice: Entity | null): Merge {
  const conflicts = m.conflicts.filter((c) => c.id !== id);
  if (conflicts.length === m.conflicts.length) return m;
  return {
    merged: choice === null ? m.merged : [...m.merged, choice],
    removed: choice === null ? [...m.removed, id] : m.removed,
    conflicts,
    regenerate: m.regenerate,
  };
}

/**
 * Resolve one TABLE conflict by choosing a side (§18.4), yielding a merge with it
 * settled.
 *
 * ⚠ **The entity `resolve`'s twin, and it did not exist while the conflict surface
 * did not.** A merge can conflict on a layer colour as readily as on a wall, and a
 * surface that could settle only the geometry would leave a merge permanently
 * uncommittable — `mergeDelta` refuses while ANY conflict is unresolved.
 *
 * ⚠ **`null` is a real choice — "the deletion wins"** — for the entity version's
 * reason: when one side deleted the layer, one of the two states is its absence.
 */
export function resolveTable(
  m: TableMerge,
  kind: TableKind,
  name: string,
  choice: TableRecord | null,
): TableMerge {
  const key = tableKey({ kind, name });
  const conflicts = m.conflicts.filter((c) => tableKey(c) !== key);
  if (conflicts.length === m.conflicts.length) return m;
  return {
    merged: choice === null ? m.merged : [...m.merged, choice],
    removed: choice === null ? [...m.removed, { kind, name }] : m.removed,
    conflicts,
  };
}

// ── §18.3's name tables, merged BY NAME ─────────────────────────────────────

/** A table row two sides disagreed about. `mine`/`theirs` absent MEANS deleted. */
export interface TableConflict {
  readonly kind: TableKind;
  readonly name: string;
  readonly base?: TableRecord;
  readonly mine?: TableRecord;
  readonly theirs?: TableRecord;
  readonly properties?: readonly string[];
}

/** What merging two chains' TABLE halves produced. */
export interface TableMerge {
  readonly merged: readonly TableRecord[];
  readonly removed: readonly { kind: TableKind; name: string }[];
  readonly conflicts: readonly TableConflict[];
}

const rowEnd = (c: TableChange | undefined): TableRecord | undefined =>
  !c ? undefined : c.change === "removed" ? undefined : c.after;

/**
 * Merge the named-table halves of two chains (§18.3).
 *
 * ⚠ **Keyed on kind and NAME, never on a handle.** That is the whole rule: two
 * drafters who each created `WALLS` created one layer, and a merge keyed on an id
 * would produce two layers with one name — which every named-table lookup in this
 * app (all of them case-insensitive) would then resolve arbitrarily.
 *
 * ⚠ **A rename reads as a removal plus an addition**, because it changes the key.
 * That is honest rather than lossy: renaming migrates every reference to the old
 * name, so it is not the kind of change a property-wise merge can reason about.
 *
 * ⚠⚠ **A MATERIAL is keyed on its ID** — its row's `name` holds the id, through
 * `tableKey`, which is the only key this function uses (`ID_KEYED`). So two
 * drafters who edit two different materials called `White` touch two keys and
 * merge cleanly, and a material rename is a `name` PROPERTY here: one drafter
 * renaming while another recolours merges, two renaming differently conflicts.
 */
export function mergeTables(mine: TableDiff, theirs: TableDiff): TableMerge {
  const merged: TableRecord[] = [];
  const removed: { kind: TableKind; name: string }[] = [];
  const conflicts: TableConflict[] = [];

  for (const key of new Set([...mine.keys(), ...theirs.keys()])) {
    const m = mine.get(key);
    const th = theirs.get(key);
    const id = (m ?? th)!;
    const base = m?.before ?? th?.before;
    const mineEnd = rowEnd(m);
    const theirsEnd = rowEnd(th);

    if (!m || !th) {
      const end = m ? mineEnd : theirsEnd;
      if (end === undefined) removed.push({ kind: id.kind, name: id.name });
      else merged.push(end);
      continue;
    }
    if (mineEnd === undefined && theirsEnd === undefined) {
      removed.push({ kind: id.kind, name: id.name });
      continue;
    }
    // ⚠ **The VALUES are compared, never the whole record**, and getting that wrong
    // is what the case test caught: `name` is the IDENTITY and the key has already
    // matched on it case-insensitively, so comparing it again made `WALLS` and
    // `walls` — one layer by this app's own rule — come out as a conflict about
    // capitalisation. Two rows under one key with equal values ARE one row.
    if (mineEnd && theirsEnd && same(mineEnd.value, theirsEnd.value)) {
      merged.push(mineEnd);
      continue;
    }
    if (mineEnd === undefined || theirsEnd === undefined) {
      // One erased a layer the other was still setting up. §18.3 refuses to
      // resolve a delete-versus-change either way, for entities and for tables.
      conflicts.push({ kind: id.kind, name: id.name, base, mine: mineEnd, theirs: theirsEnd });
      continue;
    }

    const mineProps = m.properties ?? propsOf(base?.value, mineEnd.value);
    const theirProps = th.properties ?? propsOf(base?.value, theirsEnd.value);
    const contested = mineProps.filter(
      (p) => theirProps.includes(p) && !same(mineEnd.value[p], theirsEnd.value[p]),
    );
    if (contested.length || base === undefined) {
      conflicts.push({
        kind: id.kind,
        name: id.name,
        base,
        mine: mineEnd,
        theirs: theirsEnd,
        properties: contested.length
          ? contested
          : [...new Set([...mineProps, ...theirProps])].sort(),
      });
      continue;
    }
    // Disjoint properties — one set the colour, the other froze it.
    const value = { ...base.value };
    for (const p of mineProps) applyOne(value, mineEnd.value, p);
    for (const p of theirProps) applyOne(value, theirsEnd.value, p);
    merged.push({ kind: id.kind, name: mineEnd.name, value });
  }
  return { merged, removed, conflicts };
}

function applyOne(into: Record<string, unknown>, from: Readonly<Record<string, unknown>>, p: string): void {
  const v = from[p];
  // Absent applies as a deletion, for `withProps`' reason: sparse fields mean
  // something by being absent, and a merge that could only SET would drop the side
  // that cleared one.
  if (v === undefined) delete into[p];
  else into[p] = v;
}

function propsOf(
  base: Readonly<Record<string, unknown>> | undefined,
  end: Readonly<Record<string, unknown>>,
): string[] {
  const keys = new Set([...(base ? Object.keys(base) : []), ...Object.keys(end)]);
  return [...keys].filter((k) => !same(base?.[k], end[k])).sort();
}

/** `mergeChains`, for the table halves of two chains. */
export function mergeTableChains(mine: readonly Delta[], theirs: readonly Delta[]): TableMerge {
  return mergeTables(netTableChange(mine), netTableChange(theirs));
}

/** The key a merged row lands under — re-exported so a caller need not import both. */
export { tableKey };
