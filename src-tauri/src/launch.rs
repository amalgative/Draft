//! **The files Draft is started with, and the files a second launch hands over.**
//!
//! ⛔⛔ **Open With and a double-click opened an EMPTY window** (clean-install
//! test, 2026-10-19). The `.desktop` said Draft handles `.amdr`, and nothing
//! read the file it was given: there was no `%F` and no argument door at all.
//!
//! ▶ **Three ways a file arrives, one queue:**
//! - **the command line** — `amalgative-draft plan.amdr`, which is also what
//!   the `.desktop`'s `Exec=amalgative-draft %F` and Windows' file association
//!   run. Read once, at start.
//! - **a second launch** — `tauri-plugin-single-instance` stops it and hands its
//!   argv and working directory to THIS process, so double-clicking a second
//!   drawing adds a tab instead of starting a second Draft.
//! - **macOS** — Finder delivers files as `RunEvent::Opened` URLs, not argv.
//!
//! Each becomes absolute paths in [`Pending`], and `draft://launch-files` says
//! there is something to take. The frontend takes them with `launch_files_take`
//! and routes each through the SAME command a drafter would run
//! (`src/commands/file/launchFiles.ts`): OPEN, IMPORT or NEW FROM TEMPLATE.
//!
//! ⚠⚠ **A queue rather than an event payload**, because the first files arrive
//! before there is a page to hear an event. The page takes what is queued when
//! it starts listening, and the event only ever means "look again" — so nothing
//! that arrives early, or between the two, is lost.

use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, Runtime};

/// The event that says files are waiting in [`Pending`]. It carries nothing.
pub const LAUNCH_EVENT: &str = "draft://launch-files";

/// Files handed to Draft and not yet taken by the page.
#[derive(Default)]
pub struct Pending(Mutex<Vec<String>>);

impl Pending {
    pub fn new(paths: Vec<String>) -> Self {
        Self(Mutex::new(paths))
    }

    /// Add to the queue, after whatever is already waiting.
    pub fn push(&self, paths: Vec<String>) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).extend(paths);
    }

    /// Everything waiting, in arrival order, and the queue emptied.
    pub fn take(&self) -> Vec<String> {
        std::mem::take(&mut *self.0.lock().unwrap_or_else(|e| e.into_inner()))
    }
}

/// **The files named by `args` — argv WITHOUT the program — resolved against `cwd`.**
///
/// - a relative path is joined to `cwd`, the directory of the process that was
///   STARTED, which on a second launch is not this one's;
/// - a `file://` URI becomes its path, percent-decoding and all;
/// - another URI is kept as it is, so the page can say it is not a local file;
/// - an argument starting with `-` is an option, not a file — macOS's old
///   `-psn_…` is one — until a bare `--`, after which everything is a file.
///
/// ⚠ Not canonicalised: a file that does not exist must still reach OPEN, which
/// says so in the drafter's language. `.` and `..` are resolved lexically.
pub fn launch_paths(args: &[String], cwd: &Path) -> Vec<String> {
    let mut out = Vec::new();
    let mut options = true;
    for arg in args {
        if options && arg == "--" {
            options = false;
            continue;
        }
        if arg.is_empty() || (options && arg.starts_with('-')) {
            continue;
        }
        out.push(resolve(arg, cwd));
    }
    out
}

fn resolve(arg: &str, cwd: &Path) -> String {
    if has_scheme(arg) {
        return match tauri::Url::parse(arg) {
            Ok(url) if url.scheme() == "file" => match url.to_file_path() {
                Ok(p) => lexical(&p).to_string_lossy().into_owned(),
                // `file://otherhost/…` names a file on ANOTHER machine.
                Err(()) => arg.to_string(),
            },
            _ => arg.to_string(),
        };
    }
    let p = Path::new(arg);
    let joined = if p.is_absolute() { p.to_path_buf() } else { cwd.join(p) };
    lexical(&joined).to_string_lossy().into_owned()
}

