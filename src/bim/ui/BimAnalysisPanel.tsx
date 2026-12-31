import { useEffect, useMemo, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { getLightingState } from "../../engine/render3d/lightingRig";
import { useSettingsStore } from "../../state/settingsStore";
import { unitsOf } from "../../state/documents";
import { formatBimLength, isImperialUnit } from "../../commands/file/newBimOptions";
import {
  ANALYTICAL_GENERATED_BY,
  emitAnalyticalWireframeEntities,
  extractStructuralAnalyticalModel,
  formatAnalyticalSafCsv,
  serializeAnalyticalJson,
} from "../analysis/structuralAnalytical";
import {
  analyzeModelDaylightAndEnergy,
  formatEnergyDaylightCsv,
} from "../analysis/energyDaylight";
import { getBimState, notifyBimState, subscribeBimState } from "../state/bimDocumentStore";
import { BimAcousticDashboard } from "./BimAcousticDashboard";
import {
  createBimMepRun,
  createWallPenetrationSleeves,
  detectMepWallPenetrations,
  isBimMepRun,
  resolveBimMepClashes,
} from "../element/mepBim";
import { syncEmitted } from "../element/sync";

function downloadFile(name: string, content: string, mime: string) {
  try {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  } catch {
    // Ignore in headless/jsdom
  }
}

function selectBimElement(drawing: Drawing, elementId: string) {
  const match = [...drawing.all()].filter((e) => e.generatedBy?.startsWith(`bim:${elementId}:`) || e.id.startsWith(`${elementId}:`));
  if (match.length > 0) drawing.setSelection(match.map((e) => e.id));
}

export function BimAnalysisPanel({ drawing }: { drawing: Drawing }) {
  useLanguage();
  useSettingsStore((s) => s.units.baseUnit);
  const baseUnit = unitsOf(drawing).baseUnit;
  const imperial = isImperialUnit(baseUnit);
  const [, bump] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [wireOn, setWireOn] = useState(false);

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  const state = getBimState(drawing);
  const latDeg = getLightingState().solar.latitudeDeg;

  const analytical = useMemo(
    () => (state ? extractStructuralAnalyticalModel(state.model) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, state?.model.elements().length, state?.model.levels().length],
  );
  const energy = useMemo(
    () => (state ? analyzeModelDaylightAndEnergy(state.model, { latitudeDeg: latDeg }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, latDeg, state?.model.elements().length],
  );

  useEffect(() => {
    const has = [...drawing.all()].some((e) => e.generatedBy === ANALYTICAL_GENERATED_BY);
    setWireOn(has);
  }, [drawing]);

  if (!state || !analytical || !energy) return null;

  const handleToggleWire = () => {
    const res = emitAnalyticalWireframeEntities(drawing, analytical);
    setWireOn(res.emitted > 0);
    setNotice(
      res.emitted > 0
        ? t("bim.analysis.wireframeShown", { count: String(res.emitted) })
        : t("bim.analysis.wireframeHidden"),
    );
  };

  return (
    <div
      data-testid="bim-analysis-panel"
      style={{ display: "flex", flexDirection: "column", gap: 10, padding: 8, fontSize: 11.5 }}
    >
      {notice && (
        <div
          style={{
            padding: "4px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--accent)",
            fontSize: 10.5,
          }}
        >
          {notice}
        </div>
      )}

      {/* Structural Analytical Section */}
      <div style={cardStyle}>
        <div style={headingStyle}>{t("bim.analysis.structuralHeading")}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 4, textAlign: "center" }}>
          <div style={kpiStyle}>
            <div style={kpiVal}>{analytical.nodes.length}</div>
            <div style={kpiLbl}>{t("bim.analysis.nodes")}</div>
          </div>
          <div style={kpiStyle}>
            <div style={kpiVal}>{analytical.members.length}</div>
            <div style={kpiLbl}>{t("bim.analysis.members")}</div>
          </div>
          <div style={kpiStyle}>
            <div style={kpiVal}>{analytical.panels.length}</div>
            <div style={kpiLbl}>{t("bim.analysis.panels")}</div>
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "var(--text-dim)" }}>
          <span>
            {t("bim.analysis.volume") +
              ": " +
              (imperial
                ? (analytical.totalConcreteOrSteelM3 * 1.30795).toFixed(2) + " yd³"
                : analytical.totalConcreteOrSteelM3.toFixed(2) + " m³")}
          </span>
          <span>
            {t("bim.analysis.maxSpan") +
              ": " +
              (imperial
                ? formatBimLength(analytical.maxSpanMm, baseUnit)
                : (analytical.maxSpanMm / 1000).toFixed(2) + " m")}
          </span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          <button
            type="button"
            data-testid="bim-analysis-toggle-wireframe"
            aria-pressed={wireOn}
            onClick={handleToggleWire}
            style={{
              ...btnStyle,
              borderColor: wireOn ? "var(--accent)" : "var(--border)",
              background: wireOn ? "var(--accent)" : "var(--bg-panel)",
              color: wireOn ? "var(--accent-fg)" : "var(--text)",
            }}
          >
            {wireOn ? t("bim.analysis.hideWireframe") : t("bim.analysis.showWireframe")}
          </button>
          <button
            type="button"
            style={btnStyle}
            onClick={() => downloadFile("structural-analytical.json", serializeAnalyticalJson(analytical), "application/json")}
          >
            {t("bim.analysis.exportJson")}
          </button>
          <button
            type="button"
            style={btnStyle}
            onClick={() => downloadFile("structural-saf.csv", formatAnalyticalSafCsv(analytical), "text/csv")}
          >
            {t("bim.analysis.exportSaf")}
          </button>
        </div>
        {analytical.warnings.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <div style={{ fontSize: 10.5, fontWeight: 600, color: "#ef4444" }}>
              {t("bim.analysis.warningsCount", { count: String(analytical.warnings.length) })}
            </div>
            {analytical.warnings.slice(0, 12).map((w, i) => (
              <button
                key={`${w.kind}-${w.elementId}-${i}`}
                type="button"
                onClick={() => selectBimElement(drawing, w.elementId)}
                style={{
                  textAlign: "left",
                  padding: "3px 6px",
                  borderRadius: 3,
                  border: "1px solid var(--border)",
                  background: "var(--bg-panel)",
                  color: "var(--text)",
                  fontSize: 10.5,
                  cursor: "pointer",
                }}
              >
                {w.message}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Room Daylight & Thermal/HVAC Load Section */}
      <div style={cardStyle}>
        <div style={headingStyle}>{t("bim.analysis.energyHeading")}</div>
        <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
          {t("bim.analysis.locationReadout", {
            lat: energy.latitudeDeg.toFixed(1),
            north: energy.northOffsetDeg.toFixed(0),
          })}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
          <div style={kpiStyle}>
            <div style={kpiVal}>
              {imperial
                ? (energy.totalAreaM2 * 10.7639104).toFixed(1) + " ft²"
                : energy.totalAreaM2.toFixed(1) + " m²"}
            </div>
            <div style={kpiLbl}>{t("bim.analysis.totalArea")}</div>
          </div>
          <div style={kpiStyle}>
            <div style={kpiVal}>{energy.avgWwrPct.toFixed(1)}%</div>
            <div style={kpiLbl}>{t("bim.analysis.avgWwr")}</div>
          </div>
          <div style={kpiStyle}>
            <div style={kpiVal}>
              {(energy.totalCoolingW / 1000).toFixed(2)} kW ({energy.totalCoolingTons.toFixed(2)} RT)
            </div>
            <div style={kpiLbl}>{t("bim.analysis.cooling")}</div>
          </div>
          <div style={kpiStyle}>
            <div style={kpiVal}>{(energy.totalHeatingW / 1000).toFixed(2)} kW</div>
            <div style={kpiLbl}>{t("bim.analysis.heating")}</div>
          </div>
        </div>
        <button
          type="button"
          style={btnStyle}
          disabled={energy.rooms.length === 0}
          onClick={() => downloadFile("energy-daylight.csv", formatEnergyDaylightCsv(energy), "text/csv")}
        >
          {t("bim.analysis.exportEnergyCsv")}
        </button>

        {energy.rooms.length === 0 ? (
          <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{t("bim.analysis.noRooms")}</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            {energy.rooms.map((r) => (
              <button
                key={r.roomId}
                type="button"
                onClick={() => selectBimElement(drawing, r.roomId)}
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 1fr) auto auto",
                  gap: 6,
                  alignItems: "center",
                  textAlign: "left",
                  padding: "4px 6px",
                  borderRadius: 3,
                  border: "1px solid var(--border)",
                  background: "var(--bg-panel)",
                  color: "var(--text)",
                  fontSize: 10.5,
                  cursor: "pointer",
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  <strong>{r.number || "—"}</strong> {r.name}
                </span>
                <span style={{ color: r.daylightRating === "good" ? "#16a34a" : r.daylightRating === "marginal" ? "#d97706" : "#dc2626", fontWeight: 600 }}>
                  {r.daylightRatioPct.toFixed(0)}%
                </span>
                <span style={{ color: "var(--text-dim)" }}>
                  {(r.coolingLoadW / 1000).toFixed(1)} kW
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Native MEP-in-BIM Hosting & Wall Penetration Sleeves */}
      {(() => {
        const mepRuns = state.model.elements().filter(isBimMepRun);
        const pens = detectMepWallPenetrations(state.model);
        const unsleeved = pens.filter((p) => !p.alreadySleeved).length;
        return (
          <div data-testid="bim-mep-coord-card" style={cardStyle}>
            <div style={headingStyle}>{t("bim.mep.coordHeading")}</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
              <div style={kpiStyle}>
                <div style={kpiVal}>{mepRuns.length}</div>
                <div style={kpiLbl}>{t("bim.mep.runsCount")}</div>
              </div>
              <div style={kpiStyle}>
                <div style={kpiVal}>{unsleeved} / {pens.length}</div>
                <div style={kpiLbl}>{t("bim.mep.penetrations")}</div>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
              <button
                type="button"
                data-testid="bim-mep-add-duct"
                style={btnStyle}
                onClick={() => {
                  const lvl = state.model.activeLevel() ?? state.model.levels()[0];
                  if (!lvl) return;
                  createBimMepRun(state.model, {
                    start: { x: 500, y: 1500 },
                    end: { x: 6500, y: 1500 },
                    levelId: lvl.id,
                    system: "supply_air",
                    shape: "rect",
                    widthMm: 400,
                    heightMm: 250,
                    elevationMm: 2400,
                  });
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.mep.addDuct"));
                  setNotice(t("bim.mep.addedNotice"));
                }}
              >
                {t("bim.mep.addDuct")}
              </button>
              <button
                type="button"
                data-testid="bim-mep-cut-sleeves"
                disabled={unsleeved === 0}
                style={btnStyle}
                onClick={() => {
                  const res = createWallPenetrationSleeves(state.model);
                  if (res.created > 0) {
                    notifyBimState(drawing);
                    syncEmitted(drawing, state.model, t("bim.mep.cutSleeves"));
                    setNotice(t("bim.mep.sleevesCreated", { count: String(res.created) }));
                  }
                }}
              >
                {t("bim.mep.cutSleeves")}
              </button>
            </div>
            {mepRuns.length >= 1 && (
              <button
                type="button"
                data-testid="bim-mep-resolve-clashes"
                disabled={mepRuns.length < 2}
                style={{ ...btnStyle, opacity: mepRuns.length < 2 ? 0.55 : 1 }}
                onClick={() => {
                  const res = resolveBimMepClashes(state.model);
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, "AutoAvoidMep");
                  setNotice(
                    t("bim.mep.clashesResolved", {
                      adjusted: String(res.adjusted),
                      remaining: String(res.remaining),
                    }),
                  );
                }}
              >
                {t("bim.mep.resolveClashes")}
              </button>
            )}
          </div>
        );
      })()}

      {/* Interactive 6-Octave RT60 & Auralization Dashboard */}
      <BimAcousticDashboard drawing={drawing} />
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 6,
  padding: 8,
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
};
const headingStyle: React.CSSProperties = {
  fontSize: 10.5,
  fontWeight: 600,
  textTransform: "uppercase",
  letterSpacing: 0.4,
  color: "var(--accent)",
};
const kpiStyle: React.CSSProperties = {
  padding: "4px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
};
const kpiVal: React.CSSProperties = { fontSize: 11.5, fontWeight: 600, color: "var(--text)" };
const kpiLbl: React.CSSProperties = { fontSize: 9.5, color: "var(--text-dim)" };
const btnStyle: React.CSSProperties = {
  padding: "4px 7px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 10.5,
};
