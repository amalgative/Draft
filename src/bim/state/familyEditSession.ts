/**
 * BIM Family Canvas Edit Session Registry (`.amfam` equivalent of `BEDIT` / `BCLOSE`).
 *
 * Tracks isolated drawing tabs opened for editing a custom `.amfam` BIM family so
 * saving (or closing the tab) captures the edited 2D/3D/connector geometry back into
 * the host `.ambd` model and regenerates every placed instance automatically.
 */

import type { Drawing } from "../../engine/scene/drawing";
import { makeCircle, type Entity } from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import {
  closeDocument,
  newDocument,
  returnTo,
  setActiveDocument,
  setUnitsOf,
  unitsOf,
} from "../../state/documents";
import { bus } from "../../ipc/bus";
import type { ElementModel } from "../element/model";
import {
  createDefaultCustomFamily,
  scaleCustomFamilyToVariant,
  type CustomFamilyDef,
  type CustomFamilyTypeVariant,
  type FamilyConnectorKind,
} from "../element/customFamily";
import {
  CONNECTOR_COLOR_BY_KIND,
  FAMILY_LAYER_CONNECTORS,
  captureFamilyFromDrawing,
  liftFamilyToDrawing,
  type CustomFamilyMeta,
} from "../element/familyCanvas";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState } from "./bimDocumentStore";

export interface FamilyEditLink {
  readonly hostDrawing: Drawing;
  readonly hostModel: ElementModel;
  readonly editDrawing: Drawing;
  readonly familyId: string;
  meta: CustomFamilyMeta;
  readonly isNew: boolean;
}

const links = new Map<string, FamilyEditLink>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) fn();
}

