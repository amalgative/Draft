import {
  DEFAULT_APPEARANCE,
  type Entity,
  type PolylineEntity,
  type SolidEntity,
} from "../engine/scene/entity";
import { DETACHED_PROFILE } from "../engine/geometry/transform";
import { profileBase } from "../engine/scene/profile";
import { toLocal } from "../engine/scene/solid";

/**
 * GeoJSON / OSM Context & XYZ / CSV Survey Terrain Importer (`SITEIMPORT`).
 *
 * Projects WGS-84 `[lon, lat]` coordinates into local millimeter space centered
 * on the dataset centroid, extruding building footprints into 3D solids and
 * generating road polylines and contour/grid terrain lines.
 */

export interface SiteContextImportResult {
  readonly kind: "geojson" | "xyz";
  readonly entities: readonly Entity[];
  readonly buildings: number;
  readonly roads: number;
  readonly parcels: number;
  readonly surveyPoints: number;
}

const METERS_PER_DEG_LAT = 111_320;

interface GeoJsonCoord {
  readonly x: number;
  readonly y: number;
}

function collectGeoJsonCoords(geom: unknown, out: [number, number][]): void {
  if (!geom || typeof geom !== "object") return;
  const g = geom as { type?: string; coordinates?: unknown; geometries?: unknown[] };
  if (g.type === "GeometryCollection" && Array.isArray(g.geometries)) {
    for (const sub of g.geometries) collectGeoJsonCoords(sub, out);
    return;
  }
  const walk = (node: unknown): void => {
    if (!Array.isArray(node) || node.length === 0) return;
    if (typeof node[0] === "number" && typeof node[1] === "number") {
      out.push([node[0], node[1]]);
    } else {
      for (const child of node) walk(child);
    }
  };
  walk(g.coordinates);
}

function isLikelyLatLon(coords: readonly [number, number][]): boolean {
  if (coords.length === 0) return false;
  return coords.every(([x, y]) => Math.abs(x) <= 180 && Math.abs(y) <= 90);
}

function makeProjector(coords: readonly [number, number][]): (lon: number, lat: number) => GeoJsonCoord {
  let sx = 0;
  let sy = 0;
  for (const [x, y] of coords) {
    sx += x;
    sy += y;
  }
  const cx = coords.length > 0 ? sx / coords.length : 0;
  const cy = coords.length > 0 ? sy / coords.length : 0;
  const latLon = isLikelyLatLon(coords);
  const cosLat = latLon ? Math.max(0.1, Math.cos((cy * Math.PI) / 180)) : 1;
  const scaleX = latLon ? METERS_PER_DEG_LAT * cosLat * 1000 : 1000;
  const scaleY = latLon ? METERS_PER_DEG_LAT * 1000 : 1000;
  return (x, y) => ({
    x: (x - cx) * scaleX,
    y: (y - cy) * scaleY,
  });
}

function parseRing(ring: unknown, proj: (x: number, y: number) => GeoJsonCoord): GeoJsonCoord[] {
  if (!Array.isArray(ring)) return [];
  const pts: GeoJsonCoord[] = [];
  for (const item of ring) {
    if (Array.isArray(item) && typeof item[0] === "number" && typeof item[1] === "number") {
      pts.push(proj(item[0], item[1]));
    }
  }
  if (pts.length >= 2) {
    const a = pts[0]!;
    const b = pts[pts.length - 1]!;
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1) pts.pop();
  }
  return pts;
}

function buildingHeightMm(props: Record<string, unknown> | undefined): number {
  if (!props) return 0;
  const rawH = Number(props.height ?? props.heightMm ?? 0);
  if (Number.isFinite(rawH) && rawH > 0) {
    return rawH > 500 ? rawH : rawH * 1000;
  }
  const levels = Number(props["building:levels"] ?? props.levels ?? props.floors ?? 0);
  if (Number.isFinite(levels) && levels > 0) return levels * 3500;
  if (props.building) return 9000;
  return 0;
}

