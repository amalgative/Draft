/**
 * One-click BIM Callout -> Detail View -> Sheet placement loop (Track 3).
 *
 * Reuses `createCalloutView`, `autoArrangeSheetViewports`, `resolveBackReference`,
 * and `syncEmitted` so parent plans automatically show live callout bubbles pointing
 * to the target detail sheet, and the detail view tracks its parent plan reference.
 */

import type { Drawing } from "../../engine/scene/drawing";
import { entityBounds } from "../../engine/scene/entity";
import { isImperialUnit } from "../../commands/file/newBimOptions";
import { unitsOf } from "../../state/documents";
import type { ElementModel } from "../element/model";
import { syncEmitted } from "../element/sync";
import { createCalloutView, resolveBackReference, type SheetViewportRef } from "./cdMarkers";
import {
  bimSheetSizeForUnits,
  makeSheet,
  sheetSizeLabel,
  TITLEBLOCK_FIELDS,
  type Sheet,
  type Viewport,
} from "./sheet";
import { autoArrangeSheetViewports, nextViewportPlacement } from "./sheetComposer";
import type { View, ViewCropBox } from "./view";

export interface DetailCalloutFlowOptions {
  readonly parentViewId?: string;
  readonly sheetId?: string;
  readonly name?: string;
  readonly scale?: number;
  readonly cropBox?: ViewCropBox;
  readonly paddingMm?: number;
}

export interface DetailCalloutFlowResult {
  readonly view: View;
  readonly sheet: Sheet;
  readonly viewport: Viewport;
  readonly backRef: SheetViewportRef | null;
}

function defaultCropFromDrawing(drawing: Drawing, paddingMm: number): ViewCropBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const accumulate = (ids: Iterable<string>) => {
    for (const id of ids) {
      const e = drawing.get(id);
      if (!e) continue;
      const b = entityBounds(e);
      if (Number.isFinite(b.minX) && Number.isFinite(b.maxX)) {
        minX = Math.min(minX, b.minX);
        minY = Math.min(minY, b.minY);
        maxX = Math.max(maxX, b.maxX);
        maxY = Math.max(maxY, b.maxY);
      }
    }
  };

  if (drawing.selected.size > 0) {
    accumulate(drawing.selected);
  }
  if (!Number.isFinite(minX)) {
    for (const e of drawing.modelSpace().all()) {
      const b = entityBounds(e);
      if (Number.isFinite(b.minX) && Number.isFinite(b.maxX)) {
        minX = Math.min(minX, b.minX);
        minY = Math.min(minY, b.minY);
        maxX = Math.max(maxX, b.maxX);
        maxY = Math.max(maxY, b.maxY);
      }
    }
    if (Number.isFinite(minX)) {
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      return { minX: cx - 1500, minY: cy - 1250, maxX: cx + 1500, maxY: cy + 1250 };
    }
    return { minX: -1500, minY: -1250, maxX: 1500, maxY: 1250 };
  }

  return {
    minX: minX - paddingMm,
    minY: minY - paddingMm,
    maxX: maxX + paddingMm,
    maxY: maxY + paddingMm,
  };
}

function nextDetailSheetNumber(model: ElementModel): string {
  const existing = new Set(model.sheets().map((s) => s.number.toUpperCase()));
  for (let n = 501; n < 999; n++) {
    const candidate = "A" + String(n);
    if (!existing.has(candidate)) return candidate;
  }
  return "A" + String(501 + model.sheets().length);
}

/** Create a scaled detail callout view, place it on a sheet, and sync callout markers. */
export function createDetailCalloutAndPlaceOnSheet(
  drawing: Drawing,
  model: ElementModel,
  options: DetailCalloutFlowOptions = {},
): DetailCalloutFlowResult | null {
  const views = model.views();
  const parentView =
    (options.parentViewId ? model.view(options.parentViewId) : undefined) ??
    views.find((v) => v.type === "plan" || v.type === "reflectedCeilingPlan") ??
    views.find((v) => v.type === "section" || v.type === "elevation") ??
    views[0];
  if (!parentView) return null;

  const imperial = isImperialUnit(unitsOf(drawing).baseUnit);
  const calloutCount = views.filter((v) => v.type === "callout").length + 1;
  const label = options.name?.trim() || "Detail " + String(calloutCount);
  const scale = options.scale && options.scale > 0 ? options.scale : imperial ? 12 : 20;
  const paddingMm = options.paddingMm ?? 300;
  const cropBox = options.cropBox ?? defaultCropFromDrawing(drawing, paddingMm);

  const view = createCalloutView(model, parentView, label, cropBox, scale);
  model.addView(view);

  let sheet = options.sheetId ? model.sheet(options.sheetId) : undefined;
  if (!sheet) {
    let tb = model.titleblocks()[0];
    if (!tb) {
      const defSz = bimSheetSizeForUnits(imperial);
      tb = { id: model.mint(), name: sheetSizeLabel(defSz), size: defSz, fields: [...TITLEBLOCK_FIELDS] };
      model.addTitleblock(tb);
    }
    sheet = makeSheet(model.mint(), nextDetailSheetNumber(model), "Details");
    sheet.titleblockId = tb.id;
    model.addSheet(sheet);
  }

  const slot = nextViewportPlacement(model, sheet);
  const viewport: Viewport = {
    id: model.mint(),
    viewId: view.id,
    at: slot.at,
    widthMm: slot.widthMm,
    heightMm: slot.heightMm,
    showTitle: true,
  };
  sheet.viewports.push(viewport);
  autoArrangeSheetViewports(model, sheet);
  syncEmitted(drawing, model, "CreateDetailCallout");

  const backRef = resolveBackReference(model, view);
  return { view, sheet, viewport, backRef };
}
