import { t } from "../i18n/t";
import { bus } from "../ipc/bus";
import { appendLogLines } from "../state/commandLog";
import { recordQuestion, requestAskFocus } from "../assistant/askThread";
import { ACTIVITY_PANELS, isPanelEnabled } from "./panels";
import { registry } from "./registryCore";
import type { CommandContext, CommandDef } from "./types";
import type { CommandSession, SessionRefusal } from "./session";

/**
 * What a backtick line DOES (`askPrefix.ts` says what one IS): ask the
 * Assistant, through `ASSISTANT` itself.
 */

/**
 * Whether this build has the Assistant panel to open — it is `preview`
 * (`panels.ts`), so a channel can hide it.
 *
 * ⚠⚠ **Asked, never assumed.** The shell's `panel:show` handler finds the panel
 * in the whole inventory, so emitting it for a hidden panel would open a panel
 * the build has no door to. Without the panel the question is still asked —
 * `ASSISTANT` is a command line feature first — and nothing points at a panel
 * that is not there.
 */
export function assistantPanelAvailable(): boolean {
  const def = ACTIVITY_PANELS.find((p) => p.id === "assistant");
  return def !== undefined && isPanelEnabled(def);
}

/**
 * The context `ASSISTANT` runs with when its question was given up front.
 *
 * ⚠⚠ **ITS FIRST `getString` IS ANSWERED WITH THE QUESTION, and that is the
 * whole of the difference.** The command's own code runs — the same status
 * lines, the same provider, the same consent rule, the same proposal hand-off —
 * so there is ONE ask path, not a second one shaped like it.
 *
 * ⛔⛔ **WHY NOT `submitText` A MOMENT LATER, which is what the panel did.** The
 * panel ran the command and answered its prompt on a `setTimeout(…, 0)`, but
 * `ASSISTANT` probes the local runner over the network BEFORE it asks — three
 * `fetch`es, each a real round trip. The timer fires first, `submitText` finds
 * no prompt and drops the text, and the command then asks the drafter, on the
 * command line, the question they had just typed into the panel. It could only
 * show with a runner up, because that is the only case that reaches the prompt.
 *
 * ⚠ `Object.create`, not a spread: the context has getters (`idle`) that a
 * spread would freeze at the moment it was copied.
 */
function withQuestion(
  ctx: CommandContext,
  question: string,
  onTaken: () => void,
): CommandContext {
  let given = false;
  const answered = Object.create(ctx) as CommandContext;
  answered.getString = async (req) => {
    if (given) return ctx.getString(req);
    given = true;
    onTaken();
    return { kind: "string", value: question };
  };
  return answered;
}

/**
 * `ASSISTANT`, with its question already given.
 *
 * ⚠⚠ **UNREGISTERED, with NO aliases — `acceptAsk`'s pattern.** No aliases means
 * the session echoes no `ASSISTANT` line when it starts, so the transcript's
 * last INPUT is the line the drafter typed and Up recalls THAT (§10.4). And it
 * keeps `settings.assistant`'s id: what is running is that command, and
 * `pendingPrompt.command` says so.
 *
 * ⚠ `notRepeated`: an empty Enter afterwards repeats what it repeated before.
 * Re-asking a question silently on a stray Enter is not a repeat anybody meant.
 */
function askDef(
  question: string,
  pointAtPanel: boolean,
): CommandDef | null {
  const assistant = registry.get("settings.assistant");
  if (!assistant) return null;
  return {
    id: assistant.id,
    title: assistant.title,
    aliases: [],
    notRepeated: true,
    async run(ctx) {
      let taken = false;
      await assistant.run(
        withQuestion(ctx, question, () => {
          taken = true;
          // ⚠ Before the command's own "Asking…" line, so it reads in order.
          if (pointAtPanel) ctx.echo(t("assistant.echo.askedSeePanel"));
        }),
      );
      if (taken) return;
      /**
       * ⚠⚠ **THE COMMAND DID NOT ASK — and it has already said why.** `ASSISTANT`
       * returns before its prompt whenever the chosen provider is not ready, and
       * by then it has echoed `statusMessage` for every provider: the SAME
       * explanation a typed `AI` gives, because it is the same code. Nothing is
       * worded twice here.
       *
       * ⚠ The question is KEPT, in the panel's conversation and its input, so
       * a drafter who fixes the cause does not have to remember what they asked.
       */
      recordQuestion(ctx.drawing, question, false);
      if (pointAtPanel) ctx.echo(t("assistant.echo.keptInPanel"));
    },
  };
}

/**
 * Ask the Assistant — the one function both doors call.
 *
 * ⚠⚠ **BOTH DOORS, ONE PATH.** A backtick line at the command line and the
 * panel's own input land here, and here runs `ASSISTANT` — so the provider, the
 * per-drawing consent and the proposal's Keep/Discard step are the command's,
 * and nothing reaches the drawing except through that step.
 *
 * @param typed the line to record as the drafter's input — what they typed at
 *   the command line, or the panel's question written as if typed there. ⚠ It is
 *   echoed BEFORE the command starts, so it is the transcript's last input and
 *   Up at the command line recalls it.
 * @param pointAtPanel whether to say so on the command line when the question
 *   went to (or was kept in) the panel — true from the command line, where the
 *   drafter is not looking at the panel.
 *
 * ⚠ Returns `session.run`'s promise, which never rejects
 * (`sessionRunNeverRejects.test.ts`). The work before it is synchronous.
 */
export function askTheAssistant(
  session: CommandSession,
  question: string,
  typed: string,
  pointAtPanel: boolean,
): Promise<SessionRefusal | null> {
  appendLogLines([{ text: typed, kind: "input" }]);
  const panel = assistantPanelAvailable();
  // ⚠ `panel:show`, NOT `panel:toggle`: toggling closes a panel that is in
  // front, and asking a question must never be the way a panel disappears.
  if (panel) bus.emit("panel:show", "assistant");
  if (!question) {
    /**
     * ⚠ A bare backtick asks for the INPUT, not for an answer. Without a panel
     * to focus, the command line says how the prefix is used — which is the one
     * thing a drafter typing it on its own wants to know.
     */
    if (panel) requestAskFocus(session.currentDrawing());
    else session.echo(t("help.echo.askPrefix"));
    return Promise.resolve(null);
  }
  const def = askDef(question, pointAtPanel && panel);
  if (!def) return Promise.resolve(null);
  return session.run(def);
}
