/**
 * Spec-to-Material / Layer / Element Type seam, Live Keynotes,
 * CSI-Grouped Quantity Takeoffs, Spec Manifest generation & Spec Audit.
 */

import type { Point } from "../../engine/geometry/vec";
import { makeLine, makePolyline, makeText, type Entity } from "../../engine/scene/entity";
import { t } from "../../i18n/t";
import {
  AMSPEC_MANIFEST_FORMAT,
  AMSPEC_SCHEMA_VERSION,
  type SpecItem,
  type SpecManifest,
  type SpecManifestAssigned,
  type SpecManifestOrphan,
  type SpecManifestUnassignedMaterial,
  type SpecManifestUnassignedType,
} from "../io/amspec";
import { divisionTitle } from "../io/csiStarter";
import type { Element } from "./element";
import type { ElementModel } from "./model";
import { wallQuantities } from "./quantity";
import { LAYERS_PARAMETER, readLayers, writeLayers } from "./wallType";

export const SPEC_ITEM_PARAMETER = "specItemId";

export type SpecAuditKind =
  | "orphanedRef"
  | "unassignedType"
  | "unassignedMaterial"
  | "unusedSpec";

export interface SpecAuditFinding {
  readonly id: string;
  readonly kind: SpecAuditKind;
  readonly severity: "error" | "warning";
  readonly message: string;
  readonly elementIds: readonly string[];
  readonly typeId?: string;
  readonly specItemId?: string;
}

export interface SpecAuditReport {
  readonly findings: readonly SpecAuditFinding[];
  readonly manifest: SpecManifest;
}

export interface SpecTakeoffItem {
  readonly specItemId: string;
  readonly code: string;
  readonly title: string;
  readonly elementCount: number;
  readonly totalLengthM: number;
  readonly totalAreaM2: number;
  readonly totalVolumeM3: number;
}

export interface SpecTakeoffDivision {
  readonly division: string;
  readonly title: string;
  readonly items: readonly SpecTakeoffItem[];
}

export interface SpecTakeoffSummary {
  readonly divisions: readonly SpecTakeoffDivision[];
  readonly unassignedCount: number;
}

/** Resolve the linked SpecItem for `element` (instance -> type -> first linked wall layer). */
export function resolveElementSpecItem(
  model: ElementModel,
  element: Element,
): SpecItem | null {
  const spec = model.spec();
  if (!spec) return null;

  const instId = element.parameters[SPEC_ITEM_PARAMETER];
  if (typeof instId === "string" && instId.trim()) {
    const found = spec.items.find((i) => i.id === instId.trim());
    if (found) return found;
  }

  const type = model.type(element.typeId);
  const typeId = type?.values[SPEC_ITEM_PARAMETER];
  if (typeof typeId === "string" && typeId.trim()) {
    const found = spec.items.find((i) => i.id === typeId.trim());
    if (found) return found;
  }

  if (type && LAYERS_PARAMETER in type.values) {
    const { layers } = readLayers(type.values[LAYERS_PARAMETER]);
    for (const layer of layers) {
      if (layer.specItemId) {
        const found = spec.items.find((i) => i.id === layer.specItemId);
        if (found) return found;
      }
    }
  }
  return null;
}

/** Return the short keynote callout string for `element`, or `""` when unlinked. */
export function resolveElementKeynote(model: ElementModel, element: Element): string {
  const item = resolveElementSpecItem(model, element);
  if (!item) return "";
  return item.keynote.trim() || `${item.code} ${item.title}`;
}

/** Assign (or clear with `null`) `specItemId` on an ElementType. */
export function assignSpecToType(
  model: ElementModel,
  typeId: string,
  specItemId: string | null,
): boolean {
  const ty = model.type(typeId);
  if (!ty) return false;
  if (specItemId) {
    ty.values = { ...ty.values, [SPEC_ITEM_PARAMETER]: specItemId };
  } else {
    const next = { ...ty.values };
    delete next[SPEC_ITEM_PARAMETER];
    ty.values = next;
  }
  return true;
}

