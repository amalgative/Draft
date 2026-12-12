import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import type { SqlDatabase, SqlEngine, SqlValue } from "./amdrSqlite";

/**
 * ## The ONE doorway to the browser's SQLite build (WEB_SCOPE W2)
 *
 * ⛔ **`@sqlite.org/sqlite-wasm`, pinned exactly** — chosen 2026-09-23 from
 * the options, where it was the one marked Recommended. The SQLite project's own build,
 * Apache-2.0 around a public-domain SQLite (its notice is SUPPLIED in
 * `tools/notices.config.json`: neither the package nor its repository ships a
 * LICENSE file).
 *
 * ⚠⚠ **Reached ONLY by `await import("../io/sqliteLoader")`** from
 * `ipc/browserDrawings.ts`, and `lazyDeps.test.ts` holds that: the module and
 * its `.wasm` are ~1.5 MB raw that a drafter who never opens or saves a drawing
 * file must not download. The `.wasm` is found by the package's own
 * `new URL("sqlite3.wasm", import.meta.url)`, which Vite emits as an asset —
 * and which it BREAKS if it pre-bundles the package in dev, hence the
 * `optimizeDeps.exclude` in `vite.config.ts`.
 *
 * ⚠ **In memory, never OPFS.** A drawing's bytes come from a picked file and
 * leave as a download (W3: a handle), so the database lives in the WASM heap
 * for exactly one read or write. That is also why no cross-origin-isolation
 * headers are needed: OPFS and its SharedArrayBuffer are the only parts of this
 * build that want them, and nothing here calls them.
 *
 * ⚠ Under vitest the package's `node` export condition resolves instead of the
 * browser one — the SAME `sqlite3.wasm`, loaded from disk — so
 * `sqliteLoader.test.ts` drives this exact wrapper against the cross-read
 * fixtures. What it cannot drive is Vite's asset URL in a real page.
 */

type Sqlite3 = Awaited<ReturnType<typeof sqlite3InitModule>>;
type OoDb = InstanceType<Sqlite3["oo1"]["DB"]>;

let ready: Promise<Sqlite3> | null = null;

class WasmDatabase implements SqlDatabase {
  constructor(
    private readonly sqlite3: Sqlite3,
    private readonly db: OoDb,
  ) {}

  exec(sql: string): void {
    this.db.exec(sql);
  }

  run(sql: string, params: readonly SqlValue[] = []): void {
    this.db.exec({ sql, bind: params.length ? ([...params] as never) : undefined });
  }

  all(sql: string, params: readonly SqlValue[] = []): Record<string, SqlValue>[] {
    return this.db.selectObjects(sql, params.length ? ([...params] as never) : undefined) as Record<
      string,
      SqlValue
    >[];
  }

  bytes(): Uint8Array {
    return this.sqlite3.capi.sqlite3_js_db_export(this.db.pointer!);
  }

  close(): void {
    this.db.close();
  }
}

export async function loadSqlEngine(): Promise<SqlEngine> {
  ready ??= sqlite3InitModule();
  let sqlite3: Sqlite3;
  try {
    sqlite3 = await ready;
  } catch (e) {
    // ⚠ Not cached: a failed fetch of the `.wasm` (offline, a stale deploy)
    // should be retried by the next OPEN, not remembered for the page's life.
    ready = null;
    throw e;
  }
  return {
    async open(bytes) {
      const db = new sqlite3.oo1.DB(":memory:", "c");
      if (bytes && bytes.byteLength) {
        /**
         * ⚠ Copied INTO the WASM heap with SQLite's own allocator, and handed
         * over with FREEONCLOSE — SQLite frees it on close, and ALSO if the
         * deserialize itself fails, so there is no path that leaks it.
         * RESIZEABLE because every write grows the file.
         */
        const p = sqlite3.wasm.allocFromTypedArray(bytes);
        const flags =
          sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE;
        const rc = sqlite3.capi.sqlite3_deserialize(
          db.pointer!,
          "main",
          p,
          bytes.byteLength,
          bytes.byteLength,
          flags,
        );
        try {
          db.checkRc(rc);
        } catch (e) {
          db.close();
          throw e;
        }
      }
      return new WasmDatabase(sqlite3, db);
    },
  };
}
