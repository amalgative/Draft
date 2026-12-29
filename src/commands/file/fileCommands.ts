import { t, tPlural } from "../../i18n/t";
import { SAVE_FORMATS, saveFormatFor } from "./saveFormats";
import { rememberRecent } from "./recentFiles";
import {
  ambdRead,
  ambdWrite,
  amdrAppendVersions,
  amdrDeliver,
  amdrRead,
  amdrReadVersions,
  amdrWrite,
  canonicalPath,
  pickDrawings,
  pickSaveAs,
  pickSaveFormats,
  readFileBytes,
} from "../../ipc/commands";
import { SYSTEM_EXTENSION, systemCounts } from "../../engine/system/systemDefinition";
import { AmdrFormatError, describeDropped, deserialize, serialize, amdrJson } from "../../io/amdr";
import { importFormatFor } from "./importFormats";
import { tableRowOf, type VersionLog } from "../../engine/version/versionLog";
import type { Drawing } from "../../engine/scene/drawing";
import { bus } from "../../ipc/bus";
import { openingFor } from "../../engine/viewport/openingView";
import { isHandlePath } from "../../ipc/browserHandles";
import { useSettingsStore } from "../../state/settingsStore";
import { collectDocumentStudios, restoreDocumentStudios } from "../../state/documentStudiosPersistence";
import { currentChrome, currentLayout } from "../../state/layoutAccess";
import { resolveLayout } from "../../engine/workspace";
import { reloadAll } from "../xref/xrefCommands";
import type { CommandContext, CommandDef } from "../types";
import type { History } from "../../engine/commands/history";
import { historyFor } from "../../engine/commands/historyFor";
import {
  closeDocument,
  documentKindOf,
  documentLabel,
  documents,
  exportBaseName,
  fileLabel,
  newDocument,
  setActiveDocument,
  setDocumentMode,
  setPendingNewMode,
} from "../../state/documents";
import { defaultNewBimOptions } from "./newBimOptions";
import { hasNewBimServer, requestNewBim } from "../../ui/newBimRequest";
import { allowDiscard } from "./closeGuard";
import { idHoldingPath } from "./pathIdentity";
import {
  TEMPLATE_EXTENSION,
  isDwgTemplatePath,
} from "./templateCommands";
import { formatLabel, sniff } from "../../io/convert/sniff";
import {
  BIM_DOOR,
  OPEN_EXTENSIONS,
  SYSTEM_DOOR,
  convertsOnOpen,
  isBimPath,
  isSystemPath,
  opensDirectly,
  pathExtension,
  type OpenDoor,
  type OpenVerdict,
} from "./openFormats";
import { errorText } from "../errorText";
import { couldNotReadMessage } from "./readFailure";

/**
 * SAVE / SAVEAS / OPEN (spec.md §13).
 *
 * These sit in the registry like any other command, so `SAVE` typed at the
 * command line and Ctrl+S are the same code path.
 *
 * ⚠ **A note that outlived its subject, struck 2026-08-13.** This read *"OPEN
 * currently replaces the active drawing's contents in place rather than opening
 * a second tab … the shell only hosts one pane so far"*. The shell grew tabs on
 * 2026-08-12 and OPEN has minted a document ever since — the code fifty lines
 * below says so in its own heading. **Second stale REASON found in a comment on
 * one day**; `shareCommands.ts` justifies its one-session limit with the same
 * dead sentence. A doc sweep does not read code.
 */

/** The drawing's own format — not an export, and not in `SAVE_FORMATS`. */
const DRAWING_EXTENSION = "amdr";

/**
 * **The document's OWN format — what SAVE writes it as, chosen by its KIND.**
 *
 * ⚠ A `.amsys` system definition is the same container as a drawing (*System
 * Definition Spec* §2.1, *"same container discipline as `.amdr`"*), so the WRITE
 * is the same `saveTo`; only the name and the chooser row differ.
 */
export function ownFormat(drawing: Drawing): { extension: string; label: string } {
  if (documentKindOf(drawing) === "ambd") {
    return { extension: BIM_DOOR, label: t("fileDialog.format.ambd") };
  }
  return drawing.system
    ? { extension: SYSTEM_EXTENSION, label: t("fileDialog.format.amsys") }
    : { extension: DRAWING_EXTENSION, label: t("file.use.drawingFilter") };
}

/**
 * **Why this document may not be written to this path — or null.**
 *
 * ⛔⛔ **A file's NAME must say its KIND, in both directions.** A system written
 * under `.amdr` would open in every build as an ordinary drawing that happens to
 * carry a record — and a build that predates `.amsys` would save the record away
 * (`SYSTEM_SCHEMA_VERSION`); a drawing written under `.amsys` is a file that
 * claims to be something it is not, to Draft's OPEN and to Build's loader alike.
 *
 * ⚠ Only the two CROSSED cases are refused. A drawing saved under any other
 * name is still saved — renaming one has always been the drafter's business,
 * and `.amdr` is OPEN's fallback precisely so a renamed drawing still opens.
 *
 * ⚠ A pure predicate on `saveTo`'s path, so SAVE, SAVE AS and every future
 * caller of `saveTo` meet it — the ownership guard's reason for living where
 * the ownership is taken.
 */
export function saveKindProblem(drawing: Drawing, path: string): string | null {
  const isBim = documentKindOf(drawing) === "ambd";
  const namedBim = isBimPath(path);
  if (isBim && !namedBim) {
    return t("bim.refuse.saveNeedsAmbd", { path, extension: BIM_DOOR });
  }
  if (!isBim && namedBim) {
    return t("bim.refuse.drawingIsNotBim", { path, command: "NEWBIM" });
  }
  const named = isSystemPath(path);
  if (drawing.system && !named) {
    return t("system.refuse.saveNeedsAmsys", { path, extension: SYSTEM_EXTENSION });
  }
  if (!drawing.system && named) {
    return t("system.refuse.drawingIsNotASystem", { path, command: "NEWSYSTEM" });
  }
  return null;
}

/** Track last persisted version-chain watermarks per VersionLog + path so repeat saves skip re-serializing older deltas. */
const savedVersionWatermarks = new WeakMap<
  VersionLog,
  { readonly path: string; readonly watermarks: Map<string, number> }
>();

