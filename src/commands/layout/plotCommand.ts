import { plotReport } from "../../engine/export/plotReport";
import { t, tPlural } from "../../i18n/t";
import { plotPageRect, type PaperRect } from "../../engine/export/plotSheet";
import type { Layout } from "../../engine/scene/layout";
import { bus } from "../../ipc/bus";
import { replayInFlight } from "../replayState";
import { writePlot } from "./writePlot";
import { pickModelWindow, plotModelTyped, takeModelWindowPick } from "./modelPlotCommand";
import { MODEL_SPACE } from "../../engine/scene/layout";
import type { CommandDef } from "../types";
import { sheetPlotSettings } from "../../engine/scene/plotPresets";
import { plotInkOf, plotsLineweights, type PlotInk } from "../../ui/common/plotDialogModel";

/** The typed KEYWORD for each ink — canonical, never translated (§8.1). */
const INK_KEYWORD: Record<PlotInk, string> = { color: "Color", gray: "Gray", mono: "Monochrome" };

/**
 * PLOT (plan.md Phase 3.2).
 *
 * From a SHEET it plots that layout: a sheet carries the scale, the border and
 * the title block. ⚠⚠ **From MODEL SPACE it plots the model** (ruled
 * 2026-10-06, overturning §13.1a's refusal) — a window, the extents, the
 * display, a pane or all four, onto a chosen paper at a typed scale or a
 * fitted one that is STATED. The refusal's reason was that a fitted model plot
 * has a scale nobody can say; `modelPlotCommand.ts` says it.
 */
/** Paper sizes read as sizes rather than as the noise a drag leaves behind. */
const fmt = (n: number): string => String(Math.round(n * 100) / 100);

/**
 * Two corners on the sheet, in PAPER coordinates (spec.md §13.1a).
 *
 * ⚠ **It refuses when the chosen layout is not the space you are in**, rather
 * than picking anyway. A point picked in model space is in MODEL coordinates,
 * and taking it as a paper rectangle would crop the sheet to a region measured
 * in the building's units — a page a few thousandths of an inch across, or an
 * empty one. What would clear it is switching to the sheet, and the message says
 * so.
 */
async function pickPlotWindow(
  ctx: Parameters<NonNullable<CommandDef["run"]>>[0],
  layout: Layout,
): Promise<PaperRect | undefined> {
  if (ctx.drawing.activeSpace !== layout.id) {
    // ⚠ `LAYOUT Set`, `PLOT` and `Window` are typed vocabulary — a command, a
    // command and a keyword — so they are substituted, not written into the
    // sentence. A drafter reading French still types exactly what is shown.
    ctx.echo(
      t("layout.refuse.windowNeedsSheet", {
        name: layout.name,
        command: `LAYOUT Set ${layout.name}`,
        plot: "PLOT Window",
      }),
      "error",
    );
    return undefined;
  }

  const first = await ctx.getPoint({ prompt: t("layout.prompt.windowFirst") });
  if (first.kind !== "point") return undefined;
  const second = await ctx.getPoint({
    prompt: t("layout.prompt.windowOpposite"),
    basePoint: first.point,
    onPreview: (p, ghost) => ghost.rect(first.point, p, "window"),
  });
  if (second.kind !== "point") return undefined;

  const rect = plotPageRect(layout, { min: first.point, max: second.point });
  // A window with no area is not a page. Refused rather than clamped, because
  // any clamp would invent a size the drafter did not pick.
  if (!(rect.max.x - rect.min.x > 0) || !(rect.max.y - rect.min.y > 0)) {
    ctx.echo(t("layout.refuse.windowDegenerate"), "error");
    return undefined;
  }
  return rect;
}

/**
 * **A filename EXPORT has already asked for** — §3.4's noun-verb shape, and the
 * same one `preselectOpenPath` uses for the start screen's recent list.
 *
 * ⛔⛔ **Without it, EXPORT's PDF row raises TWO save dialogs.** The drafter
 * names the file in EXPORT's dropdown, and `writePlot` — which has always
 * chosen its own path — asks again with a name derived from the drawing. *The
 * name they typed is not the name they got*, which is the sentence
 * `pickSaveAs`'s note was written about, one command over.
 *
 * ⚠⚠ **CONSUMED ON READ.** A path left standing would attach itself to some
 * unrelated `PLOT` typed later in the session — a plot silently overwriting a
 * file the drafter named ten minutes ago for something else. That is a worse
 * defect than the two dialogs, so the slot is emptied whether or not the plot
 * that reads it goes on to succeed.
 *
 * ⚠ It carries the PATH only. Paper, scale, ink and placement are the plot
 * dialog's questions and EXPORT has no business answering them.
 */
