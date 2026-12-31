import {
  GROUND_SURFACE_STYLES,
  getLightingState,
  updateLightingState,
  type GroundSurfaceStyle,
} from "../../engine/render3d/lightingRig";
import type { CommandDef } from "../types";
import { t } from "../../i18n/t";

export const groundStyleCommand: CommandDef = {
  id: "view.groundStyle",
  title: "Site Ground Style",
  aliases: ["groundstyle", "siteground"],
  async run(ctx) {
    const res = await ctx.getString({
      prompt: t("render.ground.prompt"),
      keywords: ["Shadow", "Grass", "Plaza", "Gravel", "Waterfront", "Studio"],
    });
    if (res.kind === "cancelled") return;
    const raw = (res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase();
    const matched = GROUND_SURFACE_STYLES.find((g) => g === raw) as GroundSurfaceStyle | undefined;
    const style: GroundSurfaceStyle = matched ?? "grass";
    const cur = getLightingState();
    const isOutdoor =
      style === "grass" || style === "plaza" || style === "gravel" || style === "waterfront";
    updateLightingState({
      groundStyle: style,
      groundPlane: style !== "shadow" ? true : cur.groundPlane,
      ...(isOutdoor ? { backdropMode: "sky", clean3dPresentation: true } : {}),
    });
    ctx.echo(t("render.ground.echo", { style }));
  },
};
