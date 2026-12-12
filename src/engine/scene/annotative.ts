import type { Entity } from "./entity";

/**
 * Annotative scaling (spec.md §8.8).
 *
 * **An annotative entity's stored size is its PAPER size.** A 2.5 mm annotative
 * label is 2.5 mm on the plot whatever the drawing is plotted at — so its size
 * in the MODEL depends on the scale it is being seen through, and the same
 * entity is a different number of model units tall in two viewports at once.
 * §8.8 requires exactly that: "the same entity may be visible simultaneously
 * through two viewports at different scales, and must render correctly in both".
 *
 * **The multiplier is one division.** A scale is stored the way §9's viewports
 * store theirs — paper units per model unit, so 1:48 is 1/48 — and therefore
 *
 *     model size = paper size ÷ scale
 *
 * which is §8.8's "paper height × viewport scale factor": 0.125 at 1:48 draws
 * 6.0 tall. One convention for both, so the annotation scale and a viewport
 * scale are the same kind of number and no code has to know which it was handed.
 *
 * **Resolution is a SCALED COPY of the entity, not a parameter threaded through
 * every consumer.** `atScale` hands back the entity as it appears, and bounds,
 * hit-testing, grips, rendering and the plotter then work on it unchanged. That
 * is the shape §7.4's block references already use — their contents are PLACED
 * first and everything downstream is ordinary geometry — and it is what keeps
 * "what I can see" and "what I can click" the same thing by construction rather
 * than by two implementations agreeing.
 */

/**
 * Can this kind of entity be annotative at all?
 *
 * §8.8's list, and it is exhaustive rather than a default so a new entity type
 * cannot quietly inherit a flag nothing honours. A LINE is model geometry: it is
 * a wall, and a wall does not change size because the sheet does.
 */
export function canBeAnnotative(e: Entity): boolean {
  switch (e.type) {
    // A POINT is model geometry by §8.8's own test — it marks a position in the
    // world, and that position does not move because the sheet scale changed.
    // Its SYMBOL is screen-sized by default (§5.7's relative PDSIZE), which is a
    // different mechanism and already does what an annotative flag would.
    case "point":
      return false;
    case "text":
    case "dimension":
    case "hatch":
    case "blockref":
    case "table":
      // §8.12: a table's column widths and row heights are PAPER lengths — a
      // schedule is sized to hold text, and text is sized for the sheet — so it
      // is annotative on the same terms as the four above.
      return true;
    case "line":
    case "circle":
    case "arc":
    case "ellipse":
    case "spline":
    case "xline":
    case "polyline":
    // §5.14's region is geometry, not annotation — the same answer every other
    // shape in §5 gives.
    case "region":
    case "viewport":
    // ⚠ Beside the solid: annotation is text and symbols that must stay a fixed
    // size on PAPER. A surface is model geometry — it scales with the drawing,
    // which is what NOT being annotative means.
    case "surface":
    case "solid":
    case "array":
    // §7.5b's underlay is a sheet of paint at a fixed size in MODEL units — a
    // drafter scales it so a known dimension on the page measures correctly, and
    // it would stop measuring correctly if it resized with the sheet. That is
    // the same reading that makes a LINE not annotative.
    case "image":
      // Not annotative: a picture is content at a fixed size in the model, not
      // a label that resizes with the sheet.
      return false;

    case "underlay":
      return false;
  }
}

/** Is this entity annotative? Absent means no, like every other sparse flag. */
export const isAnnotative = (e: Entity): boolean =>
  e.annotative === true && canBeAnnotative(e);

/**
 * How many model units one paper unit is, at `scale`.
 *
 * Guarded rather than trusted: a scale of zero or a negative one would make
 * every annotative entity infinite or inside-out, and a file can carry one.
 */
export const annotationFactor = (scale: number): number =>
  Number.isFinite(scale) && scale > 0 ? 1 / scale : 1;

/**
 * Are these two annotation scales the same one?
 *
 * RELATIVE, with a tolerance — and that is the opposite of the rule §16.1's
 * plane normals follow, so the difference is worth stating. A normal must
 * compare EXACTLY because geometry depends on the answer and every normal on one
 * plane comes from one place. A scale is a presentation quantity that arrives
 * from several: `parseScale` reading `1:50`, a viewport's stored number, a value
 * in a file written by another build. Nothing geometric turns on the comparison,
 * and the cost of a false negative is a label silently vanishing from a sheet.
 */
export const sameScale = (a: number, b: number): boolean =>
  a === b || Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b));

