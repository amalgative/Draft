import { invoke } from "@tauri-apps/api/core";
import { deserialize } from "../../io/amdr";
import {
  clampedUnderlaysFrom,
  prepareUnderlaysForPlot,
  underlayImageFrom,
} from "../../io/underlayPlot";
import { measurementFormatter, unitName, type BaseUnit } from "../../engine/units/units";
import type { Drawing } from "../../engine/scene/drawing";
import type { Layout } from "../../engine/scene/layout";
import type { PlotSettings } from "../../ui/common/plotDialogModel";
import { amdrRead, canonicalPath, fontFor, hasTauri, writeFileBytes } from "../../ipc/commands";
import { printerImageableAreas, spoolPdf } from "../../ipc/print";
import type { MediaArea, PlotOutput } from "../../engine/scene/printerBorder";
import { printPdfInBrowser, type BrowserPrint } from "../../ipc/browserPrint";
import { documents, unitsOf } from "../../state/documents";
import { sameFile } from "../file/pathIdentity";
import { reloadAll } from "../xref/xrefCommands";
import { errorText } from "../errorText";
import { t, tPlural } from "../../i18n/t";
import { planSet, type SheetPlan } from "./plotSet";
import { pointsPerPaperUnit } from "./writePlot";
import { plotStampClock } from "./plotStampClock";
import {
  listFolder,
  perSheetFileNames,
  safeFileName,
  type PublishEntry,
  type PublishList,
} from "../../io/publishList";

/**
 * PUBLISH — a list's sheets, from one drawing or several, issued in one act
 * (added 2026-10-06).
 *
 * ⚠⚠ **THE EXISTING PLOT PATH, NEVER A SECOND RENDERER.** Every sheet is
 * planned by `planSet` — the resolution PLOT's set already uses, so each sheet
 * issues under `sheetPlotSettings` — and composed by `plotLayoutsToPdf`, the one
 * composer PLOT, the preview's Plot button and the printer all share. What this
 * module adds is only what a list needs and a set did not: drawings that are not
 * open, more than one drawing, and a sheet that cannot plot NOT stopping the
 * rest. Combining several drawings' pages is a page COPY (`mergePdfs`), not a
 * re-render, so a page in a combined file is byte-for-byte the page PLOT makes.
 *
 * ⚠⚠ **CONTINUE AND REPORT, the opposite of a SET's rule**, and deliberately:
 * a set is one drawing's sheets in one job, refused whole because a stack with
 * a sheet quietly missing is found by whoever builds from it. A publish names
 * forty sheets across a project, and one missing drawing refusing all forty is
 * a batch nobody can run. So nothing is QUIET instead: every sheet comes back
 * with what happened to it, a skipped or failed one in red, and the summary
 * line counts them. (An open question; this is the default until it is answered.)
 *
 * ⛔ **A drawing read from disk to be plotted is NEVER saved.** `deserialize`
 * runs its open-time repairs, and a reference is re-read as OPEN would; both
 * change what is in memory, which is exactly why the copy is thrown away.
 */

/** What became of one row of the list. */
export interface PublishSheetResult {
  /** The row's index in `list.entries`. */
  readonly index: number;
  readonly drawing: string;
  readonly sheet: string;
  /**
   * `off` is the drafter's own toggle; `skipped` is a row that could not be
   * reached (no drawing, no sheet); `failed` is a sheet that was reached and
   * would not plot. Only the last two count as MISSED.
   */
  readonly status: "plotted" | "off" | "skipped" | "failed";
  /** Why it was skipped or failed — always present for those two. */
  readonly reason?: string;
  /** The file it went to, for per-sheet output. */
  readonly file?: string;
}

/**
 * Whether a note is something the drafter must ACT on — a `warning`, said in
 * red — or something they should KNOW — a `note`, said in grey as PLOT says
 * the same notes on its success line (ruled 2026-10-21).
 */
export type PublishNoteKind = "note" | "warning";

/** One thing the batch has to say beside its summary, with its class. */
export interface PublishNote {
  readonly text: string;
  readonly kind: PublishNoteKind;
}

