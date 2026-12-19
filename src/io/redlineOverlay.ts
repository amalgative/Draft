/**
 * Pure Redline in-viewport markup review helpers (zero `src/bim/` or React imports).
 * Reads markups imported onto `REDLINE-MARKUPS` / `REDLINE-REVIEW` layers and toggles
 * resolved status & layer visibility cleanly through the drawing's undo history.
 */

import { ModifyEntitiesCommand } from "../engine/commands/entityCommands";
import { historyFor } from "../engine/commands/historyFor";
import type { Drawing } from "../engine/scene/drawing";
import { entityBounds, type Entity } from "../engine/scene/entity";
import { REDLINE_MARKUPS_COLOR, REDLINE_MARKUPS_LAYER } from "./xfdfImport";

export const REDLINE_REVIEW_LAYER_NAME = "REDLINE-REVIEW";
export const REDLINE_RESOLVED_COLOR = "#16a34a";

export interface RedlineMarkupItem {
  readonly entityId: string;
  readonly type: string;
  readonly label: string;
  readonly resolved: boolean;
  readonly center: { readonly x: number; readonly y: number };
  readonly bounds: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number } | null;
}

export interface RedlineOverlayStats {
  readonly total: number;
  readonly open: number;
  readonly resolved: number;
}

function isRedlineLayerName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower === REDLINE_MARKUPS_LAYER.toLowerCase() ||
    lower === REDLINE_REVIEW_LAYER_NAME.toLowerCase()
  );
}

function labelForEntity(ent: Entity): string {
  if (ent.type === "text") {
    return ent.content.trim().slice(0, 48) || ent.type;
  }
  return ent.type + " " + ent.id;
}

export function collectRedlineMarkups(drawing: Drawing): RedlineMarkupItem[] {
  const redlineLayerIds = new Set(
    drawing
      .layers()
      .filter((l) => isRedlineLayerName(l.name))
      .map((l) => l.id),
  );
  if (redlineLayerIds.size === 0) return [];
  const items: RedlineMarkupItem[] = [];
  for (const ent of drawing.modelSpace().all()) {
    if (!redlineLayerIds.has(ent.layerId)) continue;
    if (ent.type === "underlay") continue;
    const b = entityBounds(ent);
    const bounds = b
      ? { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY }
      : null;
    const center = bounds
      ? { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 }
      : { x: 0, y: 0 };
    const resolved =
      typeof ent.color === "string" &&
      ent.color.toLowerCase() === REDLINE_RESOLVED_COLOR.toLowerCase();
    items.push({
      entityId: ent.id,
      type: ent.type,
      label: labelForEntity(ent),
      resolved,
      center,
      bounds,
    });
  }
  return items.sort((a, b) => a.entityId.localeCompare(b.entityId));
}

export function toggleRedlineMarkupResolved(drawing: Drawing, entityId: string): boolean {
  const ent = drawing.get(entityId);
  if (!ent) return false;
  const isResolved =
    typeof ent.color === "string" &&
    ent.color.toLowerCase() === REDLINE_RESOLVED_COLOR.toLowerCase();
  const next: Entity = {
    ...ent,
    color: isResolved ? REDLINE_MARKUPS_COLOR : REDLINE_RESOLVED_COLOR,
  };
  historyFor(drawing).execute(
    new ModifyEntitiesCommand(drawing, [ent], [next], "REDLINE-MARKUPS"),
  );
  return !isResolved;
}

export function setRedlineOverlayVisible(drawing: Drawing, visible: boolean): number {
  let updated = 0;
  for (const layer of drawing.layers()) {
    if (!isRedlineLayerName(layer.name)) continue;
    if (layer.on === visible) continue;
    drawing.updateLayer(layer.id, { on: visible });
    updated += 1;
  }
  return updated;
}

export function isRedlineOverlayVisible(drawing: Drawing): boolean {
  const layers = drawing.layers().filter((l) => isRedlineLayerName(l.name));
  if (layers.length === 0) return true;
  return layers.some((l) => l.on);
}

export function redlineOverlayStats(items: readonly RedlineMarkupItem[]): RedlineOverlayStats {
  const resolved = items.filter((i) => i.resolved).length;
  return { total: items.length, open: items.length - resolved, resolved };
}