/** Auto-detect GeoJSON or XYZ/CSV survey text and emit Draft entities. */
export function parseSiteContextInput(
  rawText: string,
  nextId: () => string,
): SiteContextImportResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { kind: "xyz", entities: [], buildings: 0, roads: 0, parcels: 0, surveyPoints: 0 };
  }

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed) as {
      type?: string;
      features?: { geometry?: unknown; properties?: Record<string, unknown> }[];
      geometry?: unknown;
      properties?: Record<string, unknown>;
    };
    const features =
      parsed.type === "FeatureCollection" && Array.isArray(parsed.features)
        ? parsed.features
        : parsed.type === "Feature"
          ? [parsed]
          : [{ geometry: parsed, properties: {} }];

    const allCoords: [number, number][] = [];
    for (const f of features) collectGeoJsonCoords(f.geometry, allCoords);
    const proj = makeProjector(allCoords);

    const entities: Entity[] = [];
    let buildings = 0;
    let roads = 0;
    let parcels = 0;

    const addPolygon = (ring: GeoJsonCoord[], props: Record<string, unknown> | undefined) => {
      if (ring.length < 3) return;
      const hMm = buildingHeightMm(props);
      if (hMm > 0) {
        const at = profileBase(ring);
        const solid: SolidEntity = {
          id: nextId(),
          type: "solid",
          layerId: "SITE_BUILDINGS",
          ...DEFAULT_APPEARANCE,
          color: "#94a3b8",
          at,
          rotation: 0,
          primitive: {
            kind: "extrusion",
            profileId: DETACHED_PROFILE,
            loop: toLocal(at, 0, ring),
            height: hMm,
          },
        };
        entities.push(solid);
        buildings++;
      } else {
        const poly: PolylineEntity = {
          id: nextId(),
          type: "polyline",
          layerId: "SITE_PARCELS",
          ...DEFAULT_APPEARANCE,
          color: "#4ade80",
          closed: true,
          vertices: ring.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
        };
        entities.push(poly);
        parcels++;
      }
    };

    for (const f of features) {
      const g = f.geometry as { type?: string; coordinates?: unknown } | undefined;
      if (!g || !g.type) continue;
      if (g.type === "Polygon" && Array.isArray(g.coordinates)) {
        addPolygon(parseRing(g.coordinates[0], proj), f.properties);
      } else if (g.type === "MultiPolygon" && Array.isArray(g.coordinates)) {
        for (const poly of g.coordinates) {
          if (Array.isArray(poly)) addPolygon(parseRing(poly[0], proj), f.properties);
        }
      } else if (g.type === "LineString" && Array.isArray(g.coordinates)) {
        const pts = parseRing(g.coordinates, proj);
        if (pts.length >= 2) {
          entities.push({
            id: nextId(),
            type: "polyline",
            layerId: "SITE_ROADS",
            ...DEFAULT_APPEARANCE,
            color: "#fbbf24",
            closed: false,
            vertices: pts.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
          });
          roads++;
        }
      }
    }

    return { kind: "geojson", entities, buildings, roads, parcels, surveyPoints: 0 };
  }

  // XYZ / CSV survey points -> localized points & horizontal elevation contour lines
  const pts3: { x: number; y: number; z: number }[] = [];
  for (const line of trimmed.split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean || clean.startsWith("#")) continue;
    const cols = clean.split(/[,\s;]+/).map(Number);
    if (cols.length >= 3 && cols.slice(0, 3).every((n) => Number.isFinite(n))) {
      pts3.push({ x: cols[0]!, y: cols[1]!, z: cols[2]! });
    }
  }
  if (pts3.length === 0) {
    return { kind: "xyz", entities: [], buildings: 0, roads: 0, parcels: 0, surveyPoints: 0 };
  }

  const maxSpan = Math.max(
    ...pts3.map((p) => Math.abs(p.x)),
    ...pts3.map((p) => Math.abs(p.y)),
  );
  const scale = maxSpan < 500 ? 1000 : 1; // treat small magnitudes as meters
  const entities: Entity[] = [];
  for (const p of pts3) {
    entities.push({
      id: nextId(),
      type: "point",
      layerId: "SITE_TERRAIN",
      ...DEFAULT_APPEARANCE,
      color: "#38bdf8",
      elevation: p.z * scale,
      at: { x: p.x * scale, y: p.y * scale },
    });
  }

  // Group into elevation bands and connect sorted points as contour polylines
  const sorted = [...pts3].sort((a, b) => a.z - b.z || a.x - b.x);
  const bandMap = new Map<number, { x: number; y: number; z: number }[]>();
  const zMin = sorted[0]!.z;
  const zMax = sorted[sorted.length - 1]!.z;
  const step = Math.max(0.5, (zMax - zMin) / 6 || 1);
  for (const p of sorted) {
    const key = Math.round(p.z / step);
    const list = bandMap.get(key) ?? [];
    list.push(p);
    bandMap.set(key, list);
  }
  for (const [band, group] of bandMap.entries()) {
    if (group.length < 2) continue;
    const pts = [...group].sort((a, b) => a.x - b.x || a.y - b.y);
    entities.push({
      id: nextId(),
      type: "polyline",
      layerId: "SITE_TERRAIN",
      ...DEFAULT_APPEARANCE,
      color: "#22c55e",
      elevation: band * step * scale,
      closed: false,
      vertices: pts.map((p) => ({ x: p.x * scale, y: p.y * scale, bulge: 0 })),
    });
  }

  return { kind: "xyz", entities, buildings: 0, roads: 0, parcels: 0, surveyPoints: pts3.length };
}
