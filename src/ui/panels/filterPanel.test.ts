import { describe, expect, it } from "vitest";
import { isPanelEnabled } from "../../commands/panels";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { defaultLayers } from "../../engine/scene/layer";
import { ACTIVITY_PANELS } from "../../commands/panels";
import { describeExclusions } from "./FilterPanel";
import { panelLabel } from "../shellText";

/**
 * The Selection filter panel's one piece of real logic (spec.md §3.3, §11.4).
 *
 * §3.3's three EXCLUSIONS are rules, not switches, so the panel STATES them
 * rather than offering them — and the sentence it states has to send a drafter
 * to the right place. That is the whole of what is testable here without a DOM;
 * everything else the panel does is read `drawing.selectionFilter` and call
 * `passesFilter`, both of which are tested where they live.
 */
function withLayers(): Drawing {
  const d = new Drawing("d", "D");
  d.setLayers([
    ...defaultLayers(),
    { ...defaultLayers()[0], id: "LOCKED", name: "LOCKED", locked: true },
    { ...defaultLayers()[0], id: "OFF", name: "OFF", on: false },
  ]);
  return d;
}

describe("what the panel says is always excluded", () => {
  it("says nothing is, when nothing is", () => {
    const d = withLayers();
    d.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 0 }, "0"));
    expect(describeExclusions(d)).toMatch(/excluding nothing in this drawing/);
  });

  it("counts a locked layer and sends the drafter to LAYER", () => {
    const d = withLayers();
    d.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 0 }, "LOCKED"));
    expect(describeExclusions(d)).toMatch(/1 on locked layers/);
    expect(describeExclusions(d)).toMatch(/Use LAYER for the first two/);
  });

  it("counts an invisible layer SEPARATELY from a locked one", () => {
    // ⚠ Different reasons, different fixes — and the first version got this
    // wrong. `layerSelectable` is `layerVisible(l) && !l.locked`, so routing
    // both through `drawing.selectable` reported every hidden object as locked.
    // §3.3 names the two reasons separately because they ARE separate.
    const d = withLayers();
    d.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 0 }, "LOCKED"));
    d.add(makeLine("l2", { x: 0, y: 1 }, { x: 1, y: 1 }, "OFF"));
    const said = describeExclusions(d);
    expect(said).toMatch(/1 on locked layers/);
    expect(said).toMatch(/1 on layers that are off or frozen/);
  });

  it("counts a CONSUMED source as consumed, not as locked", () => {
    // ⚠ The ordering test. A consumed source is ALSO unselectable, so checking
    // `selectable` first would report every solid's profile as "on a locked
    // layer" — a sentence that sends a drafter to LAYER to fix something LAYER
    // cannot fix.
    const d = withLayers();
    const e = makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 0 }, "0");
    d.add({ ...e, consumedBy: "s1" });
    const said = describeExclusions(d);
    expect(said).toMatch(/1 consumed as a solid's source/);
    expect(said).not.toMatch(/locked layers/);
  });
});

describe("the panel itself", () => {
  it("is ENABLED, which is what §11.4's inventory row now claims", () => {
    // It shipped disabled one commit ago, deliberately, rather than as an empty
    // shell. This is the assertion that keeps the two honest.
    const entry = ACTIVITY_PANELS.find((p) => p.id === "filter")!;
    expect(isPanelEnabled(entry)).toBe(true);
    // ⚠ Through the accessor: the label lives in the catalogue now, and the
    // panel table carries only the id.
    expect(panelLabel(entry)).toBe("Selection filter");
  });
});
