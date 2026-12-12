//! Printer enumeration and spooling — `spec_hard.md` §H3.1/§H3.3.
//!
//! ⚠⚠ **This module spools a file; it never composes one.** §H3.1 decided that
//! printing is *"an export followed by a spool"*: TypeScript composes the exact
//! bytes and hands this a path. Nothing here knows about pages, scale or
//! markups, and adding that knowledge would put half the print pipeline behind a
//! platform boundary where it cannot be tested.
//!
//! ⚠ **THIS FILE IS VENDORED AND BYTE-COMPARED, so it must not name a module
//! only one of its repos has.** The composer is `engine/print/compose.ts` in the
//! Editor and `engine/export/plotPdf.ts` in Draft. These lines said `compose.ts`
//! three times, which was correct where the file was written and dead where it
//! was vendored — and the guard that keeps the two copies identical is exactly
//! what stopped either side fixing it alone. Found 2026-08-14 by a comment sweep
//! looking for names that resolve nowhere.
//!
//! ⚠⚠ **`print-scaling` IS THE 1:1 PROMISE, and it lives here rather than in
//! the bytes.** CUPS scales a job to the destination media by default, so a
//! faithfully-composed 36×24 sheet sent to a letter printer comes out shrunk —
//! and §H3.3's gate is that a drawing printed at `mode: "actual"` measures the
//! same distance under a physical ruler as its own scale bar claims. Composing
//! correctly and spooling with the default scaling would fail that gate while
//! every byte in the file was right.
//!
//! ⚠ Arguments are passed as ARGV, never through a shell. A printer name is
//! user-supplied text and `sh -c` would make it executable.

use std::process::Command;

/// A printer the user can send to.
#[derive(serde::Serialize, Debug, PartialEq)]
pub struct PrinterInfo {
    /// Queue name as the spooler knows it — what `lp -d` takes.
    pub id: String,
    /// Human label; equals `id` on CUPS, which has no separate display name.
    pub name: String,
    pub is_default: bool,
    /// Media the queue advertises. Empty when the platform does not say.
    pub media: Vec<String>,
}

/// How to spool. Mirrors the TypeScript `SpoolOptions`.
#[derive(serde::Deserialize, Debug)]
pub struct SpoolOptions {
    pub copies: u32,
    pub collate: bool,
    /// "none" | "long" | "short"
    pub duplex: String,
    /// Which INPUT TRAY to draw paper from, or None for the queue's default.
    ///
    /// ⚠⚠ **A tray is a PPD option name, not an IPP attribute**, and that is
    /// the whole trap. `media-source` is what the IPP model calls it and what
    /// a reader expects to send; the drivers actually installed on a desktop
    /// are PPD-based and call it `InputSlot`, which is what `lpoptions -p q -l`
    /// prints. Sending the IPP spelling to a PPD queue is accepted, logged as
    /// unknown, and quietly ignored — **the job prints from the wrong tray with
    /// no error anywhere**, which is the same shape as `print-scaling` above.
    ///
    /// ⚠ Carried as the option's own STRING, taken verbatim from the list the
    /// queue itself printed. Draft never invents a tray name.
    #[serde(default)]
    pub input_slot: Option<String>,
    pub grayscale: bool,
    /// ⚠ "none" preserves 1:1 and is what `mode: "actual"` must send. "fit"
    /// lets the driver scale — only correct when the composer already decided
    /// the sheet is the media.
    pub scaling: String,
    pub job_name: Option<String>,
}

/// Parse `lpstat -a` output into queue names.
///
/// Each line is `<queue> accepting requests since <date>`; the queue name is the
/// first whitespace-delimited field.
///
/// ⚠ Split out as a pure function so it can be tested without CUPS. The parsing
/// is where this has any chance of being wrong; the `Command` call around it is
/// not something a unit test can exercise anyway.
pub fn parse_lpstat_accepting(out: &str) -> Vec<String> {
    out.lines()
        .filter_map(|l| l.split_whitespace().next())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect()
}

/// Parse the default queue out of `lpstat -d`.
///
/// The line reads `system default destination: <queue>`; when there is no
/// default it reads `no system default destination`, which must yield `None`
/// rather than the word "destination".
pub fn parse_lpstat_default(out: &str) -> Option<String> {
    for line in out.lines() {
        let l = line.trim();
        if l.starts_with("no system default") {
            return None;
        }
        if let Some((_, rest)) = l.split_once("destination:") {
            let name = rest.trim();
            if !name.is_empty() {
                return Some(name.to_string());
            }
        }
    }
    None
}

