import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import { generateFloorPlanLayout } from "./spacePlanner";
import {
  applyBimScheduleDiff,
  diffBimScheduleGrid,
  exportBimScheduleGrid,
  formatGridCsv,
  formatModelQaGrid,
  parseCsvGrid,
  runBimModelQa,
} from "./dataLinkAndQa";

describe("dataLinkAndQa (DATALINK / SEQBIM & MODELQA)", () => {
  it("round-trips BIM schedule metadata through CSV / Sequence grid with diff preview", () => {
    const model = newBimModel();
    const levelId = model.levels()[0]!.id;
    generateFloorPlanLayout(
      model,
      { minX: 0, minY: 0, maxX: 12000, maxY: 8000 },
      levelId,
      { preset: "apartment2br" },
    );

    const grid = exportBimScheduleGrid(model);
    const csv = formatGridCsv(grid);
    const parsed = parseCsvGrid(csv);
    expect(parsed.length).toBe(grid.length);

    // Edit a room name and door fireRating in the spreadsheet grid
    const hdr = parsed[0]!;
    const roomRow = parsed.find((r, i) => i > 0 && r[1] === "room")!;
    roomRow[hdr.indexOf("name")] = "Studio Lounge";
    const doorRow = parsed.find((r, i) => i > 0 && r[1] === "door")!;
    doorRow[hdr.indexOf("fireRating")] = "1HR";

    const diff = diffBimScheduleGrid(model, parsed);
    expect(diff.changes).toHaveLength(2);
    const applied = applyBimScheduleDiff(model, diff);
    expect(applied).toBe(2);
    expect(model.element(roomRow[0]!)?.parameters.name).toBe("Studio Lounge");
    expect(model.element(doorRow[0]!)?.parameters.fireRating).toBe("1HR");
  });

  it("flags fire-rated wall / unrated door mismatches, duplicate marks, and ADA failures", () => {
    const model = newBimModel();
    const levelId = model.levels()[0]!.id;
    generateFloorPlanLayout(
      model,
      { minX: 0, minY: 0, maxX: 12000, maxY: 8000 },
      levelId,
      { preset: "officeSuite" },
    );

    const doors = model.elementsOfCategory("door");
    const door = doors[0]!;
    door.parameters.width = 720;
    door.parameters.mark = "D-101";
    doors[1]!.parameters.mark = "D-101"; // duplicate mark

    if (door.host.kind === "element") {
      model.element(door.host.id)!.parameters.fireRating = "2HR";
    }

    const qa = runBimModelQa(model);
    expect(qa.passed).toBe(false);
    expect(qa.issues.some((i) => i.ruleId === "QA_FIRE_DOOR_RATING")).toBe(true);
    expect(qa.issues.some((i) => i.ruleId === "QA_DUPLICATE_MARK")).toBe(true);
    expect(qa.issues.some((i) => i.ruleId === "QA_ADA_DOOR_CLEAR")).toBe(true);

    const qaGrid = formatModelQaGrid(qa);
    expect(qaGrid[0]).toEqual(["ruleId", "severity", "elementId", "category", "level", "detail"]);
    expect(qaGrid.length).toBeGreaterThan(3);
  });
});
