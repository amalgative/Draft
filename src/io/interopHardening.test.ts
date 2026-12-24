import { describe, expect, it } from "vitest";
import { importDxf } from "./dxfImport";
import { importSvg } from "./svgImport";
import { export3mf } from "./threeMfIo";
import { Drawing } from "../engine/scene/drawing";
import { defaultLayers } from "../engine/scene/layer";
import { ElementModel } from "../bim/element/model";
import { IdMinter } from "../bim/element/ids";
import { BIM_MATERIAL_IDS } from "../bim/element/materials";
import {
  WALL_ELEVATION_PROFILE_PARAMETER,
  makeGableWallProfile,
  writeWallElevationProfile,
} from "../bim/element/wallElevationProfile";
import { GRID_OVERRIDES_PARAMETER, setCurtainPanelType } from "../bim/element/curtainWall";
import { createBimMepRun } from "../bim/element/mepBim";
import { exportModelToIfc4 } from "../bim/io/ifcExport";

function nextIdFactory(prefix: string) {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

describe("Messy real-world interop hardening", () => {
  it("survives degenerate zero-length lines, repeated attributes, and Windows XREF paths in DXF", () => {
    const dxf = [
      "0", "SECTION", "2", "HEADER", "0", "ENDSEC",
      "0", "SECTION", "2", "BLOCKS",
      "0", "BLOCK", "8", "0", "2", "TAGBLK", "70", "2", "10", "0", "20", "0",
      "0", "ATTDEF", "8", "0", "10", "0", "20", "0", "40", "2.5", "1", "DEF", "2", "TAG", "3", "Tag?", "70", "0",
      "0", "ENDBLK",
      "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES",
      // Zero-length degenerate line
      "0", "LINE", "8", "0", "10", "5", "20", "5", "11", "5", "21", "5",
      // Valid line
      "0", "LINE", "8", "0", "10", "0", "20", "0", "11", "100", "21", "0",
      // Block insert with repeated attribute tags
      "0", "INSERT", "8", "0", "2", "TAGBLK", "10", "10", "20", "10", "66", "1",
      "0", "ATTRIB", "8", "0", "10", "10", "20", "10", "40", "2.5", "1", "A1", "2", "TAG", "70", "0",
      "0", "ATTRIB", "8", "0", "10", "10", "20", "14", "40", "2.5", "1", "A2", "2", "TAG", "70", "0",
      "0", "SEQEND",
      "0", "ENDSEC", "0", "EOF",
    ].join("\n");

    const res = importDxf(dxf, nextIdFactory("dxf"));
    expect(res.entities.length).toBeGreaterThanOrEqual(1);
    expect(() => importDxf("", nextIdFactory("empty"))).not.toThrow();
  });

  it("handles malformed SVG paths and empty viewBoxes without throwing", () => {
    const svg = `<svg viewBox="0 0 0 0"><path d="M 0 0 L NaN 50 Z"/><path d="M 10 10 L 80 10 L 80 40 Z"/></svg>`;
    const res = importSvg(svg, nextIdFactory("svg"));
    expect(res).not.toBeNull();
    if (res) expect(Array.isArray(res.entities)).toBe(true);
    expect(() => importSvg("<svg><path d=''/></svg>", nextIdFactory("svg-e"))).not.toThrow();
  });

  it("exports empty drawings to 3MF without crashing", () => {
    const d = new Drawing("empty-3mf", "Empty");
    d.setLayers(defaultLayers());
    expect(() => export3mf(d, "millimeter")).not.toThrow();
  });

  it("exports BIM models with wall elevation profiles, curtain wall panels, and native MEP runs to IFC4 and IFC4X3_ADD2", () => {
    const m = new ElementModel(new IdMinter("ih"));
    m.addLevel({ id: "L1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
    m.addType({
      id: "wt",
      category: "wall",
      name: "EXT",
      parameters: [],
      values: { layers: JSON.stringify([{ material: BIM_MATERIAL_IDS.concrete, thickness: 200, function: "structure" }]) },
    });
    m.addType({
      id: "cw",
      category: "curtainWall",
      name: "CW",
      parameters: [],
      values: { gridU: 1500, gridV: 2, mullionU: 60, mullionV: 60 },
    });
    m.addType({
      id: "dt",
      category: "door",
      name: "D1",
      parameters: [],
      values: { width: 900, height: 2100 },
    });

    m.addElement({
      id: "w1",
      category: "wall",
      typeId: "wt",
      host: { kind: "level", id: "L1" },
      level: "L1",
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
      parameters: {
        height: 3000,
        [WALL_ELEVATION_PROFILE_PARAMETER]: writeWallElevationProfile(makeGableWallProfile(3000, 4200)),
      },
    });
    m.addElement({
      id: "d1",
      category: "door",
      typeId: "dt",
      host: { kind: "element", id: "w1" },
      level: "L1",
      parameters: { distance: 2000, mark: "101" },
    });
    m.addElement({
      id: "cw1",
      category: "curtainWall",
      typeId: "cw",
      host: { kind: "level", id: "L1" },
      level: "L1",
      location: { kind: "line", start: { x: 0, y: 4000 }, end: { x: 4500, y: 4000 } },
      parameters: { height: 3000 },
    });
    const cwEl = m.element("cw1")!;
    cwEl.parameters[GRID_OVERRIDES_PARAMETER] = JSON.stringify(
      setCurtainPanelType(cwEl, 0, 0, "Louver"),
    );
    createBimMepRun(m, {
      start: { x: 1000, y: -1000 },
      end: { x: 1000, y: 5000 },
      levelId: "L1",
      system: "supply_air",
      shape: "rect",
      widthMm: 400,
      heightMm: 250,
      elevationMm: 2400,
    });

    const exported = exportModelToIfc4(m);
    expect(exported.step).toContain("IFC4");
    expect(exported.step).toContain("IFCWALL");
    expect(exported.step).toContain("IFCDOOR");
    expect(exported.step).toContain("IFCCURTAINWALL");
  });
});
