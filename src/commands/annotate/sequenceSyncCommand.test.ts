import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SequenceSheetSnapshot } from "../../net/sequenceClient";

const sampleSnapshot: SequenceSheetSnapshot = {
  roomId: "room-42",
  sheetId: "sheet-doors",
  title: "Door Schedule",
  columns: [
    { id: "c1", name: "Param", index: 0 },
    { id: "c2", name: "Value", index: 1 },
  ],
  rows: [
    { id: "r1", index: 0 },
    { id: "r2", index: 1 },
  ],
  grid: [
    ["Param", "Value"],
    ["Width", "950"],
    ["Height", "2100"],
  ],
};

vi.mock("../../net/sequenceClient", async () => {
  const actual = await vi.importActual<typeof import("../../net/sequenceClient")>("../../net/sequenceClient");
  return {
    ...actual,
    readSequenceSheet: vi.fn(async () => sampleSnapshot),
    writeSequenceCells: vi.fn(async () => ({ written: 2 })),
  };
});

import "../registry";
import { registry } from "../registry";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeTable } from "../draw/tableCommands";
import { diffSequenceParams, diffSequenceTable } from "./sequenceSyncCommand";

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("SEQSYNC Preview dry-run & pure diff helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("computes pure non-mutating table diffs against incoming Sequence snapshots", () => {
    const d = new Drawing("seq", "Schedule");
    const base = makeTable(d.nextId(), { x: 0, y: 0 }, 2, 2, d.activeLayer, {
      hasTitle: false,
      hasHeader: true,
      colWidth: 2,
    });
    const table = {
      ...base,
      cells: [
        ["Param", "Value"],
        ["Width", "900"],
      ],
    };
    const td = diffSequenceTable(table, sampleSnapshot);
    expect(td.addedRows).toBe(1); // "Height", "2100" row is new
    expect(td.changedCells).toBe(3); // "900"->"950" plus 2 new cells
    expect(td.unchangedCells).toBe(3); // "Param", "Value", "Width"
  });

  it("counts unmatched parameters when no system definition is present", () => {
    const d = new Drawing("plain", "Plain");
    const pd = diffSequenceParams(d, [{ name: "Width", value: 950 }]);
    expect(pd.unmatched).toBe(1);
    expect(pd.changed).toBe(0);
    expect(pd.unchanged).toBe(0);
  });

  it("runs SEQSYNC Preview end-to-end without mutating drawing entities", async () => {
    const d = new Drawing("pv", "Linked");
    const base = makeTable(d.nextId(), { x: 0, y: 0 }, 2, 2, d.activeLayer, {
      hasTitle: false,
      hasHeader: true,
      colWidth: 2,
    });
    const linked = {
      ...base,
      cells: [
        ["Param", "Value"],
        ["Width", "900"],
      ],
      dataLink: {
        kind: "sequence" as const,
        source: "room-42",
        sheetId: "sheet-doors",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    };
    d.add(linked);
    const beforeCount = [...d.all()].length;

    const echoes: string[] = [];
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text) => echoes.push(text),
    });

    const def = registry.get("annotate.seqsync")!;
    expect(def).toBeDefined();
    const run = session.run(def);
    for (const ans of ["Preview", "room-42", "sheet-doors"]) {
      await settle();
      session.submitText(ans);
    }
    await run;

    expect([...d.all()]).toHaveLength(beforeCount);
    expect(echoes.length).toBeGreaterThan(0);
  });
});
