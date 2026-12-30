/**
 * Visual Custom Family (`.amfam`) Editor Modal — live 2D plan + 3D isometric preview,
 * multi-solid parametric builder (box & cylinder parts), symbolic 2D primitives, and
 * direct `.amfam` export / model registration.
 */

import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import { Select } from "../../ui/common/Select";
import { unitsOf } from "../../state/documents";
import { useSettingsStore } from "../../state/settingsStore";
import {
  displayNumberToMm,
  isImperialUnit,
  mmToDisplayNumber,
  replaceUnitParen,
  type BimDisplayUnit,
} from "../../commands/file/newBimOptions";
import { FAMILY_DISCIPLINES, type FamilyDiscipline } from "../element/family";
import {
  createDefaultCustomFamily,
  serializeAmfam,
  type CustomFamilyDef,
  type FamilySolidPrimitive,
  type FamilySymbolicPrimitive,
} from "../element/customFamily";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState } from "../state/bimDocumentStore";
import { openFamilyInCanvasTab } from "../state/familyEditSession";

export interface BimFamilyEditorModalProps {
  readonly open: boolean;
  readonly drawing: Drawing;
  readonly initialFamilyId?: string;
  readonly onClose: () => void;
}

function FamilyLengthInput({
  valueMm,
  unit,
  minMm,
  step,
  testId,
  title,
  compact = false,
  onCommitMm,
}: {
  valueMm: number;
  unit: BimDisplayUnit;
  minMm: number;
  step: number;
  testId?: string;
  title?: string;
  compact?: boolean;
  onCommitMm: (nextMm: number) => void;
}) {
  const displayVal = mmToDisplayNumber(valueMm, unit);
  const [draft, setDraft] = useState(() => String(displayVal));

  useEffect(() => {
    setDraft((prev) => {
      const parsed = Number(prev.trim());
      if (prev.trim() !== "" && Number.isFinite(parsed) && parsed === displayVal) return prev;
      return String(displayVal);
    });
  }, [displayVal, unit]);

  return (
    <input
      type="number"
      data-testid={testId}
      title={title}
      min={mmToDisplayNumber(minMm, unit)}
      step={step}
      value={draft}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === "") return;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) return;
        onCommitMm(Math.max(minMm, displayNumberToMm(parsed, unit)));
      }}
      onBlur={() => {
        const parsed = Number(draft.trim());
        if (draft.trim() === "" || !Number.isFinite(parsed)) {
          setDraft(String(mmToDisplayNumber(valueMm, unit)));
          return;
        }
        const clamped = Math.max(minMm, displayNumberToMm(parsed, unit));
        setDraft(String(mmToDisplayNumber(clamped, unit)));
      }}
      style={{
        background: "var(--bg)",
        color: "var(--text)",
        border: "1px solid var(--border)",
        borderRadius: compact ? 3 : 4,
        padding: compact ? "2px 4px" : "4px 6px",
        fontSize: compact ? 11 : undefined,
      }}
    />
  );
}