/**
 * The scales an entity participates in, or NULL meaning all of them.
 *
 * Null rather than an empty array, because "every scale" and "no scales" are
 * opposite answers and an empty array is the natural spelling of the second.
 * Absence means the first — see the field's own note for why that is the
 * backward-compatible reading and the only one that does not make every label in
 * an existing drawing disappear on load.
 */
export const scalesOf = (e: Entity): readonly number[] | null =>
  isAnnotative(e) ? (e.scales ?? null) : null;

/**
 * Does this entity participate in `scale` (spec.md §8.8)?
 *
 * True for everything that is not annotative at all, which is the important
 * default: §8.8's supported-scale list is a statement about ANNOTATIVE objects,
 * and a wall is visible at every scale because it is not annotation.
 */
export function supportsScale(e: Entity, scale: number): boolean {
  const list = scalesOf(e);
  return list === null || list.some((s) => sameScale(s, scale));
}

/**
 * The entity with `scale` added to its list.
 *
 * An entity with NO list keeps none: it already supports every scale, so adding
 * one would NARROW it from all to one — the opposite of what "add" means, and a
 * trap for a drafter running OBJECTSCALE Add on an old drawing.
 */
export function withScale<T extends Entity>(e: T, scale: number): T {
  const list = scalesOf(e);
  if (list === null || list.some((s) => sameScale(s, scale))) return e;
  return { ...e, scales: [...list, scale].sort((a, b) => b - a) };
}

/**
 * The entity with `scale` removed.
 *
 * **The LAST scale cannot be removed**, and refusing is better than allowing it:
 * an annotative entity supporting nothing is invisible at every scale with
 * ANNOALLVISIBLE off, which is indistinguishable from having been deleted.
 * Returns the entity unchanged, and the command reports it.
 */
export function withoutScale<T extends Entity>(e: T, scale: number): T {
  const list = scalesOf(e);
  if (list === null) return e;
  const next = list.filter((s) => !sameScale(s, scale));
  if (!next.length || next.length === list.length) return e;
  /**
   * ⚠⚠ **THE NUDGE GOES WITH THE SCALE, and the FILE decided this rather than
   * anyone's preference.** Both the PM and I would have kept the offset in case
   * the scale came back. §20.4.71 settles it: a context record's only field is
   * `H 340 Handle to scale (AcDbScale) object` — **one record names exactly one
   * scale, measured as 117 mleader contexts against 116 multileaders.** So
   * deleting the scale deletes its record, and a nudge cannot outlive it.
   *
   * ⚠ Keeping it would also mean a drafter who removed a scale and re-added it
   * silently got back a position they had no way to know was still stored.
   */
  const offsets = (e as { scaleOffsets?: { scale: number; dx: number; dy: number }[] })
    .scaleOffsets;
  if (!offsets?.some((o) => sameScale(o.scale, scale))) return { ...e, scales: next };
  const kept = offsets.filter((o) => !sameScale(o.scale, scale));
  const out = { ...e, scales: next } as T & { scaleOffsets?: unknown };
  if (kept.length) out.scaleOffsets = kept;
  else delete out.scaleOffsets;
  return out;
}

/**
 * The entity as it appears at `scale` — its paper size resolved into model
 * units. Not annotative, or a scale of 1:1, and it is returned untouched.
 *
 * Only the SIZE scales, never the position. §8.8's per-scale position is a
 * different feature (recorded there as unbuilt): a label's insertion point is
 * where the drafter put it, and moving it because the sheet scale changed would
 * be the opposite of what an annotative label is for.
 */
export function atScale(e: Entity, scale: number): Entity {
  if (!isAnnotative(e)) return e;
  const factor = annotationFactor(scale);
  if (factor === 1) return e;

  switch (e.type) {
    case "text":
      return { ...e, height: e.height * factor };
    case "dimension":
      // A dimension's SIZES live in its style, not on the entity — text height,
      // arrow size, gaps and overshoot are all DimStyle fields — so its factor is
      // applied where the style is resolved (`scaledDimStyle`) rather than here.
      // Returning it untouched is correct, not a gap: nothing on the entity is a
      // paper length.
      return e;
    case "hatch":
      // §8.8: "the scale changes pattern spacing, so hatch density is constant
      // on paper". The boundary is model geometry and does not move.
      return { ...e, patternScale: (e.patternScale ?? 1) * factor };
    case "blockref":
      // ⚠ Both axes, for `transform.ts`'s reason: annotation scaling resizes a
    // reference, it does not reshape one.
    return { ...e, scale: { x: e.scale.x * factor, y: e.scale.y * factor } };
    case "table":
      // ⚠ **Half of a table's paper lengths are scaled HERE and half are scaled
      // where its STYLE is resolved** (`scaledTableStyle`), and that split is a
      // dimension's, not a new one: the grid is on the entity, the text heights
      // and margins are in the style, and the case above says why a dimension's
      // are "applied where the style is resolved rather than here".
      //
      // The cached drawn heights are deliberately DROPPED rather than scaled.
      // They are a function of the scaled style, so `Drawing.derive` recomputing
      // them is the one right answer; scaling the cache would multiply the text's
      // contribution twice.
      return {
        ...e,
        colWidths: e.colWidths.map((w) => w * factor),
        rowHeights: e.rowHeights.map((h) => h * factor),
        drawnHeights: undefined,
      };
    default:
      return e;
  }
}

