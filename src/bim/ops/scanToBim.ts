import type { Point3 } from "../../engine/geometry/plane";
import {
  DEFAULT_APPEARANCE,
  type Entity,
  type PointEntity,
} from "../../engine/scene/entity";
import { readPly } from "../../io/plyImport";
import type { ElementModel } from "../element/model";
import { formatGridCsv } from "./dataLinkAndQa";

/**
 * 3D Point-Cloud Scan-to-BIM (`SCANTOBIM`) & As-Built Deviation Heatmap (`ASBUILTDIFF`).
 *
 * Extracts horizontal floor slabs/levels and vertical wall/column planes from
 * LiDAR / photogrammetry `.ply` / `.xyz` / `.pts` / drawing point clouds into
 * native `.ambd` BIM elements, and computes millimeter-level point-to-BIM
 * tolerance deviation diagnostics.
 */

export interface ScanToBimOptions {
  readonly wallThicknessMm?: number;
  readonly minWallLengthMm?: number;
  readonly planeToleranceMm?: number;
  readonly defaultStoreyHeightMm?: number;
}

export interface ScanToBimResult {
  readonly levelsDetected: number;
  readonly slabsCreated: number;
  readonly wallsCreated: number;
  readonly columnsCreated: number;
  readonly inlierPoints: number;
}

export interface AsBuiltDeviationSample {
  readonly point: Point3;
  readonly distanceMm: number;
  readonly bucket: "ok" | "warn" | "fail";
  readonly nearestElementId: string;
}

export interface AsBuiltDeviationReport {
  readonly toleranceMm: number;
  readonly totalPoints: number;
  readonly withinTol: number;
  readonly warnTol: number;
  readonly outOfTol: number;
  readonly rmsErrorMm: number;
  readonly maxDeviationMm: number;
  readonly passPct: number;
  readonly samples: readonly AsBuiltDeviationSample[];
  readonly diagnosticEntities: readonly Entity[];
}

/** Parse `.xyz` / `.pts` / `.csv` text point clouds into millimeter 3D points. */
export function parsePointCloudText(text: string): Point3[] {
  const pts: Point3[] = [];
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) continue;
    const parts = line.split(/[,\s;]+/).filter(Boolean);
    if (parts.length < 3) continue;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    const z = Number(parts[2]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      pts.push({ x, y, z });
    }
  }
  return pts;
}

/** Parse binary or ASCII `.ply` bytes into 3D points (reusing `readPly` when meshed, or ASCII vertex scan). */
export function parsePointCloudPly(bytes: Uint8Array): Point3[] {
  const out = readPly(bytes);
  if (out.ok && out.value.bodies.length > 0) {
    const pts: Point3[] = [];
    for (const b of out.value.bodies) {
      const verts = b.mesh.verts;
      for (let i = 0; i + 2 < verts.length; i += 3) {
        pts.push({ x: verts[i]!, y: verts[i + 1]!, z: verts[i + 2]! });
      }
    }
    if (pts.length > 0) return pts;
  }

  // Fallback for vertex-only ASCII PLY point clouds with 0 faces
  const text = new TextDecoder().decode(bytes);
  const idx = text.indexOf("end_header");
  if (idx < 0) return [];
  const body = text.slice(idx + "end_header".length);
  return parsePointCloudText(body);
}

/** Collect 3D points from existing drawing `point` entities (or polyline vertices). */
export function extractPointsFromDrawing(entities: readonly Entity[]): Point3[] {
  const pts: Point3[] = [];
  for (const e of entities) {
    if (e.type === "point") {
      pts.push({ x: e.at.x, y: e.at.y, z: e.elevation ?? 0 });
    }
  }
  return pts;
}

function pointToSegDist2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function findOrAddTypeId(model: ElementModel, category: "wall" | "floor" | "column"): string {
  const found = model.types().find((ty) => ty.category === category);
  if (found) return found.id;
  const id = model.mint();
  if (category === "wall") {
    model.addType({
      id,
      category: "wall",
      name: "ScanWall-200",
      parameters: [],
      values: { thickness: 200, height: 3000 },
    });
    return id;
  }
  if (category === "floor") {
    model.addType({
      id,
      category: "floor",
      name: "ScanSlab-200",
      parameters: [],
      values: { thickness: 200 },
    });
    return id;
  }
  model.addType({
    id,
    category: "column",
    name: "ScanCol-300",
    parameters: [],
    values: { width: 300, depth: 300 },
  });
  return id;
}

