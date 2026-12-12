//! The installed fonts on **macOS and Windows** — the half of `font_for` and
//! `fonts_available` that has no fontconfig to ask.
//!
//! ⚠⚠ **LINUX DOES NOT USE THIS, deliberately** (owner's ruling, 2026-09-30).
//! WebKitGTK resolves the canvas's CSS stack THROUGH fontconfig — `Arial` draws
//! as Liberation Sans there — so `fc-match` is what keeps plot == screen on Linux,
//! and a second resolver would be a second answer. On macOS and Windows the
//! webview resolves against the OS's own font set, which is what this reads.
//!
//! ⚠⚠ **Before this, both commands answered NOTHING on a Mac or PC**: they shelled
//! out to `fc-list` / `fc-match`, which those systems do not have. The `?` list was
//! empty, the properties bar listed nothing, and a plot embedded no font at all —
//! it fell back to the PDF standard faces while the screen drew the real one.
//! (⚠ A Mac with Homebrew's fontconfig on its shell `PATH` HID this from every
//! `cargo test` run here: the tests found `fc-list`; the shipped app cannot count
//! on Homebrew and does not ship fontconfig, and listed nothing.)
//!
//! ⚠ **The approach is Redline's** (`amalgative_redline/src-tauri/src/fonts.rs`,
//! `fontdb`, enumerated once per launch, off the main thread, `.`-families
//! dropped). **The CONTRACT is Draft's own and is stricter**: the webview never
//! names a file. It names a CSS stack; this chooses the face and returns its
//! bytes. Redline's `font_file_bytes(path)` needs a "was it listed" gate because
//! it takes a path; this has nothing to gate.

use std::sync::OnceLock;

use super::{base64_encode, is_private_family, FontMatch};

/// The system's faces, loaded once per launch.
///
/// ⚠ **The first load parses every font file the OS has** (918 faces on this Mac,
/// 2026-09-30; 804 once the private ones are removed, in 311 families), so the commands that reach it are `async` and call it
/// from `spawn_blocking` — a sync Tauri command runs on the MAIN thread, and the
/// first plot or the first `?` would freeze the window while it ran.
///
/// ⚠ `OnceLock` rather than Redline's `Mutex<Option<…>>`: nothing ever replaces
/// the set, and a second caller arriving mid-load simply waits for the first.
fn database() -> &'static fontdb::Database {
    static DB: OnceLock<fontdb::Database> = OnceLock::new();
    DB.get_or_init(load)
}

fn load() -> fontdb::Database {
    let mut db = fontdb::Database::new();
    db.load_system_fonts();
    // ⚠⚠ **The OS's private families are REMOVED, not merely hidden from the
    // list.** Filtering only `fonts_available` would still let a stack naming
    // `.SF NS` embed it — a face WKWebView refuses in CSS, so the screen would draw
    // the fallback while the paper carried the real one. Out of the database, it
    // cannot be resolved by any path.
    let private: Vec<fontdb::ID> = db.faces().filter(|f| is_private_face(f)).map(|f| f.id).collect();
    for id in private {
        db.remove_face(id);
    }
    db
}

/// A face the OS keeps for itself: ANY of its names starts with `.`.
///
/// ⚠⚠ **Wider than Redline's rule, and measured to need it.** Redline drops a face
/// whose PREFERRED (English) family starts with `.`. On this Mac (2026-09-30) that
/// leaves `SFNS.ttf` and `SFNSItalic.ttf` in: their English family is
/// `System Font`, but the same faces also carry `.SF NS` as a family name and
/// `.SFNS-Regular` as their PostScript name — the San Francisco system face, which
/// Font Book hides like the rest. Removed under the preferred-name rule alone,
/// `font_for(".SF NS")` STILL resolved (found through the alias), and "System Font"
/// sat in the picker as the one private face with a public-looking name. A leading
/// `.` on the PostScript name is how Apple marks the hidden faces, so any name
/// carrying it marks the face.
fn is_private_face(info: &fontdb::FaceInfo) -> bool {
    is_private_family(&info.post_script_name) || info.families.iter().any(|(n, _)| is_private_family(n))
}

