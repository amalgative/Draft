/**
 * Pure BIM sheet viewport alignment and distribution helpers.
 *
 * Operates in paper millimetres on placed `Viewport` entries inside a `Sheet`,
 * clamping every moved viewport back inside printable sheet margins.
 */

import type { ElementModel } from "../element/model";
import { SHEET_SIZES, type Sheet } from "./sheet";
import { clampViewportToSheet, resolveViewportBox } from "./sheetComposer";

export type SheetAlignMode = "left" | "centerX" | "right" | "top" | "centerY" | "bottom";
export type SheetDistributeAxis = "horizontal" | "vertical";

export function alignSheetViewports(
  model: ElementModel,
  sheet: Sheet,
  vpIds: readonly string[],
  mode: SheetAlignMode,
): number {
  const idSet = new Set(vpIds);
  const targets = sheet.viewports.filter((v) => idSet.has(v.id));
  if (targets.length < 2) return 0;

  const tb = sheet.titleblockId ? model.titleblock(sheet.titleblockId) : undefined;
  const size = SHEET_SIZES[tb?.size ?? "A1"];
  const boxes = targets.map((vp) => ({ vp, box: resolveViewportBox(vp, size) }));

  if (mode === "left") {
    const minX = Math.min(...boxes.map((b) => b.box.x));
    for (const { vp, box } of boxes) vp.at = { x: minX + box.width / 2, y: box.cy };
  } else if (mode === "right") {
    const maxX = Math.max(...boxes.map((b) => b.box.x + b.box.width));
    for (const { vp, box } of boxes) vp.at = { x: maxX - box.width / 2, y: box.cy };
  } else if (mode === "centerX") {
    const avgCx = boxes.reduce((s, b) => s + b.box.cx, 0) / boxes.length;
    for (const { vp, box } of boxes) vp.at = { x: avgCx, y: box.cy };
  } else if (mode === "top") {
    const maxY = Math.max(...boxes.map((b) => b.box.y + b.box.height));
    for (const { vp, box } of boxes) vp.at = { x: box.cx, y: maxY - box.height / 2 };
  } else if (mode === "bottom") {
    const minY = Math.min(...boxes.map((b) => b.box.y));
    for (const { vp, box } of boxes) vp.at = { x: box.cx, y: minY + box.height / 2 };
  } else if (mode === "centerY") {
    const avgCy = boxes.reduce((s, b) => s + b.box.cy, 0) / boxes.length;
    for (const { vp, box } of boxes) vp.at = { x: box.cx, y: avgCy };
  }

  for (const { vp } of boxes) {
    clampViewportToSheet(vp, size, tb);
  }
  return boxes.length;
}

export function distributeSheetViewports(
  model: ElementModel,
  sheet: Sheet,
  vpIds: readonly string[],
  axis: SheetDistributeAxis,
): number {
  const idSet = new Set(vpIds);
  const targets = sheet.viewports.filter((v) => idSet.has(v.id));
  if (targets.length < 3) return 0;

  const tb = sheet.titleblockId ? model.titleblock(sheet.titleblockId) : undefined;
  const size = SHEET_SIZES[tb?.size ?? "A1"];
  const boxes = targets
    .map((vp) => ({ vp, box: resolveViewportBox(vp, size) }))
    .sort((a, b) => (axis === "horizontal" ? a.box.cx - b.box.cx : a.box.cy - b.box.cy));

  const first = boxes[0]!;
  const last = boxes[boxes.length - 1]!;
  if (axis === "horizontal") {
    const start = first.box.cx;
    const span = last.box.cx - start;
    for (let i = 1; i < boxes.length - 1; i++) {
      const t = i / (boxes.length - 1);
      boxes[i]!.vp.at = { x: start + span * t, y: boxes[i]!.box.cy };
    }
  } else {
    const start = first.box.cy;
    const span = last.box.cy - start;
    for (let i = 1; i < boxes.length - 1; i++) {
      const t = i / (boxes.length - 1);
      boxes[i]!.vp.at = { x: boxes[i]!.box.cx, y: start + span * t };
    }
  }

  for (const { vp } of boxes) {
    clampViewportToSheet(vp, size, tb);
  }
  return boxes.length;
}

export function matchSheetViewportScales(
  model: ElementModel,
  sheet: Sheet,
  sourceVpId: string,
  targetVpIds: readonly string[],
): number {
  const srcVp = sheet.viewports.find((v) => v.id === sourceVpId);
  const srcView = srcVp ? model.view(srcVp.viewId) : undefined;
  if (!srcView || srcView.type === "schedule") return 0;
  let updated = 0;
  for (const id of targetVpIds) {
    if (id === sourceVpId) continue;
    const vp = sheet.viewports.find((v) => v.id === id);
    const view = vp ? model.view(vp.viewId) : undefined;
    if (!view || view.type === "schedule") continue;
    if (view.scale !== srcView.scale) {
      view.scale = srcView.scale;
      updated += 1;
    }
  }
  return updated;
}
