import { describe, expect, it } from "vitest";
import { createDrawing } from "../engine/scene/drawing";
import { makeDimensionFields } from "../engine/scene/dimension";
import type { Entity, TableEntity } from "../engine/scene/entity";
import { exportDwg, hasDwgContent } from "./dwgExport";
import { importDwg } from "./dwgImport";

const WHEN = new Date("2026-10-02T00:00:00Z");

describe("DWG export — tables and leaders", () => {
  it("exports tables as exploded grid lines + text without marking table unsupported", () => {
    const d = createDrawing();
    const table: TableEntity = {
      id: "tbl-1",
      type: "table",
      layerId: "0",
      color: "ByLayer",
      lineweight: "ByLayer",
      linetype: "ByLayer",
      styleId: "Standard",
      at: { x: 0, y: 0 },
      rotation: 0,
      hasTitle: false,
      hasHeader: false,
      colWidths: [40, 40],
      rowHeights: [10, 10],
      cells: [
        ["MARK", "DESC"],
        ["D1", "ENTRY"],
      ],
    };
    d.add(table);

    expect(hasDwgContent(d)).toBe(true);
    const out = exportDwg(d, { now: WHEN });
    expect(out.bytes).not.toBeNull();
    expect(out.unsupported.get("table")).toBeUndefined();
    expect(out.approximated.get("tableExploded")).toBe(1);
    expect(out.entities).toBe(1);

    const parsed = importDwg(out.bytes!, () => d.nextId());
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    const texts = parsed.entities.filter((e) => e.type === "text").map((t) => t.content);
    expect(texts).toContain("MARK");
    expect(texts).toContain("ENTRY");
  });

  it("exports leader dimensions cleanly into DWG lines, arrowheads, and callout text", () => {
    const d = createDrawing();
    const leader = {
      id: "ldr-1",
      layerId: "0",
      ...makeDimensionFields(
        "leader",
        { x: 0, y: 0 },
        { x: 10, y: 10 },
        { x: 20, y: 10 },
        {
          textOverride: "W1 DETAIL",
          measurement: 0,
        },
      ),
    } as unknown as Entity;
    d.add(leader);

    expect(hasDwgContent(d)).toBe(true);
    const out = exportDwg(d, { now: WHEN });
    expect(out.bytes).not.toBeNull();
    expect(out.skipped.get("dimensionKind")).toBeUndefined();
    expect(out.approximated.get("dimensionLeader")).toBe(1);
    expect(out.entities).toBe(1);

    const parsed = importDwg(out.bytes!, () => d.nextId());
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    const texts = parsed.entities.filter((e) => e.type === "text").map((t) => t.content);
    expect(texts.some((s) => s.includes("W1 DETAIL"))).toBe(true);
  });
});
