import type { Point } from "../geometry/vec";
import type { IslandMode, Loop } from "../hatch/clip";

/**
 * The hatch entity (spec.md §7.6).
 *
 * A hatch is a FILL of a region, not geometry of its own: what it draws is
 * derived from its boundary loops, its pattern, and the island mode. The loops
 * are cached on the entity and the boundary ENTITIES are referenced by id, which
 * is what makes associativity work the same way a dimension's does — the graph
 * invalidates the hatch, and the recompute re-derives its loops from whatever
 * the boundary is now.
 */
/**
 * ⛔ **The hatch settings a new hatch inherits** — pattern, scale and island
 * detection, the three things `HATCH` prompts for.
 *
 * ⚠ Drawing state, not settings, by the same argument as `currentElevation`:
 * it changes what the next command MAKES, so it belongs to the thing being made
 * rather than to the machine.
 */
export interface CurrentHatch {
  patternName: string;
  patternScale: number;
  islandMode: IslandMode;
}

/**
 * ⚠ The values `hatchCommand` has been hardcoding into its own `{current}`
 * prompts. Changing one here changes what the prompt offers, which is the point.
 */
export const DEFAULT_CURRENT_HATCH: CurrentHatch = {
  patternName: "ANSI31",
  patternScale: 1,
  islandMode: "normal",
};

export interface HatchEntityFields {
  readonly type: "hatch";
  /** Pattern name, or SOLID for a filled region. */
  patternName: string;
  /** Pattern scale. Multiplies every spacing and dash length. */
  patternScale: number;
  /** Extra rotation applied to every family, in radians. */
  patternAngle: number;
  /** Pattern origin — user-editable, and a recalculation trigger (§7.6). */
  patternOrigin: Point;
  islandMode: IslandMode;

  /**
   * The boundary entities this hatch was built from.
   *
   * The first is the outer boundary; the rest are islands. Referenced by id so
   * "moving or stretching a boundary entity recalculates the hatch" is the same
   * mechanism dimensions use, rather than a second observer.
   */
  boundaryIds: string[];

  /**
   * The resolved loops, in world space.
   *
   * A CACHE with the same contract as a dimension's measurement: re-derived from
   * the boundary entities on every associativity pass, never the source of truth.
   * It is stored so a hatch whose boundary was erased keeps drawing what it last
   * covered instead of vanishing, and so a file opens filled before anything has
   * been recomputed.
   */
  loops: Loop[];

  /** Solid fills use this; a line pattern strokes in the entity's own colour. */
  solidColor?: string;

  /**
   * §7.6a's WIPEOUT — a region filled with the BACKGROUND, hiding what is under
   * it rather than adding ink.
   *
   * ABSENT MEANS an ordinary hatch, stored sparsely like `elevation` and
   * `plotStyle`, so a drawing that masks nothing carries no field about masking.
   *
   * ⚠⚠ **A KIND of hatch rather than an entity of its own**, which is the
   * question this repo keeps turning out to be asking: not "what entity is
   * this" but "which existing entity is this a kind of". A wipeout is a closed
   * region that is FILLED — boundary loops, island rule, bounds, grips,
   * selection, transform and DXF are every one of them already true of a hatch.
   * SOLID went the same way. What is genuinely new is one bit: **fill with the
   * paper, not with the pen.**
   *
   * ⚠⚠ **It is meaningless without a DRAW ORDER**, which is why it could not be
   * built before 2026-08-13. A mask is DEFINED by being on top; until that day
   * the screen painted in R-tree order and the plot in insertion order, so a
   * mask would have hidden an arbitrary subset of what it covered and a
   * different subset after the drafter added a line somewhere else.
   *
   * ⚠ **A masking hatch never draws a PATTERN**, whatever `patternName` says.
   * A wipeout imported from DXF carries no pattern and one typed in should not
   * acquire one; hatching a region with the background colour would draw
   * background-coloured lines over the drawing, which is a different and worse
   * thing than a mask.
   *
   * ⚠ **And MONOCHROME must not touch it.** §13.1b turns every ink black; the
   * paper is still paper, and a mask blackened is a solid bar across the sheet.
   * `PlotFill.mask` carries the exemption, the same one §8.2's text mask has.
   */
  mask?: true;

