import type { ElementModel } from "../element/model";
import type { Bcf3Topic } from "../io/bcf3";
import { formatGridCsv } from "./dataLinkAndQa";

/**
 * buildingSMART IDS 1.0 (Information Delivery Specification) XML parser,
 * starter generator, BIM compliance auditor, BCF 3.0 exporter & Sequence grid
 * publisher (`IDSCHECK` / `IFCAUDIT`).
 */

export type IdsPresetId = "commercial_core" | "fire_life_safety" | "cobie_handover";

export interface IdsValueConstraint {
  readonly simpleValue?: string;
  readonly enumeration?: readonly string[];
  readonly pattern?: string;
  readonly minInclusive?: number;
  readonly maxInclusive?: number;
}

export interface IdsFacet {
  readonly kind: "entity" | "attribute" | "property" | "classification" | "material" | "partOf";
  readonly name?: string;
  readonly propertySet?: string;
  readonly baseName?: string;
  readonly system?: string;
  readonly value?: IdsValueConstraint;
}

export interface IdsSpecification {
  readonly name: string;
  readonly ifcVersion: string;
  readonly applicability: readonly IdsFacet[];
  readonly requirements: readonly IdsFacet[];
}

export interface IdsFinding {
  readonly specName: string;
  readonly elementId: string;
  readonly ifcEntity: string;
  readonly facetKind: IdsFacet["kind"];
  readonly field: string;
  readonly status: "fail";
  readonly detail: string;
}

export interface IdsValidationReport {
  readonly passed: boolean;
  readonly specsChecked: number;
  readonly specsPassed: number;
  readonly elementsChecked: number;
  readonly failureCount: number;
  readonly findings: readonly IdsFinding[];
}

const CATEGORY_TO_IFC: Readonly<Record<string, string>> = {
  wall: "IFCWALL",
  door: "IFCDOOR",
  window: "IFCWINDOW",
  opening: "IFCOPENINGELEMENT",
  floor: "IFCSLAB",
  roof: "IFCROOF",
  ceiling: "IFCCOVERING",
  room: "IFCSPACE",
  stair: "IFCSTAIR",
  ramp: "IFCRAMP",
  railing: "IFCRAILING",
  curtainWall: "IFCCURTAINWALL",
  column: "IFCCOLUMN",
  beam: "IFCBEAM",
  brace: "IFCMEMBER",
  foundation: "IFCFOOTING",
  component: "IFCBUILDINGELEMENTPROXY",
  mass: "IFCBUILDINGELEMENTPROXY",
};

