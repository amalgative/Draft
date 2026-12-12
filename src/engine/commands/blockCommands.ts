import type { Command, CommandDelta } from "./history";
import { tableRowOf } from "../version/versionLog";
import type { Drawing } from "../scene/drawing";
import { definitionDependencies, type BlockDefinition, type BlockDefinitionId } from "../scene/block";
import type { Entity } from "../scene/entity";
import type { Layer } from "../scene/layer";
import type { SpaceId } from "../scene/layout";

/**
 * Purging a block definition, as an UNDOABLE step — `spec.md` §7.4.
 *
 * ⚠⚠ **PURGE used to delete outside the undo stack entirely, and that opened a
 * path to the one thing `deleteBlock`'s own comment says must never happen.**
 * Its guard — *"an orphaned reference would draw nothing with no way to say
 * why"* — asks whether anything references the definition NOW. Erase the last
 * insertion, purge, then press Ctrl+Z: the erase undoes, the reference comes
 * back, and the definition it names is gone for good. The guard did not fail;
 * it was asked at a moment when the answer was true and then went stale.
 *
 * ⚠ Deleting a LAYER has always gone through `DeleteLayerCommand`, so this is
 * the convention rather than a new idea — block definitions were the outlier.
 *
 * ⚠ The whole definition is captured, not its id: geometry, base point,
 * attribute definitions and any nested references. §7.4 stores the base point
 * rather than normalising it away, so restoring anything less would move every
 * reference the drafter later makes.
 */
export class PurgeBlockCommand implements Command {
  readonly label = "Purge block";
  readonly detail?: string;
  private readonly removed: BlockDefinition | undefined;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: BlockDefinitionId,
  ) {
    this.removed = drawing.block(id);
    this.detail = this.removed?.name;
  }

  do(): void {
    this.drawing.deleteBlock(this.id);
  }

  undo(): void {
    // ⚠ `setBlock` and not a table poke, so the dependency graph is rebuilt and
    // every reference that came back with an earlier undo redraws.
    if (this.removed) this.drawing.setBlock(this.removed);
  }

  /**
   * ⚠⚠ **A PURGE WAS INVISIBLE TO §18.** Measured: zero deltas, against one for
   * `RenameLayerCommand` through the identical door. **§18.3 merges name tables
   * BY NAME**, and a removal the log never saw is a removal a merge undoes —
   * the definition comes back from the other branch, and PURGE is precisely the
   * operation a drafter runs to be rid of it.
   *
   * ⚠ A removal is `before` with no `after`, which is what `tableRowOf`'s
   * consumers already expect from `DeletePageSetupCommand`.
   */
  versionDelta(): CommandDelta | null {
    if (!this.removed) return null;
    return {
      before: [],
      after: [],
      tables: { before: [tableRowOf("block", { ...this.removed })], after: [] },
    };
  }
}

/**
 * Writing a block edit back to its host — `spec.md` §7.4a — as ONE undoable step.
 *
 * ⚠⚠ **`BCLOSE` used to change the host outside the undo stack entirely**, and
 * the cost was not merely "you cannot undo it": pressing Ctrl+Z afterwards
 * SILENTLY UNDID THE PREVIOUS DRAWING OPERATION while the redefinition stayed.
 * A redefinition reaches every reference in the drawing, so the one gesture a
 * drafter reaches for after a change they regret took back something else and
 * said nothing.
 *
 * ⚠ **All three parts or none.** The definition alone is not enough: a layer
 * created inside the edit MERGES into the host (by ruling) and a sub-block
 * built there comes with it, so an undo restoring only the definition would
 * leave the host carrying both — and a redo would then double them.
 *
 * ⚠ **Undo order is the reverse of do, and it matters.** The outer definition
 * goes back FIRST so it stops referencing the sub-blocks; only then can they be
 * deleted, because `deleteBlock` refuses one still in use.
 *
 * ⚠⚠ **A fourth part for a component: placed instances that held a value for a
 * parameter the edit removed** — in the drawing, and inside other definitions
 * that place it. Their values go in THIS step (see `withoutRemovedOverrides`),
 * so Ctrl+Z after `BCLOSE` brings back the parameter and every value for it
 * together; a separate step would let an undo restore one without the other.
 */
export class BlockEditWriteBackCommand implements Command {
  readonly label = "Edit block";
  readonly detail?: string;

  constructor(
    private readonly host: Drawing,
    private readonly before: BlockDefinition,
    private readonly after: BlockDefinition,
    private readonly newLayers: readonly Layer[],
    private readonly newBlocks: readonly BlockDefinition[],
    private readonly refs: { readonly before: readonly Entity[]; readonly after: readonly Entity[] } = {
      before: [],
      after: [],
    },
    private readonly holders: {
      readonly before: readonly BlockDefinition[];
      readonly after: readonly BlockDefinition[];
    } = { before: [], after: [] },
  ) {
    this.detail = after.name;
  }

