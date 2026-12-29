import { t } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import { registry } from "../registryCore";
import { bus } from "../../ipc/bus";
import {
  activeDocumentId,
  closeDocument,
  exportBaseName,
  fileLabel,
  newDocument,
  setActiveDocument,
} from "../../state/documents";
import { markImported } from "./fileCommands";
import { allowDiscard } from "./closeGuard";
import { commandTitle } from "../commandTitle";
import { historyFor } from "../../engine/commands/historyFor";
import { hasTauri, pickFileToRead, pickSaveFormats, readFileBytes } from "../../ipc/commands";
import { nativeFilesAvailable } from "../../ipc/browserHandles";
import { allImportExtensions, importFormatFor, type ImportFormat } from "./importFormats";
import { SAVE_FORMATS, saveFormatFor } from "./saveFormats";
import { pathExtension } from "./openFormats";
import { describeFile } from "./convertCommands";
import { preselectPlotPath } from "../layout/plotCommand";
import { PROFILE_EXPORT_ROW, PROFILE_SVG_ROW } from "../cam/profileOutCommand";
import { formatChosenFrom } from "../../ui/common/fileDialogChoice";
import { sniff, type FormatId, type Sniffed } from "../../io/convert/sniff";

/**
 * IMPORT and EXPORT — one door each, asking which format (spec.md §13.2, §16.16).
 *
 * The File menu had four entries where a drafter thinks of two: Import DXF,
 * Export DXF, Export STL, Export OBJ. Four becomes eight the moment `.3dm` and
 * the mesh formats land, and a File menu that is mostly file formats is one
 * nobody scans.
 *
 * **The prompt IS the dialog.** §10 makes the command line the primary
 * interface, so a format chooser is a keyword list — the same shape UNITS,
 * LAYER and VISUALSTYLE already use. A modal window would be a second kind of
 * question, reachable by mouse only, which is the defect Phase C's audit exists
 * to find.
 *
 * **They DELEGATE rather than reimplement.** Each runs the existing command with
 * the same context, so there is one DXF exporter and one place its lossy
 * reporting lives (§13.2). The alternative — a switch that duplicated each
 * writer's prompts — is the second-implementation defect this project keeps
 * recording, arriving through a convenience.
 */

/** Run another registered command inside this one, sharing the session. */
async function delegate(ctx: Parameters<CommandDef["run"]>[0], id: string): Promise<void> {
  const def = registry.get(id);
  if (!def) {
    ctx.echo(t("transfer.refuse.notBuilt", { id }), "error");
    return;
  }
  await def.run(ctx);
}

/**
 * **The IMPORT extension for what a file's BYTES are — `null` when Draft has no
 * importer for it.**
 *
 * ⚠⚠ Exhaustive over `FormatId` with no `default`, so a format added to `sniff`
 * is a compile error here rather than a silently unimportable file. **The twin
 * of `doorForOpen`'s switch in `fileCommands.ts`** — two mappings of the same
 * union to two different targets (OPEN's doors, IMPORT's formats), and the
 * compiler makes both answer when the union grows.
 *
 * ⚠ `dxf-binary` maps to the **DWG** importer, as OPEN routes it: that door's
 * `readDwgInto` reads a binary DXF with Draft's own binary reader
 * (`mergeDxfBytes`), and so does the DXF row.
 */
