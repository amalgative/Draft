import { t } from "../../i18n/t";
import { pickFolder } from "../../ipc/commands";
import { useSettingsStore } from "../../state/settingsStore";
import {
  libraryRenameRefusal,
  nudgeLibrary,
  LIBRARY_ICONS,
  type BlockLibrary,
  type LibraryIconId,
} from "../../engine/scene/blockLibrary";
import { bus } from "../../ipc/bus";
import type { StringKey } from "../../i18n/catalog";
import type { CommandContext, CommandDef } from "../types";

/**
 * LIBRARY — the block libraries of spec.md §7.5a.
 *
 * **A library is a FOLDER of drawings**, so this command is small on purpose:
 * it records where to look, what to call it and which glyph goes in the activity
 * bar, and nothing else. The symbols themselves are read from the folder when
 * the panel opens, because the honest answer to "a drafter dropped a new door
 * in" is to look again rather than to cache and then be wrong once.
 *
 * ⚠⚠ **This command exists because the SETTING does.** `settable.test.ts`
 * refuses a field the engine reads and nothing writes — "the exact shape this
 * sweep has found nine times" — and it went red the moment `libraries` was
 * added with no way to change it. The guard is right: a folder list that only
 * the panel could read would be a feature nobody could turn on.
 */

/**
 * The library the activity bar's button asked for, consumed on read.
 *
 * ⚠⚠ **OPEN is a KEYWORD of this command, not a second command**, and that is
 * worth stating because the obvious design was `panel.blocklibrary`. Libraries
 * are user-defined and unbounded, so one registered command each is impossible;
 * one generic command would still be a NEW command, and a new command in this
 * repo has nine doors — a glyph, a group, a category, four prose counts and the
 * register. A keyword on the command that already owns libraries costs none of
 * them and is typeable the same way: `LIBRARY Open`.
 *
 * ⚠ Consumed on read, like `preselectBlock` and `preselectXrefAction`. One left
 * behind would open somebody's folder on the next unrelated LIBRARY.
 */
let preselected: { kind: "open"; id: string } | { kind: "add" } | null = null;

/** Open one library's panel — the activity bar's button and the manager's rows. */
export function preselectLibrary(id: string): void {
  preselected = { kind: "open", id };
}

/**
 * Go straight to Add — the manager panel's `+` button.
 *
 * ⚠ Its own function rather than a sentinel id like `"+"`. A magic string in an
 * id field is a value the type system cannot tell from a real library, and the
 * first person to name a folder `+` would find out the hard way.
 */
export function preselectLibraryAdd(): void {
  preselected = { kind: "add" };
}

function takePreselected(): typeof preselected {
  const p = preselected;
  preselected = null;
  return p;
}

/** The folder's own name, as the library's default title. */
export function folderTitle(folder: string): string {
  const parts = folder.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] ?? folder;
}

/** A stable id that does not change when the library is renamed or reordered. */
function idFor(existing: readonly BlockLibrary[], folder: string): string {
  const base = `lib:${folder}`;
  if (!existing.some((l) => l.id === base)) return base;
  // A folder can only be added once, so this is a belt-and-braces path rather
  // than an expected one — but two rows with one id would make the activity bar
  // key on a duplicate and React would keep the wrong button open.
  let n = 2;
  while (existing.some((l) => l.id === `${base}#${n}`)) n += 1;
  return `${base}#${n}`;
}

const libraries = (): BlockLibrary[] => useSettingsStore.getState().drafting.libraries;
const write = (next: BlockLibrary[]): void =>
  useSettingsStore.getState().setDrafting({ libraries: next });

