//! Crash recovery — the RECOVERY COPIES, kept apart from the drafter's files.
//!
//! Decided 2026-09-23: a recovery copy is offered after a crash. Every few
//! minutes, while a drawing has unsaved changes, the frontend hands this module a
//! whole `.amdr` to keep. **The drafter's real file is never touched** — a copy
//! lives here, in the app's DATA folder, and nowhere else. The `.sv$` autosave
//! other CAD programs keep is the same idea; the web build's IndexedDB store is
//! the same design.
//!
//! ## ⛔⛔ HOW A CRASH IS TOLD FROM A CLEAN EXIT
//!
//! Each run of the frontend is a SESSION: a folder `recovery/<id>/` holding its
//! copies, and beside it a file `recovery/<id>.lock` that the session holds an
//! **OS file lock** on for as long as it lives. A clean exit (`RunEvent::Exit`)
//! deletes the folder. So at launch:
//!
//! - a folder whose lock CAN be taken belongs to a run that ENDED without
//!   cleaning up — a crash, a kill, a power cut. Its copies are offered.
//! - a folder whose lock is HELD belongs to a Draft that is still running. It is
//!   NOT offered and NOTHING in it is touched. **Two instances cannot delete each
//!   other's copies**, because the only deletions are of this session's own
//!   folder or of one this session holds the lock on.
//!
//! ⚠⚠ **A lock rather than a pid or a heartbeat, because the OS releases it for
//! us.** A crashed process cannot clean up; the kernel closes its files, and the
//! lock goes with them. A pid can be reused by an unrelated program, and a
//! heartbeat file reads as dead across a laptop's suspend. `std::fs::File`'s
//! locks are `flock` on Unix and `LockFileEx` on Windows — no new crate.
//!
//! ⚠ **The lock file is a SIBLING of the folder, not inside it**, so the folder
//! can be removed while the lock is still held (Windows refuses to delete a
//! file somebody has open), and so a session holds its lock before its folder
//! exists: a folder with no lock file cannot be one being born.
//!
//! ⚠⚠ **A webview reload is a crash of the FRONTEND.** WebKitGTK's web process
//! can die and reload while this process lives on, and every drawing on screen
//! went with it. `recovery_begin` is called once per page load, and a second call
//! RELEASES the previous session's lock — so its copies become exactly what a
//! crashed process leaves, and the reloaded page is offered them.

use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock};

use tauri::{AppHandle, Manager};

/// One copy left behind by a run that ended without cleaning up.
#[derive(serde::Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Orphan {
    /// `<session>/<key>` — opaque to the frontend, handed back to `discard`.
    pub id: String,
    /// The `.amdr` itself, for `amdr_read` — recovery opens through the normal reader.
    pub file: String,
    /// What the frontend wrote beside it: the drawing's label, path, autosave time.
    pub meta: serde_json::Value,
    /// When the drafter's OWN file was last written, if there is one to ask.
    ///
    /// ⚠ Measured from the disk at listing time rather than remembered, because
    /// the question it answers — *is the file newer than this copy?* — is about
    /// the file as it is NOW. Another instance may have saved it since.
    pub file_saved_at: Option<u64>,
}

/// A live session: its id and the lock that says it is alive.
struct Session {
    id: String,
    /// ⚠ Never read. HOLDING it is the whole job — dropping it releases the lock.
    _lock: File,
}

/// The recovery folder and what THIS process holds in it.
pub struct Recovery {
    root: PathBuf,
    current: Option<Session>,
    /// Sessions whose owner is gone and whose lock THIS process now holds, so a
    /// second Draft launched meanwhile does not offer the same copies twice.
    ///
    /// ⚠ Held until they are empty or this process exits — never deleted at a
    /// clean exit, because "Later" means *offer them again next time*.
    adopted: HashMap<String, File>,
}

