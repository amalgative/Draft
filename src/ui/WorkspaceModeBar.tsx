import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { t } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { registry } from "../commands/registry";
import {
  availableWorkspaceModes,
  isModeCompatible,
  workspaceMode,
} from "../engine/workspaceModes";
import {
  activeDocument,
  activeWorkspaceMode,
  documentKindOf,
  documents,
  setActiveDocument,
  setActiveWorkspaceMode,
  setPendingNewMode,
  shellDocument,
  subscribeDocuments,
  subscribeWorkspaceMode,
} from "../state/documents";

export type WorkspaceModeBarHost = "menubar" | "ribbon";

/**
 * Decide whether the workspace switcher lives in the top menu bar strip or
 * tucks into the trailing end of the top-docked ribbon tab row. When the OS
 * draws the menu bar (macOS) or the in-window menu bar is hidden — and the
 * activity bar is not hosted at Top — moving the switcher down lets the empty
 * top strip collapse and frees vertical screen space.
 */
export function workspaceModeBarHost(opts: {
  showMenuBar: boolean;
  nativeMenuBar: boolean;
  railAtTop: boolean;
  showRibbon: boolean;
  ribbonDock: string;
}): WorkspaceModeBarHost {
  const topStripHasOtherContent = (opts.showMenuBar && !opts.nativeMenuBar) || opts.railAtTop;
  if (!topStripHasOtherContent && opts.showRibbon && opts.ribbonDock === "top") {
    return "ribbon";
  }
  return "menubar";
}

/**
 * Compact workflow switcher dropdown in the top shell strip (or ribbon tab row
 * when no in-window menu bar strip is needed).
 * Reads `availableWorkspaceModes()` and switches the active document's
 * workflow mode without reloading the drawing or altering undo history.
 */
export function WorkspaceModeBar() {
  const modeId = useSyncExternalStore(
    subscribeWorkspaceMode,
    activeWorkspaceMode,
    activeWorkspaceMode,
  );
  const activeDoc = useSyncExternalStore(subscribeDocuments, activeDocument, activeDocument);
  const docKind = activeDoc ? documentKindOf(activeDoc.drawing) : "amdr";
  const modes = availableWorkspaceModes();
  const current = workspaceMode(modeId);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onAway = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onAway);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onAway);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const choose = (mId: string, compatible: boolean, canLaunchBim: boolean) => {
    setOpen(false);
    if (compatible) {
      setActiveWorkspaceMode(mId);
      return;
    }
    if (canLaunchBim) {
      const existingBim = documents().find((d) => documentKindOf(d.drawing) === "ambd");
      if (existingBim) {
        setActiveDocument(existingBim.drawing.id);
        return;
      }
      const def = registry.get("file.newBim");
      const targetSession = activeDoc?.session ?? shellDocument()?.session;
      if (def && targetSession) {
        setPendingNewMode("bim");
        void targetSession.run(def).catch(() => {});
      }
    }
  };

  return (
    <div
      ref={wrapRef}
      className="workspace-mode-bar workspace-mode-dropdown"
      aria-label={t("shell.aria.workspaceModes")}
    >
      <button
        type="button"
        className={`workspace-mode-trigger${open ? " open" : ""}`}
        data-testid="workspace-mode-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        title={t(current.labelKey as StringKey)}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="workspace-mode-trigger-label">{t(current.shortLabelKey as StringKey)}</span>
        <span className="workspace-mode-caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div
          className="workspace-mode-menu"
          role="menu"
          data-testid="workspace-mode-menu"
          aria-label={t("shell.aria.workspaceModes")}
        >
          {modes.map((m) => {
            const active = modeId === m.id;
            const compatible = isModeCompatible(m.id, docKind);
            const canLaunchBim = m.id === "bim" && !compatible;
            const fullLabel = t(m.labelKey as StringKey);
            const shortLabel = t(m.shortLabelKey as StringKey);
            return (
              <button
                key={m.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                disabled={!compatible && !canLaunchBim}
                className={`workspace-mode-item${active ? " active" : ""}`}
                data-workspace-pill={m.id}
                title={
                  compatible
                    ? fullLabel
                    : canLaunchBim
                      ? t("workspace.mode.launchBimHint")
                      : t("workspace.mode.incompatible", { ext: docKind })
                }
                onClick={() => choose(m.id, compatible, canLaunchBim)}
              >
                <span className="workspace-mode-item-check" aria-hidden="true">
                  {active ? "✓" : ""}
                </span>
                <span className="workspace-mode-item-label">{fullLabel}</span>
                {fullLabel !== shortLabel && (
                  <span className="workspace-mode-item-short">{shortLabel}</span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
