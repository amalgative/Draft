import { writeProfileGcode } from "../../engine/cam/gcodeExport";
import { getPostProcessor } from "../../engine/cam/postProcessors";
import { checkProfiles } from "../../engine/cam/profileCheck";
import { defaultHealTolerance, planProfileExport } from "../../engine/cam/profileExport";
import type { Entity } from "../../engine/scene/entity";
import { unitName } from "../../engine/units/units";
import { t, tPlural } from "../../i18n/t";
import { pickSaveAs, writeTextFile } from "../../ipc/commands";
import { exportBaseName } from "../../state/documents";
import { useSettingsStore } from "../../state/settingsStore";
import { errorText } from "../errorText";
import { fmtLen } from "../format";
import type { CommandDef } from "../types";
import { lookupsOf, refusedProfileExportPlan, storedKerf } from "./profileOutCommand";

export const gcodeOutCommand: CommandDef = {
  id: "cam.gcodeout",
  title: "G-Code Export",
  aliases: ["gcodeout", "gcode", "cncout"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("profileCheck.prompt.select"), useExisting: true });
    if (sel.kind !== "selection" || !sel.ids.length) return;
    const entities = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);

    const suggestedTol = defaultHealTolerance(checkProfiles(entities, lookupsOf(ctx.drawing)));
    const tolRes = await ctx.getValue({
      prompt: t("profileOut.prompt.tolerance", { size: fmtLen(suggestedTol) }),
      defaultValue: suggestedTol,
      validate: (v) => (Number.isFinite(v) && v >= 0 ? null : t("profileOut.validate.tolerance")),
    });
    if (tolRes.kind !== "value") return;
    const tolerance = tolRes.value === suggestedTol ? undefined : tolRes.value;

    const unit = useSettingsStore.getState().units.baseUnit;
    const kerfDefault = storedKerf();
    const kerfRes = await ctx.getValue({
      prompt: t("profileOut.prompt.kerf", {
        unit: unitName(unit),
        size: fmtLen(kerfDefault),
      }),
      defaultValue: kerfDefault,
      validate: (v) => (Number.isFinite(v) && v >= 0 ? null : t("profileOut.validate.kerf")),
    });
    if (kerfRes.kind !== "value") return;
    const kerf = kerfRes.value;
    useSettingsStore.getState().setDrafting({ camKerf: kerf });

    const plan = planProfileExport(entities, lookupsOf(ctx.drawing), tolerance, kerf);
    if (refusedProfileExportPlan(ctx, plan)) return;

    const imperial = unit === "inches" || unit === "feet";
    const defaultDepth = imperial ? 0.25 : 6;
    const depthRes = await ctx.getValue({
      prompt: t("gcode.prompt.cutDepth", { size: fmtLen(defaultDepth) }),
      defaultValue: defaultDepth,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("gcode.validate.positive")),
    });
    if (depthRes.kind !== "value") return;

    const defaultStep = Math.min(depthRes.value, imperial ? 0.125 : 3);
    const stepRes = await ctx.getValue({
      prompt: t("gcode.prompt.stepDown", { size: fmtLen(defaultStep) }),
      defaultValue: defaultStep,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("gcode.validate.positive")),
    });
    if (stepRes.kind !== "value") return;

    const defaultFeed = imperial ? 40 : 800;
    const feedRes = await ctx.getValue({
      prompt: t("gcode.prompt.feedRate", { rate: String(defaultFeed) }),
      defaultValue: defaultFeed,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("gcode.validate.positive")),
    });
    if (feedRes.kind !== "value") return;

    const tabsRes = await ctx.getValue({
      prompt: t("gcode.prompt.tabs", { count: "0" }),
      defaultValue: 0,
      validate: (v) => (Number.isInteger(v) && v >= 0 ? null : t("gcode.validate.tabs")),
    });
    if (tabsRes.kind !== "value") return;

    const post = useSettingsStore.getState().drafting.camPost;
    const ext = getPostProcessor(post).defaultExtension;
    const path = await pickSaveAs(`${exportBaseName(ctx.drawing)}.${ext}`, t("fileDialog.format.camGcode"), ext);
    if (!path) return;

    const res = writeProfileGcode(plan, {
      unit,
      post,
      cutDepth: depthRes.value,
      stepDown: stepRes.value,
      feedRate: feedRes.value,
      tabCount: tabsRes.value,
      tabWidth: imperial ? 0.15 : 3,
      leadInLength: imperial ? 0.125 : 2,
    });

    try {
      await writeTextFile(path, res.gcode);
    } catch (e) {
      ctx.echo(t("file.refuse.saveFailed", { error: errorText(e) }), "error");
      return;
    }

    if (res.unitAssumed) ctx.echo(t("gcode.echo.unitAssumed"), "info");
    ctx.echo(
      t("gcode.echo.written", {
        path,
        passes: tPlural("gcode.passes", res.passCount),
        tabs: tPlural("gcode.tabs", res.tabCount),
        lines: String(res.lineCount),
      }),
    );
  },
};