/// The input trays a queue offers, parsed out of `lpoptions -p <q> -l`.
///
/// ⚠⚠ **PURE, because the parsing is the only part that can be wrong.** The
/// `Command` call around it is not something a unit test can exercise —
/// `parse_lpstat_accepting` above is here for the same reason and says so.
///
/// The line looks like:
///
/// ```text
/// InputSlot/Media Source: *Auto Tray1 Tray2 Manual
/// ```
///
/// ⚠ **The `*` marks the CURRENT choice and is not part of the name.** Left on,
/// Draft would send `-o InputSlot=*Auto` — a value no driver has — and the job
/// would fall back to the default tray, printing correctly from the wrong place
/// with nothing said.
///
/// ⚠ **The keyword before the `/` is the one to match**, not the human label
/// after it: the label is localised, so a German CUPS prints
/// `InputSlot/Papiereinzug:` and a match on the label finds nothing on the
/// machine most likely to need a tray chosen.
///
/// ⚠ Some drivers spell it `MediaSource`. Both are accepted; the first one
/// found wins, because a PPD carrying both would list them as one option under
/// two names rather than as two different trays.
pub fn parse_input_slots(out: &str) -> Vec<String> {
    for line in out.lines() {
        let (key, rest) = match line.split_once(':') {
            Some(pair) => pair,
            None => continue,
        };
        let keyword = key.split('/').next().unwrap_or("").trim();
        if !keyword.eq_ignore_ascii_case("InputSlot") && !keyword.eq_ignore_ascii_case("MediaSource")
        {
            continue;
        }
        let slots: Vec<String> = rest
            .split_whitespace()
            .map(|v| v.trim_start_matches('*').to_string())
            .filter(|v| !v.is_empty())
            .collect();
        if !slots.is_empty() {
            return slots;
        }
    }
    Vec::new()
}

/// Which tray is currently selected on a queue, if the list marks one.
///
/// ⚠ Separate from the list above because the `*` is the only thing that says
/// so, and a caller that wanted the default would otherwise have to re-parse
/// the same line with different rules.
pub fn parse_default_input_slot(out: &str) -> Option<String> {
    for line in out.lines() {
        let (key, rest) = line.split_once(':')?;
        let keyword = key.split('/').next().unwrap_or("").trim();
        if !keyword.eq_ignore_ascii_case("InputSlot") && !keyword.eq_ignore_ascii_case("MediaSource")
        {
            continue;
        }
        return rest
            .split_whitespace()
            .find(|v| v.starts_with('*'))
            .map(|v| v.trim_start_matches('*').to_string());
    }
    None
}

/// One paper a queue offers, and the part of it the printer can actually mark.
///
/// ⚠ **POINTS, and PORTRAIT as the queue describes the paper** — the PPD's own
/// frame, origin at the lower left. Which way a landscape job is turned onto
/// the paper is the driver's business, so a caller that needs a landscape
/// border swaps the axes itself rather than this guessing a rotation.
#[derive(serde::Serialize, Debug, PartialEq, Clone)]
pub struct MediaArea {
    /// The queue's own keyword for the paper (`Letter`, `A4`, `na_letter_8.5x11in`).
    pub name: String,
    pub width: f64,
    pub height: f64,
    /// How far in from each edge the printer can print.
    pub left: f64,
    pub bottom: f64,
    pub right: f64,
    pub top: f64,
}

/// The `Keyword` and quoted value of a PPD line `*Main Keyword/Label: "value"`.
fn ppd_entry<'a>(line: &'a str, main: &str) -> Option<(&'a str, &'a str)> {
    let rest = line.strip_prefix('*')?.strip_prefix(main)?;
    // ⚠ A SPACE must follow the main keyword: `*DefaultImageableArea:` and
    // `*ImageableAreaX` are other keywords, and `*?ImageableArea:` is PostScript.
    let rest = rest.strip_prefix(' ')?;
    let (spec, value) = rest.split_once(':')?;
    let keyword = spec.split('/').next()?.trim();
    let value = value.trim().strip_prefix('"')?.split('"').next()?;
    if keyword.is_empty() {
        return None;
    }
    Some((keyword, value))
}

fn numbers(value: &str) -> Vec<f64> {
    value.split_whitespace().filter_map(|n| n.parse::<f64>().ok()).collect()
}

/// Every paper in a PPD that has BOTH a `*PaperDimension` and an `*ImageableArea`.
///
/// ⚠⚠ **PURE, for the reason `parse_input_slots` gives**, and tested against a
/// real PPD's lines as well as written ones.
///
/// ```text
/// *ImageableArea Letter/US Letter: "8 8 604 776"      llx lly urx ury, points
/// *PaperDimension Letter/US Letter: "612 792"         width height, points
/// ```
///
/// ⚠⚠ **A paper with no `*ImageableArea` is LEFT OUT, never given a zero
/// border.** Zero would tell the caller the printer prints to the very edge —
/// the one answer guaranteed to cut lines off on a printer that does not. Left
/// out, the caller has no answer for that paper and says so.
///
/// ⚠ So is an area that does not fit inside its paper or is inside out. A tiny
/// overshoot (a borderless size written `"-0.5 0 612.5 792"`) is clamped to
/// zero rather than dropped: the printer is saying it reaches the edge.
pub fn parse_ppd_imageable_areas(ppd: &str) -> Vec<MediaArea> {
    let mut dims: Vec<(String, f64, f64)> = Vec::new();
    let mut areas: Vec<(String, [f64; 4])> = Vec::new();
    for raw in ppd.lines() {
        let line = raw.trim_end_matches('\r');
        if let Some((k, v)) = ppd_entry(line, "PaperDimension") {
            if let [w, h] = numbers(v)[..] {
                dims.push((k.to_string(), w, h));
            }
        } else if let Some((k, v)) = ppd_entry(line, "ImageableArea") {
            if let [a, b, c, d] = numbers(v)[..] {
                areas.push((k.to_string(), [a, b, c, d]));
            }
        }
    }
    let mut out = Vec::new();
    for (name, [llx, lly, urx, ury]) in areas {
        let Some((_, w, h)) = dims.iter().find(|(k, _, _)| *k == name) else {
            continue;
        };
        let (w, h) = (*w, *h);
        if !(w > 0.0 && h > 0.0 && urx > llx && ury > lly) {
            continue;
        }
        const SLACK: f64 = 1.0;
        if llx < -SLACK || lly < -SLACK || urx > w + SLACK || ury > h + SLACK {
            continue;
        }
        out.push(MediaArea {
            name,
            width: w,
            height: h,
            left: llx.max(0.0),
            bottom: lly.max(0.0),
            right: (w - urx).max(0.0),
            top: (h - ury).max(0.0),
        });
    }
    out
}