/// `scheme://…`, and not a Windows drive (`C:\…`, `C:/…`), whose letter would
/// otherwise read as a one-character scheme.
fn has_scheme(arg: &str) -> bool {
    let Some((scheme, _)) = arg.split_once("://") else {
        return false;
    };
    scheme.len() > 1
        && scheme.chars().next().is_some_and(|c| c.is_ascii_alphabetic())
        && scheme.chars().all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c))
}

/// Drop `.` and fold `..` without touching the disk.
fn lexical(p: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for c in p.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    out.push(c);
                }
            }
            other => out.push(other),
        }
    }
    out
}

/// Queue `paths` for the page and tell it to look. Nothing happens for none.
pub fn hand_over<R: Runtime>(app: &AppHandle<R>, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    if let Some(pending) = app.try_state::<Pending>() {
        pending.push(paths);
    }
    let _ = app.emit(LAUNCH_EVENT, ());
}

/// The files a second launch names: its argv WITH the program first, and its directory.
pub fn second_instance_paths(argv: &[String], cwd: &str) -> Vec<String> {
    launch_paths(argv.get(1..).unwrap_or(&[]), Path::new(cwd))
}

/// **A second launch**, as `tauri-plugin-single-instance` reports it.
///
/// ⚠ The window is brought forward as well: a double-click that only adds a tab
/// to a window behind three others looks like a double-click that did nothing.
pub fn second_instance<R: Runtime>(app: &AppHandle<R>, argv: Vec<String>, cwd: String) {
    let paths = second_instance_paths(&argv, &cwd);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    hand_over(app, paths);
}

/// The files this process was started with.
pub fn from_this_process() -> Vec<String> {
    let args: Vec<String> = std::env::args_os().skip(1).map(|a| a.to_string_lossy().into_owned()).collect();
    let cwd = std::env::current_dir().unwrap_or_default();
    launch_paths(&args, &cwd)
}

/// The paths of the `file:` URLs macOS's Finder opens Draft with.
#[cfg_attr(not(any(target_os = "macos", test)), allow(dead_code))]
pub fn paths_of_urls(urls: &[tauri::Url]) -> Vec<String> {
    let args: Vec<String> = urls.iter().map(|u| u.to_string()).collect();
    launch_paths(&args, Path::new("/"))
}

/// Everything queued so far, emptied. The page calls this when it starts
/// listening and again on every `draft://launch-files`.
#[tauri::command]
pub fn launch_files_take(pending: tauri::State<'_, Pending>) -> Vec<String> {
    pending.take()
}

