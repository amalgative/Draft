import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { RIBBON_DOCKS, type RibbonDock } from "../../ui/ribbonLayout";

/**
 * PROPBARDOCK — which edge §11.6's properties bar sits on.
 *
 * `ribbonDockCommand`'s shape exactly, and deliberately so: these are two
 * instances of one thing — a bar, and the edge it docks to — and the second one
 * should not invent its own vocabulary for it.
 *
 * ⚠⚠ **The edge NAMES are `ribbon.dock.*`, reused rather than copied.** Four new
 * keys reading "Top", "Bottom", "Left", "Right" would be a second family with the
 * same English, which is the failure where both families are guarded for EXISTING
 * and neither for AGREEING — and the two would drift the first time a translator
 * revisited one of them. The key is namespaced to the ribbon only because the
 * ribbon asked first; what it names is an EDGE.
 *
 * ⚠ **Turning the bar ON is a different command** (`PROPBAR`), for the reason
 * RIBBONDOCK records: docking a surface that is hidden is a setting a drafter
 * cannot see the effect of. This one shows it rather than moving something
 * invisible.
 *
 * ⚠ No FLOATING, for §11.6's own reason — *"a floating palette of buttons is a
 * window to manage"*. Draft ships no floating surfaces and one exception would be
 * the whole feature.
 */
const DOCK_NAME: Record<RibbonDock, StringKey> = {
  top: "ribbon.dock.top",
  bottom: "ribbon.dock.bottom",
  left: "ribbon.dock.left",
  right: "ribbon.dock.right",
};

export const propertiesBarDockCommand: CommandDef = {
  id: "settings.propbardock",
  title: "Properties Bar Position",
  aliases: ["propbardock", "pbdock"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.propertiesBarDock;

    const res = await ctx.getString({
      prompt: t("propbar.prompt.dock", { dock: t(DOCK_NAME[current]) }),
      keywords: ["Top", "Bottom", "Left", "Right"],
    });
    if (res.kind !== "keyword") return;

    const dock = res.keyword.toLowerCase() as RibbonDock;
    // ⚠ A keyword the prompt offered cannot be anything else, but this cast is
    // the kind that rots when an edge is added — so it is checked, not trusted.
    if (!(RIBBON_DOCKS as readonly string[]).includes(dock)) return;

    const wasHidden = !store.drafting.showPropertiesBar;
    store.setDrafting({ propertiesBarDock: dock, showPropertiesBar: true });
    ctx.echo(
      t("propbar.echo.docked", { dock: t(DOCK_NAME[dock]) }) +
        (wasHidden ? t("propbar.echo.wasHidden") : ""),
    );
  },
};

const SIZE_NAME: Record<"small" | "medium" | "large", StringKey> = {
  small: "propbar.size.small",
  medium: "propbar.size.medium",
  large: "propbar.size.large",
};

/**
 * PROPBARSIZE — fix/111 (2026-10-31), the typed door to the properties bar's
 * Small / Medium / Large, mirroring `RIBBONICONS`. ⚠ The same field the bar's
 * right-click menu, its inner-edge drag and Settings write (`propBarSize`), and
 * like `PROPBARDOCK` it shows a hidden bar, since sizing one nobody can see
 * would change nothing on screen.
 */
export const propertiesBarSizeCommand: CommandDef = {
  id: "settings.propbarsize",
  title: "Properties Bar Size",
  aliases: ["propbarsize", "pbsize"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const res = await ctx.getString({
      prompt: t("propbar.prompt.size", { size: t(SIZE_NAME[store.drafting.propBarSize]) }),
      keywords: ["Small", "Medium", "Large"],
    });
    if (res.kind !== "keyword") return;
    const size = res.keyword.toLowerCase() as keyof typeof SIZE_NAME;
    if (!(size in SIZE_NAME)) return;
    store.setDrafting({ propBarSize: size, showPropertiesBar: true });
    ctx.echo(t("propbar.echo.size", { size: t(SIZE_NAME[size]) }));
  },
};
