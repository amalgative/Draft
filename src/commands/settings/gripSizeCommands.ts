import { t, tPlural } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandDef } from "../types";

const MIN_GRIP_PX = 4;
const MAX_GRIP_PX = 24;
const MIN_SNAP_MARKER_PX = 5;
const MAX_SNAP_MARKER_PX = 28;

/**
 * `GRIPSIZE` — size in screen pixels of selected-object grip handles
 * (2D square/diamond grips and 3D face/CV/SubD grip handles).
 */
export const gripSizeCommand: CommandDef = {
  id: "settings.gripsize",
  title: "Grip Size",
  aliases: ["gripsize"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.gripSizePx;
    const res = await ctx.getValue({
      prompt: t("gripSize.prompt.pick", { current }),
      defaultValue: current,
      validate: (v) =>
        v >= MIN_GRIP_PX && v <= MAX_GRIP_PX ? null : t("gripSize.validate.range"),
    });
    if (res.kind !== "value") return;
    const px = Math.round(res.value);
    store.setDrafting({ gripSizePx: px });
    ctx.echo(tPlural("gripSize.set", px));
  },
};

/**
 * `SNAPSIZE` (`AUTOSNAPSIZE`) — size in screen pixels of object-snap markers
 * in both the 2D canvas and the 3D pane.
 */
export const snapSizeCommand: CommandDef = {
  id: "settings.snapsize",
  title: "Snap Marker Size",
  aliases: ["snapsize", "autosnapsize"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.snapMarkerSizePx;
    const res = await ctx.getValue({
      prompt: t("snapSize.prompt.pick", { current }),
      defaultValue: current,
      validate: (v) =>
        v >= MIN_SNAP_MARKER_PX && v <= MAX_SNAP_MARKER_PX ? null : t("snapSize.validate.range"),
    });
    if (res.kind !== "value") return;
    const px = Math.round(res.value);
    store.setDrafting({ snapMarkerSizePx: px });
    ctx.echo(tPlural("snapSize.set", px));
  },
};
