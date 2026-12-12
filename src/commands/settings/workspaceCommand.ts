import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { bus } from "../../ipc/bus";
import { useSettingsStore } from "../../state/settingsStore";
import { workspaceRefusal, type ChromeState } from "../../engine/workspace";

/**
 * WORKSPACE — save, restore and delete an arrangement (spec.md §11.7).
 *
 * A workspace is the CHROME plus the LAYOUT: which of §11's surfaces are showing
 * and where the panels are. "Drafting" is toolbars and the properties bar;
 * "Modelling" is the ribbon and a four-up. That is what turns four independent
 * toggles into one thing a drafter chooses.
 *
 * **Saving asks the SHELL for the layout rather than reading it**, because
 * dockview's grid lives in the component and a command cannot reach into one —
 * the same problem §16.4's `VIEW Save` had, solved the same way it was: the
 * shell publishes, and the command asks.
 */
const chromeNow = (): ChromeState => {
  const d = useSettingsStore.getState().drafting;
  return {
    menuBar: d.showMenuBar,
    ribbon: d.showRibbon,
    toolbars: d.showToolbars,
    propertiesBar: d.showPropertiesBar,
    activityBar: d.showActivityBar,
  };
};

export const workspaceCommand: CommandDef = {
  id: "settings.workspace",
  title: "Workspace",
  aliases: ["workspace", "wscurrent", "wssave"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const names = Object.keys(store.drafting.workspaces);

    const res = await ctx.getString({
      prompt: names.length
        ? t("workspace.prompt.pick", { names: names.join(", ") })
        : t("workspace.prompt.noneYet"),
      keywords: ["Save", "Delete", "List"],
    });
    if (res.kind === "cancelled") return;

    if (res.kind === "keyword" && res.keyword === "List") {
      ctx.echo(
        names.length
          ? names.map((n) => `  ${n}`).join("\n")
          : t("workspace.echo.noneSaved"),
      );
      return;
    }

    if (res.kind === "keyword" && res.keyword === "Save") {
      const named = await ctx.getString({ prompt: t("workspace.prompt.name") });
      if (named.kind !== "string") return;
      const why = workspaceRefusal(named.value, names);
      if (why) {
        ctx.echo(why, "error");
        return;
      }
      const name = named.value.trim();
      // The SHELL fills in the layout, because only it can see dockview's grid.
      bus.emit("workspace:save", { name, chrome: chromeNow() });
      ctx.echo(t("workspace.echo.saved", { name }));
      return;
    }

    if (res.kind === "keyword" && res.keyword === "Delete") {
      const which = await ctx.getString({
        prompt: t("workspace.prompt.delete"),
        validate: (v) =>
          names.some((n) => n.toLowerCase() === v.trim().toLowerCase())
            ? null
            : t("workspace.validate.noSuchWorkspace", { name: v.trim() }),
      });
      if (which.kind !== "string") return;
      const key = names.find((n) => n.toLowerCase() === which.value.trim().toLowerCase())!;
      const { [key]: _gone, ...rest } = store.drafting.workspaces;
      store.setDrafting({ workspaces: rest });
      ctx.echo(t("workspace.echo.deleted", { name: key }));
      return;
    }

    if (res.kind !== "string") return;
    const key = names.find((n) => n.toLowerCase() === res.value.trim().toLowerCase());
    if (!key) {
      ctx.echo(t("workspace.refuse.noSuch", { name: res.value.trim() }), "error");
      return;
    }
    bus.emit("workspace:restore", key);
    ctx.echo(t("workspace.echo.restored", { name: key }));
  },
};
