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
import {
  applyBuildoutPackToModel,
  BUILTIN_BUILDOUT_PACKS,
  exportBuildoutPackJson,
  parseBuildoutPackJson,
} from "../element/buildoutPack";
import { CEILING_STYLES, CEILING_STYLE_PARAMETER } from "../element/ceiling";
import { FOUNDATION_KINDS, FOUNDATION_KIND_PARAMETER, PILE_COUNT_PARAMETER } from "../element/foundation";
import { BIM_MATERIAL_IDS } from "../element/materials";
import {
  DOOR_GLAZING_PARAMETER,
  DOOR_LEAF_GLAZINGS,
  DOOR_OPERATIONS,
  DOOR_OPERATION_PARAMETER,
  FRAME_MATERIAL_PARAMETER,
  MUNTIN_COLS_PARAMETER,
  MUNTIN_ROWS_PARAMETER,
  SIDELITE_WIDTH_PARAMETER,
  TRANSOM_HEIGHT_PARAMETER,
  WINDOW_OPERATIONS,
  WINDOW_OPERATION_PARAMETER,
} from "../element/openingBuildout";
import {
  STAIR_CONSTRUCTIONS,
  STAIR_CONSTRUCTION_PARAMETER,
  STAIR_SHAPES,
  STAIR_SHAPE_PARAMETER,
} from "../element/stair";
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
  "ceiling",
  "roof",
  "foundation",
  "stair",
  "door",
  "window",
  "column",
  "beam",
];