  /**
   * The point that was clicked to find this boundary (spec.md §7.6).
   *
   * ABSENT means the boundary came from SELECTED entities, which is the older
   * half of §7.6 and re-derives from `boundaryIds` through `loopOf`. Present
   * means it was found by PICK POINT, and re-deriving means running the search
   * again — because the boundary of a pick-point hatch is not any one entity's
   * loop, it is whatever happens to enclose the point now.
   *
   * That is the whole reason the point is stored rather than just the loops: a
   * hatch whose room got wider has to grow with it, and the only thing that
   * still means the same after the walls move is the click.
   */
  pickPoint?: Point;
}

export const DEFAULT_PATTERN = "ANSI31";

export const makeHatchFields = (
  boundaryIds: readonly string[],
  loops: readonly Loop[],
  opts: {
    patternName?: string;
    patternScale?: number;
    patternAngle?: number;
    patternOrigin?: Point;
    islandMode?: IslandMode;
    solidColor?: string;
    /**
     * §7.6a's MASK. Only ever `true` — see the field's own note for why absent
     * is the other state rather than `false`.
     *
     * ⚠⚠ **This option did not exist until 2026-09-02, and the field did.**
     * `mask` was read by the renderer, by the plot and by the monochrome
     * exemption (the DXF writer did NOT read it, and wrote a mask as ink until
     * 2026-10-02 — it now skips one and says so), and the ONLY thing that ever set it was DXF
     * import — so Draft could draw a mask out of someone else's file and had no
     * way to make one. A factory that cannot produce a state its consumers all
     * handle is where a feature goes to be unreachable.
     */
    mask?: true;
  } = {},
): HatchEntityFields => ({
  type: "hatch",
  patternName: opts.patternName ?? DEFAULT_PATTERN,
  patternScale: opts.patternScale ?? 1,
  patternAngle: opts.patternAngle ?? 0,
  patternOrigin: opts.patternOrigin ? { ...opts.patternOrigin } : { x: 0, y: 0 },
  islandMode: opts.islandMode ?? "normal",
  boundaryIds: [...boundaryIds],
  loops: loops.map((l) => l.map((p) => ({ ...p }))),
  ...(opts.solidColor !== undefined ? { solidColor: opts.solidColor } : {}),
  // Written only when TRUE, so a drawing that masks nothing carries no field
  // about masking — the rule `elevation` and `plotStyle` already follow.
  ...(opts.mask ? { mask: true as const } : {}),
});

/**
 * The loops a hatch actually keeps, given whether it MASKS (spec.md §7.6a).
 *
 * ⚠⚠ **A mask has no islands, and this is the ONE place that decides it.** A
 * mask with a hole in it is not hiding what is under it, which is the whole of
 * what the word means — clicking into a room with a column in it masks the
 * room, column included.
 *
 * ⚠⚠ **It is a function rather than a `slice` at the call site because there
 * are TWO places loops are decided, and the second one was missed.** The
 * command applied the rule on creation; `Drawing.rederivePickHatch` re-ran
 * §7.6's search on every associativity pass and put the islands straight back.
 * So a mask was correct until the first wall moved and then silently grew
 * holes — worse than never having applied the rule, because the drawing was
 * right when the drafter looked at it. Found by a test, not by reading.
 *
 * ⚠ The renderer fills every loop `evenodd`, so nothing downstream refuses an
 * island on a mask. There is no second guard behind this one.
 */
export function hatchLoops<T>(loops: readonly T[], mask: boolean | undefined): readonly T[] {
  return mask ? loops.slice(0, 1) : loops;
}

/** Bounds of the cached loops — the region the pattern has to cover. */
export function loopsBounds(
  loops: readonly Loop[],
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  for (const loop of loops) {
    for (const p of loop) {
      any = true;
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  return any ? { minX, minY, maxX, maxY } : null;
}
