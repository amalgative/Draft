use std::path::PathBuf;

use rusqlite::{params, Connection};
use tauri::{AppHandle, Manager};

/// `.amdr` schema version understood by this build.
const AMDR_SCHEMA: i64 = 1;

/// Create the `.amdr` tables if absent.
///
/// Rust owns the SCHEMA but not the GEOMETRY: `entity.data` is an opaque JSON
/// string written by the frontend. `id`, `type` and `layer_id` are real columns
/// so they can be indexed and queried (partial loads by layer, later), but Rust
/// never parses an entity. That seam keeps the entity model in TypeScript only —
/// adding an entity type is a frontend change, with no matching Rust struct to
/// keep in sync.
fn ensure_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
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
         /*
          * The VERSION LOG (spec.md §18, plan.md 7.1b), APPEND-ONLY.
          *
          * WARNING: nothing in this file deletes from these two tables, and
          * nothing should. They are not a cache and not a catch-up buffer: they
          * ARE the drawing's version history, and the step a drafter wants back on
          * Thursday is precisely the one a size cap would have dropped. That is the
          * whole reason VersionLog is a separate class from the undo stack, whose
          * ring buffer discards its oldest entry by design.
          *
          * `data` is opaque JSON — the before/after entity sets and the name-table
          * half — for `entity.data`'s reason one table up: Rust owns the SCHEMA and
          * not the GEOMETRY, so adding an entity type stays a frontend change.
          *
          * `seq` is the client's append order and the primary key, so re-sending a
          * delta already stored is a no-op under INSERT OR IGNORE rather than a
          * duplicated step in the drawing's history.
          */
         CREATE TABLE IF NOT EXISTS version_delta (
             branch TEXT NOT NULL,
             seq    INTEGER NOT NULL,
             label  TEXT NOT NULL,
             time   INTEGER NOT NULL,
             author TEXT NOT NULL,
             data   TEXT NOT NULL,
             PRIMARY KEY (branch, seq)
         );
         /*
          * The BRANCH registry (plan.md 7.2a) — a name, a parent and the position
          * in the parent it forked at. Deliberately the same three facts the
          * collaboration server stores, so both ends of §18.5's transport describe
          * a branch identically instead of translating between two vocabularies.
          */
         CREATE TABLE IF NOT EXISTS version_branch (
             name        TEXT PRIMARY KEY,
             from_branch TEXT,
             fork_at     INTEGER NOT NULL,
             created_at  INTEGER NOT NULL,
             author      TEXT NOT NULL
         );
         /* Which branch the drawing was last recording into. One row, by construction. */
         CREATE TABLE IF NOT EXISTS version_head (
             id     INTEGER PRIMARY KEY CHECK (id = 1),
             branch TEXT NOT NULL
         );
         /*
          * Periodic SNAPSHOTS of the drawing at a log position (plan.md 7.1).
          *
          * WARNING: a snapshot is not a substitute for the deltas and nothing here
          * prunes them. It is a BASE — what the drawing looked like at step N — so
          * that state can be answered without folding a chain from nothing. `state`
          * is opaque JSON for `entity.data`'s reason.
          *
          * `at` is the PRIMARY KEY and the insert REPLACES, unlike the log: saving
          * twice without drawing anything must not grow the file, and two states at
          * one position would be two answers to one question. The deltas are
          * immutable BECAUSE they are the record; a snapshot is derived from them.
          */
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
         /*
          * How much of a branch this drawing has TOLD A ROOM about (spec.md 18.5).
          *
          * WARNING: this exists because it was missing, and its absence was silent.
          * The mark lived only in memory, so reopening a shared drawing believed it
          * had shared nothing and pushed its entire history again. A push cannot
          * conflict and `draft_log` is never pruned, so the server appended all of
          * it a second time and every peer recorded the duplicates. The DRAWINGS
          * stayed correct -- identical entities are skipped on apply -- so what
          * corrupted was the history, which is the one thing 18 exists to protect.
          *
          * Keyed on the ROOM as well as the branch. A drawing shared into one room
          * has told a second room nothing, and a bare per-branch number would claim
          * otherwise -- so the second room would receive nothing and the two would
          * disagree about the drawing forever.
          *
          * Mutable, unlike the deltas: it is a high-water mark, not a record of what
          * happened. See `amdr_append_versions` on why it may only ever GROW.
          */
         CREATE TABLE IF NOT EXISTS version_shared (
             room   TEXT NOT NULL,
             branch TEXT NOT NULL,
             n      INTEGER NOT NULL,
             PRIMARY KEY (room, branch)
         );",
    )
    .map_err(|e| e.to_string())?;

    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM schema_version", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if count == 0 {
        conn.execute(
            "INSERT INTO schema_version (version) VALUES (?1)",
            params![AMDR_SCHEMA],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The `doc` blob key holding every layer field the `layer` table has no
/// column for, keyed by layer id (decided 2026-09-23: fix it, additively).
///
/// ⛔⛔ **The format used to DROP them, on the desktop too.** Nine columns, and
/// `layers` removed from the blob, so a layer's `transparency`, `plotStyle` and
/// `parent` were written by the frontend and lost by this writer — found by the
/// web build's cross-read test, measured on a file this code wrote.
///
/// ▶ **Additive**: the columns and rows do not change shape, so an older build
/// reads exactly what it always did and ignores a blob key it does not know.
/// **Generic**: EVERY non-column field is kept, so a field added to `Layer`
/// later survives without an edit here. The browser's writer
/// (`src/io/amdrSqlite.ts`) does the same, and `layerFieldsSurvive.test.ts`
/// enumerates `Layer` from its TypeScript source to hold both.
const LAYER_EXTRAS: &str = "layerExtras";
const LAYER_COLUMNS: [&str; 9] = [
    "id", "name", "color", "lineweight", "linetype", "on", "frozen", "locked", "plot",
];

/// `{ layerId: { field: value, … } }` for every layer carrying a non-column
/// field, or `None` when none does — so a drawing whose layers are all plain
/// writes no new key at all.
fn layer_extras_of(layers: &serde_json::Value) -> Option<serde_json::Value> {
    let mut out = serde_json::Map::new();
    for l in layers.as_array().into_iter().flatten() {
        let (Some(id), Some(obj)) = (l["id"].as_str(), l.as_object()) else {
            continue;
        };
        let extra: serde_json::Map<String, serde_json::Value> = obj
            .iter()
            .filter(|(k, _)| !LAYER_COLUMNS.contains(&k.as_str()))
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect();
        if !extra.is_empty() {
            out.insert(id.to_string(), serde_json::Value::Object(extra));
        }
    }
    (!out.is_empty()).then_some(serde_json::Value::Object(out))
}

/// Merge a layer's extras back in. ⚠ The COLUMNS WIN: an extra naming a column
/// is ignored, because the rows are authoritative for what they hold.
fn with_layer_extras(layer: &mut serde_json::Value, extras: &serde_json::Value) {
    let Some(id) = layer["id"].as_str().map(str::to_string) else {
        return;
    };
    let (Some(obj), Some(extra)) = (layer.as_object_mut(), extras[id.as_str()].as_object()) else {
        return;
    };
    for (k, v) in extra {
        if !LAYER_COLUMNS.contains(&k.as_str()) {
            obj.entry(k.clone()).or_insert_with(|| v.clone());
        }
    }
}

/// Open (or create) an `.amdr` drawing; returns its schema version.
#[tauri::command]
pub fn amdr_open(path: String) -> Result<i64, String> {
    let conn = Connection::open(&path).map_err(|e| e.to_string())?;
    ensure_schema(&conn)?;
    conn.query_row("SELECT version FROM schema_version LIMIT 1", [], |r| r.get(0))
        .map_err(|e| e.to_string())
}

/// Write a whole drawing. `doc_json` is the frontend's DocumentDto.
///
/// Runs in ONE transaction: a save that fails partway must leave the previous
/// file contents intact rather than a half-written drawing.
#[tauri::command]
pub fn amdr_write(path: String, doc_json: String) -> Result<(), String> {
    let doc: serde_json::Value =
        serde_json::from_str(&doc_json).map_err(|e| format!("bad document json: {e}"))?;

    let mut conn = Connection::open(&path).map_err(|e| e.to_string())?;
    ensure_schema(&conn)?;

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // ⚠⚠ **EVERYTHING THE TABLES BELOW DO NOT HOLD, kept as one blob.**
    //
    // This function used to write four keys, the layers and the entities, and
    // that was the whole of a saved drawing. The frontend's DocumentDto carries
    // nineteen top-level fields — so a drawing saved here and reopened had lost
    // every BLOCK definition, every LAYOUT with its paper size, viewports and
    // page setup, its text/dimension/table/plot styles, its named views, its
    // coordinate systems, its UNITS, its grid limits, its annotation scale,
    // which space was current, and its workspace. The geometry came back and
    // almost nothing else did.
    //
    // It was invisible because the browser preview stores the whole DTO in
    // localStorage, so every round-trip test in the TypeScript suite passes on a
    // path that is not this one. `src/io/amdrDesktopContract.test.ts` states the
    // gap and fails when a new DTO field appears.
    //
    // ⚠ **Layers and entities are REMOVED from the blob**, not duplicated: they
    // have indexed tables of their own below and those stay authoritative, so
    // this key holds exactly what nothing else holds. Doubling the file to fix a
    // loss would be trading one defect for another.
    let mut rest = doc.clone();
    if let Some(obj) = rest.as_object_mut() {
        obj.remove("layers");
        obj.remove("entities");
        // ⛔⛔ Every layer field the nine `layer` columns cannot hold — see
        // `layer_extras_of`. Without this, `transparency`, `plotStyle` and
        // `parent` were written by the frontend and existed in no file.
        obj.remove(LAYER_EXTRAS);
        if let Some(extras) = layer_extras_of(&doc["layers"]) {
            obj.insert(LAYER_EXTRAS.into(), extras);
        }
    }

    for (key, val) in [
        ("version", doc["version"].to_string()),
        ("name", doc["name"].as_str().unwrap_or("Drawing").to_string()),
        ("handleSeq", doc["handleSeq"].to_string()),
        (
            "activeLayerId",
            doc["activeLayerId"].as_str().unwrap_or("0").to_string(),
        ),
        ("doc", rest.to_string()),
    ] {
        tx.execute(
            "INSERT INTO document (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = ?2",
            params![key, val],
        )
        .map_err(|e| e.to_string())?;
    }

    // Full rewrite of both tables. Correct and simple at Phase 0 scale; becomes a
    // dirty-row diff once drawings are large enough for the write cost to matter.
    tx.execute("DELETE FROM layer", []).map_err(|e| e.to_string())?;
    if let Some(layers) = doc["layers"].as_array() {
        for l in layers {
            tx.execute(
                "INSERT INTO layer (id, name, color, lineweight, linetype, on_, frozen, locked, plot)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    l["id"].as_str().unwrap_or_default(),
                    l["name"].as_str().unwrap_or_default(),
                    l["color"].as_str().unwrap_or("#ffffff"),
                    l["lineweight"].as_f64().unwrap_or(0.25),
                    l["linetype"].as_str().unwrap_or("Continuous"),
                    l["on"].as_bool().unwrap_or(true) as i64,
                    l["frozen"].as_bool().unwrap_or(false) as i64,
                    l["locked"].as_bool().unwrap_or(false) as i64,
                    l["plot"].as_bool().unwrap_or(true) as i64,
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    tx.execute("DELETE FROM entity", []).map_err(|e| e.to_string())?;
    if let Some(entities) = doc["entities"].as_array() {
        for e in entities {
            tx.execute(
                "INSERT INTO entity (id, type, layer_id, data) VALUES (?1, ?2, ?3, ?4)",
                params![
                    e["id"].as_str().unwrap_or_default(),
                    e["type"].as_str().unwrap_or_default(),
                    e["layerId"].as_str().unwrap_or("0"),
                    // Opaque to Rust — stored and returned verbatim.
                    e["data"].as_str().unwrap_or("{}"),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

/// Read a whole drawing back as a DocumentDto JSON string, or None if absent.
/// Append to the drawing's version log (`spec.md` §18).
///
/// ⚠⚠ **APPEND-ONLY, and separate from `amdr_write` on purpose.** A save rewrites
/// the document blob and both indexed tables whole; the version log must never be
/// rewritten, because a whole-rewrite is one bug away from a truncation and the
/// thing truncated is the drawing's history. Giving it its own command means no
/// future change to the save path can shorten it by accident.
///
/// ⚠ **Idempotent.** `seq` is the primary key and the insert is OR IGNORE, so a
/// client that re-sends its whole log — the simplest thing for it to do — stores
/// each step once. A duplicated delta is a duplicated EDIT: a drafter comparing two
/// versions would be shown work that happened once as though it happened twice.
///
/// ⚠ **Rust does not parse `data`.** It is the before/after entity sets plus the
/// name-table half, exactly as the frontend serialised them.
#[tauri::command]
pub fn amdr_append_versions(path: String, json: String) -> Result<(), String> {
    let payload: serde_json::Value =
        serde_json::from_str(&json).map_err(|e| format!("bad version json: {e}"))?;

    let mut conn = Connection::open(&path).map_err(|e| e.to_string())?;
    ensure_schema(&conn)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    if let Some(deltas) = payload["deltas"].as_array() {
        for d in deltas {
            let seq = d["seq"].as_i64().ok_or("a delta has no seq")?;
            tx.execute(
                "INSERT OR IGNORE INTO version_delta (branch, seq, label, time, author, data)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    d["branch"].as_str().unwrap_or("main"),
                    seq,
                    d["label"].as_str().unwrap_or(""),
                    d["time"].as_i64().unwrap_or(0),
                    d["author"].as_str().unwrap_or(""),
                    d["data"].to_string(),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    if let Some(snaps) = payload["snapshots"].as_array() {
        for s in snaps {
            let at = s["at"].as_i64().ok_or("a snapshot has no position")?;
            tx.execute(
                "INSERT INTO version_snapshot (branch, at, state) VALUES (?1, ?2, ?3)
                 ON CONFLICT(branch, at) DO UPDATE SET state = ?3",
                params![s["branch"].as_str().unwrap_or("main"), at, s.to_string()],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    if let Some(marks) = payload["marks"].as_array() {
        for m in marks {
            tx.execute(
                "INSERT OR IGNORE INTO version_mark (branch, at, name, time, author)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    m["branch"].as_str().unwrap_or("main"),
                    m["at"].as_i64().unwrap_or(0),
                    m["name"].as_str().unwrap_or(""),
                    m["time"].as_i64().unwrap_or(0),
                    m["author"].as_str().unwrap_or(""),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    if let Some(bs) = payload["branches"].as_array() {
        for b in bs {
            // ⚠ OR IGNORE, not an upsert: a branch record is written once and never
            // edited. `createBranch` REFUSES an existing name rather than moving it,
            // and moving a fork point after the fact silently changes which deltas
            // the branch inherits — every step between the old point and the new one
            // appears in or vanishes from its history, and no merge would mention it.
            tx.execute(
                "INSERT OR IGNORE INTO version_branch
                   (name, from_branch, fork_at, created_at, author)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    b["name"].as_str().unwrap_or(""),
                    b["from"].as_str(),
                    b["forkAt"].as_i64().unwrap_or(0),
                    b["createdAt"].as_i64().unwrap_or(0),
                    b["author"].as_str().unwrap_or(""),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    if let Some(sh) = payload["shared"].as_array() {
        for r in sh {
            tx.execute(
                /*
                 * ⚠ MAX, not a plain assignment. This is a high-water mark, so a
                 * stale smaller value must never move it BACKWARDS: doing so would
                 * make the drawing believe work it has already pushed is still
                 * unshared, and push it again -- which is the exact defect this
                 * table was added to close, reintroduced by the write path.
                 */
                "INSERT INTO version_shared (room, branch, n) VALUES (?1, ?2, ?3)
                 ON CONFLICT(room, branch) DO UPDATE SET n = MAX(n, ?3)",
                params![
                    r["room"].as_str().unwrap_or(""),
                    r["branch"].as_str().unwrap_or("main"),
                    r["n"].as_i64().unwrap_or(0),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    if let Some(head) = payload["current"].as_str() {
        tx.execute(
            "INSERT INTO version_head (id, branch) VALUES (1, ?1)
             ON CONFLICT(id) DO UPDATE SET branch = ?1",
            params![head],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

/// Read the whole version log back. `None` when the file holds none.
#[tauri::command]
pub fn amdr_read_versions(path: String) -> Result<Option<String>, String> {
    let conn = Connection::open(&path).map_err(|e| e.to_string())?;
    ensure_schema(&conn)?;

    let mut deltas = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT branch, seq, label, time, author, data FROM version_delta ORDER BY branch, seq",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                let data: String = r.get(5)?;
                Ok(serde_json::json!({
                    "branch": r.get::<_, String>(0)?,
                    "seq": r.get::<_, i64>(1)?,
                    "label": r.get::<_, String>(2)?,
                    "time": r.get::<_, i64>(3)?,
                    "author": r.get::<_, String>(4)?,
                    // Reparsed rather than re-quoted: it was stored as JSON and the
                    // frontend expects the value, not a string containing one.
                    "data": serde_json::from_str::<serde_json::Value>(&data)
                        .unwrap_or(serde_json::Value::Null),
                }))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            deltas.push(row.map_err(|e| e.to_string())?);
        }
    }

    let mut marks = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT branch, at, name, time, author FROM version_mark ORDER BY branch, at")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(serde_json::json!({
                    "branch": r.get::<_, String>(0)?,
                    "at": r.get::<_, i64>(1)?,
                    "name": r.get::<_, String>(2)?,
                    "time": r.get::<_, i64>(3)?,
                    "author": r.get::<_, String>(4)?,
                }))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            marks.push(row.map_err(|e| e.to_string())?);
        }
    }

    let mut snapshots = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT state FROM version_snapshot ORDER BY branch, at")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                let state: String = r.get(0)?;
                Ok(serde_json::from_str::<serde_json::Value>(&state)
                    .unwrap_or(serde_json::Value::Null))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            snapshots.push(row.map_err(|e| e.to_string())?);
        }
    }

    let mut branches = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT name, from_branch, fork_at, created_at, author FROM version_branch")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(serde_json::json!({
                    "name": r.get::<_, String>(0)?,
                    "from": r.get::<_, Option<String>>(1)?,
                    "forkAt": r.get::<_, i64>(2)?,
                    "createdAt": r.get::<_, i64>(3)?,
                    "author": r.get::<_, String>(4)?,
                }))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            branches.push(row.map_err(|e| e.to_string())?);
        }
    }
    let mut shared = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT room, branch, n FROM version_shared")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(serde_json::json!({
                    "room": r.get::<_, String>(0)?,
                    "branch": r.get::<_, String>(1)?,
                    "n": r.get::<_, i64>(2)?,
                }))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            shared.push(row.map_err(|e| e.to_string())?);
        }
    }
    let current: Option<String> = conn
        .query_row("SELECT branch FROM version_head WHERE id = 1", [], |r| r.get(0))
        .ok();

    if deltas.is_empty()
        && marks.is_empty()
        && snapshots.is_empty()
        && branches.is_empty()
        && shared.is_empty()
    {
        return Ok(None);
    }
    Ok(Some(
        serde_json::json!({
            "deltas": deltas, "marks": marks, "snapshots": snapshots,
            "branches": branches, "current": current.unwrap_or_else(|| "main".into()),
            "shared": shared,
        })
        .to_string(),
    ))
}

#[tauri::command]
pub fn amdr_read(path: String) -> Result<Option<String>, String> {
    if !std::path::Path::new(&path).exists() {
        return Ok(None);
    }
    let conn = Connection::open(&path).map_err(|e| e.to_string())?;
    ensure_schema(&conn)?;

    let mut meta = serde_json::Map::new();
    {
        let mut stmt = conn
            .prepare("SELECT key, value FROM document")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (k, v) = row.map_err(|e| e.to_string())?;
            meta.insert(k, serde_json::Value::String(v));
        }
    }

    let name = meta
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("Drawing")
        .to_string();
    // These were stored as JSON scalars stringified; parse them back to numbers.
    let version: i64 = meta
        .get("version")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse().ok())
        .unwrap_or(AMDR_SCHEMA);
    let handle_seq: i64 = meta
        .get("handleSeq")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    let active_layer = meta
        .get("activeLayerId")
        .and_then(|v| v.as_str())
        .unwrap_or("0")
        .to_string();

    let mut layers = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT id, name, color, lineweight, linetype, on_, frozen, locked, plot FROM layer",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(serde_json::json!({
                    "id": r.get::<_, String>(0)?,
                    "name": r.get::<_, String>(1)?,
                    "color": r.get::<_, String>(2)?,
                    "lineweight": r.get::<_, f64>(3)?,
                    "linetype": r.get::<_, String>(4)?,
                    "on": r.get::<_, i64>(5)? != 0,
                    "frozen": r.get::<_, i64>(6)? != 0,
                    "locked": r.get::<_, i64>(7)? != 0,
                    "plot": r.get::<_, i64>(8)? != 0,
                }))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            layers.push(row.map_err(|e| e.to_string())?);
        }
    }

    let mut entities = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, type, layer_id, data FROM entity")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(serde_json::json!({
                    "id": r.get::<_, String>(0)?,
                    "type": r.get::<_, String>(1)?,
                    "layerId": r.get::<_, String>(2)?,
                    "data": r.get::<_, String>(3)?,
                }))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            entities.push(row.map_err(|e| e.to_string())?);
        }
    }

    // ⚠ **Start from the blob when the file has one**, then overlay what the
    // indexed tables own. A file written before the blob existed has no `doc`
    // key and reads exactly as it always did — six fields — which is what makes
    // this backward-compatible without a format bump: the missing fields were
    // never there to lose.
    let mut doc = meta
        .get("doc")
        .and_then(|v| v.as_str())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
        .filter(|v| v.is_object())
        .unwrap_or_else(|| serde_json::json!({}));

    // The tables are authoritative for what they hold, whatever the blob says.
    // They are what a partial load and every index exist for, and a blob written
    // by a different build must never win over the rows this one just read.
    if let Some(obj) = doc.as_object_mut() {
        // ⚠ The extras are MERGED into their layers and the key removed, so the
        // frontend sees one layer object, as it wrote it. The columns win.
        let extras = obj.remove(LAYER_EXTRAS).unwrap_or(serde_json::Value::Null);
        for layer in layers.iter_mut() {
            with_layer_extras(layer, &extras);
        }
        obj.insert("version".into(), serde_json::json!(version));
        obj.insert("name".into(), serde_json::json!(name));
        obj.insert("handleSeq".into(), serde_json::json!(handle_seq));
        obj.insert("activeLayerId".into(), serde_json::json!(active_layer));
        obj.insert("layers".into(), serde_json::json!(layers));
        obj.insert("entities".into(), serde_json::json!(entities));
    }
    Ok(Some(doc.to_string()))
}

