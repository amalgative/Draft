import { useEffect, useState, useSyncExternalStore } from "react";
import type { Drawing } from "../../engine/scene/drawing";
import {
  type ArrowKind,
  type DimStyle,
  type TextHorizontalPlacement,
  type TextVerticalPlacement,
} from "../../engine/scene/dimStyle";
import { AddDimStyleCommand, UpdateDimStyleCommand } from "../../engine/commands/dimStyleCommands";
import { UpdateTextStyleCommand } from "../../engine/commands/textStyleCommands";
import { historyFor } from "../../engine/commands/historyFor";
import type { TextStyle } from "../../engine/scene/textStyle";
import { fontChoices } from "../../engine/scene/textProps";
import { fontStackFor, primaryFamily } from "../../engine/export/fontFamily";
import { fontsAvailable } from "../../ipc/commands";
import { subscribeLocalFonts } from "../../ipc/localFonts";
import { activeDocument, subscribeDocuments } from "../../state/documents";
import { Select } from "../common/Select";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";

const ARROW_KINDS: readonly ArrowKind[] = ["closed-filled", "open", "tick", "dot", "none"];

function arrowLabel(kind: ArrowKind): string {
  switch (kind) {
    case "closed-filled":
      return t("dimStyle.arrow.closedFilled");
    case "open":
      return t("dimStyle.arrow.open");
    case "tick":
      return t("dimStyle.arrow.tick");
    case "dot":
      return t("dimStyle.arrow.dot");
    case "none":
      return t("dimStyle.arrow.none");
  }
}

function DimPreviewSvg({ style, textStyle }: { style: DimStyle; textStyle: TextStyle }) {
  const x1 = 44;
  const x2 = 236;
  const baseY = 66;
  const dimY = 36;
  const extStart = baseY - Math.min(18, Math.max(0, style.extensionOffset * 6));
  const extTop = dimY - Math.min(14, Math.max(0, style.extensionOvershoot * 8));
  const aSize = Math.min(14, Math.max(4, style.arrowSize * 4));
  const dec = style.decimalPlaces ?? 2;
  const num = (12.5).toFixed(dec);
  const label = `${style.prefix}${num}${style.suffix}`;
  const midX = (x1 + x2) / 2;
  const textX =
    style.textHorizontal === "at-first"
      ? x1 + 42
      : style.textHorizontal === "at-second"
        ? x2 - 42
        : midX;
  const textY = style.textPlacement === "above" ? dimY - Math.max(5, style.textGap * 6) : dimY + 4;
  const fontSize = Math.min(15, Math.max(9, style.textHeight * 4.2));

  const renderArrow = (x: number, dir: 1 | -1) => {
    if (style.arrow === "none") return null;
    if (style.arrow === "dot") {
      return <circle cx={x} cy={dimY} r={Math.max(2, aSize * 0.28)} fill="currentColor" />;
    }
    if (style.arrow === "tick") {
      const h = aSize * 0.55;
      return <line x1={x - h} y1={dimY + h} x2={x + h} y2={dimY - h} stroke="currentColor" strokeWidth={1.6} />;
    }
    const xBack = x + dir * aSize;
    const yTop = dimY - aSize * 0.35;
    const yBot = dimY + aSize * 0.35;
    const fmt = (px: number, py: number) => [px, py].join(",");
    if (style.arrow === "open") {
      return <polyline points={[fmt(xBack, yTop), fmt(x, dimY), fmt(xBack, yBot)].join(" ")} fill="none" stroke="currentColor" strokeWidth={1.3} />;
    }
    return <polygon points={[fmt(x, dimY), fmt(xBack, yTop), fmt(xBack, yBot)].join(" ")} fill="currentColor" />;
  };

  return (
    <svg
      viewBox="0 0 280 80"
      width="100%"
      height={80}
      aria-hidden="true"
      style={{
        display: "block",
        color: "var(--text)",
        background: "var(--bg-elev)",
        border: "1px solid var(--border)",
        borderRadius: 4,
        marginBottom: 10,
      }}
    >
      {/* Object baseline */}
      <line x1={x1} y1={baseY} x2={x2} y2={baseY} stroke="var(--text-dim)" strokeWidth={1.2} strokeDasharray="4 3" />
      {/* Extension lines */}
      <line x1={x1} y1={extStart} x2={x1} y2={extTop} stroke="currentColor" strokeWidth={1} opacity={0.8} />
      <line x1={x2} y1={extStart} x2={x2} y2={extTop} stroke="currentColor" strokeWidth={1} opacity={0.8} />
      {/* Dimension line */}
      <line x1={x1} y1={dimY} x2={x2} y2={dimY} stroke="currentColor" strokeWidth={1.2} />
      {renderArrow(x1, 1)}
      {renderArrow(x2, -1)}
      {style.textPlacement === "centered" && (
        <rect x={textX - 28} y={dimY - fontSize * 0.65} width={56} height={fontSize * 1.3} fill="var(--bg-elev)" />
      )}
      <text
        x={textX}
        y={textY}
        textAnchor="middle"
        fontSize={fontSize}
        fontFamily={textStyle.font}
        fontWeight={textStyle.bold ? 700 : 400}
        fontStyle={textStyle.italic ? "italic" : "normal"}
        textDecoration={textStyle.underline ? "underline" : "none"}
        fill="var(--accent)"
      >
        {label}
      </text>
    </svg>
  );
}