export function importExtensionFor(format: FormatId): string | null {
  switch (format) {
    case "dwg":
    case "dxf-binary":
      return "dwg";
    case "dxf":
      return "dxf";
    case "3dm":
      return "3dm";
    case "svg":
      return "svg";
    /**
     * ⚠⚠ **`"ai"`, NOT `"pdf"`, and the difference is the whole row.** An `.ai`
     * IS a PDF and `sniff` says as much — but routing it to a PDF importer
     * would lose its artwork layers and say nothing about the private artwork
     * that is most of the file. Draft also has no PDF importer to route to:
     * a `.pdf` is an underlay.
     */
    case "ai":
      return "ai";
    case "step":
      return "step";
    /**
     * ⚠⚠ **`"ifc"`, NOT `"step"`, though the two share a parser.** An IFC file
     * IS a part-21 file and `sniff` calls them equivalent for the purpose of
     * the misnaming report — but the STEP row reads solid bodies through the
     * kernel's geometry, and an IFC file has none of that shape. Routing here
     * would produce a body count of zero and no sentence about the building.
     *
     * ⛔ **`"ifczip"` stays `null`.** It is an IFC inside a ZIP container and
     * nothing on this path unzips; routing it to the IFC row would refuse it
     * with a message about part-21 syntax for a file whose first bytes are
     * `PK`. It keeps the identify-only answer it has always had.
     */
    case "ifc":
    case "ifczip":
      return format;
    /**
     * ⚠⚠ **BOTH STL ENCODINGS GO TO THE SAME ROW.** The STL row reads BYTES and
     * decides the encoding itself — so there is nothing to route around, and
     * one door reads both halves of the format.
     */
    case "stl":
    case "stl-binary":
      return "stl";
    case "obj":
      return "obj";
    case "ply":
      return "ply";
    case "gltf":
    case "glb":
      return "glb";
    case "usd":
      return "usda";
    case "fbx":
      return "fbx";
    case "dwf":
    case "dwfx":
      return "dwf";
    case "iges":
      return "igs";
    case "3mf":
      return "3mf";
    case "rvt":
    case "rfa":
    case "skp":
    case "pdf":
    case "amdr":
    case "amsys":
    case "cfb":
    case "zip":
    case "unknown":
      return null;
  }
}

/**
 * **The importer for what this file IS, whatever it is called.**
 *
 * ⛔⛔ **IMPORT used to refuse a file and then tell the drafter to run IMPORT.**
 * Driven on 2026-09-08 with a DXF named `.bak` — the reference application
 * writes a `.bak` on every save, so this is not a contrived name:
 *
 *     Aucun importateur pour ".bak". DXF, DWG et SVG sont construits ...
 *     dxf-wearing.bak : DXF (ASCII) (flux de codes de groupe DXF).
 *     Ce fichier peut etre importe -- lancez IMPORT ou DWGIN.
 *
 * **Following the third line returns to the first.** `describeFile` reads the
 * BYTES and was right; the refusal above it read the NAME and was wrong; and
 * nothing reconciled them. It was ruled that IMPORT gets the same content-based
 * fallback OPEN has (2026-09-08).
 *
 * ⚠ Returns the `Sniffed` alongside, so the caller can SAY what it decided
 * before acting on it — a file that imports as something other than its name
 * suggests must not do so silently.
 */
async function importerByContent(
  path: string,
): Promise<{ format: ImportFormat; identified: Sniffed } | undefined> {
  let bytes: Uint8Array;
  try {
    bytes = await readFileBytes(path);
  } catch {
    // ⚠ Unreadable is the refusal path's business: `describeFile` reports the
    // real IO error rather than this inventing "no importer".
    return undefined;
  }
  const identified = sniff(bytes, path);
  const extension = importExtensionFor(identified.format);
  const format = extension ? importFormatFor(extension) : undefined;
  return format ? { format, identified } : undefined;
}

