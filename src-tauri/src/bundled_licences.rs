//! The licences of the system libraries a Linux AppImage carries, read back
//! out of the AppImage for Help ▸ Acknowledgements.
//!
//! ⛔ **WHY.** linuxdeploy copies ~165 shared objects from the build machine
//! into the AppImage (GTK, WebKitGTK, cairo, gdk-pixbuf, libgcrypt…, many
//! LGPL). `tools/appimage-licences.mjs` puts each one's distribution licence
//! files into `usr/share/licenses/amalgative-draft-bundled/` with a
//! `notices.json` index. The generated notices (`src/generated/notices.ts`)
//! cannot list them: the frontend is compiled BEFORE linuxdeploy decides what
//! to copy, and a container build and a CI build copy different packages. So
//! the screen asks the AppImage itself, at run time.
//!
//! ⚠ **Located from the executable, not from `$APPDIR`.** The binary is
//! `<AppDir>/usr/bin/amalgative-draft`, so the directory is
//! `../share/licenses/amalgative-draft-bundled` from it — true inside a mounted
//! AppImage and an extracted one alike, and absent for a `.deb`/`.rpm` install
//! (`/usr/share/licenses/amalgative-draft-bundled` does not exist there), a
//! `tauri dev` binary, Windows and macOS. Absent is `None`, never an error.
//!
//! ⚠ **Only that one directory is read**, and only its regular files: a
//! symlink is not followed, so nothing the tool did not write can be reached.

use serde::Serialize;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// Where, inside the AppDir, the tool writes them — `LICENCE_DIR` in
/// `tools/bundledLicences.mjs`, relative to `usr/`.
const DIR_FROM_USR: &str = "share/licenses/amalgative-draft-bundled";

/// More than this and something is wrong with the directory; refuse rather
/// than ship tens of megabytes over IPC. A Fedora build measures ~2 MB.
const MAX_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Serialize, Debug, PartialEq)]
pub struct BundledLicences {
    /// `notices.json` as the tool wrote it; parsed by `src/bundledNotices.ts`.
    notices: String,
    /// Every other regular file, by its path relative to the directory, `/`-separated.
    files: BTreeMap<String, String>,
}

fn dir_for(exe: &Path) -> Option<PathBuf> {
    // <AppDir>/usr/bin/<exe> → <AppDir>/usr
    Some(exe.parent()?.parent()?.join(DIR_FROM_USR))
}

fn read_dir_into(root: &Path, dir: &Path, out: &mut BTreeMap<String, String>, total: &mut u64) -> Result<(), String> {
    let mut entries: Vec<_> = std::fs::read_dir(dir).map_err(|e| e.to_string())?.collect::<Result<_, _>>().map_err(|e| e.to_string())?;
    entries.sort_by_key(|e| e.file_name());
    for e in entries {
        let p = e.path();
        // ⚠ symlink_metadata: a link is neither a file nor a directory here.
        let meta = std::fs::symlink_metadata(&p).map_err(|e| e.to_string())?;
        if meta.is_dir() {
            read_dir_into(root, &p, out, total)?;
        } else if meta.is_file() {
            *total += meta.len();
            if *total > MAX_BYTES {
                return Err(format!("{} holds more than {MAX_BYTES} bytes", root.display()));
            }
            let rel = p.strip_prefix(root).map_err(|e| e.to_string())?;
            let key = rel.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect::<Vec<_>>().join("/");
            let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
            out.insert(key, String::from_utf8_lossy(&bytes).into_owned());
        }
    }
    Ok(())
}

fn read_from(dir: &Path) -> Result<Option<BundledLicences>, String> {
    let index = dir.join("notices.json");
    if !index.is_file() {
        return Ok(None);
    }
    let mut files = BTreeMap::new();
    let mut total = 0;
    read_dir_into(dir, dir, &mut files, &mut total)?;
    let notices = files.remove("notices.json").ok_or("notices.json vanished while it was read")?;
    Ok(Some(BundledLicences { notices, files }))
}

/// The bundled libraries' `notices.json` and licence files, or `None` when this
/// is not an AppImage that carries them.
#[tauri::command]
pub fn bundled_licences() -> Result<Option<BundledLicences>, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    match dir_for(&exe) {
        Some(dir) => read_from(&dir),
        None => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn scratch(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("amdr-bundled-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn the_directory_is_two_levels_above_the_executable() {
        assert_eq!(
            dir_for(Path::new("/tmp/.mount_x/usr/bin/amalgative-draft")).unwrap(),
            PathBuf::from("/tmp/.mount_x/usr/share/licenses/amalgative-draft-bundled")
        );
    }

    #[test]
    fn absent_is_none_not_an_error() {
        let d = scratch("absent");
        assert_eq!(read_from(&d.join("nothing-here")).unwrap(), None);
        // A directory without notices.json is not one the tool wrote.
        fs::write(d.join("COPYING"), "x").unwrap();
        assert_eq!(read_from(&d).unwrap(), None);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn reads_the_index_and_every_file_by_relative_path() {
        let d = scratch("reads");
        fs::create_dir_all(d.join("glib2")).unwrap();
        fs::write(d.join("notices.json"), "{\"format\":1}").unwrap();
        fs::write(d.join("glib2/COPYING"), "LGPL").unwrap();
        fs::write(d.join("INDEX.tsv"), "object\n").unwrap();
        let got = read_from(&d).unwrap().unwrap();
        assert_eq!(got.notices, "{\"format\":1}");
        assert_eq!(got.files.keys().cloned().collect::<Vec<_>>(), vec!["INDEX.tsv".to_string(), "glib2/COPYING".to_string()]);
        assert_eq!(got.files["glib2/COPYING"], "LGPL");
        fs::remove_dir_all(&d).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_symlink_is_not_followed() {
        let d = scratch("link");
        let outside = scratch("link-outside");
        fs::write(outside.join("secret"), "not a licence").unwrap();
        fs::write(d.join("notices.json"), "{}").unwrap();
        std::os::unix::fs::symlink(outside.join("secret"), d.join("leak")).unwrap();
        let got = read_from(&d).unwrap().unwrap();
        assert!(!got.files.contains_key("leak"), "{:?}", got.files.keys());
        fs::remove_dir_all(&d).unwrap();
        fs::remove_dir_all(&outside).unwrap();
    }
}
