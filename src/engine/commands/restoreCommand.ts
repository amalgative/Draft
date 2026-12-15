import type { Command, CommandDelta } from "./history";
import type { Drawing } from "../scene/drawing";
import type { Entity } from "../scene/entity";
import type { Layer } from "../scene/layer";
import { tableRowOf, type TableKind, type TableRecord } from "../version/versionLog";
import { MODEL_SPACE } from "../scene/layout";
import { cloneMaterial, type Material } from "../scene/material";
import { pruneConstraintsForEntities } from "../constraints/prune";
import type { Constraint2D } from "../constraints/types";

/**
 * `VRESTORE`'s step — entities and NAMED TABLES put back together, as ONE command
 * (`spec.md` §18.1, §18.3).
 *
 * ⚠⚠ **One command rather than two, and that is the whole reason this class
 * exists.** A restore that modified the entities through `ModifyEntitiesCommand`
 * and the tables through a second step would be two undo entries, so a single
 * Ctrl+Z would leave the drawing half-restored: geometry back on a layer table that
 * is not, or a layer restored under geometry that is not. That is the same failure
 * `RenameLayerCommand` is one command to avoid, and §18.1 asks for a restore to be
 * a step rather than a procedure.
 *
 * ⚠ **Restoring APPENDS.** This is an ordinary command on the undo stack and an
 * ordinary delta in the version log — the versions made after the one being
 * restored still exist and can be restored in turn. Nothing here rewinds anything.
 *
 * ⚠ **The table halves are captured WHOLE for undo, and only-what-changed for the
 * LOG.** Those are different needs and this file serves both: `RenameLayerCommand`
 * already records why a table's undo is a total capture ("a layer table is a
 * handful of small objects, and reconstructing one from a delta is how an undo
 * comes back subtly wrong"), while `versionDelta` below hands the log the delta it
 * was given.
 */
/** Exhaustiveness: a `TableKind` nobody handled is a type error at the call. */
function unlisted(kind: never): undefined {
  void kind;
  return undefined;
}

/**
 * The drawing's CURRENT row for a named table, by kind and name — and for a
 * `material`, by kind and ID (`ID_KEYED`), which is what its row's `name` holds.
 *
 * ⚠⚠ **One implementation, because there were nearly two and the second was
 * wrong.** `VRESTORE` passed `restoreTo` a reader that resolved layers and returned
 * undefined for everything else — so a text style ADDED since the version was in
 * neither half of the restore step and quietly survived it. The command could apply
 * four kinds; the caller could only ask about one. Anything that restores has to
 * ask the same question the same way.
 */
