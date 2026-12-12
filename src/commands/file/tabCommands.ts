import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";
import { closeDocument, closeMessageReader, documentLabel, documents } from "../../state/documents";
import { allowDiscard } from "./closeGuard";
import { revealPath } from "../../ipc/commands";
import type { Drawing } from "../../engine/scene/drawing";
import { errorText } from "../errorText";

/**
 * The commands a DOCUMENT TAB's right-click menu runs (spec.md §11.1).
 *
 * ⚠⚠ **Registry commands rather than menu callbacks, and that is the point of
 * putting them here.** §11.1's rule — restated at the top of `panelMenu.tsx` —
 * is that an executable action has an id: a menu built from closures is a set of
 * actions that cannot be typed, bound to a key, logged, or driven. Every row of
 * the tab menu resolves to one of these.
 *
 * ⚠ They act on the ACTIVE document, because `ctx.drawing` is what a command
 * gets. The MENU is what makes the right tab active first — the same order
 * `SpaceTabs` uses when it switches before renaming, and for the same reason:
 * acting on a tab you are not looking at reads as acting on the one you are.
 */

/** The names a discard would lose, as `"a", "b"` — `QUIT`'s phrasing. */
function names(drawings: readonly Drawing[]): string {
  return drawings.map((d) => `"${documentLabel(d)}"`).join(", ");
}

/**
 * Ask once, naming every drawing that would be lost.
 *
 * ⚠ **One question listing them, not one question each.** `QUIT` already made
 * this ruling for the same situation — §5's rule that a warning a drafter cannot
 * act on is not a warning, so it LISTS rather than counts. Asking five times
 * would also make "No" mean five different things.
 */
async function agreedToDiscard(
  ctx: Parameters<NonNullable<CommandDef["run"]>>[0],
  unsaved: readonly Drawing[],
): Promise<boolean> {
  if (unsaved.length === 0) return true;
  const answer = await ctx.getString({
    // ⚠ No keyword list written here — the session appends it.
    prompt: t("tab.prompt.wouldBeLostClose", { names: names(unsaved) }),
    keywords: ["Yes", "No"],
    defaultValue: "No",
  });
  if (answer.kind === "cancelled") return false;
  const said = answer.kind === "keyword" ? answer.keyword : answer.value;
  // ⚠ Anything that is not YES keeps them — `CLOSE`'s rule, so the safest key
  // is never the destructive one.
  return /^y/i.test(said.trim());
}

export const closeOthersCommand: CommandDef = {
  id: "file.closeOthers",
  title: "Close Other Drawings",
  aliases: ["closeothers"],

  async run(ctx) {
    const others = documents()
      .map((d) => d.drawing)
      .filter((d) => d.id !== ctx.drawing.id);
    if (others.length === 0) {
      ctx.echo(t("tab.refuse.noOtherDrawing"));
      return;
    }
    if (!(await agreedToDiscard(ctx, others.filter((d) => d.modified)))) {
      ctx.echo(t("quit.echo.stillOpen"));
      return;
    }
    let closed = 0;
    for (const d of others) {
      // ⚠ Authorised BEFORE each close: `closeDocument` consults the guard
      // synchronously inside itself.
      allowDiscard(d.id);
      if (closeDocument(d.id)) closed++;
    }
    // ⚠ Safe to echo through `ctx` here, unlike `CLOSE` and `file.closeAll`:
    // this command's own tab is the one that SURVIVES.
    ctx.echo(tPlural("tab.echo.closed", closed));
  },
};

export const closeAllCommand: CommandDef = {
  id: "file.closeAll",
  title: "Close All Drawings",
  aliases: ["closeall"],

  async run(ctx) {
    const all = documents().map((d) => d.drawing);
    if (!(await agreedToDiscard(ctx, all.filter((d) => d.modified)))) {
      ctx.echo(t("quit.echo.stillOpen"));
      return;
    }
    for (const d of all) {
      allowDiscard(d.id);
      closeDocument(d.id);
    }
    /**
     * ⚠⚠ **The echo goes to whoever is LEFT** — `CLOSE` documents this trap:
     * this command's own command line unmounts with its tab, so a message sent
     * through `ctx` would be written and never read. ⛔ And closing EVERY tab
     * empties the window, so the reader is the start screen's command line
     * (`closeMessageReader`) — this said nothing at all until 2026-10-21.
     */
    closeMessageReader()?.session.echo(t("tab.echo.allClosed"));
  },
};

export const copyPathCommand: CommandDef = {
  id: "file.copyPath",
  title: "Copy Full Path",
  aliases: ["copypath"],

  async run(ctx) {
    const path = ctx.drawing.filePath;
    /**
     * ⚠ An unsaved drawing has NO path, and inventing one from its name would
     * hand over a string that points at nothing. `documentLabel` already falls
     * back to the name for the TAB, where a label is all that is wanted; a path
     * is a promise that something is there.
     */
    if (!path) {
      // ⚠ The tab's name: an IMPORT's tab reads its file's, through `displayName`.
      ctx.echo(t("tab.refuse.neverSavedNoPath", { name: documentLabel(ctx.drawing) }), "error");
      return;
    }
    /**
     * ⚠⚠ **`navigator.clipboard`, NOT a Tauri call.** The clipboard is a WEB
     * API and works in the webview and the preview alike — so this command is
     * one of the few file commands that is fully exercisable in both cheap
     * harnesses. Reaching for `tauri-plugin-clipboard-manager` would have added
     * a dependency, a capability entry and a `hasTauri()` branch that neither
     * harness can see, to do what one line already does.
     */
    try {
      await navigator.clipboard.writeText(path);
      ctx.echo(path);
    } catch (e) {
      // ⚠ Said rather than swallowed. A clipboard write can be refused by the
      // platform, and a menu row that silently did nothing would be worse than
      // one that explains — the path is echoed anyway so it can be copied by hand.
      ctx.echo(t("tab.refuse.copyFailed", { path, error: errorText(e) }), "error");
    }
  },
};

export const revealCommand: CommandDef = {
  id: "file.reveal",
  title: "Show in Folder",
  aliases: ["reveal"],

  async run(ctx) {
    const path = ctx.drawing.filePath;
    if (!path) {
      ctx.echo(t("tab.refuse.neverSavedNothingToShow", { name: documentLabel(ctx.drawing) }), "error");
      return;
    }
    /**
     * ⚠ **"Show in Folder", not "Reveal"** — on Linux `xdg-open` opens the
     * containing FOLDER without selecting the file, and only macOS and Windows
     * select it. The title promises the thing all three actually do.
     */
    const problem = await revealPath(path);
    if (problem) ctx.echo(problem, "error");
  },
};
