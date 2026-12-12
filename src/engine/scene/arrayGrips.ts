import { angleTo, dot, normalizeAngle, sub, type Point } from "../geometry/vec";
import { arrayPlacements, refusedPlacements, type ArrayEntityFields } from "./arrayEntity";
import type { ArrayParams } from "./arrayEntity";
import type { Placement } from "./array";

/**
 * §6.10's PARAMETER GRIPS — "the arrows that change a count or a spacing by
 * dragging".
 *
 * The note that recorded this gap said exactly what was missing: "the grip
 * framework's vocabulary is positions; a grip that edits a PARAMETER is a
 * different thing and would need a role for it." It does, the role is
 * `"parameter"`, and everything else falls out of the array already being a
 * parametric entity.
 *
 * ⚠ **This module is the ONE place an array's grips are decided.** `gripPoints`
 * (positions) and `gripRoles` (meanings) are two parallel arrays that must stay
 * index-aligned, and until now each entity type derived both from its own switch
 * — which is survivable at one grip and a live trap at five. Both now map over
 * this list, so an array's grips cannot get out of step with themselves.
 *
 * ⚠ **A PATH array gets no parameter grip, and the reason is structural rather
 * than a shortcut.** `applyGripStretch` is a pure function of ONE entity: it has
 * no drawing, so it cannot find the path, cannot re-derive the placements, and
 * cannot measure a distance ALONG a curve — which is what a path array's spacing
 * IS. Approximating it with a straight-line distance would make the number a
 * drafter drags disagree with the number they typed into ARRAYEDIT for the same
 * parameter. What would clear it: the path's own arc-length stations cached on
 * the array, as the placements already are.
 *
 * Rectangular and polar have no such problem — `arrayPlacements` regenerates
 * both from parameters alone — which is why the feature stops exactly where the
 * entity stops being self-sufficient.
 */

/** What dragging a given grip means. `base` is the ordinary move. */
export type ArrayGripKind =
  | "base"
  | "columnSpacing"
  | "columnCount"
  | "rowSpacing"
  | "rowCount"
  | "fill";

export interface ArrayGrip {
  readonly at: Point;
  readonly kind: ArrayGripKind;
}

/**
 * What the undo entry for dragging this handle should say.
 *
 * ⚠ **Found by driving**: a parameter drag landed in the History panel as
 * "Stretch", which is the grip MODE's name and is what every other grip does.
 * Nothing was stretched — a count changed — and an undo list that describes the
 * gesture rather than the effect is unusable for the one thing it is for, which
 * is finding the step to go back to.
 */
export const arrayGripLabel = (kind: ArrayGripKind): string =>
  ({
    base: "Move array",
    columnSpacing: "Change the column spacing",
    columnCount: "Change the columns",
    rowSpacing: "Change the row spacing",
    rowCount: "Change the rows",
    fill: "Change the angle to fill",
  })[kind];

/** Everything this module needs of an array — not the whole entity. */
type ArrayLike = Pick<ArrayEntityFields, "params" | "at">;

const step = (from: Point, dir: Point, d: number): Point => ({
  x: from.x + dir.x * d,
  y: from.y + dir.y * d,
});

const TINY = 1e-9;
const FULL_TURN = Math.PI * 2;

/** Is this fill a whole circle? The same test `polar` makes, for the same reason. */
const isFullTurn = (fill: number): boolean => Math.abs(Math.abs(fill) - FULL_TURN) < TINY;

/**
 * Every grip an array has, in index order, base first.
 *
 * **The handles are placed where the arithmetic already puts something**, which
 * is what keeps them from lying:
 *
 * - The SPACING handle sits on the second item of its axis — the gap it names is
 *   the one between that item and the first. It is absent on an axis with only
 *   one item, because there is no gap there to show and the handle would sit on
 *   top of the count one.
 * - The COUNT handle sits one spacing PAST the last item, so dropping it where
 *   it was found leaves the count exactly as it was (`round(d / spacing)` at
 *   `spacing × count` is `count`). A handle that jumps the moment it is grabbed
 *   is worse than no handle.
 */
