import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { useModalFocus } from "../common/modalFocus";
import { ModalPortal } from "../common/ModalPortal";
import { Select } from "../common/Select";
import {
  BUILTIN_TITLEBLOCK_PRESETS,
  parseTitleblockPreset,
  serializeTitleblockPreset,
  TITLEBLOCK_PRESET_EXT,
  TITLEBLOCK_PRESET_VERSION,
  type TitleblockPreset,
} from "../../engine/scene/titleblockPreset";
import { useSettingsStore } from "../../state/settingsStore";
import {
  titleblockGeometry,
  type TitleblockConfig,
  type TitleblockLayout,
} from "../../engine/scene/titleblockBuilder";

export interface TitleblockEditorModalProps {
  readonly open: boolean;
  readonly initial: TitleblockConfig;
  readonly onCancel: () => void;
  readonly onApply: (config: TitleblockConfig) => void;
  readonly blockDefinitions?: readonly { id: string; name: string }[];
  readonly onApplyBlock?: (blockId: string) => void;
}

export function TitleblockEditorModal({
  open,
  initial,
  onCancel,
  onApply,
  blockDefinitions,
  onApplyBlock,
}: TitleblockEditorModalProps) {
  useLanguage();
  const [draft, setDraft] = useState<TitleblockConfig>(initial);
  const [source, setSource] = useState<"preset" | "block">("preset");
  const [selectedPresetId, setSelectedPresetId] = useState<string>("");
  const [selectedBlockId, setSelectedBlockId] = useState<string>("");
  const [presetNotice, setPresetNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savedPresets = useSettingsStore((s) => s.drafting.titleblockPresets) ?? [];
  const allPresets = useMemo<TitleblockPreset[]>(
    () => [...BUILTIN_TITLEBLOCK_PRESETS, ...savedPresets],
    [savedPresets],
  );

  useEffect(() => {
    if (open) {
      setDraft(initial);
      setSource("preset");
      setPresetNotice(null);
      setSelectedBlockId(blockDefinitions?.[0]?.id ?? "");
    }
  }, [open, initial, blockDefinitions]);

  const geom = useMemo(() => titleblockGeometry(draft), [draft]);
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });

  if (!open) return null;

  const w = Math.max(1, draft.paperWidth);
  const h = Math.max(1, draft.paperHeight);
  const rectPoints = geom.outerRect.map((p) => `${p.x},${h - p.y}`).join(" ");

  const updateField = <K extends keyof TitleblockConfig>(key: K, value: TitleblockConfig[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <ModalPortal onEscape={onCancel}>
    <div
      ref={modalRef}
      className="titleblock-modal-backdrop"
      data-testid="titleblock-editor-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t("titleblock.modalTitle")}
      onClick={onCancel}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.52)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 680,
          maxWidth: "95vw",
          maxHeight: "90vh",
          overflowY: "auto",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 6,
          boxShadow: "0 18px 48px rgba(0,0,0,0.45)",
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: 16,
          color: "var(--text)",
          fontSize: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <strong style={{ fontSize: 14 }}>{t("titleblock.modalTitle")}</strong>
          <button type="button" onClick={onCancel} style={btnStyle}>
            {t("titleblock.cancel")}
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1.15fr 1fr", gap: 14 }}>
          {/* Live SVG Preview */}
          <div
            style={{
              border: "1px solid var(--border)",
              borderRadius: 4,
              background: "var(--bg)",
              padding: 10,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg
              viewBox={`0 0 ${w} ${h}`}
              style={{
                width: "100%",
                height: "auto",
                maxHeight: 280,
                background: "#ffffff",
                border: "1px solid var(--border)",
              }}
            >
              <polygon
                points={rectPoints}
                fill="none"
                stroke="#22252b"
                strokeWidth={Math.min(w, h) * 0.004}
              />
              {geom.segments.map((s, idx) => (
                <line
                  key={idx}
                  x1={s.a.x}
                  y1={h - s.a.y}
                  x2={s.b.x}
                  y2={h - s.b.y}
                  stroke="#373c46"
                  strokeWidth={Math.min(w, h) * 0.0025}
                />
              ))}
              {geom.texts.map((txt, idx) => (
                <text
                  key={idx}
                  x={txt.at.x}
                  y={h - txt.at.y}
                  fontSize={txt.height}
                  fontWeight={txt.bold ? 600 : 400}
                  dominantBaseline="central"
                  fill="#181b20"
                  fontFamily="sans-serif"
                >
                  {txt.content}
                </text>
              ))}
            </svg>
          </div>

          {/* Fields Form */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {blockDefinitions && blockDefinitions.length > 0 && onApplyBlock && (
              <label style={fieldRow}>
                <span style={labelStyle}>{t("titleblock.sourceLabel")}</span>
                <Select
                  ariaLabel={t("titleblock.sourceLabel")}
                  value={source}
                  options={[
                    { value: "preset", label: t("titleblock.sourcePreset") },
                    { value: "block", label: t("titleblock.sourceBlock") },
                  ]}
                  onChange={(v) => setSource(v as "preset" | "block")}
                />
              </label>
            )}

            {source === "block" && blockDefinitions && blockDefinitions.length > 0 ? (
              <label style={fieldRow}>
                <span style={labelStyle}>{t("titleblock.blockLabel")}</span>
                <Select
                  ariaLabel={t("titleblock.blockLabel")}
                  value={selectedBlockId}
                  options={blockDefinitions.map((b) => ({ value: b.id, label: b.name }))}
                  onChange={setSelectedBlockId}
                />
              </label>
            ) : (
              <>
                <label style={fieldRow}>
                  <span style={labelStyle}>{t("titleblock.presetLabel")}</span>
                  <Select
                    ariaLabel={t("titleblock.presetLabel")}
                    value={selectedPresetId}
                    options={[
                      { value: "", label: t("titleblock.presetCustom") },
                      ...allPresets.map((p) => ({ value: p.id, label: p.name })),
                    ]}
                    onChange={(id) => {
                      setSelectedPresetId(id);
                      const found = allPresets.find((p) => p.id === id);
                      if (!found) return;
                      setDraft((prev) => ({
                        ...prev,
                        layout: found.layout,
                        paperWidth: found.paperWidth,
                        paperHeight: found.paperHeight,
                        ...(found.margin !== undefined ? { margin: found.margin } : {}),
                        showRevisionSchedule: found.showRevisionSchedule,
                        ...(found.showZoneGrid !== undefined ? { showZoneGrid: found.showZoneGrid } : {}),
                        ...(found.showNorthArrow !== undefined ? { showNorthArrow: found.showNorthArrow } : {}),
                        ...(found.showScaleBar !== undefined ? { showScaleBar: found.showScaleBar } : {}),
                        ...(found.defaultProjectName && !prev.projectName
                          ? { projectName: found.defaultProjectName }
                          : {}),
                        ...(found.defaultClientName && !prev.clientName
                          ? { clientName: found.defaultClientName }
                          : {}),
                        ...(found.defaultDrawnBy && !prev.drawnBy
                          ? { drawnBy: found.defaultDrawnBy }
                          : {}),
                      }));
                    }}
                  />
                </label>

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    style={{ ...btnStyle, padding: "3px 8px", fontSize: 11 }}
                    onClick={() => {
                      const preset: TitleblockPreset = {
                        version: TITLEBLOCK_PRESET_VERSION,
                        id: `custom-${Date.now()}`,
                        name: [draft.projectName || t("titleblock.presetCustom"), draft.layout].join(" - "),
                        layout: draft.layout,
                        paperWidth: draft.paperWidth,
                        paperHeight: draft.paperHeight,
                        ...(draft.margin !== undefined ? { margin: draft.margin } : {}),
                        showRevisionSchedule: Boolean(draft.showRevisionSchedule),
                        ...(draft.showZoneGrid ? { showZoneGrid: true } : {}),
                        ...(draft.showNorthArrow ? { showNorthArrow: true } : {}),
                        ...(draft.showScaleBar ? { showScaleBar: true } : {}),
                        ...(draft.projectName ? { defaultProjectName: draft.projectName } : {}),
                        ...(draft.clientName ? { defaultClientName: draft.clientName } : {}),
                        ...(draft.drawnBy ? { defaultDrawnBy: draft.drawnBy } : {}),
                      };
                      const next = [...savedPresets, preset];
                      useSettingsStore.getState().setDrafting({ titleblockPresets: next });
                      setSelectedPresetId(preset.id);
                      setPresetNotice(t("titleblock.presetSaved"));
                      try {
                        const blob = new Blob([serializeTitleblockPreset(preset)], {
                          type: "application/json",
                        });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `${preset.id}${TITLEBLOCK_PRESET_EXT}`;
                        a.click();
                        URL.revokeObjectURL(url);
                      } catch {
                        // Headless/jsdom environments may omit createObjectURL
                      }
                    }}
                  >
                    {t("titleblock.presetSave")}
                  </button>
                  <button
                    type="button"
                    style={{ ...btnStyle, padding: "3px 8px", fontSize: 11 }}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {t("titleblock.presetImport")}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".amtb,.json"
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      void file
                        .text()
                        .then((raw) => {
                          const res = parseTitleblockPreset(raw);
                          if (!res.ok) {
                            setPresetNotice(t("titleblock.presetImportError"));
                            return;
                          }
                          const next = [
                            ...savedPresets.filter((p) => p.id !== res.preset.id),
                            res.preset,
                          ];
                          useSettingsStore.getState().setDrafting({ titleblockPresets: next });
                          setSelectedPresetId(res.preset.id);
                          setDraft((prev) => ({
                            ...prev,
                            layout: res.preset.layout,
                            paperWidth: res.preset.paperWidth,
                            paperHeight: res.preset.paperHeight,
                            showRevisionSchedule: res.preset.showRevisionSchedule,
                            showZoneGrid: Boolean(res.preset.showZoneGrid),
                            showNorthArrow: Boolean(res.preset.showNorthArrow),
                            showScaleBar: Boolean(res.preset.showScaleBar),
                          }));
                          setPresetNotice(t("titleblock.presetImported"));
                        })
                        .catch(() => setPresetNotice(t("titleblock.presetImportError")));
                      e.target.value = "";
                    }}
                  />
                </div>
                {presetNotice && (
                  <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{presetNotice}</div>
                )}

                <label style={fieldRow}>
                  <span style={labelStyle}>{t("titleblock.layout")}</span>
                  <Select
                    ariaLabel={t("titleblock.layout")}
                    value={draft.layout}
                    options={[
                      { value: "right", label: t("titleblock.layout.right") },
                      { value: "bottom", label: t("titleblock.layout.bottom") },
                    ]}
                    onChange={(v) => updateField("layout", v as TitleblockLayout)}
                  />
                </label>

                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(draft.showRevisionSchedule)}
                    onChange={(e) => updateField("showRevisionSchedule", e.target.checked)}
                  />
                  <span>{t("titleblock.revisionSchedule")}</span>
                </label>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 10, fontSize: 11 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(draft.showZoneGrid)}
                      onChange={(e) => updateField("showZoneGrid", e.target.checked)}
                    />
                    <span>{t("titleblock.zoneGrid")}</span>
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(draft.showNorthArrow)}
                      onChange={(e) => updateField("showNorthArrow", e.target.checked)}
                    />
                    <span>{t("titleblock.northArrow")}</span>
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(draft.showScaleBar)}
                      onChange={(e) => updateField("showScaleBar", e.target.checked)}
                    />
                    <span>{t("titleblock.scaleBar")}</span>
                  </label>
                </div>

                {(
                  [
                    ["projectName", t("titleblock.projectName")],
                    ["projectNumber", t("titleblock.projectNumber")],
                    ["sheetNumber", t("titleblock.sheetNumber")],
                    ["sheetTitle", t("titleblock.sheetTitle")],
                    ["clientName", t("titleblock.clientName")],
                    ["scale", t("titleblock.scale")],
                    ["drawnBy", t("titleblock.drawnBy")],
                    ["issueDate", t("titleblock.issueDate")],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} style={fieldRow}>
                    <span style={labelStyle}>{label}</span>
                    <input
                      type="text"
                      value={draft[key]}
                      onChange={(e) => updateField(key, e.target.value)}
                      style={inputStyle}
                    />
                  </label>
                ))}
                <label style={fieldRow}>
                  <span style={labelStyle}>{t("titleblock.firmLogo")}</span>
                  <input
                    type="text"
                    value={draft.firmLogoText ?? ""}
                    placeholder={t("titleblock.firmLogo")}
                    onChange={(e) => updateField("firmLogoText", e.target.value)}
                    style={inputStyle}
                  />
                </label>
              </>
            )}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" onClick={onCancel} style={btnStyle}>
            {t("titleblock.cancel")}
          </button>
          <button
            type="button"
            onClick={() => {
              if (source === "block" && onApplyBlock && selectedBlockId) {
                onApplyBlock(selectedBlockId);
              } else {
                onApply(draft);
              }
            }}
            style={{
              ...btnStyle,
              background: "var(--accent)",
              color: "#ffffff",
              borderColor: "var(--accent)",
              fontWeight: 600,
            }}
          >
            {t("titleblock.apply")}
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}

const fieldRow: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "96px minmax(0, 1fr)",
  alignItems: "center",
  gap: 8,
};

const labelStyle: React.CSSProperties = {
  fontSize: 11,
  color: "var(--text-dim)",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "4px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11.5,
  boxSizing: "border-box",
};

const btnStyle: React.CSSProperties = {
  padding: "5px 12px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 12,
};
