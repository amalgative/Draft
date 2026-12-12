import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see `amdrRealFile.test.ts`
import { readFileSync } from "node:fs";
// @ts-expect-error same
import { fileURLToPath } from "node:url";
import {
  appendVersions,
  forMemory,
  readDocument,
  readVersions,
  writeDocument,
  type SqlDatabase,
} from "./amdrSqlite";
import { nodeSqlEngine } from "../testing/nodeSqlEngine";
import { deserialize } from "./amdr";

/**
 * ## ⛔⛔ TWO WRITERS, ONE FORMAT — the cross-read, both ways (WEB_SCOPE W2)
 *
 * The desktop writes `.amdr` in Rust; since W2 the browser writes it in
 * TypeScript (`amdrSqlite.ts`). A drawing saved by either must open identically
 * in the other, and **the proof has to read FILES the other side wrote** — a
 * writer checked against its own reader agrees with itself about any field it
 * drops (`round-trip-compared-to-itself`).
 *
 * `fixtures/amdr-cross/` holds ONE input and TWO files made from it:
 * - `desktop-written.amdr` — by RUST (`amdr_write` + `amdr_append_versions`);
 * - `browser-written.amdr` — by `amdrSqlite.ts` on a real SQLite (Node's).
 *
 * | direction | where it is proven |
 * |---|---|
 * | desktop file → browser reader | HERE, against an expectation written from the input, not from either reader |
 * | desktop file → browser OPEN, every `Drawing` field | `openCarriesEveryField.test.ts`, its `desktop-written` half |
 * | browser file → desktop reader | `browser_written_amdr_reads_as_the_desktop_reads_it` in `src-tauri/src/commands/mod.rs` |
 *
 * ⚠ Each committed file is also checked against what its writer writes NOW —
 * here for the browser's, in Rust for the desktop's — so a change to either
 * writer fails until the fixtures are regenerated (`AMDR_CROSS_WRITE=1`, below,
 * says how), rather than the proof going quietly stale.
 */