/** Generate valid buildingSMART IDS 1.0 XML starter specifications. */
export function starterIdsXml(preset: IdsPresetId = "commercial_core"): string {
  if (preset === "fire_life_safety") {
    return `<?xml version="1.0" encoding="UTF-8"?>
<ids:ids xmlns:ids="http://standards.buildingsmart.org/IDS" xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <ids:info>
    <ids:title>FireLifeSafety-IDS-1.0</ids:title>
  </ids:info>
  <ids:specifications>
    <ids:specification name="FireDoorsRequireRating" ifcVersion="IFC4">
      <ids:applicability>
        <ids:entity><ids:name><ids:simpleValue>IFCDOOR</ids:simpleValue></ids:name></ids:entity>
      </ids:applicability>
      <ids:requirements>
        <ids:property dataType="IFCLABEL">
          <ids:propertySet><ids:simpleValue>Pset_DoorCommon</ids:simpleValue></ids:propertySet>
          <ids:baseName><ids:simpleValue>fireRating</ids:simpleValue></ids:baseName>
        </ids:property>
      </ids:requirements>
    </ids:specification>
    <ids:specification name="WallsRequireFireRating" ifcVersion="IFC4">
      <ids:applicability>
        <ids:entity><ids:name><ids:simpleValue>IFCWALL</ids:simpleValue></ids:name></ids:entity>
      </ids:applicability>
      <ids:requirements>
        <ids:property dataType="IFCLABEL">
          <ids:propertySet><ids:simpleValue>Pset_WallCommon</ids:simpleValue></ids:propertySet>
          <ids:baseName><ids:simpleValue>fireRating</ids:simpleValue></ids:baseName>
        </ids:property>
      </ids:requirements>
    </ids:specification>
  </ids:specifications>
</ids:ids>
`;
  }

  if (preset === "cobie_handover") {
    return `<?xml version="1.0" encoding="UTF-8"?>
<ids:ids xmlns:ids="http://standards.buildingsmart.org/IDS" xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <ids:info>
    <ids:title>COBieHandover-IDS-1.0</ids:title>
  </ids:info>
  <ids:specifications>
    <ids:specification name="SpacesRequireNameAndNumber" ifcVersion="IFC4">
      <ids:applicability>
        <ids:entity><ids:name><ids:simpleValue>IFCSPACE</ids:simpleValue></ids:name></ids:entity>
      </ids:applicability>
      <ids:requirements>
        <ids:attribute><ids:name><ids:simpleValue>name</ids:simpleValue></ids:name></ids:attribute>
        <ids:attribute><ids:name><ids:simpleValue>number</ids:simpleValue></ids:name></ids:attribute>
      </ids:requirements>
    </ids:specification>
    <ids:specification name="DoorsRequireMarkAndHardware" ifcVersion="IFC4">
      <ids:applicability>
        <ids:entity><ids:name><ids:simpleValue>IFCDOOR</ids:simpleValue></ids:name></ids:entity>
      </ids:applicability>
      <ids:requirements>
        <ids:attribute><ids:name><ids:simpleValue>mark</ids:simpleValue></ids:name></ids:attribute>
        <ids:property dataType="IFCLABEL">
          <ids:propertySet><ids:simpleValue>Pset_DoorCommon</ids:simpleValue></ids:propertySet>
          <ids:baseName><ids:simpleValue>hardwareSet</ids:simpleValue></ids:baseName>
        </ids:property>
      </ids:requirements>
    </ids:specification>
  </ids:specifications>
</ids:ids>
`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<ids:ids xmlns:ids="http://standards.buildingsmart.org/IDS" xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <ids:info>
    <ids:title>CommercialCore-IDS-1.0</ids:title>
  </ids:info>
  <ids:specifications>
    <ids:specification name="SpacesRequireNumber" ifcVersion="IFC4">
      <ids:applicability>
        <ids:entity><ids:name><ids:simpleValue>IFCSPACE</ids:simpleValue></ids:name></ids:entity>
      </ids:applicability>
      <ids:requirements>
        <ids:attribute><ids:name><ids:simpleValue>number</ids:simpleValue></ids:name></ids:attribute>
      </ids:requirements>
    </ids:specification>
    <ids:specification name="DoorsRequireMark" ifcVersion="IFC4">
      <ids:applicability>
        <ids:entity><ids:name><ids:simpleValue>IFCDOOR</ids:simpleValue></ids:name></ids:entity>
      </ids:applicability>
      <ids:requirements>
        <ids:attribute><ids:name><ids:simpleValue>mark</ids:simpleValue></ids:name></ids:attribute>
      </ids:requirements>
    </ids:specification>
    <ids:specification name="WallsRequireThickness" ifcVersion="IFC4">
      <ids:applicability>
        <ids:entity><ids:name><ids:simpleValue>IFCWALL</ids:simpleValue></ids:name></ids:entity>
      </ids:applicability>
      <ids:requirements>
        <ids:property dataType="IFCPOSITIVELENGTHMEASURE">
          <ids:propertySet><ids:simpleValue>Pset_WallCommon</ids:simpleValue></ids:propertySet>
          <ids:baseName><ids:simpleValue>thickness</ids:simpleValue></ids:baseName>
          <ids:value>
            <xs:restriction base="xs:double">
              <xs:minInclusive value="50"/>
            </xs:restriction>
          </ids:value>
        </ids:property>
      </ids:requirements>
    </ids:specification>
  </ids:specifications>
</ids:ids>
`;
}

function extractTagContent(block: string, tagName: string): string | null {
  const re = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}>`, "i");
  const m = re.exec(block);
  return m ? m[1]!.trim() : null;
}

function extractSimpleOrRestriction(block: string): IdsValueConstraint | undefined {
  const simple = extractTagContent(block, "simpleValue");
  if (simple !== null) return { simpleValue: simple };

  const enums: string[] = [];
  const enumRe = /<(?:[a-zA-Z0-9_-]+:)?enumeration\b[^>]*value="([^"]+)"/gi;
  let em: RegExpExecArray | null;
  while ((em = enumRe.exec(block))) enums.push(em[1]!);

  const patM = /<(?:[a-zA-Z0-9_-]+:)?pattern\b[^>]*value="([^"]+)"/i.exec(block);
  const minM = /<(?:[a-zA-Z0-9_-]+:)?minInclusive\b[^>]*value="([^"]+)"/i.exec(block);
  const maxM = /<(?:[a-zA-Z0-9_-]+:)?maxInclusive\b[^>]*value="([^"]+)"/i.exec(block);

  if (enums.length > 0 || patM || minM || maxM) {
    return {
      ...(enums.length > 0 ? { enumeration: enums } : {}),
      ...(patM ? { pattern: patM[1]! } : {}),
      ...(minM && Number.isFinite(Number(minM[1])) ? { minInclusive: Number(minM[1]) } : {}),
      ...(maxM && Number.isFinite(Number(maxM[1])) ? { maxInclusive: Number(maxM[1]) } : {}),
    };
  }
  return undefined;
}