/// Write a config file so a reader never sees a HALF-WRITTEN one.
///
/// ⚠⚠ **Temp file, then rename.** `std::fs::write` truncates the target and
/// then fills it, so a crash, a full disk or a killed process between those two
/// leaves a file that exists, is shorter than it should be, and does not parse.
/// **A rename within a directory is atomic on every platform this ships to**, so
/// a reader sees either the old file or the new one and never a fragment.
///
/// ⚠ **This is the cause behind three separate recoveries.** Draft refuses to
/// overwrite a settings file it cannot read, keeps a copy of the last one that
/// parsed, and puts that copy back — all of which treat a torn file as a fact of
/// life. **A torn write is one of the ways it becomes torn**, and this is the
/// only change of the four that prevents rather than recovers.
///
/// ⚠ ONE helper rather than the pattern written out at each call site, because
/// `license_save` — which had it first — carries the warning that earned it:
/// *"If `settings_save` ever gains atomic writes, it should use this shape
/// rather than this one drifting back."* Hand-written copies ARE the drift it
/// was worried about.
///
/// ⚠⚠ **`keybindings.json` gets it for the same reason `settings.json` does.**
/// It holds `aliasOverrides` — a drafter's own CAD aliases, accumulated over
/// years and written down nowhere else. **Exactly the unrecoverable class as
/// `macros`**, and it was still a plain write after the settings half was
/// fixed, which would have left the cheaper file protected and the older one
/// not.
///
/// ⚠ The temp file is left behind if the rename fails. Deliberate: it holds the
/// content that was about to be written, and deleting it on the way out of an
/// error path would destroy the only copy of what the caller was trying to save.
pub(crate) fn write_atomically(path: &std::path::Path, contents: &str) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, contents).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn settings_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("settings.json"))
}

/// Load the persisted settings template JSON, or None if it doesn't exist yet.
#[tauri::command]
pub fn settings_load(app: AppHandle) -> Result<Option<String>, String> {
    let path = settings_file(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    std::fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

/// Persist the settings template JSON to the OS config dir.
#[tauri::command]
pub fn settings_save(app: AppHandle, json: String) -> Result<(), String> {
    write_atomically(&settings_file(&app)?, &json)
}

/// Where the last-known-good copy of `settings.json` is kept.
///
/// ⚠ A sibling in the same directory rather than a hidden file or a temp dir,
/// because a drafter who is told "your settings were restored from a backup"
/// should be able to see the backup next to the thing it backs up.
fn settings_backup_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("settings.backup.json"))
}

/// Read the backup copy, or None if there has never been one.
#[tauri::command]
pub fn settings_backup_load(app: AppHandle) -> Result<Option<String>, String> {
    let path = settings_backup_file(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    std::fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

/// Write the backup copy, ATOMICALLY — temp file then rename.
///
/// ⚠⚠ **This is the shape `license_save` asked for**: *"If `settings_save` ever
/// gains atomic writes, it should use this shape rather than this one drifting
/// back."* A backup written non-atomically can be torn by the same crash that
/// tears the file it exists to replace, and a torn backup is worse than none —
/// it looks like a recovery and restores nonsense.
///
/// ⚠ `settings_save` itself is still a plain write. Making it atomic is a
/// separate change with its own argument; this one only refuses to inherit the
/// weakness in the copy that has to survive.
#[tauri::command]
pub fn settings_backup_save(app: AppHandle, json: String) -> Result<(), String> {
    write_atomically(&settings_backup_file(&app)?, &json)
}

/// Move an unreadable `settings.json` ASIDE, and return where it went.
///
/// ⚠⚠ **NOTHING IS EVER DELETED, and nothing is ever overwritten.** The file
/// being moved is the only copy of whatever the drafter had in it — macros and
/// workspaces included — so a name already in use means the NEXT name is taken,
/// not that the older casualty is discarded. A drafter who hits this twice has
/// two files to look at rather than one.
///
/// ⚠ `exists()` then `rename` is not atomic against another process racing for
/// the same name. Stated rather than hidden: the only writer of this directory
/// is Draft, the window is microseconds, and the alternative — `create_new` on
/// a placeholder then renaming over it — trades this race for a subtler one
/// where the placeholder survives a crash and permanently burns the name.
#[tauri::command]
pub fn settings_quarantine(app: AppHandle) -> Result<String, String> {
    let src = settings_file(&app)?;
    if !src.exists() {
        return Err("there is no settings.json to move aside".into());
    }
    let dir = src
        .parent()
        .ok_or_else(|| "the settings file has no parent directory".to_string())?;
    for n in 0..1000u32 {
        let candidate = if n == 0 {
            dir.join("settings.corrupt.json")
        } else {
            dir.join(format!("settings.corrupt.{n}.json"))
        };
        if !candidate.exists() {
            std::fs::rename(&src, &candidate).map_err(|e| e.to_string())?;
            return Ok(candidate.to_string_lossy().into_owned());
        }
    }
    Err("every settings.corrupt name is taken; nothing was moved".into())
}

fn keybindings_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("keybindings.json"))
}

/// Load `keybindings.json` (spec.md §11.1), or None if it doesn't exist yet.
///
/// A SECOND file rather than a section of `settings.json`, because §11.1 names
/// two: "`settings.json` holds variables; `keybindings.json` maps input to
/// command ids". They are edited for different reasons and by different people.
#[tauri::command]
pub fn keybindings_load(app: AppHandle) -> Result<Option<String>, String> {
    let path = keybindings_file(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    std::fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

/// Persist `keybindings.json` to the OS config dir.
#[tauri::command]
pub fn keybindings_save(app: AppHandle, json: String) -> Result<(), String> {
    write_atomically(&keybindings_file(&app)?, &json)
}

/// Where a drafter's templates live by default (`spec.md` §13).
///
/// ⚠ **Beside `settings.json`, not in Documents.** It holds what is Draft's
/// rather than the project's, and it has to survive a drafter moving their
/// project folders around — which is the one thing a templates folder must not
/// depend on.
fn templates_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("templates"))
}

/// Make the default templates folder, PARENTS INCLUDED.
///
/// ⛔⛔ **On a brand-new install the app's config folder does not exist yet.**
/// The licence screen used to save `license.json` before anything else ran,
/// and that save is what created it. Open mode has no screen, so the shipped
/// templates became the first writer, and `make_dir` — one level, by design —
/// failed on the missing parent: the first start reported all four templates as
/// unwritable and the second start wrote them.
///
/// ⚠ **The recursive form is safe HERE because this folder is Draft's own**,
/// resolved by Draft from the OS. `make_dir` stays one level for the chooser,
/// and a templates folder a drafter typed is still made with `make_dir`: a
/// recursive create under the mount point of an unmounted share would put the
/// templates on the local disk where nobody looks.
fn ensure_dir_tree(dir: &std::path::Path) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))
}

/// Make the DEFAULT templates folder and return it. Takes no path: it can only
/// ever create the folder `config_paths` reports.
#[tauri::command]
pub fn templates_dir_ensure(app: AppHandle) -> Result<String, String> {
    let dir = templates_dir(&app)?;
    ensure_dir_tree(&dir)?;
    Ok(dir.to_string_lossy().into_owned())
}

#[cfg(test)]
mod templates_dir_tests {
    use super::*;

    static SEQ: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

    /// A directory this test owns that does NOT exist yet — a fresh config home.
    fn fresh(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "amdr-templates-dir-{name}-{}-{}",
            std::process::id(),
            SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn it_makes_the_folder_when_the_config_folder_does_not_exist() {
        let home = fresh("missing-parent");
        let templates = home.join("com.amalgative.draft").join("templates");
        assert!(!home.exists(), "the premise: nothing has created the config home");
        ensure_dir_tree(&templates).unwrap();
        assert!(templates.is_dir());
        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn make_dir_alone_could_not_and_that_is_why_this_exists() {
        // ⚠ Pins the cause, so the day `make_dir` changes this test says the
        // reason for the separate command has changed too.
        let home = fresh("make-dir");
        let templates = home.join("com.amalgative.draft").join("templates");
        assert!(make_dir(templates.to_string_lossy().into_owned()).is_err());
        assert!(!templates.exists());
    }

    #[test]
    fn an_existing_folder_is_not_an_error() {
        let home = fresh("exists");
        let templates = home.join("templates");
        std::fs::create_dir_all(&templates).unwrap();
        std::fs::write(templates.join("mine.amdt"), "x").unwrap();
        ensure_dir_tree(&templates).unwrap();
        assert_eq!(std::fs::read_to_string(templates.join("mine.amdt")).unwrap(), "x");
        let _ = std::fs::remove_dir_all(&home);
    }
}

/// Where the §11.1 files and the templates folder live, so the app can TELL a
/// drafter where to edit.
///
/// "Plain-text JSON, user-editable" is not true of a file nobody can find, and
/// the OS config directory is different on every platform.
///
/// ⚠ **The app's VERSION rides along**, because the shipped templates are
/// rewritten when it changes and the front end is what writes them. Reading it
/// from `package_info` means the one that decides is the one the binary was
/// built as — a constant on the TypeScript side would be the same fact stated
/// twice, and the copy that goes stale would be the one doing the deciding.
#[tauri::command]
pub fn config_paths(app: AppHandle) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({
        "settings": settings_file(&app)?.to_string_lossy(),
        "keybindings": keybindings_file(&app)?.to_string_lossy(),
        "backup": settings_backup_file(&app)?.to_string_lossy(),
        "templates": templates_dir(&app)?.to_string_lossy(),
        "version": app.package_info().version.to_string(),
    }))
}

fn secrets_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("secrets.json"))
}

/// Load locally-stored secrets (API keys). Kept out of the settings template.
#[tauri::command]
pub fn secrets_load(app: AppHandle) -> Result<Option<String>, String> {
    let path = secrets_file(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    std::fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

/// Persist secrets locally (never included in exported templates).
#[tauri::command]
pub fn secrets_save(app: AppHandle, json: String) -> Result<(), String> {
    let path = secrets_file(&app)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, json).map_err(|e| e.to_string())
}

fn profiles_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("profiles.json"))
}