async function saveTo(path: string, ctx: Parameters<CommandDef["run"]>[0]): Promise<boolean> {
  const wrongKind = saveKindProblem(ctx.drawing, path);
  if (wrongKind) {
    ctx.echo(wrongKind, "error");
    return false;
  }
  try {
    if (documentKindOf(ctx.drawing) === "ambd") {
      const { serializeBimDocument } = await import("../../bim/loader");
      const json = serializeBimDocument(ctx.drawing, documentLabel(ctx.drawing));
      await ambdWrite(path, json);
      const previous = ctx.drawing.filePath;
      ctx.drawing.filePath = path;
      ctx.drawing.markSaved();
      void rememberRecent(path).catch(() => {});
      ctx.echo(t("file.echo.savedTo", { path }));
      if (previous && previous !== path && isHandlePath(previous) && isHandlePath(path)) {
        ctx.echo(t("file.echo.browserOldFileKept", { path: previous }));
      }
      return true;
    }
    // §11.7's per-drawing half: the drawing carries the arrangement it was
    // saved in, so reopening a site model brings back the four-up it was drawn
    // in rather than the flat-plan arrangement used somewhere else since.
    //
    // Written only when there IS one. A headless save — a test, an export —
    // has no shell and therefore no arrangement, and a drawing that was never
    // arranged should carry no field about arranging.
    const layout = currentLayout();
    const dto = serialize(
      ctx.drawing,
      useSettingsStore.getState().units,
      layout === null ? undefined : { layout, chrome: currentChrome() },
      collectDocumentStudios(ctx.drawing),
    );
    await amdrWrite(path, amdrJson(dto));
    /**
     * §18's version log, written APART from the drawing (`plan.md` 7.1b).
     *
     * ⚠ **A separate call, and it must stay one.** `amdrWrite` rewrites the
     * document blob and both indexed tables whole; the log is append-only and must
     * never be rewritten, because a whole-rewrite is one bug from a truncation and
     * what would be truncated is the drawing's history.
     *
     * ⚠ **The WHOLE log is sent every time, and that is deliberate rather than
     * lazy.** Both stores key on `seq` and ignore what they already hold, so this
     * is idempotent — and a client that tried to send only the tail would need to
     * track what the file knows, which is a second source of truth about the log's
     * length and the obvious place for an off-by-one to eat a step.
     */
    captureSnapshotIfDue(ctx);
    const cached = savedVersionWatermarks.get(ctx.versions);
    const versionPayload =
      cached && cached.path === path
        ? ctx.versions.serializeIncremental(cached.watermarks)
        : ctx.versions.serialize();
    await amdrAppendVersions(path, JSON.stringify(versionPayload));
    savedVersionWatermarks.set(ctx.versions, {
      path,
      watermarks: ctx.versions.persistedWatermarks(),
    });
    /**
     * ⚠⚠ **The file is complete only now** — in a browser this is the download
     * (WEB_SCOPE W2), and it must follow the log or the drafter is handed a
     * file with no history. Nothing on the desktop. BEFORE `markSaved`, so a
     * delivery that fails leaves the drawing unsaved.
     */
    const note = await amdrDeliver(path);
    const previous = ctx.drawing.filePath;
    ctx.drawing.filePath = path;
    ctx.drawing.markSaved();
    // ⚠ AFTER the write succeeded, never before: a list of drawings a drafter
    // "recently opened" that includes one the disk refused would send them back
    // to a file that is not there.
    void rememberRecent(path).catch(() => {});
    ctx.echo(t("file.echo.savedTo", { path }));
    if (note) ctx.echo(note);
    /**
     * ⚠⚠ **The browser cannot rename, and SAVE AS is where a drafter expects
     * one** (WEB_SCOPE W3). On the desktop SAVE AS leaves the old file too, but
     * the chooser beside it can rename or delete; a browser can do neither, so
     * the old file is NAMED as still being there, at the moment it was left.
     */
    if (previous && previous !== path && isHandlePath(previous) && isHandlePath(path)) {
      ctx.echo(t("file.echo.browserOldFileKept", { path: previous }));
    }
    return true;
  } catch (err) {
    ctx.echo(t("file.refuse.saveFailed", { error: errorText(err) }), "error");
    return false;
  }
}

/**
 * How many steps between snapshots (`plan.md` 7.1's SIZE escape hatch).
 *
 * ⚠ **A count of STEPS, not of saves.** A drafter who saves compulsively would
 * otherwise snapshot a drawing that has not changed, and one who saves rarely would
 * never snapshot at all — the cost and the benefit both track work done, not
 * keystrokes on Ctrl+S.
 */
export const SNAPSHOT_EVERY = 200;

/**
 * Capture the drawing's whole state if enough work has happened since the last one.
 *
 * ⚠ **The log cannot do this itself** — it is pure and never touches a `Drawing`,
 * which is what lets the merge engine be a function rather than a procedure. So the
 * state is assembled here, at the one place that has a drawing and is about to
 * write a file.
 *
 * ⚠ **Layers only among the name tables, matching what `RestoreCommand` can apply.**
 * A snapshot promising a style table that no restore path can put back would be a
 * state that reads whole and is not.
 */
function captureSnapshotIfDue(ctx: { drawing: Drawing; versions: VersionLog }): void {
  const at = ctx.versions.length;
  const last = ctx.versions.nearestSnapshot(at);
  if (last && at - last.at < SNAPSHOT_EVERY) return;
  if (!last && at < SNAPSHOT_EVERY) return;
  ctx.versions.addSnapshot({
    at,
    entities: [...ctx.drawing.all()].map((e) => ({ ...e })),
    tables: ctx.drawing.layers().map((l) => tableRowOf("layer", { ...l })),
  });
}

export const saveCommand: CommandDef = {
  id: "file.save",
  title: "Save",
  aliases: ["save", "qsave"],

  async run(ctx) {
    const existing = ctx.drawing.filePath;
    if (existing) {
      await saveTo(existing, ctx);
      return;
    }
    // No path yet — SAVE degrades to SAVEAS, as in other CAD programs. ⚠ In the
    // document's OWN format: a new system definition is offered `.amsys`, never
    // `.amdr`.
    const own = ownFormat(ctx.drawing);
    const path = await pickSaveAs(`${exportBaseName(ctx.drawing)}.${own.extension}`, own.label, own.extension);
    if (!path) {
      ctx.echo(t("file.echo.saveCancelled"));
      return;
    }
    await saveTo(path, ctx);
  },
};

export const saveAsCommand: CommandDef = {
  id: "file.saveAs",
  title: "Save As",
  aliases: ["saveas"],

  /**
   * ⚠⚠ **Save As offers EVERY format Draft can write, and dispatches on the one
   * chosen.** The request, and its reason: a new file type should not need a
   * new command and a new menu entry. `saveFormats.ts` is the list; adding a
   * writer there puts it in this dropdown with nothing else to change.
   *
   * ⚠ **`.amdr` is not one of the registry's entries and must not become one.**
   * Saving the drawing is not an export: it sets `filePath`, marks the drawing
   * saved and appends §18's version log, and an entry that only wrote bytes
   * would look like a save while quietly ceasing to record history. So the
   * drawing's own format is the DEFAULT and takes `saveTo`; anything else is
   * looked up.
   *
   * ⚠ **The per-format commands stay.** `DXFOUT`, `STLOUT` and `OBJOUT` are how
   * a drafter NAMES the action (§11.1), and they now run the same writers this
   * does, so the two routes cannot drift.
   */
  async run(ctx) {
    // ⚠ The FIRST row is the document's own format, by its kind — a system
    // definition's SAVE AS defaults to `.amsys`, and offers no `.amdr` row
    // because `saveKindProblem` would refuse it.
    const own = ownFormat(ctx.drawing);
    const formats = [
      { label: own.label, extensions: [own.extension] },
      ...SAVE_FORMATS.map((f) => ({ label: f.label, extensions: [f.extension] })),
    ];
    const path = await pickSaveFormats(`${exportBaseName(ctx.drawing)}.${own.extension}`, formats);
    if (!path) {
      ctx.echo(t("file.echo.saveCancelled"));
      return;
    }
    // ⚠ `pathExtension`, not a fourth hand-written parse — see its note for
    // what the three disagreeing copies did to a path with a dotted directory.
    const chosen = pathExtension(path);
    const format = saveFormatFor(chosen);
    if (format) {
      await format.write(ctx, path);
      return;
    }
    await saveTo(path, ctx);
  },
};

/**
 * A file a surface has already chosen — §3.4's noun-verb rule, and the same
 * shape `preselectBlock` and `preselectPickTarget` use.
 *
 * ⚠ The one caller is the start screen's recent list, which has already answered
 * "which file?" — raising the chooser over it would ask a question the drafter
 * just answered by clicking.
 *
 * ⚠ CONSUMED on read, so a click on a recent entry cannot fire on some unrelated
 * later `OPEN` typed at the prompt.
 */
let preselectedPath: string | null = null;

/**
 * ⚠ `null` DISARMS — a dropped `.amdr` (W3) arms this and must disarm it when
 * the session never started OPEN, as `preselectImportPath` does for IMPORT.
 */
export function preselectOpenPath(path: string | null): void {
  preselectedPath = path;
}

