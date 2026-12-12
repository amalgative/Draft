import type { Drawing } from "../engine/scene/drawing";
import type { History } from "../engine/commands/history";
import type { VersionLog, Delta, TableRecord } from "../engine/version/versionLog";
/**
 * ⚠ **The shared rule, not a fourth copy of it.** Nothing passed a spaces map here
 * at all and every peer received a drafter's SHEET geometry into their MODEL —
 * `Delta.space` had a writer, a wire, a store and a reader on the restore path, and
 * none on the path a second person's drawing travels. `spacesIn` is the one place
 * that reads it; `versionLog.ts` says why it is one place.
 */
import { spacesIn, tableKey } from "../engine/version/versionLog";
import { mergeDelta } from "../engine/version/merge";
import {
  RestoreCommand,
  currentTableRow,
} from "../engine/commands/restoreCommand";
import type { Incoming } from "./draftTransport";

/**
 * A peer's work, put into the drawing (§18.5).
 *
 * ⚠⚠ **This is the piece that makes the transport a feature rather than a
 * mechanism.** `DraftTransport` hands out a `Merge`; until something applied one, a
 * peer's line could not reach a drawing at all — which is the same "no route into it"
 * shape that, when `VMERGE` became the merge engine's first caller, turned up two
 * real defects within the hour.
 *
 * ⚠ **The SAME `RestoreCommand` that `VRESTORE`, `VMERGE`, `VCHECKOUT`, `BLOCK` and
 * `VOPEN` use**, one class, because they do the identical thing: write these
 * entities and these table rows as ONE undoable step. A near-copy here would drift the
 * moment any of them learned about a fifth named table. **Count them rather than
 * trusting this list: `grep -rn "new RestoreCommand(" src`.**
 *
 * ⚠⚠ **THIS PARAGRAPH HAS NOW ROTTED TWICE, AND THE SECOND TIME IT WAS ALREADY
 * WARNING ABOUT THE FIRST.** It said THREE callers, and named `VMERGE` as one that
 * already passed the `spaces` map; both were wrong, and the second was believed for a
 * whole commit because it was inferred from a comment instead of checked. Corrected to
 * FIVE — and by 2026-08-14 there were SIX, `openVersionCommand.ts` having joined
 * without the list being told. **An enumeration is a sole-authority claim wearing a
 * list's clothing: it rots on the next caller, silently, and nothing fails.** So the
 * grep is above the list now, which is the only half that cannot go stale.
 * ⚠ Of the callers, only `VRESTORE` ever passed the `spaces` map; `VCHECKOUT` and
 * `VMERGE` wrote sheet geometry into the model exactly as this path did. A sweep is
 * the cheapest way to find out whether something is one defect or a family, and that
 * one was a family of three.
 *
 * ⚠ **Recorded with `appendShared`, never `append`.** A peer's delta is part of this
 * drawing's history — `VDIFF` must see it and `VRESTORE` must be able to go back past
 * it — but it must not be pushed back out. `append` notifies the transport, which
 * flushes, which would echo the peer's own line back at them.
 */

export interface ApplyResult {
  /** False when §18.4 says this must not be committed. Nothing was changed. */
  readonly applied: boolean;
  /** Unresolved conflicts, for the caller to word. */
  readonly conflicts: number;
  /** How many entity ids the step wrote. */
  readonly written: number;
}

