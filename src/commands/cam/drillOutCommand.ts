import { extractDrillHoles, writeDrillGcode } from "../../engine/cam/drillToolpath";
import { getPostProcessor } from "../../engine/cam/postProcessors";
import type { Entity } from "../../engine/scene/entity";
import { t, tPlural } from "../../i18n/t";
import { pickSaveAs, writeTextFile } from "../../ipc/commands";
import { exportBaseName } from "../../state/documents";
import { useSettingsStore } from "../../state/settingsStore";
import { errorText } from "../errorText";
import { fmtLen } from "../format";
import type { CommandDef } from "../types";

export const drillOutCommand: CommandDef = {
  id: "cam.drillout",
  title: "Drill G-Code Export",
  aliases: ["drillout", "drill", "peckdrill"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("cam.drill.prompt.select"), useExisting: true });
    if (sel.kind !== "selection" || !sel.ids.length) return;
    const entities = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);

    const holes = extractDrillHoles(entities);
    if (holes.length === 0) {
      ctx.echo(t("cam.drill.refuse.empty"), "error");
      return;
    }

    const st = useSettingsStore.getState();
    const unit = st.units.baseUnit;
    const imperial = unit === "inches" || unit === "feet";
    const post = st.drafting.camPost;
    const postProfile = getPostProcessor(post);

    const defaultDepth = imperial ? 0.25 : 6;
    const depthRes = await ctx.getValue({
      prompt: t("gcode.prompt.cutDepth", { size: fmtLen(defaultDepth) }),
      defaultValue: defaultDepth,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("gcode.validate.positive")),
    });
    if (depthRes.kind !== "value") return;

    const defaultPeck = imperial ? 0.1 : 2;
    const peckRes = await ctx.getValue({
      prompt: t("cam.drill.prompt.peckDepth", { size: fmtLen(defaultPeck) }),
      defaultValue: defaultPeck,
      validate: (v) => (Number.isFinite(v) && v >= 0 ? null : t("cam.drill.validate.peck")),
    });
    if (peckRes.kind !== "value") return;

    const defaultFeed = imperial ? 15 : 300;
    const feedRes = await ctx.getValue({
      prompt: t("gcode.prompt.feedRate", { rate: String(defaultFeed) }),
      defaultValue: defaultFeed,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("gcode.validate.positive")),
    });
    if (feedRes.kind !== "value") return;

    const ext = postProfile.defaultExtension;
    const path = await pickSaveAs(
      `${exportBaseName(ctx.drawing)}-drill.${ext}`,
      t("fileDialog.format.camGcode"),
      ext,
    );
    if (!path) return;

    const res = writeDrillGcode(holes, {
      unit,
      post,
      cutDepth: depthRes.value,
      peckDepth: peckRes.value,
      feedRate: feedRes.value,
    });

    try {
      await writeTextFile(path, res.gcode);
    } catch (e) {
      ctx.echo(t("file.refuse.saveFailed", { error: errorText(e) }), "error");
      return;
    }

    if (res.unitAssumed) ctx.echo(t("gcode.echo.unitAssumed"), "info");
    ctx.echo(
      t("cam.drill.echo.written", {
        path,
        holes: tPlural("cam.drill.holes", holes.length),
        post: postProfile.name,
        lines: String(res.lineCount),
      }),
    );
  },
};
