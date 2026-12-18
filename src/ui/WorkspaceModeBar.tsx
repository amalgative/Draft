import { useSyncExternalStore } from "react";
import { t } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { registry } from "../commands/registry";
import {
  availableWorkspaceModes,
  isModeCompatible,
} from "../engine/workspaceModes";
import {
  activeDocument,
  activeWorkspaceMode,
  documentKindOf,
  documents,
  setActiveDocument,
  setActiveWorkspaceMode,
  subscribeDocuments,
  subscribeWorkspaceMode,
} from "../state/documents";

/**
 * Compact Blender-style workflow switcher bar in the top shell strip.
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

  return (
    <div
      className="workspace-mode-bar"
      role="tablist"
      aria-label={t("shell.aria.workspaceModes")}
    >
      {modes.map((m) => {
        const active = modeId === m.id;
        const compatible = isModeCompatible(m.id, docKind);
        const canLaunchBim = m.id === "bim" && !compatible;
        const label = t(m.shortLabelKey as StringKey);
        const fullLabel = t(m.labelKey as StringKey);
        return (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={!compatible && !canLaunchBim}
            className={`workspace-mode-pill${active ? " active" : ""}`}
            data-workspace-pill={m.id}
            title={
              compatible
                ? fullLabel
                : canLaunchBim
                  ? t("workspace.mode.launchBimHint")
                  : t("workspace.mode.incompatible", { ext: docKind })
            }
            onClick={() => {
              if (compatible) {
                setActiveWorkspaceMode(m.id);
                return;
              }
              if (canLaunchBim) {
                const existingBim = documents().find((d) => documentKindOf(d.drawing) === "ambd");
                if (existingBim) {
                  setActiveDocument(existingBim.drawing.id);
                  return;
                }
                const def = registry.get("file.newBim");
                if (def && activeDoc?.session) {
                  void activeDoc.session.run(def).catch(() => {});
                }
              }
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