/** LIBRARY ▸ Add: pick a folder, name it, choose its glyph. */
async function add(ctx: CommandContext): Promise<void> {
  /**
   * ⚠ Straight to the folder picker, with no typed alternative offered first.
   * §7.5's XREF keeps a typed path because a path is what a drafter re-types
   * when a consultant's drawing moves; a library folder is chosen once and
   * lived with, and there is nothing to re-type it against.
   */
  const folder = await pickFolder(t("library.pick.folder"));
  if (!folder) {
    ctx.echo(t("library.echo.nothingChosen"));
    return;
  }
  const existing = libraries();
  const already = existing.find((l) => l.folder === folder);
  if (already) {
    ctx.echo(t("library.refuse.alreadyAdded", { name: already.name, folder }), "error");
    return;
  }

  const nameRes = await ctx.getString({
    prompt: t("library.prompt.name"),
    defaultValue: folderTitle(folder),
    validate: (v) => (v.trim() ? null : t("library.validate.needsName")),
  });
  if (nameRes.kind !== "string") return;

  // ⚠ Names are data; the GLYPH list is keywords. Same rule XREF's Reload keeps.
  const iconRes = await ctx.getString({
    prompt: t("library.prompt.icon"),
    keywords: LIBRARY_ICONS.map((i) => i),
    defaultValue: "library",
  });
  if (iconRes.kind === "cancelled") return;
  const icon = (
    iconRes.kind === "keyword" ? iconRes.keyword.toLowerCase() : iconRes.value.trim().toLowerCase()
  ) as LibraryIconId;
  // A typed value that is not one of the glyphs falls back rather than refusing:
  // the icon is a label, and losing the folder over it would be the wrong trade.
  const safe: LibraryIconId = LIBRARY_ICONS.includes(icon) ? icon : "library";

  // ⚠ ON by default: a drafter who has just chosen a folder and an icon has said
  // they want it, and a new library that appeared nowhere would read as failure.
  write([
    ...existing,
    { id: idFor(existing, folder), name: nameRes.value.trim(), folder, icon: safe, showInRail: true },
  ]);
  ctx.echo(t("library.echo.added", { name: nameRes.value.trim(), folder }));
}

