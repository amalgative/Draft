import { t, tPlural } from "../../i18n/t";
import { formatDateTime } from "../../i18n/t";
import type { CommandDef } from "../types";
import { errorText } from "../errorText";
import { RestoreCommand, currentTableRow } from "../../engine/commands/restoreCommand";
import { detail, drawDiff, summarise, tableDetail } from "./drawDiff";
import { authorSuffix } from "../../engine/version/versionLog";
import {
  GHOST_TOLERANCE,
  previewContext,
} from "../../engine/render/previewGeometry";
import { serialize } from "../../io/amdr";
import { putDraftCheckpoint } from "../../net/draftSpacesClient";
import { currentShare } from "./shareCommands";

/**
 * §18.1's four commands: name a point, list them, compare two, come back to one.
 *
 * ⚠⚠ **THIS FILE CONTRADICTED ITSELF FOR A WHILE — struck 2026-08-13.** The
 * header read *"the diff these print is a REPORT, and §18.1 says a diff is
 * DRAWN. That surface … is not built here … nothing pretends the drawn version
 * exists"* — **while line 3 imports `drawDiff` and `VDIFF` calls it on every
 * preview frame.** The drawn diff was built; the sentence above the import was
 * not edited when it landed.
 *
 * ✅ **Both halves exist now**: the ghost buffer draws the state AT THE VERSION
 * over the geometry as it is, and the report names what changed and where. The
 * report is not the fallback for a missing surface — it answers a different
 * question, "what changed", where the drawing answers "where".
 *
 * ⚠ **The worst shape a stale note takes**: not a doc disagreeing with code, but
 * a file disagreeing with ITSELF six lines apart, where any reader who scrolled
 * would have seen both. Three more like it were found the same day
 * (`historyFor.ts`, `arrayEditCommand.ts`, `shareCommands.ts`).
 */

export const versionCommand: CommandDef = {
  id: "version.mark",
  title: "Name a Version",
  aliases: ["version"],

  async run(ctx) {
    const name = await ctx.getString({
      prompt: t("version.prompt.name"),
      defaultValue: "Version",
    });
    if (name.kind !== "string") return;

    const mark = ctx.versions.mark(name.value.trim() || "Version", ctx.drawing.author);
    /**
     * ⚠ **The warning that used to be here is GONE, because it is no longer true.**
     * It read "versions last for this session only until the file format carries
     * them" — said once, at the moment it could mislead. 7.1b's `version_delta` and
     * `version_mark` tables now exist and SAVE writes them, so a version survives a
     * reopen and the sentence would now be the thing doing the misleading.
     *
     * ⚠ **It is not replaced by a promise of durability either.** A version is
     * saved when the DRAWING is saved, so the honest thing to say is the one that
     * changes what a drafter does: name it, then save.
     */
    ctx.echo(tPlural("version.echo.named", mark.at, { name: mark.name }));
  },
};

export const versionsCommand: CommandDef = {
  id: "version.list",
  title: "List Versions",
  aliases: ["versions"],

  async run(ctx) {
    const marks = ctx.versions.marks();
    if (!marks.length) {
      ctx.echo(t("version.echo.none"));
      return;
    }
    // Newest first, which is the order the History panel already uses.
    for (const m of [...marks].reverse()) {
      const when = formatDateTime(m.time, {});
      // ⚠ Same rule as VBRANCHES and `displayHandle`: this drawing's own tag is
      // eight characters that answer nothing on every row.
      const who = authorSuffix(m.author, ctx.drawing.author);
      ctx.echo(t("version.echo.row", { name: m.name, when, who, at: m.at }));
    }
  },
};