  do(): void {
    // ⚠ LAYERS FIRST, and the write-back has always done this: geometry landing
    // before its layer exists resolves against nothing and draws with default
    // appearance on every reference at once.
    for (const l of this.newLayers) this.host.addLayer(l);
    // ⚠ Then the sub-blocks, before the definition that references them.
    for (const b of this.newBlocks) this.host.setBlock(b);
    this.host.setBlock(this.after);
    // ⚠ The instances AFTER their definition, so none is ever drawn holding a
    // value the definition in force does not declare — or lacking one it does.
    for (const b of this.holders.after) this.host.setBlock(b);
    for (const e of this.refs.after) this.host.replace(e);
  }

  undo(): void {
    for (const e of this.refs.before) this.host.replace(e);
    for (const b of this.holders.before) this.host.setBlock(b);
    this.host.setBlock(this.before);
    /**
     * ⚠ `deleteBlock` and `deleteLayer` both REFUSE under conditions that are
     * still right here — a sub-block the drafter has since inserted elsewhere,
     * a merged layer they have since drawn on. A refusal is left standing
     * rather than forced: undoing the redefinition must not take geometry that
     * was made after it.
     */
    for (const b of [...this.newBlocks].reverse()) this.host.deleteBlock(b.id);
    for (const l of [...this.newLayers].reverse()) this.host.deleteLayer(l.id);
  }

  /**
   * ⚠⚠ **`BCLOSE` WAS INVISIBLE TO §18.** Measured: a width edited from 36 to 50
   * in the block editor and written back — the definition changed, every placed
   * door redrew — and the version log gained ZERO deltas. It goes straight to
   * `history.execute`, like `PURGE` and `XREF Detach` before their fixes, so it
   * recorded through neither `CommandSession`'s entity paths nor a delta.
   * **§18.3 merges block definitions BY NAME**, so against another branch the
   * edit did not happen: the merge kept the old definition, and `VDIFF` could
   * not see the one change that reaches every insertion of the block.
   *
   * ⚠ Every part the step wrote, because it is one step: the definition (a
   * change of the same row, so `before` and `after` both name it), the
   * sub-blocks and layers the edit brought with it (additions), the definitions
   * that place a component and lost a removed parameter's value, and the placed
   * instances that lost one (the entity half).
   */
  versionDelta(): CommandDelta | null {
    return {
      before: this.refs.before.map((e) => ({ ...e })),
      after: this.refs.after.map((e) => ({ ...e })),
      tables: {
        before: [
          tableRowOf("block", { ...this.before }),
          ...this.holders.before.map((b) => tableRowOf("block", { ...b })),
        ],
        after: [
          ...this.newLayers.map((l) => tableRowOf("layer", { ...l })),
          ...this.newBlocks.map((b) => tableRowOf("block", { ...b })),
          tableRowOf("block", { ...this.after }),
          ...this.holders.after.map((b) => tableRowOf("block", { ...b })),
        ],
      },
    };
  }
}

/**
 * Detaching an external reference — the "delete" §7.5 never had (spec.md §7.5).
 *
 * ⚠⚠ **XREF's keywords are Attach, Overlay, Reload and List.** There was no way
 * to take one back out: the Xrefs panel could reload and clip, and PURGE could
 * not touch a definition while any reference to it stood. So a drafter who
 * attached the wrong drawing had to erase the references by hand and then find
 * PURGE — which is the shape of a capability that is *unbuilt rather than
 * refused*, and reads as finished because nothing says no.
 *
 * ⚠ **References first, then the definition**, for the reason `deleteBlock`
 * states: it refuses one still in use, so the order is not a preference.
 *
 * ⚠⚠ **NESTED references go with it, and that is not tidiness.** §7.5's `via`
 * chain records which host brought a reference in; one that arrived through this
 * file has no other reason to be in the drawing, and leaving it would leave a
 * row in the Xrefs panel whose parent is gone — reloadable, pointing at geometry
 * the host no longer references.
 *
 * ⚠ **The LAYERS stay**, deliberately, and the caller says so. A load merges the
 * file's layers into the host's table, honouring VISRETAIN; removing them again
 * is not the inverse of that merge, because the host may since have drawn on one
 * or overridden it, and deleting a layer takes its entities. Leaving them is
 * recoverable and quiet; taking them is neither. PURGE removes the empty ones.
 */
export class DetachXrefCommand implements Command {
  readonly label = "Detach xref";
  readonly detail?: string;

  private readonly definitions: BlockDefinition[];
  private readonly references: Entity[];
  /** Which space each reference was taken from, so undo puts it back THERE. */
  private readonly bySpace: { space: SpaceId; entities: Entity[] }[];

