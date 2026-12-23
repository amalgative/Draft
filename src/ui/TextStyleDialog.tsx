import { useEffect, useRef, useState } from "react";
import type { Drawing } from "../engine/scene/drawing";
import type { CommandSession } from "../commands/session";
import type { TextStyle } from "../engine/scene/textStyle";
import { AddTextStyleCommand, UpdateTextStyleCommand } from "../engine/commands/textStyleCommands";
import { fontChoices } from "../engine/scene/textProps";
import { fontStackFor, primaryFamily } from "../engine/export/fontFamily";
import { fontsAvailable } from "../ipc/commands";
import { subscribeLocalFonts } from "../ipc/localFonts";
import { historyFor } from "../engine/commands/historyFor";
import { registry } from "../commands/registry";
import { bypassNextDialog } from "../commands/dialogBypass";
import { useModalFocus } from "./common/modalFocus";
import { Select } from "./common/Select";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";

export function TextStyleDialog({
  open,
  drawing,
  session,
  onClose,
}: {
  open: boolean;
  drawing: Drawing;
  session: CommandSession;
  onClose: () => void;
}) {
  useLanguage();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, { open });
  const [, setTick] = useState(0);
  const [selectedId, setSelectedId] = useState<string>("");
  const [installed, setInstalled] = useState<readonly string[]>([]);

  useEffect(() => {
    if (!open) return;
    return drawing.subscribe(() => setTick((n) => n + 1));
  }, [open, drawing]);

  useEffect(() => {
    let live = true;
    fontsAvailable()
      .then((f) => {
        if (live) setInstalled(f);
      })
      .catch(() => {
        if (live) setInstalled([]);
      });
    const unsub = subscribeLocalFonts((f) => {
      if (live) setInstalled(f);
    });
    return () => {
      live = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const styles = drawing.textStyles();
  const currentId = drawing.currentTextStyle.styleId;
  const selected = styles.find((s) => s.id === selectedId) ?? styles.find((s) => s.id === currentId) ?? styles[0];
  if (!selected) return null;
  const isCurrent = selected.id === currentId;

  const patch = (p: Partial<Omit<TextStyle, "id">>) => {
    historyFor(drawing).execute(new UpdateTextStyleCommand(drawing, selected.id, p));
  };

  const createCopy = () => {
    const existing = new Set(styles.map((s) => s.name.toLowerCase()));
    let n = styles.length + 1;
    let name = `${selected.name} Copy`;
    while (existing.has(name.toLowerCase())) {
      name = `${selected.name} ${n++}`;
    }
    const id = `txt-${Date.now()}-${n}`;
    historyFor(drawing).execute(new AddTextStyleCommand(drawing, { ...selected, id, name }));
    setSelectedId(id);
  };

  const runCli = () => {
    onClose();
    const def = registry.get("draw.style");
    if (def) {
      bypassNextDialog("draw.style");
      void session.run(def).catch(() => {});
    }
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    padding: "3px 6px",
    borderRadius: 3,
    border: "1px solid var(--border)",
    background: "var(--bg-elev)",
    color: "var(--text)",
    fontSize: 12,
  };

  const rowStyle: React.CSSProperties = {
    display: "grid",
    gridTemplateColumns: "160px minmax(0, 1fr)",
    gap: 8,
    alignItems: "center",
    fontSize: 12,
    marginBottom: 8,
  };

  const fontFamily = primaryFamily(selected.font);
  const fontOpts = fontChoices(styles, installed, [fontFamily]).map((f) => ({ value: f, label: f }));

  return (
    <div
      className="modal-backdrop"
      data-testid="textstyle-dialog"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("textStyle.title")}
        style={{ width: 460, maxWidth: "calc(100vw - 32px)", maxHeight: "calc(100vh - 48px)", display: "flex", flexDirection: "column" }}
      >
        <div className="modal-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>{t("textStyle.title")}</span>
          <button type="button" className="btn-sm" onClick={onClose} aria-label={t("dialog.close")}>
            ×
          </button>
        </div>
        <div className="modal-body" style={{ overflowY: "auto", padding: "12px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("textStyle.style")}</span>
            <div style={{ minWidth: 150, flex: "1 1 150px" }}>
              <Select
                ariaLabel={t("textStyle.style")}
                value={selected.id}
                options={styles.map((s) => ({
                  value: s.id,
                  label: s.id === currentId ? `${s.name} (${t("dialog.current")})` : s.name,
                }))}
                onChange={(v) => setSelectedId(v)}
              />
            </div>
            <button type="button" className="btn-sm" onClick={createCopy}>
              {t("dialog.new")}
            </button>
            <button
              type="button"
              className="btn-sm"
              disabled={isCurrent}
              onClick={() => {
                drawing.currentTextStyle = { ...drawing.currentTextStyle, styleId: selected.id };
              }}
            >
              {isCurrent ? t("dialog.current") : t("dialog.setCurrent")}
            </button>
          </div>

          <div
            style={{
              height: 54,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
              background: "var(--bg-elev)",
              border: "1px solid var(--border)",
              borderRadius: 4,
              marginBottom: 12,
              fontFamily: selected.font,
              fontSize: 20,
              fontWeight: selected.bold ? 700 : 400,
              fontStyle: selected.italic ? "italic" : "normal",
              textDecoration: selected.underline ? "underline" : "none",
              transform: `scaleX(${Math.max(0.4, Math.min(2, selected.widthFactor))}) skewX(${-Math.max(-45, Math.min(45, selected.obliqueAngle))}deg)`,
            }}
          >
            {t("textStyle.previewSample")}
          </div>

          <label style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>{t("textStyle.font")}</span>
            <Select
              ariaLabel={t("textStyle.font")}
              value={fontFamily}
              options={fontOpts}
              onChange={(v) => patch({ font: fontStackFor(v, selected.font) })}
            />
          </label>
          <label style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>{t("textStyle.height")}</span>
            <input
              type="number"
              min={0}
              step={0.5}
              value={selected.height}
              onChange={(e) => {
                const n = parseFloat(e.target.value);
                if (Number.isFinite(n) && n >= 0) patch({ height: n });
              }}
              style={inputStyle}
            />
          </label>
          <label style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>{t("textStyle.widthFactor")}</span>
            <input
              type="number"
              min={0.1}
              max={5}
              step={0.05}
              value={selected.widthFactor}
              onChange={(e) => {
                const n = parseFloat(e.target.value);
                if (Number.isFinite(n) && n > 0) patch({ widthFactor: n });
              }}
              style={inputStyle}
            />
          </label>
          <label style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>{t("textStyle.obliqueAngle")}</span>
            <input
              type="number"
              min={-85}
              max={85}
              step={1}
              value={selected.obliqueAngle}
              onChange={(e) => {
                const n = parseFloat(e.target.value);
                if (Number.isFinite(n)) patch({ obliqueAngle: n });
              }}
              style={inputStyle}
            />
          </label>
          <div style={{ display: "flex", gap: 16, marginTop: 8, fontSize: 12 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={selected.bold} onChange={(e) => patch({ bold: e.target.checked })} />
              {t("textStyle.bold")}
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={selected.italic} onChange={(e) => patch({ italic: e.target.checked })} />
              {t("textStyle.italic")}
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={selected.underline} onChange={(e) => patch({ underline: e.target.checked })} />
              {t("textStyle.underline")}
            </label>
          </div>
        </div>
        <footer className="modal-foot">
          <button type="button" className="btn-sm" onClick={runCli}>
            {t("dialog.commandLine")}
          </button>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            {t("settings.done")}
          </button>
        </footer>
      </div>
    </div>
  );
}
