import type { Command, History } from "../commands/history";
import type { Constraint2D } from "../constraints/types";
import type { Point } from "../geometry/vec";
import type { BlockDefinition } from "./block";
import { DEFAULT_DIM_STYLE_ID } from "./dimStyle";
import type { Drawing } from "./drawing";
import type { Entity, EntityId } from "./entity";
import type { EntitySpace } from "./entitySpace";
import { DEFAULT_LAYER_ID, defaultLayers, type Layer } from "./layer";
import { DEFAULT_TABLE_STYLE_ID } from "./tableStyle";
import { DEFAULT_TEXT_STYLE_ID } from "./textStyle";
import { t } from "../../i18n/t";

export type AuditFindingKind =
  | "missing-layer"
  | "missing-style"
  | "orphan-block-ref"
  | "dangling-dim-ref"
  | "degenerate-entity"
  | "broken-hatch-boundary"
  | "orphan-constraint"
  | "empty-group";

export interface AuditFinding {
  readonly kind: AuditFindingKind;
  readonly location: string;
  readonly entityId?: EntityId;
  readonly detail: string;
  readonly repaired: boolean;
}

export interface AuditReport {
  readonly errorsFound: number;
  readonly errorsFixed: number;
  readonly entitiesChecked: number;
  readonly blocksChecked: number;
  readonly constraintsChecked: number;
  readonly findings: readonly AuditFinding[];
}

const DEGENERATE_TOL = 1e-9;

function finitePoint(p: Point | undefined): boolean {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

/** Collect every EntityId referenced by a 2D constraint. */
export function constraintReferencedEntityIds(c: Constraint2D): EntityId[] {
  switch (c.kind) {
    case "coincident":
    case "horizontal":
    case "vertical":
    case "distance":
    case "dx":
    case "dy":
      return [c.a.entityId, c.b.entityId];
    case "fix":
      return [c.point.entityId];
    case "parallel":
    case "perpendicular":
    case "angle":
      return [c.lineA, c.lineB];
    case "collinear":
      return [c.point.entityId, c.line];
    case "equal":
    case "concentric":
    case "tangent":
      return [c.a, c.b];
    case "midpoint":
      return [c.point.entityId, c.a.entityId, c.b.entityId];
    case "symmetric":
      return [c.a.entityId, c.b.entityId, c.axisLine];
    case "radius":
      return [c.entityId];
  }
}

function isDegenerateEntity(e: Entity): string | null {
  switch (e.type) {
    case "line":
      if (!finitePoint(e.a) || !finitePoint(e.b)) return "non-finite line endpoints";
      if (Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) <= DEGENERATE_TOL) return "zero-length line";
      return null;
    case "point":
      if (!finitePoint(e.at)) return "non-finite point coordinates";
      return null;
    case "circle":
      if (!finitePoint(e.center) || !Number.isFinite(e.radius) || e.radius <= DEGENERATE_TOL) {
        return "degenerate or zero-radius circle";
      }
      return null;
    case "arc":
      if (
        !finitePoint(e.center) ||
        !Number.isFinite(e.radius) ||
        e.radius <= DEGENERATE_TOL ||
        !Number.isFinite(e.startAngle) ||
        !Number.isFinite(e.endAngle)
      ) {
        return "degenerate or zero-radius arc";
      }
      return null;
    case "ellipse":
      if (
        !finitePoint(e.center) ||
        !finitePoint(e.major) ||
        Math.hypot(e.major.x, e.major.y) <= DEGENERATE_TOL ||
        !Number.isFinite(e.ratio) ||
        e.ratio <= DEGENERATE_TOL
      ) {
        return "degenerate ellipse";
      }
      return null;
    case "polyline":
      if (!Array.isArray(e.vertices) || e.vertices.length < 2) {
        return "polyline with fewer than 2 vertices";
      }
      if (e.vertices.some((v) => !finitePoint(v))) return "non-finite polyline vertex";
      return null;
    case "hatch":
      if (!Array.isArray(e.loops) || e.loops.length === 0) {
        return "empty hatch with no boundary loops";
      }
      return null;
    default:
      return null;
  }
}

