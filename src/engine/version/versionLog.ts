import type { Entity, EntityId } from "../scene/entity";

/**
 * The durable half of §4.5's stack — `spec.md` §18, `plan.md` 7.1b.
 *
 * ⚠⚠ **A VERSION IS THE LOG, NOT A SNAPSHOT, and that was decided before this
 * file existed** (`plan.md` 7.1). The reason is specific to this codebase: what
 * a step records is the before/after ENTITY SETS a command produced, never the
 * command itself, so replaying it is re-applying geometry rather than re-running
 * code. A log of invocations would give different geometry on a build whose
 * FILLET rule changed; this one cannot.
 *
 * ⚠ **Separate from `History` on purpose, and not a refactor of it.** The undo
 * stack is a ring buffer with a depth cap that DROPS its oldest entry — right
 * for undo, fatal for a version, because the step it silently discarded is the
 * one a drafter wants back on Thursday. Undo is a session's convenience; this is
 * the drawing's record.
 *
 * **This module is pure.** It holds entity objects and answers questions about
 * them; it never touches a `Drawing`. That is what lets the merge engine of
 * §18.3 be a function over two of these rather than a procedure over live state.
 */

/**
 * The named tables §18.3 merges BY NAME rather than by handle — *"layers,
 * dimension styles, text styles, block definitions and layouts are addressed by
 * what they are called, not by handle"*.
 *
 * ⚠⚠ **`block` is here because §18.3 names it, and its value is the WHOLE
 * definition.** A block contains entities, so the alternative was descending into
 * them and merging geometry through a name-keyed container — which would need two
 * same-named definitions' entity ids reconciled, the problem layers avoid only
 * because their id IS their name. Whole-definition means a conflict is COARSE: two
 * drafters who edited one block conflict even on different entities inside it. That
 * matches how a block is edited — `BLOCK` and `BEDIT` treat a definition as a unit
 * — and it is honest rather than clever.
 */
export type TableKind =
  | "layer"
  | "textStyle"
  | "dimStyle"
  | "layout"
  | "block"
  | "pageSetup"
  | "material";

/**
 * ⚠⚠ **`pageSetup` is a WIRE change** (decided 2026-08-12) — Draft, Editor and
 * Manage must all read this member before any of them writes one.
 *
 * It was added because saving or forgetting a named page setup returned
 * `versionDelta(): null`: undo worked, and §18 never heard about it. A page
 * setup governs what reaches PAPER for a whole set, so two drafters issuing
 * from one drawing could produce different paper with nothing in the record
 * saying why.
 *
 * ⚠ A page setup has **no id at all** — unlike a layer, whose id IS its name,
 * and unlike a layout, which carries a handle in `ref`. `applyKind` therefore
 * writes its rows WITHOUT reconstructing one; see the `identity` argument there.
 */

/**
 * ⚠⚠ **`material` is the one kind whose identity is an ID, not a name** (decided
 * 2026-10-03 — `docs/internal/REVIEW_SWEEP_2026-10-02.md` M.6, option (a) of Q3).
 *
 * Names REPEAT in the material table — `v6_rhino_logo.3dm` holds five
 * materials called `White`, each a different object's — so §18.3's "two rows
 * with one name are one row" is false for it. A material row therefore carries
 * the material's ID in `name`, and its human name inside `value` like any other
 * field. **A rename is then a VALUE edit, not a change of key**, which is what a
 * material rename IS: nothing references a material by name, so nothing has to
 * migrate. Two drafters who rename and recolour one material merge cleanly; two
 * who rename it differently conflict on `name`, the property.
 *
 * ⚠⚠ **The id rides in `name`, NOT in `ref`, and that was MEASURED, not
 * preferred.** `ref` is the layout precedent and was the first design. Both
 * shapes were run through 0.6.5's own code (the released reader, which has no
 * `material` member and treats the rows as an unknown kind):
 *  - With the display name in `name`, 0.6.5 keys two different `White`s as ONE
 *    row, so two drafters editing two different `White`s in a room raised a
 *    CONFLICT and `applyIncoming` refused the peer's work (`applied: false`)
 *    until a 0.6.5 drafter resolved a question about a table it cannot apply.
 *    And 0.6.5's `currentTableRow` falls through to the LAYOUT lookup for a
 *    kind it does not know, so a sheet called `White` was serialised into the
 *    log as a "material" row.
 *  - With the id in `name`, both cases came out clean: two rows, no conflict,
 *    nothing looked up by a name a sheet could share.
 * It also keeps the wire's `name` non-empty — the server requires `min(1)` and
 * a material's name is not promised to be — and needs no wire change at all:
 * the server's schema already says `ref` is "absent for every table kind whose
 * id IS its name", which is now exactly true of this one.
 *
 * ⚠ **The id is matched EXACTLY, never case-folded** — see `tableKey`. Names are
 * case-insensitive in this app; a material id is a `Map` key, and `Map` is not.
 */
export const ID_KEYED: ReadonlySet<TableKind> = new Set<TableKind>(["material"]);

/**
 * One row of a named table, as the log records it.
 *
 * ⚠⚠ **`name` IS the identity, and that is §18.3's rule made structural.** Two
 * drafters who both add a layer called `WALLS` have added ONE layer, and a merge
 * keyed on a handle would call them two. For layers this happens to be free —
 * `makeLayer` sets `id = name.trim()`, so a layer's id already IS its name — but
 * the other three tables do not promise that, and a merge that relied on the
 * coincidence would break the first time one of them changed.
 *
 * ⚠ **`value` excludes the name**, so renaming is a change of identity rather than
 * a property edit. That is not a detail: a rename migrates every reference to the
 * old name, which is why it cannot be merged as "the `name` property differs".
 *
 * ⚠⚠ **A `material` row is the exception to both rules** (`ID_KEYED`): its
 * `name` holds the material's ID, and its human name is IN `value`, because a
 * material's name is neither unique nor referenced. Print one with
 * `tableRowName`, never with `name`.
 */
export interface TableRecord {
  readonly kind: TableKind;
  readonly name: string;
  /** The row minus its identity. Plain data, like an entity. */
  readonly value: Readonly<Record<string, unknown>>;
  /**
   * The row's own handle, when it has one that is NOT its name — a layout id.
   *
   * ⚠⚠ **Outside `value`, deliberately, because a merge must not see it.** §18.3
   * merges by NAME: two drafters who both add a sheet called "Plan" have added one
   * sheet, and their two drawings each minted their own `layout:N` for it. Inside
   * `value` that would be a property conflict on a field nobody set. `mergeTables`
   * compares `value` alone, so this rides along untouched.
   *
   * ⚠ **RESTORING needs it and merging must not.** Entity deltas record which space
   * they happened in BY ID (§9), so a sheet deleted and then restored under a fresh
   * `layout:N` leaves its own geometry unable to find it — the sheet comes back and
   * the page is blank. Measured: that is exactly what happened before this existed.
   *
   * Absent for every other table kind, whose id IS their name.
   */
  readonly ref?: string;
}

/** The key a table row is merged and diffed on — its kind and its name. */
export function tableKey(r: { kind: TableKind; name: string }): string {
  // ⚠ An ID-keyed row's `name` is an id, and an id is exact: two materials whose
  // ids differed only in case would be two `Map` entries in the drawing and must
  // not become one row here. See `ID_KEYED`.
  if (ID_KEYED.has(r.kind)) return `${r.kind} ${r.name}`;
  // ⚠ Lower-cased, because every named-table lookup in this app is
  // case-INSENSITIVE (`findLayerNamed`, `renameRefusal`): `WALLS` and `walls` are
  // one layer, and a diff that called them two would report a rename nobody made.
  return `${r.kind} ${r.name.trim().toLowerCase()}`;
}

/**
 * The name a DRAFTER knows a row by — what `VDIFF` and the conflict prompt print.
 *
 * ⚠ For every kind but an ID-keyed one that is `name`, the identity. For a
 * material it is `value.name`: printing `name` there would print a UUID. Falls
 * back to the id only when the value carries no name at all, which no command
 * writes but a hand-built or foreign row could.
 */
export function tableRowName(r: TableRecord): string {
  if (!ID_KEYED.has(r.kind)) return r.name;
  const shown = r.value.name;
  return typeof shown === "string" && shown ? shown : r.name;
}