const at = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/amdr-cross/${name}`, import.meta.url));
const bytesOf = (name: string) => new Uint8Array(readFileSync(at(name)));

/**
 * ▶ **Regenerating:** `AMDR_CROSS_WRITE=1 npx vitest run
 * src/io/openCarriesEveryField.test.ts` (the TypeScript half, beside the
 * every-field drawing it is made from), then the Rust half
 * (`cargo test --lib regenerate_the_cross_read_fixture -- --ignored` in
 * `src-tauri/`). Always both — the two files must share one input.
 */
type Json = Record<string, unknown>;
const INPUT = JSON.parse(readFileSync(at("input.json"), "utf8")) as { doc: Json; versions: Json };

async function withFile<T>(bytes: Uint8Array | null, body: (db: SqlDatabase) => T): Promise<T> {
  const db = await nodeSqlEngine.open(bytes ? forMemory(bytes) : null);
  try {
    return body(db);
  } finally {
    db.close();
  }
}

/**
 * ⚠⚠ **What `amdr_read` hands the frontend for this input — written from the
 * INPUT and the Rust's rules, not from either reader.** The blob is the document
 * less `layers` and `entities`; the four scalars and both tables are overlaid;
 * a layer comes back WHOLE (columns + `layerExtras`); an entity as its row.
 */
function expectedRead(doc: Json): Json {
  const { layers, entities, ...rest } = doc as { layers: Json[]; entities: Json[] } & Json;
  return {
    ...rest,
    version: doc.version,
    name: doc.name,
    handleSeq: doc.handleSeq,
    activeLayerId: doc.activeLayerId,
    // ⚠ WHOLE since `layerExtras` (2026-09-23): the nine columns plus every
    // other field, folded back in by the reader. Until then, the nine alone.
    layers,
    entities: entities.map((e) => ({ id: e.id, type: e.type, layerId: e.layerId, data: e.data })),
  };
}

/** Every row of every table, so two files can be compared by CONTENT (not page layout). */
function allRows(db: SqlDatabase): Record<string, unknown[]> {
  const tables = db
    .all("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .map((r) => String(r.name));
  return Object.fromEntries(tables.map((t) => [t, db.all(`SELECT * FROM "${t}" ORDER BY rowid`)]));
}

/** The schema as SQLite recorded it, whitespace-normalised (the two transcriptions indent differently). */
function schemaOf(db: SqlDatabase): string[] {
  return db
    .all("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name")
    .map((r) => `${r.type} ${r.name} ${r.tbl_name} ${String(r.sql ?? "").replace(/\s+/g, " ")}`);
}

describe("⛔⛔ a DESKTOP-written .amdr, through the BROWSER's reader", () => {
  it("⚠ the fixture really is the desktop's — a WAL-mode file, as only `ensure_schema` makes one", () => {
    // POSITIVE CONTROL for provenance. `amdrSqlite.ts` never sets WAL, so a file
    // whose header says WAL was not written by it. Measured: bytes 18–19 are 2 2.
    const b = bytesOf("desktop-written.amdr");
    expect([b[18], b[19]], "desktop-written.amdr is not a WAL file — was it written by the browser writer?").toEqual([2, 2]);
    const own = bytesOf("browser-written.amdr");
    expect([own[18], own[19]]).toEqual([1, 1]);
  });

  it("⛔⛔ the drawing reads as the Rust's rules say it must — every key", async () => {
    const read = JSON.parse(await withFile(bytesOf("desktop-written.amdr"), readDocument)) as Json;
    const want = expectedRead(INPUT.doc);
    // Key by key first, so a failure NAMES the field rather than printing a wall.
    expect(Object.keys(read).sort()).toEqual(Object.keys(want).sort());
    for (const k of Object.keys(want)) expect(read[k], `field "${k}"`).toEqual(want[k]);
  });

  it("⛔⛔ the version log reads back whole — deltas, marks, snapshots, branches, shared, head", async () => {
    const log = JSON.parse((await withFile(bytesOf("desktop-written.amdr"), readVersions))!) as Json;
    const input = INPUT.versions as {
      deltas: { branch: string; seq: number }[];
      marks: unknown[];
      snapshots: unknown[];
      branches: { name: string }[];
      shared: unknown[];
      current: string;
    };
    const bySeq = (a: { branch: string; seq: number }, b: { branch: string; seq: number }) =>
      a.branch.localeCompare(b.branch) || a.seq - b.seq;
    expect(log.deltas).toEqual([...input.deltas].sort(bySeq));
    expect(log.marks).toEqual(input.marks);
    expect(log.snapshots).toEqual(input.snapshots);
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    expect([...(log.branches as { name: string }[])].sort(byName)).toEqual([...input.branches].sort(byName));
    expect(log.shared).toEqual(input.shared);
    expect(log.current).toBe(input.current);
    // ⚠ Non-vacuity: every table the log has is exercised by this input.
    for (const k of ["deltas", "marks", "snapshots", "branches", "shared"] as const) {
      expect((input[k] as unknown[]).length, `the input has no ${k} — this proves nothing about them`).toBeGreaterThan(0);
    }
  });

  it("⚠ and the two files read IDENTICALLY through one reader", async () => {
    const [d, b] = await Promise.all(
      ["desktop-written.amdr", "browser-written.amdr"].map((f) =>
        withFile(bytesOf(f), (db) => ({ doc: JSON.parse(readDocument(db)), log: JSON.parse(readVersions(db)!) })),
      ),
    );
    expect(b).toEqual(d);
  });

  it("⚠ what it reads is a drawing the app accepts, not merely JSON", async () => {
    const read = JSON.parse(await withFile(bytesOf("desktop-written.amdr"), readDocument));
    const out = deserialize(read, "x");
    expect(out.drawing.layers().length).toBeGreaterThan(1);
    expect(out.drawing.totalCount).toBeGreaterThan(0);
  });
});

/**
 * ⛔⛔ **The FILES, not what a reader makes of them.** Both readers overlay the
 * tables onto the blob, so a writer that left `layers` IN the blob — or dropped
 * a key the overlay then supplies — reads identically and is still a different
 * file. Every row of every table is compared; a column holding JSON is compared
 * as a VALUE, because serde_json sorts keys and `JSON.stringify` does not.
 */
function rowsAsValues(db: SqlDatabase): Record<string, unknown[]> {
  const parse = (v: unknown) => {
    try {
      return typeof v === "string" && /^[[{]/.test(v) ? JSON.parse(v) : v;
    } catch {
      return v;
    }
  };
  const out: Record<string, unknown[]> = {};
  for (const [table, rows] of Object.entries(allRows(db))) {
    out[table] = (rows as Record<string, unknown>[]).map((r) =>
      Object.fromEntries(Object.entries(r).map(([k, v]) => [k, parse(v)])),
    );
  }
  return out;
}

describe("⛔⛔ the two writers make the same FILE", () => {
  it("⛔⛔ every row of every table, desktop against browser", async () => {
    const desktop = await withFile(bytesOf("desktop-written.amdr"), rowsAsValues);
    const browser = await withFile(bytesOf("browser-written.amdr"), rowsAsValues);
    expect(Object.keys(browser)).toEqual(Object.keys(desktop));
    for (const table of Object.keys(desktop)) {
      expect(browser[table], `table "${table}"`).toEqual(desktop[table]);
    }
    expect(desktop.version_delta!.length, "no log rows — the comparison is vacuous there").toBeGreaterThan(0);
  });
});

describe("⛔ the two writers make the SAME schema", () => {
  it("⛔ sqlite_master of a desktop file equals one the browser writer makes today", async () => {
    // Measured from files: a table added on either side fails HERE, rather than
    // a transcription agreeing with itself.
    const desktop = await withFile(bytesOf("desktop-written.amdr"), schemaOf);
    const browser = await withFile(null, (db) => {
      writeDocument(db, JSON.stringify(INPUT.doc));
      return schemaOf(db);
    });
    expect(browser).toEqual(desktop);
    expect(desktop.length, "the desktop file has no schema — the comparison is vacuous").toBeGreaterThan(8);
  });
});

describe("⚠ the committed browser-written file is what the browser writer writes NOW", () => {
  it("⚠ row for row — or regenerate: AMDR_CROSS_WRITE=1, both halves", async () => {
    const committed = await withFile(bytesOf("browser-written.amdr"), allRows);
    const fresh = await withFile(null, (db) => {
      writeDocument(db, JSON.stringify(INPUT.doc));
      appendVersions(db, JSON.stringify(INPUT.versions));
      return allRows(db);
    });
    expect(fresh, "the browser writer changed — regenerate BOTH fixtures (AMDR_CROSS_WRITE=1, see the top of this file for which test file)").toEqual(committed);
  });
});

/**
 * ⛔⛔ **WAS A PINNED LOSS; NOW FIXED** (decided 2026-09-23: fix it,
 * additively). W2 found the format dropping a layer's `transparency`,
 * `plotStyle` and `parent` on BOTH writers — nine columns, and layers removed
 * from the blob — and pinned it here so it would fail the day it was fixed. It
 * did. Both writers now keep every non-column layer field under `layerExtras`
 * in the blob; `layerFieldsSurvive.test.ts` holds every `Layer` field, read from
 * the type's source, on both paths.
 */
describe("⛔ the three layer fields the format used to drop come out of a DESKTOP file", () => {
  it("⛔ transparency, plotStyle and parent, read from what Rust wrote", async () => {
    const inWalls = (INPUT.doc.layers as Json[]).find((l) => l.id === "walls")!;
    expect(inWalls, "the input lost its extras — this measures nothing").toMatchObject({
      transparency: 0.5,
      plotStyle: "Screened",
      parent: "0",
    });
    const read = JSON.parse(await withFile(bytesOf("desktop-written.amdr"), readDocument)) as Json;
    const outWalls = (read.layers as Json[]).find((l) => l.id === "walls")!;
    for (const k of ["transparency", "plotStyle", "parent"]) {
      expect(outWalls[k], `the desktop file lost layer ${k}`).toEqual(inWalls[k]);
    }
  });
});

describe("forMemory — a WAL-mode file, opened without its WAL", () => {
  it("rewrites header bytes 18–19 from WAL to rollback, on a COPY", () => {
    const b = bytesOf("desktop-written.amdr");
    const out = forMemory(b);
    expect([out[18], out[19]]).toEqual([1, 1]);
    expect([b[18], b[19]], "the caller's bytes were changed").toEqual([2, 2]);
    expect(out.subarray(20)).toEqual(b.subarray(20));
  });

  it("leaves a rollback file and a non-database alone", () => {
    const own = bytesOf("browser-written.amdr");
    expect(forMemory(own)).toBe(own);
    const junk = new Uint8Array(200).fill(2);
    expect(forMemory(junk)).toBe(junk);
  });
});
