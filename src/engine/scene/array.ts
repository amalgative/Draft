import { t } from "../../i18n/t";
import type { Point } from "../geometry/vec";

/**
 * What an ARRAY is, as geometry (spec.md §6.10).
 *
 * Its own module for the reason `loft.ts`, `taper.ts` and `lasso.ts` are: an
 * array's three types differ only in WHERE THE ITEMS GO, and that is a geometry
 * question with an answer. Everything else about an array — that it is one
 * entity, that it is associative, that its source is reachable through source
 * edit — is the same for all three and belongs elsewhere.
 *
 * **An array is a list of PLACEMENTS**, not a list of copies. Each placement is
 * an offset and a rotation to apply to the source geometry, so nothing here needs
 * to know what is being arrayed — a line, a block reference, a solid, or all
 * three at once. That is what keeps this module honest: it can be checked
 * completely without an entity in sight.
 */

/** Where one item of an array sits, relative to the source's own position. */
export interface Placement {
  /** Offset from the source, in world XY. */
  offset: Point;
  /**
   * Extra rotation, in radians, about the item's own placed position.
   *
   * Zero for a rectangular array, and zero for a polar or path array that was
   * told not to turn its items — §6.10 makes that a choice for both, because a
   * ring of chairs faces the centre and a ring of column grid-marks does not.
   */
  turn: number;
  /**
   * Height above the SOURCE. Absent means the source's own level.
   *
   * ## ⚠⚠ A SEPARATE FIELD, AND `offset` WAS NOT WIDENED
   *
   * Making `offset` a three-component point would have changed the meaning of
   * every line that already reads it **without changing one of them** — `tsc`
   * green, the diff empty at those sites, and nothing altered for a mutation
   * test to find. **A consumer that ignores `elevation` is a FLAT array, which
   * is today's behaviour and is fine. A consumer that ignores a widened `offset`
   * is a silently WRONG one.** Reaching the third axis has to be something a
   * consumer asks for.
   *
   * ## ⚠⚠ RELATIVE, WHERE `Entity.elevation` IS ABSOLUTE
   *
   * The same noun for two things, which is deliberate — a placement is a
   * displacement, so its elevation reading as relative is natural from outside —
   * **but it makes one rule load-bearing:**
   *
   *     item.elevation = (source.elevation ?? 0) + (placement.elevation ?? 0)
   *
   * ⚠ **A consumer that ASSIGNS where it should ADD puts a level-2 item at the
   * source's own height.** `tsc` green, diff clean, and every test on a source
   * sitting at zero passes — which is most fixtures. `arrayItems` is where the
   * rule lives and `arrayLevels.test.ts` is what holds it there.
   *
   * ⚠ Sparse, absent-means-0, exactly as `Entity.elevation` is: an array that
   * has never been given levels serialises as it always did.
   */
  elevation?: number;
}

/** The item at the source's own position, which every array starts from. */
const HOME: Placement = { offset: { x: 0, y: 0 }, turn: 0 };

/**
 * §6.10's **Rectangular**: "columns, rows, and the spacing between each."
 *
 * Row-major, so item 2 of a 3-column array is the one to the RIGHT of item 1
 * rather than the one above it. That ordering is not cosmetic: §6.10 lets
 * individual items be repositioned or deleted, and an index that jumped about
 * would make "the third one" mean something different from what a drafter counts.
 *
 * Negative spacing is allowed and means what it says — the array grows left or
 * down. Other CAD programs require a positive count and express direction in the sign of
 * the spacing, and a drafter who types −2400 for the row offset means it.
 */