function parseFacetBlock(block: string): IdsFacet[] {
  const facets: IdsFacet[] = [];
  const facetRe = /<(?:[a-zA-Z0-9_-]+:)?(entity|attribute|property|classification|material|partOf)\b([^>]*)>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = facetRe.exec(block))) {
    const kind = m[1]! as IdsFacet["kind"];
    const inner = m[3]!;
    if (kind === "entity") {
      const nameBlock = extractTagContent(inner, "name") ?? inner;
      const val = extractSimpleOrRestriction(nameBlock);
      facets.push({ kind, name: val?.simpleValue?.toUpperCase(), value: val });
    } else if (kind === "attribute") {
      const nameBlock = extractTagContent(inner, "name") ?? "";
      const valBlock = extractTagContent(inner, "value");
      const nameVal = extractSimpleOrRestriction(nameBlock);
      facets.push({
        kind,
        name: nameVal?.simpleValue,
        value: valBlock ? extractSimpleOrRestriction(valBlock) : undefined,
      });
    } else if (kind === "property") {
      const psetBlock = extractTagContent(inner, "propertySet") ?? "";
      const baseBlock = extractTagContent(inner, "baseName") ?? "";
      const valBlock = extractTagContent(inner, "value");
      facets.push({
        kind,
        propertySet: extractSimpleOrRestriction(psetBlock)?.simpleValue,
        baseName: extractSimpleOrRestriction(baseBlock)?.simpleValue,
        value: valBlock ? extractSimpleOrRestriction(valBlock) : undefined,
      });
    } else if (kind === "classification") {
      const sysBlock = extractTagContent(inner, "system") ?? "";
      const valBlock = extractTagContent(inner, "value");
      facets.push({
        kind,
        system: extractSimpleOrRestriction(sysBlock)?.simpleValue,
        value: valBlock ? extractSimpleOrRestriction(valBlock) : undefined,
      });
    } else if (kind === "material") {
      const valBlock = extractTagContent(inner, "value") ?? inner;
      facets.push({ kind, value: extractSimpleOrRestriction(valBlock) });
    } else if (kind === "partOf") {
      const entAttr = /entity="([^"]+)"/i.exec(m[2]!);
      facets.push({ kind, name: entAttr ? entAttr[1]!.toUpperCase() : "IFCBUILDINGSTOREY" });
    }
  }
  return facets;
}

/** Parse a buildingSMART IDS 1.0 XML document into structured specifications. */
export function parseIdsXml(xml: string): IdsSpecification[] {
  const specs: IdsSpecification[] = [];
  const specRe = /<(?:[a-zA-Z0-9_-]+:)?specification\b([^>]*)>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?specification>/gi;
  let m: RegExpExecArray | null;
  while ((m = specRe.exec(xml))) {
    const attrs = m[1]!;
    const inner = m[2]!;
    const nameM = /name="([^"]+)"/i.exec(attrs);
    const verM = /ifcVersion="([^"]+)"/i.exec(attrs);
    const appBlock = extractTagContent(inner, "applicability") ?? "";
    const reqBlock = extractTagContent(inner, "requirements") ?? "";
    specs.push({
      name: nameM ? nameM[1]! : "UnnamedSpec",
      ifcVersion: verM ? verM[1]! : "IFC4",
      applicability: parseFacetBlock(appBlock),
      requirements: parseFacetBlock(reqBlock),
    });
  }
  return specs;
}

function matchesConstraint(raw: unknown, c?: IdsValueConstraint): boolean {
  const str = raw === undefined || raw === null ? "" : String(raw).trim();
  if (!c) return str.length > 0;
  if (c.simpleValue !== undefined) {
    return str.toLowerCase() === c.simpleValue.trim().toLowerCase();
  }
  if (c.enumeration && c.enumeration.length > 0) {
    return c.enumeration.some((v) => v.trim().toLowerCase() === str.toLowerCase());
  }
  if (c.pattern) {
    try {
      return new RegExp(c.pattern).test(str);
    } catch {
      return false;
    }
  }
  const num = Number(str);
  if (c.minInclusive !== undefined && (!Number.isFinite(num) || num < c.minInclusive)) return false;
  if (c.maxInclusive !== undefined && (!Number.isFinite(num) || num > c.maxInclusive)) return false;
  return str.length > 0;
}

function readElementField(model: ElementModel, elId: string, fieldName: string): unknown {
  const el = model.element(elId);
  if (!el) return undefined;
  const ty = model.type(el.typeId);
  const direct = el.parameters[fieldName] ?? ty?.values[fieldName];
  if (direct !== undefined) return direct;
  const lower = fieldName.toLowerCase();
  for (const [k, v] of Object.entries(el.parameters)) {
    if (k.toLowerCase() === lower) return v;
  }
  if (ty) {
    for (const [k, v] of Object.entries(ty.values)) {
      if (k.toLowerCase() === lower) return v;
    }
  }
  if (lower === "name") return ty?.name;
  return undefined;
}