/// A name that is safe to join onto a path: no separators, no dots, no `..`.
///
/// ⛔ The frontend supplies keys and ids, and `recovery_discard` DELETES what
/// they name. A key of `../../Documents/plan` must be refused here, not trusted.
fn valid_name(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 80
        && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn millis(t: std::time::SystemTime) -> Option<u64> {
    t.duration_since(std::time::UNIX_EPOCH).ok().map(|d| d.as_millis() as u64)
}

/// Every file one copy is made of. SQLite's WAL leaves two sidecars beside the
/// database, and a copy deleted without them leaves litter that is never listed.
fn copy_files(dir: &Path, key: &str) -> [PathBuf; 6] {
    [
        // ⚠ The META first: `list` finds copies by it, so once it is gone a
        // half-deleted copy can no longer be offered.
        dir.join(format!("{key}.json")),
        dir.join(format!("{key}.json.tmp")),
        dir.join(format!("{key}.amdr")),
        dir.join(format!("{key}.amdr-wal")),
        dir.join(format!("{key}.amdr-shm")),
        dir.join(format!("{key}.amdr-journal")),
    ]
}

fn remove_copy(dir: &Path, key: &str) -> Result<(), String> {
    for f in copy_files(dir, key) {
        match std::fs::remove_file(&f) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("{}: {e}", f.display())),
        }
    }
    Ok(())
}

/// The keys of every COMPLETE copy in a session folder — meta and drawing both.
///
/// ⚠ A drawing without its meta is a first write interrupted between the two;
/// it cannot be described to the drafter, so it is not offered. It is removed
/// with its folder.
fn keys_in(dir: &Path) -> Vec<String> {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut keys: Vec<String> = rd
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let key = name.strip_suffix(".json")?.to_string();
            (valid_name(&key) && dir.join(format!("{key}.amdr")).is_file()).then_some(key)
        })
        .collect();
    keys.sort();
    keys
}

static SEQ: AtomicU32 = AtomicU32::new(0);

impl Recovery {
    pub fn new(root: PathBuf) -> Self {
        Recovery { root, current: None, adopted: HashMap::new() }
    }

    fn lock_path(&self, session: &str) -> PathBuf {
        self.root.join(format!("{session}.lock"))
    }

    fn open_lock(&self, session: &str) -> std::io::Result<File> {
        OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(self.lock_path(session))
    }

    /// Start a session — once per page load. Returns its id.
    ///
    /// ⚠⚠ **A second call RELEASES the first**, and that is what makes a webview
    /// reload recoverable: see the module note.
    pub fn begin(&mut self) -> Result<String, String> {
        std::fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        if let Some(old) = self.current.take() {
            let dir = self.root.join(&old.id);
            drop(old._lock);
            // An EMPTY old session is tidied now; one with copies is left for
            // `list` to find, which is the point.
            if keys_in(&dir).is_empty() {
                let _ = std::fs::remove_dir_all(&dir);
                let _ = std::fs::remove_file(self.lock_path(&old.id));
            }
        }
        let now = millis(std::time::SystemTime::now()).unwrap_or(0);
        let id = format!("{}-{}-{}", std::process::id(), now, SEQ.fetch_add(1, Ordering::SeqCst));
        // ⚠ LOCK FIRST, folder second: a folder with no lock is never one being born.
        let lock = self.open_lock(&id).map_err(|e| e.to_string())?;
        lock.try_lock().map_err(|e| format!("could not lock the recovery session: {e}"))?;
        std::fs::create_dir_all(self.root.join(&id)).map_err(|e| e.to_string())?;
        self.current = Some(Session { id: id.clone(), _lock: lock });
        Ok(id)
    }

    fn current_dir(&mut self) -> Result<PathBuf, String> {
        if self.current.is_none() {
            self.begin()?;
        }
        let id = &self.current.as_ref().expect("begun above").id;
        Ok(self.root.join(id))
    }

    /// Replace this session's copy of one drawing.
    ///
    /// ⚠ **`amdr_write` itself**, which is ONE transaction: an autosave cut short
    /// leaves the previous copy whole, not half of a new one. The version log
    /// follows, so a restored drawing saved back to its file continues §18's
    /// history rather than restarting it; then the meta, atomically.
    pub fn write(&mut self, key: &str, doc_json: String, versions_json: Option<String>, meta_json: &str) -> Result<(), String> {
        if !valid_name(key) {
            return Err(format!("not a recovery key: {key:?}"));
        }
        serde_json::from_str::<serde_json::Value>(meta_json).map_err(|e| format!("bad recovery meta: {e}"))?;
        let dir = self.current_dir()?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let file = dir.join(format!("{key}.amdr")).to_string_lossy().into_owned();
        crate::commands::amdr_write(file.clone(), doc_json)?;
        if let Some(v) = versions_json {
            crate::commands::amdr_append_versions(file, v)?;
        }
        crate::commands::write_atomically(&dir.join(format!("{key}.json")), meta_json)
    }

