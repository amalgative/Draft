import { bus } from "../../ipc/bus";
import { readTextFile } from "../../ipc/commands";
import { t } from "../../i18n/t";
import { replayInFlight } from "../replayState";
import { errorText } from "../errorText";
import type { PublishList } from "../../io/publishList";
import type { PublishIo, PublishResult } from "./publish";
import type { CommandDef, CommandContext } from "../types";

/**
 * PUBLISH (decided 2026-10-06) — **its own command now, not an alias of PLOT.**
 *
 * ⚠⚠ It WAS `publish` on PLOT's alias list, which made it a promise PLOT did
 * not keep: a drafter typing PUBLISH got one drawing's sheet dialog, not a batch
 * across drawings. It is the list window now, and PLOT keeps `print`.
 *
 * ⚠ **Two routes, PLOT's reason for each.** With the shell up it opens the
 * window; a macro or a headless run takes the typed route — the path of a saved
 * list file, published with the output the list carries — because a modal that
 * nothing can type into would hang a replay.
 */
export const publishCommand: CommandDef = {
  id: "layout.publish",
  title: "Publish",
  aliases: ["publish"],

  async run(ctx) {
    if (!replayInFlight() && bus.hasListeners("publish:open")) {
      bus.emit("publish:open", undefined);
      return;
    }
    const res = await ctx.getString({ prompt: t("publish.prompt.listFile") });
    if (res.kind !== "string" || !res.value.trim()) return;
    const path = res.value.trim();
    const opened = await openPublishListFile(path);
    if ("refusal" in opened) {
      ctx.refuse(opened.refusal);
      return;
    }
    const { publishList } = await import("./publish");
    echoPublished(ctx, await publishList(opened.list, path, publishIoOverride ? { io: publishIoOverride } : {}));
  },
};

/**
 * Read a list file for PUBLISH — the command line's door and the window's, ONE
 * function so the two cannot word a refusal differently.
 *
 * ⛔ **They did** (DRIVE nd1): the window caught the read and the parse in one
 * `catch` and wrapped both in *"Could not read the list {path}: {error}"*, so a
 * file that was not a list read *"Could not read the list X: X is not a publish
 * list: format: Invalid literal value, expected …"* — the path twice, then the
 * validator. Now each refusal is ONE catalogue sentence naming the file once:
 * a read that failed says so with the platform's words (`errorText`, as OPEN
 * and IMPORT do — an engine's text goes to the console there), and a list that
 * will not parse, or is from a newer version, says its own (`PublishListError`).
 */
export async function openPublishListFile(
  path: string,
): Promise<{ readonly list: PublishList } | { readonly refusal: string }> {
  let text: string;
  try {
    text = await readTextFile(path);
  } catch (err) {
    return { refusal: t("publish.refuse.cannotReadList", { path, error: errorText(err) }) };
  }
  try {
    const { readPublishList } = await import("../../io/publishList");
    return { list: readPublishList(text, path) };
  } catch (err) {
    return { refusal: errorText(err) };
  }
}

/** Every sheet that did not plot, by name and reason, then the summary. */
export function echoPublished(ctx: Pick<CommandContext, "echo">, result: PublishResult): void {
  for (const r of result.sheets) {
    if (r.status === "skipped" || r.status === "failed") {
      ctx.echo(t("publish.echo.sheetMissed", { sheet: r.sheet, reason: r.reason ?? "" }), "error");
    }
  }
  // ⚠ Each in its OWN class (`PUBLISH_NOTE_CLASS`): a substitution grey, as
  // PLOT says it; a missing reference or an unsaved tab red. The window echoes
  // through here too, so the two doors cannot class a note differently.
  for (const n of result.notes) ctx.echo(n.text, n.kind === "warning" ? "error" : "info");
  ctx.echo(result.message, result.ok ? "info" : "error");
}

let publishIoOverride: PublishIo | null = null;

/** ⚠ TEST ONLY — the disk and spooler the typed route publishes through. */
export function usePublishIo(io: PublishIo | null): void {
  publishIoOverride = io;
}
