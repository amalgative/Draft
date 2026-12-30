/**
 * Pure BIM Sheet Composer geometry & preview engine (zero React imports — ADR B2).
 *
 * Bridges `Sheet`, `Titleblock`, `Viewport`, `ElementModel`, and `DetailOverlayAnnotation`
 * into deterministic paper-mm bounding boxes, grid snapping, non-overlapping auto-arrange,
 * clamping, and lightweight miniature line previews for the visual Sheet Composer canvas.
 */

import { t } from "../../i18n/t";
import type { ElementModel } from "../element/model";
import { columnAt } from "../element/column";
import type { DetailOverlayAnnotation } from "./annotation";
import { resolveBackReference } from "./cdMarkers";
import { resolveSchedule } from "./schedule";
import { revisionsOnSheet, revisionSchedule, type Revision } from "./revision";
import {
  effectiveSheetSize,
  SHEET_SIZES,
  titleblockFields,
  titleblockStripHeight,
  viewTitle,
  type Sheet,
  type Titleblock,
  type TitleblockField,
  type Viewport,
} from "./sheet";
import { scaleLabel, type View } from "./view";

export const SHEET_BORDER_MM = 12;
export const SHEET_GRID_SNAP_MM = 10;
export const MIN_VIEWPORT_WIDTH_MM = 60;
export const MIN_VIEWPORT_HEIGHT_MM = 45;

const VIEW_TITLE_CLEARANCE_MM = 12;
const GUTTER_X_MM = 12;
const GUTTER_Y_MM = 16;
const MINI_PADDING_MM = 6;
const MINI_LINE_CAP = 160;

export interface ViewportPaperBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly cx: number;
  readonly cy: number;
}