/// The face's family, English name preferred — what a drafter types and a
/// style saves. The same choice Redline makes.
fn preferred_family(info: &fontdb::FaceInfo) -> String {
    info.families
        .iter()
        .find(|(_, l)| *l == fontdb::Language::English_UnitedStates)
        .or_else(|| info.families.first())
        .map(|(f, _)| f.clone())
        .unwrap_or_default()
}

/// Every family, deduplicated and case-insensitively sorted — the same shape
/// the Linux `fc-list` path answers, so the picker cannot tell them apart.
pub(super) fn families() -> Vec<String> {
    families_in(database())
}

fn families_in(db: &fontdb::Database) -> Vec<String> {
    let mut out: Vec<String> = db
        .faces()
        .map(preferred_family)
        // ⚠ No private-family filter HERE: `load` removed those faces from the
        // database, which is the one place that covers listing AND resolving. A
        // second filter would be a guard no test could ever see fail.
        .filter(|f| !f.trim().is_empty())
        .collect();
    out.sort_by_key(|f| f.to_lowercase());
    // ⚠ Case-insensitive dedup: the sort put spellings of one family together,
    // and a picker offering "Helvetica" and "HELVETICA" offers one font twice.
    out.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
    out
}

/// What each CSS GENERIC draws as in the webview on this platform.
///
/// ⚠⚠ **Matched to the SCREEN, not to fontdb's defaults.** fontdb maps
/// `sans-serif` to Arial everywhere; WKWebView draws it as Helvetica. A plot
/// that embedded Arial for a `sans-serif` style would be a different face from
/// the one on screen — the exact mismatch this module exists to remove. WebKit's
/// defaults on macOS are Helvetica / Times / Courier; Chromium's (WebView2) on
/// Windows are Arial / Times New Roman / Consolas.
///
/// ⚠ `system-ui` and the `ui-*` keywords draw as the OS's PRIVATE face on macOS
/// (`.SF NS`), which is never embedded. They take the nearest public generic, and
/// `matched` then differs from what was asked — so the plot SAYS so (§13.2).
fn generic(name: &str) -> Option<&'static [&'static str]> {
    #[cfg(target_os = "macos")]
    const TABLE: [(&str, &[&str]); 5] = [
        ("sans-serif", &["Helvetica"]),
        ("serif", &["Times"]),
        ("monospace", &["Courier"]),
        ("cursive", &["Apple Chancery"]),
        ("fantasy", &["Papyrus"]),
    ];
    #[cfg(not(target_os = "macos"))]
    const TABLE: [(&str, &[&str]); 5] = [
        ("sans-serif", &["Arial"]),
        ("serif", &["Times New Roman"]),
        ("monospace", &["Consolas", "Courier New"]),
        ("cursive", &["Comic Sans MS"]),
        ("fantasy", &["Impact"]),
    ];
    let key = match name.to_ascii_lowercase().as_str() {
        "system-ui" | "ui-sans-serif" | "ui-rounded" => "sans-serif".to_string(),
        "ui-serif" => "serif".to_string(),
        "ui-monospace" => "monospace".to_string(),
        other => other.to_string(),
    };
    TABLE.iter().find(|(g, _)| *g == key).map(|(_, v)| *v)
}

/// The installed family spelled `name`, as the font itself spells it.
///
/// ⚠ **Case-INSENSITIVE, because CSS family matching is** — the canvas draws
/// `helvetica neue` as Helvetica Neue. fontdb's own `query` compares bytes, so
/// without this a drafter's lower-case style plots in the standard face while the
/// screen shows the real one.
///
/// ⚠ Any of the face's names counts (fontdb records each language's). A private
/// family cannot be found here because `load` removed it — typed by name, it
/// falls through to the stack's next entry like any absent family, which is what
/// the webview does with it too.
fn canonical(db: &fontdb::Database, name: &str) -> Option<String> {
    db.faces()
        .flat_map(|f| f.families.iter())
        .map(|(n, _)| n)
        .find(|n| n.eq_ignore_ascii_case(name))
        .cloned()
}

