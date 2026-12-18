import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { Entity } from "../../engine/scene/entity";
import type { CommandSession } from "../../commands/session";
import { detach, isGenerated } from "../../engine/scene/generated";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { elementOfEmitted } from "../element/solve";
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
  const typeObj = state.model.type(first.typeId);
  const levelObj = state.model.level(first.level);
  const generatedSelection = selectedEntities.filter(isGenerated);
  const specDoc = state.model.spec();
  const activeSpecs = specDoc ? activeSpecItems(specDoc) : [];
  const linkedSpec = resolveElementSpecItem(state.model, first);
  const linkedKeynote = resolveElementKeynote(state.model, first);
  const assignedTypeSpecId =
    typeof typeObj?.values[SPEC_ITEM_PARAMETER] === "string"
      ? typeObj.values[SPEC_ITEM_PARAMETER]
      : "";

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
      <div style={{ display: "grid", gridTemplateColumns: "82px 1fr", gap: "4px 8px" }}>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.count")}</span>
        <span>{elements.size}</span>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.category")}</span>
        <span style={{ textTransform: "capitalize" }}>{first.category}</span>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.type")}</span>
        <span>{typeObj?.name ?? first.typeId}</span>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.level")}</span>
        <span>{levelObj?.name ?? first.level}</span>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.spec")}</span>
        <span>
          {specDoc ? (
            <select
              value={assignedTypeSpecId}
              aria-label={t("bim.inspector.spec")}
              onChange={(e) => {
                if (!typeObj) return;
                const val = e.target.value.trim();
                assignSpecToType(state.model, typeObj.id, val || null);
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, "Assign Spec");
              }}
              style={{
                width: "100%",
                padding: "2px 4px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                color: "var(--text)",
                fontSize: 11,
              }}
            >
              <option value="">{t("bim.inspector.specNone")}</option>
              {activeSpecs.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code + " - " + item.title}
                </option>
              ))}
            </select>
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
