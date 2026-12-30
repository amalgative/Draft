/**
 * Dedicated full-canvas **Render Studio** viewport (Track 2C).
 *
 * Replaces the default 2D drawing canvas when the user switches to the `Render`
 * workspace mode (`pane:mode: "render"`). Hosts the live `<View3D />` PBR canvas
 * flanked by collapsible **Camera Bookmarks / Sun & Environment** and **Materials**
 * rails, with top-bar Lighting Look pills, Visual Style, Resolution, and PNG capture.
 */

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import type { Entity } from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";
import { AddMaterialCommand, UpdateMaterialCommand } from "../../engine/commands/materialCommands";
import type { Material as DrawingMaterial } from "../../engine/scene/material";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import {
  addSceneLight,
  applyEnvironmentLook,
  applyLightingPreset,
  BACKDROP_MODES,
  COMPOSITION_GUIDES,
  ENVIRONMENT_LOOK_PRESETS,
  getLightingState,
  removeSceneLight,
  SKY_MODES,
  subscribeLightingState,
  updateLightingState,
  updateSceneLight,
  type BackdropMode,
  type CompositionGuide,
  type EnvironmentLookId,
  type LightingPresetId,
  type LightingRigState,
  type SceneLightKind,
  type SkyMode,
} from "../../engine/render3d/lightingRig";
import { VISUAL_STYLES, visualStyleLabel, type VisualStyle } from "../../engine/render3d/visualStyle";
import { applyVisualStyle } from "../../commands/view/visualStyleCommands";
import {
  listCameraBookmarks,
  onCameraBookmarksChange,
  removeCameraBookmark,
  saveCameraBookmark,
} from "../../engine/render3d/cameraBookmarks";
import { currentCamera } from "../../engine/render3d/currentView";
import {
  captureActive3DRender,
  getActiveRender3DScene,
} from "../../engine/render3d/renderCapture";
import type {
  PathTraceCapabilities,
  PathTraceMetrics,
  PathTraceSession,
} from "../../engine/render3d/pathTracer/backend";
import {
  downsampleEnvMap,
  parseRadianceHdr,
  setCustomPathTraceHdr,
} from "../../engine/render3d/pathTracer/hdrDecode";
import {
  runPathTraceBenchmark,
  type PathTraceBenchmarkResult,
} from "../../engine/render3d/pathTracer/benchmark";
import { syncBimModelToRenderStudio } from "../../bim/render/bimRenderPrep";
import { zipStore, type ZipEntry } from "../../io/zipStore";
import {
  makePresetMaterial,
  MATERIAL_PRESET_NAMES,
  type MaterialPresetName,
} from "../../engine/render3d/pbrMaterials";
import { SOLAR_DATE_PRESETS } from "../../engine/render3d/solarCalc";
import {
  COLOR_GRADE_MODES,
  DEFAULT_STYLIZATION_STATE,
  HATCH_PATTERN_MODES,
  isStylizationActive,
  STYLIZATION_MODES,
  STYLIZATION_SWATCHES,
  type ColorGradeMode,
  type HatchPatternMode,
  type StylizationMode,
} from "../../engine/render3d/stylization";
import { bus } from "../../ipc/bus";
import { exportBaseName, setDocumentMode, unitsOf } from "../../state/documents";
import { getBimState, notifyBimState } from "../../bim/state/bimDocumentStore";
import { bimSheetSizeForUnits, makeSheet } from "../../bim/views/sheet";
import { makeView } from "../../bim/views/view";
import { autoArrangeSheetViewports, nextViewportPlacement } from "../../bim/views/sheetComposer";
import { isImperialUnit } from "../../commands/file/newBimOptions";
import {
  getRenderStudioState,
  subscribeWorkspaceStudios,
  updateRenderStudioState,
} from "../../state/workspaceStudiosStore";
import { Select } from "../common/Select";
import { MaterialPresetGallery } from "../panels/materials/MaterialPresetGallery";
import { ShaderGraphEditorModal } from "../panels/materials/ShaderGraphEditorModal";
import { duplicateMaterial, duplicateName, newMaterialId } from "../../engine/scene/materialEdit";
import { importPbrFromBrowserFiles } from "../../io/pbrPackImport";
import { useSettingsStore } from "../../state/settingsStore";
import { listMaterialLibrary, type LibraryMaterialEntry } from "../../io/materialLibrary";

const View3D = lazy(() => import("../View3D").then((m) => ({ default: m.View3D })));

const SOLAR_DATE_KEY: Record<"summer" | "equinox" | "winter", StringKey> = {
  summer: "renderPanel.solar.summer",
  equinox: "renderPanel.solar.equinox",
  winter: "renderPanel.solar.winter",
};

const LOOK_PRESETS: readonly { readonly id: LightingPresetId; readonly key: StringKey }[] = [
  { id: "studio", key: "renderPanel.preset.studio" },
  { id: "daylight", key: "renderPanel.preset.daylight" },
  { id: "warm", key: "renderPanel.preset.warm" },
  { id: "night", key: "renderPanel.preset.night" },
  { id: "overcast", key: "renderPanel.preset.overcast" },
  { id: "showroom", key: "renderPanel.preset.showroom" },
];

const ENV_LOOK_KEYS: Record<EnvironmentLookId, StringKey> = {
  clearDaylight: "renderStudio.envGallery.clearDaylight",
  goldenHour: "renderStudio.envGallery.goldenHour",
  blueHour: "renderStudio.envGallery.blueHour",
  overcastSoft: "renderStudio.envGallery.overcastSoft",
  northLight: "renderStudio.envGallery.northLight",
  studioWhite: "renderStudio.envGallery.studioWhite",
  galleryShowroom: "renderStudio.envGallery.galleryShowroom",
  moonlitNight: "renderStudio.envGallery.moonlitNight",
  archInteriorDay: "renderStudio.envGallery.archInteriorDay",
  archInteriorEvening: "renderStudio.envGallery.archInteriorEvening",
};

const STYLE_MODE_KEYS: Record<StylizationMode, StringKey> = {
  photoreal: "renderStudio.style.photoreal",
  clay: "renderStudio.style.clay",
  inkWash: "renderStudio.style.inkWash",
  penInk: "renderStudio.style.penInk",
  noirInk: "renderStudio.style.noirInk",
  cel: "renderStudio.style.cel",
  graphite: "renderStudio.style.graphite",
  marker: "renderStudio.style.marker",
  risograph: "renderStudio.style.risograph",
  watercolor: "renderStudio.style.watercolor",
  engraving: "renderStudio.style.engraving",
  stipple: "renderStudio.style.stipple",
  charcoal: "renderStudio.style.charcoal",
  woodblock: "renderStudio.style.woodblock",
  silkscreen: "renderStudio.style.silkscreen",
  oilImpasto: "renderStudio.style.oilImpasto",
  tiltShift: "renderStudio.style.tiltShift",
  solarHeatmap: "renderStudio.style.solarHeatmap",
};

const HATCH_PATTERN_KEYS: Record<HatchPatternMode, StringKey> = {
  none: "renderStudio.style.hatch.none",
  parallel: "renderStudio.style.hatch.parallel",
  crossHatch: "renderStudio.style.hatch.crossHatch",
  contour: "renderStudio.style.hatch.contour",
  stipple: "renderStudio.style.hatch.stipple",
};

const COMP_GUIDE_KEYS: Record<CompositionGuide, StringKey> = {
  none: "renderPanel.guide.none",
  thirds: "renderPanel.guide.thirds",
  golden: "renderPanel.guide.golden",
};

const CONTACT_SHEET_MODES: readonly StylizationMode[] = [
  "photoreal",
  "clay",
  "watercolor",
  "noirInk",
  "engraving",
  "charcoal",
  "woodblock",
  "silkscreen",
  "solarHeatmap",
];

const COLOR_GRADE_KEYS: Record<ColorGradeMode, StringKey> = {
  none: "renderStudio.style.grade.none",
  archCool: "renderStudio.style.grade.archCool",
  kodakWarm: "renderStudio.style.grade.kodakWarm",
  highContrastMono: "renderStudio.style.grade.highContrastMono",
  pastelStudio: "renderStudio.style.grade.pastelStudio",
};

const RESOLUTIONS = [
  { id: "hd", label: "HD (1280×720)", w: 1280, h: 720 },
  { id: "fhd", label: "FullHD (1920×1080)", w: 1920, h: 1080 },
  { id: "qhd", label: "QHD (2560×1440)", w: 2560, h: 1440 },
  { id: "4k", label: "4K (3840×2160)", w: 3840, h: 2160 },
  { id: "8k", label: "8K (7680×4320)", w: 7680, h: 4320 },
  { id: "16k", label: "16K (15360×8640)", w: 15360, h: 8640 },
] as const;

const PT_SAMPLE_OPTIONS = [16, 32, 64, 128, 256, 512, 1024] as const;
const PT_BOUNCE_OPTIONS = [2, 4, 6, 8] as const;

function captureViewportThumb(container: HTMLElement | null): string | null {
  if (!container) return null;
  try {
    const canvas = container.querySelector("canvas");
    if (!canvas || typeof canvas.toDataURL !== "function") return null;
    return canvas.toDataURL("image/jpeg", 0.65);
  } catch {
    return null;
  }
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, "0");
  return "#" + c(r) + c(g) + c(b);
}

function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return { r: 0.78, g: 0.78, b: 0.78 };
  return {
    r: parseInt(m[1]!, 16) / 255,
    g: parseInt(m[2]!, 16) / 255,
    b: parseInt(m[3]!, 16) / 255,
  };
}

function intHexToCss(val: number): string {
  return "#" + (val & 0xffffff).toString(16).padStart(6, "0");
}

function cssHexToInt(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  return m ? parseInt(m[1]!, 16) : 0xffffff;
}

