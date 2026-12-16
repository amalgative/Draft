import type { Constraint2D } from "../constraints/types";
import { refreshAssocViews } from "../render3d/assocViews";
import type { Drawing } from "./drawing";
import type { Entity, EntityId, SolidEntity } from "./entity";
import { rederivedFromSources } from "./rederive";

export interface FeatureTreeNode {
  readonly id: EntityId;
  readonly entityType: Entity["type"];
  readonly kind: string;
  readonly depth: number;
  readonly consumed: boolean;
  readonly parameters: Readonly<Record<string, number>>;
  readonly constraintIds: readonly string[];
  readonly children: readonly FeatureTreeNode[];
}

/** Collect every EntityId referenced by a 2D constraint. */
export function constraintEntitiesOf(c: Constraint2D): EntityId[] {
  const ids = new Set<EntityId>();
  switch (c.kind) {
    case "coincident":
    case "horizontal":
    case "vertical":
    case "distance":
    case "dx":
    case "dy":
      ids.add(c.a.entityId);
      ids.add(c.b.entityId);
      break;
    case "fix":
      ids.add(c.point.entityId);
      break;
    case "parallel":
    case "perpendicular":
    case "angle":
      ids.add(c.lineA);
      ids.add(c.lineB);
      break;
    case "collinear":
      ids.add(c.point.entityId);
      ids.add(c.line);
      break;
    case "equal":
    case "concentric":
    case "tangent":
      ids.add(c.a);
      ids.add(c.b);
      break;
    case "midpoint":
      ids.add(c.point.entityId);
      ids.add(c.a.entityId);
      ids.add(c.b.entityId);
      break;
    case "symmetric":
      ids.add(c.a.entityId);
      ids.add(c.b.entityId);
      ids.add(c.axisLine);
      break;
    case "radius":
      ids.add(c.entityId);
      break;
  }
  return [...ids];
}

function childSourceIds(e: Entity): EntityId[] {
  if (e.type !== "solid") return [];
  const p = e.primitive;
  switch (p.kind) {
    case "extrusion":
      return p.region ? [...p.region.sourceIds] : p.profileId ? [p.profileId] : [];
    case "revolution":
      return p.profileId ? [p.profileId] : [];
    case "sweep":
      return [p.profileId, p.pathId].filter(Boolean);
    case "loft":
      return p.sections.map((s) => s.id).filter(Boolean);
    case "boolean":
      return [...p.operandIds];
    case "fillet":
    case "chamfer":
      return [p.sourceId];
    default:
      return [];
  }
}

function featureKindOf(e: Entity): string {
  if (e.type === "solid") {
    const p = e.primitive;
    if (p.kind === "boolean") return `boolean:${p.op}`;
    return p.kind;
  }
  return e.type === "surface" ? "surface" : "sketch";
}

/** Return editable numeric feature parameters for a `SolidEntity`. */
export function editableFeatureParams(e: SolidEntity): Record<string, number> {
  const p = e.primitive;
  switch (p.kind) {
    case "box":
    case "wedge":
      return { length: p.length, width: p.width, height: p.height };
    case "cylinder":
      return { radius: p.radius, height: p.height };
    case "cone":
      return { radius: p.radius, topRadius: p.topRadius, height: p.height };
    case "pyramid":
      return { sides: p.sides, radius: p.radius, topRadius: p.topRadius, height: p.height };
    case "sphere":
      return { radius: p.radius };
    case "torus":
      return { radius: p.radius, tubeRadius: p.tubeRadius };
    case "extrusion":
      return {
        height: p.height,
        ...(p.taper !== undefined ? { taper: p.taper } : { taper: 0 }),
      };
    case "sweep":
      return {
        scale: p.scale ?? 1,
        twist: p.twist ?? 0,
      };
    case "fillet":
      return { radius: p.radius };
    case "chamfer":
      return { dBase: p.dBase, dOther: p.dOther };
    default:
      return {};
  }
}

/**
 * Apply an updated numeric parameter to a `SolidEntity`. Re-derives dependent
 * mesh bodies (e.g. fillet/chamfer) when `get` is supplied.
 */
