import { describe, expect, it } from "vitest";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { makeSheet } from "./sheet";
import { makeView } from "./view";
import { makeSchedule } from "./schedule";
import { autoArrangeSheetViewports, buildSheetPreview } from "./sheetComposer";

describe("sheet rendered viewports & live schedule sync", () => {
  it("forwards renderedImageDataUrl and renderedLabel into SheetPreviewModel and arranges alongside plans", () => {
    const model = new ElementModel(new IdMinter("tst"));
    const lvId = model.mint();
    model.addLevel({
      id: lvId,
      name: "Level 1",
      elevation: 0,
      story: true,
      generatesPlan: true,
    });
    const plan = makeView(model.mint(), "Plan L1", "plan", lvId);
    const renderView = makeView(model.mint(), "Perspective 1", "threeD");
    model.addView(plan);
    model.addView(renderView);

    const sheet = makeSheet(model.mint(), "A101", "Presentation");
    const dataUrl = "data:image/png;base64,iVBORw0KGgo=";
    sheet.viewports.push({
      id: model.mint(),
      viewId: plan.id,
      at: { x: 200, y: 300 },
      showTitle: true,
    });
    sheet.viewports.push({
      id: model.mint(),
      viewId: renderView.id,
      at: { x: 600, y: 300 },
      showTitle: true,
      renderedImageDataUrl: dataUrl,
      renderedLabel: "Path Trace",
      renderedCropMode: "fit",
    });
    model.addSheet(sheet);

    autoArrangeSheetViewports(model, sheet);
    const prev = buildSheetPreview(model, sheet);
    expect(prev.viewports).toHaveLength(2);
    expect(prev.viewports[0]!.renderedImageDataUrl).toBeUndefined();
    expect(prev.viewports[1]!.renderedImageDataUrl).toBe(dataUrl);
    expect(prev.viewports[1]!.renderedLabel).toBe("Path Trace");
    expect(prev.viewports[1]!.vp.renderedCropMode).toBe("fit");
    expect(prev.viewports[1]!.box.cx).toBeGreaterThan(prev.viewports[0]!.box.cx);
  });

  it("recomputes scheduleRowCount live when elements are added", () => {
    const model = new ElementModel(new IdMinter("tst"));
    const lvId = model.mint();
    model.addLevel({
      id: lvId,
      name: "Level 1",
      elevation: 0,
      story: true,
      generatesPlan: true,
    });
    const wallTypeId = model.mint();
    model.addType({
      id: wallTypeId,
      category: "wall",
      name: "Basic 200",
      parameters: [],
      values: { thickness: 200, height: 3000 },
    });
    const wallId = model.mint();
    expect(
      model.addElement({
        id: wallId,
        category: "wall",
        typeId: wallTypeId,
        host: { kind: "level", id: lvId },
        level: lvId,
        location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
        parameters: {},
      }),
    ).toBeNull();

    const doorTypeId = model.mint();
    model.addType({
      id: doorTypeId,
      category: "door",
      name: "Single 900",
      parameters: [],
      values: { width: 900, height: 2100 },
    });
    const schedView = makeView(model.mint(), "Door Schedule", "schedule");
    schedView.schedule = makeSchedule("door", ["mark", "type", "level", "width", "height"]);
    model.addView(schedView);

    const sheet = makeSheet(model.mint(), "A601", "Schedules");
    sheet.viewports.push({
      id: model.mint(),
      viewId: schedView.id,
      at: { x: 400, y: 300 },
      showTitle: true,
    });
    model.addSheet(sheet);

    const before = buildSheetPreview(model, sheet);
    expect(before.viewports[0]!.isSchedule).toBe(true);
    expect(before.viewports[0]!.scheduleRowCount).toBe(0);

    expect(
      model.addElement({
        id: model.mint(),
        category: "door",
        typeId: doorTypeId,
        host: { kind: "element", id: wallId },
        level: lvId,
        parameters: { mark: "D101", width: 900, height: 2100 },
      }),
    ).toBeNull();
    expect(
      model.addElement({
        id: model.mint(),
        category: "door",
        typeId: doorTypeId,
        host: { kind: "element", id: wallId },
        level: lvId,
        parameters: { mark: "D102", width: 900, height: 2100 },
      }),
    ).toBeNull();

    const after = buildSheetPreview(model, sheet);
    expect(after.viewports[0]!.scheduleRowCount).toBe(2);
  });
});