export function applyIncoming(
  drawing: Drawing,
  history: History,
  versions: VersionLog,
  incoming: Incoming,
): ApplyResult {
  const { branch, room, theirs, merge } = incoming;

  /**
   * ⚠⚠ **A conflicted merge changes NOTHING** (§18.4), and returns `false` so the
   * transport leaves its `head` where it was — the same deltas arrive again on the
   * next pull, and the drafter's eventual resolution is merged against the same two
   * sides. Half-applying would leave the drawing in a state no command produced and
   * no undo describes.
   */
  if (
    merge &&
    (merge.entities.conflicts.length || merge.tables.conflicts.length)
  ) {
    return {
      applied: false,
      conflicts:
        merge.entities.conflicts.length + merge.tables.conflicts.length,
      written: 0,
    };
  }

  const step = merge
    ? mergeDelta(merge.entities, (id) => drawing.get(id))
    : /**
       * ⚠ **No divergence, so their deltas apply as themselves.** A drafter who had
       * shared everything has two states, not three; running a merge here would
       * compute a three-way answer to a question with two sides. `netOf` folds the
       * run so that an entity created and then moved lands once, in its final state,
       * rather than as two writes the drawing has to absorb in order.
       */
      netOf(theirs, (id) => drawing.get(id));

  const spaces = spacesIn(theirs);
  // ⚠ Rows the drawing already holds identically are dropped, for `netOf`'s reason:
  // rewriting one gives the same table and an undo entry claiming a change nobody
  // made. Compared on `value`, because `name` IS the key (§18.3) and a row that
  // differs only in capitalisation is the same row.
  const net = merge ? null : netTablesOf(theirs);
  const tableAfter = (
    merge ? [...merge.tables.merged] : net!.after
  ).filter((r) => {
    /**
     * ⚠⚠ **A layout row this step's geometry POINTS AT is never dropped, even when
     * its value is identical.** `ref` is how a peer's `layout:9` becomes this
     * drawing's sheet of the same name, and the row carrying it is the only bridge.
     * Dropping it because the paper size matches throws the bridge away and the
     * geometry falls through to the model — measured: two drafters who both have a
     * sheet called "Plan" is exactly when the values ARE identical, so this is the
     * common case rather than the corner one.
     *
     * ⚠ `value` is still the right comparison for "did anything change". A row is not
     * identical in the respect that matters when it is also an identity bridge.
     */
    if (
      r.kind === "layout" &&
      r.ref !== undefined &&
      [...spaces.values()].includes(r.ref)
    ) {
      return true;
    }
    const now = currentTableRow(drawing, r.kind, r.name);
    return JSON.stringify(now?.value) !== JSON.stringify(r.value);
  });
  const tableBefore = tableAfter
    .map((r) => currentTableRow(drawing, r.kind, r.name))
    .filter((r): r is NonNullable<typeof r> => r !== undefined);
  // A row deleted on the other side: its CURRENT state here goes in `before` and
  // nothing in `after`, which is the shape `applyKind` reads as "remove this".
  for (const r of merge ? merge.tables.removed : net!.removed) {
    const now = currentTableRow(drawing, r.kind, r.name);
    if (now) tableBefore.push(now);
  }

  if (
    !step.before.length &&
    !step.after.length &&
    !tableBefore.length &&
    !tableAfter.length
  ) {
    // Nothing this drawing does not already have. Still counts as applied — the work
    // is accounted for, and refusing would make the transport ask for it forever.
    recordShared(versions, theirs, branch, room);
    return { applied: true, conflicts: 0, written: 0 };
  }

  /**
   * ⚠⚠ **A step that merely ABSORBED peers' work is not new work; one that DECIDED
   * something is.** Both arrive here, and telling them apart is the difference between
   * a room that settles and one that never stops talking.
   *
   * This step is appended through the session's `onExecuted` seam as an ordinary
   * `append`, which notifies the transport, which flushes — so **every client
   * republished whatever it received.** `recordShared` below states that rule for the
   * peers' own deltas and cannot reach this one. Measured: a resolved conflict where
   * the two sides alternated between values never settled, because no application was
   * ever a no-op — **593 room entries for two real edits**, converging on the version
   * the drafter had REJECTED.
   *
   * ⚠⚠ **`merge === null` is exactly "no decision was made".** It means this client
   * had nothing unshared, so the peers' deltas apply as themselves and every other
   * client can compute the same thing from the same deltas — there is nothing here to
   * tell anyone. A non-null merge is the opposite: this client reconciled two sides,
   * and **when a drafter resolved a conflict, that choice exists nowhere else.**
   * Suppressing it too was measured, and it stopped the storm by losing the answer:
   * room head 3 instead of 593, and the peer left on the version the drafter rejected.
   *
   * ⚠ Either way it stays in the log, where undo and `VDIFF` need it.
   */
  const absorbedOnly = merge === null;
  const record = () =>
    history.execute(
      new RestoreCommand(
        drawing,
        { before: step.before, after: step.after },
        { before: tableBefore, after: tableAfter },
        theirs.length === 1
          ? theirs[0].label
          : `${theirs.length} edits from another drafter`,
        spaces,
      ),
    );
  if (absorbedOnly) versions.asReconciliation(room, record);
  else record();
  recordShared(versions, theirs, branch, room);
  return { applied: true, conflicts: 0, written: step.after.length };
}