/// The request path for a queue's PPD on the CUPS scheduler.
///
/// ⚠ Percent-encoded byte by byte: the name is user-chosen text, and a space,
/// `?`, `#` or a line break left raw would make it a different request.
pub fn ppd_request_path(printer: &str) -> String {
    let mut p = String::from("/printers/");
    for b in printer.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            p.push(b as char);
        } else {
            p.push_str(&format!("%{b:02X}"));
        }
    }
    p.push_str(".ppd");
    p
}

/// The body of an HTTP/1.x reply, or why there is none. Only `200` has one.
pub fn http_body(reply: &[u8]) -> Result<String, String> {
    let text = String::from_utf8_lossy(reply);
    let (head, body) = text
        .split_once("\r\n\r\n")
        .ok_or_else(|| "The print scheduler sent no complete reply.".to_string())?;
    let status = head.lines().next().unwrap_or("");
    let code = status.split_whitespace().nth(1).unwrap_or("");
    if code != "200" {
        return Err(format!("The print scheduler answered \"{}\".", status.trim()));
    }
    Ok(body.to_string())
}

/// What the Windows script below prints: `name|w|h|x|y|pw|ph` per paper, in
/// HUNDREDTHS OF AN INCH (`PaperSize` and `PageSettings.PrintableArea`).
///
/// ⚠ Split from the RIGHT, because a paper's NAME is the driver's free text and
/// the six numbers are not.
pub fn parse_windows_printable_areas(out: &str) -> Vec<MediaArea> {
    let mut res = Vec::new();
    for line in out.lines() {
        let parts: Vec<&str> = line.trim().rsplitn(7, '|').collect();
        if parts.len() != 7 {
            continue;
        }
        let n: Vec<f64> = parts[..6].iter().rev().filter_map(|v| v.trim().parse::<f64>().ok()).collect();
        let [w, h, x, y, pw, ph] = n[..] else { continue };
        if !(w > 0.0 && h > 0.0 && pw > 0.0 && ph > 0.0) {
            continue;
        }
        let pt = |hundredths: f64| (hundredths * 0.72).max(0.0);
        res.push(MediaArea {
            name: parts[6].trim().to_string(),
            width: w * 0.72,
            height: h * 0.72,
            left: pt(x),
            top: pt(y),
            right: pt(w - x - pw),
            bottom: pt(h - y - ph),
        });
    }
    res
}

#[cfg(unix)]
fn cups_get(path: &str) -> Result<String, String> {
    use std::io::{Read, Write};
    use std::time::Duration;
    let request = format!("GET {path} HTTP/1.0\r\nHost: localhost\r\n\r\n");
    let limit = Some(Duration::from_secs(3));
    let mut reply = Vec::new();
    // ⚠ The scheduler's own socket first — what `lpoptions` itself talks to —
    // then its port. Either serves a queue's PPD to any local user, where the
    // file under /etc/cups/ppd is usually readable by root and `lp` only.
    for sock in ["/run/cups/cups.sock", "/var/run/cups/cups.sock", "/private/var/run/cupsd"] {
        if let Ok(mut s) = std::os::unix::net::UnixStream::connect(sock) {
            let _ = s.set_read_timeout(limit);
            let _ = s.set_write_timeout(limit);
            if s.write_all(request.as_bytes()).is_ok() && s.read_to_end(&mut reply).is_ok() {
                return http_body(&reply);
            }
            reply.clear();
        }
    }
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], 631));
    let mut s = std::net::TcpStream::connect_timeout(&addr, Duration::from_secs(2))
        .map_err(|e| format!("Could not reach the print scheduler ({e})."))?;
    let _ = s.set_read_timeout(limit);
    let _ = s.set_write_timeout(limit);
    s.write_all(request.as_bytes()).map_err(|e| e.to_string())?;
    s.read_to_end(&mut reply).map_err(|e| e.to_string())?;
    http_body(&reply)
}

