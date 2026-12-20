/**
 * Revisions (spec.md §12.4) — **Phase 3, slice 5. The last item in Phase 3's own scope line.**
 *
 * **NEW in Build.** ⚠ This slice exists because `ROADMAP.md`'s Phase 3 row names *"revisions"*
 * among the phase's scope, and slice 4 marked the phase done without them. A gate being met is
 * not a phase being finished, which is the distinction this project runs on.
 *
 * ⚠ **A revision is PROJECT-level; a cloud is VIEW-level.** §12.4's first two clauses put them
 * in different places on purpose: the record (*"number, date, description, issued-by"*) is one
 * fact about the project, and the clouds are many marks in many views that all cite it. Storing
 * a revision on a sheet would make the same revision several records that could disagree about
 * their own date.
 *
 * ⚠ **THE SHEET'S REVISION IS DERIVED, AND THIS SLICE DELETES A STORED ONE.** §12.4: *"the
 * revision schedule in the titleblock lists the revisions on that sheet automatically, from the
 * clouds placed on its views."* Slice 2 put a placeholder `revision: string` on `Sheet` so a
 * titleblock had something to read, and said in its own comment that it was not a revision
 * system. It is now a second source of truth for something computable, so it goes — the same
 * judgement B17 makes about issues and §12.2 makes about titleblock fields.
 *
 * ⚠ **A consequence of following §12.4 literally, worth stating rather than discovering:** a
 * revision with no clouds appears on NO sheet. That is right for a revision — a revision is a
 * change, and a change nobody marked is a change nobody can find — but it means the FIRST
 * issue of a set (P1, "issued for planning", nothing clouded) shows an empty schedule. §12.4
 * describes clouds as the source and does not describe an exception, so this follows it. If
 * that turns out to be wrong in practice, the fix is a per-sheet "issued in" list, and it is a
 * spec question rather than a bug.
 */

import type { Point } from "../../engine/viewport/camera";
import type { Sheet } from "./sheet";

/** §12.4's project-level record. */
export interface Revision {
  readonly id: string;
  /** The user's own designation — "P1", "C2", "A". Not derived, not sequential by force. */
  number: string;
  /** ISO date, as everything dated in this model is. */
  date: string;
  description: string;
  issuedBy: string;
  /**
   * ⚠ **Issuing LOCKS it** (§12.4), and this flag is the lock.
   *
   * *"A revision that can be edited after issue makes the whole set undefendable, which is the
   * one thing a drawing set exists to be."* Every mutation checks it, and `revisionRefusal`
   * is the single place that says so — a second copy of that check would eventually disagree
   * with this one, and the disagreement would be silent.
   */
  issued: boolean;
}

/**
 * §12.4's revision cloud — placed in a view, citing a revision.
 *
 * ⚠ **View-owned like annotation** (B8): a `viewId`, not a list of them. A change visible in a
 * plan and a section is two clouds, correctly, because a reader of the plan must see the mark
 * on the plan.
 */
export interface RevisionCloud {
  readonly id: string;
  readonly viewId: string;
  /** ⚠ Which revision this mark cites. A cloud with no revision is a scribble. */
  readonly revisionId: string;
  /** The clouded area, as two opposite corners in MODEL units. */
  from: Point;
  to: Point;
}

/** The scallop radius, in PAPER millimetres (§13.1) — the drafting convention is about this. */
export const CLOUD_SCALLOP_MM = 4;

/** Revisions in issue order — deterministic (invariant 11), numerically where the numbers are. */
export function sortedRevisions(items: readonly Revision[]): Revision[] {
  return [...items].sort((a, b) =>
    a.number.localeCompare(b.number, undefined, { numeric: true }) || a.id.localeCompare(b.id),
  );
}

/**
 * Whether a revision may still be edited, and why not if not (§12.4).
 *
 * ⚠ **One place, returning a REASON.** An agent and a schedule both consume refusals and
 * neither can see that nothing happened, so the reason has to come back rather than a boolean.
 */
export function revisionRefusal(rev: Revision | undefined, what: string): string | null {
  if (!rev) return `There is no such revision — ${what} needs one.`;
  if (!rev.issued) return null;
  return (
    `Revision ${rev.number} is issued and cannot be changed — ` +
    `${what} starts the NEXT revision. Create a new revision first.`
  );
}

/**
 * §12.4's titleblock schedule: **the revisions on this sheet, from the clouds on its views.**
 *
 * ⚠ **Derived on every read, never stored.** This is the function that replaces slice 2's
 * `Sheet.revision` placeholder, and the reason the placeholder had to go: a stored string and
 * a set of clouds are two answers to one question, and the stored one is wrong the moment a
 * cloud is added.
 */
