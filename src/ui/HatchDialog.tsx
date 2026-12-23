import { useEffect, useRef, useState } from "react";
import type { Drawing } from "../engine/scene/drawing";
import type { CommandSession } from "../commands/session";
import type { HatchEntity } from "../engine/scene/entity";
import { STANDARD_PATTERNS } from "../engine/hatch/pattern";
import type { IslandMode } from "../engine/hatch/clip";
import { ModifyEntitiesCommand } from "../engine/commands/entityCommands";
import { historyFor } from "../engine/commands/historyFor";
import { registry } from "../commands/registry";
import { bypassNextDialog } from "../commands/dialogBypass";
import { useModalFocus } from "./common/modalFocus";
import { Select } from "./common/Select";
import { HatchSwatch } from "./HatchSwatch";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";

export function HatchDialog({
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

  const [patternName, setPatternName] = useState(() => drawing.currentHatch.patternName);
  const [patternScale, setPatternScale] = useState(() => drawing.currentHatch.patternScale);
  const [patternAngleDeg, setPatternAngleDeg] = useState(0);
  const [islandMode, setIslandMode] = useState<IslandMode>(() => drawing.currentHatch.islandMode);

  useEffect(() => {
    if (!open) return;
    setPatternName(drawing.currentHatch.patternName);
    setPatternScale(drawing.currentHatch.patternScale);
    setIslandMode(drawing.currentHatch.islandMode);
    const firstHatch = [...drawing.selected]
      .map((id) => drawing.get(id))
      .find((e): e is HatchEntity => e?.type === "hatch");
    if (firstHatch) {
      setPatternName(firstHatch.patternName);
      setPatternScale(firstHatch.patternScale);
      setPatternAngleDeg(Math.round((firstHatch.patternAngle * 180) / Math.PI * 100) / 100);
      setIslandMode(firstHatch.islandMode);
    } else {
      setPatternAngleDeg(0);
    }
  }, [open, drawing]);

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

  const selectedHatches = [...drawing.selected]
    .map((id) => drawing.get(id))
    .filter((e): e is HatchEntity => e?.type === "hatch");

  const saveCurrent = () => {
    const safeScale = patternScale > 0 && Number.isFinite(patternScale) ? patternScale : 1;
    drawing.currentHatch = { patternName, patternScale: safeScale, islandMode };
    return safeScale;
  };

  const applyToSelected = () => {
    const safeScale = saveCurrent();
    if (!selectedHatches.length) return;
    const rad = (patternAngleDeg * Math.PI) / 180;
    const after: HatchEntity[] = selectedHatches.map((h) => ({
      ...h,
      patternName,
      patternScale: safeScale,
      patternAngle: rad,
      islandMode,
    }));
    historyFor(drawing).execute(new ModifyEntitiesCommand(drawing, selectedHatches, after, "Edit hatch"));
    onClose();
  };

  const pickRegion = () => {
    saveCurrent();
    onClose();
    const def = registry.get("annotate.hatch");
    if (def) {
      bypassNextDialog("annotate.hatch");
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

  return (
    <div
      className="modal-backdrop"
      data-testid="hatch-dialog"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("hatchDialog.title")}
        style={{ width: 520, maxWidth: "calc(100vw - 32px)", maxHeight: "calc(100vh - 48px)", display: "flex", flexDirection: "column" }}
      >
        <div className="modal-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>{t("hatchDialog.title")}</span>
          <button type="button" className="btn-sm" onClick={onClose} aria-label={t("dialog.close")}>
            ×
          </button>
        </div>
        <div className="modal-body" style={{ overflowY: "auto", padding: "12px 16px" }}>
          <div style={{ fontSize: 10.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.5, color: "var(--accent)", marginBottom: 6 }}>
            {t("hatchDialog.pattern")}
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))",
              gap: 6,
              marginBottom: 14,
              maxHeight: 220,
              overflowY: "auto",
              padding: 2,
            }}
          >
            {STANDARD_PATTERNS.map((p) => {
              const active = p.name === patternName;
              return (
                <button
                  key={p.name}
                  type="button"
                  data-hatch-pattern={p.name}
                  onClick={() => setPatternName(p.name)}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 4,
                    padding: "6px 4px",
                    borderRadius: 4,
                    border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                    background: active ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg-elev)",
                    color: "var(--text)",
                    cursor: "pointer",
                    fontSize: 10.5,
                  }}
                >
                  <HatchSwatch name={p.name} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%", whiteSpace: "nowrap" }}>
                    {p.name}
                  </span>
                </button>
              );
            })}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
              <span style={{ color: "var(--text-dim)" }}>{t("hatchDialog.scale")}</span>
              <input
                type="number"
                min={0.01}
                step={0.25}
                value={patternScale}
                onChange={(e) => {
                  const n = parseFloat(e.target.value);
                  if (Number.isFinite(n) && n > 0) setPatternScale(n);
                }}
                style={inputStyle}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
              <span style={{ color: "var(--text-dim)" }}>{t("hatchDialog.angle")}</span>
              <input
                type="number"
                step={15}
                value={patternAngleDeg}
                onChange={(e) => {
                  const n = parseFloat(e.target.value);
                  if (Number.isFinite(n)) setPatternAngleDeg(n);
                }}
                style={inputStyle}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
              <span style={{ color: "var(--text-dim)" }}>{t("hatchDialog.islandMode")}</span>
              <Select
                ariaLabel={t("hatchDialog.islandMode")}
                value={islandMode}
                options={[
                  { value: "normal", label: t("hatchDialog.island.normal") },
                  { value: "outer", label: t("hatchDialog.island.outer") },
                  { value: "ignore", label: t("hatchDialog.island.ignore") },
                ]}
                onChange={(v) => setIslandMode(v as IslandMode)}
              />
            </label>
          </div>
        </div>
        <footer className="modal-foot">
          <button type="button" className="btn-sm" onClick={pickRegion}>
            {t("dialog.commandLine")}
          </button>
          <span className="spacer" />
          <button type="button" className="btn-sm" onClick={pickRegion}>
            {t("hatchDialog.pickRegion")}
          </button>
          {selectedHatches.length > 0 && (
            <button type="button" className="btn" onClick={applyToSelected}>
              {t("hatchDialog.applySelected")}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
