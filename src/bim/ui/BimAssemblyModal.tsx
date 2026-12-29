/**
 * Visual Type & Composite Assembly Manager Modal — replaces bare CLI `WALLTYPE` prompts
 * with a visual multi-layer skin editor, live scaled SVG cross-section preview, automatic
 * R/U-value thermal calculation, and type duplication across Walls, Floors, Roofs, Doors,
 * Windows, Columns, and Beams.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import { Select } from "../../ui/common/Select";
import { unitsOf } from "../../state/documents";
import { useSettingsStore } from "../../state/settingsStore";
import {
  displayNumberToMm,
  formatBimInches,
  isImperialUnit,
  mmToDisplayNumber,
  replaceUnitParen,
  type BimDisplayUnit,
} from "../../commands/file/newBimOptions";
import type { Category } from "../element/category";
import { ARCHITECTURAL_ASSEMBLY_PRESETS } from "../element/assemblyPresets";
import {
  computeAssemblyThermalMetrics,
  createStarterTypeForCategory,
  duplicateElementType,
  extractTypeLayers,
  saveElementTypeAssembly,
} from "../element/assemblyEditor";
import { BIM_MATERIAL_IDS } from "../element/materials";
import { syncEmitted } from "../element/sync";
import {
  DEFAULT_LAYER_PRIORITIES,
  LAYER_FUNCTIONS,
  type LayerFunction,
  type WallLayer,
} from "../element/wallType";
import { getBimState, notifyBimState } from "../state/bimDocumentStore";

const EDITABLE_CATEGORIES: readonly Category[] = [
  "wall",
  "floor",
  "roof",
  "door",
  "window",
  "column",
  "beam",
];

const CATEGORY_LABEL_KEYS: Readonly<Record<string, StringKey>> = {
  wall: "bim.placement.tool.wall",
  floor: "bim.placement.tool.floor",
  roof: "bim.placement.tool.roof",
  door: "bim.placement.tool.door",
  window: "bim.placement.tool.window",
  column: "bim.placement.tool.column",
  beam: "bim.placement.tool.beam",
};

const MATERIAL_CHOICES: readonly string[] = [
  BIM_MATERIAL_IDS.wallMasonry,
  BIM_MATERIAL_IDS.wallGypsum,
  BIM_MATERIAL_IDS.concrete,
  BIM_MATERIAL_IDS.steel,
  BIM_MATERIAL_IDS.wood,
  BIM_MATERIAL_IDS.glass,
  BIM_MATERIAL_IDS.roof,
  "insulation",
];

function layerFillColor(layer: WallLayer): string {
  const m = layer.material.toLowerCase();
  if (layer.function === "thermal" || m.includes("insul")) return "#eab308";
  if (m.includes("masonry") || m.includes("brick")) return "#b45309";
  if (m.includes("concrete") || m.includes("cmu")) return "#94a3b8";
  if (m.includes("steel") || m.includes("metal")) return "#475569";
  if (m.includes("wood") || m.includes("timber")) return "#a16207";
  if (m.includes("glass")) return "#38bdf8";
  if (m.includes("roof")) return "#334155";
  return "#e2e8f0";
}

export interface BimAssemblyModalProps {
  readonly open: boolean;
  readonly drawing: Drawing;
  readonly initialCategory?: string;
  readonly initialTypeId?: string;
  readonly onClose: () => void;
}

function AssemblyLengthInput({
  valueMm,
  unit,
  minMm,
  step,
  testId,
  ariaLabel,
  showUnit = false,
  onCommitMm,
}: {
  valueMm: number;
  unit: BimDisplayUnit;
  minMm: number;
  step: number;
  testId?: string;
  ariaLabel?: string;
  showUnit?: boolean;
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

  const input = (
    <input
      type="number"
      data-testid={testId}
      aria-label={ariaLabel}
      min={mmToDisplayNumber(minMm, unit)}
      step={step}
      value={draft}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === "") return;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) return;
        const rawMm = displayNumberToMm(parsed, unit);
        onCommitMm(Math.max(minMm, rawMm));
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
        width: "100%",
        minWidth: 0,
        background: "var(--bg)",
        color: "var(--text)",
        border: "1px solid var(--border)",
        borderRadius: showUnit ? 3 : 4,
        padding: showUnit ? "2px 4px" : "4px 6px",
        fontSize: showUnit ? 11 : undefined,
      }}
    />
  );

  if (!showUnit) return input;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 3, minWidth: 0 }}>
      {input}
      <span style={{ fontSize: 10, color: "var(--text-dim)", flexShrink: 0 }}>{unit}</span>
    </div>
  );
}

export function BimAssemblyModal({
  open,
  drawing,
  initialCategory,
  initialTypeId,
  onClose,
}: BimAssemblyModalProps) {
  useLanguage();
  useSettingsStore((s) => s.units.baseUnit);
  const modalRef = useRef<HTMLDivElement>(null);
  const hasMountedRef = useRef(false);
  useModalFocus(modalRef, { open });
  const [category, setCategory] = useState<Category>("wall");
  const [selectedTypeId, setSelectedTypeId] = useState<string>("");
  const [typeName, setTypeName] = useState("");
  const [layers, setLayers] = useState<WallLayer[]>([]);
  const [fireRating, setFireRating] = useState(0);
  const [dimWidth, setDimWidth] = useState(900);
  const [dimHeight, setDimHeight] = useState(2100);
  const [dimSill, setDimSill] = useState(0);
  const [dimDepth, setDimDepth] = useState(300);
  const [material, setMaterial] = useState<string>(BIM_MATERIAL_IDS.wood);
  const [rev, setRev] = useState(0);

  const state = getBimState(drawing);
  const model = state?.model;

  const typesInCat = useMemo(
    () => (model ? model.types().filter((ty) => ty.category === category) : []),
    [model, category, rev, open],
  );

  const loadTypeIntoForm = (typeId: string) => {
    if (!model) return;
    const ty = model.type(typeId);
    if (!ty) return;
    setSelectedTypeId(ty.id);
    setTypeName(ty.name);
    setFireRating(typeof ty.values.fireRatingHours === "number" ? ty.values.fireRatingHours : 0);
    if (ty.category === "wall" || ty.category === "floor" || ty.category === "roof") {
      setLayers(extractTypeLayers(ty));
    } else {
      setLayers([]);
      setDimWidth(
        Number(ty.values.width ?? ty.values.sectionWidth ?? (ty.category === "window" ? 1200 : 900)),
      );
      setDimHeight(Number(ty.values.height ?? (ty.category === "window" ? 1200 : 2100)));
      setDimSill(Number(ty.values.sillHeight ?? (ty.category === "window" ? 900 : 0)));
      setDimDepth(Number(ty.values.depth ?? ty.values.sectionDepth ?? 300));
      setMaterial(
        typeof ty.values.material === "string"
          ? ty.values.material
          : ty.category === "window"
            ? BIM_MATERIAL_IDS.glass
            : BIM_MATERIAL_IDS.wood,
      );
    }
  };

  useEffect(() => {
    if (!open || !model) return;
    const targetCat: Category =
      initialCategory && EDITABLE_CATEGORIES.includes(initialCategory as Category)
        ? (initialCategory as Category)
        : "wall";
    setCategory(targetCat);
    const list = model.types().filter((ty) => ty.category === targetCat);
    const pick =
      (initialTypeId && list.find((ty) => ty.id === initialTypeId)) || list[0];
    if (pick) {
      loadTypeIntoForm(pick.id);
    } else {
      setSelectedTypeId("");
      setTypeName("");
      setLayers([]);
    }
  }, [open, initialCategory, initialTypeId, model]);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    if (!open || !model) return;
    const list = model.types().filter((ty) => ty.category === category);
    if (!list.some((ty) => ty.id === selectedTypeId)) {
      if (list[0]) loadTypeIntoForm(list[0].id);
      else {
        setSelectedTypeId("");
        setTypeName("");
        setLayers([]);
      }
    }
  }, [category, rev]);

  const metrics = useMemo(() => computeAssemblyThermalMetrics(layers), [layers]);

  if (!open || !model || !state) return null;

  const imperial = isImperialUnit(unitsOf(drawing).baseUnit);
  const lengthUnit: BimDisplayUnit = imperial ? "in" : "mm";
  const selectedUsageCount = selectedTypeId ? model.instanceCount(selectedTypeId) : 0;
  const canDeleteType = Boolean(selectedTypeId) && typesInCat.length > 1 && selectedUsageCount === 0;

  const isComposite = category === "wall" || category === "floor" || category === "roof";
  const presetsForCat = ARCHITECTURAL_ASSEMBLY_PRESETS.filter((p) => p.category === category);

  const handleSave = () => {
    if (!selectedTypeId) return;
    if (isComposite) {
      saveElementTypeAssembly(model, selectedTypeId, {
        name: typeName,
        layers,
        fireRatingHours: fireRating,
      });
    } else if (category === "door" || category === "window") {
      saveElementTypeAssembly(model, selectedTypeId, {
        name: typeName,
        width: dimWidth,
        height: dimHeight,
        sillHeight: dimSill,
        material,
        fireRatingHours: fireRating,
      });
    } else if (category === "column") {
      saveElementTypeAssembly(model, selectedTypeId, {
        name: typeName,
        sectionWidth: dimWidth,
        sectionDepth: dimDepth,
        material,
      });
    } else {
      saveElementTypeAssembly(model, selectedTypeId, {
        name: typeName,
        width: dimWidth,
        depth: dimDepth,
        material,
      });
    }
    syncEmitted(drawing, model, t("bim.assembly.saveAction"));
    notifyBimState(drawing);
    setRev((n) => n + 1);
  };

  const handleNewType = () => {
    const nextNum = typesInCat.length + 1;
    const created = createStarterTypeForCategory(model, category, `${category}-${nextNum}`);
    syncEmitted(drawing, model, t("bim.assembly.newType"));
    notifyBimState(drawing);
    setRev((n) => n + 1);
    loadTypeIntoForm(created.id);
  };

  const handleDuplicate = () => {
    if (!selectedTypeId) return;
    const dup = duplicateElementType(model, selectedTypeId, [typeName, "(2)"].join(" "));
    if (!dup) return;
    syncEmitted(drawing, model, t("bim.assembly.duplicate"));
    notifyBimState(drawing);
    setRev((n) => n + 1);
    loadTypeIntoForm(dup.id);
  };

  const handleDeleteType = () => {
    if (!canDeleteType) return;
    if (!model.deleteType(selectedTypeId)) return;
    syncEmitted(drawing, model, t("bim.viewTemplates.deleteBtn"));
    notifyBimState(drawing);
    setRev((n) => n + 1);
  };

  const moveLayer = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= layers.length) return;
    const next = layers.slice();
    const tmp = next[idx]!;
    next[idx] = next[target]!;
    next[target] = tmp;
    setLayers(next);
  };

  const totalT = Math.max(1, metrics.totalThicknessMm);

  return (
    <ModalPortal onEscape={onClose}>
    <div
      ref={modalRef}
      className="titleblock-modal-backdrop"
      data-testid="bim-assembly-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t("bim.assembly.modalTitle")}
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
          width: 780,
          maxWidth: "96vw",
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
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ fontSize: 14 }}>{t("bim.assembly.modalTitle")}</strong>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: "4px 10px",
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text)",
              borderRadius: 4,
              cursor: "pointer",
            }}
          >
            {t("bim.assembly.close")}
          </button>
        </div>

        {/* Category selector tabs */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {EDITABLE_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              data-testid={`bim-assembly-cat-${cat}`}
              onClick={() => setCategory(cat)}
              style={{
                padding: "4px 10px",
                borderRadius: 4,
                border: `1px solid ${category === cat ? "var(--accent)" : "var(--border)"}`,
                background: category === cat ? "var(--accent)" : "var(--bg)",
                color: category === cat ? "#fff" : "var(--text)",
                cursor: "pointer",
                fontSize: 11,
                fontWeight: category === cat ? 600 : 400,
              }}
            >
              {t(CATEGORY_LABEL_KEYS[cat] ?? "bim.placement.tool.wall")}
            </button>
          ))}
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "200px minmax(0, 1fr)",
            gap: 12,
            minHeight: 320,
          }}
        >
          {/* Left column: Type list + New / Duplicate */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              borderRight: "1px solid var(--border)",
              paddingRight: 10,
            }}
          >
            <div style={{ display: "flex", gap: 4 }}>
              <button
                type="button"
                data-testid="bim-assembly-new-type"
                onClick={handleNewType}
                style={{
                  flex: 1,
                  padding: "4px 6px",
                  fontSize: 11,
                  borderRadius: 4,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  color: "var(--text)",
                  cursor: "pointer",
                }}
              >
                {t("bim.assembly.newType")}
              </button>
              <button
                type="button"
                data-testid="bim-assembly-duplicate"
                disabled={!selectedTypeId}
                onClick={handleDuplicate}
                style={{
                  flex: 1,
                  padding: "4px 6px",
                  fontSize: 11,
                  borderRadius: 4,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  color: "var(--text)",
                  cursor: selectedTypeId ? "pointer" : "default",
                }}
              >
                {t("bim.assembly.duplicate")}
              </button>
            </div>
            <button
              type="button"
              data-testid="bim-assembly-delete"
              disabled={!canDeleteType}
              title={
                selectedUsageCount > 0
                  ? `${t("bim.viewTemplates.deleteBtn")} (${selectedUsageCount})`
                  : t("bim.viewTemplates.deleteBtn")
              }
              onClick={handleDeleteType}
              style={{
                padding: "3px 6px",
                fontSize: 11,
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                color: canDeleteType ? "var(--danger, #e06c75)" : "var(--text-dim)",
                opacity: canDeleteType ? 1 : 0.6,
                cursor: canDeleteType ? "pointer" : "default",
              }}
            >
              {t("bim.viewTemplates.deleteBtn")}
            </button>
            <div style={{ display: "flex", flexDirection: "column", gap: 3, overflowY: "auto" }}>
              {typesInCat.map((ty) => {
                const count = model.instanceCount(ty.id);
                return (
                  <button
                    key={ty.id}
                    type="button"
                    onClick={() => loadTypeIntoForm(ty.id)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 6,
                      textAlign: "left",
                      padding: "5px 7px",
                      borderRadius: 4,
                      border: `1px solid ${ty.id === selectedTypeId ? "var(--accent)" : "transparent"}`,
                      background: ty.id === selectedTypeId ? "var(--bg)" : "transparent",
                      color: "var(--text)",
                      cursor: "pointer",
                      fontSize: 11.5,
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {ty.name}
                    </span>
                    {count > 0 && (
                      <span
                        data-testid={`bim-assembly-type-count-${ty.id}`}
                        style={{
                          fontSize: 10,
                          color: "var(--text-dim)",
                          background: "var(--bg-elev)",
                          border: "1px solid var(--border)",
                          borderRadius: 9,
                          padding: "0 5px",
                          flexShrink: 0,
                        }}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right column: Selected type editor + Live SVG section preview */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
            {selectedTypeId ? (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 110px", gap: 8 }}>
                  <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                      {t("bim.assembly.typeName")}
                    </span>
                    <input
                      data-testid="bim-assembly-name-input"
                      value={typeName}
                      onChange={(e) => setTypeName(e.target.value)}
                      style={{
                        background: "var(--bg)",
                        color: "var(--text)",
                        border: "1px solid var(--border)",
                        borderRadius: 4,
                        padding: "4px 7px",
                        fontSize: 12,
                      }}
                    />
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                      {t("bim.assembly.fireRating")}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={4}
                      step={0.5}
                      value={fireRating}
                      onChange={(e) => setFireRating(Math.max(0, Number(e.target.value) || 0))}
                      style={{
                        background: "var(--bg)",
                        color: "var(--text)",
                        border: "1px solid var(--border)",
                        borderRadius: 4,
                        padding: "4px 7px",
                        fontSize: 12,
                      }}
                    />
                  </label>
                </div>

                {presetsForCat.length > 0 && isComposite && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                      {t("bim.assembly.loadPreset")}
                    </span>
                    {presetsForCat.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          if (p.layers) setLayers(p.layers.map((l) => ({ ...l })));
                          if (typeof p.fireRatingHours === "number") setFireRating(p.fireRatingHours);
                        }}
                        style={{
                          padding: "2px 7px",
                          fontSize: 10.5,
                          borderRadius: 3,
                          border: "1px solid var(--border)",
                          background: "var(--bg)",
                          color: "var(--text)",
                          cursor: "pointer",
                        }}
                      >
                        {t(p.nameKey)}
                      </button>
                    ))}
                  </div>
                )}

                {isComposite ? (
                  <>
                    {/* Live scaled cross-section SVG preview */}
                    <div
                      data-testid="bim-assembly-preview"
                      style={{
                        border: "1px solid var(--border)",
                        borderRadius: 4,
                        background: "var(--bg)",
                        padding: 8,
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <svg width="100%" height="64" viewBox="0 0 420 64" role="img">
                        {(() => {
                          let xCursor = 10;
                          const availW = 400;
                          return layers.map((l, idx) => {
                            const w = Math.max(8, (l.thickness / totalT) * availW);
                            const x = xCursor;
                            xCursor += w;
                            return (
                              <g key={idx}>
                                <rect
                                  x={x}
                                  y={10}
                                  width={Math.min(w, 410 - x)}
                                  height={40}
                                  fill={layerFillColor(l)}
                                  stroke="#1e293b"
                                  strokeWidth={l.function === "structure" ? 1.8 : 0.8}
                                />
                              </g>
                            );
                          });
                        })()}
                      </svg>
                      <div
                        data-testid="bim-assembly-metrics"
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: 11,
                          color: "var(--text-dim)",
                        }}
                      >
                        <span>
                          {imperial ? `${formatBimInches(metrics.totalThicknessMm)} · ` : ""}
                          {t("bim.assembly.totalThickness", {
                            mm: Math.round(metrics.totalThicknessMm),
                          })}
                        </span>
                        <span>
                          {t("bim.assembly.thermalSummary", {
                            r: metrics.rValue.toFixed(2),
                            u: metrics.uValue.toFixed(2),
                          })}
                        </span>
                      </div>
                    </div>

                    {/* Layer stack editor */}
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontSize: 11, fontWeight: 600 }}>
                          {t("bim.assembly.layersHeading")}
                        </span>
                        <button
                          type="button"
                          data-testid="bim-assembly-add-layer"
                          onClick={() =>
                            setLayers((prev) => [
                              ...prev,
                              {
                                material: BIM_MATERIAL_IDS.wallGypsum,
                                thickness: imperial ? 12.7 : 25,
                                function: "finish",
                                priority: DEFAULT_LAYER_PRIORITIES.finish,
                              },
                            ])
                          }
                          style={{
                            padding: "2px 8px",
                            fontSize: 11,
                            borderRadius: 3,
                            border: "1px solid var(--border)",
                            background: "var(--bg)",
                            color: "var(--text)",
                            cursor: "pointer",
                          }}
                        >
                          {t("bim.assembly.addLayer")}
                        </button>
                      </div>
                      {layers.map((layer, idx) => (
                        <div
                          key={idx}
                          style={{
                            display: "grid",
                            gridTemplateColumns: "95px minmax(0, 1fr) 86px 54px 66px",
                            gap: 4,
                            alignItems: "center",
                          }}
                        >
                          <Select
                            value={layer.function}
                            options={LAYER_FUNCTIONS.map((fn) => ({ value: fn, label: fn }))}
                            onChange={(v) => {
                              const fn = v as LayerFunction;
                              setLayers((prev) =>
                                prev.map((it, i) =>
                                  i === idx
                                    ? { ...it, function: fn, priority: DEFAULT_LAYER_PRIORITIES[fn] }
                                    : it,
                                ),
                              );
                            }}
                          />
                          <Select
                            value={
                              MATERIAL_CHOICES.includes(layer.material)
                                ? layer.material
                                : MATERIAL_CHOICES[0]!
                            }
                            options={MATERIAL_CHOICES.map((m) => ({
                              value: m,
                              label: m.replace("bim-mat:", ""),
                            }))}
                            onChange={(v) =>
                              setLayers((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, material: v } : it,
                                ),
                              )
                            }
                          />
                          <AssemblyLengthInput
                            testId={`bim-assembly-layer-thickness-${idx}`}
                            ariaLabel={lengthUnit}
                            valueMm={layer.thickness}
                            unit={lengthUnit}
                            minMm={1}
                            step={imperial ? 0.125 : 5}
                            showUnit
                            onCommitMm={(thickness) =>
                              setLayers((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, thickness } : it)),
                              )
                            }
                          />
                          <input
                            type="number"
                            min={1}
                            max={5}
                            value={layer.priority ?? DEFAULT_LAYER_PRIORITIES[layer.function]}
                            onChange={(e) =>
                              setLayers((prev) =>
                                prev.map((it, i) =>
                                  i === idx
                                    ? {
                                        ...it,
                                        priority: Math.max(1, Math.min(5, Number(e.target.value) || 1)),
                                      }
                                    : it,
                                ),
                              )
                            }
                            style={{
                              background: "var(--bg)",
                              color: "var(--text)",
                              border: "1px solid var(--border)",
                              borderRadius: 3,
                              padding: "2px 4px",
                              fontSize: 11,
                            }}
                          />
                          <div style={{ display: "flex", gap: 2 }}>
                            <button
                              type="button"
                              onClick={() => moveLayer(idx, -1)}
                              disabled={idx === 0}
                              style={{ padding: "1px 4px", fontSize: 10 }}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              onClick={() => moveLayer(idx, 1)}
                              disabled={idx === layers.length - 1}
                              style={{ padding: "1px 4px", fontSize: 10 }}
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setLayers((prev) =>
                                  prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev,
                                )
                              }
                              disabled={layers.length <= 1}
                              style={{ padding: "1px 4px", fontSize: 10 }}
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
                    <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                      <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                        {replaceUnitParen(t("bim.placement.width"), lengthUnit)}
                      </span>
                      <AssemblyLengthInput
                        testId="bim-assembly-dim-width"
                        valueMm={dimWidth}
                        unit={lengthUnit}
                        minMm={50}
                        step={imperial ? 1 : 50}
                        onCommitMm={setDimWidth}
                      />
                    </label>
                    {category === "door" || category === "window" ? (
                      <>
                        <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                            {replaceUnitParen(t("bim.placement.height"), lengthUnit)}
                          </span>
                          <AssemblyLengthInput
                            testId="bim-assembly-dim-height"
                            valueMm={dimHeight}
                            unit={lengthUnit}
                            minMm={200}
                            step={imperial ? 1 : 50}
                            onCommitMm={setDimHeight}
                          />
                        </label>
                        <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                            {replaceUnitParen(t("bim.placement.sill"), lengthUnit)}
                          </span>
                          <AssemblyLengthInput
                            testId="bim-assembly-dim-sill"
                            valueMm={dimSill}
                            unit={lengthUnit}
                            minMm={0}
                            step={imperial ? 1 : 50}
                            onCommitMm={setDimSill}
                          />
                        </label>
                      </>
                    ) : (
                      <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                          {replaceUnitParen(t("bim.assembly.depth"), lengthUnit)}
                        </span>
                        <AssemblyLengthInput
                          testId="bim-assembly-dim-depth"
                          valueMm={dimDepth}
                          unit={lengthUnit}
                          minMm={50}
                          step={imperial ? 0.5 : 25}
                          onCommitMm={setDimDepth}
                        />
                      </label>
                    )}
                    <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                      <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                        {t("bim.assembly.material")}
                      </span>
                      <Select
                        value={material}
                        options={MATERIAL_CHOICES.map((m) => ({
                          value: m,
                          label: m.replace("bim-mat:", ""),
                        }))}
                        onChange={(v) => setMaterial(v)}
                      />
                    </label>
                  </div>
                )}

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: "auto" }}>
                  <button
                    type="button"
                    data-testid="bim-assembly-save-btn"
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
                    {t("bim.assembly.saveBtn")}
                  </button>
                </div>
              </>
            ) : (
              <div style={{ color: "var(--text-dim)", padding: 12 }}>
                {t("bim.assembly.emptyCategory")}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