export function arrayGrips(e: ArrayLike): ArrayGrip[] {
  const out: ArrayGrip[] = [{ at: { ...e.at }, kind: "base" }];
  const p = e.params;

  if (p.kind === "rectangular") {
    // The COLUMN axis is the array's own angle and rows run perpendicular to it,
    // which is `arrayPlacements`' rotation read back out — so a rotated grid's
    // handles turn with it rather than staying stubbornly on world X and Y.
    const u = { x: Math.cos(p.angle), y: Math.sin(p.angle) };
    const v = { x: -u.y, y: u.x };
    const axis = (
      dir: Point,
      spacing: number,
      count: number,
      spacingKind: ArrayGripKind,
      countKind: ArrayGripKind,
    ) => {
      // A non-positive spacing would stack every handle on the base point, and
      // three grips in one place is a pick nobody can aim.
      if (!(spacing > TINY)) return;
      if (count > 1) out.push({ at: step(e.at, dir, spacing), kind: spacingKind });
      out.push({ at: step(e.at, dir, spacing * count), kind: countKind });
    };
    axis(u, p.columnSpacing, p.columns, "columnSpacing", "columnCount");
    axis(v, p.rowSpacing, p.rows, "rowSpacing", "rowCount");
    return out;
  }

  if (p.kind === "polar") {
    const r = Math.hypot(e.at.x - p.centre.x, e.at.y - p.centre.y);
    // ⚠ **A FULL ring gets no fill handle**, and that is a narrowing rather than
    // an oversight: the point `fill` names is the START angle when the fill is a
    // whole turn, so the handle would land exactly on the base grip. Two meanings
    // on one handle is what §2.5 refuses for snap markers, and for the same
    // reason — a handle has to say what it does. ARRAYEDIT's Fill still reaches
    // it, which is §11.1's rule doing its job.
    if (r > TINY && Math.abs(p.fill) > TINY && !isFullTurn(p.fill)) {
      const a = angleTo(p.centre, e.at) + p.fill;
      out.push({
        at: { x: p.centre.x + r * Math.cos(a), y: p.centre.y + r * Math.sin(a) },
        kind: "fill",
      });
    }
    return out;
  }

  return out;
}

/**
 * The parameters a parameter-grip drag produces, or null when the drag does not
 * name a usable one.
 *
 * Null means "nothing changed", which is what `applyGripMode` already does with
 * a degenerate gesture — so a drag past zero leaves the array on screen exactly
 * as it was rather than collapsing it and then refusing.
 */
export function arrayParameterEdit(
  e: ArrayLike,
  kind: ArrayGripKind,
  to: Point,
): ArrayParams | null {
  const p = e.params;

  if (p.kind === "rectangular") {
    const u = { x: Math.cos(p.angle), y: Math.sin(p.angle) };
    const v = { x: -u.y, y: u.x };
    // Projected ONTO the axis, not measured to the cursor: a drafter dragging a
    // column handle is naming a column spacing, and any sideways wander in the
    // gesture must not shorten it. This is the same reading Ortho gives a
    // constrained drag, applied to a parameter instead of a point.
    const along = (dir: Point) => dot(sub(to, e.at), dir);

    switch (kind) {
      case "columnSpacing": {
        const d = along(u);
        return d > TINY ? { ...p, columnSpacing: d } : null;
      }
      case "rowSpacing": {
        const d = along(v);
        return d > TINY ? { ...p, rowSpacing: d } : null;
      }
      case "columnCount": {
        const n = Math.round(along(u) / p.columnSpacing);
        return Number.isFinite(n) && n >= 1 ? { ...p, columns: n } : null;
      }
      case "rowCount": {
        const n = Math.round(along(v) / p.rowSpacing);
        return Number.isFinite(n) && n >= 1 ? { ...p, rows: n } : null;
      }
      default:
        return null;
    }
  }

  if (p.kind === "polar" && kind === "fill") {
    const a0 = angleTo(p.centre, e.at);
    const raw = normalizeAngle(angleTo(p.centre, to) - a0);
    // ⚠ **The array's own DIRECTION is kept.** `normalizeAngle` answers in
    // (−π, π], which says nothing about which way round the ring was built — so
    // a clockwise array dragged past its start would silently become
    // anticlockwise, reversing every item's position for a gesture that only
    // asked for a wider sweep.
    const sweep = p.fill >= 0 ? (raw <= TINY ? raw + FULL_TURN : raw) : raw >= -TINY ? raw - FULL_TURN : raw;
    return Math.abs(sweep) > TINY ? { ...p, fill: sweep } : null;
  }

  return null;
}

/**
 * The placements a parameter edit produces, or null if it produces none.
 *
 * ⚠ **Regenerated HERE rather than left to the recompute pass**, which is
 * ARRAYEDIT's own discipline in its own words: "checked BEFORE committing, so a
 * parameter that makes no array leaves the one on screen exactly as it was". A
 * grip drag makes that stricter still, because it fires on every pointer move —
 * a count dragged down through zero would flicker the array out of existence and
 * back on the way past.
 *
 * `null` for the path, deliberately: `arrayPlacements` needs the path's stations
 * and this function has no drawing to find them in. No parameter grip produces a
 * path edit, so the case is unreachable rather than unhandled — and it stays
 * written down, because the day one does the answer must not be "pass null and
 * see".
 */
export function arrayParameterPlacements(at: Point, params: ArrayParams): Placement[] | null {
  if (params.kind === "path") return null;
  const made = arrayPlacements(params, at, null);
  return refusedPlacements(made) ? null : made;
}
