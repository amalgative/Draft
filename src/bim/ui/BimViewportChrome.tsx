/**
 * Lazy-mounted BIM viewport chrome — renders the floating Placement Options Bar and
 * dialog-first BIM modals (`BimAssemblyModal`, `BimFamilyEditorModal`, `NewBimWizardModal`,
 * and `CopyToLevelsModal`) only when an `.ambd` building model document is active.
 */

import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { bus } from "../../ipc/bus";
import type { Drawing } from "../../engine/scene/drawing";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import { copyElementsToLevels } from "../element/multiStorey";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState } from "../state/bimDocumentStore";
import { BimAssemblyModal } from "./BimAssemblyModal";
import { BimFamilyEditorModal } from "./BimFamilyEditorModal";
import { BimFamilyEditBanner } from "./BimFamilyEditBanner";
import { BimPlacementBar } from "./BimPlacementBar";
import { BimSheetComposerModal } from "./BimSheetComposerModal";
import { BimSheetTabBanner } from "./BimSheetTabBanner";
import { NewBimWizardModal } from "./NewBimWizardModal";

function CopyToLevelsModal({
  open,
  drawing,
  elementIds,
  onClose,
}: {
  open: boolean;
  drawing: Drawing;
  elementIds: readonly string[];
  onClose: () => void;
}) {
  useLanguage();
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });
  const [selectedLevels, setSelectedLevels] = useState<string[]>([]);
  const state = getBimState(drawing);

  useEffect(() => {
    if (open) setSelectedLevels([]);
  }, [open]);

  if (!open || !state) return null;
  const levels = state.model.levels().slice().sort((a, b) => a.elevation - b.elevation);

  const toggle = (id: string) => {
    setSelectedLevels((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleCopy = () => {
    if (selectedLevels.length === 0 || elementIds.length === 0) return;
    copyElementsToLevels(state.model, elementIds, selectedLevels);
    syncEmitted(drawing, state.model, t("bim.copyLevels.action"));
    notifyBimState(drawing);
    onClose();
  };

  return (
    <ModalPortal onEscape={onClose}>
    <div
      ref={modalRef}
      className="titleblock-modal-backdrop"
      data-testid="bim-copy-levels-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t("bim.copyLevels.modalTitle")}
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
          width: 380,
          maxWidth: "92vw",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 6,
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 10,
          color: "var(--text)",
          fontSize: 12,
        }}
      >
        <strong style={{ fontSize: 14 }}>{t("bim.copyLevels.modalTitle")}</strong>
        <span style={{ color: "var(--text-dim)", fontSize: 11 }}>
          {t("bim.copyLevels.summary", { count: elementIds.length })}
        </span>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 220, overflowY: "auto" }}>
          {levels.map((l) => (
            <label key={l.id} style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={selectedLevels.includes(l.id)}
                onChange={() => toggle(l.id)}
              />
              <span>
                {l.name} ({Math.round(l.elevation)} mm)
              </span>
            </label>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
          <button type="button" onClick={onClose} style={{ padding: "5px 10px" }}>
            {t("bim.assembly.close")}
          </button>
          <button
            type="button"
            data-testid="bim-copy-levels-confirm"
            disabled={selectedLevels.length === 0}
            onClick={handleCopy}
            style={{
              padding: "5px 12px",
              borderRadius: 4,
              border: "none",
              background: "var(--accent)",
              color: "#fff",
              fontWeight: 600,
              cursor: selectedLevels.length > 0 ? "pointer" : "default",
            }}
          >
            {t("bim.copyLevels.confirmBtn")}
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}

export default function BimViewportChrome({ drawing }: { drawing: Drawing }) {
  const [assemblyOpen, setAssemblyOpen] = useState<{ category?: string; typeId?: string } | null>(
    null,
  );
  const [familyOpen, setFamilyOpen] = useState<{ familyId?: string } | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [copyLevelsIds, setCopyLevelsIds] = useState<string[] | null>(null);
  const [sheetComposer, setSheetComposer] = useState<{ sheetId?: string } | null>(null);

  useEffect(() => {
    const u1 = bus.on("dialog:bimAssembly", (p) => setAssemblyOpen(p ?? {}));
    const u2 = bus.on("dialog:bimFamilyEditor", (p) => setFamilyOpen(p ?? {}));
    const u3 = bus.on("dialog:bimProjectSetup", () => setWizardOpen(true));
    const u4 = bus.on("dialog:bimCopyLevels", (p) => setCopyLevelsIds(p?.elementIds ?? []));
    const u5 = bus.on("dialog:bimSheetComposer", (p) => setSheetComposer(p ?? {}));
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, []);

  return (
    <>
      <BimFamilyEditBanner drawing={drawing} />
      <BimSheetTabBanner drawing={drawing} />
      <BimPlacementBar drawing={drawing} />
      <BimAssemblyModal
        open={assemblyOpen !== null}
        drawing={drawing}
        initialCategory={assemblyOpen?.category}
        initialTypeId={assemblyOpen?.typeId}
        onClose={() => setAssemblyOpen(null)}
      />
      <BimFamilyEditorModal
        open={familyOpen !== null}
        drawing={drawing}
        initialFamilyId={familyOpen?.familyId}
        onClose={() => setFamilyOpen(null)}
      />
      <NewBimWizardModal
        open={wizardOpen}
        drawing={drawing}
        onClose={() => setWizardOpen(false)}
      />
      <CopyToLevelsModal
        open={copyLevelsIds !== null}
        drawing={drawing}
        elementIds={copyLevelsIds ?? []}
        onClose={() => setCopyLevelsIds(null)}
      />
      <BimSheetComposerModal
        open={sheetComposer !== null}
        drawing={drawing}
        initialSheetId={sheetComposer?.sheetId}
        onClose={() => setSheetComposer(null)}
      />
    </>
  );
}