export interface PrintableBounds {
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface PreviewLine {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly accent?: boolean;
}

export interface SheetPreviewViewport {
  readonly vp: Viewport;
  readonly view: View | undefined;
  readonly index: number;
  readonly box: ViewportPaperBox;
  readonly titleText: string;
  readonly backRefText: string | null;
  readonly scaleText: string;
  readonly isSchedule: boolean;
  readonly scheduleRowCount?: number;
  readonly renderedImageDataUrl?: string;
  readonly renderedLabel?: string;
  readonly miniLines: readonly PreviewLine[];
}

export interface SheetPreviewModel {
  readonly size: { readonly width: number; readonly height: number };
  readonly margin: number;
  readonly titleblock: Titleblock | undefined;
  readonly titleblockStripH: number;
  readonly fields: readonly { readonly field: TitleblockField; readonly value: string }[];
  readonly missingFieldCount: number;
  readonly revisions: readonly Revision[];
  readonly viewports: readonly SheetPreviewViewport[];
}

/** Resolve a viewport's paper-mm box (bottom-left `x, y` plus centre `cx, cy`). */
export function resolveViewportBox(
  vp: Viewport,
  size: { readonly width: number; readonly height: number },
): ViewportPaperBox {
  const width = vp.widthMm && vp.widthMm > 0 ? vp.widthMm : size.width * 0.75;
  const height = vp.heightMm && vp.heightMm > 0 ? vp.heightMm : size.height * 0.7;
  return {
    x: vp.at.x - width / 2,
    y: vp.at.y - height / 2,
    width,
    height,
    cx: vp.at.x,
    cy: vp.at.y,
  };
}

/** Snap a paper-mm coordinate or dimension to `step` mm (default 10 mm). */
export function snapPaperMm(value: number, step = SHEET_GRID_SNAP_MM): number {
  if (!Number.isFinite(step) || step <= 0) return value;
  return Math.round(value / step) * step;
}

/** Printable area inside the sheet border, clearing the bottom titleblock strip. */
export function printableSheetBounds(
  size: { readonly width: number; readonly height: number },
  titleblock?: Titleblock,
): PrintableBounds {
  const left = SHEET_BORDER_MM;
  const right = size.width - SHEET_BORDER_MM;
  const strip = titleblockStripHeight(titleblock);
  const bottom = Math.max(SHEET_BORDER_MM, strip + 8);
  const top = size.height - SHEET_BORDER_MM;
  return {
    left,
    bottom,
    right,
    top,
    width: Math.max(MIN_VIEWPORT_WIDTH_MM, right - left),
    height: Math.max(MIN_VIEWPORT_HEIGHT_MM, top - bottom),
  };
}

/** Clamp a viewport's dimensions and centre so it stays inside the printable sheet area. */
export function clampViewportToSheet(
  vp: Viewport,
  size: { readonly width: number; readonly height: number },
  titleblock?: Titleblock,
): void {
  const bounds = printableSheetBounds(size, titleblock);
  const maxW = Math.max(MIN_VIEWPORT_WIDTH_MM, bounds.width);
  const maxH = Math.max(MIN_VIEWPORT_HEIGHT_MM, bounds.height - VIEW_TITLE_CLEARANCE_MM);

  const rawW = vp.widthMm && vp.widthMm > 0 ? vp.widthMm : size.width * 0.75;
  const rawH = vp.heightMm && vp.heightMm > 0 ? vp.heightMm : size.height * 0.7;
  const w = Math.max(MIN_VIEWPORT_WIDTH_MM, Math.min(maxW, rawW));
  const h = Math.max(MIN_VIEWPORT_HEIGHT_MM, Math.min(maxH, rawH));

  const minCx = bounds.left + w / 2;
  const maxCx = bounds.right - w / 2;
  const minCy = bounds.bottom + VIEW_TITLE_CLEARANCE_MM + h / 2;
  const maxCy = bounds.top - h / 2;

  const cx = minCx <= maxCx ? Math.max(minCx, Math.min(maxCx, vp.at.x)) : (bounds.left + bounds.right) / 2;
  const cy = minCy <= maxCy ? Math.max(minCy, Math.min(maxCy, vp.at.y)) : (bounds.bottom + bounds.top) / 2;

  vp.widthMm = Math.round(w * 10) / 10;
  vp.heightMm = Math.round(h * 10) / 10;
  vp.at = { x: Math.round(cx * 10) / 10, y: Math.round(cy * 10) / 10 };
}

function gridShapeFor(count: number): { cols: number; rows: number } {
  if (count <= 1) return { cols: 1, rows: 1 };
  if (count === 2) return { cols: 2, rows: 1 };
  if (count <= 4) return { cols: 2, rows: 2 };
  if (count <= 6) return { cols: 3, rows: 2 };
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  return { cols, rows };
}

function cellPlacement(
  bounds: PrintableBounds,
  cols: number,
  rows: number,
  slotIndex: number,
): { at: { x: number; y: number }; widthMm: number; heightMm: number } {
  const usableTop = bounds.top;
  const usableBottom = bounds.bottom + VIEW_TITLE_CLEARANCE_MM;
  const usableH = Math.max(MIN_VIEWPORT_HEIGHT_MM, usableTop - usableBottom);
  const cellW = Math.max(MIN_VIEWPORT_WIDTH_MM, (bounds.width - GUTTER_X_MM * (cols - 1)) / cols);
  const cellH = Math.max(MIN_VIEWPORT_HEIGHT_MM, (usableH - GUTTER_Y_MM * (rows - 1)) / rows);
  const col = slotIndex % cols;
  const row = Math.floor(slotIndex / cols);
  const left = bounds.left + col * (cellW + GUTTER_X_MM);
  const top = usableTop - row * (cellH + GUTTER_Y_MM);
  return {
    at: {
      x: Math.round((left + cellW / 2) * 10) / 10,
      y: Math.round((top - cellH / 2) * 10) / 10,
    },
    widthMm: Math.round(cellW * 10) / 10,
    heightMm: Math.round(cellH * 10) / 10,
  };
}

/** Arrange every viewport on `sheet` into a non-overlapping grid inside printable bounds. */
export function autoArrangeSheetViewports(model: ElementModel, sheet: Sheet): void {
  const n = sheet.viewports.length;
  if (n === 0) return;
  const titleblock = sheet.titleblockId ? model.titleblock(sheet.titleblockId) : undefined;
  const size = effectiveSheetSize(SHEET_SIZES[titleblock?.size ?? "A1"], sheet.orientation);
  const bounds = printableSheetBounds(size, titleblock);
  const { cols, rows } = gridShapeFor(n);

  sheet.viewports.forEach((vp, i) => {
    const slot = cellPlacement(bounds, cols, rows, i);
    vp.at = slot.at;
    vp.widthMm = slot.widthMm;
    vp.heightMm = slot.heightMm;
  });
}

/**
 * Pick a clean, non-overlapping default placement for the next viewport added to `sheet`.
 * An empty sheet gets a centered 70% × 65% frame; subsequent views slot into a 2×2 / 3×2 grid.
 */
export function nextViewportPlacement(
  model: ElementModel,
  sheet: Sheet,
): { at: { x: number; y: number }; widthMm: number; heightMm: number } {
  const titleblock = sheet.titleblockId ? model.titleblock(sheet.titleblockId) : undefined;
  const size = effectiveSheetSize(SHEET_SIZES[titleblock?.size ?? "A1"], sheet.orientation);
  const bounds = printableSheetBounds(size, titleblock);

  if (sheet.viewports.length === 0) {
    const usableH = Math.max(MIN_VIEWPORT_HEIGHT_MM, bounds.height - VIEW_TITLE_CLEARANCE_MM);
    const widthMm = Math.round(Math.min(bounds.width, size.width * 0.7) * 10) / 10;
    const heightMm = Math.round(Math.min(usableH, size.height * 0.65) * 10) / 10;
    const at = {
      x: Math.round(((bounds.left + bounds.right) / 2) * 10) / 10,
      y: Math.round((bounds.bottom + VIEW_TITLE_CLEARANCE_MM + usableH / 2) * 10) / 10,
    };
    return { at, widthMm, heightMm };
  }

  const nextCount = sheet.viewports.length + 1;
  const { cols, rows } = gridShapeFor(Math.max(4, nextCount));
  const slotIndex = sheet.viewports.length % (cols * rows);
  return cellPlacement(bounds, cols, rows, slotIndex);
}

/** Build lightweight miniature line previews (capped at 160 segments) inside `box` (paper mm). */
export function buildViewportMiniLines(
  model: ElementModel,
  view: View,
  box: ViewportPaperBox,
): PreviewLine[] {
  const pad = Math.min(MINI_PADDING_MM, box.width * 0.1, box.height * 0.1);
  const innerLeft = box.x + pad;
  const innerBottom = box.y + pad;
  const innerW = Math.max(10, box.width - pad * 2);
  const innerH = Math.max(10, box.height - pad * 2);

  if (view.type === "schedule") {
    const lines: PreviewLine[] = [];
    const headerY = innerBottom + innerH * 0.88;
    const ruleY = innerBottom + innerH * 0.78;
    lines.push({ x1: innerLeft, y1: headerY, x2: innerLeft + innerW * 0.48, y2: headerY, accent: true });
    lines.push({ x1: innerLeft, y1: ruleY, x2: innerLeft + innerW, y2: ruleY, accent: true });
    const rowCount = 8;
    for (let i = 1; i <= rowCount; i++) {
      const y = ruleY - (i * innerH * 0.72) / (rowCount + 0.5);
      lines.push({ x1: innerLeft, y1: y, x2: innerLeft + innerW, y2: y });
    }
    for (const frac of [0.22, 0.5, 0.76]) {
      const x = innerLeft + innerW * frac;
      const bottomY = ruleY - (rowCount * innerH * 0.72) / (rowCount + 0.5);
      lines.push({ x1: x, y1: ruleY, x2: x, y2: bottomY });
    }
    return lines;
  }

  const raw: { x1: number; y1: number; x2: number; y2: number; accent?: boolean }[] = [];
  const pushSeg = (x1: number, y1: number, x2: number, y2: number, accent = false) => {
    if (raw.length >= MINI_LINE_CAP) return;
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) return;
    if (Math.hypot(x2 - x1, y2 - y1) < 1e-3) return;
    raw.push(accent ? { x1, y1, x2, y2, accent: true } : { x1, y1, x2, y2 });
  };

