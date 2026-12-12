//! The window-close guard, decided in RUST.
//!
//! ⚠⚠ **Because the JS half does not work.** `App.tsx` registers
//! `onCloseRequested` and the listener really does attach — driven 2026-08-20,
//! the registration reports success — but **the callback is never called**, in
//! `tauri dev` and in the AppImage alike. An unconditional `preventDefault()`
//! inside it still let the window die, so a guard that depends on that event
//! arriving is a guard that does not exist. The drafter's unsaved work went
//! without a word, which is the defect `quitGuard.ts` was written to prevent.
//!
//! ⚠⚠ **Rust DECIDES here; it does not merely relay.** Preventing the close and
//! then asking the frontend what to do would put the same unreliable event back
//! on the SAFETY path — and that failure mode is one this application has
//! already shipped once: a window nobody could close at all. The frontend pushes
//! a single boolean up, and the decision is taken where the event is known to
//! arrive.
//!
//! ⚠ **The way OUT never depends on an event either.** `QUIT` calls
//! `allow_next_close` before closing, so a drafter who has answered the question
//! can always leave — the ruling `CLOSE` and `QUIT` already carry, applied to
//! the one path that cannot afford to be clever.
//!
//! ⚠ It lives in its own module rather than in `lib.rs` because
//! `generate_handler!` re-imports each name: a `#[tauri::command]` defined in
//! the crate ROOT collides with its own generated import (E0255). Every other
//! command here is namespaced for the same reason.

use std::sync::atomic::{AtomicBool, Ordering};

static UNSAVED: AtomicBool = AtomicBool::new(false);
static ALLOW_ONCE: AtomicBool = AtomicBool::new(false);

/// The frontend's answer to "would closing lose work?", pushed on every change.
///
/// ⚠ A single boolean rather than the drawing list: Rust has no business
/// knowing what a drawing is, and the wording stays in the frontend with the
/// rest of the refusals.
#[tauri::command]
pub fn set_unsaved(unsaved: bool) {
    UNSAVED.store(unsaved, Ordering::SeqCst);
}

/// `QUIT` has asked and been answered — let the next close through.
#[tauri::command]
pub fn allow_next_close() {
    ALLOW_ONCE.store(true, Ordering::SeqCst);
}

/// Whether this close may proceed. Pure, so the DECISION is testable.
pub fn may_close(allow_once: bool, unsaved: bool) -> bool {
    allow_once || !unsaved
}

/// Read the live state and decide, CONSUMING any authorisation.
///
/// ⚠ Consumed for `closeGuard`'s reason: a yes that survived would answer a
/// question nobody asked. ⚠ The swap happens whether or not it is needed, so a
/// stale authorisation cannot outlive one close.
pub fn may_close_now() -> bool {
    let allow_once = ALLOW_ONCE.swap(false, Ordering::SeqCst);
    may_close(allow_once, UNSAVED.load(Ordering::SeqCst))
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
mod tests {
    use super::{may_close, may_close_now, set_unsaved, ALLOW_ONCE, UNSAVED};
    use std::sync::atomic::Ordering;
    use std::sync::{Mutex, MutexGuard};

    /**
     * ⛔⛔ **`UNSAVED` and `ALLOW_ONCE` are PROCESS-WIDE, and cargo runs tests
     * on parallel threads.** The two tests below are the only ones that touch
     * them, and without this lock they race each other: `may_close_now` does a
     * `swap(false)`, so one test CONSUMES the other's authorisation. Both
     * failure directions were observed together in one run on 2026-09-20 —
     * *"the authorised close was refused"* and an `assert!(!may_close_now())`
     * that got through — which is the mutual-interference signature rather
     * than two unrelated faults.
     *
     * ⚠ **It reproduced 0 times in 40 targeted runs and once under a loaded
     * machine.** A window that narrow is not a reason to leave it: the gate is
     * the instrument every other measurement here depends on, and an
     * intermittent red there reads as a product defect. It cost an hour
     * exactly once and would cost it again.
     *
     * ⚠ The other three tests call `may_close(allow, unsaved)`, which takes
     * both flags as ARGUMENTS and touches no global — they cannot race and
     * deliberately do not take this lock.
     */
    static STATICS: Mutex<()> = Mutex::new(());

    /**
     * ⚠ A panic inside a test POISONS the mutex, and a poisoned lock would
     * turn one real failure into N cascading ones that hide it. The guard is
     * recovered rather than unwrapped, so the first failure stays the only
     * failure and still names itself.
     */
    fn serialised() -> MutexGuard<'static, ()> {
        STATICS.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    #[test]
    fn a_clean_window_closes() {
        assert!(may_close(false, false));
    }

    #[test]
    fn unsaved_work_REFUSES_the_close() {
        assert!(!may_close(false, true));
    }

    #[test]
    fn an_authorised_close_gets_through_even_when_dirty() {
        // ⚠⚠ The way OUT. Without this the refusal is the trap it was written
        // to prevent — a window that cannot be closed at all.
        assert!(may_close(true, true));
    }

    #[test]
    fn the_authorisation_is_CONSUMED_by_the_close_it_allows() {
        let _guard = serialised();
        // ⚠ The whole reason `may_close_now` exists rather than two reads.
        UNSAVED.store(true, Ordering::SeqCst);
        ALLOW_ONCE.store(true, Ordering::SeqCst);
        assert!(may_close_now(), "the authorised close was refused");
        assert!(
            !may_close_now(),
            "a second close got through on an authorisation that was already spent"
        );
        UNSAVED.store(false, Ordering::SeqCst);
    }

    #[test]
    fn the_frontend_can_clear_the_flag_again() {
        let _guard = serialised();
        // ⚠ Leaves BOTH globals as it found them, so the lock is the only
        // thing the next test has to rely on.
        ALLOW_ONCE.store(false, Ordering::SeqCst);
        set_unsaved(true);
        assert!(!may_close_now());
        set_unsaved(false);
        assert!(may_close_now(), "saving did not make the window closable again");
    }
}