/** Assign (or clear with `null`) `specItemId` on one layer inside an ElementType's `layers` stack. */
export function assignSpecToWallLayer(
  model: ElementModel,
  typeId: string,
  layerIndex: number,
  specItemId: string | null,
): boolean {
  const ty = model.type(typeId);
  if (!ty || !(LAYERS_PARAMETER in ty.values)) return false;
  const { layers } = readLayers(ty.values[LAYERS_PARAMETER]);
  if (layerIndex < 0 || layerIndex >= layers.length) return false;
  const nextLayers = layers.map((layer, idx) => {
    if (idx !== layerIndex) return layer;
    if (specItemId) return { ...layer, specItemId };
    const { specItemId: _removed, ...rest } = layer;
    return rest;
  });
  ty.values = { ...ty.values, [LAYERS_PARAMETER]: writeLayers(nextLayers) };
  return true;
}

/** Group placed BIM element quantities by CSI Division and linked SpecItem. */
export function buildSpecTakeoff(model: ElementModel): SpecTakeoffSummary {
  const itemBuckets = new Map<
    string,
    {
      specItemId: string;
      division: string;
      code: string;
      title: string;
      elementCount: number;
      totalLengthM: number;
      totalAreaM2: number;
      totalVolumeM3: number;
    }
  >();
  let unassignedCount = 0;

  for (const el of model.elements()) {
    const item = resolveElementSpecItem(model, el);
    if (!item) {
      unassignedCount++;
      continue;
    }
    let bucket = itemBuckets.get(item.id);
    if (!bucket) {
      bucket = {
        specItemId: item.id,
        division: item.division,
        code: item.code,
        title: item.title,
        elementCount: 0,
        totalLengthM: 0,
        totalAreaM2: 0,
        totalVolumeM3: 0,
      };
      itemBuckets.set(item.id, bucket);
    }
    bucket.elementCount++;
    if (el.category === "wall") {
      for (const q of wallQuantities(model, el, "centreLine")) {
        bucket.totalLengthM += q.length / 1e3;
        bucket.totalAreaM2 += q.area / 1e6;
        bucket.totalVolumeM3 += q.volume / 1e9;
      }
    }
  }

  const byDiv = new Map<string, SpecTakeoffItem[]>();
  for (const row of itemBuckets.values()) {
    const list = byDiv.get(row.division) ?? [];
    list.push({
      specItemId: row.specItemId,
      code: row.code,
      title: row.title,
      elementCount: row.elementCount,
      totalLengthM: Number(row.totalLengthM.toFixed(3)),
      totalAreaM2: Number(row.totalAreaM2.toFixed(3)),
      totalVolumeM3: Number(row.totalVolumeM3.toFixed(3)),
    });
    byDiv.set(row.division, list);
  }

  const divisions: SpecTakeoffDivision[] = [...byDiv.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([division, items]) => ({
      division,
      title: divisionTitle(division),
      items: items.sort((a, b) => a.code.localeCompare(b.code)),
    }));

  return { divisions, unassignedCount };
}

