/**
 * **Phasing & Design Options Manager** modal (`dialog:bimPhasing`).
 * Replaces CLI prompts for `bim.phase` and `bim.designOption` with an
 * interactive dialog showing ordered phases, demolish-selection shortcut, and
 * design option sets with primary/accept controls.
 */

import { useEffect, useRef, useState } from "react";
import { t, tPlural } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import { PHASE_DEMOLISHED_PARAMETER } from "../element/phase";
import { elementOfEmitted } from "../element/solve";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState, subscribeBimState } from "../state/bimDocumentStore";

export function BimPhasingModal({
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
  const [phaseName, setPhaseName] = useState("");
  const [setName, setSetName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  if (!open) return null;
  const state = getBimState(drawing);
  if (!state) return null;
  const model = state.model;
  const phases = model.phases();
  const optionSets = model.designOptionSets();

  const commit = (label: string) => {
    syncEmitted(drawing, model, label);
    notifyBimState(drawing);
  };

  const handleAddPhase = () => {
    const clean = phaseName.trim() || [t("bim.phasingModal.phasesHeading"), String(phases.length + 1)].join(" ");
    const refusal = model.addPhase({
      id: model.mint(),
      name: clean,
      order: phases.length,
    });
    if (refusal) {
      setNotice(refusal);
      return;
    }
    setPhaseName("");
    setNotice(null);
    commit("Phase");
  };

  const handleDemolishSelected = () => {
    const lastPhase = phases[phases.length - 1];
    if (!lastPhase || drawing.selected.size === 0) return;
    let count = 0;
    for (const eid of drawing.selected) {
      const ent = drawing.get(eid);
      const bimId = ent ? elementOfEmitted(ent) : null;
      const el = bimId ? model.element(bimId) : undefined;
      if (el) {
        el.parameters = { ...el.parameters, [PHASE_DEMOLISHED_PARAMETER]: lastPhase.id };
        count += 1;
      }
    }
    if (count > 0) {
      commit("Demolish");
      setNotice(tPlural("bim.echo.demolished", count, { phase: lastPhase.name }));
    }
  };

  const handleAddOptionSet = () => {
    const clean = setName.trim() || [t("bim.options.defaultSetName"), String(optionSets.length + 1)].join(" ");
    const primaryId = model.mint();
    model.addDesignOptionSet({
      id: model.mint(),
      name: clean,
      primaryOptionId: primaryId,
      options: [{ id: primaryId, name: t("bim.options.optionA") }],
    });
    setSetName("");
    commit("Design Option");
  };

  return (
    <ModalPortal onEscape={onClose}>
      <div
        ref={modalRef}
        data-testid="bim-phasing-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("bim.phasingModal.title")}
        onClick={onClose}
        style={backdropStyle}
      >
        <div onClick={(e) => e.stopPropagation()} style={cardStyle}>
          <div style={headerStyle}>
            <strong style={{ fontSize: 13.5 }}>{t("bim.phasingModal.title")}</strong>
            <button type="button" onClick={onClose} style={ghostBtn}>×</button>
          </div>
          {notice && (
            <div style={{ padding: "5px 14px", fontSize: 11, background: "var(--bg-elev)", borderBottom: "1px solid var(--border)" }}>
              {notice}
            </div>
          )}
          <div style={{ flex: 1, overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 16, fontSize: 11.5 }}>
            {/* Phases */}
            <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong style={sectionLbl}>{t("bim.phasingModal.phasesHeading")}</strong>
                <button
                  type="button"
                  disabled={phases.length === 0 || drawing.selected.size === 0}
                  onClick={handleDemolishSelected}
                  style={ghostBtn}
                >
                  {t("bim.phasingModal.demolishSelected")}
                </button>
              </div>
              {phases.map((p, idx) => (
                <div key={p.id} style={rowStyle}>
                  <span style={{ fontFamily: "ui-monospace, monospace", color: "var(--text-dim)", width: 22 }}>{idx + 1}</span>
                  <span style={{ flex: 1, fontWeight: 600 }}>{p.name}</span>
                </div>
              ))}
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  type="text"
                  data-testid="bim-phasing-new-name"
                  placeholder={t("bim.prompt.phaseName")}
                  value={phaseName}
                  onChange={(e) => setPhaseName(e.target.value)}
                  style={{ ...inputStyle, flex: 1 }}
                />
                <button type="button" data-testid="bim-phasing-add-btn" onClick={handleAddPhase} style={primaryBtn}>
                  {t("bim.phasingModal.addPhase")}
                </button>
              </div>
            </section>

            {/* Design Options */}
            <section style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 12 }}>
              <strong style={sectionLbl}>{t("bim.phasingModal.optionsHeading")}</strong>
              {optionSets.map((set) => (
                <div key={set.id} style={{ display: "flex", flexDirection: "column", gap: 4, padding: 8, borderRadius: 4, border: "1px solid var(--border)", background: "var(--bg)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <strong>{set.name}</strong>
                    <div style={{ display: "inline-flex", gap: 4 }}>
                      <button
                        type="button"
                        style={ghostBtn}
                        onClick={() => {
                          model.addDesignOption(set.id, {
                            id: model.mint(),
                            name: [t("bim.options.optionB"), String(set.options.length + 1)].join(" "),
                          });
                          commit("Design Option");
                        }}
                      >
                        + Option
                      </button>
                      <button
                        type="button"
                        style={ghostBtn}
                        onClick={() => {
                          model.acceptPrimaryDesignOption(set.id);
                          commit(t("bim.options.acceptPrimary"));
                        }}
                      >
                        {t("bim.phasingModal.acceptPrimary")}
                      </button>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {set.options.map((opt) => {
                      const isPrimary = set.primaryOptionId === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          style={{
                            ...ghostBtn,
                            borderColor: isPrimary ? "var(--accent)" : "var(--border)",
                            color: isPrimary ? "var(--accent)" : "var(--text)",
                          }}
                          onClick={() => {
                            model.setPrimaryDesignOption(set.id, opt.id);
                            commit("Design Option");
                          }}
                        >
                          {opt.name + (isPrimary ? " ★" : "")}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  type="text"
                  placeholder={t("bim.phasingModal.optionSetName")}
                  value={setName}
                  onChange={(e) => setSetName(e.target.value)}
                  style={{ ...inputStyle, flex: 1 }}
                />
                <button type="button" onClick={handleAddOptionSet} style={ghostBtn}>
                  {t("bim.phasingModal.addOptionSet")}
                </button>
              </div>
            </section>
          </div>
          <div style={footerStyle}>
            <button type="button" onClick={onClose} style={ghostBtn}>{t("bim.assembly.close")}</button>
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
  width: 520,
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
const footerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "flex-end",
  padding: "10px 14px",
  borderTop: "1px solid var(--border)",
  background: "var(--bg-elev)",
};
const sectionLbl: React.CSSProperties = { fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", color: "var(--text-dim)" };
const rowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "5px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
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
  padding: "4px 12px",
  borderRadius: 4,
  border: "none",
  background: "var(--accent)",
  color: "#fff",
  fontSize: 11,
  fontWeight: 600,
  cursor: "pointer",
};
