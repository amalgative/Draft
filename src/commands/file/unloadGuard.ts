import type { Drawing } from "../../engine/scene/drawing";

/**
 * ## Closing or reloading the browser TAB with unsaved work (WEB_SCOPE W2)
 *
 * ⛔ **The web build's analogue of `quitGuard.ts`**, and until W2 it had none:
 * WEB_SCOPE §2 measured *"closing the tab loses unsaved work — no
 * `beforeunload`"*. A reload, a stray Ctrl+W or a closed window discarded every
 * open drawing without a word.
 *
 * ⚠⚠ **The browser writes the question, not us.** Every current browser
 * ignores a page's own text in a `beforeunload` prompt and shows its generic
 * "Leave site?" — so, unlike `quitGuard`, nothing here can NAME the drawings.
 * The recovery copy (`recovery.ts`) is what covers a drafter who leaves anyway.
 *
 * ⚠ Split from the registration (`App.tsx`) so the decision is testable, for
 * `quitGuard`'s reason: the listener itself cannot run in this suite.
 */
export function holdsUnload(drawings: readonly Drawing[]): boolean {
  return drawings.some((d) => d.modified);
}

/**
 * The `beforeunload` handler's body. Returns whether it asked.
 *
 * ⚠ BOTH `preventDefault()` and `returnValue`, because the browsers disagree
 * about which one asks: the standard is the first, and Chromium still needs
 * the second to be set.
 */
export function handleBeforeUnload(
  event: { preventDefault(): void; returnValue?: unknown },
  drawings: readonly Drawing[],
): boolean {
  if (!holdsUnload(drawings)) return false;
  event.preventDefault();
  event.returnValue = "";
  return true;
}