export const openCommand: CommandDef = {
  id: "file.open",
  title: "Open",
  aliases: ["open"],

  /**
   * ⚠⚠ **A NEW TAB, and the unsaved-changes refusal is GONE with it.** OPEN used
   * to `adoptFrom` the file into the open drawing, which is why it had to refuse
   * when there were unsaved changes — it was about to destroy them. Opening a
   * document destroys nothing.
   *
   * ⚠ **The blank `Drawing1` stays**, rather than being reused because it looks
   * untouched. Other CAD programs keep it too, and `spec.md`'s familiarity
   * principle is the tiebreaker: "sometimes opening replaces the current tab and
   * sometimes it does not" is a rule a drafter has to learn, and tidiness is not
   * worth it.
   *
   * ⚠⚠ **SEVERAL FILES AT ONCE, since 2026-08-13 (requested).** A tab per file, in the
   * order they were ticked. **The ask followed the day multi-document shipped**:
   * OPEN stopped replacing the drawing and started adding one, and "open these
   * three" is what a drafter then expects of a list they can already see.
   *
   * ⚠ **They are opened ONE AT A TIME, awaited.** Each read is IO and a `Promise.all`
   * would interleave three `adoptFrom`s against three fresh documents — which is
   * safe today only because each has its own `Drawing`, and is a race waiting for
   * the first piece of shared state. Sequential is also the only order in which
   * "the last one is the one you are looking at" is true.
   *
   * ⚠ **One failure does not stop the rest.** `openDrawingAt` reports on the
   * command line and answers false; a bad file in a selection of four must not
   * cost the other three.
   */
  async run(ctx) {
    const chosen = preselectedPath;
    preselectedPath = null;
    const paths = chosen ? [chosen] : await pickDrawings();
    if (!paths || paths.length === 0) return;
    let opened = 0;
    for (const path of paths) {
      // Named after its file from the start: it takes no `DrawingN` (DRIVE 10-19).
      const doc = newDocument(fileLabel(path));
      if (!doc) {
        ctx.echo(t("file.refuse.openNeedsWindow"), "error");
        return;
      }
      // ⚠ The ECHO stays `ctx`'s: the messages belong on the command line the
      // drafter typed into, not on the tab that has just appeared.
      const target = {
        drawing: doc.drawing,
        versions: doc.session.versions,
        history: historyFor(doc.drawing),
        echo: ctx.echo,
      };
      /**
       * ⚠⚠ **The BYTES get a say when the name did not.** See `doorForOpen`:
       * a `.bak` holding a DWG reaches the DWG door instead of `amdrRead`, and
       * a recognised format wearing the wrong name is refused BY NAME.
       */
      const routed = await doorForOpen(path, readFileBytes);
      /**
       * ⚠⚠ **TWO REFUSALS, EACH NAMING THE COMMAND THAT DOES THE JOB** — the
       * ruling, 2026-09-09. OPEN opens `.amdr`; a foreign format belongs to
       * IMPORT and a template to NEW FROM TEMPLATE.
       *
       * ⚠ **The refusal is the feature here, not the restriction.** Every door
       * this replaces was added as a repair to a drafter meeting SQLite's
       * `file is not a database` — Draft could read all of those files, and what
       * was missing was a sentence they could act on. These say the format, and
       * say which command reads it.
       *
       * ⚠ The blank document is closed either way, so a refusal never leaves an
       * empty tab behind claiming something opened.
       */
      if (routed.verdict.kind !== "open") {
        ctx.echo(
          routed.verdict.kind === "template"
            ? t("file.refuse.openIsATemplate", { path })
            : /**
               * ⚠⚠ **`openNeedsImport`, the key that was already here** — not a
               * second sentence saying the same thing. The two coexisted for one
               * commit, reached by two branches, and *a panel's label and its
               * command's title, each guarded for EXISTING and neither for
               * AGREEING* is how that ends. This one also takes `{command}`, so
               * the refusal names IMPORT by the name the drafter would type.
               */
              t("file.refuse.openNeedsImport", {
                path,
                format: routed.verdict.label,
                command: "IMPORT",
              }),
          "error",
        );
        allowDiscard(doc.drawing.id);
        closeDocument(doc.drawing.id);
        continue;
      }

      /**
       * ⚠⚠ **`routed` is forwarded WHOLE.** Nothing here unpacks it and builds a
       * new object, because that step is the one no test can reach — see
       * `OPEN_DOORS` for the day this cost.
       */
      const ok = await OPEN_DOORS[doorFor(path)](target, path, routed);
      if (ok) opened++;
      else {
        /**
         * ⚠⚠ **A FAILED open must not leave its empty tab behind** (reported
         * 2026-09-02: opening dev-preview.amdr the first time called it
         * Drawing2, and the second time named it correctly).
         *
         * The document is minted BEFORE the file is read — it has to be, because
         * `openDrawingAt` adopts into a drawing that must already exist — so a
         * read that fails left a blank `Drawing2` sitting in the strip under a
         * number nobody asked for. The refusal was printed and then contradicted
         * by a tab that looks like a drawing opened.
         *
         * ⚠ **This is only possible now that the window may be EMPTY** (§11.9).
         * Closing the document a failed open made would previously have refilled
         * the window with yet another blank drawing, which is why the tab was
         * left there instead — the old invariant made the honest thing
         * impossible.
         *
         * ⚠ `allowDiscard` first: `adoptFrom` can mark the drawing modified
         * before it hits whatever it could not read, and the unsaved-work guard
         * would then refuse to close a drawing whose contents are half a file.
         */
        allowDiscard(doc.drawing.id);
        closeDocument(doc.drawing.id);
      }
    }
    /**
     * ⚠ **Only for a BATCH.** One file already reports itself — "Opened … — 22
     * object(s)" — and a second line saying "1 drawing opened" after it is the
     * kind of noise that trains a drafter to stop reading the command line.
     * Several files produce several of those lines, and the count is what says
     * whether the selection arrived whole.
     */
    if (paths.length > 1) {
      ctx.echo(
        // ⚠ The SENTENCE was English even though the count inside it was keyed:
        // "of" and "opened." were written here. A translated fragment inside a
        // hardcoded frame is still a hardcoded sentence.
        t("file.echo.openedOfTotal", {
          opened,
          total: tPlural("count.drawings", paths.length),
        }),
        opened === paths.length ? "info" : "error",
      );
    }
  },
};

/**
 * Open a drawing whose path is already known.
 *
 * ⚠⚠ **This is OPEN's whole body, and asking WHICH file is the only part that
 * is not.** `VOPEN` knew the path — it had just read that file's versions off
 * disk to offer them — and could still only get a drawing open by running
 * `OPEN`, which asked for the file a second time. A drafter picked a drawing,
 * chose a version in it, and was then asked to find the same file again;
 * naming a different one earned "the version was for a different file".
 *
 * ⚠ **Extracted, not duplicated.** ONE reader opens drawings, which was always
 * the intent behind VOPEN calling OPEN — §18's log, §11.7's layout, the recent
 * list, the xref pass and both `bus` events happen here and nowhere else. A
 * second copy for callers that already know the path is the shape
 * `plotSheet.ts` exists to stop being repeated.
 *
 * ⚠ **The unsaved-work refusal stays with the COMMAND, not here.** It is a
 * question to the drafter about the document they are looking at, and a caller
 * that has already asked it must not ask twice.
 *
 * @returns whether the drawing was replaced — false on every refusal, so a
 * caller with more to do (VOPEN restores into it) can stop rather than act on
 * whatever is open now.
 */
export interface OpenTarget {
  readonly drawing: Drawing;
  readonly versions: VersionLog;
  readonly history: History;
  readonly echo: CommandContext["echo"];
}

/**
 * **What OPEN does with this path — the routing, as a value.**
 *
 * ⚠⚠ **Its own function so the decision can be TESTED without a window.** The
 * routing used to be a nested ternary inside `openCommand.run`, which needs a
 * document, a chooser and Tauri to reach — so nothing asserted that a `.dwt`
 * reached the door written for it. A test could confirm the extension was on
 * every list and still not notice the branch had been deleted, which is the
 * defect returning with the guards reading green.
 *
 * ⚠ `{ kind: "open" }` is the FALLBACK rather than a match, deliberately: a
 * drafter who renamed their drawing still gets it opened, and the two refusals
 * above it have already turned away everything Draft can name.
 */