    /// This session no longer needs one drawing's copy — it was saved or closed.
    pub fn delete(&mut self, key: &str) -> Result<(), String> {
        if !valid_name(key) {
            return Err(format!("not a recovery key: {key:?}"));
        }
        let Some(cur) = self.current.as_ref() else { return Ok(()) };
        remove_copy(&self.root.join(&cur.id), key)
    }

    /// Every copy left by a session that is no longer running.
    ///
    /// ⚠⚠ **Never this session's, and never a live one's.** A folder whose lock
    /// is held is skipped without being read — and an error taking the lock is
    /// read as HELD: a copy wrongly skipped is offered next launch, and one
    /// wrongly adopted could be discarded out from under a running Draft.
    pub fn list(&mut self) -> Result<Vec<Orphan>, String> {
        let Ok(rd) = std::fs::read_dir(&self.root) else { return Ok(Vec::new()) };
        let current = self.current.as_ref().map(|s| s.id.clone());
        let mut out = Vec::new();
        let mut names: Vec<String> = rd
            .flatten()
            .filter(|e| e.path().is_dir())
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| valid_name(n) && Some(n) != current.as_ref())
            .collect();
        names.sort();
        for session in names {
            if !self.adopted.contains_key(&session) {
                let Ok(lock) = self.open_lock(&session) else { continue };
                if lock.try_lock().is_err() {
                    continue; // alive — somebody else's
                }
                self.adopted.insert(session.clone(), lock);
            }
            let dir = self.root.join(&session);
            let keys = keys_in(&dir);
            if keys.is_empty() {
                self.forget(&session);
                continue;
            }
            for key in keys {
                let meta: serde_json::Value = std::fs::read_to_string(dir.join(format!("{key}.json")))
                    .ok()
                    .and_then(|s| serde_json::from_str(&s).ok())
                    .unwrap_or(serde_json::Value::Null);
                let file_saved_at = meta["originalPath"]
                    .as_str()
                    .and_then(|p| std::fs::metadata(p).ok())
                    .and_then(|m| m.modified().ok())
                    .and_then(millis);
                out.push(Orphan {
                    id: format!("{session}/{key}"),
                    file: dir.join(format!("{key}.amdr")).to_string_lossy().into_owned(),
                    meta,
                    file_saved_at,
                });
            }
        }
        Ok(out)
    }

    /// Remove an adopted session's folder and let its lock go.
    fn forget(&mut self, session: &str) {
        let _ = std::fs::remove_dir_all(self.root.join(session));
        // ⚠ Dropped BEFORE the lock file is removed — Windows will not delete a
        // file that is open.
        drop(self.adopted.remove(session));
        let _ = std::fs::remove_file(self.lock_path(session));
    }

    /// Drop one orphaned copy — restored into a live drawing, or discarded.
    ///
    /// ⛔ **Only from a session this process has ADOPTED**, which means one whose
    /// owner is gone: `list` took its lock. Anything else is refused, which is
    /// what keeps one Draft from deleting another's copies.
    pub fn discard(&mut self, id: &str) -> Result<(), String> {
        let (session, key) = id.split_once('/').ok_or_else(|| format!("not a recovery id: {id:?}"))?;
        if !valid_name(session) || !valid_name(key) {
            return Err(format!("not a recovery id: {id:?}"));
        }
        if !self.adopted.contains_key(session) {
            return Err("that recovery copy belongs to a Draft that is still running".into());
        }
        let dir = self.root.join(session);
        remove_copy(&dir, key)?;
        if keys_in(&dir).is_empty() {
            self.forget(session);
        }
        Ok(())
    }

    /// A CLEAN exit: this session's copies are deleted, so none is offered.
    ///
    /// ⚠ Adopted sessions are released but NOT deleted — a copy the drafter
    /// answered "Later" to must still be there next time.
    pub fn end(&mut self) {
        if let Some(cur) = self.current.take() {
            let _ = std::fs::remove_dir_all(self.root.join(&cur.id));
            drop(cur._lock);
            let _ = std::fs::remove_file(self.lock_path(&cur.id));
        }
        self.adopted.clear();
    }
}

