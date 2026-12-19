import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import {
  BatchRenameLayoutsCommand,
  DuplicateLayoutCommand,
  ReorderLayoutCommand,
} from "../commands/layoutCommands";
import { makeLine, DEFAULT_APPEARANCE, type Entity } from "./entity";
import { makeViewportFields } from "./layout";
import {
  buildSheetIndexEntities,
  buildViewportTitleEntities,
  computePaperSnapGuides,
  planBatchRenumber,
  SHEET_INDEX_GENERATED_BY,
  vpTitleGeneratedBy,
} from "./sheetOrganizer";
import { buildTitleblockEntities, titleblockGeometry } from "./titleblockBuilder";
import { parseTitleblockPreset, serializeTitleblockPreset, TITLEBLOCK_PRESET_VERSION } from "./titleblockPreset";

describe("sheet organizer & titleblock stamps", () => {
  it("generates zone grid, north arrow, and graphic scale bar in titleblockGeometry", () => {
    const base = titleblockGeometry({
      layout: "right",
      paperWidth: 420,
      paperHeight: 297,
      projectName: "P",
      projectNumber: "1",
      sheetNumber: "A101",
      sheetTitle: "Plan",
      clientName: "C",
      scale: "1:100",
      drawnBy: "Me",
      issueDate: "2026-12-18",
    });
    const stamped = titleblockGeometry({
      layout: "right",
      paperWidth: 420,
      paperHeight: 297,
      projectName: "P",
      projectNumber: "1",
      sheetNumber: "A101",
      sheetTitle: "Plan",
      clientName: "C",
      scale: "1:100",
      drawnBy: "Me",
      issueDate: "2026-12-18",
      showZoneGrid: true,
      showNorthArrow: true,
      showScaleBar: true,
    });
    expect(stamped.segments.length).toBeGreaterThan(base.segments.length + 25);
    expect(stamped.texts.some((t) => t.content === "N")).toBe(true);
    expect(stamped.texts.some((t) => t.content === "A")).toBe(true);
    expect(stamped.texts.some((t) => t.content === "6")).toBe(true);
    const ents = buildTitleblockEntities(
      {
        layout: "right",
        paperWidth: 420,
        paperHeight: 297,
        projectName: "P",
        projectNumber: "1",
        sheetNumber: "A101",
        sheetTitle: "Plan",
        clientName: "C",
        scale: "1:100",
        drawnBy: "Me",
        issueDate: "2026-12-18",
        showZoneGrid: true,
        showNorthArrow: true,
        showScaleBar: true,
      },
      "0",
    );
    expect(ents.length).toBeGreaterThan(30);
  });

  it("round-trips stamp flags in .amtb presets", () => {
    const raw = serializeTitleblockPreset({
      version: TITLEBLOCK_PRESET_VERSION,
      id: "stamped",
      name: "Stamped",
      layout: "right",
      paperWidth: 841,
      paperHeight: 594,
      showRevisionSchedule: true,
      showZoneGrid: true,
      showNorthArrow: true,
      showScaleBar: true,
    });
    const parsed = parseTitleblockPreset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.preset.showZoneGrid).toBe(true);
    expect(parsed.preset.showNorthArrow).toBe(true);
    expect(parsed.preset.showScaleBar).toBe(true);
  });

  it("supports undoable reorder, batch renumber, and duplicate layouts", () => {
    const d = new Drawing("so1", "SO1");
    const s1 = d.addLayout("Sheet 1", { width: 420, height: 297 });
    const s2 = d.addLayout("Sheet 2", { width: 420, height: 297 });
    s1.space.put(makeLine("ln1", { x: 10, y: 10 }, { x: 50, y: 50 }, "0"));

    const reorder = new ReorderLayoutCommand(d, s2.id, 0);
    reorder.do();
    expect(d.layouts().map((l) => l.id)).toEqual([s2.id, s1.id]);
    reorder.undo();
    expect(d.layouts().map((l) => l.id)).toEqual([s1.id, s2.id]);

    const plan = planBatchRenumber(d.layouts(), "A", 101);
    expect(plan.map((p) => p.to)).toEqual(["A101", "A102"]);
    const batch = new BatchRenameLayoutsCommand(d, plan);
    batch.do();
    expect(d.layouts().map((l) => l.name)).toEqual(["A101", "A102"]);
    batch.undo();
    expect(d.layouts().map((l) => l.name)).toEqual(["Sheet 1", "Sheet 2"]);

    const dup = new DuplicateLayoutCommand(d, s1.id, "Sheet 1 Copy");
    dup.do();
    expect(d.layouts()).toHaveLength(3);
    expect([...dup.made!.space.all()]).toHaveLength(1);
    expect([...dup.made!.space.all()][0]!.id).not.toBe("ln1");
    dup.undo();
    expect(d.layouts()).toHaveLength(2);
  });

  it("builds sheet index and viewport title entities", () => {
    const d = new Drawing("so1", "SO1");
    const s1 = d.addLayout("A101", { width: 420, height: 297 });
    const vp: Entity = {
      id: "vp1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields({ x: 150, y: 150 }, 120, 80, { target: { x: 0, y: 0 }, scale: 0.01 }),
    };
    s1.space.put(vp);

    const idxEnts = buildSheetIndexEntities(d.layouts(), s1.paper, "0");
    expect(idxEnts.every((e) => e.generatedBy === SHEET_INDEX_GENERATED_BY)).toBe(true);
    expect(idxEnts.some((e) => e.type === "text" && e.content === "A101")).toBe(true);

    const titleEnts = buildViewportTitleEntities(vp, 1, "Floor Plan", "1:100", "0");
    expect(titleEnts).toHaveLength(5);
    expect(titleEnts.every((e) => e.generatedBy === vpTitleGeneratedBy("vp1"))).toBe(true);
  });

  it("computes LayOut-style paper snap guides against printable margin and peer viewport", () => {
    const res = computePaperSnapGuides(
      { minX: 12, minY: 50, maxX: 112, maxY: 130 },
      [{ minX: 150, minY: 52, maxX: 250, maxY: 132 }],
      { minX: 10, minY: 10, maxX: 410, maxY: 287 },
      5,
    );
    expect(res.dx).toBeCloseTo(-2);
    expect(res.dy).toBeCloseTo(2);
    expect(res.guides).toHaveLength(2);
  });
});
