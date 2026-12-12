import { EPS, type Point } from "../geometry/vec";
import { lineLine } from "../geometry/intersect";
import { pointInLoop, type Loop } from "../hatch/clip";
import { entityBounds, flatten, makePolyline, type Entity } from "./entity";
import type { Bounds } from "../viewport/camera";

/**
 * XCLIP — §7.5's clipping boundary.
 *
 * "A polygonal clipping boundary limits what part of the reference is shown."
 * The boundary is a closed loop stored in the DEFINITION's own coordinates, so
 * MOVE, ROTATE and SCALE carry it without any of them being told it exists:
 * `refMatrix` already maps definition space to world, and the clip goes through
 * the same map as the geometry it clips.
 *
 * ⚠ **The clip is applied inside `flattenBlockRef`, and that is the whole
 * reason this is a small feature.** Rendering, bounds, hit-testing, crossing
 * selection, snapping and plotting are all the SAME walk down the definition
 * tree, so clipping there clips all six at once and they cannot disagree —
 * which is `Drawing.displayed`'s rule ("what is drawn, what is bounded and what
 * is clicked cannot disagree") applied one level down.
 *
 * *(⚠ **The previous commit's note said the opposite** — that "each of bounds,
 * hit-test, snap and plot resolves the flattened definition through a different
 * path", and that doing the render half alone would give a reference that looks
 * clipped and picks unclipped. That was wrong, and it is why XCLIP was left out
 * of §7.5's first pass. They share one funnel. Recorded rather than quietly
 * corrected.)*
 */

export interface XClip {
  /**
   * The boundary in the definition's own coordinates. Closed implicitly, like
   * every other loop in this codebase (§7.6's `Loop`).
   */
  loop: Point[];
  /**
   * §7.5 gives no way to suspend a clip, and one is required rather than
   * decorative: a boundary that can only be created and destroyed makes
   * "let me see the whole thing for a moment" into "redraw the boundary
   * afterwards". This is the same argument `SEVERWARN` records — a state that
   * can be entered in passing and left by nothing is a trap.
   */
  enabled: boolean;
}

/** Three or more points, or there is no region to be inside of. */
export const isUsableLoop = (loop: readonly Point[]): boolean => loop.length >= 3;

/** The loop's own extents — the cheap rejection every clip starts with. */
export function loopBounds(loop: Loop): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of loop) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Entities that are kept WHOLE or dropped whole, by one representative point.
 *
 * Text is the case that decides the rule, and it decides it in the only
 * direction Draft can implement: clipping glyphs means turning a font into
 * outlines, which nothing here does. Half a letter is worse than a whole one or
 * none, and a room label that survives until its anchor leaves the clip is what
 * a drafter would predict.
 *
 * A DIMENSION follows text rather than geometry for a different reason that
 * lands in the same place: a dimension whose extension lines are cut but whose
 * text survives would read as a measurement of something that is not shown.
 */
const WHOLE_OR_NOTHING = new Set<Entity["type"]>([
  "text",
  "dimension",
  "point",
  "hatch",
  "solid",
  "viewport",
  "array",
  "xline",
]);

/** The point that decides a whole-or-nothing entity. */
function anchorOf(e: Entity): Point {
  if (e.type === "text") return e.at;
  if (e.type === "point") return e.at;
  if (e.type === "solid") return e.at;
  if (e.type === "dimension") return e.linePoint;
  if (e.type === "hatch") return e.loops[0]?.[0] ?? { x: 0, y: 0 };
  if (e.type === "viewport") return e.center;
  if (e.type === "array") return e.at;
  if (e.type === "xline") return e.at;
  return { x: 0, y: 0 };
}

/**
 * Where a segment crosses the loop, as parameters along it.
 *
 * Through `lineLine` rather than a fourth copy of the segment-crossing
 * arithmetic — `intersect.ts` already owns it, bounded on both sides, which is
 * exactly what an edge of a closed loop needs.
 */
function crossParams(a: Point, b: Point, loop: Loop): number[] {
  const out: number[] = [];
  for (let i = 0; i < loop.length; i++) {
    const c = loop[i];
    const d = loop[(i + 1) % loop.length];
    const hit = lineLine(a, b, c, d);
    if (hit) out.push(hit.t1);
  }
  return out;
}

/**
 * The parts of `paths` that lie inside `loop`.
 *
 * Segment by segment: split at every crossing, keep the pieces whose MIDPOINT is
 * inside, and join consecutive kept pieces back into one path. The midpoint test
 * is what makes a concave boundary work without any case analysis — a segment
 * that leaves and re-enters produces two kept pieces and one gap, and the gap
 * needs no name.
 */
