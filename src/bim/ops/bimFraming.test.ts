import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import { DISTANCE_PARAMETER, HEIGHT_PARAMETER, SILL_PARAMETER, WIDTH_PARAMETER } from "../element/opening";
import { formatFramingCutListCsv, frameBimModel } from "./bimFraming";

describe("Automated BIM Framing & 1D Stock Nesting Cut-List", () => {
  it("frames walls with opening king/jack/header/sill/cripple studs and floor joists with FFD nesting", () => {
    const model = newBimModel();
    const lv = model.levels()[0]!;
    const wallTypeId = model.mint();
    model.addType({ id: wallTypeId, category: "wall", name: "Wall-150", parameters: [], values: { thickness: 150, height: 3000 } });
    const winTypeId = model.mint();
    model.addType({ id: winTypeId, category: "window", name: "Win-1500", parameters: [], values: { [WIDTH_PARAMETER]: 1500, [HEIGHT_PARAMETER]: 1200 } });
    const floorTypeId = model.mint();
    model.addType({ id: floorTypeId, category: "floor", name: "Floor-200", parameters: [], values: { thickness: 200 } });

    const wallId = model.mint();
    model.addElement({
      id: wallId,
      category: "wall",
      typeId: wallTypeId,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
      parameters: { thickness: 150, height: 3000 },
    });

    model.addElement({
      id: model.mint(),
      category: "window",
      typeId: winTypeId,
      host: { kind: "element", id: wallId },
      level: lv.id,
      parameters: {
        [DISTANCE_PARAMETER]: 2000,
        [WIDTH_PARAMETER]: 1500,
        [HEIGHT_PARAMETER]: 1200,
        [SILL_PARAMETER]: 900,
      },
    });

    model.addElement({
      id: model.mint(),
      category: "floor",
      typeId: floorTypeId,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 6000, y: 0 },
          { x: 6000, y: 4000 },
          { x: 0, y: 4000 },
        ],
      },
      parameters: { thickness: 200 },
    });

    let seq = 1;
    const report = frameBimModel(model, () => "fr-" + String(seq++), {
      system: "wood_2x6",
      spacingMm: 400,
      stockLengthMm: 4880,
    });

    expect(report.wallsFramed).toBe(1);
    expect(report.floorsFramed).toBe(1);
    expect(report.members.some((m) => m.role === "king-stud")).toBe(true);
    expect(report.members.some((m) => m.role === "jack-stud")).toBe(true);
    expect(report.members.some((m) => m.role === "header")).toBe(true);
    expect(report.members.some((m) => m.role === "cripple-stud")).toBe(true);
    expect(report.members.some((m) => m.role === "floor-joist")).toBe(true);
    expect(report.nesting.stockBarsRequired).toBeGreaterThan(0);
    expect(report.nesting.wastePct).toBeGreaterThanOrEqual(0);
    expect(formatFramingCutListCsv(report)).toContain("memberId,hostElementId,role,profileCode");
  });
});
