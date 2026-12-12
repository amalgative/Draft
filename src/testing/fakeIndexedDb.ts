import type { IdbFactoryLike } from "../ipc/idbTable";

/**
 * ## A hand-written fake of the few IndexedDB calls `ipc/idbTable.ts` makes
 *
 * ⚠⚠ There is no `fake-indexeddb` in this repo and adding one is a dependency
 * decision. Moved here from `indexedDbRecovery.test.ts` when W3 added a second
 * table, so both are tested against ONE imitation of the specification.
 *
 * ⚠ **Deliberately ADVERSARIAL where the traps are:** a request's `onsuccess`
 * fires BEFORE its transaction completes (so a store resolving on the request
 * is caught), a transaction can fail AFTER its request succeeded (the quota
 * case), and `versionchange` and `blocked` can be raised.
 *
 * ⚠⚠ **Values are `structuredClone`d on `put`, as a browser does** — so a test
 * handing it an object with methods (a fake file handle) is REFUSED here just as
 * `web-build-traps.md` §1 says a real IndexedDB refuses one. A real
 * `FileSystemFileHandle` clones; a fake does not.
 *
 * ⛔ What this cannot prove: that a real browser behaves like the fake.
 */

export interface FakeOptions {
  blocked?: boolean;
  failCommit?: boolean;
}

class FakeDb {
  closed = false;
  onversionchange: (() => void) | null = null;
  readonly objectStoreNames = { contains: (n: string) => this.stores.has(n) };
  constructor(
    readonly stores: Map<string, Map<string, unknown>>,
    readonly opts: FakeOptions,
    readonly log: string[],
  ) {}
  createObjectStore(name: string) {
    this.stores.set(name, new Map());
  }
  close() {
    this.closed = true;
  }
  transaction(name: string, mode: string) {
    if (this.closed) throw new Error("InvalidStateError: the connection is closed");
    const data = this.stores.get(name)!;
    const staged = new Map(data);
    const tx: Record<string, unknown> = { error: null, oncomplete: null, onerror: null, onabort: null };
    const request = (result: () => unknown) => {
      const req: Record<string, unknown> = { result: undefined, error: null, onsuccess: null };
      setTimeout(() => {
        req.result = result();
        this.log.push("request.success");
        (req.onsuccess as (() => void) | null)?.();
        // ⚠ The transaction settles LATER than its request, as in a browser.
        setTimeout(() => {
          if (this.opts.failCommit && mode === "readwrite") {
            tx.error = new Error("QuotaExceededError");
            this.log.push("tx.error");
            (tx.onerror as (() => void) | null)?.();
            return;
          }
          for (const [k, v] of staged) data.set(k, v);
          for (const k of [...data.keys()]) if (!staged.has(k)) data.delete(k);
          this.log.push("tx.complete");
          (tx.oncomplete as (() => void) | null)?.();
        }, 5);
      }, 0);
      return req;
    };
    tx.objectStore = () => ({
      // ⚠ Cloned at the CALL, as `IDBObjectStore.put` does: an uncloneable
      // value throws `DataCloneError` synchronously, never later on a timer.
      put: (r: { id: string }) => {
        const copy = structuredClone(r);
        return request(() => {
          staged.set(r.id, copy);
        });
      },
      get: (id: string) => request(() => staged.get(id)),
      getAll: () => request(() => [...staged.values()]),
      delete: (id: string) =>
        request(() => {
          staged.delete(id);
        }),
    });
    return tx;
  }
}

export function fakeFactory(opts: FakeOptions = {}) {
  const stores = new Map<string, Map<string, unknown>>();
  const log: string[] = [];
  const dbs: FakeDb[] = [];
  const opened: [string, number][] = [];
  let upgraded = false;
  const factory: IdbFactoryLike = {
    open(name: string, version?: number) {
      opened.push([name, version ?? 0]);
      const req: Record<string, unknown> = {};
      setTimeout(() => {
        if (opts.blocked) {
          (req.onblocked as () => void)();
          return;
        }
        const db = new FakeDb(stores, opts, log);
        dbs.push(db);
        req.result = db;
        // ⚠ The first open of a database is its upgrade, as in a browser.
        if (!upgraded) {
          upgraded = true;
          (req.onupgradeneeded as () => void)();
        }
        (req.onsuccess as () => void)();
      }, 0);
      return req as unknown as IDBOpenDBRequest;
    },
  };
  return { factory, stores, log, dbs, opened };
}
