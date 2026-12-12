import type { Command, CommandDelta } from "./history";
import type { Drawing } from "../scene/drawing";
import { cloneMaterial, type Material } from "../scene/material";
import { tableRowOf, type TableRecord } from "../version/versionLog";

/** A material as §18's log records it. The identity rule lives in `tableRowOf`. */
const materialRow = (m: Material): TableRecord =>
  tableRowOf("material", { ...cloneMaterial(m) } as unknown as Parameters<typeof tableRowOf>[1]);

/** The version-log contribution of a step that only touched the material table. */
const tablesOnly = (before: TableRecord[], after: TableRecord[]): CommandDelta | null =>
  before.length || after.length ? { before: [], after: [], tables: { before, after } } : null;

/**
 * Undoable MATERIAL-TABLE mutations — the Materials panel's edits
 * (`docs/internal/MATERIALS_SCOPE.md` §9).
 *
 * Every one goes through history for `layerCommands.ts`'s reason: a material
 * recoloured or deleted by a mis-click has to come back with the same Ctrl+Z as
 * everything else. Assigning a material to objects is NOT here — that is an
 * entity change, and it rides `ModifyEntitiesCommand` / `ctx.modify` like every
 * other property edit.
 *
 * ## IN THE VERSION LOG — as `material` rows keyed by ID (decided 2026-10-03)
 *
 * Every command here returns a real `versionDelta`: the WHOLE material before
 * and after, as a `material` table row (`TableKind`). Until 0.6.6 they returned
 * null — undo worked, and `VDIFF`, `VRESTORE`, `VMERGE` and a shared room never
 * heard of a material edit.
 *
 * ⚠⚠ **Keyed by ID, not by name**, because names repeat — one real model holds
 * five `White`s. A material row's `name` field holds the material's id and its
 * human name rides in `value` (`ID_KEYED` in `versionLog.ts`, which also records
 * why the id is in `name` rather than in `ref`: measured against 0.6.5). So:
 *  - a RENAME is a value edit of `name`, and merges against a recolour cleanly;
 *  - two materials called `White` are two rows, and never merge into one;
 *  - `RestoreCommand` matches them by id, exactly.
 *
 * ⚠ **Whole rows, not the patched fields.** A row is what `mergeTables`
 * compares property by property and what `RestoreCommand` writes back whole;
 * a row holding three fields would restore a material that has only three.
 *
 * ⚠ **Not imports.** A material that arrives with a DXF, DWG or 3DM import is
 * written outside undo and outside the log, exactly as that import's layers and
 * blocks are (`mergeImport.ts`'s `landMaterials`). The log first sees such a
 * material when a drafter edits it, and records its whole state then.
 */

/** Captured so undo restores only the fields this command touched — deeply. */
type Patch = Partial<Omit<Material, "id">>;

const snapshot = (m: Material, keys: readonly string[]): Patch => {
  const out: Record<string, unknown> = {};
  const whole = cloneMaterial(m) as unknown as Record<string, unknown>;
  for (const k of keys) out[k] = whole[k];
  return out as Patch;
};

export class AddMaterialCommand implements Command {
  readonly label: string;
  readonly detail?: string;

  constructor(
    private readonly drawing: Drawing,
    private readonly material: Material,
    /** Where it lands; absent appends. A duplicate lands beside its original. */
    private readonly index?: number,
    label = "New material",
  ) {
    this.label = label;
    this.detail = material.name;
  }

  do(): void {
    this.drawing.insertMaterial(this.material, this.index ?? this.drawing.materials().length);
  }

  undo(): void {
    this.drawing.deleteMaterial(this.material.id);
  }

  /**
   * Created: absent before, the whole material after. ⚠ The panel mints a fresh
   * UUID for every new material and every duplicate, so nothing is replaced.
   */
  versionDelta(): CommandDelta | null {
    return tablesOnly([], [materialRow(this.material)]);
  }
}

/**
 * Change some of one material's fields — a rename is one of these too.
 *
 * ⚠ **A rename is NOT a migration here**, unlike `RenameLayerCommand`: a layer's
 * id IS its name, so renaming one moves every reference; a material's id is a
 * UUID that no rename touches, so every object naming it still does.
 */
export class UpdateMaterialCommand implements Command {
  readonly label: string;
  readonly detail?: string;
  private readonly before: Patch;
  private readonly after: Patch;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: string,
    patch: Patch,
    label = "Edit material",
  ) {
    this.label = label;
    const current = drawing.material(id);
    this.detail = current?.name;
    // ⚠ Snapshot ONLY the patched keys, and DEEPLY — a colour is an object, and
    // holding the live one would let a later edit rewrite this command's past.
    this.before = current ? snapshot(current, Object.keys(patch)) : {};
    this.after = structuredClone(patch);
    this.whole = current ? cloneMaterial(current) : undefined;
  }

  /** The WHOLE material before — the log's `before` row (see the header). */
  private readonly whole: Material | undefined;

  private apply(p: Patch): void {
    const current = this.drawing.material(this.id);
    // A material deleted under an open panel: nothing to change, and inventing
    // one from the patch would add a half-material nobody made.
    if (!current) return;
    this.drawing.setMaterial({ ...current, ...structuredClone(p) });
  }

  do(): void {
    this.apply(this.after);
  }

  undo(): void {
    this.apply(this.before);
  }

  /**
   * The whole material before and after — a rename included, as a `name` value.
   *
   * ⚠ Read from the drawing after `do()` (which is when `History.execute` asks),
   * so the row is what the table now HOLDS rather than a recomputation of it.
   * Null when there is nothing to record: a material deleted under an open panel
   * (`apply` changed nothing), or an edit that set every field to what it was —
   * a step that changed nothing is not history.
   */
  versionDelta(): CommandDelta | null {
    const now = this.drawing.material(this.id);
    if (!this.whole || !now) return null;
    const before = materialRow(this.whole);
    const after = materialRow(now);
    if (JSON.stringify(before.value) === JSON.stringify(after.value)) return null;
    return tablesOnly([before], [after]);
  }
}

export class DeleteMaterialCommand implements Command {
  readonly label = "Delete material";
  readonly detail?: string;
  private readonly removed: Material | undefined;
  private index = -1;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: string,
  ) {
    const m = drawing.material(id);
    this.removed = m ? cloneMaterial(m) : undefined;
    this.detail = m?.name;
  }

  do(): void {
    this.index = this.drawing.deleteMaterial(this.id);
  }

  /** Back where it stood — a 3DM addresses materials by position. */
  undo(): void {
    if (this.removed && this.index >= 0) this.drawing.insertMaterial(this.removed, this.index);
  }

  /**
   * Deleted: the whole material before, absent after — the shape `applyKind`
   * reads as "remove this". Null when there was no such material to delete.
   */
  versionDelta(): CommandDelta | null {
    return this.removed && this.index >= 0 ? tablesOnly([materialRow(this.removed)], []) : null;
  }
}
