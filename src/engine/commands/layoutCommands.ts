import { t } from "../../i18n/t";
import type { Command, CommandDelta } from "./history";
import type { Drawing } from "../scene/drawing";
import type { Layout, PaperSize } from "../scene/layout";
import { MODEL_SPACE } from "../scene/layout";
import { tableRowOf, type TableRecord } from "../version/versionLog";
import {
  findSetup,
  markDefault,
  withSavedSetup,
  type PlotSettings,
  type PlotSetup,
} from "../../ui/common/plotDialogModel";
import type { PenTable } from "../scene/plotStyle";
import { adoptDefaultPreset } from "../scene/plotPresets";

/**
 * A sheet as §18.3's log records it — its SCALARS, never its geometry.
 *
 * ⚠⚠ **The `space` is deliberately absent from the row.** A `Layout` owns an
 * `EntitySpace`, which is entities, and entities are the ENTITY half of a delta —
 * they are already recorded by every command that draws on the sheet, and now carry
 * the space they were drawn in. Putting the space object in a table row would put
 * geometry through a name key, which is the same mistake §18.3 rules out for blocks.
 */
function layoutRow(
  l: Layout,
  over: {
    pageSetup?: string | null;
    settings?: PlotSettings | null;
    paper?: PaperSize;
    plotStyleTable?: string | null;
  } = {},
): TableRecord {
  /**
   * ⚠⚠ **HOW THE SHEET ISSUES TRAVELS TOO, and leaving it out is now DESTRUCTIVE**
   * (decided 2026-08-12, with the `pageSetup` table kind).
   *
   * `setLayouts` reads an absent field as CLEARED — it has to, or a restore to a
   * version where the sheet issued under nothing would silently keep a later
   * choice. That rule makes every producer of a layout row responsible for the
   * whole row: a rename or a paper change that omitted `pageSetup` would apply
   * as "this sheet now issues under nothing", wiping a decision nobody touched.
   *
   * ⚠ So this is the ONE producer inside this file, and `over.pageSetup: null`
   * is how a caller says "cleared ON PURPOSE" as against "not my business" —
   * `undefined` cannot mean both.
   */
  const pageSetup = over.pageSetup === null ? undefined : (over.pageSetup ?? l.pageSetup);
  // ⚠ The same rule for the sheet's own settings: `null` is "none, on purpose".
  const settings = over.settings === null ? undefined : (over.settings ?? l.settings);
  // ⚠ And for a BEFORE row: the field a command changed is stated, every other
  // field is the sheet's own. Two BEFORE rows were hand-built without
  // `pageSetup` and `settings`, so restoring past a paper or plot style change
  // cleared how the sheet issues (pageSetupVersioning.test.ts).
  const plotStyleTable =
    over.plotStyleTable === null ? undefined : (over.plotStyleTable ?? l.plotStyleTable);
  const paper = over.paper ?? l.paper;
  return {
    ...tableRowOf("layout", {
      id: l.id,
      name: l.name,
      paper: { ...paper },
      ...(plotStyleTable !== undefined ? { plotStyleTable } : {}),
      ...(pageSetup !== undefined ? { pageSetup } : {}),
      ...(settings !== undefined ? { settings: JSON.parse(JSON.stringify(settings)) } : {}),
    }),
    // ⚠ The sheet's own handle, OUTSIDE `value` so a merge never compares it — and
    // present at all so a restored sheet keeps the id its geometry's deltas name.
    ref: l.id,
  };
}