/**
 * ⛔ **EVERY SOURCE a publish note can come from, and its class** — decided
 * once, here, at the source. Every note `publishList` records names one of
 * these (`note(text, source)`), so a new kind of note cannot be added without
 * a class: the type refuses a source this table does not name, and
 * `publishNotes.test.ts` reads `publish.ts` for a note written any other way.
 *
 * ⚠⚠ **Why the split** (ruled 2026-10-21): PUBLISH said every note in red,
 * so a font substitution on a sheet with no text in it (DRIVE nd1) looked
 * exactly like a reference that was missing from the issue. PLOT has always put
 * the composer's notes on its grey success line — *"a substitution is not a
 * failure"* (`writePlot.ts`) — and the same notes reaching the drafter through
 * PUBLISH should read the same.
 */
export const PUBLISH_NOTE_CLASS = {
  /** A tab open with unsaved changes: the SAVED file was published, without them. */
  unsavedTab: "warning",
  /** A reference that would not reload: what it draws is not in the issue. */
  referenceReload: "warning",
  /** A printer's hardware margin, unknown or kept (`borderNote`). */
  border: "note",
  /** A sheet's saved plot window ignored inside a set (`layout.note.setWindowIgnored`). */
  setWindow: "note",
  /**
   * PLOT's composer (`plotLayoutsToPdf`): a font or glyph substitution, a face
   * whose licence forbids embedding, an underlay clamped to the set's dpi. The
   * sheet is on the paper; this is what it was drawn with.
   */
  composer: "note",
} as const satisfies Record<string, PublishNoteKind>;

export type PublishNoteSource = keyof typeof PUBLISH_NOTE_CLASS;

/** A note as its source says it, classed by `PUBLISH_NOTE_CLASS`. */
export const publishNote = (text: string, source: PublishNoteSource): PublishNote => ({
  text,
  kind: PUBLISH_NOTE_CLASS[source],
});

export interface PublishResult {
  readonly ok: boolean;
  readonly sheets: readonly PublishSheetResult[];
  /** Files written (PDF output) — none for a printer. */
  readonly files: readonly string[];
  /**
   * §13.2's losses and the batch's other remarks, deduped across the whole
   * batch, each carrying its class. ⚠ It was `degraded: string[]` and every
   * door said every entry in red; renamed so no reader could keep doing so.
   */
  readonly notes: readonly PublishNote[];
  /** The one line for the command line. */
  readonly message: string;
}

export interface PublishProgress {
  readonly done: number;
  readonly total: number;
  readonly sheet?: string;
}

/**
 * What PUBLISH reaches outside itself for — injected so a test can stand two
 * drawings on a fake disk and watch the spooler, rather than mocking modules.
 */
export interface PublishIo {
  /** An `.amdr`'s JSON, or null when the file is not there. */
  readDrawing(path: string): Promise<string | null>;
  /** The drawing already open in a tab for this path, with its units. */
  openDrawing(path: string): Promise<{ drawing: Drawing; baseUnit: BaseUnit } | null>;
  writeFile(path: string, bytes: Uint8Array): Promise<void>;
  /** Where a print job's file is staged — `print_staging_path`. */
  stagingPath(fileName: string): Promise<string>;
  spool: typeof spoolPdf;
  /**
   * Whether this host can SPOOL — false in a browser, which prints through its
   * own dialog instead (`printInBrowser`).
   */
  canSpool(): boolean;
  /**
   * What a queue says it can print — `printer_imageable_areas` — for the
   * border a FIT keeps. `null` is unknown and is said. ⚠ Optional: absent is
   * unknown too, never "no border".
   */
  printerAreas?(printer: string): Promise<readonly MediaArea[] | null>;
  /** The browser's own print dialog on the bytes — `browserPrint.ts`. */
  printInBrowser(bytes: Uint8Array, name: string): Promise<BrowserPrint>;
  /** Re-read a drawing's references as OPEN does; returns the failures. */
  reloadReferences(drawing: Drawing): Promise<string[]>;
  now(): Date;
}

