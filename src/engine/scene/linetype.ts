import type { StringKey } from "../../i18n/catalog";

/**
 * Linetypes (spec.md §7.2) and lineweights (spec.md §7.3).
 *
 * A linetype pattern is the CAD/`.lin` convention: positive numbers are pen-down
 * dashes, negative numbers are pen-up gaps, and zero is a dot. Lengths are in
 * DRAWING UNITS at LTSCALE 1, so the pattern scales with the model — which is why
 * the renderer multiplies by the camera scale rather than using fixed pixels.
 */
export interface Linetype {
  /**
   * ⚠ The typed NAME — `Dashed`, `Center` — matching the conventional `acad.lin`. It is
   * what a drafter enters at `LINETYPE` and what a layer stores, so it is
   * identity and is never translated.
   */
  name: string;
  /**
   * ⚠⚠ **What a drafter READS in `LINETYPE`'s table, and a KEY since 2026-08-26.**
   * `styleCommands.ts` echoes it, so this file is a producer of drafter-facing
   * prose OUTSIDE the directory that echoes it — the seventh such case in five
   * slices.
   *
   * ⚠ The ASCII art (`__ __ __`) is a PICTURE of the dash pattern and survives
   * translation unchanged; only the leading word moves. So a French table reads
   * `Dashed       Tirets __ __ __` — canonical name, translated description.
   */
  descriptionKey: StringKey;
  /** Dash / gap / dot sequence. Empty means solid. */
  pattern: number[];
}

/**
 * The standard set, matching the conventional `acad.lin` names and proportions so a
 * drafter's expectations transfer (spec.md familiarity principle). Importing real
 * `.lin` files is a separate job — see spec.md §0.1.
 */
export const STANDARD_LINETYPES: Linetype[] = [
  { name: "Continuous", descriptionKey: "linetype.continuous", pattern: [] },
  { name: "Dashed", descriptionKey: "linetype.dashed", pattern: [0.5, -0.25] },
  { name: "Hidden", descriptionKey: "linetype.hidden", pattern: [0.25, -0.125] },
  { name: "Dot", descriptionKey: "linetype.dot", pattern: [0, -0.25] },
  { name: "Center", descriptionKey: "linetype.center", pattern: [1.25, -0.25, 0.25, -0.25] },
  { name: "DashDot", descriptionKey: "linetype.dashDot", pattern: [0.5, -0.25, 0, -0.25] },
  {
    name: "Phantom",
    descriptionKey: "linetype.phantom",
    pattern: [1.25, -0.25, 0.25, -0.25, 0.25, -0.25],
  },
  {
    name: "Divide",
    descriptionKey: "linetype.divide",
    pattern: [0.5, -0.25, 0, -0.25, 0, -0.25],
  },
  /**
   * ⛔⛔ **THE HALF-SCALE FAMILY (requested 2026-09-09: make the other line
   * types) — AND EVERY PATTERN HERE IS MEASURED, NOT SCALED.**
   *
   * A DWG's layers name these constantly: `basement.dwg` carries **52 of 108
   * layers** on `HIDDEN2`, `HIDDEN4`, `CENTER2` or `PHANTOM2`, and another real
   * drawing **295 of 558**. Draft read the names faithfully and drew every one
   * SOLID, because it had never heard of them.
   *
   * ⚠⚠ **THE OBVIOUS RULE IS WRONG AND THE CORPUS CAUGHT IT.** "A `2` variant is
   * the base halved" holds for `Hidden2` and `Phantom2` — and **`Center2` is
   * `0.75` where halving gives `0.625`.** Both real DXF exports agree on
   * `.75`, independently. *Had these been derived from the rule instead of read
   * out of the files, `Center2` would have shipped wrong and looked right.*
   *
   * ⚠ So every number below is lifted from the `LTYPE` table of a real drawing,
   * confirmed identical across two files from different projects.
   * `linetypeCorpus.test.ts` re-reads them from the corpus and fails if they
   * drift.
   *
   * ⚠ `Hidden4` is NOT in the reference application's shipped `acad.lin`. It is an office
   * convention — quarter-scale hidden — and it is here because **both** corpus
   * drawings define it with the same pattern, which is two witnesses rather than
   * a guess. Named as they name it.
   */
  { name: "Hidden2", descriptionKey: "linetype.hidden2", pattern: [0.125, -0.0625] },
  { name: "Hidden4", descriptionKey: "linetype.hidden4", pattern: [0.0625, -0.03125] },
  {
    name: "Center2",
    descriptionKey: "linetype.center2",
    // ⚠ 0.75, not 0.625. See the note above — this is the one that breaks the rule.
    pattern: [0.75, -0.125, 0.125, -0.125],
  },
  {
    name: "Phantom2",
    descriptionKey: "linetype.phantom2",
    pattern: [0.625, -0.125, 0.125, -0.125, 0.125, -0.125],
  },
];