/// Walk a CSS stack in ORDER; the first installed family wins, and bold/italic
/// pick the nearest face of it by CSS's own matching (fontdb implements it).
///
/// Returns the face and the family it was found under — which may differ from
/// the name asked (a generic resolves to a real family), and the caller REPORTS
/// that rather than refusing it.
fn resolve(db: &fontdb::Database, stack: &str, bold: bool, italic: bool) -> Option<(fontdb::ID, String)> {
    for raw in stack.split(',') {
        // ⚠⚠ QUOTES OFF — the shipped `Standard` style is
        // `"Helvetica Neue", Helvetica, Arial, sans-serif`, and a quoted name
        // compared as-is never matches. The Linux path learned this against
        // fontconfig; it is the same bug here.
        let name = raw.replace(['"', '\''], "");
        let name = name.trim();
        if name.is_empty() {
            continue;
        }
        let candidates: Vec<&str> = match generic(name) {
            Some(real) => real.to_vec(),
            None => vec![name],
        };
        for candidate in candidates {
            let Some(family) = canonical(db, candidate) else {
                continue;
            };
            let query = fontdb::Query {
                families: &[fontdb::Family::Name(&family)],
                weight: if bold { fontdb::Weight::BOLD } else { fontdb::Weight::NORMAL },
                stretch: fontdb::Stretch::Normal,
                style: if italic { fontdb::Style::Italic } else { fontdb::Style::Normal },
            };
            if let Some(id) = db.query(&query) {
                return Some((id, family));
            }
        }
    }
    None
}

/// `font_for` on macOS and Windows. ⚠ A blank stack, or one naming only absent
/// or private families, is `None` — unlike `fc-match`, which always answers.
pub(super) fn font_for(stack: &str, bold: bool, italic: bool) -> Option<FontMatch> {
    font_for_in(database(), stack, bold, italic)
}

fn font_for_in(db: &fontdb::Database, stack: &str, bold: bool, italic: bool) -> Option<FontMatch> {
    let (id, matched) = resolve(db, stack, bold, italic)?;
    let path = match &db.face(id)?.source {
        fontdb::Source::File(p) | fontdb::Source::SharedFile(p, _) => p.to_string_lossy().into_owned(),
        fontdb::Source::Binary(_) => String::new(),
    };
    let bytes = db.with_face_data(id, |data, index| single_face(data, index as usize))??;
    Some(FontMatch {
        matched,
        path,
        base64: base64_encode(&bytes),
    })
}

// ─── one face out of a collection ─────────────────────────────────────────