/// The papers this queue offers and how much of each it can print — the
/// IMAGEABLE AREA a "fit to paper" should fill.
///
/// ⚠⚠ **An `Err` or an empty list means UNKNOWN, and the caller must SAY so**
/// rather than guess: it falls back to its own stated border. Printing never
/// depends on this answer, exactly as it never depends on the tray list.
///
/// ⚠ CUPS: the queue's PPD, fetched from the scheduler (`ppd_request_path`).
/// Windows: `PageSettings.PrintableArea` for each of the queue's papers.
#[tauri::command(async)]
pub fn printer_imageable_areas(printer: String) -> Result<Vec<MediaArea>, String> {
    #[cfg(target_os = "windows")]
    {
        // ⚠ The name travels in the ENVIRONMENT, never inside the script text,
        // for the reason argv is used everywhere else in this file.
        const SCRIPT: &str = "Add-Type -AssemblyName System.Drawing; \
            $s = New-Object System.Drawing.Printing.PrinterSettings; \
            $s.PrinterName = $env:PRINT_QUEUE_NAME; \
            if (-not $s.IsValid) { exit 2 }; \
            $p = $s.DefaultPageSettings; $p.Landscape = $false; \
            $c = [Globalization.CultureInfo]::InvariantCulture; \
            foreach ($z in $s.PaperSizes) { $p.PaperSize = $z; $a = $p.PrintableArea; \
              [string]::Format($c, '{0}|{1}|{2}|{3}|{4}|{5}|{6}', $z.PaperName, $z.Width, $z.Height, $a.X, $a.Y, $a.Width, $a.Height) }";
        let out = Command::new("powershell")
            .args(["-NoProfile", "-Command", SCRIPT])
            .env("PRINT_QUEUE_NAME", &printer)
            .output()
            .map_err(|e| format!("Could not ask Windows for the printable area: {e}"))?;
        if !out.status.success() {
            return Err(format!("Windows does not know a printer called \"{printer}\"."));
        }
        return Ok(parse_windows_printable_areas(&String::from_utf8_lossy(&out.stdout)));
    }
    #[cfg(not(target_os = "windows"))]
    {
        let ppd = cups_get(&ppd_request_path(&printer))?;
        Ok(parse_ppd_imageable_areas(&ppd))
    }
}

/// Build the `lp` argument vector for a job.
///
/// ⚠ Pure, and tested — this is where a wrong flag silently changes what comes
/// out of the printer, and the `print-scaling` entry is the one that decides
/// whether a scaled drawing is still to scale.
pub fn lp_args(path: &str, printer: &str, o: &SpoolOptions) -> Vec<String> {
    let mut a: Vec<String> = vec!["-d".into(), printer.into()];
    if o.copies > 1 {
        a.push("-n".into());
        a.push(o.copies.to_string());
        // Only meaningful with more than one copy; sending it always is noise
        // that some queues log as an unsupported option.
        a.push("-o".into());
        a.push(format!("collate={}", if o.collate { "true" } else { "false" }));
    }
    let sides = match o.duplex.as_str() {
        "long" => "two-sided-long-edge",
        "short" => "two-sided-short-edge",
        _ => "one-sided",
    };
    a.push("-o".into());
    a.push(format!("sides={}", sides));
    if o.grayscale {
        // ⚠ The DRIVER converts to grey. Rewriting colour operators in the PDF
        // (or rasterising) would degrade a vector drawing to do badly what this
        // does correctly — see the composer's own note on why it is not composed.
        a.push("-o".into());
        a.push("ColorModel=Gray".into());
    }
    // ⚠⚠ The 1:1 promise. Older CUPS ignores an unrecognised option rather than
    // failing the job, so sending it is safe on queues that predate it — the
    // degrade is "scaled as before", not "no print".
    a.push("-o".into());
    a.push(format!(
        "print-scaling={}",
        if o.scaling == "fit" { "fit" } else { "none" }
    ));
    // ⚠ Only when one was chosen. A queue's default tray is usually "Auto",
    // and naming it explicitly is not the same request on every driver.
    if let Some(slot) = &o.input_slot {
        if !slot.is_empty() {
            a.push("-o".into());
            a.push(format!("InputSlot={slot}"));
        }
    }
    if let Some(t) = &o.job_name {
        if !t.is_empty() {
            a.push("-t".into());
            a.push(t.clone());
        }
    }
    a.push(path.into());
    a
}

/// Printers the platform reports.
///
/// ⚠⚠ **An error here is NOT fatal to printing, and the caller depends on
/// that.** §H3.1: *"If enumeration fails, the dialog offers 'Save print-ready
/// PDF…' rather than an empty printer list — the composed artifact is useful on
/// its own, and a dialog that can only fail is worse than one that degrades."*
/// So this returns a descriptive `Err` and the UI turns it into that offer.
#[tauri::command]
pub fn printers_list() -> Result<Vec<PrinterInfo>, String> {
    #[cfg(target_os = "windows")]
    {
        let out = Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "Get-Printer | Select-Object -ExpandProperty Name",
            ])
            .output()
            .map_err(|e| format!("Could not run Get-Printer: {e}"))?;
        let text = String::from_utf8_lossy(&out.stdout);
        let names: Vec<String> = text
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect();
        if names.is_empty() {
            return Err("Windows reported no printers.".into());
        }
        return Ok(names
            .into_iter()
            .enumerate()
            .map(|(i, name)| PrinterInfo {
                id: name.clone(),
                name,
                // ⚠ Get-Printer does not order by default and the default-printer
                // query is a separate WMI call; claiming the first is default
                // would be a guess, so nothing is claimed.
                is_default: i == usize::MAX,
                media: vec![],
            })
            .collect());
    }

    #[cfg(not(target_os = "windows"))]
    {
        let out = Command::new("lpstat")
            .arg("-a")
            .output()
            .map_err(|e| format!("Could not run lpstat — is CUPS installed? ({e})"))?;
        let queues = parse_lpstat_accepting(&String::from_utf8_lossy(&out.stdout));
        if queues.is_empty() {
            return Err("No printer queues are accepting requests.".into());
        }
        let default = Command::new("lpstat")
            .arg("-d")
            .output()
            .ok()
            .and_then(|o| parse_lpstat_default(&String::from_utf8_lossy(&o.stdout)));
        Ok(queues
            .into_iter()
            .map(|q| PrinterInfo {
                is_default: default.as_deref() == Some(q.as_str()),
                id: q.clone(),
                name: q,
                media: vec![],
            })
            .collect())
    }
}