/**
 * A named-table row, as the log records it.
 *
 * ⚠ **`id` and `name` are lifted OUT of the value, and this is the one copy of that
 * rule.** `name` is the key a merge matches on, so leaving it inside makes `WALLS`
 * and `walls` compare unequal and come back as a conflict about capitalisation.
 * `id` goes because for a layer it IS the name today, and recording both would make
 * a rename look like an ordinary property edit sitting on top of a key change.
 *
 * It lives here rather than beside any one command family because there are four of
 * them: three copies of a rule is how the fourth ends up missing a clause.
 */
export function tableRowOf(
  kind: TableKind,
  row: { id?: string; name: string } & Record<string, unknown>,
): TableRecord {
  /**
   * ⚠⚠ **An ID-keyed kind keeps its name IN the value and puts its id in `name`**
   * — the opposite lift, and here rather than in the material commands so that
   * `currentTableRow`'s generic call and every command build the row one way.
   * See `ID_KEYED` for why a material is keyed by id.
   *
   * ⚠ Keys holding `undefined` are dropped: a material's optional fields (`pbr`,
   * `description`, `source`…) are absent by being absent, and a row carrying
   * `pbr: undefined` would compare equal through JSON and unequal through `in`.
   */
  if (ID_KEYED.has(kind)) {
    const { id, ...rest } = row;
    if (!id) throw new Error(`a ${kind} row is keyed by its id, and this one has none`);
    const value = Object.fromEntries(
      Object.entries(rest).filter(([, v]) => v !== undefined),
    );
    return { kind, name: id, value };
  }
  const { id: _id, name: _name, ...value } = row;
  return { kind, name: row.name, value: value as Record<string, unknown> };
}

/** What happened to one table row between two points. */
export interface TableChange {
  readonly kind: TableKind;
  readonly name: string;
  readonly change: "added" | "removed" | "changed";
  readonly before?: TableRecord;
  readonly after?: TableRecord;
  readonly properties?: readonly string[];
}

export type TableDiff = ReadonlyMap<string, TableChange>;

/** One recorded step: what a command replaced, with what. */
export interface Delta {
  /** The command's own label, as the History panel shows it. */
  readonly label: string;
  /** Epoch ms. */
  readonly time: number;
  /** Who made it — `Drawing.author`, or `""` for an unscoped drawing (§18.2). */
  readonly author: string;
  /** Entities as they were. Ids absent from `after` were DELETED. */
  readonly before: readonly Entity[];
  /** Entities as they became. Ids absent from `before` were CREATED. */
  readonly after: readonly Entity[];
  /**
   * The named-table half of the same step (§18.3).
   *
   * ⚠⚠ **On the SAME delta as the entities, deliberately, because a RENAME is
   * both.** `RenameLayerCommand` changes a layer's id and migrates every entity
   * and block reference to it — one command, one step. Splitting tables into their
   * own kind of delta would make a rename two steps that must never be separated,
   * and a half-applied rename leaves entities pointing at a layer that is gone,
   * which is the exact failure that command's own comment says it exists to
   * prevent.
   *
   * ⚠ **Absent for the overwhelming majority of steps.** Drawing a line touches no
   * table, so this is undefined and the record is byte-identical to one from before
   * name tables existed.
   *
   * ⚠ **Only what CHANGED, never a whole-table capture.** `RenameLayerCommand`
   * snapshots every entity and every block for undo's benefit — right there, and
   * ruinous here: one rename would write the entire drawing into the version
   * history, in a log whose only unsolved problem is already SIZE (`plan.md` 7.1).
   * The log and the undo stack have different needs, which is why they are
   * different classes.
   */
  readonly tables?: {
    readonly before: readonly TableRecord[];
    readonly after: readonly TableRecord[];
  };
  /**
   * Which SPACE this step happened in — a layout id, or absent for model space
   * (`spec.md` §9).
   *
   * ⚠⚠ **Absent means MODEL, and that is what makes this additive.** Every delta
   * written before this field existed, in every `.amdr` and on the wire, was a
   * model-space step or a paper-space one nobody could restore correctly anyway —
   * so reading absence as the model is both back-compatible and true.
   *
   * ⚠ **On the DELTA, not on the entity.** A command runs in one space, so this is
   * one fact per step rather than one per entity — and an entity carrying its own
   * space would be a second source of truth about where it lives, disagreeing with
   * the space that actually holds it the first time either was written alone.
   *
   * ⚠ **It exists because a restore put SHEET geometry into the MODEL.** `restoreTo`
   * hands back entities to re-add, `Drawing.addMany` writes to whatever space is
   * active, and nothing in between knew where they came from — so a title block
   * erased from a sheet and restored while the model was on screen reappeared in the
   * middle of the building. Measured, not supposed.
   */
  readonly space?: string;
}

/**
 * The drawing's whole state at a position in the log (`plan.md` 7.1 — the SIZE
 * escape hatch).
 *
 * ⚠⚠ **A snapshot does NOT shrink the log, and claiming it would be the mistake.**
 * Nothing here prunes: §18 is explicit that the step a drafter wants back on
 * Thursday is the one a cap would have dropped, so every delta stays. What a
 * snapshot buys is a BASE — the ability to answer "what did the drawing look like
 * at step N" without folding the whole chain from nothing, which is a question the
 * log could not answer at all before (it only ever produced DIFFS).
 *
 * ⚠ **It is also the thing any future compaction would need.** `plan.md` parks
 * pruning until versions are frequent enough to hurt; when that day comes the
 * decision is which deltas to drop, and it cannot be made without a state to drop
 * them in front of.
 */
export interface VersionSnapshot {
  /** How many deltas had been recorded when this state was captured. */
  readonly at: number;
  readonly entities: readonly Entity[];
  readonly tables: readonly TableRecord[];
}

/** The trunk every drawing starts on. Mirrors the server's `DRAFT_TRUNK`. */
export const TRUNK = "main";

/**
 * A divergent chain from a named point — `plan.md` 7.2a, "a branch is a name for
 * a chain".
 *
 * ⚠ **The same three facts the SERVER stores** (`packages/protocol/src/draft.ts`):
 * a name, a parent, and the position in the parent it forked at. Deliberately the
 * same, so the two ends of §18.5's transport describe a branch identically rather
 * than inventing a second vocabulary that has to be translated.
 *
 * ⚠ **`forkAt` is a position in the parent's EFFECTIVE chain**, which is what
 * `length` and `VersionMark.at` already mean. A branch therefore inherits its
 * parent's history up to that point and owns everything after it.
 */
export interface BranchRecord {
  readonly name: string;
  /** The branch this diverged from. `null` only for the trunk. */
  readonly from: string | null;
  readonly forkAt: number;
  readonly createdAt: number;
  readonly author: string;
}

/**
 * ` by <author>` for a line a drafter reads — **empty when the author is this
 * drawing's own tag.**
 *
 * ⚠⚠ **`VBRANCHES` and `VERSIONS` read `by 2tvt97pj` before this**, which is the
 * drawing's own minted tag wearing a person's clothes. `createDrawing` mints an
 * 8-character tag and both `VBRANCH` and `VERSION` record `ctx.drawing.author` — so in
 * the single-author case, which is every drawing until it is shared, the same eight
 * characters sit on every row and answer nothing:
 *
 * ```
 *   main — the trunk
 * * wip — from "main" at step 2 by zzrz443w
 * ```
 *
 * ⚠ **This is `displayHandle`'s rule, one field over, and its sweep did not catch
 * it.** §14 asked *"which surfaces print an ID to a drafter"* and found all four; the
 * AUTHOR is a different field reached by a different question, and nobody asked it.
 * **Found by driving the app — no test could see it**: the strings are built exactly
 * as written and every assertion about them passes.
 *
 * ⚠ **NOT dropped unconditionally, for `displayHandle`'s own reason.** A branch
 * adopted from a room carries the PEER's tag, and which drafter cut it is exactly
 * §18.2's question — so somebody else's tag is kept and stands out, which is the only
 * time it means anything.
 *
 * ⚠ **`own` is passed in rather than read**, so this stays a fact about two strings.
 */
export function authorSuffix(author: string, own: string): string {
  return author && author !== own ? ` by ${author}` : "";
}

/** A named point in the log. */
export interface VersionMark {
  readonly name: string;
  /** How many deltas had been recorded when it was named. */
  readonly at: number;
  readonly time: number;
  readonly author: string;
}