export function RenderWorkspaceViewport({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [, bump] = useState(0);
  const [rig, setRig] = useState<LightingRigState>(() => {
    const saved = getRenderStudioState(drawing).lighting;
    return saved ?? getLightingState();
  });
  const [presetMat, setPresetMat] = useState<MaterialPresetName>(MATERIAL_PRESET_NAMES[0]!);
  const [capturing, setCapturing] = useState(false);
  const [captureProgress, setCaptureProgress] = useState<{
    done: number;
    total: number;
    tileIndex?: number;
    tileCount?: number;
    isRaster?: boolean;
  } | null>(null);
  const captureAbortRef = useRef<AbortController | null>(null);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [clickAssign, setClickAssign] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [compareOpen, setCompareOpen] = useState(false);
  const [slotA, setSlotA] = useState<string | null>(null);
  const [slotB, setSlotB] = useState<string | null>(null);
  const [splitPct, setSplitPct] = useState(50);
  const [pathTraceOn, setPathTraceOn] = useState(false);
  const [ptPaused, setPtPaused] = useState(false);
  const [ptInteracting, setPtInteracting] = useState(false);
  const [ptSamplesDone, setPtSamplesDone] = useState(0);
  const [ptMetrics, setPtMetrics] = useState<PathTraceMetrics | null>(null);
  const [ptCaps, setPtCaps] = useState<PathTraceCapabilities | null>(null);
  const [ptRev, setPtRev] = useState(0);
  const [shaderMatId, setShaderMatId] = useState<string | null>(null);
  const [editingMatId, setEditingMatId] = useState<string | null>(null);
  const [pickFocusOn, setPickFocusOn] = useState(false);
  const [placeLightKind, setPlaceLightKind] = useState<SceneLightKind | null>(null);
  const [rtBenchRunning, setRtBenchRunning] = useState(false);
  const [rtBenchResult, setRtBenchResult] = useState<PathTraceBenchmarkResult | null>(null);
  const [activeEnvLook, setActiveEnvLook] = useState<EnvironmentLookId | null>(null);
  const [presetGalleryOpen, setPresetGalleryOpen] = useState(true);
  const [libraryItems, setLibraryItems] = useState<LibraryMaterialEntry[]>([]);
  const materialsFolder = useSettingsStore((s) => s.drafting.materialsFolder);
  const pbrInputRef = useRef<HTMLInputElement | null>(null);
  const hdrInputRef = useRef<HTMLInputElement | null>(null);
  const vpWrapRef = useRef<HTMLDivElement>(null);
  const ptCanvasRef = useRef<HTMLCanvasElement>(null);
  const ptSessionRef = useRef<PathTraceSession | null>(null);
  const kickPtLoopRef = useRef<(() => void) | null>(null);
  const syncPtCameraRef = useRef<(() => void) | null>(null);
  const syncPtPostRef = useRef<((parallaxOffset?: { x: number; y: number }) => void) | null>(null);
  const syncPtMaterialsRef = useRef<(() => void) | null>(null);
  const ptInteractTimerRef = useRef<number>(0);
  const parallaxRafRef = useRef<number>(0);
  const parallaxPendingRef = useRef<{ x: number; y: number } | null>(null);

  const { visualStyle, resId, turntableDeg } = getRenderStudioState(drawing);
  const ptSamples = getRenderStudioState(drawing).pathTraceSamples ?? 64;
  const ptBounces = getRenderStudioState(drawing).pathTraceBounces ?? 4;
  const ptDenoise = getRenderStudioState(drawing).pathTraceDenoise ?? true;
  const setVisualStyle = (v: VisualStyle) => updateRenderStudioState(drawing, { visualStyle: v });
  const setResId = (v: string) => updateRenderStudioState(drawing, { resId: v });
  const setTurntableDeg = (v: number) => updateRenderStudioState(drawing, { turntableDeg: v });
  const setPtSamples = (v: number) => updateRenderStudioState(drawing, { pathTraceSamples: v });
  const setPtBounces = (v: number) => updateRenderStudioState(drawing, { pathTraceBounces: v });
  const setPtDenoise = (v: boolean) => updateRenderStudioState(drawing, { pathTraceDenoise: v });

  useEffect(() => {
    const saved = getRenderStudioState(drawing).lighting;
    if (saved) updateLightingState(saved);
    const u1 = drawing.subscribe(() => bump((n) => n + 1));
    const u2 = subscribeLightingState((next) => {
      setRig(next);
      updateRenderStudioState(drawing, { lighting: next });
    });
    const u3 = onCameraBookmarksChange(() => bump((n) => n + 1));
    const u4 = subscribeWorkspaceStudios(drawing, () => bump((n) => n + 1));
    return () => {
      u1();
      u2();
      u3();
      u4();
      captureAbortRef.current?.abort();
    };
  }, [drawing]);

  useEffect(() => {
    const trimmed = materialsFolder.trim();
    if (!trimmed) {
      setLibraryItems([]);
      return;
    }
    let cancelled = false;
    listMaterialLibrary(trimmed)
      .then((items) => {
        if (!cancelled) setLibraryItems(items);
      })
      .catch(() => {
        if (!cancelled) setLibraryItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [materialsFolder]);

  const paneId = "drawing3d:" + drawing.id;
  const bookmarks = listCameraBookmarks(drawing.id);
  const materials = drawing.materials();

  useEffect(() => {
    if (!pathTraceOn) {
      if (ptInteractTimerRef.current) {
        window.clearTimeout(ptInteractTimerRef.current);
        ptInteractTimerRef.current = 0;
      }
      kickPtLoopRef.current = null;
      syncPtCameraRef.current = null;
      syncPtMaterialsRef.current = null;
      ptSessionRef.current?.dispose();
      ptSessionRef.current = null;
      setPtSamplesDone(0);
      setPtMetrics(null);
      setPtPaused(false);
      setPtInteracting(false);
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let stepping = false;

    const tick = () => {
      if (cancelled || stepping) return;
      const cur = ptSessionRef.current;
      if (!cur || cur.paused || cur.sampleCount >= cur.targetSamples) {
        rafId = 0;
        return;
      }
      if (cur.stepAsync) {
        stepping = true;
        void cur
          .stepAsync()
          .then((progressed) => {
            stepping = false;
            if (cancelled) return;
            if (progressed) {
              setPtSamplesDone(cur.sampleCount);
              setPtMetrics(cur.getMetrics());
            }
            if (!cur.paused && cur.sampleCount < cur.targetSamples) {
              rafId = requestAnimationFrame(tick);
            } else {
              rafId = 0;
            }
          })
          .catch(() => {
            stepping = false;
            rafId = 0;
          });
        return;
      }
      if (cur.step()) {
        setPtSamplesDone(cur.sampleCount);
        setPtMetrics(cur.getMetrics());
      }
      if (!cur.paused && cur.sampleCount < cur.targetSamples) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const kickLoop = () => {
      if (cancelled || rafId || stepping) return;
      const cur = ptSessionRef.current;
      if (!cur || cur.paused || cur.sampleCount >= cur.targetSamples) return;
      rafId = requestAnimationFrame(tick);
    };
    kickPtLoopRef.current = kickLoop;

    const start = async () => {
      const [{ extractPathTraceCamera, extractPathTraceEnvironment, extractPathTraceLights, extractPathTraceMaterials, extractPathTraceScene }, { createBestPathTraceSession, detectPathTraceCapabilities }] =
        await Promise.all([
          import("../../engine/render3d/pathTracer/sceneSnapshot"),
          import("../../engine/render3d/pathTracer/backend"),
        ]);
      if (cancelled) return;

      syncPtCameraRef.current = () => {
        const cur = ptSessionRef.current;
        const h = getActiveRender3DScene(paneId);
        if (!cur || !h) {
          setPtRev((n) => n + 1);
          return;
        }
        const cam = extractPathTraceCamera(h.camera, cur.width / Math.max(1, cur.height), {
          focusDistance: h.rig.dofFocusDistanceWorld ?? undefined,
          dofAperture: h.rig.dofAperture ?? 0,
          dofFocusScale: h.rig.dofFocusScale ?? 1,
          twoPointPerspective: h.rig.twoPointPerspective,
        });
        const env = extractPathTraceEnvironment(h.rig);
        const lights = extractPathTraceLights(h.rig);
        cur.updateCameraAndEnv(cam, env, lights);
        setPtSamplesDone(cur.sampleCount);
        setPtMetrics(null);
        setPtInteracting(false);
        kickLoop();
      };

      syncPtPostRef.current = (parallaxOffset?: { x: number; y: number }) => {
        const cur = ptSessionRef.current;
        const h = getActiveRender3DScene(paneId);
        if (!cur?.updatePostProcess || !h) {
          return;
        }
        const env = extractPathTraceEnvironment(h.rig);
        if (parallaxOffset) {
          cur.updatePostProcess({
            ...env,
            stylization: {
              ...(env.stylization ?? DEFAULT_STYLIZATION_STATE),
              parallaxOffsetX: parallaxOffset.x,
              parallaxOffsetY: parallaxOffset.y,
            },
          });
        } else {
          cur.updatePostProcess(env);
        }
      };

      syncPtMaterialsRef.current = () => {
        const cur = ptSessionRef.current;
        const h = getActiveRender3DScene(paneId);
        if (!cur?.updateMaterials || !h) {
          setPtRev((n) => n + 1);
          return;
        }
        const nextMats = extractPathTraceMaterials(h.scene, h.rig, {
          excludeObjects: h.excludeObjects,
        });
        if (nextMats.length > 0) {
          cur.updateMaterials(nextMats);
          setPtSamplesDone(cur.sampleCount);
          setPtMetrics(null);
          kickLoop();
        }
      };

      const canvas = ptCanvasRef.current;
      const handle = getActiveRender3DScene(paneId);
      if (!handle) {
        const caps = await detectPathTraceCapabilities(canvas);
        if (!cancelled) setPtCaps(caps);
        return;
      }

      const rect = vpWrapRef.current?.getBoundingClientRect();
      const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
      const rawW = rect && rect.width > 64 ? Math.round(rect.width * dpr) : 640;
      const rawH = rect && rect.height > 64 ? Math.round(rect.height * dpr) : 360;
      const capScale = Math.min(1, 1600 / Math.max(rawW, rawH));
      const w = Math.max(64, Math.round(rawW * capScale));
      const h = Math.max(64, Math.round(rawH * capScale));

      const snapshot = extractPathTraceScene(handle.scene, handle.camera, handle.rig, {
        excludeObjects: handle.excludeObjects,
        aspect: w / h,
      });

      ptSessionRef.current?.dispose();
      const sessionObj = await createBestPathTraceSession(canvas, w, h, snapshot, {
        config: {
          targetSamples: ptSamples,
          maxBounces: ptBounces,
          denoise: ptDenoise,
        },
      });
      if (cancelled) {
        sessionObj.dispose();
        return;
      }
      ptSessionRef.current = sessionObj;
      setPtCaps(sessionObj.capabilities);
      setPtSamplesDone(sessionObj.sampleCount);
      setPtPaused(false);
      setPtInteracting(false);
      kickLoop();
    };

    void start().catch(() => {});

    return () => {
      cancelled = true;
      kickPtLoopRef.current = null;
      syncPtCameraRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      ptSessionRef.current?.dispose();
      ptSessionRef.current = null;
    };
  }, [pathTraceOn, ptRev, paneId]);

  useEffect(() => {
    const s = ptSessionRef.current;
    if (!s || !pathTraceOn) return;
    s.setConfig({
      targetSamples: ptSamples,
      maxBounces: ptBounces,
      denoise: ptDenoise,
    });
    setPtSamplesDone(s.sampleCount);
  }, [ptSamples, ptBounces, ptDenoise, pathTraceOn]);

  useEffect(() => {
    const s = ptSessionRef.current;
    if (!s || !pathTraceOn) return;
    s.setPaused(ptPaused);
    if (ptPaused || s.sampleCount >= s.targetSamples) return;
    let cancelled = false;
    let stepping = false;
    let rafId = 0;
    const tick = () => {
      if (cancelled || stepping) return;
      const cur = ptSessionRef.current;
      if (!cur || cur.paused || cur.sampleCount >= cur.targetSamples) return;
      if (cur.stepAsync) {
        stepping = true;
        void cur
          .stepAsync()
          .then((progressed) => {
            stepping = false;
            if (cancelled) return;
            if (progressed) {
              setPtSamplesDone(cur.sampleCount);
              setPtMetrics(cur.getMetrics());
            }
            if (!cur.paused && cur.sampleCount < cur.targetSamples) {
              rafId = requestAnimationFrame(tick);
            }
          })
          .catch(() => {
            stepping = false;
          });
        return;
      }
      if (cur.step()) setPtSamplesDone(cur.sampleCount);
      if (cur.sampleCount < cur.targetSamples) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [ptPaused, ptSamples, ptBounces, pathTraceOn]);

  // Zero-BVH-rebuild & zero-sample-reset post-process / stylization updates
  const st = rig.stylization ?? DEFAULT_STYLIZATION_STATE;
  const postKey = [
    rig.exposure.toFixed(2),
    (rig.bloomIntensity ?? 0).toFixed(2),
    st.mode,
    st.outlineStrength.toFixed(2),
    st.paperGrain.toFixed(2),
    st.depthMist.toFixed(2),
    st.colorGrade,
    (st.shadowCut ?? 0.46).toFixed(2),
    st.hatchPattern ?? "none",
    (st.chromaticAberration ?? 0).toFixed(2),
    (st.parallaxStrength ?? 0).toFixed(2),
  ].join("|");
  useEffect(() => {
    if (!pathTraceOn || !syncPtPostRef.current) return;
    syncPtPostRef.current();
  }, [postKey]);

  // Auto-resync path tracer when lighting rig changes
  const rigKey = [
    rig.preset,
    rig.solar.month,
    rig.solar.day,
    rig.solar.hour.toFixed(2),
    (rig.dofAperture ?? 0).toFixed(2),
    (rig.dofFocusScale ?? 1).toFixed(2),
    (rig.dofFocusDistanceWorld ?? 0).toFixed(1),
    rig.customEnvUrl ?? "",
    (rig.envRotationDeg ?? 0).toFixed(1),
    rig.twoPointPerspective ? "2pt" : "3pt",
    rig.skyMode,
    rig.backdropMode,
    rig.shadowsEnabled ? "1" : "0",
    rig.clipPlane.enabled ? `${rig.clipPlane.axis}:${rig.clipPlane.offset}:${rig.clipPlane.flipped}` : "off",
    rig.sectionBox.enabled
      ? `${rig.sectionBox.minX}:${rig.sectionBox.maxX}:${rig.sectionBox.minY}:${rig.sectionBox.maxY}:${rig.sectionBox.minZ}:${rig.sectionBox.maxZ}`
      : "sb-off",
  ].join("|");
  useEffect(() => {
    if (!pathTraceOn) return;
    setPtRev((n) => n + 1);
  }, [rigKey]);

  // Zero-BVH-rebuild light updates when sceneLights change
  const lightsKey = (rig.sceneLights ?? [])
    .map((l) =>
      [
        l.id,
        l.enabled ? 1 : 0,
        l.kind,
        l.x.toFixed(2),
        l.y.toFixed(2),
        l.z.toFixed(2),
        l.intensity.toFixed(2),
        l.color,
        l.angleDeg ?? "",
        l.width ?? "",
        l.height ?? "",
      ].join(":"),
    )
    .join(",");
  useEffect(() => {
    if (!pathTraceOn || !syncPtCameraRef.current) return;
    syncPtCameraRef.current();
  }, [lightsKey]);

  // Smoothly fade Path Trace overlay during live orbit/pan/pinch and re-sync camera fast (no BVH rebuild)
  useEffect(() => {
    if (!pathTraceOn) return;
    const el = vpWrapRef.current;
    if (!el) return;
    let rafSettle = 0;
    const settleFast = () => {
      if (ptInteractTimerRef.current) {
        window.clearTimeout(ptInteractTimerRef.current);
        ptInteractTimerRef.current = 0;
      }
      if (syncPtCameraRef.current) syncPtCameraRef.current();
      else setPtRev((n) => n + 1);
    };
    const scheduleDebounced = (delayMs = 140) => {
      setPtInteracting(true);
      if (ptInteractTimerRef.current) window.clearTimeout(ptInteractTimerRef.current);
      ptInteractTimerRef.current = window.setTimeout(settleFast, delayMs);
    };
    const onMove = (e: PointerEvent) => {
      if (e.buttons !== 0) {
        setPtInteracting(true);
      }
    };
    const onUp = () => {
      if (rafSettle) cancelAnimationFrame(rafSettle);
      rafSettle = requestAnimationFrame(settleFast);
    };
    const onWheel = () => scheduleDebounced(140);
    const onGesture = () => scheduleDebounced(140);
    el.addEventListener("pointermove", onMove, { passive: true });
    el.addEventListener("pointerup", onUp);
    el.addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("gesturechange", onGesture, { passive: true });
    return () => {
      if (rafSettle) cancelAnimationFrame(rafSettle);
      if (ptInteractTimerRef.current) {
        window.clearTimeout(ptInteractTimerRef.current);
        ptInteractTimerRef.current = 0;
      }
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturechange", onGesture);
    };
  }, [pathTraceOn]);

  const handleBackToModel = () => {
    setDocumentMode(drawing, getBimState(drawing) ? "bim" : "drafting");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
  };

  const handleSaveBookmark = () => {
    const cam = currentCamera();
    if (!cam) return;
    const name = "Camera " + String(bookmarks.length + 1);
    saveCameraBookmark(drawing.id, {
      name,
      orbit: {
        azimuth: cam.azimuth,
        elevation: cam.elevation,
        roll: cam.roll ?? 0,
        halfHeight: cam.halfHeight,
        target: { ...cam.target },
      },
      projection: rig.projection,
      fov: rig.fov,
      lightingPreset: rig.preset,
      skyMode: rig.skyMode,
    });
    const thumb = captureViewportThumb(vpWrapRef.current);
    if (thumb) {
      setThumbs((prev) => ({ ...prev, [name]: thumb }));
    }
    bump((n) => n + 1);
  };

  const handleCaptureSlot = async (slot: "A" | "B") => {
    const pt = pathTraceOn ? ptSessionRef.current : null;
    let img: string | null = pt?.captureDataUrl() ?? null;
    if (!img) {
      const rect = vpWrapRef.current?.getBoundingClientRect();
      const capW = rect && rect.width > 64 ? Math.min(1280, Math.round(rect.width)) : 960;
      const capH = rect && rect.height > 64 ? Math.min(720, Math.round(rect.height)) : 540;
      const png = await captureActive3DRender(capW, capH);
      if (png && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const copy = new Uint8Array(png.byteLength);
        copy.set(png);
        img = URL.createObjectURL(new Blob([copy], { type: "image/png" }));
      } else {
        img = captureViewportThumb(vpWrapRef.current);
      }
    }
    if (img) {
      if (slot === "A") setSlotA(img);
      else setSlotB(img);
    }
    setCompareOpen(true);
  };

  const waitPostFrame = () =>
    new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

  const handleLiveStyleCompare = async () => {
    const cur = ptSessionRef.current;
    const h = getActiveRender3DScene(paneId);
    if (!pathTraceOn || !cur?.updatePostProcess || !h) return;
    const { extractPathTraceEnvironment } = await import("../../engine/render3d/pathTracer/sceneSnapshot");
    const env = extractPathTraceEnvironment(h.rig);
    const saved = env.stylization ?? DEFAULT_STYLIZATION_STATE;
    cur.updatePostProcess({ ...env, stylization: DEFAULT_STYLIZATION_STATE });
    await waitPostFrame();
    const imgA = cur.captureDataUrl();
    cur.updatePostProcess({ ...env, stylization: saved });
    await waitPostFrame();
    const imgB = cur.captureDataUrl();
    if (imgA) setSlotA(imgA);
    if (imgB) setSlotB(imgB);
    setSplitPct(50);
    setCompareOpen(true);
  };

  const handleExportContactSheet = async () => {
    const cur = ptSessionRef.current;
    const canvas = ptCanvasRef.current;
    const h = getActiveRender3DScene(paneId);
    if (!pathTraceOn || !cur?.updatePostProcess || !canvas || !h) {
      if (!pathTraceOn) setPathTraceOn(true);
      return;
    }
    const { extractPathTraceEnvironment } = await import("../../engine/render3d/pathTracer/sceneSnapshot");
    const env = extractPathTraceEnvironment(h.rig);
    const saved = env.stylization ?? DEFAULT_STYLIZATION_STATE;
    const outW = 1920;
    const outH = 1080;
    const cellW = Math.floor(outW / 3);
    const cellH = Math.floor(outH / 3);
    const sheet = document.createElement("canvas");
    sheet.width = outW;
    sheet.height = outH;
    const ctx = sheet.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, outW, outH);
    try {
      for (let i = 0; i < CONTACT_SHEET_MODES.length; i++) {
        const mode = CONTACT_SHEET_MODES[i]!;
        cur.updatePostProcess({ ...env, stylization: { ...DEFAULT_STYLIZATION_STATE, mode } });
        await waitPostFrame();
        const col = i % 3;
        const row = Math.floor(i / 3);
        const dx = col * cellW;
        const dy = row * cellH;
        const srcAspect = canvas.width / Math.max(1, canvas.height);
        const dstAspect = cellW / Math.max(1, cellH);
        let sx = 0;
        let sy = 0;
        let sw = canvas.width;
        let sh = canvas.height;
        if (srcAspect > dstAspect) {
          sw = canvas.height * dstAspect;
          sx = (canvas.width - sw) * 0.5;
        } else {
          sh = canvas.width / dstAspect;
          sy = (canvas.height - sh) * 0.5;
        }
        ctx.drawImage(canvas, sx, sy, sw, sh, dx, dy, cellW, cellH);
        const label = t(STYLE_MODE_KEYS[mode]);
        ctx.font = "600 18px system-ui, sans-serif";
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = "rgba(10, 12, 16, 0.72)";
        ctx.fillRect(dx + 12, dy + cellH - 42, tw + 20, 30);
        ctx.fillStyle = "#f8fafc";
        ctx.fillText(label, dx + 22, dy + cellH - 21);
      }
      const blob = await new Promise<Blob | null>((res) => sheet.toBlob((b) => res(b), "image/png"));
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = exportBaseName(drawing) + "-style-sheet.png";
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } finally {
      cur.updatePostProcess({ ...env, stylization: saved });
    }
  };

  const handleExportParallaxLoop = async () => {
    const cur = ptSessionRef.current;
    const canvas = ptCanvasRef.current;
    const h = getActiveRender3DScene(paneId);
    if (!pathTraceOn || !cur?.updatePostProcess || !canvas || !h) {
      if (!pathTraceOn) setPathTraceOn(true);
      return;
    }
    const { extractPathTraceEnvironment } = await import("../../engine/render3d/pathTracer/sceneSnapshot");
    const env = extractPathTraceEnvironment(h.rig);
    const saved = env.stylization ?? DEFAULT_STYLIZATION_STATE;
    const pStrength = Math.max(0.75, saved.parallaxStrength ?? 0);
    const frameCount = 16;
    setCapturing(true);
    try {
      const entries: ZipEntry[] = [];
      for (let i = 0; i < frameCount; i++) {
        const theta = (i / frameCount) * Math.PI * 2;
        cur.updatePostProcess({
          ...env,
          stylization: {
            ...saved,
            parallaxStrength: pStrength,
            parallaxOffsetX: Math.cos(theta),
            parallaxOffsetY: Math.sin(theta) * 0.45,
          },
        });
        await waitPostFrame();
        setCaptureProgress({ done: i + 1, total: frameCount, isRaster: true });
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), "image/png"));
        if (blob) {
          const buf = new Uint8Array(await blob.arrayBuffer());
          entries.push({ name: "parallax-" + String(i + 1).padStart(2, "0") + ".png", bytes: buf });
        }
      }
      if (entries.length > 0) {
        const zipBytes = zipStore(entries);
        const copy = new Uint8Array(zipBytes.byteLength);
        copy.set(zipBytes);
        const url = URL.createObjectURL(new Blob([copy], { type: "application/zip" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = exportBaseName(drawing) + "-parallax-loop.zip";
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } finally {
      cur.updatePostProcess({ ...env, stylization: saved });
      setCapturing(false);
      setCaptureProgress(null);
    }
  };

  const handleCapturePng = async () => {
    const res = RESOLUTIONS.find((r) => r.id === resId) ?? RESOLUTIONS[1]!;
    captureAbortRef.current?.abort();
    const abortCtrl = new AbortController();
    captureAbortRef.current = abortCtrl;
    setCapturing(true);
    try {
      let png: Uint8Array | null = null;
      if (pathTraceOn) {
        const handle = getActiveRender3DScene(paneId) ?? getActiveRender3DScene();
        if (handle) {
          const wasPaused = ptPaused;
          const isNative = ptSessionRef.current?.capabilities.backend === "native-hw-rt";
          if (isNative) {
            ptSessionRef.current?.dispose();
            ptSessionRef.current = null;
          } else {
            ptSessionRef.current?.setPaused(true);
          }
          try {
            const [{ extractPathTraceScene }, { renderPathTracedPng }] = await Promise.all([
              import("../../engine/render3d/pathTracer/sceneSnapshot"),
              import("../../engine/render3d/pathTracer/backend"),
            ]);
            const snapshot = extractPathTraceScene(handle.scene, handle.camera, handle.rig, {
              excludeObjects: handle.excludeObjects,
              aspect: res.w / res.h,
            });
            setCaptureProgress({ done: 0, total: ptSamples });
            png = await renderPathTracedPng(snapshot, res.w, res.h, {
              samples: ptSamples,
              maxBounces: ptBounces,
              denoise: ptDenoise,
              signal: abortCtrl.signal,
              onProgress: (done, total, tile) =>
                setCaptureProgress({
                  done,
                  total,
                  tileIndex: tile?.tileIndex,
                  tileCount: tile?.tileCount,
                }),
            });
          } finally {
            setCaptureProgress(null);
            if (isNative) setPtRev((n) => n + 1);
            else if (!wasPaused) ptSessionRef.current?.setPaused(false);
          }
        } else {
          png = (await ptSessionRef.current?.capturePng()) ?? null;
        }
      } else {
        setCaptureProgress({ done: 0, total: 1, isRaster: true });
        try {
          png = await captureActive3DRender(res.w, res.h, {
            signal: abortCtrl.signal,
            onProgress: (done, total) => setCaptureProgress({ done, total, isRaster: true }),
          });
        } finally {
          setCaptureProgress(null);
        }
      }
      if (abortCtrl.signal.aborted) return;
      if (png && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const copy = new Uint8Array(png.byteLength);
        copy.set(png);
        const blob = new Blob([copy], { type: "image/png" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = exportBaseName(drawing) + "-render.png";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setNotice(res.label);
    } finally {
      if (captureAbortRef.current === abortCtrl) captureAbortRef.current = null;
      setCapturing(false);
    }
  };

  const handleLoadHdrFile = async (file: File) => {
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const parsed = parseRadianceHdr(buf);
      if (!parsed) return;
      const ready = downsampleEnvMap(parsed, 512, 256);
      const prevUrl = rig.customEnvUrl;
      const url = typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
        ? URL.createObjectURL(file)
        : `hdr:${file.name}:${Date.now()}`;
      setCustomPathTraceHdr(url, ready);
      if (prevUrl && prevUrl !== url) {
        setCustomPathTraceHdr(prevUrl, null);
        if (prevUrl.startsWith("blob:") && typeof URL !== "undefined") {
          URL.revokeObjectURL(prevUrl);
        }
      }
      updateLightingState({
        customEnvUrl: url,
        customEnvName: file.name,
        iblEnabled: true,
      });
      setNotice(file.name);
    } catch {
      // Ignore malformed HDR file
    }
  };

  const handleExportTurntableZip = async () => {
    const handle = getActiveRender3DScene(paneId) ?? getActiveRender3DScene();
    if (!handle) return;
    const res = RESOLUTIONS.find((r) => r.id === resId) ?? RESOLUTIONS[1]!;
    const frameW = Math.min(1280, res.w);
    const frameH = Math.min(720, res.h);
    const frames = 8;
    captureAbortRef.current?.abort();
    const abortCtrl = new AbortController();
    captureAbortRef.current = abortCtrl;
    setCapturing(true);
    const startCam = currentCamera(drawing.id);
    const baseAz = startCam?.azimuth ?? 0;
    const baseEl = startCam?.elevation ?? 0.38;
    try {
      const entries: ZipEntry[] = [];
      for (let i = 0; i < frames; i++) {
        if (abortCtrl.signal.aborted) break;
        const az = baseAz + (i * Math.PI * 2) / frames;
        bus.emit("view3d:glide", {
          azimuth: az,
          elevation: baseEl,
          ...(startCam ? { halfHeight: startCam.halfHeight, target: startCam.target } : {}),
          paneId,
        });
        await new Promise((r) => window.setTimeout(r, 120));
        setCaptureProgress({ done: i + 1, total: frames, isRaster: true });
        let png: Uint8Array | null = null;
        if (pathTraceOn) {
          const hNow = getActiveRender3DScene(paneId) ?? handle;
          const [{ extractPathTraceScene }, { renderPathTracedPng }] = await Promise.all([
            import("../../engine/render3d/pathTracer/sceneSnapshot"),
            import("../../engine/render3d/pathTracer/backend"),
          ]);
          const snap = extractPathTraceScene(hNow.scene, hNow.camera, hNow.rig, {
            excludeObjects: hNow.excludeObjects,
            aspect: frameW / frameH,
          });
          png = await renderPathTracedPng(snap, frameW, frameH, {
            samples: Math.min(32, ptSamples),
            maxBounces: ptBounces,
            denoise: ptDenoise,
            signal: abortCtrl.signal,
          });
        } else {
          png = await captureActive3DRender(frameW, frameH, { signal: abortCtrl.signal });
        }
        if (png && !abortCtrl.signal.aborted) {
          entries.push({ name: `turntable-${String(i + 1).padStart(2, "0")}.png`, bytes: png });
        }
      }
      if (!abortCtrl.signal.aborted && entries.length > 0 && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const zip = zipStore(entries);
        const copy = new Uint8Array(zip.byteLength);
        copy.set(zip);
        const url = URL.createObjectURL(new Blob([copy], { type: "application/zip" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = exportBaseName(drawing) + "-turntable.zip";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setNotice(exportBaseName(drawing) + "-turntable.zip");
      }
    } finally {
      setCaptureProgress(null);
      if (captureAbortRef.current === abortCtrl) captureAbortRef.current = null;
      setCapturing(false);
    }
  };

  const handleExportBookmarksZip = async () => {
    if (bookmarks.length === 0) return;
    const handle = getActiveRender3DScene(paneId) ?? getActiveRender3DScene();
    if (!handle) return;
    const res = RESOLUTIONS.find((r) => r.id === resId) ?? RESOLUTIONS[1]!;
    const frameW = Math.min(1920, res.w);
    const frameH = Math.min(1080, res.h);
    captureAbortRef.current?.abort();
    const abortCtrl = new AbortController();
    captureAbortRef.current = abortCtrl;
    setCapturing(true);
    try {
      const entries: ZipEntry[] = [];
      for (let i = 0; i < bookmarks.length; i++) {
        if (abortCtrl.signal.aborted) break;
        const bm = bookmarks[i]!;
        if (bm.fov !== undefined || bm.projection !== undefined) {
          updateLightingState({
            ...(bm.fov !== undefined ? { fov: bm.fov } : {}),
            ...(bm.projection !== undefined ? { projection: bm.projection } : {}),
          });
        }
        if (bm.lightingPreset) applyLightingPreset(bm.lightingPreset);
        bus.emit("view3d:glide", {
          azimuth: bm.orbit.azimuth,
          elevation: bm.orbit.elevation,
          roll: bm.orbit.roll,
          halfHeight: bm.orbit.halfHeight,
          target: bm.orbit.target,
          paneId,
        });
        await new Promise((r) => window.setTimeout(r, 180));
        setCaptureProgress({ done: i + 1, total: bookmarks.length, isRaster: true });
        let png: Uint8Array | null = null;
        if (pathTraceOn) {
          const hNow = getActiveRender3DScene(paneId) ?? handle;
          const [{ extractPathTraceScene }, { renderPathTracedPng }] = await Promise.all([
            import("../../engine/render3d/pathTracer/sceneSnapshot"),
            import("../../engine/render3d/pathTracer/backend"),
          ]);
          const snap = extractPathTraceScene(hNow.scene, hNow.camera, hNow.rig, {
            excludeObjects: hNow.excludeObjects,
            aspect: frameW / frameH,
          });
          png = await renderPathTracedPng(snap, frameW, frameH, {
            samples: Math.min(64, ptSamples),
            maxBounces: ptBounces,
            denoise: ptDenoise,
            signal: abortCtrl.signal,
          });
        } else {
          png = await captureActive3DRender(frameW, frameH, { signal: abortCtrl.signal });
        }
        if (png && !abortCtrl.signal.aborted) {
          const slug = bm.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "view";
          const prefix = String(i + 1).padStart(2, "0");
          entries.push({ name: prefix + "-" + slug + ".png", bytes: png });
        }
      }
      if (!abortCtrl.signal.aborted && entries.length > 0 && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const zip = zipStore(entries);
        const copy = new Uint8Array(zip.byteLength);
        copy.set(zip);
        const url = URL.createObjectURL(new Blob([copy], { type: "application/zip" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = exportBaseName(drawing) + "-bookmarks.zip";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setNotice(exportBaseName(drawing) + "-bookmarks.zip");
      }
    } finally {
      setCaptureProgress(null);
      if (captureAbortRef.current === abortCtrl) captureAbortRef.current = null;
      setCapturing(false);
    }
  };

  const handlePickFocusAt = async (clientX: number, clientY: number) => {
    setPickFocusOn(false);
    const wrap = vpWrapRef.current;
    const handle = getActiveRender3DScene(paneId) ?? getActiveRender3DScene();
    if (!wrap || !handle) return;
    const rect = wrap.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -(((clientY - rect.top) / rect.height) * 2 - 1);
    const { Raycaster, Vector2 } = await import("three");
    const raycaster = new Raycaster();
    raycaster.setFromCamera(new Vector2(ndcX, ndcY), handle.camera);
    const targets = handle.scene.children.filter((c) => c.visible && !handle.excludeObjects?.has(c));
    const hits = raycaster.intersectObjects(targets, true);
    const dist = hits[0]?.distance;
    if (dist && Number.isFinite(dist) && dist > 0.1) {
      updateLightingState({
        dofFocusDistanceWorld: dist,
        dofFocusScale: 1,
        dofAperture: Math.max(0.25, rig.dofAperture || 0),
      });
      if (pathTraceOn && syncPtCameraRef.current) {
        window.setTimeout(() => syncPtCameraRef.current?.(), 40);
      }
    }
  };

  const handleRunRtBenchmark = async () => {
    if (rtBenchRunning) return;
    setRtBenchRunning(true);
    try {
      const result = await runPathTraceBenchmark({ width: 320, height: 180, samples: 8 });
      setRtBenchResult(result);
    } finally {
      setRtBenchRunning(false);
    }
  };

  const handleAddLight = async (kind: SceneLightKind) => {
    let x = 0;
    let y = 0;
    let z = 2600;
    let tx = 0;
    let ty = 0;
    let tz = 0;
    const handle = getActiveRender3DScene(paneId) ?? getActiveRender3DScene();
    if (handle) {
      const { Box3, Vector3 } = await import("three");
      const box = new Box3();
      for (const c of handle.scene.children) {
        if (c.visible && !handle.excludeObjects?.has(c)) box.expandByObject(c);
      }
      if (!box.isEmpty()) {
        const center = box.getCenter(new Vector3());
        const size = box.getSize(new Vector3());
        x = Math.round(center.x);
        y = Math.round(center.y);
        z = Math.round(box.max.z + Math.max(400, size.z * 0.25));
        tx = Math.round(center.x);
        ty = Math.round(center.y);
        tz = Math.round(center.z);
      }
    }
    const existing = rig.sceneLights.filter((l) => l.kind === kind).length + 1;
    const labelMap: Record<SceneLightKind, string> = {
      point: t("renderStudio.lights.point"),
      spot: t("renderStudio.lights.spot"),
      area: t("renderStudio.lights.area"),
    };
    addSceneLight(kind, {
      name: labelMap[kind] + " " + existing,
      x,
      y,
      z,
      ...(kind !== "point" ? { targetX: tx, targetY: ty, targetZ: tz } : {}),
    });
  };

  const handlePlaceLightAt = async (clientX: number, clientY: number) => {
    const kind = placeLightKind;
    setPlaceLightKind(null);
    if (!kind) return;
    const wrap = vpWrapRef.current;
    const handle = getActiveRender3DScene(paneId) ?? getActiveRender3DScene();
    if (!wrap || !handle) return;
    const rect = wrap.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -(((clientY - rect.top) / rect.height) * 2 - 1);
    const { Box3, Matrix3, Raycaster, Vector2, Vector3 } = await import("three");
    const raycaster = new Raycaster();
    raycaster.setFromCamera(new Vector2(ndcX, ndcY), handle.camera);
    const targets = handle.scene.children.filter((c) => c.visible && !handle.excludeObjects?.has(c));
    const hits = raycaster.intersectObjects(targets, true);
    const first = hits[0];
    if (!first) return;
    const box = new Box3();
    for (const c of targets) box.expandByObject(c);
    const radius = box.isEmpty() ? 5000 : box.getSize(new Vector3()).length() * 0.5;
    const offset = Math.max(200, radius * 0.04);
    const normal = first.face
      ? first.face.normal.clone().applyMatrix3(new Matrix3().getNormalMatrix(first.object.matrixWorld)).normalize()
      : new Vector3(0, 0, 1);
    const pos = first.point.clone().addScaledVector(normal, offset);
    const target = first.point.clone().addScaledVector(normal, -offset);
    const existing = rig.sceneLights.filter((l) => l.kind === kind).length + 1;
    const labelMap: Record<SceneLightKind, string> = {
      point: t("renderStudio.lights.point"),
      spot: t("renderStudio.lights.spot"),
      area: t("renderStudio.lights.area"),
    };
    addSceneLight(kind, {
      name: labelMap[kind] + " " + existing,
      x: Math.round(pos.x),
      y: Math.round(pos.y),
      z: Math.round(pos.z),
      ...(kind !== "point"
        ? {
            targetX: Math.round(target.x),
            targetY: Math.round(target.y),
            targetZ: Math.round(target.z),
          }
        : {}),
    });
  };

  const handleSendToSheet = async () => {
    const bim = getBimState(drawing);
    if (!bim) return;
    let dataUrl: string | undefined;
    if (pathTraceOn && ptSamplesDone > 0 && ptCanvasRef.current) {
      try {
        dataUrl = ptCanvasRef.current.toDataURL("image/jpeg", 0.9);
      } catch {
        dataUrl = undefined;
      }
    }
    if (!dataUrl) {
      dataUrl = captureViewportThumb(vpWrapRef.current) ?? undefined;
    }
    if (!dataUrl) {
      const png = await captureActive3DRender(1280, 720).catch(() => null);
      if (png && png.length > 0) {
        let bin = "";
        for (let i = 0; i < png.length; i += 0x8000) {
          bin += String.fromCharCode(...png.subarray(i, Math.min(png.length, i + 0x8000)));
        }
        dataUrl = "data:image/png;base64," + btoa(bin);
      }
    }
    const model = bim.model;
    let sheet = model.sheets()[0];
    if (!sheet) {
      const imp = isImperialUnit(unitsOf(drawing).baseUnit);
      const tbId = model.mint();
      model.addTitleblock({
        id: tbId,
        name: "Default",
        size: bimSheetSizeForUnits(imp),
        fields: ["sheetNumber", "sheetName", "projectName", "issueDate", "drawnBy", "scale"],
      });
      sheet = makeSheet(model.mint(), "A901", t("sheetStudio.renderedViewDefaultName"));
      sheet.titleblockId = tbId;
      model.addSheet(sheet);
    }
    const count = model.views().filter((v) => v.type === "threeD").length + 1;
    const view = makeView(model.mint(), t("sheetStudio.renderedViewDefaultName") + " " + count, "threeD");
    model.addView(view);
    const slot = nextViewportPlacement(model, sheet);
    sheet.viewports.push({
      id: model.mint(),
      viewId: view.id,
      at: slot.at,
      widthMm: slot.widthMm,
      heightMm: slot.heightMm,
      showTitle: true,
      ...(dataUrl
        ? {
            renderedImageDataUrl: dataUrl,
            renderedLabel: pathTraceOn ? t("renderStudio.pt.toggle") : t("sheetStudio.renderedLabel"),
          }
        : {}),
    });
    autoArrangeSheetViewports(model, sheet);
    notifyBimState(drawing);
    setNotice(t("sheetStudio.renderedViewPlaced", { sheet: sheet.number }));
  };

  const handlePatchMaterial = (mat: DrawingMaterial, patch: Partial<Omit<DrawingMaterial, "id">>) => {
    historyFor(drawing).execute(
      new UpdateMaterialCommand(drawing, mat.id, patch, mat.name),
    );
    if (pathTraceOn) {
      window.setTimeout(() => {
        if (syncPtMaterialsRef.current) syncPtMaterialsRef.current();
      }, 60);
    }
  };

  const handleExportUsd = async () => {
    try {
      const handle = getActiveRender3DScene(paneId) ?? getActiveRender3DScene();
      if (!handle) {
        console.warn("[RenderStudio] Export USD: active 3D scene handle unavailable", paneId);
        return;
      }
      const { exportThreeSceneToUsdaChunks } = await import("../../engine/export/usdExport");
      const base = exportBaseName(drawing);
      const filename = base + ".usda";
      const chunks = exportThreeSceneToUsdaChunks(handle.scene, handle.camera, handle.rig, {
        excludeObjects: handle.excludeObjects,
        sceneName: base,
      });
      if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const blob = new Blob(chunks, { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setNotice(filename);
    } catch (err) {
      console.error("[RenderStudio] Export USD failed:", err);
    }
  };

  const handleAddSpecificPreset = (name: MaterialPresetName) => {
    const existing = drawing.materials();
    const mat = makePresetMaterial(name, newMaterialId());
    if (existing.some((x) => x.name.toLowerCase() === name.toLowerCase())) {
      mat.name = duplicateName(existing, name);
    }
    historyFor(drawing).execute(new AddMaterialCommand(drawing, mat, undefined, "AddMaterial"));
    if (clickAssign && drawing.selected.size > 0) {
      handleAssignMaterial(mat.id);
    }
  };

  const handleAddPresetMaterial = () => {
    handleAddSpecificPreset(presetMat);
  };

  const handleImportLibraryEntry = (entry: LibraryMaterialEntry) => {
    const existing = drawing.materials();
    const copy = duplicateMaterial(
      entry.material,
      newMaterialId(),
      existing.some((x) => x.name.toLowerCase() === entry.name.toLowerCase())
        ? duplicateName(existing, entry.name)
        : entry.name,
    );
    copy.source = "draft";
    historyFor(drawing).execute(new AddMaterialCommand(drawing, copy, undefined, "AddMaterial"));
    if (clickAssign && drawing.selected.size > 0) {
      handleAssignMaterial(copy.id);
    }
  };

  const handleImportPbrFiles = async (files: readonly File[]) => {
    if (files.length === 0) return;
    try {
      const imported = await importPbrFromBrowserFiles(files);
      if (imported.length === 0) return;
      const existing = drawing.materials();
      for (const m of imported) {
        if (existing.some((x) => x.name.toLowerCase() === m.name.toLowerCase())) {
          m.name = duplicateName(existing, m.name);
        }
        historyFor(drawing).execute(new AddMaterialCommand(drawing, m, undefined, t("materialsPanel.btn.importPbr")));
      }
      setNotice(t("materialsPanel.pbrImported", { count: String(imported.length) }));
    } catch {
      // Keep studio responsive on malformed texture pack
    }
  };

  const handleAssignMaterial = (material: string) => {
    if (drawing.selected.size === 0) return;
    const before: Entity[] = [];
    const after: Entity[] = [];
    for (const id of drawing.selected) {
      const e = drawing.get(id);
      if (!e) continue;
      before.push(e);
      after.push({ ...e, material } as Entity);
    }
    if (before.length > 0) {
      historyFor(drawing).execute(
        new ModifyEntitiesCommand(drawing, before, after, "AssignMaterial"),
      );
    }
  };

  return (
    <div
      data-testid="render-studio-viewport"
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--bg)",
        color: "var(--text)",
        overflow: "hidden",
      }}
    >
      {/* Top Toolbar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "6px 12px",
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
          flexWrap: "wrap",
        }}
      >
        <strong style={{ fontSize: 12.5, marginRight: 4 }}>{t("renderStudio.title")}</strong>
        <button
          type="button"
          aria-pressed={leftOpen}
          style={toolBtn(leftOpen)}
          onClick={() => setLeftOpen((v) => !v)}
        >
          {t("renderStudio.environmentHeading")}
        </button>
        <div style={{ display: "inline-flex", gap: 3, flexWrap: "wrap" }}>
          {LOOK_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              data-testid={"render-studio-look-" + p.id}
              aria-pressed={rig.preset === p.id}
              style={toolBtn(rig.preset === p.id)}
              onClick={() => applyLightingPreset(p.id)}
            >
              {t(p.key)}
            </button>
          ))}
        </div>
        <div style={{ width: 118 }}>
          <Select
            ariaLabel={t("view3d.aria.visualStyle")}
            value={visualStyle}
            options={VISUAL_STYLES.map((s) => ({ value: s, label: visualStyleLabel(s) }))}
            onChange={(val) => {
              const vs = val as VisualStyle;
              setVisualStyle(vs);
              applyVisualStyle(vs, paneId);
            }}
          />
        </div>
        <div style={{ width: 186 }}>
          <Select
            ariaLabel={t("renderStudio.capturePng")}
            value={resId}
            options={RESOLUTIONS.map((r) => ({ value: r.id, label: r.label }))}
            onChange={setResId}
          />
        </div>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          data-testid="render-studio-pathtrace-toggle"
          aria-pressed={pathTraceOn}
          style={{ ...toolBtn(pathTraceOn), fontWeight: pathTraceOn ? 600 : 400 }}
          onClick={() => setPathTraceOn((v) => !v)}
        >
          {t("renderStudio.pt.toggle")}
        </button>
        <button
          type="button"
          data-testid="render-studio-walkthrough"
          title={t("view3d.tip.walkthrough")}
          style={toolBtn(false)}
          onClick={() => {
            if (pathTraceOn) setPathTraceOn(false);
            bus.emit("view3d:walkthrough", { paneId });
          }}
        >
          {t("walkthrough.hud.title")}
        </button>
        <button
          type="button"
          data-testid="render-studio-compare-toggle"
          aria-pressed={compareOpen}
          style={toolBtn(compareOpen)}
          onClick={() => setCompareOpen((v) => !v)}
        >
          {t("renderStudio.compareAb")}
        </button>
        <button
          type="button"
          data-testid="render-studio-capture-a"
          style={toolBtn(false)}
          onClick={() => void handleCaptureSlot("A").catch(() => {})}
        >
          {t("renderStudio.captureSlotA")}
        </button>
        <button
          type="button"
          data-testid="render-studio-capture-b"
          style={toolBtn(false)}
          onClick={() => void handleCaptureSlot("B").catch(() => {})}
        >
          {t("renderStudio.captureSlotB")}
        </button>
        <button
          type="button"
          data-testid="render-studio-capture"
          disabled={capturing}
          style={{ ...toolBtn(true), fontWeight: 600 }}
          onClick={() => void handleCapturePng().catch(() => {})}
        >
          {t("renderStudio.capturePng")}
        </button>
        <button
          type="button"
          data-testid="render-studio-export-usd"
          style={toolBtn(false)}
          onClick={() => void handleExportUsd().catch(() => {})}
        >
          {t("renderStudio.exportUsd")}
        </button>
        <button
          type="button"
          data-testid="render-studio-turntable-zip"
          disabled={capturing}
          style={toolBtn(false)}
          onClick={() => void handleExportTurntableZip().catch(() => {})}
        >
          {t("renderStudio.turntableZip")}
        </button>
        <button
          type="button"
          data-testid="render-studio-batch-bookmarks"
          disabled={capturing || bookmarks.length === 0}
          style={toolBtn(false)}
          onClick={() => void handleExportBookmarksZip().catch(() => {})}
        >
          {t("renderStudio.batchBookmarks")}
        </button>
        {getBimState(drawing) && (
          <>
            <button
              type="button"
              data-testid="render-studio-sync-bim-lights"
              style={toolBtn(false)}
              onClick={() => {
                const bim = getBimState(drawing);
                if (!bim) return;
                const res = syncBimModelToRenderStudio(drawing, bim.model, { applyInteriorRig: true });
                setNotice(`${t("renderStudio.syncBimLights")} (${res.lightCount})`);
              }}
            >
              {t("renderStudio.syncBimLights")}
            </button>
            <button
              type="button"
              data-testid="render-studio-send-to-sheet"
              style={toolBtn(false)}
              onClick={() => void handleSendToSheet().catch(() => {})}
            >
              {t("renderStudio.sendToSheet")}
            </button>
          </>
        )}
        <button
          type="button"
          aria-pressed={rightOpen}
          style={toolBtn(rightOpen)}
          onClick={() => setRightOpen((v) => !v)}
        >
          {t("renderStudio.materialsHeading")}
        </button>
        <button type="button" data-testid="render-studio-back-model" style={toolBtn(false)} onClick={handleBackToModel}>
          {t("renderStudio.backToModel")}
        </button>
      </div>

      {(captureProgress || notice) && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "3px 12px",
            fontSize: 10.5,
            borderBottom: "1px solid var(--border)",
            background: "var(--bg-elev)",
          }}
        >
          <span>
            {captureProgress
              ? [
                  (RESOLUTIONS.find((r) => r.id === resId) ?? RESOLUTIONS[1]!).label,
                  ...(captureProgress.tileIndex !== undefined &&
                  captureProgress.tileCount !== undefined
                    ? [String(captureProgress.tileIndex) + "/" + String(captureProgress.tileCount)]
                    : []),
                  captureProgress.isRaster
                    ? String(captureProgress.done) + "/" + String(captureProgress.total)
                    : String(captureProgress.done) + "/" + String(captureProgress.total) + " spp",
                ].join(" · ")
              : notice}
          </span>
          {capturing && (
            <button
              type="button"
              data-testid="render-studio-capture-cancel"
              style={{ ...toolBtn(false), padding: "1px 8px", fontSize: 10 }}
              onClick={() => captureAbortRef.current?.abort()}
            >
              {t("plot.cancel")}
            </button>
          )}
        </div>
      )}

      {/* 3-Column Body */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", overflow: "hidden" }}>
        {/* Left: Bookmarks & Sun/Environment */}
        {leftOpen && (
          <div
            data-testid="render-studio-env"
            style={{
              width: 240,
              flexShrink: 0,
              borderRight: "1px solid var(--border)",
              background: "var(--bg-panel)",
              overflowY: "auto",
              padding: 10,
              display: "flex",
              flexDirection: "column",
              gap: 12,
              fontSize: 11,
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={sectionHeading}>{t("renderStudio.bookmarksHeading")}</span>
                <button
                  type="button"
                  data-testid="render-studio-save-bookmark"
                  style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                  onClick={handleSaveBookmark}
                >
                  {t("renderStudio.saveBookmark")}
                </button>
              </div>
              {bookmarks.map((bm) => (
                <div
                  key={bm.name}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 4,
                    padding: "4px 6px",
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                  }}
                >
                  <button
                    type="button"
                    style={{
                      flex: 1,
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      background: "transparent",
                      border: "none",
                      color: "var(--text)",
                      textAlign: "left",
                      cursor: "pointer",
                      fontSize: 11,
                      padding: 0,
                      minWidth: 0,
                    }}
                    onClick={() => {
                      if (bm.fov !== undefined || bm.projection !== undefined) {
                        updateLightingState({
                          ...(bm.fov !== undefined ? { fov: bm.fov } : {}),
                          ...(bm.projection !== undefined ? { projection: bm.projection } : {}),
                        });
                      }
                      bus.emit("view3d:glide", {
                        azimuth: bm.orbit.azimuth,
                        elevation: bm.orbit.elevation,
                        roll: bm.orbit.roll,
                        halfHeight: bm.orbit.halfHeight,
                        target: bm.orbit.target,
                        paneId,
                      });
                      if (pathTraceOn) {
                        setPtInteracting(true);
                        if (ptInteractTimerRef.current) window.clearTimeout(ptInteractTimerRef.current);
                        ptInteractTimerRef.current = window.setTimeout(() => {
                          ptInteractTimerRef.current = 0;
                          if (syncPtCameraRef.current) syncPtCameraRef.current();
                          else setPtRev((n) => n + 1);
                        }, 360);
                      }
                    }}
                  >
                    {thumbs[bm.name] && (
                      <img
                        src={thumbs[bm.name]}
                        alt=""
                        style={{ width: 40, height: 24, objectFit: "cover", borderRadius: 2, border: "1px solid var(--border)", flexShrink: 0 }}
                      />
                    )}
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{bm.name}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={t("sheetStudio.delete")}
                    style={{ background: "transparent", border: "none", color: "var(--text-dim)", cursor: "pointer" }}
                    onClick={() => removeCameraBookmark(drawing.id, bm.name)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <div
              data-testid="render-studio-env-gallery"
              style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 10 }}
            >
              <span style={sectionHeading}>{t("renderStudio.envGallery.heading")}</span>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
                {ENVIRONMENT_LOOK_PRESETS.map((look) => {
                  const active = activeEnvLook === look.id;
                  return (
                    <button
                      key={look.id}
                      type="button"
                      data-testid={"render-studio-env-look-" + look.id}
                      aria-pressed={active}
                      onClick={() => {
                        setActiveEnvLook(look.id);
                        applyEnvironmentLook(look.id);
                      }}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        padding: 0,
                        borderRadius: 4,
                        overflow: "hidden",
                        border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                        background: "var(--bg)",
                        color: "var(--text)",
                        cursor: "pointer",
                      }}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          width: "100%",
                          height: 22,
                          background: `linear-gradient(180deg, ${look.swatch[0]} 0%, ${look.swatch[1]} 65%, ${look.swatch[2]} 100%)`,
                        }}
                      />
                      <span
                        style={{
                          fontSize: 9.5,
                          padding: "2px 4px",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          textAlign: "left",
                          width: "100%",
                        }}
                      >
                        {t(ENV_LOOK_KEYS[look.id])}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              data-testid="render-studio-stylization"
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                borderTop: "1px solid var(--border)",
                paddingTop: 10,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                <span style={sectionHeading}>{t("renderStudio.style.heading")}</span>
                <div style={{ display: "flex", gap: 3 }}>
                  {pathTraceOn && (
                    <button
                      type="button"
                      data-testid="render-studio-contact-sheet"
                      style={{ ...toolBtn(false), padding: "1px 6px", fontSize: 9.5 }}
                      onClick={() => void handleExportContactSheet().catch(() => {})}
                    >
                      {t("renderStudio.style.contactSheet")}
                    </button>
                  )}
                  {isStylizationActive(st) && (
                    <button
                      type="button"
                      data-testid="render-studio-style-reset"
                      style={{ ...toolBtn(false), padding: "1px 6px", fontSize: 9.5 }}
                      onClick={() => updateLightingState({ stylization: DEFAULT_STYLIZATION_STATE })}
                    >
                      {t("renderStudio.style.reset")}
                    </button>
                  )}
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 4 }}>
                {STYLIZATION_MODES.map((mode) => {
                  const active = st.mode === mode;
                  const sw = STYLIZATION_SWATCHES[mode];
                  return (
                    <button
                      key={mode}
                      type="button"
                      data-testid={"render-studio-style-" + mode}
                      aria-pressed={active}
                      onClick={() => {
                        updateLightingState({ stylization: { mode } });
                        if (mode !== "photoreal" && !pathTraceOn) {
                          setPathTraceOn(true);
                        }
                      }}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        padding: 0,
                        borderRadius: 4,
                        overflow: "hidden",
                        border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                        background: "var(--bg)",
                        color: "var(--text)",
                        cursor: "pointer",
                      }}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          width: "100%",
                          height: 18,
                          background: `linear-gradient(135deg, ${sw[0]} 0%, ${sw[1]} 55%, ${sw[2]} 100%)`,
                        }}
                      />
                      <span
                        style={{
                          fontSize: 9,
                          padding: "2px 3px",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          textAlign: "left",
                          width: "100%",
                        }}
                      >
                        {t(STYLE_MODE_KEYS[mode])}
                      </span>
                    </button>
                  );
                })}
              </div>
              <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                <span style={{ color: "var(--text-dim)" }}>
                  {t("renderStudio.style.outline") + ": " + Math.round(st.outlineStrength * 100) + "%"}
                </span>
                <input
                  type="range"
                  data-testid="render-studio-style-outline"
                  min={0}
                  max={1}
                  step={0.05}
                  value={st.outlineStrength}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    updateLightingState({ stylization: { outlineStrength: v } });
                    if (v > 0 && !pathTraceOn) setPathTraceOn(true);
                  }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                <span style={{ color: "var(--text-dim)" }}>
                  {t("renderStudio.style.paperGrain") + ": " + Math.round(st.paperGrain * 100) + "%"}
                </span>
                <input
                  type="range"
                  data-testid="render-studio-style-grain"
                  min={0}
                  max={1}
                  step={0.05}
                  value={st.paperGrain}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    updateLightingState({ stylization: { paperGrain: v } });
                    if (v > 0 && !pathTraceOn) setPathTraceOn(true);
                  }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                <span style={{ color: "var(--text-dim)" }}>
                  {t("renderStudio.style.depthMist") + ": " + Math.round(st.depthMist * 100) + "%"}
                </span>
                <input
                  type="range"
                  data-testid="render-studio-style-mist"
                  min={0}
                  max={1}
                  step={0.05}
                  value={st.depthMist}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    updateLightingState({ stylization: { depthMist: v } });
                    if (v > 0 && !pathTraceOn) setPathTraceOn(true);
                  }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("renderStudio.style.colorGrade")}</span>
                <Select
                  ariaLabel={t("renderStudio.style.colorGrade")}
                  value={st.colorGrade}
                  options={COLOR_GRADE_MODES.map((g) => ({ value: g, label: t(COLOR_GRADE_KEYS[g]) }))}
                  onChange={(v) => {
                    const grade = v as ColorGradeMode;
                    updateLightingState({ stylization: { colorGrade: grade } });
                    if (grade !== "none" && !pathTraceOn) setPathTraceOn(true);
                  }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                <span style={{ color: "var(--text-dim)" }}>
                  {t("renderStudio.style.shadowCut") + ": " + Math.round((st.shadowCut ?? 0.46) * 100) + "%"}
                </span>
                <input
                  type="range"
                  data-testid="render-studio-style-shadow-cut"
                  min={0.05}
                  max={0.95}
                  step={0.01}
                  value={st.shadowCut ?? 0.46}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    updateLightingState({ stylization: { shadowCut: v } });
                    if (!pathTraceOn) setPathTraceOn(true);
                  }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("renderStudio.style.hatchPattern")}</span>
                <Select
                  ariaLabel={t("renderStudio.style.hatchPattern")}
                  value={st.hatchPattern ?? "none"}
                  options={HATCH_PATTERN_MODES.map((h) => ({ value: h, label: t(HATCH_PATTERN_KEYS[h]) }))}
                  onChange={(v) => {
                    const pat = v as HatchPatternMode;
                    updateLightingState({ stylization: { hatchPattern: pat } });
                    if (pat !== "none" && !pathTraceOn) setPathTraceOn(true);
                  }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                <span style={{ color: "var(--text-dim)" }}>
                  {t("renderStudio.style.chromaticAberration") + ": " + Math.round((st.chromaticAberration ?? 0) * 100) + "%"}
                </span>
                <input
                  type="range"
                  data-testid="render-studio-style-ca"
                  min={0}
                  max={1}
                  step={0.05}
                  value={st.chromaticAberration ?? 0}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    updateLightingState({ stylization: { chromaticAberration: v } });
                    if (v > 0 && !pathTraceOn) setPathTraceOn(true);
                  }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                <span style={{ color: "var(--text-dim)" }}>
                  {t("renderStudio.style.parallax") + ": " + Math.round((st.parallaxStrength ?? 0) * 100) + "%"}
                </span>
                <input
                  type="range"
                  data-testid="render-studio-style-parallax"
                  min={0}
                  max={1}
                  step={0.05}
                  value={st.parallaxStrength ?? 0}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    updateLightingState({ stylization: { parallaxStrength: v } });
                    if (v > 0 && !pathTraceOn) setPathTraceOn(true);
                  }}
                />
                {(st.parallaxStrength ?? 0) > 0.001 && (
                  <span style={{ fontSize: 9, color: "var(--text-dim)" }}>
                    {t("renderStudio.style.parallaxHint")}
                  </span>
                )}
                {pathTraceOn && (
                  <button
                    type="button"
                    data-testid="render-studio-parallax-zip"
                    style={{ ...toolBtn(false), marginTop: 2, padding: "2px 6px", fontSize: 9.5 }}
                    onClick={() => void handleExportParallaxLoop().catch(() => {})}
                  >
                    {t("renderStudio.style.parallaxZip")}
                  </button>
                )}
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("renderPanel.camera.guide")}</span>
                <Select
                  ariaLabel={t("renderPanel.camera.guide")}
                  value={rig.compositionGuide}
                  options={COMPOSITION_GUIDES.map((g) => ({ value: g, label: t(COMP_GUIDE_KEYS[g]) }))}
                  onChange={(v) => updateLightingState({ compositionGuide: v as CompositionGuide })}
                />
              </label>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
              <span style={sectionHeading}>{t("renderStudio.environmentHeading")}</span>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("renderStudio.solarDates")}</span>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 3 }}>
                  {SOLAR_DATE_PRESETS.map((dp) => (
                    <button
                      key={dp.id}
                      type="button"
                      data-testid={"render-studio-solar-" + dp.id}
                      style={{ ...toolBtn(rig.solar.month === dp.month && rig.solar.day === dp.day), padding: "3px 4px", fontSize: 10 }}
                      onClick={() => updateLightingState({ solar: { month: dp.month, day: dp.day } })}
                    >
                      {t(SOLAR_DATE_KEY[dp.id])}
                    </button>
                  ))}
                </div>
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("renderStudio.turntable") + ": " + turntableDeg + "°"}</span>
                <input
                  type="range"
                  data-testid="render-studio-turntable"
                  min={0}
                  max={360}
                  step={5}
                  value={turntableDeg}
                  onChange={(e) => {
                    const deg = Number(e.target.value);
                    setTurntableDeg(deg);
                    bus.emit("view3d:glide", {
                      azimuth: (deg * Math.PI) / 180,
                      elevation: 0.45,
                      paneId,
                    });
                    if (pathTraceOn) {
                      setPtInteracting(true);
                      if (ptInteractTimerRef.current) window.clearTimeout(ptInteractTimerRef.current);
                      ptInteractTimerRef.current = window.setTimeout(() => {
                        ptInteractTimerRef.current = 0;
                        if (syncPtCameraRef.current) syncPtCameraRef.current();
                        else setPtRev((n) => n + 1);
                      }, 180);
                    }
                  }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("renderPanel.solar.time") + ": " + rig.solar.hour.toFixed(1)}</span>
                <input
                  type="range"
                  min={5}
                  max={21}
                  step={0.25}
                  value={rig.solar.hour}
                  onChange={(e) =>
                    updateLightingState({ solar: { hour: Number(e.target.value) } })
                  }
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("renderPanel.slider.exposure") + ": " + rig.exposure.toFixed(2)}</span>
                <input
                  type="range"
                  min={0.3}
                  max={2.4}
                  step={0.05}
                  value={rig.exposure}
                  onChange={(e) => updateLightingState({ exposure: Number(e.target.value) })}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ color: "var(--text-dim)" }}>
                  {t("renderStudio.post.bloom") + ": " + (rig.bloomIntensity ?? 0).toFixed(2)}
                </span>
                <input
                  type="range"
                  data-testid="render-studio-bloom"
                  min={0}
                  max={1}
                  step={0.05}
                  value={rig.bloomIntensity ?? 0}
                  onChange={(e) => updateLightingState({ bloomIntensity: Number(e.target.value) })}
                />
              </label>
              <Select
                ariaLabel={t("renderStudio.environmentHeading")}
                value={rig.skyMode}
                options={SKY_MODES.map((m) => ({ value: m, label: m }))}
                onChange={(val) => updateLightingState({ skyMode: val as SkyMode })}
              />
              <Select
                ariaLabel={t("renderStudio.environmentHeading")}
                value={rig.backdropMode}
                options={BACKDROP_MODES.map((m) => ({ value: m, label: m }))}
                onChange={(val) => updateLightingState({ backdropMode: val as BackdropMode })}
              />
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={rig.shadowsEnabled}
                  onChange={(e) => updateLightingState({ shadowsEnabled: e.target.checked })}
                />
                <span>{t("renderPanel.toggle.shadows")}</span>
              </label>
              <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                <button
                  type="button"
                  data-testid="render-studio-load-hdr"
                  style={{ ...toolBtn(Boolean(rig.customEnvUrl)), flex: 1 }}
                  onClick={() => hdrInputRef.current?.click()}
                >
                  {rig.customEnvName ? rig.customEnvName : t("renderStudio.hdr.load")}
                </button>
                {rig.customEnvUrl && (
                  <button
                    type="button"
                    data-testid="render-studio-clear-hdr"
                    style={toolBtn(false)}
                    onClick={() => {
                      const prev = rig.customEnvUrl;
                      if (prev) {
                        setCustomPathTraceHdr(prev, null);
                        if (prev.startsWith("blob:") && typeof URL !== "undefined") {
                          URL.revokeObjectURL(prev);
                        }
                      }
                      updateLightingState({ customEnvUrl: null, customEnvName: null });
                    }}
                  >
                    {t("renderStudio.hdr.clear")}
                  </button>
                )}
                <input
                  ref={hdrInputRef}
                  type="file"
                  accept=".hdr"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleLoadHdrFile(f).catch(() => {});
                    e.target.value = "";
                  }}
                />
              </div>
              {rig.customEnvUrl && (
                <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                  <span style={{ color: "var(--text-dim)" }}>
                    {t("renderStudio.hdr.rotation") + ": " + String(Math.round(rig.envRotationDeg ?? 0)) + "°"}
                  </span>
                  <input
                    type="range"
                    data-testid="render-studio-hdr-rotation"
                    min={0}
                    max={360}
                    step={5}
                    value={rig.envRotationDeg ?? 0}
                    onChange={(e) => updateLightingState({ envRotationDeg: Number(e.target.value) })}
                  />
                </label>
              )}
            </div>

            <div
              data-testid="render-studio-lights"
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                borderTop: "1px solid var(--border)",
                paddingTop: 10,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={sectionHeading}>{t("renderStudio.lights.heading")}</span>
                <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
                  {String(rig.sceneLights.length)}
                </span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 3 }}>
                <button
                  type="button"
                  data-testid="render-studio-add-light-point"
                  style={{ ...toolBtn(false), padding: "3px 4px", fontSize: 10 }}
                  onClick={() => void handleAddLight("point").catch(() => {})}
                >
                  {"+ " + t("renderStudio.lights.point")}
                </button>
                <button
                  type="button"
                  data-testid="render-studio-add-light-spot"
                  style={{ ...toolBtn(false), padding: "3px 4px", fontSize: 10 }}
                  onClick={() => void handleAddLight("spot").catch(() => {})}
                >
                  {"+ " + t("renderStudio.lights.spot")}
                </button>
                <button
                  type="button"
                  data-testid="render-studio-add-light-area"
                  style={{ ...toolBtn(false), padding: "3px 4px", fontSize: 10 }}
                  onClick={() => void handleAddLight("area").catch(() => {})}
                >
                  {"+ " + t("renderStudio.lights.area")}
                </button>
              </div>
              <button
                type="button"
                data-testid="render-studio-place-light"
                aria-pressed={placeLightKind !== null}
                style={{ ...toolBtn(placeLightKind !== null), fontSize: 10, padding: "3px 6px" }}
                onClick={() => {
                  setPickFocusOn(false);
                  setPlaceLightKind((cur) => (cur ? null : "point"));
                }}
              >
                {placeLightKind ? t("renderStudio.lights.placeActive") : t("renderStudio.lights.place")}
              </button>
              {rig.sceneLights.length === 0 ? (
                <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
                  {t("renderStudio.lights.empty")}
                </div>
              ) : (
                rig.sceneLights.map((lt) => (
                  <div
                    key={lt.id}
                    data-testid={"render-studio-light-" + lt.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                      padding: "5px 6px",
                      borderRadius: 4,
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                      fontSize: 10,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                      <input
                        type="checkbox"
                        checked={lt.enabled}
                        aria-label={lt.name}
                        onChange={(e) => updateSceneLight(lt.id, { enabled: e.target.checked })}
                      />
                      <span
                        style={{
                          flex: 1,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          fontWeight: 600,
                        }}
                      >
                        {lt.name}
                      </span>
                      <input
                        type="color"
                        value={intHexToCss(lt.color)}
                        aria-label={lt.name}
                        style={{ width: 22, height: 18, padding: 0, border: "none", background: "transparent", cursor: "pointer" }}
                        onChange={(e) => updateSceneLight(lt.id, { color: cssHexToInt(e.target.value) })}
                      />
                      <button
                        type="button"
                        aria-label={t("sheetStudio.delete")}
                        style={{ background: "transparent", border: "none", color: "var(--text-dim)", cursor: "pointer" }}
                        onClick={() => removeSceneLight(lt.id)}
                      >
                        ×
                      </button>
                    </div>
                    <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                      <span style={{ color: "var(--text-dim)" }}>
                        {t("renderStudio.lights.intensity") + ": " + lt.intensity.toFixed(1)}
                      </span>
                      <input
                        type="range"
                        min={0.5}
                        max={60}
                        step={0.5}
                        value={lt.intensity}
                        onChange={(e) => updateSceneLight(lt.id, { intensity: Number(e.target.value) })}
                      />
                    </label>
                    {lt.kind === "spot" && (
                      <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                        <span style={{ color: "var(--text-dim)" }}>
                          {t("renderStudio.lights.cone") + ": " + Math.round(lt.angleDeg ?? 35) + "°"}
                        </span>
                        <input
                          type="range"
                          min={10}
                          max={85}
                          step={1}
                          value={lt.angleDeg ?? 35}
                          onChange={(e) => updateSceneLight(lt.id, { angleDeg: Number(e.target.value) })}
                        />
                      </label>
                    )}
                    {lt.kind === "area" && (
                      <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                        <span style={{ color: "var(--text-dim)" }}>
                          {t("renderStudio.lights.size") + ": " + Math.round(lt.width ?? 1200)}
                        </span>
                        <input
                          type="range"
                          min={200}
                          max={4000}
                          step={50}
                          value={lt.width ?? 1200}
                          onChange={(e) => {
                            const w = Number(e.target.value);
                            updateSceneLight(lt.id, { width: w, height: Math.round(w * 0.5) });
                          }}
                        />
                      </label>
                    )}
                  </div>
                ))
              )}
            </div>

            {pathTraceOn && (
              <div
                data-testid="render-studio-pt-controls"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  borderTop: "1px solid var(--border)",
                  paddingTop: 10,
                }}
              >
                <span style={sectionHeading}>{t("renderStudio.pt.toggle")}</span>
                <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ color: "var(--text-dim)" }}>{t("renderStudio.pt.samples")}</span>
                  <Select
                    ariaLabel={t("renderStudio.pt.samples")}
                    value={String(ptSamples)}
                    options={PT_SAMPLE_OPTIONS.map((n) => ({ value: String(n), label: String(n) }))}
                    onChange={(v) => setPtSamples(Number(v) || 64)}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ color: "var(--text-dim)" }}>{t("renderStudio.pt.bounces")}</span>
                  <Select
                    ariaLabel={t("renderStudio.pt.bounces")}
                    value={String(ptBounces)}
                    options={PT_BOUNCE_OPTIONS.map((n) => ({ value: String(n), label: String(n) }))}
                    onChange={(v) => setPtBounces(Number(v) || 4)}
                  />
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    data-testid="render-studio-pt-denoise"
                    checked={ptDenoise}
                    onChange={(e) => setPtDenoise(e.target.checked)}
                  />
                  <span>{t("renderStudio.pt.denoise")}</span>
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ color: "var(--text-dim)" }}>
                    {t("renderStudio.pt.dofAperture") + ": " + (rig.dofAperture ?? 0).toFixed(2)}
                  </span>
                  <input
                    type="range"
                    data-testid="render-studio-pt-dof-aperture"
                    min={0}
                    max={1}
                    step={0.05}
                    value={rig.dofAperture ?? 0}
                    onChange={(e) => updateLightingState({ dofAperture: Number(e.target.value) })}
                  />
                </label>
                {(rig.dofAperture ?? 0) > 0 && (
                  <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ color: "var(--text-dim)" }}>
                      {t("renderStudio.pt.dofFocus") + ": " + (rig.dofFocusScale ?? 1).toFixed(2) + "×"}
                    </span>
                    <input
                      type="range"
                      data-testid="render-studio-pt-dof-focus"
                      min={0.25}
                      max={2.5}
                      step={0.05}
                      value={rig.dofFocusScale ?? 1}
                      onChange={(e) => updateLightingState({ dofFocusScale: Number(e.target.value) })}
                    />
                  </label>
                )}
                <div style={{ display: "flex", gap: 4 }}>
                  <button
                    type="button"
                    data-testid="render-studio-pick-focus"
                    aria-pressed={pickFocusOn}
                    style={{ ...toolBtn(pickFocusOn), flex: 1 }}
                    onClick={() => {
                      setPlaceLightKind(null);
                      setPickFocusOn((v) => !v);
                    }}
                  >
                    {pickFocusOn ? t("renderStudio.pt.pickFocusActive") : t("renderStudio.pt.pickFocus")}
                  </button>
                  <button
                    type="button"
                    data-testid="render-studio-rt-bench"
                    disabled={rtBenchRunning}
                    style={{ ...toolBtn(false), flex: 1 }}
                    onClick={() => void handleRunRtBenchmark().catch(() => {})}
                  >
                    {rtBenchRunning ? t("renderStudio.rtBench.running") : t("renderStudio.rtBench.run")}
                  </button>
                </div>
                {rtBenchResult && (
                  <div
                    data-testid="render-studio-rt-bench-result"
                    style={{
                      padding: "4px 6px",
                      borderRadius: 4,
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                      fontSize: 10,
                      color: "var(--text-dim)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 2,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    <strong style={{ color: "var(--text)" }}>
                      {rtBenchResult.capabilities.adapterName}
                    </strong>
                    <span>
                      {[
                        rtBenchResult.capabilities.backendApi || rtBenchResult.capabilities.backend,
                        rtBenchResult.capabilities.denoiser ?? "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    <span>
                      {[
                        t("renderStudio.pt.msPerSpp", {
                          ms:
                            rtBenchResult.avgSampleMs < 10
                              ? rtBenchResult.avgSampleMs.toFixed(1)
                              : String(Math.round(rtBenchResult.avgSampleMs)),
                        }),
                        t("renderStudio.pt.mraysPerSec", {
                          mrays: (rtBenchResult.raysPerSec / 1e6).toFixed(1),
                        }),
                      ].join(" · ")}
                    </span>
                  </div>
                )}
                <div style={{ display: "flex", gap: 4 }}>
                  <button
                    type="button"
                    data-testid="render-studio-pt-pause"
                    style={{ ...toolBtn(ptPaused), flex: 1 }}
                    onClick={() => setPtPaused((v) => !v)}
                  >
                    {ptPaused ? t("renderStudio.pt.resume") : t("renderStudio.pt.pause")}
                  </button>
                  <button
                    type="button"
                    data-testid="render-studio-pt-resync"
                    style={{ ...toolBtn(false), flex: 1 }}
                    onClick={() => setPtRev((n) => n + 1)}
                  >
                    {t("renderStudio.pt.resync")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Center: Live 3D PBR Viewport */}
        <div
          ref={vpWrapRef}
          onPointerMove={(e) => {
            if (!pathTraceOn || (st.parallaxStrength ?? 0) <= 0.001 || e.buttons !== 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width < 10 || rect.height < 10) return;
            const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width - 0.5) * 2));
            const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height - 0.5) * 2));
            parallaxPendingRef.current = { x: nx, y: ny };
            if (parallaxRafRef.current) return;
            parallaxRafRef.current = requestAnimationFrame(() => {
              parallaxRafRef.current = 0;
              const p = parallaxPendingRef.current;
              if (!p || !syncPtPostRef.current) return;
              syncPtPostRef.current(p);
            });
          }}
          onPointerLeave={() => {
            if (!pathTraceOn || (st.parallaxStrength ?? 0) <= 0.001) return;
            syncPtPostRef.current?.({ x: 0, y: 0 });
          }}
          onClickCapture={(e) => {
            if (placeLightKind) {
              e.preventDefault();
              e.stopPropagation();
              void handlePlaceLightAt(e.clientX, e.clientY).catch(() => {});
              return;
            }
            if (!pickFocusOn) return;
            e.preventDefault();
            e.stopPropagation();
            void handlePickFocusAt(e.clientX, e.clientY).catch(() => {});
          }}
          onDragOver={(e) => {
            if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes("Files")) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }
          }}
          onDrop={(e) => {
            const hdrFile = Array.from(e.dataTransfer?.files ?? []).find((f) => /\.hdr$/i.test(f.name));
            if (!hdrFile) return;
            e.preventDefault();
            e.stopPropagation();
            void handleLoadHdrFile(hdrFile).catch(() => {});
          }}
          style={{ flex: 1, minWidth: 0, position: "relative", cursor: pickFocusOn || placeLightKind ? "crosshair" : undefined }}
        >
          <Suspense
            fallback={
              <div style={{ padding: 16, color: "var(--text-dim)" }}>{t("shell.loading3d")}</div>
            }
          >
            <View3D drawing={drawing} session={session} paneId={paneId} />
          </Suspense>
          {pathTraceOn && (
            <>
              <canvas
                ref={ptCanvasRef}
                data-testid="render-studio-pt-canvas"
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "contain",
                  background: "var(--bg)",
                  pointerEvents: "none",
                  opacity: ptInteracting ? 0 : 1,
                  transition: ptInteracting ? "none" : "opacity 120ms ease-out",
                }}
              />
              {(() => {
                const backendLabel =
                  ptCaps?.backend === "native-hw-rt"
                    ? t("renderStudio.pt.hwRtBadge")
                    : ptCaps?.backend === "webgl2-gpu"
                      ? t("renderStudio.pt.gpuBadge")
                      : t("renderStudio.pt.cpuBadge");
                const denoiserLabel = !ptDenoise
                  ? t("renderPanel.clip.off")
                  : ptCaps?.denoiser === "optix-ai"
                    ? t("renderStudio.pt.optixBadge")
                    : t("renderStudio.pt.atrousBadge");
                const msText =
                  ptMetrics && ptMetrics.avgSampleMs > 0 && ptSamplesDone >= 2
                    ? t("renderStudio.pt.msPerSpp", {
                        ms:
                          ptMetrics.avgSampleMs < 10
                            ? ptMetrics.avgSampleMs.toFixed(1)
                            : String(Math.round(ptMetrics.avgSampleMs)),
                      })
                    : null;
                const raysText =
                  ptMetrics && ptMetrics.raysPerSec > 0 && ptSamplesDone >= 2
                    ? t("renderStudio.pt.mraysPerSec", { mrays: (ptMetrics.raysPerSec / 1e6).toFixed(1) })
                    : null;
                const adapterParts = [
                  ptCaps?.backendApi,
                  ptCaps?.adapterName,
                  ptCaps?.driverInfo,
                ].filter(Boolean);
                const tooltipParts = [
                  backendLabel,
                  ...adapterParts,
                  `${t("renderStudio.pt.denoise")}: ${denoiserLabel}`,
                  `${ptSamplesDone}/${ptSamples} spp`,
                  `${ptBounces} ${t("renderStudio.pt.bounces").toLowerCase()}`,
                  ...(msText ? [msText] : []),
                  ...(raysText ? [raysText] : []),
                ];
                return (
                  <div
                    data-testid="render-studio-pt-status"
                    title={tooltipParts.join(" · ")}
                    style={{
                      position: "absolute",
                      top: 10,
                      left: 10,
                      padding: "3px 8px",
                      borderRadius: 4,
                      fontSize: 10.5,
                      background: "var(--hud-bg)",
                      color: "var(--hud-text)",
                      border: "1px solid var(--hud-border)",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    <span style={{ fontWeight: 600 }}>{backendLabel}</span>
                    {ptDenoise && (
                      <span style={{ opacity: 0.9, fontWeight: 600 }}>{denoiserLabel}</span>
                    )}
                    <span>{`${ptSamplesDone}/${ptSamples} spp`}</span>
                    {msText && <span style={{ opacity: 0.85 }}>{msText}</span>}
                  </div>
                );
              })()}
            </>
          )}
          <div
            data-testid="render-studio-nav-hint"
            style={{
              position: "absolute",
              bottom: 10,
              left: 10,
              padding: "3px 8px",
              borderRadius: 4,
              fontSize: 10,
              background: "var(--hud-bg)",
              color: "var(--hud-text)",
              border: "1px solid var(--hud-border)",
              opacity: 0.8,
              pointerEvents: "none",
              userSelect: "none",
            }}
          >
            {t("renderStudio.navHint")}
          </div>
          {rig.compositionGuide !== "none" && (
            <svg
              data-testid="render-studio-composition-guide"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                pointerEvents: "none",
                zIndex: 4,
              }}
            >
              {(rig.compositionGuide === "thirds" ? [33.33, 66.67] : [38.2, 61.8]).map((pos) => (
                <g key={pos}>
                  <line x1={pos} y1={0} x2={pos} y2={100} stroke="rgba(255,255,255,0.55)" strokeWidth={0.25} vectorEffect="non-scaling-stroke" />
                  <line x1={0} y1={pos} x2={100} y2={pos} stroke="rgba(255,255,255,0.55)" strokeWidth={0.25} vectorEffect="non-scaling-stroke" />
                </g>
              ))}
            </svg>
          )}
          {compareOpen && (
            <div
              data-testid="render-studio-compare-view"
              style={{
                position: "absolute",
                inset: 12,
                background: "var(--bg-panel)",
                border: "1px solid var(--border)",
                borderRadius: 6,
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                zIndex: 8,
              }}
            >
              <div
                onPointerDown={(e) => {
                  if (!slotA || !slotB) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const update = (cx: number) => {
                    const pct = Math.max(0, Math.min(100, ((cx - rect.left) / Math.max(1, rect.width)) * 100));
                    setSplitPct(pct);
                  };
                  e.currentTarget.setPointerCapture(e.pointerId);
                  update(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
                  setSplitPct(pct);
                }}
                onPointerUp={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }}
                style={{
                  flex: 1,
                  position: "relative",
                  minHeight: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: slotA && slotB ? "ew-resize" : "default",
                  userSelect: "none",
                }}
              >
                {slotA && slotB ? (
                  <>
                    <img src={slotB} alt={t("renderStudio.slotB")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", pointerEvents: "none" }} />
                    <img
                      src={slotA}
                      alt={t("renderStudio.slotA")}
                      draggable={false}
                      style={{
                        position: "absolute",
                        inset: 0,
                        width: "100%",
                        height: "100%",
                        objectFit: "contain",
                        clipPath: "inset(0 " + String(100 - splitPct) + "% 0 0)",
                        pointerEvents: "none",
                      }}
                    />
                    <div
                      data-testid="render-studio-compare-divider"
                      style={{
                        position: "absolute",
                        top: 0,
                        bottom: 0,
                        left: String(splitPct) + "%",
                        width: 2,
                        marginLeft: -1,
                        background: "rgba(255,255,255,0.92)",
                        boxShadow: "0 0 6px rgba(0,0,0,0.65)",
                        pointerEvents: "none",
                      }}
                    >
                      <span
                        style={{
                          position: "absolute",
                          top: "50%",
                          left: "50%",
                          transform: "translate(-50%, -50%)",
                          width: 20,
                          height: 28,
                          borderRadius: 10,
                          background: "rgba(15,23,42,0.88)",
                          border: "1px solid rgba(255,255,255,0.9)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "#f8fafc",
                          fontSize: 10,
                        }}
                      >
                        ⇔
                      </span>
                    </div>
                    <span style={{ position: "absolute", top: 8, left: 8, padding: "2px 6px", fontSize: 10, borderRadius: 3, background: "var(--hud-bg)", color: "var(--hud-text)", border: "1px solid var(--hud-border)", pointerEvents: "none" }}>
                      {t("renderStudio.slotA")}
                    </span>
                    <span style={{ position: "absolute", top: 8, right: 8, padding: "2px 6px", fontSize: 10, borderRadius: 3, background: "var(--hud-bg)", color: "var(--hud-text)", border: "1px solid var(--hud-border)", pointerEvents: "none" }}>
                      {t("renderStudio.slotB")}
                    </span>
                  </>
                ) : (
                  <div style={{ padding: 16, fontSize: 12, color: "var(--text-dim)", textAlign: "center", maxWidth: 380 }}>
                    {t("renderStudio.compareHint")}
                  </div>
                )}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderTop: "1px solid var(--border)", background: "var(--bg)" }}>
                <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{t("renderStudio.slotA")}</span>
                <input
                  type="range"
                  data-testid="render-studio-compare-slider"
                  min={0}
                  max={100}
                  value={splitPct}
                  onChange={(e) => setSplitPct(Number(e.target.value))}
                  style={{ flex: 1 }}
                />
                <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{t("renderStudio.slotB")}</span>
                {pathTraceOn && (
                  <button
                    type="button"
                    data-testid="render-studio-compare-live-style"
                    style={{ ...toolBtn(false), padding: "2px 8px", fontSize: 10 }}
                    onClick={() => void handleLiveStyleCompare().catch(() => {})}
                  >
                    {t("renderStudio.compareLiveStyle")}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Materials & Swatches */}
        {rightOpen && (
          <div
            data-testid="render-studio-materials"
            onDragOver={(e) => {
              if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes("Files")) {
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = "copy";
              }
            }}
            onDrop={(e) => {
              const files = Array.from(e.dataTransfer?.files ?? []);
              if (files.length === 0) return;
              if (!files.some((f) => /\.(mtlx|zip|png|jpe?g|webp)$/i.test(f.name))) return;
              e.preventDefault();
              e.stopPropagation();
              void handleImportPbrFiles(files).catch(() => {});
            }}
            style={{
              width: 240,
              flexShrink: 0,
              borderLeft: "1px solid var(--border)",
              background: "var(--bg-panel)",
              overflowY: "auto",
              padding: 10,
              display: "flex",
              flexDirection: "column",
              gap: 8,
              fontSize: 11,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
              <span style={sectionHeading}>{t("renderStudio.materialsHeading")}</span>
              <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
                {t("renderStudio.selectedCount", { count: String(drawing.selected.size) })}
              </span>
            </div>
            <button
              type="button"
              data-testid="render-studio-click-assign"
              aria-pressed={clickAssign}
              style={{ ...toolBtn(clickAssign), fontSize: 10.5, padding: "3px 7px" }}
              onClick={() => setClickAssign((v) => !v)}
            >
              {t("renderStudio.clickToAssign")}
            </button>
            <div style={{ display: "flex", gap: 4 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Select
                  ariaLabel={t("renderStudio.materialsHeading")}
                  value={presetMat}
                  options={MATERIAL_PRESET_NAMES.map((name) => ({ value: name, label: name }))}
                  onChange={(val) => setPresetMat(val as MaterialPresetName)}
                />
              </div>
              <button
                type="button"
                data-testid="render-studio-add-material"
                style={toolBtn(false)}
                onClick={handleAddPresetMaterial}
              >
                +
              </button>
            </div>
            <button
              type="button"
              data-testid="render-studio-import-pbr"
              style={{ ...toolBtn(false), fontSize: 10.5, padding: "3px 7px" }}
              onClick={() => pbrInputRef.current?.click()}
            >
              {t("materialsPanel.btn.importPbr")}
            </button>
            <input
              ref={pbrInputRef}
              type="file"
              multiple
              accept=".mtlx,.zip,image/png,image/jpeg,image/webp"
              style={{ display: "none" }}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (files.length > 0) void handleImportPbrFiles(files).catch(() => {});
              }}
            />
            <div style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 6 }}>
              <button
                type="button"
                aria-expanded={presetGalleryOpen}
                onClick={() => setPresetGalleryOpen((v) => !v)}
                style={{
                  ...sectionHeading,
                  background: "transparent",
                  border: "none",
                  padding: 0,
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                {(presetGalleryOpen ? "▾ " : "▸ ") + t("materialsPanel.presets.heading")}
              </button>
              {presetGalleryOpen && (
                <div data-testid="render-studio-preset-gallery">
                  <MaterialPresetGallery
                    onPickPreset={handleAddSpecificPreset}
                    libraryItems={libraryItems}
                    onPickLibrary={handleImportLibraryEntry}
                    compact
                  />
                </div>
              )}
            </div>
            {materials.length === 0 ? (
              <div style={{ color: "var(--text-dim)", fontSize: 11 }}>
                {t("renderStudio.noMaterials")}
              </div>
            ) : (
              materials.map((m) => {
                const isEditing = editingMatId === m.id;
                const roughVal = m.pbr?.roughness ?? Math.max(0.05, Math.min(1, 1 - ((m.shine ?? 128) / 255) * 0.75));
                const metalVal = m.pbr?.metallic ?? (m.reflectivity ?? 0);
                const opacVal = m.pbr?.opacity ?? Math.max(0.05, 1 - (m.transparency ?? 0));
                const iorVal = m.pbr?.opacityIor ?? 1.5;
                return (
                  <div
                    key={m.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                      padding: "5px 6px",
                      borderRadius: 4,
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                    }}
                  >
                    <div
                      onClick={() => {
                        if (clickAssign && drawing.selected.size > 0) handleAssignMaterial(m.id);
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        cursor: clickAssign ? "pointer" : "default",
                      }}
                    >
                      <span
                        style={{
                          width: 14,
                          height: 14,
                          borderRadius: 2,
                          background: rgbToHex(m.diffuse.r, m.diffuse.g, m.diffuse.b),
                          border: "1px solid var(--border)",
                          flexShrink: 0,
                        }}
                      />
                      <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {m.name}
                      </span>
                      <button
                        type="button"
                        data-testid={"render-studio-edit-mat-" + m.id}
                        aria-pressed={isEditing}
                        style={{ ...toolBtn(isEditing), padding: "2px 5px", fontSize: 10 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingMatId(isEditing ? null : m.id);
                        }}
                      >
                        {t("renderStudio.mat.edit")}
                      </button>
                      <button
                        type="button"
                        data-testid={"render-studio-shader-nodes-" + m.id}
                        style={{ ...toolBtn(false), padding: "2px 5px", fontSize: 10 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setShaderMatId(m.id);
                        }}
                      >
                        {t("materialsPanel.btn.shaderNodes")}
                      </button>
                      <button
                        type="button"
                        disabled={drawing.selected.size === 0}
                        style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                        onClick={() => handleAssignMaterial(m.id)}
                      >
                        {t("renderStudio.assignSelected")}
                      </button>
                    </div>
                    {isEditing && (
                      <div
                        data-testid={"render-studio-mat-editor-" + m.id}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 4,
                          borderTop: "1px solid var(--border)",
                          paddingTop: 5,
                          fontSize: 10,
                        }}
                      >
                        <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                          <span style={{ color: "var(--text-dim)" }}>{t("renderStudio.mat.edit")}</span>
                          <input
                            type="color"
                            value={rgbToHex(m.diffuse.r, m.diffuse.g, m.diffuse.b)}
                            onChange={(e) => {
                              const rgb = hexToRgb01(e.target.value);
                              const nextCol = { ...m.diffuse, r: rgb.r, g: rgb.g, b: rgb.b };
                              handlePatchMaterial(m, {
                                diffuse: nextCol,
                                ...(m.pbr ? { pbr: { ...m.pbr, baseColor: nextCol } } : {}),
                              });
                            }}
                          />
                        </label>
                        <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                          <span style={{ color: "var(--text-dim)" }}>
                            {t("renderStudio.mat.roughness") + ": " + roughVal.toFixed(2)}
                          </span>
                          <input
                            type="range"
                            min={0.02}
                            max={1}
                            step={0.02}
                            value={roughVal}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              const nextPbr = m.pbr
                                ? { ...m.pbr, roughness: v }
                                : undefined;
                              handlePatchMaterial(m, {
                                shine: Math.round(((1 - v) / 0.75) * 255),
                                ...(nextPbr ? { pbr: nextPbr } : {}),
                              });
                            }}
                          />
                        </label>
                        <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                          <span style={{ color: "var(--text-dim)" }}>
                            {t("renderStudio.mat.metallic") + ": " + metalVal.toFixed(2)}
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.02}
                            value={metalVal}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              handlePatchMaterial(m, {
                                reflectivity: v,
                                ...(m.pbr ? { pbr: { ...m.pbr, metallic: v } } : {}),
                              });
                            }}
                          />
                        </label>
                        <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                          <span style={{ color: "var(--text-dim)" }}>
                            {t("renderStudio.mat.opacity") + ": " + opacVal.toFixed(2)}
                          </span>
                          <input
                            type="range"
                            min={0.05}
                            max={1}
                            step={0.02}
                            value={opacVal}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              handlePatchMaterial(m, {
                                transparency: 1 - v,
                                ...(m.pbr ? { pbr: { ...m.pbr, opacity: v } } : {}),
                              });
                            }}
                          />
                        </label>
                        {m.pbr && (
                          <>
                            <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                              <span style={{ color: "var(--text-dim)" }}>
                                {t("renderStudio.mat.ior") + ": " + iorVal.toFixed(2)}
                              </span>
                              <input
                                type="range"
                                min={1}
                                max={2.4}
                                step={0.02}
                                value={iorVal}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  handlePatchMaterial(m, {
                                    pbr: { ...m.pbr!, opacityIor: v },
                                  });
                                }}
                              />
                            </label>
                            <label style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                              <span style={{ color: "var(--text-dim)" }}>
                                {t("renderStudio.mat.clearcoat") + ": " + (m.pbr.clearcoat ?? 0).toFixed(2)}
                              </span>
                              <input
                                type="range"
                                data-testid="render-studio-mat-clearcoat"
                                min={0}
                                max={1}
                                step={0.05}
                                value={m.pbr.clearcoat ?? 0}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  handlePatchMaterial(m, {
                                    pbr: { ...m.pbr!, clearcoat: v },
                                  });
                                }}
                              />
                            </label>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
      <ShaderGraphEditorModal
        open={shaderMatId !== null}
        drawing={drawing}
        material={shaderMatId ? (drawing.material(shaderMatId) ?? null) : null}
        onClose={() => setShaderMatId(null)}
      />
    </div>
  );
}

const sectionHeading: React.CSSProperties = {
  fontSize: 10.5,
  fontWeight: 700,
  textTransform: "uppercase",
  color: "var(--text-dim)",
};

const toolBtn = (active: boolean): React.CSSProperties => ({
  padding: "4px 9px",
  borderRadius: 4,
  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
  background: active ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg)",
  color: active ? "var(--accent)" : "var(--text)",
  fontSize: 11,
  cursor: "pointer",
  whiteSpace: "nowrap",
});