const CATEGORY_LABEL_KEYS: Readonly<Record<string, StringKey>> = {
  wall: "bim.placement.tool.wall",
  floor: "bim.placement.tool.floor",
  ceiling: "cmd.bim.ceiling.title",
  roof: "bim.placement.tool.roof",
  foundation: "cmd.bim.foundation.title",
  stair: "cmd.bim.stair.title",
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
  const [frameMaterial, setFrameMaterial] = useState<string>(BIM_MATERIAL_IDS.steel);
  const [doorOp, setDoorOp] = useState<string>("singleSwing");
  const [doorGlaze, setDoorGlaze] = useState<string>("flush");
  const [winOp, setWinOp] = useState<string>("fixed");
  const [muntinRows, setMuntinRows] = useState<number>(1);
  const [muntinCols, setMuntinCols] = useState<number>(1);
  const [transomH, setTransomH] = useState<number>(0);
  const [sideliteW, setSideliteW] = useState<number>(0);
  const [ceilingStyle, setCeilingStyle] = useState<string>("flat");
  const [stairConst, setStairConst] = useState<string>("closedTimberStringer");
  const [stairShape, setStairShape] = useState<string>("straight");
  const [fndKind, setFndKind] = useState<string>("pad");
  const [pileCount, setPileCount] = useState<number>(4);
  const [selectedPackId, setSelectedPackId] = useState<string>(BUILTIN_BUILDOUT_PACKS[0]!.id);
  const [packStatus, setPackStatus] = useState<string | null>(null);
  const packInputRef = useRef<HTMLInputElement>(null);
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
    if (
      ty.category === "wall" ||
      ty.category === "floor" ||
      ty.category === "roof" ||
      ty.category === "ceiling"
    ) {
      setLayers(extractTypeLayers(ty));
      setCeilingStyle(String(ty.values[CEILING_STYLE_PARAMETER] ?? "flat"));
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
      setFrameMaterial(String(ty.values[FRAME_MATERIAL_PARAMETER] ?? BIM_MATERIAL_IDS.steel));
      setDoorOp(String(ty.values[DOOR_OPERATION_PARAMETER] ?? "singleSwing"));
      setDoorGlaze(String(ty.values[DOOR_GLAZING_PARAMETER] ?? "flush"));
      setWinOp(String(ty.values[WINDOW_OPERATION_PARAMETER] ?? "fixed"));
      setMuntinRows(Math.max(1, Math.min(6, Number(ty.values[MUNTIN_ROWS_PARAMETER] ?? 1))));
      setMuntinCols(Math.max(1, Math.min(6, Number(ty.values[MUNTIN_COLS_PARAMETER] ?? 1))));
      setTransomH(Math.max(0, Number(ty.values[TRANSOM_HEIGHT_PARAMETER] ?? 0)));
      setSideliteW(Math.max(0, Number(ty.values[SIDELITE_WIDTH_PARAMETER] ?? 0)));
      setStairConst(String(ty.values[STAIR_CONSTRUCTION_PARAMETER] ?? "closedTimberStringer"));
      setStairShape(String(ty.values[STAIR_SHAPE_PARAMETER] ?? "straight"));
      setFndKind(String(ty.values[FOUNDATION_KIND_PARAMETER] ?? "pad"));
      setPileCount(Number(ty.values[PILE_COUNT_PARAMETER] ?? 4) === 2 ? 2 : 4);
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

  const isComposite =
    category === "wall" || category === "floor" || category === "roof" || category === "ceiling";
  const presetsForCat = ARCHITECTURAL_ASSEMBLY_PRESETS.filter((p) => p.category === category);

  const handleApplyPack = () => {
    const pack = BUILTIN_BUILDOUT_PACKS.find((p) => p.id === selectedPackId);
    if (!pack) return;
    const res = applyBuildoutPackToModel(model, pack);
    syncEmitted(drawing, model, t("bim.assembly.applyPack"));
    notifyBimState(drawing);
    setRev((n) => n + 1);
    setPackStatus(
      t("bim.assembly.packApplied", {
        name: pack.name,
        count: String(res.added + res.updated),
      }),
    );
  };

  const handleExportPack = () => {
    const json = exportBuildoutPackJson(model, "Custom Build-Out");
    try {
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "custom-buildout.ambuildout";
      a.click();
      URL.revokeObjectURL(url);
      setPackStatus(t("bim.assembly.packExported"));
    } catch {
      setPackStatus(t("bim.assembly.packExported"));
    }
  };

  const handleImportPackFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseBuildoutPackJson(String(reader.result ?? ""));
      if (!parsed) return;
      const res = applyBuildoutPackToModel(model, parsed);
      syncEmitted(drawing, model, t("bim.assembly.importPack"));
      notifyBimState(drawing);
      setRev((n) => n + 1);
      setPackStatus(
        t("bim.assembly.packApplied", {
          name: parsed.name,
          count: String(res.added + res.updated),
        }),
      );
    };
    reader.readAsText(file);
  };

  const handleSave = () => {
    if (!selectedTypeId) return;
    if (isComposite) {
      saveElementTypeAssembly(model, selectedTypeId, {
        name: typeName,
        layers,
        fireRatingHours: fireRating,
        ...(category === "ceiling" ? { ceilingStyle } : {}),
      });
    } else if (category === "door") {
      saveElementTypeAssembly(model, selectedTypeId, {
        name: typeName,
        width: dimWidth,
        height: dimHeight,
        sillHeight: dimSill,
        material,
        frameMaterial,
        doorOperation: doorOp,
        doorLeafGlazing: doorGlaze,
        fireRatingHours: fireRating,
      });
    } else if (category === "window") {
      saveElementTypeAssembly(model, selectedTypeId, {
        name: typeName,
        width: dimWidth,
        height: dimHeight,
        sillHeight: dimSill,
        material,
        frameMaterial,
        windowOperation: winOp,
        muntinRows,
        muntinCols,
        transomHeightMm: transomH,
        sideliteWidthMm: sideliteW,
        fireRatingHours: fireRating,
      });
    } else if (category === "stair") {
      saveElementTypeAssembly(model, selectedTypeId, {
        name: typeName,
        width: dimWidth,
        material,
        stairConstruction: stairConst,
        stairShape,
      });
    } else if (category === "foundation") {
      saveElementTypeAssembly(model, selectedTypeId, {
        name: typeName,
        width: dimWidth,
        depth: dimDepth,
        material,
        foundationKind: fndKind,
        pileCount,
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

        {/* Reusable Build-Out Packs bar (.ambuildout) */}
        <div
          data-testid="bim-buildout-pack-bar"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexWrap: "wrap",
            padding: "5px 8px",
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: "var(--bg)",
          }}
        >
          <span style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>
            {t("bim.assembly.buildoutPacks")}
          </span>
          <Select
            ariaLabel={t("bim.assembly.buildoutPacks")}
            value={selectedPackId}
            onChange={(v) => setSelectedPackId(v)}
            options={BUILTIN_BUILDOUT_PACKS.map((p) => ({ value: p.id, label: p.name }))}
          />
          <button
            type="button"
            data-testid="bim-assembly-apply-pack"
            onClick={handleApplyPack}
            style={{
              padding: "3px 8px",
              fontSize: 10.5,
              borderRadius: 4,
              border: "1px solid var(--accent)",
              background: "color-mix(in srgb, var(--accent) 16%, transparent)",
              color: "var(--accent)",
              cursor: "pointer",
            }}
          >
            {t("bim.assembly.applyPack")}
          </button>
          <button
            type="button"
            data-testid="bim-assembly-export-pack"
            onClick={handleExportPack}
            style={{
              padding: "3px 8px",
              fontSize: 10.5,
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
            }}
          >
            {t("bim.assembly.exportPack")}
          </button>
          <button
            type="button"
            data-testid="bim-assembly-import-pack"
            onClick={() => packInputRef.current?.click()}
            style={{
              padding: "3px 8px",
              fontSize: 10.5,
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
            }}
          >
            {t("bim.assembly.importPack")}
          </button>
          <input
            ref={packInputRef}
            type="file"
            accept=".ambuildout,.json"
            style={{ display: "none" }}
            onChange={(e) => handleImportPackFile(e.target.files?.[0])}
          />
          {packStatus && (
            <span data-testid="bim-assembly-pack-status" style={{ fontSize: 10.5, color: "var(--accent)" }}>
              {packStatus}
            </span>
          )}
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
                          {` · STC ${metrics.stcRating}`}
                        </span>
                      </div>
                    </div>

                    {category === "ceiling" && (
                      <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                          {t("bim.assembly.ceilingStyle")}
                        </span>
                        <Select
                          ariaLabel={t("bim.assembly.ceilingStyle")}
                          value={ceilingStyle}
                          onChange={(v) => setCeilingStyle(v)}
                          options={CEILING_STYLES.map((s) => ({ value: s, label: s }))}
                        />
                      </label>
                    )}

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
                    {(category === "door" || category === "window") && (
                      <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                          {t("bim.assembly.frameMaterial")}
                        </span>
                        <Select
                          value={frameMaterial}
                          options={MATERIAL_CHOICES.map((m) => ({
                            value: m,
                            label: m.replace("bim-mat:", ""),
                          }))}
                          onChange={(v) => setFrameMaterial(v)}
                        />
                      </label>
                    )}
                    {category === "door" && (
                      <>
                        <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                            {t("bim.assembly.doorOperation")}
                          </span>
                          <Select
                            ariaLabel={t("bim.assembly.doorOperation")}
                            value={doorOp}
                            options={DOOR_OPERATIONS.map((op) => ({ value: op, label: op }))}
                            onChange={(v) => setDoorOp(v)}
                          />
                        </label>
                        <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                            {t("bim.assembly.doorGlazing")}
                          </span>
                          <Select
                            ariaLabel={t("bim.assembly.doorGlazing")}
                            value={doorGlaze}
                            options={DOOR_LEAF_GLAZINGS.map((g) => ({ value: g, label: g }))}
                            onChange={(v) => setDoorGlaze(v)}
                          />
                        </label>
                      </>
                    )}
                    {category === "window" && (
                      <>
                        <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                            {t("bim.assembly.windowOperation")}
                          </span>
                          <Select
                            ariaLabel={t("bim.assembly.windowOperation")}
                            value={winOp}
                            options={WINDOW_OPERATIONS.map((op) => ({ value: op, label: op }))}
                            onChange={(v) => setWinOp(v)}
                          />
                        </label>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                            <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                              {t("bim.assembly.muntinRows")}
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={6}
                              value={muntinRows}
                              onChange={(e) => setMuntinRows(Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
                              style={{
                                background: "var(--bg)",
                                color: "var(--text)",
                                border: "1px solid var(--border)",
                                borderRadius: 4,
                                padding: "4px 6px",
                                fontSize: 11.5,
                              }}
                            />
                          </label>
                          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                            <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                              {t("bim.assembly.muntinCols")}
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={6}
                              value={muntinCols}
                              onChange={(e) => setMuntinCols(Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
                              style={{
                                background: "var(--bg)",
                                color: "var(--text)",
                                border: "1px solid var(--border)",
                                borderRadius: 4,
                                padding: "4px 6px",
                                fontSize: 11.5,
                              }}
                            />
                          </label>
                        </div>
                        <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                            {t("bim.assembly.transomHeight")}
                          </span>
                          <AssemblyLengthInput
                            valueMm={transomH}
                            unit={lengthUnit}
                            minMm={0}
                            step={imperial ? 1 : 50}
                            onCommitMm={setTransomH}
                          />
                        </label>
                        <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                            {t("bim.assembly.sideliteWidth")}
                          </span>
                          <AssemblyLengthInput
                            valueMm={sideliteW}
                            unit={lengthUnit}
                            minMm={0}
                            step={imperial ? 1 : 50}
                            onCommitMm={setSideliteW}
                          />
                        </label>
                      </>
                    )}
                    {category === "stair" && (
                      <>
                        <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                            {t("bim.assembly.stairConstruction")}
                          </span>
                          <Select
                            ariaLabel={t("bim.assembly.stairConstruction")}
                            value={stairConst}
                            options={STAIR_CONSTRUCTIONS.map((s) => ({ value: s, label: s }))}
                            onChange={(v) => setStairConst(v)}
                          />
                        </label>
                        <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                            {t("bim.assembly.stairShape")}
                          </span>
                          <Select
                            ariaLabel={t("bim.assembly.stairShape")}
                            value={stairShape}
                            options={STAIR_SHAPES.map((s) => ({ value: s, label: s }))}
                            onChange={(v) => setStairShape(v)}
                          />
                        </label>
                      </>
                    )}
                    {category === "foundation" && (
                      <>
                        <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                            {t("bim.assembly.foundationKind")}
                          </span>
                          <Select
                            ariaLabel={t("bim.assembly.foundationKind")}
                            value={fndKind}
                            options={FOUNDATION_KINDS.map((k) => ({ value: k, label: k }))}
                            onChange={(v) => setFndKind(v)}
                          />
                        </label>
                        {fndKind === "pileCap" && (
                          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                            <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                              {t("bim.assembly.pileCount")}
                            </span>
                            <Select
                              ariaLabel={t("bim.assembly.pileCount")}
                              value={String(pileCount)}
                              options={[
                                { value: "2", label: "2" },
                                { value: "4", label: "4" },
                              ]}
                              onChange={(v) => setPileCount(Number(v) === 2 ? 2 : 4)}
                            />
                          </label>
                        )}
                      </>
                    )}
                  </div>
                )}

                {(category === "door" || category === "window") && (
                  <div
                    data-testid="bim-opening-buildout-preview"
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: 4,
                      background: "var(--bg)",
                      padding: 8,
                    }}
                  >
                    <svg width="100%" height="96" viewBox="0 0 360 96" role="img">
                      {category === "window" ? (
                        <g>
                          <rect x="90" y="10" width="180" height="76" fill="#0f172a" stroke="#64748b" strokeWidth="4" />
                          <rect x="96" y="16" width="168" height="64" fill="#38bdf8" fillOpacity="0.32" stroke="#94a3b8" strokeWidth="1.5" />
                          {sideliteW >= 120 && (
                            <>
                              <line x1="126" y1="16" x2="126" y2="80" stroke="#94a3b8" strokeWidth="2.5" />
                              <line x1="234" y1="16" x2="234" y2="80" stroke="#94a3b8" strokeWidth="2.5" />
                            </>
                          )}
                          {transomH >= 150 && (
                            <line x1="96" y1="32" x2="264" y2="32" stroke="#94a3b8" strokeWidth="2.5" />
                          )}
                          {Array.from({ length: Math.max(0, muntinCols - 1) }).map((_, i) => {
                            const x0 = sideliteW >= 120 ? 126 : 96;
                            const x1 = sideliteW >= 120 ? 234 : 264;
                            const x = x0 + ((x1 - x0) * (i + 1)) / muntinCols;
                            const y0 = transomH >= 150 ? 32 : 16;
                            return <line key={`mc-${i}`} x1={x} y1={y0} x2={x} y2="80" stroke="#cbd5e1" strokeWidth="1.4" />;
                          })}
                          {Array.from({ length: Math.max(0, muntinRows - 1) }).map((_, i) => {
                            const x0 = sideliteW >= 120 ? 126 : 96;
                            const x1 = sideliteW >= 120 ? 234 : 264;
                            const y0 = transomH >= 150 ? 32 : 16;
                            const y = y0 + ((80 - y0) * (i + 1)) / muntinRows;
                            return <line key={`mr-${i}`} x1={x0} y1={y} x2={x1} y2={y} stroke="#cbd5e1" strokeWidth="1.4" />;
                          })}
                          {winOp === "doubleHung" && (
                            <line x1="96" y1="48" x2="264" y2="48" stroke="#e2e8f0" strokeWidth="2.4" />
                          )}
                        </g>
                      ) : (
                        <g>
                          {/* Elevation preview */}
                          <rect x="40" y="10" width="90" height="78" fill="#1e293b" stroke="#64748b" strokeWidth="3" />
                          <rect x="45" y="14" width="80" height="72" fill="#a16207" stroke="#94a3b8" strokeWidth="1" />
                          {(doorOp === "doubleSwing" || doorOp === "unequalDouble" || doorOp === "sliding" || doorOp === "bifold") && (
                            <line
                              x1={doorOp === "unequalDouble" ? 99 : 85}
                              y1="14"
                              x2={doorOp === "unequalDouble" ? 99 : 85}
                              y2="86"
                              stroke="#0f172a"
                              strokeWidth="2"
                            />
                          )}
                          {(doorGlaze === "fullStorefront" || doorGlaze === "halfGlass" || doorGlaze === "visionLite") && (
                            <rect
                              x={doorGlaze === "visionLite" ? 104 : 52}
                              y={doorGlaze === "fullStorefront" ? 20 : 20}
                              width={doorGlaze === "visionLite" ? 14 : 66}
                              height={doorGlaze === "fullStorefront" ? 60 : 34}
                              fill="#38bdf8"
                              fillOpacity="0.45"
                              stroke="#e2e8f0"
                              strokeWidth="1"
                            />
                          )}
                          {/* Plan swing preview */}
                          <line x1="185" y1="76" x2="315" y2="76" stroke="#64748b" strokeWidth="4" />
                          <line x1="215" y1="76" x2="285" y2="76" stroke="#0f172a" strokeWidth="5" />
                          {doorOp === "doubleSwing" || doorOp === "unequalDouble" ? (
                            <>
                              <line x1="215" y1="76" x2="215" y2="41" stroke="#38bdf8" strokeWidth="2" />
                              <path d="M 215 41 A 35 35 0 0 1 250 76" fill="none" stroke="#38bdf8" strokeWidth="1.2" strokeDasharray="3 2" />
                              <line x1="285" y1="76" x2="285" y2="41" stroke="#38bdf8" strokeWidth="2" />
                              <path d="M 285 41 A 35 35 0 0 0 250 76" fill="none" stroke="#38bdf8" strokeWidth="1.2" strokeDasharray="3 2" />
                            </>
                          ) : doorOp === "sliding" || doorOp === "pocket" ? (
                            <>
                              <line x1="215" y1="73" x2="255" y2="73" stroke="#38bdf8" strokeWidth="2.2" />
                              <line x1="245" y1="79" x2="285" y2="79" stroke="#38bdf8" strokeWidth="2.2" />
                            </>
                          ) : (
                            <>
                              <line x1="215" y1="76" x2="215" y2="20" stroke="#38bdf8" strokeWidth="2" />
                              <path d="M 215 20 A 56 56 0 0 1 271 76" fill="none" stroke="#38bdf8" strokeWidth="1.2" strokeDasharray="3 2" />
                            </>
                          )}
                        </g>
                      )}
                    </svg>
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