/**
 * Sheets, as UNDOABLE steps (spec.md §9, §11.4).
 *
 * ⚠⚠ **DELETING A SHEET WAS NOT UNDOABLE, AND IT TOOK EVERY VIEWPORT, TITLE
 * BLOCK AND ANNOTATION ON IT.** `LAYOUT Delete` called `drawing.deleteLayout`
 * straight, outside the history engine — the one mutation in the application
 * that permanently destroyed geometry with no way back. Nothing about it looked
 * wrong: a sheet reads as a container rather than as geometry, and every OTHER
 * table in the app — layers, text styles, dimension styles — already had its
 * commands here, so the absence was of a file rather than of a line.
 *
 * **Found by asking what a right-click Delete would do.** Typing `LAYOUT`,
 * `Delete`, a name and Enter is four deliberate acts; a menu item two pixels
 * from "Rename" is one slip. **The gesture is what made the missing undo
 * urgent** — the defect was already there, and adding an easier way to reach it
 * is what turned it from a hazard into a certainty.
 *
 * ⚠ **Undo restores the `Layout` INSTANCE**, not a rebuild from its name and
 * paper size. A `Layout` owns its `EntitySpace`, so keeping the object is the
 * whole of why the sheet's contents come back; reconstructing one would restore
 * a blank page and call it an undo.
 */

export class AddLayoutCommand implements Command {
  readonly label = "Add sheet";
  readonly detail: string;
  private layout: Layout | null = null;

  constructor(
    private readonly drawing: Drawing,
    private readonly name: string,
    private readonly paper: PaperSize,
  ) {
    this.detail = name;
  }

  /** The sheet this made, once it has run — what a caller switches to. */
  get made(): Layout | null {
    return this.layout;
  }

  do(): void {
    // ⚠ REDONE by restoring the same instance rather than adding a fresh one:
    // undo-then-redo must bring back whatever was drawn on the sheet before the
    // undo, and a second `addLayout` would hand back an empty one.
    if (this.layout) this.drawing.restoreLayout(this.layout);
    else {
      this.layout = this.drawing.addLayout(this.name, this.paper);
      /**
       * ⚠ **A new sheet STARTS FROM the drawing's default preset** (decided
       * 2026-10-06) — by name, so the delta below carries it and a
       * collaborator's copy of the sheet issues the same way. HERE rather than
       * in `Drawing.addLayout`, which OPEN, restore and `setLayouts` also use:
       * a sheet arriving from a file must keep what it was saved with.
       */
      adoptDefaultPreset(this.drawing, this.layout);
    }
  }

  undo(): void {
    if (this.layout) this.drawing.deleteLayout(this.layout.id);
  }

  versionDelta(): CommandDelta | null {
    if (!this.layout) return null;
    return { before: [], after: [], tables: { before: [], after: [layoutRow(this.layout)] } };
  }
}

export class DeleteLayoutCommand implements Command {
  readonly label = "Delete sheet";
  readonly detail?: string;
  private readonly removed: Layout | undefined;
  /**
   * Which space was current, so undo puts the drafter back where they were.
   *
   * `deleteLayout` falls back to model space when the sheet being deleted is the
   * current one — sensible, and one-way: without this, undoing a delete would
   * restore the sheet and leave the drafter looking at the model, which reads as
   * "undo half worked".
   */
  private readonly wasActive: string;
  /** Its place in the tab strip, so undo does not reorder the tabs. */
  private readonly wasAt: number;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: string,
  ) {
    this.removed = drawing.layout(id);
    this.detail = this.removed?.name;
    this.wasActive = drawing.activeSpace;
    this.wasAt = drawing.layoutIndex(id);
  }

  do(): void {
    this.drawing.deleteLayout(this.id);
  }

  undo(): void {
    if (!this.removed) return;
    this.drawing.restoreLayout(this.removed, this.wasAt);
    if (this.wasActive !== MODEL_SPACE) this.drawing.setActiveSpace(this.wasActive);
  }

  /**
   * ⚠⚠ **The GEOMETRY goes in too, and that is the point of versioning this at all.**
   * Deleting a sheet destroys every viewport, title block and annotation on it. With
   * only the table half the log would keep claiming those entities exist — `VDIFF`
   * would report objects that are gone, and `VRESTORE` would try to put them back on
   * a sheet that no longer exists. Measured before this was written: two lines on a
   * sheet, delete it, and the log still listed them as added.
   *
   * ⚠ They go in `before` with nothing in `after`, which is how every erase is
   * spelled — the same convention `netChange` reads.
   */
  versionDelta(): CommandDelta | null {
    if (!this.removed) return null;
    return {
      before: [...this.removed.space.all()].map((e) => ({ ...e })),
      after: [],
      tables: { before: [layoutRow(this.removed)], after: [] },
    };
  }
}

