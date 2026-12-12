import { useEffect, useRef, useState } from "react";
import { matchesGraph, printGraph } from "../engine/graph/graphText";
import { nodeTextCommand } from "../commands/graph/nodeCommands";
import { runGesture } from "../commands/gesture";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import type { Drawing } from "../engine/scene/drawing";
import { exportBaseName } from "../state/documents";
import type { CommandSession } from "../commands/session";

/**
 * §17.7's graph as editable TEXT (added 2026-09-02).
 *
 * ⚠⚠ **Applying goes through `NODETEXT`, like every other editor gesture.** The
 * tab decides WHAT the text is; the command decides whether it is a graph and
 * writes the one undoable step. A tab that parsed and assigned the graph itself
 * would be the second implementation §17.7 exists to forbid, and it would skip
 * the refusals — which is exactly where a text editor most needs them.
 *
 * ⚠ **The text is a DRAFT until it is applied**, and that is deliberate rather
 * than a shortcut. Re-parsing on every keystroke would refuse a graph the
 * drafter is halfway through typing, and applying on every keystroke would put
 * a hundred steps on the undo stack for one edit.
 *
 * ⚠ It reloads from the graph whenever the graph changes UNDERNEATH it — a node
 * dragged on the other tab, a command typed at the prompt — but only while the
 * text is unedited. Overwriting what somebody is typing is the one thing a
 * synchronising editor must never do.
 */
export function GraphCodeTab({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [text, setText] = useState(() => printGraph(drawing.nodeGraph()));
  /** True once the drafter has typed, until they apply or revert. */
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);

  useEffect(() => {
    const refresh = () => {
      // ⚠ From the REF, not from `dirty`: this closure is created once per
      // subscription and would otherwise read the flag as it was when the
      // effect ran, which is `false` for the whole life of the subscription.
      if (dirtyRef.current) return;
      setText(printGraph(drawing.nodeGraph()));
    };
    refresh();
    return drawing.subscribe(refresh);
  }, [drawing]);

  const setBoth = (next: boolean) => {
    dirtyRef.current = next;
    setDirty(next);
  };

  const apply = async () => {
    await runGesture(session, nodeTextCommand, [text]);
    /**
     * ⚠⚠ **Cleared only if the graph now SAYS what the text says**, and the
     * first version cleared it unconditionally. Found by driving: after a
     * refused apply the flag went false, which greyed out Revert — so a drafter
     * with a mistyped line had no way back but retyping — and, worse, left
     * their unapplied text open to being silently overwritten the next time
     * anything changed the graph.
     *
     * ⚠ Asking "does the graph match the text" rather than "did the command
     * succeed" covers a parser refusal and an EVALUATION refusal with one
     * comparison, and is still right when applying legitimately changed nothing.
     */
    if (matchesGraph(text, drawing.nodeGraph())) setBoth(false);
  };

  const revert = () => {
    setText(printGraph(drawing.nodeGraph()));
    setBoth(false);
  };

  /**
   * Open a file into the editor.
   *
   * ⚠ It replaces the TEXT, not the graph — nothing is applied until the drafter
   * presses apply, so opening a file somebody sent is a thing you can look at
   * before it changes your drawing.
   */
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
    // ⚠ The name the TAB shows (`exportBaseName`), as every export offers.
    a.download = `${exportBaseName(drawing) || "graph"}.graph.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const button = {
    font: "12px system-ui, sans-serif",
    padding: "3px 9px",
    background: "var(--bg-panel)",
    color: "var(--text, #e4e9ee)",
    border: "1px solid var(--border, #2a2d33)",
    cursor: "pointer",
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
          gap: 6,
          alignItems: "center",
          padding: "5px 8px",
          borderBottom: "1px solid var(--border, #2a2d33)",
          flex: "0 0 auto",
        }}
      >
        <button type="button" style={button} onClick={() => void apply()} disabled={!dirty}>
          {t("graphCode.apply")}
        </button>
        <button type="button" style={button} onClick={revert} disabled={!dirty}>
          {t("graphCode.revert")}
        </button>
        <label style={{ ...button, display: "inline-block" }}>
          {t("graphCode.open")}
          {/* ⚠ A hidden input inside the label rather than a scripted click on a
              detached one: a file dialog opened without a real user gesture is
              blocked by the browser, and the failure is silent. */}
          <input
            type="file"
            accept=".txt,.graph,.graph.txt,text/plain"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) openFile(f);
              // Cleared so choosing the SAME file twice fires again.
              e.target.value = "";
            }}
          />
        </label>
        <button type="button" style={button} onClick={saveFile}>
          {t("graphCode.save")}
        </button>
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
          background: "var(--canvas-bg, #14161a)",
          // fix/119: text ON the canvas surface — `--text` is dark in Light.
          color: "var(--canvas-text)",
          font: "12px ui-monospace, monospace",
          lineHeight: 1.5,
          tabSize: 2,
        }}
      />
    </div>
  );
}