/**
 * ⚠⚠ **CAN THIS TYPE CARRY A PER-SCALE OFFSET AT ALL?**
 *
 * §8.8's per-scale position asks *"WHICH position"* and does not answer it. An
 * OFFSET answers it for three of the five annotative types and for two it does
 * not — and those two refuse rather than doing something adjacent.
 *
 * ⚠ **A HATCH has no position.** §8.8's own words. `translateEntity` moves its
 * LOOPS, and a hatch's boundary is model geometry — nudging it per scale would
 * move the hatched region, not a label.
 *
 * ⚠⚠ **A DIMENSION's points belong to its ASSOCIATIVITY, and this is measured
 * rather than argued.** `recomputeDimension` rewrites `origin1`, `origin2`,
 * `vertex` and `linePoint` from the refs, so an offset applied to them is
 * **silently reverted the next time anything touches the geometry it
 * measures** — no edit, no undo entry, nothing to look at. The stored
 * `measurement` would stay right the whole time.
 *
 * ⚠ **That is a limitation of DRAFT, not of the idea.** The reference application
 * stores per-scale data for dimensions — `ACDB_ALDIMOBJECTCONTEXTDATA_CLASS`, **124
 * records across the three real drawings, 84 in `basement.dwg` alone** — by carrying a
 * separate text LOCATION rather than moving the defining points. Draft has no
 * text-position field on a dimension (`textOverride` is the text CONTENT), so
 * the honest answer today is a refusal that says which of the two it is.
 */
export function canOffsetPerScale(e: Entity): boolean {
  switch (e.type) {
    case "text":
    case "blockref":
    case "table":
      return true;
    default:
      return false;
  }
}

/** The nudge recorded at `scale`, or null when there is none. */
export function scaleOffsetAt(e: Entity, scale: number): { dx: number; dy: number } | null {
  if (!isAnnotative(e)) return null;
  const found = e.scaleOffsets?.find((o) => sameScale(o.scale, scale));
  return found ? { dx: found.dx, dy: found.dy } : null;
}

/**
 * Record a nudge at `scale`, replacing any nudge already there.
 *
 * ⚠⚠ **A DELTA, not a placement, and the difference is load-bearing.** The reference
 * application stores an absolute `Location` per scale; a delta was chosen here
 * because **it follows the object when the object moves.** MOVE moves the whole
 * annotative object — the format owner's own rule, *"standard editing commands cannot
 * be used to modify representations"* — so with a placement every move would have to
 * rewrite every stored position, and any move path that forgot would leave a
 * label's nudges behind at its old coordinates.
 *
 * ⚠ The cost is named rather than hidden: a DXF round trip needs a conversion in
 * both directions, and computing a placement from a delta needs the authored
 * point, which is on the entity. **The file does not hand us a free answer; it
 * hands us a different one.**
 *
 * ⚠ A zero nudge is REMOVED rather than stored as zeros — absent already means
 * "not nudged", and two spellings of the same state is how a drawing comes to
 * disagree with itself about whether it has been edited.
 */
export function withScaleOffset<T extends Entity>(e: T, scale: number, dx: number, dy: number): T {
  if (!canOffsetPerScale(e) || !isAnnotative(e)) return e;
  const rest = (e.scaleOffsets ?? []).filter((o) => !sameScale(o.scale, scale));
  if (dx === 0 && dy === 0) {
    if (rest.length === (e.scaleOffsets?.length ?? 0)) return e;
    // ⚠ DELETED rather than spread over: `{ ...e }` carries the old key, so
    // "the empty case" would have shipped the nudge it was removing.
    const out = { ...e } as T & { scaleOffsets?: unknown };
    if (rest.length) out.scaleOffsets = rest;
    else delete out.scaleOffsets;
    return out;
  }
  return { ...e, scaleOffsets: [...rest, { scale, dx, dy }] } as T;
}
