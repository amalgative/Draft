import { describe, expect, it } from "vitest";
import { createBimMepRun, MEP_ELEVATION_PARAMETER } from "../element/mepBim";
import { newBimModel } from "../state/bimDocumentStore";
import {
  exportClashResolutionBcfJson,
  formatClashResolutionGrid,
  resolveBimClashes,
} from "./clashResolver";

describe("Automated Multi-Discipline 3D Clash Resolver", () => {
  it("resolves duct-vs-beam via duck-under, duct-vs-wall via wall-sleeve, and keeps column manual", () => {
    const model = newBimModel();
    const lv = model.levels()[0]!;
    const bmTy = model.mint();
    const wallTy = model.mint();
    const colTy = model.mint();
    model.addType({ id: bmTy, category: "beam", name: "Steel Beam", parameters: [], values: {} });
    model.addType({ id: wallTy, category: "wall", name: "Partition", parameters: [], values: {} });
    model.addType({ id: colTy, category: "column", name: "RC Col", parameters: [], values: {} });

    const duct = createBimMepRun(model, {
      start: { x: 0, y: 2000 },
      end: { x: 9000, y: 2000 },
      levelId: lv.id,
      system: "supply_air",
      shape: "rect",
      widthMm: 300,
      heightMm: 250,
      elevationMm: 2800,
    });
    expect(duct).not.toBeNull();

    model.addElement({
      id: model.mint(),
      category: "beam",
      typeId: bmTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 2500, y: 0 }, end: { x: 2500, y: 4000 } },
      parameters: { baseOffset: 2700, depth: 350, width: 250 },
    });
    model.addElement({
      id: model.mint(),
      category: "wall",
      typeId: wallTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 5500, y: 0 }, end: { x: 5500, y: 4000 } },
      parameters: { baseOffset: 0, height: 3200, thickness: 200 },
    });
    model.addElement({
      id: model.mint(),
      category: "column",
      typeId: colTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 8000, y: 2000 }, end: { x: 8000, y: 2000 } },
      parameters: { baseOffset: 0, height: 3200, width: 400 },
    });

    let seq = 1;
    const report = resolveBimClashes(model, () => "cl-" + String(seq++), "auto");
    expect(report.clashesBefore).toBe(3);
    expect(report.resolvedDuckCount).toBe(1);
    expect(report.resolvedSleeveCount).toBe(1);
    expect(report.clashesRemaining).toBe(1);

    const updatedDuct = model.element(duct!.id);
    expect(Number(updatedDuct?.parameters[MEP_ELEVATION_PARAMETER])).toBeLessThan(2700);
    expect(formatClashResolutionGrid(report).length).toBe(4);
    expect(exportClashResolutionBcfJson(report)).toContain("Amalgative-Draft-ClashSolve");
  });
});