/// Face `index` of a font FILE, as a standalone single-face font.
///
/// ⚠⚠ **WHY THIS IS IN RUST AND NOT TYPESCRIPT.** Most of macOS's system families
/// are `.ttc` COLLECTIONS (Helvetica, Helvetica Neue, Avenir Next, Menlo, Times,
/// Courier — 128 of the files on this Mac), and `plotPdf.ts` hands `font_for`'s
/// bytes to pdf-lib's `embedFont`, whose fontkit returns a COLLECTION for a `.ttc`
/// and cannot embed one: the plot would fall back to the standard faces without
/// a word. Redline splits in TypeScript because its web preview gets bytes from
/// the browser too and both must share one rule; Draft has ONE source of bytes,
/// and it is here. Splitting here keeps `font_for`'s contract whole — **its bytes
/// are a face `embedFont` accepts, whatever the file was** — so `plotPdf.ts` needs
/// no knowledge of collections, and one face crosses the IPC boundary instead of
/// the whole collection (Helvetica Neue's file is 14 faces; base64 of all of it,
/// per style variant, for one face's worth of use).
///
/// ⚠ **Ported from Redline's `extractFace`** (`amalgative_redline/src/engine/
/// fonts/sfnt.ts`), same layout and the same two decisions: table checksums are
/// copied and `head.checkSumAdjustment` is not recomputed (it covers the whole
/// file, fontkit does not check it, and subsetting rewrites the tables anyway).
///
/// ⚠⚠ **The face's OWN sfnt version is copied into the new header**, so a CFF
/// face inside a collection comes out starting `OTTO` — which is what
/// `plotPdf.ts`'s `isCffFont` reads to embed it WHOLE rather than through the
/// subsetter that corrupts CFF. Writing a fixed TrueType tag here would silently
/// undo that rule for every CFF collection (the Hiragino families are CFF `.ttc`s).
///
/// `None` for an index outside the file or a file cut off mid-table — never the
/// raw collection, which is the one answer the caller cannot use.
pub(super) fn single_face(data: &[u8], index: usize) -> Option<Vec<u8>> {
    let u16_at = |o: usize| -> Option<usize> { Some(u16::from_be_bytes(data.get(o..o + 2)?.try_into().ok()?) as usize) };
    let u32_at = |o: usize| -> Option<u32> { Some(u32::from_be_bytes(data.get(o..o + 4)?.try_into().ok()?)) };

    if data.len() < 12 {
        return None;
    }
    if &data[0..4] != b"ttcf" {
        // A single font: it IS the face, and the only index it has is 0.
        return (index == 0).then(|| data.to_vec());
    }
    let count = u32_at(8)? as usize;
    if count > 1024 || index >= count {
        return None;
    }
    let at = u32_at(12 + 4 * index)? as usize;
    let tables = u16_at(at + 4)?;

    struct Table {
        record: [u8; 8], // tag + checksum, copied as they are
        offset: usize,
        length: usize,
    }
    let mut list = Vec::with_capacity(tables);
    for i in 0..tables {
        let r = at + 12 + 16 * i;
        let offset = u32_at(r + 8)? as usize;
        let length = u32_at(r + 12)? as usize;
        // ⚠ A table running past the file is a cut-off file — refused rather
        // than copied short, which would hand fontkit a face it chokes on later.
        if offset.checked_add(length)? > data.len() {
            return None;
        }
        list.push(Table {
            record: data.get(r..r + 8)?.try_into().ok()?,
            offset,
            length,
        });
    }

    let head = 12 + 16 * list.len();
    let body: usize = list.iter().map(|t| (t.length + 3) & !3).sum();
    let mut out = vec![0u8; head + body];
    // The face's own offset table: sfnt version (`OTTO` or 0x00010000), table
    // count and the three search fields.
    out[0..12].copy_from_slice(data.get(at..at + 12)?);
    let mut data_at = head;
    for (i, t) in list.iter().enumerate() {
        let r = 12 + 16 * i;
        out[r..r + 8].copy_from_slice(&t.record);
        out[r + 8..r + 12].copy_from_slice(&(data_at as u32).to_be_bytes());
        out[r + 12..r + 16].copy_from_slice(&(t.length as u32).to_be_bytes());
        out[data_at..data_at + t.length].copy_from_slice(&data[t.offset..t.offset + t.length]);
        data_at += (t.length + 3) & !3;
    }
    Some(out)
}

/// ⚠ The names shout on purpose — the subject of the test in the reader's eye,
/// this repository's house style — and the allow is scoped to this module, as
/// `font_tests`' is.
#[allow(non_snake_case)]
#[cfg(test)]
mod tests {
    use super::*;

    /// Decode the base64 `font_for` returns — the bytes `plotPdf.ts` will embed.
    fn bytes_of(m: &FontMatch) -> Vec<u8> {
        let table = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = Vec::new();
        let mut buf = 0u32;
        let mut bits = 0;
        for c in m.base64.bytes().filter(|&c| c != b'=') {
            let v = table.iter().position(|&t| t == c).expect("base64 alphabet") as u32;
            buf = (buf << 6) | v;
            bits += 6;
            if bits >= 8 {
                bits -= 8;
                out.push((buf >> bits) as u8);
            }
        }
        out
    }

