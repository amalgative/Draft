/**
 * ⛔ **The IN-FLIGHT rule, ONE copy for every byte-identity gate against Redline.**
 *
 * Written in `ui/common/plotDrift.test.ts` (PM, 2026-10-06) and moved here the
 * day a second gate needed it (`ipc/printDrift.test.ts`, for the vendored
 * `print/mod.rs`): two copies of a rule about when a divergence has gone on
 * too long would be the first thing to diverge. Each gate keeps its OWN record
 * of which files are in flight; only the judgement lives here.
 */
/**
 * ⛔⛔ **IN FLIGHT — a divergence Draft has PUSHED and Redline has not yet ported.**
 *
 * The landing rule (PM, 2026-10-06): Redline ports a shared file only on the owner's
 * word and only against a PUSHED Draft SHA, so Draft must push first — and stay
 * green while it waits. Each entry is that wait, written down: the file as Draft
 * has it, the file as Redline had it when Draft moved, who owes what, and when
 * the wait has gone on too long.
 *
 * ⚠⚠ **A green record is SILENT where a red one nags**, so it cannot be allowed
 * to sit. A listed file passes ONLY while ALL of these hold:
 * - Draft's file still hashes to `draft` — change it and the record must move,
 *   and Redline must be told the target moved;
 * - Redline's file still hashes to `redline` — the moment it changes, Redline
 *   has ported (delete the entry) or diverged (say so);
 * - today is not past `expires` — after that the landing has STALLED, and this
 *   fails whatever the hashes say;
 * - `draftSha` is the PUSHED Draft commit Redline ports against. It is written
 *   `PENDING-PUSH` in the commit that adds the entry, because that commit's own
 *   SHA cannot be inside it; the PM replaces it in the commit right after the
 *   push. ⚠ `PENDING-PUSH` is honoured for `PENDING_GRACE_DAYS` after
 *   `recorded` and then fails, so it cannot quietly stay unfilled; an empty or
 *   malformed value fails at once.
 *
 * ⚠ The draft-side, expiry and SHA checks run WITHOUT Redline checked out, so
 * the gate and a bare clone see them too. Only the Redline-hash check needs it.
 */
export interface InFlight {
  /** sha256 of Draft's file, as pushed. */
  readonly draft: string;
  /** sha256 of Redline's file when Draft moved — what "not yet ported" looks like. */
  readonly redline: string;
  readonly reason: string;
  /** ISO date the entry was written. */
  readonly recorded: string;
  /** ISO date after which the landing has stalled. */
  readonly expires: string;
  /** The PUSHED Draft commit Redline ports against, or `PENDING-PUSH`. */
  readonly draftSha: string;
}

export const PENDING_PUSH = "PENDING-PUSH";
export const PENDING_GRACE_DAYS = 2;

const addDays = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/**
 * Why this IN-FLIGHT entry fails, or null — a PURE function, so the clock and
 * both hashes are injected and every branch is tested without waiting.
 *
 * ⚠ `theirs` is null when Redline is not checked out: the Redline check is then
 * not made, and the rest still are.
 */
export function inFlightProblem(
  file: string,
  entry: InFlight,
  ours: string,
  theirs: string | null,
  today: string,
): string | null {
  const owed = `Redline owes the port of ${file} against Draft ${entry.draftSha}`;
  if (today > entry.expires) {
    return `the landing of ${file} STALLED: its IN-FLIGHT entry expired ${entry.expires}. ${owed}. ` +
      `Chase it, or renew the entry with a reason — do not just move the date`;
  }
  if (entry.draftSha === PENDING_PUSH) {
    const by = addDays(entry.recorded, PENDING_GRACE_DAYS);
    if (today > by) {
      return `${file}'s IN-FLIGHT draftSha is still ${PENDING_PUSH} (recorded ${entry.recorded}, due ${by}): ` +
        `the PM fills it with the PUSHED Draft SHA Redline ports against`;
    }
  } else if (!/^[0-9a-f]{7,40}$/.test(entry.draftSha)) {
    return `${file}'s IN-FLIGHT draftSha "${entry.draftSha}" is not a commit SHA — write the PUSHED ` +
      `Draft SHA, or ${PENDING_PUSH} in the commit that adds the entry`;
  }
  if (ours !== entry.draft) {
    return `Draft's ${file} changed (now ${ours}) while Redline's port of it is in flight: update its ` +
      `IN-FLIGHT draft hash and draftSha, and tell Redline the target moved`;
  }
  if (theirs !== null && theirs !== entry.redline) {
    return theirs === ours
      ? `Redline has ported ${file}: delete its IN-FLIGHT entry`
      : `Redline's ${file} changed (now ${theirs}) but is not Draft's: ${owed}, and its copy has moved ` +
        `somewhere else — reconcile before deleting the entry`;
  }
  return null;
}

export const today = (): string => new Date().toISOString().slice(0, 10);