export function applyFeatureParam(
  e: SolidEntity,
  param: string,
  value: number,
  get?: (id: EntityId) => Entity | undefined,
): SolidEntity | null {
  if (!Number.isFinite(value)) return null;
  const p = e.primitive;

  const rebuild = (nextPrim: SolidEntity["primitive"]): SolidEntity => ({
    ...e,
    primitive: nextPrim,
  });

  switch (p.kind) {
    case "box":
    case "wedge": {
      if (value <= 0) return null;
      if (param === "length") return rebuild({ ...p, length: value });
      if (param === "width") return rebuild({ ...p, width: value });
      if (param === "height") return rebuild({ ...p, height: value });
      return null;
    }
    case "cylinder": {
      if (param === "radius" && value > 0) return rebuild({ ...p, radius: value });
      if (param === "height" && value !== 0) return rebuild({ ...p, height: value });
      return null;
    }
    case "cone": {
      if (param === "radius" && value > 0) return rebuild({ ...p, radius: value });
      if (param === "topRadius" && value >= 0) return rebuild({ ...p, topRadius: value });
      if (param === "height" && value !== 0) return rebuild({ ...p, height: value });
      return null;
    }
    case "pyramid": {
      if (param === "sides" && Number.isInteger(value) && value >= 3) {
        return rebuild({ ...p, sides: value });
      }
      if (param === "radius" && value > 0) return rebuild({ ...p, radius: value });
      if (param === "topRadius" && value >= 0) return rebuild({ ...p, topRadius: value });
      if (param === "height" && value !== 0) return rebuild({ ...p, height: value });
      return null;
    }
    case "sphere":
      return param === "radius" && value > 0 ? rebuild({ ...p, radius: value }) : null;
    case "torus":
      if (param === "radius" && value > 0) return rebuild({ ...p, radius: value });
      if (param === "tubeRadius" && value > 0) return rebuild({ ...p, tubeRadius: value });
      return null;
    case "extrusion":
      if (param === "height" && value !== 0) return rebuild({ ...p, height: value });
      if (param === "taper" && Math.abs(value) < Math.PI / 2) {
        return rebuild({ ...p, taper: value === 0 ? undefined : value });
      }
      return null;
    case "sweep":
      if (param === "scale" && value > 0) return rebuild({ ...p, scale: value });
      if (param === "twist") return rebuild({ ...p, twist: value });
      return null;
    case "fillet": {
      if (param !== "radius" || value <= 0) return null;
      const candidate = rebuild({ ...p, radius: value });
      if (get) return rederivedFromSources(candidate, get) ?? null;
      return candidate;
    }
    case "chamfer": {
      if (value <= 0) return null;
      let candidate: SolidEntity | null = null;
      if (param === "dBase") candidate = rebuild({ ...p, dBase: value });
      else if (param === "dOther") candidate = rebuild({ ...p, dOther: value });
      if (!candidate) return null;
      if (get) return rederivedFromSources(candidate, get) ?? null;
      return candidate;
    }
    default:
      return null;
  }
}

/**
 * Build a hierarchical parametric feature tree linking 2D constrained sketches to
 * downstream 3D features (`extrusion`, `revolution`, `sweep`, `loft`, `boolean`,
 * `fillet`, `chamfer`) across `drawing`.
 */
export function buildFeatureTree(drawing: Drawing): FeatureTreeNode[] {
  const constraintMap = new Map<EntityId, string[]>();
  for (const c of drawing.constraints()) {
    for (const eid of constraintEntitiesOf(c)) {
      const list = constraintMap.get(eid);
      if (list) list.push(c.id);
      else constraintMap.set(eid, [c.id]);
    }
  }

  const expand = (
    entity: Entity,
    depth: number,
    visited: Set<EntityId>,
  ): FeatureTreeNode => {
    const nextVisited = new Set(visited);
    nextVisited.add(entity.id);

    const children: FeatureTreeNode[] = [];
    for (const srcId of childSourceIds(entity)) {
      if (nextVisited.has(srcId)) continue;
      const childEnt = drawing.get(srcId);
      if (childEnt) children.push(expand(childEnt, depth + 1, nextVisited));
    }

    return {
      id: entity.id,
      entityType: entity.type,
      kind: featureKindOf(entity),
      depth,
      consumed: entity.consumedBy !== undefined,
      parameters: entity.type === "solid" ? editableFeatureParams(entity) : {},
      constraintIds: constraintMap.get(entity.id) ?? [],
      children,
    };
  };

  const roots: FeatureTreeNode[] = [];
  for (const e of drawing.modelSpace().all()) {
    if (e.consumedBy) continue;
    if (e.type === "solid" || e.type === "surface") {
      roots.push(expand(e, 0, new Set()));
    } else if (constraintMap.has(e.id)) {
      roots.push(expand(e, 0, new Set()));
    }
  }
  return roots;
}

/** Flatten a feature tree in pre-order traversal. */
export function flattenFeatureTree(nodes: readonly FeatureTreeNode[]): FeatureTreeNode[] {
  const out: FeatureTreeNode[] = [];
  const walk = (list: readonly FeatureTreeNode[]) => {
    for (const n of list) {
      out.push(n);
      if (n.children.length > 0) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

/**
 * Solve 2D sketch constraints, push changed sketches into `drawing.replaceMany`
 * so downstream parametric solids regenerate automatically, and refresh all live
 * associative 2D views.
 */
export function regenerateFeatureTree(drawing: Drawing): {
  solvedConstraints: boolean;
  updatedEntities: number;
  refreshedViews: number;
} {
  let solvedConstraints = true;
  let updatedEntities = 0;

  if (drawing.constraints().length > 0) {
    const res = drawing.solveConstraintsNow();
    solvedConstraints = res.ok;
    if (res.ok) {
      const changed: Entity[] = [];
      for (const [id, nextEnt] of res.entities) {
        const cur = drawing.get(id);
        if (!cur) continue;
        if (JSON.stringify(cur) !== JSON.stringify(nextEnt)) {
          changed.push(nextEnt);
        }
      }
      if (changed.length > 0) {
        drawing.replaceMany(changed);
        updatedEntities = changed.length;
      }
    }
  }

  const refreshedViews = refreshAssocViews(drawing);
  return { solvedConstraints, updatedEntities, refreshedViews };
}
