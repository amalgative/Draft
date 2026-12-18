/**
 * Issues (spec.md §0.6, plan.md B17).
 *
 * **NEW in Build.** Six sections of the spec promise something is *"reported"*; §0.6
 * is where they report to, and this is its model.
 *
 * ⚠ **An issue is DERIVED state. A mute is AUTHORED state.** That split is the
 * load-bearing half of §0.6 — not the three surfaces — and getting it backwards is
 * expensive in both directions:
 *
 * - **Storing issues** gives a stale defect list that outlives its own fix and has to
 *   be reconciled at load. An issue is recomputed from the model, like a view (B7).
 * - **Not storing mutes** gives a register the user cannot quiet, which is a register
 *   they stop reading — and an unread register is worse than none, because its count
 *   is trusted.
 *
 * So: `Issue` is never persisted. `IssueMute` is, and it is the only thing in this
 * file that reaches `.ambd`.
 */

import { tPlural } from "../../i18n/t";
import type { Category } from "./category";
import type { ElementId } from "./ids";

/**
 * Severity, and what each routes to (spec.md §0.6).
 *
 * ⚠ **`error` means the model or the drawing says something FALSE** — not
 * "incomplete". That distinction is what keeps the register readable: an unfinished
 * model is not a list of errors.
 */
export type IssueSeverity =
  /** False. Panel + in-view marker. */
  | "error"
  /** A legitimate intermediate state, or the designer's judgement. Panel + marker, never blocks. */
  | "warning"
  /** Happened once, nothing standing to point at. The moment, then the panel. */
  | "event";

/**
 * Every kind of issue, with the spec clause that promises it.
 *
 * ⚠ **This list and §0.6's table are two statements of one fact**, and a kind added
 * here without a row there is a report with no specified surface — which is the exact
 * gap §20's gap 4 existed to close. `issue.test.ts` holds them together.
 */
export const ISSUE_KINDS = {
  /** §4.3 — a wall join that cannot be solved. */
  unsolvableJoin: "error",
  /** §6.2 — roof edges that conflict. */
  conflictingRoofEdges: "error",
  /** §9.1 — a room that is not fully enclosed. */
  unenclosedRoom: "error",
  /** §1.6 — a material with no cut pattern, drawing a default poché. */
  missingCutPattern: "error",
  /** §1.3 — a cyclic formula. */
  cyclicFormula: "error",
  /** §3.6 — a mass-derived element that can no longer follow its face. */
  massAssociationBroken: "error",
  /** §1.8 — a titleblock field with no project field behind it. */
  missingProjectField: "error",
  /** §7.1, §7.2 — a stair or ramp that fails its code check. */
  codeCheckFailed: "warning",
  /** §13.2 — a dimension whose reference was deleted. */
  orphanedDimension: "warning",
  /** §12.5, §17.2 — anything lost crossing to IFC, DXF, PDF or a Manage row. */
  lossyExport: "event",
} as const satisfies Record<string, IssueSeverity>;

export type IssueKind = keyof typeof ISSUE_KINDS;

export function severityOf(kind: IssueKind): IssueSeverity {
  return ISSUE_KINDS[kind];
}

/**
 * A derived report about the model. **Never persisted.**
 *
 * No `id` field, deliberately: an issue's identity IS its (kind, subject) pair, so a
 * recompute produces the same issue rather than a new one, and a mute placed yesterday
 * still applies. A minted id would make every recompute a fresh set of issues that no
 * mute matched.
 */
export interface Issue {
  readonly kind: IssueKind;
  /** The element, type or datum the problem is about. Null for a model-wide event. */
  readonly subject: ElementId | null;
  /** For grouping in the panel and filtering by discipline. */
  readonly category?: Category;
  /** One sentence, in the user's terms, saying what is false. */
  readonly message: string;
  /**
   * Where the in-view marker goes, when there is a place.
   *
   * Absent for an `event` — a lossy export has no geometry to mark, which is exactly
   * why §0.6 routes events to the moment instead of to a marker.
   */
  readonly at?: { readonly x: number; readonly y: number; readonly z?: number };
}

/** An issue's identity, for matching a mute to it. */
export function issueKey(issue: Pick<Issue, "kind" | "subject">): string {
  return `${issue.kind}\u0000${issue.subject ?? ""}`;
}

/**
 * A user's decision to quiet an issue. **This is the persisted half.**
 *
 * ⚠ **A muted issue stays in the panel as muted, with its note** — it is never
 * removed. §0.6's reason: *a register that can be emptied by disagreeing with it is
 * not a register.* The status bar counts muted separately.
 */
export interface IssueMute {
  readonly kind: IssueKind;
  readonly subject: ElementId | null;
  /** Optional, and worth asking for: a mute without a reason is indistinguishable from a bug. */
  readonly note?: string;
}

/** Whether `mutes` covers `issue`. */
export function isMuted(mutes: readonly IssueMute[], issue: Issue): boolean {
  const key = issueKey(issue);
  return mutes.some((m) => issueKey(m) === key);
}

/**
 * What publishing owes the user (spec.md §12.5, §0.6).
 *
 * ⚠ **Open Errors are REPORTED with counts and publishing is not refused.** Same
 * judgement as §7.1's code check: a designer holding an intermediate state on purpose
 * will otherwise find a tool that does not check at all. A set issued with a known
 * unsolved join is a decision someone can make; one issued without being told is not.
 *
 * Muted errors are counted separately rather than omitted — a set published over three
 * muted errors is a different fact from one published clean.
 */
export function publishReport(
  issues: readonly Issue[],
  mutes: readonly IssueMute[],
): { open: number; muted: number; message: string | null } {
  const errors = issues.filter((i) => severityOf(i.kind) === "error");
  const muted = errors.filter((i) => isMuted(mutes, i)).length;
  const open = errors.length - muted;
  if (!open && !muted) return { open: 0, muted: 0, message: null };
  const bits: string[] = [];
  if (open) bits.push(tPlural("bim.plural.openErrors", open));
  if (muted) bits.push(`${muted} muted`);
  return {
    open,
    muted,
    message: `Publishing with ${bits.join(" and ")}. The set will be issued as it stands.`,
  };
}