export class RenameLayoutCommand implements Command {
  readonly label = "Rename sheet";
  readonly detail: string;
  private readonly before: string;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: string,
    private readonly name: string,
  ) {
    this.before = drawing.layout(id)?.name ?? name;
    this.detail = `${this.before} → ${name}`;
  }

  do(): void {
    this.drawing.renameLayout(this.id, this.name);
  }

  undo(): void {
    this.drawing.renameLayout(this.id, this.before);
  }

  /**
   * ⚠ A rename is a change of KEY, so it reads as a removal plus an addition — the
   * same way `netTableChange` spells one, and honest for the same reason: renaming
   * migrates every reference to the old name.
   */
  versionDelta(): CommandDelta | null {
    const now = this.drawing.layout(this.id);
    if (!now) return null;
    return {
      before: [],
      after: [],
      tables: {
        before: [
          { ...tableRowOf("layout", { id: this.id, name: this.before, paper: { ...now.paper } }), ref: this.id },
        ],
        after: [layoutRow(now)],
      },
    };
  }
}

/**
 * Change a sheet's paper size — §9's PAGESETUP, undoably.
 *
 * The geometry on the sheet is untouched either way (§9: a title block is
 * something the drafter drew), so this is one field there and back.
 */
export class SetLayoutPaperCommand implements Command {
  readonly label = "Page setup";
  readonly detail?: string;
  private readonly before: PaperSize | undefined;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: string,
    private readonly paper: PaperSize,
  ) {
    const layout = drawing.layout(id);
    this.before = layout ? { ...layout.paper } : undefined;
    this.detail = layout?.name;
  }

  do(): void {
    this.drawing.setLayoutPaper(this.id, this.paper);
  }

  undo(): void {
    if (this.before) this.drawing.setLayoutPaper(this.id, this.before);
  }

  /** A property edit: the same row, two paper sizes. */
  versionDelta(): CommandDelta | null {
    const now = this.drawing.layout(this.id);
    if (!now || !this.before) return null;
    return {
      before: [],
      after: [],
      tables: {
        before: [layoutRow(now, { paper: this.before })],
        after: [layoutRow(now)],
      },
    };
  }
}

/**
 * Attach a plot style table to a sheet, or take it off — §13.1b, undoably.
 *
 * ⚠⚠ **Written because `PAGESETUP`'s re-size had the same hole and this was
 * about to be the second.** `PLOTSTYLE` assigned `layout.plotStyleTable`
 * straight, so U could not take a table off a sheet and §18's log never learned
 * one had been put on — and a plot style table changes every colour and weight
 * that reaches the paper. The dialog was going to be a second caller by the
 * same route; both go through this instead.
 */
export class SetLayoutPlotStyleCommand implements Command {
  readonly label = "Plot style table";
  readonly detail?: string;
  private readonly before: string | undefined;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: string,
    /** ⚠ `undefined` takes the table OFF, which is a change like any other. */
    private readonly table: string | undefined,
  ) {
    const layout = drawing.layout(id);
    this.before = layout?.plotStyleTable;
    this.detail = layout?.name;
  }

  do(): void {
    this.drawing.setLayoutPlotStyle(this.id, this.table);
  }

  undo(): void {
    this.drawing.setLayoutPlotStyle(this.id, this.before);
  }

  /** A property edit, like the paper size above: the same row, two states. */
  versionDelta(): CommandDelta | null {
    const now = this.drawing.layout(this.id);
    if (!now) return null;
    return {
      before: [],
      after: [],
      tables: {
        before: [layoutRow(now, { plotStyleTable: this.before ?? null })],
        after: [layoutRow(now)],
      },
    };
  }
}

