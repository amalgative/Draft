import type { Drawing } from "../../engine/scene/drawing";

/** What a drafter answered when told a close would lose work. */
export type CloseChoice = "save" | "discard" | "cancel";

/** What the window did about it. */
export type CloseOutcome = "closed" | "stayed";

/**
 * Everything the answer needs from the world, injected.
 *
 * ⛔⛔ **INJECTED SO THE DECISION CAN BE TESTED AT ALL.** This repo has no jsdom
 * and no testing-library, so a dialog component cannot be exercised by any test
 * here — which is how the tab's ✕ came to destroy a drawing silently in the
 * first place, and how `Select`'s keyboard remains unverified. The component is
 * therefore a shape with three buttons and **no logic**; everything that can be
 * wrong lives here.
 */
export interface CloseDeps {
  /** The drawings that would be lost. */
  readonly unsaved: readonly Drawing[];
  /**
   * Save one drawing. `false` means it was NOT saved — a cancelled file picker,
   * a failed write, a refusal.
   */
  readonly saveEach: (d: Drawing) => Promise<boolean>;
  /**
   * Satisfy every guard that would refuse this close.
   *
   * ⚠⚠ **One function rather than a named list, because there are TWO DOORS and
   * they have different guards.** A window close must satisfy `quitGuard` AND
   * `closeguard.rs`; a tab close must satisfy the `closeGuard` ledger for that
   * one drawing. Naming the window's two here would have made the tab door need
   * a second copy of this whole function — which is exactly the shape that left
   * the tab ✕ unasked in the first place. `windowAuthoriser` and
   * `tabAuthoriser` below are the two, and both are tested.
   */
  readonly authorise: () => Promise<void>;
  /** Re-issue the close the drafter originally asked for. */
  readonly reissue: () => Promise<void>;
}

/**
 * Authorising a WINDOW close: both guards, in that order.
 *
 * ⛔⛔ **The Rust guard is what actually refuses the window**, and
 * `quitCommand`'s docblock records why the order matters — *"authorised BEFORE
 * the close is asked for, because the window's own close handler consults the
 * guard; telling it afterwards would be telling it after it had already
 * refused."* Satisfying one and not the other is a close refused by the guard
 * the drafter just satisfied.
 */
export function windowAuthoriser(
  allowQuit: () => void,
  allowNextClose: () => Promise<void>,
): () => Promise<void> {
  return async () => {
    allowQuit();
    await allowNextClose();
  };
}

/**
 * Authorising ONE tab's close: the `closeGuard` ledger for that drawing.
 *
 * ⚠ Every other caller of `closeDocument` already does this before calling it —
 * `CLOSE`, `closeOthers`, `closeAll`, and the open-replacing paths. **The tab ✕
 * was the only door that did not, which is correct: it is the gesture that has
 * to ask first.**
 */
export function tabAuthoriser(
  allowDiscard: (id: string) => void,
  drawingId: string,
): () => Promise<void> {
  return async () => allowDiscard(drawingId);
}

/**
 * Act on the drafter's answer to *"this would lose work"*.
 *
 * ⚠⚠ **The report, 2026-09-11: the window's ✕ clicked five times gave five
 * red lines and no way to act.** The refusal named `QUIT`, a command the drafter
 * would have to go and type — it should have shown a pop-up asking. The two close
 * paths also disagreed: typing `CLOSE` ASKED, clicking the ✕ REFUSED, so **the
 * gesture a drafter actually uses was the one with no affordance.**
 *
 * ## ⛔⛔ TWO DOORS, AND THIS SERVES BOTH
 *
 * The window's ✕ and a TAB's ✕ are the same question at different sizes — every
 * unsaved document, or one. **The tab one was hit after the window one was
 * fixed**, because the dialog was wired to the window event alone: it should
 * ask whether to save when a drawing is closed. So the guards are injected as
 * `authorise` and the close as `reissue`, and `windowAuthoriser` /
 * `tabAuthoriser` are the two — rather than a second copy of this function,
 * which is the shape that produced the second report.
 *
 * ## ⛔ A FAILED SAVE MUST NOT CLOSE
 *
 * "Save" on a never-saved drawing needs a path, so it opens a file picker — and
 * a drafter who cancels that picker has not said "discard". **Anything short of
 * every drawing saved keeps the window open**, and neither guard is authorised,
 * so nothing is lost and the ✕ still works afterwards.
 */
export async function performCloseChoice(
  choice: CloseChoice,
  deps: CloseDeps,
): Promise<CloseOutcome> {
  if (choice === "cancel") return "stayed";

  if (choice === "save") {
    for (const d of deps.unsaved) {
      // ⚠ Sequentially, not `Promise.all`: each may open a file picker, and two
      // pickers at once is a dialog fighting a dialog.
      if (!(await deps.saveEach(d))) return "stayed";
    }
  }

  // ⚠ Authorised BEFORE the close is re-issued, for the reason
  // `windowAuthoriser` records: the handler consults the guards, so telling
  // them afterwards is telling them too late.
  await deps.authorise();
  await deps.reissue();
  return "closed";
}