  for (const grid of model.grids()) {
    pushSeg(grid.start.x, grid.start.y, grid.end.x, grid.end.y);
  }

  for (const el of model.elements()) {
    if (view.level && el.level !== view.level && view.type === "plan") continue;
    if (el.category === "column") {
      const placed = columnAt(model, el);
      if ("at" in placed) {
        const half = 180;
        pushSeg(placed.at.x - half, placed.at.y, placed.at.x + half, placed.at.y);
        pushSeg(placed.at.x, placed.at.y - half, placed.at.x, placed.at.y + half);
      }
      continue;
    }
    const loc = el.location;
    if (!loc) continue;
    if (loc.kind === "line") {
      pushSeg(loc.start.x, loc.start.y, loc.end.x, loc.end.y);
    } else if (loc.kind === "boundary" || loc.kind === "polyline") {
      const pts = loc.points;
      const closed = loc.kind === "boundary";
      const count = closed ? pts.length : pts.length - 1;
      for (let i = 0; i < count; i++) {
        const a = pts[i]!;
        const b = pts[(i + 1) % pts.length]!;
        pushSeg(a.x, a.y, b.x, b.y);
      }
    }
    if (raw.length >= MINI_LINE_CAP - 16) break;
  }

  const overlays = model
    .annotations(view.id)
    .filter((a): a is DetailOverlayAnnotation => a.kind === "detail");
  for (const ov of overlays) {
    const pts = ov.points;
    if (pts.length < 2) continue;
    if (ov.detailKind === "filledRegion" && pts.length === 2) {
      const a = pts[0]!;
      const b = pts[1]!;
      pushSeg(a.x, a.y, b.x, a.y, true);
      pushSeg(b.x, a.y, b.x, b.y, true);
      pushSeg(b.x, b.y, a.x, b.y, true);
      pushSeg(a.x, b.y, a.x, a.y, true);
    } else {
      for (let i = 0; i < pts.length - 1; i++) {
        pushSeg(pts[i]!.x, pts[i]!.y, pts[i + 1]!.x, pts[i + 1]!.y, true);
      }
    }
  }

