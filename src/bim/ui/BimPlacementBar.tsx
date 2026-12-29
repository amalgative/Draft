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
import { Select } from "../../ui/common/Select";
import { unitsOf } from "../../state/documents";
import { useSettingsStore } from "../../state/settingsStore";
import {
  displayNumberToMm,
  isImperialUnit,
  mmToDisplayNumber,
  replaceUnitParen,
  type BimDisplayUnit,
} from "../../commands/file/newBimOptions";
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

function PlacementLengthInput({
  valueMm,
  unit,
  minMm,
  maxMm,
  step,
  fallbackMm,
  width = 62,
  testId,
  onCommitMm,
}: {
  valueMm: number;
  unit: BimDisplayUnit;
  minMm: number;
  maxMm?: number;
  step: number;
  fallbackMm: number;
  width?: number;
  testId?: string;
  onCommitMm: (nextMm: number) => void;
}) {
  const displayVal = mmToDisplayNumber(valueMm, unit);
  const [draft, setDraft] = useState(() => String(displayVal));

  useEffect(() => {
    setDraft((prev) => {
      const parsed = Number(prev.trim());
      if (prev.trim() !== "" && Number.isFinite(parsed) && parsed === displayVal) return prev;
      return String(displayVal);
    });
  }, [displayVal, unit]);

  const minDisplay = mmToDisplayNumber(minMm, unit);
  const maxDisplay = maxMm !== undefined ? mmToDisplayNumber(maxMm, unit) : undefined;

  return (
    <input
      type="number"
      data-testid={testId}
      min={minDisplay}
      max={maxDisplay}
      step={step}
      value={draft}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === "") return;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) return;
        const rawMm = displayNumberToMm(parsed, unit);
        const clamped = Math.max(minMm, maxMm !== undefined ? Math.min(maxMm, rawMm) : rawMm);
        onCommitMm(clamped);
      }}
      onBlur={() => {
        const parsed = Number(draft.trim());
        if (draft.trim() === "" || !Number.isFinite(parsed)) {
          setDraft(String(mmToDisplayNumber(valueMm, unit)));
          return;
        }
        const rawMm = displayNumberToMm(parsed, unit);
        const clamped = Math.max(minMm, maxMm !== undefined ? Math.min(maxMm, rawMm) : rawMm);
        if (clamped !== rawMm) {
          onCommitMm(clamped);
          setDraft(String(mmToDisplayNumber(clamped, unit)));
        } else if (clamped < minMm) {
          onCommitMm(fallbackMm);
          setDraft(String(mmToDisplayNumber(fallbackMm, unit)));
        }
      }}
      style={{
        width,
        background: "var(--bg)",
        color: "var(--text)",
        border: "1px solid var(--border)",
        borderRadius: 3,
        padding: "2px 4px",
        fontSize: 11,
      }}
    />
  );
}

