import type { Command, CommandDelta } from "./history";
import type { Drawing } from "../scene/drawing";
import type { DimStyle, DimStyleId } from "../scene/dimStyle";
import { tableRowOf, type TableRecord } from "../version/versionLog";

/** A dimStyle row as §18.3's log records it. The identity rule lives in `tableRowOf`. */
const styleRow = (x: DimStyle): TableRecord => tableRowOf("dimStyle", { ...x });

/**
 * Does the table actually hold this id?
 *
 * ⚠⚠ **`Drawing.dimStyle()` NEVER returns undefined** — `StyleTable.get` falls back
 * to the default entry, then to a fresh one. So a `!after` guard is dead code, and a
 * command that trusted it would record an edit to the DEFAULT style whenever it was
 * handed an id the table has never held. Membership has to be asked separately.
 */
const holds = (rows: readonly { id: string }[], id: string): boolean =>
  rows.some((r) => r.id === id);

/** The version-log contribution of a step that only touched this table. */
const tablesOnly = (before: TableRecord[], after: TableRecord[]): CommandDelta => ({
  before: [],
  after: [],
  tables: { before, after },
});

/**
 * Undoable dimension-style mutations (spec.md §8.3).
 *
 * The same argument as layers and text styles: editing a style re-renders every
 * dimension referencing it, so a wrong arrow size or text height changes the
 * whole drawing at once and has to be reachable by Ctrl+Z.
 */

export class AddDimStyleCommand implements Command {
  readonly label = "New dimension style";
  readonly detail?: string;

  constructor(
    private readonly drawing: Drawing,
    private readonly style: DimStyle,
  ) {
    this.detail = style.name;
  }

  private added = false;

  do(): void {
    const before = holds(this.drawing.dimStyles(), this.style.id);
    this.drawing.addDimStyle(this.style);
    this.added = !before && holds(this.drawing.dimStyles(), this.style.id);
  }

  undo(): void {
    this.drawing.deleteDimStyle(this.style.id);
  }

  /**
   * ⚠ **Null when the add was REFUSED.** `StyleTable.add` returns false for an id
   * already taken rather than throwing, so a command that reported the addition
   * regardless would put a style into the drawing's history that was never created.
   * Same rule as a refused layer delete.
   */
  versionDelta(): CommandDelta | null {
    if (!this.added) return null;
    return tablesOnly([], [styleRow(this.style)]);
  }
}

export class UpdateDimStyleCommand implements Command {
  readonly label: string;
  readonly detail?: string;
  /** Only the patched keys, so undo cannot clobber an unrelated later change. */
  private readonly before: Partial<Omit<DimStyle, "id">>;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: DimStyleId,
    private readonly patch: Partial<Omit<DimStyle, "id">>,
    label = "Dimension style",
  ) {
    this.label = label;
    const current = drawing.dimStyle(id);
    this.detail = current.name;
    const before: Record<string, unknown> = {};
    for (const key of Object.keys(patch)) {
      before[key] = (current as unknown as Record<string, unknown>)[key];
    }
    this.before = before as Partial<Omit<DimStyle, "id">>;
  }

  do(): void {
    this.drawing.updateDimStyle(this.id, this.patch);
  }

  undo(): void {
    this.drawing.updateDimStyle(this.id, this.before);
  }

  /**
   * ⚠ **The AFTER state is read from the DRAWING, never rebuilt from the patch** —
   * `UpdateLayerCommand` carries the full reasoning.
   *
   * ⚠⚠ **Membership is asked SEPARATELY, because `dimStyle()` cannot say no.** It
   * resolves an unknown id to the default entry, so without this the command would
   * record an edit to the default style every time it was handed an id that is not
   * in the table — a change to a row nobody touched.
   */
  versionDelta(): CommandDelta | null {
    if (!holds(this.drawing.dimStyles(), this.id)) return null;
    const after = this.drawing.dimStyle(this.id);
    const before = { ...after, ...this.before } as DimStyle;
    return tablesOnly([styleRow(before)], [styleRow(after)]);
  }
}
