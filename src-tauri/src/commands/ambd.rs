use rusqlite::{params, Connection};
use serde_json::{json, Value};

/// `.ambd` schema version understood by this build. Must match `src/bim/io/ambd.ts`.
pub const AMBD_SCHEMA: i64 = 1;

const PHASE3_5_TABLES: [(&str, &str); 9] = [
    ("views", "view"),
    ("filters", "view_filter"),
    ("annotations", "annotation"),
    ("revisions", "revision"),
    ("clouds", "revision_cloud"),
    ("sheets", "sheet"),
    ("titleblocks", "titleblock"),
    ("phases", "phase"),
    ("quantityLinks", "quantity_link"),
];

fn ensure_model_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         CREATE TABLE IF NOT EXISTS model_schema_version (version INTEGER NOT NULL);
         CREATE TABLE IF NOT EXISTS model_document (
             key   TEXT PRIMARY KEY,
             value TEXT
         );
         CREATE TABLE IF NOT EXISTS level (
             id             TEXT PRIMARY KEY,
             name           TEXT NOT NULL,
             elevation      REAL NOT NULL,
             story          INTEGER NOT NULL,
             generates_plan INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS grid (
             id     TEXT PRIMARY KEY,
             name   TEXT NOT NULL,
             data   TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS element_type (
             id       TEXT PRIMARY KEY,
             category TEXT NOT NULL,
             name     TEXT NOT NULL,
             params   TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS element (
             id       TEXT PRIMARY KEY,
             category TEXT NOT NULL,
             type_id  TEXT NOT NULL,
             level_id TEXT NOT NULL,
             params   TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS issue_mute (
             kind    TEXT NOT NULL,
             subject TEXT,
             note    TEXT
         );
         CREATE TABLE IF NOT EXISTS join_override (
             key   TEXT PRIMARY KEY,
             style TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS view (
             id   TEXT PRIMARY KEY,
             data TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS view_filter (
             id   TEXT PRIMARY KEY,
             data TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS annotation (
             id   TEXT PRIMARY KEY,
             data TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS revision (
             id   TEXT PRIMARY KEY,
             data TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS revision_cloud (
             id   TEXT PRIMARY KEY,
             data TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS sheet (
             id   TEXT PRIMARY KEY,
             data TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS titleblock (
             id   TEXT PRIMARY KEY,
             data TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS phase (
             id   TEXT PRIMARY KEY,
             data TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS quantity_link (
             id   TEXT PRIMARY KEY,
             data TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS authored_entity (
             id       TEXT PRIMARY KEY,
             type     TEXT NOT NULL,
             layer_id TEXT NOT NULL,
             data     TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS element_level ON element(level_id);
         CREATE INDEX IF NOT EXISTS element_category ON element(category);
         CREATE INDEX IF NOT EXISTS element_type_idx ON element(type_id);
         CREATE INDEX IF NOT EXISTS authored_entity_layer ON authored_entity(layer_id);",
    )
    .map_err(|e| e.to_string())?;

    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM model_schema_version", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if count == 0 {
        conn.execute(
            "INSERT INTO model_schema_version (version) VALUES (?1)",
            params![AMBD_SCHEMA],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Open (or initialize) an `.ambd` SQLite model; returns its schema version.
#[tauri::command]
pub fn ambd_open(path: String) -> Result<i64, String> {
    let conn = Connection::open(&path).map_err(|e| e.to_string())?;
    ensure_model_schema(&conn)?;
    conn.query_row(
        "SELECT version FROM model_schema_version LIMIT 1",
        [],
        |r| r.get(0),
    )
    .map_err(|e| e.to_string())
}

/// Write a whole `.ambd` document (`ModelDocumentDto` + optional `authoredEntities`) inside one SQLite transaction.
#[tauri::command]
pub fn ambd_write(path: String, doc_json: String) -> Result<(), String> {
    let doc: Value = serde_json::from_str(&doc_json).map_err(|e| format!("bad model json: {e}"))?;

    let mut conn = Connection::open(&path).map_err(|e| e.to_string())?;
    ensure_model_schema(&conn)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let active_view_id = doc["activeViewId"]
        .as_str()
        .map(|s| s.to_string())
        .unwrap_or_default();

    for (key, val) in [
        ("version", doc["version"].to_string()),
        ("name", doc["name"].as_str().unwrap_or("Model").to_string()),
        (
            "clientPrefix",
            doc["clientPrefix"].as_str().unwrap_or("local").to_string(),
        ),
        ("idSequence", doc["idSequence"].to_string()),
        ("project", doc["project"].to_string()),
        ("activeViewId", active_view_id),
    ] {
        tx.execute(
            "INSERT INTO model_document (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = ?2",
            params![key, val],
        )
        .map_err(|e| e.to_string())?;
    }

    if doc.get("spec").map_or(false, |v| !v.is_null()) {
        tx.execute(
            "INSERT INTO model_document (key, value) VALUES ('spec', ?1)
             ON CONFLICT(key) DO UPDATE SET value = ?1",
            params![doc["spec"].to_string()],
        )
        .map_err(|e| e.to_string())?;
    } else {
        tx.execute("DELETE FROM model_document WHERE key = 'spec'", [])
            .map_err(|e| e.to_string())?;
    }

    if doc.get("studios").map_or(false, |v| !v.is_null()) {
        tx.execute(
            "INSERT INTO model_document (key, value) VALUES ('studios', ?1)
             ON CONFLICT(key) DO UPDATE SET value = ?1",
            params![doc["studios"].to_string()],
        )
        .map_err(|e| e.to_string())?;
    } else {
        tx.execute("DELETE FROM model_document WHERE key = 'studios'", [])
            .map_err(|e| e.to_string())?;
    }

    for meta_key in ["designOptionSets", "projectParameters", "customFamilies", "viewTemplates", "federatedLinks", "areaProgramTargets"] {
        if let Some(val) = doc.get(meta_key).filter(|v| v.is_array() && !v.as_array().unwrap().is_empty()) {
            tx.execute(
                "INSERT INTO model_document (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = ?2",
                params![meta_key, val.to_string()],
            )
            .map_err(|e| e.to_string())?;
        } else {
            tx.execute("DELETE FROM model_document WHERE key = ?1", params![meta_key])
                .map_err(|e| e.to_string())?;
        }
    }

    for table in [
        "level",
        "grid",
        "element_type",
        "element",
        "issue_mute",
        "join_override",
        "view",
        "view_filter",
        "annotation",
        "revision",
        "revision_cloud",
        "sheet",
        "titleblock",
        "phase",
        "quantity_link",
        "authored_entity",
    ] {
        tx.execute(&format!("DELETE FROM {table}"), [])
            .map_err(|e| e.to_string())?;
    }

    if let Some(rows) = doc["levels"].as_array() {
        for l in rows {
            tx.execute(
                "INSERT INTO level (id, name, elevation, story, generates_plan)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    l["id"].as_str().unwrap_or_default(),
                    l["name"].as_str().unwrap_or_default(),
                    l["elevation"].as_f64().unwrap_or(0.0),
                    l["story"].as_bool().unwrap_or(true) as i64,
                    l["generatesPlan"].as_bool().unwrap_or(true) as i64,
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    if let Some(rows) = doc["grids"].as_array() {
        for g in rows {
            tx.execute(
                "INSERT INTO grid (id, name, data) VALUES (?1, ?2, ?3)",
                params![
                    g["id"].as_str().unwrap_or_default(),
                    g["name"].as_str().unwrap_or_default(),
                    g.to_string(),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    if let Some(rows) = doc["types"].as_array() {
        for t in rows {
            tx.execute(
                "INSERT INTO element_type (id, category, name, params) VALUES (?1, ?2, ?3, ?4)",
                params![
                    t["id"].as_str().unwrap_or_default(),
                    t["category"].as_str().unwrap_or_default(),
                    t["name"].as_str().unwrap_or_default(),
                    t.to_string(),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    if let Some(rows) = doc["elements"].as_array() {
        for e in rows {
            tx.execute(
                "INSERT INTO element (id, category, type_id, level_id, params)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    e["id"].as_str().unwrap_or_default(),
                    e["category"].as_str().unwrap_or_default(),
                    e["typeId"].as_str().unwrap_or_default(),
                    e["level"].as_str().unwrap_or_default(),
                    e.to_string(),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    if let Some(rows) = doc["mutes"].as_array() {
        for m in rows {
            tx.execute(
                "INSERT INTO issue_mute (kind, subject, note) VALUES (?1, ?2, ?3)",
                params![
                    m["kind"].as_str().unwrap_or_default(),
                    m["subject"].as_str(),
                    m["note"].as_str(),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    if let Some(rows) = doc["joins"].as_array() {
        for j in rows {
            tx.execute(
                "INSERT INTO join_override (key, style) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET style = ?2",
                params![
                    j["key"].as_str().unwrap_or_default(),
                    j["style"].as_str().unwrap_or("mitre"),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    for (field, table) in PHASE3_5_TABLES {
        if let Some(rows) = doc[field].as_array() {
            for (idx, item) in rows.iter().enumerate() {
                if item.is_null() {
                    continue;
                }
                let id = item["id"]
                    .as_str()
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| format!("row:{idx}"));
                tx.execute(
                    &format!("INSERT INTO {table} (id, data) VALUES (?1, ?2)"),
                    params![id, item.to_string()],
                )
                .map_err(|e| e.to_string())?;
            }
        }
    }

    if let Some(rows) = doc["authoredEntities"].as_array() {
        for ent in rows {
            tx.execute(
                "INSERT INTO authored_entity (id, type, layer_id, data)
                 VALUES (?1, ?2, ?3, ?4)",
                params![
                    ent["id"].as_str().unwrap_or_default(),
                    ent["type"].as_str().unwrap_or_default(),
                    ent["layerId"].as_str().unwrap_or("0"),
                    ent.to_string(),
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

/// Read an `.ambd` SQLite model back as a JSON string, or `None` if the file does not exist.
#[tauri::command]
pub fn ambd_read(path: String) -> Result<Option<String>, String> {
    if !std::path::Path::new(&path).exists() {
        return Ok(None);
    }
    let conn = Connection::open(&path).map_err(|e| e.to_string())?;
    ensure_model_schema(&conn)?;

    let mut meta = serde_json::Map::new();
    {
        let mut stmt = conn
            .prepare("SELECT key, value FROM model_document")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?)))
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (k, v) = row.map_err(|e| e.to_string())?;
            if let Some(val) = v {
                meta.insert(k, Value::String(val));
            }
        }
    }

    let str_meta = |k: &str, d: &str| {
        meta.get(k)
            .and_then(|v| v.as_str())
            .unwrap_or(d)
            .to_string()
    };
    let num_meta = |k: &str, d: i64| {
        meta.get(k)
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<i64>().ok())
            .unwrap_or(d)
    };

    let mut levels = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, name, elevation, story, generates_plan FROM level ORDER BY rowid")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(json!({
                    "id": r.get::<_, String>(0)?,
                    "name": r.get::<_, String>(1)?,
                    "elevation": r.get::<_, f64>(2)?,
                    "story": r.get::<_, i64>(3)? != 0,
                    "generatesPlan": r.get::<_, i64>(4)? != 0,
                }))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            levels.push(row.map_err(|e| e.to_string())?);
        }
    }

    let read_json_col = |table: &str, col: &str| -> Result<Vec<Value>, String> {
        let mut out = Vec::new();
        let mut stmt = conn
            .prepare(&format!("SELECT {col} FROM {table} ORDER BY rowid"))
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        for row in rows {
            let raw = row.map_err(|e| e.to_string())?;
            out.push(serde_json::from_str(&raw).unwrap_or(Value::Null));
        }
        Ok(out)
    };

    let grids = read_json_col("grid", "data")?;
    let types = read_json_col("element_type", "params")?;
    let elements = read_json_col("element", "params")?;

    let mut mutes = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT kind, subject, note FROM issue_mute ORDER BY rowid")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(json!({
                    "kind": r.get::<_, String>(0)?,
                    "subject": r.get::<_, Option<String>>(1)?,
                    "note": r.get::<_, Option<String>>(2)?,
                }))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            mutes.push(row.map_err(|e| e.to_string())?);
        }
    }

    let mut joins = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT key, style FROM join_override ORDER BY key")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(json!({
                    "key": r.get::<_, String>(0)?,
                    "style": r.get::<_, String>(1)?,
                }))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            joins.push(row.map_err(|e| e.to_string())?);
        }
    }

    let project: Value = meta
        .get("project")
        .and_then(|v| v.as_str())
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or(Value::Null);

    let active_view_id: Value = match meta.get("activeViewId").and_then(|v| v.as_str()) {
        Some(s) if !s.is_empty() => Value::String(s.to_string()),
        _ => Value::Null,
    };

    let mut root = serde_json::Map::new();
    root.insert("version".into(), json!(num_meta("version", AMBD_SCHEMA)));
    root.insert("name".into(), json!(str_meta("name", "Model")));
    root.insert(
        "clientPrefix".into(),
        json!(str_meta("clientPrefix", "local")),
    );
    root.insert("idSequence".into(), json!(num_meta("idSequence", 0)));
    root.insert("project".into(), project);
    root.insert("levels".into(), Value::Array(levels));
    root.insert("grids".into(), Value::Array(grids));
    root.insert("types".into(), Value::Array(types));
    root.insert("elements".into(), Value::Array(elements));
    root.insert("mutes".into(), Value::Array(mutes));
    root.insert("joins".into(), Value::Array(joins));
    root.insert("activeViewId".into(), active_view_id);
    if let Some(spec_val) = meta
        .get("spec")
        .and_then(|v| v.as_str())
        .and_then(|s| serde_json::from_str::<Value>(s).ok())
        .filter(|v| !v.is_null())
    {
        root.insert("spec".into(), spec_val);
    }
    if let Some(studios_val) = meta
        .get("studios")
        .and_then(|v| v.as_str())
        .and_then(|s| serde_json::from_str::<Value>(s).ok())
        .filter(|v| !v.is_null())
    {
        root.insert("studios".into(), studios_val);
    }
    for meta_key in ["designOptionSets", "projectParameters", "customFamilies", "viewTemplates", "federatedLinks", "areaProgramTargets"] {
        if let Some(val) = meta
            .get(meta_key)
            .and_then(|v| v.as_str())
            .and_then(|s| serde_json::from_str::<Value>(s).ok())
            .filter(|v| !v.is_null())
        {
            root.insert(meta_key.into(), val);
        }
    }

    for (field, table) in PHASE3_5_TABLES {
        root.insert(field.into(), Value::Array(read_json_col(table, "data")?));
    }

    let authored = read_json_col("authored_entity", "data")?;
    if !authored.is_empty() {
        root.insert("authoredEntities".into(), Value::Array(authored));
    }

    Ok(Some(Value::Object(root).to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp_ambd(tag: &str) -> PathBuf {
        let mut p = std::env::temp_dir();
        p.push(format!("amalgative-draft-ambd-{tag}-{}.ambd", std::process::id()));
        let _ = std::fs::remove_file(&p);
        p
    }

    #[test]
    fn round_trips_all_phase3_5_tables_and_authored_entities() {
        let path = temp_ambd("full");
        let path_str = path.to_string_lossy().to_string();
        assert_eq!(ambd_open(path_str.clone()).unwrap(), AMBD_SCHEMA);

        let doc = json!({
            "version": 1,
            "name": "Tower",
            "clientPrefix": "bim",
            "idSequence": 42,
            "project": { "name": "Tower A", "number": "2026-01" },
            "levels": [
                { "id": "L1", "name": "Level 1", "elevation": 0.0, "story": true, "generatesPlan": true }
            ],
            "grids": [
                { "id": "G1", "name": "A", "start": { "x": 0, "y": 0 }, "end": { "x": 0, "y": 5000 } }
            ],
            "types": [
                { "id": "WT1", "category": "wall", "name": "200mm", "parameters": [], "values": { "thickness": 200 } }
            ],
            "elements": [
                { "id": "W1", "category": "wall", "typeId": "WT1", "level": "L1", "parameters": {} }
            ],
            "mutes": [
                { "kind": "joinUnresolved", "subject": "j1", "note": "intentional" }
            ],
            "joins": [
                { "key": "j1", "style": "butt" }
            ],
            "views": [
                { "id": "V1", "type": "plan", "name": "L1 Plan", "scale": 100 }
            ],
            "filters": [
                { "id": "F1", "name": "Fire Walls", "rules": [] }
            ],
            "activeViewId": "V1",
            "annotations": [
                { "id": "A1", "viewId": "V1", "kind": "tag" }
            ],
            "revisions": [
                { "id": "R1", "number": "1", "description": "Permit" }
            ],
            "clouds": [
                { "id": "C1", "revisionId": "R1", "viewId": "V1" }
            ],
            "sheets": [
                { "id": "S1", "number": "A101", "name": "Ground Plan", "viewports": [] }
            ],
            "titleblocks": [
                { "id": "TB1", "name": "Arch A1", "size": "A1" }
            ],
            "phases": [
                { "id": "PH1", "name": "Existing", "sequence": 0 }
            ],
            "spec": {
                "format": "amalgative-spec",
                "schemaVersion": 1,
                "classification": "csi-masterformat",
                "project": { "name": "Tower A", "number": "2026-01" },
                "items": []
            },
            "studios": {
                "version": 1,
                "workspaceStudios": { "version": 1, "mep": { "system": "sanitary" } }
            },
            "designOptionSets": [
                { "id": "DS1", "name": "Facade", "primaryOptionId": "O1", "options": [{ "id": "O1", "name": "Brick" }] }
            ],
            "projectParameters": [
                { "id": "PP1", "name": "AcousticZone", "kind": "text", "binding": "instance", "categories": ["wall"] }
            ],
            "customFamilies": [
                { "id": "CF1", "name": "Lab Bench", "discipline": "equipment", "widthMm": 1800, "depthMm": 750, "heightMm": 900, "elevationOffsetMm": 0, "symbolic2D": [], "solids3D": [] }
            ],
            "viewTemplates": [
                { "id": "VT1", "name": "Fire Strategy", "scale": 100, "detailLevel": "medium", "pocheStyle": "solid", "showMasses": false, "filterIds": [], "overrides": [] }
            ],
            "federatedLinks": [
                { "id": "FL1", "name": "Struct.ifc", "format": "ifc", "sourcePath": "struct.ifc", "discipline": "structural", "visible": true, "halftone": true, "loaded": false, "offsetX": 0, "offsetY": 0, "offsetZ": 0, "rotationDeg": 0 }
            ],
            "areaProgramTargets": [
                { "id": "AP1", "department": "Office", "policy": "rentable", "targetAreaM2": 120.0 }
            ],
            "quantityLinks": [
                { "id": "QL1", "name": "Ext Walls", "measure": "area" }
            ],
            "authoredEntities": [
                { "id": "e1", "type": "line", "layerId": "0", "a": { "x": 0, "y": 0 }, "b": { "x": 100, "y": 0 } }
            ]
        });

        ambd_write(path_str.clone(), doc.to_string()).unwrap();
        let read_str = ambd_read(path_str.clone()).unwrap().unwrap();
        let back: Value = serde_json::from_str(&read_str).unwrap();

        assert_eq!(back["name"], "Tower");
        assert_eq!(back["activeViewId"], "V1");
        assert_eq!(back["levels"], doc["levels"]);
        assert_eq!(back["grids"], doc["grids"]);
        assert_eq!(back["types"], doc["types"]);
        assert_eq!(back["elements"], doc["elements"]);
        assert_eq!(back["mutes"], doc["mutes"]);
        assert_eq!(back["joins"], doc["joins"]);
        assert_eq!(back["views"], doc["views"]);
        assert_eq!(back["filters"], doc["filters"]);
        assert_eq!(back["annotations"], doc["annotations"]);
        assert_eq!(back["revisions"], doc["revisions"]);
        assert_eq!(back["clouds"], doc["clouds"]);
        assert_eq!(back["sheets"], doc["sheets"]);
        assert_eq!(back["titleblocks"], doc["titleblocks"]);
        assert_eq!(back["phases"], doc["phases"]);
        assert_eq!(back["spec"], doc["spec"]);
        assert_eq!(back["studios"], doc["studios"]);
        assert_eq!(back["designOptionSets"], doc["designOptionSets"]);
        assert_eq!(back["projectParameters"], doc["projectParameters"]);
        assert_eq!(back["customFamilies"], doc["customFamilies"]);
        assert_eq!(back["viewTemplates"], doc["viewTemplates"]);
        assert_eq!(back["federatedLinks"], doc["federatedLinks"]);
        assert_eq!(back["areaProgramTargets"], doc["areaProgramTargets"]);
        assert_eq!(back["quantityLinks"], doc["quantityLinks"]);
        assert_eq!(back["authoredEntities"], doc["authoredEntities"]);

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn reads_legacy_build_ambd_without_phase3_5_tables() {
        let path = temp_ambd("legacy");
        let path_str = path.to_string_lossy().to_string();
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "CREATE TABLE model_schema_version (version INTEGER NOT NULL);
             INSERT INTO model_schema_version (version) VALUES (1);
             CREATE TABLE model_document (key TEXT PRIMARY KEY, value TEXT);
             INSERT INTO model_document (key, value) VALUES ('name', 'LegacyModel'), ('version', '1'), ('clientPrefix', 'leg'), ('idSequence', '5'), ('project', '{\"name\":\"Old\",\"number\":\"1\"}');
             CREATE TABLE level (id TEXT PRIMARY KEY, name TEXT NOT NULL, elevation REAL NOT NULL, story INTEGER NOT NULL, generates_plan INTEGER NOT NULL);
             CREATE TABLE grid (id TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL);
             CREATE TABLE element_type (id TEXT PRIMARY KEY, category TEXT NOT NULL, name TEXT NOT NULL, params TEXT NOT NULL);
             CREATE TABLE element (id TEXT PRIMARY KEY, category TEXT NOT NULL, type_id TEXT NOT NULL, level_id TEXT NOT NULL, params TEXT NOT NULL);
             CREATE TABLE issue_mute (kind TEXT NOT NULL, subject TEXT, note TEXT);
             CREATE TABLE join_override (key TEXT PRIMARY KEY, style TEXT NOT NULL);",
        )
        .unwrap();
        drop(conn);

        let read_str = ambd_read(path_str).unwrap().unwrap();
        let back: Value = serde_json::from_str(&read_str).unwrap();
        assert_eq!(back["name"], "LegacyModel");
        assert_eq!(back["activeViewId"], Value::Null);
        assert_eq!(back["views"], json!([]));
        assert_eq!(back["sheets"], json!([]));
        assert_eq!(back["phases"], json!([]));
        assert_eq!(back["quantityLinks"], json!([]));
        assert!(back.get("authoredEntities").is_none());

        let _ = std::fs::remove_file(&path);
    }
}
