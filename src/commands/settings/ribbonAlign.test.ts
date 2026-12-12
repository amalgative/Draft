import { describe, expect, it } from "vitest";
import { RIBBON_ALIGNMENTS } from "../../ui/ribbonLayout";
import { useSettingsStore } from "../../state/settingsStore";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { registry } from "../registry";

/**
 * ⚠⚠ **`RIBBONALIGN` had NO test at all, and that is how it was found.**
 *
 * Draft's English went US-canonical on 2026-08-21 (by ruling), so the
 * prompt keyword `Centre` became `Center`. The command turned the keyword into
 * the stored value with `res.keyword.toLowerCase() as RibbonAlign` — which had
 * been correct only because the typed word and the stored token happened to be
 * the same string.
 *
 * The stored token is **`"centre"`** and must stay: drafters already have it in
 * `settings.json` and `tokens.css` styles `.ribbon.align-centre`. So the
 * conversion would have written `"center"`, the `as RibbonAlign` cast would have
 * hidden it from the compiler, **and the whole suite would have stayed green**
 * while a drafter's ribbon quietly stopped centring.
 *
 * ⚠ The lesson is not "add a test for RIBBONALIGN". It is that
 * **`toLowerCase()` between a DISPLAY word and an IDENTITY token is a bridge
 * that works until the two spellings diverge** — and a `as` cast is what stops
 * the compiler from saying so.
 */
describe("⚠⚠ RIBBONALIGN — the typed word and the STORED token are different things", () => {
  /** Drive the real command through the real session, as its siblings do. */
  const run = async (keyword: string) => {
    const session = new CommandSession(new Drawing("d", "D"), {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    void session.run(registry.get("settings.ribbonalign")!);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    session.submitText(keyword);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    session.cancel();
    return useSettingsStore.getState().drafting.ribbonAlign;
  };

  it("every alignment it can store is one the layout knows", async () => {
    for (const kw of ["Left", "Center", "Right"]) {
      expect(RIBBON_ALIGNMENTS).toContain(await run(kw));
    }
  });

  /**
   * ⚠ The specific pair that diverged. `Center` is what a drafter TYPES;
   * `centre` is what `settings.json` holds and what the stylesheet matches.
   */
  it("⚠⚠ typing `Center` stores `centre`, NOT `center`", async () => {
    expect(await run("Center")).toBe("centre");
  });

  it("the other two are unchanged by any of this", async () => {
    expect(await run("Left")).toBe("left");
    expect(await run("Right")).toBe("right");
  });
});