export const desktopPublishIo: PublishIo = {
  readDrawing: amdrRead,
  async openDrawing(path) {
    const open = documents().filter((d) => d.drawing.filePath);
    if (!open.length) return null;
    const [target, ...canon] = await Promise.all([
      canonicalPath(path).catch(() => null),
      ...open.map((d) => canonicalPath(d.drawing.filePath!).catch(() => null)),
    ]);
    const i = open.findIndex((d, k) => sameFile(d.drawing.filePath, canon[k] ?? null, path, target ?? null));
    if (i < 0) return null;
    /**
     * ⛔ **THAT drawing's units** (fix/076, 2026-10-20). These were the SESSION's
     * — the active drawing's, or the last one opened — so an unchanged inch
     * drawing published from beside a millimetre one plotted 25.4 times too
     * small (§13.1c's note). A drawing read from disk always had its own.
     */
    const drawing = open[i]!.drawing;
    return { drawing, baseUnit: unitsOf(drawing).baseUnit };
  },
  writeFile: writeFileBytes,
  async stagingPath(fileName) {
    // ⚠ Only reached when `canSpool` — a browser prints through its own
    // dialog. Guarded anyway: an unguarded `invoke` in a browser is a raw
    // Tauri error, and `tauriDesktopOnly.test.ts` holds that census at zero.
    if (!hasTauri()) throw new Error(t("print.refuse.previewNoPrinter"));
    return await invoke<string>("print_staging_path", { fileName });
  },
  spool: spoolPdf,
  canSpool: hasTauri,
  printerAreas: printerImageableAreas,
  printInBrowser: (bytes, name) => printPdfInBrowser(bytes, name),
  async reloadReferences(drawing) {
    try {
      return (await reloadAll(drawing)).filter((r) => !r.ok).map((r) => r.message);
    } catch (err) {
      return [t("xref.echo.reloadFailed", { error: errorText(err) })];
    }
  },
  now: () => new Date(),
};

/** A drawing the batch plots from, or why it cannot. */
type Source =
  | {
      readonly drawing: Drawing;
      readonly baseUnit: BaseUnit;
      readonly notes: readonly PublishNote[];
      /**
       * The TAB this path is open in, when it is — whichever copy was read.
       * ⚠ Kept so the window can ask `openTab.modified` LIVE: a drafter who
       * edits that tab after adding its sheets is warned on those rows at once.
       */
      readonly openTab?: Drawing;
    }
  | { readonly error: string };

/**
 * Load the drawing at `path` — **the SAVED FILE** (decided 2026-10-06).
 *
 * ⚠⚠ **A tab with unsaved changes is NOT what is published.** A publish is an
 * issue: it should be reproducible from the files a colleague can open, and an
 * edit nobody saved is not in any of them. So the file on disk is read, and the
 * report SAYS the tab's changes were left out — the window says it on the rows
 * before Publish is pressed, too.
 *
 * ⚠ A tab with NO unsaved changes is the file, so it is used as it is — no
 * second read, and its references are already resolved.
 *
 * ⚠ A drawing that has never been saved cannot reach here: a list names a
 * drawing by its PATH, and the window will not add a sheet from a drawing
 * without one.
 */
