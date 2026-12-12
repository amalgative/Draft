//! The host side of the conversion seam (`spec.md` §13.2): reading a file's bytes
//! for the TypeScript router in `src/io/convert/`, which identifies the file and
//! hands it to Draft's own readers.
//!
//! ⛔⛔ **Draft never runs an outside program to open a file** (ruled 2026-10-19).
//! This module used to also find an optional external DWG converter on disk, run
//! it, and stage and clean its scratch directories (`find_executable`,
//! `run_converter`, `make_scratch`, `read_converter_output`, `cleanup_scratch`,
//! with `host_platform` choosing its paths). All of that was removed with the
//! hook, and so was `read_file_head_base64`, which nothing ever called.

/// Read a whole file as base64.
///
/// Base64 because `invoke` serialises to JSON and a `Vec<u8>` would arrive in the
/// frontend as an object of numbered keys — the same reason `write_file_bytes`
/// already takes it that way.
#[tauri::command]
pub fn read_file_base64(path: String) -> Result<String, String> {
    use base64::Engine;
    let bytes = std::fs::read(&path).map_err(|e| format!("{path}: {e}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}
