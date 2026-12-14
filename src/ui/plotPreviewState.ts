import { useEffect, useState } from "react";
import type { PaperRect } from "../engine/export/plotCanvas";
import type { StringKey } from "../i18n/catalog";
import { t, tPlural } from "../i18n/t";
import { bus } from "../ipc/bus";
import type { PlotInk } from "./common/plotDialogModel";
import type { PlotText } from "./common/plotHost";
import { plotModelText } from "./plotModelText";

/** ⚠ Explicit maps — a templated key is invisible to the orphan sweep. */
/** The INK's name and what it does, keyed by the model's own token (added 2026-10-06). */
const INK_NAME: Record<PlotInk, StringKey> = {
  color: "plot.ink.color",
  gray: "plot.ink.gray",
  mono: "plot.ink.mono",
};
const INK_HINT: Record<PlotInk, StringKey> = {
  color: "plot.ink.color.hint",
  gray: "plot.ink.gray.hint",
  mono: "plot.ink.mono.hint",
};

const STAMP_CORNER: Record<string, StringKey> = {
  "bottom-left": "plot.corner.bottomLeft",
  "bottom-right": "plot.corner.bottomRight",
  "top-left": "plot.corner.topLeft",
  "top-right": "plot.corner.topRight",
};

const STAMP_FIELD: Record<string, StringKey> = {
  drawingName: "plot.field.drawingName",
  layoutName: "plot.field.layoutName",
  paperSize: "plot.field.paperSize",
  plotScale: "plot.field.plotScale",
  date: "plot.field.date",
  login: "plot.field.login",
};

/**
 * Draft's words for the portable plot controls, in the language in force NOW.
 *
 * ⚠ Lifted out of `PlotPreview`'s memo unchanged (2026-10-06) so the Sheet panel
 * hands `PlotStyleTableControls` the SAME words the dialog does, rather than a
 * second copy or a narrowed one — that control is byte-locked against Redline
 * (`plotDrift.test.ts`), so its `text: PlotText` prop cannot be narrowed here.
 * Callers memoise it on the language; see the memo in `PlotPreview` for why.
 */
