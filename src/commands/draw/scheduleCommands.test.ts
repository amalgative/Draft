import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeBlockRefFields } from "../../engine/scene/block";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  type BlockRefEntity,
  type TableEntity,
} from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { evaluateTableCell } from "../../engine/scene/tableFormulas";
import { bomScheduleCommand, mergeLinkedTableCells, tableCsvCommand, tableUpdateCommand } from "./scheduleCommands";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function harness() {
  const drawing = new Drawing("d1", "Schedules");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("BOMSCHEDULE and TABLECSV commands", () => {
  it("BOMSCHEDULE creates a merged BOM table with formula totals", async () => {
    const { drawing, session } = harness();
    drawing.setBlock({
      id: "b-door",
      name: "Door_900",
      basePoint: pt(0, 0),
      entities: [makeLine("d1", pt(0, 0), pt(1, 0), "0")],
    });
    const r1: BlockRefEntity = {
      id: "i1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("b-door", pt(0, 0)),
    };
    const r2: BlockRefEntity = {
      id: "i2",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("b-door", pt(5, 0)),
    };
    drawing.add(r1);
    drawing.add(r2);

    const running = session.run(bomScheduleCommand);
    await settle();
    session.submitText("0,0");
    await running;

    const tables = [...drawing.all()].filter((e): e is TableEntity => e.type === "table");
    expect(tables).toHaveLength(1);
    const table = tables[0];
    expect(table.merges?.A1).toEqual({ rows: 1, cols: 5 });
    expect(table.cells[2][1]).toBe("Door_900");
    expect(table.cells[2][4]).toBe("2");
    expect(evaluateTableCell(table, 3, 4)).toBe("2");
  });

  it("TABLECSV imports and exports CSV tables with formula evaluation", async () => {
    const { drawing, session, log } = harness();

    // Import CSV
    const imp = session.run(tableCsvCommand);
    await settle();
    session.submitText("Import");
    await settle();
    session.submitText("10,10");
    await settle();
    session.submitText("Item,Qty\\nBolt,5\\nTotal,=B2*2");
    await imp;

    const tables = [...drawing.all()].filter((e): e is TableEntity => e.type === "table");
    expect(tables).toHaveLength(1);
    const imported = tables[0];
    expect(imported.cells).toEqual([
      ["Item", "Qty"],
      ["Bolt", "5"],
      ["Total", "=B2*2"],
    ]);

    // Export CSV
    drawing.setSelection([imported.id]);
    log.length = 0;
    const exp = session.run(tableCsvCommand);
    await settle();
    session.submitText("Export");
    await exp;

    expect(log.some((line) => line.includes("Total,10"))).toBe(true);
    expect(imported.dataLink?.kind).toBe("csv");
  });

  it("TABLEUPDATE refreshes Sequence-linked tables while preserving live formula cells", async () => {
    const { drawing, session } = harness();
    const imp = session.run(tableCsvCommand);
    await settle();
    session.submitText("Import");
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("Item,Qty\\nBolt,5\\nTotal,=B2*3");
    await imp;

    const tbl = [...drawing.all()].find((e): e is TableEntity => e.type === "table")!;
    drawing.replace({
      ...tbl,
      dataLink: { kind: "sequence", source: "room_1", sheetId: "sheet_1" },
    });

    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: "1",
          result: {
            structuredContent: {
              columns: [
                { id: "c_item", name: "Item" },
                { id: "c_qty", name: "Qty" },
              ],
              rows: [
                { id: "r_1", cells: { c_item: "Bolt", c_qty: 12 } },
                { id: "r_2", cells: { c_item: "Total", c_qty: "" } },
              ],
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    const upd = session.run(tableUpdateCommand);
    await settle();
    await upd;

    const updated = drawing.get(tbl.id) as TableEntity;
    expect(updated.cells[1][1]).toBe("12");
    expect(updated.cells[2][1]).toBe("=B2*3");
    expect(evaluateTableCell(updated, 2, 1)).toBe("36");
    expect(mergeLinkedTableCells(updated, [["Item", "Qty"], ["Nut", "8"]]).cells[1][1]).toBe("8");
  });
});
