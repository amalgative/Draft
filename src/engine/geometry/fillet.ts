import { t } from "../../i18n/t";
import { lineLine } from "./intersect";
import {
  add,
  angleTo,
  dist,
  dot,
  EPS,
  isZero,
  mid,
  normalize,
  normalizeAngle,
  perpendicularFoot,
  scale,
  sub,
  TAU,
  type Point,
} from "./vec";
import type { Entity, EntityId, LineEntity } from "../scene/entity";

/**
 * FILLET and CHAMFER (spec.md §6.9).
 *
 * Both are the same construction with a different connector: find the virtual
 * corner where two lines meet, step back along each by a computed distance, join
 * those two points (with an arc for fillet, a straight line for chamfer), and
 * trim each line back to its step-back point.
 *
 * Three behaviours here are FEATURES rather than error cases, and each is easy to
 * mistake for a bug:
 *  - radius/distance ZERO makes it a clean-corner tool: extend or trim both lines
 *    to their exact intersection and create nothing;
 *  - two PARALLEL lines make FILLET ignore the radius and produce a semicircle;
 *  - the lines need not touch. The corner may be virtual, in which case filleting
 *    EXTENDS them rather than trimming.
 */

export interface FilletResult {
  /** The two lines, trimmed or extended to their step-back points. */
  lines: [LineEntity, LineEntity];
  /**
   * The connector: an arc for fillet, a line for chamfer, or null for a
   * zero-radius clean corner (the lines simply meet).
   */
  connector: Entity | null;
}

export type FilletFailure =
  | "not-lines"
  | "parallel"
  | "collinear"
  | "no-corner"
  | "too-large"
  | "degenerate";

export type FilletOutcome = { ok: true; result: FilletResult } | { ok: false; reason: FilletFailure };

/** Human-readable explanation for the command line. */
export const filletMessage = (reason: FilletFailure): string =>
  // ⚠ Resolved at CALL time. A module-level table of `t(...)` results would
  // freeze at import — the trap `t.ts` names, met here in a lookup table.
  t(
    (
      {
        "not-lines": "fillet.fail.notLines",
        parallel: "fillet.fail.parallel",
        collinear: "fillet.fail.collinear",
        "no-corner": "fillet.fail.noCorner",
        "too-large": "fillet.fail.tooLarge",
        degenerate: "fillet.fail.degenerate",
      } as const
    )[reason],
  );

/**
 * Replace whichever endpoint sits on the DISCARDED side of the corner.
 *
 * `keepDir` points from the corner toward the part the user picked, so the
 * endpoint with a positive projection along it survives and the other becomes the
 * step-back point. This is what makes fillet work identically whether the lines
 * meet in an L (corner at a shared end) or cross in an X (corner in the middle):
 * in both cases the pick decides which tail goes.
 */
function trimToward(line: LineEntity, corner: Point, keepDir: Point, to: Point): LineEntity {
  const aKeeps = dot(sub(line.a, corner), keepDir) > 0;
  return aKeeps ? { ...line, b: { ...to } } : { ...line, a: { ...to } };
}

/** The endpoint of `line` on the pick side of `corner`. */
function keptEnd(line: LineEntity, corner: Point, keepDir: Point): Point {
  return dot(sub(line.a, corner), keepDir) > 0 ? line.a : line.b;
}

/**
 * Shared setup: the virtual corner, and the unit direction along each line toward
 * the picked portion.
 */
function corner(
  l1: LineEntity,
  l2: LineEntity,
  p1: Point,
  p2: Point,
): { at: Point; d1: Point; d2: Point } | FilletFailure {
  const dir1 = normalize(sub(l1.b, l1.a));
  const dir2 = normalize(sub(l2.b, l2.a));
  if (!dir1 || !dir2) return "degenerate";

  // Unbounded on both sides: the corner may lie beyond either segment, in which
  // case the operation extends rather than trims.
  const hit = lineLine(l1.a, l1.b, l2.a, l2.b, false, false);
  if (!hit) {
    // COLLINEAR is not the same as parallel-and-offset, and must not fall through
    // to the semicircle case: segments on the SAME line have their "gap" along
    // that line, so a semicircle would loop out sideways — geometrically valid,
    // and not remotely what anyone asked for. There is simply no corner here.
    const foot = perpendicularFoot(l2.a, l1.a, l1.b);
    if (foot && isZero(dist(l2.a, foot))) return "collinear";
    return "parallel";
  }

  const at = hit.point;
  const t1 = normalize(sub(p1, at));
  const t2 = normalize(sub(p2, at));
  // A pick exactly at the corner gives no direction to work from.
  if (!t1 || !t2) return "no-corner";

  // Snap each pick direction onto its own line, so a sloppy pick still yields an
  // exact direction rather than a slightly-off one.
  const along = (dir: Point, toward: Point): Point =>
    dot(dir, toward) >= 0 ? dir : scale(dir, -1);

  return { at, d1: along(dir1, t1), d2: along(dir2, t2) };
}

/**
 * FILLET: a tangent arc of `radius` joining two lines.
 *
 * The construction is the right triangle from the corner: with `half` the
 * half-angle between the two directions, the centre sits `r / sin(half)` along
 * the bisector and each tangency point `r / tan(half)` along its own line.
 */
