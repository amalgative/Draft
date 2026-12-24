/**
 * Curated 2D Detail Component Library (pure domain module).
 *
 * Inserts standard architectural/structural 2D drafting sections (steel W-shape,
 * wood stud, CMU block, anchor bolt, flashing, insulation, rebar) as view-owned
 * `detailLine` overlays without creating 3D model elements.
 */

import type { Point } from "../../engine/geometry/vec";
import type { ElementModel } from "../element/model";
import type { DetailOverlayAnnotation } from "./annotation";
import rawComponents from "./detailComponentLibraryData.json";

export interface DetailComponentPolyline {
  readonly points: readonly Point[];
  readonly closed?: boolean;
}

export interface DetailComponentDef {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly polylines: readonly DetailComponentPolyline[];
}

export const DETAIL_COMPONENTS: readonly DetailComponentDef[] =
  rawComponents as unknown as readonly DetailComponentDef[];

export function findDetailComponent(id: string): DetailComponentDef | undefined {
  return DETAIL_COMPONENTS.find((c) => c.id === id);
}

/** Place a 2D detail component into `viewId` as view-owned `detailLine` overlay annotations. */
export function placeDetailComponentInView(
  model: ElementModel,
  viewId: string,
  componentId: string,
  at: Point,
  opts?: {
    readonly scale?: number;
    readonly rotationDeg?: number;
    readonly color?: string;
  },
): DetailOverlayAnnotation[] {
  const def = findDetailComponent(componentId);
  if (!def) return [];
  const scale = opts?.scale && opts.scale > 0 ? opts.scale : 1;
  const rad = ((opts?.rotationDeg ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const transform = (p: Point): Point => ({
    x: at.x + (p.x * cos - p.y * sin) * scale,
    y: at.y + (p.x * sin + p.y * cos) * scale,
  });

  const created: DetailOverlayAnnotation[] = [];
  for (const poly of def.polylines) {
    const pts = poly.points.map(transform);
    if (poly.closed && pts.length >= 3) {
      pts.push({ x: pts[0]!.x, y: pts[0]!.y });
    }
    if (pts.length < 2) continue;
    const ann: DetailOverlayAnnotation = {
      kind: "detail",
      id: model.mint(),
      viewId,
      detailKind: "detailLine",
      points: pts,
      ...(opts?.color ? { color: opts.color } : {}),
      label: def.name,
    };
    model.addAnnotation(ann);
    created.push(ann);
  }
  return created;
}
