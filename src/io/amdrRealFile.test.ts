import { describe, expect, it } from "vitest";
// ⚠ `@ts-expect-error` for the same reason `rulerCheckSheet.test.ts` and
// `plotDrift.test.ts` carry it: this repo has NO `@types/node`, and
// `tsconfig.json` is a DOM config over `include: ["src"]` — deliberately, since
// nothing in a browser app should read a file. The day somebody adds the types
// these become unused-directive ERRORS and get removed.
// @ts-expect-error no @types/node in this app tsconfig
import { DatabaseSync } from "node:sqlite";
// @ts-expect-error no @types/node in this app tsconfig
import { fileURLToPath } from "node:url";
import { deserialize, SCHEMA_VERSION } from "./amdr";

/**
 * ⚠⚠ **OUR OWN PARSER READS A FILE RUST WROTE.**
 *
 * `amdrDesktopContract.test.ts` says *"the reader that settles it is in Rust,
 * not here"* and that a TypeScript test can only *"notice when the DTO grows a
 * field"*. **That was a claim about the READER, mistaken for the FORMAT being
 * unreachable.** An `.amdr` is an ordinary SQLite database — `commands/mod.rs`
 * opens it with `rusqlite` — and Node 22 ships `node:sqlite` unflagged. Nothing
 * was blocking this except the sentence.
 *
 * ⚠ Found by applying a lesson the Editor session sent back: *a blocked item is
 * a claim, and claims rot*. It had the identical case — a `.amed` sidecar
 * "unreachable" because its reader is Rust — and the identical resolution.
 *
 * ⚠⚠ **Why this is not the round trip we already have.** Every other `.amdr`
 * test builds its payload in the process that reads it, so the writer and the
 * reader agree by construction. This payload came out of RUST, on another day,
 * from the shipped desktop app. **A file we reject is a drawing that opens
 * EMPTY, and nothing else in the suite would catch it** — which is exactly how
 * this fixture failed before: it was JSON under an `.amdr` name, the app
 * answered *"file is not a database"*, and the test covering it was green
 * throughout under a comment claiming it opened the file the way the app does.
 *
 * ⚠ It does NOT test the Rust reader; it tests the CONTRACT between the halves,
 * which is the part that drifts silently. ⚠⚠ The Rust side DOES run, in the
 * `amdr-build` distrobox — 70 pass — and an earlier version of this comment said
 * otherwise because I checked the host's `PATH` instead.
 */

const AMDR = fileURLToPath(new URL("../../fixtures/ruler-check.amdr", import.meta.url));

/** The document rows, as `amdr_write` lays them out: a key/value table. */
function readDocumentRows(): Map<string, string> {
  const db = new DatabaseSync(AMDR, { readOnly: true });
  try {
    const rows = db.prepare("select key, value from document").all() as {
      key: string;
      value: string;
    }[];
    return new Map(rows.map((r) => [r.key, r.value]));
  } finally {
    db.close();
  }
}

/**
 * The document as `amdr_read` hands it to the frontend.
 *
 * ⚠⚠ **The `doc` blob is NOT the document, and assuming it was is what made the
 * first version of this test fail with "Not a valid drawing file: Required".**
 * `commands/mod.rs` overlays six things from the INDEXED tables onto the blob —
 * `version`, `name`, `handleSeq`, `activeLayerId`, `layers`, `entities` — so
 * that a row always wins over a blob written by a different build. Parsing the
 * blob alone tests something the app never sees.
 *
 * ⚠ **That message names the six now** — *"6 required fields are missing —
 * version, name, handleSeq and 3 more"* — so this failure no longer costs a
 * reading of `commands/mod.rs` to diagnose. The old wording is kept quoted above
 * because it is what the failure looked like at the time.
 *
 * ⚠ This REPLICATES the Rust overlay rather than calling it, and that limit is
 * worth stating: if `amdr_read` changes WHICH keys it overlays, this file goes
 * on agreeing with itself. What it does catch is the schema drifting from what
 * the desktop actually persists, and a table disappearing — which the first
 * test asserts directly against `sqlite_master`.
 */