export function currentTableRow(
  drawing: Drawing,
  kind: TableKind,
  name: string,
): TableRecord | undefined {
  /**
   * ⚠⚠ **A material is looked up by ID, exactly** — its row's `name` IS the id
   * (`ID_KEYED` in `versionLog.ts`). Before this branch existed an unknown kind
   * fell through the chain below to the LAYOUT lookup, so a material's name was
   * matched against sheet names; measured on 0.6.5, a sheet called `White`
   * came back as a "material" row and was written into the log.
   */
  if (kind === "material") {
    const m = drawing.material(name);
    return m ? tableRowOf("material", { ...cloneMaterial(m) }) : undefined;
  }
  const same = (n: string) => n.toLowerCase() === name.toLowerCase();
  const found =
    kind === "layer"
      ? drawing.layers().find((x) => same(x.name))
      : kind === "textStyle"
        ? drawing.textStyles().find((x) => same(x.name))
        : kind === "dimStyle"
          ? drawing.dimStyles().find((x) => same(x.name))
          : kind === "block"
            ? drawing.blocks().find((x) => same(x.name))
            : kind === "pageSetup"
              ? drawing.pageSetups().find((x) => same(x.name))
              : // ⚠ A layout's row is its SCALARS only. Its `space` is entities, and
                // entities are the other half of the same restore step.
                // ⚠ `layout` by NAME, and not the else of the chain any more: the
                // else answered for every kind nobody had listed, which is how a
                // material came to be looked up among the sheets. `unlisted` makes
                // the next kind a COMPILE error here instead.
                kind === "layout"
                ? drawing.layouts().find((x) => same(x.name))
                : unlisted(kind);
  if (!found) return undefined;
  if (kind !== "layout") return tableRowOf(kind, { ...found });
  // ⚠ Spread by FIELD, not `{...found}`: a `Layout` is a class owning an
  // `EntitySpace`, and spreading it would put that object into a row the log
  // serialises to JSON and sends over a wire.
  const l = found as unknown as {
    id: string;
    name: string;
    paper: unknown;
    plotStyleTable?: string;
    pageSetup?: string;
    settings?: unknown;
  };
  return tableRowOf("layout", {
    id: l.id,
    name: l.name,
    paper: JSON.parse(JSON.stringify(l.paper)),
    ...(l.plotStyleTable !== undefined ? { plotStyleTable: l.plotStyleTable } : {}),
    /**
     * ⚠⚠ **HOW THIS SHEET ISSUES, which was outside §18 entirely** (decided
     * 2026-08-12, with the `pageSetup` table kind).
     *
     * Adding the page-setup LIBRARY to the log without this would sync a
     * library that no sheet points at: the setups arrive, every sheet still
     * issues under whatever it issued under locally, and the record looks
     * complete. `pageSetup` is the name it issues under and `settings` is
     * the conventional "Apply to Layout" — the same five answers without a name — and
     * the sheet's own win over the named one, so both have to travel or the
     * pair restores to a state neither drafter was in.
     */
    ...(l.pageSetup !== undefined ? { pageSetup: l.pageSetup } : {}),
    ...(l.settings !== undefined
      ? { settings: JSON.parse(JSON.stringify(l.settings)) }
      : {}),
  });
}

export class RestoreCommand implements Command {
  readonly label: string;
  readonly detail?: string;

  /** Whole table state before the restore, for an undo that cannot come back wrong. */
  private layersBefore: Layer[] = [];
  private stylesBefore: { text: unknown[]; dim: unknown[]; blocks: unknown[] } = {
    text: [],
    dim: [],
    blocks: [],
  };
  /**
   * The whole material table before the restore, IN ORDER — a 3DM addresses
   * materials by index, so an undo that put them back re-sorted would make the
   * next export differ from the one before it for nothing.
   */
  private materialsBefore: Material[] = [];
  /** The entities this step replaced, by id, so undo can put them back exactly. */
  private entitiesBefore: Entity[] = [];
  private constraintsBefore: Constraint2D[] = [];
  private constraintsPruned = false;

  constructor(
    private readonly drawing: Drawing,
    private readonly entities: { before: readonly Entity[]; after: readonly Entity[] },
    private readonly tables: { before: readonly TableRecord[]; after: readonly TableRecord[] },
    label: string,
    /**
     * Which SPACE each entity belongs in — a layout id (§9). Absent means model.
     *
     * ⚠⚠ **Without this a restore put SHEET geometry into the MODEL.** `addMany`
     * writes to whatever space is on screen, so a title block erased from a sheet
     * and restored while the model was current reappeared in the middle of the
     * building. Measured before it was believed.
     *
     * ⚠ **Optional, so every existing caller keeps working** and a drawing that
     * never touched a sheet passes nothing. The same shape `currentTable` took when
     * the name-table half arrived.
     */
    private readonly spaces?: ReadonlyMap<string, string>,
  ) {
    this.label = label;
  }

