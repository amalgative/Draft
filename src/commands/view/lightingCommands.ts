import { t } from "../../i18n/t";
import { bus } from "../../ipc/bus";
import { consumeDialogBypass } from "../dialogBypass";
import { replayInFlight } from "../replayState";
import { currentCamera } from "../../engine/render3d/currentView";
import {
  getCameraBookmark,
  listCameraBookmarks,
  removeCameraBookmark,
  saveCameraBookmark,
} from "../../engine/render3d/cameraBookmarks";
import {
  DEFAULT_SECTION_BOX,
  LIGHTING_PRESETS,
  applyLightingPreset,
  getLightingState,
  parseLightingPreset,
  updateLightingState,
  type LightingRigState,
} from "../../engine/render3d/lightingRig";
import { sectionBoxForPreset } from "../../engine/render3d/turntablePlan";
import {
  BUILTIN_IES_PRESETS,
  computeWorkplaneIlluminanceGrid,
  parseIesPhotometry,
  type IesPhotometryProfile,
  type IesPresetId,
} from "../../engine/render3d/iesPhotometry";
import { AddEntitiesCommand, DeleteEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { makeLayer } from "../../engine/scene/layer";
import { pickFileToRead, readTextFile } from "../../ipc/commands";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandContext, CommandDef } from "../types";

