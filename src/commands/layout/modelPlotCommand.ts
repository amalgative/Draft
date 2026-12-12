import { t, tPlural } from "../../i18n/t";
import { bus } from "../../ipc/bus";
import { plotReport } from "../../engine/export/plotReport";
import { PAPER_SIZES, formatScale, parseScale } from "../../engine/scene/layout";
import { modelPlotPaperName, modelPlotSettings } from "../../engine/scene/plotPresets";
import { plotInkOf, plotsLineweights, type PlotInk } from "../../ui/common/plotDialogModel";
import { useSettingsStore } from "../../state/settingsStore";
import { DRAWING_PANE, pointedPane } from "../../engine/render3d/currentView";
import { writePlot } from "./writePlot";
import {
  MODEL_AREA_KEYWORDS,
  QUADRANT_KEYWORD,
  QUADRANTS,
  fourUpRegions,
  planModelPlot,
  type ModelAreaKind,
} from "./modelPlotAreas";
import type { ModelScale } from "../../engine/export/modelPlot";
import { DEFAULT_ARRANGEMENT, vportLayout, type Quadrant } from "../../engine/render3d/viewports";
import type { PlotWindow } from "../../ui/common/plotDialogModel";
import type { CommandContext } from "../types";

/**
 * PLOT FROM MODEL SPACE — the typed door (added 2026-10-06), and the window pick
 * the dialog borrows.
 *
 * `PLOT` in model space opens the dialog's MODEL surface when there is a shell
 * to open it in; a macro replaying `PLOT`, or a headless run, takes these
 * prompts instead — `[Window/Last/Extents/Display/View/All4/Pane]`, the paper,
 * the scale (`Fit` or a typed one) and the ink — for the reason the sheet route
 * keeps its prompts: a modal nothing types into would hang the replay.
 */

/** The typed KEYWORD for each ink — canonical, never translated (§8.1). */
const INK_KEYWORD: Record<PlotInk, string> = { color: "Color", gray: "Gray", mono: "Monochrome" };

const fmt = (n: number): string => String(Math.round(n * 100) / 100);

/**
 * ⚠ **The dialog's "Pick window" asks for ONE run of PLOT to take two corners
 * and stop.** A slot rather than a second command: the pick is part of
 * plotting, and a command of its own would be a sixth door to register for a
 * thing nobody types. CONSUMED ON READ, for `preselectPlotPath`'s reason — a
 * request left standing would turn some later `PLOT` into a bare pick.
 */
let pickRequested = false;

export function requestModelWindowPick(): void {
  pickRequested = true;
}

export function takeModelWindowPick(): boolean {
  const was = pickRequested;
  pickRequested = false;
  return was;
}

/**
 * Two corners on screen, kept as the drawing's LAST window (the ruling: it
 * is saved IN THE DRAWING). Undefined when cancelled or degenerate.
 *
 * ⚠ In MODEL units, unlike the sheet route's `PLOT Window`, which picks on the
 * paper — this is a rectangle of the building, and the scale decides how big
 * it is on the page.
 */
export async function pickModelWindow(ctx: CommandContext): Promise<PlotWindow | undefined> {
  const first = await ctx.getPoint({ prompt: t("layout.prompt.windowFirst") });
  if (first.kind !== "point") return undefined;
  const second = await ctx.getPoint({
    prompt: t("layout.prompt.windowOpposite"),
    basePoint: first.point,
    onPreview: (p, ghost) => ghost.rect(first.point, p, "window"),
  });
  if (second.kind !== "point") return undefined;
  const w: PlotWindow = {
    minX: Math.min(first.point.x, second.point.x),
    minY: Math.min(first.point.y, second.point.y),
    maxX: Math.max(first.point.x, second.point.x),
    maxY: Math.max(first.point.y, second.point.y),
  };
  if (!(w.maxX - w.minX > 0) || !(w.maxY - w.minY > 0)) {
    ctx.echo(t("layout.refuse.windowDegenerate"), "error");
    return undefined;
  }
  ctx.drawing.lastPlotWindow = w;
  ctx.echo(
    t("modelPlot.echo.windowKept", { w: fmt(w.maxX - w.minX), h: fmt(w.maxY - w.minY), last: "Last" }),
  );
  return w;
}

/** The scale typed as an answer: `Fit`, or anything `parseScale` reads. */
export function parseModelScale(raw: string): ModelScale | null {
  const s = raw.trim();
  if (/^f(it)?$/i.test(s)) return { kind: "fit" };
  const ratio = parseScale(s);
  return ratio ? { kind: "ratio", ratio } : null;
}

/** What a set of tile scales says — one, or each pane's. */
export function scalesText(scales: readonly number[]): string {
  return scales.map(formatScale).join(t("plot.sheets.join"));
}

/** What the plot is at: a fitted scale is said as FITTED, a typed one as given. */
const scaleMessage = (scale: ModelScale, scales: readonly number[]): string =>
  scale.kind === "fit"
    ? tPlural("modelPlot.echo.fitScale", scales.length, { scales: scalesText(scales) })
    : t("modelPlot.echo.atScale", { scale: scalesText(scales) });

