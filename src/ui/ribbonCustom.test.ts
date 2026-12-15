import { describe, expect, it } from "vitest";
import { registry } from "../commands/registry";
import { COMMAND_GROUPS } from "../commands/groups";
import {
  DEFAULT_RIBBON_ORDER,
  NOTHING_HIDDEN,
  PINNED_GROUP_TITLE,
  bringGroupForward,
  bringToolForward,
  groupKey,
  groupTitle,
  hiddenCount,
  hideGroup,
  hideTool,
  isGroupPromoted,
  isToolPromoted,
  reorderedCount,
  resetRibbonOrder,
  sendGroupBack,
  sendToolBack,
  showEverything,
  visibleCommands,
  visibleGroups,
} from "./ribbonCustom";

/**
 * §11.3's per-tool hiding.
 *
 * The rules that matter are the ones about getting BACK: a customisation that
 * can hide its own escape is a trap, and the read-time filtering is what keeps a
 * hidden tool from being a deleted one.
 */
const known = (id: string) => registry.get(id) !== undefined;

describe("hiding", () => {
  it("hides a tool and shows it again", () => {
    const h = hideTool(NOTHING_HIDDEN, "draw.line");
    expect(h.tools).toEqual(["draw.line"]);
    expect(hideTool(h, "draw.line", false).tools).toEqual([]);
  });

  it("does not double up when the same thing is hidden twice", () => {
    const h = hideTool(hideTool(NOTHING_HIDDEN, "draw.line"), "draw.line");
    expect(h.tools).toEqual(["draw.line"]);
  });

  it("keys a GROUP by category and title, not by title alone", () => {
    // Nothing shares a title today, and keying on one would mean the first
    // collision silently hid two panels at once — a bug that could sit for a
    // year before someone added a second "Edit".
    expect(groupKey("Draw", "Lines")).not.toBe(groupKey("Modify", "Lines"));
    expect(groupTitle(groupKey("Draw", "Lines"))).toBe("Lines");
  });

  it("counts tools and panels together, which is what the way-out offers", () => {
    const h = hideGroup(hideTool(NOTHING_HIDDEN, "draw.line"), groupKey("Draw", "Curves"));
    expect(hiddenCount(h)).toBe(2);
    expect(hiddenCount(showEverything())).toBe(0);
  });
});

describe("what the ribbon then shows", () => {
  it("drops a hidden tool from its panel and leaves the rest", () => {
    const lines = COMMAND_GROUPS.Draw[0];
    const h = hideTool(NOTHING_HIDDEN, lines.commands[0]);
    expect(visibleCommands(lines, h, known)).toEqual(
      lines.commands.filter((id) => id !== lines.commands[0] && known(id)),
    );
  });

  it("drops a hidden PANEL from its tab", () => {
    const title = COMMAND_GROUPS.Draw[0].title;
    const h = hideGroup(NOTHING_HIDDEN, groupKey("Draw", title));
    expect(visibleGroups("Draw", h, known).map((g) => g.title)).not.toContain(title);
  });

  it("drops a panel EMPTIED by hiding, rather than leaving a titled blank", () => {
    // A drafter who hides all six line tools has said what they meant, and an
    // empty "Lines" panel taking width would be the customisation failing to do
    // the one thing it was for.
    const lines = COMMAND_GROUPS.Draw[0];
    let h = NOTHING_HIDDEN;
    for (const id of lines.commands) h = hideTool(h, id);
    expect(visibleGroups("Draw", h, known).map((g) => g.title)).not.toContain(lines.title);
  });

  it("hides at READ time, so a hidden group's tools are untouched", () => {
    // A hidden tool is not a deleted one: the schema is never edited, so a
    // command that comes back — a §12 plugin re-enabled — reappears where it
    // was rather than staying gone. Same rule §11.8's palettes follow.
    const title = COMMAND_GROUPS.Draw[0].title;
    const h = hideGroup(NOTHING_HIDDEN, groupKey("Draw", title));
    expect(COMMAND_GROUPS.Draw[0].commands.length).toBeGreaterThan(0);
    expect(visibleCommands(COMMAND_GROUPS.Draw[0], h, known).length).toBeGreaterThan(0);
  });

  it("still drops a command the registry does not have", () => {
    const group = { title: "Made up", commands: ["draw.line", "plugin.gone"] };
    expect(visibleCommands(group, NOTHING_HIDDEN, known)).toEqual(["draw.line"]);
  });
});