  constructor(
    private readonly drawing: Drawing,
    id: BlockDefinitionId,
  ) {
    const def = drawing.block(id);
    this.detail = def?.name;
    const path = def?.source?.path;
    /**
     * This definition, plus everything that came in THROUGH it.
     *
     * ⚠ Matched on the `via` chain rather than on nesting depth: a reference can
     * legitimately be attached directly AND appear inside another file, and only
     * the chain distinguishes the two.
     */
    this.definitions = def
      ? [
          def,
          ...drawing
            .blocks()
            .filter((b) => b.id !== id && path !== undefined && b.source?.via.includes(path)),
        ].map((b) => ({ ...b, entities: b.entities.map((e) => ({ ...e })) }))
      : [];
    const ids = new Set(this.definitions.map((b) => b.id));
    /**
     * ⚠⚠ **EVERY space, not `all()` — `all()` half-detached.** `all()` is the
     * ACTIVE space. Measured with one reference in the model and one on a sheet,
     * detaching from either: that space's reference went and the other stayed,
     * so `deleteBlock` — which refuses a definition still in use — kept the
     * definition too, and XREF said it had detached it. §18's log recorded the
     * definition as removed while it was still there.
     */
    this.bySpace = drawing
      .entitiesBySpace()
      .map(({ space, entities }) => ({
        space,
        entities: entities
          .filter((e) => e.type === "blockref" && ids.has(e.definitionId))
          .map((e) => ({ ...e })),
      }))
      .filter((s) => s.entities.length);
    this.references = this.bySpace.flatMap((s) => s.entities);
    this.heldBy = drawing
      .blocks()
      .filter((b) => !ids.has(b.id) && definitionDependencies(b).some((dep) => ids.has(dep)));
  }

  /**
   * Block definitions OUTSIDE this detach that still place one of its
   * definitions.
   *
   * ⚠⚠ **The caller REFUSES while this is not empty — decided
   * 2026-09-23: refuse, and name the block.** `deleteBlock` refuses a
   * definition still in use, and a placement inside another block is a use —
   * so detaching went ahead with every reference in the spaces, then kept the
   * definition, and said it had detached it. Asked before anything is
   * written, so nothing can half-happen.
   */
  readonly heldBy: BlockDefinition[];

  /** Nothing to detach — the row has gone, or it was never a reference. */
  get empty(): boolean {
    return this.definitions.length === 0;
  }

  do(): void {
    // ⚠ `removeAnywhere`: `remove` reaches only the active space and the model,
    // so a reference on a sheet nobody is looking at would stay behind.
    this.drawing.removeAnywhere(this.references.map((e) => e.id));
    for (const b of this.definitions) this.drawing.deleteBlock(b.id);
  }

  undo(): void {
    // ⚠ Definitions BEFORE references, the mirror of `do`'s order: a reference
    // restored first would spend an instant naming a definition that is not
    // there, and the repaint between the two would draw nothing for it.
    for (const b of this.definitions) this.drawing.setBlock(b);
    // ⚠ Each into the space it came from: `addMany` writes to whatever is on
    // screen, which would put a sheet's reference in the middle of the model.
    for (const { space, entities } of this.bySpace) this.drawing.addManyTo(space, entities);
  }

  /**
   * ⚠⚠ **DETACHING AN XREF WAS INVISIBLE TO §18, and it loses MORE than the
   * other four did.** Measured through the identical door: zero deltas while
   * removing one block definition and two references. The four name-table
   * commands fixed alongside this each lost a table row; this loses **the table
   * rows AND the entities**, because it goes straight to `history.execute` and
   * so records through neither `CommandSession`'s entity paths nor a delta.
   *
   * ⚠ §18.3 merges name tables BY NAME, so against a branch that still has the
   * xref attached the detach did not happen — **and the references come back
   * pointing at a definition this branch deliberately removed.**
   *
   * ⚠ A detach is a removal, so `after` is empty on both halves. It is not a
   * rename: nothing takes the old row's place.
   */
  versionDelta(): CommandDelta | null {
    /**
     * ⚠⚠ **NO `if (this.empty) return null` HERE, and its absence is the point.**
     * One was written and then removed: a mutant that deleted it killed NOTHING,
     * because `VersionLog.append` already discards a delta with no entities and
     * no table rows — *"a step that changed nothing is not history"* — and the
     * only subscriber to `onExecuted` goes straight there. An empty detach
     * produces empty arrays and the log drops them.
     *
     * ⚠ **A line that cannot change an outcome is not a safety net; it is a
     * claim that there is a hazard here, and there is not.**
     * `blockRenameRefusal` records the identical decision, for the identical
     * reason, twelve files away.
     */
    return {
      // The references this detach removed. `after` is empty: they are gone.
      before: this.references.map((e) => ({ ...e })),
      after: [],
      tables: {
        // ⚠ Every definition it took, not just the one named — a nested xref
        // arrives through the `via` chain and leaves with its host.
        before: this.definitions.map((b) => tableRowOf("block", { ...b })),
        after: [],
      },
    };
  }
}