/**
 * How a sheet ISSUES — its named page setup and its own settings, as one edit.
 *
 * ⚠⚠ **The two fields move TOGETHER or they lie about each other.** A sheet
 * showing "Issue set" while carrying its own departed settings is the dialog
 * telling two stories, so every act that touches one touches the other:
 * applying a name clears the settings, applying settings clears the name.
 * Undoing half of that would recreate exactly the state the pairing exists to
 * prevent.
 *
 * ⚠⚠ **Written because the plot dialog was assigning both fields straight** —
 * the third layout field found outside undo in one day, and the first that was
 * put there by the session that fixed the other two. `layoutFieldsGoThroughUndo
 * .test.ts` is the gate that stops there being a fourth.
 *
 * ⚠⚠ **It had no `versionDelta`**, on the grounds that §18 had no page-setup
 * row and inventing one was a WIRE change. The 2026-08-12 wire change
 * settled that: the LAYOUT row carries `pageSetup` and `settings`, and
 * `SavePageSetupCommand` and `DeletePageSetupCommand` were given deltas then.
 * This command was the one left returning `null`, so "Apply to Layout" was
 * undoable and invisible to VRESTORE, VDIFF and a shared drawing. Its delta is
 * the sheet's row, through `layoutRow`, with both fields stated explicitly on
 * each side (`null` = none, on purpose). No wire change: the fields exist.
 */
export class SetLayoutPageSetupCommand implements Command {
  readonly label = "Page setup";
  readonly detail?: string;
  private readonly before: { name: string | undefined; settings: PlotSettings | undefined };

  constructor(
    private readonly drawing: Drawing,
    private readonly id: string,
    private readonly after: { name?: string | undefined; settings?: PlotSettings | undefined },
  ) {
    const layout = drawing.layout(id);
    this.before = { name: layout?.pageSetup, settings: layout?.settings };
    this.detail = layout?.name;
  }

  do(): void {
    this.drawing.setLayoutIssue(this.id, this.after.name, this.after.settings);
  }

  undo(): void {
    this.drawing.setLayoutIssue(this.id, this.before.name, this.before.settings);
  }

  versionDelta(): CommandDelta | null {
    const now = this.drawing.layout(this.id);
    if (!now) return null;
    const side = (s: { name?: string | undefined; settings?: PlotSettings | undefined }) =>
      layoutRow(now, { pageSetup: s.name ?? null, settings: s.settings ?? null });
    return { before: [], after: [], tables: { before: [side(this.before)], after: [side(this.after)] } };
  }
}

/**
 * Put a named page setup in the drawing's library, or replace one.
 *
 * ⚠ The REPLACED one is kept so undo restores it rather than merely removing
 * the new one — saving over "Issue set" and pressing U must give back the
 * "Issue set" that was there, not leave a drawing with none.
 */
export class SavePageSetupCommand implements Command {
  readonly label = "Save page setup";
  readonly detail: string;
  private readonly before: readonly PlotSetup[];
  /**
   * The library as this leaves it — computed ONCE, so `do`, a redo and the
   * delta all agree about which row carries the DEFAULT flag.
   */
  private readonly after: readonly PlotSetup[];

  constructor(
    private readonly drawing: Drawing,
    setup: PlotSetup,
  ) {
    this.before = drawing.pageSetups().map((s) => ({ ...s }));
    this.detail = setup.name;
    /**
     * ⚠ **The FIRST preset a drawing gets becomes its DEFAULT** (decided
     * 2026-10-06: one is marked Default). A library of one with no default
     * would be a preset the drafter saved and new sheets ignore. Only when
     * the library was EMPTY: a drawing that already holds setups from before
     * defaults existed keeps "none" until somebody chooses.
     */
    const first = this.before.length === 0 && setup.default === undefined;
    this.after = withSavedSetup(this.before, first ? { ...setup, default: true } : setup);
  }

  do(): void {
    this.drawing.setPageSetups(this.after);
  }

  undo(): void {
    this.drawing.setPageSetups(this.before);
  }