interface TableLookup {
  layerIds: Set<string>;
  textStyleIds: Set<string>;
  dimStyleIds: Set<string>;
  tableStyleIds: Set<string>;
  blockIds: Set<string>;
}

interface SpaceSnapshot {
  space: EntitySpace;
  entities: Entity[];
}

function auditAndCleanEntity(
  e: Entity,
  location: string,
  tables: TableLookup,
  validSpaceIds: Set<EntityId>,
  repair: boolean,
  findings: AuditFinding[],
): { action: "keep" } | { action: "replace"; entity: Entity } | { action: "remove" } {
  const degenerate = isDegenerateEntity(e);
  if (degenerate) {
    findings.push({
      kind: "degenerate-entity",
      location,
      entityId: e.id,
      detail: degenerate,
      repaired: repair,
    });
    if (repair) return { action: "remove" };
  }

  if (e.type === "blockref" && !tables.blockIds.has(e.definitionId)) {
    findings.push({
      kind: "orphan-block-ref",
      location,
      entityId: e.id,
      detail: `missing block definition "${e.definitionId}"`,
      repaired: repair,
    });
    if (repair) return { action: "remove" };
  }

  let next: Entity = e;
  let dirty = false;
  const mutable = (): Record<string, unknown> => {
    if (!dirty) {
      next = { ...e };
      dirty = true;
    }
    return next as unknown as Record<string, unknown>;
  };

  if (!tables.layerIds.has(e.layerId)) {
    findings.push({
      kind: "missing-layer",
      location,
      entityId: e.id,
      detail: `missing layer "${e.layerId}"`,
      repaired: repair,
    });
    if (repair) mutable().layerId = DEFAULT_LAYER_ID;
  }

  if (typeof e.group === "string" && e.group.trim() === "") {
    findings.push({
      kind: "empty-group",
      location,
      entityId: e.id,
      detail: "empty group name",
      repaired: repair,
    });
    if (repair) delete mutable().group;
  }

  if (e.type === "text" && !tables.textStyleIds.has(e.styleId)) {
    findings.push({
      kind: "missing-style",
      location,
      entityId: e.id,
      detail: `missing text style "${e.styleId}"`,
      repaired: repair,
    });
    if (repair) mutable().styleId = DEFAULT_TEXT_STYLE_ID;
  } else if (e.type === "table" && !tables.tableStyleIds.has(e.styleId)) {
    findings.push({
      kind: "missing-style",
      location,
      entityId: e.id,
      detail: `missing table style "${e.styleId}"`,
      repaired: repair,
    });
    if (repair) mutable().styleId = DEFAULT_TABLE_STYLE_ID;
  } else if (e.type === "dimension") {
    if (!tables.dimStyleIds.has(e.styleId)) {
      findings.push({
        kind: "missing-style",
        location,
        entityId: e.id,
        detail: `missing dimension style "${e.styleId}"`,
        repaired: repair,
      });
      if (repair) mutable().styleId = DEFAULT_DIM_STYLE_ID;
    }
    if (e.overrides?.textStyleId && !tables.textStyleIds.has(e.overrides.textStyleId)) {
      findings.push({
        kind: "missing-style",
        location,
        entityId: e.id,
        detail: `missing dimension override text style "${e.overrides.textStyleId}"`,
        repaired: repair,
      });
      if (repair) {
        const nextOverrides = { ...e.overrides };
        delete nextOverrides.textStyleId;
        mutable().overrides = Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined;
      }
    }
    const danglingRefs: ("ref1" | "ref2" | "refVertex")[] = [];
    if (e.ref1 && !validSpaceIds.has(e.ref1.entityId)) danglingRefs.push("ref1");
    if (e.ref2 && !validSpaceIds.has(e.ref2.entityId)) danglingRefs.push("ref2");
    if (e.refVertex && !validSpaceIds.has(e.refVertex.entityId)) danglingRefs.push("refVertex");
    for (const key of danglingRefs) {
      const ref = e[key]!;
      findings.push({
        kind: "dangling-dim-ref",
        location,
        entityId: e.id,
        detail: `dangling ${key} entity "${ref.entityId}"`,
        repaired: repair,
      });
      if (repair) delete mutable()[key];
    }
  } else if (e.type === "hatch" && Array.isArray(e.boundaryIds) && e.boundaryIds.length > 0) {
    const valid = e.boundaryIds.filter((id) => validSpaceIds.has(id));
    if (valid.length !== e.boundaryIds.length) {
      const missingCount = e.boundaryIds.length - valid.length;
      findings.push({
        kind: "broken-hatch-boundary",
        location,
        entityId: e.id,
        detail: "missing " + missingCount + " hatch boundary link",
        repaired: repair,
      });
      if (repair) mutable().boundaryIds = valid;
    }
  }

  return dirty ? { action: "replace", entity: next } : { action: "keep" };
}

