import type { Command, CommandDelta } from "./history";
import type { Drawing } from "../scene/drawing";
import type { Layer, LayerId } from "../scene/layer";
import { tableRowOf, type TableRecord } from "../version/versionLog";

/**
 * A layer as §18.3's log records it. The identity rule lives in `tableRowOf`.
 *
 * ⚠ A key holding `undefined` is dropped: `UpdateLayerCommand` rebuilds its
 * BEFORE row as the patched keys over the current layer, so clearing an
 * optional field (a layer's `material`) would otherwise record a before row
 * whose `material: undefined` a restore puts back as a key — a layer that is
 * not the one that never had the field (`Drawing.updateLayer`'s rule).
 */
const layerRow = (l: Layer): TableRecord =>
  tableRowOf("layer", {
    ...(Object.fromEntries(Object.entries(l).filter(([, v]) => v !== undefined)) as Record<string, unknown>),
    name: l.name,
  });

/** The version-log contribution of a step that only touched the layer table. */
const tablesOnly = (before: TableRecord[], after: TableRecord[]): CommandDelta => ({
  before: [],
  after: [],
  tables: { before, after },
});

/**
 * Undoable layer-table mutations (spec.md §7.1).
 *
 * Layer changes go through history like geometry changes, because they are just as
 * destructive: freezing the wrong layer or recolouring one makes large parts of a
 * drawing appear to vanish or change, and the user needs Ctrl+Z to mean the same
 * thing there as everywhere else.
 */

export class AddLayerCommand implements Command {
  readonly label = "New layer";
  readonly detail?: string;

  constructor(
    private readonly drawing: Drawing,
    private readonly layer: Layer,
  ) {
    this.detail = layer.name;
  }

  do(): void {
    this.drawing.addLayer(this.layer);
  }

  undo(): void {
    this.drawing.deleteLayer(this.layer.id);
  }

  versionDelta(): CommandDelta {
    return tablesOnly([], [layerRow(this.layer)]);
  }
}

export class UpdateLayerCommand implements Command {
  readonly label: string;
  readonly detail?: string;
  /** Captured so undo restores only the fields this command touched. */
  private readonly before: Partial<Omit<Layer, "id">>;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: LayerId,
    private readonly patch: Partial<Omit<Layer, "id">>,
    label = "Layer",
  ) {
    this.label = label;
    const current = drawing.layer(id);
    this.detail = current?.name;
    // Snapshot ONLY the patched keys. Copying the whole layer would make undo
    // clobber unrelated changes made by a later command on the same layer.
    const before: Record<string, unknown> = {};
    if (current) {
      for (const key of Object.keys(patch)) {
        before[key] = (current as unknown as Record<string, unknown>)[key];
      }
    }
    this.before = before as Partial<Omit<Layer, "id">>;
  }

  do(): void {
    this.drawing.updateLayer(this.id, this.patch);
  }

  undo(): void {
    this.drawing.updateLayer(this.id, this.before);
  }

  /**
   * ⚠ **The AFTER state is read from the DRAWING, never rebuilt from the patch.**
   * `updateLayer` returns early for an id it does not hold, so a row built from the
   * patch would record a change to a layer that does not exist — the invocation log
   * `plan.md` 7.1 rejected, in miniature: what was ASKED for rather than what
   * happened. (Today the two agree whenever the layer DOES exist, because
   * `updateLayer` is a plain spread. That is not something to rely on, but it is
   * also not what this guards — the missing-layer case is.)
   */
  versionDelta(): CommandDelta | null {
    const after = this.drawing.layer(this.id);
    if (!after) return null;
    // The before state is the patched keys as they were, over the current row.
    const before = { ...after, ...this.before } as Layer;
    return tablesOnly([layerRow(before)], [layerRow(after)]);
  }
}

/**
 * MANY layers changed as ONE undoable step — §7.1's visibility commands
 * (`LAYOFF`, `LAYON`, `LAYISO`, `LAYFRZ`).
 *
 * ⚠⚠ **One step, because one gesture.** A drafter who picks three objects on
 * three layers and turns them off performed one action; three
 * `UpdateLayerCommand`s on the stack would need three Ctrl+Zs to undo one
 * click, and the two middle states are arrangements nobody chose to look at.
 * §4.2's invariant is one command, one step.
 *
 * ⚠ **A patch PER LAYER rather than one patch for all of them**, because
 * `LAYISO` needs both: off for everything the selection does not touch, on for
 * everything it does. One shape covers all four commands and there is no second
 * class for the odd one out.
 *
 * ⚠ **Only the patched keys are snapshotted**, exactly as `UpdateLayerCommand`
 * does and for its reason: copying whole layers would make undo clobber
 * unrelated changes made by a later command on the same layer.
 */