#[allow(non_snake_case)]
#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }

    #[cfg(unix)]
    #[test]
    fn a_RELATIVE_path_is_joined_to_the_directory_of_the_launch() {
        let got = launch_paths(&s(&["plan.amdr", "sub/../other.amdr", "./third.amdr"]), Path::new("/home/me/work"));
        assert_eq!(got, s(&["/home/me/work/plan.amdr", "/home/me/work/other.amdr", "/home/me/work/third.amdr"]));
    }

    #[cfg(unix)]
    #[test]
    fn an_absolute_path_is_kept() {
        assert_eq!(launch_paths(&s(&["/srv/plans/a.amdr"]), Path::new("/x")), s(&["/srv/plans/a.amdr"]));
    }

    #[cfg(unix)]
    #[test]
    fn a_file_URI_becomes_its_path_DECODED() {
        let got = launch_paths(&s(&["file:///home/me/My%20Plans/site%20plan.amdr"]), Path::new("/x"));
        assert_eq!(got, s(&["/home/me/My Plans/site plan.amdr"]));
    }

    #[test]
    fn a_URI_that_is_not_a_local_file_is_kept_for_the_page_to_refuse() {
        let got = launch_paths(&s(&["https://example.com/a.amdr", "file://otherhost/share/a.amdr"]), Path::new("/x"));
        assert_eq!(got, s(&["https://example.com/a.amdr", "file://otherhost/share/a.amdr"]));
    }

    #[cfg(unix)]
    #[test]
    fn SEVERAL_files_arrive_in_the_order_given() {
        let got = launch_paths(&s(&["b.amdr", "a.dwg", "c.amdt"]), Path::new("/w"));
        assert_eq!(got, s(&["/w/b.amdr", "/w/a.dwg", "/w/c.amdt"]));
    }

    #[cfg(unix)]
    #[test]
    fn options_are_not_files_until_a_bare_double_dash() {
        let got = launch_paths(&s(&["-psn_0_12345", "--verbose", "a.amdr", "--", "-odd.amdr"]), Path::new("/w"));
        assert_eq!(got, s(&["/w/a.amdr", "/w/-odd.amdr"]));
    }

    #[test]
    fn no_arguments_is_no_files() {
        assert!(launch_paths(&[], Path::new("/w")).is_empty());
        assert!(launch_paths(&s(&[""]), Path::new("/w")).is_empty());
    }

    #[test]
    fn a_windows_DRIVE_is_not_a_scheme() {
        assert!(!has_scheme("C://plans/a.amdr"));
        assert!(!has_scheme("C:\\plans\\a.amdr"));
        assert!(has_scheme("file:///a.amdr"));
        assert!(has_scheme("smb://host/a.amdr"));
    }

    #[cfg(unix)]
    #[test]
    fn macOS_opened_URLs_go_through_the_same_parse() {
        let urls = vec![tauri::Url::parse("file:///Users/me/Site%20A.amdr").unwrap()];
        assert_eq!(paths_of_urls(&urls), s(&["/Users/me/Site A.amdr"]));
    }

    /// ⛔ **The second-instance handoff**, without a second process: the other
    /// launch's argv (program FIRST) and ITS directory, not this one's, reach the
    /// queue as absolute paths after what was already waiting, and a take
    /// empties it.
    #[cfg(unix)]
    #[test]
    fn a_SECOND_launch_queues_its_files_resolved_against_ITS_directory() {
        let pending = Pending::new(s(&["/start/first.amdr"]));
        pending.push(second_instance_paths(
            &s(&["/usr/bin/amalgative-draft", "plan.amdr", "file:///tmp/b%20c.dwg"]),
            "/home/someone",
        ));
        assert_eq!(pending.take(), s(&["/start/first.amdr", "/home/someone/plan.amdr", "/tmp/b c.dwg"]));
        assert!(pending.take().is_empty(), "a take empties the queue");
        // The program itself is never a file, and a bare launch names none.
        assert!(second_instance_paths(&s(&["/usr/bin/amalgative-draft"]), "/home/someone").is_empty());
        assert!(second_instance_paths(&[], "/home/someone").is_empty());
    }

    #[test]
    fn an_amalgative_connect_URI_passes_through_verbatim_for_pairing() {
        let uri = "amalgative://connect?url=http%3A%2F%2F10.0.0.5%3A8080&pki=%2Fpki";
        assert_eq!(launch_paths(&s(&[uri]), Path::new("/x")), s(&[uri]));
        assert_eq!(
            second_instance_paths(&s(&["/usr/bin/amalgative-draft", uri]), "/home/someone"),
            s(&[uri])
        );
        let urls = vec![tauri::Url::parse(uri).unwrap()];
        assert_eq!(paths_of_urls(&urls), s(&[uri]));
    }

    #[test]
    fn cross_app_open_resource_URIs_pass_through_verbatim() {
        let u1 = "amalgative://open?kind=draft_space&id=sp1";
        let u2 = "amalgative-draft://open?kind=draft_space&id=sp1&code=ABC123";
        assert_eq!(launch_paths(&s(&[u1, u2]), Path::new("/x")), s(&[u1, u2]));
        assert_eq!(
            second_instance_paths(&s(&["/usr/bin/amalgative-draft", u1, u2]), "/home/someone"),
            s(&[u1, u2])
        );
    }
}
