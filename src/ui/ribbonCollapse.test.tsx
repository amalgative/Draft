import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AnyPanel, CollapsedPanel } from "./Ribbon";
import {
  NOTHING_COLLAPSED,
  NOTHING_HIDDEN,
  collapseGroup,
  groupKey,
  hiddenCount,
  isGroupCollapsed,
  visibleGroups,
} from "./ribbonCustom";
import type { CommandGroup } from "../commands/groups";

/**
 * §11.3a's per-panel collapse. Two things are asserted here and they are not the
 * same kind of claim.
 *
 * ⛔⛔ **COLLAPSED IS NOT HIDDEN** — the product rule, and the one a future
 * refactor is most likely to break by folding the two states into one record.
 *
 * ⛔⛔ **A COLLAPSED PANEL STILL CARRIES `.ribbon-panel`** — an implementation
 * coupling with a silent failure mode. The overflow measurement counts
 * `:scope > .ribbon-panel` and **refuses to measure at all unless it finds one
 * per group**, so a collapsed panel that dropped the class would make the ribbon
 * render every panel and never measure again. Nothing would throw; the overflow
 * would just stop working.
 */
const GROUP: CommandGroup = { title: "Lines", commands: ["draw.line", "draw.polyline"] };

const props = {
  group: GROUP,
  category: "Draw" as const,
  run: () => {},
  unavailable: () => null,
  known: () => true,
  hidden: NOTHING_HIDDEN,
  onContext: () => {},
  size: 20,
};

describe("⛔⛔ collapsed is not hidden", () => {
  it("⛔ a collapsed group is STILL a visible group", () => {
    const key = groupKey("Draw", "Lines");
    const collapsed = collapseGroup(NOTHING_COLLAPSED, key);
    expect(isGroupCollapsed(collapsed, key), "the fixture did not collapse anything").toBe(true);
    expect(
      visibleGroups("Draw", NOTHING_HIDDEN, () => true).some((g) => g.title === "Lines"),
      "collapsing a panel removed it from the ribbon — that is hiding",
    ).toBe(true);
  });

  it("⛔ collapsing does not add to the HIDDEN count a drafter is shown", () => {
    const collapsed = collapseGroup(NOTHING_COLLAPSED, groupKey("Draw", "Lines"));
    expect(collapsed).toHaveLength(1);
    expect(
      hiddenCount(NOTHING_HIDDEN),
      '"Show everything hidden (N)" counted a panel that is still on screen',
    ).toBe(0);
  });

  it("⚠ collapse toggles off again, and is keyed by category as well as title", () => {
    const a = groupKey("Draw", "Edit");
    const b = groupKey("Modify", "Edit");
    let c = collapseGroup(NOTHING_COLLAPSED, a);
    expect(isGroupCollapsed(c, b), "two groups named Edit collapsed as one").toBe(false);
    c = collapseGroup(c, a, false);
    expect(isGroupCollapsed(c, a), "collapse would not toggle back off").toBe(false);
  });
});

describe("⛔⛔ a collapsed panel stays measurable", () => {
  /**
   * ⚠⚠ **THE FIRST VERSION OF THIS TEST WAS BLIND, and only mutation showed it.**
   * It asserted `/class="[^"]*\bribbon-panel\b/`, which **matches inside
   * `ribbon-panel-collapsed`** — `-` is a non-word character, so the word
   * boundary falls right where the class name stops being the one we mean.
   * Dropping the real class left the test green. A class list has to be SPLIT
   * and checked for membership, never substring-matched.
   */
  it("⛔ still carries `ribbon-panel`, which the overflow measurement counts", () => {
    const m = renderToStaticMarkup(<CollapsedPanel {...props} />);
    const rootClasses = new Set((/class="([^"]*)"/.exec(m)?.[1] ?? "").split(/\s+/));
    expect(
      rootClasses.has("ribbon-panel"),
      "the overflow measurement counts `:scope > .ribbon-panel` and refuses to " +
        "measure unless it finds one per group — without this the ribbon shows " +
        "every panel and never measures again",
    ).toBe(true);
  });

  it("⚠ shows the group's caption and NOT its tools while closed", () => {
    const m = renderToStaticMarkup(<CollapsedPanel {...props} />);
    expect(m, "a collapsed panel lost its name, so it is unidentifiable").toContain("Lines");
    expect(m, "a collapsed panel rendered its tools, so it is not collapsed").not.toContain(
      "ribbon-btn",
    );
  });

  it("⚠ renders nothing when hiding has emptied the group, as an expanded one does", () => {
    const m = renderToStaticMarkup(<CollapsedPanel {...props} known={() => false} />);
    expect(m, "an emptied group left a caption behind").toBe("");
  });
});

describe("⚠ AnyPanel picks the right one", () => {
  it("⚠ renders the tools when not collapsed, and not when collapsed", () => {
    expect(renderToStaticMarkup(<AnyPanel {...props} collapsed={false} />)).toContain("ribbon-btn");
    expect(renderToStaticMarkup(<AnyPanel {...props} collapsed={true} />)).not.toContain(
      "ribbon-btn",
    );
  });
});
