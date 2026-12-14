import { t, tPlural } from "../../i18n/t";
import { amdrDeliver, amdrRead, amdrWrite, pickFileToRead, pickSaveAs } from "../../ipc/commands";
import { resolveTemplatesFolder } from "./ensureShippedTemplates";
import { deserialize, serialize, amdrJson } from "../../io/amdr";
import { precisionDefaults, useSettingsStore } from "../../state/settingsStore";
import { currentChrome, currentLayout } from "../../state/layoutAccess";
import { sizeStarterSheet, type Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import type { History } from "../../engine/commands/history";
import { closeDocument, exportBaseName, fileLabel, newDocument } from "../../state/documents";
import { allowDiscard } from "./closeGuard";
import { requestNewFile } from "../../ui/newFileRequest";
import {
  DEFAULT_BRANCH,
  branchFor,
  describeNewFile,
  newFileProblem,
  unitsFor,
} from "./newFileOptions";
import type { CommandDef } from "../types";
import { TEMPLATE_EXTENSIONS } from "./openFormats";
import { couldNotReadMessage } from "./readFailure";
import { bus } from "../../ipc/bus";
import { convertHost } from "../../io/convert/host";
import type { ConvertHost } from "../../io/convert/convert";
import { errorText } from "../errorText";


/**
 * Templates (`.amdt`) — a drawing to start FROM (`spec.md` §13).
 *
 * ⚠⚠ **A separate EXTENSION over the same format, not a second serializer.** A
 * template is a drawing: the same layers, styles, sheets, title block, units and
 * blocks, and anything that could read one but not the other would be a second
 * reader to keep in step with `amdr.ts` forever. What the extension buys is the
 * thing that was actually wanted — a template cannot be opened as a drawing by
 * accident, and a drawing cannot be started from by accident, because the two
 * choosers ask for different files.
 *
 * ⚠ **Starting from a template must NOT adopt its path.** That is the whole
 * difference between "open" and "start from": the new drawing has no file yet,
 * so the first Save asks where to put it. A template that quietly became the
 * save target would let a morning's work overwrite the office's title block.
 */
export const TEMPLATE_EXTENSION = "amdt";

/**
 * **A DWG template — the conventional `.dwt`, which is a DWG with a different
 * name on it.** Byte-for-byte a DWG (`Amalagtive_template.dwt` opens `AC1032`, the
 * same R2018 signature `basement.dwg` carries); only the extension says *template*.
 *
 * ⛔⛔ **Found by opening one in the shipped app on 2026-09-08:** *"Impossible de
 * lire …/Amalagtive_template.dwt : file is not a database"* — SQLite's English
 * inside a French sentence. **The third instance of one defect.** `.dxf` and
 * `.dwg` were cut doors that morning and `openRefusesAsImportOnly` was written
 * to catch the rest by DERIVING from `IMPORT_FORMATS`; `.dwt` is in no import
 * format either, so it fell straight through the derivation and reached
 * `amdrRead` exactly as the other two had. **A rule derived from one list is
 * blind to what is on no list at all.**
 */
export const DWG_TEMPLATE_EXTENSION = "dwt";

/** Does this path name a DWG template? */
export const isDwgTemplatePath = (path: string): boolean =>
  path.toLowerCase().endsWith(`.${DWG_TEMPLATE_EXTENSION}`);

/**
 * **What makes a loaded drawing a drawing STARTED FROM something, rather than
 * that something opened.** Both template doors end here so the two cannot come
 * to disagree about what "start from" means.
 *
 * ⚠ **`filePath` is cleared EXPLICITLY**, not merely left alone: the drawing may
 * already have one, and starting from a template with a stale path pointing at
 * the previous drawing would let a morning's work overwrite the office's title
 * block. **This is the whole difference between "open" and "start from".**
 *
 * §8.2's FIELDS then catch up, for the reason OPEN does — **and this seam is
 * arguably worse than OPEN's.**
 *
 * ⚠⚠ A template is used repeatedly and by people who did not author it, so a
 * filename field left holding the TEMPLATE's own name would propagate into every
 * drawing started from it **and look deliberate**. After the refresh it reads
 * `####` — unresolved, because a drawing that has never been saved genuinely has
 * no filename — which is a visible marker a drafter can act on rather than a
 * confident wrong name.
 *
 * ⚠ AFTER `filePath = null`, so the field resolves against this drawing's absent
 * path and not the template's. Same ordering rule as OPEN, opposite value.
 *
 * ⚠ `automaticOnly` is TRUE and the DATE therefore does not move: a template
 * carrying a date field is carrying the date its AUTHOR placed, and silently
 * re-dating it to today would be this command inventing a fact.
 *
 * ## ⚠⚠ THE NAME — the ruling of 2026-09-09: a new drawing is `DrawingN`
 *
 * **The two doors used to answer differently, and the asymmetry was a property
 * of the FORMATS rather than a decision anyone had made.** A `.amdt` is Draft's
 * own format, so `adoptFrom` carried its stored `name` along with its layers; a
 * `.dwt` arrives through the DWG importer, which carries no drawing name at
 * all, so it kept the `DrawingN` the document was created with. Both were
 * defensible and nobody had chosen.
 *
 * ⚠ Put to the owner as the question that settles both at once — *what should a
 * drawing started from a template be CALLED?* — and ruled **`DrawingN`, from
 * either door**. The reason is the one this function already exists for: a
 * drawing started from a template **is a new drawing**, it has no file, and a
 * tab reading `Architectural (imperial)` claims to BE the thing it was started
 * from. Three drawings started from one office template would have read
 * identically, which is the same objection that ruled OUT naming the `.dwt`
 * drawing after its file.
 *
 * ⚠⚠ **It changes `NEW FROM TEMPLATE`'s shipped behaviour**, and that was
 * stated when the ruling was asked for rather than discovered afterwards: a
 * `.amdt` stops inheriting. Nothing about OWNERSHIP moves — `ownsPath` already
 * refused both — so what changes is the word on the tab and nothing else.
 *
 * ⚠ `kept` is passed IN rather than read here, because by the time this runs
 * `adoptFrom` has already overwritten the name and the original is gone. The
 * caller holds it across the load; there is nowhere else it survives.
 */
export function detachFromTemplate(drawing: Drawing, kept?: string): void {
  drawing.filePath = null;
  if (kept !== undefined) drawing.name = kept;
  /**
   * ⛔ **A template starts a DRAWING, so a `.amsys` record it carries is
   * dropped.** SAVETEMPLATE refuses a system, but a template written elsewhere —
   * or a system renamed `.amdt` — would otherwise start a "drawing" that is a
   * second system under the FIRST one's id, and §2.3's whole point is that the
   * id is what a library references. ⚠ Only when there is one: `setSystem` is
   * an edit, and a template without a record must leave the drawing untouched.
   */
  if (drawing.system) drawing.setSystem(null);
  drawing.refreshAllFields(new Date(), true);
}

/**
 * Load a template into `drawing`, returning what could not be read.
 *
 * ⚠ **`filePath` is cleared explicitly**, not merely left alone: the drawing may
 * already have one, and starting from a template with a stale path pointing at
 * the previous drawing is the same overwrite by another door.
 */
export async function startFromTemplate(
  drawing: Drawing,
  path: string,
): Promise<{ ok: boolean; message: string }> {
  /**
   * ⚠ Captured BEFORE the load, because `adoptFrom` overwrites it with the
   * template's own stored name — see the ruling at `detachFromTemplate`.
   */
  const kept = drawing.name;
  let json: string | null;
  try {
    json = await amdrRead(path);
  } catch (err) {
    return { ok: false, message: couldNotReadMessage(path, err) };
  }
  if (!json) return { ok: false, message: t("template.refuse.noSuch", { path }) };

  try {
    const { drawing: loaded, units } = deserialize(JSON.parse(json), drawing.id);
    drawing.adoptFrom(loaded);
    useSettingsStore.getState().setUnits(units);
    // ⚠ No path, not saved, and its OWN name: this is a NEW drawing that
    // happens to start with somebody else's layers. `detachFromTemplate`
    // carries the reasoning, and is shared with the `.dwt` door so the two
    // cannot drift — including about what the drawing is called.
    detachFromTemplate(drawing, kept);
    return { ok: true, message: t("template.echo.startedFrom", { name: path.split("/").pop() ?? path }) };
  } catch (err) {
    return { ok: false, message: t("template.refuse.couldNotRead", { error: errorText(err) }) };
  }
}

/**
 * SAVETEMPLATE — write the current drawing as a template.
 *
 * ⚠ **It does NOT become the current file.** Saving a template is an export in
 * every way that matters: `filePath` is untouched, the drawing stays as
 * modified as it was, and §18's log is not appended — a template is a starting
 * point, not this drawing's history, and recording it as a save would make the
 * next ordinary Save write to the template instead.
 */
export const saveTemplateCommand: CommandDef = {
  id: "file.saveTemplate",
  title: "Save as Template",
  aliases: ["savetemplate", "templatesave"],

  async run(ctx) {
    /**
     * ⛔ **A system definition is not a template** (*System Definition Spec* §2).
     * A template STARTS A DRAWING (`detachFromTemplate` drops any record it
     * carries), so writing a system's record into one would be a file whose
     * whole content is thrown away by the only command that reads it. Refused
     * before the chooser, so the drafter is not asked where to put a file
     * that will not be written.
     */
    if (ctx.drawing.system) {
      ctx.echo(t("system.refuse.notATemplate", { command: "SAVE" }), "error");
      return;
    }
    const path = await pickSaveAs(
      `${exportBaseName(ctx.drawing)}.${TEMPLATE_EXTENSION}`,
      t("template.use.filter"),
      TEMPLATE_EXTENSION,
    );
    if (!path) {
      ctx.echo(t("template.echo.notSaved"));
      return;
    }
    try {
      const layout = currentLayout();
      const dto = serialize(
        ctx.drawing,
        useSettingsStore.getState().units,
        layout === null ? undefined : { layout, chrome: currentChrome() },
      );
      await amdrWrite(path, amdrJson(dto));
      // ⚠ In a browser the template leaves the tab here — written through the
      // handle the save picker gave (W3), else downloaded (W2); nothing on the desktop.
      await amdrDeliver(path);
    } catch (err) {
      ctx.echo(t("template.refuse.saveFailed", { error: errorText(err) }), "error");
      return;
    }
    ctx.echo(t("template.echo.savedTo", { path }));
  },
};

/**
 * TEMPLATE — start a new drawing from one, without the New File dialog.
 *
 * §11.1: the dialog is a door for somebody who does not know the name, and this
 * is the name. It refuses on unsaved changes for OPEN's reason — losing work
 * silently is unacceptable, and there is no modal to ask with yet.
 */
/**
 * Start a drawing from a **DWG** template (`.dwt`).
 *
 * ⚠⚠ **The READ is `readDwgInto`, identical to IMPORT's** — a `.dwt` IS a DWG,
 * and a second reader for it would be a second thing to keep in step. What
 * differs is entirely what happens AFTER, and it is exactly what `.amdt` does:
 * `detachFromTemplate`, so the two cannot come to disagree about what *"start
 * from"* means.
 *
 * ⚠⚠ **This used to be an OPEN door and moved here on the 2026-09-09
 * ruling.** OPEN reads `.amdr`; starting from a template makes a NEW drawing,
 * which is neither opening a drawing nor merging a foreign file into the one you
 * have. **It could not go to IMPORT**: IMPORT then merged into the CURRENT
 * drawing, so an office template would pour its layers into a drafter's work.
 * (Since 2026-10-03 IMPORT opens a new tab and IMPORT INTO DRAWING merges — a
 * template still belongs to neither: it must adopt no path and keep no name.)
 *
 * ⚠ **Extents, which `startFromTemplate` does NOT do — and the asymmetry is the
 * point.** A `.amdt` was authored in Draft, so its geometry is where Draft put
 * it. A DWG template comes from somewhere else, and `basement.dwg` proved a
 * DWG's geometry can sit far enough from the origin to arrive on a blank canvas
 * — which a drafter reads as *"it did not open"*.
 */
/**
 * **The three things starting from a template needs** — a drawing to fill, its
 * history, and somewhere to say what happened.
 *
 * ⚠⚠ **Narrowed from a whole `CommandContext` on purpose.** Taking the context
 * meant taking `ctx.drawing`, and on the start screen `ctx.drawing` is the
 * SHELL — which is how `TEMPLATE` came to load a template into a document the
 * drafter cannot draw in. An explicit target lets the caller hand over either
 * the context's drawing or a document it has just made, and makes which one
 * a decision rather than an accident.
 */
export interface TemplateTarget {
  readonly drawing: Drawing;
  readonly history: History;
  readonly echo: Parameters<CommandDef["run"]>[0]["echo"];
}

export async function startFromDwgTemplate(
  into: TemplateTarget,
  path: string,
  host?: ConvertHost,
): Promise<boolean> {
  // ⚠ No browser refusal (W1): a `.dwt` IS a DWG, and Draft's own reader runs
  // in a tab. `convertHost()` only reads.
  /**
   * ⚠ Captured for the same reason the `.amdt` door does it — see the ruling at
   * `detachFromTemplate`. Nothing on this path overwrites the name today, and
   * passing it anyway is what makes the two doors provably the same rather than
   * the same by accident.
   */
  const kept = into.drawing.name;
  const { readDwgInto } = await import("./readDwg");
  const ok = await readDwgInto(
    {
      drawing: into.drawing,
      history: into.history,
      echo: into.echo,
      nextId: () => into.drawing.nextId(),
    },
    path,
    host ?? convertHost(),
    { summary: false },
  );
  if (!ok) return false;
  detachFromTemplate(into.drawing, kept);
  bus.emit("view:command", "extents");
  into.echo(
    t("file.echo.startedFromTemplate", {
      name: path.split("/").pop() ?? path,
      objects: tPlural("count.objects", into.drawing.totalCount),
    }),
  );
  return true;
}

/**
 * **A new document for the template, always** — the ruling of 2026-09-10.
 *
 * ⛔⛔ **`TEMPLATE` opens a tab, like `NEW`.** It used to load into
 * `ctx.drawing`, and on the start screen `ctx.drawing` is the SHELL — so the
 * command reported *"Started from …"* and the drafter was left looking at *"No
 * drawing is open"* with nothing to draw in. **The start-screen no-op is not a
 * special case here; it is an instance of loading into whatever happened to be
 * current.** One path removes both.
 *
 * ⚠⚠ **This is why the unsaved-changes refusal is gone.** It existed only
 * because TEMPLATE overwrote the current tab; *a new tab destroys nothing* —
 * the same reasoning that removed it from `NEW` when multi-document landed.
 *
 * ⚠ `null` means headless — `newDocument` has no shell to hand a tab to — and
 * the caller says so rather than loading into nothing.
 *
 * ⚠ The ECHO stays the caller's: the message belongs on the command line the
 * drafter typed into, not on the tab that has just appeared.
 */
function templateTargetFor(ctx: Parameters<CommandDef["run"]>[0]): TemplateTarget | null {
  const doc = newDocument();
  if (!doc) return null;
  return { drawing: doc.drawing, history: historyFor(doc.drawing), echo: ctx.echo };
}

let preselectedTemplate: string | null = null;

/**
 * **A template the drafter has already chosen** — a `.amdt` double-clicked in
 * the file manager, or named on the command line (`launchFiles.ts`).
 *
 * ⚠ The shape `preselectOpenPath` and `preselectImportPath` have: consumed by
 * the NEXT run and cleared first, and `null` disarms it for a run that never
 * started, so a later NEW FROM TEMPLATE typed by hand gets its chooser.
 */
export function preselectTemplatePath(path: string | null): void {
  preselectedTemplate = path;
}

export const templateCommand: CommandDef = {
  id: "file.template",
  title: "New From Template",
  aliases: ["template", "newfromtemplate"],

  async run(ctx) {
    /**
     * ⚠⚠ **No unsaved-changes refusal.** It was here because TEMPLATE replaced
     * the drawing it was run on; since the ruling of 2026-09-10 it opens a
     * tab instead, and **a new tab destroys nothing** — the same removal `NEW`
     * had when multi-document landed. A drafter can start from a template
     * without saving what they are on.
     */
    const chosen = preselectedTemplate;
    preselectedTemplate = null;
    const path = chosen ?? await pickFileToRead(
      t("template.use.newFromDialogTitle"),
      t("template.use.filter"),
      /**
       * ⚠⚠ **BOTH template formats, from the ONE list both sides read.** This
       * offered `.amdt` alone until 2026-09-09; a `.dwt` was reachable only
       * through OPEN, which is the door that made an office template the SAVE
       * TARGET. Deriving the filter from `TEMPLATE_EXTENSIONS` is what stops the
       * chooser and the router drifting — the exact defect `OPEN_EXTENSIONS` was
       * created for, one command over.
       */
      [...TEMPLATE_EXTENSIONS],
      // ⚠ Opens where the templates ARE, not where the last drawing was. The
      // shipped set is written to this folder, so starting anywhere else shows
      // an empty list to a drafter who has never made a template — which reads
      // as "there are none" rather than "you are in the wrong folder".
      (await resolveTemplatesFolder()) ?? undefined,
    );
    if (!path) return;
    /**
     * ⚠ Routed by NAME, and a `.dwt` is asked for FIRST because it IS a DWG —
     * the same ordering `verdictFor` uses, for the same reason.
     */
    /**
     * ⛔⛔ **ON THE START SCREEN `ctx.drawing` IS THE SHELL, and loading a
     * template into it produced nothing a drafter could use.** The command
     * reported *"Started from …"*, the layer dropdown filled with the template's
     * layers because the chrome renders against the shell, and the tab strip
     * still said `Start` — then `LINE` answered *"Line needs a drawing"*.
     * **Success reported, nothing made**, on the first thing a new drafter does.
     *
     * ⚠⚠ **`withoutADrawing.ts` let it through on a claim.** `file.template` sits
     * in a list headed *"The commands that MAKE a drawing, plus leaving"* — and
     * it did not make one. The gate that exists to stop a command "drawing into
     * something nobody can see" waved this through on the strength of a sentence
     * about it. **The entry is now true.**
     *
     * ⚠ **Every case goes the same way now** — start screen, blank drawing,
     * dirty drawing. It was ruled that TEMPLATE opens a tab like `NEW`, so the
     * start-screen no-op stopped being a case to handle and became one more
     * drawing that is not the one the template belongs in.
     */
    const into = templateTargetFor(ctx);
    if (!into) {
      // Headless: no shell to hold a tab. `file.new`'s words, for its reason —
      // saying so beats half-opening something nothing can draw.
      ctx.echo(t("template.refuse.newNeedsWindow"), "error");
      return;
    }

    /**
     * ⛔⛔ **The tab is NAMED, and pinned, because it was losing its name to an
     * unrelated event.** A drawing started from a template showed the template's
     * name until **any other document was created**, at which point it silently
     * became `Drawing9`. Driven 2026-09-10, and the obvious wrong explanation
     * was ruled out first: `REDRAW` and `ZOOM E` leave it intact, so it is not a
     * stale repaint. **A document's displayed name changing because a different
     * document appeared is wrong whatever the right name is.**
     *
     * ⚠⚠ **`displayName`, the field `VOPEN` already uses** — `documentLabel`
     * reads the file's name first, then this, then the drawing's internal name.
     * A template-started drawing has no file, which is exactly the case that
     * field exists for, and pinning it answers the naming question the way it
     * was already ruled once: *it is called what it was started from, until it is
     * saved.*
     *
     * ⚠ **Set AFTER the load, not before.** `adoptFrom` clears `displayName` —
     * adopted contents are not the old tab's identity — so a name set first
     * would be wiped by the very thing it is describing.
     */
    /**
     * ⛔ **A template that does not load must not leave its empty tab behind** —
     * OPEN's rule (`openCommand`, reported 2026-09-02), which this command did
     * not share: a broken `.amdt` left a blank `Drawing3` in the strip under the
     * refusal. Found 2026-10-19, when a double-clicked template became a way in.
     * ⚠ `allowDiscard` first, as OPEN does: a half-read can mark it modified.
     */
    const discard = () => {
      allowDiscard(into.drawing.id);
      closeDocument(into.drawing.id);
    };
    if (isDwgTemplatePath(path)) {
      if (await startFromDwgTemplate(into, path)) into.drawing.displayName = fileLabel(path);
      else discard();
      return;
    }
    const outcome = await startFromTemplate(into.drawing, path);
    if (outcome.ok) into.drawing.displayName = fileLabel(path);
    else discard();
    ctx.echo(outcome.message, outcome.ok ? "info" : "error");
  },
};

/**
 * NEW — a drawing, set up before it exists (`spec.md` §13, §18).
 *
 * ⚠ **The window asks; this applies.** `requestNewFile` resolves null when no
 * surface is mounted, so a headless run cancels rather than hangs — the same
 * contract the file chooser makes.
 *
 * ⚠ **Order matters and is not arbitrary.** The template lands FIRST, because
 * adopting one replaces every table in the drawing and would discard a tag or a
 * branch set before it. Units follow, then §18.2's identity, then the mark —
 * which must be last, since a version names a state and the state is not
 * finished until everything else has been applied.
 */
export const newFileCommand: CommandDef = {
  id: "file.new",
  title: "New Drawing",
  aliases: ["new", "newfile"],

  async run(ctx) {
    const options = await requestNewFile();
    if (!options) return;

    const problem = newFileProblem(options);
    if (problem) {
      // ⚠ Checked again HERE, not only in the form. The window is one caller;
      // a macro replaying `NEW` is another, and a refusal that lives only in a
      // component is not a rule.
      ctx.echo(problem, "error");
      return;
    }

    /**
     * ⚠⚠ **A NEW DOCUMENT, not this one replaced** — the multi-document change.
     * NEW used to `adoptFrom` a blank drawing into the open one, which is why it
     * had to refuse when there were unsaved changes: it was about to destroy
     * them. A new tab destroys nothing, so **the refusal is gone** and a drafter
     * can start a second drawing without saving the first.
     *
     * ⚠ Everything below configures the NEW document — its drawing, its §18 log
     * — and not `ctx`'s, which still belongs to the tab the command was typed
     * on.
     */
    const doc = newDocument();
    if (!doc) {
      // Headless: no shell to hold a tab. Saying so beats half-opening something
      // nothing can draw.
      ctx.echo(t("template.refuse.newNeedsWindow"), "error");
      return;
    }
    const { drawing, session } = doc;

    if (options.templatePath) {
      const outcome = await startFromTemplate(drawing, options.templatePath);
      if (!outcome.ok) {
        ctx.echo(outcome.message, "error");
        return;
      }
    }

    /**
     * ⛔⛔ **A TEMPLATE'S UNITS WIN, AND THIS LINE USED TO THROW THEM AWAY.**
     *
     * `startFromTemplate` reads the template's own `UnitSettings` and applies
     * them, deliberately — and this ran two lines later, unconditionally, with
     * the DIALOG's dropdowns, which are **not** updated when a template is
     * chosen. So a drafter picking the shipped *Architectural (imperial)*
     * template got decimal inches: lengths read `14.5000` where the template
     * asked for `1'-2 1/2"`.
     *
     * ⚠⚠ **The other door was right the whole time.** `TEMPLATE`
     * (`file.template`) calls `startFromTemplate` and stops, so the units
     * survive there — *the same template, the same session, two doors, two
     * answers.* That is what made it certain rather than suspected.
     *
     * ⚠⚠ **AND THREE OF THE FOUR SHIPPED TEMPLATES CANNOT SEE IT.**
     * *Architectural (metric)*, *Engineering (imperial)* and *Engineering
     * (metric)* all store `lengthType: "decimal"` — identical to the dialog
     * default — so the clobber is invisible through them. Only *Architectural
     * (imperial)* distinguishes, and it is the one that happened to be opened.
     *
     * ⚠ **The dropdowns are therefore INERT when a template is chosen**, and
     * `describeNewFile` says so rather than naming units it will not apply. The
     * better answer is for the dialog to FOLLOW the template — the summary
     * would then be both truthful and specific — but that means reading the
     * `.amdt` when it is picked, which is a dialog change and new IO under a
     * freeze. **Recorded as the 1.1 shape, deliberately not taken here.**
     */
    if (!options.templatePath) {
      // ⚠ fix/106: and the drafter's own precision for this kind of drawing.
      useSettingsStore.getState().setUnits(unitsFor(options, precisionDefaults()));
      /**
       * ⛔⛔ **And the starter sheet follows them** (DRIVE nd1). The document
       * was made before this line, its Sheet 1 sized for the units the session
       * had then — so NEW in Millimeters from an inch session made a 36 × 24 mm
       * sheet, which PUBLISH wrote as a 102 × 68 pt page. A template's sheet is
       * the template's and `sizeStarterSheet` leaves it alone.
       */
      sizeStarterSheet(drawing, options.baseUnit);
    }
    if (options.authorTag) drawing.setAuthorTag(options.authorTag);

    session.versions.hydrate({ deltas: [], marks: [] });
    const branch = branchFor(options);
    if (branch !== DEFAULT_BRANCH) {
      // ⚠ A fork at position zero IS "start on this branch": the log has no
      // history yet, so there is nothing for the trunk to keep.
      session.versions.createBranch(branch, drawing.author);
      session.versions.checkout(branch);
    }
    if (options.firstVersion.trim()) {
      session.versions.mark(options.firstVersion.trim(), drawing.author);
    }

    historyFor(drawing).clear();
    drawing.markSaved();
    ctx.echo(t("newFile.echo.created", { description: describeNewFile(options) }));
  },
};