export class UpdateLayersCommand implements Command {
  readonly label: string;
  readonly detail?: string;
  private readonly before: { id: LayerId; patch: Partial<Omit<Layer, "id">> }[];

  constructor(
    private readonly drawing: Drawing,
    private readonly changes: readonly { id: LayerId; patch: Partial<Omit<Layer, "id">> }[],
    label = "Layers",
    detail?: string,
  ) {
    this.label = label;
    if (detail !== undefined) this.detail = detail;
    this.before = [];
    for (const { id, patch } of changes) {
      const current = drawing.layer(id);
      if (!current) continue;
      const was: Record<string, unknown> = {};
      for (const key of Object.keys(patch)) {
        was[key] = (current as unknown as Record<string, unknown>)[key];
      }
      this.before.push({ id, patch: was as Partial<Omit<Layer, "id">> });
    }
  }

  do(): void {
    for (const { id, patch } of this.changes) this.drawing.updateLayer(id, patch);
  }

  undo(): void {
    for (const { id, patch } of this.before) this.drawing.updateLayer(id, patch);
  }

  /**
   * ⚠ The AFTER state is read from the DRAWING, never rebuilt from the patch —
   * `UpdateLayerCommand`'s note says why: a row built from the patch records
   * what was ASKED for rather than what happened, and `updateLayer` returns
   * early for an id it does not hold.
   */
  versionDelta(): CommandDelta | null {
    const before: TableRecord[] = [];
    const after: TableRecord[] = [];
    for (const { id, patch } of this.before) {
      const now = this.drawing.layer(id);
      if (!now) continue;
      after.push(layerRow(now));
      before.push(layerRow({ ...now, ...patch } as Layer));
    }
    return after.length ? tablesOnly(before, after) : null;
  }
}

export class DeleteLayerCommand implements Command {
  readonly label = "Delete layer";
  readonly detail?: string;
  private readonly removed: Layer | undefined;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: LayerId,
  ) {
    this.removed = drawing.layer(id);
    this.detail = this.removed?.name;
  }

  do(): void {
    this.drawing.deleteLayer(this.id);
  }

  undo(): void {
    if (this.removed) this.drawing.addLayer(this.removed);
  }

  /**
   * ⚠ **Null when the delete was REFUSED.** `deleteLayer` returns a reason rather
   * than throwing when a layer is still in use, so a command that reported a
   * deletion regardless would put a removal in the drawing's history that never
   * happened — and a later restore would act on it.
   */
  versionDelta(): CommandDelta | null {
    if (!this.removed || this.drawing.layer(this.id)) return null;
    return tablesOnly([layerRow(this.removed)], []);
  }
}

/**
 * Change the active layer.
 *
 * Undoable so that a mis-set current layer is reversible with the same key as
 * everything else — but note it changes no geometry, so undoing it after drawing
 * on the wrong layer will NOT move what was already drawn.
 */
export class SetActiveLayerCommand implements Command {
  readonly label = "Current layer";
  readonly detail?: string;
  private readonly previous: LayerId;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: LayerId,
  ) {
    this.previous = drawing.activeLayer;
    this.detail = drawing.layer(id)?.name;
  }

  do(): void {
    this.drawing.setActiveLayer(this.id);
  }

  undo(): void {
    this.drawing.setActiveLayer(this.previous);
  }
}

/** Move entities onto a layer — the CHANGE-layer operation for a selection. */
export class AssignLayerCommand implements Command {
  readonly label = "Change layer";
  readonly detail?: string;
  private readonly before: { id: string; layerId: LayerId }[];

  constructor(
    private readonly drawing: Drawing,
    ids: readonly string[],
    private readonly layerId: LayerId,
  ) {
    this.detail = drawing.layer(layerId)?.name;
    this.before = ids
      .map((id) => drawing.get(id))
      .filter((e): e is NonNullable<typeof e> => e !== undefined)
      .map((e) => ({ id: e.id, layerId: e.layerId }));
  }

  do(): void {
    for (const { id } of this.before) {
      const e = this.drawing.get(id);
      if (e) this.drawing.replace({ ...e, layerId: this.layerId });
    }
  }

  undo(): void {
    for (const { id, layerId } of this.before) {
      const e = this.drawing.get(id);
      if (e) this.drawing.replace({ ...e, layerId });
    }
  }
}
