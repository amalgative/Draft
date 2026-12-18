import type { DockviewApi } from "dockview";
import { ACTIVITY_PANELS } from "../../commands/panels";
import { workspaceMode, type WorkspaceModeId } from "../../engine/workspaceModes";

const SIDE_PANEL_IDS: ReadonlySet<string> = new Set(ACTIVITY_PANELS.map((p) => p.id));

/**
 * Synchronize Dockview's docked reference panels when switching workflow modes.
 *
 * - Captures the currently open Activity-Bar panel set for `prevMode` so a drafter
 *   returning to that mode keeps their customized panels.
 * - Opens new panels BEFORE closing unneeded ones so the right-hand dock column
 *   stays anchored instead of collapsing and recreating itself.
 * - Never touches document tabs, `start`, `library:*`, or `view3d:*` panels.
 */
export function syncModePanels(
  api: DockviewApi,
  prevMode: WorkspaceModeId | null,
  nextMode: WorkspaceModeId,
  modePanelMemory: Map<WorkspaceModeId, string[]>,
  openPanel: (id: string) => void,
): void {
  if (prevMode === nextMode) return;

  const openSideIds = api.panels
    .map((p) => p.id)
    .filter((id) => SIDE_PANEL_IDS.has(id));

  if (prevMode !== null) {
    modePanelMemory.set(prevMode, openSideIds);
  }

  const target = modePanelMemory.get(nextMode) ?? [...workspaceMode(nextMode).defaultPanels];
  const targetSet = new Set(target);

  for (const id of target) {
    if (!api.getPanel(id)) {
      openPanel(id);
    }
  }

  for (const id of openSideIds) {
    if (!targetSet.has(id)) {
      api.getPanel(id)?.api.close();
    }
  }

  const primary = target[0];
  if (primary) {
    api.getPanel(primary)?.api.setActive();
  }
}
