/**
 * Live BIM Sheet Tab Session Registry.
 *
 * Opens any `.ambd` sheet in its own main workspace tab carrying the true composed
 * paper-space `Layout` plus isolated per-view `vp-view:<id>` layers so users can
 * inspect, pan, zoom, refresh, compose, or export sheets directly in the main canvas.
 */

import type { Drawing } from "../../engine/scene/drawing";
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
import { syncEmitted } from "../element/sync";
import { buildMultiViewPlotDrawing, composeSheetLayout } from "../views/publish";
import { getBimState, notifyBimState, subscribeBimState } from "./bimDocumentStore";

export interface SheetTabLink {
  readonly hostDrawing: Drawing;
  readonly hostModel: ElementModel;
  readonly tabDrawing: Drawing;
  readonly sheetId: string;
  sheetNumber: string;
  sheetName: string;
  readonly layoutId: string;
  offHost?: () => void;
  offTab?: () => void;
}

const links = new Map<string, SheetTabLink>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) fn();
}

export function subscribeSheetTabs(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function sheetTabFor(tabDrawingId: string): SheetTabLink | undefined {
  return links.get(tabDrawingId);
}

function populateSheetTabDrawing(link: SheetTabLink): boolean {
  const sheet = link.hostModel.sheet(link.sheetId);
  if (!sheet) return false;
  const { plotDrawing, viewLayerMap } = buildMultiViewPlotDrawing(
    link.hostDrawing,
    link.hostModel,
    [sheet],
  );
  const { layout } = composeSheetLayout(link.hostModel, sheet, { viewLayerMap });

  link.tabDrawing.adoptFrom(plotDrawing);
  const isLightTheme =
    typeof document !== "undefined" &&
    (document.documentElement.dataset.theme === "light" ||
      document.documentElement.classList.contains("light"));
  const contrastColor = isLightTheme ? "#1e293b" : "#e2e8f0";
  const nextLayers = link.tabDrawing.layers().map((l) =>
    l.id.startsWith("vp-view:") && l.color.toLowerCase() === "#000000"
      ? { ...l, color: contrastColor }
      : l,
  );
  link.tabDrawing.setLayers(nextLayers);
  const targetLayout = link.tabDrawing.addLayout(layout.name, layout.paper, layout.id);
  const existing = [...targetLayout.space.all()];
  if (existing.length) targetLayout.space.remove(existing.map((e) => e.id));
  for (const ent of layout.space.all()) {
    targetLayout.space.put(ent);
  }
  link.tabDrawing.setActiveSpace(targetLayout.id);
  return true;
}

/** Open (or focus) a live BIM sheet tab in the main workspace tab bar. */
export function openSheetInWorkspaceTab(
  hostDrawing: Drawing,
  sheetId: string,
): Drawing | null {
  const state = getBimState(hostDrawing);
  if (!state) return null;
  const sheet = state.model.sheet(sheetId);
  if (!sheet) return null;

  for (const existing of links.values()) {
    if (existing.hostDrawing.id === hostDrawing.id && existing.sheetId === sheetId) {
      refreshSheetTab(existing.tabDrawing.id);
      setActiveDocument(existing.tabDrawing.id);
      return existing.tabDrawing;
    }
  }

  const label = [sheet.number, sheet.name].join(" — ");
  const doc = newDocument(label);
  if (!doc) return null;
  setUnitsOf(doc.drawing, {
    ...unitsOf(doc.drawing),
    baseUnit: "millimeters",
    lengthType: "decimal",
  });

  const link: SheetTabLink = {
    hostDrawing,
    hostModel: state.model,
    tabDrawing: doc.drawing,
    sheetId: sheet.id,
    sheetNumber: sheet.number,
    sheetName: sheet.name,
    layoutId: `sheet:${sheet.id}`,
  };
  populateSheetTabDrawing(link);
  let syncing = false;
  link.offHost = subscribeBimState(hostDrawing, () => {
    if (syncing) return;
    syncing = true;
    try {
      refreshSheetTab(doc.drawing.id);
    } finally {
      syncing = false;
    }
  });
  link.offTab = doc.drawing.subscribe(() => {
    if (syncing) return;
    syncing = true;
    try {
      syncSheetTabViewportToHost(doc.drawing.id);
      syncSheetTabAnnotationsToHost(doc.drawing.id);
    } finally {
      syncing = false;
    }
  });
  links.set(doc.drawing.id, link);
  notify();
  setActiveDocument(doc.drawing.id);
  bus.emit("view:command", "extents");
  return doc.drawing;
}

/** Re-compose a live BIM sheet tab from the latest model state. */
export function refreshSheetTab(tabDrawingId: string): boolean {
  const link = links.get(tabDrawingId);
  if (!link) return false;
  const targetSheet = link.hostModel.sheet(link.sheetId);
  if (!targetSheet) return false;
  link.sheetNumber = targetSheet.number;
  link.sheetName = targetSheet.name;
  const ok = populateSheetTabDrawing(link);
  if (ok) notify();
  return ok;
}

/** Update sheet number/name inline from a live BIM sheet tab and notify the host model. */
export function updateSheetTabMetadata(
  tabDrawingId: string,
  patch: { readonly number?: string; readonly name?: string },
): boolean {
  const link = links.get(tabDrawingId);
  if (!link) return false;
  const targetSheet = link.hostModel.sheet(link.sheetId);
  if (!targetSheet) return false;
  if (patch.number !== undefined) {
    targetSheet.number = patch.number;
    link.sheetNumber = patch.number;
  }
  if (patch.name !== undefined) {
    targetSheet.name = patch.name;
    link.sheetName = patch.name;
  }
  refreshSheetTab(tabDrawingId);
  notifyBimState(link.hostDrawing);
  return true;
}

/** Activate a viewport's backing view on the host model and return focus to the host tab. */
export function activateSheetTabViewport(tabDrawingId: string, vpId: string): boolean {
  const link = links.get(tabDrawingId);
  if (!link) return false;
  const targetSheet = link.hostModel.sheet(link.sheetId);
  const vp = targetSheet?.viewports.find((v) => v.id === vpId);
  if (!vp || !link.hostModel.view(vp.viewId)) return false;
  link.hostModel.setActiveView(vp.viewId);
  syncEmitted(link.hostDrawing, link.hostModel, "ActivateView");
  notifyBimState(link.hostDrawing);
  setActiveDocument(link.hostDrawing.id);
  return true;
}

/**
 * Persist paper-space viewport moves/resizes performed directly inside a live BIM Sheet tab's
 * 2D canvas back to the host `.ambd` sheet definition.
 */
export function syncSheetTabViewportToHost(
  tabDrawingId: string,
  viewportEntityId?: string,
): boolean {
  const link = links.get(tabDrawingId);
  if (!link) return false;
  const targetSheet = link.hostModel.sheet(link.sheetId);
  if (!targetSheet) return false;
  const layout = link.tabDrawing.layout(link.layoutId);
  if (!layout) return false;

  let changed = false;
  for (const vp of targetSheet.viewports) {
    const expectedId = `${targetSheet.id}:vp.${vp.id}`;
    if (viewportEntityId && viewportEntityId !== expectedId) continue;
    const ent = [...layout.space.all()].find((e) => e.id === expectedId && e.type === "viewport");
    if (!ent || ent.type !== "viewport") continue;
    const dx = Math.abs(ent.center.x - vp.at.x);
    const dy = Math.abs(ent.center.y - vp.at.y);
    const dw = Math.abs(ent.width - (vp.widthMm ?? ent.width));
    const dh = Math.abs(ent.height - (vp.heightMm ?? ent.height));
    if (dx > 0.05 || dy > 0.05 || dw > 0.05 || dh > 0.05) {
      vp.at = { x: Math.round(ent.center.x * 10) / 10, y: Math.round(ent.center.y * 10) / 10 };
      vp.widthMm = Math.round(ent.width * 10) / 10;
      vp.heightMm = Math.round(ent.height * 10) / 10;
      changed = true;
    }
  }
  if (changed) notifyBimState(link.hostDrawing);
  return changed;
}

/**
 * Sync edits made to a titleblock's `text` / `mtext` label entities or newly drafted
 * paper-space `line` / `text` detail notes inside a Live Sheet Tab back to the host model.
 */
export function syncSheetTabAnnotationsToHost(tabDrawingId: string): {
  readonly updatedTitleblock: boolean;
  readonly syncedNotes: number;
} {
  const link = links.get(tabDrawingId);
  if (!link) return { updatedTitleblock: false, syncedNotes: 0 };
  const targetSheet = link.hostModel.sheet(link.sheetId);
  if (!targetSheet) return { updatedTitleblock: false, syncedNotes: 0 };
  const layout = link.tabDrawing.layout(link.layoutId);
  if (!layout) return { updatedTitleblock: false, syncedNotes: 0 };

  let updatedTitleblock = false;
  let syncedNotes = 0;
  const hostViewId = targetSheet.viewports[0]?.viewId;

  for (const ent of layout.space.all()) {
    if (ent.type === "text" && ent.id === `${targetSheet.id}:tb.sheetNumber`) {
      const nextNum = ent.content.replace(/^sheetNumber:\s*/i, "").trim();
      if (nextNum && nextNum !== targetSheet.number) {
        targetSheet.number = nextNum;
        link.sheetNumber = nextNum;
        updatedTitleblock = true;
      }
      continue;
    }
    if (ent.type === "text" && ent.id === `${targetSheet.id}:tb.sheetName`) {
      const nextName = ent.content.replace(/^sheetName:\s*/i, "").trim();
      if (nextName && nextName !== targetSheet.name) {
        targetSheet.name = nextName;
        link.sheetName = nextName;
        updatedTitleblock = true;
      }
      continue;
    }
    if (
      hostViewId &&
      !ent.id.startsWith(`${targetSheet.id}:`) &&
      (ent.type === "text" || ent.type === "line")
    ) {
      const annId = `ann:sheettab:${targetSheet.id}:${ent.id}`;
      const existing = link.hostModel.annotations().find((a) => a.id === annId);
      if (existing) continue;
      if (ent.type === "text") {
        link.hostModel.addAnnotation({
          kind: "detail",
          id: annId,
          viewId: hostViewId,
          detailKind: "calloutNote",
          points: [
            { x: ent.at.x, y: ent.at.y },
            { x: ent.at.x + 20, y: ent.at.y + 10 },
          ],
          color: "#0284c7",
          label: ent.content,
        });
        syncedNotes++;
      } else {
        link.hostModel.addAnnotation({
          kind: "detail",
          id: annId,
          viewId: hostViewId,
          detailKind: "detailLine",
          points: [
            { x: ent.a.x, y: ent.a.y },
            { x: ent.b.x, y: ent.b.y },
          ],
          color: "#334155",
        });
        syncedNotes++;
      }
    }
  }
  if (updatedTitleblock || syncedNotes > 0) {
    notifyBimState(link.hostDrawing);
  }
  return { updatedTitleblock, syncedNotes };
}

/** Close a live BIM sheet tab and return focus to its host `.ambd` model. */
export function closeSheetTab(
  tabDrawingId: string,
  opts?: { readonly skipTabClose?: boolean },
): boolean {
  const link = links.get(tabDrawingId);
  if (!link) return false;
  link.offHost?.();
  link.offTab?.();
  links.delete(tabDrawingId);
  notify();
  if (!opts?.skipTabClose) {
    link.tabDrawing.markSaved();
    returnTo(tabDrawingId, link.hostDrawing.id);
    closeDocument(tabDrawingId);
  }
  return true;
}

/** TEST ONLY — clear open live sheet tab links between unit tests. */
export function resetSheetTabs(): void {
  for (const link of links.values()) {
    link.offHost?.();
    link.offTab?.();
  }
  links.clear();
  notify();
}