export const vdiffCommand: CommandDef = {
  id: "version.diff",
  title: "Compare Versions",
  aliases: ["vdiff"],

  async run(ctx) {
    const marks = ctx.versions.marks();
    if (!marks.length) {
      ctx.echo(t("version.refuse.noneToCompare"), "error");
      return;
    }
    // The default is the question actually being asked — "what have I done since
    // the last version" — so an empty Enter answers it.
    const which = await ctx.getString({
      prompt: t("version.prompt.compareWhich", { default: marks[marks.length - 1].name }),
      defaultValue: marks[marks.length - 1].name,
    });
    if (which.kind !== "string") return;

    const wanted = which.value.trim().toLowerCase();
    // The LAST match, because names are not unique (§18.1) and the newest one is
    // what a drafter means by a name they have used twice.
    const mark = [...marks].reverse().find((m) => m.name.toLowerCase() === wanted);
    if (!mark) {
      ctx.echo(t("version.refuse.noSuchVersion", { name: which.value.trim() }), "error");
      return;
    }

    const changes = [...ctx.versions.diff(mark.at).values()];
    /**
     * ⚠⚠ **The NAMED TABLES too, which VDIFF never read.** It folded the entity
     * half alone, so a layer frozen or a material recoloured since the version
     * answered "No changes." — while `VRESTORE` would put it back. Listed at once
     * rather than behind `List`: a table row has no geometry to ghost, so its
     * line is the whole answer (`tableDetail`).
     */
    const tableChanges = [...ctx.versions.tableDiff(mark.at).values()];
    ctx.echo(
      t("version.echo.since", {
        name: mark.name,
        summary: summarise(changes, tableChanges.length),
      }),
    );
    for (const line of tableDetail(tableChanges, ctx.drawing.materials())) ctx.echo(line);
    if (tableChanges.length > 20) {
      ctx.echo(t("diff.detail.more", { count: tableChanges.length - 20 }));
    }
    if (!changes.length) return;

    /**
     * §18.1: **A DIFF IS DRAWN, NOT LISTED.** The old state of everything that
     * changed or was erased is ghosted where it was; what is new is marked; and what
     * is on screen is the drawing itself. A table of entity handles cannot answer
     * "what moved" — this is `plan.md` 7.1c's other half, and the ghost buffer was
     * already the right mechanism.
     *
     * ⚠ **Held open by a PROMPT**, because a ghost is preview geometry: it is drawn
     * while a request is pending and cleared when the command ends. That is not a
     * workaround — a diff a drafter cannot look at for as long as they like is a
     * flash, and the prompt is what makes it a state they leave deliberately.
     */
    const changedIds = changes.filter((c) => c.kind !== "removed").map((c) => c.id);
    if (changedIds.length) ctx.drawing.setSelection(changedIds);

    /**
     * ⚠ **A POINT request, because only those carry a preview** — and it turns out to
     * be the right one for another reason: a command parked on `getPoint` is
     * transparently interruptible (§4.3), so the drafter can PAN AND ZOOM around the
     * diff while it is drawn and come back to the same prompt. A modal list could
     * not have offered that.
     */
    const answer = await ctx.getPoint({
      prompt: t("version.prompt.diffReview", { name: mark.name }),
      keywords: ["List"],
      onPreview: (_p, ghost) =>
        drawDiff(ghost, changes, previewContext(ctx.drawing, GHOST_TOLERANCE)),
    });
    ctx.drawing.clearSelection();

    if (answer.kind === "keyword" && answer.keyword === "List") {
      // The property NAMES, once the drafter has seen WHERE. A follow-up question
      // rather than the answer.
      for (const line of detail(changes, ctx.drawing.author)) ctx.echo(line);
      if (changes.length > 20) ctx.echo(t("diff.detail.more", { count: changes.length - 20 }));
    }
  },
};

