import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { onOffPrompt } from "../format";

/**
 * PROPBAR — show or hide §11.6's properties bar.
 *
 * A command because §11.1's first line requires one, and because a bar that can
 * be hidden and not shown again is a bar that gets hidden once. Shown by
 * DEFAULT, unlike the menu bar: it is state rather than a command surface, and a
 * drafter who cannot see which layer they are drawing on finds out by drawing on
 * the wrong one.
 */
export const propertiesBarCommand: CommandDef = {
  id: "settings.propbar",
  title: "Properties Bar",
  aliases: ["propbar"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.showPropertiesBar;
    const res = await ctx.getValue({
      prompt: onOffPrompt(t("subject.propertiesBar"), current, t("onoff.action.show"), t("onoff.action.hide")),
      keywords: ["ON", "OFf"],
      defaultValue: current ? 0 : 1,
    });
    if (res.kind === "cancelled") return;
    const next = res.kind === "keyword" ? res.keyword === "ON" : res.value !== 0;
    useSettingsStore.getState().setDrafting({ showPropertiesBar: next });
    ctx.echo(
      t(next ? "chrome.echo.shown" : "chrome.echo.hidden", { subject: t("subject.propertiesBar") }),
    );
  },
};
