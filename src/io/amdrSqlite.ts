/**
 * ## The `.amdr` format, written and read WITHOUT Rust (WEB_SCOPE W2)
 *
 * ⛔⛔ **THE SECOND WRITER OF ONE FORMAT.** The desktop writes `.amdr` in
 * `src-tauri/src/commands/mod.rs` (`ensure_schema`, `amdr_write`,
 * `amdr_append_versions`, `amdr_read`, `amdr_read_versions`); a browser has no
 * Rust, so this file does the same five things against any SQLite engine that
 * can hold a database in memory. **Every function here is a transcription of its
 * Rust namesake, and says where it deviates.** A file either side writes must
 * read identically on the other — `amdrCrossRead.test.ts` (TypeScript) and
 * `browser_written_amdr_reads_as_the_desktop_reads_it` (Rust) are the proof, and
 * both read FILES, not this module's idea of them.
 *
 * ⚠⚠ **The engine is an interface, not a package.** Nothing here imports a
 * SQLite build: the browser's comes through `sqliteLoader.ts` (lazy, one
 * doorway), and vitest's is Node's own `node:sqlite` (`nodeSqlEngine.ts`). The
 * format logic is therefore tested against a real SQLite in every run, whatever
 * the browser build ships.
 *
 * ⚠ **Deviations from the Rust, all deliberate:**
 * - No `PRAGMA journal_mode = WAL`. An in-memory database has no WAL, and the
 *   desktop switches a file to WAL itself the first time it opens one — so a
 *   browser-written file arrives in rollback mode and leaves the desktop in WAL,
 *   and neither reader cares.
 * - Object KEY ORDER in the JSON text differs (serde_json sorts, `JSON.stringify`
 *   keeps insertion order). Both readers parse, so no reader can see it; the
 *   cross-read tests compare parsed values for that reason.
 */

/** What a SQLite cell holds, as every engine hands it to JavaScript. */
export type SqlValue = string | number | bigint | null | Uint8Array;

/** One open database. Synchronous, because every engine this targets is. */
export interface SqlDatabase {
  /** Run one or more statements with no parameters and no result. */
  exec(sql: string): void;
  /** Run one statement with positional (`?1`…) parameters. */
  run(sql: string, params?: readonly SqlValue[]): void;
  /** Every row of one statement, as objects keyed by column name. */
  all(sql: string, params?: readonly SqlValue[]): Record<string, SqlValue>[];
  /** The whole database as a file's bytes. */
  bytes(): Uint8Array;
  close(): void;
}

/** Something that can open a database from a file's bytes, or an empty one. */
export interface SqlEngine {
  open(bytes: Uint8Array | null): Promise<SqlDatabase>;
}

/** `AMDR_SCHEMA` in `mod.rs` — the `.amdr` TABLE schema, not `amdr.ts`'s DTO version. */
export const AMDR_TABLE_SCHEMA = 1;

/**
 * `ensure_schema`'s statements, less the WAL pragma (see the file note).
 *
 * ⛔ **Transcribed, and checked against the Rust from FILES** — the cross-read
 * test compares `sqlite_master` of a desktop-written file with one written
 * here, so a table added on either side fails there rather than agreeing with
 * itself. The Rust's explanatory comments are not repeated; read them there.
 */
