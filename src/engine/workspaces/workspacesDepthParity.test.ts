import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { defaultLayers } from "../scene/layer";
import {
  analyzeMepNetwork,
  buildDefaultMepEquipment,
  buildMepRiserDiagramEntities,
  detectMepTees,
  mepEquipmentScheduleToCsv,
  type MepRun,
} from "./mepSystems";
import {
  buildContourLabelEntities,
  buildDrainageArrowEntities,
  buildTopoGrid,
  computeDrainageArrows,
  extractContours,
  formatEarthworkCsv,
  SAMPLE_TOPO_POINTS,
  solveBalancedPadElevation,
} from "./siteCivil";
import {
  buildCabinetShopDrawingEntities,
  CABINET_PRESETS,
  computeMillworkHardwareBom,
  estimateMillworkCost,
  generateCabinetCutList,
  millworkBomToCsv,
} from "./millwork";
import {
  applyWatermarkToAllLayouts,
  titleblockGeometry,
  WATERMARK_GENERATED_BY,
} from "../scene/titleblockBuilder";
import {
  SHEET_INDEX_GENERATED_BY,
  syncSheetIndexOnAllLayouts,
} from "../scene/sheetOrganizer";

describe("Workspace Depth Parity (MEP, Site, Millwork, Sheets)", () => {
  it("computes MEP network pressure drop, peak velocity, equipment schedule, and riser diagram", () => {
    const runs: MepRun[] = [
      {
        id: "r1",
        name: "supplyAir-1",
        system: "supplyAir",
        profile: "rect",
        sizeMm: 200,
        heightMm: 120,
        slopePct: 0,
        flowLps: 450, // high velocity (> 8 m/s)
        points: [
          { x: 0, y: 0, z: 2700 },
          { x: 5000, y: 0, z: 2700 },
          { x: 5000, y: 3000, z: 2700 },
        ],
      },
      {
        id: "r2",
        name: "coldWater-1",
        system: "coldWater",
        profile: "round",
        sizeMm: 50,
        slopePct: 0,
        flowLps: 1.5,
        points: [
          { x: 0, y: 1000, z: 2500 },
          { x: 4000, y: 1000, z: 2500 },
        ],
      },
    ];
    const tees = detectMepTees(runs);
    const net = analyzeMepNetwork(runs, tees);
    expect(net.runCount).toBe(2);
    expect(net.totalLengthM).toBeCloseTo(12, 1);
    expect(net.totalPressureDropPa).toBeGreaterThan(0);
    expect(net.peakVelocityMps).toBeGreaterThan(8);
    expect(net.overVelocityRunIds).toContain("r1");

    const equip = buildDefaultMepEquipment(runs);
    expect(equip).toHaveLength(2);
    const csv = mepEquipmentScheduleToCsv(equip);
    expect(csv).toContain("AHU-01");
    expect(csv).toContain("WH-02");

    const riser = buildMepRiserDiagramEntities(runs, "0");
    expect(riser.length).toBe(6);
  });

  it("solves balanced cut/fill pad elevation, drainage arrows, contour labels, and earthwork CSV", () => {
    const grid = buildTopoGrid(SAMPLE_TOPO_POINTS, 20);
    const bounds = {
      minX: grid.minX + (grid.maxX - grid.minX) * 0.25,
      maxX: grid.minX + (grid.maxX - grid.minX) * 0.75,
      minY: grid.minY + (grid.maxY - grid.minY) * 0.25,
      maxY: grid.minY + (grid.maxY - grid.minY) * 0.75,
    };
    const balanced = solveBalancedPadElevation(grid, bounds);
    expect(Math.abs(balanced.cutFill.netVolumeM3)).toBeLessThan(10);

    const arrows = computeDrainageArrows(grid, 4);
    expect(arrows.length).toBeGreaterThan(0);
    const arrowEnts = buildDrainageArrowEntities(arrows, "0");
    expect(arrowEnts.length).toBeGreaterThan(0);

    const contours = extractContours(grid, 0.5);
    const labels = buildContourLabelEntities(contours, "0");
    expect(labels.length).toBeGreaterThan(0);

    const csv = formatEarthworkCsv(balanced.cutFill, null, { ...bounds, elevation: balanced.elevation });
    expect(csv).toContain("padElevation");
    expect(csv).toContain("cutVolume");
  });

  it("generates millwork shop drawing sheet, cost estimate, and full BOM CSV", () => {
    const spec = CABINET_PRESETS[0]!;
    const parts = generateCabinetCutList(spec);
    const bom = computeMillworkHardwareBom(spec, parts);
    const cost = estimateMillworkCost(spec, parts, bom);
    expect(cost.sheetCount).toBeGreaterThanOrEqual(1);
    expect(cost.totalCostUsd).toBeGreaterThan(cost.sheetCostUsd);

    const csv = millworkBomToCsv(spec, parts, bom, cost);
    expect(csv).toContain("totalCostUsd");
    expect(csv).toContain("cupHinges");

    const shop = buildCabinetShopDrawingEntities(spec, parts, bom, "0");
    expect(shop.length).toBeGreaterThan(parts.length + 5);
  });

  it("renders titleblock firm logo, applies batch watermarks, and syncs sheet indexes across layouts", () => {
    const geom = titleblockGeometry({
      layout: "right",
      paperWidth: 36,
      paperHeight: 24,
      projectName: "Studio",
      projectNumber: "P-1",
      sheetNumber: "A101",
      sheetTitle: "Floor Plan",
      clientName: "Client",
      scale: "1:100",
      drawnBy: "LR",
      issueDate: "2026-12-22",
      firmLogoText: "AMAL",
    });
    expect(geom.texts.some((tx) => tx.content === "AMAL")).toBe(true);

    const d = new Drawing("sheets-d", "Test");
    d.setLayers(defaultLayers());
    const l1 = d.addLayout("A101", { width: 36, height: 24 });
    const l2 = d.addLayout("A102", { width: 36, height: 24 });
    d.setActiveSpace(l1.id);

    const wmCount = applyWatermarkToAllLayouts(d, "PRELIMINARY", "0");
    expect(wmCount).toBe(2);
    expect([...l1.space.all()].some((e) => e.generatedBy === WATERMARK_GENERATED_BY)).toBe(true);
    expect([...l2.space.all()].some((e) => e.generatedBy === WATERMARK_GENERATED_BY)).toBe(true);

    const cleared = applyWatermarkToAllLayouts(d, "", "0");
    expect(cleared).toBe(2);
    expect([...l1.space.all()].some((e) => e.generatedBy === WATERMARK_GENERATED_BY)).toBe(false);

    const synced1 = syncSheetIndexOnAllLayouts(d);
    expect(synced1.updatedLayouts).toBe(1);
    expect([...l1.space.all()].some((e) => e.generatedBy === SHEET_INDEX_GENERATED_BY)).toBe(true);
  });
});
