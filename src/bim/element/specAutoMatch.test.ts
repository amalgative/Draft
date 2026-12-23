import { describe, expect, it } from "vitest";
import { IdMinter } from "./ids";
import { ElementModel } from "./model";
import { createStarterSpecDocument } from "../io/csiStarter";
import { SPEC_ITEM_PARAMETER } from "./specLink";
import { autoAssignSpecsToUnassignedTypes } from "./specAutoMatch";

describe("specAutoMatch", () => {
  it("matches unassigned door, window, wall, and roof types to CSI divisions", () => {
    const model = new ElementModel(new IdMinter("sam"));
    model.setSpec(createStarterSpecDocument("Demo", "001"));
    model.addType({ id: "W1", category: "wall", name: "Interior Gypsum Wall", parameters: [], values: { material: "gypsum" } });
    model.addType({ id: "D1", category: "door", name: "Hollow Metal Door", parameters: [], values: {} });
    model.addType({ id: "WIN1", category: "window", name: "Aluminum Window", parameters: [], values: {} });
    model.addType({ id: "RF1", category: "roof", name: "TPO Roof Membrane", parameters: [], values: {} });
    model.addType({ id: "PRESET", category: "wall", name: "Already Assigned", parameters: [], values: { [SPEC_ITEM_PARAMETER]: "keep-me" } });

    const res = autoAssignSpecsToUnassignedTypes(model);
    expect(res.assignedCount).toBeGreaterThanOrEqual(3);
    expect(model.type("PRESET")?.values[SPEC_ITEM_PARAMETER]).toBe("keep-me");
    expect(model.type("D1")?.values[SPEC_ITEM_PARAMETER]).toBeTruthy();
    expect(model.type("WIN1")?.values[SPEC_ITEM_PARAMETER]).toBeTruthy();
    expect(model.type("W1")?.values[SPEC_ITEM_PARAMETER]).toBeTruthy();
  });
});