export const AMDR_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS document (
    key   TEXT PRIMARY KEY,
    value TEXT
);
CREATE TABLE IF NOT EXISTS layer (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    color      TEXT NOT NULL,
    lineweight REAL NOT NULL,
    linetype   TEXT NOT NULL,
    on_        INTEGER NOT NULL,
    frozen     INTEGER NOT NULL,
    locked     INTEGER NOT NULL,
    plot       INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS entity (
    id       TEXT PRIMARY KEY,
    type     TEXT NOT NULL,
    layer_id TEXT NOT NULL,
    data     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS entity_layer ON entity(layer_id);
CREATE TABLE IF NOT EXISTS version_delta (
    branch TEXT NOT NULL,
    seq    INTEGER NOT NULL,
    label  TEXT NOT NULL,
    time   INTEGER NOT NULL,
    author TEXT NOT NULL,
    data   TEXT NOT NULL,
    PRIMARY KEY (branch, seq)
);
CREATE TABLE IF NOT EXISTS version_branch (
    name        TEXT PRIMARY KEY,
    from_branch TEXT,
    fork_at     INTEGER NOT NULL,
    created_at  INTEGER NOT NULL,
    author      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS version_head (
    id     INTEGER PRIMARY KEY CHECK (id = 1),
    branch TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS version_snapshot (
    branch TEXT NOT NULL,
    at     INTEGER NOT NULL,
    state  TEXT NOT NULL,
    PRIMARY KEY (branch, at)
);
CREATE TABLE IF NOT EXISTS version_mark (
    branch TEXT NOT NULL,
    at     INTEGER NOT NULL,
    name   TEXT NOT NULL,
    time   INTEGER NOT NULL,
    author TEXT NOT NULL,
    PRIMARY KEY (branch, at, name)
);
CREATE TABLE IF NOT EXISTS version_shared (
    room   TEXT NOT NULL,
    branch TEXT NOT NULL,
    n      INTEGER NOT NULL,
    PRIMARY KEY (room, branch)
);
`;

const MAGIC = "SQLite format 3\u0000";

/**
 * A file's bytes, made safe to open IN MEMORY.
 *
 * ⛔⛔ **Every desktop `.amdr` is a WAL-mode database** — `ensure_schema` sets it —
 * and says so in header bytes 18 and 19 (both `2`). MEASURED on
 * `fixtures/ruler-check.amdr` and `fixtures/amdr-cross/desktop-written.amdr`.
 * An engine that opens bytes IN MEMORY has no WAL file and no shared memory to
 * read one with — and MEASURED on the browser's engine (`@sqlite.org/sqlite-wasm`,
 * `sqliteLoader.test.ts`): the desktop's file deserialized unpatched fails its
 * first query with `SQLITE_CANTOPEN: unable to open database file`; patched, it
 * reads. (Node's engine opens a FILE and copes either way, which is why W2 could
 * only infer this until the wasm engine arrived.)
 *
 * ⚠ Setting them to `1` (rollback journal) opens the file without its WAL, and
 * it LOSES NOTHING here: a downloaded or uploaded
 * `.amdr` is one file, and whatever an uncheckpointed `-wal` beside it held on
 * the drafter's disk never reached the browser at all. The desktop checkpoints
 * on close, so a file it finished writing has nothing in a WAL.
 *
 * ⚠ A copy is patched, never the caller's bytes — those may be a `File`'s
 * buffer the drafter will be handed back.
 */
export function forMemory(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 100) return bytes;
  for (let i = 0; i < MAGIC.length; i++) {
    if (bytes[i] !== MAGIC.charCodeAt(i)) return bytes;
  }
  if (bytes[18] !== 2 && bytes[19] !== 2) return bytes;
  const copy = bytes.slice();
  copy[18] = 1;
  copy[19] = 1;
  return copy;
}

/** `ensure_schema`, less the pragma. */
export function ensureSchema(db: SqlDatabase): void {
  db.exec(AMDR_SCHEMA_SQL);
  const [row] = db.all("SELECT COUNT(*) AS n FROM schema_version");
  if (Number(row?.n ?? 0) === 0) {
    db.run("INSERT INTO schema_version (version) VALUES (?1)", [AMDR_TABLE_SCHEMA]);
  }
}

// --- serde_json's accessors, as the Rust uses them --------------------------

type Json = unknown;

/** `Value::to_string()` — a missing key is `Null`, which prints `null`. */
const toJsonText = (v: Json): string => (v === undefined ? "null" : JSON.stringify(v));

/** `v[key]` — indexing a non-object yields `Null`, never a throw. */
function at(v: Json, key: string): Json {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, Json>)[key]
    : undefined;
}

const asStr = (v: Json): string | undefined => (typeof v === "string" ? v : undefined);
const asF64 = (v: Json): number | undefined => (typeof v === "number" ? v : undefined);
const asBool = (v: Json): boolean | undefined => (typeof v === "boolean" ? v : undefined);
/**
 * `as_i64` answers only for an INTEGER. ⚠ serde_json keeps `1.0` a float and
 * refuses it here, where `JSON.parse` has already made it `1`; no writer on
 * either side emits a float where an integer belongs, so the two cannot meet.
 */
const asI64 = (v: Json): number | undefined =>
  typeof v === "number" && Number.isSafeInteger(v) ? v : undefined;
const asArray = (v: Json): Json[] | undefined => (Array.isArray(v) ? v : undefined);

/** A statement run inside BEGIN/COMMIT, rolled back on any failure — the Rust's `tx`. */
function inTransaction(db: SqlDatabase, body: () => void): void {
  db.exec("BEGIN");
  try {
    body();
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/**
 * `amdr_write`: the document keys, the `doc` blob, and both tables rewritten.
 *
 * ⚠ The error text for bad JSON is the Rust's, so a drafter reading either
 * build's failure sees one sentence.
 */
export function writeDocument(db: SqlDatabase, docJson: string): void {
  let doc: Json;
  try {
    doc = JSON.parse(docJson);
  } catch (e) {
    throw new Error(`bad document json: ${String(e)}`);
  }
  ensureSchema(db);

  // `rest` is the document less layers and entities — see the Rust's ⚠⚠ note —
  // plus `layerExtras`, every layer field the nine columns cannot hold.
  let rest: Json = doc;
  if (doc !== null && typeof doc === "object" && !Array.isArray(doc)) {
    const {
      layers: _layers,
      entities: _entities,
      [LAYER_EXTRAS]: _stale,
      ...others
    } = doc as Record<string, Json>;
    const extras = layerExtrasOf(at(doc, "layers"));
    rest = extras ? { ...others, [LAYER_EXTRAS]: extras } : others;
  }

  inTransaction(db, () => {
    const keys: [string, string][] = [
      ["version", toJsonText(at(doc, "version"))],
      ["name", asStr(at(doc, "name")) ?? "Drawing"],
      ["handleSeq", toJsonText(at(doc, "handleSeq"))],
      ["activeLayerId", asStr(at(doc, "activeLayerId")) ?? "0"],
      ["doc", toJsonText(rest)],
    ];
    for (const [key, val] of keys) {
      db.run(
        `INSERT INTO document (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = ?2`,
        [key, val],
      );
    }

    db.run("DELETE FROM layer");
    for (const l of asArray(at(doc, "layers")) ?? []) {
      db.run(
        `INSERT INTO layer (id, name, color, lineweight, linetype, on_, frozen, locked, plot)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
        [
          asStr(at(l, "id")) ?? "",
          asStr(at(l, "name")) ?? "",
          asStr(at(l, "color")) ?? "#ffffff",
          asF64(at(l, "lineweight")) ?? 0.25,
          asStr(at(l, "linetype")) ?? "Continuous",
          (asBool(at(l, "on")) ?? true) ? 1 : 0,
          (asBool(at(l, "frozen")) ?? false) ? 1 : 0,
          (asBool(at(l, "locked")) ?? false) ? 1 : 0,
          (asBool(at(l, "plot")) ?? true) ? 1 : 0,
        ],
      );
    }

    db.run("DELETE FROM entity");
    for (const e of asArray(at(doc, "entities")) ?? []) {
      db.run("INSERT INTO entity (id, type, layer_id, data) VALUES (?1, ?2, ?3, ?4)", [
        asStr(at(e, "id")) ?? "",
        asStr(at(e, "type")) ?? "",
        asStr(at(e, "layerId")) ?? "0",
        asStr(at(e, "data")) ?? "{}",
      ]);
    }
  });
}

