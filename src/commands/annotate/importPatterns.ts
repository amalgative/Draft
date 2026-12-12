import { parsePat, type PatIssue } from "../../engine/hatch/patParse";
import type { DrawingPattern } from "../../engine/hatch/pattern";
import { unitScaleFactor, type BaseUnit } from "../../engine/units/units";

/** What an import did, for the command that echoes it. */
export interface PatternImport {
  /** Added to the drawing, in its own units. */
  readonly added: DrawingPattern[];
  /**
   * Names the file defines that the drawing ALREADY carried, and kept.
   *
   * ⛔ **First wins, and the collision is REPORTED, never merged.** The
   * ruling: the drawing's own copy is what was drawn, so an import cannot
   * silently redefine a pattern already in use — a wall hatched yesterday must
   * not change because someone loaded a newer `office.pat` today. Naming them
   * is what lets a drafter decide.
   */
  readonly kept: string[];
  /** Lines the parser could not use, with their line numbers. */
  readonly issues: PatIssue[];
}

/**
 * Read a `.pat` file into a drawing's own pattern table.
 *
 * ⛔⛔ **`fileUnit` IS REQUIRED AND CANNOT BE INFERRED.** `acad.pat` is authored
 * in inches and `acadiso.pat` in millimetres, and **nothing inside either file
 * says which** — the reference application decides from which file it loaded. So
 * the caller has to know, and making it a parameter puts that question where it
 * can be answered (a prompt, a filename, a setting) instead of guessed at here.
 *
 * ⚠⚠ **This is the sharp edge of the user-library question, not a detail.** A
 * library shared between an inch drawing and a millimetre one needs a unit the
 * source file never stated; per-drawing import sidesteps it by converting once,
 * at the moment somebody knows the answer.
 *
 * ⚠ Converted into the drawing's own space on the way in, so the stored numbers
 * sit in the same space as its coordinates and nothing downstream has to ask
 * again. Coordinates here are unit-agnostic (spec §3.1) — `drawingUnit` is what
 * the drawing DISPLAYS them as, which is the only sense in which a `.pat` file's
 * inches can be matched to them.
 */
export function importPatterns(
  text: string,
  opts: {
    /** The flavour the FILE is authored in. `acad.pat` = inches. */
    readonly fileUnit: BaseUnit;
    /**
     * What the drawing states its coordinates in.
     *
     * ⚠⚠ **Read at IMPORT, which is a moment somebody knows the answer — not at
     * render, which would be unsound.** `importFormats.ts:357` already reads
     * `useSettingsStore.getState().units.baseUnit` for exactly this comparison,
     * so this follows an established seam rather than opening one.
     *
     * ⛔ The distinction matters and I got it wrong once in each direction. Units
     * are a DISPLAY setting over unit-agnostic coordinates (spec §3.1), so
     * deriving *rendered* geometry from them would let a drafter's readout change
     * their drawing — which is why the shipped library is scaled by a STORED
     * `Drawing.patternUnitScale` instead. **A one-off conversion at import is
     * the opposite case**: the numbers are converted once and stored, so nothing
     * downstream depends on the setting again.
     *
     * ⚠ And it is one exact division rather than two composed factors:
     * `unitScaleFactor("inches", "inches")` is exactly 1, where
     * mm-and-back would be 1.0000000000000002 — the same trap as
     * `swatchScaleFor`'s reference pair.
     */
    readonly drawingUnit: BaseUnit;
    /** Names the drawing already carries; these are kept, not replaced. */
    readonly existing: readonly string[];
  },
): PatternImport {
  const { patterns, issues } = parsePat(text);
  // ⚠ `?? 1` is the `unitless` case, where there is no conversion to be had and
  // leaving the author's numbers alone is the honest answer.
  const k = unitScaleFactor(opts.fileUnit, opts.drawingUnit) ?? 1;

  const taken = new Set(opts.existing.map((n) => n.trim().toLowerCase()));
  const added: DrawingPattern[] = [];
  const kept: string[] = [];

  for (const p of patterns) {
    const key = p.name.trim().toLowerCase();
    if (taken.has(key)) {
      kept.push(p.name);
      continue;
    }
    taken.add(key);
    added.push({
      name: p.name,
      // ⚠ The author's prose, verbatim and untranslated — it is in whatever
      // language the firm that wrote the file used.
      description: p.description.kind === "text" ? p.description.text : "",
      lines: p.lines.map((f) => ({
        angle: f.angle,
        // ⚠ Every LENGTH scales and the ANGLE does not. A unit change is a
        // similarity transform: it moves distances and leaves directions alone.
        origin: { x: f.origin.x * k, y: f.origin.y * k },
        deltaX: f.deltaX * k,
        deltaY: f.deltaY * k,
        dashes: f.dashes.map((d) => d * k),
      })),
    });
  }

  return { added, kept, issues };
}
