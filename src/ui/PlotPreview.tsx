import { unitName } from "../engine/units/units";
import { plotStampClock } from "../commands/layout/plotStampClock";
import { plotStampIdentity } from "../commands/layout/plotStampIdentity";
import { plotModelText } from "./plotModelText";
import { t, tPlural } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { useLanguage } from "../i18n/useLanguage";
import type { PlotText } from "./common/plotHost";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useModalFocus } from "./common/modalFocus";
import { Select } from "./common/Select";
import { PlotPaperControls, PlotScaleControls } from "./common/PlotScaleControls";
import { PlotOffsetControls } from "./common/PlotOffsetControls";
import { PlotPaperView } from "./PlotPaperView";
import { pdfPicture, quickPaper } from "./livePlotPicture";
import { plotFingerprint } from "../commands/layout/plotFingerprint";
import type { PlotJob } from "../commands/layout/plotJob";
import { PlotAreaControls, PLOT_AREA_WINDOW } from "./common/PlotAreaControls";
import { PlotSetupControls } from "./common/PlotSetupControls";
import { PlotPrintControls } from "./common/PlotPrintControls";
import { PlotSheetsControl } from "./common/PlotSheetsControl";
import { PlotSectionRail } from "./common/PlotSectionRail";
import {
  PlotInkModeControls,
  PlotStyleTableControls,
  PlotOrientationControls,
} from "./common/PlotInkControls";
import { PlotStampControls } from "./common/PlotStampControls";
import type { PlotStamp, PlotStampValues } from "./common/plotStamp";
import { CENTERED, pageToSheet, sheetOriginOnPage, type PlotPlacement } from "./common/plotCamera";
import type { PlotArea } from "./common/plotHost";
import {
  DEFAULT_SCALE_MODE,
  describeOutputScale,
  findSetup,
  plotInkOf,
  plotsLineweights,
  parsePageRange,
  outputScaleFor,
  outputScaleProblem,
  plotOffsetProblem,
  type PlotInk,
  type PlotMargins,
  type PlotSettings,
  type PlotSetup,
  type ScaleMode,
} from "./common/plotDialogModel";
import {
  NO_PEN_TABLE,
  paperToFitInto,
  sheetPenTable,
  sheetPlotSettings,
} from "../engine/scene/plotPresets";
import { PAPER_SIZES, paperSizeIn } from "../engine/scene/layout";

/** ⚠ Draft's papers, named for the portable control that must not import them. */
const PAPER_NAMES = Object.keys(PAPER_SIZES);
import {
  fitCamera,
  plotPageRect,
  plotPaperRect,
  type PaperRect,
  type PreviewCamera,
} from "../engine/export/plotCanvas";
import { plotExtents } from "../engine/export/plotExtents";
import { resizeSheet } from "../commands/layout/pageSetupCommand";
import {
  DeletePageSetupCommand,
  SavePageSetupCommand,
  SetDefaultPageSetupCommand,
  SetLayoutPageSetupCommand,
  SetLayoutPlotStyleCommand,
} from "../engine/commands/layoutCommands";
import { historyFor } from "../engine/commands/historyFor";
import { printPlot } from "../commands/layout/printPlot";
import {
  BROWSER_PRINT_DIALOG,
  defaultInputSlot,
  listInputSlots,
  listPrinters,
  type PrinterInfo,
} from "../ipc/print";
import { usePrinterOutput } from "./usePrinterOutput";
import { fitBorder } from "../engine/scene/printerBorder";
import { borderNote, pdfKeepsNote } from "../commands/layout/borderNote";
import { plotReport } from "../engine/export/plotReport";
import { formatScale, viewportRect } from "../engine/scene/layout";
import { pointsPerPaperUnit, writePlot } from "../commands/layout/writePlot";
import { useSettingsStore } from "../state/settingsStore";
import { bus } from "../ipc/bus";
import type { Drawing } from "../engine/scene/drawing";
import type { Layout } from "../engine/scene/layout";
import type { ViewportEntity } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";

/**
 * §14 gap 4's VISUAL plot preview (spec.md §13.1a).
 *
 * **A MODAL, not a §11.4 panel**, and the reason is §11.4's own test for what
 * earns a panel: "a thing worth keeping open is a panel". A preview is not — it
 * is the look a drafter takes at the moment of issue, and it belongs beside the
 * report that is echoed at the same moment. It is the second modal in Draft,
 * after §11.1's Settings, and it uses the same `modal-*` shell.
 *
 * ⚠ **The picture and the PDF come from one walk.** `plotSheet` decides what
 * reaches the paper and `plotCanvas` paints those decisions; the file writer
 * paints the same ones to PDF operators. What this component owns is a camera,
 * a few controls and a Plot button — never a rule about what plots.
 *
 * ⚠ **Nothing here is the only way in**, which is §11.1's rule and the same one
 * the Settings modal answers to: PLOT types the whole of it, `PLOT Monochrome`
 * is the ink choice, and `PLOTPREVIEW` opens this.
 */

/** Paper sizes read as sizes rather than as the noise a drag leaves behind. */
const round = (n: number): number => Math.round(n * 100) / 100;

/**
 * The rail's table of contents, in the order the groups are laid out.
 *
 * ⚠⚠ **ONE list, and the ids are the groups' own.** Each `id` is passed to the
 * control that renders that group, so the anchor and the heading are the same
 * object — a rail built from a second list of names would drift from the panel
 * the first time either changed, which is the shape this repo has been caught by
 * three times (two producers of one string).
 *
 * ⚠ A row whose group is not rendered is dropped rather than shown dead — see
 * `SECTIONS` at the call site, which filters on what the sheet actually has.
 */
/**
 * ⚠⚠ **KEYS, not text — this table is built at MODULE LOAD.**
 *
 * `label: t("…")` here resolves once, at import, in whatever language the app
 * booted in, and the section headings would then never follow the toggle. Same
 * freeze as `LayersPanel`'s `STATES`, same week; the reader resolves `labelKey`.
 */
const ALL_SECTIONS: readonly { id: string; labelKey: StringKey; always: boolean }[] = [
  { id: "sec-setup", labelKey: "plot.sec.setup", always: true },
  { id: "sec-sheets", labelKey: "plot.sec.sheets", always: false },
  { id: "sec-printer", labelKey: "plot.sec.printer", always: true },
  { id: "sec-paper", labelKey: "plot.sec.paper", always: true },
  { id: "sec-area", labelKey: "plot.sec.area", always: true },
  { id: "sec-scale", labelKey: "plot.sec.scale", always: true },
  { id: "sec-offset", labelKey: "plot.sec.offset", always: true },
  { id: "sec-options", labelKey: "plot.sec.options", always: true },
  { id: "sec-style", labelKey: "plot.sec.style", always: true },
  { id: "sec-orientation", labelKey: "plot.sec.orientation", always: true },
  // §13.1a's plot stamp (added 2026-08-14). LAST, because it is the only
  // group that adds ink of its own rather than deciding how the drawing's
  // ink reaches the paper.
  { id: "sec-stamp", labelKey: "plot.sec.stamp", always: true },
];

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
 * Callers memoise it on the language; see the memo below for why.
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

