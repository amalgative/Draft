import type { Command, CommandDelta } from "./history";
import type { Drawing } from "../scene/drawing";
import type { TextStyle, TextStyleId } from "../scene/textStyle";
import { tableRowOf, type TableRecord } from "../version/versionLog";

/** A textStyle row as §18.3's log records it. The identity rule lives in `tableRowOf`. */
const styleRow = (x: TextStyle): TableRecord => tableRowOf("textStyle", { ...x });

/**
 * Does the table actually hold this id?
 *
 * ⚠⚠ **`Drawing.textStyle()` NEVER returns undefined** — `StyleTable.get` falls back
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
 * Undoable text-style mutations (spec.md §8.2).
 *
 * The same argument as layers: editing a style restyles every entity referencing
 * it, so a wrong font or height changes the whole drawing at once. Anything with
 * that reach has to be reachable by Ctrl+Z.
 */

export class AddTextStyleCommand implements Command {
  readonly label = "New text style";
  readonly detail?: string;

  constructor(
    private readonly drawing: Drawing,
    private readonly style: TextStyle,
  ) {
    this.detail = style.name;
  }

  private added = false;

  do(): void {
    const before = holds(this.drawing.textStyles(), this.style.id);
    this.drawing.addTextStyle(this.style);
    this.added = !before && holds(this.drawing.textStyles(), this.style.id);
  }

  undo(): void {
    this.drawing.deleteTextStyle(this.style.id);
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

export class UpdateTextStyleCommand implements Command {
  readonly label: string;
  readonly detail?: string;
  /** Only the patched keys, so undo cannot clobber an unrelated later change. */
  private readonly before: Partial<Omit<TextStyle, "id">>;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: TextStyleId,
    private readonly patch: Partial<Omit<TextStyle, "id">>,
    label = "Text style",
  ) {
    this.label = label;
    const current = drawing.textStyle(id);
    this.detail = current.name;
    const before: Record<string, unknown> = {};
    for (const key of Object.keys(patch)) {
      before[key] = (current as unknown as Record<string, unknown>)[key];
    }
    this.before = before as Partial<Omit<TextStyle, "id">>;
  }

  do(): void {
    this.drawing.updateTextStyle(this.id, this.patch);
  }

  undo(): void {
    this.drawing.updateTextStyle(this.id, this.before);
  }

  /**
   * ⚠ **The AFTER state is read from the DRAWING, never rebuilt from the patch** —
   * `UpdateLayerCommand` carries the full reasoning.
   *
   * ⚠⚠ **Membership is asked SEPARATELY, because `textStyle()` cannot say no.** It
   * resolves an unknown id to the default entry, so without this the command would
   * record an edit to the default style every time it was handed an id that is not
   * in the table — a change to a row nobody touched.
   */
  versionDelta(): CommandDelta | null {
    if (!holds(this.drawing.textStyles(), this.id)) return null;
    const after = this.drawing.textStyle(this.id);
    const before = { ...after, ...this.before } as TextStyle;
    return tablesOnly([styleRow(before)], [styleRow(after)]);
  }
}
