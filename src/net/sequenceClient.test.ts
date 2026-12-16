import { afterEach, describe, expect, it, vi } from "vitest";
import {
  extractParameterPairs,
  readSequenceSheet,
  tableRowsToSequenceWrites,
  writeSequenceCells,
} from "./sequenceClient";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("sequenceClient", () => {
  it("reads a Sequence sheet snapshot via POST /mcp and extracts parameters", async () => {
    globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { params: { name: string } };
      expect(body.params.name).toBe("sheet.readSnapshot");
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: "1",
          result: {
            structuredContent: {
              title: "Door Parameters",
              columns: [
                { id: "c_name", name: "Parameter" },
                { id: "c_val", name: "Value" },
              ],
              rows: [
                { id: "r_1", cells: { c_name: "Width", c_val: 36 } },
                { id: "r_2", cells: { c_name: "Height", c_val: 84 } },
              ],
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const snap = await readSequenceSheet("http://localhost:8080", "ams_token", {
      roomId: "room_1",
      sheetId: "sheet_1",
    });
    expect(snap.title).toBe("Door Parameters");
    expect(snap.grid).toEqual([
      ["Parameter", "Value"],
      ["Width", "36"],
      ["Height", "84"],
    ]);
    expect(extractParameterPairs(snap)).toEqual([
      { name: "Width", value: 36 },
      { name: "Height", value: 84 },
    ]);
  });

  it("maps evaluated table rows to Sequence cell writes and sends sheet.writeCell calls", async () => {
    const writesSent: unknown[] = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { params: { name: string; arguments: unknown } };
      if (body.params.name === "sheet.writeCell") writesSent.push(body.params.arguments);
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: "1", result: { structuredContent: { ok: true } } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const snap = {
      roomId: "room_1",
      sheetId: "sheet_1",
      columns: [
        { id: "c_mark", name: "Mark", index: 0 },
        { id: "c_qty", name: "Qty", index: 1 },
      ],
      rows: [
        { id: "r_1", index: 0 },
        { id: "r_2", index: 1 },
      ],
      grid: [
        ["Mark", "Qty"],
        ["D1", "1"],
        ["D2", "2"],
      ],
    };

    const writes = tableRowsToSequenceWrites(
      [
        ["Mark", "Qty"],
        ["D1", "4"],
        ["D2", "8"],
      ],
      snap,
    );
    expect(writes).toEqual([
      { rowId: "r_1", columnId: "c_mark", value: "D1" },
      { rowId: "r_1", columnId: "c_qty", value: 4 },
      { rowId: "r_2", columnId: "c_mark", value: "D2" },
      { rowId: "r_2", columnId: "c_qty", value: 8 },
    ]);

    const out = await writeSequenceCells("http://localhost:8080", "ams_token", {
      roomId: "room_1",
      sheetId: "sheet_1",
      writes,
    });
    expect(out.written).toBe(4);
    expect(writesSent).toHaveLength(4);
  });
});