/** What happened to one entity between two points. */
export interface EntityChange {
  readonly id: EntityId;
  readonly kind: "added" | "removed" | "changed";
  readonly before?: Entity;
  readonly after?: Entity;
  /**
   * For `changed`, the property names that differ — which is what §18.3's merge
   * asks for, and what a drafter reading a diff wants to be told.
   */
  readonly properties?: readonly string[];
}

/** The net effect of a run of deltas, one entry per entity that ended up different. */
export type Diff = ReadonlyMap<EntityId, EntityChange>;

/**
 * Which SPACE each entity a run of deltas touches ended up in — §9's paper space.
 *
 * ⚠⚠ **ONE copy of this rule, because there were about to be four.** `restoreTo` had
 * it inline, `applyIncoming` grew a second, and `switchDelta` and `VMERGE` were both
 * missing it — which is exactly the shape this repo warns about: three copies of a
 * rule is how the fourth ends up missing a clause. Here the missing clause was the
 * whole thing, twice.
 *
 * ⚠ **The LAST space each id was recorded in wins**, which is right: an entity moved
 * between spaces belongs where it ended up, and a chain is walked oldest-first.
 *
 * ⚠ **BOTH halves of a delta are read.** An entity that was ERASED appears only in
 * `before`, and a restore that puts it back needs to know which sheet it was on — its
 * final delta never mentions it in `after` at all.
 *
 * ⚠ **Only ids that are NOT in model space appear**, so a drawing that never touched
 * a sheet produces an empty map. That is deliberately distinct from `undefined`:
 * `RestoreCommand` reads a Map as "place everything explicitly" and `undefined` as
 * "no information, use the active space", and only `BLOCK` means the latter.
 */
export function spacesIn(deltas: Iterable<Delta>): Map<EntityId, string> {
  const spaces = new Map<EntityId, string>();
  for (const d of deltas) {
    if (!d.space) continue;
    for (const e of [...d.before, ...d.after]) spaces.set(e.id, d.space);
  }
  return spaces;
}

/** Properties that differ between two states of one entity. */
export function changedProperties(before: Entity, after: Entity): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const out: string[] = [];
  for (const k of keys) {
    const a = (before as unknown as Record<string, unknown>)[k];
    const b = (after as unknown as Record<string, unknown>)[k];
    // Structural comparison, because a point is an object and two equal points
    // are two objects. JSON is enough here: entity values are plain data by
    // construction (they are what `.amdr` stores as a JSON blob).
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push(k);
  }
  return out.sort();
}

/**
 * Fold a run of deltas into their NET effect.
 *
 * ⚠ **Net, not a list of steps, and the difference shows up constantly**: an
 * entity drawn and then erased inside the run is not in the result at all, and
 * one moved five times appears once. A diff that replayed every step would tell
 * a drafter about work that is no longer in the drawing.
 */
export function netChange(deltas: readonly Delta[]): Diff {
  /** First state seen for an id, and the last — the two ends of the run. */
  const first = new Map<EntityId, Entity | null>();
  const last = new Map<EntityId, Entity | null>();

  for (const d of deltas) {
    const afterById = new Map(d.after.map((e) => [e.id, e]));
    for (const b of d.before) {
      if (!first.has(b.id)) first.set(b.id, b);
      last.set(b.id, afterById.get(b.id) ?? null);
    }
    for (const a of d.after) {
      // An id only in `after` was created by this step.
      if (!first.has(a.id)) first.set(a.id, null);
      last.set(a.id, a);
    }
  }

  const out = new Map<EntityId, EntityChange>();
  for (const [id, from] of first) {
    const to = last.get(id) ?? null;
    // ⚠ **Created and erased inside the run falls out of the three cases below
    // rather than being excluded by a guard**, and there WAS a guard here until
    // deleting it broke no test — because both ends are null, so none of the
    // three branches can fire. A line that cannot fail is not a safeguard; it is
    // a claim that the reader has to check. The property still holds and the
    // test that asserts it is the one that matters.
    if (from === null && to) {
      out.set(id, { id, kind: "added", after: to });
      continue;
    }
    if (from && to === null) {
      out.set(id, { id, kind: "removed", before: from });
      continue;
    }
    if (from && to) {
      const properties = changedProperties(from, to);
      // Moved away and back, or edited and reverted: no net change, nothing to say.
      if (!properties.length) continue;
      out.set(id, { id, kind: "changed", before: from, after: to, properties });
    }
  }
  return out;
}

/**
 * `netChange`, for the named tables — the NET effect over a run of deltas.
 *
 * ⚠ **A separate fold rather than a widened `netChange`**, because the two are
 * keyed differently: an entity by its handle, a table row by its kind and NAME.
 * One function keyed on a string that meant either would be one `id` field away
 * from merging a layer with an entity that happened to share its name.
 */
export function netTableChange(deltas: readonly Delta[]): TableDiff {
  const first = new Map<string, TableRecord | null>();
  const last = new Map<string, TableRecord | null>();
  const seen = new Map<string, { kind: TableKind; name: string }>();

  for (const d of deltas) {
    if (!d.tables) continue;
    const afterByKey = new Map(d.tables.after.map((r) => [tableKey(r), r]));
    for (const b of d.tables.before) {
      const k = tableKey(b);
      seen.set(k, b);
      if (!first.has(k)) first.set(k, b);
      last.set(k, afterByKey.get(k) ?? null);
    }
    for (const a of d.tables.after) {
      const k = tableKey(a);
      seen.set(k, a);
      if (!first.has(k)) first.set(k, null);
      last.set(k, a);
    }
  }

  const out = new Map<string, TableChange>();
  for (const [k, from] of first) {
    const to = last.get(k) ?? null;
    const id = seen.get(k)!;
    // Added and removed inside the run falls out of the three cases rather than
    // being excluded by a guard — both ends are null, so none can fire.
    if (from === null && to) {
      out.set(k, { kind: id.kind, name: to.name, change: "added", after: to });
      continue;
    }
    if (from && to === null) {
      out.set(k, {
        kind: id.kind,
        name: from.name,
        change: "removed",
        before: from,
      });
      continue;
    }
    if (from && to) {
      const properties = changedProperties(
        from.value as unknown as Entity,
        to.value as unknown as Entity,
      );
      // ⚠ A rename is a change of KEY, so it reads as a removal plus an addition
      // rather than as a `name` property edit — which is honest, because that is
      // what it does to every reference pointing at the old name. **Except for an
      // ID-keyed row** (a material), whose name is in `value`: renaming one IS a
      // `name` property edit, because nothing references a material by name.
      if (!properties.length) continue;
      out.set(k, {
        kind: id.kind,
        name: to.name,
        change: "changed",
        before: from,
        after: to,
        properties,
      });
    }
  }
  return out;
}

/**
 * The drawing's durable record: every delta, and the points that have names.
 */
export class VersionLog {
  /**
   * Every branch's OWN deltas — what it recorded after forking.
   *
   * ⚠ **A branch does not copy its parent's history**, it inherits it: `effective`
   * splices the parent's prefix on when reading. Copying would double the record
   * on every fork and, worse, let the two copies drift.
   */
  private readonly chains = new Map<string, Delta[]>([[TRUNK, []]]);
  private readonly markLists = new Map<string, VersionMark[]>([[TRUNK, []]]);
  private readonly branchRecords = new Map<string, BranchRecord>([
    [TRUNK, { name: TRUNK, from: null, forkAt: 0, createdAt: 0, author: "" }],
  ]);
  private current = TRUNK;

  /** The current branch's own chain — where `append` writes. */
  private get log(): Delta[] {
    return this.chains.get(this.current)!;
  }

  private get named(): VersionMark[] {
    return this.markLists.get(this.current)!;
  }

  /**
   * The current branch's whole history: its ancestors' prefixes, then its own.
   *
   * ⚠ **Returns the own array itself on the trunk**, rather than a copy, because
   * that is the overwhelmingly common case and every read goes through here. A
   * drawing that never branches pays nothing for branching existing.
   */
  private effective(branch = this.current): Delta[] {
    const rec = this.branchRecords.get(branch);
    const own = this.chains.get(branch) ?? [];
    if (!rec || rec.from === null) return own;
    return [...this.effective(rec.from).slice(0, rec.forkAt), ...own];
  }