  do(): void {
    this.layersBefore = this.drawing.layers().map((l) => ({ ...l }));
    this.stylesBefore = {
      text: this.drawing.textStyles().map((x) => ({ ...x })),
      dim: this.drawing.dimStyles().map((x) => ({ ...x })),
      blocks: this.drawing.blocks().map((b) => ({ ...b, entities: b.entities.map((e) => ({ ...e })) })),
    };
    this.materialsBefore = this.drawing.materials().map(cloneMaterial);
    this.entitiesBefore = this.entities.before.map((e) => ({ ...e }));
    this.constraintsBefore = [...this.drawing.constraints()];
    this.constraintsPruned = false;

    // ⚠ **Tables FIRST, entities second, and the order is load-bearing.** A restore
    // that brought geometry back before its layer existed would, for the moment
    // between the two writes, hold entities naming a layer nothing defines — which
    // is exactly the state this whole slice exists to prevent. Cheap to get right
    // here and invisible to test after the fact.
    this.applyTables(this.tables.before, this.tables.after);

    const afterIds = new Set(this.entities.after.map((e) => e.id));
    const gone = this.entities.before.filter((e) => !afterIds.has(e.id)).map((e) => e.id);
    // ⚠ `removeAnywhere`, not `remove`: the id may be on a SHEET the drafter is not
    // looking at, and `remove` reaches only the active space and the model.
    if (gone.length) this.drawing.removeAnywhere(gone);
    this.place(this.entities.after);
    if (gone.length && this.constraintsBefore.length) {
      const kept = pruneConstraintsForEntities(this.constraintsBefore, new Set(gone));
      if (kept.length !== this.constraintsBefore.length) {
        this.constraintsPruned = true;
        this.drawing.setConstraints(kept);
      }
    }
  }

  undo(): void {
    // The whole table state back, then the entities as they were.
    this.drawing.setLayers(this.layersBefore);
    this.drawing.setTextStyles(this.stylesBefore.text as never);
    this.drawing.setDimStyles(this.stylesBefore.dim as never);
    this.drawing.setBlocks(this.stylesBefore.blocks as never);
    // ⚠ Only when this step wrote materials: `setMaterials` notifies, and an undo
    // that touched nothing should not redraw a panel for nothing.
    if ([...this.tables.before, ...this.tables.after].some((r) => r.kind === "material")) {
      this.drawing.setMaterials(this.materialsBefore);
    }
    const beforeIds = new Set(this.entitiesBefore.map((e) => e.id));
    const added = this.entities.after.filter((e) => !beforeIds.has(e.id)).map((e) => e.id);
    if (added.length) this.drawing.removeAnywhere(added);
    this.place(this.entitiesBefore);
    if (this.constraintsPruned) {
      this.drawing.setConstraints(this.constraintsBefore);
    }
  }

  /**
   * Write entities into the spaces they came from, grouped so each space is one
   * pass (§9).
   *
   * ⚠ An entity with no recorded space goes to the MODEL rather than to whatever is
   * active — absence means model, which is what every delta written before the field
   * existed meant, and what an ordinary drawing still means.
   *
   * ⚠⚠ **The shortcut tested `!this.spaces?.size` and that conflated two different
   * things**: a caller that knows NOTHING about spaces, and a caller that knows the
   * step touched no sheet. The second is the ordinary case — a drawing with sheets
   * restoring a run of model-space deltas produces an EMPTY map — and it fell through
   * to `addMany`, which writes to whatever is on screen. So restoring model geometry
   * while standing on a sheet put it on the sheet, which is the same defect §9's
   * `space` field was added to fix, surviving in the case where the map is empty.
   * `undefined` now means "no information", and a Map means every entity is placed.
   */
  private place(entities: readonly Entity[]): void {
    if (!entities.length) return;
    if (!this.spaces) {
      this.drawing.addMany([...entities]);
      return;
    }
    const bySpace = new Map<string, Entity[]>();
    for (const e of entities) {
      const space = this.localSpaceFor(e.id);
      if (!bySpace.has(space)) bySpace.set(space, []);
      bySpace.get(space)!.push(e);
    }
    for (const [space, es] of bySpace) this.drawing.addManyTo(space, es);
  }

