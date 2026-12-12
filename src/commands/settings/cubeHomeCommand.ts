import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { PRESET_VIEWS, parsePresetView, presetLabel, type PresetView } from "../../engine/render3d/views";

/**
 * CUBEHOME — what §16.5's Home button goes to.
 *
 * §16.5 says the Home button is "bound to a user-settable view, defaulting to SW
 * isometric". It was hard-coded to SW, which is the default and not the setting.
 *
 * **One of §16.4's ten presets, not an arbitrary camera.** Home has to be
 * somewhere a drafter can also reach by NAME: binding it to a saved orientation
 * would make Home the one view with no other way back to it, and a drafter who
 * forgot what they set would have no way to find out but to press it.
 */
export const cubeHomeCommand: CommandDef = {
  id: "settings.cubehome",
  title: "ViewCube Home",
  aliases: ["cubehome", "viewcubehome"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.viewCubeHome;

    const res = await ctx.getValue({
      prompt: t("cubeHome.prompt.which", { view: presetLabel(current) }),
      keywords: ["Top", "Bottom", "Front", "Back", "Left", "Right", "SW", "SE", "NE", "NW"],
    });
    if (res.kind !== "keyword") return;

    // Through §16.4's own parser rather than a lower-cased keyword: it already
    // knows every spelling the presets answer to, and a second mapping here
    // would be a second place for "SW" to mean something.
    const view = parsePresetView(res.keyword) as PresetView | null;
    if (!view || !PRESET_VIEWS[view]) return;

    store.setDrafting({ viewCubeHome: view });
    ctx.echo(t("cubeHome.echo.set", { view: presetLabel(view) }));
  },
};