  private effectiveMarks(branch = this.current): VersionMark[] {
    const rec = this.branchRecords.get(branch);
    const own = this.markLists.get(branch) ?? [];
    if (!rec || rec.from === null) return own;
    return [
      ...this.effectiveMarks(rec.from).filter((m) => m.at <= rec.forkAt),
      ...own,
    ];
  }

  // ── Branches (plan.md 7.2a) ───────────────────────────────────────────────

  /** The branch being recorded into. */
  branch(): string {
    return this.current;
  }

  branches(): BranchRecord[] {
    return [...this.branchRecords.values()];
  }

  /**
   * Fork a new chain from the CURRENT branch at the current position.
   *
   * ⚠ **From the current branch only, and that is a stated v1 limit.** Forking from
   * an arbitrary point of an arbitrary branch is expressible — the record holds
   * `from` and `forkAt` — but merging two branches whose common ancestor is neither
   * of them needs a real ancestry walk, and `chainsToMerge` does not do one. The
   * shape is here; the general case is not, and pretending otherwise is how a merge
   * silently uses the wrong fork point.
   */
  createBranch(
    name: string,
    author = "",
    now = Date.now(),
  ): BranchRecord | null {
    if (this.branchRecords.has(name) || !name.trim()) return null;
    const rec: BranchRecord = {
      name,
      from: this.current,
      forkAt: this.effective().length,
      createdAt: now,
      author,
    };
    this.branchRecords.set(name, rec);
    // ⚠⚠ **Through `ensureBranch`, and never by setting the lists here.** This used
    // to set `chains` and `markLists` and forget `snapLists`, which made
    // `nearestSnapshot` throw on a freshly cut branch — inside `saveTo`'s try, and
    // AFTER `amdrWrite` had run. Cutting a branch and pressing Ctrl+S wrote the
    // drawing, skipped the version log, left the drawing marked unsaved and printed
    // a TypeError (`src/commands/file/saveVersions.test.ts` drives the whole
    // command). One place that knows what a branch needs; every path goes through it.
    //
    // ⚠ **Redundant given `effectiveSnapshots`, and kept anyway.** That getter reads
    // through `?? []`, so it — not this line — is what the tests actually catch the
    // crash with; deleting this call alone breaks nothing today. It stays because
    // "a branch has all its lists" should be true in one place rather than depending
    // on every reader being tolerant, and the next list added here will not be.
    this.ensureBranch(name);
    /**
     * ⚠⚠ **Fired here and deliberately NOT in `adoptBranch`.** This is the seam the
     * transport uses to tell the room about a branch, and a branch that CAME from the
     * room must not be announced back to it — the server would answer `branch-exists`
     * to a frame that only existed because it told us in the first place.
     */
    for (const fn of this.branchWatchers) fn(rec);
    this.changed();
    return rec;
  }

  /**
   * Take on a branch record somebody else cut (§18.5).
   *
   * ⚠⚠ **Not `createBranch`, because the fork point is THEIRS.** `createBranch` forks
   * from where this drafter is standing, which is the right thing for a drafter and
   * exactly wrong for a peer's branch: adopting it at the local position would give
   * the two clients different answers to "what does this branch inherit", and the
   * disagreement would only surface as a merge that replayed work already merged.
   *
   * ⚠ **Refuses a name already known, like `createBranch` does.** A branch record is
   * written once and never edited — the same rule the `.amdr` enforces with OR
   * IGNORE — so a peer's copy never overwrites a local one. It fills in what somebody
   * cut while this client was away, and nothing else.
   */
  adoptBranch(rec: BranchRecord): boolean {
    if (this.branchRecords.has(rec.name) || !rec.name.trim()) return false;
    this.branchRecords.set(rec.name, rec);
    this.ensureBranch(rec.name);
    this.changed();
    return true;
  }

  /** Switch which branch `append` writes to. False when there is no such branch. */
  checkout(name: string): boolean {
    if (!this.branchRecords.has(name)) return false;
    this.current = name;
    this.changed();
    return true;
  }

  /**
   * The two chains a merge of `name` into the current branch is over (§18.3).
   *
   * ⚠ **Both are measured from the FORK**, which is what `mergeChains` means by two
   * chains and a common point. `null` when the branch is unknown or is not a child
   * of the current one — see `createBranch` on why the general case is refused
   * rather than approximated.
   */
  chainsToMerge(name: string): { mine: Delta[]; theirs: Delta[] } | null {
    const rec = this.branchRecords.get(name);
    if (!rec || rec.from !== this.current) return null;
    return {
      mine: this.effective().slice(rec.forkAt),
      theirs: this.effective(name).slice(rec.forkAt),
    };
  }

  /** Record one step. Called where before and after are both in hand. */
  /**
   * While set, `append` records a RECONCILIATION rather than new work (§18.5).
   *
   * ⚠⚠ **Because the one caller that needs `appendShared` cannot reach it.**
   * `applyIncoming` records a peer's deltas with `appendShared` — deliberately, and
   * its comment says why: `append` notifies the transport, which flushes, which sends
   * a peer's own line straight back at them. But applying that work also runs a
   * `RestoreCommand` through `history.execute`, and THAT delta arrives here by way of
   * the session's `onExecuted` seam, as an ordinary append, with nothing in the call
   * to say where it came from. So the rule `appendShared` states was true of the
   * peers' deltas and false of the step that applies them.
   */
  private reconciling: string | null = null;

  /**
   * Record everything `fn` appends as reconciliation — already shared, never pushed.
   *
   * ⚠⚠ **A resolved conflict stormed without this, and converged on the value the
   * drafter had rejected.** Every client republished what it received: A applied B's
   * move and immediately pushed it back, B applied A's echo and pushed that back, and
   * with two sides alternating between values no application was ever a no-op, so
   * nothing stopped. Measured at 593 room entries for two real edits.
   *
   * ⚠ **A reconciliation is not new work**, which is the whole statement. It is this
   * client's local answer to two sides the room already has, and every peer computes
   * its own from the same two — so it belongs in the log, where `VDIFF` and undo need
   * it, and on no wire.
   *
   * ⚠ **A function rather than a public flag**, so it cannot be left on: the one
   * caller wraps one `history.execute` and the state cannot outlive it. Nested calls
   * restore rather than clear, because `RestoreCommand` may yet grow a path that
   * records through this twice.
   */
  asReconciliation<T>(room: string, fn: () => T): T {
    const was = this.reconciling;
    // ⚠ The ROOM, because the mark is per room: a drawing shared into two rooms has
    // reconciled against one of them and told the other nothing.
    this.reconciling = room;
    try {
      return fn();
    } finally {
      this.reconciling = was;
    }
  }

  append(delta: Delta): void {
    // A step that changed nothing is not history. Commands do produce these —
    // a modify whose `after` equals its `before` is a legitimate no-op — and a
    // version log full of them is one a drafter stops reading.
    // ⚠ A table-only step is REAL work — renaming a layer touches no entity — so
    // the emptiness test asks about the tables too. Without that, every
    // name-table change would be silently discarded by the guard meant for no-ops.
    const tables =
      (delta.tables?.before.length ?? 0) + (delta.tables?.after.length ?? 0);
    if (!delta.before.length && !delta.after.length && tables === 0) return;
    this.log.push(delta);
    // ⚠ Marked BEFORE the watchers run, exactly as `appendShared` does and for the
    // same reason: the transport's watcher flushes, and a mark set afterwards is set
    // after the delta has already gone out.
    if (this.reconciling !== null)
      this.markShared(this.current, this.reconciling);
    for (const fn of this.appendWatchers) fn(delta, this.current);
    this.changed();
  }

  // ── §18.5's transport seam ────────────────────────────────────────────────
  //
  // ⚠ **The log stays ignorant of sockets, and these three members are why that is
  // possible.** A transport needs to know when work happened, which of it has been
  // shared, and to say so once it has — and nothing above needs to know a transport
  // exists. Same shape as `History.onExecuted`, which was the seam that finally let
  // fifteen command classes reach this log without fifteen call sites.

  private readonly appendWatchers = new Set<
    (d: Delta, branch: string) => void
  >();
  private readonly branchWatchers = new Set<(rec: BranchRecord) => void>();