export function rectangular(
  columns: number,
  rows: number,
  columnSpacing: number,
  rowSpacing: number,
  levels = 1,
  levelSpacing = 0,
): Placement[] | { refused: string } {
  const why =
    countRefusal(columns, "columns") ?? countRefusal(rows, "rows") ?? countRefusal(levels, "levels");
  if (why) return { refused: why };
  if (columns === 1 && rows === 1 && levels === 1) {
    return { refused: "an array of one item by one is just the object itself." };
  }
  // Spacing of zero stacks every item on the source, which looks like nothing
  // happened and leaves a pile of coincident geometry to discover later.
  if (columns > 1 && columnSpacing === 0) {
    return { refused: "the column spacing is zero, so every column would sit on top of the last." };
  }
  if (rows > 1 && rowSpacing === 0) {
    return { refused: "the row spacing is zero, so every row would sit on top of the last." };
  }
  // ⚠ The same refusal the other two axes get, and for the same reason: a level
  // spacing of zero stacks every storey on the ground floor, which looks like
  // nothing happened and leaves coincident geometry to find later.
  if (levels > 1 && levelSpacing === 0) {
    return { refused: "the level spacing is zero, so every level would sit on top of the last." };
  }

  /**
   * ⚠⚠ **LEVEL-MAJOR, above row-major.** §6.10's ordering rule is that "the
   * third one" must mean what a drafter counts, and they count along a row, then
   * up the rows, then up the storeys. Making levels the innermost loop would
   * make item 2 of a three-column array the one ABOVE item 1 rather than beside
   * it — the same argument that fixed row-major, one axis further out.
   *
   * ⚠ `elevation` is written only when it is non-zero, so a one-level array —
   * every array that exists today — produces exactly the placements it did
   * before this parameter was added, field for field.
   */
  const out: Placement[] = [];
  for (let l = 0; l < levels; l++) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const at: Placement = { offset: { x: c * columnSpacing, y: r * rowSpacing }, turn: 0 };
        if (l !== 0) at.elevation = l * levelSpacing;
        out.push(at);
      }
    }
  }
  return out;
}

/**
 * §6.10's **Polar**: "centre point, item count, angle to fill, and whether items
 * rotate as they are copied."
 *
 * `fill` is the total angle the items span, in radians, and the items are spread
 * across it evenly. The rule that decides the spacing is the one other CAD programs
 * use and the only one that is not surprising: a FULL circle divides by the count,
 * because the last item would otherwise land on the first; a partial sweep
 * divides by count − 1, so the first and last items sit exactly on the ends of
 * the arc a drafter specified.
 *
 * `turn` says whether items rotate as they go round. Both answers are wanted and
 * §6.10 says so: a ring of chairs faces the centre, and a ring of levelling marks
 * stays upright and readable.
 *
 * The source is placed at `from`, which is where it already is — so the array's
 * first item is the object itself, exactly as the other two types do it.
 */
export function polar(
  from: Point,
  centre: Point,
  count: number,
  fill: number,
  rotateItems: boolean,
): Placement[] | { refused: string } {
  const why = countRefusal(count, "items");
  if (why) return { refused: why };
  if (count === 1) return { refused: "a polar array of one item is just the object itself." };
  if (Math.abs(fill) < 1e-9) {
    return { refused: "the angle to fill is zero, so every item would sit on top of the last." };
  }
  const radius = Math.hypot(from.x - centre.x, from.y - centre.y);
  if (radius < 1e-9) {
    // The source is AT the centre: every item lands in the same place, turned.
    // For a rotating array that is a legitimate rosette; for a non-rotating one
    // it is a pile, and saying so beats producing one.
    if (!rotateItems) {
      return { refused: "the objects are at the center point, so every item would sit on top of the last." };
    }
  }

  // A full turn puts the last item back on the first, so it is divided by the
  // count; anything less spans the ends, so it is divided by the gaps between
  // them. Compared against a full circle rather than against 2π exactly, so a
  // fill typed as 360° is not defeated by the conversion to radians.
  const full = Math.abs(Math.abs(fill) - Math.PI * 2) < 1e-9;
  const step = fill / (full ? count : count - 1);

  const out: Placement[] = [];
  for (let i = 0; i < count; i++) {
    const a = step * i;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    // Rotate the source's own position about the centre; the offset is the
    // difference, so a placement stays a delta and the source's position is not
    // baked into it.
    const dx = from.x - centre.x;
    const dy = from.y - centre.y;
    out.push({
      offset: {
        x: centre.x + dx * cos - dy * sin - from.x,
        y: centre.y + dx * sin + dy * cos - from.y,
      },
      turn: rotateItems ? a : 0,
    });
  }
  return out;
}

/** How a path array decides how many items to place and where. */
export type PathRule = { kind: "divide"; count: number } | { kind: "measure"; spacing: number };

/**
 * §6.10's **Path**: "distributes along a line, polyline, arc or spline. Divide
 * places N items evenly along the total length; Measure places items every D
 * units. Items optionally align to the path tangent."
 *
 * The path arrives already tessellated — the same stations `sweep.ts` produces —
 * so this is arc-length arithmetic over a polyline and nothing more. That is the
 * whole reason SWEEP's path machinery was worth generalising: a path array and a
 * sweep ask the same question of a path, which is "where am I at distance d".
 *
 * **Divide places its items on the ENDS as well as between them**, so `divide 5`
 * on a 100-unit path gives items at 0, 25, 50, 75 and 100 — four gaps, five
 * items, and both ends occupied. A drafter dividing a path into 4 bays expects
 * 5 posts. A closed path is the exception and for the reason a full polar sweep
 * is: the last station is the first, so it divides by the count instead.
 */
