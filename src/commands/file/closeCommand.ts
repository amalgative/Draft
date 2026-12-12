import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { closeDocument, closeMessageReader, documentLabel, documents } from "../../state/documents";
import { allowDiscard, unsavedBecause } from "./closeGuard";

/**
 * `CLOSE` — shut this drawing, asking first if it would lose work.
 *
 * ⚠⚠ **Written because the close GUARD needs a way out.** Refusing the tab's ✕
 * on unsaved changes is only honest if a drafter who genuinely wants to bin a
 * scratch drawing can say so; without this the refusal is the trap it was meant
 * to prevent. `guardUnsavedClose` names this command by name.
 *
 * ⚠ **The question is at the COMMAND LINE, not in a dialog** — the ruling
 * on the shape of this fix. `StringRequest.keywords` is how every other
 * either/or in Draft is asked, and a modal for this one would be the only one
 * of its kind.
 *
 * ⚠ Discarding is the answer to an explicit question, so it is not a second
 * door onto the defect this fixes: the ✕ is a click that can happen by
 * accident, and this is a command typed on purpose that then asks anyway.
 */
export const closeCommand: CommandDef = {
  id: "file.close",
  title: "Close Drawing",
  aliases: ["close"],

  async run(ctx) {
    /**
     * ⛔ **The name on the TAB, not the one stored in the file** (DRIVE nd1: a
     * drawing saved as `inch.amdr`, its tab reading "inch", closed with
     * *Closed "Drawing2".*). `drawing.name` is the `DrawingN` it was made as and
     * outlives every SAVE AS; `documentLabel` is what every surface that names a
     * document reads — the file, then a `displayName`, then the stored name.
     */
    const name = documentLabel(ctx.drawing);

    if (ctx.drawing.modified) {
      // Said BEFORE the question, so the drafter knows what a discard loses.
      const why = unsavedBecause(ctx.drawing, name);
      if (why) ctx.echo(why);
      const answer = await ctx.getString({
        // ⚠ No `[Yes/No]` here — `CommandSession.prompt` appends the keyword
        // list itself, and writing it too renders it twice. The `<No>` default
        // IS written by hand: that one is never added automatically.
        prompt: t("close.prompt.discard", { name }),
        keywords: ["Yes", "No"],
        defaultValue: "No",
      });
      if (answer.kind === "cancelled") return;
      const said = answer.kind === "keyword" ? answer.keyword : answer.value;
      // ⚠ Anything that is not YES keeps the drawing. A cancel, an empty Enter
      // and a typo all mean "I did not agree to lose this", and a default that
      // discarded would make the safest key the destructive one.
      if (!/^y/i.test(said.trim())) {
        ctx.echo(t("close.echo.leftOpen", { name }));
        return;
      }
    }

    /**
     * ⚠ Authorised BEFORE the close, because `closeDocument` consults the guard
     * synchronously inside itself — telling it afterwards would be telling it
     * after it had already refused.
     */
    allowDiscard(ctx.drawing.id);
    const last = documents().length === 1;
    if (!closeDocument(ctx.drawing.id)) {
      ctx.echo(t("close.refuse.couldNotClose", { name }), "error");
      return;
    }
    /**
     * ⚠⚠ **The echo goes to whoever is left.** This command's own command line
     * is unmounting with its tab, so a message sent through `ctx` would be
     * written and never read — the same trap `saveBlockEditOnClose` documents.
     * ⛔ Closing the LAST tab EMPTIES the window (the start screen, §11.9), so
     * the reader is then the start screen's command line — `closeMessageReader`.
     */
    closeMessageReader()?.session.echo(
      last
        ? t("close.echo.lastOne", { name })
        : t("close.echo.closed", { name }),
    );
  },
};
