/**
 * Floating BIM Placement Options Bar — appears at the top of the viewport whenever a BIM
 * authoring tool (`WALL`, `DOOR`, `WINDOW`, `OPENING`, `COLUMN`, `BEAM`, `FLOOR`, `ROOF`)
 * is active, providing interactive architectural BIM placement ergonomics.
 */

import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { bus } from "../../ipc/bus";
import { getBimState, subscribeBimState } from "../state/bimDocumentStore";
import {
  cyclePlacementFlip,
  getPlacementOptions,
  subscribePlacementOptions,
  updatePlacementOptions,
  type BimPlacementTool,
} from "../state/placementOptions";
import { WALL_ALIGNMENTS, type WallAlignment } from "../element/wallType";
import { allFamiliesForModel } from "../element/family";

const TOOL_LABEL_KEYS: Readonly<Record<BimPlacementTool, StringKey>> = {
  wall: "bim.placement.tool.wall",
  door: "bim.placement.tool.door",
  window: "bim.placement.tool.window",
  opening: "bim.placement.tool.opening",
  column: "bim.placement.tool.column",
  beam: "bim.placement.tool.beam",
  floor: "bim.placement.tool.floor",
  roof: "bim.placement.tool.roof",
  ceiling: "bim.placement.tool.ceiling",
  stair: "bim.placement.tool.stair",
  ramp: "bim.placement.tool.ramp",
  railing: "bim.placement.tool.railing",
  curtainWall: "bim.placement.tool.curtainWall",
  component: "bim.placement.tool.component",
};

const ALIGNMENT_LABELS: Readonly<Record<WallAlignment, StringKey>> = {
  wallCentre: "bim.placement.align.wallCentre",
  coreCentre: "bim.placement.align.coreCentre",
  finishFaceExterior: "bim.placement.align.finishExt",
  finishFaceInterior: "bim.placement.align.finishInt",
  coreFaceExterior: "bim.placement.align.coreExt",
  coreFaceInterior: "bim.placement.align.coreInt",
};

