/**
 * **Levels & Datums Manager** modal (`dialog:bimLevels`).
 * Provides inline level creation, renaming, elevation editing, story/plan
 * toggles, and one-click plan view creation instead of CLI string/value prompts.
 */

import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import { sortedByElevation, type Level } from "../element/datum/level";
import { makeView } from "../views/view";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState, subscribeBimState } from "../state/bimDocumentStore";

export function BimLevelsModal({
  open,
  drawing,
  onClose,
}: {
  open: boolean;
  drawing: Drawing;
  onClose: () => void;
}) {
  useLanguage();
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });
  const [, bump] = useState(0);
  const [newName, setNewName] = useState("");
  const [newElev, setNewElev] = useState("3000");
  const [autoPlan, setAutoPlan] = useState(true);

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  useEffect(() => {
    if (!open) return;
    const state = getBimState(drawing);
    if (!state) return;
    const sorted = sortedByElevation(state.model.levels());
    const top = sorted[sorted.length - 1];
    const nextElev = top ? top.elevation + 3000 : 0;
    setNewName(`${t("bim.placement.level")} ${sorted.length + 1}`);
    setNewElev(String(Math.round(nextElev)));
  }, [open, drawing]);

  if (!open) return null;
  const state = getBimState(drawing);
  if (!state) return null;
  const model = state.model;
  const levels = sortedByElevation(model.levels());

  const commit = (label: string) => {
    syncEmitted(drawing, model, label);
    notifyBimState(drawing);
  };

  const handleAdd = () => {
    const clean = newName.trim();
    const elev = Number(newElev);
    if (!clean || !Number.isFinite(elev)) return;
    if (levels.some((l) => l.name.toLowerCase() === clean.toLowerCase())) return;
    const lvl: Level = {
      id: model.mint(),
      name: clean,
      elevation: elev,
      story: true,
      generatesPlan: autoPlan,
    };
    model.addLevel(lvl);
    if (autoPlan) {
      model.addView(makeView(model.mint(), `${clean} Plan`, "plan", lvl.id));
    }
    commit("Level");
    setNewName([t("bim.placement.level"), String(levels.length + 2)].join(" "));
    setNewElev(String(Math.round(elev + 3000)));
  };

  const handleUpdateElev = (id: string, val: string) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return;
    model.updateLevelElevation(id, num);
    commit("Level");
  };

  const handleRename = (lvl: Level, raw: string, input: HTMLInputElement) => {
    const next = raw.trim();
    if (!next || next === lvl.name) {
      input.value = lvl.name;
      return;
    }
    const updated = model.updateLevel(lvl.id, { name: next });
    if (!updated) {
      input.value = lvl.name;
      return;
    }
    commit("Level");
  };

  return (
    <ModalPortal onEscape={onClose}>
      <div
        ref={modalRef}
        data-testid="bim-levels-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("bim.levelsModal.title")}
        onClick={onClose}
        style={backdropStyle}
      >
        <div onClick={(e) => e.stopPropagation()} style={{ ...cardStyle, width: 540 }}>
          <div style={headerStyle}>
            <strong style={{ fontSize: 13.5 }}>{t("bim.levelsModal.title")}</strong>
            <button type="button" onClick={onClose} style={ghostBtn}>×</button>
          </div>

          <div style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 6 }}>
            {levels.map((lvl) => (
              <div
                key={lvl.id}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 110px auto auto",
                  alignItems: "center",
                  gap: 6,
                  padding: "6px 8px",
                  borderRadius: 4,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  fontSize: 11.5,
                }}
              >
                <input
                  key={lvl.id + ":" + lvl.name}
                  type="text"
                  data-testid={"bim-level-name-" + lvl.id}
                  aria-label={t("bim.prompt.levelName")}
                  defaultValue={lvl.name}
                  onBlur={(e) => handleRename(lvl, e.currentTarget.value, e.currentTarget)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") {
                      e.currentTarget.value = lvl.name;
                      e.currentTarget.blur();
                    }
                  }}
                  style={{ ...inputStyle, fontWeight: 600, minWidth: 0 }}
                />
                <input
                  type="number"
                  value={lvl.elevation}
                  onChange={(e) => handleUpdateElev(lvl.id, e.target.value)}
                  style={inputStyle}
                />
                <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10.5, color: "var(--text-dim)", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    data-testid={"bim-level-story-" + lvl.id}
                    checked={lvl.story}
                    onChange={(e) => {
                      model.updateLevel(lvl.id, { story: e.target.checked });
                      commit("Level");
                    }}
                  />
                  {t("bim.levelsModal.story")}
                </label>
                <button
                  type="button"
                  style={ghostBtn}
                  onClick={() => {
                    const v = makeView(model.mint(), `${lvl.name} Plan`, "plan", lvl.id);
                    model.addView(v);
                    model.setActiveView(v.id);
                    commit("BIM View");
                  }}
                >
                  {t("bim.levelsModal.addPlan")}
                </button>
              </div>
            ))}
          </div>

          <div
            style={{
              padding: 12,
              borderTop: "1px solid var(--border)",
              background: "var(--bg-elev)",
              display: "flex",
              alignItems: "center",
              gap: 6,
              flexWrap: "wrap",
            }}
          >
            <input
              type="text"
              data-testid="bim-levels-new-name"
              placeholder={t("bim.prompt.levelName")}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              style={{ ...inputStyle, flex: 1, minWidth: 120 }}
            />
            <input
              type="number"
              data-testid="bim-levels-new-elev"
              value={newElev}
              onChange={(e) => setNewElev(e.target.value)}
              style={{ ...inputStyle, width: 100 }}
            />
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10.5, cursor: "pointer" }}>
              <input type="checkbox" checked={autoPlan} onChange={(e) => setAutoPlan(e.target.checked)} />
              {t("bim.levelsModal.autoPlan")}
            </label>
            <button type="button" data-testid="bim-levels-add-btn" onClick={handleAdd} style={primaryBtn}>
              {t("bim.levelsModal.addBtn")}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

const backdropStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,0.55)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 16,
  zIndex: 1000,
};

const cardStyle: React.CSSProperties = {
  maxWidth: "94vw",
  maxHeight: "86vh",
  background: "var(--bg-panel)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  color: "var(--text)",
  boxShadow: "0 18px 48px rgba(0,0,0,0.38)",
};

const headerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "10px 14px",
  borderBottom: "1px solid var(--border)",
};

const inputStyle: React.CSSProperties = {
  padding: "4px 7px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11.5,
};

const ghostBtn: React.CSSProperties = {
  padding: "3px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
  cursor: "pointer",
};

const primaryBtn: React.CSSProperties = {
  padding: "5px 12px",
  borderRadius: 4,
  border: "none",
  background: "var(--accent)",
  color: "#fff",
  fontSize: 11,
  fontWeight: 600,
  cursor: "pointer",
};
