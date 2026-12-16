import { t } from "../../i18n/t";
import {
  LIGHTING_PRESETS,
  applyLightingPreset,
  getLightingState,
  parseLightingPreset,
  updateLightingState,
  type LightingRigState,
} from "../../engine/render3d/lightingRig";
import type { CommandContext, CommandDef } from "../types";

const PRESET_KEYWORDS = Object.keys(LIGHTING_PRESETS).map(
  (k) => k.charAt(0).toUpperCase() + k.slice(1),
);
const OPTION_KEYWORDS = ["Status", "Preset", "Sun", "Shadows", "Pbr", "Exposure", "Reset"];

function resolveOption(raw: string): string {
  const norm = raw.trim().toLowerCase();
  return OPTION_KEYWORDS.find((k) => k.toLowerCase() === norm || k.toLowerCase().startsWith(norm)) ?? raw;
}

function echoLightingStatus(ctx: CommandContext, rig: LightingRigState): void {
  ctx.echo(
    t("lighting.echo.status", {
      preset: rig.preset,
      pbr: rig.pbrEnabled ? t("lighting.state.on") : t("lighting.state.off"),
      shadows: rig.shadowsEnabled ? t("lighting.state.on") : t("lighting.state.off"),
      azimuth: String(Math.round(rig.sunAzimuth)),
      elevation: String(Math.round(rig.sunElevation)),
      exposure: rig.exposure.toFixed(2),
    }),
  );
}

/** Configure interactive PBR lighting, shadows, and sun position for 3D viewports. */
export const lightingCommand: CommandDef = {
  id: "view.lighting",
  title: "3D Lighting",
  aliases: ["lighting", "sun", "renderenv"],
  transparent: true,

  async run(ctx: CommandContext) {
    echoLightingStatus(ctx, getLightingState());

    for (;;) {
      const res = await ctx.getString({
        prompt: t("lighting.prompt.option"),
        keywords: OPTION_KEYWORDS,
      });
      if (res.kind === "cancelled") return;
      const choice = resolveOption(res.kind === "keyword" ? res.keyword : res.value);

      switch (choice) {
        case "Status":
          echoLightingStatus(ctx, getLightingState());
          break;
        case "Preset": {
          const pRes = await ctx.getString({
            prompt: t("lighting.prompt.preset"),
            keywords: PRESET_KEYWORDS,
          });
          if (pRes.kind === "cancelled") break;
          const preset = parseLightingPreset(
            pRes.kind === "keyword" ? pRes.keyword : pRes.value,
          );
          if (!preset) {
            ctx.refuse(t("lighting.refuse.unknownPreset"));
            break;
          }
          const next = applyLightingPreset(preset);
          echoLightingStatus(ctx, next);
          break;
        }
        case "Sun": {
          const cur = getLightingState();
          const azRes = await ctx.getValue({
            prompt: t("lighting.prompt.sunAzimuth", { current: String(Math.round(cur.sunAzimuth)) }),
            defaultValue: cur.sunAzimuth,
          });
          if (azRes.kind !== "value") break;
          const elRes = await ctx.getValue({
            prompt: t("lighting.prompt.sunElevation", { current: String(Math.round(cur.sunElevation)) }),
            defaultValue: cur.sunElevation,
            validate: (v) => (v >= 5 && v <= 90 ? null : t("lighting.refuse.elevationRange")),
          });
          if (elRes.kind !== "value") break;
          const next = updateLightingState({
            preset: cur.preset === "draft" ? "daylight" : cur.preset,
            pbrEnabled: true,
            sunAzimuth: azRes.value,
            sunElevation: elRes.value,
          });
          echoLightingStatus(ctx, next);
          break;
        }
        case "Shadows": {
          const cur = getLightingState();
          const next = updateLightingState({ shadowsEnabled: !cur.shadowsEnabled });
          echoLightingStatus(ctx, next);
          break;
        }
        case "Pbr": {
          const cur = getLightingState();
          const enabling = !cur.pbrEnabled;
          const next = enabling && cur.preset === "draft"
            ? applyLightingPreset("studio")
            : updateLightingState({ pbrEnabled: enabling });
          echoLightingStatus(ctx, next);
          break;
        }
        case "Exposure": {
          const cur = getLightingState();
          const expRes = await ctx.getValue({
            prompt: t("lighting.prompt.exposure", { current: cur.exposure.toFixed(2) }),
            defaultValue: cur.exposure,
            validate: (v) => (v >= 0.2 && v <= 3.0 ? null : t("lighting.refuse.exposureRange")),
          });
          if (expRes.kind !== "value") break;
          const next = updateLightingState({ exposure: expRes.value });
          echoLightingStatus(ctx, next);
          break;
        }
        case "Reset": {
          const next = applyLightingPreset("draft");
          echoLightingStatus(ctx, next);
          break;
        }
        default:
          ctx.refuse(t("lighting.refuse.unknownOption"));
          break;
      }
    }
  },
};
