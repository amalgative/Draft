import { useEffect, useRef, useState } from "react";
import { matchesGraph, parseGraph, printGraph } from "../engine/graph/graphText";
import { GRAPH_RECIPES, getGraphRecipe, type GraphRecipeDef } from "../engine/graph/recipes";
import { Select } from "./common/Select";
import { buildGraphLlmReference } from "../engine/graph/llmReference";
import { resolveEditorCommand } from "../engine/externalEditor";
import { nodeTextCommand } from "../commands/graph/nodeCommands";
import { askTheAssistant } from "../commands/askTheAssistant";
import { requestAskFocus, setAskDraft } from "../assistant/askThread";
import { bus } from "../ipc/bus";
import { runGesture } from "../commands/gesture";
import { t } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { useLanguage } from "../i18n/useLanguage";
import type { Drawing } from "../engine/scene/drawing";
import { exportBaseName } from "../state/documents";
import { useSettingsStore } from "../state/settingsStore";
import {
  graphStagingPath,
  hasTauri,
  openInExternalEditor,
  readTextFile,
  writeTextFile,
} from "../ipc/commands";
import type { CommandSession } from "../commands/session";

type WebFileHandle = {
  getFile: () => Promise<File>;
  createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
};

let lastSelectedRecipe: GraphRecipeDef["id"] = GRAPH_RECIPES[0]!.id;