export function revisionsOnSheet(
  sheet: Sheet,
  clouds: readonly RevisionCloud[],
  revisions: readonly Revision[],
): Revision[] {
  const viewIds = new Set(sheet.viewports.map((v) => v.viewId));
  const cited = new Set(clouds.filter((c) => viewIds.has(c.viewId)).map((c) => c.revisionId));
  return sortedRevisions(revisions.filter((r) => cited.has(r.id)));
}

/** Return every sheet whose placed viewports contain at least one cloud citing `revisionId`. */
export function sheetsCitingRevision(
  revisionId: string,
  sheets: readonly Sheet[],
  clouds: readonly RevisionCloud[],
): Sheet[] {
  const viewIds = new Set(clouds.filter((c) => c.revisionId === revisionId).map((c) => c.viewId));
  if (viewIds.size === 0) return [];
  return sheets
    .filter((s) => s.viewports.some((vp) => viewIds.has(vp.viewId)))
    .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
}

/**
 * The revision schedule as a titleblock reads it — one line per revision, latest last.
 *
 * ⚠ **Empty when there are no clouds**, and §1.8's machinery reports that exactly as it reports
 * any other empty field. A sheet in its first issue genuinely has no revisions.
 */
export function revisionSchedule(revisions: readonly Revision[]): string {
  return sortedRevisions(revisions)
    .map((r) => `${r.number}  ${r.date}  ${r.description}${r.issuedBy ? `  ${r.issuedBy}` : ""}`)
    .join("\n");
}

/**
 * The scalloped outline of a cloud, as closed polyline vertices with **bulges**.
 *
 * ⚠ **The scallop is sized in PAPER units and the extent in MODEL units**, which is the same
 * split §13.1 makes for text and §2.2's bubble makes for grids: the clouded AREA is a fact
 * about the building, the size of the bumps is a fact about the sheet. A cloud whose scallops
 * scaled with the drawing would be unreadable at 1:200 and absurd at 1:20.
 *
 * ⚠ **Real arcs, via Draft's `bulge`, not a straight-segment approximation.** The first draft
 * here emitted line segments per scallop, on the reasoning that a cloud carries no measurement
 * and only owes being noticeable. That was solving a problem Draft had already solved:
 * `PolyVertex.bulge` is in the vendored entity model, the renderer draws it, and the DXF writer
 * writes it — so the approximation would have been more code producing a worse drawing. **±1 is
 * a semicircle**, which is the drafting convention for a revision cloud.
 *
 * ⚠ **The bulge is POSITIVE, and I got this backwards first.** The rectangle is traversed
 * counter-clockwise; a positive bulge arcs counter-clockwise from each vertex to the next,
 * which puts the scallops OUTSIDE. I reasoned my way to `-1` and wrote a confident comment
 * explaining why — and a preview screenshot at that zoom was far too small to contradict it.
 *
 * ⚠ **What settled it was a test against `bulgeToArc`, the engine's OWN maths** — the same
 * function the renderer and the DXF writer use — asserting every arc midpoint falls outside
 * the clouded rectangle. **A sign convention is not something to reason about when the code
 * that consumes it is one import away.**
 */
export function cloudVertices(
  from: Point,
  to: Point,
  scallopModel: number,
): { x: number; y: number; bulge: number }[] {
  const minX = Math.min(from.x, to.x);
  const maxX = Math.max(from.x, to.x);
  const minY = Math.min(from.y, to.y);
  const maxY = Math.max(from.y, to.y);
  const r = Math.max(scallopModel, 1e-6);

  const corners: Point[] = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];

  const vertices: { x: number; y: number; bulge: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len <= 0) continue;
    // ⚠ At least one scallop per side even on a tiny cloud, or a small clouded area would come
    // out a plain rectangle — which reads as a viewport frame, not a revision.
    const n = Math.max(1, Math.round(len / (r * 2)));
    for (let s = 0; s < n; s++) {
      const t = (s / n) * len;
      vertices.push({
        x: a.x + ((b.x - a.x) / len) * t,
        y: a.y + ((b.y - a.y) / len) * t,
        // A semicircle bulging outward. See the sign note above.
        bulge: 1,
      });
    }
  }
  // ⚠ No closing vertex is pushed: the polyline is `closed`, so the last bulge arcs back to the
  // first. Repeating the start point would put a zero-length arc there and leave a visible nick.
  return vertices;
}
