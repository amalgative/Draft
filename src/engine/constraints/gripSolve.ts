import { isFullEllipse } from "../geometry/ellipse";
import type { Point } from "../geometry/vec";
import type { Drawing } from "../scene/drawing";
import { ellipseOf, type Entity } from "../scene/entity";
import { referencedEntityIds } from "./solver";
import type { PointRef } from "./types";

/**
 * Map a 2D entity grip index (matching `gripPoints(entity)`) to the
 * constraint solver's `PointRef`, or `null` if that grip does not address a
 * constrainable point (e.g., line midpoint, circle quadrant, polyline span).
 */
export function gripToPointRef(entity: Entity, gripIndex: number): PointRef | null {
  switch (entity.type) {
    case "line":
      if (gripIndex === 0) return { entityId: entity.id, part: "start" };
      if (gripIndex === 2) return { entityId: entity.id, part: "end" };
      return null;
    case "circle":
      return gripIndex === 0 ? { entityId: entity.id, part: "center" } : null;
    case "arc":
      if (gripIndex === 0) return { entityId: entity.id, part: "start" };
      if (gripIndex === 2) return { entityId: entity.id, part: "end" };
      if (gripIndex === 3) return { entityId: entity.id, part: "center" };
      return null;
    case "ellipse": {
      const centerIdx = isFullEllipse(ellipseOf(entity)) ? 0 : 3;
      return gripIndex === centerIdx ? { entityId: entity.id, part: "center" } : null;
    }
    case "point":
      return gripIndex === 0 ? { entityId: entity.id, part: "position" } : null;
    case "polyline":
      return gripIndex >= 0 && gripIndex < entity.vertices.length
        ? { entityId: entity.id, part: "vertex", index: gripIndex }
        : null;
    default:
      return null;
  }
}

/**
 * Solve active 2D constraints with a soft `DragTarget` when dragging a grip of
 * a constrained entity. Returns `null` when constraints are absent, the entity
 * is unconstrained, the grip isn't a constrainable point, or the solve fails.
 */
export function solveConstrainedGripDrag(
  drawing: Drawing,
  entity: Entity,
  gripIndex: number,
  target: Point,
): { readonly before: readonly Entity[]; readonly after: readonly Entity[] } | null {
  const constraints = drawing.constraints();
  if (constraints.length === 0) return null;
  if (!referencedEntityIds(constraints).has(entity.id)) return null;

  const ref = gripToPointRef(entity, gripIndex);
  if (!ref) return null;

  const res = drawing.solveConstraintsNow({ drag: { ref, target, weight: 0.25 } });
  if (!res.ok || res.entities.size === 0) return null;

  const before: Entity[] = [];
  const after: Entity[] = [];
  for (const [id, updated] of res.entities) {
    const prev = drawing.get(id);
    if (prev) {
      before.push(prev);
      after.push(updated);
    }
  }
  return before.length > 0 ? { before, after } : null;
}
