import type { Drawing } from "../engine/scene/drawing";
import type { Entity } from "../engine/scene/entity";

/**
 * What a transform acts on: the objects the drafter SELECTED, and those plus
 * the consumed sources that travel with them (spec.md §16.11).
 *
 * ⚠⚠ **Two lists, because they answer two questions.** `entities` is what
 * MOVES — a solid without its profile comes apart from it on the first
 * transform, and the next regenerate rebuilds the body from where the profile
 * still is. `selected` is what the drafter PICKED, and is what a message
 * counts and what a gizmo centres on. The sources are hidden, so counting them
 * reported objects nobody can see: 3DMOVE said "Moved 2 objects" for one
 * EXTRUDEd solid (fix/066-move-count-viewports). ROTATE3D counted the
 * `selectable` ones instead, which a source edit defeats — open, a profile IS
 * selectable — so being picked is carried here rather than inferred later.
 */
export interface Operands {
  /** What the drafter picked, in the order the selection gave it. */
  selected: Entity[];
  /** `selected`, then every consumed source of it — what a transform moves. */
  entities: Entity[];
}

/** The selected entities and the consumed sources that go with them. */
export function withSources(drawing: Drawing, selected: readonly Entity[]): Operands {
  const sources = drawing
    .consumedSourcesOf(selected.map((e) => e.id))
    .map((id) => drawing.get(id))
    .filter((e): e is Entity => e !== undefined);
  return { selected: [...selected], entities: [...selected, ...sources] };
}

/**
 * What the 3D pane's gizmo drag moves: the MODEL-space selection, with its
 * consumed sources.
 *
 * ⚠⚠ **The drag carried no sources until fix/066-move-count-viewports.** It read
 * the selection and nothing else, so dragging an EXTRUDEd solid left its
 * profile behind — every typed transform carried it (§16.11), the one gesture
 * did not.
 *
 * ⚠ Model space only, as the pane is: a layout viewport is never among these,
 * so the drag needs no sheet check of its own (`refuseViewportOffSheet`).
 */
export function gizmoOperands(drawing: Drawing): Operands {
  const ids = drawing.selected;
  return withSources(
    drawing,
    [...drawing.modelSpace().all()].filter((e) => ids.has(e.id)),
  );
}
