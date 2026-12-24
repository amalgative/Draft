import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { newBimModel } from "../state/bimDocumentStore";
import { makeView } from "./view";
import { makeSheet, TITLEBLOCK_FIELDS } from "./sheet";
import { resolveBackReference, resolveSheetRef } from "./cdMarkers";
import { createDetailCalloutAndPlaceOnSheet } from "./detailCalloutFlow";

describe("createDetailCalloutAndPlaceOnSheet", () => {
  it("creates a scaled detail callout view, places it on a detail sheet, and links back-reference", () => {
    const drawing = new Drawing("callout-flow", "Callout Flow");
    const model = newBimModel("test");
    const tb = { id: model.mint(), name: "A1", size: "A1" as const, fields: [...TITLEBLOCK_FIELDS] };
    model.addTitleblock(tb);
    const plan = makeView(model.mint(), "Level 1 Plan", "plan", model.levels()[0]?.id);
    model.addView(plan);
    const mainSheet = makeSheet(model.mint(), "A101", "Main Plan");
    mainSheet.titleblockId = tb.id;
    mainSheet.viewports.push({
      id: model.mint(),
      viewId: plan.id,
      at: { x: 420, y: 300 },
      widthMm: 500,
      heightMm: 400,
      showTitle: true,
    });
    model.addSheet(mainSheet);

    const res = createDetailCalloutAndPlaceOnSheet(drawing, model, {
      parentViewId: plan.id,
      scale: 10,
      cropBox: { minX: 100, minY: 200, maxX: 1600, maxY: 1400 },
    });

    expect(res).not.toBeNull();
    expect(res!.view.type).toBe("callout");
    expect(res!.view.scale).toBe(10);
    expect(res!.sheet.number).toBe("A501");
    expect(resolveSheetRef(model, res!.view.id)?.sheetNumber).toBe("A501");
    expect(resolveBackReference(model, res!.view)?.sheetNumber).toBe("A101");
  });
});
