import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { presetFor, systemPrefersDark, themeChoice, type ThemeChoice } from "../../theme/themeChoice";

/** The names the four choices go by — Settings' segments and this prompt alike. */
export const THEME_NAME: Readonly<Record<ThemeChoice, StringKey>> = {
  dark: "interface.theme.dark",
  light: "interface.theme.light",
  oled: "interface.theme.oled",
  system: "interface.theme.system",
};

/** Typed keywords → choices. `OLED` is one word, typed whole. */
const KEYWORD: Readonly<Record<string, ThemeChoice>> = {
  Dark: "dark",
  Light: "light",
  OLED: "oled",
  System: "system",
};

/**
 * ⛔ fix/125: `THEME Dark | Light | OLED | System` — the typed door onto the one
 * setting Settings ▸ Interface ▸ Theme writes (`uiTheme`). System says what the
 * desktop resolves to right now, because "System" alone does not tell a drafter
 * which palette they are about to get.
 */
export const themeCommand: CommandDef = {
  id: "settings.theme",
  title: "Theme",
  aliases: ["theme"],
  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = themeChoice(store.drafting.uiTheme);
    const res = await ctx.getString({
      prompt: t("theme.prompt", { theme: t(THEME_NAME[current]) }),
      keywords: Object.keys(KEYWORD),
    });
    if (res.kind !== "keyword") return;
    const choice = KEYWORD[res.keyword];
    if (!choice) return;
    store.setDrafting({ uiTheme: choice });
    if (choice === "system") {
      const preset = presetFor("system", systemPrefersDark());
      ctx.echo(t("theme.echo.system", { preset: t(THEME_NAME[preset]) }));
    } else {
      ctx.echo(t("theme.echo", { theme: t(THEME_NAME[choice]) }));
    }
  },
};
