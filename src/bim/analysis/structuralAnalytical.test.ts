import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { writeEnd } from "../element/beam";
import { IdMinter } from "../element/ids";
import { ElementModel } from "../element/model";
import {
  ANALYTICAL_GENERATED_BY,
  emitAnalyticalWireframeEntities,
  extractStructuralAnalyticalModel,
  formatAnalyticalSafCsv,
  serializeAnalyticalJson,
} from "./structuralAnalytical";

function buildFrameModel() {
  const model = new ElementModel(new IdMinter("sa"));
  model.addLevel({ id: "L0", name: "Ground", elevation: 0, story: true, generatesPlan: true });
  model.addLevel({ id: "L1", name: "Level 1", elevation: 3500, story: true, generatesPlan: true });
  model.addGrid({ id: "G1", name: "A", sequence: "letter", start: { x: 0, y: -1000 }, end: { x: 0, y: 5000 }, bubbleStart: true, bubbleEnd: true, bottomLevelId: null, topLevelId: null });
  model.addGrid({ id: "G2", name: "B", sequence: "letter", start: { x: 10000, y: -1000 }, end: { x: 10000, y: 5000 }, bubbleStart: true, bubbleEnd: true, bottomLevelId: null, topLevelId: null });
  model.addGrid({ id: "G3", name: "1", sequence: "number", start: { x: -1000, y: 0 }, end: { x: 12000, y: 0 }, bubbleStart: true, bubbleEnd: true, bottomLevelId: null, topLevelId: null });

  model.addType({ id: "CT", category: "column", name: "C300", parameters: [], values: { sectionWidth: 300, sectionDepth: 300, material: "Concrete" } });
  model.addType({ id: "BT", category: "beam", name: "B200x500", parameters: [], values: { sectionWidth: 200, sectionDepth: 500, material: "Steel" } });
  model.addType({ id: "FT", category: "foundation", name: "Pad 1500", parameters: [], values: { foundationKind: "pad", width: 1500, depth: 1500, thickness: 500, material: "Concrete" } });

  model.addElement({ id: "C1", category: "column", typeId: "CT", host: { kind: "level", id: "L0" }, level: "L0", parameters: { gridA: "G1", gridB: "G3" } });
  model.addElement({ id: "C2", category: "column", typeId: "CT", host: { kind: "level", id: "L0" }, level: "L0", parameters: { gridA: "G2", gridB: "G3" } });
  model.addElement({ id: "F1", category: "foundation", typeId: "FT", host: { kind: "element", id: "C1" }, level: "L0", parameters: { columnId: "C1" } });

  // Long span beam (10m > 9m)
  model.addElement({
    id: "B1",
    category: "beam",
    typeId: "BT",
    host: { kind: "level", id: "L1" },
    level: "L1",
    parameters: {
      endA: writeEnd({ kind: "column", columnId: "C1" }),
      endB: writeEnd({ kind: "column", columnId: "C2" }),
      offset: 0,
    },
  });

  // Disconnected floating beam
  model.addElement({
    id: "B2",
    category: "beam",
    typeId: "BT",
    host: { kind: "level", id: "L1" },
    level: "L1",
    parameters: {
      endA: writeEnd({ kind: "point", at: { x: 20000, y: 20000 } }),
      endB: writeEnd({ kind: "point", at: { x: 24000, y: 20000 } }),
      offset: 0,
    },
  });

  return model;
}

describe("structuralAnalytical", () => {
  it("extracts nodes, members, panels, connectivity warnings, JSON and SAF CSV", () => {
    const model = buildFrameModel();
    const report = extractStructuralAnalyticalModel(model);

    expect(report.members).toHaveLength(4); // 2 cols + 2 beams
    expect(report.panels).toHaveLength(1); // 1 foundation
    expect(report.nodes.some((n) => n.support === "fixed")).toBe(true);
    expect(report.maxSpanMm).toBeCloseTo(10000, 1);
    expect(report.totalConcreteOrSteelM3).toBeGreaterThan(1);

    const warnKinds = new Set(report.warnings.map((w) => w.kind));
    expect(warnKinds.has("missing_foundation")).toBe(true); // C2
    expect(warnKinds.has("long_span")).toBe(true); // B1
    expect(warnKinds.has("disconnected_member")).toBe(true); // B2

    const json = serializeAnalyticalJson(report);
    expect(JSON.parse(json).members).toHaveLength(4);

    const csv = formatAnalyticalSafCsv(report);
    expect(csv).toContain("Kind,Id,ElementId");
    expect(csv).toContain("column");
    expect(csv).toContain("beam");
  });

  it("toggles wireframe entities on and off in Drawing", () => {
    const model = buildFrameModel();
    const report = extractStructuralAnalyticalModel(model);
    const drawing = new Drawing("sa-d", "Test");
    drawing.setLayers(defaultLayers());

    const added = emitAnalyticalWireframeEntities(drawing, report);
    expect(added.emitted).toBeGreaterThan(0);
    expect([...drawing.all()].filter((e) => e.generatedBy === ANALYTICAL_GENERATED_BY).length).toBe(added.emitted);

    const removed = emitAnalyticalWireframeEntities(drawing, report);
    expect(removed.removed).toBe(added.emitted);
    expect([...drawing.all()].filter((e) => e.generatedBy === ANALYTICAL_GENERATED_BY).length).toBe(0);
  });
});
