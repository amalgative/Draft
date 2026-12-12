import { t, tPlural } from "../../i18n/t";
import type { CommandDef, CommandContext } from "../types";
import type { Entity } from "../../engine/scene/entity";
import { TRUNK, authorSuffix, spacesIn, type TableRecord } from "../../engine/version/versionLog";
import { mergeChains, mergeDelta, mergeTableChains } from "../../engine/version/merge";
import { resolveConflicts } from "./resolveConflicts";
import { RestoreCommand, currentTableRow } from "../../engine/commands/restoreCommand";
import { CheckoutCommand } from "../../engine/commands/checkoutCommand";

/**
 * §18.2's BRANCHES and §18.3's MERGE, at the command line (`plan.md` 7.2a, 7.2b).
 *
 * ⚠⚠ **This is the first route into the merge engine.** `mergeChains` had no caller
 * anywhere in the app before this file — only tests — which is precisely the
 * "mechanism with no route into it" this repo warns about. Building it found two
 * defects the tests had not: a save that failed after cutting a branch, and a merge
 * that silently deleted a dimension a branch had created.
 *
 * ⚠ **Four commands rather than one that switches mode.** `VBRANCH` refuses a name
 * that exists and `VCHECKOUT` refuses one that does not, each pointing at the other.
 * A single "go to this branch, creating it if needed" reads tidier and turns a typo
 * into a new branch instead of an error — which is the mistake a drafter would not
 * notice until their work was on a chain nobody else was looking at.
 *
 * ⚠ **A CONFLICTED merge is DRAWN and resolved by pointing** (§18.4), through
 * `resolveConflicts`. This paragraph used to say that surface was not built and that
 * a list of entity ids pretending to be the question was worse than an honest
 * refusal — both true at the time, and the second is why the surface is a drawing
 * rather than a list now. Abandoning it applies nothing at all.
 */

/** Find a branch by name, case-insensitively — names are for humans (§18.1). */
function findBranch(ctx: CommandContext, wanted: string): string | undefined {
  const w = wanted.trim().toLowerCase();
  return ctx.versions.branches().find((b) => b.name.toLowerCase() === w)?.name;
}

export const vbranchCommand: CommandDef = {
  id: "version.branch",
  title: "New Branch",
  aliases: ["vbranch"],

  async run(ctx) {
    const name = await ctx.getString({
      prompt: t("branch.prompt.newFrom", { from: ctx.versions.branch() }),
      defaultValue: "",
    });
    if (name.kind !== "string") return;
    const wanted = name.value.trim();
    if (!wanted) {
      ctx.echo(t("branch.refuse.needsName"), "error");
      return;
    }
    if (findBranch(ctx, wanted)) {
      // ⚠ Refused rather than switched to. The store writes a branch record with
      // OR IGNORE because `createBranch` never edits one — a fork point that moved
      // after the fact would change which deltas the branch inherits, silently.
      ctx.echo(t("branch.refuse.exists", { name: wanted }), "error");
      return;
    }

    const rec = ctx.versions.createBranch(wanted, ctx.drawing.author);
    if (!rec) {
      ctx.echo(t("branch.refuse.couldNotCreate", { name: wanted }), "error");
      return;
    }
    ctx.versions.checkout(rec.name);
    ctx.echo(t("branch.echo.forked", { name: rec.name, from: rec.from ?? "", at: rec.forkAt }));
  },
};

export const vbranchesCommand: CommandDef = {
  id: "version.branches",
  title: "Branches",
  aliases: ["vbranches"],

  async run(ctx) {
    const current = ctx.versions.branch();
    for (const b of ctx.versions.branches()) {
      const where =
        b.from === null
          ? t("branch.where.trunk")
          : t("branch.where.forked", { from: b.from, at: b.forkAt });
      // ⚠ Empty when it is this drawing's own tag — see `authorSuffix`. A branch
      // adopted from a room keeps its peer's tag, which is the case it exists for.
      const who = authorSuffix(b.author, ctx.drawing.author);
      ctx.echo(
        t("branch.echo.row", { marker: b.name === current ? "* " : "  ", name: b.name, where, who }),
      );
    }
  },
};