const BY_NAME = new Map(STANDARD_LINETYPES.map((l) => [l.name.toLowerCase(), l]));

/** Look up a linetype by name, case-insensitively. Unknown names read as solid. */
/**
 * ⛔⛔ **DO NOT GIVE THIS FUNCTION A DRAWING'S LINETYPES THROUGH A MODULE-LEVEL
 * REGISTRY.** Scoped and dated 2026-09-10, because it is the obvious shortcut
 * and it is wrong here.
 *
 * A drawing may define linetypes of its own — `GAS_LINE`, `Sewer-Existing-008`,
 * `ACAD_ISO07W100` — and resolving them needs a PER-DRAWING table. The cheap
 * way is a module-level map the importer writes into, and it is unsound:
 * **Draft is multi-document.** One drawing's `GAS_LINE` would resolve inside
 * another drawing that never defined it, and the answer would depend on which
 * file was opened last. A defect of that shape does not fail a test; it fails a
 * drafter with two files open.
 *
 * ⚠ The sound version passes the table down — which is why supporting them
 * costs six areas rather than two: both importers, this file, `appearance.ts`
 * (its `linetypeByName(name) ?? SOLID` is the single resolution point for
 * rendering), `plotStyle.ts`, `drawing.ts`'s `StyleTable`, `amdr.ts`'s schema
 * and `adoptFrom`, and `export/dxf.ts`. That is a feature, and it was declined
 * under the freeze that began 2026-09-07.
 *
 * ⚠⚠ **And the honest payoff, so it is not re-proposed on an inflated number:
 * ONE linetype in the corpus we can test against** — `basement_v1.dxf`'s
 * `ACAD_ISO07W100`, `[0, -3]`. The ISO family is fifteen and no other member is
 * in any file we hold. Every drawing-local linetype in `6200-004 GUEST ROOM` is
 * a COMPLEX one carrying text, which a `pattern: number[]` cannot hold at all.
 *
 * ⚠ What was built instead is the REFUSAL: both importers count what a drawing
 * names and Draft lacks, and the import says so — `fileImport.echo.linetypeUndefined`
 * and `.linetypeComplex`.
 */
export const linetypeByName = (name: string): Linetype | undefined => {
  const want = name.trim().toLowerCase();
  const exact = BY_NAME.get(want);
  if (exact) return exact;
  /**
   * ⛔⛔ **AN XREF-DEPENDENT LINETYPE IS `XREFNAME|HIDDEN2`**, and until
   * 2026-09-09 none of them resolved. Measured on a real drawing: **295 of its
   * 558 layers name a non-continuous linetype and only 49 drew dashed**, because
   * the other 246 are qualified — `X-4000-001 MASONRY|HIDDEN2`,
   * `X-A200-PLAN-FENWICK|HIDDEN4`. The reference application qualifies everything a
   * referenced drawing brings, so a plan with three xrefs has three names for one dash
   * pattern.
   *
   * ⚠ The qualifier is PROVENANCE, not identity: the pattern belongs to the part
   * after the bar. Draft has no xref-qualified linetype concept, so resolving to
   * the base is what a drafter sees in the reference application too.
   *
   * ⚠⚠ **A FALLBACK, deliberately — the exact name is tried FIRST.** A drawing
   * that genuinely defines a linetype containing a bar keeps it, and this cannot
   * shadow a real name. *A rule that fires before the exact match is a rule that
   * renames things.*
   */
  const bar = want.lastIndexOf("|");
  return bar >= 0 ? BY_NAME.get(want.slice(bar + 1)) : undefined;
};

/**
 * Convert a CAD pattern to a Canvas `setLineDash` array, in SCREEN pixels.
 *
 * Three things this has to handle that the raw pattern does not express:
 *
 * 1. Canvas takes only positive lengths, alternating on/off. Gaps are stored
 *    negative, so they are absolute-valued and the alternation carries the meaning.
 * 2. A DOT has zero length. Canvas draws nothing for a zero-length dash, so it
 *    becomes a hairline that the round line cap renders as a dot — which is what a
 *    dot linetype is.
 * 3. An ODD-length result would make Canvas alternate on/off out of phase on each
 *    repeat, so the pattern is doubled to keep it in step.
 */
