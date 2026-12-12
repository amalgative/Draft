import { describe, expect, it } from "vitest";
import { SNAP_MENU_ORDER, snapOverrideMenu } from "./snapOverride";
import { DEFAULT_SNAPS } from "../engine/snap/snap";

/**
 * The Shift+right-click override menu (spec.md §2.5). The engine half — a
 * single-type `override` on the snap query — already existed; these cover the
 * menu that asks for one.
 */
describe("snapOverrideMenu", () => {
  const midCommand = { current: null, hasBasePoint: true };

  it("offers every implemented snap type, plus None", () => {
    const items = snapOverrideMenu(midCommand);
    expect(items.map((i) => i.kind)).toEqual([...SNAP_MENU_ORDER, "none"]);
  });

  it("covers every snap type the engine knows about", () => {
    // A type added to SnapKind but not to the menu would be unreachable as an
    // override — the engine would support forcing it and nothing could ask.
    expect([...SNAP_MENU_ORDER].sort()).toEqual(Object.keys(DEFAULT_SNAPS).sort());
  });

  it("disables Perpendicular and Tangent without a previous point", () => {
    // Both are computed relative to the command's previous point (§2.5).
    const items = snapOverrideMenu({ current: null, hasBasePoint: false });
    const disabled = items.filter((i) => i.disabled).map((i) => i.kind);
    expect(disabled).toEqual(["tangent", "perpendicular"]);
  });

  it("enables them once there is a previous point", () => {
    expect(snapOverrideMenu(midCommand).some((i) => i.disabled)).toBe(false);
  });

  it("keeps the item order stable whether or not they are disabled", () => {
    // Hiding them would move every item below them, so a drafter reaching for a
    // remembered position would sometimes hit a different type.
    const withBase = snapOverrideMenu(midCommand).map((i) => i.kind);
    const without = snapOverrideMenu({ current: null, hasBasePoint: false }).map((i) => i.kind);
    expect(without).toEqual(withBase);
  });

  it("checks the armed override and nothing else", () => {
    const items = snapOverrideMenu({ current: "midpoint", hasBasePoint: true });
    expect(items.filter((i) => i.checked).map((i) => i.kind)).toEqual(["midpoint"]);
  });

  it("checks None when snapping is suppressed", () => {
    // "none" is a real armed state, not the absence of one — so it gets a tick.
    const items = snapOverrideMenu({ current: "none", hasBasePoint: true });
    expect(items.filter((i) => i.checked).map((i) => i.kind)).toEqual(["none"]);
  });

  it("checks nothing when no override is armed", () => {
    expect(snapOverrideMenu(midCommand).some((i) => i.checked)).toBe(false);
  });

  it("separates None from the types", () => {
    const items = snapOverrideMenu(midCommand);
    expect(items.filter((i) => i.separatorBefore).map((i) => i.kind)).toEqual(["none"]);
  });

  it("leads with Endpoint", () => {
    // The conventional menu order, inherited rather than designed — it is the one a
    // drafter's hand already knows.
    expect(SNAP_MENU_ORDER[0]).toBe("endpoint");
  });

  it("labels every item", () => {
    for (const item of snapOverrideMenu(midCommand)) {
      expect(item.label).toBeTruthy();
      expect(item.label).not.toBe("undefined");
    }
  });
});
