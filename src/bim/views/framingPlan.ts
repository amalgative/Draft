/**
 * Structural Framing Plan generator (pure domain module).
 *
 * Creates or refreshes a dedicated structural framing plan view for a level,
 * emitting beam/column size callouts and grid-intersection tags (`A-1`, `B-2`).
 */

import type { ElementModel } from "../element/model";
import { makeView, type View } from "./view";

export interface FramingPlanResult {
  readonly view: View;
  readonly beamTags: number;
  readonly columnTags: number;
  readonly gridTags: number;
}

/** Generate (or refresh) a structural framing plan with beam/column/grid tags. */
export function generateStructuralFramingPlan(
  model: ElementModel,
  levelId: string,
): FramingPlanResult | null {
  const lvl = model.level(levelId);
  if (!lvl) return null;

  const viewName = [lvl.name, "Framing"].join("-");
  let view = model.views().find((v) => v.type === "plan" && v.level === levelId && v.name === viewName);
  if (!view) {
    view = makeView(model.mint(), viewName, "plan", levelId);
    view.scale = 100;
    view.detailLevel = "medium";
    model.addView(view);
  }

  let beamTags = 0;
  let columnTags = 0;
  for (const el of model.elements()) {
    if (el.level !== levelId) continue;
    const ty = model.type(el.typeId);
    if (el.category === "beam" && el.location?.kind === "line") {
      const mx = (el.location.start.x + el.location.end.x) / 2;
      const my = (el.location.start.y + el.location.end.y) / 2;
      model.addAnnotation({
        kind: "detail",
        id: `ann:framing:beam:${el.id}`,
        viewId: view.id,
        detailKind: "calloutNote",
        points: [
          { x: mx, y: my },
          { x: mx + 250, y: my + 200 },
        ],
        color: "#0284c7",
        label: ty?.name ?? "BEAM",
      });
      beamTags++;
    } else if (el.category === "column" && el.location?.kind === "line") {
      const { x, y } = el.location.start;
      model.addAnnotation({
        kind: "detail",
        id: `ann:framing:col:${el.id}`,
        viewId: view.id,
        detailKind: "calloutNote",
        points: [
          { x, y },
          { x: x + 200, y: y + 200 },
        ],
        color: "#7c3aed",
        label: ty?.name ?? "COL",
      });
      columnTags++;
    }
  }

  let gridTags = 0;
  const grids = model.grids();
  for (let i = 0; i < grids.length; i++) {
    for (let j = i + 1; j < grids.length; j++) {
      const g1 = grids[i]!;
      const g2 = grids[j]!;
      const dx1 = g1.end.x - g1.start.x;
      const dy1 = g1.end.y - g1.start.y;
      const dx2 = g2.end.x - g2.start.x;
      const dy2 = g2.end.y - g2.start.y;
      const denom = dx1 * dy2 - dy1 * dx2;
      if (Math.abs(denom) < 1e-4) continue;
      const t = ((g2.start.x - g1.start.x) * dy2 - (g2.start.y - g1.start.y) * dx2) / denom;
      const u = ((g2.start.x - g1.start.x) * dy1 - (g2.start.y - g1.start.y) * dx1) / denom;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const ix = g1.start.x + t * dx1;
      const iy = g1.start.y + t * dy1;
      model.addAnnotation({
        kind: "detail",
        id: `ann:framing:grid:${g1.id}:${g2.id}`,
        viewId: view.id,
        detailKind: "calloutNote",
        points: [
          { x: ix, y: iy },
          { x: ix + 120, y: iy - 120 },
        ],
        color: "#64748b",
        label: `${g1.name}-${g2.name}`,
      });
      gridTags++;
    }
  }

  return { view, beamTags, columnTags, gridTags };
}
