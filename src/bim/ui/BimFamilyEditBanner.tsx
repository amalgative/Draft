/**
 * Floating top toolbar banner displayed inside a dedicated `.amfam` Family Canvas Edit tab.
 * Mirrors CAD `BEDIT` ergonomics with inline metadata, layer pills (`2D-SYMBOLIC` / `3D-SOLIDS`),
 * quick MEP connector placement, 2D/3D toggle, `.amfam` export, Discard, and Save & Return.
 */

import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { Select } from "../../ui/common/Select";
import { bus } from "../../ipc/bus";
import { formatBimLength, isImperialUnit } from "../../commands/file/newBimOptions";
import { unitsOf } from "../../state/documents";
import { FAMILY_DISCIPLINES, type FamilyDiscipline } from "../element/family";
import {
  FAMILY_CONNECTOR_KINDS,
  serializeAmfam,
  type FamilyConnectorKind,
} from "../element/customFamily";
import {
  FAMILY_LAYER_2D,
  FAMILY_LAYER_3D,
  captureFamilyFromDrawing,
} from "../element/familyCanvas";
import { resolveFamilyFormulas } from "../element/familyFormula";
import {
  addConnectorEntityToFamilyEdit,
  addFamilyTypeVariant,
  commitFamilyEdit,
  familyEditFor,
  stretchFamilyEditDimensions,
  subscribeFamilyEdits,
  updateFamilyEditMeta,
} from "../state/familyEditSession";

