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
import { isImperialUnit } from "../../commands/file/newBimOptions";
import { unitsOf } from "../../state/documents";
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
  const [gridX, setGridX] = useState(4);
  const [gridY, setGridY] = useState(3);
  const [gridSpacingMm, setGridSpacingMm] = useState(() =>
    isImperialUnit(unitsOf(drawing).baseUnit) ? 6096 : 5000,
  );

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  useEffect(() => {
    if (!open) return;
    const state = getBimState(drawing);
    if (!state) return;
    const imp = isImperialUnit(unitsOf(drawing).baseUnit);
    const stepMm = imp ? 3048 : 3000;
    const sorted = sortedByElevation(state.model.levels());
    const top = sorted[sorted.length - 1];
    const nextElev = top ? top.elevation + stepMm : 0;
    setNewName(`${t("bim.placement.level")} ${sorted.length + 1}`);
    setNewElev(String(imp ? Math.round((nextElev / 304.8) * 10) / 10 : Math.round(nextElev)));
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
    const rawElev = Number(newElev);
    if (!clean || !Number.isFinite(rawElev)) return;
    const elev = imperial ? Math.round(rawElev * 304.8) : rawElev;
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
    const nextMm = elev + (imperial ? 3048 : 3000);
    setNewElev(String(imperial ? Math.round((nextMm / 304.8) * 10) / 10 : Math.round(nextMm)));
  };

  const handleUpdateElev = (id: string, val: string) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return;
    model.updateLevelElevation(id, imperial ? Math.round(num * 304.8) : num);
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

  const imperial = isImperialUnit(unitsOf(drawing).baseUnit);

  const handleGenerateGrids = () => {
    const gx = Math.max(0, Math.min(12, Math.round(gridX)));
    const gy = Math.max(0, Math.min(12, Math.round(gridY)));
    const spacing = Math.max(1500, Math.min(20000, Math.round(gridSpacingMm)));
    const totalW = Math.max(spacing, (Math.max(1, gx) - 1) * spacing);
    const totalD = Math.max(spacing, (Math.max(1, gy) - 1) * spacing);
    const margin = Math.round(spacing * 0.35);
    let added = 0;
    for (let i = 0; i < gx; i++) {
      const name = String(i + 1);
      if (model.grids().some((g) => g.name === name)) continue;
      const x = i * spacing;
      model.addGrid({
        id: model.mint(),
        name,
        sequence: "number",
        start: { x, y: -margin },
        end: { x, y: totalD + margin },
        bubbleStart: false,
        bubbleEnd: true,
        bottomLevelId: null,
        topLevelId: null,
      });
      added++;
    }
    for (let j = 0; j < gy; j++) {
      const name = String.fromCharCode(65 + j);
      if (model.grids().some((g) => g.name === name)) continue;
      const y = j * spacing;
      model.addGrid({
        id: model.mint(),
        name,
        sequence: "letter",
        start: { x: -margin, y },
        end: { x: totalW + margin, y },
        bubbleStart: true,
        bubbleEnd: false,
        bottomLevelId: null,
        topLevelId: null,
      });
      added++;
    }
    if (added > 0) commit(t("cmd.bim.grid.title"));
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
            {levels.map((lvl) => {
              const inUse =
                levels.length <= 1 ||
                model.elements().some((el) => el.level === lvl.id || (el.host.kind === "level" && el.host.id === lvl.id));
              return (
              <div
                key={lvl.id}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 100px auto auto auto",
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
                  step={imperial ? 0.5 : 100}
                  value={imperial ? Math.round((lvl.elevation / 304.8) * 10) / 10 : Math.round(lvl.elevation)}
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
                <button
                  type="button"
                  data-testid={"bim-level-delete-" + lvl.id}
                  aria-label={t("dialog.close")}
                  disabled={inUse}
                  onClick={() => {
                    if (model.deleteLevel(lvl.id)) commit("Level");
                  }}
                  style={{ ...ghostBtn, opacity: inUse ? 0.35 : 1, padding: "2px 6px" }}
                >
                  ×
                </button>
              </div>
              );
            })}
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

          <div
            data-testid="bim-levels-grid-generator"
            style={{
              padding: "10px 12px",
              borderTop: "1px solid var(--border)",
              background: "var(--bg-panel)",
              display: "flex",
              alignItems: "center",
              gap: 6,
              flexWrap: "wrap",
              fontSize: 11,
            }}
          >
            <strong style={{ fontSize: 11, marginRight: 4 }}>{t("cmd.bim.grid.title")}</strong>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ color: "var(--text-dim)" }}>{t("bim.wizard.gridX")}</span>
              <input
                type="number"
                data-testid="bim-grids-x"
                min={0}
                max={12}
                value={gridX}
                onChange={(e) => setGridX(Math.max(0, Number(e.target.value) || 0))}
                style={{ ...inputStyle, width: 48 }}
              />
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ color: "var(--text-dim)" }}>{t("bim.wizard.gridY")}</span>
              <input
                type="number"
                data-testid="bim-grids-y"
                min={0}
                max={12}
                value={gridY}
                onChange={(e) => setGridY(Math.max(0, Number(e.target.value) || 0))}
                style={{ ...inputStyle, width: 48 }}
              />
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ color: "var(--text-dim)" }}>
                {imperial ? t("bim.wizard.gridSpacingFt") : t("bim.wizard.gridSpacing")}
              </span>
              <input
                type="number"
                data-testid="bim-grids-spacing"
                min={imperial ? 5 : 1500}
                max={imperial ? 65 : 20000}
                step={imperial ? 1 : 500}
                value={imperial ? Math.round((gridSpacingMm / 304.8) * 10) / 10 : gridSpacingMm}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (!Number.isFinite(v) || v <= 0) return;
                  setGridSpacingMm(imperial ? Math.round(v * 304.8) : Math.round(v));
                }}
                style={{ ...inputStyle, width: 68 }}
              />
            </label>
            <button
              type="button"
              data-testid="bim-grids-generate-btn"
              onClick={handleGenerateGrids}
              style={ghostBtn}
            >
              {t("bim.levelsModal.addBtn")}
            </button>
          </div>
          {model.grids().length > 0 && (
            <div
              data-testid="bim-grids-list"
              style={{
                padding: "6px 12px 10px",
                background: "var(--bg-panel)",
                display: "flex",
                flexWrap: "wrap",
                gap: 5,
                maxHeight: 90,
                overflowY: "auto",
              }}
            >
              {model.grids().map((g) => (
                <span
                  key={g.id + ":" + g.name}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 3,
                    padding: "2px 4px",
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    fontSize: 10.5,
                  }}
                >
                  <input
                    type="text"
                    data-testid={"bim-grid-name-" + g.id}
                    aria-label={t("cmd.bim.grid.title")}
                    defaultValue={g.name}
                    onBlur={(e) => {
                      const next = e.currentTarget.value.trim();
                      if (!next || next === g.name) {
                        e.currentTarget.value = g.name;
                        return;
                      }
                      if (model.updateGrid(g.id, { name: next })) commit(t("cmd.bim.grid.title"));
                      else e.currentTarget.value = g.name;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                    style={{
                      width: 28,
                      padding: "1px 3px",
                      border: "none",
                      background: "transparent",
                      color: "var(--text)",
                      fontSize: 10.5,
                      fontWeight: 600,
                      textAlign: "center",
                    }}
                  />
                  <button
                    type="button"
                    data-testid={"bim-grid-delete-" + g.id}
                    aria-label={t("dialog.close")}
                    onClick={() => {
                      if (model.deleteGrid(g.id)) commit(t("cmd.bim.grid.title"));
                    }}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "var(--text-dim)",
                      cursor: "pointer",
                      padding: "0 2px",
                      fontSize: 11,
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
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