export function verdictFor(path: string): OpenVerdict {
  /**
   * ⚠⚠ **TEMPLATES ARE ASKED FIRST, and the order is load-bearing.** A `.dwt`
   * IS a DWG, so the import question below would claim it and send an office
   * template to IMPORT — which then merged into the drawing already open. Asking the narrower
   * question first is what keeps *"start a new drawing from this"* distinct from
   * *"pour this into the one I have"*.
   */
  if (isDwgTemplatePath(path) || isAmdtPath(path)) return { kind: "template" };
  /**
   * ⚠⚠ **DERIVED, not a hand-written pair.** This read a hand-written
   * `isDxfPath`/`isDwgPath` pair for one commit, which is a second inventory of what OPEN turns
   * away — and *a rule derived from one inventory is blind to what no inventory
   * mentions* is the sentence at the top of `openFormats.ts`, earned by `.dwt`.
   * `openRefusesAsImportOnly` already derives from `IMPORT_FORMATS`, so a format
   * added there gets this refusal the day it lands.
   */
  /**
   * ⚠⚠ **ASKED BEFORE THE IMPORT QUESTION, and after the template one.** A
   * `.dwg` is importable too, so whichever is asked first wins — and a `.dwt` is
   * a DWG, so it must have been claimed by the template branch above before
   * either of these can see it. Three questions, one order, stated once.
   */
  const ext = pathExtension(path);
  if (convertsOnOpen(ext)) return { kind: "convert", label: ext.toUpperCase() };

  const foreign = openRefusesAsImportOnly(path);
  if (foreign) return { kind: "import", label: foreign };
  /**
   * ⚠ `.amdr` is the FALLBACK rather than a match, exactly as it was when this
   * returned a door: a drafter who renamed their drawing still gets it opened,
   * and `doorForOpen` asks the bytes before believing the name.
   */
  return { kind: "open" };
}

/**
 * Does this path name DRAFT'S OWN template?
 *
 * ⛔⛔ **Opening one used to REPLACE it.** `.amdt` reached `openDrawingAt` --
 * which reads it perfectly, because a template is the same format as a drawing
 * -- and that door sets `filePath` and calls `markSaved()`. So the office
 * template became the save target: on 2026-09-08 I opened a shipped
 * `Architectural (imperial).amdt` through File > Open, drew one line, pressed
 * SAVE, and got *"Enregistre dans .../probe-template.amdt"* with no prompt and a
 * changed `sha256`. **The drafter's drawing had replaced the template, silently.**
 *
 * ⚠⚠ `templateCommands.ts` states this hazard in its own words -- *"a template
 * that quietly became the save target would let a morning's work overwrite the
 * office's title block"* -- and guards it on the TEMPLATE door. Nothing guarded
 * the OPEN door, because nothing connected the two. It is worse than the `.dwt`
 * defect it was found beside: that one printed a bad sentence, this one
 * destroyed a file.
 */
const isAmdtPath = (path: string): boolean =>
  path.toLowerCase().endsWith(`.${TEMPLATE_EXTENSION}`);

/**
 * **The door, with the BYTES consulted when the NAME did not settle it.**
 *
 * ⛔⛔ **`.bak` is why this cannot be an extension rule.** The reference application
 * writes one on every save, recovering from one is routine and sometimes urgent,
 * and the corpus has three -- `X-TBLK-24x36.bak` and friends, all `AC1027`, all
 * real DWGs. They reached `amdrRead` and printed `file is not a database`: the
 * **fourth** instance of that sentence. But a `.bak` is a backup of *whatever*, so
 * no extension rule can be right about it -- a backup of a `.amdr` IS a `.amdr`.
 * **Only the contents can answer.** (The ruling, 2026-09-08.)
 *
 * ⚠⚠ The switch over `FormatId` is EXHAUSTIVE and has no `default`, so a format
 * added to `sniff` is a compile error here rather than a silent fall to
 * `amdrRead`. Same guard as `OpenDoor`'s switch, one layer down.
 *
 * ⚠ **`unknown` still tries `amdrRead`, deliberately.** `sniff` has no byte test
 * for Draft's own format, so a real `.amdr` comes back unknown -- and a drafter
 * who renamed their drawing must still get it opened. `unidentified` travels
 * with it so the failure can be phrased without quoting SQLite.
 */
export async function doorForOpen(
  path: string,
  readBytes: (p: string) => Promise<Uint8Array>,
): Promise<{ verdict: OpenVerdict; unidentified?: boolean }> {
  const named = verdictFor(path);
  // A name that decided is not second-guessed: only the fallback asks the bytes.
  // ⚠ `opensDirectly`, not `.amdr` by name: a `.amsys` is a door too, and its
  // bytes are the same SQLite `sniff` cannot name.
  if (named.kind !== "open" || opensDirectly(pathExtension(path))) return { verdict: named };

  let bytes: Uint8Array;
  try {
    bytes = await readBytes(path);
  } catch {
    // ⚠ Unreadable is not unidentifiable. Let the amdr door report the real IO
    // error -- permission, missing file -- rather than inventing a format one.
    return { verdict: { kind: "open" } };
  }

  const found = sniff(bytes, path);
  switch (found.format) {
    /**
     * ⚠⚠ **A DWG or a DXF wearing the wrong name is now an IMPORT refusal, not a
     * door.** Before 2026-09-09 these routed into OPEN and made a document; the
     * ruling is that OPEN opens `.amdr`, so what the bytes buy is a refusal that
     * NAMES the format rather than one that says "not a drawing" about a file
     * Draft can read perfectly.
     *
     * ⚠ Binary DXF is labelled DWG's way round no longer matters here — nothing
     * routes on it — so each is labelled as what it IS.
     */
    case "dwg":
      // ⚠ A DRAWING, whatever the name said — so the same door as a correctly
      // named one. This is what a `.bak` holding a DWG is FOR.
      return { verdict: { kind: "convert", label: formatLabel("dwg") } };
    case "dxf-binary":
      // ⚠ A DRAWING, whatever the name said — so the same door as a correctly
      // named one. This is what a `.bak` holding a DWG is FOR.
      return { verdict: { kind: "convert", label: formatLabel("dxf-binary") } };
    case "dxf":
      // ⚠ A DRAWING, whatever the name said — so the same door as a correctly
      // named one. This is what a `.bak` holding a DWG is FOR.
      return { verdict: { kind: "convert", label: formatLabel("dxf") } };
    case "amdr":
    // ⚠ Unreachable from the bytes — `sniff` names `amsys` only from a NAME, and
    // a `.amsys` name is a door `verdictFor` already answered — but a door all
    // the same, so the switch says so rather than calling it an import.
    case "amsys":
      return { verdict: { kind: "open" } };
    case "unknown":
      return { verdict: { kind: "open" }, unidentified: true };
    case "rvt":
    case "rfa":
    case "skp":
    case "ifc":
    case "ifczip":
    case "step":
    case "3dm":
    case "pdf":
    /**
     * ⚠ A `.ai` is artwork and not a drawing, so it lands where SVG does: an
     * IMPORT that names the format rather than an OPEN door. It reached this
     * switch as a compile error the moment `sniff` learned the format, which
     * is what this switch having no `default` is for.
     */
    case "ai":
    case "svg":
    case "stl":
    case "stl-binary":
    case "obj":
    case "gltf":
    case "glb":
    case "usd":
    case "fbx":
    case "ply":
    case "dwf":
    case "dwfx":
    case "iges":
    case "3mf":
    case "cfb":
    case "zip":
      return { verdict: { kind: "import", label: formatLabel(found.format) } };
  }
}