  /**
   * §18.3's named-table half (decided 2026-08-12 — a WIRE change).
   *
   * ⚠⚠ **This returned `null`**, so saving a page setup was undoable and
   * invisible to the version log. A page setup decides what reaches PAPER for a
   * whole set — its paper, its scale, whether it re-sheets — so two drafters
   * issuing from one drawing could produce different paper with nothing in the
   * record to say why.
   *
   * ⚠ `before` carries the REPLACED row when there was one, so restoring past a
   * "save over" gives back the setup that was there rather than merely removing
   * the new one — the same thing `undo` above is careful about.
   */
  versionDelta(): CommandDelta {
    return setupListDelta(this.before, this.after);
  }
}

/**
 * The `pageSetup` rows that differ between two libraries — ⚠ EVERY one, not
 * just the row a command was about.
 *
 * ⚠⚠ **The DEFAULT flag lives on the rows** (decided 2026-10-06), so saving a
 * flagged setup or choosing a new default changes TWO rows: the one that gains
 * the flag and the one that loses it. A delta naming only the first would sync
 * a drawing with two defaults to every collaborator.
 */
function setupListDelta(before: readonly PlotSetup[], after: readonly PlotSetup[]): CommandDelta {
  const key = (s: PlotSetup) => s.name.trim().toLowerCase();
  const was = new Map(before.map((s) => [key(s), s]));
  const now = new Map(after.map((s) => [key(s), s]));
  const rowsBefore: TableRecord[] = [];
  const rowsAfter: TableRecord[] = [];
  for (const k of new Set([...was.keys(), ...now.keys()])) {
    const b = was.get(k);
    const a = now.get(k);
    if (b && a && JSON.stringify(b) === JSON.stringify(a)) continue;
    if (b) rowsBefore.push(tableRowOf("pageSetup", { ...b }));
    if (a) rowsAfter.push(tableRowOf("pageSetup", { ...a }));
  }
  return { before: [], after: [], tables: { before: rowsBefore, after: rowsAfter } };
}

/**
 * Make one preset the drawing's DEFAULT, or clear the default (added
 * 2026-10-06) — undoably, and on §18's log through the `pageSetup` rows it
 * changes (the one gaining the flag, the one losing it).
 */
export class SetDefaultPageSetupCommand implements Command {
  readonly label = "Default plot preset";
  readonly detail?: string;
  private readonly before: readonly PlotSetup[];
  private readonly after: readonly PlotSetup[];

  constructor(
    private readonly drawing: Drawing,
    /** ⚠ undefined clears the default; a name the library lacks changes nothing. */
    name: string | undefined,
  ) {
    this.before = drawing.pageSetups().map((s) => ({ ...s }));
    const known = name === undefined || findSetup(this.before, name) !== undefined;
    this.after = known ? markDefault(this.before, name) : this.before;
    this.detail = name;
  }

  do(): void {
    this.drawing.setPageSetups(this.after);
  }

  undo(): void {
    this.drawing.setPageSetups(this.before);
  }

  versionDelta(): CommandDelta {
    return setupListDelta(this.before, this.after);
  }
}

/**
 * Set the drawing's DEFAULT pen table, or clear it (added 2026-10-06).
 *
 * ⚠ `versionDelta` is NULL, and that is the TABLES' rule rather than a gap made
 * here: plot style tables have no §18 table kind, so a default naming one
 * would arrive at a collaborator naming a table they never received. The day
 * pen tables join the log, this joins it with them.
 */
export class SetDefaultPlotStyleTableCommand implements Command {
  readonly label = "Default pen table";
  readonly detail?: string;
  private readonly before: string | undefined;

  constructor(
    private readonly drawing: Drawing,
    private readonly name: string | undefined,
  ) {
    this.before = drawing.defaultPlotStyleTable;
    this.detail = name;
  }

  do(): void {
    this.drawing.setDefaultPlotStyleTable(this.name);
  }

  undo(): void {
    this.drawing.setDefaultPlotStyleTable(this.before);
  }

  versionDelta(): CommandDelta | null {
    return null;
  }
}

/**
 * Add a pen table, or replace the one of that name — named or colour — undoably.
 *
 * ⚠ `versionDelta` is null for `SetDefaultPlotStyleTableCommand`'s reason.
 * ⚠ Before 2026-10-06 `PLOTSTYLE New` and `Style` wrote the table straight,
 * so U could not take a new table back; they go through this now.
 */
