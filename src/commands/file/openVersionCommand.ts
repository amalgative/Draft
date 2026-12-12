import { t } from "../../i18n/t";
import { RestoreCommand, currentTableRow } from "../../engine/commands/restoreCommand";
import { amdrVersionSummary, pickFileToRead } from "../../ipc/commands";
import { openDrawingAt } from "./fileCommands";
import { OPEN_EXTENSIONS } from "./openFormats";
import { historyFor } from "../../engine/commands/historyFor";
import { fileLabel, newDocument } from "../../state/documents";
import type { CommandDef } from "../types";

/**
 * VOPEN — open a drawing AT one of its versions or branches (`spec.md` §18).
 *
 * ⚠⚠ **A separate command rather than a picker inside the chooser, and the
 * reason is structural.** `ui/common/FileChooser` is portable — Editor and
 * Manage can take it — and "branch" is Draft's idea. A version list inside it
 * would couple the chooser to §18 permanently, which is exactly what
 * `portable.test.ts` exists to prevent. The chooser already shows WHAT a
 * drawing is at (its detail line); choosing WHICH state to open is Draft's
 * question and belongs to Draft.
 *
 * ⚠ **It delegates the OPEN rather than reimplementing it.** `openDrawingAt` —
 * OPEN's own body — reads the drawing, its §18 log, its units and its
 * workspace; a second reader here would drift from all of that. This runs the
 * real one, with the path it already has, and then restores.
 *
 * ⚠ **Restoring is an APPEND, not a rewind** (§18.1), and that is why opening at
 * an old version is safe: every version made afterwards still exists and can be
 * restored in turn. The drawing arrives at the state a drafter asked for with
 * its whole history intact behind it.
 */
export const openVersionCommand: CommandDef = {
  id: "file.openVersion",
  title: "Open at a Version",
  aliases: ["vopen", "openversion"],

  async run(ctx) {
    // ⚠ Every format OPEN opens, from OPEN's own list: a `.amsys` keeps §18's log
    // exactly as a drawing does, and a VOPEN that could not reach one would be a
    // door the list did not name (`openFormats.ts`).
    const path = await pickFileToRead(t("openVersion.use.dialogTitle"), t("fileDialog.format.draftDocuments"), [
      ...OPEN_EXTENSIONS,
    ]);
    if (!path) return;

    /**
     * ⚠ **Asked BEFORE the drawing is opened**, from the file itself. Opening
     * first and then asking would leave a drafter looking at the newest state
     * while being asked which one they wanted — and cancelling would have
     * already replaced their document.
     */
    let summary: Awaited<ReturnType<typeof amdrVersionSummary>>;
    try {
      summary = await amdrVersionSummary(path);
    } catch {
      summary = null;
    }
    if (!summary || !summary.marks.length) {
      ctx.echo(
        t("openVersion.refuse.noVersions"),
        "error",
      );
      return;
    }

    const newest = summary.marks[0][0];
    const res = await ctx.getString({
      prompt: t("openVersion.prompt.which", { newest }),
      defaultValue: newest,
    });
    if (res.kind !== "string") return;
    const wanted = res.value.trim().toLowerCase();
    const mark = summary.marks.find((m) => m[0].toLowerCase() === wanted);
    if (!mark) {
      ctx.echo(t("openVersion.refuse.noSuchVersion", { name: res.value.trim() }), "error");
      return;
    }

    /**
     * ⚠ **The path we already have, opened by the ONE reader that opens
     * drawings.** This used to run `OPEN`, which asked for the file a second
     * time — so a drafter picked a drawing, chose a version in it, and was then
     * asked to find the same file again. Sharing the body rather than the
     * command keeps §18's log, §11.7's layout and the recent list on one path
     * while dropping the question that had already been answered.
     */
    /**
     * ⚠⚠ **A NEW TAB, like OPEN — and its unsaved-changes refusal went with the
     * same reasoning.** Everything below restores into the DOCUMENT just opened,
     * not into `ctx`'s, which still belongs to the drawing the command was typed
     * on.
     */
    const doc = newDocument(fileLabel(path));
    if (!doc) {
      ctx.echo(t("file.refuse.openNeedsWindow"), "error");
      return;
    }
    const { drawing, session } = doc;
    const history = historyFor(drawing);
    /**
     * ⛔⛔ **`atVersion` opts OUT of one-path-one-tab, and this command is the
     * reason the flag exists.** Since 2026-09-10 a second OPEN of a path a tab
     * already holds switches to that tab instead of opening a second one —
     * because the second tab to SAVE silently destroyed the first one's saved
     * work. **Here that would be wrong: showing one drawing at two different
     * versions side by side is what `VOPEN` is FOR**, so adoption would delete
     * the feature rather than protect anything.
     *
     * ⚠ The ruling, relayed 2026-09-10: `VOPEN` must not adopt.
     */
    if (
      !(await openDrawingAt(
        { drawing, versions: session.versions, history, echo: ctx.echo },
        path,
        { atVersion: true },
      ))
    )
      return;

    /**
     * ⛔⛔ **IDENTITY, SINCE THIS DOCUMENT DELIBERATELY HAS NO FILE.** `atVersion`
     * stops it owning the path — owning it let a plain `SAVE` revert the file —
     * and without a `filePath` every surface that names a document fell back to
     * the drawing's internal name. The tab, the window title, the close guard
     * and **the quit guard's unsaved list** all read `Drawing5`, which is the
     * one thing a drafter about to lose work cannot act on.
     *
     * ⚠ **Set BEFORE the no-op branch below.** A version that restores nothing
     * still opened a second tab with no file, so it needs a name just as much;
     * putting this after the early return would leave exactly that case unnamed.
     *
     * ⚠ Two facts, because *which version of which drawing* is two questions —
     * and `fileLabel` rather than a fourth hand-written basename parse.
     */
    drawing.displayName = t("openVersion.label.document", {
      file: fileLabel(path),
      mark: mark[0],
    });

    const at = mark[1];
    const { before, after, tables, spaces } = session.versions.restoreTo(
      at,
      (id) => drawing.get(id),
      (kind, name) => currentTableRow(drawing, kind, name),
    );
    const tableWork = (tables?.before.length ?? 0) + (tables?.after.length ?? 0);
    if (!before.length && !after.length && tableWork === 0) {
      ctx.echo(t("openVersion.echo.alreadyThere", { mark: mark[0] }));
      return;
    }

    history.execute(
      new RestoreCommand(
        drawing,
        { before, after },
        { before: tables?.before ?? [], after: tables?.after ?? [] },
        t("openVersion.use.label", { mark: mark[0] }),
        spaces,
      ),
    );
    ctx.echo(
      t("openVersion.echo.newStep", { mark: mark[0] }),
    );
  },
};
