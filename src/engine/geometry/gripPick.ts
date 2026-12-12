import type { GripRole } from "./gripEdit";
import type { Point } from "./vec";

/**
 * Which grips a click makes hot (spec.md §6.11).
 *
 * ⚠ **A SHARED CORNER used to move only one of its lines.** Two lines drawn to a
 * common endpoint, both selected, dragged by that endpoint: the drag found the
 * FIRST grip within tolerance and stopped, so one line followed the cursor and
 * the other stayed where it was — tearing open a corner the drafter was trying to
 * move. Reported in use.
 *
 * The fix is that a grip drag can span SEVERAL entities. What needs deciding is
 * WHICH coincident grips join, and the roles already answer it.
 */

/**
 * Roles that mean "this point of the path", and therefore JOIN at a shared point.
 *
 * ⚠ **The distinction is what a grip LEAVES ANCHORED, not where it is.** An
 * endpoint or a vertex moves that point and leaves the rest of the entity where
 * it was, so two of them at one place are a corner and dragging it should move
 * both. A MIDPOINT, a CENTRE or a construction line's THROUGH point moves the
 * WHOLE entity — so a line whose midpoint happens to touch another line's end is
 * not a corner, and joining them would drag an entity nobody grabbed by a point
 * that merely coincides. §6.11's own words: "dragging a line's endpoint changes
 * its length and angle while the far end stays put; dragging its midpoint
 * translates the whole line."
 *
 * ⚠⚠ **A polyline's SPAN grip is IN, and it was out until a drafter found it.**
 * It moves the two vertices of one side and leaves every other vertex anchored,
 * which is this rule's own criterion for joining — but the role was spelled
 * `midpoint`, so the set excluded it by name while including it by meaning. What
 * was reported: a line drawn to the middle of a rectangle's side did not move with
 * the side, though a line drawn to its CORNER moved with the corner. **Two
 * statements of one rule in two files, each correct to its own reader** — see
 * `gripEdit.ts`'s `span` for the half that was wrong.
 *
 * ⚠ **A QUADRANT is still deliberately out**, and the contrast is the whole
 * point: dragging one resizes a circle, so a line ending on a quadrant would
 * silently change the radius — it does not leave the circle anchored, it changes
 * what the circle IS. A span grip changes where one side of a path sits and
 * nothing else about it. That may be wanted one day; it is a different feature.
 *
 * `parameter` is out for the reason §6.10 gives — it does not go where it is
 * dropped — and the table edge roles are out because a lattice edge is not a
 * point of a path.
 */
const JOINING_ROLES: ReadonlySet<GripRole> = new Set<GripRole>([
  "endpoint",
  "vertex",
  "span",
]);

export interface GripCandidate {
  entityId: string;
  /** Grip positions, as DRAWN (§8.8 resolves annotative sizes first). */
  points: readonly Point[];
  /** Parallel to `points`. */
  roles: readonly GripRole[];
}

export interface GripTarget {
  entityId: string;
  /** Hot grip indices into that entity's own grip list. */
  indices: number[];
}

/**
 * The grips a click at `at` makes hot.
 *
 * The PRIMARY is the NEAREST grip within `tol` — the grip actually under the
 * cursor, and the one whose base the transform measures from — and it comes
 * FIRST in the result, with its own index first in its entity's list. Ties go to
 * the earlier candidate, which is selection order. Returns an empty array when
 * nothing is within tolerance.
 *
 * ⛔⛔ **The primary was the FIRST hit in selection order, and every joining grip
 * within `tol` OF THE CURSOR came along with it** (reported 2026-10-07: a grip
 * edit started when none was intended). The tolerance is 8 px, so two lines
 * whose ends sat a few pixels apart — both selected, neither touching — were one
 * "corner": a press on the second line's end grabbed the FIRST line's end as the
 * primary and dragged BOTH to the drop, welding two ends nobody had joined.
 * Measured in `pointerReliability.test.tsx`.
 *
 * ⚠ So joining is decided against the PRIMARY's position, within `joinTol` — a
 * corner is grips that are at ONE place, not grips that are near the cursor.
 * `joinTol` defaults to an eighth of `tol`, which is ONE PIXEL at the pane's
 * 8 px grip radius: two grips closer than that draw as one square, and a
 * drafter cannot tell them apart to choose. The pane passes its pixel
 * explicitly.
 */
export function gripsAt(
  candidates: readonly GripCandidate[],
  at: Point,
  tol: number,
  joinTol: number = tol / 8,
): GripTarget[] {
  const hits: { entityId: string; index: number; role: GripRole; at: Point; d: number }[] = [];
  for (const c of candidates) {
    for (let i = 0; i < c.points.length; i++) {
      const p = c.points[i];
      const d = Math.hypot(p.x - at.x, p.y - at.y);
      if (d <= tol) {
        hits.push({ entityId: c.entityId, index: i, role: c.roles[i], at: p, d });
      }
    }
  }
  if (!hits.length) return [];

  // ⚠ Strictly nearer replaces, so an exact tie keeps the EARLIER hit — the
  // order every coincident-grip gesture before this change was decided in.
  let primary = hits[0];
  for (const h of hits) if (h.d < primary.d) primary = h;

  // ⚠ A primary that moves its whole entity takes nothing with it, which is what
  // keeps every gesture that worked before this change working exactly as it did.
  const joined = JOINING_ROLES.has(primary.role)
    ? [
        primary,
        ...hits.filter(
          (h) =>
            h !== primary &&
            JOINING_ROLES.has(h.role) &&
            Math.hypot(h.at.x - primary.at.x, h.at.y - primary.at.y) <= joinTol,
        ),
      ]
    : [primary];

  const byEntity = new Map<string, number[]>();
  for (const h of joined) {
    const list = byEntity.get(h.entityId);
    if (list) {
      /**
       * ⚠ **One entity CAN have two joining grips at one point**, and the example
       * is a polyline drawn BACK to a vertex it already passed through — a figure
       * of eight, or a path that returns to its start without being closed. Both
       * of those vertices must move, or dragging the join tears the path open in
       * exactly the way this whole change exists to prevent.
       *
       * *(A CLOSED polyline is not an example: it stores its vertices once and
       * the closing span is implied, so there is no duplicate grip. That was the
       * first thing written here and it was wrong — a mutation survived because
       * no fixture could reach the case as described.)*
       */
      if (!list.includes(h.index)) list.push(h.index);
    } else {
      byEntity.set(h.entityId, [h.index]);
    }
  }
  return [...byEntity].map(([entityId, indices]) => ({ entityId, indices }));
}

/** Is this grip one of the hot ones? What the renderer asks per grip. */
export function isHotGrip(
  targets: readonly GripTarget[] | null,
  entityId: string,
  index: number,
): boolean {
  if (!targets) return false;
  return targets.some((t) => t.entityId === entityId && t.indices.includes(index));
}