static RECOVERY: OnceLock<Mutex<Recovery>> = OnceLock::new();

/// The process's recovery state, rooted in the app DATA folder on first use.
fn state(app: &AppHandle) -> Result<MutexGuard<'static, Recovery>, String> {
    if RECOVERY.get().is_none() {
        let root = app.path().app_data_dir().map_err(|e| e.to_string())?.join("recovery");
        let _ = RECOVERY.set(Mutex::new(Recovery::new(root)));
    }
    Ok(RECOVERY
        .get()
        .expect("set above")
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()))
}

/// `RunEvent::Exit` — the clean exit. A crash never reaches this line.
pub fn end_session() {
    if let Some(m) = RECOVERY.get() {
        m.lock().unwrap_or_else(|p| p.into_inner()).end();
    }
}

#[tauri::command]
pub fn recovery_begin(app: AppHandle) -> Result<String, String> {
    state(&app)?.begin()
}

#[tauri::command]
pub fn recovery_write(
    app: AppHandle,
    key: String,
    doc_json: String,
    versions_json: Option<String>,
    meta_json: String,
) -> Result<(), String> {
    state(&app)?.write(&key, doc_json, versions_json, &meta_json)
}

#[tauri::command]
pub fn recovery_delete(app: AppHandle, key: String) -> Result<(), String> {
    state(&app)?.delete(&key)
}

#[tauri::command]
pub fn recovery_list(app: AppHandle) -> Result<Vec<Orphan>, String> {
    state(&app)?.list()
}

#[tauri::command]
pub fn recovery_discard(app: AppHandle, id: String) -> Result<(), String> {
    state(&app)?.discard(&id)
}

/**
 * ⚠ The names shout on purpose, as `closeguard.rs`'s do — the house style.
 *
 * ⚠⚠ **Two `Recovery` values over one root are two Draft processes.** `flock`
 * locks belong to the open file description, so two opens in one process
 * conflict exactly as two processes do — the first test below measures that
 * premise rather than assuming it, because every other test leans on it.
 * Dropping a `Recovery` without `end()` is a CRASH: nothing is cleaned up and
 * the OS lets the lock go, which is all a real crash does.
 */
#[allow(non_snake_case)]
#[cfg(test)]
mod tests {
    use super::*;