export function BimFamilyEditBanner({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [, bump] = useState(0);
  const [connKind, setConnKind] = useState<FamilyConnectorKind>("plumbing");
  const [is3d, setIs3d] = useState(false);
  const [stretchW, setStretchW] = useState("1000");
  const [stretchD, setStretchD] = useState("600");
  const [stretchH, setStretchH] = useState("800");
  const [formulasOpen, setFormulasOpen] = useState(false);
  const [formulaD, setFormulaD] = useState("width * 0.6");
  const [formulaH, setFormulaH] = useState("width * 0.8");
  const [formulaErr, setFormulaErr] = useState<string | null>(null);

  useEffect(() => {
    const link0 = familyEditFor(drawing.id);
    if (link0) {
      setStretchW(String(Math.round(link0.meta.fallbackWidthMm ?? 1000)));
      setStretchD(String(Math.round(link0.meta.fallbackDepthMm ?? 600)));
      setStretchH(String(Math.round(link0.meta.fallbackHeightMm ?? 800)));
      if (link0.meta.formulas?.depth) setFormulaD(link0.meta.formulas.depth);
      if (link0.meta.formulas?.height) setFormulaH(link0.meta.formulas.height);
    }
    const u1 = subscribeFamilyEdits(() => bump((n) => n + 1));
    const u2 = drawing.subscribe(() => bump((n) => n + 1));
    return () => {
      u1();
      u2();
    };
  }, [drawing]);

  const link = familyEditFor(drawing.id);
  if (!link) return null;

  const activeLayerObj = drawing.layers().find((l) => l.id === drawing.activeLayer);
  const activeLayerName = activeLayerObj?.name.toUpperCase() ?? "";

  const setNamedLayer = (name: string) => {
    const layer = drawing.layers().find((l) => l.name.toUpperCase() === name.toUpperCase());
    if (layer) {
      drawing.setActiveLayer(layer.id);
      bump((n) => n + 1);
    }
  };

  const handleExport = () => {
    const def = captureFamilyFromDrawing(drawing, link.meta);
    const json = serializeAmfam([def]);
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      try {
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${def.id}.amfam`;
        a.click();
        URL.revokeObjectURL(url);
      } catch {
        // Ignore in headless/jsdom
      }
    }
  };

  return (
    <div
      data-testid="bim-family-edit-banner"
      style={{
        position: "fixed",
        bottom: 108,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 860,
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 6,
        padding: "5px 8px",
        borderRadius: 6,
        border: "1px solid var(--accent)",
        background: "var(--bg-panel)",
        boxShadow: "0 4px 16px rgba(0,0,0,0.28)",
        fontSize: 11,
        maxWidth: "96vw",
      }}
    >
      <span style={{ fontWeight: 700, color: "var(--accent)", whiteSpace: "nowrap" }}>
        {t("bim.familyCanvas.badge")}
      </span>

      <input
        type="text"
        data-testid="bim-family-canvas-name"
        aria-label={t("bim.familyEditor.name")}
        value={link.meta.name}
        onChange={(e) => updateFamilyEditMeta(drawing.id, { name: e.target.value })}
        style={{
          width: 130,
          padding: "2px 6px",
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: "var(--bg)",
          color: "var(--text)",
          fontSize: 11,
        }}
      />

      <div style={{ width: 102 }}>
        <Select
          ariaLabel={t("bim.familyEditor.discipline")}
          value={link.meta.discipline}
          options={FAMILY_DISCIPLINES.map((d) => ({ value: d, label: d }))}
          onChange={(v) => updateFamilyEditMeta(drawing.id, { discipline: v as FamilyDiscipline })}
        />
      </div>

      <input
        type="text"
        aria-label={t("bim.familyEditor.ifcClass")}
        value={link.meta.ifcClass ?? ""}
        placeholder={t("bim.familyEditor.ifcClass")}
        onChange={(e) => updateFamilyEditMeta(drawing.id, { ifcClass: e.target.value })}
        style={{
          width: 120,
          padding: "2px 6px",
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: "var(--bg)",
          color: "var(--text)",
          fontSize: 11,
        }}
      />

      <div style={{ display: "inline-flex", gap: 2 }}>
        <button
          type="button"
          data-testid="bim-family-layer-2d"
          aria-pressed={activeLayerName === FAMILY_LAYER_2D}
          onClick={() => setNamedLayer(FAMILY_LAYER_2D)}
          style={pillBtn(activeLayerName === FAMILY_LAYER_2D)}
        >
          {t("bim.familyCanvas.layer2d")}
        </button>
        <button
          type="button"
          data-testid="bim-family-layer-3d"
          aria-pressed={activeLayerName === FAMILY_LAYER_3D}
          onClick={() => setNamedLayer(FAMILY_LAYER_3D)}
          style={pillBtn(activeLayerName === FAMILY_LAYER_3D)}
        >
          {t("bim.familyCanvas.layer3d")}
        </button>
      </div>

      <div style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
        <div style={{ width: 88 }}>
          <Select
            ariaLabel={t("bim.familyCanvas.connectorKind")}
            value={connKind}
            options={FAMILY_CONNECTOR_KINDS.map((k) => ({ value: k, label: k }))}
            onChange={(v) => setConnKind(v as FamilyConnectorKind)}
          />
        </div>
        <button
          type="button"
          data-testid="bim-family-add-connector"
          onClick={() => addConnectorEntityToFamilyEdit(drawing, connKind, 60)}
          style={pillBtn(false)}
        >
          {t("bim.familyCanvas.addConnector")}
        </button>
      </div>

      <div style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 10, color: "var(--text-dim)" }}>
          <span>W</span>
          <input
            type="number"
            data-testid="bim-family-stretch-w"
            aria-label="W"
            value={stretchW}
            onChange={(e) => setStretchW(e.target.value)}
            style={{ width: 52, padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 10.5 }}
          />
        </label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 10, color: "var(--text-dim)" }}>
          <span>D</span>
          <input
            type="number"
            data-testid="bim-family-stretch-d"
            aria-label="D"
            value={stretchD}
            onChange={(e) => setStretchD(e.target.value)}
            style={{ width: 52, padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 10.5 }}
          />
        </label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 10, color: "var(--text-dim)" }}>
          <span>H</span>
          <input
            type="number"
            data-testid="bim-family-stretch-h"
            aria-label="H"
            value={stretchH}
            onChange={(e) => setStretchH(e.target.value)}
            style={{ width: 52, padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 10.5 }}
          />
        </label>
        <button
          type="button"
          data-testid="bim-family-apply-stretch"
          onClick={() =>
            stretchFamilyEditDimensions(
              drawing,
              Number(stretchW) || 1000,
              Number(stretchD) || 600,
              Number(stretchH) || 800,
            )
          }
          style={pillBtn(false)}
        >
          {t("bim.familyCanvas.applySize")}
        </button>
        <button
          type="button"
          data-testid="bim-family-add-type"
          onClick={() =>
            addFamilyTypeVariant(
              drawing.id,
              Number(stretchW) || 1000,
              Number(stretchD) || 600,
              Number(stretchH) || 800,
            )
          }
          style={pillBtn(false)}
        >
          {t("bim.familyCanvas.addType")}
        </button>
        <button
          type="button"
          data-testid="bim-family-formulas-toggle"
          aria-pressed={formulasOpen}
          onClick={() => setFormulasOpen((v) => !v)}
          style={pillBtn(formulasOpen)}
        >
          {t("bim.familyCanvas.formulas")}
        </button>
        {(link.meta.types?.length ?? 0) > 0 && (
          <span
            data-testid="bim-family-type-count"
            style={{
              fontSize: 10,
              padding: "1px 5px",
              borderRadius: 9,
              background: "color-mix(in srgb, var(--accent) 18%, transparent)",
              color: "var(--accent)",
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            {t("bim.familyCanvas.typesBadge", { count: String(link.meta.types!.length) })}
          </span>
        )}
      </div>

      {formulasOpen && (
        <div
          data-testid="bim-family-formulas-row"
          style={{ display: "inline-flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}
        >
          <label style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 10, color: "var(--text-dim)" }}>
            <span>D=</span>
            <input
              type="text"
              data-testid="bim-family-formula-d"
              aria-label="D="
              value={formulaD}
              onChange={(e) => setFormulaD(e.target.value)}
              style={{ width: 92, padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 10.5 }}
            />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 10, color: "var(--text-dim)" }}>
            <span>H=</span>
            <input
              type="text"
              data-testid="bim-family-formula-h"
              aria-label="H="
              value={formulaH}
              onChange={(e) => setFormulaH(e.target.value)}
              style={{ width: 92, padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 10.5 }}
            />
          </label>
          <button
            type="button"
            data-testid="bim-family-apply-formulas"
            onClick={() => {
              const baseW = Number(stretchW) || 1000;
              const baseD = Number(stretchD) || 600;
              const baseH = Number(stretchH) || 800;
              const seed = { width: baseW, depth: baseD, height: baseH, W: baseW, D: baseD, H: baseH };
              const exprs: Record<string, string> = {};
              if (formulaD.trim()) exprs.depth = formulaD.trim();
              if (formulaH.trim()) exprs.height = formulaH.trim();
              const solved = resolveFamilyFormulas(seed, exprs);
              const errList = Object.values(solved.errors);
              if (errList.length > 0) {
                setFormulaErr(errList[0]!);
                return;
              }
              setFormulaErr(null);
              const nextD = Math.max(50, Math.round(solved.values.depth ?? baseD));
              const nextH = Math.max(50, Math.round(solved.values.height ?? baseH));
              setStretchD(String(nextD));
              setStretchH(String(nextH));
              updateFamilyEditMeta(drawing.id, { formulas: exprs });
              stretchFamilyEditDimensions(drawing, baseW, nextD, nextH);
            }}
            style={pillBtn(false)}
          >
            {t("bim.familyCanvas.applyFormulas")}
          </button>
          {formulaErr && (
            <span
              data-testid="bim-family-formula-error"
              style={{ fontSize: 10, color: "var(--danger, #e06c75)" }}
            >
              {t("bim.familyCanvas.formulaError", { error: formulaErr })}
            </span>
          )}
        </div>
      )}

      <span
        data-testid="bim-family-dims-pill"
        style={{
          padding: "2px 6px",
          borderRadius: 4,
          border: "1px solid var(--border)",
          background: "var(--bg)",
          color: "var(--text-dim)",
          fontSize: 10.5,
          fontVariantNumeric: "tabular-nums",
          whiteSpace: "nowrap",
        }}
      >
        {(() => {
          const wNum = Number(stretchW) || link.meta.fallbackWidthMm || 1000;
          const res = resolveFamilyFormulas(
            { width: wNum, depth: Number(stretchD) || 600, height: Number(stretchH) || 800 },
            link.meta.formulas ?? {},
          );
          const dVal = res.values.depth ?? (Number(stretchD) || 600);
          const hVal = res.values.height ?? (Number(stretchH) || 800);
          const u = unitsOf(drawing).baseUnit;
          if (isImperialUnit(u)) {
            return [formatBimLength(wNum, u), formatBimLength(dVal, u), formatBimLength(hVal, u)].join("×");
          }
          return Math.round(wNum) + "×" + Math.round(dVal) + "×" + Math.round(hVal) + " mm";
        })()}
      </span>

      <button
        type="button"
        data-testid="bim-family-split-3d"
        onClick={() => bus.emit("pane:split3d", { documentId: drawing.id, action: "toggle" })}
        style={pillBtn(false)}
      >
        {t("bim.familyCanvas.split3d")}
      </button>

      <button
        type="button"
        data-testid="bim-family-toggle-3d"
        onClick={() => {
          const next = !is3d;
          setIs3d(next);
          bus.emit("pane:mode", { documentId: drawing.id, mode: next ? "3d" : "2d" });
        }}
        style={pillBtn(is3d)}
      >
        {is3d ? "2D" : "3D"}
      </button>

      <button type="button" onClick={handleExport} style={pillBtn(false)}>
        {t("bim.familyEditor.exportBtn")}
      </button>

      <button
        type="button"
        data-testid="bim-family-canvas-discard"
        onClick={() => commitFamilyEdit(drawing.id, { discard: true })}
        style={{
          ...pillBtn(false),
          color: "var(--danger, #e06c75)",
        }}
      >
        {t("bim.familyCanvas.discard")}
      </button>

      <button
        type="button"
        data-testid="bim-family-canvas-save"
        onClick={() => commitFamilyEdit(drawing.id)}
        style={{
          padding: "3px 10px",
          borderRadius: 4,
          border: "none",
          background: "var(--accent)",
          color: "#fff",
          fontWeight: 600,
          fontSize: 11,
          cursor: "pointer",
          whiteSpace: "nowrap",
        }}
      >
        {t("bim.familyCanvas.saveReturn")}
      </button>
    </div>
  );
}

function pillBtn(active: boolean): React.CSSProperties {
  return {
    padding: "3px 7px",
    borderRadius: 4,
    border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
    background: active ? "color-mix(in srgb, var(--accent) 18%, transparent)" : "var(--bg)",
    color: active ? "var(--accent)" : "var(--text)",
    fontWeight: active ? 600 : 400,
    fontSize: 11,
    cursor: "pointer",
    whiteSpace: "nowrap",
  };
}
