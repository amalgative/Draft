import { useEffect, useRef, useState, type ReactNode } from "react";
import type { StringKey } from "../../../i18n/catalog";
import { t } from "../../../i18n/t";
import type { Material, TextureSlot } from "../../../engine/scene/material";
import {
  ATTACHABLE_TEXTURE_SLOTS,
  removeTexturePatch,
  updateTexturePatch,
  type RangeRule,
} from "../../../engine/scene/materialEdit";
import {
  PROCEDURAL_TEXTURE_IDS,
  generateProceduralTextureData,
  isProceduralTexturePath,
  type ProceduralTextureId,
} from "../../../engine/render3d/pbrMaterials";
import { Select } from "../../common/Select";
import { Toggle } from "../../common/Toggle";

function TextureSwatch({ path, procKind }: { path: string; procKind: ProceduralTextureId | null }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (!procKind || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext("2d");
    if (!ctx || typeof ImageData === "undefined") return;
    const data = generateProceduralTextureData(procKind, 24);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(data.diffuse), 24, 24), 0, 0);
  }, [procKind]);

  const box: React.CSSProperties = {
    width: 18,
    height: 18,
    flex: "none",
    border: "1px solid var(--border)",
    borderRadius: 2,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 9,
    color: "var(--text-dim)",
  };
  if (procKind) {
    return <canvas ref={canvasRef} width={24} height={24} style={box} aria-hidden="true" />;
  }
  if (/^(data:|https?:|blob:)/i.test(path)) {
    return <img src={path} alt="" style={{ ...box, objectFit: "cover" }} />;
  }
  return <span style={box} aria-hidden="true">IMG</span>;
}

const baseName = (p: string) => p.split(/[\\/]/).pop() || p;

export interface TextureStackSectionProps {
  material: Material;
  slotKeys: Record<TextureSlot, StringKey>;
  texSlot: TextureSlot;
  setTexSlot: (slot: TextureSlot) => void;
  onAttachImageFile: (file: File) => void;
  onAttachShader: (kind: ProceduralTextureId) => void;
  onUpdate: (patch: Partial<Material>, label: string) => void;
  onSay: (msg: string) => void;
  renderRow: (label: string, child: ReactNode) => ReactNode;
  renderNumberRow: (props: {
    label: string;
    value: number;
    rule: RangeRule;
    onCommit: (v: number) => void;
  }) => ReactNode;
  toolBtnStyle: React.CSSProperties;
  emptyNoteStyle: React.CSSProperties;
}

/**
 * Interactive PBR texture stack controls (slot selector, embedded image upload,
 * procedural shader picker, per-layer enable toggle, UV/blend sliders, and removal).
 */
