import { afterEach, describe, expect, it } from "vitest";
import { AddEntitiesCommand } from "./entityCommands";
import { History } from "./history";
import { createDrawing } from "../scene/drawing";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";

afterEach(resetLanguageSource);

/**
 * ⚠⚠ **THE UNDO/VERSION LABELS ARE CANONICAL IN EVERY LANGUAGE — a ruling,
 * 2026-08-21. It is a DECISION, and this test exists so nobody "fixes" it.**
 *
 * The History panel shows `Line` where the ribbon shows *Ligne*, and that is
 * correct. It reads exactly like a missed string, which is why it needs a guard
 * with the reasoning attached rather than a comment somewhere:
 *
 * `session.ts` appends this label into the **version log**, `versionLog.ts`
 * serialises it into the drawing, and `net/applyIncoming.ts` carries it across
 * the collaboration seam. **It is written into a file other people open.**
 * Translating it in place would give a French drafter and an English colleague
 * **different words for the same shared commit**, and would show one drafter
 * their own past in two languages the first time they changed the setting.
 *
 * Same category as the status-bar chips, command names and prompt keywords:
 * **typed and PERSISTED vocabulary is canonical.** The difference from a command
 * TITLE — which does translate — is that a title is only ever read, while this
 * is stored.
 *
 * ⚠ **What this CANNOT see:** it exercises `AddEntitiesCommand`, which is the
 * shape every draw command uses. A command class that built its label through
 * `t(...)` and is not constructed here would pass. The rule is the interface
 * doc on `Command.label`, and this is the teeth on the common path.
 */
describe("⚠⚠ undo/version labels stay canonical — a ruling, do not migrate", () => {
  /**
   * ⚠⚠ **NO label argument, and that is the whole test.**
   *
   * The first version of this passed `"Line"` in and asserted `"Line"` came
   * back — which is a string I supplied being returned to me, in any language,
   * for ever. **It went green with the label deliberately made
   * language-dependent**, which is how it was caught: a teeth check that passes
   * IS the finding.
   *
   * The label a migration would actually touch is the one the class BUILDS —
   * `"Add object"` — so that is the one this exercises.
   */
  const labelAfterExecute = (tag: "en-US" | "fr-FR"): string => {
    setLanguageSource(() => tag);
    const drawing = createDrawing();
    const history = new History();
    history.execute(new AddEntitiesCommand(drawing, []));
    return history.entries()[0].label;
  };

  it("covers something — the class BUILT a label rather than echoing one", () => {
    expect(labelAfterExecute("en-US")).toBe("Add object");
  });

  it("⚠⚠ and the SAME label comes back in French", () => {
    expect(labelAfterExecute("fr-FR")).toBe("Add object");
  });

  /**
   * ⚠ The half that says why, in code: the label a drafter's colleague reads is
   * the label their own machine wrote. A test that only checked one language
   * would go green the day somebody made the label language-dependent.
   */
  it("⚠ so two drafters in two languages record the same word for one commit", () => {
    expect(labelAfterExecute("fr-FR")).toBe(labelAfterExecute("en-US"));
  });
});
