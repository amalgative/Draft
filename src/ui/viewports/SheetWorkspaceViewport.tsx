/**
 * Dedicated full-canvas **Sheets Studio** viewport (multi-sheet layout style).
 *
 * Replaces the default 2D drawing canvas when the user switches to the `Sheets`
 * workspace mode (`pane:mode: "sheets"`). Supports both:
 *  - **Grid View**: responsive sheet cards with live SVG thumbnails (click to expand)
 *  - **Sheet View**: interactive expanded sheet canvas with viewport drag/resize
 *    (BIM & CAD), scale editing, left-rail Duplicate/Delete/Move Up/Move Down,
 *    collapsible BIM Titleblock Fields editor, one-click Section Cut / Elevation /
 *    Detail Callout / Schedule placement, batch Publish Set PDF, and one-click
 *    return to 2D Paper Space or Model View (syncing workspace mode).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import {
  DEFAULT_APPEARANCE,
  entityBounds,
  type Entity,
  type ViewportEntity,
} from "../../engine/scene/entity";
import {
  defaultSheetIn,
  formatScale,
  makeViewportFields,
  MODEL_SPACE,
  scaleOptions,
  scaleSystemOf,
  type Layout,
} from "../../engine/scene/layout";
import { sheetMargins } from "../../engine/scene/plotPresets";
import { printableArea } from "../../engine/scene/viewportArrangement";
import { viewportViewOf } from "../../engine/render/viewportProjection";
import { PRESET_VIEWS } from "../../engine/render3d/views";
import { captureActive3DRender } from "../../engine/render3d/renderCapture";
import { AddEntitiesCommand, ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { DuplicateLayoutCommand, ReorderLayoutCommand } from "../../engine/commands/layoutCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { plotLayoutsToPdf } from "../../engine/export/plotPdf";
import { bus } from "../../ipc/bus";
import { exportBaseName, setDocumentMode, unitsOf } from "../../state/documents";
import { useSettingsStore } from "../../state/settingsStore";
import { bimScaleOptions, isImperialUnit } from "../../commands/file/newBimOptions";
import {
  getSheetsStudioState,
  subscribeWorkspaceStudios,
  updateSheetsStudioState,
} from "../../state/workspaceStudiosStore";
import { Select } from "../common/Select";
import { TitleblockEditorModal } from "../panels/TitleblockEditorModal";
import { buildTitleblockEntities, TITLEBLOCK_GENERATED_BY } from "../../engine/scene/titleblockBuilder";
import { getBimState, notifyBimState, subscribeBimState } from "../../bim/state/bimDocumentStore";
import { openSheetInWorkspaceTab } from "../../bim/state/sheetTabSession";
import { syncEmitted } from "../../bim/element/sync";
import { makeView } from "../../bim/views/view";
import { makeSchedule } from "../../bim/views/schedule";
import { revisionSchedule, revisionsOnSheet } from "../../bim/views/revision";
import { createDetailCalloutAndPlaceOnSheet } from "../../bim/views/detailCalloutFlow";
import { buildDetailStampEntities, type DetailStampKind } from "../../bim/views/detailStamps";
import {
  alreadyPlaced,
  bimSheetSizeForUnits,
  makeSheet,
  orderedSheetSizes,
  SHEET_SIZES,
  sheetSizeLabel,
  TITLEBLOCK_FIELDS,
  type Sheet,
  type SheetSize,
} from "../../bim/views/sheet";
import {
  autoArrangeSheetViewports,
  buildSheetPreview,
  clampViewportToSheet,
  nextViewportPlacement,
  SHEET_GRID_SNAP_MM,
  snapPaperMm,
  type SheetPreviewModel,
} from "../../bim/views/sheetComposer";
import {
  alignSheetViewports,
  distributeSheetViewports,
  matchSheetViewportScales,
  type SheetAlignMode,
} from "../../bim/views/sheetAlign";
import { publishSheet, publishSheetSet } from "../../bim/views/publish";

type BimDragState =
  | {
      readonly kind: "move";
      readonly vpId: string;
      readonly startClientX: number;
      readonly startClientY: number;
      readonly startCx: number;
      readonly startCy: number;
    }
  | {
      readonly kind: "resize";
      readonly vpId: string;
      readonly corner: "nw" | "ne" | "sw" | "se";
      readonly startClientX: number;
      readonly startClientY: number;
      readonly startLeft: number;
      readonly startTop: number;
      readonly startW: number;
      readonly startH: number;
    };

type CadDragState =
  | {
      readonly kind: "move";
      readonly vpId: string;
      readonly startClientX: number;
      readonly startClientY: number;
      readonly orig: ViewportEntity;
      readonly curX: number;
      readonly curY: number;
      readonly curW: number;
      readonly curH: number;
    }
  | {
      readonly kind: "resize";
      readonly vpId: string;
      readonly startClientX: number;
      readonly startClientY: number;
      readonly orig: ViewportEntity;
      readonly startLeft: number;
      readonly startTop: number;
      readonly curX: number;
      readonly curY: number;
      readonly curW: number;
      readonly curH: number;
    };

function pngBytesToDataUrl(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk)));
  }
  return "data:image/png;base64," + btoa(binary);
}

function downloadPdfBytes(bytes: Uint8Array, fileName: string): void {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return;
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  } catch {
    // headless/jsdom fallback
  }
}

function formatImperialInches(mm: number): string {
  const inches = mm / 25.4;
  if (inches >= 12) {
    const ft = Math.floor(inches / 12);
    const rem = inches - ft * 12;
    return ft + "'-" + rem.toFixed(1) + '"';
  }
  return inches.toFixed(2) + '"';
}

function BimSheetSvg({
  preview,
  selectedVpId,
  interactive,
  imperial,
  autoMeta,
  svgRef,
  snapGuides,
  onSelectVp,
  onStartMove,
  onStartResize,
}: {
  preview: SheetPreviewModel;
  selectedVpId?: string | null;
  interactive?: boolean;
  imperial?: boolean;
  autoMeta?: string | null;
  svgRef?: React.RefObject<SVGSVGElement | null>;
  snapGuides?: { readonly x?: number; readonly y?: number } | null;
  onSelectVp?: (vpId: string | null) => void;
  onStartMove?: (vpId: string, cx: number, cy: number, e: React.PointerEvent) => void;
  onStartResize?: (vpId: string, corner: "nw" | "ne" | "sw" | "se", left: number, top: number, w: number, h: number, e: React.PointerEvent) => void;
}) {
  const { width, height } = preview.size;
  const toSvgY = (yMm: number) => height - yMm;
  const stripY = toSvgY(preview.titleblockStripH);
  const rulerStepMm = imperial ? 25.4 : 25;
  const topTicks: number[] = [];
  const leftTicks: number[] = [];
  if (interactive) {
    for (let x = preview.margin; x <= width - preview.margin + 0.1; x += rulerStepMm) topTicks.push(x);
    for (let y = preview.margin; y <= height - preview.margin + 0.1; y += rulerStepMm) leftTicks.push(y);
  }
  return (
    <svg
      ref={svgRef}
      viewBox={"0 0 " + width + " " + height}
      style={{
        width: "100%",
        height: "100%",
        display: "block",
        background: "#ffffff",
        boxShadow: interactive ? "0 6px 24px rgba(0,0,0,0.22)" : "0 2px 8px rgba(0,0,0,0.14)",
        borderRadius: 2,
        userSelect: "none",
      }}
      onPointerDown={() => {
        if (interactive) onSelectVp?.(null);
      }}
    >
      <rect
        x={preview.margin}
        y={preview.margin}
        width={Math.max(10, width - preview.margin * 2)}
        height={Math.max(10, height - preview.margin * 2)}
        fill="none"
        stroke="#334155"
        strokeWidth={interactive ? 1.2 : 2}
      />
      {interactive && (
        <g pointerEvents="none" opacity={0.5}>
          {topTicks.map((x, idx) => (
            <line
              key={"tx-" + idx}
              x1={x}
              y1={preview.margin}
              x2={x}
              y2={preview.margin + (idx % (imperial ? 6 : 4) === 0 ? 5.5 : 2.8)}
              stroke="#64748b"
              strokeWidth={idx % (imperial ? 6 : 4) === 0 ? 0.7 : 0.45}
            />
          ))}
          {leftTicks.map((y, idx) => (
            <line
              key={"ly-" + idx}
              x1={preview.margin}
              y1={y}
              x2={preview.margin + (idx % (imperial ? 6 : 4) === 0 ? 5.5 : 2.8)}
              y2={y}
              stroke="#64748b"
              strokeWidth={idx % (imperial ? 6 : 4) === 0 ? 0.7 : 0.45}
            />
          ))}
        </g>
      )}
      {preview.titleblockStripH > 0 && (
        <g>
          <rect
            x={preview.margin}
            y={stripY}
            width={Math.max(10, width - preview.margin * 2)}
            height={preview.titleblockStripH}
            fill="#f8fafc"
            stroke="#475569"
            strokeWidth={interactive ? 0.9 : 1.5}
          />
          {interactive &&
            preview.fields.slice(0, 4).map((f, idx) => (
              <text
                key={f.field}
                x={preview.margin + 8 + idx * ((width - preview.margin * 2) / 4)}
                y={stripY + Math.min(18, preview.titleblockStripH * 0.48)}
                fontSize={10}
                fill="#334155"
                fontFamily="system-ui, sans-serif"
              >
                {f.value || f.field}
              </text>
            ))}
          {interactive && autoMeta && (
            <text
              data-testid="sheet-studio-tb-autofields"
              x={width - preview.margin - 8}
              y={stripY + Math.max(14, preview.titleblockStripH - 6)}
              fontSize={8.5}
              fill="#64748b"
              textAnchor="end"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              {autoMeta}
            </text>
          )}
        </g>
      )}
      {preview.viewports.map((vpItem) => {
        const { vp, box, miniLines, titleText, scaleText, isSchedule, scheduleRowCount, renderedImageDataUrl, renderedLabel } = vpItem;
        const svgX = box.x;
        const svgY = toSvgY(box.y + box.height);
        const isSel = selectedVpId === vp.id;
        const displayTitle = isSchedule && scheduleRowCount !== undefined
          ? titleText + " (" + scheduleRowCount + ")"
          : renderedLabel
            ? titleText + " · " + renderedLabel
            : titleText;
        return (
          <g
            key={vp.id}
            style={{ cursor: interactive ? "move" : "pointer" }}
            onPointerDown={(e) => {
              if (!interactive) return;
              e.stopPropagation();
              onSelectVp?.(vp.id);
              onStartMove?.(vp.id, box.cx, box.cy, e);
            }}
          >
            {renderedImageDataUrl && (
              <image
                href={renderedImageDataUrl}
                x={svgX}
                y={svgY}
                width={box.width}
                height={box.height}
                preserveAspectRatio={vp.renderedCropMode === "fit" ? "xMidYMid meet" : "xMidYMid slice"}
              />
            )}
            <rect
              x={svgX}
              y={svgY}
              width={box.width}
              height={box.height}
              fill={renderedImageDataUrl ? "none" : isSel ? "rgba(59,130,246,0.06)" : "rgba(241,245,249,0.5)"}
              stroke={isSel ? "#2563eb" : "#64748b"}
              strokeWidth={isSel ? (interactive ? 2.2 : 3) : interactive ? 1 : 1.6}
              strokeDasharray={renderedImageDataUrl || isSel ? undefined : "6 3"}
            />
            {!renderedImageDataUrl &&
              miniLines.map((ln, i) => (
                <line
                  key={i}
                  x1={ln.x1}
                  y1={toSvgY(ln.y1)}
                  x2={ln.x2}
                  y2={toSvgY(ln.y2)}
                  stroke={ln.accent ? "#0284c7" : "#1e293b"}
                  strokeWidth={ln.accent ? 1.2 : 0.8}
                />
              ))}
            {isSchedule && scheduleRowCount !== undefined && (
              <text
                x={svgX + box.width - 8}
                y={svgY + 12}
                fontSize={interactive ? 8.5 : 10}
                fill="#0284c7"
                fontWeight={600}
                textAnchor="end"
                fontFamily="system-ui, sans-serif"
              >
                {t("sheetStudio.scheduleRowsBadge", { count: String(scheduleRowCount) })}
              </text>
            )}
            {interactive && (
              <text
                x={svgX + 6}
                y={svgY + box.height + 10}
                fontSize={9}
                fill="#0f172a"
                fontWeight={600}
                fontFamily="system-ui, sans-serif"
              >
                {displayTitle + "  " + scaleText}
              </text>
            )}
            {interactive && isSel &&
              ([
                ["nw", svgX, svgY, "nwse-resize"],
                ["ne", svgX + box.width - 10, svgY, "nesw-resize"],
                ["sw", svgX, svgY + box.height - 10, "nesw-resize"],
                ["se", svgX + box.width - 10, svgY + box.height - 10, "nwse-resize"],
              ] as const).map(([corner, hx, hy, cursor]) => (
                <rect
                  key={corner}
                  data-testid={"sheets-studio-resize-" + corner}
                  x={hx}
                  y={hy}
                  width={10}
                  height={10}
                  fill="#2563eb"
                  style={{ cursor }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onStartResize?.(vp.id, corner, svgX, svgY, box.width, box.height, e);
                  }}
                />
              ))}
          </g>
        );
      })}
      {snapGuides?.x !== undefined && (
        <line
          data-testid="sheets-studio-snap-guide"
          x1={snapGuides.x}
          y1={0}
          x2={snapGuides.x}
          y2={height}
          stroke="var(--accent)"
          strokeWidth={1.5}
          strokeDasharray="6 4"
          pointerEvents="none"
        />
      )}
      {snapGuides?.y !== undefined && (
        <line
          data-testid="sheets-studio-snap-guide"
          x1={0}
          y1={snapGuides.y}
          x2={width}
          y2={snapGuides.y}
          stroke="var(--accent)"
          strokeWidth={1.5}
          strokeDasharray="6 4"
          pointerEvents="none"
        />
      )}
    </svg>
  );
}

function CadLayoutSvg({
  drawing,
  layout,
  selectedVpId,
  interactive,
  svgRef,
  cadDrag,
  onSelectVp,
  onStartMove,
  onStartResize,
}: {
  drawing: Drawing;
  layout: Layout;
  selectedVpId?: string | null;
  interactive?: boolean;
  svgRef?: React.RefObject<SVGSVGElement | null>;
  cadDrag?: CadDragState | null;
  onSelectVp?: (vpId: string | null) => void;
  onStartMove?: (vp: ViewportEntity, e: React.PointerEvent) => void;
  onStartResize?: (vp: ViewportEntity, left: number, top: number, e: React.PointerEvent) => void;
}) {
  const paper = layout.paper;
  const w = Math.max(1, paper.width);
  const h = Math.max(1, paper.height);
  const vps = [...layout.space.all()].filter((e): e is ViewportEntity => e.type === "viewport");
  const modelEnts = useMemo(() => {
    const segs: { x1: number; y1: number; x2: number; y2: number }[] = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const e of drawing.modelSpace().all()) {
      const b = entityBounds(e);
      if (Number.isFinite(b.minX) && Number.isFinite(b.maxX)) {
        minX = Math.min(minX, b.minX);
        minY = Math.min(minY, b.minY);
        maxX = Math.max(maxX, b.maxX);
        maxY = Math.max(maxY, b.maxY);
      }
      if (segs.length < 80 && e.type === "line") {
        segs.push({ x1: e.a.x, y1: e.a.y, x2: e.b.x, y2: e.b.y });
      }
    }
    return { segs, minX, minY, maxX, maxY, valid: Number.isFinite(minX) && maxX > minX && maxY > minY };
  }, [drawing, vps.length]);

  const toSvgY = (y: number) => h - y;
  const handleSz = Math.max(0.25, Math.min(w, h) * 0.025);
  return (
    <svg
      ref={svgRef}
      viewBox={"0 0 " + w + " " + h}
      style={{
        width: "100%",
        height: "100%",
        display: "block",
        background: "#ffffff",
        boxShadow: interactive ? "0 6px 24px rgba(0,0,0,0.22)" : "0 2px 8px rgba(0,0,0,0.14)",
        borderRadius: 2,
        userSelect: "none",
      }}
      onPointerDown={() => {
        if (interactive) onSelectVp?.(null);
      }}
    >
      <rect
        x={w * 0.03}
        y={h * 0.03}
        width={w * 0.94}
        height={h * 0.94}
        fill="none"
        stroke="#475569"
        strokeWidth={w * 0.003}
      />
      {vps.map((vp) => {
        const dragging = cadDrag && cadDrag.vpId === vp.id;
        const cx = dragging ? cadDrag.curX : vp.center.x;
        const cy = dragging ? cadDrag.curY : vp.center.y;
        const vw = dragging ? cadDrag.curW : vp.width;
        const vh = dragging ? cadDrag.curH : vp.height;
        const vx = cx - vw / 2;
        const vy = toSvgY(cy + vh / 2);
        const isSel = selectedVpId === vp.id;
        return (
          <g
            key={vp.id}
            style={{ cursor: interactive ? "move" : "inherit" }}
            onPointerDown={(e) => {
              if (!interactive) return;
              e.stopPropagation();
              onSelectVp?.(vp.id);
              onStartMove?.(vp, e);
            }}
          >
            <rect
              x={vx}
              y={vy}
              width={vw}
              height={vh}
              fill={isSel ? "rgba(59,130,246,0.08)" : "rgba(241,245,249,0.55)"}
              stroke={isSel ? "#2563eb" : "#64748b"}
              strokeWidth={w * (isSel ? 0.006 : 0.003)}
            />
            {modelEnts.valid &&
              modelEnts.segs.map((s, i) => {
                const mw = modelEnts.maxX - modelEnts.minX;
                const mh = modelEnts.maxY - modelEnts.minY;
                const sx = Math.min((vw * 0.8) / mw, (vh * 0.8) / mh);
                const mcx = (modelEnts.minX + modelEnts.maxX) / 2;
                const mcy = (modelEnts.minY + modelEnts.maxY) / 2;
                const px = (x: number) => cx + (x - mcx) * sx;
                const py = (y: number) => toSvgY(cy + (y - mcy) * sx);
                return (
                  <line
                    key={i}
                    x1={px(s.x1)}
                    y1={py(s.y1)}
                    x2={px(s.x2)}
                    y2={py(s.y2)}
                    stroke="#1e293b"
                    strokeWidth={w * 0.002}
                  />
                );
              })}
            {interactive && (
              <text
                x={vx + w * 0.01}
                y={vy + h * 0.03}
                fontSize={Math.max(0.14, h * 0.025)}
                fill="#0f172a"
                fontFamily="system-ui, sans-serif"
              >
                {(vp.view ? "3D" : "2D") + "  " + formatScale(vp.scale)}
              </text>
            )}
            {interactive && isSel && (
              <rect
                x={vx + vw - handleSz}
                y={vy + vh - handleSz}
                width={handleSz}
                height={handleSz}
                fill="#2563eb"
                style={{ cursor: "nwse-resize" }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onStartResize?.(vp, vx, vy, e);
                }}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function SheetWorkspaceViewport({
  drawing,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  useSettingsStore((s) => s.units.baseUnit);
  const sheetBaseUnit = unitsOf(drawing).baseUnit;
  const sheetImperial = isImperialUnit(sheetBaseUnit);
  const [, bump] = useState(0);
  const [selectedVpId, setSelectedVpId] = useState<string | null>(null);
  const [selectedVpIds, setSelectedVpIds] = useState<string[]>([]);
  const [revPlaceMode, setRevPlaceMode] = useState(false);
  const [busyPdf, setBusyPdf] = useState(false);
  const [cdProgress, setCdProgress] = useState<string | null>(null);
  const [unplacedOpen, setUnplacedOpen] = useState(false);
  const [stampPreview, setStampPreview] = useState(false);
  const [tbOpen, setTbOpen] = useState(false);
  const [cadTbOpen, setCadTbOpen] = useState(false);
  const [detailScale, setDetailScale] = useState<number>(() => (sheetImperial ? 12 : 20));
  const [scheduleCat, setScheduleCat] = useState<"door" | "window" | "room" | "wall" | "column">("door");
  const [snapToMargins, setSnapToMargins] = useState<boolean>(true);
  const [snapGuides, setSnapGuides] = useState<{ readonly x?: number; readonly y?: number } | null>(null);
  const [dragHud, setDragHud] = useState<string | null>(null);
  const [bimDrag, setBimDrag] = useState<BimDragState | null>(null);
  const [cadDrag, setCadDrag] = useState<CadDragState | null>(null);
  const [dragSheetId, setDragSheetId] = useState<string | null>(null);
  const [dragOverSheetId, setDragOverSheetId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameNum, setRenameNum] = useState("");
  const [renameName, setRenameName] = useState("");
  const svgRef = useRef<SVGSVGElement>(null);

  const { subView, activeId } = getSheetsStudioState(drawing);
  const setSubView = (v: "grid" | "sheet") => updateSheetsStudioState(drawing, { subView: v });
  const setActiveId = (v: string) => updateSheetsStudioState(drawing, { activeId: v });

  useEffect(() => {
    const u1 = drawing.subscribe(() => bump((n) => n + 1));
    const u2 = subscribeBimState(drawing, () => bump((n) => n + 1));
    const u3 = subscribeWorkspaceStudios(drawing, () => bump((n) => n + 1));
    return () => {
      u1();
      u2();
      u3();
    };
  }, [drawing]);

  const bimState = getBimState(drawing);
  const isBim = bimState !== null;

  const bimSheets = bimState ? bimState.model.sheets() : [];
  const cadLayouts = isBim ? [] : drawing.layouts();
  const listIds = isBim ? bimSheets.map((s) => s.id) : cadLayouts.map((l) => l.id);

  const resolvedActiveId =
    activeId && listIds.includes(activeId) ? activeId : (listIds[0] ?? "");
  const activeIdx = listIds.indexOf(resolvedActiveId);

  const activeBimSheet: Sheet | undefined = isBim
    ? bimSheets.find((s) => s.id === resolvedActiveId)
    : undefined;
  const activeCadLayout: Layout | undefined = !isBim
    ? cadLayouts.find((l) => l.id === resolvedActiveId)
    : undefined;

  // BIM drag / resize effect
  useEffect(() => {
    if (!bimDrag || !isBim || !bimState || !activeBimSheet) return;
    const tb = activeBimSheet.titleblockId
      ? bimState.model.titleblock(activeBimSheet.titleblockId)
      : undefined;
    const size = SHEET_SIZES[tb?.size ?? "A1"];
    const marginMm = 12;
    const snapTolMm = 6;
    const onMove = (e: PointerEvent) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxMm = ((e.clientX - bimDrag.startClientX) / rect.width) * size.width;
      const dyMm = -((e.clientY - bimDrag.startClientY) / rect.height) * size.height;
      const vp = activeBimSheet.viewports.find((v) => v.id === bimDrag.vpId);
      if (!vp) return;
      let gx: number | undefined;
      let gy: number | undefined;
      const snapStepMm = sheetImperial ? 6.35 : SHEET_GRID_SNAP_MM;
      if (bimDrag.kind === "move") {
        let cx = snapPaperMm(bimDrag.startCx + dxMm, snapStepMm);
        let cy = snapPaperMm(bimDrag.startCy + dyMm, snapStepMm);
        if (snapToMargins) {
          const halfW = (vp.widthMm ?? 240) / 2;
          const halfH = (vp.heightMm ?? 180) / 2;
          if (Math.abs(cx - halfW - marginMm) <= snapTolMm) {
            cx = marginMm + halfW;
            gx = marginMm;
          } else if (Math.abs(cx + halfW - (size.width - marginMm)) <= snapTolMm) {
            cx = size.width - marginMm - halfW;
            gx = size.width - marginMm;
          }
          if (Math.abs(cy + halfH - (size.height - marginMm)) <= snapTolMm) {
            cy = size.height - marginMm - halfH;
            gy = marginMm;
          } else if (Math.abs(cy - halfH - marginMm) <= snapTolMm) {
            cy = marginMm + halfH;
            gy = size.height - marginMm;
          }
        }
        vp.at = { x: cx, y: cy };
      } else {
        const rightEdge = bimDrag.startLeft + bimDrag.startW;
        const bottomEdge = bimDrag.startTop + bimDrag.startH;
        const dyTop = -dyMm;
        let left = bimDrag.startLeft;
        let top = bimDrag.startTop;
        let w = bimDrag.startW;
        let h = bimDrag.startH;
        if (bimDrag.corner === "se" || bimDrag.corner === "ne") {
          w = Math.max(60, snapPaperMm(bimDrag.startW + dxMm, snapStepMm));
          if (snapToMargins && Math.abs(left + w - (size.width - marginMm)) <= snapTolMm) {
            w = Math.max(60, size.width - marginMm - left);
            gx = size.width - marginMm;
          }
        } else {
          w = Math.max(60, snapPaperMm(bimDrag.startW - dxMm, snapStepMm));
          left = rightEdge - w;
          if (snapToMargins && Math.abs(left - marginMm) <= snapTolMm) {
            left = marginMm;
            w = Math.max(60, rightEdge - left);
            gx = marginMm;
          }
        }
        if (bimDrag.corner === "se" || bimDrag.corner === "sw") {
          h = Math.max(45, snapPaperMm(bimDrag.startH + dyTop, snapStepMm));
          if (snapToMargins && Math.abs(top + h - (size.height - marginMm)) <= snapTolMm) {
            h = Math.max(45, size.height - marginMm - top);
            gy = size.height - marginMm;
          }
        } else {
          h = Math.max(45, snapPaperMm(bimDrag.startH - dyTop, snapStepMm));
          top = bottomEdge - h;
          if (snapToMargins && Math.abs(top - marginMm) <= snapTolMm) {
            top = marginMm;
            h = Math.max(45, bottomEdge - top);
            gy = marginMm;
          }
        }
        const bottomMm = size.height - (top + h);
        vp.widthMm = w;
        vp.heightMm = h;
        vp.at = { x: left + w / 2, y: bottomMm + h / 2 };
      }
      clampViewportToSheet(vp, size, tb);
      setSnapGuides(gx !== undefined || gy !== undefined ? { x: gx, y: gy } : null);
      const viewObj = bimState.model.view(vp.viewId);
      const sizeLabel = sheetImperial
        ? formatImperialInches(vp.widthMm ?? 240) + " × " + formatImperialInches(vp.heightMm ?? 180)
        : Math.round(vp.widthMm ?? 240) + "×" + Math.round(vp.heightMm ?? 180) + " mm";
      setDragHud("1:" + String(viewObj?.scale ?? 100) + " · " + sizeLabel);
      notifyBimState(drawing);
    };
    const onUp = () => {
      setBimDrag(null);
      setSnapGuides(null);
      setDragHud(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [bimDrag, isBim, bimState, activeBimSheet, drawing, snapToMargins, sheetImperial]);

  // CAD drag / resize effect
  useEffect(() => {
    if (!cadDrag || isBim || !activeCadLayout) return;
    const paper = activeCadLayout.paper;
    const wPaper = Math.max(1, paper.width);
    const hPaper = Math.max(1, paper.height);
    const onMove = (e: PointerEvent) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dx = ((e.clientX - cadDrag.startClientX) / rect.width) * wPaper;
      const dy = -((e.clientY - cadDrag.startClientY) / rect.height) * hPaper;
      setCadDrag((prev) => {
        if (!prev) return null;
        if (prev.kind === "move") {
          return {
            ...prev,
            curX: prev.orig.center.x + dx,
            curY: prev.orig.center.y + dy,
          };
        }
        const nw = Math.max(wPaper * 0.08, prev.orig.width + dx);
        const nh = Math.max(hPaper * 0.08, prev.orig.height - dy);
        const bottom = hPaper - (prev.startTop + nh);
        return {
          ...prev,
          curW: nw,
          curH: nh,
          curX: prev.startLeft + nw / 2,
          curY: bottom + nh / 2,
        };
      });
    };
    const onUp = () => {
      setCadDrag((prev) => {
        if (!prev) return null;
        const next: ViewportEntity = {
          ...prev.orig,
          center: { x: prev.curX, y: prev.curY },
          width: prev.curW,
          height: prev.curH,
        };
        const prevSpace = drawing.activeSpace;
        drawing.setActiveSpace(activeCadLayout.id);
        historyFor(drawing).execute(
          new ModifyEntitiesCommand(drawing, [prev.orig as Entity], [next as Entity], "EditViewport"),
        );
        drawing.setActiveSpace(prevSpace);
        return null;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [cadDrag?.vpId, cadDrag?.kind, isBim, activeCadLayout, drawing]);

  const handleBackToModel = () => {
    drawing.setActiveSpace(MODEL_SPACE);
    setDocumentMode(drawing, isBim ? "bim" : "drafting");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
  };

  const handleNewSheet = () => {
    if (isBim && bimState) {
      const model = bimState.model;
      let tb = model.titleblocks()[0];
      if (!tb) {
        const defSz = bimSheetSizeForUnits(sheetImperial);
        tb = { id: model.mint(), name: sheetSizeLabel(defSz), size: defSz, fields: [...TITLEBLOCK_FIELDS] };
        model.addTitleblock(tb);
      }
      const nextNum = "A" + String(101 + model.sheets().length);
      const sh = makeSheet(model.mint(), nextNum, t("sheetStudio.viewSheet") + " " + (model.sheets().length + 1));
      sh.titleblockId = tb.id;
      model.addSheet(sh);
      notifyBimState(drawing);
      setActiveId(sh.id);
      setSubView("sheet");
      return;
    }
    const name = t("sheetStudio.viewSheet") + " " + (drawing.layouts().length + 1);
    const created = drawing.addLayout(name, defaultSheetIn(unitsOf(drawing).baseUnit));
    setActiveId(created.id);
    setSubView("sheet");
  };

  const handleDuplicateSheet = (id: string) => {
    if (isBim && bimState) {
      const src = bimState.model.sheet(id);
      if (!src) return;
      const nextNum = "A" + String(101 + bimState.model.sheets().length);
      const copy = makeSheet(bimState.model.mint(), nextNum, src.name + " (2)");
      copy.titleblockId = src.titleblockId;
      bimState.model.addSheet(copy);
      notifyBimState(drawing);
      setActiveId(copy.id);
      return;
    }
    const src = drawing.layout(id);
    if (!src) return;
    const cmd = new DuplicateLayoutCommand(drawing, id, src.name + " (2)");
    historyFor(drawing).execute(cmd);
    if (cmd.made) setActiveId(cmd.made.id);
  };

  const handleDeleteSheet = (id: string) => {
    if (listIds.length <= 1) return;
    if (isBim && bimState) {
      bimState.model.deleteSheet(id);
      notifyBimState(drawing);
      if (resolvedActiveId === id) {
        const next = bimState.model.sheets()[0];
        setActiveId(next?.id ?? "");
      }
      setSelectedVpId(null);
      return;
    }
    drawing.deleteLayout(id);
    if (resolvedActiveId === id) {
      setActiveId(drawing.layouts()[0]?.id ?? "");
    }
    setSelectedVpId(null);
  };

  const handleMoveSheet = (id: string, delta: -1 | 1) => {
    const idx = listIds.indexOf(id);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= listIds.length) return;
    if (isBim && bimState) {
      const a = bimSheets[idx];
      const b = bimSheets[targetIdx];
      if (!a || !b) return;
      const tmp = a.number;
      a.number = b.number;
      b.number = tmp;
      notifyBimState(drawing);
      return;
    }
    historyFor(drawing).execute(new ReorderLayoutCommand(drawing, id, targetIdx));
  };

  const handleReorderSheet = (srcId: string, dstId: string) => {
    if (!srcId || srcId === dstId) return;
    if (isBim && bimState) {
      const srcSheet = bimState.model.sheet(srcId);
      const dstSheet = bimState.model.sheet(dstId);
      if (!srcSheet || !dstSheet) return;
      const tmp = srcSheet.number;
      srcSheet.number = dstSheet.number;
      dstSheet.number = tmp;
      notifyBimState(drawing);
      return;
    }
    const targetIdx = listIds.indexOf(dstId);
    if (targetIdx >= 0) {
      historyFor(drawing).execute(new ReorderLayoutCommand(drawing, srcId, targetIdx));
    }
  };

  const commitSheetRename = (sh: Sheet) => {
    if (!bimState) {
      setRenamingId(null);
      return;
    }
    const nextNum = renameNum.trim();
    const nextName = renameName.trim();
    const dup =
      nextNum.length > 0 &&
      bimSheets.some((item) => item.id !== sh.id && item.number.toLowerCase() === nextNum.toLowerCase());
    if (nextNum && !dup) {
      sh.number = nextNum;
      sh.name = nextName || nextNum;
      notifyBimState(drawing);
    }
    setRenamingId(null);
  };

  const handleStep = (delta: -1 | 1) => {
    if (listIds.length === 0) return;
    const nextIdx = (activeIdx + delta + listIds.length) % listIds.length;
    setActiveId(listIds[nextIdx]!);
    setSelectedVpId(null);
  };

  const handlePublishPdf = async () => {
    if (!isBim || !bimState || !activeBimSheet) return;
    setBusyPdf(true);
    try {
      const res = await publishSheet(drawing, bimState.model, activeBimSheet, bimState.issues);
      if (res.pdf) downloadPdfBytes(res.pdf, activeBimSheet.number + ".pdf");
    } finally {
      setBusyPdf(false);
    }
  };

  const handlePublishSetPdf = async () => {
    setBusyPdf(true);
    try {
      if (isBim && bimState) {
        const res = await publishSheetSet(drawing, bimState.model, bimSheets, bimState.issues);
        if (res.pdf) downloadPdfBytes(res.pdf, exportBaseName(drawing) + "-set.pdf");
      } else if (cadLayouts.length > 0) {
        const res = await plotLayoutsToPdf(
          drawing,
          cadLayouts.map((layout) => ({ layout, bookmarkTitle: layout.name })),
        );
        if (res.bytes) downloadPdfBytes(res.bytes, exportBaseName(drawing) + "-set.pdf");
      }
    } finally {
      setBusyPdf(false);
    }
  };

  const handlePublishCdSet = async () => {
    if (!isBim || !bimState) return;
    setBusyPdf(true);
    setCdProgress("0%");
    try {
      const { buildFullCdSetZip } = await import("../../bim/io/cdSetPackage");
      const res = await buildFullCdSetZip(
        drawing,
        bimState.model,
        bimState.issues,
        (frac) => setCdProgress(String(Math.round(frac * 100)) + "%"),
      );
      if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const copy = new Uint8Array(res.zip.byteLength);
        copy.set(res.zip);
        const blob = new Blob([copy], { type: "application/zip" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = res.fileName;
        a.click();
        URL.revokeObjectURL(url);
      }
      bus.emit("cli:output", {
        text: t("sheetStudio.cdSetExported", { count: String(res.fileCount) }),
        kind: "info",
      });
    } finally {
      setBusyPdf(false);
      setCdProgress(null);
    }
  };

  const placeBimView = (viewId: string) => {
    if (!bimState || !activeBimSheet) return;
    const model = bimState.model;
    const slot = nextViewportPlacement(model, activeBimSheet);
    const vp = {
      id: model.mint(),
      viewId,
      at: slot.at,
      widthMm: slot.widthMm,
      heightMm: slot.heightMm,
      showTitle: true,
    };
    activeBimSheet.viewports.push(vp);
    autoArrangeSheetViewports(model, activeBimSheet);
    setSelectedVpId(vp.id);
    notifyBimState(drawing);
  };

  const createAndPlaceBimCut = (kind: "section" | "elevation") => {
    if (!bimState || !activeBimSheet) return;
    const model = bimState.model;
    const count = model.views().filter((v) => v.type === kind).length + 1;
    const v =
      kind === "section"
        ? makeView(model.mint(), "Section " + count, "section")
        : {
            ...makeView(model.mint(), "Elevation " + count, "elevation"),
            elevationDirection: "south" as const,
          };
    model.addView(v);
    placeBimView(v.id);
    syncEmitted(drawing, model, kind === "section" ? "AddSection" : "AddElevation");
  };

  const createAndPlaceBimSchedule = () => {
    if (!bimState || !activeBimSheet) return;
    const model = bimState.model;
    const count = model.views().filter((v) => v.type === "schedule").length + 1;
    const fieldsByCat: Record<typeof scheduleCat, string[]> = {
      door: ["mark", "type", "level", "width", "height"],
      window: ["mark", "type", "level", "width", "height", "sillHeight"],
      room: ["number", "name", "level", "area"],
      wall: ["type", "level", "thickness", "height", "structural"],
      column: ["type", "level", "width", "depth", "structural"],
    };
    const catLabelMap: Record<typeof scheduleCat, string> = {
      door: t("bim.schedule.category.doors"),
      window: t("bim.schedule.category.windows"),
      room: t("bim.schedule.category.rooms"),
      wall: t("bim.schedule.category.walls"),
      column: t("bim.schedule.category.structure"),
    };
    const v = makeView(model.mint(), catLabelMap[scheduleCat] + " " + count, "schedule");
    v.schedule = makeSchedule(scheduleCat, fieldsByCat[scheduleCat]);
    model.addView(v);
    placeBimView(v.id);
  };

  const createAndPlaceBimCallout = () => {
    if (!bimState || !activeBimSheet) return;
    const res = createDetailCalloutAndPlaceOnSheet(drawing, bimState.model, {
      sheetId: activeBimSheet.id,
      scale: detailScale,
    });
    if (res) {
      setSelectedVpId(res.viewport.id);
      notifyBimState(drawing);
    }
  };

  const createAndPlaceRenderedView = async () => {
    if (!bimState || !activeBimSheet) return;
    const model = bimState.model;
    const png = await captureActive3DRender(1280, 720).catch(() => null);
    const dataUrl = png && png.length > 0 ? pngBytesToDataUrl(png) : undefined;
    const count = model.views().filter((v) => v.type === "threeD").length + 1;
    const viewName = t("sheetStudio.renderedViewDefaultName") + " " + count;
    const v = makeView(model.mint(), viewName, "threeD");
    model.addView(v);
    const slot = nextViewportPlacement(model, activeBimSheet);
    const vp = {
      id: model.mint(),
      viewId: v.id,
      at: slot.at,
      widthMm: slot.widthMm,
      heightMm: slot.heightMm,
      showTitle: true,
      ...(dataUrl ? { renderedImageDataUrl: dataUrl, renderedLabel: t("sheetStudio.renderedLabel") } : {}),
    };
    activeBimSheet.viewports.push(vp);
    autoArrangeSheetViewports(model, activeBimSheet);
    setSelectedVpId(vp.id);
    notifyBimState(drawing);
    bus.emit("cli:output", {
      text: dataUrl
        ? t("sheetStudio.renderedViewPlaced", { sheet: activeBimSheet.number })
        : t("sheetStudio.renderedViewPlaceholder", { sheet: activeBimSheet.number }),
      kind: "info",
    });
  };

  const addDetailStamp = (kind: DetailStampKind) => {
    const ents = buildDetailStampEntities(
      kind,
      { x: 0, y: 0 },
      detailScale * 24,
      detailScale,
      () => drawing.nextId(),
      drawing.activeLayer,
    );
    if (ents.length > 0) {
      drawing.addMany(ents);
      bus.emit("cli:output", { text: t("sheetStudio.stampAdded", { kind }), kind: "info" });
    }
  };

  const addCadViewport = (preset: "plan" | "front" | "right" | "iso") => {
    if (!activeCadLayout) return;
    const area = printableArea(
      activeCadLayout,
      sheetMargins(drawing, activeCadLayout),
      unitsOf(drawing).baseUnit,
    );
    if (!area) return;
    const existingCount = [...activeCadLayout.space.all()].filter((e) => e.type === "viewport").length;
    const cols = 2;
    const rows = 2;
    const col = existingCount % cols;
    const row = Math.floor(existingCount / cols) % rows;
    const totalW = Math.max(1, area.maxX - area.minX);
    const totalH = Math.max(1, area.maxY - area.minY);
    const cellW = totalW / (existingCount === 0 ? 1 : cols) - (existingCount === 0 ? 0 : totalW * 0.02);
    const cellH = totalH / (existingCount === 0 ? 1 : rows) - (existingCount === 0 ? 0 : totalH * 0.02);
    const cx =
      existingCount === 0
        ? (area.minX + area.maxX) / 2
        : area.minX + col * (totalW / cols) + cellW / 2;
    const cy =
      existingCount === 0
        ? (area.minY + area.maxY) / 2
        : area.maxY - row * (totalH / rows) - cellH / 2;

    const ext = drawing.modelSpace().extents({
      selectable: () => true,
      visible: () => true,
      hits: () => false,
      touches: () => false,
    });
    const target = ext
      ? { x: (ext.minX + ext.maxX) / 2, y: (ext.minY + ext.maxY) / 2 }
      : { x: 0, y: 0 };
    const mw = ext ? Math.max(1, ext.maxX - ext.minX) : cellW;
    const mh = ext ? Math.max(1, ext.maxY - ext.minY) : cellH;
    const fitScale = Math.min(cellW / mw, cellH / mh) * 0.85;

    const viewSpec =
      preset === "iso"
        ? viewportViewOf(PRESET_VIEWS.se.azimuth, PRESET_VIEWS.se.elevation)
        : preset === "front"
          ? viewportViewOf(PRESET_VIEWS.front.azimuth, PRESET_VIEWS.front.elevation)
          : preset === "right"
            ? viewportViewOf(PRESET_VIEWS.right.azimuth, PRESET_VIEWS.right.elevation)
            : undefined;

    const vp: ViewportEntity = {
      id: drawing.nextId(),
      layerId: drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields({ x: cx, y: cy }, Math.max(0.5, cellW), Math.max(0.5, cellH), {
        target,
        scale: fitScale,
      }),
      ...(viewSpec ? { view: { ...viewSpec } } : {}),
    };
    const prevSpace = drawing.activeSpace;
    drawing.setActiveSpace(activeCadLayout.id);
    historyFor(drawing).execute(new AddEntitiesCommand(drawing, [vp as Entity], "AddViewport"));
    drawing.setActiveSpace(prevSpace);
    setSelectedVpId(vp.id);
  };

  const removeSelectedVp = () => {
    if (!selectedVpId) return;
    if (isBim && bimState && activeBimSheet) {
      activeBimSheet.viewports = activeBimSheet.viewports.filter((v) => v.id !== selectedVpId);
      setSelectedVpId(null);
      notifyBimState(drawing);
      return;
    }
    if (activeCadLayout) {
      const vp = activeCadLayout.space.get(selectedVpId);
      if (vp) {
        const prevSpace = drawing.activeSpace;
        drawing.setActiveSpace(activeCadLayout.id);
        historyFor(drawing).execute(new ModifyEntitiesCommand(drawing, [vp], [], "RemoveViewport"));
        drawing.setActiveSpace(prevSpace);
      }
      setSelectedVpId(null);
    }
  };

  const selectedBimVp =
    isBim && activeBimSheet && selectedVpId
      ? activeBimSheet.viewports.find((v) => v.id === selectedVpId) ?? null
      : null;
  const selectedBimView =
    selectedBimVp && bimState ? bimState.model.view(selectedBimVp.viewId) ?? null : null;

  const selectedCadVp =
    !isBim && activeCadLayout && selectedVpId
      ? (activeCadLayout.space.get(selectedVpId) as ViewportEntity | undefined) ?? null
      : null;
  const cadScaleChoices = scaleOptions(
    selectedCadVp?.scale ?? 1,
    scaleSystemOf(unitsOf(drawing).baseUnit),
  );

  const renderRailActions = (id: string, idx: number) => (
    <div style={{ display: "inline-flex", gap: 2, marginTop: 3 }}>
      <button
        type="button"
        data-testid={"sheet-studio-up-" + id}
        aria-label={t("sheetStudio.moveUp")}
        title={t("sheetStudio.moveUp")}
        disabled={idx <= 0}
        style={miniBtn}
        onClick={(e) => {
          e.stopPropagation();
          handleMoveSheet(id, -1);
        }}
      >
        ↑
      </button>
      <button
        type="button"
        data-testid={"sheet-studio-down-" + id}
        aria-label={t("sheetStudio.moveDown")}
        title={t("sheetStudio.moveDown")}
        disabled={idx >= listIds.length - 1}
        style={miniBtn}
        onClick={(e) => {
          e.stopPropagation();
          handleMoveSheet(id, 1);
        }}
      >
        ↓
      </button>
      <button
        type="button"
        data-testid={"sheet-studio-dup-" + id}
        aria-label={t("sheetStudio.duplicate")}
        title={t("sheetStudio.duplicate")}
        style={miniBtn}
        onClick={(e) => {
          e.stopPropagation();
          handleDuplicateSheet(id);
        }}
      >
        ⧉
      </button>
      <button
        type="button"
        data-testid={"sheet-studio-del-" + id}
        aria-label={t("sheetStudio.delete")}
        title={t("sheetStudio.delete")}
        disabled={listIds.length <= 1}
        style={{ ...miniBtn, color: listIds.length <= 1 ? "var(--text-dim)" : "var(--danger, #e06c75)" }}
        onClick={(e) => {
          e.stopPropagation();
          handleDeleteSheet(id);
        }}
      >
        ×
      </button>
    </div>
  );

  return (
    <div
      data-testid="sheet-studio-viewport"
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--bg)",
        color: "var(--text)",
        overflow: "hidden",
      }}
    >
      {/* Top Toolbar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "6px 12px",
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
          flexWrap: "wrap",
        }}
      >
        <strong style={{ fontSize: 12.5, marginRight: 6 }}>{t("sheetStudio.title")}</strong>
        <button
          type="button"
          data-testid="sheet-studio-view-grid"
          aria-pressed={subView === "grid"}
          style={toolBtn(subView === "grid")}
          onClick={() => setSubView("grid")}
        >
          {t("sheetStudio.viewGrid")}
        </button>
        <button
          type="button"
          data-testid="sheet-studio-view-single"
          aria-pressed={subView === "sheet"}
          style={toolBtn(subView === "sheet")}
          onClick={() => setSubView("sheet")}
        >
          {t("sheetStudio.viewSheet")}
        </button>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 4, marginLeft: 4 }}>
          <button
            type="button"
            data-testid="sheet-studio-prev"
            aria-label={t("sheetStudio.prev")}
            disabled={listIds.length <= 1}
            style={toolBtn(false)}
            onClick={() => handleStep(-1)}
          >
            ◀
          </button>
          <span style={{ fontSize: 11, fontVariantNumeric: "tabular-nums", color: "var(--text-dim)", minWidth: 36, textAlign: "center" }}>
            {listIds.length > 0 ? activeIdx + 1 + " / " + listIds.length : "0 / 0"}
          </span>
          <button
            type="button"
            data-testid="sheet-studio-next"
            aria-label={t("sheetStudio.next")}
            disabled={listIds.length <= 1}
            style={toolBtn(false)}
            onClick={() => handleStep(1)}
          >
            ▶
          </button>
        </div>
        <button
          type="button"
          data-testid="sheet-studio-new"
          style={{ ...toolBtn(false), borderColor: "var(--accent)", color: "var(--accent)", fontWeight: 600 }}
          onClick={handleNewSheet}
        >
          {t("sheetStudio.newSheet")}
        </button>
        {isBim && (
          <button
            type="button"
            data-testid="sheet-studio-new-dialog"
            style={toolBtn(false)}
            onClick={() => bus.emit("dialog:bimSheetCreate", undefined)}
          >
            {t("bim.quickDialogs.newSheetTitle")}
          </button>
        )}
        <div style={{ flex: 1 }} />
        <button
          type="button"
          data-testid="sheet-studio-open-paperspace"
          style={toolBtn(false)}
          onClick={() => {
            if (isBim && activeBimSheet) {
              openSheetInWorkspaceTab(drawing, activeBimSheet.id);
              return;
            }
            if (activeCadLayout) drawing.setActiveSpace(activeCadLayout.id);
            bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
          }}
        >
          {t("sheetStudio.openPaperSpace")}
        </button>
        {isBim && (
          <button
            type="button"
            data-testid="sheet-studio-open-schedules"
            style={toolBtn(false)}
            onClick={() => bus.emit("pane:mode", { documentId: drawing.id, mode: "schedules" })}
          >
            {t("sheetStudio.openSchedules")}
          </button>
        )}
        {!isBim && activeCadLayout && (
          <button
            type="button"
            data-testid="sheet-studio-cad-tb"
            style={toolBtn(false)}
            onClick={() => setCadTbOpen(true)}
          >
            {t("sheetStudio.cadTitleblock")}
          </button>
        )}
        {isBim && activeBimSheet && (
          <button
            type="button"
            data-testid="sheet-studio-publish-pdf"
            disabled={busyPdf}
            style={toolBtn(false)}
            onClick={() => void handlePublishPdf().catch(() => {})}
          >
            {t("sheetStudio.publishPdf")}
          </button>
        )}
        {isBim && (
          <button
            type="button"
            data-testid="sheet-studio-export-dialog"
            style={toolBtn(false)}
            onClick={() => bus.emit("dialog:bimExport", { tab: "publish" })}
          >
            {t("bim.exportModal.title")}
          </button>
        )}
        <button
          type="button"
          data-testid="sheet-studio-publish-set"
          disabled={busyPdf || listIds.length === 0}
          style={toolBtn(false)}
          onClick={() => void handlePublishSetPdf().catch(() => {})}
        >
          {t("sheetStudio.publishSet")}
        </button>
        {isBim && bimState && (
          <button
            type="button"
            data-testid="sheet-studio-publish-cd"
            disabled={busyPdf}
            style={toolBtn(true)}
            onClick={() => void handlePublishCdSet().catch(() => {})}
          >
            {cdProgress ? t("sheetStudio.publishingCd", { pct: cdProgress }) : t("sheetStudio.publishCdSet")}
          </button>
        )}
        {isBim && bimState && (
          <span
            data-testid="sheet-studio-index-badge"
            style={{
              padding: "2px 6px",
              borderRadius: 10,
              border: "1px solid var(--border)",
              fontSize: 10,
              color: "var(--text-dim)",
              whiteSpace: "nowrap",
            }}
          >
            {t("sheetStudio.indexBadge", {
              count: String(bimSheets.length),
              views: String(bimSheets.reduce((s, sh) => s + sh.viewports.length, 0)),
            })}
          </span>
        )}
        <button
          type="button"
          data-testid="sheet-studio-back-model"
          style={toolBtn(false)}
          onClick={handleBackToModel}
        >
          {t("sheetStudio.backToModel")}
        </button>
      </div>

      {/* Main 3-column Body */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", overflow: "hidden" }}>
        {/* Left Sheet List Rail */}
        <div
          style={{
            width: 215,
            flexShrink: 0,
            borderRight: "1px solid var(--border)",
            background: "var(--bg-panel)",
            overflowY: "auto",
            padding: 8,
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          {isBim
            ? bimSheets.map((sh, idx) => {
                const isSel = sh.id === resolvedActiveId;
                const isRenaming = renamingId === sh.id;
                const isDropTarget = dragOverSheetId === sh.id;
                return (
                  <div
                    key={sh.id}
                    data-testid={"sheet-studio-nav-" + sh.id}
                    draggable={listIds.length > 1 && !isRenaming}
                    onDragStart={(e) => {
                      setDragSheetId(sh.id);
                      e.dataTransfer?.setData("text/plain", sh.id);
                    }}
                    onDragOver={(e) => {
                      if (!dragSheetId || dragSheetId === sh.id) return;
                      e.preventDefault();
                      setDragOverSheetId(sh.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverSheetId === sh.id) setDragOverSheetId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const srcId = dragSheetId || e.dataTransfer?.getData("text/plain");
                      setDragSheetId(null);
                      setDragOverSheetId(null);
                      if (srcId) handleReorderSheet(srcId, sh.id);
                    }}
                    onDragEnd={() => {
                      setDragSheetId(null);
                      setDragOverSheetId(null);
                    }}
                    onClick={() => {
                      setActiveId(sh.id);
                      setSelectedVpId(null);
                    }}
                    onDoubleClick={() => {
                      if (isRenaming) return;
                      setActiveId(sh.id);
                      setSubView("sheet");
                    }}
                    style={{
                      ...navBtn(isSel),
                      ...(isDropTarget ? { borderColor: "var(--accent)", boxShadow: "0 0 0 1px var(--accent)" } : {}),
                      cursor: listIds.length > 1 && !isRenaming ? "grab" : "pointer",
                    }}
                  >
                    {isRenaming ? (
                      <div
                        style={{ display: "flex", flexDirection: "column", gap: 3 }}
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          autoFocus
                          data-testid={"sheet-studio-rename-num-" + sh.id}
                          aria-label={t("bim.sheetComposer.sheetNumber")}
                          value={renameNum}
                          onChange={(e) => setRenameNum(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitSheetRename(sh);
                            else if (e.key === "Escape") setRenamingId(null);
                          }}
                          style={{
                            padding: "2px 4px",
                            fontSize: 11,
                            borderRadius: 3,
                            border: "1px solid var(--accent)",
                            background: "var(--bg)",
                            color: "var(--text)",
                          }}
                        />
                        <input
                          type="text"
                          data-testid={"sheet-studio-rename-name-" + sh.id}
                          aria-label={t("bim.sheetComposer.sheetName")}
                          value={renameName}
                          onChange={(e) => setRenameName(e.target.value)}
                          onBlur={() => commitSheetRename(sh)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitSheetRename(sh);
                            else if (e.key === "Escape") setRenamingId(null);
                          }}
                          style={{
                            padding: "2px 4px",
                            fontSize: 11,
                            borderRadius: 3,
                            border: "1px solid var(--border)",
                            background: "var(--bg)",
                            color: "var(--text)",
                          }}
                        />
                      </div>
                    ) : (
                      <div
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setRenamingId(sh.id);
                          setRenameNum(sh.number);
                          setRenameName(sh.name);
                        }}
                      >
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>{sh.number}</div>
                        <div style={{ fontSize: 11, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {sh.name}
                        </div>
                      </div>
                    )}
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
                        {t("sheetStudio.viewportsCount", { count: String(sh.viewports.length) })}
                      </span>
                      {renderRailActions(sh.id, idx)}
                    </div>
                  </div>
                );
              })
            : cadLayouts.map((ly, idx) => {
                const isSel = ly.id === resolvedActiveId;
                const vpCount = [...ly.space.all()].filter((e) => e.type === "viewport").length;
                const isDropTarget = dragOverSheetId === ly.id;
                return (
                  <div
                    key={ly.id}
                    data-testid={"sheet-studio-nav-" + ly.id}
                    draggable={listIds.length > 1}
                    onDragStart={(e) => {
                      setDragSheetId(ly.id);
                      e.dataTransfer?.setData("text/plain", ly.id);
                    }}
                    onDragOver={(e) => {
                      if (!dragSheetId || dragSheetId === ly.id) return;
                      e.preventDefault();
                      setDragOverSheetId(ly.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverSheetId === ly.id) setDragOverSheetId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const srcId = dragSheetId || e.dataTransfer?.getData("text/plain");
                      setDragSheetId(null);
                      setDragOverSheetId(null);
                      if (srcId) handleReorderSheet(srcId, ly.id);
                    }}
                    onDragEnd={() => {
                      setDragSheetId(null);
                      setDragOverSheetId(null);
                    }}
                    onClick={() => {
                      setActiveId(ly.id);
                      setSelectedVpId(null);
                    }}
                    onDoubleClick={() => {
                      setActiveId(ly.id);
                      setSubView("sheet");
                    }}
                    style={{
                      ...navBtn(isSel),
                      ...(isDropTarget ? { borderColor: "var(--accent)", boxShadow: "0 0 0 1px var(--accent)" } : {}),
                      cursor: listIds.length > 1 ? "grab" : "pointer",
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 11.5 }}>{ly.name}</div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
                        {t("sheetStudio.viewportsCount", { count: String(vpCount) })}
                      </span>
                      {renderRailActions(ly.id, idx)}
                    </div>
                  </div>
                );
              })}
          {isBim && bimState && activeBimSheet && (() => {
            const placed = new Set(bimSheets.flatMap((sh) => sh.viewports.map((v) => v.viewId)));
            const unplaced = bimState.model.views().filter((v) => !placed.has(v.id));
            return (
              <div
                data-testid="sheet-studio-unplaced-drawer"
                style={{ marginTop: 8, paddingTop: 6, borderTop: "1px solid var(--border)" }}
              >
                <button
                  type="button"
                  onClick={() => setUnplacedOpen((v) => !v)}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    border: 0,
                    background: "transparent",
                    color: "var(--text-dim)",
                    fontSize: 10.5,
                    fontWeight: 600,
                    cursor: "pointer",
                    padding: "2px 0",
                  }}
                >
                  {(unplacedOpen ? "▾ " : "▸ ") + t("sheetStudio.unplacedViews", { count: String(unplaced.length) })}
                </button>
                {unplacedOpen && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 3, marginTop: 4 }}>
                    {unplaced.slice(0, 20).map((v) => (
                      <div
                        key={v.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 4,
                          fontSize: 10,
                          padding: "2px 4px",
                          borderRadius: 3,
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                        }}
                      >
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {v.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => placeBimView(v.id)}
                          style={{
                            border: "1px solid var(--border)",
                            background: "var(--bg-elev)",
                            color: "var(--text)",
                            borderRadius: 3,
                            padding: "1px 5px",
                            fontSize: 9.5,
                            cursor: "pointer",
                          }}
                        >
                          {t("sheetStudio.placeBtn")}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        {/* Center Canvas / Grid */}
        <div style={{ flex: 1, minWidth: 0, overflow: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          {listIds.length === 0 ? (
            <div style={{ margin: "auto", textAlign: "center", color: "var(--text-dim)", fontSize: 13 }}>
              <p>{t("sheetStudio.emptySet")}</p>
              <button type="button" style={{ ...toolBtn(true), padding: "6px 14px" }} onClick={handleNewSheet}>
                {t("sheetStudio.newSheet")}
              </button>
            </div>
          ) : subView === "grid" ? (
            <>
              <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("sheetStudio.clickToExpand")}</div>
              <div
                data-testid="sheet-studio-grid"
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
                  gap: 16,
                }}
              >
                {isBim && bimState
                  ? bimSheets.map((sh) => {
                      const prev = buildSheetPreview(bimState.model, sh);
                      const isSel = sh.id === resolvedActiveId;
                      const isDropTarget = dragOverSheetId === sh.id;
                      return (
                        <button
                          key={sh.id}
                          type="button"
                          data-testid={"sheet-studio-card-" + sh.id}
                          draggable={listIds.length > 1}
                          onDragStart={(e) => {
                            setDragSheetId(sh.id);
                            e.dataTransfer?.setData("text/plain", sh.id);
                          }}
                          onDragOver={(e) => {
                            if (!dragSheetId || dragSheetId === sh.id) return;
                            e.preventDefault();
                            setDragOverSheetId(sh.id);
                          }}
                          onDragLeave={() => {
                            if (dragOverSheetId === sh.id) setDragOverSheetId(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const srcId = dragSheetId || e.dataTransfer?.getData("text/plain");
                            setDragSheetId(null);
                            setDragOverSheetId(null);
                            if (srcId) handleReorderSheet(srcId, sh.id);
                          }}
                          onDragEnd={() => {
                            setDragSheetId(null);
                            setDragOverSheetId(null);
                          }}
                          onClick={() => {
                            setActiveId(sh.id);
                            setSubView("sheet");
                          }}
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 8,
                            padding: 10,
                            borderRadius: 6,
                            border: isDropTarget
                              ? "2px solid var(--accent)"
                              : isSel
                                ? "2px solid var(--accent)"
                                : "1px solid var(--border)",
                            background: "var(--bg-panel)",
                            color: "var(--text)",
                            cursor: listIds.length > 1 ? "grab" : "pointer",
                            textAlign: "left",
                          }}
                        >
                          <div style={{ aspectRatio: prev.size.width + " / " + prev.size.height, width: "100%", overflow: "hidden" }}>
                            <BimSheetSvg preview={prev} />
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                            <strong style={{ fontSize: 12 }}>{sh.number + " — " + sh.name}</strong>
                            <span style={{ fontSize: 10.5, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                              {t("sheetStudio.viewportsCount", { count: String(sh.viewports.length) })}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  : cadLayouts.map((ly) => {
                      const paper = ly.paper;
                      const vpCount = [...ly.space.all()].filter((e) => e.type === "viewport").length;
                      const isSel = ly.id === resolvedActiveId;
                      const isDropTarget = dragOverSheetId === ly.id;
                      return (
                        <button
                          key={ly.id}
                          type="button"
                          data-testid={"sheet-studio-card-" + ly.id}
                          draggable={listIds.length > 1}
                          onDragStart={(e) => {
                            setDragSheetId(ly.id);
                            e.dataTransfer?.setData("text/plain", ly.id);
                          }}
                          onDragOver={(e) => {
                            if (!dragSheetId || dragSheetId === ly.id) return;
                            e.preventDefault();
                            setDragOverSheetId(ly.id);
                          }}
                          onDragLeave={() => {
                            if (dragOverSheetId === ly.id) setDragOverSheetId(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const srcId = dragSheetId || e.dataTransfer?.getData("text/plain");
                            setDragSheetId(null);
                            setDragOverSheetId(null);
                            if (srcId) handleReorderSheet(srcId, ly.id);
                          }}
                          onDragEnd={() => {
                            setDragSheetId(null);
                            setDragOverSheetId(null);
                          }}
                          onClick={() => {
                            setActiveId(ly.id);
                            setSubView("sheet");
                          }}
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 8,
                            padding: 10,
                            borderRadius: 6,
                            border: isDropTarget
                              ? "2px solid var(--accent)"
                              : isSel
                                ? "2px solid var(--accent)"
                                : "1px solid var(--border)",
                            background: "var(--bg-panel)",
                            color: "var(--text)",
                            cursor: listIds.length > 1 ? "grab" : "pointer",
                            textAlign: "left",
                          }}
                        >
                          <div style={{ aspectRatio: Math.max(1, paper.width) + " / " + Math.max(1, paper.height), width: "100%", overflow: "hidden" }}>
                            <CadLayoutSvg drawing={drawing} layout={ly} />
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                            <strong style={{ fontSize: 12 }}>{ly.name}</strong>
                            <span style={{ fontSize: 10.5, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                              {t("sheetStudio.viewportsCount", { count: String(vpCount) })}
                            </span>
                          </div>
                        </button>
                      );
                    })}
              </div>
            </>
          ) : (
            <div data-testid="sheet-studio-single" style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1, minHeight: 0 }}>
              {/* Sheet Meta Strip */}
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {isBim && bimState && activeBimSheet && (
                  <>
                    <input
                      type="text"
                      aria-label={t("bim.sheetComposer.sheetNumber")}
                      value={activeBimSheet.number}
                      onChange={(e) => {
                        activeBimSheet.number = e.target.value;
                        notifyBimState(drawing);
                      }}
                      style={{ ...inputStyle, width: 84 }}
                    />
                    <input
                      type="text"
                      aria-label={t("bim.sheetComposer.sheetName")}
                      value={activeBimSheet.name}
                      onChange={(e) => {
                        activeBimSheet.name = e.target.value;
                        notifyBimState(drawing);
                      }}
                      style={{ ...inputStyle, width: 180 }}
                    />
                    <div style={{ width: 124 }}>
                      <Select
                        ariaLabel={t("bim.sheetComposer.paperSize")}
                        value={
                          (activeBimSheet.titleblockId
                            ? bimState.model.titleblock(activeBimSheet.titleblockId)?.size
                            : undefined) ?? bimSheetSizeForUnits(sheetImperial)
                        }
                        options={orderedSheetSizes(sheetImperial).map((sz) => ({
                          value: sz,
                          label: sheetSizeLabel(sz),
                        }))}
                        onChange={(sz) => {
                          const tb = activeBimSheet.titleblockId
                            ? bimState.model.titleblock(activeBimSheet.titleblockId)
                            : undefined;
                          if (tb) {
                            tb.size = sz as SheetSize;
                            notifyBimState(drawing);
                          }
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      data-testid="sheets-studio-snap-margins"
                      aria-pressed={snapToMargins}
                      style={toolBtn(snapToMargins)}
                      onClick={() => setSnapToMargins((v) => !v)}
                    >
                      {t("sheetsStudio.snapToMargins")}
                    </button>
                    <button
                      type="button"
                      data-testid="sheet-studio-orientation-toggle"
                      style={toolBtn(activeBimSheet.orientation === "portrait")}
                      onClick={() => {
                        activeBimSheet.orientation =
                          activeBimSheet.orientation === "portrait" ? "landscape" : "portrait";
                        autoArrangeSheetViewports(bimState.model, activeBimSheet);
                        notifyBimState(drawing);
                      }}
                    >
                      {activeBimSheet.orientation === "portrait"
                        ? t("sheetStudio.orientation.portrait")
                        : t("sheetStudio.orientation.landscape")}
                    </button>
                    <button
                      type="button"
                      data-testid="sheet-studio-auto-arrange"
                      style={toolBtn(false)}
                      onClick={() => {
                        autoArrangeSheetViewports(bimState.model, activeBimSheet);
                        notifyBimState(drawing);
                      }}
                    >
                      {t("sheetStudio.autoArrange")}
                    </button>
                    {activeBimSheet.viewports.length >= 2 && (
                      <div
                        data-testid="sheet-studio-align-bar"
                        style={{ display: "inline-flex", alignItems: "center", gap: 3 }}
                      >
                        {(
                          [
                            ["left", "sheetStudio.align.left"],
                            ["centerX", "sheetStudio.align.centerX"],
                            ["top", "sheetStudio.align.top"],
                            ["bottom", "sheetStudio.align.bottom"],
                          ] as readonly [SheetAlignMode, StringKey][]
                        ).map(([mode, key]) => (
                          <button
                            key={mode}
                            type="button"
                            data-testid={"sheet-studio-align-" + mode}
                            style={{ ...toolBtn(false), padding: "2px 5px", fontSize: 10 }}
                            onClick={() => {
                              const ids =
                                selectedVpIds.length >= 2
                                  ? selectedVpIds
                                  : activeBimSheet.viewports.map((v) => v.id);
                              alignSheetViewports(bimState.model, activeBimSheet, ids, mode);
                              notifyBimState(drawing);
                            }}
                          >
                            {t(key)}
                          </button>
                        ))}
                        {activeBimSheet.viewports.length >= 3 && (
                          <>
                            <button
                              type="button"
                              data-testid="sheet-studio-dist-h"
                              style={{ ...toolBtn(false), padding: "2px 5px", fontSize: 10 }}
                              onClick={() => {
                                const ids =
                                  selectedVpIds.length >= 3
                                    ? selectedVpIds
                                    : activeBimSheet.viewports.map((v) => v.id);
                                distributeSheetViewports(bimState.model, activeBimSheet, ids, "horizontal");
                                notifyBimState(drawing);
                              }}
                            >
                              {t("sheetStudio.align.distH")}
                            </button>
                            <button
                              type="button"
                              data-testid="sheet-studio-dist-v"
                              style={{ ...toolBtn(false), padding: "2px 5px", fontSize: 10 }}
                              onClick={() => {
                                const ids =
                                  selectedVpIds.length >= 3
                                    ? selectedVpIds
                                    : activeBimSheet.viewports.map((v) => v.id);
                                distributeSheetViewports(bimState.model, activeBimSheet, ids, "vertical");
                                notifyBimState(drawing);
                              }}
                            >
                              {t("sheetStudio.align.distV")}
                            </button>
                          </>
                        )}
                        {selectedVpId && (
                          <button
                            type="button"
                            data-testid="sheet-studio-match-scale"
                            style={{ ...toolBtn(false), padding: "2px 5px", fontSize: 10 }}
                            onClick={() => {
                              const ids =
                                selectedVpIds.length >= 2
                                  ? selectedVpIds
                                  : activeBimSheet.viewports.map((v) => v.id);
                              matchSheetViewportScales(bimState.model, activeBimSheet, selectedVpId, ids);
                              notifyBimState(drawing);
                            }}
                          >
                            {t("sheetStudio.align.matchScale")}
                          </button>
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      data-testid="sheet-studio-quick-rev"
                      aria-pressed={revPlaceMode}
                      style={toolBtn(revPlaceMode)}
                      onClick={() => {
                        setRevPlaceMode((v) => !v);
                      }}
                    >
                      {revPlaceMode ? t("sheetStudio.addRevActive") : t("sheetStudio.addRev")}
                    </button>
                    <button
                      type="button"
                      data-testid="sheet-studio-quick-pdf"
                      disabled={busyPdf}
                      style={toolBtn(false)}
                      onClick={() => void handlePublishPdf().catch(() => {})}
                    >
                      {t("sheetStudio.quickPdf")}
                    </button>
                    <button
                      type="button"
                      data-testid="sheet-studio-cover-index"
                      style={toolBtn(false)}
                      onClick={() => {
                        const model = bimState.model;
                        const existing = model.sheets().find((s) => s.number === "G000");
                        if (existing) {
                          setActiveId(existing.id);
                          return;
                        }
                        const tb = activeBimSheet.titleblockId
                          ? model.titleblock(activeBimSheet.titleblockId)
                          : model.titleblocks()[0];
                        const cover = makeSheet(model.mint(), "G000", t("sheetStudio.coverIndexName"));
                        if (tb) cover.titleblockId = tb.id;
                        model.addSheet(cover);
                        setActiveId(cover.id);
                        notifyBimState(drawing);
                        bus.emit("cli:output", { text: t("sheetStudio.coverIndexCreated"), kind: "info" });
                      }}
                    >
                      {t("sheetStudio.coverIndex")}
                    </button>
                    <button
                      type="button"
                      data-testid="sheet-studio-tb-toggle"
                      aria-pressed={tbOpen}
                      style={toolBtn(tbOpen)}
                      onClick={() => setTbOpen((v) => !v)}
                    >
                      {t("sheetStudio.titleblockHeading")}
                    </button>
                  </>
                )}
                {!isBim && activeCadLayout && (
                  <strong style={{ fontSize: 13 }}>{activeCadLayout.name}</strong>
                )}
              </div>

              {/* Inline Quick Titleblock Bar & Place Existing Detail View */}
              {isBim && bimState && activeBimSheet && (
                <div
                  data-testid="sheet-studio-tb-quick"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    flexWrap: "wrap",
                    padding: "5px 8px",
                    borderRadius: 5,
                    border: "1px solid var(--border)",
                    background: "var(--bg-panel)",
                    fontSize: 10.5,
                  }}
                >
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <span style={{ color: "var(--text-dim)" }}>{t("sheetStudio.quickNumber")}</span>
                    <input
                      type="text"
                      data-testid="sheet-studio-quick-number"
                      value={activeBimSheet.number}
                      onChange={(e) => {
                        activeBimSheet.number = e.target.value;
                        notifyBimState(drawing);
                      }}
                      style={{ ...inputStyle, width: 72 }}
                    />
                  </label>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <span style={{ color: "var(--text-dim)" }}>{t("sheetStudio.quickTitle")}</span>
                    <input
                      type="text"
                      data-testid="sheet-studio-quick-title"
                      value={activeBimSheet.name}
                      onChange={(e) => {
                        activeBimSheet.name = e.target.value;
                        notifyBimState(drawing);
                      }}
                      style={{ ...inputStyle, width: 150 }}
                    />
                  </label>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <span style={{ color: "var(--text-dim)" }}>{t("sheetStudio.drawnBy")}</span>
                    <input
                      type="text"
                      data-testid="sheet-studio-quick-drawnby"
                      value={bimState.model.project.drawnBy}
                      onChange={(e) => {
                        bimState.model.project.drawnBy = e.target.value;
                        notifyBimState(drawing);
                      }}
                      style={{ ...inputStyle, width: 96 }}
                    />
                  </label>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <span style={{ color: "var(--text-dim)" }}>{t("sheetStudio.issueDate")}</span>
                    <input
                      type="text"
                      data-testid="sheet-studio-quick-date"
                      value={bimState.model.project.issueDate}
                      onChange={(e) => {
                        bimState.model.project.issueDate = e.target.value;
                        notifyBimState(drawing);
                      }}
                      style={{ ...inputStyle, width: 96 }}
                    />
                  </label>
                  {(() => {
                    const placedIds = new Set(activeBimSheet.viewports.map((v) => v.viewId));
                    const unplaced = bimState.model
                      .views()
                      .filter(
                        (v) =>
                          !placedIds.has(v.id) &&
                          (v.type === "draftingView" || v.type === "callout" || v.type === "section" || v.type === "elevation"),
                      );
                    if (unplaced.length === 0) return null;
                    return (
                      <div style={{ marginLeft: "auto", minWidth: 165 }} data-testid="sheet-studio-place-detail">
                        <Select
                          ariaLabel={t("sheetStudio.placeExistingView")}
                          value=""
                          options={[
                            { value: "", label: t("sheetStudio.placeExistingView") },
                            ...unplaced.map((v) => ({ value: v.id, label: v.name + " (" + v.type + ")" })),
                          ]}
                          onChange={(viewId: string) => {
                            if (viewId) placeBimView(viewId);
                          }}
                        />
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Collapsible BIM Titleblock Fields Editor */}
              {isBim && bimState && tbOpen && (
                <div
                  data-testid="sheet-studio-tb-editor"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))",
                    gap: 6,
                    padding: 8,
                    borderRadius: 5,
                    border: "1px solid var(--border)",
                    background: "var(--bg-panel)",
                  }}
                >
                  {(
                    [
                      ["name", "sheetStudio.projectName"],
                      ["number", "sheetStudio.projectNumber"],
                      ["clientName", "sheetStudio.clientName"],
                      ["drawnBy", "sheetStudio.drawnBy"],
                      ["checkedBy", "sheetStudio.checkedBy"],
                      ["issueDate", "sheetStudio.issueDate"],
                    ] as const
                  ).map(([field, labelKey]) => (
                    <label key={field} style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10 }}>
                      <span style={{ color: "var(--text-dim)" }}>{t(labelKey)}</span>
                      <input
                        type="text"
                        data-testid={"sheet-studio-tb-" + field}
                        value={bimState.model.project[field]}
                        onChange={(e) => {
                          bimState.model.project[field] = e.target.value;
                          notifyBimState(drawing);
                        }}
                        style={inputStyle}
                      />
                    </label>
                  ))}
                </div>
              )}

              {/* Expanded Sheet SVG Canvas */}
              <div
                data-testid="sheet-studio-canvas"
                style={{
                  flex: 1,
                  minHeight: 300,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: 12,
                  borderRadius: 6,
                  background: "var(--bg-elev)",
                  overflow: "auto",
                }}
              >
                {isBim && bimState && activeBimSheet ? (
                  (() => {
                    const prev = buildSheetPreview(bimState.model, activeBimSheet);
                    const shIdx = bimSheets.findIndex((s) => s.id === activeBimSheet.id);
                    const revCount = revisionsOnSheet(activeBimSheet, bimState.model.clouds(), bimState.model.revisions()).length;
                    const scaleVals = Array.from(
                      new Set(prev.viewports.filter((v) => !v.isSchedule && v.scaleText).map((v) => v.scaleText)),
                    );
                    const autoMeta =
                      t("sheetStudio.autoSheetIndex", {
                        index: String(Math.max(1, shIdx + 1)),
                        total: String(Math.max(1, bimSheets.length)),
                      }) +
                      " · " +
                      t("sheetStudio.autoRevCount", { count: String(revCount) }) +
                      (scaleVals.length > 0 ? " · " + scaleVals.join(", ") : "");
                    return (
                      <div style={{ width: "100%", maxWidth: 960, aspectRatio: prev.size.width + " / " + prev.size.height, position: "relative" }}>
                        <BimSheetSvg
                          preview={prev}
                          selectedVpId={selectedVpId}
                          interactive
                          imperial={sheetImperial}
                          autoMeta={autoMeta}
                          svgRef={svgRef}
                          snapGuides={snapGuides}
                          onSelectVp={(vpId) => {
                            if (revPlaceMode && vpId) {
                              const vp = activeBimSheet.viewports.find((v) => v.id === vpId);
                              if (vp) {
                                const model = bimState.model;
                                const revNum = String(model.revisions().length + 1);
                                const revId = model.mint();
                                model.addRevision({
                                  id: revId,
                                  number: "R" + revNum,
                                  date: new Date().toISOString().slice(0, 10),
                                  description: "Sheet " + activeBimSheet.number + " update",
                                  issuedBy: model.project.drawnBy || "",
                                  issued: false,
                                });
                                model.addCloud({
                                  id: model.mint(),
                                  viewId: vp.viewId,
                                  revisionId: revId,
                                  from: { x: 0, y: 0 },
                                  to: { x: 1200, y: 800 },
                                });
                                setRevPlaceMode(false);
                                notifyBimState(drawing);
                                bus.emit("cli:output", {
                                  text: t("sheetStudio.revAdded", { rev: "R" + revNum, sheet: activeBimSheet.number }),
                                  kind: "info",
                                });
                              }
                              return;
                            }
                            setSelectedVpId(vpId);
                            setSelectedVpIds(vpId ? [vpId] : []);
                          }}
                          onStartMove={(vpId, cx, cy, e) => {
                            if (e.shiftKey) {
                              setSelectedVpIds((prev) =>
                                prev.includes(vpId) ? prev.filter((id) => id !== vpId) : [...prev, vpId],
                              );
                              setSelectedVpId(vpId);
                              return;
                            }
                            setBimDrag({ kind: "move", vpId, startClientX: e.clientX, startClientY: e.clientY, startCx: cx, startCy: cy });
                          }}
                          onStartResize={(vpId, corner, left, top, w, h, e) => {
                            setBimDrag({ kind: "resize", vpId, corner, startClientX: e.clientX, startClientY: e.clientY, startLeft: left, startTop: top, startW: w, startH: h });
                          }}
                        />
                        {dragHud && (
                          <div
                            data-testid="sheets-studio-drag-hud"
                            style={{
                              position: "absolute",
                              top: 8,
                              right: 8,
                              padding: "3px 8px",
                              borderRadius: 4,
                              background: "var(--hud-bg)",
                              color: "var(--hud-text)",
                              border: "1px solid var(--hud-border)",
                              boxShadow: "var(--hud-shadow)",
                              fontSize: 11,
                              pointerEvents: "none",
                            }}
                          >
                            {dragHud}
                          </div>
                        )}
                        {stampPreview && (() => {
                          const revs = revisionsOnSheet(activeBimSheet, bimState.model.clouds(), bimState.model.revisions());
                          const latestRev = revs[revs.length - 1];
                          return (
                            <div
                              data-testid="sheet-studio-stamp-overlay"
                              style={{
                                position: "absolute",
                                bottom: 16,
                                right: 16,
                                padding: "8px 12px",
                                border: "2px solid #b91c1c",
                                borderRadius: 4,
                                background: "rgba(255,255,255,0.88)",
                                color: "#991b1b",
                                font: "700 10px/1.35 ui-monospace, SFMono-Regular, Menlo, monospace",
                                textTransform: "uppercase",
                                letterSpacing: 0.6,
                                transform: "rotate(-4deg)",
                                pointerEvents: "none",
                                boxShadow: "0 2px 8px rgba(0,0,0,0.12)",
                              }}
                            >
                              <div>{activeBimSheet.number} · {latestRev ? `REV ${latestRev.number}` : "DRAFT"}</div>
                              <div>{latestRev ? latestRev.date : new Date().toISOString().slice(0, 10)}</div>
                              {latestRev?.description && <div style={{ maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{latestRev.description}</div>}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })()
                ) : activeCadLayout ? (
                  (() => {
                    const paper = activeCadLayout.paper;
                    return (
                      <div style={{ width: "100%", maxWidth: 960, aspectRatio: Math.max(1, paper.width) + " / " + Math.max(1, paper.height) }}>
                        <CadLayoutSvg
                          drawing={drawing}
                          layout={activeCadLayout}
                          selectedVpId={selectedVpId}
                          interactive
                          svgRef={svgRef}
                          cadDrag={cadDrag}
                          onSelectVp={setSelectedVpId}
                          onStartMove={(vp, e) => {
                            setCadDrag({
                              kind: "move",
                              vpId: vp.id,
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              orig: vp,
                              curX: vp.center.x,
                              curY: vp.center.y,
                              curW: vp.width,
                              curH: vp.height,
                            });
                          }}
                          onStartResize={(vp, left, top, e) => {
                            setCadDrag({
                              kind: "resize",
                              vpId: vp.id,
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              orig: vp,
                              startLeft: left,
                              startTop: top,
                              curX: vp.center.x,
                              curY: vp.center.y,
                              curW: vp.width,
                              curH: vp.height,
                            });
                          }}
                        />
                      </div>
                    );
                  })()
                ) : null}
              </div>
              {isBim && bimState && activeBimSheet && (() => {
                const viewIds = new Set(activeBimSheet.viewports.map((v) => v.viewId));
                const cloudsOnSheet = bimState.model.clouds().filter((c) => viewIds.has(c.viewId));
                const revs = revisionsOnSheet(activeBimSheet, bimState.model.clouds(), bimState.model.revisions());
                const summary = revs.length > 0 ? revisionSchedule(revs) : "—";
                return (
                  <div
                    data-testid="sheet-studio-revisions"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "4px 10px",
                      borderRadius: 4,
                      border: "1px solid var(--border)",
                      background: "var(--bg-panel)",
                      fontSize: 11,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                      <strong style={{ color: "var(--text-dim)" }}>{t("sheetStudio.revisionsHeading")}</strong>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{summary}</span>
                      {cloudsOnSheet.length > 0 && (
                        <span
                          style={{
                            padding: "1px 6px",
                            borderRadius: 10,
                            border: "1px solid var(--border)",
                            color: "var(--text-dim)",
                            fontSize: 10,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {t("sheetStudio.linkedIssues", { count: String(cloudsOnSheet.length) })}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      data-testid="sheet-studio-stamp-preview"
                      aria-pressed={stampPreview}
                      style={{ ...toolBtn(stampPreview), padding: "2px 8px", fontSize: 10 }}
                      onClick={() => setStampPreview((v) => !v)}
                    >
                      {t("sheetStudio.stampPreview")}
                    </button>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Right Palette (shown in Sheet View) */}
        {subView === "sheet" && (
          <div
            data-testid="sheet-studio-palette"
            style={{
              width: 248,
              flexShrink: 0,
              borderLeft: "1px solid var(--border)",
              background: "var(--bg-panel)",
              overflowY: "auto",
              padding: 10,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            {isBim && bimState && activeBimSheet ? (
              <>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--text-dim)" }}>
                  {t("sheetStudio.addViewsHeading")}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                  <button
                    type="button"
                    data-testid="sheet-studio-add-section"
                    style={toolBtn(false)}
                    onClick={() => createAndPlaceBimCut("section")}
                  >
                    {t("sheetStudio.newSectionCut")}
                  </button>
                  <button
                    type="button"
                    data-testid="sheet-studio-add-elevation"
                    style={toolBtn(false)}
                    onClick={() => createAndPlaceBimCut("elevation")}
                  >
                    {t("sheetStudio.newElevation")}
                  </button>
                  <div style={{ width: 120, minWidth: 100 }}>
                    <Select
                      ariaLabel={t("sheetStudio.addSchedule")}
                      value={scheduleCat}
                      options={[
                        { value: "door", label: t("bim.schedule.category.doors") },
                        { value: "window", label: t("bim.schedule.category.windows") },
                        { value: "room", label: t("bim.schedule.category.rooms") },
                        { value: "wall", label: t("bim.schedule.category.walls") },
                        { value: "column", label: t("bim.schedule.category.structure") },
                      ]}
                      onChange={(v) => setScheduleCat(v as typeof scheduleCat)}
                    />
                  </div>
                  <button
                    type="button"
                    data-testid="sheet-studio-add-schedule"
                    style={toolBtn(false)}
                    onClick={createAndPlaceBimSchedule}
                  >
                    {t("sheetStudio.addSchedule")}
                  </button>
                  <button
                    type="button"
                    data-testid="sheet-studio-add-callout"
                    style={toolBtn(false)}
                    onClick={createAndPlaceBimCallout}
                  >
                    {t("sheetStudio.addDetailCallout")}
                  </button>
                  <button
                    type="button"
                    data-testid="sheet-studio-add-rendered-view"
                    style={toolBtn(false)}
                    onClick={() => void createAndPlaceRenderedView().catch(() => {})}
                  >
                    {t("sheetStudio.addRenderedView")}
                  </button>
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 2 }}>
                    <button
                      type="button"
                      data-testid="sheet-studio-stamp-breakline"
                      style={{ ...toolBtn(false), flex: "1 1 0", fontSize: 10, padding: "2px 4px" }}
                      onClick={() => addDetailStamp("breakline")}
                    >
                      {t("sheetStudio.stampBreakline")}
                    </button>
                    <button
                      type="button"
                      data-testid="sheet-studio-stamp-insulation"
                      style={{ ...toolBtn(false), flex: "1 1 0", fontSize: 10, padding: "2px 4px" }}
                      onClick={() => addDetailStamp("insulation")}
                    >
                      {t("sheetStudio.stampInsulation")}
                    </button>
                    <button
                      type="button"
                      data-testid="sheet-studio-stamp-section"
                      style={{ ...toolBtn(false), flex: "1 1 0", fontSize: 10, padding: "2px 4px" }}
                      onClick={() => addDetailStamp("sectionMark")}
                    >
                      {t("sheetStudio.stampSection")}
                    </button>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{t("sheetStudio.detailScale")}</span>
                  <div style={{ width: 84 }}>
                    <Select
                      ariaLabel={t("sheetStudio.detailScale")}
                      value={String(detailScale)}
                      options={bimScaleOptions(sheetBaseUnit, detailScale, "detail").map((o) => ({
                        value: String(o.denominator),
                        label: o.label,
                      }))}
                      onChange={(val) => setDetailScale(Number(val) || (sheetImperial ? 12 : 20))}
                    />
                  </div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {bimState.model.views().map((v) => {
                    const placed = alreadyPlaced(bimState.model.sheets(), v.id);
                    return (
                      <div
                        key={v.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 6,
                          padding: "4px 6px",
                          borderRadius: 4,
                          border: "1px solid var(--border)",
                          background: "var(--bg)",
                          fontSize: 11,
                        }}
                      >
                        <div style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {v.name}
                        </div>
                        {placed ? (
                          <span style={{ fontSize: 9.5, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                            {t("sheetStudio.placedBadge")}
                          </span>
                        ) : (
                          <button
                            type="button"
                            data-testid={"sheet-studio-place-view-" + v.id}
                            style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                            onClick={() => placeBimView(v.id)}
                          >
                            {t("sheetStudio.placeOnSheet")}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                {selectedBimVp && selectedBimView && (
                  <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--text-dim)" }}>
                      {t("sheetStudio.selectedVpHeading")}
                    </div>
                    <div style={{ fontSize: 11.5, fontWeight: 600 }}>{selectedBimView.name}</div>
                    {selectedBimVp.renderedImageDataUrl && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <div style={{ display: "flex", gap: 4 }}>
                          <button
                            type="button"
                            data-testid="sheet-studio-rendered-crop-mode"
                            style={{ ...toolBtn(selectedBimVp.renderedCropMode !== "fit"), flex: 1, fontSize: 10, padding: "2px 6px" }}
                            onClick={() => {
                              selectedBimVp.renderedCropMode = selectedBimVp.renderedCropMode === "fit" ? "fill" : "fit";
                              notifyBimState(drawing);
                            }}
                          >
                            {selectedBimVp.renderedCropMode === "fit" ? t("sheetStudio.renderedCropFit") : t("sheetStudio.renderedCropFill")}
                          </button>
                          <button
                            type="button"
                            data-testid="sheet-studio-rendered-aspect-16-9"
                            style={{ ...toolBtn(false), flex: 1, fontSize: 10, padding: "2px 6px" }}
                            onClick={() => {
                              const w = selectedBimVp.widthMm ?? 240;
                              selectedBimVp.heightMm = Math.max(45, Math.round((w * 9) / 16));
                              notifyBimState(drawing);
                            }}
                          >
                            {t("sheetStudio.renderedAspect169")}
                          </button>
                        </div>
                        <button
                          type="button"
                          data-testid="sheet-studio-rendered-refresh"
                          style={{ ...toolBtn(false), fontSize: 10, padding: "2px 6px" }}
                          onClick={() => {
                            void captureActive3DRender(1280, 720)
                              .then((png) => {
                                if (!png || png.length === 0) return;
                                selectedBimVp.renderedImageDataUrl = pngBytesToDataUrl(png);
                                notifyBimState(drawing);
                                bus.emit("cli:output", {
                                  text: t("sheetStudio.renderedRefreshed", { name: selectedBimView.name }),
                                  kind: "info",
                                });
                              })
                              .catch(() => {});
                          }}
                        >
                          {t("sheetStudio.renderedRefresh")}
                        </button>
                      </div>
                    )}
                    <Select
                      ariaLabel={t("sheetStudio.vpScale")}
                      value={String(selectedBimView.scale)}
                      options={bimScaleOptions(sheetBaseUnit, selectedBimView.scale).map((o) => ({
                        value: String(o.denominator),
                        label: o.label,
                      }))}
                      onChange={(val) => {
                        const n = Number(val);
                        if (!Number.isFinite(n) || n <= 0) return;
                        selectedBimView.scale = n;
                        notifyBimState(drawing);
                      }}
                    />
                    <button
                      type="button"
                      data-testid="sheet-studio-edit-detail-view"
                      style={toolBtn(false)}
                      onClick={() => {
                        bimState.model.setActiveView(selectedBimView.id);
                        notifyBimState(drawing);
                        setDocumentMode(drawing, "bim");
                        bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
                      }}
                    >
                      {t("sheetStudio.editDetailView")}
                    </button>
                    <button
                      type="button"
                      data-testid="sheet-studio-remove-vp"
                      style={{ ...toolBtn(false), color: "var(--danger, #e06c75)" }}
                      onClick={removeSelectedVp}
                    >
                      {t("sheetStudio.removeVp")}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--text-dim)" }}>
                  {t("sheetStudio.addViewportHeading")}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <button type="button" data-testid="sheet-studio-cad-add-plan" style={toolBtn(false)} onClick={() => addCadViewport("plan")}>
                    {t("sheetStudio.addPlanVp")}
                  </button>
                  <button type="button" data-testid="sheet-studio-cad-add-front" style={toolBtn(false)} onClick={() => addCadViewport("front")}>
                    {t("sheetStudio.addFrontVp")}
                  </button>
                  <button type="button" data-testid="sheet-studio-cad-add-right" style={toolBtn(false)} onClick={() => addCadViewport("right")}>
                    {t("sheetStudio.addRightVp")}
                  </button>
                  <button type="button" data-testid="sheet-studio-cad-add-iso" style={toolBtn(false)} onClick={() => addCadViewport("iso")}>
                    {t("sheetStudio.addIsoVp")}
                  </button>
                </div>
                {selectedCadVp && activeCadLayout && (
                  <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--text-dim)" }}>
                      {t("sheetStudio.selectedVpHeading")}
                    </div>
                    <Select
                      ariaLabel={t("sheetStudio.vpScale")}
                      value={String(selectedCadVp.scale)}
                      options={[
                        ...(cadScaleChoices.some((o) => o === selectedCadVp.scale)
                          ? []
                          : [{ value: String(selectedCadVp.scale), label: formatScale(selectedCadVp.scale) }]),
                        ...cadScaleChoices.map((o) => ({ value: String(o), label: formatScale(o) })),
                      ]}
                      onChange={(val) => {
                        const n = Number(val);
                        if (!Number.isFinite(n) || n <= 0) return;
                        const next: ViewportEntity = { ...selectedCadVp, scale: n };
                        const prevSpace = drawing.activeSpace;
                        drawing.setActiveSpace(activeCadLayout.id);
                        historyFor(drawing).execute(
                          new ModifyEntitiesCommand(drawing, [selectedCadVp as Entity], [next as Entity], "ScaleViewport"),
                        );
                        drawing.setActiveSpace(prevSpace);
                      }}
                    />
                    <button
                      type="button"
                      data-testid="sheet-studio-remove-vp"
                      style={{ ...toolBtn(false), color: "var(--danger, #e06c75)" }}
                      onClick={removeSelectedVp}
                    >
                      {t("sheetStudio.removeVp")}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {!isBim && activeCadLayout && (
        <TitleblockEditorModal
          open={cadTbOpen}
          initial={{
            paperWidth: activeCadLayout.paper.width,
            paperHeight: activeCadLayout.paper.height,
            margin: Math.min(activeCadLayout.paper.width, activeCadLayout.paper.height) * 0.03,
            layout: "right",
            projectName: exportBaseName(drawing),
            projectNumber: "",
            sheetNumber: String(cadLayouts.indexOf(activeCadLayout) + 1),
            sheetTitle: activeCadLayout.name,
            clientName: "",
            scale: "1:1",
            drawnBy: "",
            issueDate: new Date().toISOString().slice(0, 10),
          }}
          onCancel={() => setCadTbOpen(false)}
          onApply={(cfg) => {
            const prevSpace = drawing.activeSpace;
            drawing.setActiveSpace(activeCadLayout.id);
            const prev = [...activeCadLayout.space.all()].filter((e) => e.generatedBy === TITLEBLOCK_GENERATED_BY);
            const next = buildTitleblockEntities(cfg, drawing.activeLayer);
            historyFor(drawing).execute(
              new ModifyEntitiesCommand(drawing, prev, next, t("sheetStudio.cadTitleblock")),
            );
            drawing.setActiveSpace(prevSpace);
            setCadTbOpen(false);
          }}
        />
      )}
    </div>
  );
}

const toolBtn = (active: boolean): React.CSSProperties => ({
  padding: "4px 9px",
  borderRadius: 4,
  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
  background: active ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg)",
  color: active ? "var(--accent)" : "var(--text)",
  fontSize: 11,
  cursor: "pointer",
  whiteSpace: "nowrap",
});

const miniBtn: React.CSSProperties = {
  padding: "1px 4px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  fontSize: 10,
  lineHeight: 1.2,
  cursor: "pointer",
};

const navBtn = (active: boolean): React.CSSProperties => ({
  display: "flex",
  flexDirection: "column",
  gap: 2,
  padding: "6px 8px",
  borderRadius: 4,
  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
  background: active ? "color-mix(in srgb, var(--accent) 14%, transparent)" : "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  textAlign: "left",
});

const inputStyle: React.CSSProperties = {
  padding: "3px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11.5,
};
