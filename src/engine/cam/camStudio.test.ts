import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { defaultLayers } from "../scene/layer";
import { makeCircle, makePolyline } from "../scene/entity";
import { DEFAULT_CAM_TOOLS } from "./toolLibrary";
import { computeFeedsAndSpeeds } from "./feedsAndSpeeds";
import { validateCamSetup } from "./camValidate";
import { buildCamSimulation, exportStackGcode, sampleCamSimulation } from "./camSimulation";
import {
  addCamOperation,
  duplicateCamOperation,
  getCamSetup,
  moveCamOperation,
  setCamMaterial,
  updateCamStock,
} from "../../state/camSetupStore";

function makeSamplePlate() {
  const d = new Drawing("cam-studio-test", "Plate");
  d.setLayers(defaultLayers());
  d.modelSpace().put(
    makePolyline(
      "rect1",
      [
        { x: 10, y: 10, bulge: 0 },
        { x: 110, y: 10, bulge: 0 },
        { x: 110, y: 70, bulge: 0 },
        { x: 10, y: 70, bulge: 0 },
      ],
      true,
      "0",
    ),
  );
  d.modelSpace().put(makeCircle("hole1", { x: 40, y: 40 }, 6, "0"));
  return d;
}

describe("CAM Studio engine (feeds/speeds, validation, simulation & stack G-code)", () => {
  it("computes conservative feeds/speeds for aluminum compared to plywood", () => {
    const ply = computeFeedsAndSpeeds({ material: "plywood", toolDiameterMm: 6 });
    const alu = computeFeedsAndSpeeds({ material: "aluminum6061", toolDiameterMm: 6 });
    expect(ply.spindleRpm).toBeGreaterThanOrEqual(3000);
    expect(alu.feedRate).toBeLessThan(ply.feedRate);
    expect(alu.stepDown).toBeLessThan(ply.stepDown);
    expect(alu.plungeFeed).toBeLessThan(alu.feedRate);
  });

  it("reorders, duplicates, and sets material on camSetupStore", () => {
    const d = makeSamplePlate();
    addCamOperation(d, {
      kind: "profile",
      name: "Profile 1",
      enabled: true,
      toolId: "em-3mm",
      cutDepth: 6,
      stepoverPct: 45,
      tabsCount: 2,
    });
    addCamOperation(d, {
      kind: "pocket",
      name: "Pocket 2",
      enabled: true,
      toolId: "em-3mm",
      cutDepth: 4,
      stepoverPct: 45,
      tabsCount: 0,
    });
    const ops0 = getCamSetup(d).operations;
    expect(ops0).toHaveLength(2);
    moveCamOperation(d, ops0[1]!.id, "up");
    expect(getCamSetup(d).operations[0]!.name).toBe("Pocket 2");
    duplicateCamOperation(d, ops0[0]!.id);
    expect(getCamSetup(d).operations).toHaveLength(3);
    setCamMaterial(d, "aluminum6061");
    expect(getCamSetup(d).material).toBe("aluminum6061");
  });

  it("validates stock thickness, geometry presence, missing tool, and plunge feed", () => {
    const empty = new Drawing("empty-cam", "Empty");
    empty.setLayers(defaultLayers());
    const emptyIssues = validateCamSetup(empty, getCamSetup(empty), DEFAULT_CAM_TOOLS);
    expect(emptyIssues.some((i) => i.code === "no_geometry")).toBe(true);
    expect(emptyIssues.some((i) => i.code === "no_ops")).toBe(true);

    const d = makeSamplePlate();
    updateCamStock(d, { width: 200, height: 150, thickness: 6 });
    addCamOperation(d, {
      kind: "profile",
      name: "Deep Cut",
      enabled: true,
      toolId: "em-3mm",
      cutDepth: 10,
      stepoverPct: 45,
      tabsCount: 0,
    });
    const warnIssues = validateCamSetup(d, getCamSetup(d), DEFAULT_CAM_TOOLS);
    expect(warnIssues.some((i) => i.code === "cut_exceeds_stock")).toBe(true);

    const badTools = [{ ...DEFAULT_CAM_TOOLS[0]!, plungeFeed: 9999 }];
    const plungeIssues = validateCamSetup(d, getCamSetup(d), badTools);
    expect(plungeIssues.some((i) => i.code === "plunge_gt_feed")).toBe(true);
  });

  it("builds a multi-op 2D kerf simulation timeline and exports combined stack G-code", () => {
    const d = makeSamplePlate();
    updateCamStock(d, { width: 150, height: 100, thickness: 12, origin: "bottomLeft" });
    addCamOperation(d, {
      kind: "pocket",
      name: "Pocket Op",
      enabled: true,
      toolId: "em-3mm",
      cutDepth: 3,
      stepoverPct: 50,
      tabsCount: 0,
    });
    addCamOperation(d, {
      kind: "drill",
      name: "Drill Op",
      enabled: true,
      toolId: "em-3mm",
      cutDepth: 6,
      stepoverPct: 50,
      tabsCount: 0,
    });
    addCamOperation(d, {
      kind: "profile",
      name: "Profile Op",
      enabled: true,
      toolId: "em-3mm",
      cutDepth: 6,
      stepoverPct: 50,
      tabsCount: 2,
    });

    const timeline = buildCamSimulation(d, getCamSetup(d), DEFAULT_CAM_TOOLS);
    expect(timeline.segments.length).toBeGreaterThan(10);
    expect(timeline.totalSec).toBeGreaterThan(0);
    expect(timeline.cutSec).toBeGreaterThan(0);
    expect(timeline.passCount).toBeGreaterThanOrEqual(2);

    const s0 = sampleCamSimulation(timeline, 0);
    const sMid = sampleCamSimulation(timeline, 0.5);
    const sEnd = sampleCamSimulation(timeline, 1);
    expect(s0.progress).toBe(0);
    expect(sMid.elapsedSec).toBeCloseTo(timeline.totalSec * 0.5, 4);
    expect(sEnd.completedIndex).toBe(timeline.segments.length - 1);

    const gcode = exportStackGcode(d, getCamSetup(d), DEFAULT_CAM_TOOLS, "grbl", "millimeters");
    expect(gcode.opCount).toBe(3);
    expect(gcode.gcode).toContain("Pocket Op");
    expect(gcode.gcode).toContain("Drill Op");
    expect(gcode.gcode).toContain("Profile Op");
  });
});
