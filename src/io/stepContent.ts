import type { Drawing } from "../engine/scene/drawing";
import type { Entity } from "../engine/scene/entity";

/**
 * The types `exportStep`'s switch writes.
 *
 * ⚠⚠ **This and the switch must AGREE**, or Draft refuses an export it could
 * have done, or opens a save dialog to write nothing. `threeDmContent.ts` makes
 * the same point about `WRITABLE` and `mesh.ts` about `hasMeshBodies`;
 * `stepExport.test.ts` holds it by exporting one entity of every Draft type and
 * comparing the two answers.
 */
const WRITABLE: ReadonlySet<Entity["type"]> = new Set([
  "line",
  "point",
  "circle",
  "arc",
  "ellipse",
  "polyline",
  "spline",
  "region",
  "solid",
  "surface",
]);

/** Is there anything a STEP file could hold? Asked BEFORE the chooser. */
export function hasStepContent(drawing: Drawing): boolean {
  for (const e of drawing.modelSpace().all()) {
    if (WRITABLE.has(e.type)) return true;
  }
  return false;
}
