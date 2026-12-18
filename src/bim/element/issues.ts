/**
 * The live issue set (spec.md §0.6, plan.md B17).
 *
 * **NEW in Build.** `issue.ts` says what an issue *is*; this is where the current ones come
 * from and how the surfaces find them.
 *
 * ⚠ **DERIVED, and recomputed rather than accumulated.** B17: an issue is recomputed from the
 * model like a view (B7), so `set` REPLACES — there is no `add`, and there is deliberately no
 * way to file one by hand. A store that accumulated would keep a defect alive after the fix,
 * and the panel would need a reconciliation pass that is exactly what recomputing avoids.
 *
 * ⚠ **The MUTES are not here.** They are authored, they live on the model, and they reach
 * `.ambd` — which is the whole of B17's split. This module holds only what is derived.
 */

import type { Issue } from "./issue";
import { isMuted, severityOf } from "./issue";
import type { IssueMute } from "./issue";

let current: Issue[] = [];
const listeners = new Set<() => void>();

/** Replace the live set. Called by a regeneration, and by nothing else. */
export function setIssues(issues: readonly Issue[]): void {
  current = [...issues];
  for (const l of listeners) l();
}

/** The live set. */
export function issues(): readonly Issue[] {
  return current;
}

/** Subscribe to changes. Returns an unsubscribe, matching Draft's `history.subscribe`. */
export function subscribeIssues(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * What the status bar shows (spec.md §0.6).
 *
 * ⚠ **Muted is counted SEPARATELY rather than subtracted**, because §0.6 says a muted issue
 * stays in the register as muted: *"a register that can be emptied by disagreeing with it is
 * not a register."* A single number that quietly folded mutes in would be the emptying.
 */
export interface IssueCounts {
  errors: number;
  warnings: number;
  muted: number;
}

export function countIssues(all: readonly Issue[], mutes: readonly IssueMute[]): IssueCounts {
  const counts: IssueCounts = { errors: 0, warnings: 0, muted: 0 };
  for (const i of all) {
    if (isMuted(mutes, i)) {
      counts.muted += 1;
      continue;
    }
    const severity = severityOf(i.kind);
    if (severity === "error") counts.errors += 1;
    else if (severity === "warning") counts.warnings += 1;
  }
  return counts;
}

/**
 * Issues in the order the panel lists them: errors, then warnings, then events; muted last
 * within each; then by subject so the list does not reshuffle between recomputes.
 */
export function sortedIssues(all: readonly Issue[], mutes: readonly IssueMute[]): Issue[] {
  const rank = { error: 0, warning: 1, event: 2 } as const;
  return [...all].sort(
    (a, b) =>
      rank[severityOf(a.kind)] - rank[severityOf(b.kind)] ||
      Number(isMuted(mutes, a)) - Number(isMuted(mutes, b)) ||
      (a.subject ?? "").localeCompare(b.subject ?? "") ||
      a.kind.localeCompare(b.kind),
  );
}

/**
 * Mute an issue, and tell every surface.
 *
 * ⚠ **This exists because muting through `model.addMute` alone LOOKED like it worked.** The
 * panel re-rendered from its own local state, so the row dimmed correctly — while the status bar
 * still read "1 error" and the in-view marker was still painted. Two of §0.6's three surfaces
 * were stale, and only the third was in front of whoever had just clicked.
 *
 * A mute is authored state on the model and the issue set is derived, so nothing about the
 * *issues* changed — which is exactly why nothing was notified. This is the one seam that has to
 * bridge them, and both the panel and the conductor action go through it so neither can forget.
 */
export function muteIssue(model: MuteHolder, issue: Pick<Issue, "kind" | "subject">, note?: string): void {
  model.addMute({ kind: issue.kind, subject: issue.subject, note });
  for (const l of listeners) l();
}

/** Unmute, and tell every surface. See `muteIssue`. */
export function unmuteIssue(model: MuteHolder, issue: Pick<Issue, "kind" | "subject">): void {
  model.removeMute({ kind: issue.kind, subject: issue.subject });
  for (const l of listeners) l();
}

/** Just the mute surface of the model — so this module does not depend on the whole of it. */
interface MuteHolder {
  addMute(mute: IssueMute): void;
  removeMute(target: { kind: IssueMute["kind"]; subject: string | null }): void;
}
