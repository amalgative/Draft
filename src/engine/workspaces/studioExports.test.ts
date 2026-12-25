import { describe, expect, it } from "vitest";
import { nestParts2d } from "../cam/nest2d";
import { readZipEntries } from "../../io/zipRead";
import { buildXlsxWorkbook } from "../../io/xlsxExport";
import { exportNestedSheetsToDxf } from "./millworkExport";
import {
  buildTopoGrid,
  computeCutFill,
  extractContours,
  SAMPLE_TOPO_POINTS,
} from "./siteCivil";
import { exportSiteToGeoJson, exportSiteToLandXml } from "./siteExport";

describe("Studio export pipelines", () => {
  it("exports nested Millwork cut-sheets to valid ASCII R12 DXF with sheet layers, labels, and grain arrows", () => {
    const nest = nestParts2d(
      [
        { id: "SidePanel", width: 600, height: 800, minX: 0, minY: 0, quantity: 2 },
        { id: "Shelf", width: 560, height: 500, minX: 0, minY: 0, quantity: 1 },
      ],
      { sheetWidth: 2440, sheetHeight: 1220, spacing: 12, margin: 12, allowRotate90: true },
    );
    const dxf = exportNestedSheetsToDxf(nest, 2440, 1220);
    expect(dxf).toContain("SECTION\n2\nENTITIES");
    expect(dxf).toContain("SHEET_1");
    expect(dxf).toContain("CUT_PARTS");
    expect(dxf).toContain("TEXT_LABELS");
    expect(dxf).toContain("GRAIN");
    expect(dxf).toContain("SidePanel");
    expect(dxf).toContain("EOF");
  });

  it("exports Site grading contours and pad to RFC 7946 GeoJSON and LandXML 1.2", () => {
    const grid = buildTopoGrid(SAMPLE_TOPO_POINTS, 10);
    const contours = extractContours(grid, 0.5);
    const pad = { minX: 5000, maxX: 15000, minY: 5000, maxY: 15000, elevation: 101.8 };
    const cutFill = computeCutFill(grid, pad);
    const params = { surfaceName: "TestSite", grid, contours, pad, cutFill };

    const parsed = JSON.parse(exportSiteToGeoJson(params)) as {
      type: string;
      features: { geometry: { type: string; coordinates: unknown } }[];
    };
    expect(parsed.type).toBe("FeatureCollection");
    expect(parsed.features.some((f) => f.geometry.type === "LineString")).toBe(true);
    const padFeature = parsed.features.find((f) => f.geometry.type === "Polygon");
    expect(padFeature).toBeDefined();

    const xml = exportSiteToLandXml(params);
    expect(xml).toContain("<LandXML");
    expect(xml).toContain("<Pnts>");
    expect(xml).toContain("<Faces>");
    expect(xml).toContain("<Breaklines>");
    expect(xml).toContain("</LandXML>");
  });

  it("writes a valid multi-tab OOXML .xlsx workbook readable by readZipEntries", async () => {
    const bytes = buildXlsxWorkbook([
      { name: "Doors [1]", columns: ["Mark", "Width"], rows: [["D1", "900"], ["D2", "1000"]] },
      { name: "Rooms", columns: ["Name", "Area"], rows: [["Lobby", "42.5"]] },
    ]);
    const zip = await readZipEntries(bytes);
    expect(zip.ok).toBe(true);
    if (!zip.ok) return;
    const names = [...zip.entries.keys()];
    expect(names).toContain("[Content_Types].xml");
    expect(names).toContain("xl/workbook.xml");
    expect(names).toContain("xl/worksheets/sheet1.xml");
    expect(names).toContain("xl/worksheets/sheet2.xml");

    const wb = new TextDecoder().decode(zip.entries.get("xl/workbook.xml")!);
    expect(wb).toContain('name="Doors 1"');
    expect(wb).toContain('name="Rooms"');

    const s1 = new TextDecoder().decode(zip.entries.get("xl/worksheets/sheet1.xml")!);
    expect(s1).toContain("<t>Mark</t>");
    expect(s1).toContain("<v>900</v>");
  });
});
