import { bus } from "../../ipc/bus";
import { plotReport } from "../../engine/export/plotReport";
import { t } from "../../i18n/t";
import { MODEL_SPACE } from "../../engine/scene/layout";
import type { CommandDef } from "../types";

/**
 * PLOTPREVIEW — §14 gap 4's visual half (spec.md §13.1a).
 *
 * **A command because §11.1's first line requires one**, and the name is long on
 * the rule §11.4's panel commands already follow: `PREVIEW` alone would be a
 * second thing called almost `PLOT`'s keyword, and a fuzzy match between them is
 * exactly what §15's alias gate exists to prevent.
 *
 * ⚠ **It echoes the REPORT as well as opening the picture.** The preflight is
 * the half of gap 4 that says what will NOT reach the paper, and the two are
 * worth having together — but the command line is where §10.4's log keeps it,
 * so it is said in both places rather than moved into the modal.
 */
export const plotPreviewCommand: CommandDef = {
  id: "layout.plotPreview",
  title: "Plot Preview",
  aliases: ["plotpreview", "preview", "ppreview"],

  /** No predicate, for the reason `PLOT` has none: there is always something to plot. */
  async run(ctx) {
    // ⚠ From MODEL SPACE it opens the model surface, as PLOT does (decided
    // 2026-10-06) — previewing the first sheet from there would be a picture
    // of something the drafter is not looking at.
    if (ctx.drawing.activeSpace === MODEL_SPACE) {
      bus.emit("plot:model", {});
      ctx.echo(t("layout.echo.previewing", { name: t("spaceTabs.model") }));
      return;
    }
    // The sheet you are on — see `plotCommand` for why it exists.
    const current = ctx.drawing.layout(ctx.drawing.activeSpace);
    if (!current) return;

    const report = plotReport(ctx.drawing, current);
    for (const w of report.warnings) ctx.echo(w, "error");
    for (const n of report.notes) ctx.echo(n);

    bus.emit("plot:preview", { layoutId: current.id });
    ctx.echo(t("layout.echo.previewing", { name: current.name }));
  },
};
