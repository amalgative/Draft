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

const TAB_KEY = {
  graph: "graphWindow.tab.graph",
  split: "graphPane.view.split",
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

  const [tab, setTab] = useState<"graph" | "split" | "code">("graph");

  return (
    <FloatingWindow
      title={t("graphWindow.title")}
      box={box}
      onChange={setBox}
      onClose={onClose}
      onReset={() => useSettingsStore.getState().setDrafting({ graphWindow: undefined })}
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
          {(["graph", "split", "code"] as const).map((id) => (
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
                background: tab === id ? "var(--bg-panel)" : "transparent",
                color: tab === id ? "var(--text, #e4e9ee)" : "var(--text-dim, #9aa0a6)",
              }}
            >
              {t(TAB_KEY[id])}
            </button>
          ))}
        </div>
        <div style={{ position: "relative", flex: "1 1 auto", minHeight: 0, display: "flex" }}>
          <div
            style={{
              position: "relative",
              flex: tab === "split" ? "1 1 55%" : "1 1 auto",
              minWidth: 0,
              minHeight: 0,
              display: tab === "code" ? "none" : "block",
            }}
          >
            <GraphPane drawing={drawing} session={session} hideViewToggle />
          </div>
          <div
            style={{
              position: "relative",
              flex: tab === "split" ? "1 1 45%" : "1 1 auto",
              minWidth: 0,
              minHeight: 0,
              display: tab === "graph" ? "none" : "block",
              borderLeft: tab === "split" ? "1px solid var(--border, #2a2d33)" : undefined,
            }}
          >
            <GraphCodeTab drawing={drawing} session={session} />
          </div>
        </div>
      </div>
    </FloatingWindow>
  );
}
