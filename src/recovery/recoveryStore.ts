/**
 * **Where recovery copies are kept — the one seam between the desktop and the
 * web build** (ruled 2026-09-23: a recovery copy, offered after a
 * crash, and one design for both builds).
 *
 * ⚠⚠ **ONE INTERFACE, TWO BACKENDS.** The desktop keeps a real `.amdr` per
 * drawing in the app's data folder (`desktopRecoveryStore.ts`, over
 * `src-tauri/src/recovery.rs`); the browser keeps the same copy in IndexedDB
 * (`browserRecoveryStore.ts`, over W2's `ipc/indexedDbRecovery.ts`).
 * `platform.ts` picks one. The scheduler (`autosave.ts`), the restore
 * (`restore.ts`) and the offer (`ui/RecoveryDialog.tsx`) take this and nothing
 * else, so the two builds cannot drift into two recovery features.
 *
 * ⚠ **Why this shape rather than W2's record store** (merged 2026-09-23): W2's
 * was `write(record) / list() / read(id) / delete(id)` over whole records, with
 * "which copies belong to a page that is still open" decided OUTSIDE the store
 * by the caller. On the desktop that question can only be answered inside Rust,
 * which holds the file locks — a caller given every copy and a predicate could
 * not adopt one safely. So liveness is the STORE's contract here, and W2's
 * record table survives underneath the browser backend as its storage
 * (`RecoveryRecords`), unchanged and still tested.
 *
 * ## ⛔⛔ THE CONTRACT A BACKEND MUST KEEP
 *
 * 1. **The drafter's own file is never touched.** A copy is written somewhere
 *    that belongs to the application, never beside or over the drawing.
 * 2. **A RUN owns its copies.** `write` and `delete` act on this run's copies
 *    only; `list` returns only copies whose run has ENDED. A run that is still
 *    going — a second Draft, a second browser tab — is invisible to `list` and
 *    immune to `discard`. On the desktop that is an OS file lock per run; in a
 *    browser it is `navigator.locks`, which is released the same way when the
 *    tab dies.
 * 3. **A copy present at the next start means the work was never saved.** The
 *    desktop deletes a run's copies at a clean exit (`RunEvent::Exit`), so what
 *    it offers is what a crash left. ⚠ A browser tab has no clean exit it can
 *    rely on — `beforeunload` is not a promise to run code — so it offers what
 *    any ended visit left unsaved, including a tab the drafter closed past the
 *    browser's own "Leave site?" question. W2's rule, kept.
 * 4. **`list` ADOPTS what it returns**: until this run ends, no other run is
 *    offered the same copy, so two instances launched together do not both
 *    restore it.
 */

/** What a copy says about itself — enough to name it to a drafter. */
export interface RecoveryMeta {
  /** What the tab was called (`documentLabel`), so the offer names it the same way. */
  readonly label: string;
  /**
   * The drawing's save target when the copy was made, or null for a drawing
   * that was never saved. A restored drawing keeps it where that is safe — see
   * `pathVerdict`.
   */
  readonly originalPath: string | null;
  /** When this copy was written, ms since the epoch. */
  readonly autosavedAt: number;
  /**
   * When the drawing was last saved, or opened clean from a file, in the run
   * that made the copy; null when it never was (W2's `lastSavedAt`).
   */
  readonly lastSavedAt: number | null;
  /**
   * `legacySlot`: the drawing the browser build kept in localStorage before
   * W2 (`ipc/legacySlot.ts`), offered through the same dialog and worded as
   * what it is.
   */
  readonly origin: "autosave" | "legacySlot";
}

/** One drawing's recovery copy, as the scheduler hands it over. */
export interface RecoveryCopy {
  /** The whole document, exactly as SAVE would write it (`amdrJson(serialize(…))`). */
  readonly doc: string;
  /**
   * §18's version log (`VersionLog.serialize()`), or null when there is none.
   *
   * ⚠ It travels with the copy because a restored drawing saved back to its
   * file APPENDS its log there, keyed on `seq`. A restore that started from an
   * empty log would renumber from nought, and every new step would collide with
   * one the file already holds and be ignored — the geometry saved, the history
   * of how it got there silently dropped.
   */
  readonly versions: string | null;
  readonly meta: RecoveryMeta;
}

/** A copy left behind by a run that ended. */
export interface RecoveryEntry {
  /** Opaque — the backend's name for this copy, handed back to `read` and `discard`. */
  readonly id: string;
  readonly meta: RecoveryMeta;
  /**
   * When the drawing was last SAVED, as well as this backend can say.
   *
   * On the desktop it is the drafter's own file's modification time, measured
   * NOW — which is what lets the offer say *"the file was saved after this
   * copy"* and stops a restore from quietly owning a path whose file is newer.
   * A browser cannot stat a path, so there it is `meta.lastSavedAt`, recorded
   * by the run that made the copy.
   */
  readonly fileSavedAt: number | null;
}

export interface RecoveryStore {
  /**
   * Is `originalPath` a file this build can SAVE back to?
   *
   * True on the desktop. False in a browser, where a path is a token for a
   * file that was chosen or downloaded in one visit and is gone the next — so a
   * restored drawing there owns no path and SAVE asks (W2's `restoreInto`).
   */
  readonly pathsAreFiles: boolean;
  /** Replace this run's copy of one drawing. `key` is stable for the drawing's life. */
  write(key: string, copy: RecoveryCopy): Promise<void>;
  /** This run no longer needs one drawing's copy: it was saved, or closed. */
  delete(key: string): Promise<void>;
  /** Every copy left by a run that ENDED — never this run's, never a live one's. */
  list(): Promise<RecoveryEntry[]>;
  /** One listed copy's content, read the way OPEN reads a drawing. */
  read(id: string): Promise<{ readonly doc: string; readonly versions: string | null }>;
  /** Drop one listed copy — restored into a live drawing, or discarded. */
  discard(id: string): Promise<void>;
}