export function alongPath(
  from: Point,
  stations: readonly Point[],
  closed: boolean,
  rule: PathRule,
  align: boolean,
): Placement[] | { refused: string } {
  if (stations.length < 2) return { refused: "that path is too short to array along." };
  const runs = runningLengths(stations, closed);
  const total = runs[runs.length - 1];
  if (total < 1e-9) return { refused: "that path has no length." };

  let count: number;
  let step: number;
  if (rule.kind === "divide") {
    const why = countRefusal(rule.count, "items");
    if (why) return { refused: why };
    if (rule.count === 1) return { refused: "dividing a path into one item is just the object itself." };
    count = rule.count;
    step = total / (closed ? count : count - 1);
  } else {
    if (!(rule.spacing > 0)) return { refused: "the spacing has to be greater than zero." };
    step = rule.spacing;
    // As many as FIT, which is what Measure means — and the count includes the
    // item at distance zero, so a 100-unit path measured every 25 gets five.
    count = Math.floor(total / step + 1e-9) + 1;
    if (closed && Math.abs(count * step - total) < 1e-9) count -= 1;
    if (count < 2) {
      return { refused: t("array.refuse.nothingFits", { total: round(total), step: round(step) }) };
    }
  }

  const out: Placement[] = [];
  for (let i = 0; i < count; i++) {
    const at = pointAt(stations, runs, closed, step * i);
    out.push({
      offset: { x: at.point.x - from.x, y: at.point.y - from.y },
      // Measured from the path's START direction, not from world east: an item
      // aligned to the path must not spin when the whole path is rotated, and
      // the source was drawn against the path as it stands.
      turn: align ? at.angle - startAngle(stations, closed) : 0,
    });
  }
  return out;
}

/** Cumulative distance to each station, with the closing span when closed. */
function runningLengths(stations: readonly Point[], closed: boolean): number[] {
  const runs = [0];
  for (let i = 1; i < stations.length; i++) {
    runs.push(runs[i - 1] + dist(stations[i - 1], stations[i]));
  }
  if (closed) runs.push(runs[runs.length - 1] + dist(stations[stations.length - 1], stations[0]));
  return runs;
}

/** Where a distance along the path lands, and which way the path points there. */
function pointAt(
  stations: readonly Point[],
  runs: readonly number[],
  closed: boolean,
  d: number,
): { point: Point; angle: number } {
  const total = runs[runs.length - 1];
  // Past the end: clamped rather than wrapped for an open path, because an item
  // beyond the end has nowhere to be. A closed path wraps, which is what closed
  // means.
  const want = closed ? ((d % total) + total) % total : Math.max(0, Math.min(total, d));
  let i = 0;
  while (i + 1 < runs.length && runs[i + 1] < want) i++;
  const a = stations[i % stations.length];
  const b = stations[(i + 1) % stations.length];
  const span = runs[i + 1] - runs[i];
  const frac = span > 1e-12 ? (want - runs[i]) / span : 0;
  return {
    point: { x: a.x + (b.x - a.x) * frac, y: a.y + (b.y - a.y) * frac },
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  };
}

/** Which way the path sets off, which alignment is measured against. */
function startAngle(stations: readonly Point[], closed: boolean): number {
  void closed;
  return Math.atan2(stations[1].y - stations[0].y, stations[1].x - stations[0].x);
}

const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const round = (v: number) => Math.round(v * 1000) / 1000;

/** Counts have to be whole and positive, and saying which is wrong is the point. */
function countRefusal(n: number, what: string): string | null {
  if (!Number.isFinite(n) || !Number.isInteger(n)) return t("array.validate.whole", { what });
  if (n < 1) return t("array.validate.atLeastOne", { what });
  return null;
}

/** The placements an array of these parameters makes, or why it makes none. */
export const isRefusal = (r: Placement[] | { refused: string }): r is { refused: string } =>
  !Array.isArray(r);

/** Every array starts with the source where it already is. */
export const startsAtSource = (placements: readonly Placement[]): boolean =>
  placements.length > 0 &&
  Math.abs(placements[0].offset.x) < 1e-9 &&
  Math.abs(placements[0].offset.y) < 1e-9 &&
  Math.abs(placements[0].turn) < 1e-9;

export { HOME as sourcePlacement };