export function BimFamilyEditorModal({
  open,
  drawing,
  initialFamilyId,
  onClose,
}: BimFamilyEditorModalProps) {
  useLanguage();
  useSettingsStore((s) => s.units.baseUnit);
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });
  const state = getBimState(drawing);
  const model = state?.model;
  const imperial = isImperialUnit(unitsOf(drawing).baseUnit);
  const [unit, setUnit] = useState<BimDisplayUnit>(() => (imperial ? "in" : "mm"));

  const [familyId, setFamilyId] = useState("custom-family-1");
  const [name, setName] = useState(() => t("bim.familyEditor.name"));
  const [discipline, setDiscipline] = useState<FamilyDiscipline>("furniture");
  const [ifcClass, setIfcClass] = useState("IfcFurnishingElement");
  const [widthMm, setWidthMm] = useState(1000);
  const [depthMm, setDepthMm] = useState(600);
  const [heightMm, setHeightMm] = useState(800);
  const [solids, setSolids] = useState<FamilySolidPrimitive[]>([]);
  const [symbolic, setSymbolic] = useState<FamilySymbolicPrimitive[]>([]);

  useEffect(() => {
    if (!open || !model) return;
    setUnit(isImperialUnit(unitsOf(drawing).baseUnit) ? "in" : "mm");
    const existing = initialFamilyId
      ? model.customFamilies().find((f) => f.id === initialFamilyId)
      : undefined;
    if (existing) {
      setFamilyId(existing.id);
      setName(existing.name);
      setDiscipline(existing.discipline);
      setIfcClass(existing.ifcClass ?? "IfcFurnishingElement");
      setWidthMm(existing.widthMm);
      setDepthMm(existing.depthMm);
      setHeightMm(existing.heightMm);
      setSolids(existing.solids3D.map((s) => ({ ...s })));
      setSymbolic(existing.symbolic2D.map((p) => ({ ...p })));
    } else {
      const id = ["amfam", String(model.customFamilies().length + 1)].join("-");
      const defImp = isImperialUnit(unitsOf(drawing).baseUnit);
      const def = createDefaultCustomFamily(
        id,
        [t("bim.familyEditor.name"), String(model.customFamilies().length + 1)].join(" "),
        "furniture",
        defImp ? 914.4 : 1000,
        defImp ? 609.6 : 600,
        defImp ? 762 : 800,
        "IfcFurnishingElement",
      );
      setFamilyId(def.id);
      setName(def.name);
      setDiscipline(def.discipline);
      setIfcClass(def.ifcClass ?? "IfcFurnishingElement");
      setWidthMm(def.widthMm);
      setDepthMm(def.depthMm);
      setHeightMm(def.heightMm);
      setSolids(def.solids3D.map((s) => ({ ...s })));
      setSymbolic(def.symbolic2D.map((p) => ({ ...p })));
    }
  }, [open, initialFamilyId, model]);

  if (!open || !model || !state) return null;

  const buildDef = (): CustomFamilyDef => ({
    id: familyId.trim() || `amfam-${Date.now()}`,
    name: name.trim() || familyId,
    discipline,
    widthMm: Math.max(50, widthMm),
    depthMm: Math.max(50, depthMm),
    heightMm: Math.max(50, heightMm),
    elevationOffsetMm: 0,
    ifcClass: ifcClass.trim() || "IfcBuildingElementProxy",
    symbolic2D:
      symbolic.length > 0
        ? symbolic
        : [{ kind: "rect", x: -widthMm / 2, y: -depthMm / 2, width: widthMm, depth: depthMm }],
    solids3D:
      solids.length > 0
        ? solids
        : [{ kind: "box", x: -widthMm / 2, y: -depthMm / 2, z: 0, width: widthMm, depth: depthMm, height: heightMm }],
  });

  const handleSave = () => {
    const def = buildDef();
    model.addCustomFamily(def);
    syncEmitted(drawing, model, t("bim.familyEditor.saveAction"));
    notifyBimState(drawing);
    onClose();
  };

  const handleExport = () => {
    const def = buildDef();
    const json = serializeAmfam([def]);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = [def.id, "amfam"].join(".");
    a.click();
    URL.revokeObjectURL(url);
  };

  // Scale helper for live 2D plan and 3D isometric previews
  const maxSpan = Math.max(widthMm, depthMm, heightMm, 200);
  const planScale = 90 / maxSpan;
  const iso = (x: number, y: number, z: number) => {
    const s = 56 / maxSpan;
    return {
      px: 90 + (x - y) * 0.866 * s,
      py: 95 + (x + y) * 0.5 * s - z * s,
    };
  };

  return (
    <ModalPortal onEscape={onClose}>
    <div
      ref={modalRef}
      className="titleblock-modal-backdrop"
      data-testid="bim-family-editor-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t("bim.familyEditor.modalTitle")}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 720,
          maxWidth: "95vw",
          maxHeight: "90vh",
          overflowY: "auto",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 6,
          boxShadow: "0 18px 48px rgba(0,0,0,0.45)",
          display: "flex",
          flexDirection: "column",
          gap: 10,
          padding: 16,
          color: "var(--text)",
          fontSize: 12,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <strong style={{ fontSize: 14 }}>{t("bim.familyEditor.modalTitle")}</strong>
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <button
              type="button"
              data-testid="bim-family-editor-unit-mm"
              aria-pressed={unit === "mm"}
              onClick={() => setUnit("mm")}
              style={{
                padding: "2px 8px",
                fontSize: 11,
                borderRadius: 4,
                border: unit === "mm" ? "1px solid var(--accent)" : "1px solid var(--border)",
                background: unit === "mm" ? "var(--accent-bg, rgba(139,92,246,0.16))" : "var(--bg)",
                color: "var(--text)",
                cursor: "pointer",
              }}
            >
              mm
            </button>
            <button
              type="button"
              data-testid="bim-family-editor-unit-in"
              aria-pressed={unit === "in"}
              onClick={() => setUnit("in")}
              style={{
                padding: "2px 8px",
                fontSize: 11,
                borderRadius: 4,
                border: unit === "in" ? "1px solid var(--accent)" : "1px solid var(--border)",
                background: unit === "in" ? "var(--accent-bg, rgba(139,92,246,0.16))" : "var(--bg)",
                color: "var(--text)",
                cursor: "pointer",
              }}
            >
              in
            </button>
            <button type="button" onClick={onClose} style={{ padding: "4px 10px", marginLeft: 4 }}>
              {t("bim.assembly.close")}
            </button>
          </div>
        </div>

        {/* Side-by-side 2D Plan & 3D Isometric Preview */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
          <div
            style={{
              border: "1px solid var(--border)",
              borderRadius: 4,
              background: "var(--bg)",
              padding: 6,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}
          >
            <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
              {t("bim.familyEditor.planPreview")}
            </span>
            <svg width="180" height="120" viewBox="0 0 180 120">
              {symbolic.map((p, idx) => {
                if (p.kind === "rect") {
                  return (
                    <rect
                      key={idx}
                      x={90 + p.x * planScale}
                      y={60 - (p.y + p.depth) * planScale}
                      width={Math.max(2, p.width * planScale)}
                      height={Math.max(2, p.depth * planScale)}
                      fill="rgba(56,189,248,0.16)"
                      stroke="var(--accent)"
                      strokeWidth={1.3}
                    />
                  );
                }
                if (p.kind === "circle") {
                  return (
                    <circle
                      key={idx}
                      cx={90 + p.cx * planScale}
                      cy={60 - p.cy * planScale}
                      r={Math.max(2, p.radius * planScale)}
                      fill="rgba(56,189,248,0.16)"
                      stroke="var(--accent)"
                      strokeWidth={1.3}
                    />
                  );
                }
                return (
                  <line
                    key={idx}
                    x1={90 + p.x1 * planScale}
                    y1={60 - p.y1 * planScale}
                    x2={90 + p.x2 * planScale}
                    y2={60 - p.y2 * planScale}
                    stroke="var(--accent)"
                    strokeWidth={1.3}
                  />
                );
              })}
            </svg>
          </div>
          <div
            style={{
              border: "1px solid var(--border)",
              borderRadius: 4,
              background: "var(--bg)",
              padding: 6,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}
          >
            <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
              {t("bim.familyEditor.isoPreview")}
            </span>
            <svg width="180" height="120" viewBox="0 0 180 120">
              {solids.map((s, idx) => {
                if (s.kind === "box") {
                  const p000 = iso(s.x, s.y, s.z);
                  const p100 = iso(s.x + s.width, s.y, s.z);
                  const p110 = iso(s.x + s.width, s.y + s.depth, s.z);
                  const p010 = iso(s.x, s.y + s.depth, s.z);
                  const p001 = iso(s.x, s.y, s.z + s.height);
                  const p101 = iso(s.x + s.width, s.y, s.z + s.height);
                  const p111 = iso(s.x + s.width, s.y + s.depth, s.z + s.height);
                  const p011 = iso(s.x, s.y + s.depth, s.z + s.height);
                  const poly = (pts: { px: number; py: number }[]) =>
                    pts.map((q) => `${q.px.toFixed(1)},${q.py.toFixed(1)}`).join(" ");
                  return (
                    <g key={idx}>
                      <polygon points={poly([p001, p101, p111, p011])} fill="rgba(56,189,248,0.28)" stroke="var(--accent)" strokeWidth={1} />
                      <polygon points={poly([p000, p100, p101, p001])} fill="rgba(56,189,248,0.16)" stroke="var(--accent)" strokeWidth={1} />
                      <polygon points={poly([p100, p110, p111, p101])} fill="rgba(56,189,248,0.1)" stroke="var(--accent)" strokeWidth={1} />
                      <polygon points={poly([p010, p110, p111, p011])} fill="none" stroke="var(--accent)" strokeWidth={0.6} />
                    </g>
                  );
                }
                if (s.kind === "cylinder") {
                  const top = iso(s.cx, s.cy, s.z + s.height);
                  const bot = iso(s.cx, s.cy, s.z);
                  const rx = Math.max(4, (s.radius * 56) / maxSpan);
                  return (
                    <g key={idx}>
                      <ellipse cx={bot.px} cy={bot.py} rx={rx} ry={rx * 0.55} fill="rgba(56,189,248,0.12)" stroke="var(--accent)" strokeWidth={1} />
                      <ellipse cx={top.px} cy={top.py} rx={rx} ry={rx * 0.55} fill="rgba(56,189,248,0.28)" stroke="var(--accent)" strokeWidth={1} />
                      <line x1={bot.px - rx} y1={bot.py} x2={top.px - rx} y2={top.py} stroke="var(--accent)" strokeWidth={1} />
                      <line x1={bot.px + rx} y1={bot.py} x2={top.px + rx} y2={top.py} stroke="var(--accent)" strokeWidth={1} />
                    </g>
                  );
                }
                return null;
              })}
            </svg>
          </div>
        </div>

        {/* Metadata & dimensions */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
              {t("bim.familyEditor.name")}
            </span>
            <input
              data-testid="bim-family-name-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
              {t("bim.familyEditor.discipline")}
            </span>
            <Select
              value={discipline}
              options={FAMILY_DISCIPLINES.map((d) => ({ value: d, label: d }))}
              onChange={(v) => setDiscipline(v as FamilyDiscipline)}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
              {t("bim.familyEditor.ifcClass")}
            </span>
            <input
              value={ifcClass}
              onChange={(e) => setIfcClass(e.target.value)}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
              {replaceUnitParen(t("bim.placement.width"), unit)}
            </span>
            <FamilyLengthInput
              testId="bim-family-width"
              valueMm={widthMm}
              unit={unit}
              minMm={50}
              step={imperial ? 1 : 50}
              onCommitMm={setWidthMm}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
              {replaceUnitParen(t("bim.assembly.depth"), unit)}
            </span>
            <FamilyLengthInput
              testId="bim-family-depth"
              valueMm={depthMm}
              unit={unit}
              minMm={50}
              step={imperial ? 1 : 50}
              onCommitMm={setDepthMm}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
              {replaceUnitParen(t("bim.placement.height"), unit)}
            </span>
            <FamilyLengthInput
              testId="bim-family-height"
              valueMm={heightMm}
              unit={unit}
              minMm={50}
              step={imperial ? 1 : 50}
              onCommitMm={setHeightMm}
            />
          </label>
        </div>

        {/* 3D Solid parts builder */}
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontWeight: 600, fontSize: 11.5 }}>
              {t("bim.familyEditor.solidsHeading")}
            </span>
            <div style={{ display: "flex", gap: 4 }}>
              <button
                type="button"
                data-testid="bim-family-add-box"
                onClick={() =>
                  setSolids((prev) => [
                    ...prev,
                    { kind: "box", x: -widthMm / 2, y: -depthMm / 2, z: 0, width: widthMm, depth: depthMm, height: Math.round(heightMm / 2) },
                  ])
                }
                style={{ padding: "2px 7px", fontSize: 11 }}
              >
                {t("bim.familyEditor.addBox")}
              </button>
              <button
                type="button"
                data-testid="bim-family-add-cyl"
                onClick={() =>
                  setSolids((prev) => [
                    ...prev,
                    { kind: "cylinder", cx: 0, cy: 0, z: 0, radius: Math.round(Math.min(widthMm, depthMm) / 3), height: heightMm },
                  ])
                }
                style={{ padding: "2px 7px", fontSize: 11 }}
              >
                {t("bim.familyEditor.addCylinder")}
              </button>
            </div>
          </div>
          {solids.length > 0 && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "68px repeat(4, minmax(0, 1fr)) 28px",
                gap: 4,
                fontSize: 10,
                color: "var(--text-dim)",
              }}
            >
              <span />
              <span>{`W (${unit})`}</span>
              <span>{`D / R (${unit})`}</span>
              <span>{`H (${unit})`}</span>
              <span>{`Z (${unit})`}</span>
              <span />
            </div>
          )}
          {solids.map((s, idx) => (
            <div
              key={idx}
              style={{
                display: "grid",
                gridTemplateColumns: "68px repeat(4, minmax(0, 1fr)) 28px",
                gap: 4,
                alignItems: "center",
              }}
            >
              <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{s.kind}</span>
              {s.kind === "box" ? (
                <>
                  <FamilyLengthInput
                    testId={`bim-family-solid-${idx}-w`}
                    title="W"
                    valueMm={s.width}
                    unit={unit}
                    minMm={10}
                    step={imperial ? 0.5 : 25}
                    compact
                    onCommitMm={(width) =>
                      setSolids((prev) =>
                        prev.map((it, i) => (i === idx && it.kind === "box" ? { ...it, width } : it)),
                      )
                    }
                  />
                  <FamilyLengthInput
                    testId={`bim-family-solid-${idx}-d`}
                    title="D"
                    valueMm={s.depth}
                    unit={unit}
                    minMm={10}
                    step={imperial ? 0.5 : 25}
                    compact
                    onCommitMm={(depth) =>
                      setSolids((prev) =>
                        prev.map((it, i) => (i === idx && it.kind === "box" ? { ...it, depth } : it)),
                      )
                    }
                  />
                  <FamilyLengthInput
                    testId={`bim-family-solid-${idx}-h`}
                    title="H"
                    valueMm={s.height}
                    unit={unit}
                    minMm={10}
                    step={imperial ? 0.5 : 25}
                    compact
                    onCommitMm={(height) =>
                      setSolids((prev) =>
                        prev.map((it, i) => (i === idx && it.kind === "box" ? { ...it, height } : it)),
                      )
                    }
                  />
                  <FamilyLengthInput
                    testId={`bim-family-solid-${idx}-z`}
                    title="Z"
                    valueMm={s.z}
                    unit={unit}
                    minMm={-10000}
                    step={imperial ? 0.5 : 25}
                    compact
                    onCommitMm={(z) =>
                      setSolids((prev) =>
                        prev.map((it, i) => (i === idx && it.kind === "box" ? { ...it, z } : it)),
                      )
                    }
                  />
                </>
              ) : s.kind === "cylinder" ? (
                <>
                  <FamilyLengthInput
                    testId={`bim-family-solid-${idx}-r`}
                    title="R"
                    valueMm={s.radius}
                    unit={unit}
                    minMm={10}
                    step={imperial ? 0.5 : 25}
                    compact
                    onCommitMm={(radius) =>
                      setSolids((prev) =>
                        prev.map((it, i) =>
                          i === idx && it.kind === "cylinder" ? { ...it, radius } : it,
                        ),
                      )
                    }
                  />
                  <FamilyLengthInput
                    testId={`bim-family-solid-${idx}-h`}
                    title="H"
                    valueMm={s.height}
                    unit={unit}
                    minMm={10}
                    step={imperial ? 0.5 : 25}
                    compact
                    onCommitMm={(height) =>
                      setSolids((prev) =>
                        prev.map((it, i) =>
                          i === idx && it.kind === "cylinder" ? { ...it, height } : it,
                        ),
                      )
                    }
                  />
                  <FamilyLengthInput
                    testId={`bim-family-solid-${idx}-z`}
                    title="Z"
                    valueMm={s.z}
                    unit={unit}
                    minMm={-10000}
                    step={imperial ? 0.5 : 25}
                    compact
                    onCommitMm={(z) =>
                      setSolids((prev) =>
                        prev.map((it, i) =>
                          i === idx && it.kind === "cylinder" ? { ...it, z } : it,
                        ),
                      )
                    }
                  />
                  <span />
                </>
              ) : (
                <span style={{ gridColumn: "span 4", color: "var(--text-dim)" }}>extrusion</span>
              )}
              <button
                type="button"
                disabled={solids.length <= 1}
                onClick={() =>
                  setSolids((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev))
                }
                style={{ padding: "1px 5px", fontSize: 11 }}
              >
                ×
              </button>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginTop: 4 }}>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              data-testid="bim-family-export-btn"
              onClick={handleExport}
              style={{
                padding: "5px 10px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                color: "var(--text)",
                cursor: "pointer",
              }}
            >
              {t("bim.familyEditor.exportBtn")}
            </button>
            <button
              type="button"
              data-testid="bim-family-open-canvas-btn"
              onClick={() => {
                const def = buildDef();
                model.addCustomFamily(def);
                syncEmitted(drawing, model, t("bim.familyEditor.saveAction"));
                notifyBimState(drawing);
                onClose();
                openFamilyInCanvasTab(drawing, def.id);
              }}
              style={{
                padding: "5px 10px",
                borderRadius: 4,
                border: "1px solid var(--accent)",
                background: "var(--bg)",
                color: "var(--accent)",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {t("bim.familyCanvas.openBtn")}
            </button>
          </div>
          <button
            type="button"
            data-testid="bim-family-save-btn"
            onClick={handleSave}
            style={{
              padding: "6px 14px",
              borderRadius: 4,
              border: "none",
              background: "var(--accent)",
              color: "#fff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {t("bim.familyEditor.saveBtn")}
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
