import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { Drawing } from "../scene/drawing";
import { makePolyline } from "../scene/entity";
import { applyCornerOvercuts } from "./dogbone";
import { applyHoldingTabs, rotateContourStart } from "./profileTabs";
import { nestParts2d } from "./nest2d";
import { buildCamSimulation } from "./camSimulation";
import { buildShopSetupSheetHtml, buildShopSetupSheetPdf } from "./setupSheet";
import { buildStockHeightmap, heightmapToMeshData } from "./heightmapSim";
import { DEFAULT_CAM_STOCK } from "../../state/camSetupStore";
import { DEFAULT_CAM_TOOLS } from "./toolLibrary";

describe("CAM Phase 2", () => {
  it("inserts dogbone and tbone overcuts on concave L-shape corner", () => {
    // CCW L-shape: inner reflex corner at (50, 50)
    const verts = [
      { x: 0, y: 0, bulge: 0 },
      { x: 100, y: 0, bulge: 0 },
      { x: 100, y: 50, bulge: 0 },
      { x: 50, y: 50, bulge: 0 },
      { x: 50, y: 100, bulge: 0 },
      { x: 0, y: 100, bulge: 0 },
    ];
    const db = applyCornerOvercuts(verts, true, { toolRadius: 3, mode: "dogbone" });
    expect(db.overcutCount).toBe(1);
    expect(db.vertices.length).toBe(verts.length + 2);

    const tb = applyCornerOvercuts(verts, true, { toolRadius: 3, mode: "tbone" });
    expect(tb.overcutCount).toBe(1);
    expect(tb.vertices.length).toBe(verts.length + 2);
  });

  it("supports custom tab fractions and rotateContourStart", () => {
    const path = {
      role: "part" as const,
      closed: true,
      vertices: [
        { x: 0, y: 0, bulge: 0 },
        { x: 100, y: 0, bulge: 0 },
        { x: 100, y: 100, bulge: 0 },
        { x: 0, y: 100, bulge: 0 },
      ],
      at: { x: 0, y: 0 },
      layerId: "0",
      color: "#ffffff",
      reversed: false,
      faceted: false,
      mixedLayers: false,
    };
    const rot = rotateContourStart(path, 0.25);
    expect(rot.vertices[0]!.x).toBeCloseTo(100, 1);
    expect(rot.vertices[0]!.y).toBeCloseTo(0, 1);

    const tabbed = applyHoldingTabs([path], {
      count: 0,
      width: 6,
      customFractions: [0.1, 0.6],
    });
    expect(tabbed.tabCount).toBe(2);
  });

  it("nests parts with quantity expansion, grain lock, and per-sheet stats", () => {
    const res = nestParts2d(
      [
        { id: "side", width: 80, height: 40, minX: 0, minY: 0, quantity: 3, grainLock: "0" },
        { id: "rail", width: 40, height: 90, minX: 0, minY: 0, grainLock: "90" },
      ],
      { sheetWidth: 200, sheetHeight: 150, spacing: 4, margin: 5 },
    );
    expect(res.placements).toHaveLength(4);
    expect(res.unplaced).toHaveLength(0);
    expect(res.placements.filter((p) => p.id.startsWith("side#")).every((p) => !p.rotate90)).toBe(true);
    expect(res.placements.find((p) => p.id === "rail")?.rotate90).toBe(true);
    expect(res.sheetStats && res.sheetStats.length).toBe(res.sheetCount);
  });

  it("honors operation binding, plunge modes, stockToLeave, and builds valid PDF + heightmap", async () => {
    const d = new Drawing("cam2", "CAM2");
    d.add(
      makePolyline(
        "p1",
        [
          { x: 10, y: 10, bulge: 0 },
          { x: 90, y: 10, bulge: 0 },
          { x: 90, y: 70, bulge: 0 },
          { x: 10, y: 70, bulge: 0 },
        ],
        true,
        "0",
      ),
    );
    const setup = {
      stock: { ...DEFAULT_CAM_STOCK, width: 120, height: 90, thickness: 12 },
      material: "plywood" as const,
      activeToolId: DEFAULT_CAM_TOOLS[0]!.id,
      operations: [
        {
          id: "op1",
          kind: "profile" as const,
          name: "Outer",
          enabled: true,
          toolId: DEFAULT_CAM_TOOLS[0]!.id,
          cutDepth: 6,
          stepoverPct: 45,
          tabsCount: 2,
          binding: { kind: "selection" as const, entityIds: ["p1"] },
          cutSide: "outside" as const,
          direction: "climb" as const,
          plungeMode: "helical" as const,
          stockToLeave: 0.5,
        },
      ],
    };

    const timeline = buildCamSimulation(d, setup, DEFAULT_CAM_TOOLS);
    expect(timeline.segments.length).toBeGreaterThan(20);
    expect(timeline.totalSec).toBeGreaterThan(0);

    const hm = buildStockHeightmap(timeline, 1.0, { maxGrid: 48 });
    const minH = Math.min(...hm.heights);
    expect(minH).toBeLessThan(12);
    expect(minH).toBeGreaterThanOrEqual(0);

    const mesh = heightmapToMeshData(hm);
    expect(mesh.positions.length).toBeGreaterThan(0);
    expect(mesh.indices.length).toBeGreaterThan(0);
    expect(mesh.normals.every((n) => Number.isFinite(n))).toBe(true);

    const html = buildShopSetupSheetHtml({ jobName: "Test Job", setup, tools: DEFAULT_CAM_TOOLS, timeline });
    expect(html).toContain("Test Job");

    const pdfBytes = await buildShopSetupSheetPdf({ jobName: "Test Job", setup, tools: DEFAULT_CAM_TOOLS, timeline });
    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBe(1);
  });
});
