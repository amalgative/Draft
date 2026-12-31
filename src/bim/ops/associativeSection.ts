import type { Drawing } from "../../engine/scene/drawing";
import { makeLayer } from "../../engine/scene/layer";
import { DEFAULT_APPEARANCE, makeLine, makeText, type Entity } from "../../engine/scene/entity";
import type { ElementModel } from "../element/model";

/**
 * Live Associative 2D BIM Section Sync (`AUTOSECTION` / `BIMSECTIONSYNC`).
 * Slices walls, floors, roofs, openings, and levels along an X or Y cut plane
 * and emits datum heads, cut profiles, and labels tagged with
 * `generatedBy: "bim:autosection"` so re-runs update cleanly in place.
 */

export const AUTO_SECTION_LAYER = "A-SECT-SYNC";
export const AUTO_SECTION_TAG = "bim:autosection";

export interface AssociativeSectionOptions {
  readonly axis: "X" | "Y";
  readonly cutCoordinateMm?: number;
  readonly offsetY?: number;
}

export interface AssociativeSectionResult {
  readonly entityCount: number;
  readonly wallCuts: number;
  readonly floorCuts: number;
  readonly roofCuts: number;
  readonly levelLines: number;
}

export function generateAssociativeSection(
  model: ElementModel,
  drawing: Drawing,
  opts: AssociativeSectionOptions,
): AssociativeSectionResult {
  const ms = drawing.modelSpace();
  const stale: string[] = [];
  for (const e of ms.all()) {
    if (e.generatedBy === AUTO_SECTION_TAG) stale.push(e.id);
  }
  if (stale.length > 0) ms.remove(stale);

  if (!drawing.layer(AUTO_SECTION_LAYER)) {
    drawing.addLayer(makeLayer(AUTO_SECTION_LAYER, "#38bdf8"));
  }

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const el of model.elements()) {
    if (el.location?.kind === "line") {
      for (const p of [el.location.start, el.location.end]) {
        const u = opts.axis === "X" ? p.x : p.y;
        const v = opts.axis === "X" ? p.y : p.x;
        minU = Math.min(minU, u);
        maxU = Math.max(maxU, u);
        minV = Math.min(minV, v);
        maxV = Math.max(maxV, v);
      }
    }
  }
  if (!Number.isFinite(minU)) {
    minU = 0;
    maxU = 12000;
    minV = 0;
    maxV = 8000;
  }

  const cutCoord = opts.cutCoordinateMm ?? (minV + maxV) * 0.5;
  const originY = opts.offsetY ?? minV - 10000;
  const emitted: Entity[] = [];
  const push = (e: Entity) => {
    emitted.push({ ...e, generatedBy: AUTO_SECTION_TAG });
  };

  const levelElevMap = new Map<string, number>();
  let levelLines = 0;
  for (const lv of model.levels()) {
    levelElevMap.set(lv.id, lv.elevation);
    const y = originY + lv.elevation;
    push({
      ...makeLine(drawing.nextId(), { x: minU - 2000, y }, { x: maxU + 2000, y }, AUTO_SECTION_LAYER),
      ...DEFAULT_APPEARANCE,
      color: "#64748b",
    });
    push({
      ...makeText(
        drawing.nextId(),
        { x: maxU + 2200, y: y - 120 },
        `${lv.name} (${(lv.elevation / 1000).toFixed(2)} m)`,
        260,
        AUTO_SECTION_LAYER,
      ),
      ...DEFAULT_APPEARANCE,
      color: "#cbd5e1",
    });
    levelLines++;
  }

  let wallCuts = 0;
  let floorCuts = 0;
  let roofCuts = 0;

  for (const el of model.elements()) {
    const baseZ = (levelElevMap.get(el.level) ?? 0) + Number(el.parameters.baseOffset ?? 0);
    if (el.category === "wall" && el.location?.kind === "line") {
      const a = el.location.start;
      const b = el.location.end;
      const va = opts.axis === "X" ? a.y : a.x;
      const vb = opts.axis === "X" ? b.y : b.x;
      const ua = opts.axis === "X" ? a.x : a.y;
      const ub = opts.axis === "X" ? b.x : b.y;
      const crossed = (va <= cutCoord && vb >= cutCoord) || (vb <= cutCoord && va >= cutCoord);
      if (!crossed) continue;
      const t = Math.abs(vb - va) > 1e-3 ? (cutCoord - va) / (vb - va) : 0.5;
      const u = ua + (ub - ua) * t;
      const thick = Math.max(80, Number(model.type(el.typeId)?.values.thickness ?? 180));
      const height = Math.max(300, Number(el.parameters.height ?? model.type(el.typeId)?.values.height ?? 3000));
      const x0 = u - thick * 0.5;
      const x1 = u + thick * 0.5;
      const y0 = originY + baseZ;
      const y1 = y0 + height;
      // Cut wall box outline + diagonal poché mark
      push({ ...makeLine(drawing.nextId(), { x: x0, y: y0 }, { x: x1, y: y0 }, AUTO_SECTION_LAYER), ...DEFAULT_APPEARANCE, color: "#f8fafc" });
      push({ ...makeLine(drawing.nextId(), { x: x1, y: y0 }, { x: x1, y: y1 }, AUTO_SECTION_LAYER), ...DEFAULT_APPEARANCE, color: "#f8fafc" });
      push({ ...makeLine(drawing.nextId(), { x: x1, y: y1 }, { x: x0, y: y1 }, AUTO_SECTION_LAYER), ...DEFAULT_APPEARANCE, color: "#f8fafc" });
      push({ ...makeLine(drawing.nextId(), { x: x0, y: y1 }, { x: x0, y: y0 }, AUTO_SECTION_LAYER), ...DEFAULT_APPEARANCE, color: "#f8fafc" });
      push({ ...makeLine(drawing.nextId(), { x: x0, y: y0 }, { x: x1, y: y1 }, AUTO_SECTION_LAYER), ...DEFAULT_APPEARANCE, color: "#94a3b8" });
      // Draw hosted door/window opening glazing breaks if present on this wall
      const hostedOpenings = model
        .elements()
        .filter(
          (o) =>
            (o.category === "window" || o.category === "door") &&
            o.host?.kind === "element" &&
            o.host.id === el.id,
        );
      for (const op of hostedOpenings) {
        const opType = model.type(op.typeId);
        const sill = Number(op.parameters.sillHeight ?? opType?.values.sillHeight ?? (op.category === "window" ? 900 : 0));
        const opH = Number(op.parameters.height ?? opType?.values.height ?? (op.category === "window" ? 1400 : 2135));
        const oy0 = originY + baseZ + Math.max(0, sill);
        const oy1 = Math.min(y1, oy0 + Math.max(300, opH));
        const midX = (x0 + x1) * 0.5;
        push({
          ...makeLine(drawing.nextId(), { x: midX, y: oy0 }, { x: midX, y: oy1 }, AUTO_SECTION_LAYER),
          ...DEFAULT_APPEARANCE,
          color: op.category === "window" ? "#38bdf8" : "#f59e0b",
        });
      }
      wallCuts++;
    } else if ((el.category === "floor" || el.category === "roof") && el.location?.kind === "boundary") {
      const pts = el.location.points;
      if (pts.length < 3) continue;
      let bMinU = Infinity;
      let bMaxU = -Infinity;
      for (const p of pts) {
        const u = opts.axis === "X" ? p.x : p.y;
        bMinU = Math.min(bMinU, u);
        bMaxU = Math.max(bMaxU, u);
      }
      const thick = Math.max(120, Number(model.type(el.typeId)?.values.thickness ?? 240));
      const yTop = originY + baseZ + (el.category === "roof" ? 400 : 0);
      const yBot = yTop - thick;
      const col = el.category === "roof" ? "#f59e0b" : "#94a3b8";
      push({ ...makeLine(drawing.nextId(), { x: bMinU, y: yBot }, { x: bMaxU, y: yBot }, AUTO_SECTION_LAYER), ...DEFAULT_APPEARANCE, color: col });
      push({ ...makeLine(drawing.nextId(), { x: bMaxU, y: yBot }, { x: bMaxU, y: yTop }, AUTO_SECTION_LAYER), ...DEFAULT_APPEARANCE, color: col });
      push({ ...makeLine(drawing.nextId(), { x: bMaxU, y: yTop }, { x: bMinU, y: yTop }, AUTO_SECTION_LAYER), ...DEFAULT_APPEARANCE, color: col });
      push({ ...makeLine(drawing.nextId(), { x: bMinU, y: yTop }, { x: bMinU, y: yBot }, AUTO_SECTION_LAYER), ...DEFAULT_APPEARANCE, color: col });
      if (el.category === "roof") roofCuts++;
      else floorCuts++;
    }
  }

  for (const e of emitted) ms.put(e);

  return {
    entityCount: emitted.length,
    wallCuts,
    floorCuts,
    roofCuts,
    levelLines,
  };
}