    fn root(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!(
            "amdr-recovery-{tag}-{}-{}",
            std::process::id(),
            SEQ.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = std::fs::remove_dir_all(&p);
        p
    }

    /// The copies `r` offers, once at least `want` are visible.
    ///
    /// ⚠⚠ Why a test waits — the SYMPTOM is measured, the cause is not. On
    /// 2026-09-24 three different tests here failed in gate runs on a heavily
    /// loaded machine, each because an ended session was NOT listed (a lock
    /// still looked held). The suspected cause: a dropped session's `flock` is
    /// shared with any child another test thread forks at that moment
    /// (`fc-list`, `lpstat`) until it execs. 24 stressed runs outside the gate
    /// did not reproduce it, so treat that cause as INFERRED. A crashed Draft
    /// holds no lock at all, so the app itself never needs to wait.
    /// Only calls expecting copies wait; an "offered nothing" assertion still
    /// reads the first answer.
    fn listed(r: &mut Recovery, want: usize) -> Vec<Orphan> {
        for _ in 0..100 {
            let found = r.list().unwrap();
            if found.len() >= want {
                return found;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        r.list().unwrap()
    }

    const DOC: &str = r#"{"version":1,"name":"Clinic","handleSeq":3,"activeLayerId":"0","layers":[],"entities":[{"id":"e1","type":"line","layerId":"0","data":"{\"a\":1}"}]}"#;

    fn meta(path: Option<&str>) -> String {
        serde_json::json!({ "label": "Clinic", "originalPath": path, "autosavedAt": 1000 }).to_string()
    }

    #[test]
    fn PREMISE_a_second_open_of_a_held_lock_is_refused_in_one_process() {
        let r = root("premise");
        std::fs::create_dir_all(&r).unwrap();
        let a = File::create(r.join("x.lock")).unwrap();
        a.try_lock().unwrap();
        let b = OpenOptions::new().write(true).open(r.join("x.lock")).unwrap();
        assert!(b.try_lock().is_err(), "flock did not conflict in-process; the two-instance tests below measure nothing");
        drop(a);
        assert!(b.try_lock().is_ok(), "the lock outlived its holder");
    }

    #[test]
    fn a_CRASHED_session_is_offered_and_opens_through_the_normal_reader() {
        let r = root("crash");
        let mut a = Recovery::new(r.clone());
        a.begin().unwrap();
        a.write("d1", DOC.into(), None, &meta(None)).unwrap();
        drop(a); // the crash: no end(), the OS releases the lock

        let mut b = Recovery::new(r.clone());
        b.begin().unwrap();
        let found = listed(&mut b, 1);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].meta["label"], "Clinic");
        let read = crate::commands::amdr_read(found[0].file.clone()).unwrap().expect("the copy reads");
        let v: serde_json::Value = serde_json::from_str(&read).unwrap();
        assert_eq!(v["name"], "Clinic");
        assert_eq!(v["entities"][0]["id"], "e1");
    }

    #[test]
    fn a_CLEAN_exit_leaves_nothing_to_offer() {
        let r = root("clean");
        let mut a = Recovery::new(r.clone());
        a.begin().unwrap();
        a.write("d1", DOC.into(), None, &meta(None)).unwrap();
        a.end();
        let mut b = Recovery::new(r.clone());
        assert!(b.list().unwrap().is_empty());
        assert_eq!(std::fs::read_dir(&r).unwrap().count(), 0, "a clean exit left files behind");
    }

    #[test]
    fn a_RUNNING_instance_is_never_offered_and_cannot_be_discarded() {
        let r = root("live");
        let mut a = Recovery::new(r.clone());
        let sid = a.begin().unwrap();
        a.write("d1", DOC.into(), None, &meta(None)).unwrap();

        let mut b = Recovery::new(r.clone());
        b.begin().unwrap();
        assert!(b.list().unwrap().is_empty(), "a live instance's copy was offered");
        assert!(b.discard(&format!("{sid}/d1")).is_err(), "one instance discarded another's copy");
        assert!(r.join(&sid).join("d1.amdr").is_file(), "the live copy was touched");
        // And B's clean exit leaves A's copy alone.
        b.end();
        assert!(r.join(&sid).join("d1.amdr").is_file(), "a clean exit deleted another instance's copy");
    }

    #[test]
    fn an_ADOPTED_orphan_is_not_offered_to_a_third_instance() {
        let r = root("adopt");
        let mut a = Recovery::new(r.clone());
        a.begin().unwrap();
        a.write("d1", DOC.into(), None, &meta(None)).unwrap();
        drop(a);
        let mut b = Recovery::new(r.clone());
        assert_eq!(listed(&mut b, 1).len(), 1);
        let mut c = Recovery::new(r.clone());
        assert!(c.list().unwrap().is_empty(), "two instances were offered the same copy");
        // "Later": B exits cleanly, and the copy is offered again.
        b.end();
        assert_eq!(listed(&mut c, 1).len(), 1, "a copy answered Later was lost at a clean exit");
    }

    #[test]
    fn delete_removes_one_copy_and_every_sqlite_sidecar() {
        let r = root("delete");
        let mut a = Recovery::new(r.clone());
        let sid = a.begin().unwrap();
        a.write("d1", DOC.into(), None, &meta(None)).unwrap();
        a.write("d2", DOC.into(), None, &meta(None)).unwrap();
        // ⚠ SQLite removes its WAL sidecars when the last connection closes, so a
        // clean write leaves none — these are what a write cut short leaves.
        for side in ["d1.amdr-wal", "d1.amdr-shm"] {
            std::fs::write(r.join(&sid).join(side), b"x").unwrap();
        }
        a.delete("d1").unwrap();
        let left: Vec<String> = std::fs::read_dir(r.join(&sid))
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n.starts_with("d1"))
            .collect();
        assert!(left.is_empty(), "d1 left {left:?}");
        drop(a);
        let mut b = Recovery::new(r.clone());
        let ids: Vec<String> = listed(&mut b, 1).into_iter().map(|o| o.id).collect();
        assert_eq!(ids, vec![format!("{sid}/d2")]);
    }

