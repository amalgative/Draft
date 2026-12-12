import { gripPoints, type DimensionEntity, type Entity } from "../scene/entity";
import { dimensionSources, type DimRef } from "../scene/dimension";
import { dimensionDirection } from "./linearGeometry";
import { dimensionGeometry, measureDimension, measurementKind } from "./geometry";
import type { DimGeometry } from "./types";
import type { DimStyle } from "../scene/dimStyle";
import type { TextStyle } from "../scene/textStyle";
import { placedTextCorners } from "../scene/textExtent";
import { arrowPolygon } from "./arrowhead";
import { add, dist, dot, mid, normalize, perp, pointsEqual, scale, sub, type Point } from "../geometry/vec";
import { centerLineBetween, type Span } from "./centerGeometry";

/**
 * Associativity for dimensions (spec.md §8.4): stretching a dimensioned line
 * moves the extension lines AND recalculates the displayed value.
 *
 * This is the recompute half of plan.md §3.10 — the graph decides WHAT to
 * recompute, this decides what recomputing means for a dimension. It is a pure
 * function of (dimension, the entities it references, style): given the same
 * inputs it produces the same dimension, which is what lets undo work by simply
 * restoring the geometry and re-running the pass.
 */

/** Resolve a stored reference to the point it names, or null if it is gone. */
export function resolveRef(ref: DimRef | undefined, lookup: (id: string) => Entity | undefined): Point | null {
  if (!ref) return null;
  const target = lookup(ref.entityId);
  if (!target) return null;
  const grips = gripPoints(target);
  const p = grips[ref.gripIndex];
  return p ? { ...p } : null;
}

/**
 * Find which entity and grip a picked point came from, so the dimension can
 * follow it later.
 *
 * Matching on grip points rather than "whatever is under the cursor" is what
 * makes association mean something specific: a dimension associates to the END of
 * a line, not to the line generally, so stretching only that end moves only that
 * extension line. Points picked in free space match nothing and stay
 * non-associative, which is a legitimate result rather than a failure.
 */
export function findRef(
  p: Point,
  candidates: Iterable<Entity>,
  tolerance: number,
): DimRef | null {
  let best: DimRef | null = null;
  let bestDist = Infinity;
  for (const e of candidates) {
    // A dimension must not associate to another dimension: that is the cycle
    // plan.md §3.10 refuses to allow into the graph.
    if (e.type === "dimension") continue;
    const grips = gripPoints(e);
    for (let i = 0; i < grips.length; i++) {
      const d = Math.hypot(grips[i].x - p.x, grips[i].y - p.y);
      if (d <= tolerance && d < bestDist) {
        bestDist = d;
        best = { entityId: e.id, gripIndex: i };
      }
    }
  }
  return best;
}

/**
 * Recompute one dimension against the current geometry.
 *
 * Returns the updated entity, or null when nothing changed — so callers can skip
 * writing no-op history and repainting for an edit that did not reach it.
 *
 * A reference whose target has been erased is DROPPED, and the dimension keeps
 * the last point it measured. Deleting the dimension instead would destroy
 * annotation the drafter may still want; leaving the dangling ref would make it
 * silently reattach if some later entity were minted with the same id.
 */
