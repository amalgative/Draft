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

const MIN_GRIP_LINE_WIDTH_PX = 1;
const MAX_GRIP_LINE_WIDTH_PX = 4;

/**
 * `GRIPSTYLE` — toggle whether resting grip handles render hollow (outlined)
 * or filled.
 */
export const gripStyleCommand: CommandDef = {
  id: "settings.gripstyle",
  title: "Grip Style",
  aliases: ["gripstyle"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.gripStyle;
    const res = await ctx.getString({
      prompt: t("gripStyle.prompt.pick", {
        current: t(current === "hollow" ? "settings.gripStyle.opt.hollow" : "settings.gripStyle.opt.filled"),
      }),
      keywords: ["Hollow", "Filled"],
      defaultValue: current === "hollow" ? "Hollow" : "Filled",
    });
    let next: "hollow" | "filled";
    if (res.kind === "keyword") {
      next = res.keyword.toLowerCase() === "hollow" ? "hollow" : "filled";
    } else if (res.kind === "string") {
      const clean = res.value.trim().toLowerCase();
      if (clean !== "hollow" && clean !== "filled") return;
      next = clean;
    } else {
      return;
    }
    store.setDrafting({ gripStyle: next });
    ctx.echo(
      t("gripStyle.set", {
        style: t(next === "hollow" ? "settings.gripStyle.opt.hollow" : "settings.gripStyle.opt.filled"),
      }),
    );
  },
};

/**
 * `GRIPWIDTH` — stroke width in screen pixels (`1–4 px`) for grip outlines.
 */
export const gripWidthCommand: CommandDef = {
  id: "settings.gripwidth",
  title: "Grip Line Width",
  aliases: ["gripwidth", "griplinewidth"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.gripLineWidthPx;
    const res = await ctx.getValue({
      prompt: t("gripWidth.prompt.pick", { current }),
      defaultValue: current,
      validate: (v) =>
        v >= MIN_GRIP_LINE_WIDTH_PX && v <= MAX_GRIP_LINE_WIDTH_PX ? null : t("gripWidth.validate.range"),
    });
    if (res.kind !== "value") return;
    const width = Math.round(res.value * 2) / 2;
    store.setDrafting({ gripLineWidthPx: width });
    ctx.echo(t("gripWidth.set", { width }));
  },
};