export function BimPlacementBar({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [opts, setOpts] = useState(getPlacementOptions);
  const [, setTick] = useState(0);

  useEffect(() => {
    const u1 = subscribePlacementOptions(() => setOpts({ ...getPlacementOptions() }));
    const u2 = subscribeBimState(drawing, () => setTick((n) => n + 1));
    return () => {
      u1();
      u2();
    };
  }, [drawing]);

  if (!opts.activeTool) return null;
  const state = getBimState(drawing);
  if (!state) return null;

  const model = state.model;
  const types = model.types().filter((ty) => ty.category === opts.activeTool);
  const levels = model.levels().slice().sort((a, b) => a.elevation - b.elevation);
  const isWall = opts.activeTool === "wall";
  const isOpening =
    opts.activeTool === "door" || opts.activeTool === "window" || opts.activeTool === "opening";
  const isSlab =
    opts.activeTool === "floor" || opts.activeTool === "roof" || opts.activeTool === "ceiling";
  const isRoof = opts.activeTool === "roof";
  const isStair = opts.activeTool === "stair";
  const isCurtain = opts.activeTool === "curtainWall";
  const isComponent = opts.activeTool === "component";
  const allFamilies = isComponent ? allFamiliesForModel(model) : [];

  return (
    <div
      data-testid="bim-placement-bar"
      role="toolbar"
      aria-label={t("bim.placement.aria")}
      style={{
        position: "fixed",
        top: 90,
        left: "50%",
        transform: "translateX(-50%)",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 8,
        padding: "5px 10px",
        background: "var(--bg-panel)",
        border: "1px solid var(--accent)",
        borderRadius: 6,
        boxShadow: "0 4px 16px rgba(0,0,0,0.28)",
        fontSize: 11,
        color: "var(--text)",
        maxWidth: "calc(100% - 24px)",
        pointerEvents: "auto",
      }}
    >
      <span
        style={{
          fontWeight: 700,
          color: "var(--accent)",
          textTransform: "uppercase",
          letterSpacing: "0.04em",
          fontSize: 10,
        }}
      >
        {t(TOOL_LABEL_KEYS[opts.activeTool])}
      </span>

      <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.type")}</span>
        <select
          data-testid="bim-placement-type"
          value={opts.typeId}
          onChange={(e) => {
            const nextId = e.target.value;
            const ty = model.type(nextId);
            updatePlacementOptions({
              typeId: nextId,
              ...(typeof ty?.values.width === "number" ? { widthMm: ty.values.width } : {}),
              ...(typeof ty?.values.height === "number"
                ? isOpening
                  ? { openingHeightMm: ty.values.height }
                  : { heightMm: ty.values.height }
                : {}),
              ...(typeof ty?.values.sillHeight === "number"
                ? { sillHeightMm: ty.values.sillHeight }
                : {}),
            });
          }}
          style={{
            background: "var(--bg)",
            color: "var(--text)",
            border: "1px solid var(--border)",
            borderRadius: 3,
            padding: "2px 4px",
            fontSize: 11,
            maxWidth: 160,
          }}
        >
          {types.map((ty) => (
            <option key={ty.id} value={ty.id}>
              {ty.name}
            </option>
          ))}
        </select>
      </label>

      <button
        type="button"
        data-testid="bim-placement-edit-types"
        onClick={() =>
          bus.emit("dialog:bimAssembly", {
            category: opts.activeTool ?? "wall",
            typeId: opts.typeId,
          })
        }
        style={{
          padding: "2px 6px",
          fontSize: 10.5,
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: "var(--bg)",
          color: "var(--text)",
          cursor: "pointer",
        }}
      >
        {t("bim.placement.editTypes")}
      </button>

      {!isOpening && levels.length > 0 && (
        <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.level")}</span>
          <select
            data-testid="bim-placement-level"
            value={opts.levelId}
            onChange={(e) => updatePlacementOptions({ levelId: e.target.value })}
            style={{
              background: "var(--bg)",
              color: "var(--text)",
              border: "1px solid var(--border)",
              borderRadius: 3,
              padding: "2px 4px",
              fontSize: 11,
            }}
          >
            {levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {isWall && (
        <>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.height")}</span>
            <input
              type="number"
              data-testid="bim-placement-height"
              min={100}
              step={100}
              value={opts.heightMm}
              onChange={(e) =>
                updatePlacementOptions({ heightMm: Math.max(100, Number(e.target.value) || 3000) })
              }
              style={{
                width: 62,
                background: "var(--bg)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: 3,
                padding: "2px 4px",
                fontSize: 11,
              }}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.locationLine")}</span>
            <select
              data-testid="bim-placement-alignment"
              value={opts.alignment}
              onChange={(e) => updatePlacementOptions({ alignment: e.target.value as WallAlignment })}
              style={{
                background: "var(--bg)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: 3,
                padding: "2px 4px",
                fontSize: 11,
              }}
            >
              {WALL_ALIGNMENTS.map((al) => (
                <option key={al} value={al}>
                  {t(ALIGNMENT_LABELS[al])}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.offset")}</span>
            <input
              type="number"
              data-testid="bim-placement-offset"
              step={50}
              value={opts.offsetMm}
              onChange={(e) => updatePlacementOptions({ offsetMm: Number(e.target.value) || 0 })}
              style={{
                width: 54,
                background: "var(--bg)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: 3,
                padding: "2px 4px",
                fontSize: 11,
              }}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 3, cursor: "pointer" }}>
            <input
              type="checkbox"
              data-testid="bim-placement-chain"
              checked={opts.chain}
              onChange={(e) => updatePlacementOptions({ chain: e.target.checked })}
            />
            <span>{t("bim.placement.chain")}</span>
          </label>
        </>
      )}

      {isOpening && (
        <>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.width")}</span>
            <input
              type="number"
              data-testid="bim-placement-width"
              min={200}
              step={50}
              value={opts.widthMm}
              onChange={(e) =>
                updatePlacementOptions({ widthMm: Math.max(200, Number(e.target.value) || 900) })
              }
              style={{
                width: 56,
                background: "var(--bg)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: 3,
                padding: "2px 4px",
                fontSize: 11,
              }}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.height")}</span>
            <input
              type="number"
              data-testid="bim-placement-opening-height"
              min={300}
              step={50}
              value={opts.openingHeightMm}
              onChange={(e) =>
                updatePlacementOptions({
                  openingHeightMm: Math.max(300, Number(e.target.value) || 2100),
                })
              }
              style={{
                width: 56,
                background: "var(--bg)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: 3,
                padding: "2px 4px",
                fontSize: 11,
              }}
            />
          </label>
          {opts.activeTool !== "door" && (
            <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.sill")}</span>
              <input
                type="number"
                data-testid="bim-placement-sill"
                min={0}
                step={50}
                value={opts.sillHeightMm}
                onChange={(e) =>
                  updatePlacementOptions({
                    sillHeightMm: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                style={{
                  width: 54,
                  background: "var(--bg)",
                  color: "var(--text)",
                  border: "1px solid var(--border)",
                  borderRadius: 3,
                  padding: "2px 4px",
                  fontSize: 11,
                }}
              />
            </label>
          )}
          <button
            type="button"
            data-testid="bim-placement-flip"
            onClick={() => cyclePlacementFlip()}
            title={t("bim.placement.flipHint")}
            style={{
              padding: "2px 7px",
              fontSize: 10.5,
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text)",
              cursor: "pointer",
            }}
          >
            {t("bim.placement.flip")}
          </button>
        </>
      )}

      {isSlab && (
        <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.boundaryMode")}</span>
          <select
            data-testid="bim-placement-boundary-mode"
            value={opts.slabBoundaryMode}
            onChange={(e) =>
              updatePlacementOptions({ slabBoundaryMode: e.target.value as "sketch" | "pickWalls" })
            }
            style={{
              background: "var(--bg)",
              color: "var(--text)",
              border: "1px solid var(--border)",
              borderRadius: 3,
              padding: "2px 4px",
              fontSize: 11,
            }}
          >
            <option value="sketch">{t("bim.placement.boundarySketch")}</option>
            <option value="pickWalls">{t("bim.placement.boundaryPickWalls")}</option>
          </select>
        </label>
      )}

      {isRoof && (
        <>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.roofSlope")}</span>
            <input
              type="number"
              min={0}
              max={60}
              step={5}
              value={opts.roofSlopeDeg}
              onChange={(e) =>
                updatePlacementOptions({ roofSlopeDeg: Math.max(0, Number(e.target.value) || 0) })
              }
              style={{
                width: 48,
                background: "var(--bg)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: 3,
                padding: "2px 4px",
                fontSize: 11,
              }}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.roofOverhang")}</span>
            <input
              type="number"
              min={0}
              max={2000}
              step={50}
              value={opts.roofOverhangMm}
              onChange={(e) =>
                updatePlacementOptions({ roofOverhangMm: Math.max(0, Number(e.target.value) || 0) })
              }
              style={{
                width: 54,
                background: "var(--bg)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: 3,
                padding: "2px 4px",
                fontSize: 11,
              }}
            />
          </label>
        </>
      )}

      {isStair && (
        <>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.width")}</span>
            <input
              type="number"
              min={700}
              step={50}
              value={opts.stairWidthMm}
              onChange={(e) =>
                updatePlacementOptions({ stairWidthMm: Math.max(700, Number(e.target.value) || 1100) })
              }
              style={{ width: 56, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 3, padding: "2px 4px", fontSize: 11 }}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.tread")}</span>
            <input
              type="number"
              min={220}
              step={10}
              value={opts.stairTreadMm}
              onChange={(e) =>
                updatePlacementOptions({ stairTreadMm: Math.max(220, Number(e.target.value) || 280) })
              }
              style={{ width: 50, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 3, padding: "2px 4px", fontSize: 11 }}
            />
          </label>
        </>
      )}

      {isCurtain && (
        <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.curtainSpacing")}</span>
          <input
            type="number"
            min={300}
            step={100}
            value={opts.curtainSpacingMm}
            onChange={(e) =>
              updatePlacementOptions({ curtainSpacingMm: Math.max(300, Number(e.target.value) || 1500) })
            }
            style={{ width: 58, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 3, padding: "2px 4px", fontSize: 11 }}
          />
        </label>
      )}

      {isComponent && (
        <>
          <select
            data-testid="bim-placement-family"
            value={opts.componentFamilyId}
            onChange={(e) => updatePlacementOptions({ componentFamilyId: e.target.value })}
            style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 3, padding: "2px 4px", fontSize: 11, maxWidth: 160 }}
          >
            {allFamilies.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            data-testid="bim-placement-rotate"
            onClick={() => cyclePlacementFlip()}
            style={{ padding: "2px 7px", fontSize: 10.5, borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", cursor: "pointer" }}
          >
            {t("bim.placement.rotate90", { deg: String(opts.componentRotationDeg) })}
          </button>
        </>
      )}
    </div>
  );
}