  /**
   * The space id in THIS drawing for an entity whose recorded space is a handle from
   * wherever the step came from.
   *
   * ⚠⚠ **A handle is only meaningful in the drawing that minted it, and over §18.5's
   * wire this step comes from somebody else's.** A peer's `layout:2` is their sheet's
   * id; this drawing's `layout:2` is a different sheet or none at all — and
   * `addManyTo` answers an unknown space with **whatever is on screen**, so an
   * unresolved handle puts a peer's title block wherever the drafter happens to be
   * standing. §18.3's rule is the way out: a sheet is identified by NAME, and
   * `TableRecord.ref` is the bridge from the sender's handle to that name.
   *
   * ⚠ **Called from `place`, which runs AFTER `applyTables`** — so the sheet the row
   * describes already exists here and can simply be looked up. Resolving before the
   * table half was written would be guessing at an id `addLayout` had not minted yet.
   *
   * ⚠ For `VRESTORE` and `VMERGE` this is a no-op: their handles are this drawing's
   * own and the first branch answers.
   */
  private localSpaceFor(id: string): string {
    const handle = this.spaces?.get(id) ?? MODEL_SPACE;
    // An entity this drawing already holds STAYS WHERE IT IS. A recorded space says
    // where the command ran, not where the entity should be moved to, and nothing in
    // this application moves an entity between spaces.
    const held = this.drawing.spaceOf(id);
    if (held) return held;
    if (handle === MODEL_SPACE || this.drawing.layout(handle)) return handle;
    const row = this.tables.after.find((r) => r.kind === "layout" && r.ref === handle);
    const local = row ? this.drawing.layoutByName(row.name) : undefined;
    // ⚠ The MODEL rather than the active space when nothing resolves. Absence has
    // always meant model here, and an unresolvable handle is closer to absence than
    // it is to "put it on whichever sheet is open".
    return local ? local.id : MODEL_SPACE;
  }

  /**
   * Write the table half — **every kind the log can record**.
   *
   * ⚠⚠ **"Recorded" and "restorable" are now the same set, and keeping them equal
   * is the point.** This covered layers alone at first and refused the rest, which
   * was honest but left a class of change that went into the drawing's permanent
   * record and could never be taken back out — a drafter would restore a version
   * and get a drawing that was only partly restored.
   *
   * ⚠ **LAYOUTS are here now.** This paragraph used to record their absence — four
   * command classes declaring no `versionDelta`, and no whole-table setter on
   * `Drawing`. Both are built: a sheet's row carries its scalars, its geometry rides
   * the ENTITY half with the space it was drawn in, and `setLayouts` keeps a
   * surviving sheet's instance so restoring a paper size does not blank the page.
   *
   * ⚠ **`id` is reconstructed from the NAME** for every name-keyed kind, which is
   * what these tables' ids ARE (`makeLayer` sets `id = name.trim()`; `BLOCK` sets
   * `id: name`). The log deliberately does not store the id — see `tableRowOf`.
   * A MATERIAL is the reverse: its row's `name` IS the id, and its name is a value.
   */
  private applyTables(before: readonly TableRecord[], after: readonly TableRecord[]): void {
    this.applyKind("layer", before, after, this.drawing.layers(), (rows) =>
      this.drawing.setLayers(rows as Layer[]),
    );
    this.applyKind("textStyle", before, after, this.drawing.textStyles(), (rows) =>
      this.drawing.setTextStyles(rows as never),
    );
    this.applyKind("dimStyle", before, after, this.drawing.dimStyles(), (rows) =>
      this.drawing.setDimStyles(rows as never),
    );
    this.applyKind("block", before, after, this.drawing.blocks(), (rows) =>
      this.drawing.setBlocks(rows as never),
    );
    // ⚠ §9's sheets. `setLayouts` keeps a surviving sheet's INSTANCE — and therefore
    // its geometry — and only constructs one for a sheet that is gone.
    this.applyKind("layout", before, after, this.drawing.layouts(), (rows) =>
      this.drawing.setLayouts(rows as never),
    );
    /**
     * §13.1a's named page setups (decided 2026-08-12).
     *
     * ⚠ `identity: "none"` — a page setup has NO id. Every other kind here
     * either has one that IS its name or carries a handle in `ref`, and
     * `applyKind` reconstructs it; doing that for a setup would put a stray
     * `id` on a name-keyed record, which is the field somebody later mistakes
     * for identity.
     */
    this.applyKind(
      "pageSetup",
      before,
      after,
      this.drawing.pageSetups(),
      (rows) => this.drawing.setPageSetups(rows as never),
      "none",
    );
    /**
     * The MATERIAL table (decided 2026-10-03), matched by ID — its rows' `name` is
     * the id (`ID_KEYED`) and the human name is in the value, so two materials
     * called `White` are two rows here, and a restored rename is a value.
     *
     * ⚠ A material DELETED since the version comes back at the END of the table,
     * not at its old position: the log records what a material is, not where it
     * stood, and recording the index would make every insertion above it a
     * "change" to every material below. Undo of `DeleteMaterialCommand` still
     * restores the position; only a restore through the log appends.
     */
    this.applyKind(
      "material",
      before,
      after,
      this.drawing.materials(),
      (rows) => this.drawing.setMaterials(rows as Material[]),
      "id",
    );
  }

