import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";
import { logLines, typedInputs } from "../../state/commandLog";

/**
 * §10.4's command-line history, as commands.
 *
 * ⚠⚠ **§10.4 lists five requirements and TWO WERE UNBUILT WITH NO `[OPEN]`
 * MARKER** — "log text is selectable, and a command copies it to the clipboard",
 * and "history is saved to the workspace session and restored on reopen". A
 * third, the section's own `[OPEN]`, asks that entries be structured well enough
 * that a run of inputs can be replayed as a macro.
 *
 * **All three had one cause and it was not the entries.** They were structured
 * exactly right — the raw text a drafter typed, in order, tagged `input`. They
 * lived in `App.tsx`'s React state, where no command could reach them, nothing
 * could persist them, and there was nothing for a macro to be cut from. **A
 * requirement stated without an `[OPEN]` reads as built**, which is why these sat:
 * §0 marks what is unresolved, so an unmarked clause looks like a description.
 */

/**
 * COPYHIST — the transcript to the clipboard (spec.md §10.4).
 *
 * The conventional name, which §0.1's familiarity principle asks for: a drafter who
 * has ever needed a command log out of a CAD program has typed this.
 *
 * ⚠ **The WHOLE log, prompts and errors included, not just what was typed.**
 * The reason someone copies a transcript is to show it to somebody — a support
 * thread, a bug report, a note to themselves — and the answers are the half that
 * carries the information. `MACRO` is where the inputs alone are wanted, and it
 * exists, so this does not need to be two commands.
 */
export const copyHistoryCommand: CommandDef = {
  id: "settings.copyhist",
  title: "Copy History",
  aliases: ["copyhist"],

  async run(ctx) {
    const lines = logLines();
    if (!lines.length) {
      ctx.echo(t("commandHistory.echo.logEmpty"));
      return;
    }
    // ⚠ `> ` on inputs, matching how the log DRAWS them: a transcript pasted
    // somewhere else has lost the colour that told the two apart on screen, and
    // without a marker a pasted log reads as one voice talking to itself.
    const text = lines.map((l) => (l.kind === "input" ? `> ${l.text}` : l.text)).join("\n");
    const ok = await writeClipboard(text);
    // ⚠ `tPlural`, not `${n} line${n === 1 ? "" : "s"}` — English pluralises with
    // an `s` and French agrees the PARTICIPLE too (*copiée* / *copiées*), so the
    // noun and the verb have to sit in one string for the rule to reach both.
    ctx.echo(
      ok ? tPlural("commandHistory.echo.copied", lines.length) : t("commandHistory.echo.noClipboard"),
      ok ? "info" : "error",
    );
  },
};

/**
 * Write to the system clipboard, or report that it could not be done.
 *
 * ⚠ **Never throws, and the caller SAYS which happened.** `navigator.clipboard`
 * is absent without a secure context and rejects when the document is not
 * focused — both perfectly ordinary — and a copy that silently did nothing is
 * the worst outcome available, because the drafter goes and pastes.
 */
async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * HISTORY — what was TYPED, without the answers (spec.md §10.4's input buffer).
 *
 * The other of §10.4's "two distinct streams", and the one Up/Down cycles. Worth
 * its own command rather than a keyword on `COPYHIST` because the two are wanted
 * for different reasons: a transcript is for showing someone, a list of inputs is
 * for reading back what you did — and, once §10.4's `[OPEN]` is built, for
 * choosing the run a macro is cut from.
 *
 * ⚠ **It does not replay.** §10.4's `[OPEN]` asks for that and it is deliberately
 * not smuggled in here: replaying into a session that is itself running the
 * command doing the replaying needs a scheduler, which is a design decision
 * rather than a few lines, and half of it would be worse than none. What this
 * closes is the reachability the `[OPEN]` was blocked on — the inputs are now
 * somewhere a command can read.
 */
export const historyCommand: CommandDef = {
  id: "settings.history",
  title: "History",
  aliases: ["history", "hist"],

  async run(ctx) {
    const inputs = typedInputs();
    if (!inputs.length) {
      ctx.echo(t("commandHistory.echo.nothingTyped"));
      return;
    }
    // Numbered from the OLDEST, so the numbers do not move as more is typed —
    // a list whose row 3 means something different a minute later is a list
    // nobody can refer to.
    inputs.forEach((line, i) => ctx.echo(`${String(i + 1).padStart(3)}  ${line}`));
    ctx.echo(tPlural("commandHistory.echo.inputCount", inputs.length));
  },
};
