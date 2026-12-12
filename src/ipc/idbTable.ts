/**
 * ## One IndexedDB object store, opened the way `tools/web-build-traps.md` §3 says
 *
 * ⚠⚠ **Extracted from W2's recovery store when W3 needed a second table** (the
 * Chromium file handles). Two copies of these rules would drift, and every rule
 * below was learned from a failure somebody shipped:
 *
 * - ⛔⛔ **`onversionchange` from version 1.** A newer build in another tab can
 *   only upgrade the database if this tab lets go; one that does not blocks the
 *   upgrade, and the new tab's `open()` never settles.
 * - ⚠⚠ **Resolved on `tx.oncomplete`, never `request.onsuccess`** — a quota
 *   error arrives on the TRANSACTION, after the request has "succeeded".
 * - ⛔ **No in-memory fallback.** No IndexedDB (a private window, a policy)
 *   REJECTS; a map that forgets on reload would report durability it does not
 *   have.
 * - ⚠ A failed open is never cached, so the next call asks the browser again.
 *
 * ⚠ The plugin sandbox DENIES the `indexedDB` global (`pluginSandbox.ts`); this
 * module is how Draft's own code reaches it, so a plugin still cannot.
 */

/** The slice of `IDBFactory` this uses — a test hands in its own. */
export type IdbFactoryLike = Pick<IDBFactory, "open">;

export interface IdbTableSpec {
  readonly database: string;
  /** ⚠ Bump ONLY with an `onupgradeneeded` branch for the old version. */
  readonly version: number;
  readonly store: string;
  readonly keyPath: string;
  /** The sentence for an open another tab is blocking — a drafter reads it. */
  readonly blocked: () => string;
}

/** One transaction: `body` issues the request, `pick` reads its result once COMMITTED. */
export type InTx = <T>(
  mode: IDBTransactionMode,
  body: (store: IDBObjectStore) => IDBRequest | void,
  pick: (request: IDBRequest | undefined) => T,
) => Promise<T>;

export function idbTable(factory: () => IdbFactoryLike, spec: IdbTableSpec): InTx {
  let cached: Promise<IDBDatabase> | null = null;

  const open = (): Promise<IDBDatabase> => {
    if (cached) return cached;
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = factory().open(spec.database, spec.version);
      } catch (e) {
        reject(e);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(spec.store)) {
          db.createObjectStore(spec.store, { keyPath: spec.keyPath });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        /**
         * ⛔⛔ Give way to a NEWER build in another tab. Closing drops this
         * connection; the next call reopens — at which point THIS page is the
         * old build and its open is refused, which is the honest outcome.
         */
        db.onversionchange = () => {
          db.close();
          cached = null;
        };
        resolve(db);
      };
      /**
       * ⚠ Another tab holds the database at an older version and has not let
       * go. Said in words, and the cache cleared so a later attempt retries.
       */
      request.onblocked = () => {
        reject(new Error(spec.blocked()));
      };
      request.onerror = () => {
        reject(request.error ?? new Error("indexedDB open failed"));
      };
    });
    cached = opening;
    opening.catch(() => {
      if (cached === opening) cached = null;
    });
    return opening;
  };

  return async (mode, body, pick) => {
    const db = await open();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(spec.store, mode);
      const request = body(tx.objectStore(spec.store)) ?? undefined;
      tx.oncomplete = () => resolve(pick(request));
      tx.onerror = () => reject(tx.error ?? request?.error ?? new Error("indexedDB transaction failed"));
      tx.onabort = () => reject(tx.error ?? new Error("indexedDB transaction aborted"));
    });
  };
}
