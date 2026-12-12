import { t, tPlural } from "../i18n/t";
import { submitLine } from "./submitLine";
import { appendLog } from "../state/commandLog";
import type { CommandSession } from "./session";
import { replayInFlight, replayRecord, setReplay } from "./replayState";

/**
 * Replaying a saved run of inputs (spec.md §10.4's `[OPEN]`).
 *
 * ⚠⚠ **The reason this is its own module and not four lines inside `MACRO`: the
 * command doing the replaying is ITSELF a running command.** `MACRO Run` holds
 * the session while it asks which macro; feeding the first replayed line at that
 * moment answers `MACRO`'s own prompt with it. So a replay cannot happen inside
 * the command that starts it — it has to be handed off and run after that
 * command has returned, which is a scheduler however small.
 *
 * **The handoff is `start()` returning immediately** and the loop running on its
 * own. `MACRO Run` finishes, the session goes idle, and the first line lands on
 * an idle session exactly as if it had been typed.
 *
 * ⚠ **One line at a time, each awaiting a MACROTASK.** Commands are async — they
 * `await ctx.getPoint()` — so a line submitted in the same tick as the previous
 * one arrives before the command has posted the prompt that would receive it, and
 * is swallowed. A `setTimeout(0)` between lines lets every already-resolved
 * promise run. **This is a pacing heuristic and it is written down as one**: it
 * is right for the drawing and editing commands a macro is made of, and a command
 * that awaited real IO mid-sequence would outrun it. The failure is visible and
 * abortable rather than silent, which is why it is acceptable.
 */

/**
 * ⚠ **The flag lives in `replayState.ts`, a LEAF.** A command that needs to know
 * whether it is being replayed cannot import this module: it reaches
 * `submitLine`, which reaches the registry, which imports every command — and
 * the cycle leaves the registry running with half its commands `undefined`.
 * `PLOT` asks, because it opens a dialog for a drafter and must not for a macro.
 */
export { replayInFlight } from "./replayState";

/**
 * Stop a replay. Escape routes here, and so does starting another.
 *
 * ⚠ A macro that is drawing when a drafter panics must stop on the key they will
 * actually press. Returns whether anything was stopped, so the caller can say.
 */
export function abortReplay(): boolean {
  const running = replayRecord();
  if (!running) return false;
  running.abort = true;
  return true;
}

/** A macrotask — long enough for an awaited prompt to be posted. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/**
 * Play `lines` into the session, one at a time. Returns when the run ends.
 *
 * ⚠ **Refuses to nest.** A macro that ran another macro through this would
 * interleave two streams into one session, and neither would be the sequence
 * anybody saved. The refusal is reported rather than silent.
 */
export async function replay(
  session: CommandSession,
  name: string,
  lines: readonly string[],
): Promise<{ played: number; aborted: boolean; refused: boolean }> {
  if (replayInFlight()) return { played: 0, aborted: false, refused: true };
  const state = { abort: false, name };
  setReplay(state);
  let played = 0;
  try {
    for (const line of lines) {
      if (state.abort) break;
      // ⚠ Settle BEFORE the first line too, not only between them: `start()` is
      // called from inside `MACRO Run`, so the command that scheduled this has
      // not returned yet at the moment the loop begins.
      await settle();
      if (state.abort) break;
      submitLine(session, line);
      played++;
    }
    // A macro whose last command is still waiting for input leaves the session at
    // a prompt, which is correct — the drafter finishes it. Nothing is cancelled
    // on their behalf.
    await settle();
  } finally {
    setReplay(null);
  }
  return { played, aborted: state.abort, refused: false };
}

/**
 * Hand a replay off to run AFTER the caller returns, and say what happened.
 *
 * The entry point `MACRO Run` uses. It does not await, because awaiting would be
 * the very re-entrancy this module exists to avoid.
 */
export function start(session: CommandSession, name: string, lines: readonly string[]): void {
  void replay(session, name, lines).then(({ played, aborted, refused }) => {
    if (refused) {
      appendLog({ text: t("macro.refuse.alreadyRunning"), kind: "error" });
      return;
    }
    appendLog({
      text: aborted
        ? t("macro.echo.stopped", {
            name,
            played,
            lines: tPlural("count.lines", lines.length),
          })
        : t("macro.echo.finished", { name, lines: tPlural("count.lines", played) }),
      kind: aborted ? "error" : "info",
    });
  });
}
