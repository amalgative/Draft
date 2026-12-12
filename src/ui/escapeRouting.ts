/**
 * Who owns the Escape key (spec.md §10.2).
 *
 * ⚠ **ONE ESCAPE KEYPRESS USED TO CANCEL TWICE.** `CommandLine`'s own key handler
 * calls `onCancel()` — which is `session.cancel()` — and `App.tsx`'s window
 * `keydown` calls `session.cancel()` again, because `preventDefault()` does not
 * stop a listener bound to `window`. Both ran on one press.
 *
 * It is invisible for a command that ends on its first cancel, which is nearly
 * all of them, and it is visible for any command that **LOOPS**: the first cancel
 * abandons the step being answered, the loop re-posts its prompt, and the second
 * cancel kills that — so the whole command exits when the drafter meant to back
 * out of one answer. §5.8's `SPLINEDIT`, §8.3's `DIMSTYLE Edit` and
 * `DIMOVERRIDE`, §6.10's `ARRAYEDIT`, §7.6's `HATCHEDIT` and §8.12's `TABLEDIT`
 * are all in that shape.
 *
 * ⚠ **AND THERE IS A SECOND FACET, which is the one a drafter meets daily.** With
 * text half-typed at a prompt, `CommandLine` clears the text and returns without
 * cancelling — but the window handler cancelled anyway, so Escape-to-clear-a-typo
 * also threw away the prompt. Both facets have the same cause and the same fix.
 *
 * **The rule: while the command input has focus, `CommandLine` owns Escape.** It
 * is the surface the key was pressed at, and it is the one that knows whether
 * there is text to clear. The window handler exists so that Escape works while
 * the CANVAS has focus — mid-drag, mid-pick — and that is preserved exactly.
 *
 * ⚠ **A FUNCTION rather than a condition inside the effect**, on the rule §2.3's
 * grid limits established: nothing can reach into a React effect, so a decision
 * left there can only be gated by a source sweep matching a spelling. Out here it
 * is an ordinary function with ordinary assertions, and the sweep only has to
 * check that the effect calls it.
 */

/** The parts of a keyboard event this decision needs. Not a `KeyboardEvent`, so a test needs no DOM. */
export interface EscapeEvent {
  readonly key: string;
  readonly target: unknown;
}

/**
 * Should the WINDOW-level handler act on this key press?
 *
 * False for Escape aimed at the command input, because `CommandLine` has already
 * handled it. True everywhere else, including for every non-Escape key — this
 * answers only the Escape question and must not change how anything else routes.
 */
export function windowOwnsEscape(e: EscapeEvent, commandInput: unknown): boolean {
  if (e.key !== "Escape") return true;
  // ⚠ Compared against the EVENT TARGET rather than `document.activeElement`.
  // They agree here today, and the target is the honest question: this asks
  // "where was the key pressed", not "what happens to have focus by the time the
  // handler runs" — which a focus change in another listener could have moved.
  if (commandInput === null || commandInput === undefined) return true;
  return e.target !== commandInput;
}
