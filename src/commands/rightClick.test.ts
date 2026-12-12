import { describe, expect, it } from "vitest";
import { rightClickMenu } from "./rightClick";

/**
 * The canvas right-click menu's CONTENTS (spec.md §4.6). The event wiring is in
 * DrawingView and unreachable from a suite with no DOM; what is testable — and
 * what carries the behaviour — is which items a given session state produces.
 *
 * ⚠⚠ **The global `drafting.rightClick` mode is gone** — the ruling: the
 * button is answered per SURFACE. The canvas used to default to Enter, which
 * meant it answered right-click with nothing visible while every panel beside it
 * opened a real menu.
 */
describe("rightClickMenu", () => {
  const idle = { busy: false, keywords: [], lastCommandTitle: null, selectionCount: 0 };

  it("⚠⚠ offers NOTHING on a drawing with no selection and no history", () => {
    // An empty list means the popup never opens. There is nothing contextual to
    // say, and a menu showing one dead line teaches less than not opening.
    expect(rightClickMenu(idle)).toEqual([]);
  });

  it("offers Repeat when idle after a command", () => {
    const items = rightClickMenu({ ...idle, lastCommandTitle: "Line" });
    expect(items.map((i) => i.label)).toEqual(["Repeat Line"]);
    // Repeat is Enter on an empty prompt (spec.md §4.4) — the same path, not a
    // second implementation.
    expect(items[0]).toMatchObject({ kind: "submit", text: "" });
  });

  it("⚠ offers the SELECTION commands when something is selected", () => {
    const items = rightClickMenu({ ...idle, selectionCount: 3, lastCommandTitle: "Line" });
    expect(items.map((i) => i.label)).toEqual(["Erase", "Move", "Copy", "Rotate", "Deselect"]);
    expect(items[0]).toMatchObject({ kind: "command", id: "modify.erase" });
    expect(items[items.length - 1]).toMatchObject({ kind: "deselect", separatorBefore: true });
  });

  it("⚠ a RUNNING command wins over the selection", () => {
    // Mid-command the drafter is answering a prompt; offering Erase there would
    // act on a selection they are in the middle of using.
    const items = rightClickMenu({
      busy: true,
      keywords: ["Close"],
      lastCommandTitle: "Polyline",
      selectionCount: 4,
    });
    expect(items.map((i) => i.label)).toEqual(["Enter", "Close", "Cancel"]);
  });

  it("offers Enter, the active keywords, then Cancel while a command runs", () => {
    const items = rightClickMenu({
      busy: true,
      keywords: ["Arc", "Close", "Undo"],
      lastCommandTitle: "Polyline",
      selectionCount: 0,
    });
    expect(items.map((i) => i.label)).toEqual(["Enter", "Arc", "Close", "Undo", "Cancel"]);
  });

  it("submits each keyword as the text a user would have typed", () => {
    const items = rightClickMenu({ ...idle, busy: true, keywords: ["Close"] });
    // The keyword goes through submitText verbatim, which is what makes the menu
    // and the command line one code path rather than two.
    expect(items.find((i) => i.label === "Close")).toEqual({
      kind: "submit",
      label: "Close",
      text: "Close",
    });
  });

  it("⚠⚠ puts Enter FIRST, ahead of the keywords", () => {
    // Enter is what the button used to do outright. A menu that buried it under
    // the keywords would reorder the muscle memory it replaced — which was the
    // condition on removing the setting at all.
    const items = rightClickMenu({ ...idle, busy: true, keywords: ["Arc"] });
    expect(items[0]).toMatchObject({ kind: "submit", label: "Enter", text: "" });
    expect(items.findIndex((i) => i.label === "Arc")).toBeGreaterThan(0);
  });

  it("separates Cancel from the accepting items", () => {
    // Cancel discards; everything above it commits. The divider is the only
    // thing distinguishing them at a glance.
    const items = rightClickMenu({ ...idle, busy: true, keywords: ["Undo"] });
    expect(items.find((i) => i.kind === "cancel")?.separatorBefore).toBe(true);
  });

  it("offers no keywords when the running command advertises none", () => {
    const items = rightClickMenu({ ...idle, busy: true, lastCommandTitle: "Move" });
    expect(items.map((i) => i.label)).toEqual(["Enter", "Cancel"]);
  });

  it("⚠ every command item names a real command id", () => {
    // A typo here renders a menu entry that does nothing when clicked, and the
    // menu is the only caller — nothing else would catch it.
    const items = rightClickMenu({ ...idle, selectionCount: 1 });
    for (const i of items) {
      if (i.kind === "command") expect(i.id).toMatch(/^modify\./);
    }
  });
});
