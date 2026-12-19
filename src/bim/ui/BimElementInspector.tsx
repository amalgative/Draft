import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import { Select } from "../../ui/common/Select";
import type { Category } from "../element/category";
import {
  ALWAYS_STRUCTURAL_CATEGORIES,
  isStructural,
  STRUCTURAL_PARAMETER,
} from "../element/structural";
import type { Drawing } from "../../engine/scene/drawing";
import type { Entity } from "../../engine/scene/entity";
import type { CommandSession } from "../../commands/session";
import { detach, isGenerated } from "../../engine/scene/generated";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { elementOfEmitted } from "../element/solve";
import { applyListeningDim, computeListeningDims } from "../element/listeningDims";
import { syncEmitted } from "../element/sync";
import { assignSpecToType, resolveElementKeynote, resolveElementSpecItem, SPEC_ITEM_PARAMETER } from "../element/specLink";
import { activeSpecItems } from "../io/amspec";
import { getBimState, notifyBimState, subscribeBimState } from "../state/bimDocumentStore";

function detachBimSelection(drawing: Drawing, generatedSelection: readonly Entity[]): void {
  const detached = generatedSelection.map(detach);
  historyFor(drawing).execute(
    new ModifyEntitiesCommand(drawing, generatedSelection, detached, "Detach BIM Geometry"),
  );
}

const NUMERIC_PARAMS_BY_CATEGORY: Partial<
  Record<Category, readonly { readonly key: string; readonly labelKey: StringKey }[]>
> = {
  wall: [{ key: "height", labelKey: "bim.inspector.param.height" }],
  door: [
    { key: "width", labelKey: "bim.inspector.param.width" },
    { key: "height", labelKey: "bim.inspector.param.height" },
  ],
  window: [
    { key: "width", labelKey: "bim.inspector.param.width" },
    { key: "height", labelKey: "bim.inspector.param.height" },
    { key: "sillHeight", labelKey: "bim.inspector.param.sillHeight" },
  ],
  stair: [
    { key: "width", labelKey: "bim.inspector.param.width" },
    { key: "rise", labelKey: "bim.inspector.param.rise" },
    { key: "treadDepth", labelKey: "bim.inspector.param.treadDepth" },
  ],
  ramp: [
    { key: "width", labelKey: "bim.inspector.param.width" },
    { key: "rise", labelKey: "bim.inspector.param.rise" },
    { key: "thickness", labelKey: "bim.inspector.param.thickness" },
  ],
  floor: [{ key: "thickness", labelKey: "bim.inspector.param.thickness" }],
  ceiling: [
    { key: "offset", labelKey: "bim.inspector.param.offset" },
    { key: "ceilingThickness", labelKey: "bim.inspector.param.thickness" },
  ],
  roof: [
    { key: "slope", labelKey: "bim.inspector.param.slope" },
    { key: "thickness", labelKey: "bim.inspector.param.thickness" },
    { key: "overhang", labelKey: "bim.inspector.param.overhang" },
  ],
  column: [
    { key: "sectionWidth", labelKey: "bim.inspector.param.width" },
    { key: "sectionDepth", labelKey: "bim.inspector.param.depth" },
  ],
  beam: [
    { key: "sectionWidth", labelKey: "bim.inspector.param.width" },
    { key: "sectionDepth", labelKey: "bim.inspector.param.depth" },
    { key: "offset", labelKey: "bim.inspector.param.offset" },
  ],
  brace: [
    { key: "sectionWidth", labelKey: "bim.inspector.param.width" },
    { key: "sectionDepth", labelKey: "bim.inspector.param.depth" },
  ],
  foundation: [
    { key: "width", labelKey: "bim.inspector.param.width" },
    { key: "depth", labelKey: "bim.inspector.param.depth" },
    { key: "thickness", labelKey: "bim.inspector.param.thickness" },
  ],
  mass: [{ key: "height", labelKey: "bim.inspector.param.height" }],
};

const STRUCTURAL_CAPABLE: ReadonlySet<Category> = new Set<Category>([
  "wall",
  "floor",
  "column",
  "beam",
  "brace",
  "foundation",
]);

