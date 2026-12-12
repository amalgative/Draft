/**
 * ## Which page visits are still OPEN — so recovery does not offer live work
 *
 * ⚠⚠ Two tabs of Draft share one recovery store. Each page holds a Web Lock
 * named for its session for as long as it lives; the browser releases it when
 * the page goes — closed, crashed or discarded — so a copy whose session holds
 * no lock was left behind, and one whose session does is another tab's LIVE
 * work (`pendingRecoveries`).
 *
 * ⚠ Without Web Locks (none of the browsers Draft targets, but a policy can
 * remove it) every copy reads as left behind. That errs toward OFFERING: the
 * worst outcome is a live tab's copy offered in a second tab, and Restore there
 * opens a duplicate rather than losing anything.
 */

const PREFIX = "amalgative-draft-session:";

export interface LocksLike {
  request(name: string, cb: () => Promise<unknown>): Promise<unknown>;
  request(
    name: string,
    options: { ifAvailable: boolean },
    cb: (lock: unknown) => Promise<unknown>,
  ): Promise<unknown>;
  query(): Promise<{ held?: { name?: string }[] }>;
}

const locks = (): LocksLike | null =>
  (typeof navigator !== "undefined" && (navigator as { locks?: LocksLike }).locks) || null;

/** A fresh id for this page visit. */
export function newSessionId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Hold this visit's lock until the page goes. */
export function holdSessionLock(session: string): void {
  // ⚠ The callback's promise never settles: the lock is held for the page's
  // life and released by the browser, not by us.
  locks()
    ?.request(`${PREFIX}${session}`, () => new Promise<never>(() => {}))
    .catch(() => {
      // ⚠ Swallowed: a lock that could not be taken leaves this visit looking
      // CLOSED to another tab, which errs toward offering its copies — the
      // direction the header explains is safe. There is nothing to tell the
      // drafter they could act on.
    });
}

/** The sessions whose pages are open now. */
export async function liveSessions(): Promise<Set<string>> {
  const l = locks();
  if (!l) return new Set();
  const { held = [] } = await l.query();
  return new Set(
    held.map((h) => h.name ?? "").filter((n) => n.startsWith(PREFIX)).map((n) => n.slice(PREFIX.length)),
  );
}

/**
 * **Take over an ENDED visit's lock**, so no other tab is offered its copies
 * while this one is — the recovery contract's rule 4 (`recoveryStore.ts`),
 * which the desktop keeps with a file lock.
 *
 * Resolves true when this page now holds it (held until the page goes, so
 * "Later" means the next visit), false when some other open page does — that
 * page's own visit, or a tab that adopted it first.
 *
 * ⚠ `ifAvailable`, never waiting: a lock held by a LIVE tab is released only
 * when that tab closes, and waiting for it would hang the offer.
 *
 * ⚠ Without Web Locks it answers true — the header's direction: err toward
 * offering, where the worst case is a duplicate, never a loss.
 */
export async function adoptSession(session: string, api: LocksLike | null = locks()): Promise<boolean> {
  if (!api) return true;
  let granted!: (ok: boolean) => void;
  const answer = new Promise<boolean>((r) => (granted = r));
  api
    .request(`${PREFIX}${session}`, { ifAvailable: true }, (lock) => {
      granted(lock !== null);
      // ⚠ Held for the page's life when granted; released at once when not.
      return lock === null ? Promise.resolve() : new Promise<never>(() => {});
    })
    .catch(() => granted(true));
  return await answer;
}
