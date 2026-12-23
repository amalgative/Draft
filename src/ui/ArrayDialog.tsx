import { useEffect, useRef, useState } from "react";
import type { Drawing } from "../engine/scene/drawing";
import type { CommandSession } from "../commands/session";
import { entityBounds, type ArrayEntity, type Entity } from "../engine/scene/entity";
import { arrayPlacements, refusedPlacements, type ArrayParams } from "../engine/scene/arrayEntity";
import { ModifyEntitiesCommand } from "../engine/commands/entityCommands";
import { historyFor } from "../engine/commands/historyFor";
import { registry } from "../commands/registry";
import { bypassNextDialog } from "../commands/dialogBypass";
import { useModalFocus } from "./common/modalFocus";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";

export function ArrayDialog({
  open,
  drawing,
  session,
  onClose,
}: {
  open: boolean;
  drawing: Drawing;
  session: CommandSession;
  onClose: () => void;
}) {
  useLanguage();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, { open });

  const [mode, setMode] = useState<"rectangular" | "polar">("rectangular");
  const [columns, setColumns] = useState(4);
  const [rows, setRows] = useState(3);
  const [columnSpacing, setColumnSpacing] = useState(10);
  const [rowSpacing, setRowSpacing] = useState(10);
  const [angleDeg, setAngleDeg] = useState(0);

  const [centerX, setCenterX] = useState(0);
  const [centerY, setCenterY] = useState(0);
  const [count, setCount] = useState(6);
  const [fillDeg, setFillDeg] = useState(360);
  const [rotateItems, setRotateItems] = useState(true);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const sources = [...drawing.selected]
    .map((id) => drawing.get(id))
    .filter((e): e is Entity => e !== undefined && drawing.selectable(e));
  const hasNested = sources.some((s) => s.type === "array");
  const canCreate = sources.length > 0 && !hasNested;

  const totalItems = mode === "rectangular" ? Math.max(1, columns) * Math.max(1, rows) : Math.max(1, count);

  const create = () => {
    if (!canCreate) return;
    const all = sources.map((s) => entityBounds(s));
    const at = {
      x: (Math.min(...all.map((b) => b.minX)) + Math.max(...all.map((b) => b.maxX))) / 2,
      y: (Math.min(...all.map((b) => b.minY)) + Math.max(...all.map((b) => b.maxY))) / 2,
    };
    const params: ArrayParams =
      mode === "rectangular"
        ? {
            kind: "rectangular",
            columns: Math.max(1, Math.round(columns)),
            rows: Math.max(1, Math.round(rows)),
            columnSpacing,
            rowSpacing,
            angle: (angleDeg * Math.PI) / 180,
          }
        : {
            kind: "polar",
            centre: { x: centerX, y: centerY },
            count: Math.max(1, Math.round(count)),
            fill: (fillDeg * Math.PI) / 180,
            rotateItems,
          };
    const made = arrayPlacements(params, at, null);
    if (refusedPlacements(made)) return;
    const id = drawing.nextId();
    const array: ArrayEntity = {
      id,
      type: "array",
      layerId: sources[0]!.layerId,
      color: sources[0]!.color,
      linetype: sources[0]!.linetype,
      lineweight: sources[0]!.lineweight,
      elevation: sources[0]!.elevation,
      at,
      sourceIds: sources.map((s) => s.id),
      params,
      placements: made,
    };
    const after: Entity[] = [array, ...sources.map((s) => ({ ...s, consumedBy: id }))];
    historyFor(drawing).execute(new ModifyEntitiesCommand(drawing, sources, after, "Array"));
    onClose();
  };

  const runCli = () => {
    onClose();
    const def = registry.get("modify.array");
    if (def) {
      bypassNextDialog("modify.array");
      void session.run(def).catch(() => {});
    }
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    padding: "3px 6px",
    borderRadius: 3,
    border: "1px solid var(--border)",
    background: "var(--bg-elev)",
    color: "var(--text)",
    fontSize: 12,
  };

  const rowStyle: React.CSSProperties = {
    display: "grid",
    gridTemplateColumns: "140px minmax(0, 1fr)",
    gap: 8,
    alignItems: "center",
    fontSize: 12,
    marginBottom: 8,
  };

  return (
    <div
      className="modal-backdrop"
      data-testid="array-dialog"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("arrayDialog.title")}
        style={{ width: 420, maxWidth: "calc(100vw - 32px)", maxHeight: "calc(100vh - 48px)", display: "flex", flexDirection: "column" }}
      >
        <div className="modal-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>{t("arrayDialog.title")}</span>
          <button type="button" className="btn-sm" onClick={onClose} aria-label={t("dialog.close")}>
            ×
          </button>
        </div>
        <div className="modal-body" style={{ overflowY: "auto", padding: "12px 16px" }}>
          <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
            <button
              type="button"
              className={mode === "rectangular" ? "btn" : "btn-sm"}
              onClick={() => setMode("rectangular")}
            >
              {t("arrayDialog.rectangular")}
            </button>
            <button
              type="button"
              className={mode === "polar" ? "btn" : "btn-sm"}
              onClick={() => setMode("polar")}
            >
              {t("arrayDialog.polar")}
            </button>
          </div>

          {!sources.length && (
            <p className="hint" style={{ marginTop: 0 }}>
              {t("arrayDialog.noSelection")}
            </p>
          )}
          {hasNested && (
            <p className="hint" style={{ marginTop: 0, color: "var(--danger, #e06c75)" }}>
              {t("arrayDialog.nestedRefusal")}
            </p>
          )}

          {mode === "rectangular" ? (
            <>
              <label style={rowStyle}>
                <span style={{ color: "var(--text-dim)" }}>{t("arrayDialog.columns")}</span>
                <input type="number" min={1} step={1} value={columns} onChange={(e) => setColumns(Math.max(1, parseInt(e.target.value, 10) || 1))} style={inputStyle} />
              </label>
              <label style={rowStyle}>
                <span style={{ color: "var(--text-dim)" }}>{t("arrayDialog.rows")}</span>
                <input type="number" min={1} step={1} value={rows} onChange={(e) => setRows(Math.max(1, parseInt(e.target.value, 10) || 1))} style={inputStyle} />
              </label>
              <label style={rowStyle}>
                <span style={{ color: "var(--text-dim)" }}>{t("arrayDialog.colSpacing")}</span>
                <input type="number" step={1} value={columnSpacing} onChange={(e) => setColumnSpacing(parseFloat(e.target.value) || 0)} style={inputStyle} />
              </label>
              <label style={rowStyle}>
                <span style={{ color: "var(--text-dim)" }}>{t("arrayDialog.rowSpacing")}</span>
                <input type="number" step={1} value={rowSpacing} onChange={(e) => setRowSpacing(parseFloat(e.target.value) || 0)} style={inputStyle} />
              </label>
              <label style={rowStyle}>
                <span style={{ color: "var(--text-dim)" }}>{t("arrayDialog.angle")}</span>
                <input type="number" step={15} value={angleDeg} onChange={(e) => setAngleDeg(parseFloat(e.target.value) || 0)} style={inputStyle} />
              </label>
            </>
          ) : (
            <>
              <label style={rowStyle}>
                <span style={{ color: "var(--text-dim)" }}>{t("arrayDialog.centerX")}</span>
                <input type="number" step={1} value={centerX} onChange={(e) => setCenterX(parseFloat(e.target.value) || 0)} style={inputStyle} />
              </label>
              <label style={rowStyle}>
                <span style={{ color: "var(--text-dim)" }}>{t("arrayDialog.centerY")}</span>
                <input type="number" step={1} value={centerY} onChange={(e) => setCenterY(parseFloat(e.target.value) || 0)} style={inputStyle} />
              </label>
              <label style={rowStyle}>
                <span style={{ color: "var(--text-dim)" }}>{t("arrayDialog.count")}</span>
                <input type="number" min={1} step={1} value={count} onChange={(e) => setCount(Math.max(1, parseInt(e.target.value, 10) || 1))} style={inputStyle} />
              </label>
              <label style={rowStyle}>
                <span style={{ color: "var(--text-dim)" }}>{t("arrayDialog.fillAngle")}</span>
                <input type="number" step={15} value={fillDeg} onChange={(e) => setFillDeg(parseFloat(e.target.value) || 360)} style={inputStyle} />
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer", marginBottom: 8 }}>
                <input type="checkbox" checked={rotateItems} onChange={(e) => setRotateItems(e.target.checked)} />
                {t("arrayDialog.rotateItems")}
              </label>
            </>
          )}

          <p className="hint" style={{ marginBottom: 0 }}>
            {t("arrayDialog.previewCount", { count: totalItems })}
          </p>
        </div>
        <footer className="modal-foot">
          <button type="button" className="btn-sm" onClick={runCli}>
            {t("dialog.commandLine")}
          </button>
          <span className="spacer" />
          <button type="button" className="btn" disabled={!canCreate} onClick={create}>
            {t("arrayDialog.create")}
          </button>
        </footer>
      </div>
    </div>
  );
}