export class PutPlotStyleTableCommand implements Command {
  readonly label = "Pen table";
  readonly detail: string;
  private readonly before: PenTable | undefined;

  constructor(
    private readonly drawing: Drawing,
    private readonly table: PenTable,
  ) {
    this.before = drawing.plotStyleTable(table.name);
    this.detail = table.name;
  }

  do(): void {
    this.drawing.addPlotStyleTable(this.table);
  }

  undo(): void {
    if (this.before) {
      this.drawing.addPlotStyleTable(this.before);
      return;
    }
    this.drawing.setPlotStyleTables(
      this.drawing.plotStyleTables().filter((tbl) => tbl.name !== this.table.name),
    );
  }

  versionDelta(): CommandDelta | null {
    return null;
  }
}

/**
 * Forget a named page setup.
 *
 * ⚠⚠ **Deleting one LETS GO of every sheet that pointed at it**, so undo has to
 * put those back as well — a restored setup that no sheet issues under is not
 * the state that was undone. The whole layout table's pointers are captured,
 * which is cheap and cannot miss one.
 */
export class DeletePageSetupCommand implements Command {
  readonly label = "Forget page setup";
  readonly detail: string;
  private readonly before: readonly PlotSetup[];
  private readonly pointers: readonly { id: string; name: string | undefined }[];

  constructor(
    private readonly drawing: Drawing,
    private readonly name: string,
  ) {
    this.before = drawing.pageSetups().map((s) => ({ ...s }));
    this.pointers = drawing.layouts().map((l) => ({ id: l.id, name: l.pageSetup }));
    this.detail = name;
  }

  do(): void {
    this.drawing.deletePageSetup(this.name);
  }

  undo(): void {
    this.drawing.setPageSetups(this.before);
    for (const p of this.pointers) {
      const layout = this.drawing.layout(p.id);
      if (layout) layout.pageSetup = p.name;
    }
  }

  /**
   * §18.3's named-table half (decided 2026-08-12 — a WIRE change).
   *
   * ⚠⚠ **The SHEETS travel with it.** Deleting a setup lets go of every sheet
   * that pointed at it — `undo` above puts those pointers back for exactly that
   * reason — so a delta recording only the setup's removal would arrive at a
   * collaborator as a drawing whose sheets still name a setup that is gone.
   * That is the half-applied state `RenameLayerCommand` is one command to
   * avoid, and the same argument applies here.
   *
   * ⚠ The row in `before` and absent from `after` is what `applyKind` reads as
   * "remove this", which is the shape a deletion has in this log.
   */
  versionDelta(): CommandDelta {
    const gone = this.before.find((s) => s.name.toLowerCase() === this.name.toLowerCase());
    const orphaned = this.pointers.filter(
      (p) => p.name && p.name.toLowerCase() === this.name.toLowerCase(),
    );
    // ⚠ Through `layoutRow`, the one producer — a fourth hand-built copy of a
    // sheet's row is how the fifth ends up missing a field, and with `absent
    // means cleared` in force a missing field now DELETES something.
    const sheet = (id: string) => this.drawing.layout(id)!;
    return {
      before: [],
      after: [],
      tables: {
        before: [
          ...(gone ? [tableRowOf("pageSetup", { ...gone })] : []),
          // `do()` has already cleared the pointers, so the BEFORE row has to
          // name the setup explicitly rather than read it off the layout.
          ...orphaned.map((p) => layoutRow(sheet(p.id), { pageSetup: p.name })),
        ],
        // `null` — cleared on purpose, which is exactly what this command did.
        after: orphaned.map((p) => layoutRow(sheet(p.id), { pageSetup: null })),
      },
    };
  }
}

/** Why this sheet cannot be renamed to that, or null. */
export function layoutRenameRefusal(
  drawing: Drawing,
  id: string,
  to: string,
): string | null {
  const name = to.trim();
  if (!name) return t("layout.validate.sheetNeedsName");
  const clash = drawing.layoutByName(name);
  // Case-insensitively, as every other named-table lookup in the app is (§2.1) —
  // and `layoutByName` is what `addLayout` collides on, so anything this allows
  // through must be a name that table will accept.
  if (clash && clash.id !== id) return t("layout.validate.sheetNameTaken", { name: clash.name });
  return null;
}

