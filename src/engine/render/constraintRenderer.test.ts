import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";
import { newSystemDefinition } from "../system/systemDefinition";
import { computeConstraintBadges } from "./constraintRenderer";
import { useSettingsStore } from "../../state/settingsStore";

describe("constraintRenderer 2D badges", () => {
  it("formats parameter-driven dimensional constraint labels as <name>=<value> and flags parameterBound", () => {
    const d = new Drawing("c-badges", "Constraint Badges");
    const l1 = makeLine("l1", pt(0, 0), pt(24, 0), d.activeLayer);
    d.add(l1);

    const sys = newSystemDefinition({ id: "sys1", name: "Frame", category: "Test" });
    d.setSystem({
      ...sys,
      parameters: [
        {
          id: "p_width",
          name: "W",
          kind: "length",
          scope: "instance",
          default: 24,
        },
      ],
    });

    d.setConstraints([
      {
        id: "c1",
        kind: "horizontal",
        a: { entityId: "l1", part: "start" },
        b: { entityId: "l1", part: "end" },
      },
      {
        id: "c2",
        kind: "distance",
        a: { entityId: "l1", part: "start" },
        b: { entityId: "l1", part: "end" },
        value: 24,
        parameterId: "p_width",
      },
      {
        id: "c3",
        kind: "dx",
        a: { entityId: "l1", part: "start" },
        b: { entityId: "l1", part: "end" },
        value: 24,
      },
    ]);

    const badges = computeConstraintBadges(d);
    const paramBadge = badges.find((b) => b.id === "c2");
    const constantBadge = badges.find((b) => b.id === "c3");
    const geoBadge = badges.find((b) => b.id === "c1");

    expect(geoBadge?.label).toBe("H");
    expect(geoBadge?.parameterBound).toBeUndefined();

    expect(paramBadge?.label).toBe("W=24");
    expect(paramBadge?.parameterBound).toBe(true);

    expect(constantBadge?.label).toBe("dx=24");
    expect(constantBadge?.parameterBound).toBeUndefined();
  });

  it("defaults showConstraintBadges setting to true", () => {
    expect(useSettingsStore.getInitialState().drafting.showConstraintBadges).toBe(true);
  });
});