function allSpacesOf(drawing: Drawing): { name: string; space: EntitySpace }[] {
  return [
    { name: "Model", space: drawing.modelSpace() },
    ...drawing.layouts().map((l) => ({ name: l.name, space: l.space })),
  ];
}

/**
 * Verify integrity of a drawing across all spaces, block definitions, and
 * 2D constraints. When `repair` is true, repairs all fixable defects; if
 * `history` is also supplied and any mutation is required, executes the repair
 * as one undoable command (`label: "Audit"`).
 */
export function auditDrawing(
  drawing: Drawing,
  repair: boolean,
  history?: History,
): AuditReport {
  const findings: AuditFinding[] = [];
  let entitiesChecked = 0;
  let blocksChecked = 0;
  let constraintsChecked = 0;

  const layersBefore = drawing.layers();
  const blocksBefore = drawing.blocks();
  const constraintsBefore = drawing.constraints();
  const spacesList = allSpacesOf(drawing);
  const spaceSnapshotsBefore: SpaceSnapshot[] = spacesList.map(({ space }) => ({
    space,
    entities: [...space.all()],
  }));

  const layerIds = new Set(layersBefore.map((l) => l.id));
  const tables: TableLookup = {
    layerIds,
    textStyleIds: new Set(drawing.textStyles().map((s) => s.id)),
    dimStyleIds: new Set(drawing.dimStyles().map((s) => s.id)),
    tableStyleIds: new Set(drawing.tableStyles().map((s) => s.id)),
    blockIds: new Set(blocksBefore.map((b) => b.id)),
  };

  let needDefaultLayer = false;
  let mutatedSpaces = false;
  const nextSpaceEntities = new Map<EntitySpace, Entity[]>();

  // Audit each entity space (model + paper layouts).
  for (const { name, space } of spacesList) {
    const raw = [...space.all()];
    const spaceIds = new Set(raw.map((e) => e.id));
    const kept: Entity[] = [];
    let spaceDirty = false;
    for (const e of raw) {
      entitiesChecked++;
      const res = auditAndCleanEntity(e, name, tables, spaceIds, repair, findings);
      if (res.action === "keep") {
        kept.push(e);
      } else if (res.action === "replace") {
        kept.push(res.entity);
        if (!tables.layerIds.has(e.layerId)) needDefaultLayer = true;
        spaceDirty = true;
      } else {
        spaceDirty = true;
      }
    }
    if (spaceDirty) {
      mutatedSpaces = true;
      nextSpaceEntities.set(space, kept);
    }
  }

  // Audit block definitions & their internal constraints.
  let mutatedBlocks = false;
  const nextBlocks: BlockDefinition[] = [];
  for (const def of blocksBefore) {
    blocksChecked++;
    const defIds = new Set(def.entities.map((e) => e.id));
    const keptEntities: Entity[] = [];
    let defDirty = false;
    for (const e of def.entities) {
      entitiesChecked++;
      const res = auditAndCleanEntity(
        e,
        `Block:${def.name}`,
        tables,
        defIds,
        repair,
        findings,
      );
      if (res.action === "keep") {
        keptEntities.push(e);
      } else if (res.action === "replace") {
        keptEntities.push(res.entity);
        if (!tables.layerIds.has(e.layerId)) needDefaultLayer = true;
        defDirty = true;
      } else {
        defDirty = true;
      }
    }

    let nextBlockConstraints = def.constraints;
    if (def.constraints?.length) {
      const keptIds = new Set(keptEntities.map((e) => e.id));
      const validConstraints: Constraint2D[] = [];
      for (const c of def.constraints) {
        constraintsChecked++;
        const missing = constraintReferencedEntityIds(c).find((id) => !keptIds.has(id));
        if (missing) {
          findings.push({
            kind: "orphan-constraint",
            location: `Block:${def.name}`,
            detail: `constraint "${c.id}" (${c.kind}) references missing entity "${missing}"`,
            repaired: repair,
          });
          if (repair) {
            defDirty = true;
            continue;
          }
        }
        validConstraints.push(c);
      }
      if (defDirty) nextBlockConstraints = validConstraints;
    }

    if (defDirty) {
      mutatedBlocks = true;
      nextBlocks.push({
        ...def,
        entities: keptEntities,
        ...(nextBlockConstraints !== def.constraints ? { constraints: nextBlockConstraints } : {}),
      });
    } else {
      nextBlocks.push(def);
    }
  }

  // Audit drawing-level 2D constraints against remaining surviving entities.
  const survivingDrawingIds = new Set<EntityId>();
  for (const { space } of spacesList) {
    const ents = nextSpaceEntities.get(space) ?? [...space.all()];
    for (const e of ents) survivingDrawingIds.add(e.id);
  }
  const nextConstraints: Constraint2D[] = [];
  let mutatedConstraints = false;
  for (const c of constraintsBefore) {
    constraintsChecked++;
    const missing = constraintReferencedEntityIds(c).find((id) => !survivingDrawingIds.has(id));
    if (missing) {
      findings.push({
        kind: "orphan-constraint",
        location: "Constraints",
        detail: `constraint "${c.id}" (${c.kind}) references missing entity "${missing}"`,
        repaired: repair,
      });
      if (repair) {
        mutatedConstraints = true;
        continue;
      }
    }
    nextConstraints.push(c);
  }

  const needsLayersRepair = repair && needDefaultLayer && !layerIds.has(DEFAULT_LAYER_ID);
  const layersAfter: Layer[] | null = needsLayersRepair
    ? [defaultLayers()[0]!, ...layersBefore]
    : null;

  const anyMutation =
    repair && (mutatedSpaces || mutatedBlocks || mutatedConstraints || needsLayersRepair);

  if (anyMutation) {
    const applyAfter = () => {
      if (layersAfter) drawing.setLayers(layersAfter);
      if (mutatedSpaces) {
        for (const [space, entities] of nextSpaceEntities) {
          space.clear();
          for (const e of entities) space.put(e);
        }
      }
      if (mutatedBlocks) drawing.setBlocks(nextBlocks);
      if (mutatedConstraints) {
        drawing.setConstraints(nextConstraints);
      } else if (mutatedSpaces && !layersAfter && !mutatedBlocks) {
        // Ensure Drawing subscribers repaint after direct space mutations.
        drawing.setConstraints(constraintsBefore);
      }
    };

    const applyBefore = () => {
      if (layersAfter) drawing.setLayers(layersBefore);
      if (mutatedSpaces) {
        for (const snap of spaceSnapshotsBefore) {
          snap.space.clear();
          for (const e of snap.entities) snap.space.put(e);
        }
      }
      if (mutatedBlocks) drawing.setBlocks(blocksBefore);
      if (mutatedConstraints) {
        drawing.setConstraints(constraintsBefore);
      } else if (mutatedSpaces && !layersAfter && !mutatedBlocks) {
        drawing.setConstraints(constraintsBefore);
      }
    };

    if (history) {
      const cmd: Command = {
        label: t("cmd.file.audit.title"),
        do: applyAfter,
        undo: applyBefore,
      };
      history.execute(cmd);
    } else {
      applyAfter();
    }
  }

  const errorsFound = findings.length;
  const errorsFixed = findings.filter((f) => f.repaired).length;
  return {
    errorsFound,
    errorsFixed,
    entitiesChecked,
    blocksChecked,
    constraintsChecked,
    findings,
  };
}
