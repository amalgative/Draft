import { t } from "../../i18n/t";
import { configPaths } from "../../ipc/commands";
import { reloadSettingsFiles, shippedDefaults } from "../../state/settingsPersistence";
import type { CommandDef } from "../types";
import { errorText } from "../errorText";

/**
 * SETTINGSRELOAD — re-read §11.1's two files, and say where they are.
 *
 * **It exists for two reasons and the second is the larger one.**
 *
 * The first is §11.1's "saving a settings file takes effect immediately, without
 * restart". The window's `focus` event covers the ordinary workflow — edit in
 * another program, come back — and this covers the case it cannot: the file
 * changed while Draft stayed in front. It is also the only form of that sentence
 * that anything driving Draft can reach, since a bridge has no window to focus
 * (`plan.md` Phase 6).
 *
 * The second is that "**plain-text JSON, user-editable**" is not true of a file
 * nobody can find. The config directory differs on every platform, and nothing
 * in the app said where it was — so the feature was, in practice, editable by
 * whoever already knew. The path is in the echo whether or not anything changed.
 */
export const settingsReloadCommand: CommandDef = {
  id: "settings.reload",
  title: "Reload Settings Files",
  aliases: ["settingsreload", "reloadsettings"],

  async run(ctx) {
    let paths: { settings: string; keybindings: string };
    try {
      paths = await configPaths();
    } catch (err) {
      ctx.echo(t("settingsFile.refuse.notFound", { error: errorText(err) }), "error");
      return;
    }

    let outcome: "applied" | "unchanged";
    try {
      outcome = await reloadSettingsFiles(shippedDefaults());
    } catch (err) {
      // §11.1: "Malformed JSON must never crash the app — catch, warn, and fall
      // back to the last good state or the defaults." The reader already falls
      // back per FILE; this is the outer net, and it names the path so the
      // drafter can go and look at the thing that would not parse.
      ctx.echo(t("settingsFile.refuse.unreadable", { error: errorText(err) }), "error");
      ctx.echo(t("settingsFile.echo.settingsAt", { path: paths.settings }));
      return;
    }

    ctx.echo(t(outcome === "applied" ? "settingsFile.echo.applied" : "settingsFile.echo.unchanged"));
    ctx.echo(t("settingsFile.echo.settingsPath", { path: paths.settings }));
    ctx.echo(t("settingsFile.echo.keybindingsPath", { path: paths.keybindings }));
  },
};