/// The input trays a queue offers, in the order the queue itself printed them.
///
/// ⚠⚠ **Not fatal, exactly like `printers_list`.** A queue whose options cannot
/// be read still prints — from its default tray — so this answers an EMPTY list
/// rather than an error, and the dialog offers nothing to choose instead of
/// refusing to print. A tray picker that could take the whole plot surface down
/// would be a worse feature than no tray picker.
///
/// ⚠ Windows is not covered and says so by answering empty: the `print` verb
/// takes no options at all there, which `print_spool` already records.
/// The tray this queue uses when nobody chooses one — the `*`-marked default.
///
/// ⚠⚠ **`parse_default_input_slot` was written, tested against real `lpoptions`
/// output, and exposed by nothing** — `cargo`'s own `dead_code` found it in two
/// seconds where no TypeScript sweep could. The cost was on screen: the tray
/// picker listed every slot and pre-selected NONE, so *"absent means the queue's
/// default"* was true and invisible, and a drafter had to pick a tray they did
/// not need in order to learn what would have happened.
///
/// ⚠ Same failure philosophy as `printer_input_slots` beside it: no CUPS, no
/// such queue, or a queue with one tray all answer `None` rather than an error.
/// **A picker that cannot name the default must still print.**
#[tauri::command]
pub fn printer_default_input_slot(printer: String) -> Result<Option<String>, String> {
    #[cfg(not(target_os = "windows"))]
    {
        let out = match Command::new("lpoptions")
            .args(["-p", &printer, "-l"])
            .output()
        {
            Ok(o) => o,
            Err(_) => return Ok(None),
        };
        return Ok(parse_default_input_slot(&String::from_utf8_lossy(&out.stdout)));
    }
    #[cfg(target_os = "windows")]
    {
        let _ = printer;
        return Ok(None);
    }
}

#[tauri::command]
pub fn printer_input_slots(printer: String) -> Result<Vec<String>, String> {
    #[cfg(not(target_os = "windows"))]
    {
        let out = match Command::new("lpoptions")
            .args(["-p", &printer, "-l"])
            .output()
        {
            Ok(o) => o,
            // ⚠ No `lpoptions` on the box is an ordinary state, not a failure:
            // CUPS may not be installed at all.
            Err(_) => return Ok(Vec::new()),
        };
        return Ok(parse_input_slots(&String::from_utf8_lossy(&out.stdout)));
    }
    #[cfg(target_os = "windows")]
    {
        let _ = printer;
        return Ok(Vec::new());
    }
}

