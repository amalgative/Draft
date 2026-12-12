import { beforeEach, describe, expect, it } from "vitest";
import { submitLine } from "./submitLine";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { logLines, resetLog } from "../state/commandLog";
import { registry } from "./registry";

/**
 * ⚠⚠ **`=1200/3` AT THE IDLE COMMAND LINE ANSWERED *Unknown command* UNTIL
 * 2026-08-29**, and that was the worst available answer.
 *
 * The calculator ships. `coords.ts` reaches it at every length prompt. But a
 * drafter who has just learned an application has a calculator tries it at the
 * COMMAND LINE first, and being told the thing does not exist teaches that it
 * does not exist. The feature was reachable and unfindable at the same time.
 *
 * ## ⚠ What this guards that `formula.test.ts` cannot
 *
 * The evaluator has 31 tests and every one of them passes a string straight to
 * `evaluateFormula`. **None of them goes through `submitLine`**, which is the
 * only door a typed line uses — so the arithmetic was proved and the route to
 * it was not. This file is about the ROUTE.
 */

function harness() {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return session;
}

/** The log's last line — what the drafter is left looking at. */
const lastText = (): string => logLines()[logLines().length - 1]?.text ?? "";
const lastKind = (): string => logLines()[logLines().length - 1]?.kind ?? "";

beforeEach(() => resetLog());

describe("⛔ a formula typed with no command running is worked out", () => {
  it("⚠ CONTROL — the harness really reaches submitLine's idle branch", () => {
    // ⚠ Carries weight: if the session reported busy, every assertion below
    // would pass through `submitText` and this file would be testing nothing.
    const session = harness();
    expect(session.isBusy, "the session is busy — the idle branch is unreachable").toBe(false);
  });

  it("⛔ =1200/3 answers 400, not \"Unknown command\"", () => {
    submitLine(harness(), "=1200/3");
    expect(
      lastText(),
      "the calculator ships and is reached at every length prompt, but the command line — where " +
        "a drafter tries it FIRST — said it did not exist",
    ).toBe("= 400");
    expect(lastKind()).toBe("info");
  });

  it("⚠ the line the drafter typed is echoed above the answer", () => {
    submitLine(harness(), "=2*3");
    const texts = logLines().map((l) => l.text);
    expect(texts).toEqual(["=2*3", "= 6"]);
  });

  /**
   * ⚠⚠ **A FORMULA THAT DOES NOT PARSE IS NOT AN UNKNOWN COMMAND.** `=1+` is a
   * drafter asking for arithmetic and getting it wrong. Answering *Unknown
   * command "=1+"* would send them looking for a command called `=1+`, which is
   * a worse lie than the one this whole file exists to remove.
   */
  it("⛔ a broken formula is refused AS a formula, not as a missing command", () => {
    submitLine(harness(), "=1+");
    expect(lastKind()).toBe("error");
    expect(lastText()).toContain("=1+");
    expect(
      lastText(),
      "a malformed expression was reported as a missing COMMAND — the drafter will go looking " +
        "for one called `=1+`",
    ).not.toContain("Unknown command");
  });

  /**
   * ⚠⚠ **The rounding, and it is not cosmetic.** `10/3` is
   * 3.3333333333333335 in IEEE 754. A command line answering with seventeen
   * significant figures is answering a question nobody asked, and it is the
   * kind of output a drafter copies into a prompt.
   */
  it("⚠ an inexact result is rounded and its trailing zeros trimmed", () => {
    submitLine(harness(), "=10/3");
    expect(lastText()).toBe("= 3.333333");
    resetLog();
    // ⚠ And an exact one does NOT gain decimals — `toFixed` alone renders this
    // as `400.000000`.
    submitLine(harness(), "=800/2");
    expect(lastText()).toBe("= 400");
  });

  /**
   * ⚠⚠⚠ **THE ORDER IS THE INVARIANT, and it is what stops an alias shadowing
   * the calculator.**
   *
   * `isFormula` is asked BEFORE `registry.resolve`, never as a fallback from
   * it — `coords.ts` makes the same choice at the other seam and says why. Under
   * the other order a command answering to a string beginning with `=` would
   * win, and nothing would say why arithmetic had stopped working.
   *
   * ⚠⚠ **Proved through §11.1's ALIAS OVERRIDES rather than by registering a
   * command, and the first version did register one.** `CommandRegistry` has no
   * `unregister` — `register` only ever adds — so a planted command lives in a
   * module-level singleton for the rest of the worker's life, visible to every
   * later test in the process. The plant would have proved this invariant by
   * permanently poisoning a shared registry, which is a worse defect than the
   * one it guards. `setAliasOverrides` is restorable, and `resolve` consults it
   * FIRST, so it is a strictly stronger shadow than an alias anyway.
   */
  it("⛔ an alias override pointing at `=1200/3` cannot shadow the calculator", () => {
    const before = registry.aliasOverrides();
    try {
      registry.setAliasOverrides({ "=1200/3": "draw.line" });
      expect(
        registry.resolve("=1200/3")?.id,
        "the override did not take — this test is aimed at nothing",
      ).toBe("draw.line");
      submitLine(harness(), "=1200/3");
      expect(
        lastText(),
        "a resolvable alias beat the calculator. `isFormula` must be asked BEFORE " +
          "`registry.resolve`, or arithmetic stops working the day somebody binds a `=` alias",
      ).toBe("= 400");
    } finally {
      // ⚠ Restored whatever was there, not reset to `{}` — this is a singleton
      // shared with every other test in the worker.
      registry.setAliasOverrides(before);
    }
  });

  /**
   * ⚠ Not a formula, so nothing changes: the ordinary refusal still happens.
   * Without this the branch could swallow every unknown command and report it as
   * arithmetic.
   */
  it("⚠ a genuinely unknown command is still an unknown command", () => {
    submitLine(harness(), "NOSUCHCOMMAND");
    expect(lastKind()).toBe("error");
    expect(lastText()).toContain("NOSUCHCOMMAND");
    expect(lastText()).not.toContain("=");
  });
});
