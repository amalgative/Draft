import { patternByName, type DrawingPattern, type PatternLine } from "./pattern";

/**
 * A pattern found for a hatch, and **which unit space its numbers are in**.
 *
 * ⛔⛔ **THE `source` TAG IS THE POINT OF THIS TYPE.** A definition the drawing
 * carries is in the DRAWING's own units, because that is what the file it came
 * from stated. The shipped library is authored in MILLIMETRES — `ANSI31`'s
 * `3.175` is 1/8" expressed in mm. **Those are different unit spaces**, and
 * mixing them is exactly the mechanism that produced the 25.4x pinned in
 * `patternUnits.test.ts`.
 *
 * ⚠ So a caller cannot use the lines without deciding what unit they are in,
 * and the tag makes that decision visible at every render site instead of
 * hidden inside one. When the library's unit is fixed, only the `"library"`
 * branch of each caller changes.
 */
export type ResolvedPattern = {
  readonly name: string;
  readonly lines: PatternLine[];
  /** `"drawing"` = the drawing's own units. `"library"` = millimetres. */
  readonly source: "drawing" | "library";
};

/**
 * A lookup for the patterns a drawing carries itself.
 *
 * ⚠⚠ **A FUNCTION, not the `Drawing`, and that is this repo's convention rather
 * than my preference.** `PlotContext`'s own comment states it: *"A function
 * rather than the drawing, because plotting is deliberately free of it — every
 * other consumer here takes what it needs as a lookup."* `blocks`, `dimStyle`,
 * `textStyle` and `arrayItems` are all this shape.
 */
export type PatternLookup = (name: string) => DrawingPattern | undefined;

/**
 * The pattern a hatch names, preferring the drawing's own definition.
 *
 * ⛔ **THE DRAWING'S COPY WINS — by ruling.** It is what was drawn. A
 * difference from the shipped library or the user library is **reported at
 * import**, never merged, and never silently resolved differently at render:
 * *"derived data must not be accumulated, and two stores that quietly average
 * are worse than two that disagree loudly."*
 *
 * ⚠⚠ **Returns `undefined` for a name nothing defines, and callers must keep
 * their existing solid-fill branch.** That branch is load-bearing and its
 * reason is written at each site: *"an unknown pattern name fills solid rather
 * than drawing nothing — a blank region reads as 'no hatch here', which is a
 * different drawing."* This function deliberately does not decide that for
 * them; it only says which definition to use if there is one.
 *
 * ⚠⚠ **The lines come back in the DRAWING's space either way** — a
 * drawing-supplied definition already is, and a library one is scaled by
 * `libraryScale` on the way out. So a caller cannot use them in the wrong unit,
 * which is what the 25.4x was. `source` says which route they took, for a caller
 * that needs to report or reason about it.
 */
export function resolvePattern(
  name: string,
  opts: {
    /** The patterns the drawing carries itself. Absent = library only. */
    readonly own?: PatternLookup;
    /**
     * `Drawing.patternUnitScale` — what puts the MILLIMETRE-authored library
     * into this drawing's space.
     *
     * ⛔⛔ **REQUIRED, so that no call site can omit it.** Every render surface
     * asked the library and applied nothing, which is the 25.4x. A default of 1
     * would be exactly that defect, silently, at whichever site forgot — so
     * there is no default and `tsc` names every caller.
     *
     * ⚠ A drawing-supplied pattern is NOT scaled by it: those numbers are
     * already in the drawing's space, because that is what the file they came
     * from stated. Pass `1` only when the library's own millimetres are what you
     * want — the swatch, which draws a picture rather than a measurement.
     */
    readonly libraryScale: number;
  },
): ResolvedPattern | undefined {
  const fromDrawing = opts.own?.(name);
  if (fromDrawing) return { name: fromDrawing.name, lines: fromDrawing.lines, source: "drawing" };
  const shipped = patternByName(name);
  if (!shipped) return undefined;
  const k = opts.libraryScale;
  return {
    name: shipped.name,
    source: "library",
    // ⚠ Every LENGTH scales and the angle does not: a unit change is a
    // similarity transform, so it moves distances and leaves directions alone.
    lines:
      k === 1
        ? shipped.lines
        : shipped.lines.map((f) => ({
            angle: f.angle,
            origin: { x: f.origin.x * k, y: f.origin.y * k },
            deltaX: f.deltaX * k,
            deltaY: f.deltaY * k,
            dashes: f.dashes.map((d) => d * k),
          })),
  };
}
