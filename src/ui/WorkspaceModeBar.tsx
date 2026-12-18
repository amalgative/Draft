import { useSyncExternalStore } from "react";
import { t } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import {
  availableWorkspaceModes,
  isModeCompatible,
} from "../engine/workspaceModes";
import {
  activeDocument,
  activeWorkspaceMode,
  documentKindOf,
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
  const modeId = useSyncExternalStore(subscribeWorkspaceMode, activeWorkspaceMode);
  const activeDoc = useSyncExternalStore(subscribeDocuments, activeDocument);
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
        const label = t(m.shortLabelKey as StringKey);
        const fullLabel = t(m.labelKey as StringKey);
        return (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={!compatible}
            className={`workspace-mode-pill${active ? " active" : ""}`}
            data-workspace-pill={m.id}
            title={
              compatible
                ? fullLabel
                : t("workspace.mode.incompatible", { ext: docKind })
            }
            onClick={() => setActiveWorkspaceMode(m.id)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