export function recomputeDimension(
  d: DimensionEntity,
  lookup: (id: string) => Entity | undefined,
  /**
   * The style this dimension DRAWS with — overrides resolved and, when it is
   * annotative, scaled (spec.md §8.8). Taking the entity rather than a style id
   * is what puts that resolution in one place: the renderer, the plotter, the
   * DXF writer and this pass all ask the same question and cannot answer it
   * differently.
   */
  styleFor: (d: DimensionEntity) => DimStyle,
  formatMeasurement: (value: number, style: DimStyle, kind: "length" | "angle") => string,
  /**
   * The TEXT style a dimension's number is set in, by id — what the cached
   * extent measures the number's glyphs with. Absent, the shipped Standard
   * style is assumed; `Drawing` always passes its table.
   */
  textStyleFor?: (id: string) => TextStyle,
): DimensionEntity | null {
  let next: DimensionEntity = d;
  let changed = false;

  const follow = (
    refKey: "ref1" | "ref2" | "refVertex",
    pointKey: "origin1" | "origin2" | "vertex",
  ): void => {
    const ref = next[refKey];
    if (!ref) return;
    const resolved = resolveRef(ref, lookup);
    if (!resolved) {
      // The measured geometry is gone: detach this end and keep the last point.
      next = { ...next, [refKey]: undefined };
      changed = true;
      return;
    }
    const current = next[pointKey];
    if (current && pointsEqual(current, resolved)) return;
    next = { ...next, [pointKey]: resolved };
    changed = true;
  };

  // ⚠⚠ §8.13's CENTERLINE resolves the ENTITIES, not grips, and must not go
  // through `follow`: a bisector is a property of two whole lines, and no single
  // grip on either one determines it.
  //
  // ⚠ CENTERMARK is NOT here, and the first draft of this had it wrong. It
  // follows a grip like every other kind, because a circle and an arc each HAVE
  // a centre grip. Routing it through the entity would have been a second
  // mechanism for a job the first one does.
  //
  // ⚠⚠ **This said "grip 0 of a circle and of an arc IS the centre", citing
  // `gripPoints` — the function that refutes it.** Grip 0 is the centre of a
  // circle and the START of an arc, so every radial dimension and centre mark on
  // an arc measured from the wrong point. `centerGripIndex` in `entity.ts` is now
  // the one place that answers it, and the commands ask rather than assume; the
  // conclusion reached here — that a grip is the right mechanism — was never the
  // part that was wrong, which is exactly why nobody re-read the reason.
  if (next.dimType === "centerline") {
    const rebuilt = followWholeEntities(next, lookup);
    if (rebuilt) {
      next = rebuilt;
      changed = true;
    }
  } else if (
    next.dimType === "radial" ||
    next.dimType === "diameter" ||
    next.dimType === "jogged"
  ) {
    const rebuilt = followRadialEntity(next, lookup);
    if (rebuilt) {
      next = rebuilt;
      changed = true;
    }
  } else {
    follow("ref1", "origin1");
    follow("ref2", "origin2");
    follow("refVertex", "vertex");
  }

  // The dimension line has to travel with the geometry, or moving a dimensioned
  // wall leaves its dimension where it was with extension lines stretching all
  // the way back. What the drafter chose during placement is the STANDOFF — how
  // far off the geometry the line sits — so that is what is preserved, by
  // re-expressing the placement point in the new baseline's frame.
  // Only for the straight-baseline types. An angular dimension's placement point
  // sets the arc RADIUS about a vertex, and a radial one's sets a ray direction;
  // re-expressing either in a "baseline frame" would move it somewhere arbitrary.
  if (changed && (next.dimType === "linear" || next.dimType === "aligned")) {
    const relocated = followBaseline(d, next);
    if (relocated && !pointsEqual(relocated, next.linePoint)) {
      next = { ...next, linePoint: relocated };
    }
  }

  const measurement = measureDimension(next);
  if (measurement !== next.measurement) {
    next = { ...next, measurement };
    changed = true;
  }

  // Refresh the cached drawn extents, which the R-tree reads through
  // entityBounds. Skipping this leaves a dimension selectable by where it used
  // to be — the failure is invisible until a window selection quietly misses it.
  const style = styleFor(next);
  const geometry = dimensionGeometry(next, style, formatMeasurement(next.measurement, style, measurementKind(next)));
  const textStyle = textStyleFor?.(style.textStyleId);
  const bounds = geometry ? boundsOfGeometry(geometry, textStyle) : undefined;
  if (!sameBounds(bounds, next.cachedBounds)) {
    next = { ...next, cachedBounds: bounds };
    changed = true;
  }
  // The TEXT GRIP's cache (`cachedTextAt`), refreshed by the same pass for the
  // same reason: where the text is drawn is a style question the headless grip
  // list cannot answer.
  const textAt = geometry ? dimensionTextMiddle(geometry, textStyle) : undefined;
  if (!(textAt && next.cachedTextAt ? pointsEqual(textAt, next.cachedTextAt) : textAt === next.cachedTextAt)) {
    next = { ...next, cachedTextAt: textAt };
    changed = true;
  }

  return changed ? next : null;
}

/**
 * Re-express the placement point in the moved baseline's frame, keeping both its
 * perpendicular standoff and its position along the span.
 *
 * Returns null when either frame is degenerate — there is no sensible answer,
 * and leaving the point untouched beats inventing one.
 */
function followBaseline(before: DimensionEntity, after: DimensionEntity): Point | null {
  const oldDir = dimensionDirection(before);
  const newDir = dimensionDirection(after);
  if (!oldDir || !newDir) return null;

  const v = sub(before.linePoint, before.origin1);
  const along = dot(v, oldDir);
  const standoff = dot(v, perp(oldDir));

  return add(after.origin1, add(scale(newDir, along), scale(perp(newDir), standoff)));
}

/**
 * Everything a dimension DRAWS, boxed — its lines, its arcs, its arrowheads and
 * its number — or undefined when it draws nothing.
 *
 * Exported for the dimensions that carry no cache: one inside a block (the
 * walk that places it drops the cache, since it no longer describes the moved
 * copy) is measured here on demand by `Drawing`, so a block's extent holds the
 * number it draws rather than the points it measures.
 */
