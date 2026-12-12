import { useState } from "react";
import { GraphPane } from "./GraphPane";
import { GraphCodeTab } from "./GraphCodeTab";
import { FloatingWindow } from "./FloatingWindow";
import { DEFAULT_BOX, type WindowBox } from "./windowBox";
import { t } from "../i18n/t";
import { useSettingsStore } from "../state/settingsStore";
import { bus } from "../ipc/bus";
import type { Drawing } from "../engine/scene/drawing";
import type { CommandSession } from "../commands/session";

/**
 * §17.7's node editor as a floating window over the drawing (added 2026-09-02).
 *
 * ⚠ **Beside the pane mode rather than instead of it**, which is §16.5's own
 * shape: 3D is a mode of the pane AND a floating window, chosen from the same
 * corner menu, because the two answer different questions. A drafter reading a
 * graph wants the whole viewport; one adjusting a number while watching the
 * geometry change wants both on screen at once, and only the window gives that.
 *
 * ⚠⚠ **The same `GraphPane`**, not a second renderer. Every gesture it routes
 * through the five §17.7 commands works here unchanged, and a window with its
 * own drawing code would be the second implementation §17.7 exists to forbid —
 * one that would drift the first time either was touched.
 */
/**
 * ⚠ The tab labels' KEYS live here rather than in a ternary inside the JSX.
 * `jsxChildExpressions` reads a literal in a child expression as English prose —
 * it cannot tell a catalogue key from a sentence — and it flagged both of these.
 * An object field is where keys already legitimately live, and the guard covers
 * that shape separately.
 */
const TAB_KEY = {
  graph: "graphWindow.tab.graph",
  code: "graphWindow.tab.code",
} as const;

export function GraphWindow({
  drawing,
  session,
  onClose,
}: {
  drawing: Drawing;
  session: CommandSession;
  onClose: () => void;
}) {
  const box = useSettingsStore((s) => s.drafting.graphWindow) ?? DEFAULT_BOX;
  const setBox = (next: WindowBox) =>
    useSettingsStore.getState().setDrafting({ graphWindow: next });

  /**
   * ⚠ The tab is WINDOW state, not a setting. Which tab was last open is not
   * something a drafter would expect to survive a restart the way a window's
   * size does, and storing it would put a settings write behind every glance at
   * the text.
   */
  const [tab, setTab] = useState<"graph" | "code">("graph");

  return (
    <FloatingWindow
      title={t("graphWindow.title")}
      box={box}
      onChange={setBox}
      onClose={onClose}
      // fix/116: back to the default place and size — the stored box removed.
      onReset={() => useSettingsStore.getState().setDrafting({ graphWindow: undefined })}
      // ⛔ fix/116: the node graph's three places — this window, the drawing's own
      //   pane (graph mode), or the docked panel. Each move closes the window
      //   first, through the same event `NODEWINDOW` sends, so they are one action.
      places={[
        { key: "window.menu.place.window", current: true, go: () => {} },
        {
          key: "window.menu.place.pane",
          current: false,
          go: () => {
            bus.emit("graph:window", { documentId: drawing.id, open: false });
            bus.emit("pane:mode", { documentId: drawing.id, mode: "graph" });
          },
        },
        {
          key: "window.menu.place.panel",
          current: false,
          go: () => {
            bus.emit("graph:window", { documentId: drawing.id, open: false });
            bus.emit("panel:show", "nodegraph");
          },
        },
      ]}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          flexDirection: "column",
          minHeight: 0,
        }}
      >
        <div
          role="tablist"
          aria-label={t("graphWindow.tabs")}
          style={{
            display: "flex",
            gap: 2,
            padding: "4px 6px 0",
            borderBottom: "1px solid var(--border, #2a2d33)",
            flex: "0 0 auto",
          }}
        >
          {(["graph", "code"] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              style={{
                font: "12px system-ui, sans-serif",
                padding: "4px 12px",
                cursor: "pointer",
                border: "1px solid var(--border, #2a2d33)",
                borderBottom: tab === id ? "1px solid transparent" : undefined,
                // ⛔ fix/119: the active tab opens INTO the window's body, so it is
                //   the body's `--bg-panel` — it was `--canvas-bg`, the dark canvas,
                //   which matched only while the frame's undefined token kept the
                //   whole window dark in every theme.
                background: tab === id ? "var(--bg-panel)" : "transparent",
                color: tab === id ? "var(--text, #e4e9ee)" : "var(--text-dim, #9aa0a6)",
              }}
            >
              {t(TAB_KEY[id])}
            </button>
          ))}
        </div>
        <div style={{ position: "relative", flex: "1 1 auto", minHeight: 0 }}>
          {/* ⚠⚠ Both tabs are MOUNTED, and the hidden one is hidden rather than
              unmounted. The code tab holds text a drafter has typed and not yet
              applied; unmounting to glance at the graph would discard it, which
              is the one thing a draft must not do. */}
          <div style={{ position: "absolute", inset: 0, visibility: tab === "graph" ? "visible" : "hidden" }}>
            <GraphPane drawing={drawing} session={session} />
          </div>
          <div style={{ position: "absolute", inset: 0, visibility: tab === "code" ? "visible" : "hidden" }}>
            <GraphCodeTab drawing={drawing} session={session} />
          </div>
        </div>
      </div>
    </FloatingWindow>
  );
}
