import type { Drawing } from "../engine/scene/drawing";
import type { Entity } from "../engine/scene/entity";

/**
 * The types `exportThreeDm`'s switch writes.
 *
 * ⚠⚠ **`hasThreeDmContent` and the switch must agree**, or Draft refuses an
 * export it could have done, or opens a dialog to write nothing. `mesh.ts` makes
 * the same point about `hasMeshBodies`, and `threeDmExport.test.ts` holds it by
 * exporting one entity of every Draft type and comparing the two answers.
 */
export const THREE_DM_WRITABLE: ReadonlySet<Entity["type"]> = new Set([
  "line",
  "point",
  "circle",
  "arc",
  "polyline",
  "ellipse",
  "spline",
  "solid",
  "surface",
]);

/**
 * Does the drawing hold an OBJECT a `.3dm` can carry? The switch's own answer,
 * and what `threeDmExport.test.ts` compares against it type by type.
 */
export function hasThreeDmContent(drawing: Drawing): boolean {
  for (const e of drawing.modelSpace().all()) {
    if (THREE_DM_WRITABLE.has(e.type)) return true;
  }
  return false;
}

/**
 * Is there anything a `.3dm` could hold? Asked BEFORE the save dialog.
 *
 * ⚠⚠ **Objects OR a material library — ruled 2026-10-03 (Q4).** The
 * material table goes out whether or not anything names it (see `threeDmExport.ts`),
 * so a drawing holding ONLY materials writes a real archive: a library
 * file, which the 3DM authoring application opens with an empty model and a
 * full Materials panel. It used to be refused as "nothing to export" by
 * `hasThreeDmContent` alone, which is about objects and was never about the
 * file.
 *
 * ⚠ Kept apart from `hasThreeDmContent` rather than widening it, so the
 * type-by-type agreement with the switch still compares objects to objects.
 */
export function threeDmHasSomethingToWrite(drawing: Drawing): boolean {
  return hasThreeDmContent(drawing) || drawing.materials().length > 0;
}
