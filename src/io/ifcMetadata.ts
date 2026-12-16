import type { StepFile, StepInstance, StepValue } from "@amalgative/geometry-kernel";

/**
 * Spatial hierarchy and property-set metadata extracted from an IFC StepFile.
 */

export interface IfcPropertyEntry {
  readonly name: string;
  readonly value: string;
}

export interface IfcPropertySetInfo {
  readonly id: number;
  readonly name: string;
  readonly properties: readonly IfcPropertyEntry[];
}

export interface IfcElementInfo {
  readonly id: number;
  readonly ifcType: string;
  readonly globalId: string;
  readonly name: string;
  readonly tag: string;
  readonly parentSpatialId: number | null;
  readonly propertySets: readonly IfcPropertySetInfo[];
}

export interface IfcSpatialNode {
  readonly id: number;
  readonly ifcType: string;
  readonly globalId: string;
  readonly name: string;
  readonly longName: string;
  readonly elevation: number | null;
  readonly children: IfcSpatialNode[];
  readonly elementIds: number[];
  readonly propertySets: IfcPropertySetInfo[];
}

export interface IfcMetadata {
  readonly schema: string;
  readonly roots: readonly IfcSpatialNode[];
  readonly elements: ReadonlyMap<number, IfcElementInfo>;
  readonly spatialById: ReadonlyMap<number, IfcSpatialNode>;
  readonly totalPropertySets: number;
  readonly totalProperties: number;
}

const SPATIAL_TYPES = new Set([
  "IFCPROJECT",
  "IFCSITE",
  "IFCBUILDING",
  "IFCBUILDINGSTOREY",
  "IFCSPACE",
]);

function strVal(v: StepValue | undefined): string {
  if (!v) return "";
  if (v.kind === "string") return v.value;
  if (v.kind === "typed") return strVal(v.items[0]);
  return "";
}

function numVal(v: StepValue | undefined): number | null {
  if (!v) return null;
  if (v.kind === "real" || v.kind === "integer") return Number.isFinite(v.value) ? v.value : null;
  if (v.kind === "typed") return numVal(v.items[0]);
  return null;
}

function refVal(v: StepValue | undefined): number | null {
  return v && v.kind === "ref" ? v.id : null;
}

function listVal(v: StepValue | undefined): readonly StepValue[] {
  return v && v.kind === "list" ? v.items : [];
}

function formatStepValue(v: StepValue | undefined): string {
  if (!v || v.kind === "unset" || v.kind === "derived") return "";
  switch (v.kind) {
    case "string":
      return v.value;
    case "real":
    case "integer":
      return Number.isInteger(v.value) ? String(v.value) : String(Number(v.value.toFixed(6)));
    case "enum":
      if (v.value === "T") return "true";
      if (v.value === "F") return "false";
      return v.value;
    case "binary":
      return v.value;
    case "ref":
      return `#${v.id}`;
    case "typed":
      return v.items.map(formatStepValue).filter(Boolean).join(", ");
    case "list":
      return v.items.map(formatStepValue).filter(Boolean).join(", ");
    default:
      return "";
  }
}

function typeOf(inst: StepInstance | undefined): string {
  return (inst?.records[0]?.name ?? "").toUpperCase();
}

function paramsOf(inst: StepInstance | undefined): readonly StepValue[] {
  return inst?.records[0]?.params ?? [];
}

