import type { Drawing } from "../scene/drawing";
import type { SolidEntity } from "../scene/entity";

/**
 * Which solids a mesh export would write — the SELECTION, without the meshing.
 *
 * Kept separate from `mesh.ts` so `saveFormats.ts` can check emptiness before
 * the save dialog without pulling the STL/OBJ writers into the main startup chunk.
 */
export function meshableSolids(drawing: Drawing): SolidEntity[] {
  const out: SolidEntity[] = [];
  for (const e of drawing.modelSpace().all()) {
    if (e.type !== "solid" || !drawing.visible(e)) continue;
    out.push(e);
  }
  return out;
}

/** Is there anything for STL or OBJ to write? */
export const hasMeshBodies = (drawing: Drawing): boolean => meshableSolids(drawing).length > 0;
