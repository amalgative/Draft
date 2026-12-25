/**
 * Cross-studio selection & 3D camera focus helpers.
 *
 * Allows Schedules, Specifications, Coordination, and MEP Studios to select
 * corresponding model entities and frame both 2D and 3D viewports directly
 * on them without duplicating bounds or camera math.
 */

import type { Drawing } from "../../engine/scene/drawing";
import { entityBounds } from "../../engine/scene/entity";
import { bus } from "../../ipc/bus";
import { setDocumentMode } from "../../state/documents";
import { getBimState } from "../../bim/state/bimDocumentStore";
import { elementOfEmitted } from "../../bim/element/solve";

/** Move the 3D viewport camera to orbit/frame a world-space point. */
export function focusWorldPoint3d(
  center: { readonly x: number; readonly y: number; readonly z: number },
  span = 2400,
): void {
  const s = Math.max(400, span);
  bus.emit("view3d:focusCamera", {
    eye: { x: center.x + s, y: center.y - s, z: center.z + s * 0.75 },
    target: { x: center.x, y: center.y, z: center.z },
  });
}

/**
 * Select `entityIds` in `drawing`, frame both 2D and 3D viewports onto their
 * combined bounds, and optionally return the pane to Model View.
 */
export function focusEntitiesInModel(
  drawing: Drawing,
  entityIds: readonly string[],
  switchToModel = false,
): number {
  const valid = entityIds.filter((id) => Boolean(drawing.get(id)));
  if (valid.length === 0) return 0;

  drawing.setSelection(valid);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const id of valid) {
    const ent = drawing.get(id);
    if (!ent) continue;
    const b = entityBounds(ent);
    if (Number.isFinite(b.minX) && Number.isFinite(b.maxX)) {
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    const z0 = typeof (ent as { elevation?: number }).elevation === "number"
      ? ((ent as { elevation: number }).elevation)
      : 0;
    const h = typeof (ent as { height?: number }).height === "number"
      ? ((ent as { height: number }).height)
      : 0;
    if (z0 < minZ) minZ = z0;
    if (z0 + h > maxZ) maxZ = z0 + h;
  }

  if (Number.isFinite(minX) && Number.isFinite(maxX)) {
    const spanXY = Math.max(maxX - minX, maxY - minY, 600);
    const pad = spanXY * 0.35;
    bus.emit("view:fitBounds", {
      minX: minX - pad,
      minY: minY - pad,
      maxX: maxX + pad,
      maxY: maxY + pad,
    });
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const cz = Number.isFinite(minZ) && Number.isFinite(maxZ) ? (minZ + maxZ) / 2 : 0;
    focusWorldPoint3d({ x: cx, y: cy, z: cz }, Math.max(spanXY * 1.4, 1800));
  }

  if (switchToModel) {
    setDocumentMode(drawing, getBimState(drawing) ? "bim" : "drafting");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
  }

  return valid.length;
}

/** Select and frame all emitted drawing entities belonging to `elementIds`. */
export function focusBimElementsInModel(
  drawing: Drawing,
  elementIds: readonly string[],
  switchToModel = false,
): number {
  const wanted = new Set(elementIds);
  const entityIds: string[] = [];
  for (const ent of drawing.modelSpace().all()) {
    const elId = elementOfEmitted(ent);
    if (elId && wanted.has(elId)) entityIds.push(ent.id);
  }
  return focusEntitiesInModel(drawing, entityIds, switchToModel);
}
