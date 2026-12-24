import type { Drawing } from "../../engine/scene/drawing";
import type { RedlineMarkupItem } from "../../io/redlineOverlay";
import type { Issue } from "./issue";
import { getBimState, notifyBimState } from "../state/bimDocumentStore";

/**
 * Promote a Redline review markup into a tracked warning Issue in the attached BIM document.
 * Deduplicated by `subject: "redline:" + markup.entityId` so repeated clicks never duplicate rows.
 */
export function promoteRedlineMarkupToBimIssue(
  drawing: Drawing,
  markup: RedlineMarkupItem,
): boolean {
  const state = getBimState(drawing);
  if (!state) return false;
  const subject = `redline:${markup.entityId}`;
  if (state.issues.some((iss) => iss.subject === subject)) {
    return false;
  }
  const issue: Issue = {
    kind: "orphanedDimension",
    subject,
    message: ["Redline:", markup.label, "(" + Math.round(markup.center.x) + ",", Math.round(markup.center.y) + ")"].join(" "),
    at: { x: markup.center.x, y: markup.center.y },
  };
  state.issues.push(issue);
  notifyBimState(drawing);
  return true;
}

/**
 * Promote all unresolved Redline markups into the attached BIM Issues register.
 * Returns the count of newly added issues (already-promoted markups are skipped).
 */
export function promoteAllOpenRedlineMarkups(
  drawing: Drawing,
  markups: readonly RedlineMarkupItem[],
): number {
  const state = getBimState(drawing);
  if (!state) return 0;
  let added = 0;
  for (const m of markups) {
    if (m.resolved) continue;
    const subject = `redline:${m.entityId}`;
    if (state.issues.some((iss) => iss.subject === subject)) continue;
    state.issues.push({
      kind: "orphanedDimension",
      subject,
      message: ["Redline:", m.label, "(" + Math.round(m.center.x) + ",", Math.round(m.center.y) + ")"].join(" "),
      at: { x: m.center.x, y: m.center.y },
    });
    added += 1;
  }
  if (added > 0) notifyBimState(drawing);
  return added;
}