/**
 * Deterministic Z-histogram + 2D boundary/wall RANSAC plane extractor that turns
 * a 3D point cloud into native BIM levels, floor slabs, vertical walls, and columns.
 */
export function extractBimFromPointCloud(
  model: ElementModel,
  points: readonly Point3[],
  opts: ScanToBimOptions = {},
): ScanToBimResult {
  if (points.length < 12) {
    return { levelsDetected: 0, slabsCreated: 0, wallsCreated: 0, columnsCreated: 0, inlierPoints: 0 };
  }

  const tol = Math.max(15, opts.planeToleranceMm ?? 60);
  const minWallLen = Math.max(400, opts.minWallLengthMm ?? 800);
  const storeyH = Math.max(2200, opts.defaultStoreyHeightMm ?? 3000);
  const wallThick = Math.max(100, opts.wallThicknessMm ?? 200);

  // 1. Z-histogram clustering to find horizontal floor slab planes
  const binSize = Math.max(50, tol * 2);
  const zBins = new Map<number, Point3[]>();
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
    const key = Math.round(p.z / binSize);
    let bucket = zBins.get(key);
    if (!bucket) {
      bucket = [];
      zBins.set(key, bucket);
    }
    bucket.push(p);
  }

  const sortedBins = [...zBins.entries()]
    .filter(([, arr]) => arr.length >= Math.max(4, Math.floor(points.length * 0.05)))
    .sort((a, b) => a[0] - b[0]);

  const slabElevations: number[] = [];
  for (const [, arr] of sortedBins) {
    const meanZ = arr.reduce((s, p) => s + p.z, 0) / arr.length;
    if (slabElevations.length === 0 || meanZ - slabElevations[slabElevations.length - 1]! > 1500) {
      slabElevations.push(Math.round(meanZ));
    }
  }
  if (slabElevations.length === 0) {
    slabElevations.push(Math.round(minZ));
  }

  const floorTypeId = findOrAddTypeId(model, "floor");
  const wallTypeId = findOrAddTypeId(model, "wall");
  const colTypeId = findOrAddTypeId(model, "column");

  let levelsDetected = 0;
  let slabsCreated = 0;
  let wallsCreated = 0;
  let columnsCreated = 0;
  let inlierPoints = 0;

  // Resolve or create levels & slabs
  const levelIds: { id: string; z: number }[] = [];
  const existingLevels = model.levels();
  for (let i = 0; i < slabElevations.length; i++) {
    const z = slabElevations[i]!;
    const match = existingLevels.find((l) => Math.abs(l.elevation - z) <= 250);
    let id: string;
    if (match) {
      id = match.id;
    } else {
      id = model.mint();
      model.addLevel({ id, name: "Scan-L" + String(i + 1), elevation: z, story: true, generatesPlan: true });
    }
    levelIds.push({ id, z });
    levelsDetected++;

    const slabPts = points.filter((p) => Math.abs(p.z - z) <= binSize);
    if (slabPts.length >= 4 && floorTypeId) {
      let sx0 = Infinity;
      let sx1 = -Infinity;
      let sy0 = Infinity;
      let sy1 = -Infinity;
      for (const p of slabPts) {
        if (p.x < sx0) sx0 = p.x;
        if (p.x > sx1) sx1 = p.x;
        if (p.y < sy0) sy0 = p.y;
        if (p.y > sy1) sy1 = p.y;
      }
      if (sx1 - sx0 >= minWallLen && sy1 - sy0 >= minWallLen) {
        model.addElement({
          id: model.mint(),
          category: "floor",
          typeId: floorTypeId,
          host: { kind: "level", id },
          level: id,
          location: {
            kind: "boundary",
            points: [
              { x: sx0, y: sy0 },
              { x: sx1, y: sy0 },
              { x: sx1, y: sy1 },
              { x: sx0, y: sy1 },
            ],
          },
          parameters: { thickness: 200 },
        });
        slabsCreated++;
        inlierPoints += slabPts.length;
      }
    }
  }

  // 2. Vertical wall & column plane extraction on mid-storey slices
  const baseLevel = levelIds[0]!;
  const wallSlice = points.filter(
    (p) => p.z >= baseLevel.z + 250 && p.z <= baseLevel.z + storeyH - 200,
  );
  if (wallSlice.length >= 8 && wallTypeId) {
    // Cluster X-aligned (vertical in plan) and Y-aligned (horizontal in plan) wall bands
    const xBins = new Map<number, Point3[]>();
    const yBins = new Map<number, Point3[]>();
    const band = Math.max(80, tol * 2);

    for (const p of wallSlice) {
      const kx = Math.round(p.x / band);
      const ky = Math.round(p.y / band);
      let bx = xBins.get(kx);
      if (!bx) {
        bx = [];
        xBins.set(kx, bx);
      }
      bx.push(p);
      let by = yBins.get(ky);
      if (!by) {
        by = [];
        yBins.set(ky, by);
      }
      by.push(p);
    }

    const usedWallPts = new Set<Point3>();

    for (const arr of xBins.values()) {
      if (arr.length < 4) continue;
      const distinctY = new Set(arr.map((p) => Math.round(p.y / 250))).size;
      if (distinctY < 3) continue;
      const meanX = arr.reduce((s, p) => s + p.x, 0) / arr.length;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (const p of arr) {
        if (p.y < y0) y0 = p.y;
        if (p.y > y1) y1 = p.y;
      }
      if (y1 - y0 >= minWallLen) {
        model.addElement({
          id: model.mint(),
          category: "wall",
          typeId: wallTypeId,
          host: { kind: "level", id: baseLevel.id },
          level: baseLevel.id,
          location: {
            kind: "line",
            start: { x: Math.round(meanX), y: Math.round(y0) },
            end: { x: Math.round(meanX), y: Math.round(y1) },
          },
          parameters: { thickness: wallThick, height: storeyH },
        });
        wallsCreated++;
        for (const p of arr) usedWallPts.add(p);
      }
    }

    for (const arr of yBins.values()) {
      if (arr.length < 4) continue;
      const distinctX = new Set(arr.map((p) => Math.round(p.x / 250))).size;
      if (distinctX < 3) continue;
      const meanY = arr.reduce((s, p) => s + p.y, 0) / arr.length;
      let x0 = Infinity;
      let x1 = -Infinity;
      for (const p of arr) {
        if (p.x < x0) x0 = p.x;
        if (p.x > x1) x1 = p.x;
      }
      if (x1 - x0 >= minWallLen) {
        model.addElement({
          id: model.mint(),
          category: "wall",
          typeId: wallTypeId,
          host: { kind: "level", id: baseLevel.id },
          level: baseLevel.id,
          location: {
            kind: "line",
            start: { x: Math.round(x0), y: Math.round(meanY) },
            end: { x: Math.round(x1), y: Math.round(meanY) },
          },
          parameters: { thickness: wallThick, height: storeyH },
        });
        wallsCreated++;
        for (const p of arr) usedWallPts.add(p);
      }
    }

    inlierPoints += usedWallPts.size;

    // 3. Detect isolated compact vertical clusters as structural columns
    const residual = wallSlice.filter((p) => !usedWallPts.has(p));
    if (residual.length >= 4 && colTypeId) {
      const cell = 600;
      const clusters = new Map<string, Point3[]>();
      for (const p of residual) {
        const key = String(Math.round(p.x / cell)) + ":" + String(Math.round(p.y / cell));
        let c = clusters.get(key);
        if (!c) {
          c = [];
          clusters.set(key, c);
        }
        c.push(p);
      }
      for (const c of clusters.values()) {
        if (c.length < 4) continue;
        const cx = Math.round(c.reduce((s, p) => s + p.x, 0) / c.length);
        const cy = Math.round(c.reduce((s, p) => s + p.y, 0) / c.length);
        model.addElement({
          id: model.mint(),
          category: "column",
          typeId: colTypeId,
          host: { kind: "level", id: baseLevel.id },
          level: baseLevel.id,
          location: { kind: "line", start: { x: cx, y: cy }, end: { x: cx, y: cy } },
          parameters: { width: 300, depth: 300, height: storeyH },
        });
        columnsCreated++;
        inlierPoints += c.length;
      }
    }
  }

  return {
    levelsDetected,
    slabsCreated,
    wallsCreated,
    columnsCreated,
    inlierPoints: Math.min(points.length, inlierPoints),
  };
}