/**
 * ⛔⛔ **WHAT AN IMPORT NEEDS BEFORE THE DRAFTER SEES IT — AND THE TWO HALVES
 * ANSWER DIFFERENT QUESTIONS.**
 *
 * ⚠⚠ **THE ZOOM IS HERE BECAUSE OF WHAT DRIVING THE BUILT APP SHOWED:** importing
 * `basement.dwg` at the start screen reported *"Imported 367 entities, 124 block
 * definitions, 2 sheets, 108 layers"* and drew **an empty canvas**. The geometry
 * was all there — `ZOOM E` brought it up at 0.16x — but a new drawing opens at
 * 40x and a building is nowhere near that. *A drafter who does not know to type
 * ZOOM EXTENTS sees an import that reported success and did nothing.*
 *
 * ⚠ **No test could have caught it and none did.** `importCreatesDrawing.test.ts`
 * asserts the entities arrive, the drawing is unmodified and unowned, and the
 * starter sheet is gone — all true, all passing, on a canvas showing nothing.
 * **The view is not part of the document**, so a suite that inspects the
 * document is looking in the wrong place by construction.
 *
 * ## ⛔⛔ `made` FIXED HALF OF IT, AND THE OTHER HALF SHIPPED — corrected 2026-09-10
 *
 * The first fix gated everything on `made`, and `made` asks **"did IMPORT create
 * this document"**. Driving the built app found the neighbour: **NEW, then
 * IMPORT** — a blank drawing the drafter just made — took none of it. Measured
 * rather than looked at: 94.37% background, 4.28% grid, the two axes, **zero
 * drawing ink** in 621x472 px, and `ZOOM E` then took the background to 84.65%
 * and the distinct colours from 188 to 2612. Byte-identical numbers for the DXF,
 * so it is the PATH and not the reader.
 *
 * ⚠⚠ **The zoom never wanted `made`. It wants "was there anything to look at
 * BEFORE this import".** A drawing with nothing in it has no view worth
 * preserving, and the drafter got the original defect verbatim on a route the
 * start screen leads to: its two buttons are *New drawing* and *Open a drawing*,
 * and OPEN no longer takes DWG.
 *
 * ⛔ **`markImported` KEEPS `made`, deliberately, and that is not an oversight.**
 * It clears the undo mark and drops Draft's starter sheet — both change the
 * DOCUMENT. On this path the drafter created the drawing themselves: its Sheet1
 * is theirs, and marking it saved would make their unsaved import discardable in
 * silence. **Only the view is safe to move on somebody else's document, because
 * a view is not part of it.**
 *
 * ⚠ Since 2026-10-03 the two halves have one caller each: IMPORT always mints
 * its drawing (`made` true, nothing to see before), and NEW-then-IMPORT is now
 * NEW-then-IMPORT INTO DRAWING (`made` false, the count decides).
 *
 * ⚠ Still guarded on `count` for the reason `zoomExtentsCommand` is: extents of
 * nothing is not a view, and IMPORT INTO DRAWING reaches here after a refusal.
 */
function settleImport(into: CommandContext, made: boolean, hadSomethingToSee: boolean): void {
  if (made) markImported(into);
  if (!hadSomethingToSee && into.drawing.count) bus.emit("view:command", "extents");
}

let preselectedImport: string | null = null;

/**
 * **IMPORT a file the drafter has already chosen** — a drop on the canvas (W1).
 *
 * ⚠⚠ **The same door, not a second importer.** A drop sets this and runs
 * `file.import`, so a dropped DWG opens in a NEW TAB named after it, zooms and
 * reports exactly as IMPORT does — the shape `preselectOpenPath` gives the start
 * screen's recent list. A drop handler that called the format rows itself would
 * be the second implementation this file's header warns against, arriving
 * through a convenience.
 *
 * ⚠ Consumed by the NEXT run and cleared first, so a cancelled or refused run
 * cannot leave it armed for a later IMPORT typed by hand — and `null` disarms it
 * for a run that never started (`fileDrop.ts`). ⚠ Only `file.import` reads it:
 * IMPORT INTO DRAWING always asks, because no drop is routed to it.
 */
export function preselectImportPath(path: string | null): void {
  preselectedImport = path;
}

/**
 * **Read `path` into `into`: by its extension, then by its BYTES, and failing
 * both, say what the file is and refuse it.** The one body IMPORT and IMPORT
 * INTO DRAWING share, so the two cannot come to disagree about what a file is.
 *
 * @returns `true` when anything LANDED. Every `false` has already been said.
 */
