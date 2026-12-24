/**
 * Floating top banner shown inside a live BIM Sheet workspace tab.
 */

import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { bus } from "../../ipc/bus";
import { Select } from "../../ui/common/Select";
import { publishSheet } from "../views/publish";
import { getBimState } from "../state/bimDocumentStore";
import {
  activateSheetTabViewport,
  closeSheetTab,
  refreshSheetTab,
  sheetTabFor,
  subscribeSheetTabs,
  updateSheetTabMetadata,
} from "../state/sheetTabSession";

export function BimSheetTabBanner({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [, bump] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => subscribeSheetTabs(() => bump((n) => n + 1)), []);

  const link = sheetTabFor(drawing.id);
  if (!link) return null;

  const handlePublish = async () => {
    const state = getBimState(link.hostDrawing);
    const sheet = link.hostModel.sheet(link.sheetId);
    if (!state || !sheet) return;
    setBusy(true);
    try {
      const res = await publishSheet(link.hostDrawing, link.hostModel, sheet, state.issues);
      if (res.pdf && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        try {
          const blob = new Blob([new Uint8Array(res.pdf)], { type: "application/pdf" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = [sheet.number, "pdf"].join(".");
          a.click();
          URL.revokeObjectURL(url);
        } catch {
          // Headless/jsdom environments may omit createObjectURL
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="bim-sheet-tab-banner"
      style={{
        position: "fixed",
        bottom: 108,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 858,
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "5px 10px",
        borderRadius: 6,
        border: "1px solid var(--accent)",
        background: "var(--bg-panel)",
        boxShadow: "0 4px 16px rgba(0,0,0,0.28)",
        fontSize: 11,
      }}
    >
      <span style={{ fontWeight: 700, color: "var(--accent)", whiteSpace: "nowrap" }}>
        {t("bim.sheetTab.badge")}
      </span>
      <input
        type="text"
        data-testid="bim-sheet-tab-number"
        aria-label={t("bim.sheetComposer.sheetNumber")}
        value={link.sheetNumber}
        onChange={(e) => updateSheetTabMetadata(drawing.id, { number: e.target.value })}
        style={inputStyle}
      />
      <input
        type="text"
        data-testid="bim-sheet-tab-name"
        aria-label={t("bim.sheetComposer.sheetName")}
        value={link.sheetName}
        onChange={(e) => updateSheetTabMetadata(drawing.id, { name: e.target.value })}
        style={{ ...inputStyle, width: 130 }}
      />
      {(() => {
        const sheetObj = link.hostModel.sheet(link.sheetId);
        const vps = sheetObj?.viewports ?? [];
        if (vps.length === 0) return null;
        const firstView = link.hostModel.view(vps[0]!.viewId);
        return (
          <>
            <div data-testid="bim-sheet-tab-jump-view" style={{ width: 135 }}>
              <Select
                ariaLabel={t("bim.sheetTab.jumpView")}
                value=""
                options={[
                  { value: "", label: t("bim.sheetTab.jumpView") },
                  ...vps.map((vp) => ({
                    value: vp.id,
                    label: link.hostModel.view(vp.viewId)?.name ?? vp.viewId,
                  })),
                ]}
                onChange={(vpId) => {
                  if (vpId) activateSheetTabViewport(drawing.id, vpId);
                }}
              />
            </div>
            {firstView && (
              <div data-testid="bim-sheet-tab-vp-scale" style={{ width: 82 }}>
                <Select
                  ariaLabel={t("bim.sheetTab.vpScale")}
                  value={String(firstView.scale)}
                  options={[
                    ...([20, 50, 100, 200].includes(firstView.scale)
                      ? []
                      : [{ value: String(firstView.scale), label: `1:${firstView.scale}` }]),
                    ...([20, 50, 100, 200] as const).map((sc) => ({
                      value: String(sc),
                      label: `1:${sc}`,
                    })),
                  ]}
                  onChange={(next) => {
                    const parsed = Number(next);
                    if (!Number.isFinite(parsed) || parsed <= 0) return;
                    firstView.scale = parsed;
                    refreshSheetTab(drawing.id);
                  }}
                />
              </div>
            )}
          </>
        );
      })()}
      <button
        type="button"
        data-testid="bim-sheet-tab-refresh"
        style={btnStyle}
        onClick={() => refreshSheetTab(drawing.id)}
      >
        {t("bim.sheetTab.refresh")}
      </button>
      <button
        type="button"
        data-testid="bim-sheet-tab-compose"
        style={btnStyle}
        onClick={() => bus.emit("dialog:bimSheetComposer", { sheetId: link.sheetId })}
      >
        {t("bim.sheetComposer.composeShort")}
      </button>
      <button
        type="button"
        data-testid="bim-sheet-tab-pdf"
        disabled={busy}
        style={btnStyle}
        onClick={() => void handlePublish().catch(() => {})}
      >
        {t("bim.sheetComposer.publishPdf")}
      </button>
      <button
        type="button"
        data-testid="bim-sheet-tab-close"
        style={{
          ...btnStyle,
          borderColor: "var(--accent)",
          color: "var(--accent)",
          fontWeight: 600,
        }}
        onClick={() => closeSheetTab(drawing.id)}
      >
        {t("bim.sheetTab.backToModel")}
      </button>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: 64,
  padding: "2px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
};

const btnStyle: React.CSSProperties = {
  padding: "3px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
  cursor: "pointer",
  whiteSpace: "nowrap",
};