export function extractIfcMetadata(file: StepFile, schema = ""): IfcMetadata {
  const spatialById = new Map<number, IfcSpatialNode>();
  const propertySetsById = new Map<number, IfcPropertySetInfo>();
  const objToPsets = new Map<number, IfcPropertySetInfo[]>();
  const childToParent = new Map<number, number>();
  const elemToSpatial = new Map<number, number>();

  for (const inst of file.instances.values()) {
    const tName = typeOf(inst);
    const p = paramsOf(inst);
    if (SPATIAL_TYPES.has(tName)) {
      spatialById.set(inst.id, {
        id: inst.id,
        ifcType: tName,
        globalId: strVal(p[0]),
        name: strVal(p[2]) || strVal(p[7]) || `#${inst.id}`,
        longName: tName === "IFCSITE" || tName === "IFCBUILDING" || tName === "IFCBUILDINGSTOREY" || tName === "IFCSPACE"
          ? strVal(p[7])
          : strVal(p[5]),
        elevation: tName === "IFCBUILDINGSTOREY" ? numVal(p[9]) : null,
        children: [],
        elementIds: [],
        propertySets: [],
      });
    } else if (tName === "IFCPROPERTYSET") {
      const props: IfcPropertyEntry[] = [];
      for (const item of listVal(p[4])) {
        const refId = refVal(item);
        if (refId === null) continue;
        const propInst = file.instances.get(refId);
        if (!propInst) continue;
        const pp = paramsOf(propInst);
        const propType = typeOf(propInst);
        const propName = strVal(pp[0]);
        if (!propName) continue;
        if (propType === "IFCPROPERTYSINGLEVALUE") {
          props.push({ name: propName, value: formatStepValue(pp[2]) });
        } else {
          props.push({ name: propName, value: propType.toLowerCase() });
        }
      }
      propertySetsById.set(inst.id, {
        id: inst.id,
        name: strVal(p[2]) || `Pset_#${inst.id}`,
        properties: props,
      });
    }
  }

  for (const inst of file.instances.values()) {
    const tName = typeOf(inst);
    const p = paramsOf(inst);
    if (tName === "IFCRELAGGREGATES") {
      const parentId = refVal(p[4]);
      if (parentId === null) continue;
      for (const c of listVal(p[5])) {
        const childId = refVal(c);
        if (childId !== null) childToParent.set(childId, parentId);
      }
    } else if (tName === "IFCRELCONTAINEDINSPATIALSTRUCTURE") {
      const spatialId = refVal(p[5]);
      if (spatialId === null) continue;
      for (const el of listVal(p[4])) {
        const eid = refVal(el);
        if (eid !== null) elemToSpatial.set(eid, spatialId);
      }
    } else if (tName === "IFCRELDEFINESBYPROPERTIES") {
      const psetId = refVal(p[5]);
      const pset = psetId !== null ? propertySetsById.get(psetId) : undefined;
      if (!pset) continue;
      for (const rel of listVal(p[4])) {
        const oid = refVal(rel);
        if (oid === null) continue;
        const arr = objToPsets.get(oid) ?? [];
        arr.push(pset);
        objToPsets.set(oid, arr);
      }
    }
  }

  for (const [id, node] of spatialById) {
    const psets = objToPsets.get(id);
    if (psets) node.propertySets.push(...psets);
    const parentId = childToParent.get(id);
    const parent = parentId !== null && parentId !== undefined ? spatialById.get(parentId) : undefined;
    if (parent && parent.id !== node.id) {
      parent.children.push(node);
    }
  }

  const elements = new Map<number, IfcElementInfo>();
  for (const inst of file.instances.values()) {
    const tName = typeOf(inst);
    if (SPATIAL_TYPES.has(tName)) continue;
    if (!tName.startsWith("IFC") || tName.startsWith("IFCREL") || tName.startsWith("IFCPROPERTY")) continue;
    const p = paramsOf(inst);
    const hasSpatial = elemToSpatial.has(inst.id);
    const hasPsets = objToPsets.has(inst.id);
    const hasShape = refVal(p[6]) !== null;
    if (!hasSpatial && !hasPsets && !hasShape) continue;

    const spatialId = elemToSpatial.get(inst.id) ?? null;
    if (spatialId !== null) {
      spatialById.get(spatialId)?.elementIds.push(inst.id);
    }

    elements.set(inst.id, {
      id: inst.id,
      ifcType: tName,
      globalId: strVal(p[0]),
      name: strVal(p[2]) || `#${inst.id}`,
      tag: strVal(p[7]),
      parentSpatialId: spatialId,
      propertySets: objToPsets.get(inst.id) ?? [],
    });
  }

  const roots = [...spatialById.values()].filter((n) => !childToParent.has(n.id));
  let totalProperties = 0;
  for (const ps of propertySetsById.values()) totalProperties += ps.properties.length;

  return {
    schema,
    roots,
    elements,
    spatialById,
    totalPropertySets: propertySetsById.size,
    totalProperties,
  };
}
