import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { defaultSheetIn } from "./layout";
import { makeBlockRefFields } from "./block";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  makeText,
  type BlockRefEntity,
  type TextEntity,
} from "./entity";
import { pt } from "../geometry/vec";
import {
  buildSheetIndexCells,
  buildSheetSetSummary,
  renumberSheets,
  syncSheetTitleFields,
} from "./sheetSet";
import { evaluateTableCell } from "./tableFormulas";

describe("sheetSet", () => {
  it("summarizes layouts, renumbers sheets, and builds formula Sheet Index rows", () => {
    const drawing = new Drawing("d1", "MainProj");
    const paper = defaultSheetIn("inches");
    const l1 = drawing.addLayout("Plan", paper);
    const l2 = drawing.addLayout("Elevation", paper);
    l2.space.put({
      id: "vp1",
      type: "viewport",
      center: pt(10, 10),
      width: 12,
      height: 8,
      target: pt(0, 0),
      scale: 1,
      locked: false,
      on: true,
      layerId: "0",
      ...DEFAULT_APPEARANCE,
    });

    const renamed = renumberSheets(drawing, "A-", 101);
    expect(renamed.renamed).toBe(2);
    expect(renamed.names).toEqual(["A-101", "A-102"]);
    expect(l1.name).toBe("A-101");
    expect(l2.name).toBe("A-102");

    const summary = buildSheetSetSummary(drawing);
    expect(summary.sheetCount).toBe(2);
    expect(summary.sheets[1].viewportCount).toBe(1);

    const cells = buildSheetIndexCells(summary);
    expect(cells[2][1]).toBe("A-101");
    expect(cells[3][1]).toBe("A-102");
    expect(
      evaluateTableCell(
        {
          type: "table",
          at: pt(0, 0),
          rotation: 0,
          styleId: "Standard",
          colWidths: [1, 2, 2, 1],
          rowHeights: Array(cells.length).fill(1),
          cells,
          hasTitle: true,
          hasHeader: true,
        },
        cells.length - 1,
        3,
      ),
    ).toBe("1");
  });

  it("synchronizes both dynamic TextFields and title-block BlockRef attributes across sheets", () => {
    const drawing = new Drawing("d1", "SetSync");
    const paper = defaultSheetIn("inches");
    const l1 = drawing.addLayout("Floor Plan", paper);
    const l2 = drawing.addLayout("Roof Plan", paper);

    drawing.setBlock({
      id: "tb",
      name: "TitleBlock",
      basePoint: pt(0, 0),
      entities: [makeLine("border", pt(0, 0), pt(10, 0), "0")],
    });

    const textWithField: TextEntity = {
      ...makeText("txt-1", pt(2, 2), "Sheet ?", 2.5, "0"),
      fields: [{ from: 6, to: 7, kind: "sheetName" }],
    };
    l1.space.put(textWithField);

    const tb1: BlockRefEntity = {
      id: "tb-1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("tb", pt(0, 0), {
        attributes: {
          SHEET_NO: "0",
          SHEET_TOTAL: "0",
          SHEET_NAME: "Old",
          PROJECT: "Draft",
          REVISION: "0",
        },
      }),
    };
    const tb2: BlockRefEntity = {
      id: "tb-2",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("tb", pt(0, 0), {
        attributes: {
          SHEET_NO: "0",
          SHEET_TOTAL: "0",
          SHEET_NAME: "Old",
          PROJECT: "Draft",
          REVISION: "0",
        },
      }),
    };
    l1.space.put(tb1);
    l2.space.put(tb2);

    const result = syncSheetTitleFields(drawing, {
      project: "Tower Alpha",
      revision: "R2",
    });

    expect(result.textFieldsUpdated).toBe(1);
    expect(result.titleBlocksUpdated).toBe(2);
    expect((l1.space.get("txt-1") as TextEntity).content).toBe("Sheet Floor Plan");
    expect((l1.space.get("tb-1") as BlockRefEntity).attributes).toEqual({
      SHEET_NO: "1",
      SHEET_TOTAL: "2",
      SHEET_NAME: "Floor Plan",
      PROJECT: "Tower Alpha",
      REVISION: "R2",
    });
    expect((l2.space.get("tb-2") as BlockRefEntity).attributes).toEqual({
      SHEET_NO: "2",
      SHEET_TOTAL: "2",
      SHEET_NAME: "Roof Plan",
      PROJECT: "Tower Alpha",
      REVISION: "R2",
    });
  });
});