export function DimStyleEditor({ drawing: propDrawing }: { drawing?: Drawing }) {
  useLanguage();
  const activeDoc = useSyncExternalStore(subscribeDocuments, activeDocument, activeDocument);
  const drawing = propDrawing ?? activeDoc?.drawing;
  const [, setTick] = useState(0);
  const [selectedId, setSelectedId] = useState<string>("");
  const [installed, setInstalled] = useState<readonly string[]>([]);

  useEffect(() => {
    if (!drawing) return;
    return drawing.subscribe(() => setTick((n) => n + 1));
  }, [drawing]);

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

  if (!drawing) {
    return (
      <p className="hint" data-testid="dimstyle-no-drawing">
        {t("dimStyle.noDrawing")}
      </p>
    );
  }

  const styles = drawing.dimStyles();
  const currentId = drawing.currentDimStyle.styleId;
  const selected = styles.find((s) => s.id === selectedId) ?? styles.find((s) => s.id === currentId) ?? styles[0];
  if (!selected) return null;

  const isCurrent = selected.id === currentId;
  const textStyles = drawing.textStyles();
  const linkedTextStyle = drawing.textStyle(selected.textStyleId);
  const fontFamily = primaryFamily(linkedTextStyle.font);
  const fontList = fontChoices(textStyles, installed, [fontFamily]);

  const patch = (p: Partial<Omit<DimStyle, "id">>) => {
    historyFor(drawing).execute(new UpdateDimStyleCommand(drawing, selected.id, p));
  };

  const patchTextStyle = (p: Partial<Omit<TextStyle, "id">>) => {
    historyFor(drawing).execute(new UpdateTextStyleCommand(drawing, linkedTextStyle.id, p));
  };

  const createCopy = () => {
    const existing = new Set(styles.map((s) => s.name.toLowerCase()));
    let n = styles.length + 1;
    let name = `${selected.name} Copy`;
    while (existing.has(name.toLowerCase())) {
      name = `${selected.name} ${n++}`;
    }
    const id = `dim-${Date.now()}-${n}`;
    const copy: DimStyle = { ...selected, id, name };
    historyFor(drawing).execute(new AddDimStyleCommand(drawing, copy));
    setSelectedId(id);
  };

  const numField = (label: string, value: number, onChange: (v: number) => void, step = 0.1, min = 0) => (
    <label style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 92px", gap: 8, alignItems: "center", fontSize: 12 }}>
      <span style={{ color: "var(--text-dim)" }}>{label}</span>
      <input
        type="number"
        min={min}
        step={step}
        value={value}
        onChange={(e) => {
          const n = parseFloat(e.target.value);
          if (Number.isFinite(n) && n >= min) onChange(n);
        }}
        style={{
          width: "100%",
          boxSizing: "border-box",
          padding: "3px 6px",
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: "var(--bg-elev)",
          color: "var(--text)",
          fontSize: 12,
        }}
      />
    </label>
  );

  const sectionTitle: React.CSSProperties = {
    fontSize: 10.5,
    fontWeight: 600,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: "var(--accent)",
    margin: "10px 0 6px",
  };

  const gridStyle: React.CSSProperties = {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
    gap: "6px 14px",
  };

  return (
    <div data-testid="dimstyle-editor">
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("dimStyle.style")}</span>
        <div style={{ minWidth: 160, flex: "1 1 160px" }}>
          <Select
            ariaLabel={t("dimStyle.style")}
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
            drawing.currentDimStyle = { styleId: selected.id };
          }}
        >
          {isCurrent ? t("dialog.current") : t("dialog.setCurrent")}
        </button>
      </div>

      <DimPreviewSvg style={selected} textStyle={linkedTextStyle} />

      <div style={{ ...sectionTitle, marginTop: 2 }}>{t("dimStyle.section.lines")}</div>
      <div style={gridStyle}>
        {numField(t("dimStyle.extensionOffset"), selected.extensionOffset, (v) => patch({ extensionOffset: v }))}
        {numField(t("dimStyle.extensionOvershoot"), selected.extensionOvershoot, (v) => patch({ extensionOvershoot: v }))}
      </div>

      <div style={sectionTitle}>{t("dimStyle.section.arrows")}</div>
      <div style={gridStyle}>
        <label style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 120px", gap: 8, alignItems: "center", fontSize: 12 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("dimStyle.arrow")}</span>
          <Select
            ariaLabel={t("dimStyle.arrow")}
            value={selected.arrow}
            options={ARROW_KINDS.map((k) => ({ value: k, label: arrowLabel(k) }))}
            onChange={(v) => patch({ arrow: v as ArrowKind })}
          />
        </label>
        {numField(t("dimStyle.arrowSize"), selected.arrowSize, (v) => patch({ arrowSize: v }), 0.1, 0.01)}
        {numField(t("dimStyle.centerMarkSize"), selected.centerMarkSize, (v) => patch({ centerMarkSize: v }))}
      </div>

      <div style={sectionTitle}>{t("dimStyle.section.text")}</div>
      <div style={gridStyle}>
        <label style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 120px", gap: 8, alignItems: "center", fontSize: 12 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("dimStyle.textStyle")}</span>
          <Select
            ariaLabel={t("dimStyle.textStyle")}
            value={selected.textStyleId}
            options={textStyles.map((ts) => ({ value: ts.id, label: ts.name }))}
            onChange={(v) => patch({ textStyleId: v })}
          />
        </label>
        <label style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 120px", gap: 8, alignItems: "center", fontSize: 12 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("textStyle.font")}</span>
          <Select
            ariaLabel={t("textStyle.font")}
            value={fontFamily}
            options={fontList.map((f) => ({ value: f, label: f }))}
            onChange={(v) => patchTextStyle({ font: fontStackFor(v, linkedTextStyle.font) })}
          />
        </label>
        {numField(t("dimStyle.textHeight"), selected.textHeight, (v) => patch({ textHeight: v }), 0.1, 0.01)}
        {numField(t("textStyle.widthFactor"), linkedTextStyle.widthFactor, (v) => patchTextStyle({ widthFactor: v }), 0.05, 0.1)}
        {numField(t("textStyle.obliqueAngle"), linkedTextStyle.obliqueAngle, (v) => patchTextStyle({ obliqueAngle: Math.max(-85, Math.min(85, v)) }), 5, -85)}
        <label style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 120px", gap: 8, alignItems: "center", fontSize: 12 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("dimStyle.textPlacement")}</span>
          <Select
            ariaLabel={t("dimStyle.textPlacement")}
            value={selected.textPlacement}
            options={[
              { value: "above", label: t("dimStyle.textPlacement.above") },
              { value: "centered", label: t("dimStyle.textPlacement.centered") },
            ]}
            onChange={(v) => patch({ textPlacement: v as TextVerticalPlacement })}
          />
        </label>
        <label style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 120px", gap: 8, alignItems: "center", fontSize: 12 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("dimStyle.textHorizontal")}</span>
          <Select
            ariaLabel={t("dimStyle.textHorizontal")}
            value={selected.textHorizontal}
            options={[
              { value: "centered", label: t("dimStyle.textHorizontal.centered") },
              { value: "at-first", label: t("dimStyle.textHorizontal.atFirst") },
              { value: "at-second", label: t("dimStyle.textHorizontal.atSecond") },
            ]}
            onChange={(v) => patch({ textHorizontal: v as TextHorizontalPlacement })}
          />
        </label>
        {numField(t("dimStyle.textGap"), selected.textGap, (v) => patch({ textGap: v }))}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, margin: "8px 0 4px", fontSize: 12 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={linkedTextStyle.bold}
            onChange={(e) => patchTextStyle({ bold: e.target.checked })}
          />
          {t("textStyle.bold")}
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={linkedTextStyle.italic}
            onChange={(e) => patchTextStyle({ italic: e.target.checked })}
          />
          {t("textStyle.italic")}
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={linkedTextStyle.underline}
            onChange={(e) => patchTextStyle({ underline: e.target.checked })}
          />
          {t("textStyle.underline")}
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={selected.linearTextHorizontal}
            onChange={(e) => patch({ linearTextHorizontal: e.target.checked })}
          />
          {t("dimStyle.linearHorizontal")}
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={selected.angularTextHorizontal}
            onChange={(e) => patch({ angularTextHorizontal: e.target.checked })}
          />
          {t("dimStyle.angularHorizontal")}
        </label>
      </div>

      <div style={sectionTitle}>{t("dimStyle.section.units")}</div>
      <div style={gridStyle}>
        <label style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 120px", gap: 8, alignItems: "center", fontSize: 12 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("dimStyle.decimalPlaces")}</span>
          <Select
            ariaLabel={t("dimStyle.decimalPlaces")}
            value={selected.decimalPlaces === null ? "default" : String(selected.decimalPlaces)}
            options={[
              { value: "default", label: t("dimStyle.drawingDefault") },
              ...[0, 1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: String(n) })),
            ]}
            onChange={(v) => patch({ decimalPlaces: v === "default" ? null : Number(v) })}
          />
        </label>
        <label style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 92px", gap: 8, alignItems: "center", fontSize: 12 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("dimStyle.prefix")}</span>
          <input
            type="text"
            value={selected.prefix}
            onChange={(e) => patch({ prefix: e.target.value })}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "3px 6px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg-elev)",
              color: "var(--text)",
              fontSize: 12,
            }}
          />
        </label>
        <label style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 92px", gap: 8, alignItems: "center", fontSize: 12 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("dimStyle.suffix")}</span>
          <input
            type="text"
            value={selected.suffix}
            onChange={(e) => patch({ suffix: e.target.value })}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "3px 6px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg-elev)",
              color: "var(--text)",
              fontSize: 12,
            }}
          />
        </label>
        {numField(t("dimStyle.baselineSpacing"), selected.baselineSpacing, (v) => patch({ baselineSpacing: v }), 0.5, 0.01)}
        {numField(t("dimStyle.leaderLanding"), selected.leaderLanding, (v) => patch({ leaderLanding: v }), 0.5, 0)}
        <label style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 120px", gap: 8, alignItems: "center", fontSize: 12 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("dimStyle.fit")}</span>
          <Select
            ariaLabel={t("dimStyle.fit")}
            value={selected.fit}
            options={[
              { value: "both-outside", label: t("dimStyle.fit.bothOutside") },
              { value: "text-outside", label: t("dimStyle.fit.textOutside") },
              { value: "arrows-outside", label: t("dimStyle.fit.arrowsOutside") },
            ]}
            onChange={(v) => patch({ fit: v as DimStyle["fit"] })}
          />
        </label>
      </div>
    </div>
  );
}
