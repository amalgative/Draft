import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { makeCircle, makePolyline } from "../engine/scene/entity";
import { DEFAULT_CAM_TOOLS } from "../engine/cam/toolLibrary";
import {
  addCamOperation,
  estimateCamSummary,
  getCamSetup,
  removeCamOperation,
  resetCamSetupForTests,
  setActiveCamTool,
  updateCamOperation,
  updateCamStock,
} from "./camSetupStore";

describe("camSetupStore", () => {
  afterEach(() => {
    resetCamSetupForTests();
  });

  it("persists per-drawing stock, active tool, operations CRUD, and estimates runtime", () => {
    const d1 = new Drawing("cam-1", "Bracket");
    d1.add(makePolyline("p1", [
      { x: 0, y: 0, bulge: 0 },
      { x: 180, y: 0, bulge: 0 },
      { x: 180, y: 110, bulge: 0 },
      { x: 0, y: 110, bulge: 0 },
    ], true, "0"));
    d1.add(makeCircle("c1", { x: 45, y: 55 }, 10, "0"));

    expect(getCamSetup(d1).activeToolId).toBe("em-3mm");

    updateCamStock(d1, { width: 240, height: 160, thickness: 10, origin: "center" });
    setActiveCamTool(d1, "em-6mm");
    const afterAdd = addCamOperation(d1, {
      id: "op-1",
      kind: "profile",
      name: "Outer Contour",
      enabled: true,
      toolId: "em-6mm",
      cutDepth: 9,
      stepoverPct: 50,
      tabsCount: 4,
    });
    expect(afterAdd.stock.width).toBe(240);
    expect(afterAdd.activeToolId).toBe("em-6mm");
    expect(afterAdd.operations).toHaveLength(1);

    updateCamOperation(d1, "op-1", { kind: "pocket", cutDepth: 6 });
    expect(getCamSetup(d1).operations[0]?.kind).toBe("pocket");

    const est = estimateCamSummary(d1, getCamSetup(d1), DEFAULT_CAM_TOOLS);
    expect(est.enabledCount).toBe(1);
    expect(est.contourCount).toBe(2);
    expect(est.estimatedMinutes).toBeGreaterThan(0);

    removeCamOperation(d1, "op-1");
    expect(getCamSetup(d1).operations).toHaveLength(0);
  });
});