function readAsTheAppDoes(): unknown {
  const db = new DatabaseSync(AMDR, { readOnly: true });
  try {
    const meta = new Map(
      (db.prepare("select key, value from document").all() as { key: string; value: string }[]).map(
        (r) => [r.key, r.value],
      ),
    );
    const layers = db
      .prepare(
        "select id, name, color, lineweight, linetype, on_ as onFlag, frozen, locked, plot from layer",
      )
      .all() as Record<string, unknown>[];
    const entities = (
      db.prepare("select data from entity").all() as { data: string }[]
    ).map((r) => JSON.parse(r.data) as unknown);

    const doc = JSON.parse(meta.get("doc") ?? "{}") as Record<string, unknown>;
    doc.version = Number(meta.get("version") ?? 0);
    doc.name = meta.get("name") ?? "Drawing";
    doc.handleSeq = Number(meta.get("handleSeq") ?? 0);
    doc.activeLayerId = meta.get("activeLayerId") ?? "0";
    doc.layers = layers.map((l) => ({
      id: l.id,
      name: l.name,
      color: l.color,
      lineweight: l.lineweight,
      linetype: l.linetype,
      on: l.onFlag !== 0,
      frozen: l.frozen !== 0,
      locked: l.locked !== 0,
      plot: l.plot !== 0,
    }));
    doc.entities = entities;
    return doc;
  } finally {
    db.close();
  }
}

describe("a real .amdr, written by the desktop app", () => {
  it("is a SQLite database with the tables the Rust writer creates", () => {
    // ⚠ Measured from the FILE, not read off the Rust source — a table renamed
    // on the other side of the IPC boundary shows up here rather than agreeing
    // with itself.
    const db = new DatabaseSync(AMDR, { readOnly: true });
    const names = (
      db.prepare("select name from sqlite_master where type='table'").all() as { name: string }[]
    ).map((r) => r.name);
    db.close();
    for (const t of ["document", "entity", "layer", "schema_version"]) {
      expect(names, `the desktop writer no longer creates "${t}"`).toContain(t);
    }
  });

  it("⚠⚠ OUR PARSER ACCEPTS THE PAYLOAD RUST WROTE — the whole point", () => {
    // The `doc` blob holds everything the indexed tables do not. If Draft's own
    // schema has drifted from what the desktop persists, this throws and a
    // drafter's saved drawing opens empty.
    expect(readDocumentRows().get("doc"), "the writer stopped emitting `doc`").toBeDefined();
    const out = deserialize(readAsTheAppDoes(), "from-disk");

    expect(out.drawing.name).toBe("Ruler check");
    // ⚠ Not just "it parsed": a file that parsed to an EMPTY drawing is the
    // failure this test exists to catch, and it would satisfy a bare `toBeDefined`.
    expect(out.drawing.layers().length, "the drawing came back with no layers").toBeGreaterThan(0);
  });

  it("⚠ the file's schema version is one this build still reads", () => {
    // The fixture was written at format 1; `amdr.ts` is at 2. `deserialize`
    // refuses only a NEWER format, so an older file must still open — that is
    // backwards compatibility, and it is the direction a drafter actually hits.
    const db = new DatabaseSync(AMDR, { readOnly: true });
    const v = db.prepare("select version from schema_version").get() as { version: number };
    db.close();
    expect(v.version).toBeLessThanOrEqual(SCHEMA_VERSION);
  });

  it("⚠ the indexed rows agree with the blob, which is what the overlay rests on", () => {
    // `amdr_read` overlays the indexed tables onto the blob so the ROWS win.
    // If the two disagree here, the overlay is silently correcting the blob and
    // nobody would know which one a drafter is actually seeing.
    const rows = readDocumentRows();
    const dto = JSON.parse(rows.get("doc")!) as { name: string; activeLayerId: string };
    expect(dto.name).toBe(rows.get("name"));
    expect(dto.activeLayerId).toBe(rows.get("activeLayerId"));
  });

  it("⚠ the reader is really reading — a wrong path fails loudly", () => {
    // POSITIVE CONTROL. Every assertion above would pass vacuously if the file
    // were silently empty or the query returned nothing.
    expect(readDocumentRows().size, "the document table came back empty").toBeGreaterThan(3);
    expect(() => new DatabaseSync(`${AMDR}.nope`, { readOnly: true })).toThrow();
  });
});
