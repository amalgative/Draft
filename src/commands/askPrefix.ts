/**
 * A line that STARTS WITH A BACKTICK asks the Assistant (spec.md §10.1,
 * `plan.md` Phase 7.3).
 *
 * ⚠⚠ **THE BACKTICK, because every nearer key was taken.** `?` is HELP, `'` is
 * the transparent-command prefix and `=` starts a calculation. The owner chose
 * it on 2026-10-31, asked *"is there a key we can use to message an agent?"*.
 *
 * ⚠⚠ **AT THE TOP-LEVEL PROMPT ONLY.** While a command is running, its prompt
 * owns the line (§10.1's active state) and a backtick goes to it unchanged.
 * Two reasons, and the second is the one that decides it:
 * - A free-text prompt can legitimately take one — TEXT's contents, a layer or
 *   view name — and a rule that guessed which prompts could would be the
 *   heuristic `spaceCommits.ts` warns against.
 * - **Asking IS a command** (`ASSISTANT` holds the session while the model
 *   thinks, and its proposal must resolve before the next command starts), so
 *   there is nowhere to ask from inside another one without cancelling it — and
 *   cancelling a drafter's LINE because a prompt saw a backtick is worse than
 *   making them press Escape first.
 */
export const ASK_PREFIX = "`";

/**
 * The question a typed line asks, or null when the line is not an ask.
 *
 * ⚠ A RUN of backticks is one prefix. On a layout where the backtick is a dead
 * key, pressing it twice types two; that is the drafter reaching for the same
 * key, not quoting a backtick to the model. ⚠ `""` — a bare backtick — is an
 * ask with no question, which opens the panel's input; it is not null.
 *
 * ⚠ Pure, and in a file of its own so `ui/spaceCommits.ts` can read it without
 * importing the bus, the log and the registry — `askTheAssistant.ts` has those.
 */
export function askedQuestion(line: string): string | null {
  const s = line.trim();
  if (!s.startsWith(ASK_PREFIX)) return null;
  return s.replace(/^`+/, "").trim();
}

