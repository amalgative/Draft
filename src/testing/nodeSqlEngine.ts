// @ts-expect-error no @types/node in this app tsconfig; see `siblingRepos.ts` beside this
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
// @ts-expect-error same
import { tmpdir } from "node:os";
import type { SqlDatabase, SqlEngine, SqlValue } from "../io/amdrSqlite";

/**
 * ## The `.amdr` engine vitest uses — Node's own SQLite (WEB_SCOPE W2)
 *
 * ⚠⚠ **A REAL SQLite, not a stand-in.** `amdrSqlite.ts` is the browser's second
 * writer of the desktop's format, and a fake engine would test it against my
 * idea of SQLite. Node 22 ships `node:sqlite` (3.51 here, measured), so every
 * vitest file that saves or opens a drawing now goes through the real format.
 *
 * ⚠ **Node's binding cannot open bytes in memory** — there is no
 * `sqlite3_deserialize` in it — so each database is a file in a private temp
 * directory, read back whole by `bytes()`. The browser engine keeps it in
 * memory; the difference is below the interface.
 *
 * ⚠ `TMPDIR` must be on disk on this machine (`vitest-edquot-tmpfs`): these are
 * small, but every save in the suite makes one.
 */
class NodeDatabase implements SqlDatabase {
  private readonly db: {
    exec(sql: string): void;
    prepare(sql: string): {
      run(...p: unknown[]): unknown;
      all(...p: unknown[]): Record<string, SqlValue>[];
    };
    close(): void;
  };

  constructor(
    private readonly dir: string,
    private readonly file: string,
    DatabaseSync: new (file: string) => NodeDatabase["db"],
  ) {
    this.db = new DatabaseSync(file);
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  run(sql: string, params: readonly SqlValue[] = []): void {
    this.db.prepare(sql).run(...params);
  }

  all(sql: string, params: readonly SqlValue[] = []): Record<string, SqlValue>[] {
    // ⚠ Spread into plain objects: node hands back null-prototype rows, which
    // `toEqual` against a literal would report as a difference.
    return this.db
      .prepare(sql)
      .all(...params)
      .map((r) => ({ ...r }));
  }

  bytes(): Uint8Array {
    // ⚠ A no-op in rollback mode; if a WAL-mode file was ever opened unpatched,
    // this is what puts its frames back into the file being read.
    this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    return new Uint8Array(readFileSync(this.file) as ArrayLike<number>);
  }

  close(): void {
    this.db.close();
    rmSync(this.dir, { recursive: true, force: true });
  }
}

export const nodeSqlEngine: SqlEngine = {
  async open(bytes) {
    /**
     * ⚠ Imported on first USE, not at the top: `vitestSetup.ts` installs this
     * engine in EVERY test file, and most never open a drawing — so they do not
     * load the module, or print Node's "SQLite is experimental" warning.
     */
    // ⛔ A COMPUTED specifier, so vite's import analysis never sees it: in a
    // jsdom `.test.tsx` file a literal `import("node:sqlite")` — even a dynamic
    // one never reached — failed the whole FILE ("Cannot bundle built-in
    // module"). Six UI test files went red at the first W2 gate for it.
    const builtin = ["node", "sqlite"].join(":");
    const { DatabaseSync } = (await import(/* @vite-ignore */ builtin)) as {
      DatabaseSync: new (file: string) => NodeDatabase["db"];
    };
    const dir = mkdtempSync(`${tmpdir()}/amdr-`) as string;
    const file = `${dir}/drawing.amdr`;
    if (bytes) writeFileSync(file, bytes);
    return new NodeDatabase(dir, file, DatabaseSync);
  },
};
