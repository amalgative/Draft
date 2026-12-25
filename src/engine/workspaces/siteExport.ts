/**
 * Export Site & Civil grading surfaces, contours, and earthwork pads to
 * RFC 7946 GeoJSON and LandXML 1.2.
 */
import type { ContourLine, CutFillResult, GradingPad, TopoGrid } from "./siteCivil";

export interface SiteExportParams {
  readonly surfaceName: string;
  readonly grid: TopoGrid;
  readonly contours: readonly ContourLine[];
  readonly pad: GradingPad;
  readonly cutFill: CutFillResult;
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function num(n: number, digits = 3): string {
  return Number.isFinite(n) ? n.toFixed(digits) : "0";
}

export function exportSiteToGeoJson(params: SiteExportParams): string {
  const features: unknown[] = [];
  for (const c of params.contours) {
    if (c.points.length < 2) continue;
    features.push({
      type: "Feature",
      properties: {
        kind: "contour",
        elevationMm: Math.round(c.elevation * 1000),
        elevationM: Number(c.elevation.toFixed(3)),
        isMajor: c.isMajor,
      },
      geometry: {
        type: "LineString",
        coordinates: c.points.map((p) => [Number(p.x.toFixed(2)), Number(p.y.toFixed(2))]),
      },
    });
  }

  const { pad, cutFill } = params;
  features.push({
    type: "Feature",
    properties: {
      kind: "gradingPad",
      padElevationM: Number(pad.elevation.toFixed(3)),
      padElevationMm: Math.round(pad.elevation * 1000),
      cutM3: Number(cutFill.cutVolumeM3.toFixed(2)),
      fillM3: Number(cutFill.fillVolumeM3.toFixed(2)),
      netM3: Number(cutFill.netVolumeM3.toFixed(2)),
      areaM2: Number(cutFill.areaM2.toFixed(2)),
    },
    geometry: {
      type: "Polygon",
      coordinates: [[
        [Number(pad.minX.toFixed(2)), Number(pad.minY.toFixed(2))],
        [Number(pad.maxX.toFixed(2)), Number(pad.minY.toFixed(2))],
        [Number(pad.maxX.toFixed(2)), Number(pad.maxY.toFixed(2))],
        [Number(pad.minX.toFixed(2)), Number(pad.maxY.toFixed(2))],
        [Number(pad.minX.toFixed(2)), Number(pad.minY.toFixed(2))],
      ]],
    },
  });

  return JSON.stringify(
    {
      type: "FeatureCollection",
      name: params.surfaceName,
      features,
    },
    null,
    2,
  );
}

export function exportSiteToLandXml(params: SiteExportParams): string {
  const { grid, pad, surfaceName } = params;
  const pnts: string[] = [];
  for (let r = 0; r < grid.rows; r++) {
    const y = grid.minY + r * grid.dy;
    for (let c = 0; c < grid.cols; c++) {
      const x = grid.minX + c * grid.dx;
      const z = grid.values[r * grid.cols + c] ?? 0;
      const id = r * grid.cols + c + 1;
      // LandXML P order: Northing (Y) Easting (X) Elevation (Z)
      pnts.push(`          <P id="${id}">${num(y, 2)} ${num(x, 2)} ${num(z, 3)}</P>`);
    }
  }

  const faces: string[] = [];
  for (let r = 0; r < grid.rows - 1; r++) {
    for (let c = 0; c < grid.cols - 1; c++) {
      const p00 = r * grid.cols + c + 1;
      const p10 = r * grid.cols + (c + 1) + 1;
      const p01 = (r + 1) * grid.cols + c + 1;
      const p11 = (r + 1) * grid.cols + (c + 1) + 1;
      faces.push(`          <F>${p00} ${p10} ${p11}</F>`);
      faces.push(`          <F>${p00} ${p11} ${p01}</F>`);
    }
  }

  const padPts = [
    [pad.minY, pad.minX, pad.elevation],
    [pad.minY, pad.maxX, pad.elevation],
    [pad.maxY, pad.maxX, pad.elevation],
    [pad.maxY, pad.minX, pad.elevation],
    [pad.minY, pad.minX, pad.elevation],
  ]
    .map(([n, e, z]) => [num(n, 2), num(e, 2), num(z, 3)].join(" "))
    .join(" ");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2">',
    '  <Units><Metric areaUnit="squareMeter" linearUnit="meter" volumeUnit="cubicMeter" /></Units>',
    "  <Surfaces>",
    `    <Surface name="${xmlEscape(surfaceName)}">`,
    '      <Definition surfType="TIN">',
    "        <Pnts>",
    ...pnts,
    "        </Pnts>",
    "        <Faces>",
    ...faces,
    "        </Faces>",
    "        <Breaklines>",
    '          <Breakline name="GradingPad" brkType="standard">',
    `            <PntList3D>${padPts}</PntList3D>`,
    "          </Breakline>",
    "        </Breaklines>",
    "      </Definition>",
    "    </Surface>",
    "  </Surfaces>",
    "</LandXML>",
    "",
  ].join("\n");
}
