import { t } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandDef } from "../types";

/**
 * `CONSTRAINTBAR` (`CONSTRAINTBADGES`) — toggle visibility of on-canvas 2D
 * geometric and parametric dimensional constraint badges.
 */
export const constraintBadgesCommand: CommandDef = {
  id: "settings.constraintbadges",
  title: "Constraint Badges",
  aliases: ["constraintbar", "constraintbadges"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.showConstraintBadges;
    const res = await ctx.getString({
      prompt: t(current ? "constraintBar.prompt.on" : "constraintBar.prompt.off"),
      keywords: ["On", "Off"],
    });
    if (res.kind === "cancelled") return;
    let next: boolean;
    if (res.kind === "keyword") {
      const k = res.keyword.trim().toLowerCase();
      next = k ? k === "on" : !current;
    } else {
      const v = res.value.trim().toLowerCase();
      if (!v) next = !current;
      else if (v === "on" || v === "1" || v === "true") next = true;
      else if (v === "off" || v === "0" || v === "false") next = false;
      else return;
    }
    store.setDrafting({ showConstraintBadges: next });
    ctx.echo(t(next ? "constraintBar.echo.on" : "constraintBar.echo.off"));
  },
};
