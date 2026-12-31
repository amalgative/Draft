import { useEffect, useState, type RefObject } from "react";
import { Raycaster, Vector2, type Object3D } from "three";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import {
  GROUND_SURFACE_STYLES,
  getLightingState,
  subscribeLightingState,
  updateLightingState,
  type GroundSurfaceStyle,
} from "../../engine/render3d/lightingRig";
import { getActiveRender3DScene } from "../../engine/render3d/renderCapture";
import { makePresetMaterial, type MaterialPresetName } from "../../engine/render3d/pbrMaterials";
import { findHitSolidEntity, probeSurfaceMetrics } from "../../engine/render3d/surfaceProbe";
import { Select } from "../common/Select";

const GROUND_LABEL_KEYS: Readonly<Record<GroundSurfaceStyle, StringKey>> = {
  shadow: "render.ground.shadow",
  grass: "render.ground.grass",
  plaza: "render.ground.plaza",
  gravel: "render.ground.gravel",
  waterfront: "render.ground.waterfront",
  studio: "render.ground.studio",
};

const OUTDOOR_GROUNDS: ReadonlySet<GroundSurfaceStyle> = new Set([
  "grass",
  "plaza",
  "gravel",
  "waterfront",
]);

const PAINT_PRESETS: readonly MaterialPresetName[] = [
  "Brick",
  "Concrete",
  "OakWood",
  "Glass",
  "BrushedSteel",
];

type PickMode3D = "none" | "probe" | "focus" | "paint";

function isExcludedObject(obj: Object3D, excluded?: ReadonlySet<Object3D>): boolean {
  let cur: Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return true;
    if (excluded?.has(cur)) return true;
    cur = cur.parent;
  }
  return false;
}

/**
 * Compact 1-click Render Studio site-ground selector (`Shadow` / `Grass` /
 * `Plaza` / `Gravel` / `Waterfront` / `Studio`), Clean 3D presentation toggle,
 * direct 3D click tools (`Pick Probe`, `Pick Focus`, `Paint 3D`), and live
 * photometry & UTCI microclimate probe readout.
 */
