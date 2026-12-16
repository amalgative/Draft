import type { Command, History } from "../engine/commands/history";
import { t } from "../i18n/t";
import type { BlockDefinition } from "../engine/scene/block";
import type { DimStyle } from "../engine/scene/dimStyle";
import type { Drawing } from "../engine/scene/drawing";
import type { Entity } from "../engine/scene/entity";
import type { Layer } from "../engine/scene/layer";
import { cloneMaterial, type Material } from "../engine/scene/material";
import type { TableStyle } from "../engine/scene/tableStyle";
import type { TextStyle } from "../engine/scene/textStyle";

export type DesignCenterKind =
  | "blocks"
  | "layers"
  | "textStyles"
  | "dimStyles"
  | "tableStyles"
  | "materials"
  | "layouts";

export const DESIGN_CENTER_KINDS: readonly DesignCenterKind[] = [
  "blocks",
  "layers",
  "textStyles",
  "dimStyles",
  "tableStyles",
  "materials",
  "layouts",
] as const;

export interface DesignCenterItem {
  readonly id: string;
  readonly name: string;
  readonly detail: string;
}

export interface DesignCenterImportResult {
  readonly imported: boolean;
  readonly name: string;
  readonly reason?: string;
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function formatNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/** Enumerate shareable named definitions inside a drawing for a given category. */
export function listDesignCenterItems(
  source: Drawing,
  kind: DesignCenterKind,
): DesignCenterItem[] {
  switch (kind) {
    case "blocks":
      return source.blocks().map((b) => ({
        id: b.id,
        name: b.name,
        detail: `${b.entities.length} objects`,
      }));
    case "layers":
      return source.layers().map((l) => ({
        id: l.id,
        name: l.name,
        detail: `${l.color}`,
      }));
    case "textStyles":
      return source.textStyles().map((s) => ({
        id: s.id,
        name: s.name,
        detail: s.font,
      }));
    case "dimStyles":
      return source.dimStyles().map((s) => ({
        id: s.id,
        name: s.name,
        detail: formatNum(s.textHeight) + " / " + formatNum(s.arrowSize),
      }));
    case "tableStyles":
      return source.tableStyles().map((s) => ({
        id: s.id,
        name: s.name,
        detail: `${formatNum(s.data.height)}`,
      }));
    case "materials":
      return source.materials().map((m) => ({
        id: m.id,
        name: m.name,
        detail: m.pbr ? "PBR" : "Standard",
      }));
    case "layouts":
      return source.layouts().map((l) => ({
        id: l.id,
        name: l.name,
        detail: formatNum(l.paper.width) + " x " + formatNum(l.paper.height),
      }));
  }
}

function collectNestedBlocks(
  source: Drawing,
  rootId: string,
  visited = new Set<string>(),
): BlockDefinition[] {
  if (visited.has(rootId)) return [];
  const def = source.block(rootId);
  if (!def) return [];
  visited.add(rootId);
  const out: BlockDefinition[] = [];
  for (const e of def.entities) {
    if (e.type === "blockref") {
      out.push(...collectNestedBlocks(source, e.definitionId, visited));
    }
  }
  out.push(def);
  return out;
}

function ensureMissingLayers(
  target: Drawing,
  source: Drawing,
  entities: readonly Entity[],
): void {
  const existing = new Set(target.layers().map((l) => l.id));
  for (const e of entities) {
    if (existing.has(e.layerId)) continue;
    const srcLayer = source.layer(e.layerId);
    if (srcLayer) {
      target.addLayer(deepClone(srcLayer));
      existing.add(srcLayer.id);
    }
  }
}

function importBlockDef(
  target: Drawing,
  source: Drawing,
  itemId: string,
  overwrite: boolean,
): DesignCenterImportResult {
  const def = source.block(itemId) ?? source.blockByName(itemId);
  if (!def) {
    return { imported: false, name: itemId, reason: t("dc.refuse.itemNotFound", { name: itemId }) };
  }
  const existing = target.blockByName(def.name) ?? target.block(def.id);
  if (existing && !overwrite) {
    return { imported: false, name: def.name, reason: t("dc.reason.alreadyExists") };
  }
  const chain = collectNestedBlocks(source, def.id);
  for (const b of chain) {
    if (b.id !== def.id && (target.block(b.id) || target.blockByName(b.name)) && !overwrite) {
      continue;
    }
    ensureMissingLayers(target, source, b.entities);
    target.setBlock(deepClone(b));
  }
  return { imported: true, name: def.name };
}

function importLayerItem(
  target: Drawing,
  source: Drawing,
  itemId: string,
  overwrite: boolean,
): DesignCenterImportResult {
  const src =
    source.layer(itemId) ??
    source.layers().find((l) => l.name.toLowerCase() === itemId.trim().toLowerCase());
  if (!src) {
    return { imported: false, name: itemId, reason: t("dc.refuse.itemNotFound", { name: itemId }) };
  }
  const byName = target
    .layers()
    .find((l) => l.name.toLowerCase() === src.name.trim().toLowerCase());
  const byId = target.layer(src.id);
  if ((byName || byId) && !overwrite) {
    return { imported: false, name: src.name, reason: t("dc.reason.alreadyExists") };
  }
  const clone: Layer = deepClone(src);
  if (byId || byName) {
    const replaceId = byId?.id ?? byName!.id;
    target.setLayers(
      target.layers().map((l) => (l.id === replaceId ? { ...clone, id: replaceId } : l)),
    );
  } else {
    target.addLayer(clone);
  }
  return { imported: true, name: src.name };
}

function importTextStyleItem(
  target: Drawing,
  source: Drawing,
  itemId: string,
  overwrite: boolean,
): DesignCenterImportResult {
  const src = source.textStyles().find(
    (s) => s.id === itemId || s.name.toLowerCase() === itemId.trim().toLowerCase(),
  );
  if (!src) {
    return { imported: false, name: itemId, reason: t("dc.refuse.itemNotFound", { name: itemId }) };
  }
  const existing = target
    .textStyles()
    .find((s) => s.id === src.id || s.name.toLowerCase() === src.name.trim().toLowerCase());
  if (existing && !overwrite) {
    return { imported: false, name: src.name, reason: t("dc.reason.alreadyExists") };
  }
  const clone: TextStyle = deepClone(src);
  if (existing) {
    target.updateTextStyle(existing.id, clone);
  } else {
    target.addTextStyle(clone);
  }
  return { imported: true, name: src.name };
}

function importDimStyleItem(
  target: Drawing,
  source: Drawing,
  itemId: string,
  overwrite: boolean,
): DesignCenterImportResult {
  const src = source.dimStyles().find(
    (s) => s.id === itemId || s.name.toLowerCase() === itemId.trim().toLowerCase(),
  );
  if (!src) {
    return { imported: false, name: itemId, reason: t("dc.refuse.itemNotFound", { name: itemId }) };
  }
  const existing = target
    .dimStyles()
    .find((s) => s.id === src.id || s.name.toLowerCase() === src.name.trim().toLowerCase());
  if (existing && !overwrite) {
    return { imported: false, name: src.name, reason: t("dc.reason.alreadyExists") };
  }
  const clone: DimStyle = deepClone(src);
  if (existing) {
    target.updateDimStyle(existing.id, clone);
  } else {
    target.addDimStyle(clone);
  }
  return { imported: true, name: src.name };
}

function importTableStyleItem(
  target: Drawing,
  source: Drawing,
  itemId: string,
  overwrite: boolean,
): DesignCenterImportResult {
  const src = source.tableStyles().find(
    (s) => s.id === itemId || s.name.toLowerCase() === itemId.trim().toLowerCase(),
  );
  if (!src) {
    return { imported: false, name: itemId, reason: t("dc.refuse.itemNotFound", { name: itemId }) };
  }
  const existing = target
    .tableStyles()
    .find((s) => s.id === src.id || s.name.toLowerCase() === src.name.trim().toLowerCase());
  if (existing && !overwrite) {
    return { imported: false, name: src.name, reason: t("dc.reason.alreadyExists") };
  }
  const clone: TableStyle = deepClone(src);
  if (existing) {
    target.updateTableStyle(existing.id, clone);
  } else {
    target.addTableStyle(clone);
  }
  return { imported: true, name: src.name };
}

function importMaterialItem(
  target: Drawing,
  source: Drawing,
  itemId: string,
  overwrite: boolean,
): DesignCenterImportResult {
  const src = source.materials().find(
    (m) => m.id === itemId || m.name.toLowerCase() === itemId.trim().toLowerCase(),
  );
  if (!src) {
    return { imported: false, name: itemId, reason: t("dc.refuse.itemNotFound", { name: itemId }) };
  }
  const existing = target
    .materials()
    .find((m) => m.id === src.id || m.name.toLowerCase() === src.name.trim().toLowerCase());
  if (existing && !overwrite) {
    return { imported: false, name: src.name, reason: t("dc.reason.alreadyExists") };
  }
  const clone: Material = cloneMaterial(src);
  target.setMaterial(existing ? { ...clone, id: existing.id } : clone);
  return { imported: true, name: src.name };
}

function importLayoutItem(
  target: Drawing,
  source: Drawing,
  itemId: string,
  overwrite: boolean,
): DesignCenterImportResult {
  const src = source.layout(itemId) ?? source.layoutByName(itemId);
  if (!src) {
    return { imported: false, name: itemId, reason: t("dc.refuse.itemNotFound", { name: itemId }) };
  }
  const existing = target.layoutByName(src.name);
  if (existing && !overwrite) {
    return { imported: false, name: src.name, reason: t("dc.reason.alreadyExists") };
  }
  if (existing && overwrite) {
    target.deleteLayout(existing.id);
  }
  const created = target.addLayout(src.name, { ...src.paper });
  const entities = [...src.space.ordered()];
  ensureMissingLayers(target, source, entities);
  for (const e of entities) {
    if (e.type === "blockref") {
      importBlockDef(target, source, e.definitionId, false);
    }
    const copy: Entity = { ...deepClone(e), id: target.nextId() };
    created.space.put(copy);
  }
  return { imported: true, name: src.name };
}

function performDirectImport(
  target: Drawing,
  source: Drawing,
  kind: DesignCenterKind,
  itemId: string,
  overwrite: boolean,
): DesignCenterImportResult {
  switch (kind) {
    case "blocks":
      return importBlockDef(target, source, itemId, overwrite);
    case "layers":
      return importLayerItem(target, source, itemId, overwrite);
    case "textStyles":
      return importTextStyleItem(target, source, itemId, overwrite);
    case "dimStyles":
      return importDimStyleItem(target, source, itemId, overwrite);
    case "tableStyles":
      return importTableStyleItem(target, source, itemId, overwrite);
    case "materials":
      return importMaterialItem(target, source, itemId, overwrite);
    case "layouts":
      return importLayoutItem(target, source, itemId, overwrite);
  }
}

/**
 * Copy a block, layer, text/dim/table style, material, or layout from `source`
 * into `target`, wrapping the mutation in one undoable command (`label: "DesignCenter"`)
 * when `history` is provided.
 */
export function importDesignCenterItem(
  target: Drawing,
  source: Drawing,
  kind: DesignCenterKind,
  itemId: string,
  opts?: { overwrite?: boolean; history?: History },
): DesignCenterImportResult {
  const overwrite = opts?.overwrite ?? false;
  if (!opts?.history) {
    return performDirectImport(target, source, kind, itemId, overwrite);
  }

  const layersBefore = deepClone(target.layers());
  const textStylesBefore = deepClone(target.textStyles());
  const dimStylesBefore = deepClone(target.dimStyles());
  const tableStylesBefore = deepClone(target.tableStyles());
  const materialsBefore = target.materials().map(cloneMaterial);
  const blocksBefore = deepClone(target.blocks());
  const layoutsBefore = target.layouts().map((l) => ({
    id: l.id,
    name: l.name,
    paper: { ...l.paper },
    entities: [...l.space.ordered()].map((e) => deepClone(e)),
  }));

  let result: DesignCenterImportResult = { imported: false, name: itemId };
  let appliedOnce = false;

  const cmd: Command = {
    label: t("cmd.block.designcenter.title"),
    do: () => {
      result = performDirectImport(target, source, kind, itemId, overwrite);
      appliedOnce = true;
    },
    undo: () => {
      if (!appliedOnce) return;
      target.setLayers(layersBefore);
      target.setTextStyles(textStylesBefore);
      target.setDimStyles(dimStylesBefore);
      target.setTableStyles(tableStylesBefore);
      target.setMaterials(materialsBefore);
      target.setBlocks(blocksBefore);
      if (kind === "layouts") {
        for (const cur of target.layouts()) target.deleteLayout(cur.id);
        for (const snap of layoutsBefore) {
          const restored = target.addLayout(snap.name, snap.paper, snap.id);
          for (const e of snap.entities) restored.space.put(e);
        }
      }
    },
  };

  opts.history.execute(cmd);
  if (!result.imported) {
    // Discard no-op entry cleanly if duplicate prevented import.
    opts.history.undo();
  }
  return result;
}