export async function loadPublishSource(path: string, io: PublishIo): Promise<Source> {
  const open = await io.openDrawing(path);
  if (open && !open.drawing.modified) return { ...open, notes: [], openTab: open.drawing };
  const tab = open ? { openTab: open.drawing } : {};
  const unsaved = open ? [t("publish.note.unsavedTab", { path })] : [];
  let json: string | null;
  try {
    json = await io.readDrawing(path);
  } catch (err) {
    return { error: t("publish.skip.unreadable", { path, error: errorText(err) }) };
  }
  if (json === null) return { error: t("publish.skip.noDrawing", { path }) };
  try {
    const read = deserialize(JSON.parse(json), `publish:${path}`);
    const drawing = read.drawing;
    /**
     * ⛔ **Its dimensions read in the FILE's units** (fix/076, 2026-10-20). A
     * drawing `deserialize` builds has the engine's placeholder formatter, which
     * prints the raw number, so a five-inch dimension on an architectural sheet
     * was published as `5`. An open tab has the shell's (`App`'s
     * `buildDocument`); this copy has nobody's, so it is given one here.
     */
    const units = read.units;
    drawing.formatMeasurement = measurementFormatter(() => units);
    // ⚠ OPEN's order, so a filename field renders the path it will be issued
    // from and a date field does NOT move (`automaticOnly`).
    drawing.filePath = path;
    drawing.refreshAllFields(io.now(), true);
    const notes = [
      ...unsaved.map((n) => publishNote(n, "unsavedTab")),
      ...(await io.reloadReferences(drawing)).map((n) => publishNote(n, "referenceReload")),
    ];
    return { drawing, baseUnit: read.units.baseUnit, notes, ...tab };
  } catch (err) {
    return { error: t("publish.skip.unreadable", { path, error: errorText(err) }) };
  }
}

/** The sheet a row names: by id, else by the name it had when added. */
export function findEntrySheet(drawing: Drawing, entry: PublishEntry): Layout | undefined {
  return drawing.layout(entry.sheetId) ?? drawing.layoutByName(entry.sheet);
}

/**
 * The sheet seen under OTHER settings — "this preset for all".
 *
 * ⚠⚠ **A VIEW, never a write.** The sheet may be in an open tab, and setting
 * its `settings` would change the drawing outside the undo stack. The view
 * shadows the two fields `sheetPlotSettings` and `sheetPenTable` read and
 * inherits everything else — the paper, the entities, the id — from the sheet.
 *
 * ⚠ The preset's pen table wins over the sheet's own only when the preset NAMES
 * one; a preset with no opinion leaves the sheet's table in place, as it would
 * inside the drawing.
 */
export function sheetUnder(layout: Layout, settings: PlotSettings): Layout {
  const view = Object.create(layout) as Layout;
  Object.defineProperty(view, "settings", { value: settings, enumerable: true });
  if (settings.penTable !== undefined) {
    Object.defineProperty(view, "plotStyleTable", { value: undefined, enumerable: true });
  }
  return view;
}

/** One planned sheet, with where it came from. */
interface Planned {
  readonly index: number;
  readonly entry: PublishEntry;
  readonly source: { drawing: Drawing; baseUnit: BaseUnit };
  readonly plan: SheetPlan;
}

/** Compose a run of sheets from ONE drawing, through PLOT's own composer. */
async function compose(
  run: readonly Planned[],
): Promise<{ bytes: Uint8Array; degraded: string[] }> {
  const { drawing, baseUnit } = run[0]!.source;
  const ppu = pointsPerPaperUnit(baseUnit);
  // ⚠ The underlay pre-pass `writePlot` and `printPlot` both run — once per run,
  // so a title-block scan shared by twenty sheets is embedded once.
  const underlays = await prepareUnderlaysForPlot(drawing, run.map((p) => p.plan.layout), ppu);
  const clamped = clampedUnderlaysFrom(underlays);
  const { plotLayoutsToPdf } = await import("../../engine/export/plotPdf");
  const { bytes, degraded } = await plotLayoutsToPdf(
    drawing,
    run.map((p) => ({ ...p.plan, options: { ...p.plan.options, loadFont: fontFor } })),
    {
      underlayImage: underlayImageFrom(underlays),
      underlayPages: [...underlays.byBytes.values()].map((pg) => ({ bytes: pg.bytes, mime: pg.mime })),
      ...(clamped ? { clampedUnderlays: clamped } : {}),
    },
  );
  return { bytes, degraded };
}

/**
 * Pages of several PDFs, in order, in one file.
 *
 * ⚠ ONE input is returned as it is — so a list of one drawing's sheets is the
 * very file PLOT's set would have written, not a copy of it.
 */
