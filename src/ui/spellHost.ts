import { setSpellChecking, type SpellState } from "../ipc/commands";
import { useSettingsStore } from "../state/settingsStore";
import { effectiveLanguage } from "../i18n/localeMeta";

/**
 * Ask the webview to underline misspelled words, in the drafter's own language.
 *
 * ⚠⚠ **Draft ships no dictionary.** WebKitGTK draws the squiggle and its own
 * right-click menu carries the suggestions, `Ignore Spelling` and `Learn
 * Spelling` — measured on this machine before any of this was written: seven
 * suggestions for `mispelled`, `misspelled` first. **All Draft does is ask.**
 *
 * ⚠ WebKitGTK's `enable-spell-checking` defaults to **false**, so the editor
 * dropping `spellCheck={false}` achieves nothing on its own. This is the other
 * half, and without it the feature is inert.
 */

/**
 * The last state the webview reported, or null before the first ask.
 *
 * ⚠⚠ **`languages` is what took, NOT what was requested**, and the difference is
 * the entire failure detection: `set_spell_checking_languages(["fr_FR"])` on a
 * machine with no French dictionary succeeds, reports no error, and leaves the
 * list EMPTY. Rendered to be certain — identical text, no squiggles.
 */
let last: SpellState | null = null;

/** What the webview last accepted. Null until `initSpellChecking` has run. */
export const spellStatus = (): SpellState | null => last;

/**
 * ⚠ The checker is ON but has no dictionary — the one state worth telling a
 * drafter about, because nothing on screen distinguishes it from a document
 * with no mistakes in it.
 */
export const spellHasNoDictionary = (): boolean =>
  last !== null && last.enabled && last.languages.length === 0;

/** Hunspell spells its locales with an underscore; Draft's tags use a hyphen. */
const hunspellTag = (tag: string): string => tag.replace(/-/g, "_");

async function apply(): Promise<void> {
  const { spellCheck, language } = useSettingsStore.getState().drafting;
  /**
   * ⚠ `effectiveLanguage` rather than the raw setting, so "follow the system"
   * resolves to the tag actually in use. Asking for the unresolved value would
   * send the webview a language Draft is not itself speaking.
   */
  last = await setSpellChecking(spellCheck, hunspellTag(effectiveLanguage(language)));
}

/**
 * Apply the setting now, and again whenever it or the language changes.
 *
 * ⚠⚠ **Both keys matter and watching only the toggle is the subtle half.** A
 * drafter switching Draft to French must get French squiggles; leaving the
 * language out would keep checking their prose against the language they used
 * when the app started, which is the kind of wrong that looks like a bad
 * dictionary rather than a stale call.
 *
 * ⚠ This is the shape of a defect Redline hit and reported: their user-word list
 * was pushed into the engine by ONE caller — a dialog's open handler — so a
 * design without that dialog would have updated the setting correctly and left
 * the engine stale, with the button appearing to do nothing. **Subscribing to
 * the change rather than to a surface's lifecycle is what avoids inheriting it.**
 */
export function initSpellChecking(): () => void {
  /**
   * ⚠⚠ **A real handler rather than a `void-safe` claim, and the gate is why.**
   * `void-safe` must name a guarantor **in its own file**; mine would have been
   * `setSpellChecking`, which lives in `ipc/commands.ts` — so the claim would
   * have been unverifiable exactly where the annotation promises it is not.
   *
   * ⚠ Not an empty catch either. `apply` has no rejecting path today, and an
   * empty one would swallow the first path that ever gains it — which is the
   * thing the floating-promise gate exists to prevent.
   */
  apply().catch((e: unknown) => console.warn("spell checking could not be applied", e));
  let previous = useSettingsStore.getState().drafting;
  return useSettingsStore.subscribe((state) => {
    const now = state.drafting;
    if (now.spellCheck === previous.spellCheck && now.language === previous.language) return;
    previous = now;
    apply().catch((e: unknown) => console.warn("spell checking could not be applied", e));
  });
}
