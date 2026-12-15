import type { Command } from "./history";
import type { Drawing } from "../scene/drawing";
import type { Entity } from "../scene/entity";
import type { ParamValue } from "../scene/block";
import type { Constraint2D, SolveResult } from "../constraints/types";
import { solveConstraints } from "../constraints/solver";
import { resolvedValues } from "../system/systemParameters";

/**
 * Undoable edit to a drawing's 2D constraint list paired with the geometry
 * snapshot before and after solving.
 *
 * Swapping exact before/after entity snapshots makes undo/redo deterministic
 * without re-solving on undo (avoiding branch flips across alternate roots).
 */
export class ConstraintEditCommand implements Command {
  constructor(
    private readonly drawing: Drawing,
    private readonly beforeConstraints: readonly Constraint2D[],
    private readonly afterConstraints: readonly Constraint2D[],
    private readonly beforeEntities: readonly Entity[],
    private readonly afterEntities: readonly Entity[],
    readonly label: string,
  ) {}

  do(): void {
    this.drawing.setConstraints(this.afterConstraints);
    if (this.afterEntities.length) {
      this.drawing.replaceMany(this.afterEntities);
    }
  }

  undo(): void {
    this.drawing.setConstraints(this.beforeConstraints);
    if (this.beforeEntities.length) {
      this.drawing.replaceMany(this.beforeEntities);
    }
  }
}

export type ConstraintEditResult =
  | { readonly ok: true; readonly command: ConstraintEditCommand; readonly solve: SolveResult }
  | {
      readonly ok: false;
      readonly refusal: { readonly key: "constraint.refuse.conflict"; readonly params: { readonly ids: string } };
      readonly solve: SolveResult;
    };

/**
 * Solve `afterConstraints` against the drawing's referenced geometry and pack
 * the resulting entity changes into a single `ConstraintEditCommand`.
 */
export function applyConstraintEdit(
  drawing: Drawing,
  afterConstraints: readonly Constraint2D[],
  label: string,
  paramValues?: Readonly<Record<string, ParamValue>>,
): ConstraintEditResult {
  const beforeConstraints = drawing.constraints();
  const resolved = paramValues ?? (drawing.system ? resolvedValues(drawing.system) : undefined);
  const solve = solveConstraints(afterConstraints, (id) => drawing.get(id), { paramValues: resolved });
  if (!solve.ok) {
    const conflictList = solve.diagnostics.conflictingIds.join(", ") || "-";
    return {
      ok: false,
      refusal: { key: "constraint.refuse.conflict", params: { ids: conflictList } },
      solve,
    };
  }
  const beforeEntities: Entity[] = [];
  const afterEntities: Entity[] = [];
  for (const [id, updated] of solve.entities) {
    const prev = drawing.get(id);
    if (prev) {
      beforeEntities.push(prev);
      afterEntities.push(updated);
    }
  }
  return {
    ok: true,
    command: new ConstraintEditCommand(
      drawing,
      beforeConstraints,
      afterConstraints,
      beforeEntities,
      afterEntities,
      label,
    ),
    solve,
  };
}