/**
 * The format's label when this path names something Draft can IMPORT but cannot
 * OPEN — `null` when OPEN should carry on.
 *
 * ⚠⚠ **Derived from `IMPORT_FORMATS`, not from a second list.** A hand-written
 * set of extensions here would be a second list to keep in step, and the whole
 * reason this defect existed is that nothing connected *what the chooser can
 * return* to *what OPEN routes*. Adding an import format now reaches this
 * automatically: it gets a refusal that names it, rather than SQLite's words.
 *
 * ⚠ `.dxf` and `.dwg` are import formats AND have OPEN doors, so they are asked
 * about first and never arrive here. `.dwt` is on NEITHER list — which is how it
 * survived this guard — so the doors are now named by `OPEN_EXTENSIONS`, the one
 * list the chooser's filters read too.
 */
export function openRefusesAsImportOnly(path: string): string | null {
  const ext = pathExtension(path);
  // ⚠ No extension is not "unimportable" — the BYTES get asked next, and a file
  // with no name to go on is exactly the case `doorForOpen` exists for.
  if (!ext || opensDirectly(ext)) return null;
  return importFormatFor(ext)?.label ?? null;
}








/**
 * **Draft's default sheet, removed when the FILE brought its own** — asked
 * 2026-09-09: why can a converted drawing not plot?
 *
 * ⛔⛔ **THIS IS WHY A CONVERTED DRAWING WOULD NOT PLOT, and nothing was broken
 * in the plot.** `createDrawing()` gives every new drawing an empty *"Sheet 1"*
 * at ARCH-D. A converted DWG then appends the file's OWN layouts after it — so
 * `6200-004 GUEST ROOM.dwg` arrived as **Model | Sheet 1 | Layout1**, and
 * `sheetToPlot` from model space took `layouts[0]`, *"the first is the honest
 * answer"*. The first was Draft's, and it was empty. (⚠ Since 2026-10-06 model
 * space plots the MODEL and `sheetToPlot` is gone; an empty starter sheet
 * beside the file's own is still noise in the tab strip, so it still goes.)
 *
 * ⚠⚠ **The drafter is then told the truth about the wrong sheet.** PLOT opened
 * on *"Sheet 1"* and reported *"Nothing on this sheet will plot — a layout needs
 * a viewport (MVIEW) or geometry of its own"*, which was exactly right about
 * Sheet 1 and said nothing about `Layout1`, **which has the viewport and plots
 * fine.** A correct warning about a sheet nobody asked for reads as the file
 * having arrived empty.
 *
 * ⚠ **Both conditions, and each one matters.** The sheet must be UNTOUCHED —
 * anything drawn on it is the drafter's, whoever put it there — and the file
 * must have brought a layout of its own, or a DWG with no paper space at all
 * would be left with nowhere to plot.
 *
 * ⚠ It is not a rename or a reorder: a drawing converted from a file is that
 * FILE's drawing, and Draft's starter sheet is an artefact of how it was opened.
 * *The same reasoning as `filePath` above — what Draft added on the way in is
 * not part of what the drafter opened.*
 */
function dropDraftsOwnEmptySheet(drawing: Drawing): void {
  const layouts = drawing.layouts();
  // ⚠ Nothing to choose between: one sheet is the only sheet, empty or not.
  if (layouts.length < 2) return;
  const starter = layouts[0]!;
  // ⚠ `.next().done` rather than a count: `all()` is an iterator, and asking
  // for one element is all this decision needs from a sheet of any size.
  if (!starter.space.all().next().done) return;
  drawing.deleteLayout(starter.id);
}

/**
 * **A drawing IMPORT just made is UNMODIFIED, UNOWNED, and carries no starter
 * sheet of Draft's.**
 *
 * ⚠⚠ **It was `markConverted`, called by OPEN's two convert doors, and those
 * doors are gone** — the ruling puts every lossy format behind IMPORT. The
 * three things it does are NOT about conversion, they are about **a drawing the
 * program made on the drafter's behalf**, and IMPORT makes one every time (2026-10-03)
 * exactly as those doors did. *Leaving it attached to the deleted doors would
 * have made the plot bug below reachable again through the new path.*
 *
 * ⛔⛔ **`markSaved()` IS THE CLOSE-A-DWG BUG** (reported 2026-09-09: a DWG
 * stayed open after the tab's X or the close command). The merge
 * runs through `history.execute`, so the drawing is DIRTY the instant it
 * appears — and `closeCommand` then asks *"Discard changes?"* with `<No>` as
 * the default, about work nobody did. The drafter presses Enter and the tab
 * stays. **Four of the five old doors omitted this; that omission WAS the bug**,
 * and it is why the door being deleted looked like a fix.
 *
 * ⚠⚠ **`filePath` stays NULL, which is the other one.** *Naming is not owning*:
 * the tab reads the file's name so the drafter knows what they are looking at,
 * and SAVE still asks where to put an `.amdr` — so Draft's own bytes can never
 * land under somebody's `.dwg`, and their file is never overwritten by ours.
 * ⚠ `ownsPath` is the belt to this brace: it answers for the SAVE side and this
 * for the OPEN side, and neither relies on the other being right.
 *
 * ⛔ **"The tab reads the file's name" was written here as a fact and was not
 * one** until 2026-10-03: nothing set it, so `documentLabel` fell through to
 * `DrawingN` (as reported). IMPORT now sets `displayName` AFTER this, from
 * the path — this function does not see the path, and a name set before the
 * read would be cleared by any `adoptFrom` inside it.
 */
export function markImported(ctx: OpenTarget): void {
  ctx.drawing.filePath = null;
  dropDraftsOwnEmptySheet(ctx.drawing);
  ctx.drawing.markSaved();
}
  
/**
 * What a door does: open `path` into `ctx`, having been told whatever the
 * ROUTING learned on the way.
 */
type Opener = (
  ctx: OpenTarget,
  path: string,
  routed?: { readonly unidentified?: boolean },
) => Promise<boolean>;

/**
 * **Every door, as a TABLE — so the last step of routing has nothing to get
 * wrong.**
 *
 * ⛔⛔ **This replaced a `switch` for one reason: the arm that mattered was
 * REBUILDING its argument.** It read
 * `openDrawingAt(target, path, { unidentified: routed.unidentified })` — a
 * transformation, in a line reachable only through a window, a chooser and
 * Tauri. Drop that third argument and an unidentifiable file silently returns to
 * SQLite's `file is not a database`, **with every test in this repository still
 * green**. That near miss appeared three times in one day in my own work
 * (`.dwt`'s routing, the failure sentence, and this), and twice I found it only
 * by mutating.
 *
 * ⚠⚠ **The repair is not a cleverer test, it is DELETING THE STEP.** `routed` is
 * forwarded whole, and `amdr` is `openDrawingAt` **itself** rather than a lambda
 * wrapping it — so `OPEN_DOORS.amdr === openDrawingAt` is assertable, and there
 * is no reconstruction between the router's answer and the door's argument for
 * anybody to omit.
 *
 * ⚠ `Record<OpenDoor, Opener>` keeps the guarantee the `switch` gave: a format
 * added to `OPEN_EXTENSIONS` with no door here is a **compile error**.
 *
 * ⛔⛔ **IT HAD ONE ROW from 2026-09-09 to 2026-10-02, and the shape was kept
 * anyway** — the ruling moved every lossy format to IMPORT. A `Record` over
 * one key looked like ceremony; it was the compile error that would say a format
 * added to `OPEN_EXTENSIONS` had no door, *and OPEN_EXTENSIONS is exactly the
 * list that grew wrong last time.* **The `.amsys` system definition is the
 * second row, and that compile error is how this table learned of it.**
 *
 * ⚠ The wrapping note that used to sit here named four doors that no longer
 * exist. **A comment describing a table is a claim about the table**, and it
 * outlived the thing it described by one commit.
 */
export const OPEN_DOORS: Record<OpenDoor, Opener> = {
  amdr: openDrawingAt,
  amsys: openDrawingAt,
  ambd: openBimAt,
};