export function filletLines(
  l1: LineEntity,
  l2: LineEntity,
  p1: Point,
  p2: Point,
  radius: number,
  nextId: () => EntityId,
): FilletOutcome {
  const c = corner(l1, l2, p1, p2);

  if (c === "parallel") {
    // Radius is IGNORED for parallel lines: the only arc that can join them is
    // the semicircle on the gap (spec.md §6.9).
    return filletParallel(l1, l2, p1, p2, nextId);
  }
  if (typeof c === "string") return { ok: false, reason: c };
  const { at, d1, d2 } = c;

  // Zero radius is the clean-corner tool: meet exactly, add nothing.
  if (isZero(radius)) {
    return {
      ok: true,
      result: {
        lines: [trimToward(l1, at, d1, at), trimToward(l2, at, d2, at)],
        connector: null,
      },
    };
  }
  if (radius < 0) return { ok: false, reason: "degenerate" };

  const cosA = Math.max(-1, Math.min(1, dot(d1, d2)));
  const angle = Math.acos(cosA);
  // Collinear picks: no corner to round.
  if (angle < EPS || Math.abs(angle - Math.PI) < EPS) return { ok: false, reason: "no-corner" };

  const half = angle / 2;
  const tangentDist = radius / Math.tan(half);
  const centreDist = radius / Math.sin(half);

  // The fillet must fit within the available length on each side.
  const avail1 = dist(at, keptEnd(l1, at, d1));
  const avail2 = dist(at, keptEnd(l2, at, d2));
  if (tangentDist > avail1 + EPS || tangentDist > avail2 + EPS) {
    return { ok: false, reason: "too-large" };
  }

  const T1 = add(at, scale(d1, tangentDist));
  const T2 = add(at, scale(d2, tangentDist));
  const bisector = normalize(add(d1, d2));
  if (!bisector) return { ok: false, reason: "no-corner" };
  const centre = add(at, scale(bisector, centreDist));

  // Order the endpoints so the arc is the MINOR one — the fillet, not its reflex
  // complement. The fillet sweep is always π − angle, hence always under π.
  const a1 = angleTo(centre, T1);
  const a2 = angleTo(centre, T2);
  const ccwFrom1 = normalizeAngle(a2 - a1);
  const [startAngle, endAngle] = ccwFrom1 <= Math.PI ? [a1, a2] : [a2, a1];

  return {
    ok: true,
    result: {
      lines: [trimToward(l1, at, d1, T1), trimToward(l2, at, d2, T2)],
      connector: {
        // Inherits the FIRST picked entity's properties (spec.md §6.9).
        ...l1,
        id: nextId(),
        type: "arc",
        center: centre,
        radius,
        startAngle,
        endAngle,
      } as unknown as Entity,
    },
  };
}

/**
 * FILLET of two PARALLEL lines: a semicircle joining their nearest endpoints,
 * with the radius taken from half the gap rather than from the user's value.
 */
function filletParallel(
  l1: LineEntity,
  l2: LineEntity,
  p1: Point,
  p2: Point,
  nextId: () => EntityId,
): FilletOutcome {
  // Join the endpoints nearest the respective picks — that is what the user is
  // pointing at, and it is well-defined even when the lines overlap.
  const e1 = dist(p1, l1.a) <= dist(p1, l1.b) ? l1.a : l1.b;
  const e2 = dist(p2, l2.a) <= dist(p2, l2.b) ? l2.a : l2.b;
  const gap = dist(e1, e2);
  if (isZero(gap)) return { ok: false, reason: "degenerate" };

  const centre = mid(e1, e2);
  const radius = gap / 2;
  const a1 = angleTo(centre, e1);
  const a2 = angleTo(centre, e2);
  // Either ordering spans exactly π here, so the choice is arbitrary but must be
  // consistent.
  const ccw = normalizeAngle(a2 - a1);
  const [startAngle, endAngle] = ccw <= Math.PI ? [a1, a2] : [a2, a1];

  return {
    ok: true,
    result: {
      // The lines themselves are untouched: a semicircle already meets their ends.
      lines: [l1, l2],
      connector: {
        ...l1,
        id: nextId(),
        type: "arc",
        center: centre,
        radius,
        startAngle,
        endAngle,
      } as unknown as Entity,
    },
  };
}

/**
 * CHAMFER: a straight cut across the corner, `d1` back along the first line and
 * `d2` back along the second.
 *
 * Parallel lines are INVALID here — unlike fillet, there is no straight segment
 * that meets both and closes the corner (spec.md §6.9).
 */
export function chamferLines(
  l1: LineEntity,
  l2: LineEntity,
  p1: Point,
  p2: Point,
  dist1: number,
  dist2: number,
  nextId: () => EntityId,
): FilletOutcome {
  const c = corner(l1, l2, p1, p2);
  if (c === "parallel") return { ok: false, reason: "parallel" };
  if (typeof c === "string") return { ok: false, reason: c };
  const { at, d1, d2 } = c;

  if (dist1 < 0 || dist2 < 0) return { ok: false, reason: "degenerate" };
  if (isZero(dist1) && isZero(dist2)) {
    return {
      ok: true,
      result: {
        lines: [trimToward(l1, at, d1, at), trimToward(l2, at, d2, at)],
        connector: null,
      },
    };
  }

  if (dist1 > dist(at, keptEnd(l1, at, d1)) + EPS) return { ok: false, reason: "too-large" };
  if (dist2 > dist(at, keptEnd(l2, at, d2)) + EPS) return { ok: false, reason: "too-large" };

  const T1 = add(at, scale(d1, dist1));
  const T2 = add(at, scale(d2, dist2));
  if (isZero(dist(T1, T2))) return { ok: false, reason: "degenerate" };

  return {
    ok: true,
    result: {
      lines: [trimToward(l1, at, d1, T1), trimToward(l2, at, d2, T2)],
      connector: { ...l1, id: nextId(), type: "line", a: T1, b: T2 } as unknown as Entity,
    },
  };
}

/** Both operands must be straight for now. */
export const isFilletable = (e: Entity): e is LineEntity => e.type === "line";

export { TAU };
