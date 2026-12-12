import { describe, expect, it } from "vitest";
import { styleCommand } from "./textCommands";
import { Drawing } from "../../engine/scene/drawing";
import type { CommandContext } from "../types";

/**
 * ⛔⛔ **`STYLE` STORED THE TYPED FONT NAME RAW, and nothing watched it.**
 *
 * A drafter naming a font their office has produced a drawing that renders as
 * whatever the next machine substitutes, with nothing said. `fontStackFor` is the
 * rule that fixes it and `fontFamily.test.ts` pins the rule — **but the rule being
 * right is not the command using it.**
 *
 * ⚠⚠ **This file exists because a mutation showed the wiring was unwatched.**
 * Reverting both call sites to `font: font.value` left the whole suite green; the
 * only thing that failed was `tsc`, on the now-unused import. **That is a false
 * kill** — deleting the import too would have made the revert completely silent.
 * A rule tested in isolation and a command that calls it are two facts, and only
 * one of them was checked.
 */

/** A context that answers each prompt in order and records what history got. */
function harness(
  fontTyped: string,
  existing?: { name: string; font: string },
  /** Keyword answers served BEFORE the font, one per prompt. `?` lists and re-asks. */
  keywordsFirst: readonly string[] = [],
) {
  const drawing = new Drawing("d", "D");
  if (existing) {
    drawing.addTextStyle({
      id: existing.name,
      name: existing.name,
      font: existing.font,
      height: 2.5,
      widthFactor: 1,
      obliqueAngle: 0,
      bold: false,
      italic: false,
      underline: false,
    });
  }
  const executed: unknown[] = [];
  const echoes: string[] = [];
  // ⚠ Order matters: the command asks for the NAME, then the FONT. Any keyword
  // answers are served in between, because `?` re-asks the SAME prompt.
  const answers: { kind: "string" | "keyword"; value: string }[] = [
    { kind: "string", value: existing ? existing.name : "NewStyle" },
    ...keywordsFirst.map((k) => ({ kind: "keyword" as const, value: k })),
    { kind: "string", value: fontTyped },
  ];
  let nth = 0;
  const ctx = {
    drawing,
    echo: (m: string) => echoes.push(m),
    getString: async () => {
      const a = answers[nth++] ?? { kind: "string" as const, value: "" };
      return a.kind === "keyword"
        ? { kind: "keyword" as const, keyword: a.value }
        : { kind: "string" as const, value: a.value };
    },
    // Height, width factor and oblique all take their defaults.
    getValue: async () => ({ kind: "default" as const }),
    history: {
      execute: (c: unknown) => {
        executed.push(c);
        // ⚠ `do()`, not `execute()` — `history.ts`'s `Command` names it that way,
        // and a harness calling the wrong one records the command and applies
        // nothing, which reads exactly like the command never writing.
        (c as { do: () => void }).do();
      },
    },
  } as unknown as CommandContext;
  return { ctx, drawing, executed, echoes };
}

const fontOf = (d: Drawing, name: string): string =>
  d.textStyles().find((s) => s.name === name)?.font ?? "";

describe("⛔⛔ STYLE stores a font STACK, not the bare name typed", () => {
  it("⛔⛔ a NEW style gets a generic fallback appended", async () => {
    const { ctx, drawing } = harness("Frutiger");
    await styleCommand.run(ctx);
    expect(
      fontOf(drawing, "NewStyle"),
      "the typed name was stored bare — it will render as a substitute elsewhere",
    ).toBe("Frutiger, sans-serif");
  });

  it("⛔⛔ an EXISTING style's font is replaced with a stack, not a bare name", async () => {
    const { ctx, drawing } = harness("Frutiger", {
      name: "Titles",
      font: '"Helvetica Neue", Helvetica, Arial, sans-serif',
    });
    await styleCommand.run(ctx);
    expect(fontOf(drawing, "Titles")).toBe("Frutiger, sans-serif");
  });

  /**
   * ⚠ The generic is INHERITED, so picking a new face for a monospace style does
   * not quietly make it proportional. The rule is `fontFamily.test.ts`'s; this
   * asserts the command carries it through rather than flattening to sans-serif.
   */
  it("⚠ a monospace style stays monospace when its face changes", async () => {
    const { ctx, drawing } = harness("Courier Prime", {
      name: "Mono",
      font: "Courier New, monospace",
    });
    await styleCommand.run(ctx);
    expect(fontOf(drawing, "Mono")).toBe("Courier Prime, monospace");
  });

  /**
   * ⛔ Quotes are the measured half: a quoted family never matches fontconfig, so
   * `"Frutiger", Arial` plots in Arial with the font installed and nothing said.
   */
  it("⛔ a quoted name typed by a drafter is stored unquoted", async () => {
    const { ctx, drawing } = harness('"Frutiger"');
    await styleCommand.run(ctx);
    expect(fontOf(drawing, "NewStyle")).toBe("Frutiger, sans-serif");
  });

  /** ⚠ The vacuity guard — without it every assertion above passes on an empty drawing. */
  it("⚠ the command really ran and really wrote a style", async () => {
    const { ctx, drawing, executed } = harness("Frutiger");
    await styleCommand.run(ctx);
    expect(executed.length, "history saw nothing — the command did not reach its write").toBe(1);
    expect(drawing.textStyles().some((s) => s.name === "NewStyle")).toBe(true);
  });
});

