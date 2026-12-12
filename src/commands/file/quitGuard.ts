import { tPlural } from "../../i18n/t";
import type { Drawing } from "../../engine/scene/drawing";
import { documentLabel } from "../../state/documents";

/**
 * Closing the WINDOW with unsaved work — the same question as `closeGuard`, one
 * level up, and strictly larger.
 *
 * ⚠⚠ **The tab's ✕ lost ONE drawing; the window's loses EVERY open one at
 * once**, and nothing intercepted it: no `beforeunload`, no Tauri
 * `onCloseRequested` anywhere in the tree. Every page reload during a driving
 * session discarded the drawing without a word, which is the same absence seen
 * from the dev side.
 *
 * ⚠ **The drawings are NAMED.** `updates.md` §5 already ruled on this shape for
 * the update restart — *"you have unsaved changes" over six open tabs is a
 * warning a drafter cannot act on* — and the same reasoning applies to a gesture
 * that would take all six.
 *
 * ⚠ Everything decidable lives here, so the only untestable part left is the
 * three lines that register the handler with the window.
 */

/**
 * A quit the drafter has already answered for.
 *
 * ⚠ One flag rather than a set of ids: unlike a tab close this is a decision
 * about the whole window, and there is exactly one of those in flight.
 */
let authorised = false;

/** `QUIT` says the drafter has answered. */
export function allowQuit(): void {
  authorised = true;
}

/** ⚠ TEST ONLY — the flag outlives a window, so cases must not leak. */
export function resetQuitGuard(): void {
  authorised = false;
}

/**
 * Why the window must not close yet, or null when it may.
 *
 * ⚠ The authorisation is CONSUMED, for `closeGuard`'s reason: a yes that
 * survived would answer a question nobody asked.
 */
export function whyNotQuit(drawings: readonly Drawing[]): string | null {
  if (authorised) {
    authorised = false;
    return null;
  }
  const unsaved = drawings.filter((d) => d.modified);
  if (unsaved.length === 0) return null;
  const names = unsaved.map((d) => `"${documentLabel(d)}"`).join(", ");
  // ⚠⚠ ONE tPlural pair carries BOTH inflections. The old form chose `has`/`have`
  // and `it`/`them` by hand in TypeScript — two agreement decisions a language
  // was never allowed to make for itself (rule 1, twice).
  return tPlural("quit.guard.unsaved", unsaved.length, { names });
}

/**
 * The window is being closed. Returns true when it may go.
 *
 * ⚠⚠ **Split out from the registration so it is testable at all.** The Tauri
 * `onCloseRequested` callback cannot run in this suite — there is no window to
 * ask — so everything it decides is decided here, and the registration is left
 * with nothing but `hasTauri()` and a call.
 */
export function handleWindowClose(
  drawings: readonly Drawing[],
  prevent: () => void,
  echo: (text: string) => void,
): boolean {
  const why = whyNotQuit(drawings);
  if (!why) return true;
  prevent();
  echo(why);
  return false;
}
