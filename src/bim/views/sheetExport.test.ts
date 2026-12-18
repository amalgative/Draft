import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { ensureDefaultElementTypeFromModel } from "../commands/bimTypeUtil";
import { defaultLevels } from "../element/datum/level";
import { IdMinter } from "../element/ids";
import { ElementModel } from "../element/model";
import { syncEmitted } from "../element/sync";
import { makeSheet, TITLEBLOCK_FIELDS } from "./sheet";
import { exportBimSheetToCad } from "./sheetExport";
import { makeView } from "./view";

describe("BIM sheet DWG & DXF export", () => {
  function setupSheet() {
    const model = new ElementModel(new IdMinter("cad"));
    for (const l of defaultLevels(() => model.mint())) model.addLevel(l);
    const lvl = model.levels()[0]!;
    model.project.name = "Phase 4 Office";
    model.project.number = "P4-001";
    model.project.clientName = "Amalgative";
    model.project.siteAddress = "100 Main St";
    model.project.projectAddress = "100 Main St";
    model.project.status = "Permit";
    model.project.issueDate = "2026-12-17";
    model.project.drawnBy = "LR";
    model.project.checkedBy = "LR";

    const wallType = ensureDefaultElementTypeFromModel(model, "wall", "Wall 200", [], { thickness: 200 });
    model.addElement({
      id: model.mint(),
      category: "wall",
      typeId: wallType,
      host: { kind: "level", id: lvl.id },
      level: lvl.id,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } },
      parameters: {},
    });

    const plan = makeView(model.mint(), "Level 0 Plan", "plan", lvl.id);
    model.addView(plan);
    model.setActiveView(plan.id);

    const tbId = model.mint();
    model.addTitleblock({
      id: tbId,
      name: "Standard A1",
      size: "A1",
      fields: [...TITLEBLOCK_FIELDS],
    });
    const sheet = makeSheet(model.mint(), "A101", "Ground Floor Plan");
    sheet.titleblockId = tbId;
    sheet.viewports.push({
      id: model.mint(),
      viewId: plan.id,
      at: { x: 420, y: 297 },
      showTitle: true,
    });
    model.addSheet(sheet);

    const drawing = new Drawing("d-sheet", "SheetTest");
    syncEmitted(drawing, model, "Init");
    return { drawing, model, sheet };
  }

  it("exports a BIM sheet with viewport and titleblock to valid AC1032 DWG", () => {
    const { drawing, model, sheet } = setupSheet();
    const res = exportBimSheetToCad(drawing, model, sheet, [], "dwg");
    expect(res.refusal).toBeNull();
    expect(res.bytes).not.toBeNull();
    expect(res.bytes!.length).toBeGreaterThan(500);
    const sig = new TextDecoder("ascii").decode(res.bytes!.slice(0, 6));
    expect(sig).toBe("AC1032");
  });

  it("exports a BIM sheet to valid R2000 DXF", () => {
    const { drawing, model, sheet } = setupSheet();
    const res = exportBimSheetToCad(drawing, model, sheet, [], "dxf");
    expect(res.refusal).toBeNull();
    expect(res.bytes).not.toBeNull();
    const text = new TextDecoder("utf-8").decode(res.bytes!);
    expect(text).toContain("SECTION");
    expect(text).toContain("ENTITIES");
    expect(text).toContain("EOF");
  });
});