/**
 * Put the peers' deltas into this drawing's history.
 *
 * ⚠ **Their deltas, not the merged step.** The merged step is this client's local
 * reconciliation; what actually HAPPENED is what each drafter did, and that is what a
 * history has to hold — otherwise `VDIFF` would describe a reconciliation nobody
 * performed and `VRESTORE` could not go back to a point either drafter recognises.
 *
 * ⚠ The `RestoreCommand` above ALSO records itself through `history.execute`'s
 * version seam, which is correct: applying a merge is local work and is undoable.
 * That step and these are different facts and the log carries both.
 */
function recordShared(
  versions: VersionLog,
  theirs: readonly Delta[],
  branch: string,
  room: string,
): void {
  for (const d of theirs) versions.appendShared(d, branch, room);
}

/** The net entity change of a run of deltas, as a before/after pair for the drawing. */
function netOf(
  deltas: readonly Delta[],
  current: (id: string) => ReturnType<Drawing["get"]>,
): {
  before: NonNullable<ReturnType<Drawing["get"]>>[];
  after: NonNullable<ReturnType<Drawing["get"]>>[];
} {
  const end = new Map<string, NonNullable<ReturnType<Drawing["get"]>> | null>();
  for (const d of deltas) {
    const afterIds = new Set(d.after.map((e) => e.id));
    for (const b of d.before) if (!afterIds.has(b.id)) end.set(b.id, null);
    for (const a of d.after) end.set(a.id, a as never);
  }
  const before: NonNullable<ReturnType<Drawing["get"]>>[] = [];
  const after: NonNullable<ReturnType<Drawing["get"]>>[] = [];
  for (const [id, want] of end) {
    const now = current(id);
    // ⚠ An entity the drawing already holds identically is skipped. Writing it back
    // over itself gives the same drawing and an UNDO ENTRY claiming a change nobody
    // made — and a live session fans out plenty of these, because two drafters
    // converging on the same state is the normal end of a merge, not an oddity.
    if (JSON.stringify(now) === JSON.stringify(want)) continue;
    if (now) before.push(now);
    if (want) after.push(want);
  }
  return { before, after };
}

/**
 * The same, for §18.3's name tables — the rows that END present, and the rows
 * that end DELETED.
 *
 * ⚠⚠ **`tableKey`, not a key spelled here.** This had its own
 * `${kind} ${name.toLowerCase()}`, a second copy of the identity rule, and the
 * copy is exactly what a new kind with a different rule walks past: a material
 * is keyed by its id, exactly (`ID_KEYED`).
 *
 * ⚠⚠ **The deletions are returned, and they were thrown away.** The fold set a
 * deleted row's key to `undefined` and then filtered it out, so with no
 * divergence a peer's DELETED layer, style or sheet never left this drawing —
 * the merge path carried `removed` and this one had nowhere to put it. Found
 * when a peer's material delete did not arrive.
 */
function netTablesOf(deltas: readonly Delta[]): {
  after: TableRecord[];
  removed: TableRecord[];
} {
  const end = new Map<string, { row: TableRecord; gone: boolean }>();
  for (const d of deltas) {
    if (!d.tables) continue;
    const afterKeys = new Set(d.tables.after.map(tableKey));
    for (const b of d.tables.before) {
      const k = tableKey(b);
      if (!afterKeys.has(k)) end.set(k, { row: b, gone: true });
    }
    for (const a of d.tables.after) end.set(tableKey(a), { row: a, gone: false });
  }
  const ends = [...end.values()];
  return {
    after: ends.filter((e) => !e.gone).map((e) => e.row),
    removed: ends.filter((e) => e.gone).map((e) => e.row),
  };
}