export function plotTextNow(): PlotText {
  return {
    /**
     * ⚠ `PlotText` EXTENDS `PlotModelText`, so the controls can pass this
     * straight into `parsePageRange` and friends without a second object.
     */
    ...plotModelText(),
    paperSize: t("plot.paperSize"),
    paperToPlotOnto: t("plot.paperToPlotOnto"),
    plotScale: t("plot.plotScale"),
    fitToPaper: t("plot.fitToPaper"),
    scaleLineweights: t("plot.scaleLineweights"),
    choosePaperFirst: t("plot.choosePaperFirst"),
    noEffectAtActualSize: t("plot.noEffectAtActualSize"),
    plotOffset: t("plot.plotOffset"),
    centerThePlot: t("plot.centerThePlot"),
    centerThePlotHint: t("plot.centerThePlotHint"),
    whatToPlot: t("plot.whatToPlot"),
    whatToPlotLabel: t("plot.whatToPlotLabel"),
    window: t("plot.window"),
    pageSetup: t("plot.pageSetup"),
    pageSetupName: t("plot.pageSetupName"),
    none: t("plot.none"),
    add: t("plot.add"),
    cancel: t("plot.cancel"),
    save: t("plot.save"),
    noPageSetups: t("plot.noPageSetups"),
    printer: t("plot.printer"),
    printerDefault: t("plot.printerDefault"),
    nameLabel: t("plot.nameLabel"),
    paperSource: t("plot.paperSource"),
    paperSourceLabel: t("plot.paperSourceLabel"),
    copies: t("plot.copies"),
    numberOfCopies: t("plot.numberOfCopies"),
    sentAtScaleAbove: t("plot.sentAtScaleAbove"),
    sheetsToPlot: t("plot.sheetsToPlot"),
    sheetsToPlotLabel: t("plot.sheetsToPlotLabel"),
    sheetRangeHint: t("plot.sheetRangeHint"),
    all: t("plot.all"),
    plotStyleTable: t("plot.plotStyleTable"),
    drawingOrientation: t("plot.drawingOrientation"),
    portrait: t("plot.portrait"),
    landscape: t("plot.landscape"),
    orientationHint: t("plot.orientationHint"),
    sections: t("plot.sections"),
    plotStampCorner: t("plot.plotStampCorner"),
    // ⚠ Explicit maps rather than a templated key — invisible to the orphan
    // sweep otherwise (`booleanCommands.ts`).
    stampCorner: (corner: string) => t(STAMP_CORNER[corner] ?? "plot.corner.bottomLeft"),
    stampField: (field: string) => t(STAMP_FIELD[field] ?? "plot.field.drawingName"),
    /* PlotScaleControls — ⚠ every one of these was a literal or an unpassed default. */
    sheetItselfActualSize: t("plot.sheetItselfActualSize"),
    fitToPaperHint: t("plot.fitToPaperHint"),
    noOtherPaperToFitTo: t("plot.noOtherPaperToFitTo"),
    scaledToFillPaper: t("plot.scaledToFillPaper"),
    actualSizeRuler: t("plot.actualSizeRuler"),
    scaleLineweightsHint: t("plot.scaleLineweightsHint"),
    nothingToScaleHint: t("plot.nothingToScaleHint"),
    lineweightsNotTrue: t("plot.lineweightsNotTrue"),
    lineweightsTrueWidth: t("plot.lineweightsTrueWidth"),
    /* PlotOffsetControls — ⚠ the two labels carry the COLON, which is French's. */
    offsetXLabel: t("plot.offsetXLabel"),
    offsetYLabel: t("plot.offsetYLabel"),
    plotOffsetX: t("plot.offsetX"),
    plotOffsetY: t("plot.offsetY"),
    centringDecidesOffset: t("plot.centringDecidesOffset"),
    fromLeftEdge: (unit: string) => t("plot.fromLeftEdge", { unit }),
    fromBottomEdge: (unit: string) => t("plot.fromBottomEdge", { unit }),
    centredOnPaper: t("plot.centredOnPaper"),
    measuredFromCorner: (unit: string) => t("plot.measuredFromCorner", { unit }),
    /* PlotAreaControls */
    plotArea: t("plot.plotArea"),
    dragARectangle: t("plot.dragARectangle"),
    noWindowPicked: t("plot.noWindowPicked"),
    cancelThePick: t("plot.cancelThePick"),
    pickAnotherWindow: t("plot.pickAnotherWindow"),
    pickWindow: t("plot.pickWindow"),
    /* PlotSetupControls */
    pageSetupTitle: t("plot.pageSetupTitle"),
    theSheet: t("plot.theSheet"),
    forgetNamed: (name: string) => t("plot.forgetNamed", { name }),
    /* PlotPrintControls */
    printerPlotter: t("plot.printerPlotter"),
    noPrintersFound: t("plot.noPrintersFound"),
    /* PlotSheetsControl */
    sheetsTitle: t("plot.sheetsTitle"),
    /**
     * ⚠⚠ **The PLURAL is applied HERE, where a language lives.** The control
     * used to write `${n} sheets — …`, an English rule inside a file that is
     * held byte-identical across repos. ⚠ The JOINER is the host's too: a
     * comma-space is not universal.
     */
    sheetsChosen: (count: number, names: readonly string[]) =>
      tPlural("plot.sheetsChosen", count, { names: names.join(t("plot.sheets.join")) }),
    /* PlotInkControls */
    plotStyleTableTitle: t("plot.plotStyleTableTitle"),
    drawingOrientationTitle: t("plot.drawingOrientationTitle"),
    coloursFromTable: (name: string) => t("plot.coloursFromTable", { name }),
    plotsAsDrawingLooks: t("plot.plotsAsDrawingLooks"),
    noTablesInDrawing: t("plot.noTablesInDrawing"),
    plotAsDrawn: t("plot.plotAsDrawn"),
    followDefaultTable: t("plot.followDefaultTable"),
    followsDefaultTable: (name: string) => t("plot.followsDefaultTable", { name }),
    followsNoDefault: t("plot.followsNoDefault"),
    /* PlotInkModeControls (added 2026-10-06) — ⚠ explicit maps, as `stampField`. */
    inkTitle: t("plot.inkTitle"),
    ink: t("plot.ink"),
    inkName: (ink: PlotInk) => t(INK_NAME[ink]),
    inkHint: (ink: PlotInk) => t(INK_HINT[ink]),
    plotLineweights: t("plot.plotLineweights"),
    lineweightsOffHint: t("plot.lineweightsOffHint"),
    /* PlotSetupControls' DEFAULT */
    defaultMarked: (name: string) => t("plot.defaultMarked", { name }),
    setAsDefault: t("plot.setAsDefault"),
    isTheDefault: t("plot.isTheDefault"),
    /* PlotPreviewSurface — ⚠ drawn on the canvas, invisible to every guard. */
    drawingThePreview: t("plot.drawingThePreview"),
    previewCouldNotBeDrawn: t("plot.previewCouldNotBeDrawn"),
    /* PlotStampControls */
    plotStampTitle: t("plot.plotStampTitle"),
    stampThisPlot: t("plot.stampThisPlot"),
    stampFieldRow: (label: string, value: string) => t("plot.stampFieldRow", { label, value }),
    stampFieldEmpty: (label: string) => t("plot.stampFieldEmpty", { label }),
    nothingAddedToPaper: t("plot.nothingAddedToPaper"),
    stampPrints: (preview: string) => t("plot.stampPrints", { preview }),
    nothingTicked: t("plot.nothingTicked"),
  };
}

/** Subscribe the shell to §13.1a's preview event. */
export function usePlotPreview(): {
  open: boolean;
  layoutId?: string;
  ink?: PlotInk;
  window?: PaperRect;
  /** ⚠ EXPORT's chosen filename — see the `plot:preview` note in `bus.ts`. */
  outPath?: string;
  close: () => void;
} {
  const [state, setState] = useState<{
    open: boolean;
    layoutId?: string;
    ink?: PlotInk;
    window?: PaperRect;
    outPath?: string;
  }>({ open: false });

  useEffect(
    () =>
      bus.on("plot:preview", (e) =>
        setState({
          open: true,
          layoutId: e.layoutId,
          ink: e.ink,
          window: e.window,
          outPath: e.outPath,
        }),
      ),
    [],
  );

  return { ...state, close: () => setState({ open: false }) };
}