async function readImport(into: CommandContext, path: string): Promise<boolean> {
  const extension = pathExtension(path);
  const format = extension ? importFormatFor(extension) : undefined;
  if (format) return format.importFrom(into, path);

  /**
   * ⛔⛔ **THE BYTES GET A SAY, as they do on OPEN.** Without this, IMPORT
   * refused a DXF named `.bak` and then `describeFile` told the drafter to run
   * IMPORT — a loop, driven and quoted in `importerByContent`.
   *
   * ⚠ It says WHAT it decided before acting: importing a file as something its
   * name does not suggest is exactly the case that must not be silent. The
   * sentence is IDENTIFY's own, so there is one phrasing of "this file is X".
   */
  const byContent = await importerByContent(path);
  if (byContent) {
    into.echo(
      t("convert.identify.line", {
        name: path.split("/").pop() ?? path,
        format: byContent.identified.label,
        evidence: byContent.identified.evidence,
      }),
    );
    return byContent.format.importFrom(into, path);
  }

  /**
   * ⚠⚠ **A file with NO extension has nothing to name in a refusal.** This
   * used to print `path.slice(path.lastIndexOf(".") + 1)`, which for a name
   * without a dot is the ENTIRE PATH — *"no importer for
   * /home/me/Dev/drawing"* — and for `v1.2/plan` was `"2/plan"`. With one
   * correct parser the value is now `""`, and a sentence with a blank where
   * the format goes is no better than the wrong one. `describeFile` below
   * answers the real question anyway: it reads the BYTES and says what the
   * file actually is.
   */
  if (extension) into.echo(t("transfer.refuse.noImporter", { extension }), "error");
  // ⚠ The file they ALREADY chose, not a second prompt. Delegating to IDENTIFY
  // made the chooser reopen and ask the question they had just answered.
  await describeFile(into, path);
  return false;
}

export const importCommand: CommandDef = {
  id: "file.import",
  title: "Import",
  aliases: ["import"],

  /**
   * ⚠⚠ **ONE dialog listing every importable format, dispatching on what was
   * CHOSEN** — the mirror of what Save As does, and the same request behind it:
   * a new file type should not need a new command and a new menu entry.
   *
   * ⚠ **This replaces a keyword prompt, and the old argument for that prompt is
   * worth answering rather than ignoring.** It read "the prompt IS the dialog"
   * because §10 makes the command line primary and a modal is mouse-only. That
   * was right when picking a format meant a second window; it is not right now
   * that choosing the FILE already opens one. Asking "which format?" and then
   * "which file?" is two questions where the file answers both — and the format
   * row still lists them, so nothing became unnameable.
   *
   * ⚠ **An unrecognised extension falls through to IDENTIFY**, which describes
   * the file and refuses it with a reason (§13.2). That is what the old prompt's
   * `Identify` keyword was for, reached now by the door the drafter already
   * opened rather than by knowing to ask for it.
   */
  async run(ctx) {
    // ⚠ A file already chosen — dropped on the canvas — is not asked for again.
    const dropped = preselectedImport;
    preselectedImport = null;
    const path =
      dropped ?? (await pickFileToRead("Import", t("transfer.use.importableFiles"), allImportExtensions()));
    if (!path) return;

    /**
     * ⛔⛔ **IMPORT ALWAYS OPENS A NEW TAB, NAMED AFTER THE FILE** — decided
     * 2026-10-03: an imported drawing's tab should carry the name of the file,
     * and importing a second file after the first should open a new tab rather
     * than replace the first, so that several can be open at once. Merging into
     * the open drawing moved to its own command, IMPORT
     * INTO DRAWING (`importIntoCommand` below), which covers every format this
     * one does.
     *
     * ⚠⚠ **It used to mint a drawing only at the start screen** (ruled
     * 2026-09-09, when OPEN stopped taking foreign formats) and MERGE into
     * whatever was open otherwise — so a second DWG landed on top of the first,
     * in a tab still called `Drawing1`. *The start-screen half was the rule a
     * drafter met first, and it is the one that stayed.*
     *
     * ⚠⚠ **AFTER the chooser, deliberately.** A drawing minted before the
     * drafter has picked a file is one left behind when they press Cancel —
     * the empty-`DrawingN` shape `openCommand` was caught in on 2026-09-02 and
     * closes explicitly for exactly that reason.
     */
    const before = activeDocumentId();
    // Named after its file from the start: it takes no `DrawingN` (DRIVE 10-19).
    const doc = newDocument(fileLabel(path));
    if (!doc) {
      ctx.echo(t("file.refuse.openNeedsWindow"), "error");
      return;
    }
    // ⚠ The ECHO stays `ctx`'s — the messages belong on the command line the
    // drafter typed into, not on the tab that has just appeared. `openCommand`
    // builds its target the same way, in the same words.
    /**
     * ⛔⛔ **`nextId` IS REBOUND, and spreading `ctx` alone got it wrong.**
     * `CommandSession` builds it as `() => this.drawing.nextId()`, closed over
     * the drawing the session was constructed around — the one IMPORT was typed
     * into. Left spread, every entity of the imported file takes its id from a
     * sequence belonging to a different drawing, and the new drawing's own
     * counter never advances. *A test written for something else is what found
     * it: the fake context had no `nextId` at all and the merge threw.*
     *
     * ⚠ `versions` too, as `openCommand`'s target has it: the new tab's own log,
     * not the log of the tab IMPORT happened to be typed in.
     */
    const into = {
      ...ctx,
      drawing: doc.drawing,
      history: historyFor(doc.drawing),
      versions: doc.session.versions,
      nextId: () => doc.drawing.nextId(),
    } as typeof ctx;

    /**
     * ⛔⛔ **A REFUSED FILE LEAVES NO TAB** — `openCommand`'s rule, and for its
     * reason: an empty `DrawingN` sitting in the strip contradicts the refusal
     * printed above it. ⚠ Until 2026-10-03 this path left one, at the start
     * screen too: `markImported` ran on the empty drawing and the tab stayed.
     *
     * ⚠⚠ **In a `finally`, because a row can THROW rather than refuse.** The AI
     * row hands pdf.js a file that is not a PDF and pdf.js throws
     * `InvalidPDFException` (`importLanded.test.ts` pins it) — and a tab closed
     * only on `false` was left behind by every exception. The error still
     * propagates to the session, which reports it.
     *
     * ⚠ `allowDiscard` first, because a row can touch the drawing before it
     * refuses (the SVG row adds a text style), and the unsaved-work guard
     * would then refuse to close half a file. ⚠ And the drafter is put back
     * on the tab they were looking at — `closeDocument` alone activates
     * whichever neighbour is left, which is not always theirs.
     */
    let landed = false;
    try {
      landed = await readImport(into, path);
    } finally {
      if (!landed) {
        allowDiscard(doc.drawing.id);
        closeDocument(doc.drawing.id);
        if (before) setActiveDocument(before);
      }
    }
    if (!landed) return;
    // ⚠ The new drawing was empty, so there was nothing to look at before: the
    // view is sent to what arrived. See `settleImport`.
    settleImport(into, true, false);
    /**
     * ⛔⛔ **THE TAB READS THE FILE'S NAME** — the first half of the report.
     * `markImported` leaves `filePath` NULL on purpose (*naming is not owning*:
     * a SAVE must never write Draft's bytes under somebody's `.dwg`), and
     * `documentLabel` then fell through to the drawing's own `DrawingN`.
     * `displayName` is the field for exactly this — a document that knows what
     * it is without owning a path — so the tab, SAVE AS and EXPORT
     * (`exportBaseName`) all offer the file's name.
     *
     * ⚠ **Set LAST**, after the read: `adoptFrom` clears `displayName`, and NEW
     * FROM TEMPLATE learned the order the hard way (`templateCommands.ts`).
     */
    into.drawing.displayName = fileLabel(path);
  },
};

