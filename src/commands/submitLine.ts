import { t } from "../i18n/t";
import { registry } from "./registry";
import { evaluateFormula, isFormula } from "../engine/units/formula";
import { appendLogLines } from "../state/commandLog";
import type { CommandSession } from "./session";
import { answerHotGrip } from "./hotGripInput";
import { askedQuestion } from "./askPrefix";
import { askTheAssistant } from "./askTheAssistant";

/**
 * What one line typed at the command line DOES (spec.md §10.1).
 *
 * ⚠⚠ **This was a `useCallback` inside `App.tsx`**, which was fine while the
 * only thing that could type a line was a person. §10.4's `[OPEN]` asks for a
 * saved run of inputs to be REPLAYED, and a replay is a second caller — so the
 * rule had to be somewhere both could reach, or there would be two answers to
 * "what does this line mean" and a macro would diverge from typing the same
 * thing by hand.
 *
 * **The rule itself is §10.1's**: while a command is running the input belongs to
 * IT and alias lookup is suspended; an idle line resolves to a command. Getting
 * that wrong in a replay would make `LINE` mid-command mean "start a line"
 * instead of "the point named LINE is not a point".
 */
export function submitLine(session: CommandSession, text: string): void {
  // ⚠ Named `line`, not `t`: `noShadowedT` forbids binding `t` in a file that
  // imports the translator, and aliasing the IMPORT is not enough — the guard
  // is about the binding, which is the thing that actually makes `t(...)`
  // impossible to write inside the scope.
  const line = text.trim();
  if (!session.isBusy && line) {
    // §10.1: a line starting with a backtick asks the Assistant — FIRST, so no
    // hot grip, formula or alias can claim it. ⚠ Idle only: inside a running
    // command the line is that command's (`askPrefix.ts` says why).
    const question = askedQuestion(line);
    if (question !== null) {
      // void-safe: session.run — askTheAssistant returns its promise; see sessionRunNeverRejects.test.ts
      void askTheAssistant(session, question, line, true);
      return;
    }
    // §6.11: a coordinate, distance, angle or factor typed at a HOT GRIP answers
    // the grip (`hotGripInput.ts`) — FIRST, so `=10/2` at a hot Move is a
    // distance as it would be at MOVE's own prompt. A command name is not one,
    // and goes on to run.
    if (answerHotGrip(session, line)) return;
    if (isFormula(line)) return answerFormula(line);
    const def = registry.resolve(line);
    if (def) {
      void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
      return;
    }
    appendLogLines([
      { text: line, kind: "input" },
      { text: t("commandLine.refuse.unknownCommand", { command: line }), kind: "error" },
    ]);
    return;
  }
  session.submitText(text);
}

/**
 * `=1200/3` typed with NO command running (spec.md §10.1).
 *
 * ⚠⚠ **It answered *Unknown command "=1200/3"* until 2026-08-29**, which is the
 * worst available answer: the calculator ships, `coords.ts` reaches it at every
 * length prompt, and a drafter meeting a calculator tries it at the command line
 * FIRST. Being told the thing does not exist teaches that it does not exist.
 *
 * ⚠⚠ **Asked BEFORE `registry.resolve`, and never as a fallback from it.** That
 * is `coords.ts`'s rule at the other seam, for its reason: the two languages
 * disagree about the same characters on purpose, and a fallback silently picks
 * the winner. Here it also means no alias can ever shadow the calculator — a
 * command named `=` would be resolved first under the other order, and nothing
 * would say why arithmetic had stopped working.
 *
 * ⚠⚠⚠ **A FORMULA THAT DOES NOT PARSE IS NOT AN UNKNOWN COMMAND.** `=1+` is a
 * drafter asking for arithmetic and getting it wrong; answering *Unknown
 * command "=1+"* would send them looking for a command called `=1+`. The two
 * failures are different and are told apart here rather than at the catalogue.
 *
 * ⚠ **The result is a PLAIN NUMBER, deliberately unitless.** `formatLength`
 * exists and was rejected: arithmetic has no unit, and rendering `=2*3` as
 * `6 mm` would invent a fact the drafter never gave. At a length PROMPT the
 * drawing's units interpret it, and that is the prompt's business, not the
 * calculator's.
 *
 * ⚠ Rounded to six decimals and trimmed, because `=10/3` is
 * 3.3333333333333335 in IEEE 754 and a command line that answers with seventeen
 * significant figures is answering a question nobody asked. Six survives every
 * length a drawing holds.
 */
function answerFormula(line: string): void {
  const value = evaluateFormula(line);
  appendLogLines([
    { text: line, kind: "input" },
    value === null
      ? { text: t("commandLine.refuse.badFormula", { formula: line }), kind: "error" }
      : { text: t("commandLine.formula.result", { value: formatResult(value) }), kind: "info" },
  ]);
}

/**
 * ⚠ `Number(...)` around `toFixed` is what drops the trailing zeros: `toFixed`
 * alone renders 400 as `400.000000`. Not `Intl` — `numbersAndDates.test.ts`
 * carries the argument that Draft does not localise numbers, because a decimal
 * comma is the coordinate separator and a localised length IS a point.
 */
const formatResult = (v: number): string => String(Number(v.toFixed(6)));