  /**
   * "Something about this history changed" — for a surface that DRAWS it.
   *
   * ⚠⚠ **Not `onAppend`/`onBranch` reused, and the reason is their asymmetry.**
   * Those two are the transport's seam, and `adoptBranch` deliberately does NOT
   * fire `branchWatchers` — announcing a peer's branch back to the room would
   * have the server answer `branch-exists` to a frame that only exists because
   * it told us. A panel drawing the graph needs the exact opposite: a branch
   * that arrived from the room is a branch that must appear. Same event, two
   * incompatible answers, so they are two seams rather than one with a flag.
   *
   * ⚠ **Fired by everything that changes the SHAPE** — appends, marks, branches,
   * checkout, and hydrate. NOT by `addSnapshot` or `markShared`, which change
   * what is stored about a position and nothing a graph draws.
   */
  private readonly changeWatchers = new Set<() => void>();

  /** Called after anything that changes the history's shape. Returns its own unsubscribe. */
  onChanged(fn: () => void): () => void {
    this.changeWatchers.add(fn);
    return () => this.changeWatchers.delete(fn);
  }

  private changed(): void {
    for (const fn of this.changeWatchers) fn();
  }

  /** Called after every recorded step. Returns its own unsubscribe. */
  onAppend(fn: (delta: Delta, branch: string) => void): () => void {
    this.appendWatchers.add(fn);
    return () => this.appendWatchers.delete(fn);
  }

  /**
   * A branch was CUT here — the fourth member of §18.5's seam.
   *
   * ⚠⚠ **`DraftTransport.announceBranch` had NO CALLER, and the cost was measured
   * rather than reasoned about.** A drafter who cut a branch while shared and drew on
   * it had every push answered `unknown-branch` — and because `flush` marks work
   * shared ON SEND, those deltas were never sent again. Run live against the real
   * server: `A refused: unknown-branch wip`, `unshared on wip` back to 0, and the
   * peer's branch list holding only the trunk.
   *
   * ⚠ **Same shape as `onAppend` for the same reason**: the log tells whoever is
   * listening what happened and knows nothing about sockets. A transport that polled
   * `branches()` for new names would be a second record of what the room has been
   * told, and the first one is already the hard part.
   */
  onBranch(fn: (rec: BranchRecord) => void): () => void {
    this.branchWatchers.add(fn);
    return () => this.branchWatchers.delete(fn);
  }

  /**
   * How much of a branch's OWN chain has been shared, PER ROOM.
   *
   * ⚠⚠ **Keyed on the room, and it was not — which was silent history corruption.**
   * The mark lived only here, in memory, so a reopened drawing believed it had
   * shared nothing and pushed its entire history again. A push cannot conflict and
   * the server's log is never pruned, so every delta was appended a second time and
   * every peer recorded the duplicates. The drawings stayed correct — identical
   * entities are skipped on apply — so what corrupted was the HISTORY, which is the
   * one thing §18 exists to protect. It is in the `.amdr` now (`version_shared`).
   *
   * ⚠ **Per ROOM, not merely per branch.** A drawing shared into one room has told a
   * second room nothing; a bare per-branch number would claim otherwise, the second
   * room would receive nothing, and the two would disagree about the drawing forever.
   */
  private readonly sharedThrough = new Map<string, number>();

  /** The composite key. A drawing that was never shared uses the empty room. */
  private static sharedKey(room: string, branch: string): string {
    return `${room}\u0000${branch}`;
  }

  /**
   * The steps on a branch that no server has been told about.
   *
   * ⚠⚠ **Measured against the branch's OWN chain, never its effective one.** A
   * branch inherits its parent's prefix, and pushing that prefix would send the
   * trunk's history a second time under the branch's name — which the server would
   * dutifully append, because a push cannot conflict and it never looks inside one.
   *
   * ⚠ **A delta that arrived FROM a peer is not unpushed**, and that is what the
   * mark is really for. Applied peer work lands in this chain like any other step,
   * and without a mark advanced past it the next flush would push a drafter's own
   * copy of somebody else's edit straight back at them.
   */
  unshared(branch = this.current, room = ""): Delta[] {
    const at = this.sharedThrough.get(VersionLog.sharedKey(room, branch)) ?? 0;
    return (this.chains.get(branch) ?? []).slice(at);
  }

  /**
   * Record a step that CAME FROM somewhere else — a peer, over §18.5's transport.
   *
   * ⚠⚠ **Appending it with `append` would push it straight back.** `append` notifies
   * watchers, the transport's watcher flushes, and `unshared` would include the
   * delta that had just arrived — so a peer's line would be echoed to the server as
   * this drafter's own work, arrive back at the peer, and be echoed again. The mark
   * advances BEFORE the watchers run, which is the whole difference and is why this
   * is a method rather than two calls at a call site that could be reordered.
   *
   * ⚠ **It is still recorded, and that matters.** A peer's edit is part of this
   * drawing's history: `VDIFF` must see it, `VRESTORE` must be able to go back past
   * it, and the `.amdr` must carry it. "Came from elsewhere" is a fact about
   * transport, not about whether it happened.
   *
   * ⚠⚠ **CALLER PRECONDITION: nothing in this chain may still be unsent.** The mark
   * is a PREFIX COUNT, so "shared up to the end" is the only statement it can make —
   * and a peer's delta appended behind the drafter's own unsent work marks that work
   * shared as well. It cost six lines of a two-drafter drawing before anyone noticed:
   * the merge succeeded, the drafter's three lines were marked published, and nothing
   * ever sent them. `DraftTransport.receive` pushes `mine` before it calls
   * `onIncoming` for exactly this reason. **Advancing the mark by one instead is not
   * the fix** — a prefix cannot say "all but the middle", and leaving it put would
   * make the next flush echo the peer's own delta back at them, which is the failure
   * this method exists to prevent.
   */
  appendShared(delta: Delta, branch = this.current, room = ""): void {
    const tables =
      (delta.tables?.before.length ?? 0) + (delta.tables?.after.length ?? 0);
    if (!delta.before.length && !delta.after.length && tables === 0) return;
    this.ensureBranch(branch);
    this.chains.get(branch)!.push(delta);
    // ⚠ Shared with the room it CAME FROM, and no other. A drawing in two rooms has
    // not told the second one about a delta merely because the first sent it.
    this.markShared(branch, room);
    for (const fn of this.appendWatchers) fn(delta, branch);
    this.changed();
  }

  /**
   * Record that a branch's own chain is shared up to its current length.
   *
   * ⚠ **Takes no count, deliberately.** A caller passing a number is a caller
   * keeping a second tally of the chain's length, and the two would disagree the
   * first time a step landed between a push being sent and being acknowledged. The
   * log already knows how long its chain is.
   */
  markShared(branch = this.current, room = ""): void {
    /**
     * ⚠ **No `Math.max` here, and that is deliberate rather than an omission.** The
     * mark must only ever grow — moving it backwards would make the drawing believe
     * pushed work is unshared and push it again — but this takes no count: it reads
     * the chain's own length, and a chain never shrinks within a session. A `max`
     * would be a guard against a caller that cannot exist, and a mutation test proved
     * it: removing it changed nothing.
     *
     * ⚠ **The property is real on the STORE side**, where two windows or an
     * out-of-order save genuinely can present a stale smaller value —
     * `version_shared`'s upsert is `MAX(n, ?3)` and `a_shared_mark_only_ever_grows`
     * pins it there.
     */
    this.sharedThrough.set(
      VersionLog.sharedKey(room, branch),
      (this.chains.get(branch) ?? []).length,
    );
  }

  /** Every room this drawing has told something, for the store. */
  sharedMarks(): { room: string; branch: string; n: number }[] {
    return [...this.sharedThrough].map(([key, n]) => {
      const [room, branch] = key.split("\u0000");
      return { room, branch, n };
    });
  }

  /** How many steps have been recorded. A point in the log is this number. */
  get length(): number {
    return this.effective().length;
  }

  deltas(): readonly Delta[] {
    return this.effective();
  }

  /**
   * Name the current point.
   *
   * ⚠ **Names are not unique and are not identifiers.** Two drafters both
   * calling a version "for review" is ordinary, and refusing the second would be
   * a dialog about bookkeeping at the moment someone is trying to save their
   * work. A mark is identified by its POSITION; the name is for the human.
   */
  mark(name: string, author = ""): VersionMark {
    const m: VersionMark = {
      name,
      at: this.effective().length,
      time: Date.now(),
      author,
    };
    this.named.push(m);
    this.changed();
    return m;
  }

  /** Named points, oldest first. */
  marks(): readonly VersionMark[] {
    return this.effectiveMarks();
  }

