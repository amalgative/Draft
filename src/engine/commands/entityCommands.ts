import type { Command } from "./history";
import type { Drawing } from "../scene/drawing";
import type { SpaceId } from "../scene/layout";
import type { Entity, EntityId } from "../scene/entity";
import type { Constraint2D } from "../constraints/types";
import { splitPrunedConstraints } from "../constraints/prune";

/**
 * Undoable mutations over a Drawing (plan.md §3.3 — tools and commands never
 * touch the store directly; everything reversible goes through here).
 *
 * Each holds the entity objects themselves rather than a snapshot of the whole
 * drawing, so undo depth costs memory proportional to what changed.
 */

export class AddEntitiesCommand implements Command {
  readonly label: string;
  readonly detail?: string;

  constructor(
    private readonly drawing: Drawing,
    private readonly entities: readonly Entity[],
    label?: string,
    /**
     * Which space these belong in (spec.md §9). Absent means the ACTIVE one,
     * which is what every existing caller wants — a drafter's own draw command
     * puts geometry where they are looking.
     *
     * ⚠⚠ **A DXF import needs to say.** `addMany` writes to whatever space is on
     * screen, so a sheet's border and title block imported while the model was
     * current landed in the middle of the building at 1:1 — the same defect
     * `addManyTo`'s own comment records for the version restore, which is the
     * only other caller that knows where its entities came from.
     */
    private readonly spaceId?: SpaceId,
  ) {
    this.label = label ?? (entities.length > 1 ? `Add ${entities.length} objects` : "Add object");
    this.detail = entities[0]?.type;
  }

  do(): void {
    if (this.spaceId === undefined) this.drawing.addMany(this.entities);
    else this.drawing.addManyTo(this.spaceId, this.entities);
  }

  undo(): void {
    this.drawing.remove(this.entities.map((e) => e.id));
  }
}

export class DeleteEntitiesCommand implements Command {
  readonly label: string;
  readonly detail?: string;
  /** Captured at construction so undo can resurrect the exact objects. */
  private readonly removed: Entity[];
  /**
   * §4.5's `OOPS` reads this. It is the SAME array `undo` uses, deliberately —
   * two copies of "what this step erased" is two things to keep in step, and the
   * one OOPS read would be the one nobody noticed was stale.
   */
  readonly erased: readonly Entity[];
  /** Any 2D constraints referencing the erased entities, captured for undo. */
  readonly prunedConstraints: readonly Constraint2D[];
  private readonly beforeConstraints: readonly Constraint2D[];
  private readonly afterConstraints: readonly Constraint2D[];

  constructor(
    private readonly drawing: Drawing,
    ids: readonly EntityId[],
  ) {
    this.removed = ids
      .map((id) => drawing.get(id))
      .filter((e): e is Entity => e !== undefined);
    this.label = this.removed.length > 1 ? `Erase ${this.removed.length} objects` : "Erase";
    this.detail = this.removed[0]?.type;
    this.erased = this.removed;
    this.beforeConstraints = drawing.constraints();
    const { kept, pruned } = splitPrunedConstraints(
      this.beforeConstraints,
      new Set(this.removed.map((e) => e.id)),
    );
    this.prunedConstraints = pruned;
    this.afterConstraints = kept;
  }

  do(): void {
    this.drawing.remove(this.removed.map((e) => e.id));
    if (this.prunedConstraints.length > 0) {
      this.drawing.setConstraints(this.afterConstraints);
    }
  }

  undo(): void {
    this.drawing.addMany(this.removed);
    if (this.prunedConstraints.length > 0) {
      this.drawing.setConstraints(this.beforeConstraints);
    }
  }
}

/**
 * Replace one SET of entities with another as a single undoable step — the shape
 * every modify command (MOVE, ROTATE, STRETCH, grip edit, TRIM) commits through.
 *
 * The id sets do NOT have to match. Ids present only in `before` are deleted,
 * ids only in `after` are created, and shared ids are replaced. That generality
 * is what makes a TRIM that SPLITS one entity into two a single step: previously
 * it took a modify plus an add, and a single undo left the drawing holding half a
 * trim — a state no user action ever produced.
 */
export class ModifyEntitiesCommand implements Command {
  readonly label: string;
  readonly detail?: string;
  private readonly beforeConstraints: readonly Constraint2D[] | null;
  private readonly afterConstraints: readonly Constraint2D[] | null;

  constructor(
    private readonly drawing: Drawing,
    private readonly before: readonly Entity[],
    private readonly after: readonly Entity[],
    label = "Modify",
  ) {
    this.label = label;
    this.detail = after[0]?.type ?? before[0]?.type;
    const afterIds = new Set(after.map((e) => e.id));
    const dropped = before.filter((e) => !afterIds.has(e.id)).map((e) => e.id);
    if (dropped.length > 0 && drawing.constraints().length > 0) {
      const prev = drawing.constraints();
      const { kept, pruned } = splitPrunedConstraints(prev, new Set(dropped));
      this.beforeConstraints = pruned.length > 0 ? prev : null;
      this.afterConstraints = pruned.length > 0 ? kept : null;
    } else {
      this.beforeConstraints = null;
      this.afterConstraints = null;
    }
  }

  /** Apply `to`, removing anything in `from` that `to` does not mention. */
  private swap(from: readonly Entity[], to: readonly Entity[]): void {
    const keep = new Set(to.map((e) => e.id));
    const drop = from.filter((e) => !keep.has(e.id)).map((e) => e.id);
    if (drop.length) this.drawing.remove(drop);
    // §3.4's Last, decided HERE because only this level can see the batch: the
    // loop below adds one at a time, and a drafter who types `L` after EXTRUDE
    // over six profiles means the six solids, not the last of them.
    const toReplace: Entity[] = [];
    const toAdd: Entity[] = [];
    for (const e of to) {
      if (this.drawing.get(e.id)) toReplace.push(e);
      else toAdd.push(e);
    }
    this.drawing.markCreated(toAdd.map((e) => e.id));
    if (toReplace.length) this.drawing.replaceMany(toReplace);
    if (toAdd.length) this.drawing.addMany(toAdd);
  }

  do(): void {
    this.swap(this.before, this.after);
    if (this.afterConstraints) this.drawing.setConstraints(this.afterConstraints);
  }

  undo(): void {
    this.swap(this.after, this.before);
    if (this.beforeConstraints) this.drawing.setConstraints(this.beforeConstraints);
  }
}