export function dimensionDrawnBounds(
  d: DimensionEntity,
  style: DimStyle,
  formatMeasurement: (value: number, style: DimStyle, kind: "length" | "angle") => string,
  textStyleFor?: (id: string) => TextStyle,
): { minX: number; minY: number; maxX: number; maxY: number } | undefined {
  const geometry = dimensionGeometry(d, style, formatMeasurement(d.measurement, style, measurementKind(d)));
  return geometry ? boundsOfGeometry(geometry, textStyleFor?.(style.textStyleId)) : undefined;
}

/**
 * The MIDDLE of a dimension's drawn text — the centre of the box the paper's
 * own layout puts it in — which is where its text grip sits. Undefined for a
 * dimension that draws no text (a centre mark), whose grip falls back to its
 * placement point.
 */
export function dimensionTextMiddle(g: DimGeometry, textStyle: TextStyle | undefined): Point | undefined {
  if (!g.text.content) return undefined;
  const corners = placedTextCorners(g.text, textStyle);
  if (!corners.length) return undefined;
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
}

function boundsOfGeometry(
  g: DimGeometry,
  textStyle: TextStyle | undefined,
): { minX: number; minY: number; maxX: number; maxY: number } {
  const points: Point[] = [];
  for (const [a, b] of [...g.extensions, ...g.dimLine, ...g.centerMark]) points.push(a, b);
  /**
   * ⚠ The arrowhead's whole OUTLINE, not just its tip: flipped outside a narrow
   * span, an arrowhead's body lies beyond its tip, and the tip alone left the
   * body out of the extent. The outline is the one the paper fills.
   */
  for (const a of g.arrows) {
    points.push(a.at);
    points.push(...arrowPolygon(a.at, a.angle, a.kind, a.size));
  }
  // An arc's extent is its bounding box, not its endpoints: a half-circle
  // dimension line bulges well past both ends.
  for (const arc of g.dimArcs) {
    points.push(
      { x: arc.center.x - arc.radius, y: arc.center.y - arc.radius },
      { x: arc.center.x + arc.radius, y: arc.center.y + arc.radius },
    );
  }
  /**
   * ⛔⛔ **The number's GLYPHS, through its rotation — not a horizontal guess.**
   * This was `content.length × height × 0.62` either side of the anchor ALONG X
   * and 1.5 heights along Y, whatever the text's angle. So a VERTICAL
   * dimension's number — which runs along Y — was boxed as if it lay along X,
   * and a long override on one ran off the top of a plot's Fit; a leader's
   * multi-line note was boxed as one line laid end to end; and capitals, wider
   * than 0.62 em, ran past the end of even a horizontal one (measured in the
   * PDF, 2026-10-07: `VERY LONG DIMENSION TEXT` cut at `DIME`). It is now laid
   * out by the paper's own layout in the dimension's own text style
   * (`placedTextCorners`).
   */
  if (g.text.content) points.push(...placedTextCorners(g.text, textStyle));
  return {
    minX: Math.min(...points.map((p) => p.x)),
    minY: Math.min(...points.map((p) => p.y)),
    maxX: Math.max(...points.map((p) => p.x)),
    maxY: Math.max(...points.map((p) => p.y)),
  };
}

function sameBounds(
  a: { minX: number; minY: number; maxX: number; maxY: number } | undefined,
  b: { minX: number; minY: number; maxX: number; maxY: number } | undefined,
): boolean {
  if (!a || !b) return a === b;
  return a.minX === b.minX && a.minY === b.minY && a.maxX === b.maxX && a.maxY === b.maxY;
}

/** The graph edges a dimension contributes. Re-exported so callers need one import. */
export { dimensionSources };

/**
 * §8.13's recompute for CENTERLINE: re-read the WHOLE lines it names, rather
 * than the grip points every other kind follows.
 *
 * Returns the updated entity, or null when nothing moved.
 *
 * ⚠ **A ref whose target is gone is DROPPED and the last geometry kept**, which
 * is the rule the rest of this file already holds to. For a centreline that
 * means losing one of two spans, and the answer is to stop following rather than
 * to draw a centreline between one line and a remembered point — the second
 * would look correct and be meaningless.
 */
