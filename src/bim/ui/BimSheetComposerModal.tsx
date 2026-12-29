/**
 * Visual BIM Sheet Composer modal — interactive SVG paper-space layout tool for `.ambd` sheets.
 *
 * Lets drafters create/select sheets, edit sheet number/name/paper size, drag & resize placed
 * viewports with optional 10 mm grid snap, auto-arrange non-overlapping layouts, adjust view
 * scale/detail level/title visibility, preview live model lines & titleblock/revision tables,
 * jump directly to a view for annotation, and publish the sheet to PDF.
 */

import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { failureText } from "../../failureText";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import { Select } from "../../ui/common/Select";
import { auditModelSpecs } from "../element/specLink";
import { useSettingsStore } from "../../state/settingsStore";
import { unitsOf } from "../../state/documents";
import {
  bimScaleOptions,
  displayNumberToMm,
  formatBimScale,
  isImperialUnit,
  mmToDisplayNumber,
  replaceUnitParen,
  type BimDisplayUnit,
} from "../../commands/file/newBimOptions";
import { getStoredServerSession, wsToHttpBase } from "../../net/serverAuth";
import {
  importRedlineTextIntoDrawing,
  mapRedlineToSheetPaper,
  pullPlanroomMarkupsIntoDrawing,
  serializeRedlineResolutionReport,
} from "../views/sheetRedlineSync";
import {
  collectRedlineMarkups,
  redlineOverlayStats,
  toggleRedlineMarkupResolved,
} from "../../io/redlineOverlay";
import { promoteRedlineMarkupToBimIssue } from "../element/redlineToIssue";
import { openSheetInWorkspaceTab } from "../state/sheetTabSession";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState, subscribeBimState } from "../state/bimDocumentStore";
import { DETAIL_LEVELS, type DetailLevel } from "../views/view";
import {
  alreadyPlaced,
  bimSheetSizeForUnits,
  makeSheet,
  orderedSheetSizes,
  SHEET_SIZES,
  sheetSizeLabel,
  TITLEBLOCK_FIELDS,
  TITLEBLOCK_FIELD_ORIGIN,
  TITLEBLOCK_FIELD_PITCH,
  type Sheet,
  type SheetSize,
  type Titleblock,
} from "../views/sheet";
import {
  autoArrangeSheetViewports,
  buildSheetPreview,
  clampViewportToSheet,
  nextViewportPlacement,
  SHEET_GRID_SNAP_MM,
  snapPaperMm,
} from "../views/sheetComposer";
import { publishSheet } from "../views/publish";

type DragState =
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
      readonly startClientX: number;
      readonly startClientY: number;
      readonly startLeft: number;
      readonly startTop: number;
      readonly startW: number;
      readonly startH: number;
    };

export interface BimSheetComposerModalProps {
  readonly open: boolean;
  readonly drawing: Drawing;
  readonly initialSheetId?: string;
  readonly onClose: () => void;
}

