import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useModalFocus } from "./common/modalFocus";
import { t, tPlural } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { useLanguage } from "../i18n/useLanguage";
import { bus } from "../ipc/bus";
import { unitName } from "../engine/units/units";
import { PAPER_SIZES } from "../engine/scene/layout";
import {
  NO_PEN_TABLE,
  modelPlotPaperName,
  modelPlotSettings,
  sheetPenTable,
} from "../engine/scene/plotPresets";
import {
  findSetup,
  plotInkOf,
  plotsLineweights,
  type PlotInk,
  type PlotSettings,
  type PlotSetup,
} from "./common/plotDialogModel";
import { CENTERED, type PlotPlacement } from "./common/plotCamera";
import type { PlotText } from "./common/plotHost";
import { PlotSetupControls } from "./common/PlotSetupControls";
import { PlotPrintControls } from "./common/PlotPrintControls";
import {
  PlotInkModeControls,
  PlotOrientationControls,
  PlotStyleTableControls,
} from "./common/PlotInkControls";
import { PlotOffsetControls } from "./common/PlotOffsetControls";
import { PlotPaperView } from "./PlotPaperView";
import { pdfPicture, quickPaper } from "./livePlotPicture";
import { plotFingerprint } from "../commands/layout/plotFingerprint";
import type { PlotJob } from "../commands/layout/plotJob";
import { ModelAreaControls, ModelPaperControls, ModelScaleControls } from "./ModelPlotControls";
import { plotTextNow } from "./PlotPreview";
import { fitCamera, type PreviewCamera } from "../engine/export/plotCanvas";
import { plotReport } from "../engine/export/plotReport";
import { pointsPerPaperUnit, writePlot } from "../commands/layout/writePlot";
import { printPlot } from "../commands/layout/printPlot";
import { requestModelWindowPick, scalesText } from "../commands/layout/modelPlotCommand";
import {
  fourUpRegions,
  planModelPlot,
  type ModelAreaKind,
  type ModelOrientation,
} from "../commands/layout/modelPlotAreas";
import type { ModelScale } from "../engine/export/modelPlot";
import type { Quadrant } from "../engine/render3d/viewports";
import {
  DeletePageSetupCommand,
  SavePageSetupCommand,
  SetDefaultPageSetupCommand,
} from "../engine/commands/layoutCommands";
import { historyFor } from "../engine/commands/historyFor";
import {
  BROWSER_PRINT_DIALOG,
  defaultInputSlot,
  listInputSlots,
  listPrinters,
  type PrinterInfo,
} from "../ipc/print";
import { useSettingsStore } from "../state/settingsStore";
import { usePrinterOutput } from "./usePrinterOutput";
import { borderNote, pdfKeepsNote } from "../commands/layout/borderNote";
import type { Drawing } from "../engine/scene/drawing";
import { errorText } from "../commands/errorText";

/**
 * The plot dialog's MODEL-SPACE surface (requested 2026-10-06: *in
 * model space it should focus on the current layer settings and model space,
 * so: print a window selected on screen (with an option to go back to the
 * last one), print the viewport, and in a four-pane view print all four or
 * just one of them*).
 *
 * ⚠⚠ **No sheet picker and no sheet.** What is plotted is a region of the
 * model — `ModelAreaControls` — onto a named paper at a scale that is typed or
 * fitted and STATED. Everything else is the sheet dialog's own portable
 * controls, untouched: the PRESETS (the same library, with its Default — by
 * decision the same presets, not a second system), the printer, ink and lineweights,
 * the pen table, orientation, offset and the picture.
 *
 * ⚠ **One builder** (`planModelPlot`) makes the sheet the picture paints, the
 * PDF writes and the printer prints, so the three cannot disagree.
 *
 * ⚠ **Choosing a preset here edits nothing.** On a sheet, applying a preset
 * puts the sheet under it (an undoable edit); model space has no sheet to put
 * under anything, so a preset only fills in this dialog's answers. Saving,
 * deleting and marking the Default DO edit the drawing's library, undoably, as
 * they do from a sheet.
 */
