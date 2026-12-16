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
const OPTION_KEYWORDS = [
  "Status",
  "Preset",
  "Sun",
  "Shadows",
  "Pbr",
  "Projection",
  "Clip",
  "Exposure",
  "Reset",
];

function resolveOption(raw: string): string {
  const norm = raw.trim().toLowerCase();
  return OPTION_KEYWORDS.find((k) => k.toLowerCase() === norm || k.toLowerCase().startsWith(norm)) ?? raw;
}

function echoViewMode(ctx: CommandContext, rig: LightingRigState): void {
  const clipLabel = rig.clipPlane.enabled
    ? [
        rig.clipPlane.axis.toUpperCase(),
        "=",
        rig.clipPlane.offset.toFixed(2),
        rig.clipPlane.flipped ? "(-)" : "",
      ].join("")
    : t("lighting.state.off");
  ctx.echo(
    t("lighting.echo.viewMode", {
      projection: rig.projection,
      fov: String(Math.round(rig.fov)),
      clip: clipLabel,
    }),
  );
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
        case "Projection": {
          const cur = getLightingState();
          const modeRes = await ctx.getString({
            prompt: t("lighting.prompt.projection"),
            keywords: ["Orthographic", "Perspective", "Fov"],
          });
          if (modeRes.kind === "cancelled") break;
          const sub = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value)
            .trim()
            .toLowerCase();
          if (sub.startsWith("f")) {
            const fovRes = await ctx.getValue({
              prompt: t("lighting.prompt.fov", { current: String(Math.round(cur.fov)) }),
              defaultValue: cur.fov,
              validate: (v) => (v >= 15 && v <= 90 ? null : t("lighting.refuse.fovRange")),
            });
            if (fovRes.kind !== "value") break;
            const next = updateLightingState({ projection: "perspective", fov: fovRes.value });
            echoViewMode(ctx, next);
            echoLightingStatus(ctx, next);
          } else if (sub.startsWith("p") || sub.startsWith("o")) {
            const projection = sub.startsWith("p") ? "perspective" : "orthographic";
            const next = updateLightingState({ projection });
            echoViewMode(ctx, next);
            echoLightingStatus(ctx, next);
          } else {
            ctx.refuse(t("lighting.refuse.unknownOption"));
          }
          break;
        }
        case "Clip": {
          const cur = getLightingState();
          const clipRes = await ctx.getString({
            prompt: t("lighting.prompt.clip"),
            keywords: ["On", "Off", "X", "Y", "Z", "Offset", "Flip"],
          });
          if (clipRes.kind === "cancelled") break;
          const sub = (clipRes.kind === "keyword" ? clipRes.keyword : clipRes.value)
            .trim()
            .toLowerCase();
          let next: LightingRigState;
          if (sub === "on") next = updateLightingState({ clipPlane: { enabled: true } });
          else if (sub === "off") next = updateLightingState({ clipPlane: { enabled: false } });
          else if (sub === "x" || sub === "y" || sub === "z") {
            next = updateLightingState({ clipPlane: { enabled: true, axis: sub } });
          } else if (sub.startsWith("fl")) {
            next = updateLightingState({
              clipPlane: { enabled: true, flipped: !cur.clipPlane.flipped },
            });
          } else if (sub.startsWith("o")) {
            const offRes = await ctx.getValue({
              prompt: t("lighting.prompt.clipOffset", { current: cur.clipPlane.offset.toFixed(2) }),
              defaultValue: cur.clipPlane.offset,
            });
            if (offRes.kind !== "value") break;
            next = updateLightingState({ clipPlane: { enabled: true, offset: offRes.value } });
          } else {
            ctx.refuse(t("lighting.refuse.unknownOption"));
            break;
          }
          echoViewMode(ctx, next);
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
          applyLightingPreset("draft");
          const next = updateLightingState({
            projection: "orthographic",
            fov: 45,
            clipPlane: { enabled: false, axis: "z", offset: 0, flipped: false },
          });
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
