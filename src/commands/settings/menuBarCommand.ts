import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { onOffPrompt } from "../format";

/**
 * MENUBAR — show or hide the menu bar (spec.md §11.5).
 *
 * The conventional name, and `MENUBAR 1` / `MENUBAR 0` still work — a drafter who
 * knows the system variable types it. ⚠ **The PROMPT no longer teaches 1 and 0**,
 * because the keyword list the session appends says `[ON/OFf]` and a prompt that
 * explains a different pair of answers than the one it offers is the labelless
 * menu one level up (`format.ts`).
 *
 * ⚠ **SHOWN is the default now.** It was hidden, on §10's command-line-first
 * argument — which is right about precedence and was applied to the wrong thing.
 * The menu bar does not compete with the command line; it is where you look when
 * you do not yet know what to type. The setting is what makes either of these a
 * default rather than a decision imposed on someone, and that has not changed.
 */
export const menuBarCommand: CommandDef = {
  id: "settings.menubar",
  title: "Menu Bar",
  aliases: ["menubar"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.showMenuBar;
    const res = await ctx.getValue({
      prompt: onOffPrompt(t("subject.menuBar"), current, t("onoff.action.show"), t("onoff.action.hide")),
      keywords: ["ON", "OFf"],
      defaultValue: current ? 0 : 1,
    });
    if (res.kind === "cancelled") return;
    const next =
      res.kind === "keyword" ? res.keyword === "ON" : res.value !== 0;
    useSettingsStore.getState().setDrafting({ showMenuBar: next });
    // ⚠ The hidden case carries the way BACK (§11.3), which the other chrome
    // surfaces do not need: hide the menu bar and the command line is where
    // everything still is. A NOTE appended to the shared message rather than a
    // second copy of it — `ribbonDockCommand` appends its own the same way.
    ctx.echo(
      t(next ? "chrome.echo.shown" : "chrome.echo.hidden", { subject: t("subject.menuBar") }) +
        (next ? "" : t("menuBar.echo.stillTyped")),
    );
  },
};