export function TextureStackSection({
  material: m,
  slotKeys,
  texSlot,
  setTexSlot,
  onAttachImageFile,
  onAttachShader,
  onUpdate,
  onSay,
  renderRow,
  renderNumberRow,
  toolBtnStyle,
  emptyNoteStyle,
}: TextureStackSectionProps) {
  const [expandedTex, setExpandedTex] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 4,
          alignItems: "center",
          padding: "4px 10px 6px",
        }}
      >
        <Select<TextureSlot>
          ariaLabel={t("materialsPanel.texture.slot")}
          value={texSlot}
          options={ATTACHABLE_TEXTURE_SLOTS.map((s) => ({
            value: s,
            label: t(slotKeys[s]),
          }))}
          onChange={setTexSlot}
        />
        <button
          type="button"
          style={toolBtnStyle}
          onClick={() => fileInputRef.current?.click()}
        >
          {t("materialsPanel.texture.attachImage")}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
          aria-label={t("materialsPanel.texture.attachImage")}
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onAttachImageFile(f);
            e.target.value = "";
          }}
        />
        <Select
          ariaLabel={t("materialsPanel.texture.attachShader")}
          value=""
          buttonLabel={`+ ${t("materialsPanel.texture.attachShader")}`}
          options={PROCEDURAL_TEXTURE_IDS.map((k) => ({ value: k, label: k }))}
          onChange={(k) => {
            if (k) onAttachShader(k as ProceduralTextureId);
          }}
        />
      </div>
      {m.textures.length === 0 ? (
        <div style={emptyNoteStyle}>{t("materialsPanel.noTextures")}</div>
      ) : (
        m.textures.map((tx, i) => {
          const procKind = isProceduralTexturePath(tx.path);
          const isDataUrl = tx.path.startsWith("data:");
          const labelText = procKind
            ? t("materialsPanel.texture.shaderLabel", { kind: procKind })
            : isDataUrl
              ? t("materialsPanel.texture.embeddedImage")
              : baseName(tx.path);
          const displayLabel = tx.enabled ? labelText : [labelText, t("materialsPanel.textureOff")].join(" ");
          const isExpanded = expandedTex === i;
          return (
            <div key={`${tx.slot}-${i}`} data-texture-row={tx.slot}>
              {renderRow(
                t(slotKeys[tx.slot]),
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <TextureSwatch path={tx.path} procKind={procKind} />
                  <span
                    title={tx.path}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {displayLabel}
                  </span>
                  <Toggle
                    label=""
                    ariaLabel={`${t(slotKeys[tx.slot])} ${t("materialsPanel.texture.enabled")}`}
                    checked={tx.enabled}
                    onChange={(v) => {
                      const patch = updateTexturePatch(m, i, { enabled: v });
                      if (patch) onUpdate(patch, "Toggle texture");
                    }}
                  />
                  <button
                    type="button"
                    style={{ ...toolBtnStyle, fontSize: 10, padding: "0 4px" }}
                    aria-label={t("materialsPanel.texture.mapping")}
                    title={t("materialsPanel.texture.mapping")}
                    onClick={() => setExpandedTex(isExpanded ? null : i)}
                  >
                    UV
                  </button>
                  <button
                    type="button"
                    style={{ ...toolBtnStyle, fontSize: 11, padding: "0 4px" }}
                    aria-label={t("materialsPanel.texture.remove")}
                    title={t("materialsPanel.texture.remove")}
                    onClick={() => {
                      const patch = removeTexturePatch(m, i);
                      if (patch) {
                        onUpdate(patch, "Remove texture");
                        if (isExpanded) setExpandedTex(null);
                        onSay(t("material.echo.textureRemoved", { name: m.name, slot: t(slotKeys[tx.slot]) }));
                      }
                    }}
                  >
                    ×
                  </button>
                </div>,
              )}
              {isExpanded && (
                <div style={{ paddingLeft: 12, paddingBottom: 4 }}>
                  {renderNumberRow({
                    label: t("materialsPanel.texture.repeatU"),
                    value: tx.repeat.u,
                    rule: "positive",
                    onCommit: (v) => {
                      const patch = updateTexturePatch(m, i, { repeat: { u: v, v: tx.repeat.v } });
                      if (patch) onUpdate(patch, "Texture UV");
                    },
                  })}
                  {renderNumberRow({
                    label: t("materialsPanel.texture.repeatV"),
                    value: tx.repeat.v,
                    rule: "positive",
                    onCommit: (v) => {
                      const patch = updateTexturePatch(m, i, { repeat: { u: tx.repeat.u, v: v } });
                      if (patch) onUpdate(patch, "Texture UV");
                    },
                  })}
                  {renderNumberRow({
                    label: t("materialsPanel.texture.offsetU"),
                    value: tx.offset.u,
                    rule: "finite",
                    onCommit: (v) => {
                      const patch = updateTexturePatch(m, i, { offset: { u: v, v: tx.offset.v } });
                      if (patch) onUpdate(patch, "Texture UV");
                    },
                  })}
                  {renderNumberRow({
                    label: t("materialsPanel.texture.offsetV"),
                    value: tx.offset.v,
                    rule: "finite",
                    onCommit: (v) => {
                      const patch = updateTexturePatch(m, i, { offset: { u: tx.offset.u, v: v } });
                      if (patch) onUpdate(patch, "Texture UV");
                    },
                  })}
                  {renderNumberRow({
                    label: t("materialsPanel.texture.rotation"),
                    value: tx.rotation,
                    rule: "finite",
                    onCommit: (v) => {
                      const patch = updateTexturePatch(m, i, { rotation: v });
                      if (patch) onUpdate(patch, "Texture UV");
                    },
                  })}
                  {renderNumberRow({
                    label: t("materialsPanel.texture.blend"),
                    value: tx.blend ?? 1,
                    rule: "unit",
                    onCommit: (v) => {
                      const patch = updateTexturePatch(m, i, { blend: v });
                      if (patch) onUpdate(patch, "Texture blend");
                    },
                  })}
                </div>
              )}
            </div>
          );
        })
      )}
    </>
  );
}
