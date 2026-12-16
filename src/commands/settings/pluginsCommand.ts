import { t, tPlural } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import { hasTauri } from "../../ipc/commands";
import { nativeDirsAvailable, pickBrowserDirectory } from "../../ipc/browserDirs";
import { MAX_PLUGIN_BYTES, type PluginCandidate, type RefusalReason } from "../../plugins/pluginFolder";
import { readPluginFolder, type FolderProblem } from "../../plugins/pluginHost";
import { notifyPluginHostReload } from "../../plugins/pluginReloadSignal";
import type { CommandDef } from "../types";

/**
 * PLUGINS — set the folder Draft loads plugins from, and say what is in it.
 *
 * ⚠⚠ **Nothing is executed yet.** This slice discovers and refuses; the worker
 * host is next. Landing the folder, the row and the refusals first is what lets
 * all three be driven before any dropped-in code runs at all.
 *
 * ⚠ **Every refused file gets its own line.** A summary count would restate what
 * a drafter can already see in their folder; what they cannot see is WHY Draft
 * passed over one, and that is the whole product of this slice.
 */

/**
 * The sentence for one refusal.
 *
 * ⚠ A `…Message` helper: `echoInventory` reads the first token of a `ctx.echo`
 * call and treats anything that is not `t(` / `tPlural(` / `…Message(` as
 * unkeyed. A `switch` inside the echo would be invisible to it — which is
 * deliberate over-inclusiveness on the detector's part, and this is the
 * documented way to satisfy it.
 */
export function refusalMessage(c: PluginCandidate, kept?: string): string {
  const file = c.file;
  const reason = c.refusal as RefusalReason;
  switch (reason) {
    case "not-javascript":
      return t("plugins.refuse.notJavascript", { file });
    case "hidden":
      return t("plugins.refuse.hidden", { file });
    case "is-a-directory":
      return t("plugins.refuse.isADirectory", { file });
    case "empty-file":
      return t("plugins.refuse.emptyFile", { file });
    case "too-large":
      // ⚠ The ceiling is SUBSTITUTED from the constant, never written into the
      // prose beside it. A limit quoted in a sentence is wrong the day somebody
      // changes the number, and nothing would say so.
      return t("plugins.refuse.tooLarge", { file, limit: `${MAX_PLUGIN_BYTES / 1_000_000} MB` });
    case "bad-name":
      return t("plugins.refuse.badName", { file });
    case "duplicate-name":
      // ⚠⚠ BOTH names. "The second was not loaded" leaves a drafter with two
      // files working out which one Draft meant; `{kept}` is the survivor.
      return t("plugins.refuse.duplicateName", { skipped: file, kept: kept ?? file });
  }
}

/**
 * How many were FOUND, or that none were — and that none of them runs.
 *
 * ⚠⚠ **This said "{count} plugins loaded" while nothing loaded.** No plugin
 * host runs: nothing outside `src/plugins/` calls `loadPlugins`, so every file
 * this counts has been listed and checked and never executed.
 * `pluginsCommand.test.ts` pins that fact, and fails the day a host is wired —
 * which is the day this sentence has to change back.
 *
 * ⚠⚠ **A helper because `ctx.echo(cond ? tPlural(a) : t(b))` is UNKEYED to the
 * inventory** — it reads the call's first token and cannot see into a ternary.
 * I wrote exactly this ternary in `mcpBridgeCommand` this morning, the inventory
 * caught it, I fixed it there, and then wrote it again here. **A fix does not
 * inherit immunity, and neither does the person who applied it.**
 */
export const foundMessage = (found: number): string =>
  found ? tPlural("plugins.echo.found", found) : t("plugins.echo.none");

/** The sentence for a folder that could not be read at all. */
export function folderMessage(problem: FolderProblem, path: string): string {
  switch (problem) {
    case "no-folder":
      return t("plugins.folder.noFolder");
    case "not-a-folder":
      return t("plugins.folder.notAFolder", { path });
    case "unreadable":
      return t("plugins.folder.unreadable", { path });
    case "no-host":
      return t("plugins.folder.noHost");
  }
}

/**
 * Who won an id, for `duplicate-name`.
 *
 * ⚠ The FIRST accepted file with that id, which is what `classifyFolder`
 * accepted — so the message names the file that actually loaded rather than
 * guessing from the name.
 */
function keptFor(all: readonly PluginCandidate[], skipped: PluginCandidate): string | undefined {
  const stem = skipped.file.replace(/\.[^.]*$/, "").toLowerCase();
  return all.find((c) => c.refusal === null && c.id === stem)?.file;
}

export const pluginsCommand: CommandDef = {
  id: "settings.plugins",
  title: "Plugins",
  aliases: ["plugins", "plugin"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.pluginFolder;
    const canBrowse = !hasTauri() && nativeDirsAvailable();
    const res = await ctx.getString({
      prompt: t("plugins.prompt.folder", { current: current || t("plugins.prompt.off") }),
      // ⚠ `Off` is the only way to clear it: `submitText` trims first, so a
      // blank answer and a bare Enter both take `defaultValue` and re-set the
      // folder already there. `mcpBridgeCommand` needed the same keyword.
      keywords: canBrowse ? ["Browse", "Off"] : ["Off"],
      defaultValue: current,
    });
    if (res.kind === "cancelled") return;
    let folder = "";
    if (res.kind === "keyword" && res.keyword === "Browse") {
      const picked = await pickBrowserDirectory();
      if (!picked) return;
      folder = picked;
    } else {
      folder =
        res.kind === "keyword" ? (res.keyword === "Off" ? "" : res.keyword.trim()) : res.value.trim();
    }
    useSettingsStore.getState().setDrafting({ pluginFolder: folder });
    notifyPluginHostReload();

    const reading = await readPluginFolder(folder);
    if (reading.problem) {
      ctx.echo(folderMessage(reading.problem, folder), "error");
      return;
    }
    // ⚠ Refusals FIRST, then the count. A drafter reading top to bottom sees why
    // four files were passed over before being told two were found — the other
    // order reads as a success with complaints attached.
    for (const c of reading.found) {
      if (c.refusal) ctx.echo(refusalMessage(c, keptFor(reading.found, c)), "error");
    }
    const accepted = reading.found.filter((c) => c.refusal === null).length;
    ctx.echo(foundMessage(accepted));
  },
};