export async function mergePdfs(parts: readonly Uint8Array[]): Promise<Uint8Array> {
  if (parts.length === 1) return parts[0]!;
  const { PDFDocument } = await import("pdf-lib");
  const out = await PDFDocument.create();
  for (const part of parts) {
    const src = await PDFDocument.load(part);
    for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
  }
  return await out.save();
}

/** Consecutive rows from the same drawing, so they share one composition. */
function runsOf(planned: readonly Planned[]): Planned[][] {
  const runs: Planned[][] = [];
  for (const p of planned) {
    const last = runs[runs.length - 1];
    if (last && last[0]!.source.drawing === p.source.drawing) last.push(p);
    else runs.push([p]);
  }
  return runs;
}

const baseName = (path: string) => {
  const leaf = path.split(/[\\/]/).pop() ?? path;
  const dot = leaf.lastIndexOf(".");
  return dot > 0 ? leaf.slice(0, dot) : leaf;
};

const joinPath = (dir: string, leaf: string) => (dir.endsWith("/") ? `${dir}${leaf}` : `${dir}/${leaf}`);

/**
 * Publish `list`. `listPath` is where the list is saved (or null when it is
 * not), which is where an output with no path of its own goes.
 */
export async function publishList(
  list: PublishList,
  listPath: string | null,
  options: { io?: PublishIo; onProgress?: (p: PublishProgress) => void } = {},
): Promise<PublishResult> {
  const io = options.io ?? desktopPublishIo;
  const results: PublishSheetResult[] = [];
  const notes: PublishNote[] = [];
  /** Record a note ONCE, classed by where it came from (`PUBLISH_NOTE_CLASS`). */
  const record = (n: PublishNote) => {
    if (!notes.some((m) => m.text === n.text)) notes.push(n);
  };
  const note = (text: string, source: PublishNoteSource) => record(publishNote(text, source));
  const enabled = list.entries.map((entry, index) => ({ entry, index })).filter((r) => r.entry.enabled);
  const total = enabled.length;

  // ⚠ The output is settled BEFORE anything is read: a list that cannot say
  // where it goes should not spend a minute plotting forty sheets first.
  const out = list.output;
  // ⚠ A browser needs no printer named: its own dialog asks.
  if (out.kind === "printer" && !out.printer && io.canSpool()) {
    return refused(t("publish.refuse.noPrinter"));
  }
  if (out.kind === "pdf" && !(out.pdf === "combined" ? out.path : out.folder) && !listPath) {
    return refused(t("publish.refuse.noOutput"));
  }
  if (!total) return refused(t("publish.refuse.nothingOn"));

  /**
   * ⚠ WHERE the batch goes, for the border a fit keeps (decided 2026-10-06): a
   * queue's own printable area, asked ONCE for the run; a PDF, or a browser's
   * dialog with no queue to ask, keeps the stated stand-in.
   */
  const output: PlotOutput =
    out.kind === "printer" && out.printer && io.canSpool()
      ? {
          kind: "printer",
          printer: out.printer,
          areas: io.printerAreas ? await io.printerAreas(out.printer).catch(() => null) : null,
        }
      : { kind: "pdf" };

  // ⚠ ONE clock reading for the whole batch — `planSet`'s reason, across
  // drawings: a stack whose sheets disagree about when it was issued is worse
  // than one with no date.
  const stampedAt = plotStampClock(io.now());

  // Skipped rows are reported in LIST order, alongside the rest.
  for (const [index, entry] of list.entries.entries()) {
    if (!entry.enabled) {
      results.push({ index, drawing: entry.drawing, sheet: entry.sheet, status: "off" });
    }
  }

  const sources = new Map<string, Source>();
  const planned: Planned[] = [];
  let done = 0;
  for (const { entry, index } of enabled) {
    options.onProgress?.({ done, total, sheet: entry.sheet });
    let source = sources.get(entry.drawing);
    if (!source) {
      source = await loadPublishSource(entry.drawing, io);
      sources.set(entry.drawing, source);
      if (!("error" in source)) for (const n of source.notes) record(n);
    }
    const fail = (status: "skipped" | "failed", reason: string) => {
      results.push({ index, drawing: entry.drawing, sheet: entry.sheet, status, reason });
      done++;
    };
    if ("error" in source) {
      fail("skipped", source.error);
      continue;
    }
    const sheet = findEntrySheet(source.drawing, entry);
    if (!sheet) {
      fail("skipped", t("publish.skip.noSheet", { sheet: entry.sheet, path: entry.drawing }));
      continue;
    }
    const layout = list.settings.kind === "preset" ? sheetUnder(sheet, list.settings.settings) : sheet;
    const plannedSet = planSet(source.drawing, [layout], {
      pointsPerPaperUnit: pointsPerPaperUnit(source.baseUnit),
      unit: source.baseUnit,
      unitName: unitName(source.baseUnit),
      stampedAt,
      output,
    });
    if ("error" in plannedSet) {
      fail("failed", plannedSet.error);
      continue;
    }
    if (plannedSet.borderNote) note(plannedSet.borderNote, "border");
    const plan = plannedSet.plans[0]!;
    if (plan.note) note(plan.note, "setWindow");
    planned.push({ index, entry: { ...entry, sheet: sheet.name }, source, plan });
  }

  /** Compose sheets one at a time — per-sheet output, and isolating a failure. */
  const composeEach = async (run: readonly Planned[]) => {
    const parts: { p: Planned; bytes: Uint8Array }[] = [];
    for (const p of run) {
      options.onProgress?.({ done, total, sheet: p.entry.sheet });
      try {
        const r = await compose([p]);
        for (const d of r.degraded) note(d, "composer");
        parts.push({ p, bytes: r.bytes });
      } catch (err) {
        results.push({
          index: p.index,
          drawing: p.entry.drawing,
          sheet: p.entry.sheet,
          status: "failed",
          reason: t("publish.fail.compose", { error: errorText(err) }),
        });
      }
      done++;
    }
    return parts;
  };

  const files: string[] = [];
  let spooled = "";
  if (out.kind === "pdf" && out.pdf === "perSheet") {
    const folder = out.folder ?? listFolder(listPath!);
    const parts = await composeEach(planned);
    const names = perSheetFileNames(
      parts.map(({ p }) => ({ drawingName: baseName(p.entry.drawing), sheetName: p.entry.sheet })),
    );
    for (const [k, { p, bytes }] of parts.entries()) {
      const file = joinPath(folder, names[k]!);
      try {
        await io.writeFile(file, bytes);
        files.push(file);
        results.push({ index: p.index, drawing: p.entry.drawing, sheet: p.entry.sheet, status: "plotted", file });
      } catch (err) {
        results.push({
          index: p.index,
          drawing: p.entry.drawing,
          sheet: p.entry.sheet,
          status: "failed",
          reason: t("publish.fail.write", { path: file, error: errorText(err) }),
        });
      }
    }
  } else {
    // Combined PDF or printer: ONE file in list order. A run composes together
    // and is retried sheet by sheet only if it throws, so one bad sheet costs
    // that sheet and not its neighbours.
    const parts: { run: Planned[]; bytes: Uint8Array }[] = [];
    for (const run of runsOf(planned)) {
      options.onProgress?.({ done, total, sheet: run[0]!.entry.sheet });
      try {
        const r = await compose(run);
        for (const d of r.degraded) note(d, "composer");
        parts.push({ run, bytes: r.bytes });
        done += run.length;
      } catch {
        for (const { p, bytes } of await composeEach(run)) parts.push({ run: [p], bytes });
      }
    }
    const issued = parts.flatMap((part) => part.run);
    if (issued.length) {
      const bytes = await mergePdfs(parts.map((part) => part.bytes));
      const said = await deliver(list, listPath, issued, bytes, io);
      if (said.file) files.push(said.file);
      // ⚠ The spooler's own reply ("request id is Office-42") rides on the
      // summary: a drafter at the plotter can act on a request id.
      if (said.ok && said.message) spooled = said.message;
      for (const p of issued) {
        results.push(
          said.ok
            ? { index: p.index, drawing: p.entry.drawing, sheet: p.entry.sheet, status: "plotted", ...(said.file ? { file: said.file } : {}) }
            : { index: p.index, drawing: p.entry.drawing, sheet: p.entry.sheet, status: "failed", reason: said.message },
        );
      }
    }
  }
  options.onProgress?.({ done: total, total });

  results.sort((a, b) => a.index - b.index);
  const plotted = results.filter((r) => r.status === "plotted").length;
  const missed = results.filter((r) => r.status === "skipped" || r.status === "failed").length;
  const where =
    out.kind === "printer"
      ? io.canSpool()
        ? out.printer
        : t("publish.where.browserDialog")
      : out.pdf === "perSheet"
        ? (out.folder ?? (listPath ? listFolder(listPath) : ""))
        : (files[0] ?? "");
  // ⚠ NOTHING published is its own sentence, not "Published 0 sheets".
  const head = plotted
    ? out.kind === "printer"
      ? tPlural("publish.echo.sent", plotted, { name: list.name, where })
      : tPlural("publish.echo.wrote", plotted, { name: list.name, where })
    : t("publish.echo.none", { name: list.name });
  const message =
    head +
    (missed ? t("publish.echo.missedAppendix", { missed: tPlural("publish.count.missed", missed) }) : "") +
    (spooled ? t("publish.echo.spoolerAppendix", { reply: spooled }) : "");
  return { ok: plotted > 0, sheets: results, files, notes, message };
}