  /**
   * Every branch's marks, each carrying the branch it was named on.
   *
   * ⚠ **`marks()` is the CURRENT branch's effective list** — the parent's prefix
   * up to the fork, then its own — which is the right answer for "what versions
   * can I restore to" and the wrong one for drawing the whole history: a mark
   * made on a branch this drawing is not standing on would simply not appear.
   *
   * ⚠ **Its own list, not `serialize()`'s.** That builds every delta as well,
   * and a panel that redraws on each change would rebuild the entire log to read
   * a dozen names.
   */
  allMarks(): (VersionMark & { branch: string })[] {
    const out: (VersionMark & { branch: string })[] = [];
    for (const [branch, list] of this.markLists) {
      for (const m of list) out.push({ ...m, branch });
    }
    return out;
  }

  /**
   * How deep each branch's chain runs, branch by branch.
   *
   * ⚠ **EFFECTIVE lengths**, in the same units as `VersionMark.at` and
   * `BranchRecord.forkAt` — a branch inherits its parent's prefix, so its length
   * counts that prefix too. A raw `chains.get(name).length` would report a
   * branch cut at step 40 as being one step long and draw it starting at the
   * root.
   */
  branchLengths(): Map<string, number> {
    const out = new Map<string, number>();
    for (const name of this.branchRecords.keys()) out.set(name, this.effective(name).length);
    return out;
  }

  /**
   * Record the drawing's whole state at the current position.
   *
   * ⚠ **The log cannot produce this itself** — it holds deltas and never touches a
   * `Drawing`, which is the property that lets the merge engine be a pure function.
   * So the state is handed IN, by the one caller that has a drawing in hand.
   *
   * ⚠ **One snapshot per position, last write winning.** Saving twice without
   * drawing anything must not grow the file, and two states at one position would
   * be two answers to the same question.
   */
  addSnapshot(snap: VersionSnapshot): void {
    this.addSnapshotTo(this.current, snap);
  }

  snapshots(): readonly VersionSnapshot[] {
    return this.snaps;
  }

  /** The newest snapshot at or before `at`, or null. */
  nearestSnapshot(at: number): VersionSnapshot | null {
    let best: VersionSnapshot | null = null;
    for (const s of this.snaps) {
      if (s.at <= at) best = s;
      else break;
    }
    return best;
  }

  /**
   * The drawing's whole state at a position — the question snapshots exist for.
   *
   * ⚠⚠ **Returns null when no snapshot covers it, rather than guessing.** The log
   * holds DIFFS: it knows what each step changed, not what the drawing contained
   * before the first recorded step. Folding from nothing would silently produce a
   * drawing consisting only of whatever happened to be touched — which looks like a
   * state and is not one. A caller that needs a state without a base has to say so.
   *
   * ⚠ Forward-only from the base: a delta's `after` replaces, and an id in `before`
   * and absent from `after` is a deletion — the same convention `netChange` reads.
   */
  stateAt(at: number): { entities: Entity[]; tables: TableRecord[] } | null {
    const base = this.nearestSnapshot(at);
    if (!base) return null;
    const entities = new Map(base.entities.map((e) => [e.id, e]));
    const tables = new Map(base.tables.map((r) => [tableKey(r), r]));

    const eff = this.effective();
    for (const d of eff.slice(base.at, Math.min(at, eff.length))) {
      const afterIds = new Set(d.after.map((e) => e.id));
      for (const b of d.before) if (!afterIds.has(b.id)) entities.delete(b.id);
      for (const a of d.after) entities.set(a.id, a);
      if (!d.tables) continue;
      const afterKeys = new Set(d.tables.after.map((r) => tableKey(r)));
      for (const b of d.tables.before)
        if (!afterKeys.has(tableKey(b))) tables.delete(tableKey(b));
      for (const a of d.tables.after) tables.set(tableKey(a), a);
    }
    return { entities: [...entities.values()], tables: [...tables.values()] };
  }

  /** Snapshots per branch — a state belongs to the chain it was captured on. */
  private readonly snapLists = new Map<string, VersionSnapshot[]>([
    [TRUNK, []],
  ]);

  /**
   * The current branch's readable snapshots: inherited up to the fork, then its own.
   *
   * ⚠ **Inherited like marks, and for the same reason.** A branch shares its
   * parent's history exactly up to `forkAt`, so a state captured at or before that
   * point describes this branch too. Without the inheritance a freshly cut branch
   * can answer `stateAt` for nothing at all until somebody saves — `VDIFF` against a
   * version older than the fork would report "no state here" on a drawing that
   * plainly has one.
   *
   * ⚠ **And strictly NOT past the fork**, which is the half that would be wrong
   * rather than merely unhelpful: a state captured on the trunk after the fork has
   * the other side's work folded into it, and rebuilding from it would silently
   * import work this branch never did.
   */
  private get snaps(): VersionSnapshot[] {
    return this.effectiveSnapshots();
  }

  private effectiveSnapshots(branch = this.current): VersionSnapshot[] {
    const rec = this.branchRecords.get(branch);
    const own = this.snapLists.get(branch) ?? [];
    if (!rec || rec.from === null) return own;
    return [
      ...this.effectiveSnapshots(rec.from).filter((s) => s.at <= rec.forkAt),
      ...own,
    ];
  }

  private addSnapshotTo(branch: string, snap: VersionSnapshot): void {
    this.ensureBranch(branch);
    const list = this.snapLists.get(branch)!;
    const i = list.findIndex((s) => s.at === snap.at);
    if (i >= 0) list[i] = snap;
    else list.push(snap);
    list.sort((a, b) => a.at - b.at);
  }

  /**
   * Compact redundant intermediate snapshots while preserving restore points:
   * - the latest `keepRecent` snapshots on each branch,
   * - the latest snapshot on a branch covering each named `VersionMark` on that branch,
   * - the latest snapshot on a parent branch covering each child branch's `forkAt`.
   */
  compactSnapshots(keepRecent = 2): { readonly snapshotsRemoved: number; readonly snapshotsKept: number } {
    const keepCount = Math.max(1, Math.floor(keepRecent));
    const latestAtOrBefore = (list: readonly VersionSnapshot[], targetAt: number): number | null => {
      let best: number | null = null;
      for (const s of list) {
        if (s.at <= targetAt) best = s.at;
        else break;
      }
      return best;
    };

    const protectedAts = new Map<string, Set<number>>();
    const protect = (branch: string, at: number | null): void => {
      if (at === null) return;
      let set = protectedAts.get(branch);
      if (!set) {
        set = new Set<number>();
        protectedAts.set(branch, set);
      }
      set.add(at);
    };

    for (const [branch, marks] of this.markLists) {
      const snaps = this.snapLists.get(branch) ?? [];
      for (const m of marks) {
        protect(branch, latestAtOrBefore(snaps, m.at));
      }
    }

    for (const rec of this.branchRecords.values()) {
      if (rec.from === null) continue;
      // Walk up parents in case a snapshot sits above an intermediate branch.
      let curParent: string | null = rec.from;
      let limitAt = rec.forkAt;
      while (curParent !== null) {
        const snaps = this.snapLists.get(curParent) ?? [];
        const hit = latestAtOrBefore(snaps, limitAt);
        if (hit !== null) {
          protect(curParent, hit);
          break;
        }
        const pRec = this.branchRecords.get(curParent);
        if (!pRec || pRec.from === null) break;
        limitAt = pRec.forkAt;
        curParent = pRec.from;
      }
    }

    let snapshotsRemoved = 0;
    let snapshotsKept = 0;
    for (const [branch, list] of this.snapLists) {
      const tailStart = Math.max(0, list.length - keepCount);
      for (let i = tailStart; i < list.length; i++) {
        protect(branch, list[i]!.at);
      }
      const keepSet = protectedAts.get(branch) ?? new Set<number>();
      const next = list.filter((s) => keepSet.has(s.at));
      snapshotsRemoved += list.length - next.length;
      snapshotsKept += next.length;
      if (next.length !== list.length) {
        this.snapLists.set(branch, next);
      }
    }

    if (snapshotsRemoved > 0) this.changed();
    return { snapshotsRemoved, snapshotsKept };
  }

  /** Return each branch's own chain length as a save watermark map. */
  persistedWatermarks(): Map<string, number> {
    const out = new Map<string, number>();
    for (const [branch, chain] of this.chains) {
      out.set(branch, chain.length);
    }
    return out;
  }