/**
 * ⛔⛔ **`?` HAS TO RUN, AND NOTHING WAS DRIVING IT.** The listing is the whole
 * reason `fonts_available` exists — without it the only way to name a font is to
 * already know it is installed — and a keyword branch nothing exercises is the
 * same unwatched wiring this file was created for one commit earlier.
 */
describe("⛔ STYLE's font prompt lists what this machine has", () => {
  it("⛔⛔ `?` echoes, then RE-ASKS — it does not consume the font answer", async () => {
    const { ctx, drawing, echoes } = harness("Frutiger", undefined, ["?"]);
    await styleCommand.run(ctx);
    expect(echoes.length, "`?` echoed nothing").toBeGreaterThan(0);
    // ⛔ The re-ask is the half that breaks silently: a `?` that fell through
    // would store the KEYWORD as the font, or store nothing at all.
    expect(fontOf(drawing, "NewStyle")).toBe("Frutiger, sans-serif");
  });

  it("⚠ `?` twice still re-asks, and still reaches the font", async () => {
    const { ctx, drawing } = harness("Frutiger", undefined, ["?", "?"]);
    await styleCommand.run(ctx);
    expect(fontOf(drawing, "NewStyle")).toBe("Frutiger, sans-serif");
  });

  /**
   * ⚠⚠ **THE HONEST LIMIT.** `hasTauri()` is false under vitest, so
   * `fontsAvailable()` answers an empty list here and this exercises the
   * NO-FONTS branch. That is the branch every Windows, macOS and browser build
   * takes, so it is worth pinning — **but the populated list is NOT covered by
   * any test in this suite** and needs a Tauri runtime. The Rust side tests the
   * enumeration itself.
   */
  it("⚠ with no fontconfig it says so rather than showing an empty list", async () => {
    const { ctx, echoes } = harness("Frutiger", undefined, ["?"]);
    await styleCommand.run(ctx);
    expect(echoes.some((e) => e.includes("does not list its fonts"))).toBe(true);
  });
});

/**
 * ⛔⛔ **THE SILENT SUBSTITUTION IS THE WHOLE DEFECT.** A font this machine lacks
 * was stored, resolved to something else by fontconfig, and plotted without a
 * word. The warning is what makes that visible — and it must NOT refuse, because
 * a drafter may legitimately name a font their client has and this machine does
 * not.
 *
 * ⚠ These drive the NO-FONTCONFIG case (`hasTauri()` is false under vitest), so
 * what they pin is the half that must stay SILENT: an empty list means "cannot
 * ask", not "an empty computer", and warning then would fire on every Windows and
 * macOS build about every font they have.
 */
describe("⛔ a font this machine does not have is named, not swallowed", () => {
  it("⛔⛔ with no list available it does NOT warn — empty is 'cannot ask'", async () => {
    const { ctx, echoes } = harness("Frutiger");
    await styleCommand.run(ctx);
    expect(
      echoes.some((e) => e.includes("is not installed here")),
      "warned on a machine that cannot list its fonts — that fires for everyone on Windows",
    ).toBe(false);
  });

  it("⚠ and it still stores the font — a warning is not a refusal", async () => {
    const { ctx, drawing } = harness("Frutiger");
    await styleCommand.run(ctx);
    expect(fontOf(drawing, "NewStyle")).toBe("Frutiger, sans-serif");
  });
});
