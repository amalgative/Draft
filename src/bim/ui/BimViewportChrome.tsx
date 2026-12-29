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
import type { CommandSession } from "../../commands/session";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import { formatBimLength } from "../../commands/file/newBimOptions";
import { unitsOf } from "../../state/documents";
import { copyElementsToLevels } from "../element/multiStorey";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState } from "../state/bimDocumentStore";
import { BimAssemblyModal } from "./BimAssemblyModal";
import { BimCreateViewModal, type CreateViewChoice } from "./BimCreateViewModal";
import { BimExportModal } from "./BimExportModal";
import { BimFamilyEditorModal } from "./BimFamilyEditorModal";
import { BimFamilyEditBanner } from "./BimFamilyEditBanner";
import { BimLevelsModal } from "./BimLevelsModal";
import { BimPhasingModal } from "./BimPhasingModal";
import { BimPlacementBar } from "./BimPlacementBar";
import { BimSheetCreateModal, BimSpecAssignModal, BimTagAllModal } from "./BimQuickDialogs";
import { BimSheetComposerModal } from "./BimSheetComposerModal";
import { BimSheetTabBanner } from "./BimSheetTabBanner";
import { BimToolOptionsBar } from "./BimToolOptionsBar";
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
                {l.name} ({formatBimLength(l.elevation, unitsOf(drawing).baseUnit)})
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

export default function BimViewportChrome({
  drawing,
  session = null,
}: {
  drawing: Drawing;
  session?: CommandSession | null;
}) {
  const [assemblyOpen, setAssemblyOpen] = useState<{ category?: string; typeId?: string } | null>(
    null,
  );
  const [familyOpen, setFamilyOpen] = useState<{ familyId?: string } | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [copyLevelsIds, setCopyLevelsIds] = useState<string[] | null>(null);
  const [sheetComposer, setSheetComposer] = useState<{ sheetId?: string } | null>(null);
  const [levelsOpen, setLevelsOpen] = useState(false);
  const [createViewOpen, setCreateViewOpen] = useState<{ kind?: CreateViewChoice } | null>(null);
  const [phasingOpen, setPhasingOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState<{ tab?: "publish" | "ifc" } | null>(null);
  const [tagAllOpen, setTagAllOpen] = useState(false);
  const [specAssignOpen, setSpecAssignOpen] = useState(false);
  const [sheetCreate, setSheetCreate] = useState<{ mode?: "new" | "place" } | null>(null);

  useEffect(() => {
    const u1 = bus.on("dialog:bimAssembly", (p) => setAssemblyOpen(p ?? {}));
    const u2 = bus.on("dialog:bimFamilyEditor", (p) => setFamilyOpen(p ?? {}));
    const u3 = bus.on("dialog:bimProjectSetup", () => setWizardOpen(true));
    const u4 = bus.on("dialog:bimCopyLevels", (p) => setCopyLevelsIds(p?.elementIds ?? []));
    const u5 = bus.on("dialog:bimSheetComposer", (p) => setSheetComposer(p ?? {}));
    const u6 = bus.on("dialog:bimLevels", () => setLevelsOpen(true));
    const u7 = bus.on("dialog:bimCreateView", (p) => setCreateViewOpen(p ?? {}));
    const u8 = bus.on("dialog:bimPhasing", () => setPhasingOpen(true));
    const u9 = bus.on("dialog:bimExport", (p) => setExportOpen(p ?? {}));
    const u10 = bus.on("dialog:bimTagAll", () => setTagAllOpen(true));
    const u11 = bus.on("dialog:bimSpecAssign", () => setSpecAssignOpen(true));
    const u12 = bus.on("dialog:bimSheetCreate", (p) => setSheetCreate(p ?? {}));
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
      u7();
      u8();
      u9();
      u10();
      u11();
      u12();
    };
  }, []);

  return (
    <>
      <BimFamilyEditBanner drawing={drawing} />
      <BimSheetTabBanner drawing={drawing} />
      <BimPlacementBar drawing={drawing} />
      <BimToolOptionsBar drawing={drawing} session={session} />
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
      <BimLevelsModal open={levelsOpen} drawing={drawing} onClose={() => setLevelsOpen(false)} />
      <BimCreateViewModal
        open={createViewOpen !== null}
        drawing={drawing}
        initialKind={createViewOpen?.kind ?? "plan"}
        onClose={() => setCreateViewOpen(null)}
      />
      <BimPhasingModal open={phasingOpen} drawing={drawing} onClose={() => setPhasingOpen(false)} />
      <BimExportModal
        open={exportOpen !== null}
        drawing={drawing}
        session={session}
        initialTab={exportOpen?.tab ?? "publish"}
        onClose={() => setExportOpen(null)}
      />
      <BimTagAllModal open={tagAllOpen} drawing={drawing} onClose={() => setTagAllOpen(false)} />
      <BimSpecAssignModal open={specAssignOpen} drawing={drawing} onClose={() => setSpecAssignOpen(false)} />
      <BimSheetCreateModal
        open={sheetCreate !== null}
        drawing={drawing}
        initialMode={sheetCreate?.mode ?? "new"}
        onClose={() => setSheetCreate(null)}
      />
    </>
  );
}