  /**
   * Like `serialize()`, but omits deltas whose 1-based `seq` is already <=
   * `persistedSeq.get(branch)` so repeated saves on large drawings avoid
   * re-serializing historical deltas.
   */
  serializeIncremental(
    persistedSeq: ReadonlyMap<string, number>,
  ): ReturnType<VersionLog["serialize"]> {
    const base = this.serialize();
    if (persistedSeq.size === 0) return base;
    return {
      ...base,
      deltas: base.deltas.filter((d) => d.seq > (persistedSeq.get(d.branch) ?? 0)),
    };
  }

  /**
   * The log as the `.amdr` stores it (`plan.md` 7.1b).
   *
   * ⚠ **`seq` is the POSITION, one-based**, and it is derived here rather than
   * carried on a `Delta`. A step's identity in this log IS where it sits — the same
   * thing `VersionMark.at` and `diff(from, to)` already mean — so storing a second
   * number beside it would be two answers to "which step is this" and one of them
   * would eventually be wrong.
   *
   * ⚠ The `data` half is exactly what the entity and table halves are, unflattened.
   * Neither store parses it.
   */
  serialize(): {
    deltas: {
      branch: string;
      seq: number;
      label: string;
      time: number;
      author: string;
      data: unknown;
    }[];
    marks: (VersionMark & { branch: string })[];
    snapshots: (VersionSnapshot & { branch: string })[];
    branches: BranchRecord[];
    current: string;
    /** §18.5's per-room high-water marks. Empty for a drawing nobody has shared. */
    shared: { room: string; branch: string; n: number }[];
  } {
    /**
     * ⚠⚠ **EVERY branch's OWN chain, and `seq` is per-branch.** Writing the current
     * branch's chain alone would silently drop the trunk's the moment anybody
     * forked; writing its EFFECTIVE chain would store the inherited prefix twice and
     * let the two copies drift. Per-branch own chains is the only shape that is
     * both complete and unduplicated — and it is the shape the server stores, so
     * the two ends of §18.5's transport agree about what a branch is.
     *
     * ⚠ `seq` is the position within that branch's own chain, so it is stable:
     * appending to one branch cannot renumber another's. A global ordinal would
     * shift every later row the moment an earlier branch grew, and the store's
     * "a step already written is never rewritten" guard would then preserve the
     * OLD content under a seq that now means a different step.
     */
    const deltas: ReturnType<VersionLog["serialize"]>["deltas"] = [];
    for (const [branch, chain] of this.chains) {
      chain.forEach((d, i) => {
        deltas.push({
          branch,
          seq: i + 1,
          label: d.label,
          time: d.time,
          author: d.author,
          data: {
            before: d.before,
            after: d.after,
            ...(d.tables ? { tables: d.tables } : {}),
          },
        });
      });
    }
    const marks: (VersionMark & { branch: string })[] = [];
    for (const [branch, list] of this.markLists) {
      for (const m of list) marks.push({ ...m, branch });
    }
    const snapshots: (VersionSnapshot & { branch: string })[] = [];
    for (const [branch, list] of this.snapLists) {
      for (const sn of list) snapshots.push({ ...sn, branch });
    }
    return {
      deltas,
      marks,
      snapshots,
      branches: this.branches(),
      current: this.current,
      shared: this.sharedMarks(),
    };
  }

  /**
   * Restore a log read back from a file.
   *
   * ⚠ **REPLACES rather than appends.** A drawing being opened brings its own
   * history; merging it into whatever the session happened to hold would splice two
   * drawings' records together, and the seams would be invisible.
   *
   * ⚠ **Sorted by `seq` on the way in.** A store returns rows in whatever order it
   * likes, and a version history read out of order is a drawing rebuilt wrong.
   */
  hydrate(payload: {
    deltas?: {
      branch?: string;
      seq: number;
      label: string;
      time: number;
      author: string;
      data: unknown;
    }[];
    marks?: (VersionMark & { branch?: string })[];
    snapshots?: (VersionSnapshot & { branch?: string })[];
    branches?: BranchRecord[];
    current?: string;
    shared?: { room: string; branch: string; n: number }[];
  }): void {
    this.chains.clear();
    this.markLists.clear();
    this.snapLists.clear();
    this.branchRecords.clear();
    this.branchRecords.set(TRUNK, {
      name: TRUNK,
      from: null,
      forkAt: 0,
      createdAt: 0,
      author: "",
    });
    for (const b of payload.branches ?? []) this.branchRecords.set(b.name, b);
    for (const name of this.branchRecords.keys()) this.ensureBranch(name);

    // ⚠ Grouped by branch and sorted WITHIN it. A store returns rows in whatever
    // order it likes, and a chain read out of order is a drawing rebuilt wrong.
    const byBranch = new Map<string, typeof payload.deltas>();
    for (const row of payload.deltas ?? []) {
      const b = row.branch ?? TRUNK;
      if (!byBranch.has(b)) byBranch.set(b, []);
      byBranch.get(b)!.push(row);
    }
    for (const [branch, rows] of byBranch) {
      this.ensureBranch(branch);
      const chain = this.chains.get(branch)!;
      for (const row of [...rows!].sort((a, b) => a.seq - b.seq)) {
        const data = (row.data ?? {}) as Partial<Delta>;
        chain.push({
          label: row.label,
          time: row.time,
          author: row.author,
          before: data.before ?? [],
          after: data.after ?? [],
          ...(data.tables ? { tables: data.tables } : {}),
        });
      }
    }
    for (const m of payload.marks ?? []) {
      this.ensureBranch(m.branch ?? TRUNK);
      this.markLists
        .get(m.branch ?? TRUNK)!
        .push({ name: m.name, at: m.at, time: m.time, author: m.author });
    }
    for (const sn of payload.snapshots ?? []) {
      this.ensureBranch(sn.branch ?? TRUNK);
      this.addSnapshotTo(sn.branch ?? TRUNK, sn);
    }
    // ⚠ A `current` naming a branch the payload did not carry falls back to the
    // trunk rather than leaving the log recording into a chain nothing describes.
    this.current =
      payload.current && this.branchRecords.has(payload.current)
        ? payload.current
        : TRUNK;

    /**
     * ⚠⚠ **Without this line a reopened drawing re-pushes its whole history.** The
     * marks are the drawing's memory of what it has already told each room; a
     * `hydrate` that dropped them would leave every delta looking unshared, and the
     * server — which cannot reject a push and never prunes — would append the lot a
     * second time.
     */
    this.sharedThrough.clear();
    for (const r of payload.shared ?? []) {
      this.sharedThrough.set(VersionLog.sharedKey(r.room, r.branch), r.n);
    }

    // ⚠ **Opening a drawing replaces the whole history**, which is the single
    // largest change a graph can be shown. Without this a panel left open across
    // an OPEN would still be drawing the previous drawing's branches.
    this.changed();
  }

  /** Make sure a branch has its three lists, whatever order things arrive in. */
  private ensureBranch(name: string): void {
    if (!this.chains.has(name)) this.chains.set(name, []);
    if (!this.markLists.has(name)) this.markLists.set(name, []);
    if (!this.snapLists.has(name)) this.snapLists.set(name, []);
    if (!this.branchRecords.has(name)) {
      this.branchRecords.set(name, {
        name,
        from: null,
        forkAt: 0,
        createdAt: 0,
        author: "",
      });
    }
  }

  /** The net change between two points, `to` defaulting to now. */
  diff(from: number, to: number = this.length): Diff {
    return netChange(this.range(from, to));
  }

  /** The same, for the named tables §18.3 merges by name. */
  tableDiff(from: number, to: number = this.length): TableDiff {
    return netTableChange(this.range(from, to));
  }

  private range(from: number, to: number): Delta[] {
    const eff = this.effective();
    const lo = Math.max(0, Math.min(from, eff.length));
    const hi = Math.max(lo, Math.min(to, eff.length));
    return eff.slice(lo, hi);
  }

