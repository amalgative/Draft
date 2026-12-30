import { describe, expect, it } from "vitest";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { defaultLevels } from "../element/datum/level";
import { DISTANCE_PARAMETER, HEIGHT_PARAMETER, WIDTH_PARAMETER } from "../element/opening";
import { ensureDefaultElementTypeFromModel } from "../commands/bimTypeUtil";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { CommandSession } from "../../commands/session";
import { runGesture } from "../../commands/gesture";
import { loadBimWorkspace } from "../loader";
import { setBimState } from "../state/bimDocumentStore";
import { bimAutoCdCommand } from "../commands/docCommands";
import { autoDimensionAllWallsInView, generateCdSheetSet, renumberMarksInSchedule } from "./cdAutomation";

function buildTestBuilding(): ElementModel {
  const model = new ElementModel(new IdMinter("cd"));
  for (const l of defaultLevels(() => model.mint())) model.addLevel(l);
  const g0 = model.levels()[0]!.id;

  const gA = model.mint();
  const gB = model.mint();
  model.addGrid({
    id: gA,
    name: "A",
    sequence: "letter",
    start: { x: 0, y: -500 },
    end: { x: 0, y: 6500 },
    bubbleStart: true,
    bubbleEnd: true,
    bottomLevelId: null,
    topLevelId: null,
  });
  model.addGrid({
    id: gB,
    name: "1",
    sequence: "number",
    start: { x: -500, y: 0 },
    end: { x: 8500, y: 0 },
    bubbleStart: true,
    bubbleEnd: true,
    bottomLevelId: null,
    topLevelId: null,
  });

  const wallType = ensureDefaultElementTypeFromModel(model, "wall", "Ext 200", [], { thickness: 200 });
  const doorType = ensureDefaultElementTypeFromModel(model, "door", "Single", [], {
    [WIDTH_PARAMETER]: 900,
    [HEIGHT_PARAMETER]: 2100,
  });
  const winType = ensureDefaultElementTypeFromModel(model, "window", "Casement", [], {
    [WIDTH_PARAMETER]: 1200,
    [HEIGHT_PARAMETER]: 1200,
  });

  const w1 = model.mint();
  const w2 = model.mint();
  model.addElement({
    id: w1,
    category: "wall",
    typeId: wallType,
    level: g0,
    host: { kind: "level", id: g0 },
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 8000, y: 0 } },
    parameters: { height: 3000 },
  });
  model.addElement({
    id: w2,
    category: "wall",
    typeId: wallType,
    level: g0,
    host: { kind: "level", id: g0 },
    location: { kind: "line", start: { x: 8000, y: 0 }, end: { x: 8000, y: 6000 } },
    parameters: { height: 3000 },
  });
  model.addElement({
    id: model.mint(),
    category: "door",
    typeId: doorType,
    level: g0,
    host: { kind: "element", id: w1 },
    parameters: { [DISTANCE_PARAMETER]: 4000, mark: "Z-9" },
  });
  model.addElement({
    id: model.mint(),
    category: "door",
    typeId: doorType,
    level: g0,
    host: { kind: "element", id: w1 },
    parameters: { [DISTANCE_PARAMETER]: 1500, mark: "Z-2" },
  });
  model.addElement({
    id: model.mint(),
    category: "window",
    typeId: winType,
    level: g0,
    host: { kind: "element", id: w2 },
    parameters: { [DISTANCE_PARAMETER]: 3000 },
  });
  return model;
}

describe("BIM CD automation", () => {
  it("generates a full CD sheet set idempotently with plans, elevations, section, and schedules", () => {
    const model = buildTestBuilding();
    const first = generateCdSheetSet(model);
    expect(first.sheetsCreated).toBeGreaterThanOrEqual(4);
    expect(first.sheetNumbers).toContain("A101");
    expect(first.sheetNumbers).toContain("A201");
    expect(first.sheetNumbers).toContain("A301");
    expect(first.sheetNumbers).toContain("A601");
    expect(first.dimsAdded).toBeGreaterThan(0);
    expect(first.tagsAdded).toBeGreaterThan(0);

    // Second run is idempotent — creates no duplicate sheets or views
    const second = generateCdSheetSet(model);
    expect(second.sheetsCreated).toBe(0);
    expect(second.viewsCreated).toBe(0);
    expect(second.viewportsPlaced).toBe(0);
    expect(second.dimsAdded).toBe(0);
  });

  it("auto-dimensions undimensioned walls and skips already dimensioned walls", () => {
    const model = buildTestBuilding();
    const set = generateCdSheetSet(model, { autoDimAndTag: false });
    expect(set.dimsAdded).toBe(0);
    const planView = model.views().find((v) => v.type === "plan")!;
    const r1 = autoDimensionAllWallsInView(model, planView.id);
    expect(r1.wallChains).toBe(2);
    expect(r1.dimsAdded).toBeGreaterThanOrEqual(4);

    const r2 = autoDimensionAllWallsInView(model, planView.id);
    expect(r2.wallChains).toBe(0);
    expect(r2.dimsAdded).toBe(0);
  });

  it("deterministically renumbers door and window marks by level and spatial position", () => {
    const model = buildTestBuilding();
    const doorRes = renumberMarksInSchedule(model, "door");
    expect(doorRes.updated).toBe(2);
    const doors = model.elementsOfCategory("door").sort((a, b) =>
      String(a.parameters["mark"]).localeCompare(String(b.parameters["mark"])),
    );
    expect(doors.map((d) => d.parameters["mark"])).toEqual(["D-01", "D-02"]);
    expect(doors[0]!.parameters[DISTANCE_PARAMETER]).toBe(1500);
    expect(doors[1]!.parameters[DISTANCE_PARAMETER]).toBe(4000);

    const winRes = renumberMarksInSchedule(model, "window");
    expect(winRes.updated).toBe(1);
    expect(model.elementsOfCategory("window")[0]!.parameters["mark"]).toBe("W-01");
  });

  it("runs bim.autoCd end-to-end creating CD sheets, A501 detail callout, dims, tags, and marks", async () => {
    await loadBimWorkspace();
    const model = buildTestBuilding();
    const drawing = new Drawing("autocd-1", "AutoCD");
    drawing.setLayers(defaultLayers());
    setBimState(drawing, model);
    const echoes: string[] = [];
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (msg) => echoes.push(msg),
    });

    await runGesture(session, bimAutoCdCommand, []);
    expect(model.sheets().some((s) => s.number === "A101")).toBe(true);
    expect(model.sheets().some((s) => s.number === "A201")).toBe(true);
    expect(model.sheets().some((s) => s.number === "A301")).toBe(true);
    expect(model.sheets().some((s) => s.number === "A501")).toBe(true);
    expect(model.sheets().some((s) => s.number === "A601")).toBe(true);
    expect(model.views().some((v) => v.type === "callout")).toBe(true);
    expect(echoes.length).toBeGreaterThan(0);
  });
});