/// Load saved workspace profiles (named settings snapshots), or None if unset.
#[tauri::command]
pub fn profiles_load(app: AppHandle) -> Result<Option<String>, String> {
    let path = profiles_file(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    std::fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

/// Persist workspace profiles to the OS config dir.
#[tauri::command]
pub fn profiles_save(app: AppHandle, json: String) -> Result<(), String> {
    let path = profiles_file(&app)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, json).map_err(|e| e.to_string())
}

fn plugin_consent_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("plugin-consent.json"))
}

/// Load which plugins the drafter has approved to read drawings, or None if unset.
///
/// Its own file rather than a corner of settings.json: an approval is a decision
/// about the drafter's data, not a preference, and settings.json is written as a
/// diff against shipped defaults — which has no meaning for a table of consents.
#[tauri::command]
pub fn plugin_consent_load(app: AppHandle) -> Result<Option<String>, String> {
    let path = plugin_consent_file(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    std::fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

/// Persist the plugin consent table to the OS config dir.
#[tauri::command]
pub fn plugin_consent_save(app: AppHandle, json: String) -> Result<(), String> {
    let path = plugin_consent_file(&app)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, json).map_err(|e| e.to_string())
}

fn recent_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("recent.json"))
}

/// Load the Open Recent list (recently-opened documents), or None if unset.
#[tauri::command]
pub fn recent_load(app: AppHandle) -> Result<Option<String>, String> {
    let path = recent_file(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    std::fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

/// Persist the Open Recent list to the OS config dir.
#[tauri::command]
pub fn recent_save(app: AppHandle, json: String) -> Result<(), String> {
    let path = recent_file(&app)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, json).map_err(|e| e.to_string())
}

/// Read a UTF-8 text file (used by settings import).
#[tauri::command]
pub fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

/// Write a UTF-8 text file (used by settings export).
#[tauri::command]
pub fn write_text_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(&path, contents).map_err(|e| e.to_string())
}

/// Write raw bytes (base64-encoded) to a file (used by PDF save/export).
#[tauri::command]
pub fn write_file_bytes(path: String, base64_data: String) -> Result<(), String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64_data.as_bytes())
        .map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())
}

/// A path in the system temp directory to stage a print job at.
///
/// ⚠⚠ **Printing is an EXPORT followed by a SPOOL** (`print/mod.rs`), so the
/// spooler needs a real file and the drafter must not be asked to name one:
/// pressing Print is not the moment to negotiate a filename. The composed PDF
/// is written here and `lp` is handed the path.
///
/// ⚠ **It is NOT deleted after spooling.** CUPS reads the file asynchronously
/// and a job that lost its bytes mid-spool prints nothing, silently; the
/// operating system clears its own temp directory, and a print-ready PDF left
/// behind is the artifact a drafter can re-send by hand when a queue is down.
#[tauri::command]
pub fn print_staging_path(file_name: String) -> Result<String, String> {
    // ⚠ The name is SANITISED rather than trusted. It comes from a drawing and
    // a sheet, both user-named, and a `..` or a separator in either would place
    // the file somewhere nobody chose.
    let safe: String = file_name
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '_' })
        .collect();
    let safe = safe.trim_matches('.').to_string();
    if safe.is_empty() {
        return Err("That drawing and sheet give no usable file name.".into());
    }
    let dir = std::env::temp_dir().join("amalgative-draft-print");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(safe).to_string_lossy().to_string())
}

/// Create and return a temp staging path for live external editing of a `.graph.txt` file.
#[tauri::command]
pub fn graph_staging_path(file_name: String) -> Result<String, String> {
    let safe: String = file_name
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '_' })
        .collect();
    let safe = safe.trim_matches('.').to_string();
    let stem = if safe.is_empty() { "graph".to_string() } else { safe };
    let final_name = if stem.to_ascii_lowercase().ends_with(".graph.txt") {
        stem
    } else {
        format!("{stem}.graph.txt")
    };
    let dir = std::env::temp_dir().join("amalgative-draft-graphs");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(final_name).to_string_lossy().to_string())
}

fn split_command_tokens(raw: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    for ch in raw.chars() {
        match quote {
            Some(q) if ch == q => {
                quote = None;
            }
            Some(_) => current.push(ch),
            None if ch == '"' || ch == '\'' => {
                quote = Some(ch);
            }
            None if ch.is_whitespace() => {
                if !current.is_empty() {
                    tokens.push(std::mem::take(&mut current));
                }
            }
            None => current.push(ch),
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    tokens
}

/// Build the argv used to open `path` in an external code editor (or OS default).
pub fn external_editor_argv(path: &str, editor: &str) -> Result<Vec<String>, String> {
    let p = std::path::Path::new(path);
    if !p.is_absolute() {
        return Err("refusing to open a path that is not absolute".into());
    }
    if !p.exists() {
        return Err(format!("there is no file at {path}"));
    }
    let trimmed = editor.trim();
    if trimmed.is_empty() {
        if cfg!(target_os = "macos") {
            return Ok(vec!["open".into(), path.to_string()]);
        }
        if cfg!(target_os = "windows") {
            return Ok(vec!["cmd".into(), "/C".into(), "start".into(), "".into(), path.to_string()]);
        }
        return Ok(vec!["xdg-open".into(), path.to_string()]);
    }
    let mut tokens = split_command_tokens(trimmed);
    if tokens.is_empty() {
        return Err("editor command is empty".into());
    }
    let mut replaced = false;
    for tok in &mut tokens {
        if tok.contains("{file}") {
            *tok = tok.replace("{file}", path);
            replaced = true;
        }
    }
    if !replaced {
        tokens.push(path.to_string());
    }
    Ok(tokens)
}

/// Launch an external code editor for a staged `.graph.txt` file.
#[tauri::command]
pub fn open_in_external_editor(path: String, editor: String) -> Result<(), String> {
    let argv = external_editor_argv(&path, &editor)?;
    std::process::Command::new(&argv[0])
        .args(&argv[1..])
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod atomic_write_tests {
    use super::*;

    static SEQ: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

    /// A directory this test owns, under the OS temp dir.
    ///
    /// ⚠ **The process id and a counter are in the name**, as `recovery.rs`'s
    /// test `root()` has them. With only `{name}`, two test PROCESSES sharing
    /// one `TMPDIR` raced on the same directory: each `remove_dir_all`ed the
    /// other's files mid-test. Measured 2026-10-02, four copies at once over
    /// 100 rounds: 135 of 400 process runs failed, across all five tests. The
    /// gate never saw it because it runs one `cargo test` at a time.
    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "amdr-atomic-{name}-{}-{}",
            std::process::id(),
            SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn it_writes_the_contents() {
        let dir = scratch("writes");
        let f = dir.join("settings.json");
        write_atomically(&f, "{\"a\":1}").unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "{\"a\":1}");
    }

    #[test]
    fn it_replaces_an_existing_file_rather_than_appending() {
        let dir = scratch("replaces");
        let f = dir.join("settings.json");
        write_atomically(&f, "{\"long\":\"aaaaaaaaaaaaaaaaaaaa\"}").unwrap();
        write_atomically(&f, "{}").unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "{}");
    }

    #[test]
    fn it_creates_the_directory() {
        let dir = scratch("creates").join("nested").join("deeper");
        write_atomically(&dir.join("settings.json"), "{}").unwrap();
        assert!(dir.join("settings.json").exists());
    }

    /// ⚠⚠ The property the whole change exists for: the TARGET is never the
    /// thing being written into, so it is never observed half-written.
    #[test]
    fn the_target_is_untouched_until_the_rename() {
        let dir = scratch("untouched");
        let f = dir.join("settings.json");
        std::fs::write(&f, "{\"old\":true}").unwrap();
        // The temp file is a sibling, and it is what receives the bytes.
        let tmp = f.with_extension("json.tmp");
        assert!(!tmp.exists());
        write_atomically(&f, "{\"new\":true}").unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "{\"new\":true}");
        // ⚠ And it does not accumulate: the rename CONSUMES it, so a config
        // directory does not fill with .tmp files over a long session.
        assert!(!tmp.exists(), "the temp file survived a successful write");
    }

    /// ⛔⛔ **THE ONLY TEST HERE THAT CAN TELL AN ATOMIC WRITE FROM A PLAIN ONE.**
    ///
    /// The four above all pass against `std::fs::write(path, contents)` — they
    /// assert that writing WORKS, which was never in doubt. This one blocks the
    /// temp path with a directory so the first step fails, and then asserts the
    /// **target still holds the old content**. A plain write would already have
    /// truncated and replaced it, and would have returned `Ok`.
    ///
    /// ⚠ That is the whole property in one sentence: a failure part-way through
    /// costs the drafter the NEW settings, never the ones they already had.
    #[test]
    fn a_failed_write_leaves_the_existing_file_alone() {
        let dir = scratch("failed");
        let f = dir.join("settings.json");
        std::fs::write(&f, "{\"old\":true}").unwrap();
        // Block the temp path: a directory cannot be overwritten by a file write.
        std::fs::create_dir_all(f.with_extension("json.tmp")).unwrap();

        let result = write_atomically(&f, "{\"new\":true}");

        assert!(result.is_err(), "a blocked write reported success");
        assert_eq!(
            std::fs::read_to_string(&f).unwrap(),
            "{\"old\":true}",
            "the drafter's existing settings were destroyed by a write that failed"
        );
    }
}

#[cfg(test)]
mod print_staging_tests {
    use super::*;

    #[test]
    fn a_separator_in_a_sheet_name_cannot_escape_the_staging_directory() {
        // A sheet called "../../etc/passwd" is a legal sheet name.
        let p = print_staging_path("../../etc/passwd.pdf".into()).unwrap();
        let path = std::path::Path::new(&p);
        // ⚠ The property is that the file lands IN the staging directory — not
        // that the string is free of dots. The first version of this asserted
        // `!p.contains("..")` and failed on `_.._etc_passwd.pdf`, which is a
        // perfectly safe name: the separators are what traverse, and they are
        // gone. A test that fails on correct code teaches the wrong lesson
        // twice — once when it is written and once when somebody "fixes" it.
        assert_eq!(
            path.parent().unwrap().file_name().unwrap(),
            "amalgative-draft-print",
            "escaped the staging directory: {p}"
        );
        assert_eq!(path.components().count(), std::path::Path::new(&p).components().count());
        assert!(
            !path.components().any(|c| matches!(c, std::path::Component::ParentDir)),
            "kept a parent component: {p}"
        );
    }

    #[test]
    fn an_ordinary_name_survives_intact() {
        let p = print_staging_path("Clinic-Sheet_1.pdf".into()).unwrap();
        assert!(p.ends_with("Clinic-Sheet_1.pdf"), "mangled an ordinary name: {p}");
    }

    #[test]
    fn a_name_with_nothing_usable_in_it_is_refused() {
        assert!(print_staging_path("...".into()).is_err());
    }
}

#[cfg(test)]
mod version_log_tests {
    use super::*;
    use rusqlite::Connection;

    /// ⚠⚠ **HAS ANYBODY OPENED WHAT THIS WRITES?** This repo's own handover records
    /// that four producers were opened in one day and three were broken — a plotted
    /// circle that was a dodecagon, a DXF missing every attribute value, a CSV whose
    /// bytes no spreadsheet could read. Each passed its tests. Each was wrong.
    ///
    /// So these tests do not go through the TypeScript. They call the commands and
    /// then read the SQLite file back with raw SQL, asserting on the ROWS.
    fn tmp(tag: &str) -> String {
        format!(
            "{}/amdr-versions-{}-{}.amdr",
            std::env::temp_dir().display(),
            tag,
            std::process::id()
        )
    }

    fn payload(seqs: &[i64]) -> String {
        let deltas: Vec<serde_json::Value> = seqs
            .iter()
            .map(|s| {
                serde_json::json!({
                    "seq": s, "label": "Move", "time": 1000 + s, "author": "ada",
                    "data": { "before": [{ "id": format!("e{s}") }],
                              "after": [{ "id": format!("e{s}"), "moved": true }] }
                })
            })
            .collect();
        serde_json::json!({ "deltas": deltas, "marks": [] }).to_string()
    }