export function dashArrayFor(
  pattern: readonly number[],
  /** Combined LTSCALE × entity scale. */
  scaleFactor: number,
  /** World units to OUTPUT units — screen pixels, or 1 when the caller scales later. */
  pixelsPerUnit: number,
  /**
   * The shortest whole pattern that can still read, in the caller's OUTPUT
   * units. One screen pixel by default, which is what the monitor means.
   *
   * ⚠⚠ **A PARAMETER because the plotter was measuring it in the wrong unit,
   * and this is the second time that has happened in this pipeline.** The guard
   * below is a visibility test, and the plot passes `pixelsPerUnit: 1` because
   * it scales to paper further down — so "under one" was reading as one DRAWING
   * UNIT. `Dashed` totals 0.75, `Hidden` 0.375 and `Dot` 0.26, so all three fell
   * through it and **plotted solid while the screen showed them dashed**: a
   * drafter's hidden edges became indistinguishable from visible ones on paper.
   *
   * ⚠ `PLOT_CURVE_TOLERANCE_POINTS` exists because the curve tolerance had the
   * identical bug — a quarter of a PAPER unit, so a circle facetted differently
   * in inches and in millimetres. The lesson was written down and the argument
   * next to it kept the bug: **a threshold about what the eye can see has to be
   * expressed in the medium's own physical unit**, and the caller is the only
   * one that knows what that is.
   */
  minVisible = 1,
): number[] {
  if (!pattern.length) return [];
  const unit = scaleFactor * pixelsPerUnit;
  if (!(unit > 0)) return [];

  const out = pattern.map((v) => {
    const px = Math.abs(v) * unit;
    // A dot: give it just enough length for the round cap to paint.
    return v === 0 ? 0.01 : px;
  });

  // Degenerate: the whole pattern is too small to read, so dashes would be
  // invisible and the line would look blank. Fall back to solid (spec.md §7.2's
  // degenerate rule).
  const total = out.reduce((a, b) => a + b, 0);
  if (total < minVisible) return [];

  return out.length % 2 === 0 ? out : [...out, ...out];
}

/** Total pattern length in drawing units, for the degenerate-length check. */
export const patternLength = (pattern: readonly number[]): number =>
  pattern.reduce((sum, v) => sum + Math.abs(v), 0);

/**
 * The standard lineweights, in millimetres (spec.md §7.3).
 *
 * These are physical pen widths, not arbitrary pixel values, which is what makes a
 * plotted drawing match the one on screen.
 */
export const STANDARD_LINEWEIGHTS: readonly number[] = [
  0, 0.05, 0.09, 0.13, 0.15, 0.18, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.53, 0.6, 0.7, 0.8, 0.9, 1.0,
  1.06, 1.2, 1.4, 1.58, 2.0, 2.11,
];

/** Pixels per millimetre for on-screen lineweight display. */
const PX_PER_MM = 96 / 25.4;

/**
 * Lineweight in millimetres → screen pixels.
 *
 * SCREEN-SPACE, deliberately: a 0.5 mm lineweight keeps the same apparent
 * thickness at every zoom (spec.md §7.3). Contrast a polyline's global width,
 * which is world-space and does scale. Conflating the two is the classic
 * lineweight bug — thick lines that balloon when you zoom in.
 *
 * A 0.00 mm weight means "thinnest the device can render", which on screen is one
 * pixel — NOT invisible.
 */
export function lineweightToPixels(mm: number, display: boolean): number {
  if (!display) return 1; // LWT off: everything draws hairline for crisp drafting
  if (!(mm > 0)) return 1; // 0.00 mm = thinnest renderable
  return Math.max(1, mm * PX_PER_MM);
}

/** Nearest standard lineweight to an arbitrary millimetre value. */
export function nearestLineweight(mm: number): number {
  let best = STANDARD_LINEWEIGHTS[0];
  let bestGap = Infinity;
  for (const w of STANDARD_LINEWEIGHTS) {
    const gap = Math.abs(w - mm);
    if (gap < bestGap) {
      bestGap = gap;
      best = w;
    }
  }
  return best;
}
