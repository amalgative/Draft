import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { makeBlockRefFields } from "./block";
import { DEFAULT_APPEARANCE, makeLine, type BlockRefEntity } from "./entity";
import { pt } from "../geometry/vec";
import {
  buildBomTableRows,
  evaluateTableCell,
  parseCsvToCells,
  tableToCsv,
} from "./tableFormulas";
import { tableParts } from "./tableGeometry";
import { DEFAULT_TABLE_STYLE_ID, defaultTableStyles } from "./tableStyle";
import type { TableEntityFields } from "./tableEntity";

function makeFields(cells: string[][]): TableEntityFields {
  return {
    type: "table",
    at: pt(0, 0),
    rotation: 0,
    styleId: DEFAULT_TABLE_STYLE_ID,
    colWidths: Array(cells[0]?.length ?? 1).fill(4),
    rowHeights: Array(cells.length).fill(1),
    cells,
    hasTitle: false,
    hasHeader: false,
  };
}

describe("tableFormulas", () => {
  it("evaluates arithmetic, cell refs, ranges, and aggregate functions", () => {
    const t = makeFields([
      ["10", "20", "30", "=SUM(A1:C1)"],
      ["5", "15", "text", "=AVERAGE(A2:C2)"],
      ["=A1+B2*2", "=COUNT(A2:C2)", "=MIN(A1:C1)", "=MAX(A1:C1)"],
      ["=ROUND(10/3, 2)", "=2+3*2^2", "=D1+A3", "=(A1+B1)/3"],
    ]);

    expect(evaluateTableCell(t, 0, 3)).toBe("60");
    expect(evaluateTableCell(t, 1, 3)).toBe("10");
    expect(evaluateTableCell(t, 2, 0)).toBe("40");
    expect(evaluateTableCell(t, 2, 1)).toBe("2");
    expect(evaluateTableCell(t, 2, 2)).toBe("10");
    expect(evaluateTableCell(t, 2, 3)).toBe("30");
    expect(evaluateTableCell(t, 3, 0)).toBe("3.33");
    expect(evaluateTableCell(t, 3, 1)).toBe("14");
    expect(evaluateTableCell(t, 3, 2)).toBe("100");
    expect(evaluateTableCell(t, 3, 3)).toBe("10");
  });

  it("reports cycle, zero-division, unknown-name, and out-of-range errors safely", () => {
    const t = makeFields([
      ["=B1+1", "=A1+1"],
      ["=10/0", "=UNKNOWN(A1)"],
      ["=Z99", "plain"],
    ]);

    expect(evaluateTableCell(t, 0, 0)).toBe("#CYCLE!");
    expect(evaluateTableCell(t, 1, 0)).toBe("#DIV/0!");
    expect(evaluateTableCell(t, 1, 1)).toBe("#NAME?");
    expect(evaluateTableCell(t, 2, 0)).toBe("#REF!");
    expect(evaluateTableCell(t, 2, 1)).toBe("plain");
  });

  it("renders evaluated formula values through tableParts geometry", () => {
    const table = {
      id: "t1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeFields([
        ["Item", "Qty"],
        ["Bolt", "4"],
        ["Nut", "6"],
        ["Total", "=SUM(B2:B3)"],
      ]),
    };
    const parts = tableParts(table, defaultTableStyles()[0]);
    const texts = parts.texts.map((p) => p.content);
    expect(texts).toContain("10");
    expect(texts).not.toContain("=SUM(B2:B3)");
  });

  it("round-trips RFC 4180 CSV with quotes, commas, and formulas", () => {
    const table = makeFields([
      ["Part, Spec", "Qty"],
      ['Bracket "L"', "3"],
      ["Plate", "=B2*2"],
    ]);
    const csv = tableToCsv(table, true);
    expect(csv).toBe('"Part, Spec",Qty\n"Bracket ""L""",3\nPlate,6');
    const parsed = parseCsvToCells(csv);
    expect(parsed).toEqual([
      ["Part, Spec", "Qty"],
      ['Bracket "L"', "3"],
      ["Plate", "6"],
    ]);
  });

  it("builds BOM schedule rows from block references with live SUM total", () => {
    const drawing = new Drawing("d1", "BOM");
    drawing.setBlock({
      id: "b1",
      name: "M8_Bolt",
      basePoint: pt(0, 0),
      entities: [makeLine("l1", pt(0, 0), pt(1, 0), "0")],
    });
    drawing.setBlock({
      id: "b2",
      name: "M8_Nut",
      basePoint: pt(0, 0),
      entities: [makeLine("l2", pt(0, 0), pt(1, 0), "0")],
    });
    const ref1: BlockRefEntity = {
      id: "r1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("b1", pt(0, 0), { attributes: { FINISH: "Zinc" } }),
    };
    const ref2: BlockRefEntity = {
      id: "r2",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("b1", pt(5, 0), { attributes: { FINISH: "Zinc" } }),
    };
    const ref3: BlockRefEntity = {
      id: "r3",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("b2", pt(10, 0)),
    };
    drawing.add(ref1);
    drawing.add(ref2);
    drawing.add(ref3);

    const bom = buildBomTableRows(drawing);
    expect(bom.totalInstances).toBe(3);
    expect(bom.uniqueItems).toBe(2);
    expect(bom.cells[2]).toEqual(["1", "M8_Bolt", "0", "FINISH=Zinc", "2"]);
    expect(bom.cells[3]).toEqual(["2", "M8_Nut", "0", "-", "1"]);
    const evalTable = makeFields(bom.cells);
    const totalRow = bom.cells.length - 1;
    expect(evaluateTableCell(evalTable, totalRow, 3)).toBe("2");
    expect(evaluateTableCell(evalTable, totalRow, 4)).toBe("3");
  });
});