/**
 * `amdr_append_versions` — append-only, idempotent on the primary keys.
 *
 * ⚠ The same INSERT OR IGNORE / upsert / MAX per table as the Rust, because
 * those ARE the log's rules (why each is what it is is written there).
 */
export function appendVersions(db: SqlDatabase, json: string): void {
  let payload: Json;
  try {
    payload = JSON.parse(json);
  } catch (e) {
    throw new Error(`bad version json: ${String(e)}`);
  }
  ensureSchema(db);

  inTransaction(db, () => {
    for (const d of asArray(at(payload, "deltas")) ?? []) {
      const seq = asI64(at(d, "seq"));
      if (seq === undefined) throw new Error("a delta has no seq");
      db.run(
        `INSERT OR IGNORE INTO version_delta (branch, seq, label, time, author, data)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
        [
          asStr(at(d, "branch")) ?? "main",
          seq,
          asStr(at(d, "label")) ?? "",
          asI64(at(d, "time")) ?? 0,
          asStr(at(d, "author")) ?? "",
          toJsonText(at(d, "data")),
        ],
      );
    }
    for (const s of asArray(at(payload, "snapshots")) ?? []) {
      const pos = asI64(at(s, "at"));
      if (pos === undefined) throw new Error("a snapshot has no position");
      db.run(
        `INSERT INTO version_snapshot (branch, at, state) VALUES (?1, ?2, ?3)
         ON CONFLICT(branch, at) DO UPDATE SET state = ?3`,
        [asStr(at(s, "branch")) ?? "main", pos, toJsonText(s)],
      );
    }
    for (const m of asArray(at(payload, "marks")) ?? []) {
      db.run(
        `INSERT OR IGNORE INTO version_mark (branch, at, name, time, author)
         VALUES (?1, ?2, ?3, ?4, ?5)`,
        [
          asStr(at(m, "branch")) ?? "main",
          asI64(at(m, "at")) ?? 0,
          asStr(at(m, "name")) ?? "",
          asI64(at(m, "time")) ?? 0,
          asStr(at(m, "author")) ?? "",
        ],
      );
    }
    for (const b of asArray(at(payload, "branches")) ?? []) {
      db.run(
        `INSERT OR IGNORE INTO version_branch
           (name, from_branch, fork_at, created_at, author)
         VALUES (?1, ?2, ?3, ?4, ?5)`,
        [
          asStr(at(b, "name")) ?? "",
          asStr(at(b, "from")) ?? null,
          asI64(at(b, "forkAt")) ?? 0,
          asI64(at(b, "createdAt")) ?? 0,
          asStr(at(b, "author")) ?? "",
        ],
      );
    }
    for (const r of asArray(at(payload, "shared")) ?? []) {
      db.run(
        `INSERT INTO version_shared (room, branch, n) VALUES (?1, ?2, ?3)
         ON CONFLICT(room, branch) DO UPDATE SET n = MAX(n, ?3)`,
        [asStr(at(r, "room")) ?? "", asStr(at(r, "branch")) ?? "main", asI64(at(r, "n")) ?? 0],
      );
    }
    const head = asStr(at(payload, "current"));
    if (head !== undefined) {
      db.run(
        `INSERT INTO version_head (id, branch) VALUES (1, ?1)
         ON CONFLICT(id) DO UPDATE SET branch = ?1`,
        [head],
      );
    }
  });
}

const str = (v: SqlValue | undefined): string => (typeof v === "string" ? v : String(v ?? ""));
const num = (v: SqlValue | undefined): number => Number(v ?? 0);
/** Rust's `s.parse::<i64>()` — digits with an optional sign, nothing else. */
const parseI64 = (s: string | undefined): number | undefined =>
  s !== undefined && /^[+-]?\d+$/.test(s) ? Number(s) : undefined;
const parseJsonOr = (s: string, fallback: Json): Json => {
  try {
    return JSON.parse(s) as Json;
  } catch {
    return fallback;
  }
};

/**
 * `amdr_read`: the blob, with the indexed tables overlaid — as a JSON string,
 * because that is what `amdrRead` hands `deserialize` on both builds.
 *
 * ⚠ The SELECTs are the Rust's text exactly. Neither has an ORDER BY, so row
 * order is the engine's scan order — rowid order for these tables — and that
 * order is PAINT order for entities. Two readers that phrased the query
 * differently could disagree about what covers what.
 */
export function readDocument(db: SqlDatabase): string {
  ensureSchema(db);
  const meta = new Map<string, string>();
  for (const r of db.all("SELECT key, value FROM document")) meta.set(str(r.key), str(r.value));

  const name = meta.get("name") ?? "Drawing";
  const version = parseI64(meta.get("version")) ?? AMDR_TABLE_SCHEMA;
  const handleSeq = parseI64(meta.get("handleSeq")) ?? 0;
  const activeLayerId = meta.get("activeLayerId") ?? "0";

  const layers = db
    .all("SELECT id, name, color, lineweight, linetype, on_, frozen, locked, plot FROM layer")
    .map((r) => ({
      id: str(r.id),
      name: str(r.name),
      color: str(r.color),
      lineweight: num(r.lineweight),
      linetype: str(r.linetype),
      on: num(r.on_) !== 0,
      frozen: num(r.frozen) !== 0,
      locked: num(r.locked) !== 0,
      plot: num(r.plot) !== 0,
    }));
  const entities = db.all("SELECT id, type, layer_id, data FROM entity").map((r) => ({
    id: str(r.id),
    type: str(r.type),
    layerId: str(r.layer_id),
    data: str(r.data),
  }));

  const blob = meta.has("doc") ? parseJsonOr(meta.get("doc")!, null) : null;
  const doc: Record<string, Json> =
    blob !== null && typeof blob === "object" && !Array.isArray(blob)
      ? (blob as Record<string, Json>)
      : {};
  const extras = doc[LAYER_EXTRAS];
  delete doc[LAYER_EXTRAS];
  doc.version = version;
  doc.name = name;
  doc.handleSeq = handleSeq;
  doc.activeLayerId = activeLayerId;
  doc.layers = layers.map((l) => withExtras(l, extras));
  doc.entities = entities;
  return JSON.stringify(doc);
}

/**
 * ## Layer fields the `layer` table has no column for — `amdr_write`'s rule
 *
 * ⛔⛔ **The format used to DROP them, on the desktop too** (found by W2's
 * cross-read, fixed 2026-09-23 on the ruling to fix it, additively). The
 * table has nine columns and `layers` is removed from the `doc` blob, so a
 * layer's `transparency`, `plotStyle` and `parent` were written by `serialize`
 * and existed in no file.
 *
 * ▶ **Additive:** every NON-column field of each layer goes into the blob under
 * `layerExtras`, keyed by layer id. The columns and their rows do not change
 * shape; an older build reads the rows as always and ignores a blob key it does
 * not know. **GENERIC on purpose** — a field added to `Layer` tomorrow survives
 * without anyone remembering this file, which is the defect's own shape.
 * `layerFieldsSurvive.test.ts` enumerates `Layer` from its source to hold that.
 *
 * ⚠ On read the COLUMNS WIN: an extra that names a column is ignored, because
 * the rows are authoritative for what they hold (the overlay's rule).
 */
export const LAYER_EXTRAS = "layerExtras";
const LAYER_COLUMNS = ["id", "name", "color", "lineweight", "linetype", "on", "frozen", "locked", "plot"];

function layerExtrasOf(layers: Json): Record<string, Record<string, Json>> | null {
  const out: Record<string, Record<string, Json>> = {};
  for (const l of asArray(layers) ?? []) {
    const id = asStr(at(l, "id"));
    if (id === undefined || l === null || typeof l !== "object" || Array.isArray(l)) continue;
    const extra = Object.fromEntries(
      Object.entries(l as Record<string, Json>).filter(([k]) => !LAYER_COLUMNS.includes(k)),
    );
    if (Object.keys(extra).length) out[id] = extra;
  }
  return Object.keys(out).length ? out : null;
}

function withExtras(layer: Record<string, Json> & { id: string }, extras: Json): Record<string, Json> {
  const mine = at(extras, layer.id);
  if (mine === null || typeof mine !== "object" || Array.isArray(mine)) return layer;
  const extra = Object.fromEntries(
    Object.entries(mine as Record<string, Json>).filter(([k]) => !LAYER_COLUMNS.includes(k)),
  );
  return { ...extra, ...layer };
}

/** `amdr_read_versions` — null when the file holds no log at all. */
export function readVersions(db: SqlDatabase): string | null {
  ensureSchema(db);
  const deltas = db
    .all("SELECT branch, seq, label, time, author, data FROM version_delta ORDER BY branch, seq")
    .map((r) => ({
      branch: str(r.branch),
      seq: num(r.seq),
      label: str(r.label),
      time: num(r.time),
      author: str(r.author),
      data: parseJsonOr(str(r.data), null),
    }));
  const marks = db
    .all("SELECT branch, at, name, time, author FROM version_mark ORDER BY branch, at")
    .map((r) => ({
      branch: str(r.branch),
      at: num(r.at),
      name: str(r.name),
      time: num(r.time),
      author: str(r.author),
    }));
  const snapshots = db
    .all("SELECT state FROM version_snapshot ORDER BY branch, at")
    .map((r) => parseJsonOr(str(r.state), null));
  const branches = db
    .all("SELECT name, from_branch, fork_at, created_at, author FROM version_branch")
    .map((r) => ({
      name: str(r.name),
      from: r.from_branch === null || r.from_branch === undefined ? null : str(r.from_branch),
      forkAt: num(r.fork_at),
      createdAt: num(r.created_at),
      author: str(r.author),
    }));
  const shared = db.all("SELECT room, branch, n FROM version_shared").map((r) => ({
    room: str(r.room),
    branch: str(r.branch),
    n: num(r.n),
  }));
  const [head] = db.all("SELECT branch FROM version_head WHERE id = 1");

  if (!deltas.length && !marks.length && !snapshots.length && !branches.length && !shared.length) {
    return null;
  }
  return JSON.stringify({
    deltas,
    marks,
    snapshots,
    branches,
    current: head ? str(head.branch) : "main",
    shared,
  });
}