/** Serialize CSI takeoff summary into deterministic CSV text. */
export function formatSpecTakeoffCsv(summary: SpecTakeoffSummary): string {
  const lines: string[] = [t("bim.spec.takeoffCsvHeader")];
  for (const div of summary.divisions) {
    for (const item of div.items) {
      lines.push(
        [
          div.division + " - " + div.title,
          item.code,
          item.title,
          String(item.elementCount),
          item.totalLengthM.toFixed(3),
          item.totalAreaM2.toFixed(3),
          item.totalVolumeM3.toFixed(3),
        ]
          .map((cell) => `"${cell.replace(/"/g, '""')}"`)
          .join(","),
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

/** Audit `.ambd` types, wall layers, and `.amspec` items; emit findings + portable SpecManifest. */
export function auditModelSpecs(model: ElementModel): SpecAuditReport {
  const spec = model.spec();
  const specById = new Map<string, SpecItem>();
  if (spec) {
    for (const item of spec.items) specById.set(item.id, item);
  }

  const elementsByType = new Map<string, Element[]>();
  for (const el of model.elements()) {
    const arr = elementsByType.get(el.typeId) ?? [];
    arr.push(el);
    elementsByType.set(el.typeId, arr);
  }

  const assignedMap = new Map<
    string,
    { item: SpecItem; typeIds: Set<string>; materials: Set<string>; elementCount: number }
  >();
  const unassignedTypes: SpecManifestUnassignedType[] = [];
  const unassignedMatMap = new Map<string, Set<string>>();
  const orphanedRefs: SpecManifestOrphan[] = [];
  const findings: SpecAuditFinding[] = [];
  const usedSpecIds = new Set<string>();

  const recordAssigned = (
    specId: string,
    typeId: string,
    materialName: string | null,
    count: number,
  ): boolean => {
    const item = specById.get(specId);
    if (!item || item.status !== "active") return false;
    usedSpecIds.add(specId);
    let entry = assignedMap.get(specId);
    if (!entry) {
      entry = { item, typeIds: new Set(), materials: new Set(), elementCount: 0 };
      assignedMap.set(specId, entry);
    }
    if (!entry.typeIds.has(typeId)) {
      entry.typeIds.add(typeId);
      entry.elementCount += count;
    }
    if (materialName) entry.materials.add(materialName);
    return true;
  };

  for (const ty of model.types()) {
    const placed = elementsByType.get(ty.id) ?? [];
    const elIds = placed.map((e) => e.id);
    const typeSpecIdRaw = ty.values[SPEC_ITEM_PARAMETER];
    const typeSpecId = typeof typeSpecIdRaw === "string" && typeSpecIdRaw.trim() ? typeSpecIdRaw.trim() : null;

    let typeLinked = false;
    if (typeSpecId) {
      if (recordAssigned(typeSpecId, ty.id, null, placed.length)) {
        typeLinked = true;
      } else {
        orphanedRefs.push({
          specItemId: typeSpecId,
          targetKind: "type",
          typeId: ty.id,
          label: ty.name,
        });
        findings.push({
          id: `orphan:type:${ty.id}:${typeSpecId}`,
          kind: "orphanedRef",
          severity: "error",
          message: t("bim.spec.audit.orphanedType", { typeName: ty.name, specId: typeSpecId }),
          elementIds: elIds,
          typeId: ty.id,
          specItemId: typeSpecId,
        });
      }
    }

    if (LAYERS_PARAMETER in ty.values) {
      const { layers } = readLayers(ty.values[LAYERS_PARAMETER]);
      for (const layer of layers) {
        if (layer.specItemId) {
          if (recordAssigned(layer.specItemId, ty.id, layer.material, placed.length)) {
            typeLinked = true;
          } else {
            orphanedRefs.push({
              specItemId: layer.specItemId,
              targetKind: "layer",
              typeId: ty.id,
              label: ty.name + " / " + layer.material,
            });
            findings.push({
              id: `orphan:layer:${ty.id}:${layer.material}:${layer.specItemId}`,
              kind: "orphanedRef",
              severity: "error",
              message: t("bim.spec.audit.orphanedLayer", {
                typeName: ty.name,
                material: layer.material,
                specId: layer.specItemId,
              }),
              elementIds: elIds,
              typeId: ty.id,
              specItemId: layer.specItemId,
            });
          }
        } else if (!typeSpecId && placed.length > 0) {
          const mats = unassignedMatMap.get(layer.material) ?? new Set<string>();
          mats.add(ty.id);
          unassignedMatMap.set(layer.material, mats);
        }
      }
    }

    if (!typeLinked && placed.length > 0) {
      unassignedTypes.push({
        typeId: ty.id,
        name: ty.name,
        category: ty.category,
        elementCount: placed.length,
      });
      findings.push({
        id: `unassigned:type:${ty.id}`,
        kind: "unassignedType",
        severity: "warning",
        message: t("bim.spec.audit.unassignedType", {
          typeName: ty.name,
          count: String(placed.length),
        }),
        elementIds: elIds,
        typeId: ty.id,
      });
    }
  }

  const unassignedMaterials: SpecManifestUnassignedMaterial[] = [...unassignedMatMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([material, typeIds]) => {
      const ids = [...typeIds].sort();
      findings.push({
        id: `unassigned:mat:${material}`,
        kind: "unassignedMaterial",
        severity: "warning",
        message: t("bim.spec.audit.unassignedMaterial", { material }),
        elementIds: [],
      });
      return { material, typeIds: ids };
    });

  const unusedSpecIds: string[] = [];
  if (spec) {
    for (const item of spec.items) {
      if (item.status === "active" && !usedSpecIds.has(item.id)) {
        unusedSpecIds.push(item.id);
        findings.push({
          id: `unused:spec:${item.id}`,
          kind: "unusedSpec",
          severity: "warning",
          message: t("bim.spec.audit.unusedSpec", { code: item.code, title: item.title }),
          elementIds: [],
          specItemId: item.id,
        });
      }
    }
  }

  const assigned: SpecManifestAssigned[] = [...assignedMap.values()]
    .sort((a, b) => a.item.code.localeCompare(b.item.code))
    .map((entry) => ({
      specItemId: entry.item.id,
      code: entry.item.code,
      title: entry.item.title,
      typeIds: [...entry.typeIds].sort(),
      materials: [...entry.materials].sort(),
      elementCount: entry.elementCount,
    }));

  const manifest: SpecManifest = {
    format: AMSPEC_MANIFEST_FORMAT,
    schemaVersion: AMSPEC_SCHEMA_VERSION,
    project: { name: model.project.name, number: model.project.number },
    assigned,
    unassignedTypes: unassignedTypes.sort((a, b) => a.typeId.localeCompare(b.typeId)),
    unassignedMaterials,
    orphanedRefs,
    unusedSpecIds,
  };

  return { findings, manifest };
}

export const KEYNOTE_LEGEND_GENERATED_BY = "element:keynote-legend";

/**
 * Emit a framed Keynote Schedule legend on the drawing listing every active
 * CSI specification item assigned in `model`, sorted by section code.
 */
export function emitKeynoteLegendEntities(
  model: ElementModel,
  origin: Point,
  scale = 50,
): { entities: Entity[]; itemCount: number } {
  const { manifest } = auditModelSpecs(model);
  const spec = model.spec();
  const byId = new Map<string, SpecItem>((spec?.items ?? []).map((i) => [i.id, i]));
  const rows = manifest.assigned
    .map((a) => byId.get(a.specItemId))
    .filter((i): i is SpecItem => i !== undefined)
    .sort((a, b) => a.code.localeCompare(b.code));

  if (rows.length === 0) return { entities: [], itemCount: 0 };

  const factor = Math.max(10, scale) / 50;
  const textH = 115 * factor;
  const rowH = 340 * factor;
  const codeColW = 1450 * factor;
  const descColW = 3900 * factor;
  const totalW = codeColW + descColW;
  const headerH = 400 * factor;
  const totalH = headerH + rows.length * rowH;

  const x0 = origin.x;
  const y0 = origin.y;
  const yBottom = y0 - totalH;
  const entities: Entity[] = [];

  const frame = makePolyline(
    "bim-kn-leg:frame",
    [
      { x: x0, y: y0, bulge: 0 },
      { x: x0 + totalW, y: y0, bulge: 0 },
      { x: x0 + totalW, y: yBottom, bulge: 0 },
      { x: x0, y: yBottom, bulge: 0 },
    ],
    true,
    "0",
  );
  entities.push({ ...frame, generatedBy: KEYNOTE_LEGEND_GENERATED_BY });

  entities.push({
    ...makeLine(
      "bim-kn-leg:hdr-line",
      { x: x0, y: y0 - headerH },
      { x: x0 + totalW, y: y0 - headerH },
      "0",
    ),
    generatedBy: KEYNOTE_LEGEND_GENERATED_BY,
  });

  entities.push({
    ...makeLine(
      "bim-kn-leg:col-sep",
      { x: x0 + codeColW, y: y0 - headerH },
      { x: x0 + codeColW, y: yBottom },
      "0",
    ),
    generatedBy: KEYNOTE_LEGEND_GENERATED_BY,
  });

  entities.push({
    ...makeText(
      "bim-kn-leg:hdr-txt",
      { x: x0 + 160 * factor, y: y0 - headerH * 0.62 },
      "KEYNOTES",
      textH * 1.15,
      "0",
    ),
    generatedBy: KEYNOTE_LEGEND_GENERATED_BY,
  });

  rows.forEach((item, idx) => {
    const rowTop = y0 - headerH - idx * rowH;
    const textY = rowTop - rowH * 0.62;
    if (idx > 0) {
      entities.push({
        ...makeLine(
          `bim-kn-leg:sep-${idx}`,
          { x: x0, y: rowTop },
          { x: x0 + totalW, y: rowTop },
          "0",
        ),
        generatedBy: KEYNOTE_LEGEND_GENERATED_BY,
      });
    }
    entities.push({
      ...makeText(`bim-kn-leg:code-${idx}`, { x: x0 + 160 * factor, y: textY }, item.code, textH, "0"),
      generatedBy: KEYNOTE_LEGEND_GENERATED_BY,
    });
    entities.push({
      ...makeText(
        `bim-kn-leg:note-${idx}`,
        { x: x0 + codeColW + 160 * factor, y: textY },
        item.keynote || item.title,
        textH,
        "0",
      ),
      generatedBy: KEYNOTE_LEGEND_GENERATED_BY,
    });
  });

  return { entities, itemCount: rows.length };
}