    #[test]
    fn discarding_the_last_copy_removes_the_session() {
        let r = root("discard");
        let mut a = Recovery::new(r.clone());
        let sid = a.begin().unwrap();
        a.write("d1", DOC.into(), None, &meta(None)).unwrap();
        drop(a);
        let mut b = Recovery::new(r.clone());
        let found = listed(&mut b, 1);
        b.discard(&found[0].id).unwrap();
        assert!(!r.join(&sid).exists());
        assert!(!r.join(format!("{sid}.lock")).exists());
        assert!(b.list().unwrap().is_empty());
    }

    #[test]
    fn a_second_BEGIN_is_a_reload_and_offers_the_first_pages_copies() {
        let r = root("reload");
        let mut a = Recovery::new(r.clone());
        let first = a.begin().unwrap();
        a.write("d1", DOC.into(), None, &meta(None)).unwrap();
        let second = a.begin().unwrap();
        assert_ne!(first, second);
        let found = listed(&mut a, 1);
        assert_eq!(found.len(), 1, "the reloaded page was not offered what the old one had");
        assert!(found[0].id.starts_with(&first));
    }

    #[test]
    fn keys_and_ids_that_could_leave_the_folder_are_refused() {
        let r = root("names");
        let mut a = Recovery::new(r.clone());
        a.begin().unwrap();
        for bad in ["../x", "a/b", "..", "", "a.b", "d1\\x"] {
            assert!(a.write(bad, DOC.into(), None, &meta(None)).is_err(), "{bad:?} was written");
            assert!(a.delete(bad).is_err(), "{bad:?} was deleted");
        }
        assert!(a.discard("../../etc/passwd").is_err());
        assert!(a.discard("nosuch").is_err());
    }

    #[test]
    fn the_drafters_file_time_is_read_from_the_disk() {
        let r = root("mtime");
        std::fs::create_dir_all(&r).unwrap();
        let own = r.join("plan.amdr");
        std::fs::write(&own, b"x").unwrap();
        let mut a = Recovery::new(r.join("rec"));
        a.begin().unwrap();
        a.write("d1", DOC.into(), None, &meta(Some(&own.to_string_lossy()))).unwrap();
        a.write("d2", DOC.into(), None, &meta(None)).unwrap();
        drop(a);
        let mut b = Recovery::new(r.join("rec"));
        let found = listed(&mut b, 2);
        assert!(found.iter().find(|o| o.id.ends_with("/d1")).unwrap().file_saved_at.is_some());
        assert!(found.iter().find(|o| o.id.ends_with("/d2")).unwrap().file_saved_at.is_none());
        // ⚠ And listing did not touch it.
        assert_eq!(std::fs::read(&own).unwrap(), b"x");
    }

    #[test]
    fn the_version_log_travels_with_the_copy() {
        let r = root("versions");
        let mut a = Recovery::new(r.clone());
        a.begin().unwrap();
        let log = r#"{"deltas":[{"seq":0,"label":"Line","time":5,"author":"k7","data":{}}],"marks":[]}"#;
        a.write("d1", DOC.into(), Some(log.into()), &meta(None)).unwrap();
        a.write("d1", DOC.into(), Some(log.into()), &meta(None)).unwrap();
        drop(a);
        let mut b = Recovery::new(r.clone());
        let found = listed(&mut b, 1);
        let back = crate::commands::amdr_read_versions(found[0].file.clone()).unwrap().expect("a log");
        let v: serde_json::Value = serde_json::from_str(&back).unwrap();
        assert_eq!(v["deltas"].as_array().unwrap().len(), 1, "rewriting the copy duplicated its history");
    }
}
