import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { RIBBON_DOCKS, type RibbonDock } from "../../ui/ribbonLayout";

/**
 * RIBBONDOCK — where the ribbon sits (spec.md §11.3, §11.1).
 *
 * §11.3 lists top, bottom, left, right and FLOATING. Floating is deliberately
 * absent, and §11.6 settled that argument for the same shape: "a floating
 * palette of buttons is a window to manage, and a ribbon panel undocked is the
 * same thing with a better home." Draft ships no floating surfaces; one
 * exception would be the whole feature.
 *
 * **Turning the ribbon ON is a different command** (`RIBBON`), because docking a
 * surface that is hidden is a setting a drafter cannot see the effect of. This
 * one shows it if it is off, rather than moving something invisible.
 */
/**
 * ⚠ An explicit map rather than `` t(`ribbon.dock.${d}`) ``: a key built by
 * template is invisible to the orphan sweep and would need a `TEMPLATED` entry,
 * and every entry there is a hole in that guard (`booleanCommands.ts`).
 */
const DOCK_NAME: Record<RibbonDock, StringKey> = {
  top: "ribbon.dock.top",
  bottom: "ribbon.dock.bottom",
  left: "ribbon.dock.left",
  right: "ribbon.dock.right",
};

export const ribbonDockCommand: CommandDef = {
  id: "settings.ribbondock",
  title: "Ribbon Position",
  aliases: ["ribbondock", "rbdock"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.ribbonDock;

    const res = await ctx.getString({
      prompt: t("ribbon.prompt.dock", { dock: t(DOCK_NAME[current]) }),
      keywords: ["Top", "Bottom", "Left", "Right"],
    });
    if (res.kind !== "keyword") return;

    const dock = res.keyword.toLowerCase() as RibbonDock;
    // A keyword the prompt offered cannot be anything else, but the cast above
    // is the kind that rots when a dock is added — so it is checked rather than
    // trusted.
    if (!(RIBBON_DOCKS as readonly string[]).includes(dock)) return;

    const wasHidden = !store.drafting.showRibbon;
    store.setDrafting({ ribbonDock: dock, showRibbon: true });
    ctx.echo(
      t("ribbon.echo.docked", { dock: t(DOCK_NAME[dock]) }) +
        (wasHidden ? t("ribbon.echo.wasHidden") : ""),
    );
  },
};
