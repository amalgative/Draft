import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see `amdrRealFile.test.ts`
import { readFileSync } from "node:fs";
// @ts-expect-error same
import { fileURLToPath } from "node:url";
import { appendVersions, forMemory, readDocument, readVersions, writeDocument, type SqlEngine } from "./amdrSqlite";
import { nodeSqlEngine } from "../testing/nodeSqlEngine";
import { useSqlEngine } from "../ipc/browserDrawings";
import { amdrAppendVersions, amdrDeliver, amdrRead, amdrReadVersions, amdrWrite, pickSaveAs } from "../ipc/commands";
import { rememberFile, resetWritten } from "../ipc/browserFiles";
import { delivered } from "../testing/vitestSetup";

/**
 * ## The BROWSER's SQLite engine, driven — `@sqlite.org/sqlite-wasm` (W2)
 *
 * ⚠⚠ **The real wrapper, the real `sqlite3.wasm`.** vitest resolves the
 * package's `node` export, which loads the same `.wasm` from disk that the
 * browser fetches — so `sqliteLoader.ts`'s deserialize/export/bind code runs
 * here exactly as in a page. What does NOT run here is Vite's asset URL for the
 * `.wasm` in a built page (see WEB_SCOPE §5).
 *
 * ⚠ Imported DYNAMICALLY, as the app does: `lazyDeps.test.ts` forbids a static
 * edge to the loader from anywhere, tests included.
 *
 * Every other file in the suite keeps Node's engine (`vitestSetup.ts`), so the
 * cross-read here is a THIRD reader and writer: the wasm engine against files
 * written by Rust and by Node's SQLite.
 */

const at = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/amdr-cross/${name}`, import.meta.url));
const bytesOf = (name: string) => new Uint8Array(readFileSync(at(name)));
const INPUT = JSON.parse(readFileSync(at("input.json"), "utf8")) as { doc: unknown; versions: unknown };

async function wasm(): Promise<SqlEngine> {
  const { loadSqlEngine } = await import("./sqliteLoader");
  return loadSqlEngine();
}

async function readBoth(engine: SqlEngine, bytes: Uint8Array) {
  const db = await engine.open(forMemory(bytes));
  try {
    return { doc: JSON.parse(readDocument(db)), log: JSON.parse(readVersions(db)!) };
  } finally {
    db.close();
  }
}

afterEach(() => useSqlEngine(nodeSqlEngine));

describe("⛔⛔ the wasm engine reads both writers' files as Node's SQLite does", () => {
  it("⛔ the DESKTOP-written file — drawing and whole log — equals Node's reading of it", async () => {
    const engine = await wasm();
    const viaWasm = await readBoth(engine, bytesOf("desktop-written.amdr"));
    const viaNode = await readBoth(nodeSqlEngine, bytesOf("desktop-written.amdr"));
    expect(viaWasm).toEqual(viaNode);
    expect(viaWasm.doc.entities.length, "read an empty drawing").toBeGreaterThan(0);
  });

  it("⛔ the BROWSER-written file too", async () => {
    const engine = await wasm();
    expect(await readBoth(engine, bytesOf("browser-written.amdr"))).toEqual(
      await readBoth(nodeSqlEngine, bytesOf("browser-written.amdr")),
    );
  });

  it("⛔⛔ a file the WASM engine writes is the file Node's engine writes — row for row", async () => {
    const engine = await wasm();
    const db = await engine.open(null);
    writeDocument(db, JSON.stringify(INPUT.doc));
    appendVersions(db, JSON.stringify(INPUT.versions));
    const bytes = db.bytes();
    db.close();
    expect(new TextDecoder().decode(bytes.subarray(0, 15))).toBe("SQLite format 3");
    // Read back through NODE — the other engine — so the writer is not judged by itself.
    expect(await readBoth(nodeSqlEngine, bytes)).toEqual(await readBoth(nodeSqlEngine, bytesOf("browser-written.amdr")));
  });

  /**
   * ⚠⚠ **`forMemory`'s reason, MEASURED at last.** W2 inferred that a WAL-mode
   * file opened IN MEMORY fails; Node's engine opens files, so it could not say.
   * This one opens memory — here is what the desktop's file does without the
   * header rewrite.
   */
  it("⚠⚠ a desktop WAL file opened in memory WITHOUT forMemory fails — the rewrite is load-bearing", async () => {
    const engine = await wasm();
    const raw = bytesOf("desktop-written.amdr");
    expect([raw[18], raw[19]]).toEqual([2, 2]);
    const attempt = async () => {
      const db = await engine.open(raw);
      try {
        return readDocument(db);
      } finally {
        db.close();
      }
    };
    // Measured 2026-09-23: `SQLITE_CANTOPEN … unable to open database file`.
    await expect(attempt()).rejects.toThrow(/CANTOPEN|unable to open/);
    // ...and the same bytes through forMemory read fine (the cases above).
  });

  it("⚠ bytes that are not a database are refused by SQLite's own words", async () => {
    const engine = await wasm();
    const db = await engine.open(new Uint8Array(4096).fill(7));
    try {
      expect(() => readDocument(db)).toThrow(/not a database/);
    } finally {
      db.close();
    }
  });
});

describe("⛔⛔ browser SAVE and OPEN of a real .amdr, on the wasm engine", () => {
  it("⛔ OPEN a desktop-written file, SAVE it, and the delivered file holds the drawing and its history", async () => {
    useSqlEngine(await wasm());
    resetWritten();
    delivered.length = 0;
    const bytes = bytesOf("desktop-written.amdr");
    const path = rememberFile({ name: "Site.amdr", arrayBuffer: async () => bytes.slice().buffer });

    const opened = JSON.parse((await amdrRead(path))!);
    const log = JSON.parse((await amdrReadVersions(path))!);
    expect(opened.entities.length).toBeGreaterThan(0);

    const target = (await pickSaveAs("Site.amdr", "Amalgative drawing", "amdr"))!;
    await amdrWrite(target, JSON.stringify(opened));
    await amdrAppendVersions(target, JSON.stringify(log));
    await amdrDeliver(target);

    expect(delivered.map((f) => f.name)).toEqual(["Site.amdr"]);
    // The DELIVERED file, read by the OTHER engine.
    const file = await readBoth(nodeSqlEngine, delivered[0]!.bytes);
    expect(file.doc).toEqual(opened);
    expect(file.log.deltas).toEqual(log.deltas);
  });
});