/// Send an already-composed PDF to a printer. Returns the spooler's own reply.
///
/// ⚠ The file is spooled as-is. Everything about WHAT is on the page was decided
/// by the composer (`engine/print/compose.ts` in the Editor, `plotPdf.ts` in
/// Draft); the options here are the ones only a driver can honour.
#[tauri::command]
pub fn print_spool(path: String, printer: String, opts: SpoolOptions) -> Result<String, String> {
    if !std::path::Path::new(&path).exists() {
        return Err(format!("Nothing to print: {path} does not exist."));
    }

    #[cfg(target_os = "windows")]
    {
        // ⚠ The `print` verb takes no options — copies, duplex and colour are
        // the driver's defaults here. Stated rather than silently dropped: a
        // Windows user who asks for 3 copies gets 1 until this grows a real
        // backend, and the TS wrapper reports that.
        let _ = &opts;
        let out = Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "Start-Process",
                "-FilePath",
                &path,
                "-Verb",
                "Print",
                "-PassThru",
            ])
            .output()
            .map_err(|e| format!("Could not spool: {e}"))?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
        return Ok("Sent to the printer.".into());
    }

    #[cfg(not(target_os = "windows"))]
    {
        let args = lp_args(&path, &printer, &opts);
        let out = Command::new("lp")
            .args(&args)
            .output()
            .map_err(|e| format!("Could not run lp — is CUPS installed? ({e})"))?;
        if !out.status.success() {
            // ⚠ The spooler's OWN message, not a summary of it: `lp` names the
            // queue and the reason, and a user who is told "printing failed"
            // has nothing to act on.
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(if err.is_empty() {
                format!("lp exited with status {}", out.status)
            } else {
                err
            });
        }
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opts() -> SpoolOptions {
        SpoolOptions {
            copies: 1,
            collate: true,
            duplex: "none".into(),
            grayscale: false,
            scaling: "none".into(),
            job_name: None,
            input_slot: None,
        }
    }

    /// What `lpoptions -p <q> -l` prints on a queue with trays.
    const LPOPTIONS: &str = "PageSize/Media Size: *Letter A4 Legal\n\
        InputSlot/Media Source: *Auto Tray1 Tray2 Manual\n\
        Duplex/Two-Sided Printing: *DuplexNoTumble None\n";

    /// ⚠⚠ **REAL OUTPUT, captured verbatim from this machine's own queue**
    /// (`lpoptions -p HL-L2300D-series -l`, a Brother HL-L2300D on CUPS,
    /// 2026-08-14) — the hermetic-fixture pattern this repo uses for DXF, for
    /// the same reason: a parser tested only against a string its author wrote
    /// is a parser tested against its author's beliefs.
    ///
    /// ⚠ Note `Tray3` and `MPTray`, which the invented fixture above does not
    /// have, and note what they mean: **this is what the QUEUE advertises, not
    /// what the machine physically holds.** The PPD is shared across a series,
    /// so a single-tray printer lists trays it does not have. Draft offers the
    /// list verbatim rather than pretending to know better — a drafter chooses
    /// the tray they actually loaded.
    const REAL_LPOPTIONS: &str = concat!(
        "PageSize/Media Size: A4 A5 A6 B5 B6 EnvC5 EnvMonarch EnvDL Executive Legal *Letter\n",
        "Resolution/Resolution: *600dpi 1200dpi\n",
        "InputSlot/Media Source: *Auto Tray1 Tray2 Tray3 MPTray Manual\n",
        "MediaType/Media Type: *PLAIN THIN THICK THICKER BOND TRANS ENV ENV-THICK ENV-THIN\n",
        "brlaserEconomode/Toner save mode: *False True\n",
        "Duplex/2-Sided Printing: *None DuplexNoTumble DuplexTumble\n",
    );

    #[test]
    fn reads_a_real_queues_trays_and_skips_its_other_options() {
        assert_eq!(
            parse_input_slots(REAL_LPOPTIONS),
            vec!["Auto", "Tray1", "Tray2", "Tray3", "MPTray", "Manual"]
        );
        assert_eq!(parse_default_input_slot(REAL_LPOPTIONS).as_deref(), Some("Auto"));
    }

    #[test]
    fn does_not_mistake_another_option_for_the_tray_list() {
        // ⚠ The control, and it has teeth: `PageSize` comes FIRST and is also a
        // `Keyword/Label: *starred values` line. A parser that took the first
        // such line would answer `A4 A5 A6 …` — paper NAMES offered as trays,
        // every one of them a value `InputSlot` has never heard of, and every
        // job silently printing from the default tray.
        let slots = parse_input_slots(REAL_LPOPTIONS);
        assert!(!slots.iter().any(|s| s == "Letter" || s == "A4"), "{slots:?}");
        assert!(!slots.iter().any(|s| s == "600dpi" || s == "PLAIN"), "{slots:?}");
    }

    #[test]
    fn reads_the_trays_a_queue_offers() {
        assert_eq!(
            parse_input_slots(LPOPTIONS),
            vec!["Auto", "Tray1", "Tray2", "Manual"]
        );
    }

    #[test]
    fn the_star_marks_the_current_choice_and_is_not_part_of_the_name() {
        // ⚠ Left on, Draft would send `InputSlot=*Auto` — a value no driver
        // has — and the job would print from the DEFAULT tray with nothing
        // said. The wrong paper, and no error anywhere to explain it.
        assert!(parse_input_slots(LPOPTIONS).iter().all(|s| !s.starts_with('*')));
        assert_eq!(parse_default_input_slot(LPOPTIONS).as_deref(), Some("Auto"));
    }

    #[test]
    fn matches_the_keyword_and_not_the_localised_label() {
        // A German CUPS prints the same option under a translated label. Matching
        // the label finds nothing on exactly the machine that needed it.
        let german = "InputSlot/Papiereinzug: *Automatisch Fach1 Fach2\n";
        assert_eq!(
            parse_input_slots(german),
            vec!["Automatisch", "Fach1", "Fach2"]
        );
    }

    #[test]
    fn accepts_the_other_spelling_some_drivers_use() {
        let alt = "MediaSource/Source: *Default Upper Lower\n";
        assert_eq!(parse_input_slots(alt), vec!["Default", "Upper", "Lower"]);
    }

    #[test]
    fn a_queue_with_no_tray_option_answers_an_empty_list() {
        // ⚠ Empty is a real answer and the dialog shows no picker for it —
        // NOT an error, because such a queue prints perfectly well.
        let none = "PageSize/Media Size: *Letter A4\nDuplex/Two-Sided: *None\n";
        assert!(parse_input_slots(none).is_empty());
        assert_eq!(parse_default_input_slot(none), None);
    }

    #[test]
    fn a_tray_reaches_lp_as_the_ppd_option_name() {
        // ⚠⚠ `InputSlot`, not `media-source`. The IPP spelling is accepted by a
        // PPD queue, logged as unknown, and IGNORED — so the job prints from
        // the wrong tray and nothing anywhere reports it.
        let mut o = opts();
        o.input_slot = Some("Tray2".into());
        let a = lp_args("/tmp/j.pdf", "P", &o);
        assert!(a.iter().any(|s| s == "InputSlot=Tray2"), "{a:?}");
        assert!(!a.iter().any(|s| s.starts_with("media-source")), "{a:?}");
    }

    #[test]
    fn no_tray_chosen_sends_no_tray_option_at_all() {
        // The control: a queue's default tray is usually "Auto", and naming it
        // explicitly is not the same request on every driver.
        let a = lp_args("/tmp/j.pdf", "P", &opts());
        assert!(!a.iter().any(|s| s.starts_with("InputSlot")), "{a:?}");
        // And an empty string is the same as none, not an empty option.
        let mut o = opts();
        o.input_slot = Some(String::new());
        assert!(!lp_args("/tmp/j.pdf", "P", &o).iter().any(|s| s.starts_with("InputSlot")));
    }

    #[test]
    fn parses_lpstat_queue_names() {
        let out = "Brother_HL accepting requests since Thu 31 Jul 2026\n\
                   Office_Plotter accepting requests since Wed 30 Jul 2026\n";
        assert_eq!(
            parse_lpstat_accepting(out),
            vec!["Brother_HL".to_string(), "Office_Plotter".to_string()]
        );
    }

    #[test]
    fn ignores_blank_lines_in_lpstat() {
        assert!(parse_lpstat_accepting("\n\n   \n").is_empty());
    }

    #[test]
    fn reads_the_default_queue() {
        assert_eq!(
            parse_lpstat_default("system default destination: Office_Plotter\n"),
            Some("Office_Plotter".to_string())
        );
    }

    /// ⚠ "no system default destination" must not parse as a queue called
    /// "destination" — the caller would mark a printer that does not exist as
    /// the default and preselect it.
    #[test]
    fn no_default_is_none_not_a_bogus_name() {
        assert_eq!(parse_lpstat_default("no system default destination\n"), None);
        assert_eq!(parse_lpstat_default(""), None);
    }

    /// ⚠⚠ The 1:1 promise. Without `print-scaling=none` CUPS shrinks a 36×24
    /// sheet onto letter and §H3.3's ruler gate fails while every byte in the
    /// composed file is correct.
    #[test]
    fn actual_scaling_tells_cups_not_to_scale() {
        let a = lp_args("/tmp/j.pdf", "Plotter", &opts());
        assert!(
            a.windows(2).any(|w| w[0] == "-o" && w[1] == "print-scaling=none"),
            "missing print-scaling=none: {a:?}"
        );
    }

    #[test]
    fn fit_scaling_lets_the_driver_scale() {
        let mut o = opts();
        o.scaling = "fit".into();
        let a = lp_args("/tmp/j.pdf", "Plotter", &o);
        assert!(a.windows(2).any(|w| w[0] == "-o" && w[1] == "print-scaling=fit"));
    }

    /// ⚠ Collate is only sent alongside a copy count — some queues log it as an
    /// unsupported option when there is only one copy to collate.
    #[test]
    fn collate_rides_with_copies_only() {
        let one = lp_args("/tmp/j.pdf", "P", &opts());
        assert!(!one.iter().any(|s| s.starts_with("collate=")));
        let mut o = opts();
        o.copies = 3;
        let many = lp_args("/tmp/j.pdf", "P", &o);
        assert!(many.windows(2).any(|w| w[0] == "-n" && w[1] == "3"));
        assert!(many.iter().any(|s| s == "collate=true"));
    }

    #[test]
    fn duplex_maps_to_the_cups_sides_option() {
        for (mode, want) in [
            ("none", "sides=one-sided"),
            ("long", "sides=two-sided-long-edge"),
            ("short", "sides=two-sided-short-edge"),
        ] {
            let mut o = opts();
            o.duplex = mode.into();
            let a = lp_args("/tmp/j.pdf", "P", &o);
            assert!(a.iter().any(|s| s == want), "{mode} -> {a:?}");
        }
    }

    #[test]
    fn grayscale_is_a_driver_option() {
        let mut o = opts();
        o.grayscale = true;
        assert!(lp_args("/tmp/j.pdf", "P", &o).iter().any(|s| s == "ColorModel=Gray"));
    }

    /// ⚠⚠ **REAL PPD LINES, captured verbatim** from this machine's queue
    /// (`HL-L2300D-series`, served by CUPS 2.4 at `/printers/<q>.ppd`,
    /// 2026-10-06), with the neighbouring keywords a loose match would take.
    const REAL_PPD: &str = concat!(
        "*DefaultPageSize: Letter\n",
        "*DefaultImageableArea: Letter\n",
        "*ImageableArea A4/A4: \"8 8 587 826\"\n",
        "*ImageableArea Legal/US Legal: \"8 8 604 992\"\n",
        "*ImageableArea Letter/US Letter: \"8 8 604 776\"\n",
        "*DefaultPaperDimension: Letter\n",
        "*PaperDimension A4/A4: \"595 842\"\n",
        "*PaperDimension Legal/US Legal: \"612 1008\"\n",
        "*PaperDimension Letter/US Letter: \"612 792\"\n",
        "*?ImageableArea: \"save /cvp { _ cvi _ cvs } bind def\"\n",
    );

    fn area<'a>(all: &'a [MediaArea], name: &str) -> &'a MediaArea {
        all.iter().find(|a| a.name == name).unwrap()
    }

    #[test]
    fn reads_a_real_queues_imageable_areas_as_margins() {
        let all = parse_ppd_imageable_areas(REAL_PPD);
        assert_eq!(all.len(), 3, "{all:?}");
        let letter = area(&all, "Letter");
        assert_eq!((letter.width, letter.height), (612.0, 792.0));
        // "8 8 604 776" on 612 x 792: 8 pt at the sides and foot, 16 at the head.
        assert_eq!((letter.left, letter.bottom, letter.right, letter.top), (8.0, 8.0, 8.0, 16.0));
        let a4 = area(&all, "A4");
        assert_eq!((a4.left, a4.bottom, a4.right, a4.top), (8.0, 8.0, 8.0, 16.0));
    }

    #[test]
    fn a_paper_with_no_imageable_area_is_left_out_not_zeroed() {
        // ⚠⚠ Zero margins would say "prints to the edge" — the one wrong answer
        // that cuts lines off. Absent is UNKNOWN, and the caller says so.
        let ppd = "*PaperDimension Tabloid/11x17: \"792 1224\"\n\
                   *PaperDimension Letter/US Letter: \"612 792\"\n\
                   *ImageableArea Letter/US Letter: \"18 36 594 756\"\n";
        let all = parse_ppd_imageable_areas(ppd);
        assert_eq!(all.iter().map(|a| a.name.as_str()).collect::<Vec<_>>(), vec!["Letter"]);
        assert_eq!((all[0].left, all[0].bottom, all[0].right, all[0].top), (18.0, 36.0, 18.0, 36.0));
        // And a PPD with none at all answers nothing.
        assert!(parse_ppd_imageable_areas("*PaperDimension A4/A4: \"595 842\"\n").is_empty());
        assert!(parse_ppd_imageable_areas("").is_empty());
    }

    #[test]
    fn reads_fractional_points_crlf_and_keywords_with_dots() {
        let ppd = "*PaperDimension na_letter_8.5x11in.Borderless/US Letter (Borderless): \"612 792\"\r\n\
                   *ImageableArea na_letter_8.5x11in.Borderless/US Letter (Borderless): \"-0.5 0 612.5 792\"\r\n\
                   *PaperDimension na_letter_8.5x11in/US Letter: \"612 792\"\r\n\
                   *ImageableArea na_letter_8.5x11in/US Letter: \"12.24 12.06 599.76 779.94\"\r\n";
        let all = parse_ppd_imageable_areas(ppd);
        assert_eq!(all.len(), 2, "{all:?}");
        let full = area(&all, "na_letter_8.5x11in.Borderless");
        assert_eq!((full.left, full.right), (0.0, 0.0), "a slight overshoot is the edge");
        let std = area(&all, "na_letter_8.5x11in");
        assert!((std.left - 12.24).abs() < 1e-9 && (std.top - 12.06).abs() < 1e-9, "{std:?}");
    }

    #[test]
    fn an_area_outside_or_inside_out_of_its_paper_is_dropped() {
        let ppd = "*PaperDimension A/A: \"612 792\"\n*ImageableArea A/A: \"18 36 700 756\"\n\
                   *PaperDimension B/B: \"612 792\"\n*ImageableArea B/B: \"594 36 18 756\"\n";
        assert!(parse_ppd_imageable_areas(ppd).is_empty());
    }

    #[test]
    fn a_ppd_request_path_cannot_be_steered_by_the_queue_name() {
        assert_eq!(ppd_request_path("HL-L2300D-series"), "/printers/HL-L2300D-series.ppd");
        assert_eq!(
            ppd_request_path("a b?c#d\r\nX: y"),
            "/printers/a%20b%3Fc%23d%0D%0AX%3A%20y.ppd"
        );
        assert_eq!(ppd_request_path("../x"), "/printers/..%2Fx.ppd");
    }

    #[test]
    fn only_a_200_reply_has_a_body() {
        let ok = b"HTTP/1.0 200 OK\r\nContent-Type: application/vnd.cups-ppd\r\n\r\n*PPD-Adobe: \"4.3\"\n";
        assert_eq!(http_body(ok).unwrap(), "*PPD-Adobe: \"4.3\"\n");
        let missing = b"HTTP/1.0 404 Not Found\r\nConnection: close\r\n\r\n<html>Not Found</html>";
        assert!(http_body(missing).unwrap_err().contains("404"));
        assert!(http_body(b"HTTP/1.0 200 OK\r\n").is_err(), "a cut-off reply is not an empty PPD");
    }

    #[test]
    fn reads_windows_printable_areas_in_hundredths_of_an_inch() {
        // Letter 850 x 1100 hundredths; printable from (25, 25), 800 x 1040.
        let out = "Letter|850|1100|25|25|800|1040\r\nA|B|827|1169|0|0|827|1169\nbroken line\n";
        let all = parse_windows_printable_areas(out);
        assert_eq!(all.len(), 2, "{all:?}");
        let l = &all[0];
        assert_eq!(l.name, "Letter");
        assert!((l.width - 612.0).abs() < 1e-9 && (l.height - 792.0).abs() < 1e-9);
        assert!((l.left - 18.0).abs() < 1e-9 && (l.top - 18.0).abs() < 1e-9);
        assert!((l.right - 18.0).abs() < 1e-9 && (l.bottom - 25.2).abs() < 1e-9, "{l:?}");
        // A name with the separator in it keeps it: split from the right.
        assert_eq!(all[1].name, "A|B");
    }

    /// ⚠ The path is the LAST argument and the printer follows `-d`. A shell
    /// would make a printer name executable; argv keeps it inert.
    #[test]
    fn path_is_last_and_printer_follows_dash_d() {
        let a = lp_args("/tmp/a b.pdf", "Weird; rm -rf /", &opts());
        assert_eq!(a[0], "-d");
        assert_eq!(a[1], "Weird; rm -rf /");
        assert_eq!(a.last().unwrap(), "/tmp/a b.pdf");
    }
}