    /// ⚠⚠ The EMBED PATH'S view of the bytes: parse them as fontkit would be
    /// handed them. Exactly one face, or the bytes are a collection (or nothing).
    fn as_one_face(bytes: &[u8]) -> fontdb::FaceInfo {
        let mut db = fontdb::Database::new();
        db.load_font_data(bytes.to_vec());
        let faces: Vec<_> = db.faces().cloned().collect();
        assert_eq!(faces.len(), 1, "the bytes hold {} faces, not one", faces.len());
        faces.into_iter().next().unwrap()
    }

    const STANDARD: &str = "\"Helvetica Neue\", Helvetica, Arial, sans-serif";
    const RESTRICTED: &str = "Ayuthaya, sans-serif";

    #[test]
    fn this_computer_lists_its_families() {
        let list = families();
        eprintln!("{} families, {} faces", list.len(), database().faces().count());
        // ⚠ The vacuity guard: every assertion below is about CONTENTS, and an
        // empty list — what this command answered on a Mac before — passes them all.
        assert!(list.len() > 10, "only {} families listed", list.len());
        #[cfg(target_os = "macos")]
        assert!(list.iter().any(|f| f == "Helvetica"), "Helvetica is not listed");
        #[cfg(target_os = "windows")]
        assert!(list.iter().any(|f| f == "Arial"), "Arial is not listed");

        let private: Vec<_> = list.iter().filter(|f| f.starts_with('.')).collect();
        assert!(private.is_empty(), "the OS's private families are offered: {private:?}");
        for f in &list {
            assert!(!f.trim().is_empty(), "a blank family reached the list");
        }
        let mut expected = list.clone();
        expected.sort_by_key(|f| f.to_lowercase());
        assert_eq!(expected, list, "not in case-insensitive order");
        let mut deduped = list.clone();
        deduped.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
        assert_eq!(deduped.len(), list.len(), "the list carries duplicates");
    }

    /// ⚠⚠ The macOS private set is real and LARGE — and removed from the
    /// DATABASE, so no path resolves it, not just no list shows it.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_private_family_is_never_resolved() {
        // The control: fontdb itself DOES see them, so the assertions below are
        // about our filter and not about an OS that has none.
        let mut raw = fontdb::Database::new();
        raw.load_system_fonts();
        let seen = raw.faces().filter(|f| preferred_family(f).starts_with('.')).count();
        assert!(seen > 10, "expected macOS's private families, found {seen}");

        assert!(database().faces().all(|f| !preferred_family(f).starts_with('.')));
        assert!(font_for(".SF NS", false, false).is_none(), "a private family resolved");
        // ⚠⚠ The SF faces' ENGLISH name is public-looking — `System Font` — with
        // `.SF NS` as an alias and `.SFNS-Regular` as the PostScript name. Both
        // the alias and the English name must be gone, not just the `.` spelling.
        assert!(font_for("System Font", false, false).is_none(), "the SF face resolved by its English name");
        assert!(!families().iter().any(|f| f == "System Font"), "the SF face is offered");
        let next = font_for(".SF NS, Helvetica", false, false).expect("the stack continues");
        assert_eq!(next.matched, "Helvetica");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_standard_stack_resolves_to_its_FIRST_family() {
        let hit = font_for(STANDARD, false, false).expect("the Standard style resolves");
        assert_eq!(hit.matched, "Helvetica Neue", "the quotes or the order were lost");
        assert!(hit.path.ends_with("HelveticaNeue.ttc"), "from {}", hit.path);
    }

