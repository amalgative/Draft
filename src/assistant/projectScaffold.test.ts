import { describe, expect, it } from "vitest";
import { PROJECT_SCAFFOLD_RECIPES, buildProjectScaffoldPlan } from "./projectScaffold";

describe("1-Prompt End-to-End Project Scaffolds", () => {
  it("provides ordered command plans with checkpoints and footprint override", () => {
    expect(Object.keys(PROJECT_SCAFFOLD_RECIPES)).toEqual([
      "timberOfficeHillside",
      "residentialVilla",
      "civicTheater",
    ]);
    const plan = buildProjectScaffoldPlan("timberOfficeHillside", { footprintCorner2: "20000,14000" });
    expect(plan.length).toBeGreaterThanOrEqual(6);
    expect(plan[0]?.command).toBe("FLOORPLAN");
    expect(plan[0]?.args[2]).toBe("20000,14000");
    expect(plan[plan.length - 1]?.command).toBe("SCENEAUDIT");
  });
});
