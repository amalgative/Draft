//! The system spell checker, which is the whole of §358's feature on Linux.
//!
//! ⚠⚠ **The request was a red squiggle and a right-click list of corrections.
//! That is what a `<textarea>` does natively** — WebKitGTK draws the underline
//! and its own context menu carries the suggestions, `Ignore Spelling` and
//! `Learn Spelling`. Measured on this machine before any of it was built: seven
//! suggestions for `mispelled`, with `misspelled` first.
//!
//! ⚠ **So Draft ships no dictionary.** No 1.1 MB word list, no SCOWL or BSD
//! notices to discharge, no supplement to right-size — the system's hunspell
//! dictionaries do the work and follow the drafter's own language.
//!
//! ⚠⚠ **The one thing that has to be done from Rust is turning it on.**
//! WebKitGTK's `enable-spell-checking` defaults to **false**, so removing
//! `spellCheck={false}` from the editor changes nothing on its own — measured,
//! and it was the prediction that made this worth checking rather than assuming.

/// What the webview actually accepted — see `set_spell_checking`.
#[derive(serde::Serialize)]
pub struct SpellState {
  pub enabled: bool,
  /// ⚠⚠ **The languages IN FORCE, not the ones asked for.** This is the whole
  /// detection mechanism; see the read-back note below.
  pub languages: Vec<String>,
}

/// Turn the system checker on or off, and choose its language.
///
/// ⚠⚠ **THE READ-BACK IS LOAD-BEARING AND IS NOT A REDUNDANT GETTER.**
///
/// `set_spell_checking_languages(["fr_FR"])` on a machine with no French
/// dictionary **succeeds, reports no error, and leaves the language list
/// EMPTY** — measured, and then rendered to be certain: identical text, no
/// squiggles. A successful call, a well-formed empty result, and nothing to
/// distinguish it from a machine where nobody has typed anything wrong yet.
///
/// **So the only signal that the request failed is asking what took.** A future
/// reader tidying away this "unnecessary" call would remove the entire ability
/// to detect a missing dictionary, and the feature would go quiet rather than
/// wrong — which is the harder failure to notice.
///
/// ⚠ Draft's UI locale is sent in, not the system's, and it was ruled that
/// way: **failing loudly in the rare case beats being quietly wrong in it.** A
/// French UI on an English machine checking French words against an English
/// dictionary is not degraded, it is *confidently wrong*, and every squiggle it
/// draws is a lie the drafter cannot diagnose.
#[tauri::command]
pub fn set_spell_checking(
  #[allow(unused_variables)] window: tauri::WebviewWindow,
  #[allow(unused_variables)] enabled: bool,
  #[allow(unused_variables)] language: String,
) -> SpellState {
  #[cfg(target_os = "linux")]
  {
    use webkit2gtk::{WebContextExt, WebViewExt};
    let (tx, rx) = std::sync::mpsc::channel::<SpellState>();
    // ⚠ `with_webview` runs on the main thread, where GTK requires it to be.
    let sent = window.with_webview(move |webview| {
      let view = webview.inner();
      let state = match WebViewExt::context(&view) {
        Some(ctx) => {
          ctx.set_spell_checking_enabled(enabled);
          if enabled {
            // ⚠ Hunspell spells its locales with an underscore; every UI tag
            // Draft carries uses a hyphen. One is not the other and the
            // dictionary decides which.
            let tag = language.replace('-', "_");
            ctx.set_spell_checking_languages(&[tag.as_str()]);
          }
          SpellState {
            enabled: ctx.is_spell_checking_enabled(),
            languages: ctx
              .spell_checking_languages()
              .iter()
              .map(|s| s.to_string())
              .collect(),
          }
        }
        // ⚠ No context is not a failure to report as a missing dictionary: it
        // is a webview Draft does not recognise, and saying "install a
        // dictionary" would send a drafter after the wrong thing.
        None => SpellState { enabled: false, languages: vec![] },
      };
      let _ = tx.send(state);
    });
    if sent.is_ok() {
      if let Ok(state) = rx.recv_timeout(std::time::Duration::from_secs(5)) {
        return state;
      }
    }
    return SpellState { enabled: false, languages: vec![] };
  }
  // ⚠⚠ Windows and macOS spell-check a `<textarea>` on their own, with no
  // opt-in — so there is nothing to call, and reporting `enabled` from the
  // ARGUMENT would be inventing a reading. The empty language list is honest:
  // Draft did not choose one there, the platform did.
  #[cfg(not(target_os = "linux"))]
  SpellState { enabled, languages: vec![] }
}
