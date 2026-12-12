import { isFormula } from "../engine/units/formula";
import { askedQuestion } from "../commands/askPrefix";
import type { PendingPrompt } from "../commands/session";

/**
 * Does SPACE act as Enter right now? (`spec.md` §4.2, §10.1)
 *
 * ⚠ **Space-as-Enter is a real CAD convention and stays.** A drafter types
 * `L`␣`0,0`␣ without ever reaching for Enter, and taking that away to fix the
 * case below would be the worse trade by a wide margin.
 *
 * ⚠⚠ **But it must NOT apply while a command is asking for free text**, and this
 * is where it was wrong. The rule used to be "space commits unless the text
 * already contains a space" — a heuristic that can never fire, because the FIRST
 * space is what it was meant to protect. **Found by driving the app**: naming a
 * version "issued for tender" recorded a version called "issued" and then ran
 * `for` and `tender` as commands, answering `Unknown command "tender"`. Nothing
 * failed. The drafter simply got a version with the wrong name and two errors
 * they did not cause.
 *
 * ⚠ **The prompt's own KIND decides**, rather than the text being guessed at.
 * The session already knows it asked for a string — `getString` sets it — so the
 * answer is read from the question rather than inferred from the answer.
 *
 * ## ⚠⚠⚠ AND ONE EXCEPTION THE KIND CANNOT SEE: A FORMULA BEING COMPOSED
 *
 * `=1200 / 3` is a length (`engine/units/formula.ts`). At a radius prompt the
 * rule above commits on the space after `1200`, and **that is a silently wrong
 * answer, not an error**: `=1200` parses as the distance 1200, so the command
 * takes it, completes, and says nothing. A drafter who meant 400 gets a circle
 * three times too big and no indication anything happened.
 *
 * ⚠ Found by DRIVING, exactly like the bug above it, and the reproduction is
 * worth keeping: `CIRCLE`, `0,0`, then `=1200`␣ echoes `> =1200` at *"Specify
 * radius"* and returns straight to `Command:` with no error in the log.
 *
 * ⚠⚠ **This is not the heuristic the header warns about.** The old rule guessed
 * a drafter's intent from whether their text happened to contain a space —
 * unknowable, and wrong on the first one. A leading `=` is the opposite: it is
 * an explicit declaration the drafter typed, and the whole formula feature
 * already rests on it meaning exactly one thing. Reading a mark someone put
 * there on purpose is not guessing.
 *
 * ⚠ The cost is that Enter, not space, finishes a formula. That is a real break
 * in the `L`␣`0,0`␣ rhythm and it is the smaller loss by a long way: a space
 * inside a formula is now a character (harmless — the grammar ignores
 * whitespace), where before it was a wrong number.
 */
export function spaceCommits(kind: PendingPrompt["kind"] | null, text: string): boolean {
  if (!text.length) return false;
  // ⚠ Both free-text kinds, not just "string". `editText` edits an existing
  // label, and a label with a space in it is the ordinary case there.
  if (kind === "string" || kind === "editText") return false;
  // ⚠ Checked for EVERY kind including `null`. A drafter who has typed `=` is
  // writing an expression wherever they are standing, and there is no prompt at
  // which committing half of one is the better answer.
  if (isFormula(text)) return false;
  // ⚠ A question for the Assistant (`commands/askPrefix.ts`) is free text by
  // the same kind of declaration — a leading backtick — but ONLY at the idle
  // prompt, because that is the only place the backtick means it. Inside a
  // command a backtick is that command's character and the rules above stand.
  if (kind === null && askedQuestion(text) !== null) return false;
  return true;
}
