import { describe, expect, it } from "vitest";
import { windowOwnsEscape } from "./escapeRouting";

/**
 * Who owns Escape (spec.md §10.2).
 *
 * ⚠ **ONE KEYPRESS USED TO CALL `session.cancel()` TWICE** — `CommandLine`'s
 * handler and `App.tsx`'s window `keydown` both ran, because `preventDefault()`
 * does not stop a listener bound to `window`. Invisible for a command that ends
 * on its first cancel; fatal for any command that LOOPS, where the second cancel
 * kills the prompt the first one caused to be re-posted.
 */
const INPUT = { id: "the command input" };
const CANVAS = { id: "the drawing canvas" };

describe("Escape aimed at the command input", () => {
  it("is NOT the window's to act on — CommandLine already handled it", () => {
    expect(windowOwnsEscape({ key: "Escape", target: INPUT }, INPUT)).toBe(false);
  });

  it("IS the window's when the canvas has it, which is what makes Escape work mid-drag", () => {
    // ⚠ The half that must NOT change. The window listener exists so a drafter
    // can abandon a pick or a drag without first clicking the command line, and
    // a fix that silenced it everywhere would trade one defect for a worse one.
    expect(windowOwnsEscape({ key: "Escape", target: CANVAS }, INPUT)).toBe(true);
  });

  it("IS the window's when there is no command input at all", () => {
    // A pane with the command line closed (§11.6) still has to answer Escape.
    expect(windowOwnsEscape({ key: "Escape", target: CANVAS }, null)).toBe(true);
    expect(windowOwnsEscape({ key: "Escape", target: INPUT }, null)).toBe(true);
    expect(windowOwnsEscape({ key: "Escape", target: INPUT }, undefined)).toBe(true);
    // ⚠ And with NO TARGET EITHER, which is the case the explicit null check
    // exists for: without it `null !== null` is false and the window would
    // decline an Escape that nothing else is going to handle. A mutation
    // deleting that check survives on every other case here.
    expect(windowOwnsEscape({ key: "Escape", target: null }, null)).toBe(true);
    expect(windowOwnsEscape({ key: "Escape", target: undefined }, undefined)).toBe(true);
  });
});

describe("every other key is untouched", () => {
  // ⚠ This answers ONLY the Escape question. The same window handler dispatches
  // every §11.1 keybinding below it, and a rule that also suppressed those at the
  // command line would silently break every shortcut a drafter uses while typing.
  it("routes a non-Escape key to the window even from the input", () => {
    for (const key of ["Enter", "F3", "a", "Tab", "ArrowUp", "Delete"]) {
      expect(windowOwnsEscape({ key, target: INPUT }, INPUT)).toBe(true);
    }
  });

  it("is not fooled by a key whose name merely CONTAINS Escape", () => {
    expect(windowOwnsEscape({ key: "Esc", target: INPUT }, INPUT)).toBe(true);
    expect(windowOwnsEscape({ key: "Escapes", target: INPUT }, INPUT)).toBe(true);
  });
});

/**
 * ⚠ **A SOURCE SWEEP, because the failure mode is WIRING.** The rule above is an
 * ordinary function with ordinary assertions — but nothing stops a later edit
 * calling `session.cancel()` in that effect unconditionally again, which is
 * exactly the state this commit found. `activeLimits` (§2.3) and
 * `colorSpace` (§16.7) are gated the same way and for the same reason.
 */
const SOURCES: Record<string, string> = import.meta.glob("./**/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("App.tsx routes Escape through the rule", () => {
  it("guards its cancel rather than calling it unconditionally", () => {
    const key = Object.keys(SOURCES).find((p) => /(^|\/)App\.tsx$/.test(p));
    expect(key, "App.tsx moved — this sweep needs to find it").toBeDefined();
    const src = SOURCES[key!];

    // The Escape branch of the window handler, up to its `return`.
    const branch = /if \(e\.key === "Escape"\) \{([\s\S]*?)\n      \}/.exec(src);
    expect(branch, "App.tsx's window Escape branch is not where this expects it").toBeTruthy();
    // ⚠ **COMMENTS STRIPPED FIRST, and a mutation is what taught me to.** The
    // branch carries a comment explaining the rule — and that comment contains
    // the word `windowOwnsEscape`, so a sweep reading the raw text passed while
    // the CODE below it cancelled unconditionally. **When a test asserts a
    // phrase, ask what else contains that phrase**; here the answer was my own
    // explanation of the thing being asserted.
    const body = branch![1]
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");

    // A vacuity guard: the branch must still be the one that cancels at all.
    expect(body).toContain("session.cancel()");
    expect(
      body,
      "App.tsx cancels on Escape without asking windowOwnsEscape — one keypress " +
        "will cancel twice and every looping command will exit early (§10.2)",
    ).toContain("windowOwnsEscape");
  });
});