function ParamNumberInput({
  value,
  ariaLabel,
  onCommit,
}: {
  value: number | undefined;
  ariaLabel: string;
  onCommit: (next: number) => void;
}) {
  const [draft, setDraft] = useState(value !== undefined ? String(value) : "");
  useEffect(() => {
    setDraft(value !== undefined ? String(value) : "");
  }, [value]);

  const commit = () => {
    const parsed = Number(draft.trim());
    if (draft.trim() && Number.isFinite(parsed) && parsed > 0) {
      if (parsed !== value) onCommit(parsed);
    } else {
      setDraft(value !== undefined ? String(value) : "");
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={draft}
      placeholder="—"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        }
      }}
      style={{
        boxSizing: "border-box",
        width: "100%",
        padding: "2px 4px",
        borderRadius: 3,
        border: "1px solid var(--border)",
        background: "var(--bg)",
        color: "var(--text)",
        fontSize: 11,
      }}
    />
  );
}

export function BimElementInspector({
  drawing,
}: {
  drawing: Drawing;
  session?: CommandSession;
}) {
  useLanguage();
  const [, bump] = useState(0);
  useEffect(() => {
    const u1 = drawing.subscribe(() => bump((n) => n + 1));
    const u2 = subscribeBimState(drawing, () => bump((n) => n + 1));
    return () => {
      u1();
      u2();
    };
  }, [drawing]);

  const state = getBimState(drawing);
  if (!state) return null;

  const selectedEntities = [...drawing.selected]
    .map((id) => drawing.get(id))
    .filter((e): e is NonNullable<typeof e> => e !== undefined);

  const elements = new Map<string, ReturnType<typeof state.model.element>>();
  for (const ent of selectedEntities) {
    const owner = elementOfEmitted(ent);
    if (owner && !elements.has(owner)) {
      const el = state.model.element(owner);
      if (el) elements.set(owner, el);
    }
  }

  if (elements.size === 0) {
    return (
      <div style={{ padding: "8px 10px", fontSize: 11.5, color: "var(--text-dim)" }}>
        {t("bim.inspector.empty")}
      </div>
    );
  }

  const first = [...elements.values()][0]!;
  const selectedList = [...elements.values()].filter((e): e is NonNullable<typeof e> => Boolean(e));
  const typeObj = state.model.type(first.typeId);
  const levels = state.model.levels();
  const generatedSelection = selectedEntities.filter(isGenerated);
  const specDoc = state.model.spec();
  const activeSpecs = specDoc ? activeSpecItems(specDoc) : [];
  const linkedSpec = resolveElementSpecItem(state.model, first);
  const linkedKeynote = resolveElementKeynote(state.model, first);
  const assignedTypeSpecId =
    typeof typeObj?.values[SPEC_ITEM_PARAMETER] === "string"
      ? typeObj.values[SPEC_ITEM_PARAMETER]
      : "";
  const categoryParams = NUMERIC_PARAMS_BY_CATEGORY[first.category] ?? [];
  const showStructural = STRUCTURAL_CAPABLE.has(first.category);
  const structuralAlways = ALWAYS_STRUCTURAL_CATEGORIES.has(first.category);
  const structuralChecked = isStructural(state.model, first);
  const listeningDims = computeListeningDims(state.model, new Set(elements.keys()));

  return (
    <div style={{ borderTop: "1px solid var(--border)", padding: "8px 10px", fontSize: 11.5 }}>
      <div
        style={{
          fontSize: 11,
          fontWeight: 600,
          textTransform: "uppercase",
          letterSpacing: 0.4,
          color: "var(--accent)",
          marginBottom: 6,
        }}
      >
        {t("bim.inspector.heading")}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "82px 1fr", gap: "4px 8px", alignItems: "center" }}>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.count")}</span>
        <span>{elements.size}</span>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.category")}</span>
        <span style={{ textTransform: "capitalize" }}>{first.category}</span>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.type")}</span>
        <span>{typeObj?.name ?? first.typeId}</span>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.level")}</span>
        <span>
          <Select
            value={first.level}
            ariaLabel={t("bim.inspector.level")}
            options={levels.map((lv) => ({ value: lv.id, label: lv.name }))}
            onChange={(nextLevel) => {
              for (const el of selectedList) el.level = nextLevel;
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, "Change Level");
            }}
          />
        </span>
        {categoryParams.map((p) => {
          const raw = first.parameters[p.key] ?? typeObj?.values[p.key];
          const numVal = typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
          const label = t(p.labelKey);
          return (
            <div key={p.key} style={{ display: "contents" }}>
              <span style={{ color: "var(--text-dim)" }}>{label}</span>
              <ParamNumberInput
                value={numVal}
                ariaLabel={label}
                onCommit={(nextVal) => {
                  for (const el of selectedList) {
                    if (el.category === first.category) {
                      el.parameters = { ...el.parameters, [p.key]: nextVal };
                    }
                  }
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, "Edit Parameter");
                }}
              />
            </div>
          );
        })}
        {showStructural && (
          <>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.structural")}</span>
            <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11 }}>
              <input
                type="checkbox"
                aria-label={t("bim.inspector.structural")}
                checked={structuralChecked}
                disabled={structuralAlways}
                onChange={(e) => {
                  for (const el of selectedList) {
                    el.parameters = { ...el.parameters, [STRUCTURAL_PARAMETER]: e.target.checked };
                  }
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, "Toggle Structural");
                }}
              />
              <span>{structuralAlways ? t("bim.inspector.structuralAlways") : t("bim.inspector.structuralToggle")}</span>
            </label>
          </>
        )}
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.spec")}</span>
        <span>
          {specDoc ? (
            <Select
              value={assignedTypeSpecId}
              ariaLabel={t("bim.inspector.spec")}
              options={[
                { value: "", label: t("bim.inspector.specNone") },
                ...activeSpecs.map((item) => ({
                  value: item.id,
                  label: item.code + " - " + item.title,
                })),
              ]}
              onChange={(val) => {
                if (!typeObj) return;
                assignSpecToType(state.model, typeObj.id, val.trim() || null);
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, "Assign Spec");
              }}
            />
          ) : (
            linkedSpec ? linkedSpec.code + " - " + linkedSpec.title : t("bim.inspector.specNone")
          )}
        </span>
        {linkedKeynote && (
          <>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.spec.field.keynote")}</span>
            <span>{linkedKeynote}</span>
          </>
        )}
      </div>
      {listeningDims.length > 0 && (
        <div
          data-testid="bim-listening-dims"
          style={{
            marginTop: 8,
            paddingTop: 6,
            borderTop: "1px solid var(--border)",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
            {t("bim.listening.heading")}
          </div>
          {listeningDims.map((ld) => {
            const labelKey =
              ld.kind === "wallLength"
                ? "bim.listening.wallLength"
                : ld.kind === "wallToWall"
                  ? "bim.listening.wallToWall"
                  : ld.kind === "openingFromStart"
                    ? "bim.listening.fromStart"
                    : "bim.listening.fromEnd";
            const label = t(labelKey);
            return (
              <div
                key={ld.id}
                style={{ display: "grid", gridTemplateColumns: "82px 1fr", gap: "4px 8px", alignItems: "center" }}
              >
                <span style={{ color: "var(--text-dim)", fontSize: 11 }}>{label}</span>
                <ParamNumberInput
                  value={Math.round(ld.valueMm)}
                  ariaLabel={label}
                  onCommit={(nextVal) => {
                    const res = applyListeningDim(state.model, ld, nextVal);
                    if (res.ok) {
                      notifyBimState(drawing);
                      syncEmitted(drawing, state.model, "Listening Dim");
                    }
                  }}
                />
              </div>
            );
          })}
        </div>
      )}
      {generatedSelection.length > 0 && (
        <button
          type="button"
          style={{
            marginTop: 8,
            width: "100%",
            padding: "4px 8px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg-panel)",
            color: "var(--text)",
            cursor: "pointer",
            font: "inherit",
          }}
          onClick={() => detachBimSelection(drawing, generatedSelection)}
        >
          {t("bim.inspector.detach")}
        </button>
      )}
    </div>
  );
}
