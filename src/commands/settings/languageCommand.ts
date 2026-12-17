import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { syncDefaultDrawingUnits } from "../../state/documents";
import { OFFERED_LANGUAGES, ensureLanguageLoaded, languageMeta } from "../../i18n/localeMeta";
import { languageLabel } from "../../ui/languageLabel";

/**
 * LANGUAGE — the language the app speaks (spec.md §11.1).
 *
 * ⚠⚠ **It does not change what a drafter TYPES.** Command names and aliases are
 * English in every language, because they are the app's API: scripts, keybinds
 * and every worked example in `plan.md` depend on `LINE` being `LINE`. Some CAD
 * programs localise command names and therefore have to carry an `_` escape so scripts
 * survive the switch — a complication with no upside here. The command says so
 * when it runs, because a drafter switching language reasonably expects the
 * opposite.
 *
 * ⚠ **Input stays permissive regardless.** A prompt rendered in British still
 * accepts the US spelling: a toggle that changes what is shown but not what is
 * accepted is a toggle that lies. `currentColorCommand`'s alias list already
 * works this way and is the precedent.
 *
 * ⚠⚠ **Only OFFERED languages are listed.** An overlay that does not cover the
 * catalogue falls back to English silently, key by key — so an incomplete
 * language is an app half in another tongue that never says why.
 *
 * ⚠⚠ **A PREVIEW is offered, and is listed WITH ITS MARK** (decided 2026-10-02).
 * The prompt's brackets can only hold TAGS — they are what is typed — so the
 * marks live in the `language.echo.choices` line above the prompt, built by
 * the same `languageLabel` every other chooser uses. Choosing one is reported
 * by `languagePreviewNotice.ts`, which watches the setting rather than this
 * command, so Settings says it too. (The licence gate lists no preview.)
 *
 * ⚠ The keywords are the TAGS (`en-US`), not the endonyms: a tag is stable,
 * typeable and does not contain a bracket. The endonym is what gets DISPLAYED.
 */
export const languageCommand: CommandDef = {
  id: "settings.language",
  title: "Language",
  aliases: ["language", "lang", "locale"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.language;
    ctx.echo(
      t("language.echo.current", { language: languageLabel(languageMeta(current)) }) +
        t("language.echo.typedUnaffected"),
    );
    ctx.echo(
      t("language.echo.choices", {
        choices: OFFERED_LANGUAGES.map((l) => `${l.tag} ${languageLabel(l)}`).join(", "),
      }),
    );
    const res = await ctx.getString({
      prompt: t("language.prompt.which", { current }),
      keywords: OFFERED_LANGUAGES.map((l) => l.tag),
      validate: () => t("language.validate.oneOf", { tags: OFFERED_LANGUAGES.map((l) => l.tag).join(", ") }),
    });
    if (res.kind !== "keyword") return;
    const chosen = OFFERED_LANGUAGES.find((l) => l.tag === res.keyword);
    if (!chosen) return;
    await ensureLanguageLoaded(chosen.tag);
    store.setDrafting({ language: chosen.tag });
    syncDefaultDrawingUnits();
    ctx.echo(t("language.echo.set", { language: languageLabel(chosen) }));
  },
};