let preselectedPlotPath: string | null = null;

export function preselectPlotPath(path: string): void {
  preselectedPlotPath = path;
}

/** Take it, and leave the slot empty. */
function takePlotPath(): string | undefined {
  const path = preselectedPlotPath;
  preselectedPlotPath = null;
  return path ?? undefined;
}

export const plotCommand: CommandDef = {
  id: "layout.plot",
  title: "Plot",
  /**
   * ⚠ `publish` is NOT here any more (decided 2026-10-06): PUBLISH is its own
   * command, the batch window (`publishCommand.ts`). As an alias it promised
   * a batch across drawings and delivered one drawing's dialog.
   */
  aliases: ["plot", "print"],

  /**
   * ⚠ **NO `unavailable` PREDICATE ANY MORE**, and that is the point of the
   * change rather than a side effect. `needsSheet` greyed PLOT out and refused it
   * when a drawing had no layouts — correct about §13.1a's rule and a dead end in
   * practice. Model space plots the model now (2026-10-06) and a sheet plots
   * itself, so there is no state in which plotting is unavailable, and a
   * greyed-out menu item would be a lie.
   */
  async run(ctx) {
    /**
     * The model surface's "Pick window" (added 2026-10-06): this run takes two
     * corners, keeps them as the drawing's last window, and stops — the dialog
     * that asked is waiting, hidden, for `plot:modelWindow`.
     */
    if (takeModelWindowPick()) {
      const picked = await pickModelWindow(ctx);
      bus.emit("plot:modelWindow", { picked: picked !== undefined });
      return;
    }

    /**
     * ⚠ Taken FIRST, before anything can return early. A path read late is a
     * path still sitting in the slot after a cancelled plot, waiting for the
     * next one.
     */
    const outPath = takePlotPath();

    /**
     * ⚠⚠ **MODEL SPACE PLOTS MODEL SPACE** (decided 2026-10-06: different
     * surfaces in model space and in a paper space). It
     * used to plot the drawing's FIRST SHEET from here — or offer to make one —
     * which is §13.1a's refusal of model plotting, now overturned. A drafter in
     * model space is looking at the model, and that is what they meant.
     */
    if (ctx.drawing.activeSpace === MODEL_SPACE) {
      if (!replayInFlight() && bus.hasListeners("plot:model")) {
        bus.emit("plot:model", outPath ? { outPath } : {});
        ctx.echo(t("layout.echo.plotting", { name: t("spaceTabs.model") }));
        return;
      }
      return plotModelTyped(ctx, outPath);
    }

    /**
     * The sheet you are ON (§13.1a). ⚠ It exists: `setActiveSpace` refuses an
     * id the drawing does not hold, and deleting the current sheet returns to
     * model space — which plotted above. The offer that MADE a sheet when there
     * were none (`sheetToPlot`'s `Fit`/`Blank`) went on 2026-10-06, when model
     * space began plotting the model and nothing could reach it any more.
     */
    const current = ctx.drawing.layout(ctx.drawing.activeSpace);
    if (!current) return;

    /**
     * ⚠⚠ **PLOT OPENS THE DIALOG** (decided 2026-08-12). It asked its questions at
     * the prompt and the dialog was called "preview", which is the convention inverted:
     * there, PLOT opens the plot dialog and *Preview* is a button inside it. A
     * drafter typing PLOT is asking to plot, and everything they need to decide —
     * sheet, scale, area, ink — is a thing to SEE rather than to answer blind.
     *
     * ⚠⚠ **The prompts remain, and not as an apology.** A macro replaying `PLOT`
     * drives §10.4's command line and would hang on a modal nothing types into;
     * a headless run has no shell at all. Both take the typed route, which is why
     * it has to keep working rather than merely exist.
     */
    const openDialog = !replayInFlight() && bus.hasListeners("plot:preview");

    /**
     * ⚠ **The sheet is settled BEFORE the report**, and getting that backwards
     * is a defect this command briefly had: the typed route lets a drafter name
     * a different layout, so a preflight run on the current one would describe a
     * sheet nobody asked to plot — and describe it convincingly.
     */
    let layout = current;
    if (!openDialog) {
      const nameRes = await ctx.getString({
        prompt: t("layout.prompt.whichLayout", { current: current.name }),
        defaultValue: current.name,
        validate: (v) =>
          ctx.drawing.layoutByName(v) ? null : t("layout.refuse.noSuchLayout", { name: v.trim() }),
      });
      if (nameRes.kind !== "string") return;
      layout = ctx.drawing.layoutByName(nameRes.value)!;
    }

    // ⚠ **Reported BEFORE the sheet is issued**, which §16.7 and §16.18 both
    // require and which is as true of a dialog as of a prompt: a warning printed
    // after the PDF is written is a warning about a file that already exists.
    const report = plotReport(ctx.drawing, layout);
    for (const w of report.warnings) ctx.echo(w, "error");
    for (const n of report.notes) ctx.echo(n);

    if (openDialog) {
      bus.emit("plot:preview", { layoutId: layout.id, ...(outPath ? { outPath } : {}) });
      ctx.echo(t("layout.echo.plotting", { name: layout.name }));
      return;
    }

    /**
     * The INK, three-way since the 2026-10-06 ruling. ⚠ It starts from the
     * sheet's own resolution (its settings, its preset, the drawing's DEFAULT),
     * so typing PLOT and pressing Enter plots what the dialog would open on.
     */
    let ink: PlotInk = plotInkOf(sheetPlotSettings(ctx.drawing, layout).settings);
    let window: PaperRect | undefined;

    /**
     * ⚠ **A LOOP, because Window answers a different question from the other
     * three.** Colour, Monochrome and Preview each end the command; picking a
     * window narrows what will be plotted and leaves the ink still unasked. One
     * pass would have made a drafter re-run PLOT to say both.
     */
    for (;;) {
      const inkRes = await ctx.getString({
        // ⚠ The default is a typed KEYWORD and stays canonical — retypeable
        // verbatim (§8.1), exactly as the choice rows in PROPERTIES do.
        prompt: t("layout.prompt.plotIn", { current: INK_KEYWORD[ink] }),
        // ⚠ `Gray` is a typed KEYWORD and stays canonical US in every language.
        keywords: ["Color", "Gray", "Monochrome", "Window", "Preview"],
        defaultValue: INK_KEYWORD[ink],
      });
      if (inkRes.kind === "cancelled") return;
      const answer = (inkRes.kind === "keyword" ? inkRes.keyword : inkRes.value).toLowerCase();

      if (answer.startsWith("w")) {
        const picked = await pickPlotWindow(ctx, layout);
        // `undefined` is a cancelled or refused pick; the loop re-asks rather
        // than plotting the whole sheet, which is not what was asked for.
        if (picked) {
          window = picked;
          ctx.echo(
            t("layout.echo.plotWindowPicked", {
              width: fmt(picked.max.x - picked.min.x),
              height: fmt(picked.max.y - picked.min.y),
              window: "Window",
            }),
          );
        }
        continue;
      }

      ink = answer.startsWith("m") ? "mono" : answer.startsWith("g") ? "gray" : answer.startsWith("c") ? "color" : ink;

      // §14's gap 4, both halves. The report above is the PREFLIGHT — what will
      // not reach the paper — and the modal is the PICTURE of what will. ⚠ The ink
      // choice travels with it, because a preview in colour of a plot that will be
      // monochrome is a preview of a different sheet.
      if (answer.startsWith("p")) {
        bus.emit("plot:preview", { layoutId: layout.id, ink, window, ...(outPath ? { outPath } : {}) });
        // ⚠ `thing(s)` was the parenthesised-`s` dodge, which does not survive
        // translation — French wants *point* / *points*, and a language with
        // three plural forms has nowhere to put them. `tPlural` chooses, and
        // the zero case is its OWN sentence rather than "0 things".
        ctx.echo(
          report.warnings.length
            ? tPlural("layout.echo.previewWithWarnings", report.warnings.length)
            : t("layout.echo.previewClean"),
        );
        return;
      }
      break;
    }

    // The file itself goes through `writePlot`, which the preview's own Plot
    // button also calls — one plotter, two views of it.
    // ⚠ The sheet's LINEWEIGHTS and MARGINS travel too: they are not asked at
    // the prompt, so they come from the same resolution the ink started from.
    const issued = sheetPlotSettings(ctx.drawing, layout).settings;
    const result = await writePlot(ctx.drawing, layout, {
      ink,
      ...(plotsLineweights(issued) ? {} : { lineweights: false }),
      ...(issued.margins ? { margins: issued.margins } : {}),
      window,
      // ⚠ The typed route honours it too. A macro that ran EXPORT and answered
      // the prompts must write where EXPORT was told, not somewhere else.
      ...(outPath ? { outPath } : {}),
    });
    if (result.message) ctx.echo(result.message, result.ok ? "info" : "error");
  },
};