export const vcheckoutCommand: CommandDef = {
  id: "version.checkout",
  title: "Switch Branch",
  aliases: ["vcheckout"],

  async run(ctx) {
    const which = await ctx.getString({
      prompt: t("branch.prompt.switchWhich", { default: TRUNK }),
      defaultValue: TRUNK,
    });
    if (which.kind !== "string") return;
    const name = findBranch(ctx, which.value);
    if (!name) {
      ctx.echo(t("branch.refuse.noSuchBranch", { name: which.value.trim() }), "error");
      return;
    }
    if (name === ctx.versions.branch()) {
      ctx.echo(t("branch.echo.alreadyOn", { name }));
      return;
    }

    /**
     * ⚠⚠ **The drawing comes with it.** A checkout that moved only the log's head
     * left the drafter looking at the union of every branch they had visited, and
     * made every merge a no-op against a drawing that already held everything.
     *
     * ⚠ **Nothing here rewinds the LOG** (§18.1). Both branches keep every step they
     * had; what moves is which state is on screen. The step is undoable and is
     * deliberately not recorded as work — see `CheckoutCommand`.
     */
    const delta = ctx.versions.switchDelta(
      name,
      (id) => ctx.drawing.get(id),
      (kind, rowName) => currentTableRow(ctx.drawing, kind, rowName),
    );
    if (!delta) {
      ctx.echo(t("branch.refuse.couldNotSwitch", { name }), "error");
      return;
    }
    const moved = delta.before.length + delta.after.length;
    const tableMoved = (delta.tables?.before.length ?? 0) + (delta.tables?.after.length ?? 0);
    ctx.history.execute(
      new CheckoutCommand(
        ctx.drawing,
        ctx.versions,
        name,
        { before: delta.before, after: delta.after },
        { before: delta.tables?.before ?? [], after: delta.tables?.after ?? [] },
        // ⚠ §9's spaces: a branch's SHEET geometry comes back onto its sheet rather
        // than into the model. `switchDelta` reads BOTH divergent chains for it.
        delta.spaces,
      ),
    );
    // ⚠ Branch on the KEY, not on the call.
    ctx.echo(
      t(moved || tableMoved ? "branch.echo.switchedMoved" : "branch.echo.switchedSame", { name }),
    );
  },
};

/** Table rows the drawing holds now, for the names a merge is about to write. */
function tablesBefore(ctx: CommandContext, after: readonly TableRecord[]): TableRecord[] {
  const out: TableRecord[] = [];
  for (const r of after) {
    const now = currentTableRow(ctx.drawing, r.kind, r.name);
    if (now) out.push(now);
  }
  return out;
}

