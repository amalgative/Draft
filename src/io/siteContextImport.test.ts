import { describe, expect, it } from "vitest";
import { parseSiteContextInput } from "./siteContextImport";

describe("siteContextImport (GeoJSON / OSM & XYZ Terrain)", () => {
  it("projects GeoJSON WGS-84 footprints into extruded 3D context buildings, roads, and parcels", () => {
    const geojson = JSON.stringify({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { building: "yes", "building:levels": 4 },
          geometry: {
            type: "Polygon",
            coordinates: [[
              [-122.33, 47.61],
              [-122.3298, 47.61],
              [-122.3298, 47.6102],
              [-122.33, 47.6102],
              [-122.33, 47.61],
            ]],
          },
        },
        {
          type: "Feature",
          properties: { highway: "residential" },
          geometry: {
            type: "LineString",
            coordinates: [[-122.3302, 47.6099], [-122.3296, 47.6099]],
          },
        },
        {
          type: "Feature",
          properties: { landuse: "park" },
          geometry: {
            type: "Polygon",
            coordinates: [[
              [-122.3304, 47.61],
              [-122.3301, 47.61],
              [-122.3301, 47.6102],
              [-122.3304, 47.6102],
              [-122.3304, 47.61],
            ]],
          },
        },
      ],
    });
    let n = 1;
    const res = parseSiteContextInput(geojson, () => `geo-${n++}`);
    expect(res.kind).toBe("geojson");
    expect(res.buildings).toBe(1);
    expect(res.roads).toBe(1);
    expect(res.parcels).toBe(1);
    expect(res.entities).toHaveLength(3);
  });

  it("parses XYZ survey clouds into terrain points and elevation contours", () => {
    const xyz = [
      "0 0 10",
      "10 0 10",
      "20 0 10",
      "0 10 12",
      "10 10 12",
      "20 10 12",
    ].join("\n");
    let n = 1;
    const res = parseSiteContextInput(xyz, () => `xyz-${n++}`);
    expect(res.kind).toBe("xyz");
    expect(res.surveyPoints).toBe(6);
    expect(res.entities.length).toBeGreaterThanOrEqual(8);
  });
});
