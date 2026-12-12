import { History, history } from "./history";
import type { Drawing } from "../scene/drawing";

/**
 * One undo stack per DRAWING (`MULTIDOC_SESSION_PROMPT.md` (removed 2026-10-27; in git history)).
 *
 * ⚠⚠ **Tabs with per-drawing undo were chosen, with the explicit condition that
 * undo be split and tested BEFORE any tab appears.** The failure to design against is
 * not a crash: a half-migrated stack compiles, looks finished, and lets Ctrl+Z
 * in one drawing undo work in another. That is silent, intermittent, and
 * destroys work.
 *
 * ⚠ **A `WeakMap` here rather than a `history` property on `Drawing`.** The
 * property reads better and is where undo conceptually belongs, and
 * `MULTIDOC_SESSION_PROMPT.md` (removed 2026-10-27; in git history) says to take it if no import cycle results —
 * there is none, checked: `history.ts` imports one TYPE from `versionLog`, and
 * nothing in `Drawing`'s dependency tree imports `history`. **The reason to keep
 * the map is stronger than the cycle one and outlives it**: `scene/` is the data
 * model and `commands/` acts on it, so a `Drawing` holding a `History` would
 * point the dependency backwards. The map lives on the `commands` side, where
 * the knowledge belongs.
 *
 * ⚠ **A mutable "current history" pointer was rejected** and must stay rejected.
 * It is zero call-site churn and it is the same hidden global wearing a hat: any
 * command holding a reference across a document switch writes to the wrong
 * stack.
 *
 * ⚠ **Weak on purpose.** A closed drawing's stack must not keep the drawing —
 * and every entity it holds — alive. Nothing else refers to the stack, so it
 * goes when the drawing does.
 */
const stacks = new WeakMap<Drawing, History>();

/**
 * ⚠⚠ **THE MIGRATION IS OVER. THIS IS NOT SCAFFOLDING ANY MORE — 2026-08-13.**
 *
 * ~~MIGRATION SCAFFOLDING — delete this with the last call site.~~ It said the 65
 * call sites were moving a few at a time and that the FIRST drawing to ask
 * inherits the singleton, so a half-migrated app could not undo half of each
 * edit — *"which makes the single-drawing case — **every case, until the tab
 * strip exists** — byte-identical to today"*. **The tab strip shipped
 * 2026-08-12**, and no application file imports `history` any more:
 * `historySingleton.test.ts` scans for it and fails on the first one that does.
 *
 * ⚠ **So do NOT go and finish it.** The exit condition this comment set —
 * "finished when nothing imports `history`" — is met by the app and NOT by the
 * suite: eight tests still `clear()` the singleton in a `beforeEach` left over
 * from when the stack was shared. That gate's own words are *"they are harmless
 * and are not worth the churn; this gate is about the application."* Removing
 * the inheritance below would leave those eight clearing a stack nothing uses,
 * which is not a tidy-up but **eight setups quietly becoming vacuous**.
 *
 * ⚠ A comment that names its own exit condition and is never read again is how
 * a finished job stays on a list. Two more of these were found the same day, in
 * `shareCommands.ts` and `fileCommands.ts`.
 */
let singletonClaimed = false;

/** The undo stack for a drawing, made on first ask. */
export function historyFor(drawing: Drawing): History {
  const found = stacks.get(drawing);
  if (found) return found;
  const made = singletonClaimed ? new History() : ((singletonClaimed = true), history);
  stacks.set(drawing, made);
  return made;
}

/**
 * Forget a drawing's stack — closing a tab.
 *
 * ⚠ **`clear()` as well as dropping the entry.** A stack is subscribed to by the
 * UI, and a dropped-but-not-cleared one keeps its listeners and its deltas alive
 * for as long as anything holds it. Closing a drawing has to release the work,
 * not merely stop finding it.
 */
export function forgetHistory(drawing: Drawing): void {
  stacks.get(drawing)?.clear();
  stacks.delete(drawing);
}

/** Whether a drawing has a stack yet — for tests, and for nothing else. */
export function hasHistory(drawing: Drawing): boolean {
  return stacks.has(drawing);
}

/**
 * ⚠ **TEST ONLY.** Undo the singleton hand-off so a test can start from a known
 * state; production code must never call it, because a second drawing claiming
 * the singleton is exactly the bug this module exists to prevent.
 */
export function resetHistoryScaffolding(): void {
  singletonClaimed = false;
}