  /**
   * The single step that puts the drawing back to `at` — §18.1's rule that
   * restoring APPENDS rather than rewinds.
   *
   * ⚠ **Returned as a before/after pair rather than applied**, so it goes through
   * the ordinary commit path: it lands as one undoable step, it is recorded in
   * this log like any other work, and the versions made after it still exist.
   * **Destroying history to undo something is the one thing a version system
   * must never do**, and returning a delta instead of mutating is what makes that
   * structural rather than a promise.
   *
   * `current` supplies the drawing's present state for the affected ids, because
   * the log knows what CHANGED and only the drawing knows what is there now —
   * work may have happened outside the range being reverted.
   */
  restoreTo(
    at: number,
    current: (id: EntityId) => Entity | undefined,
    /**
     * The drawing's present state for a named-table row, by kind and name.
     *
     * ⚠ **Optional, so every existing caller keeps working** — one that omits it
     * gets the entity half exactly as before and no table half at all. That is the
     * behaviour `VRESTORE` had before §18.3's tables were recorded, and it is worth
     * being able to still express: a caller that cannot APPLY a table change must
     * not be handed one.
     */
    currentTable?: (kind: TableKind, name: string) => TableRecord | undefined,
  ): {
    before: Entity[];
    after: Entity[];
    tables?: { before: TableRecord[]; after: TableRecord[] };
    /**
     * Which SPACE each restored entity belongs in — a layout id (§9).
     *
     * ⚠⚠ **Only ids that are NOT in model space appear here**, so a drawing that
     * never touched a sheet carries an empty map and every existing caller behaves
     * exactly as it did. A caller that ignores this puts sheet geometry into
     * whatever space is active, which is the defect it exists to close.
     */
    spaces: Map<EntityId, string>;
  } {
    const before: Entity[] = [];
    const after: Entity[] = [];
    const spaces = spacesIn(
      this.range(0, at === undefined ? this.length : Math.max(at, this.length)),
    );
    for (const change of this.diff(at).values()) {
      const now = current(change.id);
      switch (change.kind) {
        case "added":
          // Added since the version: it goes away. In `before` and not in
          // `after` is exactly how `ModifyEntitiesCommand` spells a deletion.
          if (now) before.push(now);
          break;
        case "removed":
          // Erased since: it comes back, as it was.
          after.push(change.before!);
          if (now) before.push(now);
          break;
        case "changed":
          if (now) before.push(now);
          after.push(change.before!);
          break;
      }
    }
    if (!currentTable) return { before, after, spaces };

    /**
     * The table half, by exactly the entity half's rules.
     *
     * ⚠ **This is what closes the defect `restoreNameTables.test.ts` pins**:
     * without it, restoring past a layer deletion puts the geometry back and leaves
     * the layer gone, so the entities come back naming a layer nothing defines.
     */
    const tBefore: TableRecord[] = [];
    const tAfter: TableRecord[] = [];
    for (const change of this.tableDiff(at).values()) {
      const now = currentTable(change.kind, change.name);
      switch (change.change) {
        case "added":
          // Added since the version: it goes away.
          if (now) tBefore.push(now);
          break;
        case "removed":
          // Deleted since: it comes back, as it was.
          tAfter.push(change.before!);
          if (now) tBefore.push(now);
          break;
        case "changed":
          if (now) tBefore.push(now);
          tAfter.push(change.before!);
          break;
      }
    }
    return {
      before,
      after,
      tables: { before: tBefore, after: tAfter },
      spaces,
    };
  }

  /**
   * The step that takes the drawing from the current branch's state to `name`'s
   * (§18.2) — what a CHECKOUT has to apply to be worth anything.
   *
   * ⚠⚠ **Without this a checkout moves the log and leaves the drawing alone**, so a
   * drafter working on two branches in one session sees the UNION of both and every
   * merge is a no-op against a drawing that already holds everything. That is not a
   * branch; it is a label on a chain. This is the piece that makes the local path
   * real, and `VMERGE`'s first honest test needed it before it could exist.
   *
   * ⚠ **Not a rewind of the LOG.** §18.1's rule is about history, and nothing here
   * touches a chain: the two branches keep every step they had, and this returns a
   * before/after pair the caller applies as an ordinary undoable step. What changes
   * is which state the drafter is looking at.
   *
   * ⚠ **The common ancestor is found by OBJECT IDENTITY, not by a fork walk.**
   * `effective` splices the parent's own `Delta` objects rather than copying them, so
   * the shared prefix of two branches is exactly the run of identical references —
   * which is correct for two SIBLINGS forked at different positions, a case
   * `chainsToMerge`'s parent-child check refuses because it cannot compute the fork
   * point. Here it falls out for free and needs no ancestry walk to get wrong.
   *
   * ⚠ **No snapshot is needed and that is the point.** `stateAt` answers only where a
   * snapshot covers the position, and snapshots are every two hundred steps — so a
   * checkout built on it would refuse on almost every drawing. Both divergent chains
   * are in hand, and reverting one and applying the other is exact.
   */
  switchDelta(
    name: string,
    current: (id: EntityId) => Entity | undefined,
    currentTable?: (kind: TableKind, name: string) => TableRecord | undefined,
  ): {
    before: Entity[];
    after: Entity[];
    tables?: { before: TableRecord[]; after: TableRecord[] };
    /**
     * Which SPACE each id a switch touches belongs in (§9).
     *
     * ⚠⚠ **Both divergent chains, and the LEAVING one is not redundant — I nearly
     * deleted it as unkillable and it took a fourth test to prove otherwise.** The
     * case is an entity the leaving branch ERASED: switching away brings it back, so
     * it is not in the drawing and `RestoreCommand`'s "leave it where it is" rule
     * cannot answer for it — and within that chain it appears only in a delta's
     * `before`, which is why `spacesIn` reads both halves. Every other shape is
     * covered by something else: an entity the leaving chain merely CHANGED is still
     * in the drawing, and one it ADDED is removed rather than placed.
     *
     * ⚠ Arriving is read second so it wins where both chains mention an id.
     */
    spaces: Map<EntityId, string>;
  } | null {
    if (!this.branchRecords.has(name) || name === this.current) return null;
    const here = this.effective();
    const there = this.effective(name);
    let i = 0;
    while (i < here.length && i < there.length && here[i] === there[i]) i++;
    const leaving = here.slice(i);
    const arriving = there.slice(i);

    // Where each touched id must END UP. The arriving chain decides for anything it
    // mentions; anything only the leaving chain touched goes back to its fork state,
    // which is `before` on that chain's net change — absent when it was ADDED since.
    const target = new Map<EntityId, Entity | undefined>();
    for (const c of netChange(leaving).values()) {
      target.set(c.id, c.kind === "added" ? undefined : c.before);
    }
    for (const c of netChange(arriving).values()) {
      target.set(c.id, c.kind === "removed" ? undefined : c.after);
    }

    const before: Entity[] = [];
    const after: Entity[] = [];
    for (const [id, want] of target) {
      const now = current(id);
      // ⚠ **An OPTIMISATION, and a test cannot make it fail** — said plainly because
      // the obvious reading is that it is protecting something. Writing an entity
      // back over an identical copy of itself produces the same drawing and the same
      // undo; all this saves is the size of the step, which matters because a
      // checkout between two branches that touched the same wall identically should
      // be no work at all rather than a step naming every id either chain mentioned.
      if (JSON.stringify(now) === JSON.stringify(want)) continue;
      if (now) before.push(now);
      if (want) after.push(want);
    }

    const spaces = new Map([...spacesIn(leaving), ...spacesIn(arriving)]);

    if (!currentTable) return { before, after, spaces };

    // ⚠ The identity is carried alongside rather than parsed back out of the key.
    // `tableKey` case-FOLDS, so splitting it would ask the drawing about `walls`
    // when the row is `WALLS` — which every case-insensitive lookup here would
    // still answer, right up until one of them did not.
    const tTarget = new Map<
      string,
      { kind: TableKind; name: string; want?: TableRecord }
    >();
    for (const c of netTableChange(leaving).values()) {
      tTarget.set(tableKey(c), {
        kind: c.kind,
        name: c.name,
        want: c.change === "added" ? undefined : c.before,
      });
    }
    for (const c of netTableChange(arriving).values()) {
      tTarget.set(tableKey(c), {
        kind: c.kind,
        name: c.name,
        want: c.change === "removed" ? undefined : c.after,
      });
    }
    const tBefore: TableRecord[] = [];
    const tAfter: TableRecord[] = [];
    for (const { kind, name: rowName, want } of tTarget.values()) {
      const now = currentTable(kind, rowName);
      if (JSON.stringify(now) === JSON.stringify(want)) continue;
      if (now) tBefore.push(now);
      if (want) tAfter.push(want);
    }
    return {
      before,
      after,
      tables: { before: tBefore, after: tAfter },
      spaces,
    };
  }
}
