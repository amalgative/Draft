import { describe, expect, it } from "vitest";
import { IdMinter } from "../element/ids";
import { ElementModel } from "../element/model";
import { buildQuantityTakeoff, exportTakeoffCsv } from "./quantityTakeoff";
import { evaluateFamilyFormula, resolveFamilyFormulas } from "../element/familyFormula";
import { generateStructuralFramingPlan } from "./framingPlan";
import { applySectionLateralEdit } from "../element/sectionLateralEdit";
import { packFdmBuildPlate } from "../../engine/cam/fdmPlateLayout";
import { summarizePluginScan } from "../../plugins/pluginDiagnostics";

function makeModel() {
  const m = new ElementModel(new IdMinter("w10"));
  const l1 = { id: m.mint(), name: "Level 1", elevation: 0, story: true, generatesPlan: true };
  m.addLevel(l1);
  m.addType({ id: "wt", category: "wall", name: "EXT-200", parameters: [], values: { thickness: 200, height: 3000 } });
  m.addType({ id: "dt", category: "door", name: "D-900", parameters: [], values: { width: 900, height: 2100 } });
  m.addType({ id: "ct", category: "column", name: "C-300", parameters: [], values: { width: 300, depth: 300, height: 3000 } });
  m.addType({ id: "bt", category: "beam", name: "W12x26", parameters: [], values: { width: 200, depth: 350, elevation: 2900 } });
  m.addType({ id: "ft", category: "floor", name: "SLAB-200", parameters: [], values: { thickness: 200 } });

  m.addElement({
    id: "w1",
    category: "wall",
    typeId: "wt",
    level: l1.id,
    host: { kind: "level", id: l1.id },
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } },
    parameters: { height: 3000 },
  });
  m.addElement({
    id: "d1",
    category: "door",
    typeId: "dt",
    level: l1.id,
    host: { kind: "element", id: "w1" },
    parameters: { distance: 2000 },
  });
  m.addElement({
    id: "c1",
    category: "column",
    typeId: "ct",
    level: l1.id,
    host: { kind: "level", id: l1.id },
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 0, y: 0 } },
    parameters: { height: 3000 },
  });
  m.addElement({
    id: "b1",
    category: "beam",
    typeId: "bt",
    level: l1.id,
    host: { kind: "level", id: l1.id },
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
    parameters: { elevation: 2900 },
  });
  m.addElement({
    id: "f1",
    category: "floor",
    typeId: "ft",
    level: l1.id,
    host: { kind: "level", id: l1.id },
    location: {
      kind: "boundary",
      points: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }],
    },
    parameters: { thickness: 200 },
  });
  m.addGrid({
    id: "gA",
    name: "A",
    sequence: "letter",
    start: { x: 0, y: -500 },
    end: { x: 0, y: 4000 },
    bubbleStart: true,
    bubbleEnd: true,
    bottomLevelId: null,
    topLevelId: null,
  });
  m.addGrid({
    id: "g1",
    name: "1",
    sequence: "number",
    start: { x: -500, y: 0 },
    end: { x: 5000, y: 0 },
    bubbleStart: true,
    bubbleEnd: true,
    bottomLevelId: null,
    topLevelId: null,
  });
  return { m, l1 };
}

describe("Wave 10 — BIM Depth, Multi-Part FDM Plate & Plugin Diagnostics", () => {
  it("builds grouped quantity takeoff with editable rates and CSV output", () => {
    const { m } = makeModel();
    const report = buildQuantityTakeoff(m, { wall: { unitRate: 200 } });
    const wall = report.rows.find((r) => r.category === "wall")!;
    expect(wall.unit).toBe("m2");
    expect(wall.quantity).toBeCloseTo(15, 2);
    expect(wall.totalCost).toBeCloseTo(3000, 2);
    expect(report.grandTotal).toBeGreaterThan(3000);
    const csv = exportTakeoffCsv(report);
    expect(csv).toContain("Category,Count,Unit,Quantity,UnitRate,TotalCost");
    expect(csv).toContain("TOTAL");
  });

  it("evaluates safe recursive-descent .amfam formulas without eval", () => {
    expect(evaluateFamilyFormula("clamp(round(width * 0.5 + 25), 300, 900)", { width: 1000 })).toEqual({
      ok: true,
      value: 525,
    });
    expect(evaluateFamilyFormula("10 / 0", {})).toEqual({ ok: false, error: "div_by_zero" });

    const solved = resolveFamilyFormulas(
      { width: 1200 },
      { depth: "width * 0.5", height: "depth + 260" },
    );
    expect(solved.errors).toEqual({});
    expect(solved.values.depth).toBe(600);
    expect(solved.values.height).toBe(860);
  });

  it("generates structural framing plan with beam, column, and grid-intersection tags", () => {
    const { m, l1 } = makeModel();
    const res = generateStructuralFramingPlan(m, l1.id);
    expect(res).not.toBeNull();
    expect(res!.beamTags).toBe(1);
    expect(res!.columnTags).toBe(1);
    expect(res!.gridTags).toBe(1);
    expect(m.annotations().some((a) => a.kind === "detail" && a.label === "A-1")).toBe(true);
  });

  it("applies clamped lateral edits to hosted doors and walls in section/elevation views", () => {
    const { m } = makeModel();
    const doorRes = applySectionLateralEdit(m, "d1", 9000, 50);
    expect(doorRes.ok).toBe(true);
    if (doorRes.ok) {
      // Host wall 5000 mm, door width 900 mm, margin 50 mm -> max 4500
      expect(doorRes.newPositionMm).toBe(4500);
    }
    const wallRes = applySectionLateralEdit(m, "w1", 210, 50);
    expect(wallRes.ok).toBe(true);
    if (wallRes.ok) expect(wallRes.newPositionMm).toBe(200);
  });

  it("packs multiple FDM parts onto the build plate with per-object overrides", () => {
    const packed = packFdmBuildPlate(
      [
        { id: "p1", widthMm: 80, depthMm: 60, heightMm: 30, infillPct: 25 },
        { id: "p2", widthMm: 90, depthMm: 50, heightMm: 20, layerHeightMm: 0.12 },
        { id: "p3", widthMm: 70, depthMm: 70, heightMm: 40 },
      ],
      { bedX: 220, bedY: 220, bedZ: 250 },
      8,
    );
    expect(packed.allFit).toBe(true);
    expect(packed.items).toHaveLength(3);
    expect(packed.usedWidthMm).toBeLessThanOrEqual(220);
    expect(packed.usedDepthMm).toBeLessThanOrEqual(220);
  });

  it("summarizes plugin folder scans cleanly", () => {
    const summary = summarizePluginScan("/plugins", []);
    expect(summary).toEqual({
      folder: "/plugins",
      totalFound: 0,
      acceptedCount: 0,
      pendingCount: 0,
      rejectedCount: 0,
      problem: null,
    });
  });
});