export function RenderSiteGroundBar({
  drawing,
  vpWrapRef,
  paneId,
}: {
  drawing?: Drawing;
  vpWrapRef?: RefObject<HTMLDivElement | null>;
  paneId?: string;
}) {
  useLanguage();
  const [rig, setRig] = useState(() => getLightingState());
  const [probeOpen, setProbeOpen] = useState(false);
  const [probePoint, setProbePoint] = useState<{ x: number; y: number; z: number }>({
    x: 0,
    y: 0,
    z: 0,
  });
  const [pickMode, setPickMode] = useState<PickMode3D>("none");
  const [paintPreset, setPaintPreset] = useState<MaterialPresetName>("Brick");
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => subscribeLightingState(() => setRig(getLightingState())), []);

  useEffect(() => {
    if (pickMode === "none") return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setPickMode("none");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickMode]);

  useEffect(() => {
    const wrap = vpWrapRef?.current;
    if (pickMode === "none" || !wrap) return;

    const prevCursor = wrap.style.cursor;
    wrap.style.cursor = "crosshair";

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const canvas = wrap.querySelector("canvas");
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) {
        return;
      }

      const handle = getActiveRender3DScene(paneId) ?? getActiveRender3DScene();
      if (!handle) return;

      e.preventDefault();
      e.stopPropagation();

      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      const raycaster = new Raycaster();
      raycaster.setFromCamera(new Vector2(nx, ny), handle.camera);
      const hits = raycaster.intersectObjects(handle.scene.children, true);
      const hit = hits.find((h) => !isExcludedObject(h.object, handle.excludeObjects));
      if (!hit) {
        setStatusNote(t("render.noSurfaceHit"));
        return;
      }

      const pt = { x: hit.point.x, y: hit.point.y, z: hit.point.z };
      if (pickMode === "probe") {
        setProbePoint(pt);
        setProbeOpen(true);
        setStatusNote(null);
        setPickMode("none");
      } else if (pickMode === "focus") {
        const dist = Math.max(1, hit.distance);
        updateLightingState({
          dofFocusDistanceWorld: dist,
          dofAperture: rig.dofAperture > 0 ? rig.dofAperture : 0.35,
        });
        setStatusNote(`${t("render.focusSet")} ${Math.round(dist)}`);
        setPickMode("none");
      } else if (pickMode === "paint" && drawing) {
        const solid = findHitSolidEntity(drawing.modelSpace().all(), pt, 450);
        if (!solid) {
          setStatusNote(t("render.noSurfaceHit"));
          return;
        }
        const matId = `paint3d:${paintPreset}`;
        if (!drawing.material(matId)) {
          drawing.setMaterial(makePresetMaterial(paintPreset, matId));
        }
        historyFor(drawing).execute(
          new ModifyEntitiesCommand(
            drawing,
            [solid],
            [{ ...solid, material: matId }],
            t("render.paint3d"),
          ),
        );
        setStatusNote(`${t("render.painted")} ${paintPreset}`);
      }
    };

    wrap.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      wrap.style.cursor = prevCursor;
      wrap.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [pickMode, paintPreset, vpWrapRef, paneId, drawing, rig.dofAperture]);

  const activeGround: GroundSurfaceStyle = rig.groundStyle ?? "shadow";
  const clean3dOn = Boolean(rig.clean3dPresentation);
  const probe = probeOpen
    ? probeSurfaceMetrics(
        probePoint,
        rig,
        drawing ? { entities: drawing.modelSpace().all() } : undefined,
      )
    : null;

  const pillStyle = (active: boolean): React.CSSProperties => ({
    padding: "2px 7px",
    borderRadius: 4,
    border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
    background: active
      ? "color-mix(in srgb, var(--accent) 18%, transparent)"
      : "var(--bg)",
    color: active ? "var(--accent)" : "var(--text)",
    cursor: "pointer",
    fontSize: 10.5,
  });

  return (
    <div
      data-testid="render-site-ground-bar"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 10px",
        borderTop: "1px solid var(--border)",
        background: "var(--bg-panel)",
        fontSize: 10.5,
        flexWrap: "wrap",
      }}
    >
      <span style={{ color: "var(--text-dim)", fontWeight: 600, marginRight: 2 }}>
        {t("render.ground.label")}
      </span>
      {GROUND_SURFACE_STYLES.map((style) => {
        const active = activeGround === style;
        return (
          <button
            key={style}
            type="button"
            data-testid={`render-ground-${style}`}
            onClick={() => {
              const outdoor = OUTDOOR_GROUNDS.has(style);
              updateLightingState({
                groundStyle: style,
                groundPlane: style !== "shadow" ? true : rig.groundPlane,
                ...(outdoor ? { backdropMode: "sky", clean3dPresentation: true } : {}),
              });
            }}
            style={pillStyle(active)}
          >
            {t(GROUND_LABEL_KEYS[style])}
          </button>
        );
      })}
      <button
        type="button"
        data-testid="render-clean3d-toggle"
        onClick={() => updateLightingState({ clean3dPresentation: !clean3dOn })}
        style={pillStyle(clean3dOn)}
      >
        {t("render.clean3d")}
      </button>
      <button
        type="button"
        data-testid="render-pick-probe"
        onClick={() => setPickMode((m) => (m === "probe" ? "none" : "probe"))}
        style={pillStyle(pickMode === "probe")}
      >
        {t("render.pickProbe")}
      </button>
      <button
        type="button"
        data-testid="render-pick-focus"
        onClick={() => setPickMode((m) => (m === "focus" ? "none" : "focus"))}
        style={pillStyle(pickMode === "focus")}
      >
        {t("render.pickFocus")}
      </button>
      <button
        type="button"
        data-testid="render-paint-3d"
        onClick={() => setPickMode((m) => (m === "paint" ? "none" : "paint"))}
        style={pillStyle(pickMode === "paint")}
      >
        {t("render.paint3d")}
      </button>
      {pickMode === "paint" && (
        <Select
          ariaLabel={t("render.paint3d")}
          value={paintPreset}
          onChange={(v) => setPaintPreset(v as MaterialPresetName)}
          options={PAINT_PRESETS.map((p) => ({ value: p, label: p }))}
        />
      )}
      <span style={{ flex: 1 }} />
      {statusNote && (
        <span data-testid="render-pick-status" style={{ color: "var(--accent)" }}>
          {statusNote}
        </span>
      )}
      <button
        type="button"
        data-testid="render-probe-toggle"
        onClick={() => setProbeOpen((v) => !v)}
        style={pillStyle(probeOpen)}
      >
        {t("probe3d.toggle")}
      </button>
      {probe && (
        <span
          data-testid="render-probe-readout"
          style={{ color: "var(--text-dim)", fontVariantNumeric: "tabular-nums" }}
        >
          {`${probe.illuminanceLux} lx (${probe.inShadow ? t("probe3d.shaded") : t("probe3d.sunlit")}) · DF ${probe.daylightFactorPct.toFixed(1)}% · UTCI ${probe.utciTempC.toFixed(1)}°C (${probe.comfortBand}) · Sun ${probe.solarAltitudeDeg.toFixed(0)}°`}
        </span>
      )}
    </div>
  );
}