export function BimSheetComposerModal({
  open,
  drawing,
  initialSheetId,
  onClose,
}: BimSheetComposerModalProps) {
  useLanguage();
  useSettingsStore((s) => s.units.baseUnit);
  const baseUnit = unitsOf(drawing).baseUnit;
  const imperial = isImperialUnit(baseUnit);
  const paperUnit: BimDisplayUnit = imperial ? "in" : "mm";
  const modalRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const xfdfInputRef = useRef<HTMLInputElement>(null);
  useModalFocus(modalRef, { open });

  const [, bump] = useState(0);
  const [activeSheetId, setActiveSheetId] = useState<string>("");
  const [selectedVpId, setSelectedVpId] = useState<string | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [showRedlines, setShowRedlines] = useState(true);
  const [planroomCode, setPlanroomCode] = useState(
    () => useSettingsStore.getState().drafting.linkedPlanroomCode || "",
  );
  const [pullingRedlines, setPullingRedlines] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  useEffect(() => {
    if (!open) return;
    const state = getBimState(drawing);
    if (!state) return;
    const sheets = state.model.sheets();
    const target =
      (initialSheetId && sheets.find((s) => s.id === initialSheetId)?.id) ||
      sheets[0]?.id ||
      "";
    setActiveSheetId(target);
    setSelectedVpId(null);
    setNotice(null);
    setDrag(null);
  }, [open, initialSheetId, drawing]);

  useEffect(() => {
    if (!drag || !open) return;
    const handleMove = (e: PointerEvent) => {
      const state = getBimState(drawing);
      const svg = svgRef.current;
      if (!state || !svg) return;
      const sheet = state.model.sheet(activeSheetId);
      if (!sheet) return;
      const vp = sheet.viewports.find((item) => item.id === drag.vpId);
      if (!vp) return;
      const tb = sheet.titleblockId ? state.model.titleblock(sheet.titleblockId) : undefined;
      const size = SHEET_SIZES[tb?.size ?? "A1"];
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxMm = ((e.clientX - drag.startClientX) / rect.width) * size.width;
      // SVG Y grows downward while paper-mm Y grows upward
      const dyMm = -((e.clientY - drag.startClientY) / rect.height) * size.height;

      const snapStep = imperial ? 12.7 : SHEET_GRID_SNAP_MM;
      if (drag.kind === "move") {
        let nextCx = drag.startCx + dxMm;
        let nextCy = drag.startCy + dyMm;
        if (snapEnabled) {
          nextCx = snapPaperMm(nextCx, snapStep);
          nextCy = snapPaperMm(nextCy, snapStep);
        }
        vp.at = { x: nextCx, y: nextCy };
        clampViewportToSheet(vp, size, tb);
      } else {
        // Anchor top-left corner while dragging bottom-right corner
        let nextW = drag.startW + dxMm;
        let nextH = drag.startH - dyMm;
        if (snapEnabled) {
          nextW = snapPaperMm(nextW, snapStep);
          nextH = snapPaperMm(nextH, snapStep);
        }
        nextW = Math.max(60, nextW);
        nextH = Math.max(45, nextH);
        vp.widthMm = nextW;
        vp.heightMm = nextH;
        vp.at = {
          x: drag.startLeft + nextW / 2,
          y: drag.startTop - nextH / 2,
        };
        clampViewportToSheet(vp, size, tb);
      }
      bump((n) => n + 1);
    };

    const handleUp = () => {
      const state = getBimState(drawing);
      setDrag(null);
      if (state) {
        notifyBimState(drawing);
        syncEmitted(drawing, state.model, "Move Viewport");
      }
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
  }, [drag, open, activeSheetId, snapEnabled, imperial, drawing]);

  if (!open) return null;
  const state = getBimState(drawing);
  if (!state) return null;

  const model = state.model;
  const sheets = model.sheets();
  const sheet: Sheet | undefined = sheets.find((s) => s.id === activeSheetId) ?? sheets[0];
  const allViews = model.views();
  const unplacedViews = allViews.filter((v) => !alreadyPlaced(sheets, v.id));

  const commit = (label: string) => {
    notifyBimState(drawing);
    syncEmitted(drawing, model, label);
    bump((n) => n + 1);
  };

  const ensureTitleblockForSheet = (
    target: Sheet,
    preferredSize: SheetSize = bimSheetSizeForUnits(imperial),
  ): Titleblock => {
    const existing = target.titleblockId ? model.titleblock(target.titleblockId) : undefined;
    if (existing) return existing;
    const tb: Titleblock = {
      id: model.mint(),
      name: sheetSizeLabel(preferredSize),
      size: preferredSize,
      fields: [...TITLEBLOCK_FIELDS],
    };
    model.addTitleblock(tb);
    target.titleblockId = tb.id;
    return tb;
  };

  const handleNewSheet = () => {
    if (!model.titleblocks().length) {
      const defSz = bimSheetSizeForUnits(imperial);
      model.addTitleblock({
        id: model.mint(),
        name: sheetSizeLabel(defSz),
        size: defSz,
        fields: [...TITLEBLOCK_FIELDS],
      });
    }
    const tb = model.titleblocks()[0];
    const num = ["A", String(101 + sheets.length)].join("");
    const created = makeSheet(
      model.mint(),
      num,
      [t("bim.sheets.defaultTitle"), String(sheets.length + 1)].join(" "),
    );
    if (tb) created.titleblockId = tb.id;
    model.addSheet(created);
    setActiveSheetId(created.id);
    setSelectedVpId(null);
    commit("New Sheet");
  };

  const handlePlaceView = (viewId: string) => {
    if (!sheet || !viewId || alreadyPlaced(sheets, viewId)) return;
    const placement = nextViewportPlacement(model, sheet);
    const vpId = model.mint();
    sheet.viewports.push({
      id: vpId,
      viewId,
      at: placement.at,
      widthMm: placement.widthMm,
      heightMm: placement.heightMm,
      showTitle: true,
    });
    setSelectedVpId(vpId);
    commit("Place View");
  };

  const handlePaperSizeChange = (nextSize: SheetSize) => {
    if (!sheet) return;
    const tb = ensureTitleblockForSheet(sheet, nextSize);
    tb.size = nextSize;
    const paper = SHEET_SIZES[nextSize];
    for (const vp of sheet.viewports) {
      clampViewportToSheet(vp, paper, tb);
    }
    commit(t("bim.sheetComposer.paperSize"));
  };

  const handlePublish = async () => {
    if (!sheet) return;
    setPublishing(true);
    setNotice(null);
    try {
      const res = await publishSheet(drawing, model, sheet, state.issues);
      if (!res.pdf) {
        setNotice({ kind: "err", text: res.refusal ?? t("bim.sheets.redlineFailed") });
        return;
      }
      try {
        const blob = new Blob([new Uint8Array(res.pdf)], { type: "application/pdf" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = [sheet.number, "pdf"].join(".");
        a.click();
        URL.revokeObjectURL(url);
      } catch {
        // Ignore in headless/jsdom
      }
      setNotice({
        kind: "ok",
        text: t("bim.sheetComposer.published", { number: sheet.number }),
      });
    } catch (err) {
      setNotice({ kind: "err", text: failureText(err) });
    } finally {
      setPublishing(false);
    }
  };

  const preview = sheet ? buildSheetPreview(model, sheet) : null;
  const selectedPv = preview?.viewports.find((item) => item.vp.id === selectedVpId) ?? null;
  const redlineItems = collectRedlineMarkups(drawing);
  const redlineStats = redlineOverlayStats(redlineItems);
  const specAudit = auditModelSpecs(model);

  return (
    <ModalPortal onEscape={onClose}>
    <div
      ref={modalRef}
      className="titleblock-modal-backdrop"
      data-testid="bim-sheet-composer-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t("bim.sheetComposer.title")}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 920,
        background: "rgba(0,0,0,0.62)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(1260px, 96vw)",
          height: "min(820px, 92vh)",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 8,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          color: "var(--text)",
          fontSize: 12,
          boxShadow: "0 18px 48px rgba(0,0,0,0.45)",
        }}
      >
        {/* Top Toolbar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 6,
            padding: "8px 12px",
            borderBottom: "1px solid var(--border)",
            background: "var(--bg)",
          }}
        >
          <strong style={{ fontSize: 13, marginRight: 4 }}>{t("bim.sheetComposer.title")}</strong>

          {sheets.length > 0 && (
            <div style={{ width: 170 }}>
              <Select
                ariaLabel={t("bim.sheetComposer.sheetNumber")}
                value={sheet?.id ?? ""}
                options={sheets.map((s) => ({
                  value: s.id,
                  label: [s.number, s.name].join(" — "),
                }))}
                onChange={(val) => {
                  setActiveSheetId(val);
                  setSelectedVpId(null);
                }}
              />
            </div>
          )}

          <button
            type="button"
            data-testid="bim-sheet-composer-new-sheet"
            style={toolbarBtn}
            onClick={handleNewSheet}
          >
            {t("bim.sheets.newSheet")}
          </button>

          <button
            type="button"
            data-testid="bim-sheet-composer-delete-sheet"
            disabled={!sheet || sheets.length <= 1}
            style={{
              ...toolbarBtn,
              color: !sheet || sheets.length <= 1 ? "var(--text-dim)" : "var(--danger, #ef4444)",
              opacity: !sheet || sheets.length <= 1 ? 0.6 : 1,
              cursor: !sheet || sheets.length <= 1 ? "default" : "pointer",
            }}
            onClick={() => {
              if (!sheet || sheets.length <= 1) return;
              const fallback = sheets.find((s) => s.id !== sheet.id);
              model.deleteSheet(sheet.id);
              setActiveSheetId(fallback?.id ?? "");
              setSelectedVpId(null);
              commit("Delete Sheet");
            }}
          >
            {t("bim.viewTemplates.deleteBtn")}
          </button>

          {sheet && (
            <>
              <input
                type="text"
                data-testid="bim-sheet-composer-number"
                aria-label={t("bim.sheetComposer.sheetNumber")}
                value={sheet.number}
                onChange={(e) => {
                  sheet.number = e.target.value;
                  commit("Rename Sheet");
                }}
                style={{ ...toolbarInput, width: 68 }}
              />
              <input
                type="text"
                data-testid="bim-sheet-composer-name"
                aria-label={t("bim.sheetComposer.sheetName")}
                value={sheet.name}
                onChange={(e) => {
                  sheet.name = e.target.value;
                  commit("Rename Sheet");
                }}
                style={{ ...toolbarInput, width: 130 }}
              />
              <div style={{ width: 130 }}>
                <Select
                  ariaLabel={t("bim.sheetComposer.paperSize")}
                  value={preview?.titleblock?.size ?? bimSheetSizeForUnits(imperial)}
                  options={orderedSheetSizes(imperial).map((sz) => ({
                    value: sz,
                    label: sheetSizeLabel(sz),
                  }))}
                  onChange={(val) => handlePaperSizeChange(val as SheetSize)}
                />
              </div>

              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 11,
                  color: "var(--text-dim)",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                <input
                  type="checkbox"
                  data-testid="bim-sheet-snap-toggle"
                  checked={snapEnabled}
                  onChange={(e) => setSnapEnabled(e.target.checked)}
                />
                {imperial
                  ? t("bim.sheetComposer.snapGrid").replace("10 mm", '0.5"')
                  : t("bim.sheetComposer.snapGrid")}
              </label>

              <button
                type="button"
                data-testid="bim-sheet-auto-arrange"
                style={toolbarBtn}
                disabled={sheet.viewports.length === 0}
                onClick={() => {
                  autoArrangeSheetViewports(model, sheet);
                  commit(t("bim.sheetComposer.autoArrange"));
                }}
              >
                {t("bim.sheetComposer.autoArrange")}
              </button>

              <div data-testid="bim-sheet-place-select" style={{ width: 155 }}>
                <Select
                  ariaLabel={t("bim.sheetComposer.placeViewPlaceholder")}
                  value=""
                  options={[
                    { value: "", label: t("bim.sheetComposer.placeViewPlaceholder") },
                    ...unplacedViews.map((v) => ({
                      value: v.id,
                      label: v.name,
                    })),
                  ]}
                  onChange={(val) => {
                    if (val) handlePlaceView(val);
                  }}
                />
              </div>

              {specAudit.findings.length > 0 && (
                <span
                  data-testid="bim-sheet-spec-audit-pill"
                  style={{
                    padding: "3px 7px",
                    borderRadius: 4,
                    border: "1px solid #f59e0b",
                    background: "rgba(245,158,11,0.12)",
                    color: "#d97706",
                    fontSize: 10.5,
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                  }}
                >
                  {t("bim.sheetComposer.specAlerts", { count: String(specAudit.findings.length) })}
                </span>
              )}

              <button
                type="button"
                data-testid="bim-sheet-redline-toggle"
                aria-pressed={showRedlines}
                style={{
                  ...toolbarBtn,
                  borderColor: showRedlines && redlineStats.open > 0 ? "#ef4444" : "var(--border)",
                  color: showRedlines && redlineStats.open > 0 ? "#ef4444" : "var(--text)",
                }}
                onClick={() => setShowRedlines((s) => !s)}
              >
                {t("bim.sheetComposer.redlinesToggle", { count: String(redlineStats.open) })}
              </button>

              <button
                type="button"
                data-testid="bim-sheet-composer-open-tab"
                style={toolbarBtn}
                onClick={() => {
                  openSheetInWorkspaceTab(drawing, sheet.id);
                  onClose();
                }}
              >
                {t("bim.sheetTab.openBtn")}
              </button>

              <button
                type="button"
                data-testid="bim-sheet-composer-publish"
                disabled={publishing}
                style={{
                  ...toolbarBtn,
                  borderColor: "var(--accent)",
                  color: "var(--accent)",
                  fontWeight: 600,
                }}
                onClick={() => void handlePublish().catch(() => {})}
              >
                {publishing ? t("bim.sheets.redlineSending") : t("bim.sheetComposer.publishPdf")}
              </button>
            </>
          )}

          <div style={{ flex: 1 }} />

          <button type="button" style={toolbarBtn} onClick={onClose}>
            {t("bim.assembly.close")}
          </button>
        </div>

        {notice && (
          <div
            style={{
              padding: "4px 12px",
              fontSize: 11,
              borderBottom: "1px solid var(--border)",
              background: notice.kind === "err" ? "rgba(239,68,68,0.12)" : "rgba(34,197,94,0.10)",
              color: notice.kind === "err" ? "var(--danger, #ef4444)" : "var(--text)",
            }}
          >
            {notice.text}
          </div>
        )}

        {/* Main Workspace: Paper Canvas + Right Inspector */}
        {!sheet || !preview ? (
          <div
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 12,
              color: "var(--text-dim)",
            }}
          >
            <span>{t("bim.sheets.none")}</span>
            <button
              type="button"
              style={{ ...toolbarBtn, borderColor: "var(--accent)", color: "var(--accent)" }}
              onClick={handleNewSheet}
            >
              {t("bim.sheets.newSheet")}
            </button>
          </div>
        ) : (
          <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
            {/* Center Interactive SVG Paper Canvas */}
            <div
              style={{
                flex: 1,
                minWidth: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 20,
                background: "color-mix(in srgb, var(--bg) 72%, #1e293b)",
                overflow: "auto",
              }}
              onClick={() => setSelectedVpId(null)}
            >
              <svg
                ref={svgRef}
                data-testid="bim-sheet-canvas-svg"
                viewBox={[0, 0, preview.size.width, preview.size.height].join(" ")}
                style={{
                  width: "100%",
                  height: "100%",
                  maxWidth: "100%",
                  maxHeight: "100%",
                  boxShadow: "0 10px 30px rgba(0,0,0,0.45)",
                  background: "#ffffff",
                  touchAction: "none",
                  userSelect: "none",
                }}
              >
                <defs>
                  <pattern
                    id="bim-sheet-snap-grid"
                    width={SHEET_GRID_SNAP_MM}
                    height={SHEET_GRID_SNAP_MM}
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d={["M", SHEET_GRID_SNAP_MM, "0 L 0 0 0", SHEET_GRID_SNAP_MM].join(" ")}
                      fill="none"
                      stroke="#e2e8f0"
                      strokeWidth="0.4"
                    />
                  </pattern>
                </defs>

                {/* White sheet + optional 10 mm grid */}
                <rect x={0} y={0} width={preview.size.width} height={preview.size.height} fill="#ffffff" />
                {snapEnabled && (
                  <rect
                    x={preview.margin}
                    y={preview.margin}
                    width={preview.size.width - preview.margin * 2}
                    height={preview.size.height - preview.margin * 2}
                    fill="url(#bim-sheet-snap-grid)"
                  />
                )}

                {/* Sheet Border */}
                <rect
                  x={preview.margin}
                  y={preview.margin}
                  width={preview.size.width - preview.margin * 2}
                  height={preview.size.height - preview.margin * 2}
                  fill="none"
                  stroke="#334155"
                  strokeWidth="1.2"
                />

                {/* Titleblock Strip Preview */}
                {preview.titleblock && (
                  <g>
                    <rect
                      x={preview.margin}
                      y={preview.size.height - preview.titleblockStripH}
                      width={preview.size.width - preview.margin * 2}
                      height={preview.titleblockStripH - preview.margin}
                      fill="#f8fafc"
                      stroke="#64748b"
                      strokeWidth="0.7"
                    />
                    {preview.fields.slice(0, 6).map((f, idx) => {
                      const paperY = TITLEBLOCK_FIELD_ORIGIN + idx * TITLEBLOCK_FIELD_PITCH;
                      const svgY = preview.size.height - paperY;
                      return (
                        <text
                          key={f.field}
                          x={preview.margin + 4}
                          y={svgY}
                          fontSize={3.6}
                          fill={f.value ? "#0f172a" : "#dc2626"}
                          fontFamily="ui-sans-serif, system-ui, sans-serif"
                        >
                          {[f.field, f.value || "—"].join(": ")}
                        </text>
                      );
                    })}
                    {preview.missingFieldCount > 0 && (
                      <g>
                        <rect
                          x={preview.margin + 116}
                          y={preview.size.height - preview.margin - 11}
                          width={64}
                          height={9}
                          rx={1.5}
                          fill="#fef2f2"
                          stroke="#dc2626"
                          strokeWidth="0.4"
                        />
                        <text
                          x={preview.margin + 119}
                          y={preview.size.height - preview.margin - 4.2}
                          fontSize={6.5}
                          fill="#dc2626"
                          fontWeight={700}
                          fontFamily="ui-sans-serif, system-ui, sans-serif"
                        >
                          {t("bim.sheetComposer.missingFields", { count: String(preview.missingFieldCount) })}
                        </text>
                      </g>
                    )}
                  </g>
                )}

                {/* Revision Schedule Table Preview */}
                {preview.revisions.length > 0 && (() => {
                  const tblW = Math.min(180, preview.size.width * 0.25);
                  const rowH = 6;
                  const rows = preview.revisions.slice(-5);
                  const tblH = (rows.length + 1) * rowH;
                  const x0 = preview.size.width - preview.margin - tblW;
                  const yTop = preview.size.height - (preview.margin + tblH);
                  return (
                    <g>
                      <rect x={x0} y={yTop} width={tblW} height={tblH} fill="#f8fafc" stroke="#334155" strokeWidth="0.7" />
                      <line x1={x0} y1={yTop + rowH} x2={x0 + tblW} y2={yTop + rowH} stroke="#334155" strokeWidth="0.6" />
                      <text x={x0 + 2} y={yTop + 4.3} fontSize={3.2} fontWeight={700} fill="#0f172a">
                        {["REV", "DATE", "DESCRIPTION"].join(" · ")}
                      </text>
                      {rows.map((rev, idx) => (
                        <text
                          key={rev.id}
                          x={x0 + 2}
                          y={yTop + rowH * (idx + 1) + 4.2}
                          fontSize={3.0}
                          fill="#334155"
                        >
                          {[rev.number, rev.date, rev.description].join(" · ")}
                        </text>
                      ))}
                    </g>
                  );
                })()}

                {/* Empty hint */}
                {preview.viewports.length === 0 && (
                  <text
                    x={preview.size.width / 2}
                    y={preview.size.height / 2}
                    textAnchor="middle"
                    fontSize={12}
                    fill="#94a3b8"
                    fontFamily="ui-sans-serif, system-ui, sans-serif"
                  >
                    {t("bim.sheetComposer.emptySheet")}
                  </text>
                )}

                {/* Placed Viewports */}
                {preview.viewports.map((pv) => {
                  const svgLeft = pv.box.x;
                  const svgTop = preview.size.height - (pv.box.y + pv.box.height);
                  const isSelected = pv.vp.id === selectedVpId;
                  const handleSize = 10;
                  return (
                    <g
                      key={pv.vp.id}
                      data-testid={["bim-sheet-vp", pv.vp.id].join("-")}
                      style={{ cursor: drag?.kind === "move" && drag.vpId === pv.vp.id ? "grabbing" : "grab" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedVpId(pv.vp.id);
                      }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedVpId(pv.vp.id);
                        setDrag({
                          kind: "move",
                          vpId: pv.vp.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          startCx: pv.box.cx,
                          startCy: pv.box.cy,
                        });
                      }}
                    >
                      <rect
                        x={svgLeft}
                        y={svgTop}
                        width={pv.box.width}
                        height={pv.box.height}
                        fill={isSelected ? "rgba(56,189,248,0.10)" : "rgba(15,23,42,0.03)"}
                        stroke={isSelected ? "#0284c7" : "#475569"}
                        strokeWidth={isSelected ? 1.8 : 0.9}
                      />

                      {pv.miniLines.map((ln, idx) => (
                        <line
                          key={idx}
                          x1={ln.x1}
                          y1={preview.size.height - ln.y1}
                          x2={ln.x2}
                          y2={preview.size.height - ln.y2}
                          stroke={ln.accent ? "#0284c7" : "#334155"}
                          strokeWidth={ln.accent ? 0.9 : 0.55}
                          strokeOpacity={ln.accent ? 0.95 : 0.78}
                        />
                      ))}

                      {pv.vp.showTitle && (
                        <>
                          <text
                            x={svgLeft + 1}
                            y={svgTop + pv.box.height + 6.5}
                            fontSize={4.8}
                            fontWeight={600}
                            fill="#0f172a"
                            fontFamily="ui-sans-serif, system-ui, sans-serif"
                          >
                            {pv.titleText}
                          </text>
                          {pv.backRefText && (
                            <text
                              x={svgLeft + 1}
                              y={svgTop + pv.box.height + 11.2}
                              fontSize={3.6}
                              fill="#0284c7"
                              fontFamily="ui-sans-serif, system-ui, sans-serif"
                            >
                              {pv.backRefText}
                            </text>
                          )}
                        </>
                      )}

                      {/* Corner resize handle */}
                      <rect
                        data-testid={["bim-sheet-vp-resize", pv.vp.id].join("-")}
                        x={svgLeft + pv.box.width - handleSize}
                        y={svgTop + pv.box.height - handleSize}
                        width={handleSize}
                        height={handleSize}
                        fill={isSelected ? "#0284c7" : "#64748b"}
                        style={{ cursor: "nwse-resize" }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedVpId(pv.vp.id);
                          setDrag({
                            kind: "resize",
                            vpId: pv.vp.id,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            startLeft: pv.box.x,
                            startTop: pv.box.y + pv.box.height,
                            startW: pv.box.width,
                            startH: pv.box.height,
                          });
                        }}
                      />
                    </g>
                  );
                })}

                {/* Redline Markup Pins Overlay */}
                {showRedlines &&
                  redlineItems.map((item, idx) => {
                    const pos = mapRedlineToSheetPaper(item, preview.size, preview.margin, idx);
                    const px = pos.x;
                    const py = pos.y;
                    const fill = item.resolved ? "#16a34a" : "#ef4444";
                    return (
                      <g
                        key={item.entityId}
                        data-testid={["bim-sheet-redline-pin", item.entityId].join("-")}
                        style={{ cursor: "pointer" }}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleRedlineMarkupResolved(drawing, item.entityId);
                          bump((n) => n + 1);
                        }}
                      >
                        <circle cx={px} cy={py} r={5.5} fill={fill} stroke="#ffffff" strokeWidth={1.1} />
                        <text
                          x={px}
                          y={py + 1.8}
                          textAnchor="middle"
                          fontSize={4.2}
                          fontWeight={700}
                          fill="#ffffff"
                          fontFamily="ui-sans-serif, system-ui, sans-serif"
                        >
                          {String(idx + 1)}
                        </text>
                      </g>
                    );
                  })}
              </svg>
            </div>

            {/* Right Inspector Rail */}
            <aside
              style={{
                width: 248,
                flexShrink: 0,
                borderLeft: "1px solid var(--border)",
                background: "var(--bg)",
                padding: 12,
                display: "flex",
                flexDirection: "column",
                gap: 10,
                overflowY: "auto",
              }}
            >
              {selectedPv ? (
                <>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "var(--text-dim)" }}>
                      {t("bim.sheetComposer.selectedVp")}
                    </span>
                    <strong style={{ fontSize: 13 }}>{selectedPv.view?.name ?? selectedPv.vp.viewId}</strong>
                    {selectedPv.view && (
                      <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{selectedPv.view.type}</span>
                    )}
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                    <label style={fieldCol}>
                      <span style={fieldLbl}>{`X (${paperUnit})`}</span>
                      <input
                        type="number"
                        step={imperial ? 0.25 : 5}
                        style={railInput}
                        value={mmToDisplayNumber(selectedPv.box.cx, paperUnit)}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isFinite(v)) return;
                          selectedPv.vp.at = {
                            x: displayNumberToMm(v, paperUnit),
                            y: selectedPv.box.cy,
                          };
                          clampViewportToSheet(selectedPv.vp, preview.size, preview.titleblock);
                          commit("Move Viewport");
                        }}
                      />
                    </label>
                    <label style={fieldCol}>
                      <span style={fieldLbl}>{`Y (${paperUnit})`}</span>
                      <input
                        type="number"
                        step={imperial ? 0.25 : 5}
                        style={railInput}
                        value={mmToDisplayNumber(selectedPv.box.cy, paperUnit)}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isFinite(v)) return;
                          selectedPv.vp.at = {
                            x: selectedPv.box.cx,
                            y: displayNumberToMm(v, paperUnit),
                          };
                          clampViewportToSheet(selectedPv.vp, preview.size, preview.titleblock);
                          commit("Move Viewport");
                        }}
                      />
                    </label>
                    <label style={fieldCol}>
                      <span style={fieldLbl}>{replaceUnitParen(t("bim.sheetComposer.widthMm"), paperUnit)}</span>
                      <input
                        type="number"
                        step={imperial ? 0.25 : 5}
                        data-testid="bim-sheet-vp-width"
                        style={railInput}
                        value={mmToDisplayNumber(selectedPv.box.width, paperUnit)}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isFinite(v) || v <= 0) return;
                          selectedPv.vp.widthMm = displayNumberToMm(v, paperUnit);
                          clampViewportToSheet(selectedPv.vp, preview.size, preview.titleblock);
                          commit("Resize Viewport");
                        }}
                      />
                    </label>
                    <label style={fieldCol}>
                      <span style={fieldLbl}>{replaceUnitParen(t("bim.sheetComposer.heightMm"), paperUnit)}</span>
                      <input
                        type="number"
                        step={imperial ? 0.25 : 5}
                        data-testid="bim-sheet-vp-height"
                        style={railInput}
                        value={mmToDisplayNumber(selectedPv.box.height, paperUnit)}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isFinite(v) || v <= 0) return;
                          selectedPv.vp.heightMm = displayNumberToMm(v, paperUnit);
                          clampViewportToSheet(selectedPv.vp, preview.size, preview.titleblock);
                          commit("Resize Viewport");
                        }}
                      />
                    </label>
                  </div>

                  {selectedPv.view && !selectedPv.isSchedule && (
                    <>
                      <label style={fieldCol}>
                        <span style={fieldLbl}>{t("bim.sheetComposer.scale")}</span>
                        <Select
                          ariaLabel={t("bim.sheetComposer.scale")}
                          value={String(selectedPv.view.scale)}
                          options={bimScaleOptions(baseUnit, selectedPv.view.scale).map((o) => ({
                            value: String(o.denominator),
                            label: o.label,
                          }))}
                          onChange={(val) => {
                            const nextScale = Number(val);
                            if (!Number.isFinite(nextScale) || nextScale <= 0 || !selectedPv.view) return;
                            selectedPv.view.scale = nextScale;
                            commit("View Scale");
                          }}
                        />
                      </label>
                      <label style={fieldCol}>
                        <span style={fieldLbl}>{t("bim.sheetComposer.detailLevel")}</span>
                        <Select
                          ariaLabel={t("bim.sheetComposer.detailLevel")}
                          value={selectedPv.view.detailLevel}
                          options={DETAIL_LEVELS.map((dl) => ({ value: dl, label: dl }))}
                          onChange={(val) => {
                            if (!selectedPv.view) return;
                            selectedPv.view.detailLevel = val as DetailLevel;
                            commit("Detail Level");
                          }}
                        />
                      </label>
                    </>
                  )}

                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      data-testid="bim-sheet-vp-show-title"
                      checked={selectedPv.vp.showTitle}
                      onChange={(e) => {
                        selectedPv.vp.showTitle = e.target.checked;
                        commit(t("bim.sheetComposer.showTitle"));
                      }}
                    />
                    {t("bim.sheetComposer.showTitle")}
                  </label>

                  {selectedPv.view && (
                    <button
                      type="button"
                      data-testid="bim-sheet-vp-activate"
                      style={{
                        ...toolbarBtn,
                        borderColor: "var(--accent)",
                        color: "var(--accent)",
                        fontWeight: 600,
                      }}
                      onClick={() => {
                        if (!selectedPv.view) return;
                        model.setActiveView(selectedPv.view.id);
                        commit("Activate View");
                        onClose();
                      }}
                    >
                      {t("bim.sheetComposer.activateView")}
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="bim-sheet-vp-remove"
                    style={{
                      ...toolbarBtn,
                      color: "var(--danger, #ef4444)",
                    }}
                    onClick={() => {
                      sheet.viewports = sheet.viewports.filter((item) => item.id !== selectedPv.vp.id);
                      setSelectedVpId(null);
                      commit("Remove Viewport");
                    }}
                  >
                    {t("bim.sheets.removeViewport")}
                  </button>
                </>
              ) : (
                <>
                  {preview.viewports.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <span style={fieldLbl}>{t("bim.sheets.heading")}</span>
                      {preview.viewports.map((pv) => (
                        <button
                          key={pv.vp.id}
                          type="button"
                          onClick={() => setSelectedVpId(pv.vp.id)}
                          style={{
                            ...toolbarBtn,
                            textAlign: "left",
                            display: "flex",
                            justifyContent: "space-between",
                            gap: 4,
                          }}
                        >
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {pv.view?.name ?? pv.vp.viewId}
                          </span>
                          <span style={{ color: "var(--text-dim)", fontSize: 10 }}>
                            {pv.view && !pv.isSchedule
                              ? formatBimScale(pv.view.scale, baseUnit)
                              : pv.scaleText}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <span style={fieldLbl}>{t("bim.sheetComposer.unplacedViews")}</span>
                    {unplacedViews.length === 0 ? (
                      <span style={{ fontSize: 11, color: "var(--text-dim)" }}>—</span>
                    ) : (
                      unplacedViews.map((v) => (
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
                            background: "var(--bg-panel)",
                            fontSize: 11,
                          }}
                        >
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {v.name}
                          </span>
                          <button
                            type="button"
                            style={{ ...toolbarBtn, padding: "2px 6px", fontSize: 10.5 }}
                            onClick={() => handlePlaceView(v.id)}
                          >
                            {t("bim.sheetComposer.placeBtn")}
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  <div
                    data-testid="bim-sheet-redlines-rail"
                    style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6 }}
                  >
                    <span style={fieldLbl}>{t("bim.sheetComposer.sheetRedlines")}</span>
                    <div style={{ display: "flex", gap: 4 }}>
                      <button
                        type="button"
                        data-testid="bim-sheet-import-xfdf"
                        style={{ ...toolbarBtn, padding: "2px 6px", fontSize: 10, flex: 1 }}
                        onClick={() => xfdfInputRef.current?.click()}
                      >
                        {t("bim.sheetComposer.importXfdf")}
                      </button>
                      <button
                        type="button"
                        data-testid="bim-sheet-export-redline-status"
                        style={{ ...toolbarBtn, padding: "2px 6px", fontSize: 10, flex: 1 }}
                        onClick={() => {
                          const json = serializeRedlineResolutionReport(drawing, sheet.number);
                          if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
                            try {
                              const blob = new Blob([json], { type: "application/json" });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement("a");
                              a.href = url;
                              a.download = `${sheet.number}-redlines.json`;
                              a.click();
                              URL.revokeObjectURL(url);
                            } catch {
                              // Headless/jsdom environments may omit createObjectURL
                            }
                          }
                          setNotice({ kind: "ok", text: t("bim.sheetComposer.redlineExported") });
                        }}
                      >
                        {t("bim.sheetComposer.exportStatus")}
                      </button>
                      <input
                        ref={xfdfInputRef}
                        type="file"
                        accept=".xfdf,.xml,.json"
                        style={{ display: "none" }}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          void file
                            .text()
                            .then((text) => {
                              const res = importRedlineTextIntoDrawing(drawing, text);
                              if (res.error) {
                                setNotice({ kind: "err", text: res.error });
                                return;
                              }
                              setNotice({
                                kind: "ok",
                                text: t("bim.sheetComposer.xfdfImported", { count: String(res.imported) }),
                              });
                              bump((n) => n + 1);
                            })
                            .catch(() => {});
                          e.target.value = "";
                        }}
                      />
                    </div>
                    <div style={{ display: "flex", gap: 4 }}>
                      <input
                        type="text"
                        aria-label={t("bim.sheetComposer.planroomCode")}
                        placeholder={t("bim.sheetComposer.planroomCode")}
                        value={planroomCode}
                        onChange={(e) => setPlanroomCode(e.target.value)}
                        style={{ ...railInput, flex: 1, minWidth: 0 }}
                      />
                      <button
                        type="button"
                        data-testid="bim-sheet-pull-planroom"
                        disabled={pullingRedlines || !planroomCode.trim()}
                        style={{ ...toolbarBtn, padding: "2px 6px", fontSize: 10 }}
                        onClick={() => {
                          const st = useSettingsStore.getState().drafting;
                          const serverUrl = wsToHttpBase(st.collabServerUrl.trim() || "http://localhost:8080");
                          const identity = getStoredServerSession(serverUrl)?.identity || st.collabDisplayName.trim() || "drafter";
                          setPullingRedlines(true);
                          void pullPlanroomMarkupsIntoDrawing(drawing, {
                            serverUrl,
                            code: planroomCode.trim(),
                            identity,
                          })
                            .then((res) => {
                              if (res.error) {
                                setNotice({ kind: "err", text: res.error });
                                return;
                              }
                              setNotice({
                                kind: "ok",
                                text: t("bim.sheetComposer.planroomPulled", { count: String(res.imported) }),
                              });
                              bump((n) => n + 1);
                            })
                            .catch(() => {})
                            .finally(() => setPullingRedlines(false));
                        }}
                      >
                        {t("bim.sheetComposer.pullPlanroom")}
                      </button>
                    </div>
                    {redlineItems.map((item, idx) => (
                        <div
                          key={item.entityId}
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 4,
                            padding: "5px 6px",
                            borderRadius: 4,
                            border: "1px solid var(--border)",
                            background: "var(--bg-panel)",
                            fontSize: 10.5,
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                            <span
                              style={{
                                width: 8,
                                height: 8,
                                borderRadius: "50%",
                                background: item.resolved ? "#16a34a" : "#ef4444",
                                flexShrink: 0,
                              }}
                            />
                            <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {[String(idx + 1), item.label].join(". ")}
                            </span>
                          </div>
                          <div style={{ display: "flex", gap: 4 }}>
                            <button
                              type="button"
                              data-testid={["bim-sheet-redline-resolve", item.entityId].join("-")}
                              style={{ ...toolbarBtn, padding: "2px 6px", fontSize: 10, flex: 1 }}
                              onClick={() => {
                                toggleRedlineMarkupResolved(drawing, item.entityId);
                                bump((n) => n + 1);
                              }}
                            >
                              {item.resolved ? t("redlineOverlay.reopen") : t("redlineOverlay.resolve")}
                            </button>
                            <button
                              type="button"
                              data-testid={["bim-sheet-redline-promote", item.entityId].join("-")}
                              style={{ ...toolbarBtn, padding: "2px 6px", fontSize: 10, flex: 1 }}
                              onClick={() => {
                                promoteRedlineMarkupToBimIssue(drawing, item);
                                bump((n) => n + 1);
                              }}
                            >
                              {t("bim.redline.promoteBtn")}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                </>
              )}
            </aside>
          </div>
        )}
      </div>
    </div>
    </ModalPortal>
  );
}

const toolbarBtn: React.CSSProperties = {
  padding: "4px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  fontSize: 11,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const toolbarInput: React.CSSProperties = {
  padding: "3px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  fontSize: 11,
};

const railInput: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "3px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  fontSize: 11,
};

const fieldCol: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
};

const fieldLbl: React.CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  textTransform: "uppercase",
  color: "var(--text-dim)",
};