/**
 * **IMPORT INTO DRAWING — merge a file into the drawing you are looking at.**
 *
 * ⛔⛔ **This is what IMPORT did with a drawing open until 2026-10-03**, moved to
 * its own command by ruling: IMPORT always opens a new tab, and merging
 * is the other act, named. It covers every format IMPORT does, through the same
 * `readImport`, so the two cannot disagree about what a file is or what an
 * import reports. `DXFIN`, `DWGIN` and `SVGIN` were already merges of this kind,
 * one format each.
 *
 * ⚠ **This is the path where an incoming DXF GROUP can clash** with one the
 * drawing already has, and `mergeDxfResult` renames it and says so. IMPORT's
 * fresh tab has no groups for anything to clash with.
 *
 * ⚠⚠ **NOT on `SAFE_IDS`** (`withoutADrawing.ts`): it needs a drawing to merge
 * into, and at the start screen the only one is the shell nobody can see.
 * §11.9's gate refuses it there, exactly as it refuses `DXFIN`.
 */
export const importIntoCommand: CommandDef = {
  id: "file.importInto",
  title: "Import into Drawing",
  aliases: ["importinto"],

  async run(ctx) {
    const path = await pickFileToRead(
      commandTitle(importIntoCommand),
      t("transfer.use.importableFiles"),
      allImportExtensions(),
    );
    if (!path) return;

    /**
     * ⚠⚠ **TAKEN BEFORE THE MERGE, because after it every import has something
     * to see.** This is the question the zoom actually wants, and it is not the
     * one `made` answers — see `settleImport`. NEW then IMPORT INTO DRAWING
     * lands in an empty drawing, and that drafter still gets the view moved.
     */
    const hadSomethingToSee = ctx.drawing.count > 0;
    await readImport(ctx, path);
    /**
     * ⛔⛔ **`made` is FALSE here, always.** `markImported` clears the undo mark
     * and drops Draft's starter sheet, and doing either to somebody's live
     * drawing would be destroying their work rather than tidying ours.
     */
    settleImport(ctx, false, hadSomethingToSee);
  },
};

