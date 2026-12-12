import type { FunctionComponent, MouseEvent as ReactMouseEvent } from "react";
import type { DockviewApi, IDockviewPanelProps } from "dockview-react";
import type { ContextMenuItem } from "../common/ContextMenu";
import { withTail } from "../SurfaceMenu";
import type { CommandSession } from "../../commands/session";
import { PanelFrame } from "../panels/PanelFrame";
import { panelGroupItems } from "../panels/panelGroupMenu";
import { panelLevelItems } from "../panels/panelLevelMenu";
import { documentTabItems } from "../documentTabMenu";

/**
 * ⛔⛔ fix/122 — **the shell's three doors onto the panels' right-click menu**,
 * here rather than inline in `App.tsx` so a test can mount a REAL dockview with
 * exactly what the shell mounts (the shell is too large to mount whole, and a
 * test of a copy of this wiring would pass with the shell's own copy deleted).
 * `App.tsx` calls all three; `panelTabMenus.test.tsx` checks that it does.
 */

/** What a tab-row right-click asked about: a tab (`panelId`, a drawing's `documentId`) or the row itself. */
export interface TabMenuAt {
  x: number;
  y: number;
  /** Absent for the EMPTY part of a tab row — the group's rows alone. */
  panelId?: string;
  documentId?: string;
}

/**
 * Every §11.4 panel inside `PanelFrame`, so its existing menus gain the group's
 * rows after their own, and a right-click nothing claims opens those rows. The
 * DRAWINGS and the start panel are the document area, not panels: left alone.
 */
export function framePanelComponents(
  components: Record<string, FunctionComponent<IDockviewPanelProps>>,
): Record<string, FunctionComponent<IDockviewPanelProps>> {
  const out: Record<string, FunctionComponent<IDockviewPanelProps>> = {};
  for (const [id, C] of Object.entries(components)) {
    out[id] =
      id === "drawing" || id === "start"
        ? C
        : (props: IDockviewPanelProps) => (
            <PanelFrame api={props.containerApi} panelId={props.api.id}>
              <C {...props} />
            </PanelFrame>
          );
  }
  return out;
}

/**
 * The tab-row right-click that dockview does NOT report: its `getTabContextMenuItems`
 * fires for a TAB and nothing else in the header, so the empty part of a group's
 * row — what the owner right-clicked — is answered here, on the dock's host. A tab
 * is left to dockview's route; anything already claimed (`defaultPrevented`) is
 * left alone.
 */
export function dockHostContextMenu(open: (at: TabMenuAt) => void) {
  return (e: ReactMouseEvent) => {
    if (e.defaultPrevented) return;
    const el = e.target as Element;
    if (el.closest(".dv-tab") || !el.closest(".dv-tabs-and-actions-container")) return;
    e.preventDefault();
    open({ x: e.clientX, y: e.clientY });
  };
}

/**
 * The rows for a tab-row menu. A drawing's tab keeps its document menu. A PANEL's
 * tab shows that panel's own commands FIRST, unchanged (the owner: *"the existing
 * right click options should show above the new"*), then the group's rows; the
 * empty part of a row shows the group's rows alone.
 */
export function tabMenuItems(at: TabMenuAt, api: DockviewApi | null, session: CommandSession): ContextMenuItem[] {
  if (at.documentId) return documentTabItems(at.documentId);
  return withTail(
    at.panelId ? panelLevelItems(session, at.panelId) : [],
    api ? panelGroupItems({ api, session, ...(at.panelId ? { panelId: at.panelId } : {}) }) : [],
  );
}