/** LIBRARY ▸ Remove: forget a folder. The files are untouched. */
async function remove(ctx: CommandContext): Promise<void> {
  const existing = libraries();
  if (!existing.length) {
    ctx.echo(t("library.refuse.none"), "error");
    return;
  }
  ctx.echo(t("library.echo.librariesAre", { names: existing.map((l) => l.name).join(", ") }));
  const which = await ctx.getString({
    prompt: t("library.prompt.removeWhich"),
    validate: (v) =>
      existing.some((l) => l.name.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("library.validate.noSuchLibrary"),
  });
  if (which.kind !== "string") return;
  const target = existing.find((l) => l.name.toLowerCase() === which.value.trim().toLowerCase())!;
  write(existing.filter((l) => l.id !== target.id));
  // ⚠ Said out loud, because "remove" is a frightening word next to a folder
  // full of somebody's symbols. Draft forgets the folder; it does not touch it.
  ctx.echo(t("library.echo.removed", { name: target.name }));
}

/** LIBRARY ▸ Open: bring one library's panel forward by name. */
async function open(ctx: CommandContext): Promise<void> {
  const existing = libraries();
  if (!existing.length) {
    ctx.echo(t("library.refuse.none"), "error");
    return;
  }
  ctx.echo(t("library.echo.librariesAre", { names: existing.map((l) => l.name).join(", ") }));
  const which = await ctx.getString({
    prompt: t("library.prompt.openWhich"),
    validate: (v) =>
      existing.some((l) => l.name.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("library.validate.noSuchLibrary"),
  });
  if (which.kind !== "string") return;
  const target = existing.find((l) => l.name.toLowerCase() === which.value.trim().toLowerCase())!;
  bus.emit("panel:library", target.id);
}

/**
 * The prompts `which` may ask with — a closed set, not `StringKey`.
 *
 * ⚠ The template type is the point: a caller cannot pass a key from another
 * namespace, which is the same guard `refuseOnTiltedPlane`'s `plane.thing.*`
 * argument keeps and for the same reason.
 */
type LibraryPromptKey = `library.prompt.${string}` & StringKey;

/** Which library the drafter means, by name. Null when they cancelled. */
async function which(ctx: CommandContext, promptKey: LibraryPromptKey): Promise<BlockLibrary | null> {
  const existing = libraries();
  if (!existing.length) {
    ctx.echo(t("library.refuse.none"), "error");
    return null;
  }
  ctx.echo(t("library.echo.librariesAre", { names: existing.map((l) => l.name).join(", ") }));
  const res = await ctx.getString({
    prompt: t(promptKey),
    validate: (v) =>
      existing.some((l) => l.name.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("library.validate.noSuchLibrary"),
  });
  if (res.kind !== "string") return null;
  return existing.find((l) => l.name.toLowerCase() === res.value.trim().toLowerCase()) ?? null;
}

/** LIBRARY ▸ Rename. */
async function rename(ctx: CommandContext): Promise<void> {
  const target = await which(ctx, "library.prompt.renameWhich");
  if (!target) return;
  const res = await ctx.getString({
    prompt: t("library.prompt.newName"),
    defaultValue: target.name,
    validate: (v) => {
      const why = libraryRenameRefusal(libraries(), target.id, v);
      if (why === "empty") return t("library.validate.needsName");
      if (why === "taken") return t("library.refuse.nameTaken", { name: v.trim() });
      return null;
    },
  });
  if (res.kind !== "string") return;
  const to = res.value.trim();
  write(libraries().map((l) => (l.id === target.id ? { ...l, name: to } : l)));
  ctx.echo(t("library.echo.renamed", { from: target.name, to }));
}

/**
 * LIBRARY ▸ Up / Down — ordering without a drag.
 *
 * ⚠⚠ **The list CLAIMED this was the drafter's and nothing could set it.**
 * `BlockLibrary`'s own comment says a LIST is used rather than a map "because
 * the ORDER is the drafter's, because it is the order the buttons appear in
 * down the strip", while this command offered only Add, Remove, Open and List.
 * A claim the code makes and does not honour is the class this repo hunts, and
 * it shipped one on 2026-08-31.
 *
 * ⚠ A command line can express "up" far more easily than it can express a drag,
 * which is §11.8's argument for having BOTH — the retired tool palette had them
 * and its replacement should not have less.
 */
async function nudge(ctx: CommandContext, by: number): Promise<void> {
  const target = await which(ctx, by < 0 ? "library.prompt.upWhich" : "library.prompt.downWhich");
  if (!target) return;
  const before = libraries();
  const after = nudgeLibrary(before, target.id, by);
  // ⚠ "Already at that end" is said rather than silently doing nothing: a
  // button or a keyword that appears to have been ignored is worse than a no.
  if (after === before || after.every((l, i) => l.id === before[i].id)) {
    ctx.echo(t("library.refuse.atEnd", { name: target.name }), "error");
    return;
  }
  write(after);
  ctx.echo(t("library.echo.moved", { name: target.name }));
}

export const libraryCommand: CommandDef = {
  id: "block.library",
  title: "Block Library",
  aliases: ["library", "lib"],

  async run(ctx) {
    // ⚠ Taken FIRST and unconditionally, so a path that returns early still
    // consumes it — a preselection left behind fires on the next LIBRARY.
    const wanted = takePreselected();
    if (wanted?.kind === "add") return await add(ctx);
    if (wanted?.kind === "open") {
      const lib = libraries().find((l) => l.id === wanted.id);
      // The rail cannot offer a button for a library that is gone, so this is a
      // belt-and-braces path; it says something true rather than nothing.
      if (!lib) {
        ctx.echo(t("library.refuse.none"), "error");
        return;
      }
      // The shell owns dockview, so the command ASKS rather than does — the
      // split `panelCommands` uses for every other panel.
      bus.emit("panel:library", lib.id);
      return;
    }

    const res = await ctx.getString({
      prompt: t("library.prompt.what"),
      keywords: ["Add", "Remove", "Rename", "Up", "Down", "Open", "List"],
      defaultValue: "List",
    });
    if (res.kind === "cancelled") return;
    const choice = res.kind === "keyword" ? res.keyword : "List";
    if (choice === "Add") return await add(ctx);
    if (choice === "Remove") return await remove(ctx);
    if (choice === "Open") return await open(ctx);
    if (choice === "Rename") return await rename(ctx);
    if (choice === "Up") return await nudge(ctx, -1);
    if (choice === "Down") return await nudge(ctx, 1);

    const existing = libraries();
    if (!existing.length) {
      ctx.echo(t("library.refuse.none"), "error");
      return;
    }
    for (const l of existing) ctx.echo(t("library.echo.row", { name: l.name, folder: l.folder }));
  },
};