/**
 * **What EXPORT offers, and which command does each — ONE list, derived.**
 *
 * ⛔⛔ This was THREE hand-written inventories with nothing comparing them:
 * `SAVE_FORMATS`, a keyword list here, and a keyword-to-command map here. Adding
 * a writer meant remembering all three, and `SAVE_FORMATS` already disagreed
 * with this one about PDF with the reason recorded in only one place.
 *
 * ⚠ Now the formats come from `SAVE_FORMATS` — so a new writer appears in
 * EXPORT's prompt and routes to its typed command with nothing else to edit —
 * and **PDF is the one deliberate addition**, named here with its reason:
 * §13.1a's plot IS the PDF exporter, and giving a drafter a second way to make
 * one would be two implementations of the same act. That is also why it is NOT
 * in `SAVE_FORMATS`: a PDF needs a paper size and a scale, which the Save As
 * chooser cannot ask for.
 */
export const PDF_EXTENSION = "pdf";
/** ⚠ A canonical product token, bare, exactly as "DXF" is — not keyed. */
export const PDF_LABEL = "PDF";

export const EXPORT_TARGETS: Record<string, string> = {
  ...Object.fromEntries(SAVE_FORMATS.map((f) => [f.extension.toUpperCase(), f.command])),
  [PDF_LABEL]: "layout.plot",
};

/**
 * What the browser's EXPORT writes, and the typed name of every command that
 * writes one of the rows it could not offer — `SAVE_FORMATS` past its default,
 * the laser row, and PDF's plot, which is exactly the desktop dropdown.
 */
export function browserFormatNote(): { format: string; commands: string } {
  const ids = [...SAVE_FORMATS.slice(1).map((f) => f.command), PROFILE_EXPORT_ROW.command, EXPORT_TARGETS[PDF_LABEL]!];
  const commands = ids
    .map((id) => registry.get(id)?.aliases[0]?.toUpperCase())
    .filter((name): name is string => !!name)
    .join(", ");
  return { format: SAVE_FORMATS[0]!.label, commands };
}