export class ReorderLayoutCommand implements Command {
  readonly label = "Reorder sheet";
  readonly detail: string;
  private fromIndex = -1;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: string,
    private readonly toIndex: number,
  ) {
    this.detail = drawing.layout(id)?.name ?? id;
  }

  do(): void {
    this.fromIndex = this.drawing.layoutIndex(this.id);
    if (this.fromIndex >= 0) this.drawing.reorderLayout(this.id, this.toIndex);
  }

  undo(): void {
    if (this.fromIndex >= 0) this.drawing.reorderLayout(this.id, this.fromIndex);
  }
}

export class BatchRenameLayoutsCommand implements Command {
  readonly label = "Renumber sheets";
  readonly detail: string;
  private applied: { id: string; from: string; to: string }[] = [];

  constructor(
    private readonly drawing: Drawing,
    private readonly entries: readonly { readonly id: string; readonly to: string }[],
  ) {
    this.detail = String(entries.length);
  }

  do(): void {
    this.applied = [];
    for (const e of this.entries) {
      const l = this.drawing.layout(e.id);
      if (!l || l.name === e.to) continue;
      this.applied.push({ id: l.id, from: l.name, to: e.to });
      this.drawing.renameLayout(l.id, e.to);
    }
  }

  undo(): void {
    for (const a of this.applied) {
      this.drawing.renameLayout(a.id, a.from);
    }
  }

  versionDelta(): CommandDelta {
    const rows = (pick: "from" | "to"): TableRecord[] => {
      const out: TableRecord[] = [];
      for (const a of this.applied) {
        const l = this.drawing.layout(a.id);
        if (!l) continue;
        out.push({
          ...tableRowOf("layout", {
            id: l.id,
            name: a[pick],
            paper: { ...l.paper },
            ...(l.plotStyleTable !== undefined ? { plotStyleTable: l.plotStyleTable } : {}),
            ...(l.pageSetup !== undefined ? { pageSetup: l.pageSetup } : {}),
            ...(l.settings !== undefined ? { settings: JSON.parse(JSON.stringify(l.settings)) } : {}),
          }),
          ref: l.id,
        });
      }
      return out;
    };
    return {
      before: [],
      after: [],
      tables: {
        before: rows("from"),
        after: rows("to"),
      },
    };
  }
}

export class DuplicateLayoutCommand implements Command {
  readonly label = "Duplicate sheet";
  readonly detail: string;
  private created: Layout | null = null;
  private prevActive: string | null = null;

  constructor(
    private readonly drawing: Drawing,
    private readonly sourceId: string,
    private readonly newName: string,
  ) {
    this.detail = newName;
  }

  get made(): Layout | null {
    return this.created;
  }

  do(): void {
    this.prevActive = this.drawing.activeSpace;
    if (this.created) {
      this.drawing.restoreLayout(this.created);
      this.drawing.setActiveSpace(this.created.id);
      return;
    }
    const src = this.drawing.layout(this.sourceId);
    if (!src) return;
    const copy = this.drawing.addLayout(this.newName, { ...src.paper });
    if (src.pageSetup !== undefined) copy.pageSetup = src.pageSetup;
    if (src.plotStyleTable !== undefined) copy.plotStyleTable = src.plotStyleTable;
    if (src.settings !== undefined) copy.settings = JSON.parse(JSON.stringify(src.settings));
    const cloned = [...src.space.all()].map((ent) => ({
      ...JSON.parse(JSON.stringify(ent)),
      id: this.drawing.nextId(),
    }));
    for (const e of cloned) copy.space.put(e);
    this.created = copy;
    this.drawing.setActiveSpace(copy.id);
  }

  undo(): void {
    if (!this.created) return;
    this.drawing.deleteLayout(this.created.id);
    if (this.prevActive) this.drawing.setActiveSpace(this.prevActive);
  }
}
