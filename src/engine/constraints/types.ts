import type { Entity, EntityId } from "../scene/entity";
import type { Point } from "../geometry/vec";

/**
 * A draggable/constrainable 2D point belonging to a Draft entity.
 *
 * Notice field names mirror Draft's entity shapes:
 * - `line`: `a` (`start`) and `b` (`end`)
 * - `circle`, `arc`, `ellipse`: `center`
 * - `point`: `at` (`position`)
 * - `polyline`: `vertices[index]` (`vertex`)
 */
export type PointRef =
  | { readonly entityId: EntityId; readonly part: "start" | "end" }
  | { readonly entityId: EntityId; readonly part: "center" }
  | { readonly entityId: EntityId; readonly part: "position" }
  | { readonly entityId: EntityId; readonly part: "vertex"; readonly index: number };

export type GeometricConstraint =
  | { readonly id: string; readonly kind: "coincident"; readonly a: PointRef; readonly b: PointRef }
  | { readonly id: string; readonly kind: "fix"; readonly point: PointRef; readonly x: number; readonly y: number }
  | { readonly id: string; readonly kind: "horizontal"; readonly a: PointRef; readonly b: PointRef }
  | { readonly id: string; readonly kind: "vertical"; readonly a: PointRef; readonly b: PointRef }
  | { readonly id: string; readonly kind: "parallel"; readonly lineA: EntityId; readonly lineB: EntityId }
  | { readonly id: string; readonly kind: "perpendicular"; readonly lineA: EntityId; readonly lineB: EntityId }
  | { readonly id: string; readonly kind: "collinear"; readonly point: PointRef; readonly line: EntityId }
  | { readonly id: string; readonly kind: "equal"; readonly a: EntityId; readonly b: EntityId }
  | { readonly id: string; readonly kind: "concentric"; readonly a: EntityId; readonly b: EntityId }
  | { readonly id: string; readonly kind: "midpoint"; readonly point: PointRef; readonly a: PointRef; readonly b: PointRef }
  | { readonly id: string; readonly kind: "tangent"; readonly a: EntityId; readonly b: EntityId }
  | { readonly id: string; readonly kind: "symmetric"; readonly a: PointRef; readonly b: PointRef; readonly axisLine: EntityId };

export type DimensionalConstraint =
  | {
      readonly id: string;
      readonly kind: "distance";
      readonly a: PointRef;
      readonly b: PointRef;
      readonly value: number;
      readonly parameterId?: string;
    }
  | {
      readonly id: string;
      readonly kind: "dx";
      readonly a: PointRef;
      readonly b: PointRef;
      readonly value: number;
      readonly parameterId?: string;
    }
  | {
      readonly id: string;
      readonly kind: "dy";
      readonly a: PointRef;
      readonly b: PointRef;
      readonly value: number;
      readonly parameterId?: string;
    }
  | {
      readonly id: string;
      readonly kind: "angle";
      readonly lineA: EntityId;
      readonly lineB: EntityId;
      readonly value: number;
      readonly parameterId?: string;
    }
  | {
      readonly id: string;
      readonly kind: "radius";
      readonly entityId: EntityId;
      readonly value: number;
      readonly parameterId?: string;
    };

export type Constraint2D = GeometricConstraint | DimensionalConstraint;

export type DimensionalKind = DimensionalConstraint["kind"];
export type GeometricKind = GeometricConstraint["kind"];

/** Soft target used during interactive grip dragging without overriding hard constraints. */
export interface DragTarget {
  readonly ref: PointRef;
  readonly target: Point;
  readonly weight?: number;
}

export type ConstraintStatus =
  | "under-constrained"
  | "well-constrained"
  | "redundant"
  | "over-constrained"
  | "unsolvable";

export interface SolveDiagnostics {
  readonly status: ConstraintStatus;
  readonly dof: number;
  readonly variables: number;
  readonly equations: number;
  readonly rank: number;
  readonly maxResidual: number;
  readonly redundantIds: readonly string[];
  readonly conflictingIds: readonly string[];
}

export interface SolveResult {
  readonly ok: boolean;
  readonly entities: ReadonlyMap<EntityId, Entity>;
  readonly diagnostics: SolveDiagnostics;
}