/** Validate a BIM `ElementModel` against parsed IDS 1.0 specifications. */
export function validateBimAgainstIds(
  model: ElementModel,
  specs: readonly IdsSpecification[],
): IdsValidationReport {
  const findings: IdsFinding[] = [];
  let specsPassed = 0;
  let elementsChecked = 0;

  for (const spec of specs) {
    let specFailed = false;
    for (const el of model.elements()) {
      const ifcEntity = CATEGORY_TO_IFC[el.category] ?? "IFCBUILDINGELEMENTPROXY";

      // Check applicability
      const applicable = spec.applicability.every((f) => {
        if (f.kind === "entity") {
          return !f.name || f.name === ifcEntity;
        }
        if (f.kind === "attribute" && f.name) {
          return matchesConstraint(readElementField(model, el.id, f.name), f.value);
        }
        if (f.kind === "property" && f.baseName) {
          return matchesConstraint(readElementField(model, el.id, f.baseName), f.value);
        }
        return true;
      });

      if (!applicable) continue;
      elementsChecked++;

      // Check requirements
      for (const req of spec.requirements) {
        let ok = true;
        let field = req.baseName ?? req.name ?? req.system ?? req.kind;
        let detail = "ids-requirement-failed";

        if (req.kind === "attribute" && req.name) {
          const val = readElementField(model, el.id, req.name);
          ok = matchesConstraint(val, req.value);
          detail = "missing-attribute-" + req.name;
        } else if (req.kind === "property" && req.baseName) {
          const val = readElementField(model, el.id, req.baseName);
          ok = matchesConstraint(val, req.value);
          detail = "missing-property-" + req.baseName;
        } else if (req.kind === "material") {
          const val = readElementField(model, el.id, "material") ?? readElementField(model, el.id, "finish");
          ok = matchesConstraint(val, req.value);
          field = "material";
          detail = "missing-material";
        } else if (req.kind === "classification") {
          const val = readElementField(model, el.id, "classification") ?? readElementField(model, el.id, "specItemId");
          ok = matchesConstraint(val, req.value);
          field = req.system ?? "classification";
          detail = "missing-classification";
        } else if (req.kind === "partOf") {
          ok = Boolean(el.level);
          field = "partOf";
          detail = "missing-level-host";
        }

        if (!ok) {
          specFailed = true;
          findings.push({
            specName: spec.name,
            elementId: el.id,
            ifcEntity,
            facetKind: req.kind,
            field,
            status: "fail",
            detail,
          });
        }
      }
    }
    if (!specFailed) specsPassed++;
  }

  return {
    passed: findings.length === 0,
    specsChecked: specs.length,
    specsPassed,
    elementsChecked,
    failureCount: findings.length,
    findings,
  };
}

/** Export IDS compliance failures as a BCF 3.0 JSON document. */
export function exportIdsFindingsToBcf3(
  report: IdsValidationReport,
  projectName = "Amalgative",
): string {
  const now = new Date().toISOString();
  const topics: Bcf3Topic[] = report.findings.map((f, idx) => ({
    guid: "bcf-ids-" + f.elementId + "-" + String(idx),
    topic_type: "Issue",
    topic_status: "Open",
    title: f.specName,
    description: f.ifcEntity + ":" + f.field + ":" + f.detail,
    priority: "Critical",
    creation_date: now,
    viewpoints: [
      {
        guid: "vp-ids-" + String(idx),
        perspective_camera: {
          camera_view_point: { x: 2500, y: -2500, z: 1800 },
          camera_direction: { x: -0.62, y: 0.62, z: -0.45 },
          camera_up_vector: { x: 0, y: 0, z: 1 },
          field_of_view: 60,
        },
        components: { selection: [{ ifc_guid: f.elementId }] },
      },
    ],
  }));

  return JSON.stringify(
    { format: "bcf", version: "3.0", project: projectName, topics },
    null,
    2,
  );
}

/** Build a 2D findings grid for CSV export or Amalgative Sequence push. */
export function formatIdsFindingsGrid(report: IdsValidationReport): string[][] {
  return [
    ["specName", "elementId", "ifcEntity", "facetKind", "field", "status", "detail"],
    ...report.findings.map((f) => [
      f.specName,
      f.elementId,
      f.ifcEntity,
      f.facetKind,
      f.field,
      f.status,
      f.detail,
    ]),
  ];
}

export function formatIdsFindingsCsv(report: IdsValidationReport): string {
  return formatGridCsv(formatIdsFindingsGrid(report));
}
