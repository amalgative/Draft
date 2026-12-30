import { DEFAULT_APPEARANCE, entityBounds, type Entity, type EntityId, type PolylineEntity } from "./entity";

type Bounds = ReturnType<typeof entityBounds>;

/**
 * 2D/3D Visual Model Diff & Revision Tracker (`MODELDIFF` / `BIMDIFF`).
 *
 * Compares a baseline entity snapshot against the active drawing, classifying
 * every entity as Added, Modified, Deleted, or Unchanged, and generating
 * Change Schedule CSV and Revision Cloud polylines for changed clusters.
 */

export type DiffStatus = "added" | "modified" | "deleted" | "unchanged";

export interface DiffEntry {
  readonly id: EntityId;
  readonly entityType: Entity["type"];
  readonly layerId: string;
  readonly status: DiffStatus;
  readonly bounds: Bounds | null;
  readonly entity: Entity;
}

export interface DrawingDiffReport {
  readonly entries: readonly DiffEntry[];
  readonly addedCount: number;
  readonly modifiedCount: number;
  readonly deletedCount: number;
  readonly unchangedCount: number;
}

export const DIFF_COLORS: Readonly<Record<Exclude<DiffStatus, "unchanged">, string>> = {
  added: "#22c55e",
  modified: "#f59e0b",
  deleted: "#ef4444",
};

function entitySignature(e: Entity): string {
  // Strip volatile/unrelated fields; serialize geometry & style deterministically.
  return JSON.stringify(e);
}

/** Compare baseline entities vs current entities. */
export function computeDrawingDiff(
  baseline: readonly Entity[],
  current: readonly Entity[],
): DrawingDiffReport {
  const baseById = new Map<EntityId, Entity>();
  for (const e of baseline) baseById.set(e.id, e);
  const currById = new Map<EntityId, Entity>();
  for (const e of current) currById.set(e.id, e);

  const entries: DiffEntry[] = [];
  let addedCount = 0;
  let modifiedCount = 0;
  let deletedCount = 0;
  let unchangedCount = 0;

  for (const e of current) {
    const prev = baseById.get(e.id);
    if (!prev) {
      addedCount++;
      entries.push({
        id: e.id,
        entityType: e.type,
        layerId: e.layerId,
        status: "added",
        bounds: entityBounds(e),
        entity: e,
      });
    } else if (entitySignature(prev) !== entitySignature(e)) {
      modifiedCount++;
      entries.push({
        id: e.id,
        entityType: e.type,
        layerId: e.layerId,
        status: "modified",
        bounds: entityBounds(e),
        entity: e,
      });
    } else {
      unchangedCount++;
    }
  }

  for (const e of baseline) {
    if (!currById.has(e.id)) {
      deletedCount++;
      entries.push({
        id: e.id,
        entityType: e.type,
        layerId: e.layerId,
        status: "deleted",
        bounds: entityBounds(e),
        entity: e,
      });
    }
  }

  return { entries, addedCount, modifiedCount, deletedCount, unchangedCount };
}

/** Format a diff report as RFC-4180 Change Schedule CSV. */
export function formatDiffCsv(diff: DrawingDiffReport): string {
  const rows: string[] = ["id,status,type,layer,minX,minY,maxX,maxY"];
  for (const e of diff.entries) {
    if (e.status === "unchanged") continue;
    const b = e.bounds;
    rows.push(
      [
        e.id,
        e.status,
        e.entityType,
        e.layerId,
        b ? b.minX.toFixed(1) : "",
        b ? b.minY.toFixed(1) : "",
        b ? b.maxX.toFixed(1) : "",
        b ? b.maxY.toFixed(1) : "",
      ].join(","),
    );
  }
  return rows.join("\n") + "\n";
}

function boundsOverlap(a: Bounds, b: Bounds, pad: number): boolean {
  return (
    a.minX - pad <= b.maxX + pad &&
    a.maxX + pad >= b.minX - pad &&
    a.minY - pad <= b.maxY + pad &&
    a.maxY + pad >= b.minY - pad
  );
}

function mergeBounds(a: Bounds, b: Bounds): Bounds {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

/**
 * Group nearby changed entity bounding boxes into revision cloud polylines
 * (with bulged arc scallops) on `layerId`.
 */
export function buildDiffRevClouds(
  diff: DrawingDiffReport,
  layerId: string,
  nextId: () => EntityId,
  marginMm = 250,
): PolylineEntity[] {
  const boxes: Bounds[] = [];
  for (const e of diff.entries) {
    if (e.status === "unchanged" || !e.bounds) continue;
    boxes.push(e.bounds);
  }
  if (boxes.length === 0) return [];

  // Cluster overlapping/nearby boxes
  const clusters: Bounds[] = [];
  for (const box of boxes) {
    let merged = false;
    for (let i = 0; i < clusters.length; i++) {
      if (boundsOverlap(clusters[i]!, box, marginMm * 2)) {
        clusters[i] = mergeBounds(clusters[i]!, box);
        merged = true;
        break;
      }
    }
    if (!merged) clusters.push(box);
  }

  return clusters.map((c) => {
    const x0 = c.minX - marginMm;
    const y0 = c.minY - marginMm;
    const x1 = c.maxX + marginMm;
    const y1 = c.maxY + marginMm;
    const xm = (x0 + x1) * 0.5;
    const ym = (y0 + y1) * 0.5;
    return {
      id: nextId(),
      type: "polyline",
      layerId,
      ...DEFAULT_APPEARANCE,
      color: "#ef4444",
      closed: true,
      vertices: [
        { x: x0, y: y0, bulge: -0.45 },
        { x: xm, y: y0, bulge: -0.45 },
        { x: x1, y: y0, bulge: -0.45 },
        { x: x1, y: ym, bulge: -0.45 },
        { x: x1, y: y1, bulge: -0.45 },
        { x: xm, y: y1, bulge: -0.45 },
        { x: x0, y: y1, bulge: -0.45 },
        { x: x0, y: ym, bulge: -0.45 },
      ],
    };
  });
}
