import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type SurfaceEntity } from "../engine/scene/entity";
import { exportDwg } from "./dwgExport";
import { importDxf } from "./dxfImport";

const mkId = () => {
  let n = 0;
  return () => `sh_${++n}`;
};

describe("stress hardening", () => {
  it("imports DXF LAYOUT records with 0x0 PlotSettings paper size using AcDbLayout limits", () => {
    const dxf = [
      "0", "SECTION", "2", "HEADER",
      "9", "$INSUNITS", "70", "1",
      "0", "ENDSEC",
      "0", "SECTION", "2", "TABLES",
      "0", "TABLE", "2", "BLOCK_RECORD",
      "0", "BLOCK_RECORD", "5", "1F", "2", "*Model_Space",
      "0", "BLOCK_RECORD", "5", "58", "2", "*Paper_Space",
      "0", "ENDTAB",
      "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES",
      "0", "ENDSEC",
      "0", "SECTION", "2", "OBJECTS",
      "0", "LAYOUT", "5", "2A", "330", "1A",
      "100", "AcDbPlotSettings", "2", "None", "44", "0.0", "45", "0.0", "73", "0",
      "100", "AcDbLayout", "1", "Layout1", "10", "0.0", "20", "0.0", "11", "12.0", "21", "9.0", "330", "58",
      "0", "LAYOUT", "5", "2B", "330", "1A",
      "100", "AcDbPlotSettings", "2", "None", "44", "609.6", "45", "914.4", "73", "1",
      "100", "AcDbLayout", "1", "Model", "10", "0.0", "20", "0.0", "11", "12.0", "21", "9.0", "330", "1F",
      "0", "ENDSEC",
      "0", "EOF",
    ].join("\n");

    const res = importDxf(dxf, mkId());
    expect(res.layouts).toHaveLength(1);
    expect(res.layouts[0]?.name).toBe("Layout1");
    expect(res.layouts[0]?.paper).toEqual({ width: 12, height: 9 });
  });

  it("skips DXF LAYOUT records when both PlotSettings paper size and AcDbLayout limits are zero", () => {
    const dxf = [
      "0", "SECTION", "2", "TABLES",
      "0", "TABLE", "2", "BLOCK_RECORD",
      "0", "BLOCK_RECORD", "5", "58", "2", "*Paper_Space",
      "0", "ENDTAB",
      "0", "ENDSEC",
      "0", "SECTION", "2", "OBJECTS",
      "0", "LAYOUT", "5", "2A",
      "100", "AcDbPlotSettings", "44", "0.0", "45", "0.0",
      "100", "AcDbLayout", "1", "EmptySheet", "10", "0.0", "20", "0.0", "11", "0.0", "21", "0.0", "330", "58",
      "0", "ENDSEC",
      "0", "EOF",
    ].join("\n");

    const res = importDxf(dxf, mkId());
    expect(res.layouts).toHaveLength(0);
  });

  it("exports standalone surface entities as DWG polyface meshes with zero unsupported counts", () => {
    const drawing = new Drawing("d_surf", "Surface DWG");
    const surf: SurfaceEntity = {
      id: "surf_1",
      type: "surface",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: { x: 10, y: 20 },
      rotation: 0,
      file: "test.stp",
      name: "Sheet1",
      faces: [
        {
          faceId: 1,
          surface: { kind: "plane" },
          mesh: {
            verts: [0, 0, 0, 5, 0, 0, 5, 5, 0, 0, 5, 0],
            tris: [0, 1, 2, 0, 2, 3],
          },
          rings: [[{ x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, { x: 5, y: 5, z: 0 }, { x: 0, y: 5, z: 0 }]],
          worstDeviation: 0,
          boundaryLimited: false,
        },
      ],
    };
    drawing.add(surf);
    const out = exportDwg(drawing, { now: new Date("2026-01-01T00:00:00Z") });
    expect(out.unsupported.size).toBe(0);
    expect(out.entities).toBe(1);
    expect(out.approximated.get("surfaceMesh")).toBe(1);
  });
});
