import { describe, expect, it } from "vitest";
import { withCurrentPanelConstraints } from "./App";
import { ACTIVITY_PANELS, panelMinWidth } from "../commands/panels";

/**
 * §11.7's saved layout carries each panel's `minimumWidth`, so the floor in
 * `panels.ts` governs only newly-created panels and a drafter with an
 * arrangement keeps whatever was frozen into it. This migrates the stale value
 * before `dockview` reads it.
 *
 * ⛔⛔ **THIS TEST EXISTS BECAUSE THE FIRST FIX WAS A NO-OP THAT COMPILED.**
 * `api.getPanel(id)?.api.setConstraints({ minimumWidth })` typechecks and does
 * nothing — `setConstraints` belongs to a different api and a `DockviewPanel`'s
 * `minimumWidth` is a getter with no setter. **It was green in every harness and
 * measured 402 in the running app.** A pure transform over data we own is
 * testable where a call into the library was not, which is the whole reason this
 * shape was chosen.
 *
 * ⚠ It asserts against `ACTIVITY_PANELS` rather than the literal 432, so the
 * test cannot drift from the inventory it is protecting.
 */
const layersFloor = ACTIVITY_PANELS.find((p) => p.id === "layers")?.minWidth;
/**
 * ⚠ Every INVENTORY panel has a floor since 2026-09-29 (§11.4: a side panel opens
 * at it), so the removal case uses a pane that is not a side panel — a 3D view,
 * which a saved layout can carry and which has never had a floor.
 */
const noFloorId = ["view3d:topRight"].find((id) => panelMinWidth(id) === undefined);

const layout = (panels: Record<string, Record<string, unknown>>) => ({
  activeGroup: "g1",
  grid: { root: {}, width: 1000, height: 800, orientation: "HORIZONTAL" },
  panels,
});

describe("⛔ a stale width floor in a saved layout is migrated", () => {
  it("⛔ the fixture is meaningful — layers HAS a floor and some panel has none", () => {
    expect(layersFloor, "layers lost its floor, so this file tests nothing").toBeTypeOf("number");
    expect(noFloorId, "the 3D pane gained a floor; the removal case needs a panel without one").toBeTypeOf(
      "string",
    );
  });

  it("⛔ raises a floor frozen at an older number", () => {
    const out = withCurrentPanelConstraints(
      layout({ layers: { id: "layers", contentComponent: "layers", minimumWidth: 400 } }),
    );
    expect(
      out.panels.layers.minimumWidth,
      "a drafter with a saved layout keeps the old floor forever",
    ).toBe(layersFloor);
  });

  it("⚠ adds one to a layout saved before the floor existed", () => {
    const out = withCurrentPanelConstraints(
      layout({ layers: { id: "layers", contentComponent: "layers" } }),
    );
    expect(out.panels.layers.minimumWidth).toBe(layersFloor);
  });

  it("⛔ REMOVES a stale floor from a panel the inventory no longer gives one", () => {
    const out = withCurrentPanelConstraints(
      layout({ [noFloorId!]: { id: noFloorId!, minimumWidth: 999 } }),
    );
    expect(
      "minimumWidth" in out.panels[noFloorId!],
      "a floor that was dropped from the inventory still governs the layout",
    ).toBe(false);
  });

  it("⚠ leaves everything else in the panel state alone", () => {
    const out = withCurrentPanelConstraints(
      layout({ layers: { id: "layers", contentComponent: "layers", title: "Layers" } }),
    );
    expect(out.panels.layers.title, "the migration ate an unrelated field").toBe("Layers");
    expect(out.activeGroup, "the migration ate the rest of the layout").toBe("g1");
  });

  /** ⚠ A layout this build cannot read must reach dockview's own guard, not throw here. */
  it("⚠ passes through anything that is not a layout", () => {
    expect(withCurrentPanelConstraints(null)).toBe(null);
    expect(withCurrentPanelConstraints(undefined)).toBe(undefined);
    expect(withCurrentPanelConstraints({ grid: {} })).toEqual({ grid: {} });
  });
});
