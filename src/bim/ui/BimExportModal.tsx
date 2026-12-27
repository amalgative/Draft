/**
 * **Publish & IFC Export/Import** modal (`dialog:bimExport`).
 * Replaces CLI-only `bim.publish`, `bim.dwgSheet`, `bim.ifcOut`, and `bim.ifcIn`
 * triggers with a focused sheet checklist + IFC4 / IFC4X3_ADD2 launcher.
 */

import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { bus } from "../../ipc/bus";
import { registry } from "../../commands/registry";
import type { CommandSession } from "../../commands/session";
import type { Drawing } from "../../engine/scene/drawing";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import { publishSheetSet } from "../views/publish";
import { buildFullCdSetZip } from "../io/cdSetPackage";
import { getBimState } from "../state/bimDocumentStore";

function downloadBytes(name: string, data: Uint8Array, mime: string): void {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return;
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function BimExportModal({
  open,
  drawing,
  session,
  initialTab = "publish",
  onClose,
}: {
  open: boolean;
  drawing: Drawing;
  session: CommandSession | null;
  initialTab?: "publish" | "ifc";
  onClose: () => void;
}) {
  useLanguage();
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });
  const [tab, setTab] = useState<"publish" | "ifc">(initialTab);
  const [selectedSheetIds, setSelectedSheetIds] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setNotice(null);
    const st = getBimState(drawing);
    setSelectedSheetIds(new Set(st ? st.model.sheets().map((s) => s.id) : []));
  }, [open, initialTab, drawing]);

  if (!open) return null;
  const state = getBimState(drawing);
  if (!state) return null;
  const sheets = state.model.sheets();

  const toggleSheet = (id: string) => {
    setSelectedSheetIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePublishPdf = async () => {
    const chosen = sheets.filter((s) => selectedSheetIds.has(s.id));
    if (chosen.length === 0) return;
    setBusy(true);
    try {
      const res = await publishSheetSet(drawing, state.model, chosen, state.issues);
      if (res.pdf) {
        downloadBytes((state.model.project.name || "SheetSet") + ".pdf", res.pdf, "application/pdf");
        setNotice(t("bim.sheetComposer.published", { number: String(chosen.length) }));
      } else {
        setNotice(res.refusal ?? t("bim.refuse.publishFailed"));
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePublishCdZip = async () => {
    setBusy(true);
    try {
      const res = await buildFullCdSetZip(drawing, state.model, state.issues);
      downloadBytes(res.fileName, res.zip, "application/zip");
      setNotice(t("sheetStudio.cdSetExported", { count: String(res.fileCount) }));
    } finally {
      setBusy(false);
    }
  };

  const runCmd = (id: string) => {
    if (!session) return;
    const def = registry.get(id);
    onClose();
    if (def) void session.run(def).catch(() => {});
  };

  return (
    <ModalPortal onEscape={onClose}>
      <div
        ref={modalRef}
        data-testid="bim-export-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("bim.exportModal.title")}
        onClick={onClose}
        style={backdropStyle}
      >
        <div onClick={(e) => e.stopPropagation()} style={cardStyle}>
          <div style={headerStyle}>
            <strong style={{ fontSize: 13.5 }}>{t("bim.exportModal.title")}</strong>
            <div style={{ display: "inline-flex", gap: 6 }}>
              <button type="button" data-testid="bim-export-tab-publish" style={tabBtn(tab === "publish")} onClick={() => setTab("publish")}>
                {t("bim.exportModal.tabPublish")}
              </button>
              <button type="button" data-testid="bim-export-tab-ifc" style={tabBtn(tab === "ifc")} onClick={() => setTab("ifc")}>
                {t("bim.exportModal.tabIfc")}
              </button>
              <button type="button" onClick={onClose} style={tabBtn(false)}>×</button>
            </div>
          </div>

          {notice && (
            <div style={{ padding: "5px 14px", fontSize: 11, background: "var(--bg-elev)", borderBottom: "1px solid var(--border)" }}>
              {notice}
            </div>
          )}

          <div style={{ flex: 1, overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 10, fontSize: 11.5 }}>
            {tab === "publish" ? (
              <>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {sheets.length === 0 ? (
                    <div style={{ color: "var(--text-dim)" }}>{t("bim.exportModal.noSheets")}</div>
                  ) : (
                    sheets.map((s) => (
                      <label key={s.id} style={rowStyle}>
                        <input type="checkbox" checked={selectedSheetIds.has(s.id)} onChange={() => toggleSheet(s.id)} />
                        <span style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700, color: "var(--accent)" }}>{s.number}</span>
                        <span style={{ flex: 1 }}>{s.name}</span>
                      </label>
                    ))
                  )}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", paddingTop: 4 }}>
                  <button type="button" disabled={busy || selectedSheetIds.size === 0} onClick={() => void handlePublishPdf().catch(() => {})} style={primaryBtn}>
                    {t("sheetStudio.publishSet")}
                  </button>
                  <button type="button" disabled={busy} onClick={() => void handlePublishCdZip().catch(() => {})} style={tabBtn(true)}>
                    {t("sheetStudio.publishCdSet")}
                  </button>
                  <button type="button" disabled={sheets.length === 0} onClick={() => runCmd("bim.dwgSheet")} style={tabBtn(false)}>
                    DWG Sheet
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      bus.emit("pane:mode", { documentId: drawing.id, mode: "sheets" });
                    }}
                    style={tabBtn(false)}
                  >
                    {t("bim.exportModal.openSheetStudio")}
                  </button>
                </div>
              </>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ color: "var(--text-dim)", fontSize: 11.5, lineHeight: 1.5 }}>
                  {t("bim.exportModal.ifcHint")}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" data-testid="bim-export-ifc-out" onClick={() => runCmd("bim.ifcOut")} style={primaryBtn}>
                    {t("bim.exportModal.exportIfc")}
                  </button>
                  <button type="button" data-testid="bim-export-ifc-in" onClick={() => runCmd("bim.ifcIn")} style={tabBtn(false)}>
                    {t("bim.exportModal.importIfc")}
                  </button>
                </div>
              </div>
            )}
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
  width: 480,
  maxWidth: "94vw",
  maxHeight: "82vh",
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
const rowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "5px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  cursor: "pointer",
};
const tabBtn = (active: boolean): React.CSSProperties => ({
  padding: "4px 10px",
  borderRadius: 4,
  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
  background: active ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg)",
  color: active ? "var(--accent)" : "var(--text)",
  fontSize: 11,
  cursor: "pointer",
});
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
