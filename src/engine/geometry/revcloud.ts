import type { Point } from "./vec";
import { dist } from "./vec";

/**
 * A revision cloud's geometry (spec.md §5.13).
 *
 * ⚠⚠ **A revision cloud is a POLYLINE WITH BULGES, not a new entity type.** That
 * is the whole reason it is cheap: §5.2's polyline already stores a bulge per
 * vertex, already renders, hits, snaps, plots, exports to DXF and grip-edits.
 * A `revcloud` entity would need every one of those written again to draw a
 * shape the drawing can already hold — and the conventional REVCLOUD produces a
 * polyline for exactly this reason.
 *
 * ⚠ **So there is no "cloud" to edit afterwards**, and that is honest rather
 * than a shortfall: what a drafter has after this command is a polyline they can
 * stretch, trim and erase with everything they already know. The cost is that
 * changing the arc size means drawing another one.
 */

/**
 * The bulge of one scallop.
 *
 * ⚠ `tan(θ/4)` is the bulge definition (`bulgeToArc` reads it back as
 * `4·atan(bulge)`), so this is a 110° arc — fat enough to read as a cloud at
 * plot scale and short of a semicircle, which would make neighbouring scallops
 * touch and turn the outline into a chain of circles.
 */
const SCALLOP = Math.tan((110 * Math.PI) / 180 / 4);

/** How short a segment may get before it is folded into its neighbour. */
const RUNT = 0.55;

/**
 * Walk a closed path and return the points where each scallop starts.
 *
 * ⚠⚠ **Measured along the PERIMETER, not per source segment.** A rectangle
 * clouded per-segment gives four scallops of wildly different sizes on a long
 * thin box; walking the perimeter gives one size everywhere, which is what makes
 * it read as a cloud rather than as a lumpy rectangle.
 *
 * ⚠ **The last scallop is never a runt.** Dividing a perimeter by a chosen
 * length almost never comes out whole, and the remainder — which can be a
 * fraction of a millimetre — would draw a scallop that renders as a dot on the
 * outline. The step is stretched to fit a whole number of scallops instead, so
 * every one is the same size and slightly off the requested length. Getting this
 * the other way round is what makes most hand-rolled clouds look wrong at one
 * corner.
 *
 * ⚠ A mutant swapping `round` for `ceil` SURVIVES, and that is correct: the step
 * is recomputed as `perimeter / count` either way, so both give evenly sized
 * scallops and differ only in whether they come out slightly under or over the
 * length asked for. An equivalent mutant, recorded so the survivor is not read
 * as missing cover.
 */
export function scallopPoints(path: readonly Point[], arcLength: number): Point[] {
  if (path.length < 2 || !(arcLength > 0)) return [];

  const spans: { from: Point; to: Point; length: number }[] = [];
  let perimeter = 0;
  for (let i = 0; i < path.length; i++) {
    const from = path[i];
    const to = path[(i + 1) % path.length];
    const length = dist(from, to);
    if (length <= 0) continue;
    spans.push({ from, to, length });
    perimeter += length;
  }
  if (!spans.length || perimeter <= 0) return [];

  // ⚠ At least THREE, or the "polyline" is a chord and a bulge with nothing to
  // enclose — a lens, not a cloud.
  const count = Math.max(3, Math.round(perimeter / arcLength));
  const step = perimeter / count;
  if (step < RUNT) return [];

  const out: Point[] = [];
  let walked = 0;
  let span = 0;
  let intoSpan = 0;
  for (let i = 0; i < count; i++) {
    const target = i * step;
    // Advance through the spans until the target distance falls inside one.
    while (span < spans.length - 1 && walked + spans[span].length - intoSpan < target) {
      walked += spans[span].length - intoSpan;
      intoSpan = 0;
      span++;
    }
    const s = spans[span];
    const along = target - walked + intoSpan;
    const f = s.length > 0 ? along / s.length : 0;
    out.push({ x: s.from.x + (s.to.x - s.from.x) * f, y: s.from.y + (s.to.y - s.from.y) * f });
  }
  return out;
}

/**
 * Which way the scallops bulge.
 *
 * ⚠⚠ **OUTWARD, which means the sign follows the path's WINDING.** A cloud
 * drawn round a region has to bulge away from what it is marking, or it eats
 * into the very geometry the drafter is pointing at.
 *
 * ⚠⚠ **The sign was DERIVED and it was backwards.** The argument — "the
 * shoelace area is positive counter-clockwise and a positive bulge sweeps
 * counter-clockwise, so one of them has to be flipped" — is exactly the sort
 * that sounds complete and lands on the wrong answer, and it shipped with a
 * comment saying it had been checked by looking. What settled it was measuring
 * an arc's MIDPOINT against its chord's: a positive bulge on a
 * counter-clockwise path is the outward one. **Two conventions in one sentence
 * is one too many to hold in your head; measure the result.**
 */
export function signedArea(path: readonly Point[]): number {
  // ⚠⚠ About the loop's own first point. Raw shoelace multiplies two absolute
  // coordinates together, so past about 1e9 the products swamp the shape and this
  // returns exactly 0 -- losing the SIGN, which is the only thing it is used for.
  // See `layout.ts:loopArea` for the measurements; six accumulators in this
  // repository shared the defect.
  if (path.length < 3) return 0;
  const o = path[0];
  let sum = 0;
  for (let i = 0; i < path.length; i++) {
    const a = path[i];
    const b = path[(i + 1) % path.length];
    sum += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
  }
  return sum / 2;
}

/** The vertices of a revision cloud around `path`, ready for `makePolyline`. */
export function revisionCloud(
  path: readonly Point[],
  arcLength: number,
): { x: number; y: number; bulge: number }[] {
  const points = scallopPoints(path, arcLength);
  if (!points.length) return [];
  const bulge = signedArea(points) >= 0 ? SCALLOP : -SCALLOP;
  return points.map((p) => ({ x: p.x, y: p.y, bulge }));
}

/** The four corners of a rectangle, counter-clockwise from the first corner. */
export function rectanglePath(a: Point, b: Point): Point[] {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}
