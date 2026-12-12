import { Layout } from "../../engine/scene/layout";
import { sheetMargins, sheetPenTable } from "../../engine/scene/plotPresets";
import type { Drawing } from "../../engine/scene/drawing";
import type { PlotJob } from "./plotJob";

/**
 * ⚠⚠ **THE ONE ANSWER TO "HAS THE PLOT CHANGED?"** — the live preview's
 * redraw key (decided 2026-10-07: it redraws as ANY setting changes, with no
 * refresh step).
 *
 * The sheet dialog's old key was a hand-written list of nine fields, and it
 * had already forgotten one: choosing a PEN TABLE changed every colour and
 * weight on the paper while the picture stayed exactly as it was, and editing a
 * table's contents did the same. A list of what matters is a list that the next
 * setting is missing from.
 *
 * ⚠⚠ **So this serialises the WHOLE `PlotJob` rather than naming its fields.**
 * The job is the very object `composePlot` writes from, so a field added to it
 * moves this string with no edit here — `plotFingerprint.test.ts` mutates every
 * leaf of a fully-populated job and requires each one to move it. Beside the job
 * it carries what the composer reads from the DRAWING rather than from the
 * dialog: the drawing's edit counter, the sheet's own size and settings, and
 * the resolved pen table's and margins' CONTENTS, so a table edited in place
 * redraws too.
 *
 * ⚠ It is a string compared for equality, never parsed and never shown.
 */
export interface PlotFingerprintInput {
  readonly drawing: Drawing;
  /** The sheet the preview composes — a real one, or model space's built sheet. */
  readonly layout: Layout;
  readonly job: PlotJob;
  /** The drawing's base unit — the points per paper unit the composer uses. */
  readonly baseUnit: string;
  /**
   * Anything else the output depends on that neither the job nor the sheet
   * carries — model space's area choice, or the printer border a fit keeps.
   * Serialised the same way, so it needs no list either.
   */
  readonly also?: unknown;
}

export function plotFingerprint(input: PlotFingerprintInput): string {
  const { drawing, layout } = input;
  const sheets = new Set<Layout>(drawing.layouts());
  return stableText(
    {
      // ⚠ `editCount`, not `modified`: it moves on EVERY change, saved or not,
      // and a selection repaint does not move it (`Drawing.repaint`).
      drawing: [drawing.id, drawing.editCount],
      sheet: layout,
      // ⚠ The CONTENTS of what the composer resolves, not their names: a table
      // re-filled under the same name plots differently and must redraw.
      penTable: sheetPenTable(drawing, layout).table ?? null,
      margins: sheetMargins(drawing, layout) ?? null,
      unit: input.baseUnit,
      job: input.job,
      also: input.also ?? null,
    },
    (l) => sheets.has(l),
  );
}

/**
 * A deterministic text for a value: object keys SORTED, absent fields dropped
 * (`undefined` is what the composer reads as absent too), and a sheet written
 * as its own answers rather than as its entities.
 *
 * ⚠ Not `JSON.stringify`: that keeps insertion order, so two equal jobs built
 * in a different order would read as a change and redraw for nothing; and it
 * writes `NaN` and `Infinity` as `null`, so a half-typed scale and an absent one
 * would read the same.
 *
 * ⚠⚠ A sheet's ENTITIES are left to `editCount` — every edit to them goes
 * through `notify` — except a sheet that is NOT in the drawing (model space's
 * built sheet), whose viewports are the plot and are written out.
 */
export function stableText(value: unknown, inDrawing?: (l: Layout) => boolean): string {
  const seen = new Set<unknown>();
  const walk = (v: unknown): string => {
    if (v === undefined) return "u";
    if (v === null) return "n";
    switch (typeof v) {
      case "number":
        return Object.is(v, -0) ? "0" : String(v);
      case "string":
        return JSON.stringify(v);
      case "boolean":
        return v ? "T" : "F";
      case "bigint":
        return `${v}n`;
      case "function":
      case "symbol":
        // ⚠ A behaviour is not an answer. A job that carried one would redraw
        // on nothing and miss what the function decides, so it is refused.
        throw new Error("plotFingerprint: a function is not a plot setting");
    }
    if (seen.has(v)) throw new Error("plotFingerprint: a cycle is not a plot setting");
    seen.add(v);
    let out: string;
    if (v instanceof Layout) {
      // ⚠ EVERY own field but the entity store — the paper, the settings, the
      // pen table's name, and a model sheet's annotation scale and view
      // centres — so a field a later session adds to a sheet is in here too.
      const own: Record<string, unknown> = {};
      for (const k of Object.keys(v)) if (k !== "space") own[k] = (v as unknown as Record<string, unknown>)[k];
      if (!(inDrawing && inDrawing(v))) own.entities = [...v.space.all()];
      out = `L${walk(own)}`;
    } else if (Array.isArray(v)) {
      out = `[${v.map(walk).join(",")}]`;
    } else if (v instanceof Map) {
      const entries = [...v.entries()].sort(([a], [b]) => (String(a) < String(b) ? -1 : 1));
      out = "M" + walk(entries);
    } else if (v instanceof Set) {
      out = "S" + walk([...v].map(walk).sort());
    } else if (ArrayBuffer.isView(v)) {
      out = "B" + walk(Array.from(v as unknown as ArrayLike<number>));
    } else {
      const rec = v as Record<string, unknown>;
      const keys = Object.keys(rec)
        .filter((k) => rec[k] !== undefined)
        .sort();
      out = `{${keys.map((k) => `${JSON.stringify(k)}:${walk(rec[k])}`).join(",")}}`;
    }
    seen.delete(v);
    return out;
  };
  return walk(value);
}
