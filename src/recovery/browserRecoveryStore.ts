import type { RecoveryRecord, RecoveryRecords } from "../ipc/indexedDbRecovery";
import type { RecoveryEntry, RecoveryStore } from "./recoveryStore";

/**
 * **The browser's `RecoveryStore`** — W2's IndexedDB table, W2's Web Locks and
 * W2's slot migration, behind the one interface both builds share.
 *
 * ⚠ Everything here was W2's (`commands/file/recovery.ts`, `App.tsx`'s browser
 * effect) until the builds' two recovery designs were made one; what changed
 * is WHERE it runs, not what it does:
 *
 * - a copy's row id is `<visit>:<drawing id>`, and the visit holds a Web Lock
 *   for its life (`holdSessionLock`, in `platform.ts`);
 * - `list` offers only rows whose visit is not open (`pendingRecoveries`), newest
 *   first — plus, now, it ADOPTS each ended visit's lock so a second tab is not
 *   offered the same copy (the contract's rule 4; the desktop did it already);
 * - and a page asking AGAIN is answered the same — one list at a time, and a
 *   visit this page adopted is still its own to offer (`React.StrictMode`
 *   lists twice and keeps the second answer; the desktop's `recovery.rs`
 *   already skips the lock check for a session it adopted);
 * - the retired localStorage slot is moved in ONCE, before the first `list`
 *   (`migrateLegacySlot`), and offered through the same dialog.
 */

/**
 * The copies to OFFER — left by a visit that is no longer open. W2's function,
 * unchanged.
 *
 * ⚠⚠ **Two tabs share one store.** A copy written by a tab that is still open
 * is that tab's live work, not a crash; offering it here would let a Discard
 * in one tab delete the other's only safety net.
 */
export async function pendingRecoveries(
  store: RecoveryRecords,
  isLive: (session: string) => boolean,
): Promise<RecoveryRecord[]> {
  const all = await store.list();
  return all.filter((r) => !isLive(r.session)).sort((a, b) => b.autosavedAt - a.autosavedAt);
}

export interface BrowserRecoveryDeps {
  readonly records: RecoveryRecords;
  /** This page visit's id. Its lock must already be held (`holdSessionLock`). */
  readonly session: string;
  /** The visits whose pages are open now (`liveSessions`). */
  readonly liveSessions: () => Promise<Set<string>>;
  /** Take an ended visit's lock; false when another page holds it (`adoptSession`). */
  readonly adopt: (session: string) => Promise<boolean>;
  /** Move the retired slot in (`migrateLegacySlot`); run once, before the first list. */
  readonly migrate?: (records: RecoveryRecords) => Promise<unknown>;
}

export function browserRecoveryStore(deps: BrowserRecoveryDeps): RecoveryStore {
  const { records, session } = deps;
  const rowId = (key: string) => `${session}:${key}`;
  /** Visits whose rows this page has offered — the only ones it may discard from. */
  const adopted = new Set<string>();
  let migrated: Promise<unknown> | null = null;

  /**
   * ⛔⛔ **One list at a time.** `React.StrictMode` mounts, unmounts and mounts
   * `RecoveryOffer` before either list settles, and keeps the SECOND answer.
   * Run side by side, that second list asked for a lock the first was still
   * taking, was refused by its own page (Web Locks are not re-entrant), and
   * answered nothing — so the dev server never offered a copy (2026-09-23).
   */
  let listing: Promise<unknown> = Promise.resolve();
  async function listNow(): Promise<RecoveryEntry[]> {
    // ⚠ Migrated ONCE per page, and a failed move is retried by the next
    // list — `migrateLegacySlot` clears the slot only after the write.
    migrated ??= deps.migrate ? deps.migrate(records) : Promise.resolve();
    try {
      await migrated;
    } catch (err) {
      migrated = null;
      throw err;
    }
    const live = await deps.liveSessions();
    // ⛔⛔ A visit THIS page adopted holds its lock HERE, so the lock query
    // reports it open — but it is this page's to offer, not another tab's
    // live work. Without this a second `list` hid everything the first one
    // adopted, and under `React.StrictMode` (whose double mount effect throws
    // the first answer away) the dev server never offered a copy
    // (2026-09-23). No other page can hold a lock this one holds, so this
    // never exposes a visit that is open elsewhere.
    for (const s of adopted) live.delete(s);
    live.add(session);
    const pending = await pendingRecoveries(records, (s) => live.has(s));
    const out: RecoveryEntry[] = [];
    const refused = new Set<string>();
    for (const r of pending) {
      if (refused.has(r.session)) continue;
      if (!adopted.has(r.session)) {
        // ⚠ A visit another tab adopted between the query and here is skipped.
        if (!(await deps.adopt(r.session))) {
          refused.add(r.session);
          continue;
        }
        adopted.add(r.session);
      }
      out.push({
        id: r.id,
        meta: {
          label: r.name,
          originalPath: r.filePath,
          autosavedAt: r.autosavedAt,
          lastSavedAt: r.lastSavedAt,
          origin: r.origin,
        },
        fileSavedAt: r.lastSavedAt,
      });
    }
    return out;
  }

  return {
    pathsAreFiles: false,
    async write(key, copy) {
      await records.write({
        id: rowId(key),
        session,
        origin: copy.meta.origin,
        name: copy.meta.label,
        filePath: copy.meta.originalPath,
        autosavedAt: copy.meta.autosavedAt,
        lastSavedAt: copy.meta.lastSavedAt,
        doc: copy.doc,
        versions: copy.versions,
      });
    },
    async delete(key) {
      await records.delete(rowId(key));
    },
    list(): Promise<RecoveryEntry[]> {
      const run = listing.then(listNow);
      listing = run.catch(() => {});
      return run;
    },
    async read(id) {
      const r = await records.read(id);
      if (!r) throw new Error(`the recovery copy is gone: ${id}`);
      return { doc: r.doc, versions: r.versions };
    },
    async discard(id) {
      const r = await records.read(id);
      if (!r) return;
      // ⛔ Only a row this page was offered: never another open tab's live work.
      if (!adopted.has(r.session)) {
        throw new Error("that recovery copy belongs to a Draft tab that is still open");
      }
      await records.delete(id);
    },
  };
}
