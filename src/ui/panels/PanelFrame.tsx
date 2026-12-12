import { useState, type ReactNode } from "react";
import type { DockviewApi } from "dockview";
import { ContextMenu, ContextMenuTailContext } from "../SurfaceMenu";
import { suppressesNativeMenu } from "../nativeContextMenu";
import { useActiveDocument } from "../useActiveDocument";
import { panelGroupItems } from "./panelGroupMenu";

/**
 * ⛔⛔ fix/122: every docked §11.4 panel's BODY, wrapped once by the shell.
 *
 *   · Its existing right-click menus (a Layers row, a panel's background menu)
 *     get the panel group's rows appended — `ContextMenuTailContext`, so those
 *     menus are unchanged and their items stay FIRST (the owner's ruling).
 *   · A right-click nothing in the panel claims opens the group's rows alone.
 *   · A text field keeps the webview's Cut / Copy / Paste (`suppressesNativeMenu`).
 *
 * ⚠ "Claimed" means `defaultPrevented`: every surface with a menu of its own
 * prevents the default when it opens one, and this runs after them (it is their
 * ancestor). `display: contents`, so the panel's own layout is untouched.
 */
export function PanelFrame({
  api,
  panelId,
  children,
}: {
  api: DockviewApi | undefined;
  panelId: string;
  children: ReactNode;
}) {
  const { session } = useActiveDocument();
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const tail = () => (api ? panelGroupItems({ api, session, panelId }) : []);
  return (
    <ContextMenuTailContext.Provider value={tail}>
      <div
        className="panel-frame"
        data-panel-frame={panelId}
        style={{ display: "contents" }}
        onContextMenu={(e) => {
          if (e.defaultPrevented) return;
          if (!suppressesNativeMenu(e.target as Element)) return;
          e.preventDefault();
          setAt({ x: e.clientX, y: e.clientY });
        }}
      >
        {children}
      </div>
      {/* No items of its own: the tail IS this menu. */}
      {at && <ContextMenu x={at.x} y={at.y} items={[]} onClose={() => setAt(null)} />}
    </ContextMenuTailContext.Provider>
  );
}
