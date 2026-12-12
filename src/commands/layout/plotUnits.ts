import { POINTS_PER_INCH } from "../../engine/export/plotSheet";

/**
 * How many POINTS one paper unit is, for the drawing's base unit.
 *
 * ⚠ **The PREVIEW reads this too**, and must. It decides the sheet's physical
 * size, which is what a lineweight in millimetres and §13.1a's "too small to
 * plot" threshold are measured against — a preview computing it differently
 * would show different ink from the file.
 *
 * ⚠ Its own module (2026-10-07) so `plotJob.ts` can read it without importing
 * `writePlot.ts`, which imports `plotJob.ts`. `writePlot` re-exports it, so
 * every existing caller is unchanged.
 */
export function pointsPerPaperUnit(baseUnit: string): number {
  return baseUnit === "millimeters"
    ? POINTS_PER_INCH / 25.4
    : baseUnit === "centimeters"
      ? POINTS_PER_INCH / 2.54
      : baseUnit === "meters"
        ? POINTS_PER_INCH / 0.0254
        : baseUnit === "feet"
          ? POINTS_PER_INCH * 12
          : POINTS_PER_INCH;
}