export function BimPlacementBar({ drawing }: { drawing: Drawing }) {
  useLanguage();
  useSettingsStore((s) => s.units.baseUnit);
  const [opts, setOpts] = useState(getPlacementOptions);
  const [, setTick] = useState(0);

  useEffect(() => {
    const u1 = subscribePlacementOptions(() => setOpts({ ...getPlacementOptions() }));
    const u2 = subscribeBimState(drawing, () => setTick((n) => n + 1));
    const u3 = drawing.subscribe(() => setTick((n) => n + 1));
    return () => {
      u1();
      u2();
      u3();
    };
  }, [drawing]);

  useEffect(() => {
    if (
      opts.activeTool !== "door" &&
      opts.activeTool !== "window" &&
      opts.activeTool !== "opening" &&
      opts.activeTool !== "component"
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (
        el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.tagName === "BUTTON" ||
          el.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      cyclePlacementFlip();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [opts.activeTool]);

  if (!opts.activeTool) return null;
  const state = getBimState(drawing);
  if (!state) return null;

  const model = state.model;
  const imperial = isImperialUnit(unitsOf(drawing).baseUnit);
  const largeUnit: BimDisplayUnit = imperial ? "ft" : "mm";
  const smallUnit: BimDisplayUnit = imperial ? "in" : "mm";
  const flipCue = opts.flipHand && opts.flipFacing ? " ↔↕" : opts.flipHand ? " ↔" : opts.flipFacing ? " ↕" : "";
  const isFlipped = opts.flipHand || opts.flipFacing;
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
        <span data-testid="bim-placement-type" style={{ minWidth: 120, maxWidth: 185 }}>
          <Select
            ariaLabel={t("bim.placement.type")}
            value={opts.typeId}
            options={types.map((ty) => ({ value: ty.id, label: ty.name }))}
            onChange={(nextId) => {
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
          />
        </span>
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
          <span data-testid="bim-placement-level" style={{ minWidth: 96 }}>
            <Select
              ariaLabel={t("bim.placement.level")}
              value={opts.levelId}
              options={levels.map((l) => ({ value: l.id, label: l.name }))}
              onChange={(next) => updatePlacementOptions({ levelId: next })}
            />
          </span>
        </label>
      )}

      {isWall && (
        <>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{replaceUnitParen(t("bim.placement.height"), largeUnit)}</span>
            <PlacementLengthInput
              testId="bim-placement-height"
              valueMm={opts.heightMm}
              unit={largeUnit}
              minMm={100}
              step={imperial ? 0.5 : 100}
              fallbackMm={3000}
              width={62}
              onCommitMm={(heightMm) => updatePlacementOptions({ heightMm })}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.locationLine")}</span>
            <span data-testid="bim-placement-alignment" style={{ minWidth: 130 }}>
              <Select
                ariaLabel={t("bim.placement.locationLine")}
                value={opts.alignment}
                options={WALL_ALIGNMENTS.map((al) => ({ value: al, label: t(ALIGNMENT_LABELS[al]) }))}
                onChange={(next) => updatePlacementOptions({ alignment: next as WallAlignment })}
              />
            </span>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{`${t("bim.placement.offset")} (${smallUnit})`}</span>
            <PlacementLengthInput
              testId="bim-placement-offset"
              valueMm={opts.offsetMm}
              unit={smallUnit}
              minMm={-100000}
              step={imperial ? 1 : 50}
              fallbackMm={0}
              width={54}
              onCommitMm={(offsetMm) => updatePlacementOptions({ offsetMm })}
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
            <span style={{ color: "var(--text-dim)" }}>{replaceUnitParen(t("bim.placement.width"), smallUnit)}</span>
            <PlacementLengthInput
              testId="bim-placement-width"
              valueMm={opts.widthMm}
              unit={smallUnit}
              minMm={200}
              step={imperial ? 1 : 50}
              fallbackMm={900}
              width={56}
              onCommitMm={(widthMm) => updatePlacementOptions({ widthMm })}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{replaceUnitParen(t("bim.placement.height"), smallUnit)}</span>
            <PlacementLengthInput
              testId="bim-placement-opening-height"
              valueMm={opts.openingHeightMm}
              unit={smallUnit}
              minMm={300}
              step={imperial ? 1 : 50}
              fallbackMm={2100}
              width={56}
              onCommitMm={(openingHeightMm) => updatePlacementOptions({ openingHeightMm })}
            />
          </label>
          {opts.activeTool !== "door" && (
            <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ color: "var(--text-dim)" }}>{replaceUnitParen(t("bim.placement.sill"), smallUnit)}</span>
              <PlacementLengthInput
                testId="bim-placement-sill"
                valueMm={opts.sillHeightMm}
                unit={smallUnit}
                minMm={0}
                step={imperial ? 1 : 50}
                fallbackMm={0}
                width={54}
                onCommitMm={(sillHeightMm) => updatePlacementOptions({ sillHeightMm })}
              />
            </label>
          )}
          <button
            type="button"
            data-testid="bim-placement-flip"
            data-flip-state={[opts.flipHand ? "1" : "0", opts.flipFacing ? "1" : "0"].join("")}
            onClick={() => cyclePlacementFlip()}
            title={t("bim.placement.flipHint")}
            style={{
              padding: "2px 7px",
              fontSize: 10.5,
              borderRadius: 3,
              border: `1px solid ${isFlipped ? "var(--accent)" : "var(--border)"}`,
              background: "var(--bg)",
              color: isFlipped ? "var(--accent)" : "var(--text)",
              cursor: "pointer",
            }}
          >
            {`${t("bim.placement.flip")}${flipCue}`}
          </button>
        </>
      )}

      {isSlab && (
        <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("bim.placement.boundaryMode")}</span>
          <span data-testid="bim-placement-boundary-mode" style={{ minWidth: 110 }}>
            <Select
              ariaLabel={t("bim.placement.boundaryMode")}
              value={opts.slabBoundaryMode}
              options={[
                { value: "sketch", label: t("bim.placement.boundarySketch") },
                { value: "pickWalls", label: t("bim.placement.boundaryPickWalls") },
              ]}
              onChange={(next) =>
                updatePlacementOptions({ slabBoundaryMode: next as "sketch" | "pickWalls" })
              }
            />
          </span>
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
            <span style={{ color: "var(--text-dim)" }}>{replaceUnitParen(t("bim.placement.roofOverhang"), smallUnit)}</span>
            <PlacementLengthInput
              testId="bim-placement-roof-overhang"
              valueMm={opts.roofOverhangMm}
              unit={smallUnit}
              minMm={0}
              maxMm={2000}
              step={imperial ? 2 : 50}
              fallbackMm={0}
              width={54}
              onCommitMm={(roofOverhangMm) => updatePlacementOptions({ roofOverhangMm })}
            />
          </label>
        </>
      )}

      {isStair && (
        <>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{replaceUnitParen(t("bim.placement.width"), smallUnit)}</span>
            <PlacementLengthInput
              testId="bim-placement-stair-width"
              valueMm={opts.stairWidthMm}
              unit={smallUnit}
              minMm={700}
              step={imperial ? 1 : 50}
              fallbackMm={1100}
              width={56}
              onCommitMm={(stairWidthMm) => updatePlacementOptions({ stairWidthMm })}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ color: "var(--text-dim)" }}>{replaceUnitParen(t("bim.placement.tread"), smallUnit)}</span>
            <PlacementLengthInput
              testId="bim-placement-stair-tread"
              valueMm={opts.stairTreadMm}
              unit={smallUnit}
              minMm={220}
              step={imperial ? 0.5 : 10}
              fallbackMm={280}
              width={50}
              onCommitMm={(stairTreadMm) => updatePlacementOptions({ stairTreadMm })}
            />
          </label>
        </>
      )}

      {isCurtain && (
        <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ color: "var(--text-dim)" }}>{replaceUnitParen(t("bim.placement.curtainSpacing"), largeUnit)}</span>
          <PlacementLengthInput
            testId="bim-placement-curtain-spacing"
            valueMm={opts.curtainSpacingMm}
            unit={largeUnit}
            minMm={300}
            step={imperial ? 0.5 : 100}
            fallbackMm={1500}
            width={58}
            onCommitMm={(curtainSpacingMm) => updatePlacementOptions({ curtainSpacingMm })}
          />
        </label>
      )}

      {isComponent && (
        <>
          <span data-testid="bim-placement-family" style={{ minWidth: 110, maxWidth: 165 }}>
            <Select
              ariaLabel={t("bim.placement.tool.component")}
              value={opts.componentFamilyId}
              options={allFamilies.map((f) => ({ value: f.id, label: f.name }))}
              onChange={(next) => updatePlacementOptions({ componentFamilyId: next })}
            />
          </span>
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
