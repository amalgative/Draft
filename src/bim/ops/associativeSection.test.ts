import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { newBimModel } from "../state/bimDocumentStore";
import { generateFloorPlanLayout } from "./spacePlanner";
import { generateSmartRoof } from "./roofGenerator";
import { AUTO_SECTION_TAG, generateAssociativeSection } from "./associativeSection";

describe("Associative 2D BIM Section Sync (AUTOSECTION)", () => {
  it("cuts walls/roofs/levels and replaces stale geometry cleanly on re-run", () => {
    const model = newBimModel();
    const lvId = model.levels()[0]!.id;
    generateFloorPlanLayout(model, { minX: 0, minY: 0, maxX: 12000, maxY: 8000 }, lvId, { preset: "officeSuite" });
    generateSmartRoof(model, lvId, { preset: "gable" });

    const drawing = new Drawing("sec-1", "Section Test");
    const r1 = generateAssociativeSection(model, drawing, { axis: "X" });
    expect(r1.wallCuts).toBeGreaterThan(0);
    expect(r1.roofCuts).toBe(1);
    expect(r1.levelLines).toBeGreaterThanOrEqual(1);

    const r2 = generateAssociativeSection(model, drawing, { axis: "X" });
    const tagged = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === AUTO_SECTION_TAG);
    expect(tagged.length).toBe(r2.entityCount);
  });
});