  /**
   * One named table, rebuilt from its current rows plus this step's before/after.
   *
   * ⚠ **Returns early when the step names no row of this kind — an OPTIMISATION,
   * not a safeguard, and a test cannot make it fail.** Without it the table is
   * rebuilt from its own current rows and written back unchanged, which is a no-op
   * plus a redraw. Said plainly because the obvious reading is that it prevents
   * clearing a table with an empty list, and it does not: `current` is never empty
   * when the table has rows.
   */
  private applyKind(
    kind: TableRecord["kind"],
    before: readonly TableRecord[],
    after: readonly TableRecord[],
    current: readonly { id?: string; name: string }[],
    write: (rows: unknown[]) => void,
    /**
     * How this table's rows are IDENTIFIED, and so how one is matched and rebuilt.
     *
     * - `"name"` — every kind whose id IS its name, and a layout, whose handle
     *   rides in `ref`. Matched case-insensitively by name; the id is
     *   reconstructed.
     * - `"none"` — a page setup, which has no id at all (see `applyTables`).
     * - `"id"` — a material (`ID_KEYED`): the row's `name` IS the id, matched
     *   EXACTLY, and the human name comes back out of the value. Matching these
     *   by name would fold five `White`s into one.
     */
    identity: "name" | "none" | "id" = "name",
  ): void {
    const mine = (rs: readonly TableRecord[]) => rs.filter((r) => r.kind === kind);
    if (!mine(before).length && !mine(after).length) return;

    const keyOfRow = (r: TableRecord) => (identity === "id" ? r.name : r.name.toLowerCase());
    const keyOfCurrent = (r: { id?: string; name: string }) =>
      identity === "id" ? (r.id ?? "") : r.name.toLowerCase();

    const byKey = new Map(current.map((r) => [keyOfCurrent(r), r as unknown]));
    const afterKeys = new Set(mine(after).map(keyOfRow));
    // Rows in `before` and not in `after` were added since the version: remove them.
    for (const r of mine(before)) {
      if (!afterKeys.has(keyOfRow(r))) byKey.delete(keyOfRow(r));
    }
    for (const r of mine(after)) {
      // ⚠ `ref` when the row has one, and only a LAYOUT does: its id is a handle,
      // not its name, and entity deltas name the space they happened in by that
      // handle. A sheet restored under a fresh id leaves its own geometry unable to
      // find it, so the page comes back blank.
      byKey.set(
        keyOfRow(r),
        identity === "id"
          ? { ...r.value, id: r.name }
          : identity === "name"
            ? { id: r.ref ?? r.name, name: r.name, ...r.value }
            : { name: r.name, ...r.value },
      );
    }
    write([...byKey.values()]);
  }

  /**
   * What this step contributes to §18's log.
   *
   * ⚠ **A restore is recorded like any other work** — that is §18.1's "restoring
   * APPENDS, it does not rewind" made concrete. The step that put the drawing back
   * is itself a step somebody can come back from.
   */
  versionDelta(): CommandDelta {
    return {
      before: this.entities.before,
      after: this.entities.after,
      ...(this.tables.before.length || this.tables.after.length
        ? { tables: { before: this.tables.before, after: this.tables.after } }
        : {}),
    };
  }
}