/**
 * **Which door a path goes through, once OPEN has decided to open it.**
 *
 * ⚠ `.amdr` is the FALLBACK, for `verdictFor`'s reason: a renamed drawing still
 * opens. Both doors are `openDrawingAt` today, so this cannot route wrongly —
 * it exists so that the day they differ, the routing is already a table lookup
 * the compiler holds to `OPEN_EXTENSIONS`.
 */
export function doorFor(path: string): OpenDoor {
  const ext = pathExtension(path);
  return (OPEN_EXTENSIONS as readonly string[]).includes(ext) ? (ext as OpenDoor) : "amdr";
}


/**
 * **Does opening this path make it the SAVE TARGET?**
 *
 * ⛔⛔ **A TEMPLATE NEVER DOES, from ANY door, and that is why this lives here
 * rather than only in the router.** The `.amdt` data loss happened because
 * `openDrawingAt` sets `filePath` and calls `markSaved()`, and a template
 * reached it. Fixing the ROUTE fixes today; a mutation proved it: rewriting
 * `openAmdtAt` to call `openDrawingAt` restored the overwrite and **no test
 * died**. The route was the only thing standing between a drafter and their
 * office template.
 *
 * ⚠⚠ So the invariant is enforced where the ownership is actually taken. Any
 * future caller of `openDrawingAt` — a recent-files entry, a restored session,
 * `VOPEN` — gets it for free, and the same mutation now changes nothing that
 * matters: the drawing opens, and SAVE still asks.
 *
 * ⚠ A pure predicate on purpose. `openDrawingAt` cannot be reached from `vitest`
 * (`amdrRead` returns null without Tauri), so an invariant left inline there
 * would be untestable — the same trap as the routing and the failure sentence.
 */
export function ownsPath(path: string): boolean {
  return !isAmdtPath(path) && !isDwgTemplatePath(path);
}

/**
 * **Does THIS OPEN make the file the save target?**
 *
 * ⛔⛔ **A document opened at a historical version must NOT own its path**
 * (decided 2026-09-10). `VOPEN` reads the file, then restores the drawing to an
 * older mark — so the tab holds a deliberately stale state while owning the
 * save target, and a plain `SAVE` silently reverts the file to it. With no
 * path, `SAVE` degrades to `SAVEAS` and asks where to put it, which is the
 * whole remedy: **the old state becomes a new file rather than an overwrite.**
 *
 * ⚠⚠ **TWO REASONS TO REFUSE OWNERSHIP, AND THEY ARE INDEPENDENT.** A template
 * never owns its path whatever door led there (`ownsPath`); a version-open never
 * owns its path whatever file it names. Kept as separate conditions because they
 * answer different questions — *is this file ownable* and *is this open an
 * ownership* — and a future change to either must not silently move the other.
 *
 * ⚠ **A pure predicate, for `ownsPath`'s reason one function up:**
 * `openDrawingAt` cannot be reached from `vitest` (`amdrRead` returns null
 * without Tauri), so an invariant written inline at the assignment would be
 * untestable — and this is a data-loss door.
 *
 * ⛔ **Not to be confused with tab adoption.** `VOPEN` still opens a SECOND tab
 * on a path another tab holds: showing one drawing at two versions side by side
 * is the command's entire purpose. **Ownership changed; adoption did not.**
 *
 * ⛔⛔ **A THIRD reason, independent of both (2026-10-02): the file's NAME must
 * say the KIND its CONTENT is** — `kindMatchesName`. A `.amsys` holding no
 * system record, or a system record under any other name, is OPENED (losing
 * nothing) and NOT owned, so SAVE asks where to put it in its own format and
 * `saveKindProblem` never has to refuse a SAVE the drafter cannot fix. ⚠
 * `isSystem` defaults to false, so every caller written before system
 * definitions existed keeps the answer it had for every name but `.amsys`.
 */
export function becomesSaveTarget(
  path: string,
  opts?: { atVersion?: boolean; isSystem?: boolean },
): boolean {
  return !opts?.atVersion && ownsPath(path) && kindMatchesName(path, opts?.isSystem ?? false);
}

/**
 * **Does the file's NAME say what its CONTENT is?** A system definition only
 * under `.amsys`; a drawing under anything BUT `.amsys` — a renamed drawing has
 * always been the drafter's business (`verdictFor`'s fallback).
 */
export function kindMatchesName(path: string, isSystem: boolean): boolean {
  return isSystem === isSystemPath(path);
}

/**
 * **What OPEN says about a SYSTEM DEFINITION — and about a name that lies.**
 *
 * ⚠⚠ **The command line is where §2's "what the app shows" begins**, because
 * the panel that lists parameters is §3.3's and is not built. So the open says
 * what the file IS: a system definition, its name, its opaque category, its
 * version and how much of §2.2 it holds. The tab says it too (`tabLabel`).
 *
 * ⚠ **An empty category is said, not refused** (§1: *"validated as non-empty"*
 * — and §13.1: a file opens). Draft never writes one; a file that has one came
 * from somewhere else, and Build will refuse it at load, naming itself.
 *
 * ⚠ The two NAME lines are why `becomesSaveTarget` refused to own the path: a
 * drafter told nothing would press SAVE and meet a chooser they did not expect.
 *
 * ⚠ A pure function of the drawing and the path, for `readFailureMessage`'s
 * reason below: `openDrawingAt` cannot be reached from `vitest`.
 */
export function systemOpenLines(drawing: Drawing, path: string): { text: string; kind: "info" | "error" }[] {
  const def = drawing.system;
  const named = isSystemPath(path);
  if (!def) {
    return named ? [{ text: t("system.echo.namedButNotASystem", { path }), kind: "error" }] : [];
  }
  const counts = systemCounts(def);
  const lines: { text: string; kind: "info" | "error" }[] = [
    {
      text: t("system.echo.opened", {
        name: def.meta.name,
        category: def.meta.category,
        version: def.meta.version,
        parameters: tPlural("system.count.parameters", counts.parameters),
      }),
      kind: "info",
    },
  ];
  if (!def.meta.category.trim()) {
    lines.push({ text: t("system.echo.noCategory", { name: def.meta.name, command: "SYSPROPS" }), kind: "error" });
  }
  if (!named) {
    lines.push({ text: t("system.echo.notNamedAmsys", { path, extension: SYSTEM_DOOR }), kind: "info" });
  }
  return lines;
}

/**
 * **The sentence for a read that failed — chosen by WHAT WE KNOW, as a value.**
 *
 * ⚠⚠ **Its own function so the choice is testable.** In `vitest` `hasTauri()` is
 * false, so `amdrRead` reads `localStorage` and returns null rather than
 * throwing: the `catch` that picks between these two is **unreachable from the
 * harness**. Left inline, nothing would assert that `unidentified` reaches a
 * different sentence — the same near miss as the `.dwt` routing, one file later.
 *
 * ⛔ `notADrawing` LEADS with what happened and keeps the platform's words in
 * brackets at the end. That ordering is the whole point: for a day the drafter's
 * entire error was `file is not a database`, SQLite's English, inside a
 * translated frame.
 */
export function readFailureMessage(path: string, error: unknown, unidentified?: boolean): string {
  return unidentified
    ? t("file.refuse.notADrawing", { path, error: errorText(error) })
    : couldNotReadMessage(path, error);
}

async function adoptDuplicateOpenTab(
  ctx: OpenTarget,
  path: string,
  atVersion?: boolean,
): Promise<boolean> {
  if (atVersion) return false;
  const open = documents().map((d) => ({ id: d.drawing.id, filePath: d.drawing.filePath }));
  const [targetCanonical, ...canonicals] = await Promise.all([
    canonicalPath(path),
    ...open.map((d) => (d.filePath ? canonicalPath(d.filePath) : Promise.resolve(null))),
  ]);
  const holding = idHoldingPath(
    path,
    open.map((d, i) => ({ ...d, canonical: canonicals[i] ?? null })),
    ctx.drawing.id,
    targetCanonical,
  );
  if (!holding) return false;
  setActiveDocument(holding);
  ctx.echo(t("file.echo.alreadyOpen", { path }));
  allowDiscard(ctx.drawing.id);
  closeDocument(ctx.drawing.id);
  return true;
}