export function GraphCodeTab({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [text, setText] = useState(() => printGraph(drawing.nodeGraph()));
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const [copied, setCopied] = useState(false);
  const [watchPath, setWatchPath] = useState<string | null>(null);
  const watchPathRef = useRef<string | null>(null);
  const webHandleRef = useRef<WebFileHandle | null>(null);
  const webModRef = useRef<number>(0);
  const [webWatching, setWebWatching] = useState(false);
  const lastSyncedRef = useRef<string>(text);
  const [selectedRecipe, setSelectedRecipe] = useState<GraphRecipeDef["id"]>(() => lastSelectedRecipe);
  const [livePreview, setLivePreview] = useState(false);

  const parseCheck = parseGraph(text);
  const parseValid = !("problems" in parseCheck);
  const parseNodeCount = parseValid ? parseCheck.graph.nodes.length : 0;
  const parseWireCount = parseValid ? parseCheck.graph.wires.length : 0;
  const parseError = "problems" in parseCheck ? parseCheck.problems[0] : undefined;
  const parseErrorLine = parseError?.line;

  const setBoth = (next: boolean) => {
    dirtyRef.current = next;
    setDirty(next);
  };

  useEffect(() => {
    const refresh = () => {
      if (dirtyRef.current) return;
      const printed = printGraph(drawing.nodeGraph());
      setText(printed);
      if (watchPathRef.current && printed !== lastSyncedRef.current) {
        lastSyncedRef.current = printed;
        void writeTextFile(watchPathRef.current, printed).catch(() => {});
      }
    };
    refresh();
    return drawing.subscribe(refresh);
  }, [drawing]);

  // Desktop live file-watch polling for external editor round-trip
  useEffect(() => {
    if (!watchPath) return;
    const timer = window.setInterval(() => {
      const target = watchPathRef.current;
      if (!target) return;
      void readTextFile(target)
        .then((diskText) => {
          if (diskText === lastSyncedRef.current) return;
          lastSyncedRef.current = diskText;
          setText(diskText);
          setBoth(false);
          return runGesture(session, nodeTextCommand, [diskText]);
        })
        .catch(() => {});
    }, 1200);
    return () => window.clearInterval(timer);
  }, [watchPath, session]);

  // Browser File System Access API polling fallback when available
  useEffect(() => {
    if (!webWatching) return;
    const timer = window.setInterval(() => {
      const handle = webHandleRef.current;
      if (!handle) return;
      void handle
        .getFile()
        .then(async (file) => {
          if (file.lastModified <= webModRef.current) return;
          webModRef.current = file.lastModified;
          const diskText = await file.text();
          if (diskText === lastSyncedRef.current) return;
          lastSyncedRef.current = diskText;
          setText(diskText);
          setBoth(false);
          await runGesture(session, nodeTextCommand, [diskText]);
        })
        .catch(() => {});
    }, 1500);
    return () => window.clearInterval(timer);
  }, [webWatching, session]);

  const stopWatching = () => {
    watchPathRef.current = null;
    setWatchPath(null);
    webHandleRef.current = null;
    setWebWatching(false);
  };

  const apply = async () => {
    await runGesture(session, nodeTextCommand, [text]);
    if (matchesGraph(text, drawing.nodeGraph())) {
      lastSyncedRef.current = text;
      setBoth(false);
      if (watchPathRef.current) {
        void writeTextFile(watchPathRef.current, text).catch(() => {});
      }
    }
  };

  const revert = () => {
    const printed = printGraph(drawing.nodeGraph());
    setText(printed);
    setBoth(false);
  };

  const openFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      setText(String(reader.result ?? ""));
      setBoth(true);
    };
    reader.readAsText(file);
  };

  const saveFile = () => {
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${exportBaseName(drawing) || "graph"}.graph.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyLlmGuide = () => {
    const base = buildGraphLlmReference(drawing.nodeGraph());
    const guide = dirty ? base + "\n\n---\n\n" + text : base;
    const finish = () => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(guide).then(finish).catch(() => {});
    } else {
      finish();
    }
  };

  const askAiForGraph = () => {
    if (!parseValid && parseError) {
      const detail = t(parseError.key as StringKey, parseError.params);
      const fixPrompt = t("graphCode.fixPrompt", {
        line: String(parseError.line || 1),
        detail,
        code: text,
      });
      void askTheAssistant(session, fixPrompt, fixPrompt, false).catch(() => {});
      return;
    }
    setAskDraft(drawing, t("graphCode.askPrompt"));
    requestAskFocus(drawing);
    bus.emit("panel:show", "assistant");
  };

  const openExternal = async () => {
    const st = useSettingsStore.getState().drafting;
    const editorCmd = resolveEditorCommand(st.externalCodeEditor, st.externalCodeEditorCustom);
    const baseName = exportBaseName(drawing) || "graph";

    if (hasTauri()) {
      const staged = await graphStagingPath(baseName);
      if (!staged) {
        session.echo(t("graphCode.externalDesktopHint"), "error");
        return;
      }
      await writeTextFile(staged, text);
      lastSyncedRef.current = text;
      watchPathRef.current = staged;
      setWatchPath(staged);
      const err = await openInExternalEditor(staged, editorCmd);
      if (err) session.echo(t("graphCode.externalDesktopHint"), "error");
      return;
    }

    const win = window as unknown as {
      showSaveFilePicker?: (opts: unknown) => Promise<WebFileHandle>;
    };
    if (typeof win.showSaveFilePicker === "function") {
      try {
        const handle = await win.showSaveFilePicker({
          suggestedName: `${baseName}.graph.txt`,
          types: [{ description: "Graph Text", accept: { "text/plain": [".txt"] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(text);
        await writable.close();
        const file = await handle.getFile();
        webHandleRef.current = handle;
        webModRef.current = file.lastModified;
        lastSyncedRef.current = text;
        setWebWatching(true);
        return;
      } catch {
        return;
      }
    }

    saveFile();
    session.echo(t("graphCode.externalDesktopHint"));
  };

  const watching = Boolean(watchPath) || webWatching;

  // Debounced live preview: automatically apply valid edits when enabled.
  useEffect(() => {
    if (!livePreview || !dirty || !parseValid) return;
    const timer = window.setTimeout(() => {
      void runGesture(session, nodeTextCommand, [text]).then(() => {
        if (matchesGraph(text, drawing.nodeGraph())) {
          lastSyncedRef.current = text;
          setBoth(false);
        }
      }).catch(() => {});
    }, 350);
    return () => window.clearTimeout(timer);
  }, [livePreview, dirty, parseValid, text, session, drawing]);

  const loadRecipe = async () => {
    const rec = getGraphRecipe(selectedRecipe);
    if (!rec) return;
    setText(rec.code);
    await runGesture(session, nodeTextCommand, [rec.code]);
    if (matchesGraph(rec.code, drawing.nodeGraph())) {
      lastSyncedRef.current = rec.code;
      setBoth(false);
    } else {
      setBoth(true);
    }
  };

  const button = {
    font: "12px system-ui, sans-serif",
    padding: "3px 9px",
    background: "var(--bg-panel)",
    color: "var(--text, #e4e9ee)",
    border: "1px solid var(--border, #2a2d33)",
    borderRadius: 3,
    cursor: "pointer",
    whiteSpace: "nowrap" as const,
  } as const;

  return (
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
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 6,
          alignItems: "center",
          padding: "5px 8px",
          borderBottom: "1px solid var(--border, #2a2d33)",
          flex: "0 0 auto",
        }}
      >
        <button type="button" style={button} onClick={() => void apply().catch(() => {})} disabled={!dirty}>
          {t("graphCode.apply")}
        </button>
        <button type="button" style={button} onClick={revert} disabled={!dirty}>
          {t("graphCode.revert")}
        </button>
        <label style={{ ...button, display: "inline-block" }}>
          {t("graphCode.open")}
          <input
            type="file"
            accept=".txt,.graph,.graph.txt,text/plain"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) openFile(f);
              e.target.value = "";
            }}
          />
        </label>
        <button type="button" style={button} onClick={saveFile}>
          {t("graphCode.save")}
        </button>
        <button
          type="button"
          style={button}
          data-testid="graph-copy-llm"
          onClick={copyLlmGuide}
        >
          {copied ? t("graphCode.copied") : t("graphCode.copyLlm")}
        </button>
        <button
          type="button"
          style={{
            ...button,
            ...(parseValid
              ? {
                  borderColor: "var(--accent, #a78bfa)",
                  color: "var(--accent, #a78bfa)",
                  background: "color-mix(in srgb, var(--accent, #a78bfa) 12%, transparent)",
                  fontWeight: 600,
                }
              : {
                  borderColor: "#ef4444",
                  color: "#ef4444",
                  background: "rgba(239, 68, 68, 0.12)",
                  fontWeight: 600,
                }),
          }}
          data-testid="graph-ask-ai"
          onClick={askAiForGraph}
        >
          {parseValid ? t("graphCode.askAi") : t("graphCode.fixWithAi")}
        </button>
        <button
          type="button"
          style={button}
          data-testid="graph-open-external"
          onClick={() => void openExternal().catch(() => {})}
        >
          {t("graphCode.openExternal")}
        </button>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <div style={{ width: 140 }}>
            <Select
              ariaLabel={t("graphRecipe.heading")}
              value={selectedRecipe}
              options={GRAPH_RECIPES.map((r) => ({ value: r.id, label: t(r.titleKey) }))}
              onChange={(v) => {
                const next = v as GraphRecipeDef["id"];
                lastSelectedRecipe = next;
                setSelectedRecipe(next);
              }}
            />
          </div>
          <button
            type="button"
            style={button}
            data-testid="graph-load-recipe"
            onClick={() => void loadRecipe().catch(() => {})}
          >
            {t("graphRecipe.load")}
          </button>
        </div>
        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            font: "11px system-ui, sans-serif",
            color: "var(--text-dim, #9aa0a6)",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            data-testid="graph-live-preview"
            checked={livePreview}
            onChange={(e) => setLivePreview(e.target.checked)}
          />
          {t("graphCode.livePreview")}
        </label>
        <span
          data-testid="graph-parse-status"
          style={{
            font: "11px system-ui, sans-serif",
            padding: "1px 6px",
            borderRadius: 3,
            border: parseValid ? "1px solid #22c55e" : "1px solid #ef4444",
            color: parseValid ? "#22c55e" : "#ef4444",
            whiteSpace: "nowrap",
          }}
        >
          {parseValid
            ? t("graphCode.validSummary", {
                nodes: String(parseNodeCount),
                wires: String(parseWireCount),
              })
            : t("graphCode.errorDetail", {
                line: String(parseErrorLine ?? 1),
                detail: parseError
                  ? t(parseError.key as StringKey, parseError.params)
                  : "",
              })}
        </span>
        {watching && (
          <>
            <span
              data-testid="graph-watch-status"
              style={{ font: "11px system-ui, sans-serif", color: "var(--accent)" }}
            >
              {t("graphCode.watching")}
            </span>
            <button type="button" style={button} onClick={stopWatching}>
              {t("graphCode.stopWatching")}
            </button>
          </>
        )}
        {dirty && (
          <span style={{ font: "11px system-ui, sans-serif", color: "var(--text-dim, #9aa0a6)" }}>
            {t("graphCode.unapplied")}
          </span>
        )}
      </div>
      <textarea
        aria-label={t("graphCode.aria")}
        spellCheck={false}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setBoth(true);
        }}
        style={{
          flex: "1 1 auto",
          minHeight: 0,
          resize: "none",
          border: "none",
          outline: "none",
          padding: 10,
          background: "var(--bg-elev, var(--canvas-bg, #14161a))",
          color: "var(--text, var(--canvas-text))",
          font: "12px ui-monospace, monospace",
          lineHeight: 1.5,
          tabSize: 2,
        }}
      />
    </div>
  );
}
