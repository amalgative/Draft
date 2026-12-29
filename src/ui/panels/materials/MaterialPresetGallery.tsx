import { useState } from "react";
import { t } from "../../../i18n/t";
import { useLanguage } from "../../../i18n/useLanguage";
import type { StringKey } from "../../../i18n/catalog";
import type { Material } from "../../../engine/scene/material";
import {
  makePresetMaterial,
  MATERIAL_PRESET_NAMES,
  type MaterialPresetName,
} from "../../../engine/render3d/pbrMaterials";
import type { LibraryMaterialEntry } from "../../../io/materialLibrary";
import { MaterialPreviewBall } from "./MaterialPreviewBall";

type PresetCategory = "all" | "wood" | "stone" | "metal" | "glass" | "finish";

const CATEGORY_ORDER: readonly PresetCategory[] = [
  "all",
  "wood",
  "stone",
  "metal",
  "glass",
  "finish",
];

const CATEGORY_KEYS: Record<PresetCategory, StringKey> = {
  all: "materialsPanel.presets.cat.all",
  wood: "materialsPanel.presets.cat.wood",
  stone: "materialsPanel.presets.cat.stone",
  metal: "materialsPanel.presets.cat.metal",
  glass: "materialsPanel.presets.cat.glass",
  finish: "materialsPanel.presets.cat.finish",
};

const PRESET_CATEGORY: Record<MaterialPresetName, Exclude<PresetCategory, "all">> = {
  OakWood: "wood",
  WalnutWood: "wood",
  Concrete: "stone",
  Brick: "stone",
  Marble: "stone",
  Limestone: "stone",
  Granite: "stone",
  Terrazzo: "stone",
  Asphalt: "stone",
  Slate: "stone",
  BrushedSteel: "metal",
  Copper: "metal",
  BlackSteel: "metal",
  Brass: "metal",
  Glass: "glass",
  FrostedGlass: "glass",
  Checker: "finish",
  CeramicTile: "finish",
  Fabric: "finish",
  Plaster: "finish",
};

const PRESET_PREVIEW_CACHE = new Map<MaterialPresetName, Material>();

function getPresetPreviewMaterial(name: MaterialPresetName): Material {
  let cached = PRESET_PREVIEW_CACHE.get(name);
  if (!cached) {
    cached = makePresetMaterial(name, "preset:" + name);
    PRESET_PREVIEW_CACHE.set(name, cached);
  }
  return cached;
}

export function MaterialPresetGallery({
  onPickPreset,
  libraryItems,
  onPickLibrary,
  compact = false,
}: {
  onPickPreset: (name: MaterialPresetName) => void;
  libraryItems?: readonly LibraryMaterialEntry[];
  onPickLibrary?: (entry: LibraryMaterialEntry) => void;
  compact?: boolean;
}) {
  useLanguage();
  const [category, setCategory] = useState<PresetCategory>("all");

  const visible =
    category === "all"
      ? MATERIAL_PRESET_NAMES
      : MATERIAL_PRESET_NAMES.filter((name) => PRESET_CATEGORY[name] === category);

  const ballSize = compact ? 24 : 28;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 3 }}>
        {CATEGORY_ORDER.map((cat) => {
          const active = cat === category;
          return (
            <button
              key={cat}
              type="button"
              data-testid={"material-preset-cat-" + cat}
              aria-pressed={active}
              onClick={() => setCategory(cat)}
              style={{
                padding: "2px 6px",
                fontSize: 10,
                borderRadius: 3,
                border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                background: active
                  ? "color-mix(in srgb, var(--accent) 16%, transparent)"
                  : "var(--bg)",
                color: active ? "var(--accent)" : "var(--text-dim)",
                cursor: "pointer",
              }}
            >
              {t(CATEGORY_KEYS[cat])}
            </button>
          );
        })}
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: compact
            ? "repeat(auto-fill, minmax(60px, 1fr))"
            : "repeat(auto-fill, minmax(64px, 1fr))",
          gap: 4,
        }}
      >
        {visible.map((name) => (
          <button
            key={name}
            type="button"
            data-testid={"material-preset-swatch-" + name}
            title={name}
            onClick={() => onPickPreset(name)}
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 3,
              padding: "5px 3px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text)",
              cursor: "pointer",
              minWidth: 0,
            }}
          >
            <MaterialPreviewBall material={getPresetPreviewMaterial(name)} size={ballSize} />
            <span
              style={{
                fontSize: 9.5,
                lineHeight: 1.15,
                maxWidth: "100%",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {name}
            </span>
          </button>
        ))}
      </div>

      {libraryItems && libraryItems.length > 0 && onPickLibrary && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 4,
            borderTop: "1px solid var(--border)",
            paddingTop: 6,
          }}
        >
          <span
            style={{
              fontSize: 9.5,
              fontWeight: 700,
              textTransform: "uppercase",
              color: "var(--text-dim)",
            }}
          >
            {t("materialsPanel.presets.savedHeading")}
          </span>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(64px, 1fr))",
              gap: 4,
            }}
          >
            {libraryItems.map((entry) => (
              <button
                key={entry.path}
                type="button"
                title={entry.name}
                onClick={() => onPickLibrary(entry)}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 3,
                  padding: "5px 3px",
                  borderRadius: 4,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  color: "var(--text)",
                  cursor: "pointer",
                  minWidth: 0,
                }}
              >
                <MaterialPreviewBall material={entry.material} size={ballSize} />
                <span
                  style={{
                    fontSize: 9.5,
                    lineHeight: 1.15,
                    maxWidth: "100%",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {entry.name}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