export async function openBimAt(
  ctx: OpenTarget,
  path: string,
  opts?: { unidentified?: boolean; atVersion?: boolean },
): Promise<boolean> {
  if (await adoptDuplicateOpenTab(ctx, path, opts?.atVersion)) return true;
  let json: string | null;
  try {
    json = await ambdRead(path);
  } catch (err) {
    ctx.echo(readFailureMessage(path, err, opts?.unidentified), "error");
    return false;
  }
  if (!json) {
    ctx.echo(t("file.refuse.noSuchDrawing", { path }), "error");
    return false;
  }
  try {
    const { openBimDocumentInto } = await import("../../bim/loader");
    const { dropReport } = await openBimDocumentInto(ctx.drawing, json);
    ctx.drawing.filePath = becomesSaveTarget(path, { atVersion: opts?.atVersion }) ? path : null;
    ctx.drawing.markSaved();
    ctx.history.clear();
    setDocumentMode(ctx.drawing, "bim");
    void rememberRecent(path).catch(() => {});
    bus.emit("drawing:opened", { path, name: documentLabel(ctx.drawing) });
    ctx.echo(
      t("file.echo.opened", {
        path,
        objects: tPlural("count.objects", ctx.drawing.totalCount),
      }),
    );
    if (dropReport) ctx.echo(dropReport, "error");
    return true;
  } catch (err) {
    ctx.echo(errorText(err), "error");
    return false;
  }
}

