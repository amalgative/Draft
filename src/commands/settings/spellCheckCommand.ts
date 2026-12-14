import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { effectiveLanguage, languageMeta } from "../../i18n/localeMeta";
import { spellHasNoDictionary } from "../../ui/spellHost";

/**
 * SPELLCHECK — underline misspelled words while editing text (§358).
 *
 * ⚠⚠ **Draft ships no dictionary and runs no checker.** WebKitGTK draws the
 * squiggle and its own right-click menu carries the suggestions, `Ignore
 * Spelling` and `Learn Spelling` — measured before any of this was built: seven
 * suggestions for `mispelled`, `misspelled` first. **This command only decides
 * whether Draft asks for it**, and the language follows the drafter's own.
 *
 * ⚠ **Not a `DRAFTING_TOGGLES` row, deliberately.** That table is the status
 * bar's, and every entry in it is a drafting MODE a drafter flips while drawing
 * — GRID, SNAP, ORTHO, LWT. Spell checking is a set-and-forget preference; a
 * button for it would take space from the modes that earn theirs. `LANGUAGE` is
 * the precedent: a settings field with a command and no indicator.
 *
 * ⛔⛔ **`SPELL` IS DELIBERATELY NOT AN ALIAS. Ruled 2026-09-07.**
 *
 * It was proposed here as a helpful one and the argument against it is the
 * reason: **the reflex behind `SPELL` is *"check my drawing NOW"*, and a toggle
 * can do the opposite.** A drafter typing it expecting the conventional dialog would,
 * half the time, silently switch their underlining **off** — and then see no
 * squiggles, **which is exactly what a spell checker reporting no mistakes looks
 * like.** *The failure would confirm itself.*
 *
 * ⚠ So `SPELL` stays on the register's absent list, honestly: the conventional
 * one walks the whole drawing's text in a dialog, and Draft does not have that.
 */
export const spellCheckCommand: CommandDef = {
  id: "settings.spellcheck",
  title: "Spell Checking",
  aliases: ["spellcheck"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const on = !store.drafting.spellCheck;
    // ⚠ A literal field write, which is also what `settable.test.ts` looks for:
    // a computed key would leave this setting readable by the engine and
    // written by nothing any sweep can see.
    store.setDrafting({ spellCheck: on });
    ctx.echo(t(on ? "toggle.spellcheck.on" : "toggle.spellcheck.off"));

    /**
     * ⚠⚠ **The moment a drafter most needs the missing-dictionary sentence.**
     * They have just asked a direct question — *turn this on* — and without this
     * they get a confirmation followed by no squiggles ever, which reads as the
     * feature being broken rather than as their machine lacking a file.
     *
     * ⚠ Awaited on the NEXT tick rather than read immediately: the host applies
     * the setting through a store subscription, so the answer does not exist
     * until that has run. Reading it here would report the PREVIOUS state and be
     * wrong exactly once — on the turn that matters.
     */
    if (!on) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (!spellHasNoDictionary()) return;
    /**
     * ⚠ The Settings panel gets no echo of its own, and that is a decision
     * rather than a gap: **a silent outcome next to a visibly-changed control is
     * a different thing from a silent outcome next to nothing.** The drafter can
     * see the switch they just flipped. Do not "fix" this by threading a session
     * into a settings panel.
     */
    ctx.echo(
      t("spell.echo.dictionaryMissing", {
        language: languageMeta(effectiveLanguage(store.drafting.language)).endonym,
      }),
      "info",
    );
  },
};