export function PlotPreview({
  open,
  drawing,
  layoutId,
  ink: initialInk,
  window: initialWindow,
  outPath,
  onClose,
}: {
  open: boolean;
  drawing: Drawing;
  /** The sheet to open on. Absent opens on the first. */
  layoutId?: string;
  /** The INK `PLOT` was answered with (three-way since 2026-10-06). */
  ink?: PlotInk;
  /** §13.1a's plot window, when `PLOT Window` has already picked one. */
  window?: PaperRect;
  /**
   * ⚠ Where to write, when EXPORT's dropdown already asked. Absent means
   * `writePlot` raises its own chooser, which is what typing PLOT does.
   */
  outPath?: string;
  onClose: () => void;
}) {
  // ⚠ The plot controls' words are memoised on this below.
  const language = useLanguage();
  /**
   * ⚠⚠ **Draft's words for the portable plot controls.** They are byte-identity
   * gated against Redline's copies and may import nothing outside `ui/common`,
   * so the catalogue reaches them as a VALUE — the same way `plotHost`'s
   * renderer does.
   *
   * ⚠ Memoised on the LANGUAGE, not on `[]`: a frozen object would leave the
   * dialog in the previous language after a switch.
   */
  const plotText: PlotText = useMemo(() => plotTextNow(), [language]);

  const layouts = useMemo(() => (open ? drawing.layouts() : []), [drawing, open]);
  const [selected, setSelected] = useState<string | undefined>(layoutId);
  /** §13.1b's INK — COLOUR, GREY or MONO (added 2026-10-06). */
  const [ink, setInk] = useState<PlotInk>(initialInk ?? "color");
  /** Lineweights on or off. ⚠ ON is every older setup's answer. */
  const [lineweights, setLineweights] = useState(true);
  /**
   * The sheet's MARGINS, as its settings hold them. ⚠ Not edited here — the
   * Sheet panel and `PLOTMARGINS` do that — but CARRIED: the picture and the
   * file clip to them, and saving a preset keeps them.
   */
  const [margins, setMargins] = useState<PlotMargins | undefined>();
  /**
   * The tray a preset ASKED for, held until the queue's trays arrive — see
   * the tray effect, which otherwise picks the queue's own default.
   */
  const wantedTray = useRef<string | undefined>(undefined);
  const [cam, setCam] = useState<PreviewCamera | null>(null);
  /**
   * Which output is running, or null — **not a bare boolean**.
   *
   * ⚠⚠ **IT WAS ONE FLAG AND BOTH BUTTONS READ IT, so pressing `PDF…` made
   * PRINT say "Sending…".** Found by driving the shipped app on 2026-08-14: the
   * save chooser opens and waits, and for as long as it is open the button
   * beside it claims a job has gone to the queue. **Print is the irreversible
   * one** — this whole footer is arranged around that fact, which is why it is
   * the button that does NOT carry the accent — and a drafter who read
   * "Sending…" would reasonably go and look in the printer's tray.
   *
   * ⚠ DISABLING stays shared: while either output is running neither may be
   * pressed. It is only the LABEL that has to know which.
   */
  const [busy, setBusy] = useState<"print" | "pdf" | null>(null);
  const writing = busy !== null;
  /**
   * §13.1a's plot window, and WHICH SHEET it was picked on.
   *
   * ⚠ Keyed rather than cleared by an effect: a window belongs to the sheet it
   * was drawn on, and carrying it to another would crop that one to a rectangle
   * nobody chose — on a smaller paper size, to a page mostly off the paper. An
   * effect watching the selection would also have fired on the first render and
   * thrown away the window `PLOT Window` had just picked.
   */
  const [windowOn, setWindowOn] = useState<{ layoutId: string; rect: PaperRect } | undefined>();
  /** True while the drafter is dragging a new one out. */
  const [picking, setPicking] = useState(false);
  /**
   * WHICH region of the sheet is being plotted (§13.1a's plot area).
   *
   * ⚠ An id rather than a rectangle, so the control can show which one was
   * chosen. A rectangle alone cannot tell "the extents" from "a window that
   * happens to be the same size", and the two behave differently the moment
   * anything on the sheet moves.
   */
  const [areaId, setAreaId] = useState<string>("sheet");
  /** The named page setup this sheet is issuing under, if any. */
  const [setupName, setSetupName] = useState<string | undefined>();
  /**
   * The PAPER, when it is not the sheet (added 2026-08-12).
   *
   * ⚠⚠ **`undefined` means "the sheet is the paper", and that is the default.**
   * Until this control existed the page WAS the sheet and Draft could not
   * rescale at all; the default has to keep that true, or every drafter who
   * never touches this control starts getting something else.
   */
  const [paperName, setPaperName] = useState<string | undefined>();
  /** ⚠ `DEFAULT_SCALE_MODE` is `actual`, and the model owns that, not this. */
  const [scaleMode, setScaleMode] = useState<ScaleMode>(DEFAULT_SCALE_MODE);
  /**
   * Where on the paper the plot sits, and whether weights scale with it
   * (added 2026-08-12 — the last two controls of the conventional plot dialog).
   *
   * ⚠ CENTRED and FALSE are the values Draft had hard-coded, so a dialog that
   * is opened and closed changes nothing.
   */
  const [placement, setPlacement] = useState<PlotPlacement>(CENTERED);
  const [scaleLineweights, setScaleLineweights] = useState(false);
  /**
   * §13.1a's PLOT STAMP (added 2026-08-14).
   *
   * ⚠ `{}` is OFF and is the default. A stamp is the only control on this
   * surface that adds ink of its own, so the state a drafter has not touched
   * has to be the one that leaves the paper alone.
   */
  const [stamp, setStamp] = useState<PlotStamp>({});
  /**
   * ONE clock reading, taken when the dialog opens.
   *
   * ⚠⚠ **Not read inside the render and not inside the composer.** In the
   * render it would tick through every keystroke and the preview would disagree
   * with itself; in the composer `plotStamp.ts` refuses it outright, because a
   * plot surface whose output changes every time it runs has no fixture and
   * cannot be tested at all. Read once here, shown in the picture and written
   * to the file — so what a drafter checked is what they get.
   *
   * ⚠ The FORMAT is `plotStampClock`'s, shared with PUBLISH — see there.
   */
  const [stampedAt, setStampedAt] = useState("");
  useEffect(() => {
    if (!open) return;
    setStampedAt(plotStampClock(new Date()));
  }, [open]);
  /**
   * The picture's own size in CSS pixels, reported up by the portable surface.
   *
   * ⚠ The HOST frames the page, because the host is what owns a "Fit" button
   * and knows what a sheet is. The surface only knows how big its box is, and
   * says so.
   */
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  /**
   * The settings panel, so the rail can scroll inside it.
   *
   * ⚠ **Scoped to the panel rather than `document`**, because `scrollIntoView`
   * walks every scrollable ancestor: called on a plain element it would also
   * scroll the dialog itself if the dialog could scroll, and a rail that moved
   * the whole window would be worse than no rail.
   */
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const jumpTo = useCallback((id: string) => {
    const target = settingsRef.current?.querySelector(`#${CSS.escape(id)}`);
    // ⚠ `block: "start"` and nothing else: the group's rule goes to the top of
    // the panel, which is what `scrollMarginTop` on the fieldset is measured
    // against. `center` would put a short group in the middle with its own
    // heading above the fold.
    target?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);
  /**
   * The printers, looked for when the dialog opens.
   *
   * ⚠ **A failure is a REASON, not an empty list.** "No printers found" and
   * "this preview has no spooler" are different facts, and a drafter shown the
   * first when the second is true goes looking at their printer.
   */
  const [printers, setPrinters] = useState<readonly PrinterInfo[]>([]);
  const [noPrinters, setNoPrinters] = useState<string | undefined>();
  const [printerId, setPrinterId] = useState<string | undefined>();
  const [copies, setCopies] = useState(1);
  /**
   * WHICH sheets — empty is every one of them (§13.1a's page range).
   *
   * ⚠ **Only meaningful with more than one sheet**, and the control is hidden
   * below when there is one: a range box over a single-sheet drawing is a
   * question with one answer.
   */
  const [range, setRange] = useState("");
  /**
   * Whether the drafter has TOUCHED the range.
   *
   * ⚠⚠ **Found by driving, and it had shipped as a silent change of what PLOT
   * does.** An empty range box means "every sheet" — which is right for a print
   * dialog and wrong here, because `PLOT` has ALREADY asked which sheet and this
   * dialog opened on it. A drafter who ran PLOT on Sheet 3 was being handed a
   * three-sheet set. So the box starts on the sheet being previewed and follows
   * the sheet picker until they type something of their own, after which it is
   * theirs.
   */
  const [rangeTouched, setRangeTouched] = useState(false);
  const units = useSettingsStore((s) => s.units);
  const subscribeDrawing = useCallback((fn: () => void) => drawing.subscribe(fn), [drawing]);
  /** The LARGE PREVIEW toggle: the picture takes the whole dialog (added 2026-10-07). */
  const [expanded, setExpanded] = useState(false);

  // The command that opened this has already chosen a sheet and an ink; both
  // arrive as props and are re-read when it opens again, because a preview left
  // on "Monochrome" last time would silently answer a question nobody asked.
  useEffect(() => {
    if (!open) return;
    setSelected(layoutId);
    setInk(initialInk ?? "color");
    setLineweights(true);
    setMargins(undefined);
    setWindowOn(
      initialWindow && layoutId ? { layoutId, rect: initialWindow } : undefined,
    );
    setPicking(false);
    setAreaId(initialWindow && layoutId ? PLOT_AREA_WINDOW : "sheet");
    // ⚠ Reset with everything else: a paper size or a fit left over from last
    // time would silently answer a question this drafter never asked, and the
    // question is whether their sheet comes out the size they drew it.
    setPaperName(undefined);
    setScaleMode(DEFAULT_SCALE_MODE);
    setSetupName(undefined);
    // ⚠ A range left over from last time would silently issue a different set
    // than the drafter asked for, which is the whole family of defect this
    // dialog's resets exist to prevent.
    setRange("");
    setRangeTouched(false);
  }, [open, layoutId, initialInk, initialWindow]);

  // ⚠ On OPEN rather than at startup: enumerating queues shells out to
  // `lpstat`, and a drafter who never plots should not pay for it — nor should
  // a stale list survive a printer being plugged in between plots.
  useEffect(() => {
    if (!open) return;
    let live = true;
    void listPrinters().then((found) => {
      if (!live) return;
      if (!found.ok) {
        setPrinters([]);
        setNoPrinters(found.reason);
        /**
         * ⚠⚠ W4: a browser lists no printers but CAN print — through its own
         * dialog. The reason is shown where the list would be (no printer,
         * tray or copies controls: the browser's dialog owns them) and Print
         * stays enabled.
         */
        if (found.browserDialog) setPrinterId(BROWSER_PRINT_DIALOG);
        return;
      }
      setPrinters(found.printers);
      setNoPrinters(undefined);
      // ⚠ A preset's printer that this machine does not have is NOT kept: an
      // id the list cannot show is a queue the drafter cannot see they chose.
      setPrinterId(
        (was) =>
          (was && found.printers.some((p) => p.id === was) ? was : undefined) ??
          found.printers.find((p) => p.is_default)?.id ??
          found.printers[0]?.id,
      );
    });
    return () => {
      live = false;
    };
  }, [open]);

  /**
   * §13.1a's PAPER SOURCE — the trays THIS queue offers (added 2026-08-14).
   *
   * ⚠⚠ **Keyed on the printer, and the choice is CLEARED when it changes.** A
   * tray name belongs to the queue that listed it: "Tray2" on one machine and
   * "Tray2" on another are not the same request, and a name the new queue does
   * not have is accepted by `lp`, ignored by the driver, and prints from the
   * default tray with nothing said. Carrying the old choice across would be a
   * silent wrong-paper job — which is this surface's whole failure mode.
   */
  const [trays, setTrays] = useState<string[]>([]);
  const [tray, setTray] = useState<string | undefined>();
  useEffect(() => {
    if (!open || !printerId) {
      setTrays([]);
      return;
    }
    let live = true;
    setTray(undefined);
    /**
     * ⚠⚠ **Pre-select what the queue would do anyway.** Without the second half
     * the picker showed every tray and chose none, so the safest option —
     * touching nothing — was the one it would not name.
     *
     * ⚠ **CHAINED onto the same promise rather than started beside it**:
     * `floatingPromises` counts voided calls and its ceiling may only go down,
     * so a second `void` here would have raised it. One chain, one void, and
     * the two IPC calls stay in order.
     *
     * ⚠ Pre-selected only when the queue names one AND the picker offers it. A
     * value not in the list is one the drafter cannot see, and one invented
     * from nothing looks chosen when it was guessed.
     */
    void listInputSlots(printerId)
      .then((found) => {
        if (live) setTrays(found);
        return defaultInputSlot(printerId).then((preferred) => ({ found, preferred }));
      })
      .then(({ found, preferred }) => {
        // ⚠ A PRESET's tray wins when this queue offers it (decided 2026-10-06);
        // one it does not offer falls back to the queue's own, never to a
        // name the driver would ignore in silence.
        const want = wantedTray.current;
        if (live && want && found.includes(want)) setTray(want);
        else if (live && preferred && found.includes(preferred)) setTray(preferred);
      });
    return () => {
      live = false;
    };
  }, [open, printerId]);

  /** The chosen queue and what it says it can print (`usePrinterOutput`). */
  const printOutput = usePrinterOutput(open, printerId);

  const layout: Layout | undefined = useMemo(() => {
    if (!layouts.length) return undefined;
    return layouts.find((l) => l.id === selected) ?? layouts[0];
  }, [layouts, selected]);

  /**
   * The sheet's OWN page setup, adopted when it comes on show.
   *
   * ⚠⚠ **The plot options only — this never re-sizes.** Applying a setup that
   * says "sheet" is an edit, and an edit as a side effect of OPENING a dialog
   * is the worst kind: a drafter who opened PLOT to look at a sheet would find
   * it a different size, undoably but unaccountably. If the sheet and its setup
   * disagree about paper, the drafter chooses the setup again and gets the
   * re-size they asked for.
   */
  useEffect(() => {
    if (!open || !layout) return;
    /**
     * ⚠⚠ **The sheet's OWN settings win.** "Apply to Layout" is a departure
     * from the named setup, so a named one that overrode it would make the
     * button a lie — the drafter would press it, reopen, and find their change
     * gone with nothing to blame.
     */
    /**
     * ⚠ `sheetPlotSettings` — the sheet's own, else its preset, else the
     * drawing's DEFAULT preset (decided 2026-10-06: the dialog starts from
     * it). One resolution order, shared with the set planner and the panel.
     */
    const resolved = sheetPlotSettings(drawing, layout);
    if (resolved.source === "none") {
      setSetupName(undefined);
      return;
    }
    const applied = resolved.settings;
    setSetupName(resolved.source === "preset" ? resolved.presetName : undefined);
    setScaleMode(applied.scaleMode);
    setAreaId(applied.areaId);
    adoptOutputAnswers(applied);
    // ⚠ A setup written before these existed has neither, and must read as the
    // behaviour it was saved under: centred, at true width.
    setPlacement(applied.placement ?? CENTERED);
    setScaleLineweights(applied.scaleLineweights ?? false);
    // ⚠ Absent is `{}` — no stamp — for the same reason as the two above: a
    // setup saved before stamps existed must issue exactly as it did.
    setStamp(applied.stamp ?? {});
    setPaperName(applied.paperIs === "plot" ? applied.paperName : undefined);
  }, [open, drawing, layout]);

  // ⚠ The untouched range follows the sheet on show, so what is previewed is
  // what is plotted. Once the drafter has typed a range of their own it is
  // theirs, and switching sheets to look at one must not throw it away.
  useEffect(() => {
    if (!open || rangeTouched || !layout) return;
    const at = layouts.findIndex((l) => l.id === layout.id);
    if (at >= 0) setRange(String(at + 1));
  }, [open, rangeTouched, layout, layouts]);

  const report = useMemo(
    () => (layout ? plotReport(drawing, layout) : { warnings: [], notes: [] }),
    [drawing, layout],
  );

  const viewports = useMemo(
    () =>
      layout
        ? [...layout.space.all()].filter((e): e is ViewportEntity => e.type === "viewport")
        : [],
    [layout],
  );

  /**
   * The regions Draft offers to plot — the portable dialog's `areas`.
   *
   * ⚠⚠ **`plotExtents` runs the PLOT's own walk**, so t("plot.area.extents") means what will
   * actually be on the paper: a non-plottable layer is not in it, and a
   * viewport contributes its window rather than the four hundred feet of site
   * plan inside it. A bounding box over the entities would have got both wrong,
   * and "plot the extents" would hand back mostly empty paper.
   *
   * ⚠ **`Display` is deliberately absent, and this is the reason.** The
   * conventional fourth option is the drawing editor's current view, which
   * needs that pane's pixel size and its camera — neither of which a modal over
   * it can see, and the sheet being previewed need not even be the space that
   * camera is in. A
   * Display area computed from a foreign or stale camera is a plausible-looking
   * wrong rectangle, which is the one failure this dialog exists to prevent.
   */
  const areas: PlotArea[] = useMemo(() => {
    if (!layout) return [];
    // ⚠ DISPLAY — these `detail` sentences are shown and never parsed, so the
    // unit is the drafter's word for it, not the stored token.
    const unit = unitName(units.baseUnit);
    const list: PlotArea[] = [
      {
        id: "sheet",
        label: t("plot.area.sheet"),
        detail: t("plot.area.sheet.detail", { w: round(layout.paper.width), h: round(layout.paper.height), unit }),
      },
    ];
    const drawn = plotExtents(drawing, layout);
    if (drawn) {
      list.push({
        id: "extents",
        label: t("plot.area.extents"),
        detail:
          t("plot.area.extents.detail", {
            w: round(drawn.max.x - drawn.min.x),
            h: round(drawn.max.y - drawn.min.y),
            unit,
            pw: round(layout.paper.width),
            ph: round(layout.paper.height),
          }),
      });
      // ⚠ The rectangle is attached separately so the sentence above stays the
      // one thing shown and the numbers stay the one thing measured.
      list[list.length - 1] = { ...list[list.length - 1], area: drawn };
    }
    return list;
  }, [drawing, layout, units.baseUnit]);

  /**
   * The region in force for the sheet on show — a named one, or the picked
   * window.
   *
   * ⚠ The picked window is KEYED to its sheet; a named area is not, because it
   * is recomputed for whichever sheet is showing and means the same thing on
   * each. A window means a rectangle of ONE sheet, and carrying it to another
   * would crop that one to something nobody drew.
   */
  const window_ =
    areaId === PLOT_AREA_WINDOW
      ? layout && windowOn?.layoutId === layout.id
        ? windowOn.rect
        : undefined
      : areas.find((a) => a.id === areaId)?.area;

  /**
   * The PAGE the preview is showing.
   *
   * ⚠ While PICKING it is the whole sheet, because a window is drawn on the
   * sheet — cropping to the previous one first would make each pick a window of
   * a window, and there would be no way back out to the paper.
   */
  const page = layout ? plotPageRect(layout, picking ? undefined : window_) : undefined;

  /**
   * The paper, the output scale, and why this cannot be plotted — all from the
   * PORTABLE model, so Editor and Manage compute them the same way.
   *
   * ⚠⚠ **`outputScale`, never `scale`.** A sheet also has a DRAWING scale
   * (`1/4" = 1'-0"`, which the title block writes). Both are numbers, so only
   * the name keeps them apart, and conflating them puts a plausible figure in
   * front of a drafter who is about to measure off the print.
   */
  const sheetSize = page
    ? { width: page.max.x - page.min.x, height: page.max.y - page.min.y }
    : null;
  /**
   * ⛔⛔ **CONVERTED, and it was not.** `PAPER_SIZES` holds ARCH/ANSI in
   * inches and ISO in millimetres; this spread the raw numbers and tagged
   * them with the DRAWING's unit. Choosing ISO_A4 on an inch drawing made
   * the page 297 INCHES across -- twenty-five feet -- with the sheet a speck
   * on it, while the header above went on reporting *1:1, actual size*.
   * Found by driving PLOT and picking A4.
   */
  /**
   * ⛔⛔ **MEMOISED, and it was not — the dialog re-rendered WITHOUT END.**
   * `paperSizeIn` builds a new object, so a fresh `paper` every render made
   * `pageRect` (which lists it) new every render, so `fit` was rebuilt, its
   * effect ran, and `setCam` rendered again: a loop for as long as a sheet
   * plotted onto any paper other than itself. Found 2026-10-06 when the first
   * jsdom render of such a preset never returned (`modelPlotDialog.test.tsx`).
   */
  const paper = useMemo(() => {
    const stock = paperName ? PAPER_SIZES[paperName] : null;
    return stock ? paperSizeIn(stock, units.baseUnit) : null;
  }, [paperName, units.baseUnit]);
  const plotPage = sheetSize
    ? {
        id: layout?.id ?? "",
        label: layout?.name ?? "",
        width: sheetSize.width,
        height: sheetSize.height,
        /**
         * ⚠⚠ **TWO FIELDS, and they are not interchangeable.** `unit` is the
         * stored token the model COMPARES; `unitName` is what its refusals SAY.
         * They were one field until 2026-08-28, which is why a French dialog
         * read *"9 inches au-delà du bord droit"*.
         */
        unit: units.baseUnit,
        unitName: unitName(units.baseUnit),
      }
    : null;
  const paperSize =
    paper && plotPage
      ? { ...paper, unit: units.baseUnit, unitName: unitName(units.baseUnit) }
      : plotPage
        ? {
            width: plotPage.width,
            height: plotPage.height,
            unit: units.baseUnit,
            unitName: unitName(units.baseUnit),
          }
        : null;
  /**
   * ⚠⚠ A FIT fits into the PRINTABLE area, not to the paper's edge (PM,
   * 2026-10-06) — `paperToFitInto` takes the hardware margin off for a fit and
   * for nothing else, so actual size and a typed factor are untouched.
   *
   * ⚠⚠ **TWO outputs, two borders (decided 2026-10-06).** PRINT keeps the
   * chosen queue's own printable area (`printBorder`); the PDF button has no
   * printer and keeps the quarter-inch stand-in. The picture, the header and
   * Print follow the PRINTER when a queue is chosen — it is the output a
   * drafter measures with a ruler — and when the PDF would come out at another
   * scale, the note under the printer says which.
   */
  const printBorder = paperSize ? fitBorder(paperSize, units.baseUnit, printOutput) : undefined;
  const outputScale =
    plotPage && paperSize
      ? outputScaleFor(plotPage, paperToFitInto(paperSize, scaleMode, units.baseUnit, printBorder), scaleMode)
      : null;
  const pdfOutputScale =
    plotPage && paperSize
      ? outputScaleFor(plotPage, paperToFitInto(paperSize, scaleMode, units.baseUnit), scaleMode)
      : null;
  const refusal =
    plotPage && paperSize ? outputScaleProblem(plotPage, paperSize, scaleMode, plotText) : null;
  /**
   * ⚠ A SECOND refusal, beside the first rather than merged into it. A sheet
   * that does not fit and an offset that pushes it off are different faults
   * with different cures, and one message covering both would name neither.
   */
  const offsetRefusal =
    plotPage && paperSize
      ? plotOffsetProblem(plotPage, paperSize, placement, scaleMode, plotText)
      : null;

  /**
   * The rectangle this plot actually produces — the PAPER when one is chosen.
   *
   * ⚠ Not `page`, which is the SHEET (or the window of it). They are different
   * rectangles the moment a paper is picked, and this is the one a drafter is
   * about to hold.
   */
  const factor = outputScale?.factor;
  const pageRect = useMemo(
    () =>
      layout
        ? plotPaperRect(layout, {
            ...(picking ? {} : window_ ? { window: window_ } : {}),
            ...(paper ? { paper } : {}),
            ...(factor !== undefined ? { outputScale: factor } : {}),
          })
        : undefined,
    /**
     * ⚠⚠ **The sheet's SIZE, not just the sheet.** A `Layout` is mutated in
     * place — `setLayoutPaper` writes `layout.paper` on the same object — so a
     * memo keyed on the object alone never recomputes when a sheet is turned or
     * re-sized while this dialog is open. Found by driving the new orientation
     * control: it read "Landscape" while the header went on saying 24 × 36,
     * which is the shape of two derived values disagreeing about one fact.
     */
    [layout, layout?.paper.width, layout?.paper.height, picking, window_, paper, factor],
  );

  /**
   * The offset that CENTRING produces, for the disabled Plot offset boxes.
   *
   * ⚠⚠ **`sheetOriginOnPage`'s own answer, never re-derived here.** The boxes
   * show a number a drafter may then switch Center off and adjust from, so a
   * second copy of the centring arithmetic would hand them a starting point the
   * plot does not actually use — and it would look authoritative. This is the
   * seam that painted a blank page once already.
   *
   * ⚠ Relative to the PAGE's own minimum corner, because that is what an offset
   * means: in from the edge of the paper.
   */
  const centeredOffset = useMemo(() => {
    if (!pageRect || !page || factor === undefined) return null;
    const at = sheetOriginOnPage(pageRect, page, factor, CENTERED);
    return { x: at.x - pageRect.min.x, y: at.y - pageRect.min.y };
  }, [pageRect, page, factor]);

  /** Fit the page — the camera the preview opens on. */
  const fit = useCallback(() => {
    if (!pageRect || !box) return;
    setCam(fitCamera(pageRect, box.width, box.height));
  }, [pageRect, box]);

  // Re-fit when the sheet changes or the modal opens: a camera framed on an
  // ARCH-D is off the paper entirely on an A4, and a preview that opened
  // showing blank grey would read as a plot with nothing on it.
  //
  // ⚠⚠ **The PAPER is in that list now, through `pageRect`.** It was not, so
  // choosing ARCH-A for an ARCH-D sheet left the camera framed on the sheet and
  // the twelve-inch page it was about to write sat in a corner of the view —
  // the visible half of a defect whose other half painted the sheet off the
  // paper entirely. Both halves were needed; either alone still shows a lie.
  useEffect(() => {
    if (open) fit();
  }, [open, fit]);


  /**
   * Frame one window, so a detail can be checked at its own size.
   *
   * ⚠ A viewport's rectangle is in the SHEET's coordinates and the camera is in
   * the PAGE's — the same distinction that put a sheet off its paper. With a
   * paper chosen they are different numbers, so the placement is undone here
   * rather than assumed away.
   */
  const zoomToViewport = (v: ViewportEntity) => {
    if (!box || !pageRect || !page) return;
    const r = viewportRect(v);
    const origin = sheetOriginOnPage(pageRect, page, factor ?? 1);
    const f = factor ?? 1;
    const onPage = (x: number, y: number) =>
      pt(origin.x + (x - page.min.x) * f, origin.y + (y - page.min.y) * f);
    setCam(
      fitCamera(
        { min: onPage(r.minX, r.minY), max: onPage(r.maxX, r.maxY) },
        box.width,
        box.height,
        0.1,
      ),
    );
  };

  /**
   * The named page setups this drawing holds, and what applying one does.
   *
   * ⚠⚠ **A setup that says "sheet" RE-SIZES the drawing** (decided 2026-08-12),
   * and that is an EDIT rather than a plot option — so it goes through
   * `resizeSheet`, which is the history engine and the same spill warning
   * PAGESETUP gives. A second route that re-sized sheets without undo is
   * exactly what that command was doing until this session.
   *
   * ⚠ A setup that says "plot" never touches the sheet. The two look identical
   * in a list, which is why `paperIs` exists.
   */
  const setups = drawing.pageSetups();

  /**
   * The answers a preset gained on 2026-10-06 — ink, lineweights,
   * margins, printer, copies, tray — taken onto the dialog together.
   *
   * ⚠ ONE function for both doors (opening on a sheet, applying a preset), so
   * a field added here cannot reach one and miss the other. Each absent field
   * reads as what a setup meant before it existed: the legacy `monochrome`,
   * lineweights ON, no margin, the default printer, one copy, its own tray.
   */
  function adoptOutputAnswers(s: PlotSettings): void {
    setInk(plotInkOf(s));
    setLineweights(plotsLineweights(s));
    setMargins(s.margins);
    if (s.printer) setPrinterId(s.printer);
    setCopies(s.copies ?? 1);
    wantedTray.current = s.tray;
    if (s.tray) setTray(s.tray);
  }

  /** Make a preset the drawing's DEFAULT — undoably, and on §18's log. */
  const setDefaultSetup = (name: string) => {
    historyFor(drawing).execute(new SetDefaultPageSetupCommand(drawing, name));
    bus.emit("cli:output", { text: t("plot.msg.defaultSet", { name }), kind: "info" });
  };

  /**
   * How this sheet issues, changed UNDOABLY.
   *
   * ⚠⚠ **Every one of these was a direct field write until 2026-08-12** — by
   * the session that had just fixed `PAGESETUP` and `PLOTSTYLE` for exactly the
   * same thing. A drafter who applied a setup and pressed U got their paper
   * size back and the setup still applied.
   */
  const issue = (name: string | undefined, settings: PlotSettings | undefined) => {
    if (!layout) return;
    historyFor(drawing).execute(new SetLayoutPageSetupCommand(drawing, layout.id, { name, settings }));
  };

  const applySetup = (name: string) => {
    if (!layout) return;
    if (!name) {
      // "None" lets go of the setup without undoing what it applied — the
      // answers on screen are still the drafter's, they are just no longer
      // anybody's saved ones.
      setSetupName(undefined);
      issue(undefined, layout.settings);
      return;
    }
    const setup = findSetup(setups, name);
    if (!setup) return;
    setSetupName(setup.name);
    /**
     * ⚠ The name goes on and the sheet's own settings come OFF, as one edit —
     * see `SetLayoutPageSetupCommand` for why they cannot move separately.
     *
     * ⚠⚠ And a preset that SAYS which pen table (added 2026-10-06) takes the
     * sheet's own table off, so the preset's answer is the one in force —
     * including "no table", which is how a preset clears a table. Grouped, so
     * one U undoes the whole application.
     */
    const history = historyFor(drawing);
    const mark = history.groupMark();
    issue(setup.name, undefined);
    if (setup.penTable !== undefined && layout.plotStyleTable !== undefined) {
      history.execute(new SetLayoutPlotStyleCommand(drawing, layout.id, undefined));
    }
    history.group(mark, "Page setup", setup.name);
    setScaleMode(setup.scaleMode);
    setPlacement(setup.placement ?? CENTERED);
    setScaleLineweights(setup.scaleLineweights ?? false);
    setStamp(setup.stamp ?? {});
    setAreaId(setup.areaId);
    adoptOutputAnswers(setup);
    setPicking(false);
    /**
     * ⚠ The stored WINDOW comes back keyed to the sheet it is being applied TO,
     * not the one it was picked on (decided 2026-08-12).
     *
     * A named setup is shared by every sheet that issues under it, and its
     * window is a region of the PAGE — so applying it here means this page's
     * same rectangle, which is what the reference application stores and what
     * makes a windowed setup usable across a set. The dialog's own freshly
     * picked window stays keyed to one sheet; that is the picking flow, and a
     * different thing.
     */
    if (setup.areaId === PLOT_AREA_WINDOW && setup.window && layout) {
      setWindowOn({
        layoutId: layout.id,
        rect: {
          min: { x: setup.window.minX, y: setup.window.minY },
          max: { x: setup.window.maxX, y: setup.window.maxY },
        },
      });
    }
    if (setup.paperIs === "plot") {
      setPaperName(setup.paperName);
      return;
    }
    setPaperName(undefined);
    const stock = setup.paperName ? PAPER_SIZES[setup.paperName] : undefined;
    // ⚠ Same conversion as above -- see the note there.
    const paper = stock ? paperSizeIn(stock, units.baseUnit) : undefined;
    if (!paper) return;
    if (paper.width === layout.paper.width && paper.height === layout.paper.height) return;
    for (const line of resizeSheet(drawing, layout, paper)) bus.emit("cli:output", line);
    bus.emit("cli:output", {
      text: t("plot.msg.resized", { name: layout.name, w: round(paper.width), h: round(paper.height), unit: unitName(units.baseUnit) }),
      kind: "info",
    });
  };

  /**
   * The dialog's current answers as a record.
   *
   * ⚠ ONE place, used by both "Add…" (which puts a NAME on it and files it in
   * the drawing's library) and "Apply to Layout" (which keeps it on this sheet
   * without a name). Two readers of the same controls would drift the first
   * time a control was added.
   */
  const currentSettings = (): PlotSettings => ({
    paperIs: paperName ? "plot" : "sheet",
    ...(paperName
      ? { paperName }
      : (() => {
          // ⚠⚠ Converted before comparing, for `presetName`'s reason: the stock
          // is in its standard's unit and the sheet is in the drawing's, so raw
          // comparison matched only where the two happened to agree.
          const named = Object.entries(PAPER_SIZES).find(([, stock]) => {
            const p = paperSizeIn(stock, units.baseUnit);
            return (
              p.width === (layout?.paper.width ?? 0) && p.height === (layout?.paper.height ?? 0)
            );
          });
          // ⚠ A sheet drawn at a size no preset is named for saves NO paper
          // name, which reads as "leave the size alone" rather than as a silent
          // re-size to whatever happened to be closest.
          return named ? { paperName: named[0] } : {};
        })()),
    scaleMode,
    areaId,
    // ⚠ Through `withInk`'s rule: `monochrome` derived from the ink, so 0.6.5
    // reads a GREY or MONO preset as plotting without colour.
    ink,
    monochrome: ink !== "color",
    ...(lineweights ? {} : { lineweights: false }),
    ...(margins ? { margins } : {}),
    // ⚠ The printer answers travel with a preset (decided 2026-10-06). The
    // browser's own dialog is not a queue, so it is never saved as one.
    ...(printerId && printerId !== BROWSER_PRINT_DIALOG ? { printer: printerId } : {}),
    ...(copies > 1 ? { copies } : {}),
    ...(tray ? { tray } : {}),
    /**
     * ⚠⚠ The pen table the sheet ACTUALLY plots through, by name — and "no
     * table" written EXPLICITLY when it plots through none (decided 2026-10-06),
     * so applying the preset to another sheet clears that sheet's table rather
     * than leaving it to whatever it had. A reference, never a copy.
     */
    ...(layout ? { penTable: sheetPenTable(drawing, layout).name ?? NO_PEN_TABLE } : {}),
    placement,
    scaleLineweights,
    /**
     * ⚠ The stamp travels with the setup, so an office's "check print" setup
     * carries its own stamp — which is most of why anyone names a setup at all.
     * Stored only when it is ON, so a setup that stamps nothing writes no field
     * and reads identically to one saved before stamps existed.
     */
    ...(stamp.enabled ? { stamp } : {}),
    /**
     * ⚠ The picked WINDOW's rectangle travels with the setup (decided
     * 2026-08-12), or a setup could name the window and not carry it — which
     * made a set fall back to the whole sheet.
     *
     * ⚠ Only when the window is the region actually chosen. Storing the last
     * rectangle a drafter happened to drag while the area is t("plot.area.extents") would
     * put a crop into a setup that does not use one, waiting to take effect the
     * day somebody switches the area back.
     */
    ...(areaId === PLOT_AREA_WINDOW && window_
      ? {
          window: {
            minX: window_.min.x,
            minY: window_.min.y,
            maxX: window_.max.x,
            maxY: window_.max.y,
          },
        }
      : {}),
  });

  /**
   * The conventional **Apply to Layout** — keep these answers on this sheet,
   * unplotted.
   *
   * ⚠⚠ **It CLEARS the named setup**, because that is what applying means: the
   * drafter took "Issue set", changed the paper, and said keep it here. A sheet
   * that went on displaying "Issue set" while issuing under something else
   * would be the dialog telling two stories about itself.
   */
  const applyToLayout = () => {
    if (!layout) return;
    issue(undefined, currentSettings());
    setSetupName(undefined);
    bus.emit("cli:output", {
      text: t("plot.msg.ownSettings", { name: layout.name }),
      kind: "info",
    });
  };

  /**
   * §13.1b's plot style table, chosen from the dialog for the first time.
   *
   * ⚠⚠ **Through the HISTORY engine**, like the re-size beside it. Attaching a
   * table changes every colour and weight that reaches the paper, and
   * `PLOTSTYLE` was assigning it straight — so U could not take one off and
   * §18's log never learned one had gone on. Both routes go through
   * `SetLayoutPlotStyleCommand` now.
   */
  const setPlotStyleTable = (name: string | undefined) => {
    if (!layout || layout.plotStyleTable === name) return;
    historyFor(drawing).execute(new SetLayoutPlotStyleCommand(drawing, layout.id, name));
    // ⚠ Three answers, three sentences: a table, none on purpose, or follow
    // the drawing's default — which is said by NAME, since that is what plots.
    const follows = sheetPenTable(drawing, layout).name;
    bus.emit("cli:output", {
      text: name
        ? t("plot.msg.plotsThrough", { name: layout.name, table: name })
        : name === NO_PEN_TABLE || follows === undefined
          ? t("plot.msg.plotsAsDrawn", { name: layout.name })
          : t("plot.msg.followsTable", { name: layout.name, table: follows }),
      kind: "info",
    });
  };

  /**
   * Turn the sheet — the conventional Drawing orientation.
   *
   * ⚠ **The same `resizeSheet` PAGESETUP uses**, so it is undoable and says what
   * the new shape left off the page. A second way to turn a sheet would be a
   * second chance to do it outside undo, which is the hole this session found
   * in the first one.
   */
  const setLandscape = (next: boolean) => {
    if (!layout) return;
    const long = Math.max(layout.paper.width, layout.paper.height);
    const short = Math.min(layout.paper.width, layout.paper.height);
    const paper = next ? { width: long, height: short } : { width: short, height: long };
    if (paper.width === layout.paper.width && paper.height === layout.paper.height) return;
    for (const line of resizeSheet(drawing, layout, paper)) bus.emit("cli:output", line);
    bus.emit("cli:output", {
      // ⚠ TWO WHOLE KEYS, not an interpolated "landscape"/"portrait". Rule 1:
      // a placeholder must never be the grammatical subject or predicate. The
      // English token would have rendered untranslated inside a French
      // sentence, and in other languages that word governs agreement.
      text: t(next ? "plot.msg.nowLandscape" : "plot.msg.nowPortrait", {
        name: layout.name,
        w: round(paper.width),
        h: round(paper.height),
        unit: unitName(units.baseUnit),
      }),
      kind: "info",
    });
  };

  const saveSetup = (name: string) => {
    if (!layout) return;
    /**
     * ⚠⚠ **Which KIND of setup this is, decided by what the Paper control
     * says.** Saving while it reads "the sheet itself" means "this sheet is
     * this paper" and applying it will re-size; saving while it names ARCH-A
     * means a check plot and applying it never will. The drafter distinguishes
     * them by the answer they already gave rather than by a second question.
     */
    const setup: PlotSetup = { name, ...currentSettings() };
    historyFor(drawing).execute(new SavePageSetupCommand(drawing, setup));
    // ⚠ The sheet's own answers step aside for the name it now carries, or the
    // two would disagree the moment the named one is edited.
    issue(setup.name, undefined);
    setSetupName(setup.name);
    bus.emit("cli:output", { text: t("plot.msg.setupSaved", { name: setup.name }), kind: "info" });
  };

  const printNow = async () => {
    if (!layout || writing || !printerId) return;
    // ⚠ The SAME refusal as Plot. A print is the one output a drafter measures
    // with a ruler, so the surface that refuses to write a silently-resized PDF
    // must refuse to spool one too.
    if (refusal) {
      bus.emit("cli:output", { text: refusal, kind: "error" });
      return;
    }
    setBusy("print");
    try {
      const result = await printPlot(drawing, layout, printerId, {
        // ⚠ THE job the picture composes (`jobFor`) — what was looked at is
        // what is spooled.
        ...printJob,
        copies,
        // ⚠ The queue's own tray value, or nothing at all — see `printPlot`.
        ...(tray ? { tray } : {}),
        ...(single ? {} : { sheets: setLayouts }),
        // ⚠ A SET fits each sheet in `planSet`, so the queue's answer goes too.
        ...(printOutput?.kind === "printer" ? { areas: printOutput.areas } : {}),
      });
      bus.emit("cli:output", { text: result.message, kind: result.ok ? "info" : "error" });
      if (result.ok) onClose();
    } finally {
      setBusy(null);
    }
  };

  /**
   * The sheets this plot covers, in the order the range names them.
   *
   * ⚠⚠ **A SET takes each sheet's OWN page setup** (decided 2026-08-12) — so the
   * paper, scale, ink and area on screen belong to the sheet being previewed,
   * and the others carry theirs. `planSet` resolves them, and refuses the whole
   * set if any one sheet cannot plot rather than dropping it: a stack with a
   * sheet quietly missing is discovered by whoever builds from it.
   */
  const parsedRange = parsePageRange(range, layouts.length, plotText);
  const setLayouts =
    "pages" in parsedRange
      ? parsedRange.pages.map((n) => layouts[n - 1]).filter((l): l is Layout => !!l)
      : [];
  /** True when this plot is one sheet — the case every control above describes. */
  const single = setLayouts.length <= 1;
  /**
   * WHOSE border the fit keeps, said under the printer — only for a fit, the
   * one mode it decides anything in. ⚠ `unknown` is always said (the ruling).
   */
  const borderNotes: string[] = [];
  if (scaleMode.kind === "fit" && single) {
    const said = borderNote(printBorder, units.baseUnit);
    if (said) borderNotes.push(said);
    if (pdfOutputScale && outputScale && pdfOutputScale.factor !== outputScale.factor) {
      borderNotes.push(pdfKeepsNote(units.baseUnit, describeOutputScale(pdfOutputScale, plotText)));
    }
  }

  /**
   * What the stamp PRINTS — every string formatted by this host.
   *
   * ⚠⚠ **The date is stamped at the moment of the PLOT, not of the render.**
   * A `new Date()` here would re-run on every keystroke in the dialog and the
   * picture would tick — but worse, `plotStamp.ts` refuses to compute one at
   * all so that the composer stays testable. `stampedAt` is the compromise: one
   * clock reading per open, shown in the preview and written to the file, so
   * what a drafter checked is what they get.
   *
   * ⚠ The SCALE is the OUTPUT scale — what a ruler on the print will find —
   * and never the drawing scale, which is a different number that is also true
   * of this sheet. `PLOT_SESSION_PROMPT.md` (removed 2026-10-27; in git history) names conflating them as the one
   * mistake on this surface that ruins a takeoff.
   */
  const stampValues: PlotStampValues = {
    /**
     * ⚠⚠ The drawing's name and the (EMPTY) login, from the ONE place a set's
     * stamp reads them too — `plotStampIdentity`, which carries both rulings:
     * the name is the TAB's (`documentLabel`), never the stored `DrawingN`;
     * and Draft has no login, so it is empty rather than §18.2's author tag,
     * which driving showed reads as a username and is nobody's name.
     */
    ...plotStampIdentity(drawing),
    layoutName: layout?.name ?? "",
    date: stampedAt,
    paperSize: pageRect
      ? `${round(pageRect.max.x - pageRect.min.x)} × ${round(pageRect.max.y - pageRect.min.y)} ${unitName(units.baseUnit)}`
      : "",
    plotScale: outputScale ? describeOutputScale(outputScale, plotText) : "",
  };
  /** ⚠ The PDF's stamp states the PDF's own scale, which a printer's border may have changed. */
  const pdfStampValues: PlotStampValues = {
    ...stampValues,
    plotScale: pdfOutputScale ? describeOutputScale(pdfOutputScale, plotText) : "",
  };

  /**
   * ⚠⚠ **THE PLOT JOB — one builder for Print, PDF… and the picture.**
   *
   * Print and PDF each built their own options literal, and the picture had a
   * third that had already fallen behind (no underlays; a redraw key that forgot
   * the pen table). Now each is THIS function with the output's own scale and
   * stamp words, so a setting added here reaches all three — and reaches the
   * picture's fingerprint with no further edit (`plotFingerprint`).
   *
   * ⚠ The two answers differ only where a printer's border makes them differ:
   * a fit keeps the queue's own printable area for Print and the stand-in for
   * the PDF. The picture shows PRINT's — the output a drafter measures with a
   * ruler — and the border note under the printer says when the PDF differs.
   */
  const jobFor = (scale: typeof outputScale, words: PlotStampValues): PlotJob => ({
    ink,
    ...(lineweights ? {} : { lineweights: false }),
    ...(margins ? { margins } : {}),
    placement,
    scaleLineweights,
    ...(window_ ? { window: window_ } : {}),
    ...(paper ? { paper } : {}),
    ...(scale && !scale.exact ? { outputScale: scale.factor } : {}),
    // ⚠ The same stamp the picture shows. A print that carried a different one
    // from the PDF would be two producers of one string.
    ...(stamp.enabled ? { stamp, stampValues: words } : {}),
  });
  const printJob = jobFor(outputScale, stampValues);
  const pdfJob = jobFor(pdfOutputScale, pdfStampValues);
  /**
   * What the PICTURE composes: Print's job, for the one sheet on show. ⚠ While
   * PICKING it is the whole sheet — a window is drawn on the sheet, and cropping
   * to the previous one first would make each pick a window of a window.
   */
  const previewJob: PlotJob = picking ? { ...printJob, window: undefined } : printJob;
  const ppu = pointsPerPaperUnit(units.baseUnit);
  /**
   * ⚠⚠ **EVERYTHING THE PLOT READS, as one string** (`plotFingerprint`). The
   * picture recomposes when — and only when — this moves.
   *
   * ⚠ The subscription is what makes a change to the drawing UNDER the open
   * dialog re-render it at all — a pen table chosen here goes through the
   * history engine and is one, and it is exactly the change the old key missed.
   * The snapshot is `editCount`, so a selection repaint does not re-render.
   */
  useSyncExternalStore(subscribeDrawing, () => drawing.editCount);
  const fingerprint =
    layout && pageRect ? plotFingerprint({ drawing, layout, job: previewJob, baseUnit: units.baseUnit }) : null;
  const compose = () =>
    layout && pageRect
      ? pdfPicture(drawing, layout, previewJob, pageRect, ppu)
      : Promise.resolve({ kind: "empty" as const, reason: t("plot.msg.noSheet") });
  const quick = layout ? quickPaper(drawing, layout, previewJob, ppu) : undefined;

  const plotNow = async () => {
    if (!layout || writing) return;
    // ⚠ **Refused rather than plotted small.** The whole point of the readout
    // above is that a drafter is never handed a sheet that has been silently
    // resized; a button that plotted anyway would make it decoration.
    if (refusal) {
      bus.emit("cli:output", { text: refusal, kind: "error" });
      return;
    }
    setBusy("pdf");
    try {
      const result = await writePlot(drawing, layout, {
        // ⚠ The PDF's own job: it has no printer, so it keeps the stand-in
        // border and states its own scale (`jobFor`).
        ...pdfJob,
        ...(single ? {} : { sheets: setLayouts }),
        // ⚠ Spread rather than passed as `outPath: outPath`, so ABSENT stays
        // absent: `writePlot` distinguishes "no path given" from a path, and an
        // explicit `undefined` would read the same but is one refactor from
        // meaning "the empty string".
        ...(outPath ? { outPath } : {}),
      });
      // ⚠ Through `cli:output`, which is how a widget with no session reaches
      // §10.4's log. Saying it only in the modal would lose the path the file
      // went to the moment the modal closed.
      if (result.message) {
        bus.emit("cli:output", { text: result.message, kind: result.ok ? "info" : "error" });
      }
      if (result.ok) onClose();
    } finally {
      setBusy(null);
    }
  };

  // ⚠ A modal for the keyboard too: focus in on open, Tab kept inside, focus back on close (`ui/common/modalFocus.ts`).
  const frameRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  useModalFocus(frameRef, { open });

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={frameRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        // ⚠ LARGE PREVIEW: the picture takes the whole window; the settings are
        // HIDDEN, not unmounted, so a half-typed answer is still there after.
        className={`modal modal-wide plotdlg${expanded ? " plotdlg-expanded" : ""}`}
        onClick={(e) => e.stopPropagation()}
        style={{ display: "flex", flexDirection: "column" }}
      >
        <header className="modal-head">
          {/* ⚠ "Plot", not "Plot preview" — PLOT opens this now, so it is the
              surface a drafter plots FROM rather than a look they take first.
              A modal titled "preview" with a button that writes a file was
              already telling two stories about itself. */}
          {/*
            ⚠ **Named for what it is plotting** (decided 2026-08-12), as the
            conventional "Plot - Model" is. A screenshot or a support question
            then says which sheet the settings belong to without anyone asking.
          */}
          <strong id={titleId}>{layout ? t("plot.title", { name: layout.name }) : t("plot.titleNoSheet")}</strong>
          {/*
            ⚠ The PAGE's size, not the sheet's. With a window set — or a paper
            chosen — they are different numbers, and the header is where a
            drafter checks what size of paper is coming out.

            ⚠⚠ **The paper's, once one is picked.** It read the SHEET's size
            under a paper control that had just made the page a different piece
            of paper: `36 × 24 inches` over an ARCH-A plot, which is the size of
            nothing anyone was about to be handed.
          */}
          <span className="hint" style={{ marginLeft: 8 }}>
            {pageRect
              ? `${round(pageRect.max.x - pageRect.min.x)} × ` +
                `${round(pageRect.max.y - pageRect.min.y)} ${unitName(units.baseUnit)}` +
                /*
                  ⚠ The paper first, because it is what a drafter holds. Then
                  the REGION, by the name they chose it under: driving found
                  this reading "(a window of the sheet)" over an Extents plot,
                  which is a second name for a thing that already had one and
                  the wrong one at that.
                */
                (paperName
                  ? ` (${paperName})`
                  : !picking && window_
                    ? ` (${areas.find((a) => a.id === areaId)?.label ?? t("plot.area.windowFallback")})`
                    : "")
              : t("plot.noSheetShort")}
          </span>
          {/*
            ⚠⚠ **THE SCALE, ALWAYS.** Shown even when it is 1:1, because the
            absence of a warning is a far weaker signal than a stated fact — a
            drafter cannot tell "exact" from "this dialog forgot to say". An AEC
            sheet is measured off the paper, and a rescaled print looks entirely
            correct.
          */}
          {/*
            ⚠⚠ **A SET says so, and says the settings shown are ONE sheet's.**
            The paper, scale and ink above describe the sheet being previewed;
            the others carry their own page setups. A drafter who read the
            header as covering all of them would be issuing a set they had not
            checked.
          */}
          {!single && (
            <span className="hint" style={{ marginLeft: 10, fontWeight: 700 }}>
              {tPlural("plot.sheets.each", setLayouts.length)}
            </span>
          )}
          {single && outputScale && (
            <span
              className="hint"
              style={{
                marginLeft: 10,
                fontWeight: outputScale.exact ? 400 : 700,
                color: outputScale.exact ? undefined : "#d68a3a",
              }}
            >
              {describeOutputScale(outputScale, plotText)}
            </span>
          )}
          <span className="spacer" />
          {/*
            The SHEET picker. `PLOT` has already asked which layout, so this is
            not a second answer to that question — it is how a drafter compares
            two sheets without leaving and re-running the command.
          */}
          {layouts.length > 1 && (
            /* ⚠ Draft's own dropdown, not the platform's — the last three
               native ones, of which this was one, are why `Select.tsx` exists:
               a `<select>` popup is drawn by the desktop and cannot be themed,
               so it opened as a light list over a dark dialog. */
            <Select
              ariaLabel={t("plot.sheetToPreview")}
              value={layout?.id ?? ""}
              options={layouts.map((l) => ({ value: l.id, label: l.name }))}
              onChange={(id: string) => setSelected(id)}
            />
          )}
        </header>

        {/**
         * ⚠⚠ **RAIL, CONTROLS, PICTURE — the file chooser's own three columns**
         * (requested 2026-08-13: a plot window prettier, better and easier
         * to use, like the current file window). Places, list,
         * preview over there; sections, settings, sheet here. Two dialogs in one
         * app that arrange themselves differently are two dialogs to learn.
         *
         * ⚠ **The settings are TWO columns and nothing sits below a fold.** Ten
         * groups in one 320px column meant four of them — offset, monochrome,
         * the plot style table and orientation — could only be found by
         * scrolling, and the preview's own Fit button was down there with them.
         * **A plot surface exists so everything can be checked BEFORE paper is
         * committed**, and a setting that has to be hunted for is one that gets
         * issued unread.
         *
         * ⚠ The left column is what a drafter touches every plot; the right is
         * what they set once. **The conventional ORDER survives inside each
         * column** — area then scale, offset under scale — because that order
         * is what hands know, and this file has said so since it was written.
         */}
        <div className="modal-main plotdlg-main" style={{ minHeight: 0 }}>
          <div className="plotdlg-rail">
            <PlotSectionRail
                text={plotText}
              /**
               * ⚠⚠ The key is resolved HERE, not in the rail. `PlotSectionRail`
               * lives in `ui/common/` and is PORTABLE — `portable.test.ts`
               * forbids it any import that escapes the folder, so it cannot call
               * `t()`. Anything shared arrives as a prop, which is why the table
               * above holds keys and this call site turns them into text.
               *
               * ⚠ And it resolves at RENDER, which is what stops the module-level
               * table freezing in the boot language.
               */
              sections={ALL_SECTIONS.filter(
                (s) => s.always || (s.id === "sec-sheets" && layouts.length > 1),
              ).map((s) => ({ id: s.id, label: t(s.labelKey) }))}
              onJump={jumpTo}
            />
          </div>

          <div className="modal-body plotdlg-settings" ref={settingsRef}>
            <div className="plotdlg-col">
            {/*
              ⚠⚠ **Named PAGE SETUPS, saved in the drawing** (added
              2026-08-12) — a named library, with each sheet pointing at one,
              so changing how a set issues is one edit rather than forty.
            */}
            <PlotSetupControls
              text={plotText}
              id="sec-setup"
              setups={setups}
              {...(setupName ? { appliedName: setupName } : {})}
              onApply={applySetup}
              onSave={saveSetup}
              onSetDefault={setDefaultSetup}
              onDelete={(name) => {
                historyFor(drawing).execute(new DeletePageSetupCommand(drawing, name));
                setSetupName(undefined);
              }}
              command="PAGESETUP"
            />

            {/*
              §13.1a's page RANGE — which sheets, in the order they were named.
              ⚠ Only when there is more than one: a range box over a
              single-sheet drawing is a question with one answer.
            */}
            {layouts.length > 1 && (
              <PlotSheetsControl
              text={plotText}
              id="sec-sheets"
                total={layouts.length}
                range={range}
                onRange={(text) => {
                  setRangeTouched(true);
                  setRange(text);
                }}
                sheetNames={layouts.map((l) => l.name)}
              />
            )}

            {/*
              ⚠⚠ **Real printer output** (§13.1a's last gap). The queues come
              from the host — Draft's Rust is VENDORED from the Editor's, guarded
              byte-for-byte, because the flag that keeps a print 1:1 lives in it.
            */}
            <PlotPrintControls
              text={plotText}
              id="sec-printer"
              printers={printers.map((p) => ({
                id: p.id,
                label: p.is_default ? t("plot.printer.default", { name: p.name }) : p.name,
              }))}
              {...(noPrinters ? { unavailable: noPrinters } : {})}
              {...(printerId ? { printerId } : {})}
              onPrinterId={setPrinterId}
              copies={copies}
              onCopies={setCopies}
              trays={trays}
              {...(tray ? { tray } : {})}
              onTray={setTray}
            />
            {borderNotes.map((line) => (
              <p key={line} className="hint" data-testid="plot-border-note" style={{ margin: "4px 0 0" }}>
                {line}
              </p>
            ))}

            {/*
              ⚠⚠ **The PAPER control is PORTABLE and lives in `ui/common/`.**
              It is the first slice of this dialog to leave Draft, and it is the
              slice where being wrong costs a drafter a mis-measured print. The
              camera, the canvas and the file writing are still Draft's; the
              decision about what scale this plots at is not.

              ⚠ The REFUSAL is decided here and rendered there. A control that
              worked out whether a sheet fits would be a second place that
              knows, and the two would disagree the first time either changed.
            */}
            <PlotPaperControls
              text={plotText}
              id="sec-paper"
              paperNames={PAPER_NAMES}
              paperName={paperName}
              onPaperName={setPaperName}
              onScaleMode={setScaleMode}
            />


            {/*
              §13.1a's plot WINDOW. The button names `PLOT Window` for the same
              reason every Settings row names its command: this is a view, and
              the typed form has to exist and be findable.
            */}
            {/*
              §13.1a's plot AREA — the host's named regions, offered by a
              PORTABLE control that never learns what an extent is. The button
              names `PLOT Window` for the same reason every Settings row names
              its command: this is a view, and the typed form has to be findable.
            */}
            <PlotAreaControls
              text={plotText}
              id="sec-area"
              areas={areas}
              selectedId={areaId}
              onSelect={setAreaId}
              picking={picking}
              onPick={() => setPicking(true)}
              onCancelPick={() => setPicking(false)}
              command={t("plot.btn.window")}
              {...(window_ && areaId === PLOT_AREA_WINDOW
                ? {
                    windowDetail:
                      t("plot.area.window.detail", {
                        w: round(window_.max.x - window_.min.x),
                        h: round(window_.max.y - window_.min.y),
                        unit: unitName(units.baseUnit),
                        pw: round(layout?.paper.width ?? 0),
                        ph: round(layout?.paper.height ?? 0),
                      }),
                  }
                : {})}
            />

            {/*
              ⚠ The conventional order: **Plot area, then Plot scale.** The scale is
              read after what it applies to, and a drafter's hands know it.
            */}
            <PlotScaleControls
              text={plotText}
              id="sec-scale"
              paperName={paperName}
              scaleMode={scaleMode}
              onScaleMode={setScaleMode}
              refusal={refusal}
              scaleLineweights={scaleLineweights}
              onScaleLineweights={setScaleLineweights}
            />

            </div>

            {/**
             * The second column: what a drafter sets ONCE and then issues from.
             * ⚠ Set once is not the same as unimportant — it is the opposite.
             * The plot style table and the offset are exactly the settings that
             * make a plot silently wrong months later, which is why they are
             * beside the others rather than behind a disclosure.
             *
             * ⚠ **The offset heads this column rather than tailing the last
             * one**, which keeps the conventional "offset directly below scale" — in
             * two columns, the top of the next column IS below, in reading
             * order. It also balances them: driven with the offset in column
             * one, that column ran to the panel's foot while this one ended
             * halfway up, and an empty half-column reads as "nothing here".
             */}
            <div className="plotdlg-col">
            {/*
              ⚠ Other CAD programs put **Plot offset** directly below Plot scale, and the
              order is what a drafter's hands know.
            */}
            <PlotOffsetControls
              text={plotText}
              id="sec-offset"
              placement={placement}
              onPlacement={setPlacement}
              centeredOffset={centeredOffset}
              unit={unitName(units.baseUnit)}
              refusal={offsetRefusal}
            />

            {/*
              The conventional **Plot options** group. ⚠ A TOGGLE rather than the
              checkbox this was: the project's standing rule, and right by its own
              test — monochrome is a MODE the plot is in, not an item being
              included in it.
            */}
            <PlotInkModeControls
              text={plotText}
              id="sec-options"
              ink={ink}
              onInk={setInk}
              lineweights={lineweights}
              onLineweights={setLineweights}
              command={t("plot.btn.monochrome")}
            />

            {/*
              ⚠ **The VIEW's own controls, not the plot's.** The conventional plot
              dialog has no live preview to fit, so this group has no counterpart
              there — it is kept out of the plot groups below so that everything
              between "Page setup" and t("plot.sec.options") is a setting that
              reaches the paper.
            */}
            {/*
              ⚠⚠ **§13.1b's table, choosable at last.** The preflight below has
              always REPORTED whether a sheet plots through one; nothing on this
              surface could set it, and `PLOTSTYLE` is not in the menu either.
            */}
            <PlotStyleTableControls
              text={plotText}
              id="sec-style"
              tables={drawing.plotStyleTableNames()}
              {...(layout?.plotStyleTable !== undefined ? { selected: layout.plotStyleTable } : {})}
              {...(drawing.defaultPlotStyleTable ? { defaultTable: drawing.defaultPlotStyleTable } : {})}
              onSelected={setPlotStyleTable}
              command="PLOTSTYLE"
            />

            {/*
              The conventional **Drawing orientation**. ⚠ Derived from the sheet's own
              width and height, never stored beside them — see the control.
            */}
            <PlotOrientationControls
              text={plotText}
              id="sec-orientation"
              landscape={(layout?.paper.width ?? 1) >= (layout?.paper.height ?? 0)}
              onLandscape={setLandscape}
              command="PAGESETUP"
            />

            {/*
              §13.1a's PLOT STAMP (added 2026-08-14). ⚠ The values are built
              HERE and not in the control: the drawing's name, the sheet's, the
              paper, the effective scale and the date are all this host's facts,
              and the portable half must not learn any of them.
            */}
            <PlotStampControls text={plotText} id="sec-stamp" stamp={stamp} values={stampValues} onStamp={setStamp} />

            {/**
             * ⚠⚠ **The Preview group is GONE, and its button moved to the
             * picture.** A control for the view sat at the bottom of a scrolling
             * column of settings that reach the paper — so the one thing on this
             * dialog that changes nothing about the plot was filed with the
             * things that change everything, and could only be reached by
             * scrolling past them. It is under the sheet now, where the chooser
             * puts its own zoom.
             */}
            {viewports.length > 0 && (
              <section>
                <p className="hint">
                  {/* ⚠ One key, not a count beside a hard-coded noun. English
                      inflects the noun and French inflects the article too, so
                      the whole sentence belongs to the language. */}
                  {t("plot.hint.pickViewport", {
                    viewports: tPlural("count.viewports", viewports.length),
                  })}
                </p>
                {viewports.map((v, i) => (
                  <button
                    key={v.id}
                    className="btn"
                    style={{ display: "block", width: "100%", textAlign: "left" }}
                    onClick={() => zoomToViewport(v)}
                  >
                    {`Viewport ${i + 1}`}
                    {/*
                      ⚠ `formatScale`, not a rounded ratio of my own. Driving
                      showed this reading "1:8" for a window at 1:8.3333 — the
                      same number `LAYOUT Fit` had just printed in full, two
                      lines above it in the log. A label that rounds a scale is
                      a label that states a scale nobody can measure against.
                    */}
                    <span className="menu-chord">
                      {v.on ? formatScale(v.scale) : "off"}
                    </span>
                  </button>
                ))}
              </section>
            )}

            {/*
              §13.1a's PREFLIGHT, beside the picture rather than instead of it.
              The two halves of §14's gap 4 answer different questions — "what
              will not reach the paper" and "what will" — and a drafter about to
              issue wants both in one place.
            */}
            <section>
              {report.warnings.length === 0 && report.notes.length === 0 && (
                <p className="hint">{t("plotPreview.nothingToReport")}</p>
              )}
              {report.warnings.map((w) => (
                <p key={w} style={{ color: "var(--danger, #d05a5a)" }}>
                  {w}
                </p>
              ))}
              {report.notes.map((n) => (
                <p key={n} className="hint">
                  {n}
                </p>
              ))}
            </section>
            </div>
          </div>

          {/**
           * ⚠⚠ **The picture is PORTABLE.** Everything a plot dialog draws that
           * is not the drawing itself — the paper, the placement, the clip, the
           * camera, the band, and saying whether a blank page is empty or
           * unfinished — belongs to Editor and Manage as much as to Draft.
           */}
          <div className="plotdlg-picture">
            {/*
              ⚠⚠ **THE PLOT FILE ITSELF, LIVE** (added 2026-10-07). The picture
              is the PDF `composePlot` writes for Print, rasterised by pdf.js —
              not a second renderer's opinion of it — and it recomposes whenever
              `fingerprint` moves, which is whenever anything the plot reads
              does. Draft's own surface (`PlotPaperView`): the portable one is
              byte-locked with Redline and asks only for the sheet's pixels.
            */}
            <PlotPaperView
              page={pageRect ?? null}
              fingerprint={fingerprint}
              compose={compose}
              {...(quick ? { quick } : {})}
              camera={cam}
              onCamera={setCam}
              onResize={(width, height) => setBox({ width, height })}
              onFit={fit}
              fitLabel={window_ && !picking ? t("plot.btn.fitPage") : t("plot.btn.fitSheet")}
              printedScale={(ppu / 72) * 96}
              expanded={expanded}
              onExpanded={setExpanded}
              picking={picking}
              pickHint={t("plot.tip.dragRect")}
              onPicked={(area) => {
                if (!layout || !pageRect || !page) return;
                /**
                 * ⚠⚠ **Out of PAPER coordinates and into the SHEET's.** The drag
                 * happened on a piece of paper the sheet may sit on at 1:3 and
                 * off-centre; reading those numbers as sheet coordinates crops
                 * the plot to a rectangle nobody drew. ⚠ WITH the placement —
                 * the portable surface's pick left it out, so an offset plot
                 * picked a window displaced by the offset.
                 */
                const f = factor ?? 1;
                const a = pageToSheet(pageRect, page, f, area.min, placement);
                const b = pageToSheet(pageRect, page, f, area.max, placement);
                setWindowOn({
                  layoutId: layout.id,
                  rect: {
                    min: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
                    max: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) },
                  },
                });
                setAreaId(PLOT_AREA_WINDOW);
                setPicking(false);
              }}
            />
          </div>
        </div>

        <footer className="modal-foot">
          <button className="btn" onClick={onClose}>
            {t("plot.btn.close")}
          </button>
          <span className="hint">
            {report.warnings.length
              ? tPlural("plot.warnings", report.warnings.length)
              : t("plot.noWarnings")}
          </span>
          <span className="spacer" />
          {/*
            The conventional **Apply to Layout** — keep these answers on this sheet
            without plotting. ⚠ Left of the two actions, because it is the one
            that changes the drawing rather than producing paper.
          */}
          <button
            className="btn"
            disabled={!layout}
            title={t("plot.tip.keepSettings")}
            onClick={applyToLayout}
          >
            {t("plot.btn.applyToLayout")}
          </button>
          {/*
            ⚠ **Print before PDF…**, because a drafter at this dialog is more
            often issuing than archiving — and disabled with the REASON in its
            title rather than merely greyed, so "why can I not press this" has
            an answer without leaving the dialog.
          */}
          <button
            className="btn"
            disabled={!layout || writing || !printerId}
            title={
              printerId === BROWSER_PRINT_DIALOG
                ? t("plot.btn.printInBrowser")
                : printerId
                  ? t("plot.btn.printTo", { printer: printerId })
                  : (noPrinters ?? t("plot.btn.noPrinter"))
            }
            onClick={printNow}
          >
            {busy === "print" ? t("plot.btn.sending") : t("plot.btn.print")}
          </button>
          {/**
           * ⚠⚠ **THE LABEL NAMES THE OUTPUT, NOT THE VERB** (decided 2026-08-14).
           * This button writes a PDF and can write nothing else — `writePlot`
           * goes through `pickSavePdf` and `plotFileName` only ever ends `.pdf`
           * — so it stands beside **Print** as `PDF…` rather than as a second
           * word for the same act. "Plot" is what the whole dialog is; it does
           * not distinguish the two things a drafter can do from it.
           * ⚠ The ELLIPSIS stays: it opens the save chooser, which is what an
           * ellipsis promises everywhere else in this app.
           * ⚠ The MENU entry and the tab's context item are still `Plot…`, and
           * deliberately — they open this dialog, which offers both.
           *
           * ⚠⚠ **IT CARRIES THE PRIMARY, AND PRINT DELIBERATELY DOES NOT**
           * (decided 2026-08-13 with each option's cost stated). Four buttons of
           * equal weight taught nothing about which was which; one accent does.
           * **The one it is NOT on is the irreversible one** — Print spends paper
           * with no confirm between the button and the queue, and this repo
           * already refuses to accent a destructive action next to a safe one
           * (the overwrite confirm's Replace). A PDF can be looked at first,
           * which is this whole surface's own argument.
           *
           * ⚠ **Close moved to the far LEFT**, away from both actions. It was
           * beside them, and the gap between "leave" and "spend paper" was one
           * button's width.
           */}
          <button
            className="btn btn-primary"
            disabled={!layout || writing}
            title={t("plot.tip.writePdf")}
            onClick={plotNow}
          >
            {busy === "pdf" ? t("plot.btn.writing") : t("plot.btn.pdf")}
          </button>
        </footer>
      </div>
    </div>
  );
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
