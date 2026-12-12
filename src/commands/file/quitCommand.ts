import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { documentLabel, documents } from "../../state/documents";
import { allowNextClose, hasTauri } from "../../ipc/commands";
import { allowQuit } from "./quitGuard";

/**
 * `QUIT` — close the application, asking first if it would lose work.
 *
 * ⚠⚠ **The way OUT of the window-close refusal, and here it is not a nicety.**
 * A refused tab leaves the drafter inside the app; a refused WINDOW with no
 * escape leaves them unable to shut the program down at all, which is the trap
 * `commitBlockEdit` names, at its worst. `whyNotQuit` names this command.
 *
 * ⚠ The question is at the COMMAND LINE, the shape ruled for `CLOSE`, and
 * it LISTS the drawings rather than counting them — `updates.md` §5's rule that
 * a warning a drafter cannot act on is not a warning.
 */
export const quitCommand: CommandDef = {
  id: "file.quit",
  title: "Quit",
  aliases: ["quit", "exit"],

  async run(ctx) {
    const drawings = documents().map((d) => d.drawing);
    const unsaved = drawings.filter((d) => d.modified);

    if (unsaved.length > 0) {
      const names = unsaved.map((d) => `"${documentLabel(d)}"`).join(", ");
      const answer = await ctx.getString({
        // ⚠ No keyword list written here — the session appends it.
        prompt: t("quit.prompt.wouldBeLost", { names }),
        keywords: ["Yes", "No"],
        defaultValue: "No",
      });
      if (answer.kind === "cancelled") return;
      const said = answer.kind === "keyword" ? answer.keyword : answer.value;
      // ⚠ Anything that is not YES keeps the drawings, for `CLOSE`'s reason:
      // a default that quit would make the safest key the destructive one.
      if (!/^y/i.test(said.trim())) {
        ctx.echo(t("quit.echo.stillOpen"));
        return;
      }
    }

    /**
     * ⚠ Authorised BEFORE the close is asked for, because the window's own
     * close handler consults the guard — telling it afterwards would be telling
     * it after it had already refused.
     */
    allowQuit();

    if (!hasTauri()) {
      // ⚠ Said rather than silently doing nothing. A browser tab cannot be
      // closed by script unless script opened it, and the dev preview is the
      // one place this command cannot finish what it started.
      ctx.echo(t("quit.refuse.needsWindow"), "error");
      return;
    }
    /**
     * ⚠ `close()` rather than `destroy()`, so this takes the SAME route as the
     * window's own ✕ — the handler runs, finds the authorisation and consumes
     * it. `destroy()` would skip the handler entirely and leave the flag set
     * behind a window that no longer exists.
     */
    /**
     * ⚠⚠ **Rust holds the guard now, so the way OUT has to tell Rust.**
     * `closeguard.rs` refuses a close while anything is unsaved, and this
     * command IS the answer to that question — without this line the drafter
     * who said Yes would be refused by the very guard they just satisfied,
     * which is the trap this command exists to prevent.
     */
    await allowNextClose();
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().close();
  },
};