/**
 * Compute millimeter-accurate 3D point-cloud vs. BIM as-built deviation heatmap
 * against walls and floor slabs.
 */
export function computeAsBuiltDeviation(
  model: ElementModel,
  points: readonly Point3[],
  nextId: () => string,
  toleranceMm = 25,
): AsBuiltDeviationReport {
  const tol = Math.max(1, toleranceMm);
  const walls: { id: string; ax: number; ay: number; bx: number; by: number; halfT: number; z0: number; z1: number }[] = [];
  const slabs: { id: string; z: number; minX: number; maxX: number; minY: number; maxY: number }[] = [];

  for (const el of model.elements()) {
    const lvZ = model.level(el.level)?.elevation ?? 0;
    const ty = model.type(el.typeId);
    if (el.category === "wall" && el.location?.kind === "line") {
      const thick = Number(el.parameters.thickness ?? ty?.values.thickness ?? 200);
      const height = Number(el.parameters.height ?? ty?.values.height ?? 3000);
      walls.push({
        id: el.id,
        ax: el.location.start.x,
        ay: el.location.start.y,
        bx: el.location.end.x,
        by: el.location.end.y,
        halfT: thick * 0.5,
        z0: lvZ,
        z1: lvZ + height,
      });
    } else if (el.category === "floor" && el.location?.kind === "boundary" && el.location.points.length >= 3) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of el.location.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      slabs.push({ id: el.id, z: lvZ, minX, maxX, minY, maxY });
    }
  }

  const samples: AsBuiltDeviationSample[] = [];
  const diagnosticEntities: Entity[] = [];
  let withinTol = 0;
  let warnTol = 0;
  let outOfTol = 0;
  let sumSq = 0;
  let maxDev = 0;

  for (const p of points) {
    let bestDist = Infinity;
    let bestId = "";

    for (const w of walls) {
      const dPlan = Math.max(0, pointToSegDist2D(p.x, p.y, w.ax, w.ay, w.bx, w.by) - w.halfT);
      const dZ = p.z < w.z0 ? w.z0 - p.z : p.z > w.z1 ? p.z - w.z1 : 0;
      const d = Math.hypot(dPlan, dZ);
      if (d < bestDist) {
        bestDist = d;
        bestId = w.id;
      }
    }

    for (const s of slabs) {
      const dx = p.x < s.minX ? s.minX - p.x : p.x > s.maxX ? p.x - s.maxX : 0;
      const dy = p.y < s.minY ? s.minY - p.y : p.y > s.maxY ? p.y - s.maxY : 0;
      const d = Math.hypot(dx, dy, Math.abs(p.z - s.z));
      if (d < bestDist) {
        bestDist = d;
        bestId = s.id;
      }
    }

    const dist = Number.isFinite(bestDist) ? Math.round(bestDist * 10) / 10 : 0;
    const bucket: "ok" | "warn" | "fail" =
      dist <= tol ? "ok" : dist <= tol * 2 ? "warn" : "fail";
    if (bucket === "ok") withinTol++;
    else if (bucket === "warn") warnTol++;
    else outOfTol++;

    sumSq += dist * dist;
    if (dist > maxDev) maxDev = dist;

    samples.push({ point: p, distanceMm: dist, bucket, nearestElementId: bestId });

    const layerId =
      bucket === "ok" ? "ASBUILT_OK" : bucket === "warn" ? "ASBUILT_WARN" : "ASBUILT_FAIL";
    const color =
      bucket === "ok" ? "#22c55e" : bucket === "warn" ? "#f59e0b" : "#ef4444";

    const ptEnt: PointEntity = {
      id: nextId(),
      type: "point",
      layerId,
      ...DEFAULT_APPEARANCE,
      color,
      at: { x: p.x, y: p.y },
      elevation: p.z,
    };
    diagnosticEntities.push(ptEnt);
  }

  const n = Math.max(1, points.length);
  const rmsErrorMm = Math.round(Math.sqrt(sumSq / n) * 10) / 10;
  const passPct = Math.round((withinTol / n) * 1000) / 10;

  return {
    toleranceMm: tol,
    totalPoints: points.length,
    withinTol,
    warnTol,
    outOfTol,
    rmsErrorMm,
    maxDeviationMm: Math.round(maxDev * 10) / 10,
    passPct,
    samples,
    diagnosticEntities,
  };
}

/** Export as-built deviation samples as RFC-4180 CSV. */
export function formatDeviationCsv(report: AsBuiltDeviationReport): string {
  const rows: string[][] = [
    ["xMm", "yMm", "zMm", "distanceMm", "bucket", "nearestElementId"],
    ...report.samples.map((s) => [
      String(Math.round(s.point.x)),
      String(Math.round(s.point.y)),
      String(Math.round(s.point.z)),
      String(s.distanceMm),
      s.bucket,
      s.nearestElementId,
    ]),
  ];
  return formatGridCsv(rows);
}
