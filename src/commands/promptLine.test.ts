import { afterEach, describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { defaultLayers } from "../engine/scene/layer";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";
import type { CommandDef } from "./types";

/**
 * ⚠⚠ **THE PROMPT LINE'S PUNCTUATION IS A LANGUAGE'S BUSINESS, NOT
 * `session.ts`'s — and nothing here would have caught it.**
 *
 * `session.ts` assembled every prompt as `` `${req.prompt}${kw}: ` ``. In English
 * that is right and always will be, which is exactly why reading the code in
 * English never flags it. **French puts a space BEFORE a colon**, and this
 * repository's own French already does so everywhere else — *"Accrochages :
 * {list}"*, *"Ouverture d'accrochage : {count} pixel"*.
 *
 * So a hardcoded `": "` would have contradicted the app's own convention on
 * **every one of the ~516 prompts at once**, and it would have read as a
 * translation-quality complaint rather than as one character in one getter.
 *
 * ⚠ Found before the prompt TEXT was migrated, which is the whole argument for
 * doing the structurally hard slice first: 516 strings would have been written
 * against an assembly that was quietly wrong.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

afterEach(resetLanguageSource);

function harness() {
  const drawing = new Drawing("Plan", "Plan");
  drawing.setLayers(defaultLayers());
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

/** A command that parks on one string prompt, with or without keywords. */
function parks(prompt: string, keywords?: string[]): CommandDef {
  return {
    id: "test.parks",
    title: "Parks",
    aliases: ["parks"],
    async run(ctx) {
      await ctx.getString({ prompt, ...(keywords ? { keywords } : {}) });
    },
  };
}

describe("⚠⚠ the prompt line is assembled by the LANGUAGE", () => {
  it("English is byte-for-byte what it always was", async () => {
    // ⚠ A regression pin, and the reason the whole suite stayed green through
    // this change: the catalogue's English format reproduces the old template
    // exactly. If that had drifted, 26 tests would have said so — and none of
    // them would have said anything about French.
    resetLanguageSource();
    const { session } = harness();
    void session.run(parks("Specify a point"));
    await settle();
    expect(session.prompt).toBe("Specify a point: ");
  });

  it("English keeps the keyword list exactly as before", async () => {
    resetLanguageSource();
    const { session } = harness();
    void session.run(parks("Specify a point", ["Hor", "Ver", "Ang"]));
    await settle();
    expect(session.prompt).toBe("Specify a point [Hor/Ver/Ang]: ");
  });

  it("⚠⚠ French puts a SPACE BEFORE THE COLON, matching its own strings", async () => {
    setLanguageSource(() => "fr-FR");
    const { session } = harness();
    void session.run(parks("Spécifiez un point"));
    await settle();
    expect(session.prompt).toBe("Spécifiez un point : ");
  });

  it("⚠ and with keywords, still spaced, brackets intact", async () => {
    setLanguageSource(() => "fr-FR");
    const { session } = harness();
    void session.run(parks("Spécifiez un point", ["Hor", "Ver", "Ang"]));
    await settle();
    expect(session.prompt).toBe("Spécifiez un point [Hor/Ver/Ang] : ");
  });

  /**
   * ⚠⚠ **The keywords inside the brackets are TYPED INPUT and never translate.**
   * This is the rule `snap.*.label` had to learn the hard way: translating what
   * a drafter types made a British prompt offer *"Centre"* and then refuse
   * `Center`. The language owns the punctuation and the order around them.
   */
  it("⚠⚠ the KEYWORDS themselves stay canonical in every language", async () => {
    setLanguageSource(() => "fr-FR");
    const { session } = harness();
    void session.run(parks("Spécifiez", ["Hor", "Ver", "Ang", "Bisect", "Offset"]));
    await settle();
    expect(session.prompt).toContain("[Hor/Ver/Ang/Bisect/Offset]");
    expect(session.keywords).toEqual(["Hor", "Ver", "Ang", "Bisect", "Offset"]);
  });

  it("⚠ a prompt with an EMPTY keyword array takes the plain form, not `[]`", async () => {
    // The old code tested `req.keywords?.length`, so an empty array fell through
    // to the plain template. Pinned because the rewrite could easily have
    // rendered `Specify [] : ` and nothing else would have noticed.
    resetLanguageSource();
    const { session } = harness();
    void session.run(parks("Specify a point", []));
    await settle();
    expect(session.prompt).toBe("Specify a point: ");
  });
});