export function subscribeFamilyEdits(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function familyEditFor(editDrawingId: string): FamilyEditLink | undefined {
  return links.get(editDrawingId);
}

export function updateFamilyEditMeta(
  editDrawingId: string,
  patch: Partial<CustomFamilyMeta>,
): void {
  const link = links.get(editDrawingId);
  if (!link) return;
  link.meta = { ...link.meta, ...patch };
  notify();
}

/**
 * Open a custom `.amfam` family (or a fresh starter family when `familyId` is omitted)
 * in its own dedicated canvas tab with `REF-PLANES`, `2D-SYMBOLIC`, `3D-SOLIDS`, and `CONNECTORS`.
 */
export function openFamilyInCanvasTab(
  hostDrawing: Drawing,
  familyId?: string,
): Drawing | null {
  const state = getBimState(hostDrawing);
  if (!state) return null;

  // Reuse an already-open tab for the same host + family
  if (familyId) {
    for (const existing of links.values()) {
      if (existing.hostDrawing.id === hostDrawing.id && existing.familyId === familyId) {
        setActiveDocument(existing.editDrawing.id);
        return existing.editDrawing;
      }
    }
  }

  const found = familyId
    ? state.model.customFamilies().find((f) => f.id === familyId)
    : undefined;
  const isNew = !found;
  const def: CustomFamilyDef =
    found ??
    createDefaultCustomFamily(
      ["amfam", String(state.model.customFamilies().length + 1)].join("-"),
      ["Custom Family", String(state.model.customFamilies().length + 1)].join(" "),
      "furniture",
      1000,
      600,
      800,
      "IfcFurnishingElement",
    );

  const editDoc = newDocument(["Family:", def.name].join(" "));
  if (!editDoc) return null;
  setUnitsOf(editDoc.drawing, {
    ...unitsOf(editDoc.drawing),
    baseUnit: "millimeters",
    lengthType: "decimal",
  });
  liftFamilyToDrawing(def, editDoc.drawing);

  const meta: CustomFamilyMeta = {
    id: def.id,
    name: def.name,
    discipline: def.discipline,
    ...(def.ifcClass ? { ifcClass: def.ifcClass } : {}),
    ...(def.specCode ? { specCode: def.specCode } : {}),
    elevationOffsetMm: def.elevationOffsetMm,
    fallbackWidthMm: def.widthMm,
    fallbackDepthMm: def.depthMm,
    fallbackHeightMm: def.heightMm,
    ...(def.types && def.types.length > 0 ? { types: [...def.types] } : {}),
    ...(def.formulas && Object.keys(def.formulas).length > 0 ? { formulas: { ...def.formulas } } : {}),
  };

  links.set(editDoc.drawing.id, {
    hostDrawing,
    hostModel: state.model,
    editDrawing: editDoc.drawing,
    familyId: def.id,
    meta,
    isNew,
  });
  notify();
  setActiveDocument(editDoc.drawing.id);
  bus.emit("view:command", "extents");
  return editDoc.drawing;
}

/**
 * Commit (or discard) a family edit tab, updating the host `.ambd` model and
 * regenerating every placed instance automatically before returning to the host tab.
 */
export function commitFamilyEdit(
  editDrawingId: string,
  opts?: { readonly discard?: boolean; readonly skipTabClose?: boolean },
): { readonly ok: boolean; readonly def?: CustomFamilyDef } {
  const link = links.get(editDrawingId);
  if (!link) return { ok: false };

  let def: CustomFamilyDef | undefined;
  if (!opts?.discard) {
    def = captureFamilyFromDrawing(link.editDrawing, link.meta);
    link.hostModel.addCustomFamily(def);
    syncEmitted(link.hostDrawing, link.hostModel, "EditFamily");
    notifyBimState(link.hostDrawing);
  }

  links.delete(editDrawingId);
  notify();

  if (!opts?.skipTabClose) {
    link.editDrawing.markSaved();
    returnTo(editDrawingId, link.hostDrawing.id);
    closeDocument(editDrawingId);
  }
  return { ok: true, ...(def ? { def } : {}) };
}

/** Save & detach a family-edit link when the user closes the tab via the `×` button. */
export function saveFamilyEditOnClose(editDrawingId: string): boolean {
  if (!links.has(editDrawingId)) return true;
  commitFamilyEdit(editDrawingId, { skipTabClose: true });
  return true;
}

/** Place an MEP / coordination connector marker on the `CONNECTORS` layer inside a family edit tab. */
export function addConnectorEntityToFamilyEdit(
  editDrawing: Drawing,
  kind: FamilyConnectorKind,
  diameterMm = 50,
): void {
  const connLayer = editDrawing
    .layers()
    .find((l) => l.name.toUpperCase() === FAMILY_LAYER_CONNECTORS);
  if (!connLayer) return;
  const existing = [...editDrawing.modelSpace().all()].filter((e) => e.layerId === connLayer.id);
  const idx = existing.length + 1;
  const offset = (idx - 1) * 120;
  const circle: Entity = {
    ...makeCircle(`conn:${kind}:c${idx}`, { x: offset, y: 0 }, Math.max(10, diameterMm / 2), connLayer.id),
    color: CONNECTOR_COLOR_BY_KIND[kind],
    linetype: "DASHED",
    elevation: 400,
  } as Entity;
  historyFor(editDrawing).execute(
    new ModifyEntitiesCommand(editDrawing, [], [circle], "AddConnector"),
  );
}

/**
 * Parametrically stretch all geometry in an open family edit tab to target `widthMm`,
 * `depthMm`, and `heightMm` (re-lifting scaled primitives in one undoable swap).
 */
export function stretchFamilyEditDimensions(
  editDrawing: Drawing,
  widthMm: number,
  depthMm: number,
  heightMm: number,
): boolean {
  const link = links.get(editDrawing.id);
  if (!link) return false;
  const w = Math.max(20, Math.round(widthMm));
  const d = Math.max(20, Math.round(depthMm));
  const h = Math.max(20, Math.round(heightMm));
  const current = captureFamilyFromDrawing(editDrawing, link.meta);
  const scaled = scaleCustomFamilyToVariant(current, {
    id: "stretch",
    name: current.name,
    widthMm: w,
    depthMm: d,
    heightMm: h,
  });
  const space = editDrawing.modelSpace();
  const prev = [...space.all()];
  if (prev.length) space.remove(prev.map((e) => e.id));
  liftFamilyToDrawing(scaled, editDrawing);
  link.meta = {
    ...link.meta,
    fallbackWidthMm: w,
    fallbackDepthMm: d,
    fallbackHeightMm: h,
  };
  notify();
  return true;
}

/** Add a named parametric type size variant to the open family edit session metadata. */
export function addFamilyTypeVariant(
  editDrawingId: string,
  widthMm: number,
  depthMm: number,
  heightMm: number,
  label?: string,
): CustomFamilyTypeVariant | null {
  const link = links.get(editDrawingId);
  if (!link) return null;
  const w = Math.max(20, Math.round(widthMm));
  const d = Math.max(20, Math.round(depthMm));
  const h = Math.max(20, Math.round(heightMm));
  const existing = link.meta.types ?? [];
  const variant: CustomFamilyTypeVariant = {
    id: `t-${w}x${d}x${h}-${existing.length + 1}`,
    name: label?.trim() || `${w}×${d}×${h}`,
    widthMm: w,
    depthMm: d,
    heightMm: h,
  };
  link.meta = { ...link.meta, types: [...existing, variant] };
  notify();
  return variant;
}

/** TEST ONLY — clear open family edit links between unit tests. */
export function resetFamilyEdits(): void {
  links.clear();
  notify();
}
