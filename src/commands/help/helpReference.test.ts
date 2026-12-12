import { describe, expect, it } from "vitest";
import {
  describeLines,
  helpReferenceCommand,
  overviewLines,
  unknownCommandLine,
} from "./helpReference";
import { registry } from "../registry";
import { HELP_GROUPS } from "../helpGroups";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";
import type { CommandContext, StringResult } from "../types";

/**
 * **HELP, generated.**
 *
 * ⚠⚠ Every case here defends one property: *the reference cannot claim a
 * command does something it does not, and cannot go stale about what a command
 * IS.* A written manual would satisfy none of these — which is the argument for
 * generating it, made as tests rather than as prose.
 */

function ctxAnswering(answer: StringResult) {
  const echoes: { text: string; level?: string }[] = [];
  return {
    ctx: {
      echo: (text: string, level?: string) => echoes.push({ text, level }),
      getString: async () => answer,
    } as unknown as CommandContext,
    echoes,
  };
}

const runWith = async (answer: StringResult) => {
  const h = ctxAnswering(answer);
  await helpReferenceCommand.run(h.ctx);
  return h.echoes;
};

describe("HELP describes one command", () => {
  it("gives the title and EVERY alias, not just the canonical one", () => {
    const def = registry.resolve("line")!;
    const line = describeLines(def)[0]!;
    for (const a of def.aliases) expect(line).toContain(a.toUpperCase());
  });

  /**
   * ⚠⚠ **A DRAFTER CAN REBIND A COMMAND'S NAME, and the reference must follow
   * them.** Reading `def.aliases` instead of `effectiveAliases` would print the
   * built-in name a rebound build does NOT answer to, while omitting the one it
   * does — *a reference instructing you to type a word the parser rejects*,
   * which is the same defect that keeps HELP untranslated, arriving from the
   * other direction. This is the case that made `def.aliases` wrong.
   */
  it("follows a REBOUND alias rather than the built-in one", () => {
    const before = registry.aliasOverrides();
    try {
      // ⚠ The map is ALIAS → command id, not the reverse.
      registry.setAliasOverrides({ ...before, ln: "draw.line" });
      const line = describeLines(registry.get("draw.line")!)[0]!;
      expect(line).toContain("LN");
    } finally {
      registry.setAliasOverrides(before);
    }
  });

  /**
   * ⚠⚠ **HELP can describe itself**, which is the cheapest possible check that
   * the command is registered and reachable by the name it advertises. If this
   * fails, the reference is missing from its own reference.
   */
  it("can describe itself, under both of its names", () => {
    for (const name of ["help", "?"]) {
      expect(registry.resolve(name)?.id).toBe("help.reference");
    }
  });

  it("describes a command when asked for one by name", async () => {
    const echoes = await runWith({ kind: "string", value: "circle" });
    expect(echoes.length).toBe(1);
    expect(echoes[0]!.text).toContain("CIRCLE");
  });

  /** ⚠ Whitespace is a typo, not a different command. */
  it("trims the name before looking it up", async () => {
    const echoes = await runWith({ kind: "string", value: "  circle  " });
    expect(echoes[0]!.text).toContain("CIRCLE");
  });

  /**
   * ⚠⚠ **THE CASE THAT MAKES THE TRIM LOAD-BEARING, and a surviving mutant
   * found it.** `registry.resolve` trims its own input, so a padded NAME
   * resolves either way and the case above cannot tell the two apart. **A
   * whitespace-only answer is the one that can**: untrimmed it is truthy, so
   * HELP would refuse `"   "` as an unknown command instead of showing the
   * list. *A drafter who taps space before Enter gets an error rather than the
   * reference.*
   */
  it("treats a whitespace-only answer as Enter, not as a name", async () => {
    const echoes = await runWith({ kind: "string", value: "   " });
    expect(echoes.length).toBeGreaterThan(2);
    expect(echoes.some((e) => e.level === "error")).toBe(false);
  });
});

describe("HELP refuses a name nothing answers to", () => {
  /**
   * ⚠⚠ **The two refusals are two keys, and this is why.** *"Did you mean ?"*
   * with an empty list is a dangling question mark that reads as a bug and
   * offers the drafter nothing — so the no-guess case is its own sentence
   * rather than the same one with an empty slot.
   */
  it("offers guesses when there are any", () => {
    const line = unknownCommandLine("circl");
    expect(line).toContain("circl");
    expect(line).toContain("CIRCLE");
    expect(line).toContain("?");
  });

  it("asks NOTHING when it has no guess to offer", () => {
    const line = unknownCommandLine("zzzzqqqqxxxx");
    expect(line).toContain("zzzzqqqqxxxx");
    // ⚠ The whole point: no dangling question mark.
    expect(line).not.toContain("?");
  });

  it("echoes the refusal as an ERROR, not as an answer", async () => {
    const echoes = await runWith({ kind: "string", value: "zzzzqqqqxxxx" });
    expect(echoes[0]!.level).toBe("error");
  });

  it("does nothing at all when cancelled", async () => {
    expect(await runWith({ kind: "cancelled" })).toEqual([]);
  });
});

describe("HELP with no name lists everything", () => {
  /** ⚠ Enter is a REQUEST for the list, not a cancel. */
  it("lists on an empty answer", async () => {
    const echoes = await runWith({ kind: "string", value: "" });
    expect(echoes.length).toBeGreaterThan(2);
  });

  /**
   * ⚠⚠ **THE CLAIM THE SENTENCE MAKES.** `help.echo.categories` says "{count}
   * commands in {categories} categories" — so the count must be the registry's
   * real size and there must be exactly that many group lines. **Grouped by
   * category alone this sentence was false for 73 commands.**
   */
  it("counts the whole registry, and prints one line per group", async () => {
    const lines = await overviewLines();
    expect(lines[1]).toContain(String(registry.all().length));
    // heading + count sentence + the backtick line (`askPrefix.ts`) + one line
    // per non-empty group
    expect(lines[2]).toContain("`");
    expect(lines.length).toBe(3 + HELP_GROUPS.length);
  });

  /**
   * ⚠⚠ **The reference must reach commands NO CATEGORY holds.** `SAVE` and the
   * drafting settings live in no category — they were the 73 — and a drafter who
   * cannot find SAVE in the command reference concludes Draft has no such
   * command. This is the omission the whole grouping exists to prevent.
   */
  it("reaches commands that no category holds", async () => {
    const all = (await overviewLines()).join("\n");
    for (const name of ["SAVE", "DXFOUT"]) expect(all).toContain(name);
  });

  it("names every group", async () => {
    const all = (await overviewLines()).join("\n");
    // Group names are translated; in English they are their own ids for the
    // five categories, so those at least must appear verbatim.
    for (const id of ["Draw", "Modify", "Annotate", "Structure", "Model"]) {
      expect(all).toContain(id);
    }
  });
});

/**
 * ⚠⚠ **A CANONICAL KEYWORD TRANSLATED IS AN INSTRUCTION TO TYPE A WORD THE
 * PARSER REJECTS**, and no i18n guard can see it — a fluent, wrong translation
 * looks exactly like a good one. So the reference is read in French and the
 * command NAMES must survive unchanged.
 */
describe("command names are never translated", () => {
  it("still says LINE and HELP in French", async () => {
    try {
      setLanguageSource(() => "fr-FR");
      const all = (await overviewLines()).join("\n");
      expect(all).toContain("LINE");
      expect(all).toContain("HELP");
      expect(describeLines(registry.resolve("line")!)[0]!).toContain("LINE");
    } finally {
      resetLanguageSource();
    }
  });
});