/**
 * §8.7's radial family follows the whole CIRCLE OR ARC, not a grip.
 *
 * ⚠⚠ **Grip-following was measured wrong on 2026-09-03, in two ways at once.**
 * `runRadial` associates the CENTRE and nothing else, and `measureRadial` reads
 * `dist(vertex, origin1)` — so `origin1`, the point on the curve that the whole
 * measurement rests on, followed nothing:
 *
 * | edit | was | truth |
 * |---|---|---|
 * | radius 10 -> 25 | **10.0000** | 25 |
 * | MOVE the circle 100 right | **93.1976** | 10 |
 *
 * The second is the bad one. A radius dimension on a moved circle reported a
 * number belonging to no circle in the drawing, because the vertex followed the
 * centre while the point on the curve stayed behind — and it did it through the
 * ordinary MOVE command, on a drawing that looked completely normal.
 *
 * ⚠⚠ **A radius is a property of the whole circle, and no single grip determines
 * it** — which is the argument `centerline` above is already built on, reached
 * again from a different direction. The centre grip gives the centre and says
 * nothing about the radius; a quadrant grip gives a point and says nothing about
 * which circle it came from. Only the entity knows both.
 *
 * ⚠ The placement travels with the centre. `followBaseline` below deliberately
 * skips the radial kinds because their `linePoint` sets a RAY DIRECTION rather
 * than a standoff, and that reasoning holds for a RESIZE — but a MOVE is a pure
 * translation, and leaving the text where it was would strand it across the sheet
 * from the arrow now pointing at the circle's new home. Translating by the same
 * delta preserves the direction the drafter chose, which is exactly what the
 * standoff rule preserves for the straight kinds.
 */
function followRadialEntity(
  d: DimensionEntity,
  lookup: (id: string) => Entity | undefined,
): DimensionEntity | null {
  if (!d.refVertex) return null;
  const e = lookup(d.refVertex.entityId);
  if (!e || (e.type !== "circle" && e.type !== "arc")) {
    // Same detach semantics as `follow`: the geometry is gone, so let go of the
    // reference and keep the last measurement rather than inventing one.
    return { ...d, refVertex: undefined };
  }
  const centre = { ...e.center };
  const radius = e.radius;
  if (!(radius > 0)) return null;

  const previous = d.vertex ?? centre;
  const delta = sub(centre, previous);
  const linePoint = add(d.linePoint, delta);

  // The ray the drafter placed, re-read from the moved placement so the arrow
  // lands where they put it. A placement exactly on the centre has no direction,
  // so the stored origin defines it instead — the same fallback the renderer
  // takes, and taking a different one here would ghost one shape and store
  // another.
  const away = dist(centre, linePoint) > 0 ? sub(linePoint, centre) : sub(d.origin1, centre);
  const dir = normalize(away);
  if (!dir) return null;
  const onCurve = add(centre, scale(dir, radius));

  // ⚠⚠ §8.15's jogged radius keeps its `origin2`: it is the CENTRE OVERRIDE the
  // drafter placed, not a second point on the curve, and overwriting it with
  // `onCurve` would collapse the leader to nothing on the first recompute. It
  // travels with the centre like the placement does, for the same reason.
  const origin2 = d.dimType === "jogged" ? add(d.origin2, delta) : onCurve;

  if (
    d.vertex &&
    pointsEqual(d.vertex, centre) &&
    pointsEqual(d.origin1, onCurve) &&
    pointsEqual(d.origin2, origin2) &&
    pointsEqual(d.linePoint, linePoint)
  ) {
    return null;
  }
  return { ...d, vertex: centre, origin1: onCurve, origin2, linePoint };
}

function followWholeEntities(
  d: DimensionEntity,
  lookup: (id: string) => Entity | undefined,
): DimensionEntity | null {
  const target = (ref: DimRef | undefined): Entity | undefined =>
    ref ? lookup(ref.entityId) : undefined;

  const a = spanOf(target(d.ref1));
  const b = spanOf(target(d.ref2));
  if (!a || !b) {
    const dropped = { ...d, ...(a ? {} : { ref1: undefined }), ...(b ? {} : { ref2: undefined }) };
    return d.ref1 !== dropped.ref1 || d.ref2 !== dropped.ref2 ? dropped : null;
  }
  // The overshoot is re-read from the entity's own stored span rather than from
  // the style, because this function has no style: the ends already carry it,
  // and re-deriving the same total length keeps a recompute idempotent.
  const previous = dist(d.origin1, d.origin2);
  const line = centerLineBetween(a, b, 0);
  if (!line) return null;
  const grown = growTo(line, previous);
  if (pointsEqual(grown[0], d.origin1) && pointsEqual(grown[1], d.origin2)) return null;
  return { ...d, origin1: grown[0], origin2: grown[1] };
}

/** The straight span a centreline pick resolved to, or null. */
function spanOf(e: Entity | undefined): Span | null {
  if (!e) return null;
  return e.type === "line" ? { a: e.a, b: e.b } : null;
}

/** Re-stretch a computed centreline to the length it already had. */
function growTo(line: [Point, Point], length: number): [Point, Point] {
  const current = dist(line[0], line[1]);
  if (current < 1e-9 || length < 1e-9) return line;
  const centre = mid(line[0], line[1]);
  const dir = normalize(sub(line[1], line[0]));
  if (!dir) return line;
  const half = length / 2;
  return [add(centre, scale(dir, -half)), add(centre, scale(dir, half))];
}