describe("the way back", () => {
  it("takes EVERYTHING back at once", () => {
    // Hiding is per-item because it is aimed; showing is wholesale because it is
    // a rescue — a drafter cannot right-click the panel they hid.
    let h = hideTool(NOTHING_HIDDEN, "draw.line");
    h = hideGroup(h, groupKey("Draw", "Curves"));
    expect(hiddenCount(showEverything())).toBe(0);
    expect(visibleGroups("Draw", showEverything(), known).length).toBe(
      visibleGroups("Draw", NOTHING_HIDDEN, known).length,
    );
    expect(hiddenCount(h)).toBe(2);
  });
});

describe("bringing forward categories and items", () => {
  it("moves promoted groups to the front of their tab without duplicating", () => {
    const groups = COMMAND_GROUPS.Draw;
    const last = groups[groups.length - 1];
    const key = groupKey("Draw", last.title);
    let o = bringGroupForward(DEFAULT_RIBBON_ORDER, key);
    o = bringGroupForward(o, key);
    expect(o.groups).toEqual([key]);
    expect(isGroupPromoted(o, key)).toBe(true);

    const ordered = visibleGroups("Draw", NOTHING_HIDDEN, known, o);
    expect(ordered[0]?.title).toBe(last.title);
    expect(ordered.filter((g) => g.title === last.title)).toHaveLength(1);

    o = sendGroupBack(o, key);
    expect(isGroupPromoted(o, key)).toBe(false);
    expect(visibleGroups("Draw", NOTHING_HIDDEN, known, o).map((g) => g.title)).toEqual(
      visibleGroups("Draw", NOTHING_HIDDEN, known).map((g) => g.title),
    );
  });

  it("places promoted tools into a front Pinned group and omits duplicates from original groups", () => {
    const groups = COMMAND_GROUPS.Model;
    const surfacesGroup = groups.find((g) => g.title === "Surfaces")!;
    const surfTrim = surfacesGroup.commands.find((id) => id === "draw3d.surftrim" && known(id))!;
    expect(surfTrim).toBeDefined();

    let o = bringToolForward(DEFAULT_RIBBON_ORDER, surfTrim);
    o = bringToolForward(o, surfTrim);
    expect(o.tools).toEqual([surfTrim]);
    expect(isToolPromoted(o, surfTrim)).toBe(true);

    const ordered = visibleGroups("Model", NOTHING_HIDDEN, known, o);
    expect(ordered[0]).toEqual({ title: PINNED_GROUP_TITLE, commands: [surfTrim] });
    const orderedSurfaces = ordered.find((g) => g.title === "Surfaces")!;
    expect(orderedSurfaces.commands).not.toContain(surfTrim);

    // Sending back removes it from Pinned and restores it to Surfaces.
    o = sendToolBack(o, surfTrim);
    expect(isToolPromoted(o, surfTrim)).toBe(false);
    const restored = visibleGroups("Model", NOTHING_HIDDEN, known, o);
    expect(restored[0]?.title).not.toBe(PINNED_GROUP_TITLE);
    expect(restored.find((g) => g.title === "Surfaces")!.commands).toContain(surfTrim);
  });

  it("ignores promoted tools that were hidden or whose parent group was hidden", () => {
    const surfacesGroup = COMMAND_GROUPS.Model.find((g) => g.title === "Surfaces")!;
    const surfTrim = surfacesGroup.commands[0];
    const o = bringToolForward(DEFAULT_RIBBON_ORDER, surfTrim);

    const hiddenTool = hideTool(NOTHING_HIDDEN, surfTrim);
    expect(visibleGroups("Model", hiddenTool, known, o)[0]?.title).not.toBe(PINNED_GROUP_TITLE);

    const hiddenGroup = hideGroup(NOTHING_HIDDEN, groupKey("Model", "Surfaces"));
    expect(visibleGroups("Model", hiddenGroup, known, o)[0]?.title).not.toBe(PINNED_GROUP_TITLE);
  });

  it("counts and resets promoted tools and groups together", () => {
    let o = bringGroupForward(DEFAULT_RIBBON_ORDER, groupKey("Model", "Surfaces"));
    o = bringToolForward(o, "draw.line");
    expect(reorderedCount(o)).toBe(2);
    expect(reorderedCount(resetRibbonOrder())).toBe(0);
  });
});