export const exportCommand: CommandDef = {
  id: "file.export",
  title: "Export",
  aliases: ["export"],

  /**
   * ⛔⛔ **EXPORT OPENS THE DIALOG** (reported 2026-09-09 that export brought up
   * no dialog, and the ruling: *straight to a dialog with a format dropdown*).
   *
   * It asked at the command line — *"Export format [DXF/STL/OBJ/PDF]"* — and
   * then delegated to a typed command that opened a save dialog anyway. **So a
   * drafter answered a question the dialog was about to ask them again**, in a
   * different vocabulary, and the format dropdown that `SAVE AS` had been using
   * since it was built was the thing the prompt was standing in for.
   *
   * ⚠⚠ **The prompt is not kept as a fallback here, and that is deliberate.**
   * PLOT keeps its typed route because a macro replaying `PLOT` drives §10.4's
   * command line and would hang on a modal nothing types into. **The save
   * chooser is not that kind of modal** — it is the same native call `SAVE AS`
   * makes unconditionally, it returns a value, and §11.1 is satisfied by
   * `DXFOUT`, `STLOUT`, `OBJOUT` and `PLOT`, which are how a drafter NAMES each
   * of these acts and which this has always delegated to.
   *
   * ⚠ **PDF is the row that is not like the others**, and `EXPORT_TARGETS`
   * explains why: §13.1a's plot IS the PDF exporter, and a PDF needs a paper
   * size and a scale the save chooser cannot ask for. So the filename picked
   * here is carried INTO the plot dialog — which asks for paper and scale and
   * writes to the name the drafter gave. Without that they would meet a second
   * save dialog and *the name they typed is not the name they got*.
   */
  async run(ctx) {
    /**
     * ⚠⚠ **The laser row writes `.dxf`, as the DXF row does** — CAM_SCOPE §1's
     * ruling that profile export is reachable from EXPORT as well as by name. So
     * for that one row the EXTENSION cannot say which writer was meant, and the
     * chooser is asked which ROW it was accepted under instead
     * (`fileDialogChoice.ts`). Anything else — no row recorded, All files — is
     * dispatched by extension exactly as before, so a `.dxf` is the ordinary DXF
     * unless the drafter picked the laser row. It is not in `EXPORT_TARGETS`,
     * which is keyed by extension and so can hold only one DXF.
     */
    const profileRow = { label: PROFILE_EXPORT_ROW.label(), extensions: [PROFILE_EXPORT_ROW.extension] };
    const formats = [
      ...SAVE_FORMATS.map((f) => ({ label: f.label, extensions: [f.extension] })),
      profileRow,
      // CAM's SVG row — `.svg` has no other writer, so it is dispatched by extension.
      { label: PROFILE_SVG_ROW.label(), extensions: [PROFILE_SVG_ROW.extension] },
      // ⚠ From `EXPORT_TARGETS`' own deliberate addition, not a second literal.
      { label: PDF_LABEL, extensions: [PDF_EXTENSION] },
    ];
    const path = await pickSaveFormats(
      `${exportBaseName(ctx.drawing)}.${SAVE_FORMATS[0]!.extension}`,
      formats,
      // ⚠ ITS OWN TITLE. Shipped for one commit reading "Save Drawing As" — see
      // the note at `pickSaveFormats`' third parameter for what that costs.
      t("fileDialog.export.title"),
    );
    if (!path) {
      ctx.echo(t("file.echo.saveCancelled"));
      return;
    }
    /**
     * ⛔ **A BROWSER HAS NO DIALOG TO OFFER THE ROWS IN** (`pickSaveFormats`), so
     * it writes the DEFAULT row and the laser, DWG, STEP… rows were simply
     * absent — and nothing said so (0.6.4 drive test, 2026-09-23). One sentence
     * naming the commands that write the rest, derived from the same list the
     * desktop dropdown is built from, so a new writer joins it with nothing to
     * edit. Not a format chooser: the typed commands ARE §11.1's route.
     */
    if (!hasTauri() && !nativeFilesAvailable()) ctx.echo(t("export.echo.browserOneFormat", browserFormatNote()));
    // ⚠ `pathExtension`, the one parser — see its note for what the three
    // disagreeing hand-written copies did to a path with a dotted directory.
    const chosen = pathExtension(path);

    // ⚠ The row decides only while the name still ends in the row's extension:
    // the dialog respects a DIFFERENT extension typed on purpose, and so does this.
    if (formatChosenFrom(formats) === profileRow && chosen === PROFILE_EXPORT_ROW.extension) {
      await PROFILE_EXPORT_ROW.write(ctx, path);
      return;
    }
    if (chosen === PROFILE_SVG_ROW.extension) {
      await PROFILE_SVG_ROW.write(ctx, path);
      return;
    }

    /**
     * ⚠⚠ **PDF goes to the PLOT, carrying the path.** `layout.plot` is
     * `EXPORT_TARGETS.PDF` and that mapping is gated, so this branch cannot
     * drift from the table without `exportInventory.test.ts` failing.
     */
    if (chosen === PDF_EXTENSION) {
      preselectPlotPath(path);
      await delegate(ctx, EXPORT_TARGETS.PDF!);
      return;
    }

    const format = saveFormatFor(chosen);
    if (!format) {
      // ⚠ The extension the drafter actually ended up with, upper-cased as the
      // sentence's `{which}` expects — not the raw path, which is the shape
      // IMPORT was caught printing where a format name belongs.
      ctx.echo(t("transfer.refuse.noExporter", { which: chosen.toUpperCase() || path }), "error");
      return;
    }
    await format.write(ctx, path);
  },
};