    #[test]
    fn rows_land_in_the_table_and_read_back_whole() {
        let path = tmp("rows");
        let _ = std::fs::remove_file(&path);
        amdr_append_versions(path.clone(), payload(&[1, 2])).unwrap();

        // Read with raw SQL, not through our own reader — a reader that agreed with
        // a broken writer would prove nothing.
        let conn = Connection::open(&path).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM version_delta", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 2, "both deltas are rows in the file");

        let data: String = conn
            .query_row("SELECT data FROM version_delta WHERE seq = 1", [], |r| r.get(0))
            .unwrap();
        // ⚠ The payload is opaque to Rust and must survive as JSON, not as a string
        // containing JSON — the mistake that would make every reader double-decode.
        let parsed: serde_json::Value = serde_json::from_str(&data).unwrap();
        assert_eq!(parsed["after"][0]["moved"], serde_json::json!(true));

        let back = amdr_read_versions(path.clone()).unwrap().unwrap();
        let round: serde_json::Value = serde_json::from_str(&back).unwrap();
        assert_eq!(round["deltas"][0]["data"]["after"][0]["moved"], serde_json::json!(true));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_second_append_adds_rather_than_replacing() {
        let path = tmp("append");
        let _ = std::fs::remove_file(&path);
        amdr_append_versions(path.clone(), payload(&[1])).unwrap();
        amdr_append_versions(path.clone(), payload(&[2])).unwrap();

        let conn = Connection::open(&path).unwrap();
        let seqs: Vec<i64> = conn
            .prepare("SELECT seq FROM version_delta ORDER BY seq")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        // A write that REPLACED would leave one row, and the drawing's history
        // would silently be whatever the last save happened to hold.
        assert_eq!(seqs, vec![1, 2]);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn re_sending_the_whole_log_stores_each_step_once() {
        let path = tmp("idempotent");
        let _ = std::fs::remove_file(&path);
        amdr_append_versions(path.clone(), payload(&[1, 2])).unwrap();
        amdr_append_versions(path.clone(), payload(&[1, 2])).unwrap();

        let conn = Connection::open(&path).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM version_delta", [], |r| r.get(0))
            .unwrap();
        // A duplicated delta is a duplicated EDIT.
        assert_eq!(count, 2);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_step_already_written_is_never_rewritten() {
        // ⚠⚠ **The property a row COUNT cannot see, and it is the stronger one.**
        // Counting rows after a duplicate append cannot tell INSERT OR IGNORE from
        // INSERT OR REPLACE — both leave one row. The difference is whether a
        // client can OVERWRITE history it already wrote: under REPLACE, a second
        // send of seq 1 carrying different content silently rewrites the drawing's
        // record of what happened. The log is append-only in both directions.
        let path = tmp("immutable");
        let _ = std::fs::remove_file(&path);
        amdr_append_versions(path.clone(), payload(&[1])).unwrap();

        let tampered = serde_json::json!({ "deltas": [{
            "seq": 1, "label": "TAMPERED", "time": 9, "author": "mallory",
            "data": { "before": [], "after": [{ "id": "not-what-happened" }] }
        }], "marks": [] });
        amdr_append_versions(path.clone(), tampered.to_string()).unwrap();

        let conn = Connection::open(&path).unwrap();
        let label: String = conn
            .query_row("SELECT label FROM version_delta WHERE seq = 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(label, "Move", "the original step survived the overwrite attempt");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_save_does_not_shorten_the_log() {
        // ⚠⚠ THE PROPERTY THE WHOLE SPLIT EXISTS FOR. `amdr_write` rewrites the
        // document blob and both indexed tables whole. If the version tables were
        // ever caught by that rewrite, a drafter's history would vanish on the next
        // save — silently, and with the drawing looking perfectly correct.
        let path = tmp("survives-save");
        let _ = std::fs::remove_file(&path);
        amdr_append_versions(path.clone(), payload(&[1, 2, 3])).unwrap();

        let doc = serde_json::json!({
            "version": 1, "name": "D", "handleSeq": 5, "activeLayerId": "0",
            "layers": [], "entities": []
        });
        amdr_write(path.clone(), doc.to_string()).unwrap();

        let conn = Connection::open(&path).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM version_delta", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 3, "a save must not touch the version log");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn marks_are_keyed_on_position_and_name() {
        let path = tmp("marks");
        let _ = std::fs::remove_file(&path);
        let two = serde_json::json!({ "deltas": [], "marks": [
            { "at": 2, "name": "for review", "time": 1, "author": "ada" },
            { "at": 2, "name": "issued", "time": 2, "author": "sam" }
        ]});
        amdr_append_versions(path.clone(), two.to_string()).unwrap();
        // And again, to prove the key dedups rather than the insert failing.
        amdr_append_versions(path.clone(), two.to_string()).unwrap();

        let conn = Connection::open(&path).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM version_mark", [], |r| r.get(0))
            .unwrap();
        // Two marks at ONE position is ordinary — names are not identifiers.
        assert_eq!(count, 2);

        // ⚠ And a mark is immutable too, for the deltas' reason: re-sending one
        // under the same key with different content must not rewrite the record of
        // who named that point, or when.
        let tampered = serde_json::json!({ "deltas": [], "marks": [
            { "at": 2, "name": "issued", "time": 99, "author": "mallory" }
        ]});
        amdr_append_versions(path.clone(), tampered.to_string()).unwrap();
        let author: String = conn
            .query_row(
                "SELECT author FROM version_mark WHERE at = 2 AND name = 'issued'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(author, "sam", "the original mark survived");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn snapshots_round_trip_and_refresh_rather_than_duplicate() {
        let path = tmp("snapshots");
        let _ = std::fs::remove_file(&path);
        let first = serde_json::json!({ "deltas": [], "marks": [], "snapshots": [
            { "at": 3, "entities": [{ "id": "old" }], "tables": [] }
        ]});
        amdr_append_versions(path.clone(), first.to_string()).unwrap();
        // ⚠ Re-capturing at the SAME position must refresh, not duplicate: saving
        // twice without drawing anything must not grow the file. That is the one
        // place this differs from the deltas, which are immutable BECAUSE they are
        // the record — a snapshot is derived from them.
        let second = serde_json::json!({ "deltas": [], "marks": [], "snapshots": [
            { "at": 3, "entities": [{ "id": "new" }], "tables": [] }
        ]});
        amdr_append_versions(path.clone(), second.to_string()).unwrap();

        let conn = Connection::open(&path).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM version_snapshot", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1, "one snapshot per position");

        let back = amdr_read_versions(path.clone()).unwrap().unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&back).unwrap();
        assert_eq!(parsed["snapshots"][0]["entities"][0]["id"], serde_json::json!("new"));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_snapshot_does_not_shorten_the_log() {
        // The claim that must never become true by accident.
        let path = tmp("snap-keeps-log");
        let _ = std::fs::remove_file(&path);
        amdr_append_versions(path.clone(), payload(&[1, 2, 3])).unwrap();
        let snap = serde_json::json!({ "deltas": [], "marks": [], "snapshots": [
            { "at": 3, "entities": [], "tables": [] }
        ]});
        amdr_append_versions(path.clone(), snap.to_string()).unwrap();

        let conn = Connection::open(&path).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM version_delta", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 3, "every delta stays");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_drawing_with_no_log_reads_as_none() {
        // The vacuity guard: if this returned Some(empty), every test above could
        // pass against a store that never wrote anything.
        let path = tmp("empty");
        let _ = std::fs::remove_file(&path);
        assert!(amdr_read_versions(path.clone()).unwrap().is_none());
        let _ = std::fs::remove_file(&path);
    }

    // ── §18.2's BRANCHES ────────────────────────────────────────────────────────
    // A branch is a named chain that forks from a position on another one. Rust
    // stores the registry and the deltas' branch column; it never walks the fork
    // graph — `VersionLog.effective` does that, on the client, where the merge
    // engine is.

    #[test]
    fn a_delta_carrying_no_branch_lands_on_the_trunk() {
        // ⚠ Every `.amdr` written before branches existed, and every payload from a
        // drawing that never forked, omits the column. It must read back as `main`
        // rather than as an empty string — an empty branch name would sort into its
        // own chain and the drawing's whole history would read as unreachable.
        let path = tmp("branch-default");
        let _ = std::fs::remove_file(&path);
        amdr_append_versions(path.clone(), payload(&[1, 2])).unwrap();

        let conn = Connection::open(&path).unwrap();
        let branch: String = conn
            .query_row("SELECT branch FROM version_delta WHERE seq = 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(branch, "main");

        // And the reader hands the frontend a log it can hydrate.
        let back = amdr_read_versions(path.clone()).unwrap().unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&back).unwrap();
        assert_eq!(parsed["deltas"][0]["branch"], serde_json::json!("main"));
        assert_eq!(parsed["current"], serde_json::json!("main"), "the head defaults too");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn two_branches_can_hold_the_same_seq() {
        // ⚠⚠ **THE REASON THE KEY IS COMPOSITE.** Sequence numbers are per branch —
        // fork at main's step 2 and the new branch's first step is *its* step 1,
        // because a branch that renumbered from the fork point could not be appended
        // to offline. Under a bare `PRIMARY KEY (seq)` the second row is silently
        // dropped by OR IGNORE and a whole branch's first edit disappears with no
        // error anywhere.
        let path = tmp("branch-seq");
        let _ = std::fs::remove_file(&path);
        let two = serde_json::json!({ "deltas": [
            { "branch": "main", "seq": 1, "label": "Trunk", "time": 1, "author": "ada",
              "data": { "before": [], "after": [{ "id": "e1" }] } },
            { "branch": "wip",  "seq": 1, "label": "Fork",  "time": 2, "author": "sam",
              "data": { "before": [], "after": [{ "id": "e2" }] } }
        ], "marks": [] });
        amdr_append_versions(path.clone(), two.to_string()).unwrap();

        let conn = Connection::open(&path).unwrap();
        let rows: Vec<(String, String)> = conn
            .prepare("SELECT branch, label FROM version_delta ORDER BY branch")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(
            rows,
            vec![("main".to_string(), "Trunk".to_string()), ("wip".to_string(), "Fork".to_string())]
        );

        // Immutability is per (branch, seq) too: re-sending main's step 1 must not
        // be able to rewrite it just because another branch shares the number.
        let tampered = serde_json::json!({ "deltas": [
            { "branch": "main", "seq": 1, "label": "TAMPERED", "time": 9, "author": "mallory",
              "data": { "before": [], "after": [] } }
        ], "marks": [] });
        amdr_append_versions(path.clone(), tampered.to_string()).unwrap();
        let label: String = conn
            .query_row(
                "SELECT label FROM version_delta WHERE branch = 'main' AND seq = 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(label, "Trunk");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn marks_and_snapshots_are_scoped_to_their_branch_too() {
        // A mark named "issued" on the trunk and one on a branch are two different
        // points. Keyed on (at, name) alone the branch's would collide with the
        // trunk's and one drafter's milestone would silently become the other's.
        let path = tmp("branch-marks");
        let _ = std::fs::remove_file(&path);
        let both = serde_json::json!({ "deltas": [], "marks": [
            { "branch": "main", "at": 2, "name": "issued", "time": 1, "author": "ada" },
            { "branch": "wip",  "at": 2, "name": "issued", "time": 2, "author": "sam" }
        ], "snapshots": [
            { "branch": "main", "at": 2, "entities": [{ "id": "trunk" }], "tables": [] },
            { "branch": "wip",  "at": 2, "entities": [{ "id": "fork"  }], "tables": [] }
        ]});
        amdr_append_versions(path.clone(), both.to_string()).unwrap();

        let conn = Connection::open(&path).unwrap();
        let marks: i64 = conn
            .query_row("SELECT COUNT(*) FROM version_mark", [], |r| r.get(0))
            .unwrap();
        assert_eq!(marks, 2, "same position, same name, different branches");
        let snaps: i64 = conn
            .query_row("SELECT COUNT(*) FROM version_snapshot", [], |r| r.get(0))
            .unwrap();
        assert_eq!(snaps, 2);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn the_branch_registry_round_trips_including_a_null_parent() {
        let path = tmp("branch-registry");
        let _ = std::fs::remove_file(&path);
        let reg = serde_json::json!({ "deltas": [], "marks": [], "branches": [
            { "name": "main", "from": null, "forkAt": 0, "createdAt": 0, "author": "" },
            { "name": "wip", "from": "main", "forkAt": 2, "createdAt": 500, "author": "sam" }
        ], "current": "wip" });
        amdr_append_versions(path.clone(), reg.to_string()).unwrap();

        let back = amdr_read_versions(path.clone()).unwrap().unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&back).unwrap();
        let bs = parsed["branches"].as_array().unwrap();
        assert_eq!(bs.len(), 2);
        let wip = bs.iter().find(|b| b["name"] == "wip").unwrap();
        assert_eq!(wip["from"], serde_json::json!("main"));
        assert_eq!(wip["forkAt"], serde_json::json!(2));
        assert_eq!(wip["author"], serde_json::json!("sam"));
        // ⚠ The trunk's parent is NULL, not the string "null" and not "" — the
        // frontend's `effective` stops recursing on `from === null`, so a trunk that
        // read back as an empty-string parent would recurse into a branch that does
        // not exist and the whole log would come back empty.
        let trunk = bs.iter().find(|b| b["name"] == "main").unwrap();
        assert_eq!(trunk["from"], serde_json::Value::Null);

        assert_eq!(parsed["current"], serde_json::json!("wip"), "the head came back");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_branch_fork_point_is_never_rewritten() {
        // ⚠⚠ A branch record is created once and never edited — `createBranch`
        // REFUSES an existing name rather than moving it. So the store must refuse
        // too. Moving a fork point after the fact silently changes which deltas the
        // branch inherits: every step between the old point and the new one either
        // appears in the branch's history or vanishes from it, and no merge would
        // ever mention it. This is the delta and mark immutability property, for the
        // one row that decides what a branch even contains.
        let path = tmp("branch-immutable");
        let _ = std::fs::remove_file(&path);
        let first = serde_json::json!({ "deltas": [], "marks": [], "branches": [
            { "name": "wip", "from": "main", "forkAt": 2, "createdAt": 500, "author": "sam" }
        ]});
        amdr_append_versions(path.clone(), first.to_string()).unwrap();

        let moved = serde_json::json!({ "deltas": [], "marks": [], "branches": [
            { "name": "wip", "from": "main", "forkAt": 99, "createdAt": 1, "author": "mallory" }
        ]});
        amdr_append_versions(path.clone(), moved.to_string()).unwrap();

        let conn = Connection::open(&path).unwrap();
        let (fork, author): (i64, String) = conn
            .query_row("SELECT fork_at, author FROM version_branch WHERE name = 'wip'", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(fork, 2, "the fork point stayed where the branch was cut");
        assert_eq!(author, "sam");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn the_head_moves_even_though_the_records_do_not() {
        // The one mutable row, and deliberately so: checkout is what it records.
        // Were it immutable like the branch records, a drawing would reopen on
        // whichever branch it was first saved from, and the drafter's work would
        // land on a branch they were not looking at.
        let path = tmp("branch-head");
        let _ = std::fs::remove_file(&path);
        amdr_append_versions(
            path.clone(),
            serde_json::json!({ "deltas": [], "marks": [], "current": "main" }).to_string(),
        )
        .unwrap();
        amdr_append_versions(
            path.clone(),
            serde_json::json!({ "deltas": [], "marks": [], "current": "wip" }).to_string(),
        )
        .unwrap();

        let conn = Connection::open(&path).unwrap();
        let rows: i64 = conn
            .query_row("SELECT COUNT(*) FROM version_head", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 1, "one head, not one per save");
        let head: String = conn
            .query_row("SELECT branch FROM version_head WHERE id = 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(head, "wip");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_drawing_with_branches_and_no_deltas_still_reads_as_some() {
        // Cutting a branch and saving before drawing on it is ordinary. If the
        // emptiness check looked at deltas alone, that save would read back as "no
        // log at all" and the branch would be gone on reopen.
        let path = tmp("branch-only");
        let _ = std::fs::remove_file(&path);
        amdr_append_versions(
            path.clone(),
            serde_json::json!({ "deltas": [], "marks": [], "branches": [
                { "name": "wip", "from": "main", "forkAt": 0, "createdAt": 1, "author": "sam" }
            ], "current": "wip" })
            .to_string(),
        )
        .unwrap();
        let back = amdr_read_versions(path.clone()).unwrap();
        assert!(back.is_some(), "a branch alone is a log worth reading");
        let _ = std::fs::remove_file(&path);
    }

    // ── §18.5's SHARED mark ─────────────────────────────────────────────────

    #[test]
    fn the_shared_mark_round_trips_per_room_and_branch() {
        // ⚠⚠ **THE DEFECT THIS TABLE CLOSES.** The mark lived only in memory, so a
        // reopened drawing believed it had shared nothing and pushed its whole
        // history again — silently, and permanently, since a push cannot conflict
        // and the server's log is never pruned.
        let path = tmp("shared");
        let _ = std::fs::remove_file(&path);
        let payload = serde_json::json!({ "deltas": [], "marks": [], "shared": [
            { "room": "doc:p/dwg", "branch": "main", "n": 3 },
            { "room": "doc:p/dwg", "branch": "wip", "n": 1 },
            { "room": "doc:other/dwg", "branch": "main", "n": 0 }
        ]});
        amdr_append_versions(path.clone(), payload.to_string()).unwrap();

        let conn = Connection::open(&path).unwrap();
        let rows: Vec<(String, String, i64)> = conn
            .prepare("SELECT room, branch, n FROM version_shared ORDER BY room, branch")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        // ⚠ Two rooms and two branches are FOUR different answers, not one. A drawing
        // shared into one room has told a second room nothing.
        assert_eq!(
            rows,
            vec![
                ("doc:other/dwg".to_string(), "main".to_string(), 0),
                ("doc:p/dwg".to_string(), "main".to_string(), 3),
                ("doc:p/dwg".to_string(), "wip".to_string(), 1),
            ]
        );

        let back = amdr_read_versions(path.clone()).unwrap().unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&back).unwrap();
        let sh = parsed["shared"].as_array().unwrap();
        assert_eq!(sh.len(), 3);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_shared_mark_only_ever_grows() {
        // ⚠⚠ **A high-water mark that could move BACKWARDS reintroduces the exact
        // defect the table closes.** A stale smaller value — a second window, an
        // out-of-order save — would make the drawing believe work it has already
        // pushed is unshared, and push it again. `MAX` rather than assignment.
        let path = tmp("shared-grows");
        let _ = std::fs::remove_file(&path);
        let at = |n: i64| {
            serde_json::json!({ "deltas": [], "marks": [], "shared": [
                { "room": "r", "branch": "main", "n": n }
            ]})
            .to_string()
        };
        amdr_append_versions(path.clone(), at(5)).unwrap();
        amdr_append_versions(path.clone(), at(2)).unwrap();

        let conn = Connection::open(&path).unwrap();
        let n: i64 = conn
            .query_row("SELECT n FROM version_shared WHERE room = 'r'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 5, "the stale value did not move it backwards");

        // And it does still ADVANCE — or it would be immutable, which is the other
        // way to break it: the mark would freeze and the drawing re-push forever.
        amdr_append_versions(path.clone(), at(9)).unwrap();
        let n2: i64 = conn
            .query_row("SELECT n FROM version_shared WHERE room = 'r'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n2, 9);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_drawing_that_was_never_shared_carries_no_marks() {
        // The vacuity guard, and the ordinary case: a drawing nobody has shared has
        // told no room anything, and a row claiming otherwise would suppress its
        // first push entirely.
        let path = tmp("shared-none");
        let _ = std::fs::remove_file(&path);
        amdr_append_versions(path.clone(), payload(&[1, 2])).unwrap();
        let back = amdr_read_versions(path.clone()).unwrap().unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&back).unwrap();
        assert_eq!(parsed["shared"].as_array().unwrap().len(), 0);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_save_does_not_forget_what_has_been_shared() {
        // `amdr_write` rewrites the document and both indexed tables whole. If it
        // ever caught this table, every save would reset the mark and the next share
        // would re-push the drawing's history — the defect, arriving by another door.
        let path = tmp("shared-survives-save");
        let _ = std::fs::remove_file(&path);
        amdr_append_versions(
            path.clone(),
            serde_json::json!({ "deltas": [], "marks": [], "shared": [
                { "room": "r", "branch": "main", "n": 4 }
            ]})
            .to_string(),
        )
        .unwrap();

        let doc = serde_json::json!({
            "version": 1, "name": "D", "handleSeq": 5, "activeLayerId": "0",
            "layers": [], "entities": []
        });
        amdr_write(path.clone(), doc.to_string()).unwrap();

        let conn = Connection::open(&path).unwrap();
        let n: i64 = conn
            .query_row("SELECT n FROM version_shared WHERE room = 'r'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 4);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_save_does_not_forget_which_branch_the_drawing_is_on() {
        // The `a_save_does_not_shorten_the_log` property, for the rows added since.
        // `amdr_write` rewrites the document and both indexed tables whole; if it
        // ever caught the branch registry, reopening would drop every branch and put
        // the drafter back on the trunk without saying so.
        let path = tmp("branch-survives-save");
        let _ = std::fs::remove_file(&path);
        amdr_append_versions(
            path.clone(),
            serde_json::json!({ "deltas": [], "marks": [], "branches": [
                { "name": "wip", "from": "main", "forkAt": 0, "createdAt": 1, "author": "sam" }
            ], "current": "wip" })
            .to_string(),
        )
        .unwrap();

        let doc = serde_json::json!({
            "version": 1, "name": "D", "handleSeq": 5, "activeLayerId": "0",
            "layers": [], "entities": []
        });
        amdr_write(path.clone(), doc.to_string()).unwrap();

        let conn = Connection::open(&path).unwrap();
        let branches: i64 = conn
            .query_row("SELECT COUNT(*) FROM version_branch", [], |r| r.get(0))
            .unwrap();
        assert_eq!(branches, 1);
        let head: String = conn
            .query_row("SELECT branch FROM version_head WHERE id = 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(head, "wip");
        let _ = std::fs::remove_file(&path);
    }
}

#[cfg(test)]
mod amdr_round_trip_tests {
    use super::*;

    /// ⚠⚠ **THE `doc` BLOB FIX, VERIFIED AT LAST.** `amdr_write` used to persist
    /// four document keys, the layers and the entities — and the frontend's
    /// DocumentDto carries nineteen top-level fields, so a saved drawing lost every
    /// BLOCK definition, every LAYOUT with its viewports and page setup, every style
    /// table, its named views, its coordinate systems, its units, its grid limits
    /// and its workspace. The geometry came back and almost nothing else did.
    ///
    /// The fix shipped as UNVERIFIED RUST and stayed that way for four sessions,
    /// because `cargo check` was believed unrunnable here. It runs; so does
    /// `cargo test`. This is the reader the fix never had.
    ///
    /// ⚠ It asserts a ROUND TRIP through a real file rather than inspecting the
    /// blob, because what a drafter loses is fields that do not come back — not
    /// rows that are missing from a table.
    fn tmp(tag: &str) -> String {
        format!(
            "{}/amdr-rt-{}-{}.amdr",
            std::env::temp_dir().display(),
            tag,
            std::process::id()
        )
    }

    /// A document carrying one of each thing the old writer dropped.
    fn rich_doc() -> serde_json::Value {
        serde_json::json!({
            "version": 1,
            "name": "Site",
            "handleSeq": 42,
            "activeLayerId": "WALLS",
            "layers": [{
                "id": "WALLS", "name": "WALLS", "color": "#ff0000", "lineweight": 0.25,
                "linetype": "Continuous", "on": true, "frozen": false,
                "locked": false, "plot": true
            }],
            "entities": [{ "id": "e1", "type": "line", "layerId": "WALLS", "a": {"x":0,"y":0} }],
            "blocks": [{ "name": "DOOR", "entities": [{ "id": "b1", "type": "line" }] }],
            "layouts": [{ "name": "Sheet 1", "paperSize": "A1", "viewports": [{ "id": "v1" }] }],
            "textStyles": [{ "id": "TITLE", "name": "TITLE", "font": "arial" }],
            "dimStyles": [{ "id": "ARCH", "name": "ARCH", "arrowSize": 2.5 }],
            "tableStyles": [{ "id": "T", "name": "T" }],
            "plotStyles": [{ "id": "P", "name": "P" }],
            "namedViews": [{ "name": "North", "center": {"x":1,"y":2} }],
            "ucs": [{ "name": "Site", "origin": {"x":3,"y":4} }],
            "units": "millimetres",
            "gridLimits": { "min": {"x":0,"y":0}, "max": {"x":100,"y":100} },
            "annotationScale": 50,
            "currentSpace": "paper",
            "workspace": { "layout": "four-up" }
        })
    }

    #[test]
    fn every_field_the_old_writer_dropped_survives_a_round_trip() {
        let path = tmp("rich");
        let _ = std::fs::remove_file(&path);
        let doc = rich_doc();
        amdr_write(path.clone(), doc.to_string()).unwrap();

        let back: serde_json::Value =
            serde_json::from_str(&amdr_read(path.clone()).unwrap().unwrap()).unwrap();

        // ⚠ Named one at a time rather than compared wholesale, so a failure says
        // WHICH field was lost. A single `assert_eq!(back, doc)` would report a
        // wall of JSON and leave the reader to diff it by eye.
        for key in [
            "blocks", "layouts", "textStyles", "dimStyles", "tableStyles",
            "plotStyles", "namedViews", "ucs", "units", "gridLimits",
            "annotationScale", "currentSpace", "workspace",
        ] {
            assert_eq!(back[key], doc[key], "field `{key}` did not survive the save");
        }
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn the_indexed_tables_still_win_over_the_blob() {
        // The blob holds everything the tables do not. Layers and entities are
        // REMOVED from it on write, so a stale blob from another build can never
        // overrule the rows this build just read.
        let path = tmp("tables-win");
        let _ = std::fs::remove_file(&path);
        amdr_write(path.clone(), rich_doc().to_string()).unwrap();

        let conn = Connection::open(&path).unwrap();
        let blob: String = conn
            .query_row("SELECT value FROM document WHERE key = 'doc'", [], |r| r.get(0))
            .unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&blob).unwrap();
        assert!(parsed.get("layers").is_none(), "layers must not be duplicated into the blob");
        assert!(parsed.get("entities").is_none(), "entities must not be duplicated into the blob");

        let back: serde_json::Value =
            serde_json::from_str(&amdr_read(path.clone()).unwrap().unwrap()).unwrap();
        assert_eq!(back["layers"][0]["id"], serde_json::json!("WALLS"));
        assert_eq!(back["entities"][0]["id"], serde_json::json!("e1"));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_file_written_before_the_blob_existed_still_opens() {
        // Backward compatibility without a format bump: a file with no `doc` key
        // reads exactly as it always did rather than failing.
        let path = tmp("legacy");
        let _ = std::fs::remove_file(&path);
        {
            let conn = Connection::open(&path).unwrap();
            ensure_schema(&conn).unwrap();
            for (k, v) in [("version", "1"), ("name", "Old"), ("handleSeq", "3"), ("activeLayerId", "0")] {
                conn.execute(
                    "INSERT INTO document (key, value) VALUES (?1, ?2)",
                    params![k, v],
                )
                .unwrap();
            }
        }
        let back: serde_json::Value =
            serde_json::from_str(&amdr_read(path.clone()).unwrap().unwrap()).unwrap();
        assert_eq!(back["name"], serde_json::json!("Old"));
        assert_eq!(back["handleSeq"], serde_json::json!(3));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_save_overwrites_rather_than_accumulating() {
        // The tables are a full rewrite by design. A second save of a smaller
        // drawing must not leave the first one's entities behind.
        let path = tmp("rewrite");
        let _ = std::fs::remove_file(&path);
        amdr_write(path.clone(), rich_doc().to_string()).unwrap();
        let mut smaller = rich_doc();
        smaller["entities"] = serde_json::json!([]);
        amdr_write(path.clone(), smaller.to_string()).unwrap();

        let conn = Connection::open(&path).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM entity", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0, "the erased entity did not linger");
        let _ = std::fs::remove_file(&path);
    }
}

// --- the in-app file chooser (spec.md §13) ---------------------------------
//
// ⚠⚠ **Draft browses the filesystem itself rather than opening a GTK chooser.**
// A native dialog is styled by the toolkit, not by us, so it can never match the
// app — and the AppImage's own theme hook has already been caught guessing the
// wrong variant (`lib.rs`). Other CAD programs ship their own file dialogs for
// the same reason. What Rust owns here is the LISTING; every decision about what to show
// is the frontend's, which is what keeps this testable without a window.

/// One entry in a directory listing.
///
/// ⚠⚠ **`camelCase` ON THE WIRE, and the field names are the whole reason this
/// note exists.** serde serialises a Rust field as it is spelled, so `is_dir`
/// crossed to a TypeScript reader expecting `isDir`, arrived as `undefined`, and
/// every entry was therefore judged a FILE — which the extension filter then
/// removed. The dialog listed nothing at all, in a directory full of folders,
/// with no error anywhere: both halves were correct about their own spelling and
/// nothing compared them. Tauri renames command ARGUMENTS for you and does not
/// touch return values, which is what makes this asymmetry easy to miss.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryDto {
    name: String,
    path: String,
    is_dir: bool,
    /// Bytes. Meaningless for a directory, and 0 there rather than absent so the
    /// frontend never has to branch on the shape.
    size: u64,
    /// Modified time, epoch milliseconds. 0 when the platform will not say.
    modified: i64,
    /// Hidden by convention — a leading dot. Reported rather than filtered, so
    /// "show hidden files" is the frontend's choice and not a second round trip.
    hidden: bool,
}

/// List a directory.
///
/// ⚠ **Unreadable ENTRIES are skipped, an unreadable DIRECTORY is an error.**
/// They are different things to a drafter: one file they cannot see is not worth
/// a message, and a folder they cannot open is exactly what they need told. The
/// same rule `.amdr` loading follows for a damaged row versus a damaged file.
#[tauri::command]
pub fn list_dir(path: String) -> Result<Vec<DirEntryDto>, String> {
    let read = std::fs::read_dir(&path).map_err(|e| format!("{path}: {e}"))?;
    let mut out = Vec::new();
    for entry in read.flatten() {
        // `metadata` follows symlinks, which is what a drafter means by "is this
        // a folder" — a link to one behaves like one.
        let Ok(meta) = entry.metadata() else { continue };
        let name = entry.file_name().to_string_lossy().to_string();
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        out.push(DirEntryDto {
            hidden: name.starts_with('.'),
            path: entry.path().to_string_lossy().to_string(),
            name,
            is_dir: meta.is_dir(),
            size: if meta.is_dir() { 0 } else { meta.len() },
            modified,
        });
    }
    Ok(out)
}

/// The user's home folder, from the environment `var` reads.
///
/// ⚠⚠ **`HOME` is a POSIX convention, and on Windows it is normally ABSENT.**
/// This read `HOME` alone, so on Windows `user_places` returned NOTHING: an
/// empty sidebar, and with no remembered folder and no working folder the
/// chooser opened at `/` — the root of whatever drive Draft was started from.
/// Windows names the profile folder `USERPROFILE`; it is asked FIRST there,
/// and `HOME` stays a fallback, since a shell such as Git Bash may set it.
///
/// ⚠ An EMPTY value is treated as unset: `PathBuf::from("")` is not a folder,
/// and a sidebar entry pointing at it would be a dead link.
///
/// ⚠ Takes the platform and the lookup as arguments so the Windows order is
/// testable from Linux, where the gate runs.
fn home_from(windows: bool, var: impl Fn(&str) -> Option<String>) -> Option<PathBuf> {
    let order: &[&str] = if windows { &["USERPROFILE", "HOME"] } else { &["HOME"] };
    order.iter().filter_map(|k| var(k)).find(|v| !v.is_empty()).map(PathBuf::from)
}

#[cfg(test)]
mod home_from_tests {
    use super::home_from;
    use std::path::PathBuf;

    fn env<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |k| pairs.iter().find(|(n, _)| *n == k).map(|(_, v)| v.to_string())
    }

    #[test]
    fn windows_finds_the_profile_without_home() {
        let got = home_from(true, env(&[("USERPROFILE", r"C:\Users\me")]));
        assert_eq!(got, Some(PathBuf::from(r"C:\Users\me")));
    }

    #[test]
    fn windows_prefers_the_profile_and_falls_back_to_home() {
        let both = [("USERPROFILE", r"C:\Users\me"), ("HOME", "/c/Users/me")];
        assert_eq!(home_from(true, env(&both)), Some(PathBuf::from(r"C:\Users\me")));
        assert_eq!(home_from(true, env(&[("HOME", r"D:\me")])), Some(PathBuf::from(r"D:\me")));
    }

    #[test]
    fn posix_reads_home_only() {
        assert_eq!(home_from(false, env(&[("HOME", "/home/me")])), Some(PathBuf::from("/home/me")));
        assert_eq!(home_from(false, env(&[("USERPROFILE", r"C:\Users\me")])), None);
    }

    #[test]
    fn an_empty_value_is_unset() {
        assert_eq!(home_from(true, env(&[("USERPROFILE", ""), ("HOME", r"D:\me")])), Some(PathBuf::from(r"D:\me")));
        assert_eq!(home_from(false, env(&[("HOME", "")])), None);
    }
}

/// The places a file chooser offers down its left-hand side.
///
/// ⚠ **Only the ones that EXIST are returned.** A sidebar offering "Videos" to
/// somebody who has no such folder is a dead link in the one surface whose whole
/// job is getting them somewhere.
#[tauri::command]
pub fn user_places() -> Vec<(String, String)> {
    let home = home_from(cfg!(windows), |k| std::env::var(k).ok());
    let Some(home) = home else { return Vec::new() };
    let mut out = vec![("Home".to_string(), home.to_string_lossy().to_string())];
    for name in ["Desktop", "Documents", "Downloads", "Pictures"] {
        let p = home.join(name);
        if p.is_dir() {
            out.push((name.to_string(), p.to_string_lossy().to_string()));
        }
    }
    out
}

// ⚠⚠ `install_source` and `classify_install` MOVED to `src-tauri/src/updater.rs`
// on 2026-08-29, which is VENDORED from `amalgative-support/updater`.
//
// They lived here because Draft was the only application with an updater.
// Redline and Sequence take the module now (C7), and a copy of "may this build
// replace itself?" per application is the one thing `updates.md` U3 cannot
// afford to have two answers to.
//
// ⚠ Registered in `lib.rs` as `updater::install_source`, unchanged from the
// front end's point of view: the command NAME is the same, so `ipc/commands.ts`
// needed no edit.
//
// ⚠ PLAIN `//`, not `///`. As a doc comment with no item beneath it, Rust
// merged this into the documentation of `path_exists` below — `cargo check`
// passed and the note silently became that function's docs.

/// Does this path already exist? Asked before a Save overwrites something.
#[tauri::command]
pub fn path_exists(path: String) -> bool {
    std::path::Path::new(&path).exists()
}

/// The path with symlinks and `..` resolved, or `None` if it cannot be resolved.
///
/// ⛔⛔ **Opening one drawing twice destroyed work**, and the fix compares paths
/// to keep one file in one tab. That comparison was lexical, so two absolute
/// paths reaching the same file through different symlinks read as two files and
/// still opened twice. This is the half a renderer cannot do: nothing in the
/// webview can resolve a link.
///
/// ⚠⚠ **`None` MEANS "I COULD NOT TELL", NEVER "THEY ARE DIFFERENT."** A broken
/// link, a permission error, or a path that does not exist yet all land here,
/// and the caller falls back to the lexical comparison rather than concluding
/// two files. Collapsing failure to "different" would turn an error into the
/// data-loss door this exists to close.
///
/// ⚠ It does NOT fold case. `canonicalize` resolves links; Linux is
/// case-sensitive and `Plan.amdr` and `plan.amdr` are two files that must stay
/// two tabs.
#[tauri::command]
pub fn canonical_path(path: String) -> Option<String> {
    std::fs::canonicalize(path)
        .ok()
        .map(|p| p.to_string_lossy().to_string())
}

/// The parent of `path`, or `None` at the filesystem root.
#[tauri::command]
pub fn parent_dir(path: String) -> Option<String> {
    std::path::Path::new(&path)
        .parent()
        .map(|p| p.to_string_lossy().to_string())
}

/// Create a directory, for the chooser's New Folder.
///
/// ⚠ **`create_dir`, not `create_dir_all`.** The chooser only ever makes ONE
/// folder inside a directory the drafter is looking at; the recursive form would
/// silently succeed on a typed path with a typo in the middle and leave them a
/// tree they did not ask for.
#[tauri::command]
pub fn make_dir(path: String) -> Result<(), String> {
    std::fs::create_dir(&path).map_err(|e| format!("{path}: {e}"))
}

/// Is this an existing directory? Asked before a typed path is navigated to.
#[tauri::command]
pub fn is_dir(path: String) -> bool {
    std::path::Path::new(&path).is_dir()
}

/// Rename or move a path.
///
/// ⚠ **REFUSES to overwrite.** `fs::rename` replaces the destination silently on
/// Unix, so renaming `plan.amdr` onto an existing `site.amdr` would destroy a
/// drawing with no message at all. The chooser has no business doing that
/// implicitly; overwriting is a decision a drafter makes at a Save prompt, where
/// they are asked.
#[tauri::command]
pub fn rename_path(from: String, to: String) -> Result<(), String> {
    if std::path::Path::new(&to).exists() {
        return Err(format!("{to} already exists"));
    }
    std::fs::rename(&from, &to).map_err(|e| format!("{from}: {e}"))
}

/// Move a path to the system TRASH.
///
/// ⚠⚠ **Recoverable, not a delete.** This started as `remove_file`/`remove_dir`
/// with a hard refusal on any non-empty folder, because there was no undo
/// anywhere and a mis-aimed click in a file chooser is easy. Trash changes the
/// question: the drafter's own file manager can put it back, so the refusal is
/// no longer paying for itself and a folder with contents can go too.
///
/// ⚠ **A FAILURE IS REPORTED, never quietly downgraded to a real delete.** The
/// trash can be unavailable — a different filesystem, a stripped container, no
/// `$HOME` — and "could not trash it, so I destroyed it instead" is the single
/// worst thing this command could do. The caller says so and the file stays.
#[tauri::command]
pub fn delete_path(path: String) -> Result<(), String> {
    // `symlink_metadata` first, so a broken link reports as itself rather than
    // as a missing target.
    std::fs::symlink_metadata(&path).map_err(|e| format!("{path}: {e}"))?;
    trash::delete(&path).map_err(|e| format!("{path}: {e}"))
}

/// Create an empty file.
///
/// ⚠ **Fails if it exists**, rather than truncating: `File::create` would empty
/// a drawing that happened to share the name, which is the one outcome nobody
/// asking for "new file" wants.
#[tauri::command]
pub fn create_file(path: String) -> Result<(), String> {
    if std::path::Path::new(&path).exists() {
        return Err(format!("{path} already exists"));
    }
    std::fs::File::create(&path).map(|_| ()).map_err(|e| format!("{path}: {e}"))
}

/// What a `.amdr` says about its own §18 history, without opening the drawing.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionSummaryDto {
    /// The branch the drawing was last recording into.
    branch: String,
    /// Every branch it holds, so a chooser can offer them.
    branches: Vec<String>,
    /// Marks on the current branch, newest first: name, position, epoch ms.
    ///
    /// ⚠ **Kept exactly as it was.** `versionDetail` reads this to write the one
    /// line the chooser shows beside a highlighted file, and it wants the
    /// current branch newest-first. `all_marks` below is a different question.
    marks: Vec<(String, i64, i64)>,
    /// Every branch's fork point, for drawing the history as a graph.
    ///
    /// ⚠ **`branches` above is NAMES only and stays that way** — it exists so a
    /// chooser can offer a list. A tree needs where each one diverged, which is
    /// a different shape, and widening the old field would have changed what
    /// every existing reader gets.
    branch_records: Vec<BranchRecordDto>,
    /// Every mark on EVERY branch: name, position, epoch ms, branch.
    ///
    /// ⚠ A mark on a branch the drawing is not standing on is invisible in
    /// `marks`, and those are exactly the ones a tree is drawn to show.
    all_marks: Vec<(String, i64, i64, String)>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchRecordDto {
    name: String,
    /// The branch it diverged from; null for the trunk.
    from: Option<String>,
    /// Position in the parent's chain where it diverged.
    fork_at: i64,
}

/// Read a drawing's version state.
///
/// ⚠⚠ **READ-ONLY, and it must stay so.** A chooser highlights a file the moment
/// the arrow keys pass over it, so this runs on files a drafter never opens. It
/// opens the database read-only and creates nothing — `ensure_schema` here would
/// have the chooser WRITE to every `.amdr` it merely looked at.
///
/// ⚠ **A file with no history is not an error.** A drawing saved before the
/// version tables existed, or one never marked, answers with an empty summary
/// rather than a failure — the chooser shows nothing extra and lists it as
/// normal.
#[tauri::command]
pub fn amdr_version_summary(path: String) -> Result<Option<VersionSummaryDto>, String> {
    if !std::path::Path::new(&path).exists() {
        return Ok(None);
    }
    let conn = match Connection::open_with_flags(
        &path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    ) {
        Ok(c) => c,
        // Not a database, or unreadable: this is a hint, never a reason to stop.
        Err(_) => return Ok(None),
    };

    // ⚠ **Is this a DRAFT drawing at all?** SQLite opens a text file without
    // complaint and only fails when queried, so without this probe a `.txt`
    // answered with a cheerful default of "main" and no marks — a chooser
    // showing version state for a file that has none. Asking `sqlite_master`
    // fails on a non-database and returns nothing for a database that is not
    // ours; both mean "no opinion".
    let is_draft: bool = conn
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'version_head'",
            [],
            |r| r.get::<_, i64>(0),
        )
        .is_ok();
    if !is_draft {
        return Ok(None);
    }

    let branch: String = conn
        .query_row("SELECT branch FROM version_head WHERE id = 1", [], |r| r.get(0))
        .unwrap_or_else(|_| "main".to_string());

    let mut branches: Vec<String> = Vec::new();
    if let Ok(mut st) = conn.prepare("SELECT name FROM version_branch ORDER BY name") {
        if let Ok(rows) = st.query_map([], |r| r.get::<_, String>(0)) {
            branches = rows.flatten().collect();
        }
    }
    // ⚠ The trunk is not a row in `version_branch` — it is where a drawing starts
    // — so a file that has never branched would otherwise report none at all.
    if !branches.iter().any(|b| b == &branch) {
        branches.insert(0, branch.clone());
    }

    let mut marks: Vec<(String, i64, i64)> = Vec::new();
    if let Ok(mut st) = conn.prepare(
        "SELECT name, at, time FROM version_mark WHERE branch = ?1 ORDER BY at DESC",
    ) {
        if let Ok(rows) = st.query_map([&branch], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))) {
            marks = rows.flatten().collect();
        }
    }

    let mut branch_records: Vec<BranchRecordDto> = Vec::new();
    if let Ok(mut st) =
        conn.prepare("SELECT name, from_branch, fork_at FROM version_branch ORDER BY name")
    {
        if let Ok(rows) = st.query_map([], |r| {
            Ok(BranchRecordDto { name: r.get(0)?, from: r.get(1)?, fork_at: r.get(2)? })
        }) {
            branch_records = rows.flatten().collect();
        }
    }

    let mut all_marks: Vec<(String, i64, i64, String)> = Vec::new();
    if let Ok(mut st) =
        conn.prepare("SELECT name, at, time, branch FROM version_mark ORDER BY branch, at")
    {
        if let Ok(rows) =
            st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        {
            all_marks = rows.flatten().collect();
        }
    }

    Ok(Some(VersionSummaryDto { branch, branches, marks, branch_records, all_marks }))
}

#[cfg(test)]
mod version_summary_tests {
    use super::*;

    /// ⚠ Against a REAL `.amdr`, written by the same commands the app uses, and
    /// read back through the summary — not through a fixture that agrees with
    /// whatever the reader happens to do.
    fn tmp(tag: &str) -> String {
        format!(
            "{}/amdr-summary-{}-{}.amdr",
            std::env::temp_dir().display(),
            tag,
            std::process::id()
        )
    }

    #[test]
    fn reports_the_branch_marks_and_every_branch() {
        let path = tmp("full");
        let _ = std::fs::remove_file(&path);
        let conn = Connection::open(&path).unwrap();
        ensure_schema(&conn).unwrap();
        conn.execute("INSERT INTO version_head (id, branch) VALUES (1, 'wip')", []).unwrap();
        conn.execute(
            "INSERT INTO version_branch (name, from_branch, fork_at, created_at, author) \
             VALUES ('wip', 'main', 2, 100, '')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO version_mark (branch, at, name, time, author) \
             VALUES ('wip', 3, 'issued for tender', 500, ''), ('wip', 1, 'first cut', 100, '')",
            [],
        )
        .unwrap();
        drop(conn);

        let got = amdr_version_summary(path.clone()).unwrap().unwrap();
        assert_eq!(got.branch, "wip");
        // Newest first — a chooser shows the latest, and reversing this would
        // quietly show the oldest as "current".
        assert_eq!(got.marks[0].0, "issued for tender");
        assert_eq!(got.marks.len(), 2);
        assert!(got.branches.contains(&"wip".to_string()));
        let _ = std::fs::remove_file(&path);
    }

    /// ⚠⚠ **The tree needs what `marks` cannot give it.** `marks` is the CURRENT
    /// branch newest-first, which is right for the one-line detail and wrong for
    /// a graph: a mark on a branch the drawing is not standing on simply is not
    /// in it, and those are exactly the ones a tree is drawn to show.
    #[test]
    fn carries_fork_points_and_every_branchs_marks() {
        let path = tmp("graph");
        let _ = std::fs::remove_file(&path);
        let conn = Connection::open(&path).unwrap();
        ensure_schema(&conn).unwrap();
        conn.execute("INSERT INTO version_head (id, branch) VALUES (1, 'wip')", []).unwrap();
        conn.execute(
            "INSERT INTO version_branch (name, from_branch, fork_at, created_at, author) \
             VALUES ('wip', 'main', 2, 100, '')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO version_mark (branch, at, name, time, author) \
             VALUES ('main', 1, 'first cut', 100, ''), ('wip', 3, 'revised', 500, '')",
            [],
        )
        .unwrap();
        drop(conn);

        let got = amdr_version_summary(path.clone()).unwrap().unwrap();

        let wip = got.branch_records.iter().find(|b| b.name == "wip").unwrap();
        assert_eq!(wip.from.as_deref(), Some("main"));
        assert_eq!(wip.fork_at, 2);

        // Both branches' marks, each carrying which branch it was named on.
        assert_eq!(got.all_marks.len(), 2);
        let on_main = got.all_marks.iter().find(|m| m.3 == "main").unwrap();
        assert_eq!(on_main.0, "first cut");

        // ⚠ And `marks` is UNCHANGED — still the current branch only. The old
        // field keeps its meaning; the new ones answer the new question.
        assert_eq!(got.marks.len(), 1);
        assert_eq!(got.marks[0].0, "revised");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_drawing_that_never_branched_still_names_its_branch() {
        // ⚠ The trunk is not a row in `version_branch`, so without the fallback
        // a file that never branched would report NO branches at all.
        let path = tmp("trunk");
        let _ = std::fs::remove_file(&path);
        let conn = Connection::open(&path).unwrap();
        ensure_schema(&conn).unwrap();
        drop(conn);

        let got = amdr_version_summary(path.clone()).unwrap().unwrap();
        assert_eq!(got.branch, "main");
        assert_eq!(got.branches, vec!["main".to_string()]);
        assert!(got.marks.is_empty());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_file_that_is_not_a_drawing_is_a_shrug_not_an_error() {
        // The chooser calls this as the selection moves, so anything unreadable
        // must cost nothing at all.
        let path = tmp("nonsense");
        std::fs::write(&path, b"not a database").unwrap();
        assert!(amdr_version_summary(path.clone()).unwrap().is_none());
        let _ = std::fs::remove_file(&path);
        assert!(amdr_version_summary("/nowhere/at/all.amdr".into()).unwrap().is_none());
    }

    #[test]
    fn reading_does_not_create_the_file() {
        // The whole reason this opens READ-ONLY: a chooser highlights files a
        // drafter never opens, and `ensure_schema` here would write to each one.
        let path = tmp("untouched");
        let _ = std::fs::remove_file(&path);
        assert!(amdr_version_summary(path.clone()).unwrap().is_none());
        assert!(!std::path::Path::new(&path).exists());
    }
}

/// §H3.3's ruler sheet — the one fixture a HUMAN opens by hand.
///
/// ⚠⚠ **`fixtures/ruler-check.amdr` was a JSON DocumentDto and the app could not
/// open it at all.** Driven 2026-08-13 on the real AppImage: `OPEN` answered
/// *"Could not read …/ruler-check.amdr: file is not a database"*, because an
/// `.amdr` is the SQLite file `amdr_write` produces and the fixture was the DTO
/// that goes INTO it.
///
/// ⚠⚠ **`rulerCheckSheet.test.ts` was green throughout, and its own comment said
/// "the committed file is opened the way the app opens it".** It called
/// `JSON.parse(readFileSync(...))` — a path the application does not have. The
/// sheet the whole §H3.3 ruler check rests on had never been opened by anything
/// but the test that was written to protect it. **The same shape as the blob key
/// above**: a round trip verified on a path that is not this one.
///
/// So the fixture is now TWO files and this module owns the seam between them:
/// `fixtures/ruler-check.dto.json` is the readable source the TypeScript
/// geometry test measures, and `fixtures/ruler-check.amdr` is the SQLite drawing
/// the app opens. **Neither is derived at test time** — the committed database is
/// what gets double-clicked, so the committed database is what gets checked.
#[cfg(test)]
mod ruler_fixture_tests {
    use super::*;

    fn repo_path(leaf: &str) -> std::path::PathBuf {
        // `CARGO_MANIFEST_DIR` is `src-tauri`; the fixtures live beside it.
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("src-tauri has a parent")
            .join("fixtures")
            .join(leaf)
    }

    fn dto() -> serde_json::Value {
        let raw = std::fs::read_to_string(repo_path("ruler-check.dto.json"))
            .expect("the ruler sheet's DTO is committed");
        serde_json::from_str(&raw).expect("the DTO is JSON")
    }

    /// Rebuild `fixtures/ruler-check.amdr` from the committed DTO.
    ///
    /// ⚠ **Ignored, so the gate never writes into the working tree.** Run it by
    /// hand after editing the DTO:
    /// `cargo test --lib regenerate_the_ruler_fixture -- --ignored --exact`
    #[test]
    #[ignore]
    fn regenerate_the_ruler_fixture() {
        let path = repo_path("ruler-check.amdr");
        // ⚠ A fresh file. `amdr_write` rewrites the tables but OPENS what is
        // there, so regenerating over a stale database would keep whatever the
        // old one held in tables this writer does not touch.
        let _ = std::fs::remove_file(&path);
        amdr_write(path.display().to_string(), dto().to_string()).expect("the sheet writes");
    }

    #[test]
    fn the_committed_ruler_sheet_opens_through_the_real_reader() {
        let path = repo_path("ruler-check.amdr");
        assert!(
            path.exists(),
            "fixtures/ruler-check.amdr is committed — it is the file a drafter opens"
        );

        // ⚠⚠ **This is the assertion that was missing.** `amdr_read` is what
        // `OPEN` calls; a fixture it cannot read is a fixture nobody can print.
        let json = amdr_read(path.display().to_string())
            .expect("the ruler sheet reads")
            .expect("the ruler sheet is not empty");
        let back: serde_json::Value = serde_json::from_str(&json).expect("the reader returns JSON");

        assert_eq!(back["name"], serde_json::json!("Ruler check"));

        // The sheet itself: Letter PORTRAIT, and the 22 marks that carry the
        // three reference lengths. A database that opened but held an empty
        // layout would pass a bare "it reads" check and print blank paper.
        let layout = &back["layouts"][0];
        assert_eq!(layout["paper"]["width"], serde_json::json!(8.5));
        assert_eq!(layout["paper"]["height"], serde_json::json!(11));
        assert_eq!(
            layout["entities"].as_array().map(|a| a.len()),
            Some(22),
            "the three references and their labels survive the round trip"
        );
    }

    /// ⚠ The two committed files must describe the SAME sheet.
    ///
    /// Without this, editing the DTO leaves the TypeScript geometry test
    /// measuring one drawing while the app opens another — and both stay green.
    #[test]
    fn the_committed_database_agrees_with_the_committed_dto() {
        let json = amdr_read(repo_path("ruler-check.amdr").display().to_string())
            .expect("the ruler sheet reads")
            .expect("the ruler sheet is not empty");
        let back: serde_json::Value = serde_json::from_str(&json).expect("the reader returns JSON");
        let source = dto();

        assert_eq!(back["name"], source["name"]);
        assert_eq!(back["units"], source["units"]);
        assert_eq!(back["ltscale"], source["ltscale"]);
        assert_eq!(back["annotationScale"], source["annotationScale"]);
        // ⚠ The LAYOUT is compared WHOLE, because it holds every mark on the
        // sheet — the paper, the three references and the labels beside them.
        // Comparing counts would pass over a reference that changed length,
        // which is the one fault this sheet exists to detect.
        assert_eq!(back["layouts"], source["layouts"]);
        assert_eq!(back["layers"], source["layers"]);
    }
}

pub mod ambd;
pub use ambd::*;

/// The macOS / Windows half of `font_for` and `fonts_available` — see its header.
#[cfg(not(target_os = "linux"))]
mod system_fonts;

/// A family the OS keeps for itself: a name starting with `.`.
///
/// ⚠⚠ **Applied on EVERY platform's list.** macOS ships ~90 of them in
/// `/System/Library/Fonts` (`.SF NS`, `.New York`, `.LastResort`, the `… UI`
/// variants); Font Book hides them and **WKWebView refuses a `.`-prefixed name in
/// CSS `font-family`**, so offering one would let a drafter pick a face the canvas
/// draws as the fallback while the plot embeds the real one. Redline found it
/// first (`amalgative_redline@02438cd6`). On Linux `fc-list` rarely lists one, and
/// the filter there is cheap and keeps the three platforms answering alike.
pub(crate) fn is_private_family(family: &str) -> bool {
    family.starts_with('.')
}

/// A font FILE for a family, so a plot can embed the lettering the screen shows.
///
/// ⚠⚠ **TWO RESOLVERS, ONE CONTRACT** (owner's ruling, 2026-09-30). On LINUX
/// this asks fontconfig (`fc-match`), because WebKitGTK resolves the canvas
/// through fontconfig and matching it is what keeps plot == screen. On macOS and
/// Windows there is no fontconfig — this used to answer `None` there, so every
/// Mac plot fell back to the standard faces — and `system_fonts` reads the OS's
/// installed set instead, the one the webview draws from. Both take a CSS stack,
/// walk it in order, and return the family actually used beside the bytes.
///
/// ⚠ **The bytes are ONE FACE on macOS and Windows** even when the file is a
/// `.ttc` collection — see `system_fonts::single_face`. ⛔ The Linux path still
/// returns the whole file, so a Linux family that ships as a collection (Noto
/// CJK) still falls back; that path is deliberately untouched here.
///
/// ⚠⚠ **`fc-match` ALWAYS ANSWERS, and that is the trap.** Asked for a family
/// that is not installed it returns the system default without a word — measured
/// on this machine: `"Nonexistent Font Name"` and the CAD face `"romans"` both
/// come back as Noto Sans. **A caller that trusted it would embed the wrong font,
/// plot the drawing in it, and report success**, which is the shape of check that
/// can only answer yes.
///
/// So the MATCHED family is returned beside the requested one and the caller
/// compares them. It is not a failure when they differ — `Arial` resolves to
/// `Liberation Sans`, which is metric-compatible and is exactly what the SCREEN
/// draws, since the canvas resolves through the same fontconfig. Embedding it is
/// what makes the PDF agree with the screen. **It is a thing to SAY, not a thing
/// to refuse**, which is §13.2's lossy-degradation rule.
///
/// ⚠ **This is not a general file reader, deliberately.** It returns the BYTES of
/// a path the BACKEND chose (fontconfig, or the OS's font set), so the frontend
/// never names a file to read. A `read_font(path)` would be one prompt-injection
/// away from reading anything.
#[derive(serde::Serialize)]
pub struct FontMatch {
    /// The family actually resolved to.
    pub matched: String,
    /// Where it came from, for the report and for diagnosis.
    pub path: String,
    /// The face, base64 — `fontkit` needs the whole face to subset it.
    pub base64: String,
}

/// `font_for` on macOS and Windows. ⚠ `async` + `spawn_blocking` because the
/// first call loads every installed face, and a sync command runs on the main
/// thread — the window would freeze for it.
#[cfg(not(target_os = "linux"))]
#[tauri::command]
pub async fn font_for(family: String, bold: bool, italic: bool) -> Result<Option<FontMatch>, String> {
    tauri::async_runtime::spawn_blocking(move || system_fonts::font_for(&family, bold, italic))
        .await
        .map_err(|e| format!("Finding the font failed: {e}"))
}

#[cfg(target_os = "linux")]
#[tauri::command]
pub fn font_for(family: String, bold: bool, italic: bool) -> Result<Option<FontMatch>, String> {
    // ⚠ A blank family is "no opinion", not a lookup: fontconfig would answer
    // with the system default and the caller would embed it for every style.
    if family.trim().is_empty() {
        return Ok(None);
    }
    // ⚠⚠ **A TEXT STYLE'S FONT IS A CSS FONT STACK, and the QUOTES break
    // fontconfig.** Draft's shipped `Standard` style is
    // `"Helvetica Neue", Helvetica, Arial, sans-serif` — a browser value,
    // because the SCREEN is a canvas.
    //
    // fontconfig parses a comma list and honours its order, skipping families it
    // does not have — measured: `NoSuchFont,Arial` gives Liberation Sans and
    // `Helvetica,Arial` gives Nimbus Sans. **But a QUOTED name never matches**:
    // `"Liberation Sans",Helvetica` returns Nimbus Sans where the same pattern
    // unquoted returns Liberation Sans. An office whose style names
    // `"Frutiger", Arial` would plot in Arial with the font installed and
    // nothing said.
    //
    // So the quotes come off and the list is handed over intact, which is what
    // makes the plot pick the face the browser picked.
    let mut pattern = family.trim().replace(['"', '\''], "");
    if bold {
        pattern.push_str(":bold");
    }
    if italic {
        pattern.push_str(":italic");
    }

    let out = match std::process::Command::new("fc-match")
        .arg("-f")
        .arg("%{family}\n%{file}")
        .arg(&pattern)
        .output()
    {
        Ok(o) => o,
        // ⚠ No fontconfig — a perfectly ordinary state on a machine without one,
        // and the caller falls back to the standard PDF faces. NOT an error.
        Err(_) => return Ok(None),
    };
    if !out.status.success() {
        return Ok(None);
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut lines = text.split('\n');
    let matched = lines.next().unwrap_or("").trim().to_string();
    let path = lines.next().unwrap_or("").trim().to_string();
    if matched.is_empty() || path.is_empty() {
        return Ok(None);
    }
    // ⚠⚠ `%{family}` can be a COMMA-SEPARATED list of the face's names
    // ("Liberation Sans,Liberation Sans Narrow"). The first is the one asked
    // about; comparing the whole string would report a substitution on a match.
    let matched = matched
        .split(',')
        .next()
        .unwrap_or(&matched)
        .trim()
        .to_string();

    let bytes = match std::fs::read(&path) {
        Ok(b) => b,
        Err(_) => return Ok(None),
    };
    Ok(Some(FontMatch {
        matched,
        path,
        base64: base64_encode(&bytes),
    }))
}

/// Every font FAMILY installed on this machine, for the text-style picker.
///
/// ⚠⚠ **A sibling of `font_for`, deliberately** — same tool, same quoting rule,
/// same "absent fontconfig is an ANSWER not an error" contract. `font_for`
/// resolves one CSS stack to a face for embedding; this is the other half, and
/// without it a drafter can only get a font by naming one they already know is
/// there.
///
/// ⚠ `%{family}` can be a COMMA-SEPARATED list of a face's names
/// ("Liberation Sans,Liberation Sans Narrow"). Only the first is taken, for the
/// same reason `font_for` takes it: the rest are aliases of the same family and
/// listing them would offer a drafter four spellings of one font.
///
/// ⚠ Deduplicated and sorted. Every STYLE of a family is its own `fc-list` row,
/// so a machine with one font in four weights answers four times.
///
/// ⛔ An empty list is a legitimate answer — a Linux machine with no fontconfig.
/// The caller must render a picker that copes with it rather than treating it as
/// a failure; `font_for` set that precedent and the two must not disagree about
/// what "no fontconfig" means. ⚠ It is NO LONGER what macOS and Windows answer:
/// those read the OS's font set (`system_fonts`), and before that they answered
/// empty on every build.
///
/// ⚠ The OS's private `.` families are dropped here too — `is_private_family`.
#[cfg(not(target_os = "linux"))]
#[tauri::command]
pub async fn fonts_available() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(system_fonts::families)
        .await
        .map_err(|e| format!("Listing the computer's fonts failed: {e}"))
}

#[cfg(target_os = "linux")]
#[tauri::command]
pub fn fonts_available() -> Result<Vec<String>, String> {
    let out = match std::process::Command::new("fc-list")
        .arg("-f")
        .arg("%{family}\n")
        .output()
    {
        Ok(o) => o,
        Err(_) => return Ok(Vec::new()),
    };
    if !out.status.success() {
        return Ok(Vec::new());
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut families: Vec<String> = text
        .split('\n')
        .filter_map(|line| {
            let first = line.split(',').next().unwrap_or("").trim();
            if first.is_empty() || is_private_family(first) {
                None
            } else {
                Some(first.to_string())
            }
        })
        .collect();
    // ⚠ Case-insensitive ordering, because a picker sorted by byte value puts
    // every lower-case family after every upper-case one.
    families.sort_by_key(|f| f.to_lowercase());
    families.dedup();
    Ok(families)
}


/// Base64, because a font crosses the IPC boundary as text.
fn base64_encode(bytes: &[u8]) -> String {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/**
 * ⚠⚠ **THE NAMES SHOUT ON PURPOSE, and the allow is SCOPED to this module.**
 * `a_DIRECTORY_reveals_itself_rather_than_its_parent` puts the subject of the
 * test in the reader's eye, which is this repository's house style everywhere
 * else too.
 *
 * ⚠ **Crate-wide would hide the next genuinely wrong name.** A warning floor is
 * a tolerance, and a tolerance is a decision not to see — so it is zero
 * warnings, silenced where the exception actually is.
 */
#[allow(non_snake_case)]
#[cfg(test)]
mod font_tests {
    use super::*;

    // ⚠⚠ **The fontconfig tests below are LINUX-ONLY now, and that is not a
    // loss of coverage on a Mac — it is the end of a false one.** Homebrew's
    // fontconfig on this Mac's shell `PATH` made them pass here, while the
    // shipped Mac app — which cannot count on Homebrew, and does not ship
    // fontconfig — listed nothing (the owner's report, 2026-09-30). macOS and
    // Windows are `system_fonts`' tests.

    #[test]
    fn a_dot_family_is_the_os_s_own() {
        assert!(is_private_family(".SF NS"));
        assert!(is_private_family(".LastResort"));
        assert!(!is_private_family("Helvetica"));
        assert!(!is_private_family("Arial.Narrow"), "only a LEADING dot marks it");
    }

    /// ⚠ Skipped rather than failed where there is no fontconfig — the same
    /// contract `font_for`'s own tests keep, and the same reason: a machine
    /// without `fc-list` is an ordinary machine, not a broken one.
    #[cfg(target_os = "linux")]
    #[test]
    fn fonts_available_lists_real_families_or_nothing() {
        let list = fonts_available().expect("fonts_available must not error");
        if list.is_empty() {
            eprintln!("no fontconfig on this machine — nothing to assert");
            return;
        }
        // ⚠ The vacuity guard. Every assertion below is about the CONTENTS, and an
        // empty list satisfies all of them.
        assert!(list.len() > 3, "implausibly few families: {}", list.len());

        // ⛔ No blanks and no alias lists: a row like "Liberation Sans,Liberation
        // Sans Narrow" must have been cut at the comma, or a picker offers a
        // drafter four spellings of one font.
        for f in &list {
            assert!(!f.trim().is_empty(), "a blank family reached the list");
            assert!(!f.contains(','), "an alias list was not cut: {f:?}");
            // ⛔ The OS's private families, on this platform's list too.
            assert!(!is_private_family(f), "a private family is offered: {f:?}");
        }

        // ⛔ Deduplicated. Every STYLE of a family is its own `fc-list` row, so a
        // machine with one font in four weights would answer four times.
        let mut sorted = list.clone();
        sorted.dedup();
        assert_eq!(sorted.len(), list.len(), "the list carries duplicates");

        // ⚠ Case-insensitively ordered — byte order puts every lower-case family
        // after every upper-case one, which reads as a broken picker.
        let mut expected: Vec<String> = list.clone();
        expected.sort_by_key(|f| f.to_lowercase());
        assert_eq!(expected, list, "the list is not in case-insensitive order");
    }

    /// ⚠⚠ The two halves must AGREE about what "no fontconfig" means. `font_for`
    /// answers `None` and this answers an empty list; neither is an error, and a
    /// picker that treated one as a failure would show an error on a machine whose
    /// fallback stack is working perfectly.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_family_this_machine_lists_can_also_be_RESOLVED() {
        let list = fonts_available().expect("fonts_available must not error");
        let Some(first) = list.first() else {
            eprintln!("no fontconfig on this machine — nothing to assert");
            return;
        };
        let found = font_for(first.clone(), false, false).expect("font_for must not error");
        assert!(found.is_some(), "a listed family did not resolve: {first:?}");
    }

    #[test]
    fn base64_matches_the_known_vectors() {
        // ⚠ The padding cases are the whole of this encoder's risk, so all three
        // remainders are pinned rather than "it round-trips".
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foob"), "Zm9vYg==");
        assert_eq!(base64_encode(b"fooba"), "Zm9vYmE=");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn base64_handles_bytes_a_font_actually_contains() {
        // ⚠ A TTF is binary: high bytes and zeros, which a naive `as char` cast
        // would mangle where ASCII text would sail through.
        assert_eq!(base64_encode(&[0x00, 0xFF, 0x80]), "AP+A");
        assert_eq!(base64_encode(&[0xFF; 3]), "////");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn an_empty_family_is_no_opinion_rather_than_a_lookup() {
        // fontconfig would answer the system default, and every style in the
        // drawing would embed it.
        assert!(font_for("".into(), false, false).unwrap().is_none());
        assert!(font_for("   ".into(), false, false).unwrap().is_none());
    }

    /// ⚠⚠ The trap this command exists to contain, pinned against the real
    /// `fc-match` when there is one. Skipped rather than failed where there is
    /// not — a machine with no fontconfig is an ordinary state, and the command
    /// answers `None` there, which the test above already covers.
    /// ⚠⚠ The quote trap, pinned against real fontconfig where there is one.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_quoted_family_in_a_css_stack_still_matches() {
        // `"Liberation Sans",Helvetica` returns Nimbus Sans if the quotes reach
        // fontconfig, and Liberation Sans once they are stripped. If neither
        // family is installed the test has nothing to say and stops.
        let Ok(Some(bare)) = font_for("Liberation Sans".into(), false, false) else {
            return;
        };
        if !bare.matched.eq_ignore_ascii_case("Liberation Sans") {
            return; // not installed on this machine
        }
        let quoted = font_for("\"Liberation Sans\",Helvetica".into(), false, false)
            .unwrap()
            .expect("a stack resolves to something");
        assert_eq!(
            quoted.matched, bare.matched,
            "the quotes reached fontconfig and the first family was skipped"
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_css_stack_honours_its_ORDER() {
        // The other half: the list must be handed over whole, not split and
        // asked one at a time in some order of our own.
        let (Ok(Some(a)), Ok(Some(b))) = (
            font_for("Arial,Helvetica".into(), false, false),
            font_for("Helvetica,Arial".into(), false, false),
        ) else {
            return;
        };
        if a.matched.eq_ignore_ascii_case(&b.matched) {
            return; // this machine resolves both to the same face
        }
        assert_ne!(a.matched, b.matched, "order in a font stack must matter");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn fc_match_answers_for_a_family_that_does_not_exist() {
        let Ok(Some(hit)) = font_for("Nonexistent Font Name ZZZ".into(), false, false) else {
            return; // no fontconfig on this machine
        };
        // It returned a font. The POINT is that it is not the one asked for, and
        // that the caller can see so.
        assert!(!hit.matched.is_empty());
        assert!(
            !hit.matched.eq_ignore_ascii_case("Nonexistent Font Name ZZZ"),
            "fc-match claimed to have found a font that does not exist"
        );
        assert!(!hit.base64.is_empty(), "a match must carry the file");
    }
}

/// The argv that shows `path` in the platform's file manager.
///
/// **Pure, so the DECISION is testable without launching anything.** The spawn
/// in `reveal_path` is three lines around this; everything that could be wrong
/// — a relative path, a flag-shaped path, the wrong platform's arguments — is
/// decided here where a test can see it.
///
/// ⚠⚠ **Deliberately no `tauri-plugin-opener`**, for the reason
/// `license_open_external` already writes down: `std::process` avoids adding a
/// dependency AND a capability. This command needs no new permission at all —
/// it is an application command, not a plugin's.
///
/// ⚠ **On Linux the file is NOT selected**, only its folder is opened. Selecting
/// it needs the `org.freedesktop.FileManager1` D-Bus interface, which not every
/// desktop implements; opening the folder works everywhere. macOS (`open -R`)
/// and Windows (`explorer /select,`) do select it. That asymmetry is real and
/// `file.reveal` says "folder" rather than promising a selection.
pub fn reveal_argv(path: &str) -> Result<Vec<String>, String> {
    let p = std::path::Path::new(path);

    // ⚠ ABSOLUTE only. A relative path resolves against the process's working
    // directory, which is not the drafter's — and it is the shape a `-flag`
    // string would take if one ever reached here.
    if !p.is_absolute() {
        return Err("refusing to reveal a path that is not absolute".into());
    }
    // ⚠ Checked before spawning rather than letting the file manager report it:
    // an unsaved drawing has no file, and opening a window onto nothing is a
    // worse answer than saying so.
    if !p.exists() {
        return Err(format!("there is no file at {path}"));
    }

    if cfg!(target_os = "macos") {
        return Ok(vec!["open".into(), "-R".into(), path.to_string()]);
    }
    if cfg!(target_os = "windows") {
        // ⚠ `/select,` is ONE argument with the path glued to it — a space after
        // the comma opens My Documents instead, silently.
        return Ok(vec!["explorer".into(), format!("/select,{path}")]);
    }
    // Linux and the rest: the containing folder.
    let dir = if p.is_dir() {
        p
    } else {
        p.parent()
            .ok_or_else(|| format!("{path} has no containing folder"))?
    };
    Ok(vec!["xdg-open".into(), dir.to_string_lossy().into_owned()])
}

/// Show a saved drawing in the file manager.
#[tauri::command]
pub fn reveal_path(path: String) -> Result<(), String> {
    let argv = reveal_argv(&path)?;
    std::process::Command::new(&argv[0])
        .args(&argv[1..])
        .spawn()
        .map(|_| ())
        .map_err(|e| reveal_spawn_error(&argv, &e))
}

/// The prefix `reveal_path` answers with when `xdg-open` is not installed,
/// followed by the folder it would have opened. `revealPath` in
/// `src/ipc/commands.ts` turns it into a sentence in the drafter's language.
pub const REVEAL_TOOL_MISSING: &str = "reveal-tool-missing:";

/// What a failed spawn of the reveal argv says.
///
/// ⚠⚠ **`xdg-open` is only RECOMMENDED by the `.deb` and `.rpm`** (xdg-utils,
/// 2026-10-19), so a minimal system can lack it, and the spawn then failed with
/// the OS's `No such file or directory (os error 2)` — true, and about nothing
/// the drafter can see. Printing already says "is CUPS installed?" for `lp`.
/// This names the missing program and hands back the folder, so the drafter can
/// open it by hand. Any other failure keeps the OS's words.
pub fn reveal_spawn_error(argv: &[String], e: &std::io::Error) -> String {
    if e.kind() == std::io::ErrorKind::NotFound && argv.first().map(String::as_str) == Some("xdg-open") {
        return format!("{REVEAL_TOOL_MISSING}{}", argv.get(1).map(String::as_str).unwrap_or(""));
    }
    e.to_string()
}

/**
 * ⚠⚠ **THE NAMES SHOUT ON PURPOSE, and the allow is SCOPED to this module.**
 * `a_DIRECTORY_reveals_itself_rather_than_its_parent` puts the subject of the
 * test in the reader's eye, which is this repository's house style everywhere
 * else too.
 *
 * ⚠ **Crate-wide would hide the next genuinely wrong name.** A warning floor is
 * a tolerance, and a tolerance is a decision not to see — so it is zero
 * warnings, silenced where the exception actually is.
 */
#[allow(non_snake_case)]
#[cfg(test)]
mod reveal_tests {
    use super::reveal_argv;

    #[test]
    fn a_relative_path_is_REFUSED_before_anything_spawns() {
        let err = reveal_argv("drawings/site.amdr").unwrap_err();
        assert!(err.contains("absolute"), "got: {err}");
    }

    #[test]
    fn a_path_that_does_not_exist_is_refused() {
        let err = reveal_argv("/nonexistent-zzz/site.amdr").unwrap_err();
        assert!(err.contains("no file at"), "got: {err}");
    }

    #[test]
    fn a_flag_shaped_argument_cannot_reach_the_process() {
        // ⚠ It takes BOTH gates, which breaking each one separately showed:
        // `--version` and `-R` are relative, so `is_absolute` stops them — but
        // `/select,C:\` IS absolute on Linux and only `exists()` refuses it.
        for hostile in ["--version", "-R", "/select,C:\\"] {
            assert!(reveal_argv(hostile).is_err(), "{hostile} was not refused");
        }
    }

    #[test]
    fn a_real_file_yields_its_CONTAINING_FOLDER_on_linux() {
        // The positive control — without it every assertion above passes on a
        // function that refuses everything.
        let dir = std::env::temp_dir().join("amdr-reveal-test");
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("site.amdr");
        std::fs::write(&file, b"x").unwrap();

        let argv = reveal_argv(file.to_str().unwrap()).expect("a real file must be revealable");
        // `open -R <file>` is 3; `xdg-open <dir>` and `explorer /select,<file>` are 2.
        assert_eq!(argv.len(), if cfg!(target_os = "macos") { 3 } else { 2 });
        if cfg!(target_os = "linux") {
            assert_eq!(argv[0], "xdg-open");
            // The FOLDER, not the file — the documented Linux limit.
            assert_eq!(argv[1], dir.to_string_lossy());
        }
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_DIRECTORY_reveals_itself_rather_than_its_parent() {
        let dir = std::env::temp_dir().join("amdr-reveal-dir-test");
        std::fs::create_dir_all(&dir).unwrap();
        let argv = reveal_argv(dir.to_str().unwrap()).unwrap();
        if cfg!(target_os = "linux") {
            assert_eq!(argv[1], dir.to_string_lossy());
        }
        std::fs::remove_dir_all(&dir).ok();
    }

    /// ⛔ xdg-utils is only RECOMMENDED by the packages, so `xdg-open` can be
    /// missing; the answer names it and carries the folder, for the sentence.
    #[test]
    fn a_MISSING_xdg_open_is_named_with_the_folder() {
        use super::{reveal_spawn_error, REVEAL_TOOL_MISSING};
        let argv = vec!["xdg-open".to_string(), "/home/me/plans".to_string()];
        let missing = std::io::Error::from(std::io::ErrorKind::NotFound);
        assert_eq!(reveal_spawn_error(&argv, &missing), format!("{REVEAL_TOOL_MISSING}/home/me/plans"));
        // Any other failure, or another program, keeps the OS's own words.
        let denied = std::io::Error::from(std::io::ErrorKind::PermissionDenied);
        assert!(!reveal_spawn_error(&argv, &denied).starts_with(REVEAL_TOOL_MISSING));
        let explorer = vec!["explorer".to_string(), "/select,C:\\x".to_string()];
        assert!(!reveal_spawn_error(&explorer, &missing).starts_with(REVEAL_TOOL_MISSING));
    }

    /// ✅ The error a real spawn of a program that is not installed returns is
    /// the `NotFound` the rule above keys on — measured, not assumed.
    #[test]
    fn spawning_a_program_that_is_not_installed_is_NotFound() {
        let e = std::process::Command::new("amdr-no-such-program-zzz").spawn().unwrap_err();
        assert_eq!(e.kind(), std::io::ErrorKind::NotFound);
    }
}


/// ⛔⛔ **TWO WRITERS, ONE FORMAT — the desktop's half of the cross-read (WEB_SCOPE W2).**
///
/// Since W2 the browser build writes `.amdr` itself, in TypeScript
/// (`src/io/amdrSqlite.ts`), because a browser has no Rust. A drawing saved in
/// either build must open identically in the other, and **the proof reads FILES
/// the other side wrote**: `fixtures/amdr-cross/browser-written.amdr` was written
/// by the TypeScript writer from `input.json`, and here the DESKTOP reader must
/// make of it exactly what it makes of its own file written from that input.
///
/// The other direction — this writer's `desktop-written.amdr` through the
/// browser's reader and OPEN — is `src/io/amdrCrossRead.test.ts` and
/// `src/io/openCarriesEveryField.test.ts`.
///
/// ⚠ Committed fixtures are only ever READ through a temp COPY: `amdr_read`
/// runs `ensure_schema`, which switches a rollback-mode file to WAL — reading
/// the committed browser file in place would rewrite it.
#[cfg(test)]
mod amdr_cross_read_tests {
    use super::*;

    fn cross(leaf: &str) -> std::path::PathBuf {
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("src-tauri has a parent")
            .join("fixtures")
            .join("amdr-cross")
            .join(leaf)
    }

    fn tmp(tag: &str) -> String {
        format!(
            "{}/amdr-cross-{}-{}.amdr",
            std::env::temp_dir().display(),
            tag,
            std::process::id()
        )
    }

    fn scrub(path: &str) {
        for suffix in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{path}{suffix}"));
        }
    }

    /// `input.json`'s two halves, as the strings the frontend would send.
    fn input() -> (String, String) {
        let raw = std::fs::read_to_string(cross("input.json")).expect("input.json is committed");
        let v: serde_json::Value = serde_json::from_str(&raw).expect("input.json is JSON");
        (v["doc"].to_string(), v["versions"].to_string())
    }

    /// A fresh file written by THIS writer from the committed input.
    fn written_here(tag: &str) -> String {
        let path = tmp(tag);
        scrub(&path);
        let (doc, versions) = input();
        amdr_write(path.clone(), doc).expect("the input writes");
        amdr_append_versions(path.clone(), versions).expect("the log appends");
        path
    }

    /// A committed fixture, copied so reading it cannot change it.
    fn copy_of(leaf: &str, tag: &str) -> String {
        let path = tmp(tag);
        scrub(&path);
        std::fs::copy(cross(leaf), &path).expect("the fixture is committed");
        path
    }

    fn read_both(path: &str) -> (serde_json::Value, serde_json::Value) {
        let doc = amdr_read(path.to_string()).expect("reads").expect("not empty");
        let log = amdr_read_versions(path.to_string()).expect("reads").expect("has a log");
        (
            serde_json::from_str(&doc).expect("the reader returns JSON"),
            serde_json::from_str(&log).expect("the log reader returns JSON"),
        )
    }

    /// The schema SQLite recorded, whitespace-normalised.
    fn schema(path: &str) -> Vec<String> {
        let conn = Connection::open(path).unwrap();
        let mut stmt = conn
            .prepare("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name")
            .unwrap();
        let rows = stmt
            .query_map([], |r| {
                let sql: Option<String> = r.get(3)?;
                Ok(format!(
                    "{} {} {} {}",
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    sql.unwrap_or_default().split_whitespace().collect::<Vec<_>>().join(" ")
                ))
            })
            .unwrap();
        rows.map(|r| r.unwrap()).collect()
    }

    /// Rebuild `fixtures/amdr-cross/desktop-written.amdr` from `input.json`.
    ///
    /// ⚠ **Ignored, so the gate never writes into the working tree.** Run it
    /// AFTER the TypeScript half (`AMDR_CROSS_WRITE=1 npx vitest run
    /// src/io/openCarriesEveryField.test.ts`), which rewrites the input:
    /// `cargo test --lib regenerate_the_cross_read_fixture -- --ignored` (NOT `--exact`:
    /// that needs the full `commands::amdr_cross_read_tests::` path and runs nothing).
    /// ⚠ Run in the `amdr-build` container, the file lands owned by a sub-uid:
    /// `podman unshare chown 0:0 fixtures/amdr-cross/desktop-written.amdr`.
    #[test]
    #[ignore]
    fn regenerate_the_cross_read_fixture() {
        let fresh = written_here("regen");
        // Every connection above is closed, so the WAL is checkpointed into the
        // file and gone — the copy is the whole drawing.
        std::fs::copy(&fresh, cross("desktop-written.amdr")).expect("the fixture writes");
        scrub(&fresh);
    }

    #[test]
    fn browser_written_amdr_reads_as_the_desktop_reads_it() {
        let browser = copy_of("browser-written.amdr", "browser");
        let own = written_here("own");
        let (bd, bv) = read_both(&browser);
        let (od, ov) = read_both(&own);

        // ⚠ Non-vacuity: the input really has a drawing and a log in it.
        assert!(od["layers"].as_array().map_or(0, |a| a.len()) > 1, "the input has no layers");
        assert!(od["entities"].as_array().map_or(0, |a| a.len()) > 0, "the input has no entities");
        assert!(ov["deltas"].as_array().map_or(0, |a| a.len()) > 0, "the input has no log");

        // Key by key first, so a failure NAMES what the browser file lost.
        for (key, want) in od.as_object().expect("an object") {
            assert_eq!(&bd[key], want, "field `{key}` differs in the browser-written file");
        }
        assert_eq!(bd, od, "the browser-written drawing reads differently");
        for key in ["deltas", "marks", "snapshots", "branches", "shared", "current"] {
            assert_eq!(bv[key], ov[key], "version `{key}` differs in the browser-written file");
        }
        assert_eq!(schema(&browser), schema(&own), "the browser writer made a different schema");
        scrub(&browser);
        scrub(&own);
    }

    /// ⛔⛔ **Every layer field the frontend wrote comes back out of THIS writer.**
    ///
    /// Generic over the INPUT's own keys rather than a list here: the TypeScript
    /// side (`layerFieldsSurvive.test.ts`) enumerates `Layer` from its source and
    /// fails unless `input.json` populates every field, so this covers the type
    /// without a second list to forget a field in.
    #[test]
    fn every_layer_field_survives_the_desktop_round_trip() {
        let own = written_here("layers");
        let (doc, _) = read_both(&own);
        let raw = std::fs::read_to_string(cross("input.json")).unwrap();
        let input: serde_json::Value = serde_json::from_str(&raw).unwrap();
        let wrote = input["doc"]["layers"].as_array().expect("the input has layers");
        let back = doc["layers"].as_array().expect("layers came back");
        assert_eq!(back.len(), wrote.len(), "a layer was lost");
        let mut extras_seen = 0;
        for w in wrote {
            let id = w["id"].as_str().unwrap();
            let b = back.iter().find(|b| b["id"] == w["id"]).expect("the layer came back");
            for (key, value) in w.as_object().unwrap() {
                assert_eq!(&b[key], value, "layer `{id}` lost field `{key}` through the desktop writer");
                extras_seen += usize::from(!LAYER_COLUMNS.contains(&key.as_str()));
            }
        }
        assert!(extras_seen >= 3, "the input has no non-column layer fields — this proves nothing");
        assert!(doc.get(LAYER_EXTRAS).is_none(), "the storage key leaked into the document");
        scrub(&own);
    }

    /// ⚠ **Additive means an OLD file still opens unchanged**: a blob with no
    /// `layerExtras` reads its layers from the columns exactly as before.
    #[test]
    fn a_file_with_no_layer_extras_reads_as_it_always_did() {
        let path = tmp("no-extras");
        scrub(&path);
        let doc = serde_json::json!({
            "version": 2, "name": "Old", "handleSeq": 1, "activeLayerId": "0",
            "layers": [{ "id": "0", "name": "0", "color": "#fff", "lineweight": 0.25,
                         "linetype": "Continuous", "on": true, "frozen": false,
                         "locked": false, "plot": true }],
            "entities": []
        });
        amdr_write(path.clone(), doc.to_string()).unwrap();
        let conn = Connection::open(&path).unwrap();
        let blob: String = conn
            .query_row("SELECT value FROM document WHERE key = 'doc'", [], |r| r.get(0))
            .unwrap();
        drop(conn);
        assert!(!blob.contains(LAYER_EXTRAS), "plain layers must write no new key");
        let back: serde_json::Value =
            serde_json::from_str(&amdr_read(path.clone()).unwrap().unwrap()).unwrap();
        assert_eq!(back["layers"], doc["layers"]);
        scrub(&path);
    }

    #[test]
    fn the_committed_desktop_fixture_is_what_this_writer_writes() {
        // ⚠ If this fails, the Rust writer changed: regenerate BOTH halves (see
        // `regenerate_the_cross_read_fixture`), or the TypeScript test goes on
        // proving it can read a file this writer no longer makes.
        let committed = copy_of("desktop-written.amdr", "committed");
        let fresh = written_here("fresh");
        assert_eq!(read_both(&committed), read_both(&fresh), "desktop-written.amdr is stale");
        assert_eq!(schema(&committed), schema(&fresh), "desktop-written.amdr has a stale schema");
        scrub(&committed);
        scrub(&fresh);
    }
}
