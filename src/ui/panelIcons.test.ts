import { describe, expect, it } from "vitest";
import { ACTIVITY_PANELS } from "../commands/panels";

/**
 * The glyphs on the left rail (§11.4).
 *
 * ⚠ **The rail is a column of ICONS.** A label is a hover away, so the glyph is
 * the whole of what most drafters ever read — which is how §17's node graph came
 * to sit behind a SPARKLE, the one symbol that means "AI assistant" on every
 * toolbar in the industry. Draft has no assistant: §17 is a parametric graph of
 * nodes and wires, and `plan.md` Phase 7.3's assistant is unscheduled and has no
 * panel. **The button promised a feature the product does not have, to anyone who
 * read the icon rather than hovering it.**
 */
describe("what the rail's glyphs say", () => {
  it("gives every panel its OWN glyph", () => {
    // Two panels sharing an icon are indistinguishable in the one place the rail
    // shows — and a shared glyph is how the wrong one gets picked in the first
    // place: it is easier to reuse a drawing that exists than to draw one.
    const icons = ACTIVITY_PANELS.map((p) => p.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it("gives the SPARKLE to the assistant, and to nothing else", () => {
    /**
     * ⚠⚠ **CHANGED DELIBERATELY, IN THE COMMIT THAT ADDS THE PANEL — which is
     * what this case's previous wording asked for in as many words:** *"the
     * sparkle is reserved for Phase 7.3's assistant… if an assistant panel is
     * ever added, THIS is the test that should change."*
     *
     * ⚠ It reserved the glyph rather than merely forbidding it, so the
     * reservation is what is asserted now: the sparkle belongs to §7.3's panel
     * and a second claimant would take it back to the shared-glyph defect the
     * case above exists for.
     */
    const wearing = ACTIVITY_PANELS.filter((p) => p.icon === "ai").map((p) => p.id);
    expect(wearing).toEqual(["assistant"]);
  });
});