export const vmergeCommand: CommandDef = {
  id: "version.merge",
  title: "Merge a Branch",
  aliases: ["vmerge"],

  async run(ctx) {
    const current = ctx.versions.branch();
    const children = ctx.versions.branches().filter((b) => b.from === current);
    if (!children.length) {
      ctx.echo(t("branch.refuse.nothingToMerge", { name: current }), "error");
      return;
    }

    const which = await ctx.getString({
      prompt: t("branch.prompt.mergeWhich", {
        name: current,
        default: children[children.length - 1].name,
      }),
      defaultValue: children[children.length - 1].name,
    });
    if (which.kind !== "string") return;
    const name = findBranch(ctx, which.value);
    const chains = name ? ctx.versions.chainsToMerge(name) : null;
    if (!name || !chains) {
      // ⚠ One message for both, because the distinction that matters to a drafter is
      // "this is not something I can merge here", and `chainsToMerge` refuses a
      // branch that is not a child of the current one rather than guessing at a fork
      // point it cannot compute.
      ctx.echo(t("branch.refuse.cannotMerge", { name: which.value.trim(), into: current }), "error");
      return;
    }

    const merged = mergeChains(chains.mine, chains.theirs);
    const tables = mergeTableChains(chains.mine, chains.theirs);

    /**
     * §18.4: a merge with conflicts is NOT committed until they are resolved — and
     * resolving one is pointing at geometry, not reading a list. `resolveConflicts`
     * draws each disagreement and returns the settled merge, or `null` if the drafter
     * abandoned it, in which case nothing at all is applied.
     *
     * ⚠ **The refusal that used to live here is gone**, because it became the
     * misleading sentence: it said resolving by pointing "is not built yet", and it
     * is. `mergeDelta` still throws on an unresolved conflict, so the structural
     * guarantee does not depend on this call succeeding.
     */
    let settled = { entities: merged, tables };
    if (merged.conflicts.length || tables.conflicts.length) {
      const resolved = await resolveConflicts(ctx, settled);
      if (!resolved) {
        ctx.echo(t("branch.echo.mergeAbandoned", { name }));
        return;
      }
      settled = resolved;
    }

    const delta = mergeDelta(settled.entities, (id) => ctx.drawing.get(id));
    const tableAfter: TableRecord[] = [...settled.tables.merged];
    const tableBefore = tablesBefore(ctx, tableAfter);
    // A removed row is in `before` and absent from `after` — the convention
    // `RestoreCommand.applyKind` reads, and the same one the log's deltas use.
    for (const r of settled.tables.removed) {
      const now = currentTableRow(ctx.drawing, r.kind, r.name);
      if (now) tableBefore.push(now);
    }

    if (!delta.before.length && !delta.after.length && !tableBefore.length && !tableAfter.length) {
      ctx.echo(t("branch.echo.nothingNew", { name }));
      return;
    }

    /**
     * ⚠⚠ **The SAME command `VRESTORE` uses**, and deliberately not a near-copy of
     * it. Both do the identical thing — write these entities and these table rows as
     * ONE undoable step, then let the log record it — and two classes doing that
     * would drift the moment either learned about a fifth table kind. The label is
     * the only difference, and the label is what a drafter reads in the History panel.
     *
     * ⚠ Derived geometry is regenerated rather than merged (§18.3). Nothing here
     * does that: `Drawing.propagate` runs INSIDE the mutation, so the dimensions
     * follow their sources as the step lands. What `mergeDelta` contributes is the
     * derived entities this side did not have, which have to exist before anything
     * can regenerate them.
     */
    ctx.history.execute(
      new RestoreCommand(
        ctx.drawing,
        { before: delta.before, after: delta.after },
        { before: tableBefore, after: tableAfter },
        `Merge "${name}"`,
        /**
         * ⚠⚠ **§9's spaces, from BOTH chains — without this a merge wrote the
         * branch's SHEET geometry into the model.** `RestoreCommand` grew this
         * parameter for the identical failure on the restore path, and of its five
         * callers only `VRESTORE` was ever given it. Found by sweeping the callers;
         * a comment claiming this one already had it was believed for a whole commit.
         *
         * ⚠ `mine` is read first so `theirs` wins where both name an id, matching the
         * merge itself — in practice they agree, because nothing in this application
         * moves an entity between spaces.
         */
        new Map([...spacesIn(chains.mine), ...spacesIn(chains.theirs)]),
      ),
    );

    // ⚠⚠ Four optional count clauses. Each is its own tPlural pair and the
    // joiner is a key — the `xref.count.*` shape, because sixteen whole
    // sentences is not a translation, it is a combinatorial explosion.
    const erased = delta.before.filter(
      (e: Entity) => !delta.after.some((a: Entity) => a.id === e.id),
    ).length;
    const counts = [
      delta.after.length ? tPlural("branch.count.written", delta.after.length) : "",
      erased ? tPlural("branch.count.erased", erased) : "",
      tableAfter.length ? tPlural("branch.count.tableRows", tableAfter.length) : "",
      settled.entities.regenerate.length
        ? tPlural("branch.count.regenerated", settled.entities.regenerate.length)
        : "",
    ].filter(Boolean);
    ctx.echo(
      t("branch.echo.merged", {
        name,
        into: current,
        counts: counts.join(t("diff.summary.join")) || t("branch.count.none"),
      }),
    );
  },
};
