import type { DockviewApi } from "dockview";
import { applyLightingPreset, getLightingState } from "../../engine/render3d/lightingRig";
import { presetLabel } from "../../engine/render3d/views";
import type { WorkspaceModeId } from "../../engine/workspaceModes";
import { defaultSheetIn, MODEL_SPACE } from "../../engine/scene/layout";
import type { Drawing } from "../../engine/scene/drawing";
import { bus } from "../../ipc/bus";
import { useSettingsStore } from "../../state/settingsStore";

export const SPLIT_3D_PANEL_ID = "view3d:split";

export interface SyncModeViewportOptions {
  readonly api: DockviewApi;
  readonly drawing: Drawing;
  readonly prevMode: WorkspaceModeId | null;
  readonly nextMode: WorkspaceModeId;
}

/**
 * Adapt paper/model space and 2D/3D panes automatically when the user switches
 * Blender-style workflow modes (unless `workspaceAutoViewport` is disabled).
 */
export function syncModeViewport({
  api,
  drawing,
  prevMode,
  nextMode,
}: SyncModeViewportOptions): void {
  if (prevMode === nextMode) return;
  const settings = useSettingsStore.getState();
  if (!settings.drafting.workspaceAutoViewport) return;

  const closeSplitIfOpen = () => {
    const split = api.getPanel(SPLIT_3D_PANEL_ID);
    if (split) split.api.close();
  };

  const hasAny3dPane = () => api.panels.some((p) => p.id.startsWith("view3d:"));

  if (nextMode === "sheets") {
    closeSplitIfOpen();
    if (drawing.activeSpace === MODEL_SPACE) {
      let layouts = drawing.layouts();
      if (layouts.length === 0) {
        drawing.addLayout("Sheet 1", defaultSheetIn(settings.units.baseUnit));
        layouts = drawing.layouts();
      }
      if (layouts[0]) drawing.setActiveSpace(layouts[0].id);
    }
    bus.emit("pane:mode", { documentId: drawing.id, mode: "sheets" });
    return;
  }

  if (drawing.activeSpace !== MODEL_SPACE) {
    drawing.setActiveSpace(MODEL_SPACE);
  }

  if (nextMode === "specs") {
    closeSplitIfOpen();
    bus.emit("pane:mode", { documentId: drawing.id, mode: "specs" });
    return;
  }

  if (nextMode === "cam") {
    closeSplitIfOpen();
    bus.emit("pane:mode", { documentId: drawing.id, mode: "cam" });
    return;
  }

  if (nextMode === "drafting") {
    closeSplitIfOpen();
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
    return;
  }

  if (nextMode === "millwork") {
    closeSplitIfOpen();
    bus.emit("pane:mode", { documentId: drawing.id, mode: "millwork" });
    return;
  }

  if (nextMode === "mep") {
    closeSplitIfOpen();
    bus.emit("pane:mode", { documentId: drawing.id, mode: "mep" });
    return;
  }

  if (nextMode === "coordination") {
    closeSplitIfOpen();
    bus.emit("pane:mode", { documentId: drawing.id, mode: "coordination" });
    return;
  }

  if (nextMode === "site") {
    closeSplitIfOpen();
    bus.emit("pane:mode", { documentId: drawing.id, mode: "site" });
    return;
  }

  if (nextMode === "modeling3d" || nextMode === "bim") {
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
    if (!hasAny3dPane() && api.getPanel(drawing.id)) {
      api.addPanel({
        id: SPLIT_3D_PANEL_ID,
        component: "view3d",
        title: presetLabel("se"),
        params: { paneId: SPLIT_3D_PANEL_ID, initialView: "se" },
        position: { referencePanel: drawing.id, direction: "right" },
      });
    }
    return;
  }

  if (nextMode === "render") {
    closeSplitIfOpen();
    bus.emit("pane:mode", { documentId: drawing.id, mode: "render" });
    if (getLightingState().preset === "draft") {
      applyLightingPreset("studio");
      settings.setDrafting({ lightingPreset: "studio" });
    }
  }
}
