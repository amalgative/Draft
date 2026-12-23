import { useEffect, useRef } from "react";
import type { Drawing } from "../engine/scene/drawing";
import type { CommandSession } from "../commands/session";
import { registry } from "../commands/registry";
import { bypassNextDialog } from "../commands/dialogBypass";
import { useModalFocus } from "./common/modalFocus";
import { DimStyleEditor } from "./settings/DimStyleEditor";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";

export function DimStyleDialog({
  open,
  drawing,
  session,
  onClose,
}: {
  open: boolean;
  drawing: Drawing;
  session: CommandSession;
  onClose: () => void;
}) {
  useLanguage();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, { open });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const runCli = () => {
    onClose();
    const def = registry.get("annotate.dimstyle");
    if (def) {
      bypassNextDialog("annotate.dimstyle");
      void session.run(def).catch(() => {});
    }
  };

  return (
    <div
      className="modal-backdrop"
      data-testid="dimstyle-dialog"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("dimStyle.title")}
        style={{ width: 540, maxWidth: "calc(100vw - 32px)", maxHeight: "calc(100vh - 48px)", display: "flex", flexDirection: "column" }}
      >
        <div className="modal-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>{t("dimStyle.title")}</span>
          <button type="button" className="btn-sm" onClick={onClose} aria-label={t("dialog.close")}>
            ×
          </button>
        </div>
        <div className="modal-body" style={{ overflowY: "auto", padding: "12px 16px" }}>
          <DimStyleEditor drawing={drawing} />
        </div>
        <footer className="modal-foot">
          <button type="button" className="btn-sm" onClick={runCli}>
            {t("dialog.commandLine")}
          </button>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            {t("settings.done")}
          </button>
        </footer>
      </div>
    </div>
  );
}