/** `PLOT` in model space with no dialog to open: the prompts. */
export async function plotModelTyped(ctx: CommandContext, outPath: string | undefined): Promise<void> {
  const drawing = ctx.drawing;
  const start = modelPlotSettings(drawing);
  const base = useSettingsStore.getState().units.baseUnit;

  // ── What to plot ──
  const areaDefault = drawing.lastPlotWindow ? "Last" : "Extents";
  const areaRes = await ctx.getString({
    prompt: t("modelPlot.prompt.area", { current: areaDefault }),
    keywords: [...MODEL_AREA_KEYWORDS],
    defaultValue: areaDefault,
  });
  if (areaRes.kind === "cancelled") return;
  const said = (areaRes.kind === "keyword" ? areaRes.keyword : areaRes.value).trim().toLowerCase();
  let kind: ModelAreaKind;
  let pane: Quadrant | undefined;
  if (said.startsWith("w")) {
    if (!(await pickModelWindow(ctx))) return;
    kind = "last";
  } else if (said.startsWith("l")) kind = "last";
  else if (said.startsWith("d")) kind = "display";
  else if (said.startsWith("v")) kind = "view";
  else if (said.startsWith("a")) kind = "all4";
  else if (said.startsWith("p")) {
    kind = "pane";
    const four = fourUpRegions(drawing);
    if (!four) {
      ctx.echo(t("modelPlot.refuse.noFourUp", { vports: "VPORTS 4" }), "error");
      return;
    }
    // The default is the active viewport (the pane with the border); the 2D
    // pane's own quadrant when that is the 2D pane.
    const pointed = pointedPane(drawing.id);
    const arrangement = vportLayout(
      useSettingsStore.getState().drafting.vportArrangement ?? DEFAULT_ARRANGEMENT,
    );
    const here =
      four.find((f) =>
        pointed === DRAWING_PANE ? arrangement[f.quadrant] === "drawing" : `view3d:${f.quadrant}` === pointed,
      )?.quadrant ?? four[0]!.quadrant;
    const paneRes = await ctx.getString({
      prompt: t("modelPlot.prompt.pane", { current: QUADRANT_KEYWORD[here] }),
      keywords: four.map((f) => QUADRANT_KEYWORD[f.quadrant]),
      defaultValue: QUADRANT_KEYWORD[here],
    });
    if (paneRes.kind === "cancelled") return;
    const word = (paneRes.kind === "keyword" ? paneRes.keyword : paneRes.value).trim().toLowerCase();
    pane = QUADRANTS.find((q) => QUADRANT_KEYWORD[q].toLowerCase() === word);
    if (!pane) {
      ctx.echo(t("modelPlot.refuse.paneClosed"), "error");
      return;
    }
  } else kind = "extents";

  // ── The paper ──
  const sizes = Object.keys(PAPER_SIZES);
  const paperDefault = modelPlotPaperName(start.settings, base);
  const paperRes = await ctx.getString({
    prompt: t("modelPlot.prompt.paper", { current: paperDefault }),
    defaultValue: paperDefault,
    validate: (v) =>
      sizes.some((k) => k.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("layout.validate.oneOf", { options: sizes.join(", ") }),
  });
  if (paperRes.kind !== "string") return;
  const paperName = sizes.find((k) => k.toLowerCase() === paperRes.value.trim().toLowerCase())!;

  // ── The scale ──
  const scaleRes = await ctx.getString({
    prompt: t("modelPlot.prompt.scale", { fit: "Fit", current: "Fit" }),
    keywords: ["Fit"],
    defaultValue: "Fit",
    validate: (v) => (parseModelScale(v) ? null : t("modelPlot.validate.scale", { fit: "Fit" })),
  });
  if (scaleRes.kind === "cancelled") return;
  const scale = parseModelScale(scaleRes.kind === "keyword" ? scaleRes.keyword : scaleRes.value)!;

  const plan = planModelPlot(drawing, {
    kind,
    ...(pane ? { pane } : {}),
    paperName,
    orientation: "auto",
    scale,
    settings: start.settings,
    ...(start.presetName ? { presetName: start.presetName } : {}),
  });
  if ("refusal" in plan) {
    ctx.echo(plan.refusal, "error");
    return;
  }
  // ⚠⚠ **The scale is SAID** — the whole difference from the fit-to-page
  // approximation §13.1a refused. A fitted plot is at an exact, odd scale, and
  // the drafter is told which before anything is written.
  ctx.echo(scaleMessage(scale, plan.scales));

  // ⚠ Reported BEFORE the sheet is issued, as on a sheet (§16.7, §16.18).
  const report = plotReport(drawing, plan.sheet);
  for (const w of report.warnings) ctx.echo(w, "error");
  for (const n of report.notes) ctx.echo(n);

  // ── The ink ──
  let ink: PlotInk = plotInkOf(start.settings);
  const inkRes = await ctx.getString({
    prompt: t("layout.prompt.plotIn", { current: INK_KEYWORD[ink] }),
    keywords: ["Color", "Gray", "Monochrome", "Preview"],
    defaultValue: INK_KEYWORD[ink],
  });
  if (inkRes.kind === "cancelled") return;
  const answer = (inkRes.kind === "keyword" ? inkRes.keyword : inkRes.value).toLowerCase();
  if (answer.startsWith("p")) {
    if (bus.hasListeners("plot:model")) bus.emit("plot:model", { ink, ...(outPath ? { outPath } : {}) });
    ctx.echo(
      report.warnings.length
        ? tPlural("layout.echo.previewWithWarnings", report.warnings.length)
        : t("layout.echo.previewClean"),
    );
    return;
  }
  ink = answer.startsWith("m") ? "mono" : answer.startsWith("g") ? "gray" : answer.startsWith("c") ? "color" : ink;

  const result = await writePlot(drawing, plan.sheet, {
    ink,
    ...(plotsLineweights(start.settings) ? {} : { lineweights: false }),
    ...(outPath ? { outPath } : {}),
  });
  if (result.message) ctx.echo(result.message, result.ok ? "info" : "error");
}