const PRESET_KEYWORDS = Object.keys(LIGHTING_PRESETS).map(
  (k) => k.charAt(0).toUpperCase() + k.slice(1),
);
const OPTION_KEYWORDS = [
  "Status",
  "Preset",
  "Sun",
  "Shadows",
  "ShadowSoftness",
  "Pbr",
  "EnvBg",
  "Projection",
  "Clip",
  "Bookmark",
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
    if (!consumeDialogBypass("view.lighting") && !replayInFlight() && bus.hasListeners("dialog:sunVisual")) {
      bus.emit("dialog:sunVisual", undefined);
      return;
    }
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
          useSettingsStore.getState().setDrafting({ lightingPreset: next.preset });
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
          if (next.preset !== cur.preset) {
            useSettingsStore.getState().setDrafting({ lightingPreset: next.preset });
          }
          echoLightingStatus(ctx, next);
          break;
        }
        case "Shadows": {
          const cur = getLightingState();
          const next = updateLightingState({ shadowsEnabled: !cur.shadowsEnabled });
          echoLightingStatus(ctx, next);
          break;
        }
        case "ShadowSoftness": {
          const cur = getLightingState();
          const radRes = await ctx.getValue({
            prompt: t("lighting.prompt.shadowSoftness", { current: cur.shadowRadius.toFixed(1) }),
            defaultValue: cur.shadowRadius,
            validate: (v) => (v >= 1 && v <= 8 ? null : t("lighting.refuse.shadowSoftnessRange")),
          });
          if (radRes.kind !== "value") break;
          const next = updateLightingState({ shadowRadius: radRes.value, shadowsEnabled: true });
          echoLightingStatus(ctx, next);
          break;
        }
        case "EnvBg": {
          const cur = getLightingState();
          const next = updateLightingState({ environmentBackground: !cur.environmentBackground });
          ctx.echo(
            t("lighting.echo.envBg", {
              state: next.environmentBackground ? t("lighting.state.on") : t("lighting.state.off"),
            }),
          );
          break;
        }
        case "Bookmark": {
          const subRes = await ctx.getString({
            prompt: t("lighting.prompt.bookmark"),
            keywords: ["Save", "Recall", "Delete"],
            defaultValue: "Save",
            validate: () => t("lighting.refuse.unknownOption"),
          });
          if (subRes.kind === "cancelled") break;
          const sub = (subRes.kind === "keyword" ? subRes.keyword : subRes.value).trim().toLowerCase();
          if (sub.startsWith("s")) {
            const nameRes = await ctx.getString({
              prompt: t("lighting.prompt.bookmarkName"),
              validate: (v) => (v.trim() ? null : t("lighting.validate.bookmarkEmpty")),
            });
            if (nameRes.kind !== "string") break;
            const cam = currentCamera(ctx.drawing.id);
            const rig = getLightingState();
            const saved = saveCameraBookmark(ctx.drawing.id, {
              name: nameRes.value.trim(),
              orbit: {
                azimuth: cam.azimuth,
                elevation: cam.elevation,
                roll: cam.roll ?? 0,
                halfHeight: cam.halfHeight,
                target: cam.target,
              },
              projection: rig.projection,
              fov: rig.fov,
            });
            ctx.echo(t("lighting.echo.bookmarkSaved", { name: saved.name }));
          } else if (sub.startsWith("r")) {
            const all = listCameraBookmarks(ctx.drawing.id);
            if (all.length === 0) {
              ctx.echo(t("lighting.echo.bookmarkNone"));
              break;
            }
            const nameRes = await ctx.getString({
              prompt: t("lighting.prompt.bookmarkName"),
              keywords: all.map((b) => b.name),
            });
            if (nameRes.kind === "cancelled") break;
            const wanted = nameRes.kind === "keyword" ? nameRes.keyword : nameRes.value;
            const bm = getCameraBookmark(ctx.drawing.id, wanted);
            if (!bm) {
              ctx.echo(t("lighting.echo.bookmarkMissing", { name: wanted.trim() }), "error");
              break;
            }
            updateLightingState({ projection: bm.projection, fov: bm.fov });
            bus.emit("view:restore", {
              name: bm.name,
              azimuth: bm.orbit.azimuth,
              elevation: bm.orbit.elevation,
              roll: bm.orbit.roll,
              halfHeight: bm.orbit.halfHeight,
              target: { ...bm.orbit.target },
              visualStyle: "shaded",
              ucs: ctx.drawing.ucs.current,
              space: ctx.drawing.activeSpace,
            });
            ctx.echo(t("lighting.echo.bookmarkApplied", { name: bm.name }));
          } else if (sub.startsWith("d")) {
            const nameRes = await ctx.getString({
              prompt: t("lighting.prompt.bookmarkName"),
            });
            if (nameRes.kind !== "string") break;
            const removed = removeCameraBookmark(ctx.drawing.id, nameRes.value);
            if (removed) ctx.echo(t("lighting.echo.bookmarkRemoved", { name: nameRes.value.trim() }));
            else ctx.echo(t("lighting.echo.bookmarkMissing", { name: nameRes.value.trim() }), "error");
          } else {
            ctx.refuse(t("lighting.refuse.unknownOption"));
          }
          break;
        }
        case "Pbr": {
          const cur = getLightingState();
          const enabling = !cur.pbrEnabled;
          const next = enabling && cur.preset === "draft"
            ? applyLightingPreset("studio")
            : updateLightingState({ pbrEnabled: enabling });
          if (next.preset !== cur.preset) {
            useSettingsStore.getState().setDrafting({ lightingPreset: next.preset });
          }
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
          useSettingsStore.getState().setDrafting({ lightingPreset: "draft" });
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

export const sectionBoxCommand: CommandDef = {
  id: "view.sectionBox",
  title: "Section Box",
  aliases: ["sectionbox", "3dclipbox", "cutaway"],
  async run(ctx) {
    const cur = getLightingState();
    const res = await ctx.getString({
      prompt: t("sectionBox.prompt.option"),
      keywords: ["On", "Off", "Reset", "Top", "Front", "Right", "Plan", "IsoCutaway", "Dollhouse"],
    });
    if (res.kind === "cancelled") return;
    const raw = (res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase();
    let next: LightingRigState;
    if (raw === "on") {
      next = updateLightingState({ sectionBox: { enabled: true } });
    } else if (raw === "off") {
      next = updateLightingState({ sectionBox: { enabled: false, dollhouse: false } });
    } else if (raw === "reset" || raw === "full") {
      next = updateLightingState({ sectionBox: { ...DEFAULT_SECTION_BOX, enabled: true } });
    } else if (raw === "top" || raw === "tophalf") {
      next = updateLightingState({ sectionBox: { ...sectionBoxForPreset("topHalf"), enabled: true, dollhouse: false } });
    } else if (raw === "front" || raw === "frontcut") {
      next = updateLightingState({ sectionBox: { ...sectionBoxForPreset("frontCut"), enabled: true, dollhouse: false } });
    } else if (raw === "right" || raw === "rightcut") {
      next = updateLightingState({ sectionBox: { ...sectionBoxForPreset("rightCut"), enabled: true, dollhouse: false } });
    } else if (raw === "plan" || raw === "planslice") {
      next = updateLightingState({ sectionBox: { ...sectionBoxForPreset("planSlice"), enabled: true, dollhouse: false } });
    } else if (raw.startsWith("iso") || raw === "cutaway") {
      next = updateLightingState({
        sectionBox: { ...sectionBoxForPreset("isoCutaway"), enabled: true, showCaps: true, dollhouse: false },
      });
    } else if (raw.startsWith("doll")) {
      const nextDollhouse = !cur.sectionBox.dollhouse;
      next = updateLightingState({
        sectionBox: { enabled: true, dollhouse: nextDollhouse, showCaps: true },
      });
    } else {
      ctx.refuse(t("lighting.refuse.unknownOption"));
      return;
    }
    echoViewMode(ctx, next);
    ctx.echo(
      t(
        next.sectionBox.enabled
          ? next.sectionBox.dollhouse
            ? "sectionBox.echo.dollhouseOn"
            : "sectionBox.echo.enabled"
          : "sectionBox.echo.disabled",
      ),
    );
  },
};

const customIesProfiles: Record<string, IesPhotometryProfile> = {};

export const iesLightCommand: CommandDef = {
  id: "view.iesLight",
  title: "IES / Lux Map",
  aliases: ["ieslight", "luxmap", "ugrcheck"],
  async run(ctx) {
    const modeRes = await ctx.getString({
      prompt: t("iesLight.prompt.mode"),
      keywords: [
        "ImportIES",
        "PresetDownlight",
        "PresetWallwash",
        "PresetSpot",
        "LuxGrid",
        "ToggleFalseColor",
        "ClearLux",
      ],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    if (raw === "clearlux" || raw === "clear") {
      const toRemove = [...ctx.drawing.all()].filter((e) => e.layerId === "LUX_HEATMAP");
      if (toRemove.length > 0) {
        historyFor(ctx.drawing).execute(new DeleteEntitiesCommand(ctx.drawing, toRemove.map((e) => e.id)));
      }
      updateLightingState({ falseColorLux: false });
      ctx.echo(t("iesLight.echo.cleared"));
      return;
    }

    if (raw === "togglefalsecolor" || raw === "falsecolor") {
      const cur = getLightingState();
      const enabled = !cur.falseColorLux;
      updateLightingState({ falseColorLux: enabled });
      if (enabled) {
        ctx.echo(t("iesLight.echo.falseColorOn"));
      } else {
        ctx.echo(t("iesLight.echo.falseColorOff"));
      }
      return;
    }

    if (raw === "luxgrid" || raw === "lux" || raw === "ugr") {
      const cur = getLightingState();
      const lights = cur.sceneLights;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const e of ctx.drawing.all()) {
        if (e.layerId === "LUX_HEATMAP") continue;
        if (e.type === "line") {
          minX = Math.min(minX, e.a.x, e.b.x);
          maxX = Math.max(maxX, e.a.x, e.b.x);
          minY = Math.min(minY, e.a.y, e.b.y);
          maxY = Math.max(maxY, e.a.y, e.b.y);
        } else if (e.type === "polyline") {
          for (const v of e.vertices) {
            minX = Math.min(minX, v.x);
            maxX = Math.max(maxX, v.x);
            minY = Math.min(minY, v.y);
            maxY = Math.max(maxY, v.y);
          }
        }
      }
      if (!Number.isFinite(minX) || maxX - minX < 500 || maxY - minY < 500) {
        minX = 0;
        maxX = 8000;
        minY = 0;
        maxY = 6000;
      }

      const activeLights =
        lights.length > 0
          ? lights
          : [
              {
                id: "ies-auto-1",
                name: "IES-Auto-1",
                kind: "spot" as const,
                enabled: true,
                x: (minX + maxX) * 0.5,
                y: (minY + maxY) * 0.5,
                z: 2800,
                color: 0xfff5e4,
                intensity: 1.0,
                distance: 10000,
                iesProfileId: "downlight-wide",
                iesCandelaPeak: BUILTIN_IES_PRESETS["downlight-wide"].peakCandela,
              },
            ];

      const report = computeWorkplaneIlluminanceGrid(
        activeLights,
        { minX, maxX, minY, maxY },
        () => ctx.drawing.nextId(),
        { profiles: customIesProfiles },
      );

      if (!ctx.drawing.layer("LUX_HEATMAP")) {
        ctx.drawing.addLayer(makeLayer("LUX_HEATMAP", "#eab308"));
      }
      const old = [...ctx.drawing.all()].filter((e) => e.layerId === "LUX_HEATMAP");
      if (old.length > 0) {
        historyFor(ctx.drawing).execute(new DeleteEntitiesCommand(ctx.drawing, old.map((e) => e.id)));
      }
      historyFor(ctx.drawing).execute(
        new AddEntitiesCommand(ctx.drawing, [...report.heatmapEntities]),
      );
      updateLightingState({ falseColorLux: true });
      ctx.echo(
        t("iesLight.echo.luxSummary", {
          mean: String(report.meanLux),
          min: String(report.minLux),
          max: String(report.maxLux),
          u0: String(report.uniformity),
          ugr: String(report.ugr),
        }),
      );
      return;
    }

    let profile: IesPhotometryProfile | null = null;
    if (raw === "importies" || raw === "import") {
      const path = await pickFileToRead(t("cmd.view.iesLight.title"), "IES", ["ies", "txt"]).catch(() => null);
      if (!path) return;
      const text = await readTextFile(path).catch(() => "");
      profile = parseIesPhotometry(text, "ies-" + String(Date.now()));
      if (!profile) {
        ctx.refuse(t("iesLight.refuse.invalidIes"));
        return;
      }
      customIesProfiles[profile.id] = profile;
    } else {
      const presetId: IesPresetId =
        raw === "presetwallwash" || raw === "wallwash"
          ? "wallwasher-asym"
          : raw === "presetspot" || raw === "spot"
            ? "track-spot-24"
            : "downlight-wide";
      profile = BUILTIN_IES_PRESETS[presetId];
    }

    const ptRes = await ctx.getPoint({ prompt: t("iesLight.prompt.origin") });
    const at = ptRes.kind === "point" ? ptRes.point : { x: 3000, y: 3000 };
    const cur = getLightingState();
    const lightId = "ies-" + String(cur.sceneLights.length + 1);
    updateLightingState({
      sceneLights: [
        ...cur.sceneLights,
        {
          id: lightId,
          name: profile.label,
          kind: "spot",
          enabled: true,
          x: at.x,
          y: at.y,
          z: 2800,
          targetX: at.x,
          targetY: at.y,
          targetZ: 0,
          color: 0xfff5e4,
          intensity: 1.0,
          distance: 10000,
          angleDeg: 55,
          iesProfileId: profile.id,
          iesCandelaPeak: profile.peakCandela,
        },
      ],
    });
    ctx.echo(
      t("iesLight.echo.placed", {
        label: profile.label,
        peak: String(profile.peakCandela),
      }),
    );
  },
};
