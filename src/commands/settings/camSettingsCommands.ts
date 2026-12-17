import {
  GCODE_POST_IDS,
  POST_PROCESSORS,
  type GcodePostId,
} from "../../engine/cam/postProcessors";
import {
  DEFAULT_CAM_TOOLS,
  findCamTool,
  removeCamTool,
  upsertCamTool,
  type CamToolPreset,
} from "../../engine/cam/toolLibrary";
import { t, tPlural } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import { fmtLen } from "../format";
import type { CommandDef } from "../types";

function parsePostId(raw: string): GcodePostId | null {
  const norm = raw.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const id of GCODE_POST_IDS) {
    if (norm === id || POST_PROCESSORS[id].name.toLowerCase().replace(/[^a-z0-9]/g, "") === norm) {
      return id;
    }
  }
  if (norm.startsWith("l") && norm !== "laser") return "linuxcnc";
  if (norm === "las" || norm.includes("laser")) return "laser";
  if (norm.startsWith("g")) return "grbl";
  if (norm.startsWith("m")) return "mach3";
  if (norm.startsWith("f")) return "fanuc";
  return null;
}

export const camPostCommand: CommandDef = {
  id: "settings.campost",
  title: "CAM Post-Processor",
  aliases: ["campost", "postprocessor"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.camPost;
    const res = await ctx.getString({
      prompt: t("cam.post.prompt.select", {
        current: POST_PROCESSORS[current].name,
      }),
      keywords: GCODE_POST_IDS.map((id) => POST_PROCESSORS[id].name),
      defaultValue: POST_PROCESSORS[current].name,
    });
    if (res.kind === "cancelled") return;
    const next = parsePostId(res.kind === "keyword" ? res.keyword : res.value);
    if (!next) {
      ctx.refuse(t("cam.post.refuse.unknown"));
      return;
    }
    useSettingsStore.getState().setDrafting({ camPost: next });
    ctx.echo(
      t("cam.post.echo.set", {
        name: POST_PROCESSORS[next].name,
        ext: POST_PROCESSORS[next].defaultExtension,
      }),
    );
  },
};

export const camToolCommand: CommandDef = {
  id: "settings.camtool",
  title: "CAM Tool Library",
  aliases: ["camtool", "camtools"],

  async run(ctx) {
    const tools = useSettingsStore.getState().drafting.camTools;
    const actionRes = await ctx.getString({
      prompt: t("cam.tools.prompt.action"),
      keywords: ["List", "Add", "Remove", "Reset"],
      defaultValue: "List",
    });
    if (actionRes.kind === "cancelled") return;
    const action = (actionRes.kind === "keyword" ? actionRes.keyword : actionRes.value)
      .trim()
      .toLowerCase();

    if (action.startsWith("l")) {
      ctx.echo(tPlural("cam.tools.echo.count", tools.length));
      for (const tool of tools) {
        ctx.echo(
          t("cam.tools.echo.item", {
            name: tool.name,
            dia: fmtLen(tool.diameter),
            stepover: String(tool.stepoverPct),
            feed: String(tool.feedRate),
          }),
        );
      }
      return;
    }

    if (action.startsWith("res")) {
      useSettingsStore.getState().setDrafting({
        camTools: DEFAULT_CAM_TOOLS.map((item) => ({ ...item })),
      });
      ctx.echo(t("cam.tools.echo.reset"));
      return;
    }

    if (action.startsWith("rem")) {
      const targetRes = await ctx.getString({ prompt: t("cam.tools.prompt.name") });
      if (targetRes.kind !== "string") return;
      const found = findCamTool(tools, targetRes.value);
      if (!found) {
        ctx.refuse(t("cam.tools.refuse.notFound", { name: targetRes.value.trim() }));
        return;
      }
      useSettingsStore.getState().setDrafting({
        camTools: removeCamTool(tools, found.id),
      });
      ctx.echo(t("cam.tools.echo.removed", { name: found.name }));
      return;
    }

    const nameRes = await ctx.getString({ prompt: t("cam.tools.prompt.name") });
    if (nameRes.kind !== "string" || !nameRes.value.trim()) return;
    const name = nameRes.value.trim();

    const diaRes = await ctx.getValue({
      prompt: t("cam.pocket.prompt.toolDiameter", { size: fmtLen(6) }),
      defaultValue: 6,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("cam.pocket.validate.diameter")),
    });
    if (diaRes.kind !== "value") return;

    const feedRes = await ctx.getValue({
      prompt: t("gcode.prompt.feedRate", { rate: "800" }),
      defaultValue: 800,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("gcode.validate.positive")),
    });
    if (feedRes.kind !== "value") return;

    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `tool-${tools.length + 1}`;
    const preset: CamToolPreset = {
      id,
      name,
      diameter: diaRes.value,
      stepoverPct: 50,
      stepDown: Math.max(0.25, Number((diaRes.value * 0.5).toFixed(3))),
      feedRate: feedRes.value,
      plungeFeed: Math.max(50, Math.round(feedRes.value * 0.35)),
      spindleRpm: 14000,
      post: useSettingsStore.getState().drafting.camPost,
    };
    useSettingsStore.getState().setDrafting({ camTools: upsertCamTool(tools, preset) });
    ctx.echo(t("cam.tools.echo.saved", { name: preset.name, dia: fmtLen(preset.diameter) }));
  },
};