export const vrestoreCommand: CommandDef = {
  id: "version.restore",
  title: "Restore a Version",
  aliases: ["vrestore"],

  async run(ctx) {
    const marks = ctx.versions.marks();
    if (!marks.length) {
      ctx.echo(t("version.refuse.noneToRestore"), "error");
      return;
    }
    const which = await ctx.getString({
      prompt: t("version.prompt.restoreWhich", { default: marks[marks.length - 1].name }),
      defaultValue: marks[marks.length - 1].name,
    });
    if (which.kind !== "string") return;

    const wanted = which.value.trim().toLowerCase();
    const mark = [...marks].reverse().find((m) => m.name.toLowerCase() === wanted);
    if (!mark) {
      ctx.echo(t("version.refuse.noSuchVersion", { name: which.value.trim() }), "error");
      return;
    }

    const { before, after, tables, spaces } = ctx.versions.restoreTo(
      mark.at,
      (id) => ctx.drawing.get(id),
      // ⚠ The table half (§18.3). Without this a restore past a layer deletion put
      // the geometry back and left the layer gone, so the entities returned naming
      // a layer nothing defines — `restoreNameTables.test.ts` reproduced it.
      //
      // ⚠⚠ **`currentTableRow` rather than a layer lookup written here.** This was
      // layer-only, and `RestoreCommand` could apply four kinds — so a style added
      // since the version landed in NEITHER half of the step and survived the
      // restore. The reader and the writer have to agree about which kinds exist.
      (kind, name) => currentTableRow(ctx.drawing, kind, name),
    );
    const tableWork = (tables?.before.length ?? 0) + (tables?.after.length ?? 0);
    if (!before.length && !after.length && tableWork === 0) {
      ctx.echo(t("version.echo.alreadyAt", { name: mark.name }));
      return;
    }

    // ⚠⚠ **Through `modify`, which is what makes this an APPEND rather than a
    // rewind** (§18.1). It lands as ONE undoable step, it is recorded in the log
    // like any other work, and every version made after this one still exists
    // and can be restored in turn. Destroying history to undo something is the
    // one thing a version system must never do.
    /**
     * ⚠ **ONE command carrying both halves**, rather than `ctx.modify` plus a
     * second step for the tables. Two steps would mean a single Ctrl+Z leaves the
     * drawing half-restored — geometry back on a layer table that is not, or the
     * reverse — and §18.1 asks for a restore to be a step.
     *
     * ⚠ It goes through `history.execute` like any other command, so the version
     * log records it through the ordinary seam. Restoring APPENDS.
     */
    ctx.history.execute(
      new RestoreCommand(
        ctx.drawing,
        { before, after },
        { before: tables?.before ?? [], after: tables?.after ?? [] },
        `Restore "${mark.name}"`,
        // ⚠ §9's spaces: sheet geometry goes back on its SHEET, not into whatever
        // space the drafter happens to be looking at.
        spaces,
      ),
    );
    ctx.echo(t("version.echo.restored", { name: mark.name }));
  },
};

export const vcompactCommand: CommandDef = {
  id: "version.compact",
  title: "Compact History",
  aliases: ["vcompact", "compacthistory"],

  async run(ctx) {
    const res = ctx.versions.compactSnapshots(2);
    if (res.snapshotsRemoved > 0) {
      ctx.echo(
        tPlural("version.echo.compacted", res.snapshotsRemoved, {
          kept: tPlural("count.snapshots", res.snapshotsKept),
        }),
      );
    } else {
      ctx.echo(tPlural("version.echo.alreadyCompact", res.snapshotsKept));
    }

    const share = currentShare();
    if (share?.space) {
      const branch = ctx.versions.branch();
      const seq = share.headOf(branch);
      try {
        await putDraftCheckpoint(
          share.space.baseUrl,
          share.space.spaceId,
          share.space.drawingId,
          share.space.token,
          {
            branch,
            seq,
            snapshot: serialize(ctx.drawing) as unknown as Record<string, unknown>,
          },
        );
        ctx.echo(t("vcompact.echo.checkpointSaved", { branch, seq: String(seq) }));
      } catch (err) {
        ctx.echo(
          t("vcompact.echo.checkpointFailed", {
            detail: errorText(err),
          }),
        );
      }
    }
  },
};