export function clipPaths(paths: readonly Point[][], loop: Loop): Point[][] {
  if (!isUsableLoop(loop)) return paths.map((p) => [...p]);
  const out: Point[][] = [];
  for (const path of paths) {
    let current: Point[] = [];
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i];
      const b = path[i + 1];
      // 0 and 1 bracket the segment so the loop below always has a span to walk,
      // and a crossing exactly at an endpoint collapses to a zero-length piece
      // that the length guard drops.
      const ts = [0, ...crossParams(a, b, loop), 1].sort((x, y) => x - y);
      for (let k = 0; k + 1 < ts.length; k++) {
        const t0 = ts[k];
        const t1 = ts[k + 1];
        if (t1 - t0 <= EPS) continue;
        const at = (t: number): Point => ({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
        });
        const p0 = at(t0);
        const p1 = at(t1);
        if (!pointInLoop(at((t0 + t1) / 2), loop)) {
          // Leaving the boundary ends the run; the next kept piece starts a new
          // path rather than being joined across the gap.
          if (current.length > 1) out.push(current);
          current = [];
          continue;
        }
        if (!current.length) current.push(p0);
        current.push(p1);
      }
    }
    if (current.length > 1) out.push(current);
  }
  return out;
}

/** Did clipping change anything at all? Cheap, and exact enough to trust. */
function unchanged(before: readonly Point[][], after: readonly Point[][]): boolean {
  if (before.length !== after.length) return false;
  for (let i = 0; i < before.length; i++) {
    if (before[i].length !== after[i].length) return false;
    for (let k = 0; k < before[i].length; k++) {
      if (Math.abs(before[i][k].x - after[i][k].x) > EPS) return false;
      if (Math.abs(before[i][k].y - after[i][k].y) > EPS) return false;
    }
  }
  return true;
}

/**
 * How finely a curve is tessellated for clipping.
 *
 * Relative to the entity's own size rather than absolute, so the answer does not
 * depend on whether a drawing is in millimetres or miles. A thousandth of the
 * diagonal is finer than a plotter can resolve and finer than a screen can show
 * until a drafter has zoomed a thousandfold onto the cut itself.
 *
 * ⚠ **ONE tolerance, used for the straddle TEST as well as for the cut**, and
 * the first version had two. It tested with `flatten(e, 0)` — which
 * `tessellateArc` answers with an EIGHT-segment octagon — and only tessellated
 * finely once it had decided there was something to cut. A clip taking a small
 * bite out of a circle crosses the true curve and misses the octagon, so the
 * entity would have come back whole and unclipped. Two tolerances asking one
 * question is two answers.
 */
function tolerance(b: Bounds): number {
  const diag = Math.hypot(b.maxX - b.minX, b.maxY - b.minY);
  return Math.max(diag / 1000, 1e-9);
}

/** Do two boxes miss each other entirely? The one exact, cheap rejection. */
const disjoint = (a: Bounds, b: Bounds): boolean =>
  a.maxX < b.minX || a.minX > b.maxX || a.maxY < b.minY || a.minY > b.maxY;

/**
 * `e`, limited to what is inside `loop` (spec.md §7.5).
 *
 * **An entity wholly inside comes back UNTOUCHED** — same type, same fidelity —
 * which is the case that covers almost everything in a real clipped reference.
 * Only geometry that actually STRADDLES the boundary is cut, and only that
 * geometry pays the one price this design has:
 *
 * ⚠ **A cut CURVE comes back as a polyline.** Lines and polylines are exact —
 * `flatten` of a line IS the line — so the loss is confined to an arc, circle,
 * ellipse or spline crossing the boundary, at the tolerance above. The
 * alternative was per-type parametric clipping: splitting an arc by angle, an
 * ellipse by parameter, a spline by knot. That is a fifth exhaustive switch over
 * the entity union, for exactness on the one part of the geometry a drafter has
 * just asked to be cut off. Recorded as a deliberate limit rather than built.
 */
export function clipEntity(e: Entity, loop: Loop): Entity[] {
  if (!isUsableLoop(loop)) return [e];
  if (WHOLE_OR_NOTHING.has(e.type)) return pointInLoop(anchorOf(e), loop) ? [e] : [];

  // Exact and cheap: an entity whose extents miss the boundary's extents cannot
  // have a point inside it, whatever shape either of them is.
  const box = entityBounds(e);
  if (disjoint(box, loopBounds(loop))) return [];

  const paths = flatten(e, tolerance(box));
  if (!paths.length) return [];
  const clipped = clipPaths(paths, loop);
  if (!clipped.length) return [];
  if (unchanged(paths, clipped)) return [e];

  return clipped.map((points, i) =>
    // The clipped pieces keep the ORIGINAL's id, appearance and layer: they are
    // that object seen through a window, not new objects. Nothing downstream
    // puts them in the drawing — `flattenBlockRef`'s output never enters the
    // entity table — so a shared id costs nothing and a minted one would make
    // every repaint allocate handles.
    ({
      ...makePolyline(
        `${e.id}~${i}`,
        // A cut piece is a run of straight segments by construction, so every
        // vertex has zero bulge. Said explicitly rather than left to a default:
        // `PolyVertex` requires it, and a missing bulge on a clipped arc would
        // be the one place a silent `undefined` looked like a straight line
        // that was meant.
        points.map((v) => ({ x: v.x, y: v.y, bulge: 0 })),
        false,
        e.layerId,
      ),
      color: e.color,
      linetype: e.linetype,
      lineweight: e.lineweight,
      ...(e.type === "polyline" && e.width !== undefined ? { width: e.width } : {}),
    }),
  );
}