    #[test]
    fn an_absent_family_falls_through_to_the_next() {
        let hit = font_for("NoSuchFont, Arial", false, false).expect("Arial is installed");
        assert_eq!(hit.matched, "Arial");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_stack_honours_its_ORDER() {
        assert_eq!(font_for("Helvetica, Arial", false, false).unwrap().matched, "Helvetica");
        assert_eq!(font_for("Arial, Helvetica", false, false).unwrap().matched, "Arial");
    }

    /// CSS family names match case-insensitively; so must the plot.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_family_matches_whatever_its_CASE() {
        let hit = font_for("helvetica neue, sans-serif", false, false).unwrap();
        assert_eq!(hit.matched, "Helvetica Neue", "fell through to the generic");
    }

    /// ⚠⚠ A generic resolves to what the SCREEN draws, not fontdb's default.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_generic_resolves_to_what_WebKit_draws() {
        assert_eq!(font_for("NoSuchFont, sans-serif", false, false).unwrap().matched, "Helvetica");
        assert_eq!(font_for("serif", false, false).unwrap().matched, "Times");
        assert_eq!(font_for("monospace", false, false).unwrap().matched, "Courier");
        // A private-face generic takes the public one, and says so by name.
        assert_eq!(font_for("system-ui", false, false).unwrap().matched, "Helvetica");
    }

    #[test]
    fn a_blank_or_absent_stack_is_None() {
        assert!(font_for("", false, false).is_none());
        assert!(font_for("   ", false, false).is_none());
        assert!(font_for("\"\", ''", false, false).is_none(), "quotes alone are not a family");
        // ⚠ Unlike `fc-match`, which answers the system default for anything.
        assert!(font_for("Nonexistent Font Name ZZZ", false, false).is_none());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn bold_and_italic_pick_the_nearest_face() {
        let face = |b, i| as_one_face(&bytes_of(&font_for(STANDARD, b, i).unwrap()));
        let regular = face(false, false);
        let bold = face(true, false);
        let italic = face(false, true);
        let both = face(true, true);

        assert!(regular.weight.0 < 600 && regular.style == fontdb::Style::Normal);
        assert!(bold.weight.0 >= 600, "bold picked weight {}", bold.weight.0);
        assert_eq!(bold.style, fontdb::Style::Normal);
        assert!(italic.weight.0 < 600, "italic picked weight {}", italic.weight.0);
        assert_ne!(italic.style, fontdb::Style::Normal, "italic picked an upright face");
        assert!(both.weight.0 >= 600 && both.style != fontdb::Style::Normal);
        // ⚠ Four DIFFERENT faces — a resolver ignoring the flags returns one face
        // four times, and each assertion above could be satisfied separately by
        // luck of which one it returned.
        let names = [&regular, &bold, &italic, &both].map(|f| f.post_script_name.clone());
        assert_eq!(names, ["HelveticaNeue", "HelveticaNeue-Bold", "HelveticaNeue-Italic", "HelveticaNeue-BoldItalic"]);
    }

    /// ⚠⚠ **THE COLLECTION TRAP.** Helvetica Neue ships as a `.ttc`; fontkit
    /// cannot embed a collection. What comes back must be ONE face.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_collection_face_comes_back_as_ONE_face() {
        let hit = font_for(STANDARD, false, false).unwrap();
        let bytes = bytes_of(&hit);
        let file = std::fs::read(&hit.path).unwrap();
        assert_eq!(&file[0..4], b"ttcf", "the control: the file on disk IS a collection");

        assert_ne!(&bytes[0..4], b"ttcf", "the raw collection came back");
        assert_eq!(&bytes[0..4], &[0, 1, 0, 0], "a TrueType face keeps its own sfnt tag");
        assert_eq!(as_one_face(&bytes).post_script_name, "HelveticaNeue");
        assert!(bytes.len() < file.len() / 3, "{} of the file's {} bytes", bytes.len(), file.len());
    }

    /// ⚠⚠ A CFF face inside a collection must come out `OTTO`, or `isCffFont`
    /// sends it through the subsetter that corrupts CFF.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_CFF_face_in_a_collection_keeps_its_OTTO_tag() {
        let db = database();
        // Found by content, not by name: the first collection face whose own
        // offset table says CFF.
        let found = db.faces().find_map(|f| {
            let fontdb::Source::File(path) = &f.source else { return None };
            let file = std::fs::read(path).ok()?;
            if &file[0..4] != b"ttcf" {
                return None;
            }
            let at = u32::from_be_bytes(file[12 + 4 * f.index as usize..][..4].try_into().ok()?) as usize;
            (&file[at..at + 4] == b"OTTO").then(|| (preferred_family(f), f.post_script_name.clone(), file, f.index))
        });
        let Some((family, ps, file, index)) = found else {
            panic!("no CFF collection on this Mac — the Hiragino families are expected");
        };
        let one = single_face(&file, index as usize).expect("the face extracts");
        assert_eq!(&one[0..4], b"OTTO", "{family} lost its CFF tag");
        assert_eq!(as_one_face(&one).post_script_name, ps);
    }

    #[test]
    fn single_face_refuses_what_it_cannot_split() {
        // A single font is itself at index 0 and nothing at any other index.
        let single = [0u8, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        assert_eq!(single_face(&single, 0).as_deref(), Some(&single[..]));
        assert!(single_face(&single, 1).is_none());
        // Too short to be a font at all.
        assert!(single_face(b"ttcf", 0).is_none());
        // A collection claiming one face whose directory points past the end.
        let mut cut = b"ttcf".to_vec();
        cut.extend([0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 16]);
        assert!(single_face(&cut, 0).is_none(), "a cut-off collection was split");
        assert!(single_face(&cut, 1).is_none(), "an index past the count");

        // ⚠ One face, one table, whose DATA runs past the end of the file. The
        // control first: the same table 4 bytes long extracts — so the refusal
        // below is the length check speaking, not an earlier bounds miss.
        let one_table = |length: u32| {
            let mut f = b"ttcf".to_vec();
            f.extend([0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 16]); // one face, at 16
            f.extend([0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]); // TrueType, one table
            f.extend(b"head");
            f.extend([0, 0, 0, 0, 0, 0, 0, 44]); // checksum, data at 44
            f.extend(length.to_be_bytes());
            f.extend([1, 2, 3, 4]); // 4 bytes of table data
            f
        };
        let whole = single_face(&one_table(4), 0).expect("the control extracts");
        assert_eq!(&whole[0..4], &[0, 1, 0, 0]);
        assert_eq!(&whole[28..32], &[1, 2, 3, 4], "the table data followed the directory");
        assert!(single_face(&one_table(100), 0).is_none(), "a table past the end was copied short");
    }

    /// The cross-language hand-off for `tools/fontEmbedProbe.ts`: when the probe
    /// asks, write what `font_for` answers for the Standard stack (regular and
    /// bold) where it says, so the TypeScript plot path embeds the EXACT bytes
    /// the app would. Without the variable this asserts only that it answered.
    #[test]
    fn probe_dump_for_the_plot_path() {
        let regular = font_for(STANDARD, false, false);
        let bold = font_for(STANDARD, true, false);
        assert!(regular.is_some() && bold.is_some(), "the Standard stack did not resolve");
        // ⚠ A face whose OS/2 fsType is Restricted License, for the probe's
        // "must NOT embed" half. Ayuthaya ships with macOS (Supplemental) and is
        // one of the three restricted faces measured there on 2026-09-30. The
        // RESOLVER still returns it — the licence is the plot's decision, and the
        // screen draws it — so this pins that it is found, not that it is refused.
        let restricted = if cfg!(target_os = "macos") {
            let hit = font_for(RESTRICTED, false, false);
            assert_eq!(hit.as_ref().map(|m| m.matched.as_str()), Some("Ayuthaya"));
            hit
        } else {
            None
        };
        if let Ok(out) = std::env::var("DRAFT_FONT_PROBE_OUT") {
            let json = serde_json::json!({
                "stack": STANDARD,
                "regular": regular,
                "bold": bold,
                "restrictedStack": RESTRICTED,
                "restricted": restricted,
            });
            std::fs::write(out, json.to_string()).expect("the probe file is writable");
        }
    }
}