export function ModelPlotDialog({
  open,
  drawing,
  ink: initialInk,
  outPath,
  onPickWindow,
  onClose,
}: {
  open: boolean;
  drawing: Drawing;
  ink?: PlotInk;
  outPath?: string;
  /** Run PLOT's window pick (`requestModelWindowPick` has been called); settles when it ends. */
  onPickWindow: () => Promise<void>;
  onClose: () => void;
}) {
  const language = useLanguage();
  const plotText: PlotText = useMemo(() => modelPlotTextNow(), [language]);
  const units = useSettingsStore((s) => s.units);

  /** The preset whose answers are in force, and its record. */
  const [presetName, setPresetName] = useState<string | undefined>();
  const [settings, setSettings] = useState<PlotSettings>(() => modelPlotSettings(drawing).settings);
  const [kind, setKind] = useState<ModelAreaKind>("extents");
  const [pane, setPane] = useState<Quadrant | undefined>();
  const [paperName, setPaperName] = useState<string>("ANSI-A");
  const [orientation, setOrientation] = useState<ModelOrientation>("auto");
  const [scale, setScale] = useState<ModelScale>({ kind: "fit" });
  const [ink, setInk] = useState<PlotInk>("color");
  const [lineweights, setLineweights] = useState(true);
  /** A pen table for this plot; undefined follows the preset, then the drawing's default. */
  const [penTable, setPenTable] = useState<string | undefined>();
  const [placement, setPlacement] = useState<PlotPlacement>(CENTERED);
  const [printers, setPrinters] = useState<readonly PrinterInfo[]>([]);
  const [noPrinters, setNoPrinters] = useState<string | undefined>();
  const [printerId, setPrinterId] = useState<string | undefined>();
  const [copies, setCopies] = useState(1);
  const [trays, setTrays] = useState<string[]>([]);
  const [tray, setTray] = useState<string | undefined>();
  const wantedTray = useRef<string | undefined>(undefined);
  /** True while the dialog is hidden for a window pick on the drawing. */
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState<"print" | "pdf" | null>(null);
  const [cam, setCam] = useState<PreviewCamera | null>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  /** Bumped when the drawing's library or last window changes under the dialog. */
  const [rev, setRev] = useState(0);
  /** The LARGE PREVIEW toggle — the sheet dialog's, and its reasons. */
  const [expanded, setExpanded] = useState(false);

  /** A preset's answers onto the dialog — ONE function for opening and applying. */
  const adopt = useCallback(
    (s: PlotSettings) => {
      setSettings(s);
      setPaperName(modelPlotPaperName(s, units.baseUnit));
      setInk(plotInkOf(s));
      setLineweights(plotsLineweights(s));
      setPlacement(s.placement ?? CENTERED);
      setPenTable(undefined);
      if (s.printer) setPrinterId(s.printer);
      setCopies(s.copies ?? 1);
      wantedTray.current = s.tray;
      if (s.tray) setTray(s.tray);
    },
    [units.baseUnit],
  );

  // On OPEN: the drawing's Default preset, the last window if there is one.
  useEffect(() => {
    if (!open) return;
    const start = modelPlotSettings(drawing);
    setPresetName(start.presetName);
    adopt(start.settings);
    if (initialInk) setInk(initialInk);
    setKind(drawing.lastPlotWindow ? "last" : "extents");
    setPane(undefined);
    setOrientation("auto");
    setScale({ kind: "fit" });
    setHidden(false);
  }, [open, drawing, initialInk, adopt]);

  // The library, the last window and the panes change under an open dialog.
  useEffect(() => (open ? drawing.subscribe(() => setRev((n) => n + 1)) : undefined), [open, drawing]);

  // The window pick came back: show the dialog again, on the window if one was kept.
  useEffect(
    () =>
      bus.on("plot:modelWindow", ({ picked }) => {
        setHidden(false);
        if (picked) setKind("last");
        setRev((n) => n + 1);
      }),
    [],
  );

  // Printers, on open — the sheet dialog's rule, and its reasons.
  useEffect(() => {
    if (!open) return;
    let live = true;
    listPrinters()
      .then((found) => {
        if (!live) return;
        if (!found.ok) {
          setPrinters([]);
          setNoPrinters(found.reason);
          if (found.browserDialog) setPrinterId(BROWSER_PRINT_DIALOG);
          return;
        }
        setPrinters(found.printers);
        setNoPrinters(undefined);
        setPrinterId(
          (was) =>
            (was && found.printers.some((p) => p.id === was) ? was : undefined) ??
            found.printers.find((p) => p.is_default)?.id ??
            found.printers[0]?.id,
        );
      })
      // ⚠ A failure is a REASON shown where the list would be, not an empty list.
      .catch((err: unknown) => {
        if (live) setNoPrinters(errorText(err));
      });
    return () => {
      live = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !printerId || printerId === BROWSER_PRINT_DIALOG) {
      setTrays([]);
      return;
    }
    let live = true;
    setTray(undefined);
    listInputSlots(printerId)
      .then((found) => {
        if (live) setTrays(found);
        return defaultInputSlot(printerId).then((preferred) => ({ found, preferred }));
      })
      .then(({ found, preferred }) => {
        const want = wantedTray.current;
        if (live && want && found.includes(want)) setTray(want);
        else if (live && preferred && found.includes(preferred)) setTray(preferred);
      })
      // ⚠ No trays is the queue's default tray — the safe answer, and what the
      // picker then shows.
      .catch(() => {
        if (live) setTrays([]);
      });
    return () => {
      live = false;
    };
  }, [open, printerId]);

  /** The chosen queue and what it says it can print — the border PRINT keeps. */
  const printOutput = usePrinterOutput(open, printerId);

  const four = useMemo(() => (open ? fourUpRegions(drawing) : null), [open, drawing, rev, hidden]);
  const paneChoice = pane ?? four?.[0]?.quadrant;

  /** The sheet this plot is — for the picture, the PDF and the printer alike. */
  const effective: PlotSettings = useMemo(
    () => ({ ...settings, ink, monochrome: ink !== "color", ...(lineweights ? {} : { lineweights: false }) }),
    [settings, ink, lineweights],
  );
  const choiceFor = (p: PlotPlacement) => ({
    kind,
    ...(paneChoice ? { pane: paneChoice } : {}),
    paperName,
    orientation,
    scale,
    settings: effective,
    ...(presetName ? { presetName } : {}),
    ...(penTable !== undefined ? { penTable } : {}),
    placement: p,
    ...(printOutput ? { output: printOutput } : {}),
  });
  /**
   * ⚠⚠ **What PRINT plots and the picture shows** — inside the chosen queue's
   * own printable area (decided 2026-10-06). The PDF button has no printer and
   * plots `pdfPlan`, inside the stand-in; when the two differ the note under
   * the printer says what the PDF comes out at.
   */
  const plan = useMemo(
    () => (open ? planModelPlot(drawing, choiceFor(placement)) : null),
    [open, drawing, rev, kind, paneChoice, paperName, orientation, scale, effective, presetName, penTable, placement, units.baseUnit, printOutput],
  );
  const pdfPlan = useMemo(
    () => (open ? planModelPlot(drawing, { ...choiceFor(placement), output: { kind: "pdf" } }) : null),
    [open, drawing, rev, kind, paneChoice, paperName, orientation, scale, effective, presetName, penTable, placement, units.baseUnit],
  );
  const sheet = plan && "sheet" in plan ? plan.sheet : null;
  const refusal = plan && "refusal" in plan ? plan.refusal : null;
  const pdfSheet = pdfPlan && "sheet" in pdfPlan ? pdfPlan.sheet : null;
  const pdfRefusal = pdfPlan && "refusal" in pdfPlan ? pdfPlan.refusal : null;
  /** Where CENTRING puts the plot — what the offset boxes show while centred. */
  const centred = useMemo(() => {
    if (!open || placement.centered) return sheet;
    const c = planModelPlot(drawing, choiceFor(CENTERED));
    return "sheet" in c ? c.sheet : null;
  }, [open, sheet, placement.centered]);
  const centeredOffset = useMemo(() => {
    if (!centred) return null;
    const v = [...centred.space.all()][0];
    if (!v || v.type !== "viewport") return null;
    return { x: v.center.x - v.width / 2, y: v.center.y - v.height / 2 };
  }, [centred]);

  const report = useMemo(
    () => (sheet ? plotReport(drawing, sheet) : { warnings: [], notes: [] }),
    [drawing, sheet],
  );
  const stated = plan && "scales" in plan ? scalesText(plan.scales) : null;
  const pdfStated = pdfPlan && "scales" in pdfPlan ? scalesText(pdfPlan.scales) : null;
  /** WHOSE border this plot keeps — ⚠ `unknown` is always said (the ruling). */
  const borderNotes: string[] = [];
  {
    const said = borderNote(plan && "sheet" in plan ? plan.border : undefined, units.baseUnit);
    if (said) borderNotes.push(said);
    if (pdfStated && stated && pdfStated !== stated) borderNotes.push(pdfKeepsNote(units.baseUnit, pdfStated));
  }

  const page = sheet
    ? { min: { x: 0, y: 0 }, max: { x: sheet.paper.width, y: sheet.paper.height } }
    : null;
  const fit = useCallback(() => {
    if (!page || !box) return;
    setCam(fitCamera(page, box.width, box.height));
  }, [page?.max.x, page?.max.y, box]);
  useEffect(() => {
    if (open && !hidden) fit();
  }, [open, hidden, fit]);

  /**
   * ⚠⚠ **THE PLOT JOB — one for Print, PDF… and the picture** (`plotJob.ts`).
   * Everything else this plot is lives in the built SHEET (`planModelPlot`):
   * its paper, viewports, scale, offset, pen table and margins.
   */
  const job: PlotJob = { ink, ...(lineweights ? {} : { lineweights: false }) };
  const ppu = pointsPerPaperUnit(units.baseUnit);
  /**
   * ⚠⚠ **EVERYTHING THE PLOT READS, as one string** (`plotFingerprint`). The
   * built sheet is not in the drawing, so its viewports are written out whole:
   * a new area, pane, paper, orientation, scale, offset, preset or pen table
   * rebuilds it and moves this. ⚠ It used to be a hand-written key, and the
   * picture it drove passed neither the MARGINS nor the weights the file used.
   */
  const fingerprint = sheet
    ? plotFingerprint({
        drawing,
        layout: sheet,
        job,
        baseUnit: units.baseUnit,
        also: plan && "sheet" in plan && plan.border ? { border: plan.border } : null,
      })
    : refusal
      ? `refused|${refusal}`
      : null;
  const compose = () =>
    sheet && page
      ? pdfPicture(drawing, sheet, job, page, ppu)
      : Promise.resolve({ kind: "empty" as const, reason: refusal ?? t("modelPlot.refuse.nothingToPlot") });
  const quick = sheet ? quickPaper(drawing, sheet, job, ppu) : undefined;

  const setups: readonly PlotSetup[] = useMemo(() => drawing.pageSetups(), [drawing, rev]);

  const applySetup = (name: string) => {
    if (!name) {
      setPresetName(undefined);
      return;
    }
    const setup = findSetup(setups, name);
    if (!setup) return;
    setPresetName(setup.name);
    adopt(setup);
  };

  /** These answers as a preset record. See the note on saving in the file header. */
  const currentSettings = (): PlotSettings => ({
    // ⚠ "plot onto this paper": a preset saved from model space applied to a
    // sheet is a check plot onto that paper, never a re-size of the sheet.
    paperIs: "plot",
    paperName,
    // ⚠ The MODEL scale is not a preset answer — a preset's scale is the
    // sheet's OUTPUT scale, a different number — so a model preset fits.
    scaleMode: { kind: "fit" },
    areaId: "sheet",
    ink,
    monochrome: ink !== "color",
    ...(lineweights ? {} : { lineweights: false }),
    ...(settings.margins ? { margins: settings.margins } : {}),
    ...(printerId && printerId !== BROWSER_PRINT_DIALOG ? { printer: printerId } : {}),
    ...(copies > 1 ? { copies } : {}),
    ...(tray ? { tray } : {}),
    ...(sheet ? { penTable: sheetPenTable(drawing, sheet).name ?? NO_PEN_TABLE } : {}),
    placement,
  });

  const saveSetup = (name: string) => {
    const setup: PlotSetup = { name, ...currentSettings() };
    historyFor(drawing).execute(new SavePageSetupCommand(drawing, setup));
    setPresetName(setup.name);
    setSettings(setup);
    setPenTable(undefined);
    bus.emit("cli:output", { text: t("plot.msg.setupSaved", { name: setup.name }), kind: "info" });
  };

  /**
   * Hide, take two corners on the drawing, come back.
   *
   * ⚠ The dialog is shown again when the RUN settles, whatever it did — not
   * only on `plot:modelWindow` — so a pick that never got to ask (another
   * command holding the line) cannot leave the dialog hidden for good.
   */
  const pick = async () => {
    setHidden(true);
    requestModelWindowPick();
    try {
      await onPickWindow();
    } catch (err) {
      bus.emit("cli:output", { text: errorText(err), kind: "error" });
    } finally {
      setHidden(false);
    }
  };

  const writing = busy !== null;
  const plotNow = async () => {
    // ⚠ The PDF's OWN plan: no printer, so the stand-in border (`pdfPlan`).
    if (!pdfSheet || writing) {
      if (pdfRefusal) bus.emit("cli:output", { text: pdfRefusal, kind: "error" });
      return;
    }
    setBusy("pdf");
    try {
      const result = await writePlot(drawing, pdfSheet, {
        ...job,
        ...(outPath ? { outPath } : {}),
      });
      // ⚠ The scale is SAID on the log beside the file it describes.
      if (result.ok && pdfStated) {
        bus.emit("cli:output", { text: t("modelPlot.echo.atScale", { scale: pdfStated }), kind: "info" });
      }
      if (result.message) {
        bus.emit("cli:output", { text: result.message, kind: result.ok ? "info" : "error" });
      }
      if (result.ok) onClose();
    } finally {
      setBusy(null);
    }
  };
  const printNow = async () => {
    if (!sheet || writing || !printerId) {
      if (refusal) bus.emit("cli:output", { text: refusal, kind: "error" });
      return;
    }
    setBusy("print");
    try {
      const result = await printPlot(drawing, sheet, printerId, {
        ...job,
        copies,
        ...(tray ? { tray } : {}),
      });
      bus.emit("cli:output", { text: result.message, kind: result.ok ? "info" : "error" });
      if (result.ok) onClose();
    } finally {
      setBusy(null);
    }
  };

  // ⚠ A modal for the keyboard too: focus in on open, Tab kept inside, focus back on close (`ui/common/modalFocus.ts`).
  // ⚠ `hidden` too: while "Pick window" takes two corners on the drawing, the dialog is GONE and
  // the keyboard belongs to the command line, so the trap lets go and takes hold again on return.
  const frameRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  useModalFocus(frameRef, { open: open && !hidden });

  if (!open || hidden) return null;

  const unit = unitName(units.baseUnit);
  const round = (n: number) => Math.round(n * 100) / 100;
  const last = drawing.lastPlotWindow;
  /** What "follow" follows: the preset's table, else the drawing's default ("" is none). */
  const followed =
    (settings.penTable !== undefined ? settings.penTable : drawing.defaultPlotStyleTable) || undefined;
  const landscape = sheet ?sheet.paper.width >= sheet.paper.height : orientation !== "portrait";

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={frameRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`modal modal-wide plotdlg${expanded ? " plotdlg-expanded" : ""}`}
        onClick={(e) => e.stopPropagation()}
        style={{ display: "flex", flexDirection: "column" }}
      >
        <header className="modal-head">
          <strong id={titleId}>{t("modelPlot.title")}</strong>
          <span className="hint" style={{ marginLeft: 8 }}>
            {sheet
              ? t("modelPlot.paperIs", {
                  w: round(sheet.paper.width),
                  h: round(sheet.paper.height),
                  unit,
                  paper: paperName,
                })
              : ""}
          </span>
          {/* ⚠⚠ THE SCALE, ALWAYS — the reason model plotting was refused. */}
          {stated && (
            <span className="hint" style={{ marginLeft: 10, fontWeight: 700 }}>
              {t("modelPlot.scale.stated", { scale: stated })}
            </span>
          )}
          <span className="spacer" />
        </header>

        <div className="modal-main plotdlg-main" style={{ minHeight: 0 }}>
          <div className="modal-body plotdlg-settings">
            <div className="plotdlg-col">
              <PlotSetupControls
                text={plotText}
                id="sec-setup"
                setups={setups}
                {...(presetName ? { appliedName: presetName } : {})}
                onApply={applySetup}
                onSave={saveSetup}
                onSetDefault={(name) => {
                  historyFor(drawing).execute(new SetDefaultPageSetupCommand(drawing, name));
                  bus.emit("cli:output", { text: t("plot.msg.defaultSet", { name }), kind: "info" });
                }}
                onDelete={(name) => {
                  historyFor(drawing).execute(new DeletePageSetupCommand(drawing, name));
                  if (presetName === name) setPresetName(undefined);
                }}
                command="PAGESETUP"
              />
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
              <ModelPaperControls
                id="sec-paper"
                paperNames={Object.keys(PAPER_SIZES)}
                paperName={paperName}
                onPaperName={setPaperName}
              />
              <ModelAreaControls
                id="sec-area"
                kind={kind}
                onKind={setKind}
                hasLast={!!last}
                {...(last
                  ? {
                      lastDetail: t("modelPlot.area.lastDetail", {
                        w: round(last.maxX - last.minX),
                        h: round(last.maxY - last.minY),
                        unit,
                      }),
                    }
                  : {})}
                fourUp={!!four}
                panes={four?.map((f) => f.quadrant) ?? []}
                pane={paneChoice}
                onPane={setPane}
                onPick={pick}
                refusal={refusal}
              />
              <ModelScaleControls
                id="sec-scale"
                scale={scale}
                onScale={setScale}
                base={units.baseUnit}
                stated={stated}
              />
            </div>
            <div className="plotdlg-col">
              <PlotOffsetControls
                text={plotText}
                id="sec-offset"
                placement={placement}
                onPlacement={setPlacement}
                centeredOffset={centeredOffset}
                unit={unit}
                refusal={null}
              />
              <PlotInkModeControls
                text={plotText}
                id="sec-options"
                ink={ink}
                onInk={setInk}
                lineweights={lineweights}
                onLineweights={setLineweights}
              />
              <PlotStyleTableControls
                text={plotText}
                id="sec-style"
                tables={drawing.plotStyleTableNames()}
                {...(penTable !== undefined ? { selected: penTable } : {})}
                {...(followed ? { defaultTable: followed } : {})}
                onSelected={setPenTable}
              />
              <PlotOrientationControls
                text={plotText}
                id="sec-orientation"
                landscape={landscape}
                onLandscape={(next) => setOrientation(next ? "landscape" : "portrait")}
              />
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
          <div className="plotdlg-picture">
            {/* ⚠⚠ The plot file itself, live — see the sheet dialog's note. */}
            <PlotPaperView
              page={page}
              fingerprint={fingerprint}
              compose={compose}
              {...(quick ? { quick } : {})}
              camera={cam}
              onCamera={setCam}
              onResize={(width, height) => setBox({ width, height })}
              onFit={fit}
              fitLabel={t("plot.btn.fitPage")}
              printedScale={(ppu / 72) * 96}
              expanded={expanded}
              onExpanded={setExpanded}
            />
          </div>
        </div>

        <footer className="modal-foot">
          <button className="btn" onClick={onClose}>
            {t("plot.btn.close")}
          </button>
          <span className="hint">
            {refusal
              ? refusal
              : report.warnings.length
                ? tPlural("plot.warnings", report.warnings.length)
                : t("plot.noWarnings")}
          </span>
          <span className="spacer" />
          <button
            className="btn"
            disabled={!sheet || writing || !printerId}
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
          <button
            className="btn btn-primary"
            disabled={!sheet || writing}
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

/** ⚠ Explicit maps, by ink — a templated key is invisible to the orphan sweep. */
const ONTO: Record<PlotInk, StringKey> = {
  color: "modelPlot.setupOnto",
  mono: "modelPlot.setupOnto.mono",
  gray: "modelPlot.setupOnto.gray",
};
const OWN_PAPER: Record<PlotInk, StringKey> = {
  color: "modelPlot.setupOwnPaper",
  mono: "modelPlot.setupOwnPaper.mono",
  gray: "modelPlot.setupOwnPaper.gray",
};

/**
 * The plot controls' words for the MODEL surface — the sheet dialog's
 * (`plotTextNow`) with the preset sentences said as model space means them.
 *
 * ⚠⚠ **A preset means something else here, and the shared control would say
 * the sheet's version.** On a sheet "Makes the sheet ARCH-B" re-sizes it and
 * "fit to paper — NOT to scale" is the preset's output scale. In model space
 * there is no sheet to re-size, and the scale is this dialog's own: a preset's
 * paper is what the model is plotted ONTO, at the scale chosen here. The
 * portable `describeSetup` takes the sheet's word and every sentence from the
 * host (`text.setup*`), so this is said by HOST TEXT alone — the drift-locked
 * files are untouched.
 */
export function modelPlotTextNow(): PlotText {
  const sheet = plotTextNow();
  return {
    ...sheet,
    theSheet: t("modelPlot.thePaperHere"),
    // A preset that sizes a SHEET: here, the paper the model goes onto.
    setupMakesSheet: (_sheetLabel: string, paperName: string, ink: PlotInk) =>
      t(ONTO[ink], { paper: paperName }),
    // A preset that keeps the sheet's own size: here, the paper chosen in the dialog.
    setupSheetOwnSize: (_sheetLabel: string, ink: PlotInk) => t(OWN_PAPER[ink]),
    // A check-plot preset: its paper, at THIS dialog's scale — never its own.
    setupOnPaper: (paper: string, _scale: string, ink: PlotInk) => t(ONTO[ink], { paper }),
  };
}

/** Subscribe the shell to the model surface's event. */
export function useModelPlot(): { open: boolean; ink?: PlotInk; outPath?: string; close: () => void } {
  const [state, setState] = useState<{ open: boolean; ink?: PlotInk; outPath?: string }>({ open: false });
  useEffect(
    () => bus.on("plot:model", (e) => setState({ open: true, ink: e.ink, outPath: e.outPath })),
    [],
  );
  return { ...state, close: () => setState({ open: false }) };
}