function refused(message: string): PublishResult {
  return { ok: false, sheets: [], files: [], notes: [], message };
}


/** Write the combined file, or stage and spool it. */
async function deliver(
  list: PublishList,
  listPath: string | null,
  issued: readonly Planned[],
  bytes: Uint8Array,
  io: PublishIo,
): Promise<{ ok: boolean; message: string; file?: string }> {
  const out = list.output;
  const fileName = safeFileName(list.name, t("publish.defaultName")) + ".pdf";
  if (out.kind === "pdf") {
    const file = out.path ?? joinPath(listFolder(listPath!), fileName);
    try {
      await io.writeFile(file, bytes);
      return { ok: true, message: "", file };
    } catch (err) {
      return { ok: false, message: t("publish.fail.write", { path: file, error: errorText(err) }) };
    }
  }
  /**
   * ⚠⚠ **A BROWSER prints through its own dialog** (decided 2026-10-06) — the
   * ONE combined PDF, exactly as PLOT's Print does there (`printPlot`). The
   * printer, copies and tray are that dialog's; the window says so, and the
   * line below says what happened, because a page cannot tell Print from
   * Cancel.
   */
  if (!io.canSpool()) {
    try {
      const how = await io.printInBrowser(bytes, fileName);
      const key =
        how === "dialog"
          ? "layout.plot.browserPrintDialog"
          : how === "tab"
            ? "layout.plot.browserPrintTab"
            : "layout.plot.browserPrintDownloaded";
      return { ok: true, message: t(key, { name: fileName }) };
    } catch (err) {
      return { ok: false, message: t("layout.plot.printError", { error: errorText(err) }) };
    }
  }
  try {
    const path = await io.stagingPath(fileName);
    await io.writeFile(path, bytes);
    const said = await io.spool(path, out.printer, {
      copies: Math.max(1, Math.round(out.copies)),
      collate: true,
      duplex: "none",
      // ⚠ GREY asks the driver only when EVERY sheet is grey: the request is
      // per JOB, and greying a colour sheet in the same stack would be a
      // different plot from the one its own setup describes.
      grayscale: issued.every((p) => p.plan.options.ink === "gray"),
      // ⚠ `printPlot`'s 1:1 promise: the page IS the paper, never scaled again.
      scaling: "none",
      ...(out.tray ? { input_slot: out.tray } : {}),
      job_name: list.name,
    });
    if (!said.ok) return { ok: false, message: t("layout.plot.printFailedStaged", { reason: said.message, path }) };
    return { ok: true, message: said.message };
  } catch (err) {
    return { ok: false, message: t("layout.plot.printError", { error: errorText(err) }) };
  }
}