export async function openDrawingAt(
  ctx: OpenTarget,
  path: string,
  /**
   * ⚠⚠ **`unidentified` means `sniff` matched NOTHING**, so a failure here is
   * "this is not a drawing" rather than "the drawing would not load" -- and the
   * two deserve different sentences. Without it every unreadable file was
   * described with SQLite's `file is not a database`, which is the whole family
   * of defects this session spent the day on. Default false: every existing
   * caller keeps the message it had.
   */
  opts?: {
    unidentified?: boolean;
    /**
     * ⚠⚠ **`VOPEN` opts OUT of tab adoption, and must.** Opening one file at two
     * different versions in two tabs is that command's entire purpose; adopting
     * the existing tab would delete the feature. Every other door wants
     * adoption, so the default is the safe one and the exception says so.
     *
     * ⛔⛔ **It also means this open does not OWN the path** — see
     * `becomesSaveTarget`. Asking the adoption question exposed a second
     * data-loss door: `VOPEN` left a tab holding a deliberately stale version
     * that owned the save target, so a plain `SAVE` silently reverted the file.
     * Ruled 2026-09-10 and fixed at the assignment site.
     *
     * ⚠⚠ **TWO RULINGS THAT SHARE A FLAG, AND THEY MUST NOT BE COLLAPSED.**
     * `atVersion` now says both *"do not adopt the existing tab"* and *"do not
     * take ownership"* — a second tab at a different version is still the point,
     * and only the ownership changed. A future edit that makes one imply the
     * other will be wrong in whichever direction it guesses.
     */
    atVersion?: boolean;
  },
): Promise<boolean> {
  /**
   * ⛔⛔ **ONE PATH, ONE TAB — and enforced HERE, where the ownership is taken,
   * for `ownsPath`'s reason one screen down.** The doors were enumerated first:
   * chooser, the recent list, the chooser's **"All files"** option, `VOPEN`, and
   * session restore — and **`openVersionCommand` and `reopenOnLaunch` never go
   * through `openCommand` at all**, so a guard on the command would have been
   * blind to a restored session, the one route that can *recreate* the collision
   * from a previous run. ⚠ There was no drag-and-drop or argv door when that was
   * checked. **There is an argv door since 2026-10-19** — a double-click, Open
   * With, a second launch (`launchFiles.ts`) — and it goes through `openCommand`,
   * pre-chosen, so it reaches this guard like the chooser does. The browser
   * build's drop (W3) does the same.
   *
   * ⚠⚠ **It closes the blank document the CALLER minted.** Every caller mints one
   * before the read, because this function adopts into a drawing that must
   * already exist — so on adoption every caller wants that tab gone, and the
   * disposal belongs with the decision rather than repeated in three places.
   * `allowDiscard` first, on the same reasoning as the failure path below.
   *
   * ⚠ **Returns TRUE, because the drafter's request was satisfied.** Returning
   * false would have been simpler and would have made a batch of three files
   * containing one already-open drawing report *"Opened 2 of 3"* **in the error
   * colour** — a success reported as a failure.
   *
   * ⚠ The tab switch is itself visible, which is the honest answer to *"a
   * refusal must appear where the gesture happened"*: the tab strip and the
   * canvas both change. There is no toast surface in this product to say more,
   * and adding one is a new UI under freeze.
   */
  if (await adoptDuplicateOpenTab(ctx, path, opts?.atVersion)) return true;
  let json: string | null;
  try {
    json = await amdrRead(path);
  } catch (err) {
    ctx.echo(readFailureMessage(path, err, opts?.unidentified), "error");
    return false;
  }
  if (!json) {
    ctx.echo(t("file.refuse.noSuchDrawing", { path }), "error");
    return false;
  }

  {
    try {
      const {
        drawing: loaded,
        skipped,
        dropped,
        units,
        workspace,
        studios,
        rebuiltFillets,
        rebuiltProfileSolids,
        rebuiltRevolves,
      } = deserialize(JSON.parse(json), ctx.drawing.id);
      // Replace contents in place so existing views and the session keep their
      // reference to this Drawing instance.
      ctx.drawing.adoptFrom(loaded);
      if (studios !== undefined) {
        restoreDocumentStudios(ctx.drawing, studios);
      }
      /**
       * §18's log comes back with the drawing.
       *
       * ⚠ **REPLACES the session's log rather than merging into it** — a drawing
       * being opened brings its own history, and splicing it into whatever the
       * session held would join two drawings' records with an invisible seam.
       *
       * ⚠ **A read failure is not a load failure.** A drawing that predates the
       * version tables, or one whose log cannot be read, still opens — with no
       * history rather than no drawing. Losing the geometry to protect the record
       * would be the wrong way round.
       */
      try {
        const log = await amdrReadVersions(path);
        ctx.versions.hydrate(log ? JSON.parse(log) : { deltas: [], marks: [] });
      } catch {
        ctx.versions.hydrate({ deltas: [], marks: [] });
      }
      // The drawing's own units become current, so the readout and every prompt
      // speak the language this drawing was drawn in (§8.1).
      useSettingsStore.getState().setUnits(units);
      // ⚠⚠ `becomesSaveTarget`, not `path`: a template must never become the
      // save target whichever door led here, and a document opened AT A VERSION
      // must not own its path at all. See that predicate for both reasons and
      // for why the decision is not written inline.
      //
      // ⚠ `isSystem` from the CONTENT just adopted — the third reason not to own
      // a path is a name that says the wrong kind (`kindMatchesName`).
      const isSystem = ctx.drawing.system !== null;
      ctx.drawing.filePath = becomesSaveTarget(path, { atVersion: opts?.atVersion, isSystem }) ? path : null;
      /**
       * §8.2's FIELDS catch up here — **one of only two places allowed to do
       * this**, the other being `UPDATEFIELD`.
       *
       * ⚠ **AFTER `filePath`**, or a filename field re-evaluates against the
       * path of whatever was open before and renders the wrong name confidently.
       * ⚠ **BEFORE `markSaved()`**, so a drawing that was merely opened is not
       * left looking edited — the refresh is the file catching up to itself, not
       * a change the drafter made, and prompting to save it would be false.
       *
       * ⚠ `automaticOnly` is TRUE: the date does not move. A "drawn on" date
       * that re-dated itself every time the sheet was opened would tell the
       * recipient something untrue about when the work was done.
       */
      ctx.drawing.refreshAllFields(new Date(), true);
      ctx.drawing.markSaved();
      /**
       * ⚠⚠ **AFTER `markSaved`, and it leaves the drawing MODIFIED** — the one
       * thing an OPEN may do that the file does not already say. The reader
       * rebuilt filleted solids an earlier build saved out of place, so memory
       * and file now differ, and a save is what makes them agree. It was accepted
       * that a drawing opens "unsaved" (2026-10-03); the save prompts name the
       * reason (`unsavedBecause`) so it does not read as a defect.
       */
      ctx.drawing.noteRebuiltOnOpen(rebuiltFillets, rebuiltProfileSolids, rebuiltRevolves);
      // The loaded state is the new baseline; prior undo steps refer to geometry
      // that is no longer present.
      ctx.history.clear();
      /**
       * §11.7's resolution rule, finally used rather than only written: the
       * DRAWING wins, and an unusable layout falls through to the app default.
       *
       * Applied only when the winner is the drawing's own. When it is not, the
       * app default is already what is on screen, and re-applying it would mean
       * a `fromJSON` — the call that blanked the window once — for no visible
       * change at all.
       */
      const appDefault = useSettingsStore.getState().drafting.lastLayout;
      const chosen = resolveLayout(workspace?.layout, appDefault);
      if (chosen !== null && chosen !== appDefault) {
        bus.emit("workspace:apply", { layout: chosen, chrome: workspace?.chrome });
      }
      /**
       * §11.5's availability predicates re-read on this, and NOTHING EMITTED IT.
       * A drawing opened with sheets in it left PLOT greyed until the next
       * command happened to repaint — the event had a listener and no source,
       * which is the sixth time this project has found that shape and the first
       * time it was found by auditing rather than by tripping over it.
       */
      // The other half of the recent list: a drawing OPENED is the commonest
      // thing a drafter wants to come back to.
      void rememberRecent(path).catch(() => {});
      bus.emit("drawing:opened", { path, name: documentLabel(ctx.drawing) });
      /**
       * ⛔⛔ **NO `view:command extents` here any more** (decided 2026-10-02:
       * reopen the saved view). The pane frames an opened drawing itself —
       * `adoptFrom` above tells it to, and `openingFor` picks the saved view,
       * else the extents, else the origin. **An extents emitted here would land
       * AFTER that and throw the saved view away**, so the drafter would get
       * ZOOM Extents on every OPEN exactly as before. It also reached every
       * mounted pane, not only this document's.
       */
      ctx.echo(
        // `totalCount`, not `count`: this line describes the FILE, and `count`
        // is the active space's — which a drawing saved on a sheet restores as
        // that sheet, so it reported the title block and called it the drawing.
        t(skipped ? "file.echo.openedSkipped" : "file.echo.opened", {
          path,
          objects: tPlural("count.objects", ctx.drawing.totalCount),
          skipped,
        }),
      );
      // A SECOND line, and an ERROR rather than a note: the objects a drawing
      // lost are counted above, but a lost sheet or a lost named view is work
      // that will not come back by redrawing something. §13.1 lets the file open;
      // it does not let the loss be silent.
      const lost = describeDropped(dropped);
      if (lost) ctx.echo(t("file.echo.someDamaged", { path, lost }), "error");
      // A note, not an error: nothing was lost, and the drafter's one action is
      // to save — which the sentence says.
      if (rebuiltFillets) ctx.echo(tPlural("filletSolid.echo.rebuiltOnOpen", rebuiltFillets), "info");
      if (rebuiltProfileSolids) ctx.echo(tPlural("profileSolid.echo.rebuiltOnOpen", rebuiltProfileSolids), "info");
      if (rebuiltRevolves) ctx.echo(tPlural("revolve.echo.rebuiltOnOpen", rebuiltRevolves), "info");
      for (const line of systemOpenLines(ctx.drawing, path)) ctx.echo(line.text, line.kind);
      /**
       * §13.2 at the view, kept from the extents emit this replaced: when the
       * drawing opens on its EXTENTS, the objects too far out to be part of them
       * are named — the pane's ZOOM Extents said so, and OPEN used to reach it.
       * ⚠ Only for the fallback: a saved view is the drafter's own framing, and
       * says nothing about what the extents left out.
       */
      if (openingFor(ctx.drawing).kind === "extents") {
        const far = ctx.drawing.implausible().length;
        if (far) ctx.echo(tPlural("view.note.implausibleCoords", far), "info");
      }

      /**
       * §7.5's references are re-read AFTER the drawing is on screen, not
       * during the open — which is that section's "loading a large reference
       * must not freeze the UI" taken at its word.
       *
       * The host carries a cached copy of every reference (`amdr.ts`), so the
       * drawing is complete and drawable the moment it parses; this pass
       * replaces that copy with what is on disk now. Resolving first would make
       * every open as slow as the slowest file somebody else is still editing,
       * and would make a colleague's unplugged drive an unopenable drawing.
       *
       * DELIBERATELY not awaited: the command is finished, and everything below
       * happens while the drafter is already looking at their drawing.
       */
      /**
       * ⚠⚠ **THE `try/catch` BELOW DOES NOT COVER THIS, and it reads as though
       * it does.** The `catch` is lexically after these lines, so a reader sees
       * a guarded block — but this promise settles *after* the synchronous
       * `return true`, so it is outside the handler **in time rather than in
       * space**. A rejection here became an unhandled one, with the appearance
       * of protection. That is a worse artefact than no `try` at all.
       *
       * ⚠ Being DELIBERATE and DOCUMENTED did not save it: the comment above is
       * right that the command is finished and the work should not be awaited.
       * Not awaiting is a decision about *timing*; it says nothing about where
       * an error goes, and those were treated as one question.
       */
      void reloadAll(ctx.drawing)
        .then((said) => {
          for (const r of said) {
            ctx.echo(r.message, r.ok ? "info" : "error");
          }
          // A reload is not an EDIT. The file on disk already describes this
          // drawing, and leaving it marked modified would make the next OPEN
          // refuse — for work nobody did. Guarded on the undo stack still being
          // empty, so a drafter who started drawing during a slow load keeps
          // their unsaved state honest.
          //
          // ⚠ And not when OPEN rebuilt fillets: that IS a change to the bytes,
          // and clearing it here would hide the one reason to save.
          if (said.length && !ctx.history.canUndo() && !ctx.drawing.rebuiltOnOpen) ctx.drawing.markSaved();
        })
        .catch((err) => {
          // ⚠ FRAMED rather than echoed raw. It says only that the reload
          // failed: the §7.5 outcomes this module can identify — nested,
          // unresolved, not-a-reference — come back as results, and calling
          // this one of them would be a guess. What the key buys is a localised
          // sentence around a detail that cannot be localised.
          ctx.echo(t("xref.echo.reloadFailed", { error: errorText(err) }), "error");
        });
      return true;
    } catch (err) {
      const msg = err instanceof AmdrFormatError ? err.message : errorText(err);
      ctx.echo(msg, "error");
      return false;
    }
  }
}

export const newBimCommand: CommandDef = {
  id: "file.newBim",
  title: "New Building Model",
  aliases: ["newbim"],
  async run(ctx) {
    let options;
    if (hasNewBimServer()) {
      options = await requestNewBim();
      if (!options) {
        setPendingNewMode(null);
        return;
      }
    } else {
      const d = useSettingsStore.getState().drafting;
      options = defaultNewBimOptions(d.language, d.defaultUnitSystem);
    }
    const { initNewBimDocument } = await import("../../bim/loader");
    const doc = newDocument(options.projectName.trim() || undefined);
    if (!doc) {
      ctx.echo(t("file.refuse.openNeedsWindow"), "error");
      return;
    }
    await initNewBimDocument(doc.drawing, options);
    setDocumentMode(doc.drawing, "bim");
    ctx.echo(t("bim.echo.newModel"));
  },
};
