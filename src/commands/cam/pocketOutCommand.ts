import { writePocketGcode } from "../../engine/cam/gcodeExport";
import { getPostProcessor } from "../../engine/cam/postProcessors";
import { generatePocketToolpath, type PocketDirection } from "../../engine/cam/pocketToolpath";
import { checkProfiles } from "../../engine/cam/profileCheck";
import { defaultHealTolerance, planProfileExport } from "../../engine/cam/profileExport";
import type { Entity } from "../../engine/scene/entity";
import { t, tPlural } from "../../i18n/t";
import { pickSaveAs, writeTextFile } from "../../ipc/commands";
import { exportBaseName } from "../../state/documents";
import { useSettingsStore } from "../../state/settingsStore";
import { errorText } from "../errorText";
import { fmtLen } from "../format";
import type { CommandDef } from "../types";
import { lookupsOf, refusedProfileExportPlan } from "./profileOutCommand";

export const pocketOutCommand: CommandDef = {
  id: "cam.pocketout",
  title: "Pocket G-Code Export",
  aliases: ["pocketout", "pocket"],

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
    const imperial = unit === "inches" || unit === "feet";

    const defaultDia = imperial ? 0.25 : 6;
    const diaRes = await ctx.getValue({
      prompt: t("cam.pocket.prompt.toolDiameter", { size: fmtLen(defaultDia) }),
      defaultValue: defaultDia,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("cam.pocket.validate.diameter")),
    });
    if (diaRes.kind !== "value") return;

    const stepoverRes = await ctx.getValue({
      prompt: t("cam.pocket.prompt.stepover", { pct: "50" }),
      defaultValue: 50,
      validate: (v) => (Number.isFinite(v) && v >= 10 && v <= 95 ? null : t("cam.pocket.validate.stepover")),
    });
    if (stepoverRes.kind !== "value") return;

    const dirDefault = t("cam.pocket.kw.insideOut");
    const dirRes = await ctx.getString({
      prompt: t("cam.pocket.prompt.direction", { dir: dirDefault }),
      keywords: [t("cam.pocket.kw.insideOut"), t("cam.pocket.kw.outsideIn")],
      defaultValue: dirDefault,
    });
    if (dirRes.kind === "cancelled") return;
    const dirLower = (dirRes.kind === "keyword" ? dirRes.keyword : dirRes.value).trim().toLowerCase();
    const direction: PocketDirection =
      dirLower === t("cam.pocket.kw.outsideIn").trim().toLowerCase() || dirLower.startsWith("out")
        ? "outside-in"
        : "inside-out";

    const plan = planProfileExport(entities, lookupsOf(ctx.drawing), tolerance, 0);
    if (refusedProfileExportPlan(ctx, plan)) return;

    const pocket = generatePocketToolpath(plan, {
      toolDiameter: diaRes.value,
      stepover: stepoverRes.value / 100,
      direction,
    });
    if (pocket.ringCount === 0) {
      ctx.echo(t("cam.pocket.refuse.empty"), "error");
      return;
    }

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

    const post = useSettingsStore.getState().drafting.camPost;
    const ext = getPostProcessor(post).defaultExtension;
    const path = await pickSaveAs(
      `${exportBaseName(ctx.drawing)}-pocket.${ext}`,
      t("fileDialog.format.camGcode"),
      ext,
    );
    if (!path) return;

    const res = writePocketGcode(pocket, {
      unit,
      post,
      cutDepth: depthRes.value,
      stepDown: stepRes.value,
      feedRate: feedRes.value,
    });

    try {
      await writeTextFile(path, res.gcode);
    } catch (e) {
      ctx.echo(t("file.refuse.saveFailed", { error: errorText(e) }), "error");
      return;
    }

    if (res.unitAssumed) ctx.echo(t("gcode.echo.unitAssumed"), "info");
    if (pocket.skippedOpenCount > 0) {
      ctx.echo(tPlural("cam.pocket.echo.skippedOpen", pocket.skippedOpenCount), "info");
    }
    ctx.echo(
      t("cam.pocket.echo.written", {
        path,
        rings: tPlural("cam.pocket.rings", pocket.ringCount),
        passes: tPlural("gcode.passes", res.passCount),
        lines: String(res.lineCount),
      }),
    );
  },
};