  if (raw.length === 0) return [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of raw) {
    if (s.x1 < minX) minX = s.x1;
    if (s.x2 < minX) minX = s.x2;
    if (s.y1 < minY) minY = s.y1;
    if (s.y2 < minY) minY = s.y2;
    if (s.x1 > maxX) maxX = s.x1;
    if (s.x2 > maxX) maxX = s.x2;
    if (s.y1 > maxY) maxY = s.y1;
    if (s.y2 > maxY) maxY = s.y2;
  }
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const scale = Math.min(innerW / spanX, innerH / spanY);
  const ox = innerLeft + (innerW - spanX * scale) / 2;
  const oy = innerBottom + (innerH - spanY * scale) / 2;

  return raw.map((s) => ({
    x1: ox + (s.x1 - minX) * scale,
    y1: oy + (s.y1 - minY) * scale,
    x2: ox + (s.x2 - minX) * scale,
    y2: oy + (s.y2 - minY) * scale,
    ...(s.accent ? { accent: true } : {}),
  }));
}

/** Build the complete derived preview snapshot for `sheet`. */
export function buildSheetPreview(model: ElementModel, sheet: Sheet): SheetPreviewModel {
  const titleblock = sheet.titleblockId ? model.titleblock(sheet.titleblockId) : undefined;
  const size = effectiveSheetSize(SHEET_SIZES[titleblock?.size ?? "A1"], sheet.orientation);
  const stripH = titleblockStripHeight(titleblock);
  const revisions = revisionsOnSheet(sheet, model.clouds(), model.revisions());
  const firstView = sheet.viewports[0] ? model.view(sheet.viewports[0].viewId) : undefined;
  const fields = titleblock
    ? titleblockFields(
        titleblock,
        sheet,
        model.project,
        firstView ? scaleLabel(firstView) : "As noted",
        revisionSchedule(revisions),
      )
    : [];
  const missingFieldCount = fields.filter((f) => !f.value).length;

  const viewports: SheetPreviewViewport[] = sheet.viewports.map((vp, idx) => {
    const view = model.view(vp.viewId);
    const box = resolveViewportBox(vp, size);
    const isSchedule = view?.type === "schedule";
    const scaleText = view ? (isSchedule ? "NTS" : scaleLabel(view)) : "";
    const titleText = view
      ? isSchedule
        ? [String(idx + 1), view.name].join(" — ")
        : viewTitle(view, idx + 1, scaleText)
      : vp.viewId;
    const backRef = view && !isSchedule ? resolveBackReference(model, view) : null;
    const backRefText = backRef
      ? t("bim.cd.backRef", {
          index: String(backRef.viewportIndex),
          sheet: backRef.sheetNumber,
        })
      : null;
    const miniLines = view ? buildViewportMiniLines(model, view, box) : [];
    const schedResolved = isSchedule && view ? resolveSchedule(model, view) : null;
    const scheduleRowCount =
      schedResolved && "result" in schedResolved ? schedResolved.result.rowCount : undefined;
    return {
      vp,
      view,
      index: idx + 1,
      box,
      titleText,
      backRefText,
      scaleText,
      isSchedule,
      ...(scheduleRowCount !== undefined ? { scheduleRowCount } : {}),
      ...(vp.renderedImageDataUrl ? { renderedImageDataUrl: vp.renderedImageDataUrl } : {}),
      ...(vp.renderedLabel ? { renderedLabel: vp.renderedLabel } : {}),
      miniLines,
    };
  });

  return {
    size,
    margin: SHEET_BORDER_MM,
    titleblock,
    titleblockStripH: stripH,
    fields,
    missingFieldCount,
    revisions,
    viewports,
  };
}
