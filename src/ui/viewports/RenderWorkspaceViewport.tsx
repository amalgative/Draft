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
  DEFAULT_SECTION_BOX,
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
import { sectionBoxForPreset } from "../../engine/render3d/turntablePlan";
import { RenderTimelineBar } from "./RenderTimelineBar";
import { RenderSiteGroundBar } from "./RenderSiteGroundBar";
import { GenOpTweakerBar } from "../GenOpTweakerBar";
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
import { encodeAnimatedGif, type GifFrame } from "../../io/gifEncoder";
import {
  BEAM_PROFILE_IDS,
  BEAM_PROFILES,
  generateProceduralHdri,
  PROCEDURAL_HDRI_LIBRARY,
  type BeamProfileId,
  type ProceduralHdriId,
} from "../../engine/render3d/proceduralHdri";
import {
  createQueueItem,
  enqueueRenderItem,
  enqueueRenderMatrix,
  removeRenderQueueItem,
  reorderRenderQueueItem,
  resetRenderQueueStatuses,
  updateRenderQueueItem,
  type RenderQueueItem,
} from "../../engine/render3d/renderQueue";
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
  PRINT_PALETTE_COLORS,
  PRINT_PALETTE_MODES,
  STYLIZATION_MODES,
  STYLIZATION_RECIPE_IDS,
  STYLIZATION_RECIPES,
  STYLIZATION_SWATCHES,
  type ColorGradeMode,
  type HatchPatternMode,
  type PrintPaletteMode,
  type StylizationMode,
  type StylizationRecipeId,
} from "../../engine/render3d/stylization";
import {
  applyRenderPreset,
  buildRenderPreset,
  parseRenderPreset,
  RENDER_PRESET_EXT,
  serializeRenderPreset,
} from "../../engine/render3d/renderPreset";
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

const PRINT_PALETTE_KEYS: Record<PrintPaletteMode, StringKey> = {
  classic: "renderStudio.style.palette.classic",
  bauhaus: "renderStudio.style.palette.bauhaus",
  cyanotype: "renderStudio.style.palette.cyanotype",
  ochre: "renderStudio.style.palette.ochre",
  terracottaTeal: "renderStudio.style.palette.terracottaTeal",
};

const RECIPE_KEYS: Record<StylizationRecipeId, StringKey> = {
  competition: "renderStudio.recipe.competition",
  noirGraphic: "renderStudio.recipe.noirGraphic",
  watercolorConcept: "renderStudio.recipe.watercolorConcept",
  midCenturyPoster: "renderStudio.recipe.midCenturyPoster",
  daylightAudit: "renderStudio.recipe.daylightAudit",
};

const POCHE_SWATCHES: readonly number[] = [0x262b33, 0x0f172a, 0x475569, 0x7f1d1d, 0x1e3a5f, 0xd6d3d1];

const PROC_HDRI_KEYS: Record<ProceduralHdriId, StringKey> = {
  studioSoftbox: "renderStudio.hdri.studioSoftbox",
  museumSkylight: "renderStudio.hdri.museumSkylight",
  goldenCoast: "renderStudio.hdri.goldenCoast",
  overcastCourtyard: "renderStudio.hdri.overcastCourtyard",
  twilight: "renderStudio.hdri.twilight",
};

const BEAM_PROFILE_KEYS: Record<BeamProfileId, StringKey> = {
  wide: "renderStudio.lights.beam.wide",
  museum: "renderStudio.lights.beam.museum",
  downlight: "renderStudio.lights.beam.downlight",
  accent: "renderStudio.lights.beam.accent",
  graze: "renderStudio.lights.beam.graze",
};

type LeftAccordionKey =
  | "bookmarks"
  | "presets"
  | "queue"
  | "environments"
  | "stylization"
  | "sunEnv"
  | "lights"
  | "pathTrace";

const ACCORDION_STORAGE_KEY = "amdr.renderStudio.accordions";

const DEFAULT_ACCORDIONS: Record<LeftAccordionKey, boolean> = {
  bookmarks: true,
  presets: false,
  queue: false,
  environments: true,
  stylization: true,
  sunEnv: false,
  lights: false,
  pathTrace: true,
};

function loadAccordionState(): Record<LeftAccordionKey, boolean> {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(ACCORDION_STORAGE_KEY) : null;
    if (!raw) return { ...DEFAULT_ACCORDIONS };
    const parsed = JSON.parse(raw) as Partial<Record<LeftAccordionKey, boolean>>;
    return {
      bookmarks: typeof parsed.bookmarks === "boolean" ? parsed.bookmarks : DEFAULT_ACCORDIONS.bookmarks,
      presets: typeof parsed.presets === "boolean" ? parsed.presets : DEFAULT_ACCORDIONS.presets,
      queue: typeof parsed.queue === "boolean" ? parsed.queue : DEFAULT_ACCORDIONS.queue,
      environments: typeof parsed.environments === "boolean" ? parsed.environments : DEFAULT_ACCORDIONS.environments,
      stylization: typeof parsed.stylization === "boolean" ? parsed.stylization : DEFAULT_ACCORDIONS.stylization,
      sunEnv: typeof parsed.sunEnv === "boolean" ? parsed.sunEnv : DEFAULT_ACCORDIONS.sunEnv,
      lights: typeof parsed.lights === "boolean" ? parsed.lights : DEFAULT_ACCORDIONS.lights,
      pathTrace: typeof parsed.pathTrace === "boolean" ? parsed.pathTrace : DEFAULT_ACCORDIONS.pathTrace,
    };
  } catch {
    return { ...DEFAULT_ACCORDIONS };
  }
}

async function recordCanvasWebm(
  canvas: HTMLCanvasElement,
  renderFrame: (index: number) => Promise<void>,
  frameCount: number,
  fps = 12,
): Promise<Blob | null> {
  if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
    return null;
  }
  const mimeTypes = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  const mimeType = mimeTypes.find((m) => MediaRecorder.isTypeSupported(m));
  const stream = canvas.captureStream(fps);
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };
  const stopped = new Promise<Blob | null>((resolve) => {
    recorder.onstop = () => {
      resolve(chunks.length > 0 ? new Blob(chunks, { type: mimeType || "video/webm" }) : null);
    };
    recorder.onerror = () => resolve(null);
  });
  recorder.start();
  try {
    for (let i = 0; i < frameCount; i++) {
      await renderFrame(i);
      await new Promise((r) => window.setTimeout(r, Math.round(1000 / fps)));
    }
  } finally {
    if (recorder.state !== "inactive") recorder.stop();
    stream.getTracks().forEach((tr) => tr.stop());
  }
  return stopped;
}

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
  const [accordions, setAccordions] = useState<Record<LeftAccordionKey, boolean>>(loadAccordionState);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchStyles, setBatchStyles] = useState<StylizationMode[]>(() => [...CONTACT_SHEET_MODES]);
  const [presetNameInput, setPresetNameInput] = useState("");
  const [renderQueue, setRenderQueueState] = useState<RenderQueueItem[]>(() => [
    ...(getRenderStudioState(drawing).renderQueue ?? []),
  ]);
  const [dragQueueId, setDragQueueId] = useState<string | null>(null);
  const setRenderQueue = (updater: RenderQueueItem[] | ((prev: RenderQueueItem[]) => RenderQueueItem[])) => {
    setRenderQueueState((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      updateRenderStudioState(drawing, { renderQueue: next });
      return next;
    });
  };
  const [queueBookmark, setQueueBookmark] = useState<string>("");
  const amrenImportRef = useRef<HTMLInputElement | null>(null);
  const savedPresets = useSettingsStore((s) => s.drafting.renderPresets) ?? [];
  const toggleAccordion = (key: LeftAccordionKey) => {
    setAccordions((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(ACCORDION_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors in restricted webviews.
      }
      return next;
    });
  };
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
    (st.styleBlend ?? 1).toFixed(2),
    st.printPalette ?? "classic",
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

  const handleExportCompareSplitPng = async () => {
    if (!slotA || !slotB) return;
    const loadImg = (src: string) =>
      new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
      });
    const [imgA, imgB] = await Promise.all([loadImg(slotA), loadImg(slotB)]);
    if (!imgA || !imgB) return;
    const w = Math.max(imgA.naturalWidth, imgB.naturalWidth, 640);
    const h = Math.max(imgA.naturalHeight, imgB.naturalHeight, 360);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const splitX = Math.round((w * Math.max(0, Math.min(100, splitPct))) / 100);
    ctx.drawImage(imgB, 0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitX, h);
    ctx.clip();
    ctx.drawImage(imgA, 0, 0, w, h);
    ctx.restore();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(Math.max(0, splitX - 1), 0, 2, h);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), "image/png"));
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = exportBaseName(drawing) + "-compare-ab.png";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(exportBaseName(drawing) + "-compare-ab.png");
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

  const handleExportParallaxWebm = async () => {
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
    const frameCount = 24;
    setCapturing(true);
    try {
      const blob = await recordCanvasWebm(
        canvas,
        async (i) => {
          const theta = (i / frameCount) * Math.PI * 2;
          cur.updatePostProcess?.({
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
        },
        frameCount,
        12,
      );
      if (!blob) {
        cur.updatePostProcess({ ...env, stylization: saved });
        setCapturing(false);
        setCaptureProgress(null);
        setNotice(t("renderStudio.webmFallbackNotice"));
        await handleExportParallaxLoop();
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = exportBaseName(drawing) + "-parallax-loop.webm";
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(exportBaseName(drawing) + "-parallax-loop.webm");
    } finally {
      cur.updatePostProcess({ ...env, stylization: saved });
      setCapturing(false);
      setCaptureProgress(null);
    }
  };

  const handleExportBatchStylesZip = async () => {
    const cur = ptSessionRef.current;
    const canvas = ptCanvasRef.current;
    const h = getActiveRender3DScene(paneId);
    if (!pathTraceOn || !cur?.updatePostProcess || !canvas || !h) {
      if (!pathTraceOn) setPathTraceOn(true);
      return;
    }
    const modes = batchStyles.length > 0 ? batchStyles : CONTACT_SHEET_MODES;
    const { extractPathTraceEnvironment } = await import("../../engine/render3d/pathTracer/sceneSnapshot");
    const env = extractPathTraceEnvironment(h.rig);
    const saved = env.stylization ?? DEFAULT_STYLIZATION_STATE;
    setCapturing(true);
    try {
      const entries: ZipEntry[] = [];
      for (let i = 0; i < modes.length; i++) {
        const mode = modes[i]!;
        cur.updatePostProcess({
          ...env,
          stylization: {
            ...saved,
            mode,
            styleBlend: saved.styleBlend ?? 1,
            printPalette: saved.printPalette ?? "classic",
          },
        });
        await waitPostFrame();
        setCaptureProgress({ done: i + 1, total: modes.length, isRaster: true });
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), "image/png"));
        if (blob) {
          const buf = new Uint8Array(await blob.arrayBuffer());
          entries.push({ name: String(i + 1).padStart(2, "0") + "-" + mode + ".png", bytes: buf });
        }
      }
      if (entries.length > 0) {
        const zipBytes = zipStore(entries);
        const copy = new Uint8Array(zipBytes.byteLength);
        copy.set(zipBytes);
        const url = URL.createObjectURL(new Blob([copy], { type: "application/zip" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = exportBaseName(drawing) + "-styles.zip";
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setNotice(exportBaseName(drawing) + "-styles.zip");
      }
    } finally {
      cur.updatePostProcess({ ...env, stylization: saved });
      setCapturing(false);
      setCaptureProgress(null);
    }
  };

  const handleExportTurntableWebm = async () => {
    const handle = getActiveRender3DScene(paneId) ?? getActiveRender3DScene();
    const srcCanvas = pathTraceOn ? ptCanvasRef.current : (vpWrapRef.current?.querySelector("canvas") as HTMLCanvasElement | null);
    if (!handle || !srcCanvas) return;
    if (typeof MediaRecorder === "undefined" || typeof srcCanvas.captureStream !== "function") {
      setNotice(t("renderStudio.webmFallbackNotice"));
      await handleExportTurntableZip();
      return;
    }
    const frames = 24;
    const cam0 = currentCamera(paneId);
    const baseAz = cam0 ? cam0.azimuth : 0;
    const el = cam0 ? cam0.elevation : 0.4;
    const target = cam0 ? { x: cam0.target.x, y: cam0.target.y, z: cam0.target.z } : { x: 0, y: 0, z: 0 };
    const halfHeight = cam0 ? cam0.halfHeight : 1000;
    const roll = cam0 ? cam0.roll : 0;
    setCapturing(true);
    try {
      const blob = await recordCanvasWebm(
        srcCanvas,
        async (i) => {
          const az = baseAz + (i / frames) * Math.PI * 2;
          bus.emit("view3d:glide", { azimuth: az, elevation: el, roll, halfHeight, target, paneId });
          await new Promise((r) => window.setTimeout(r, 90));
          setCaptureProgress({ done: i + 1, total: frames, isRaster: true });
        },
        frames,
        10,
      );
      if (!blob) {
        setNotice(t("renderStudio.webmFallbackNotice"));
        await handleExportTurntableZip();
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = exportBaseName(drawing) + "-turntable.webm";
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(exportBaseName(drawing) + "-turntable.webm");
    } finally {
      setCapturing(false);
      setCaptureProgress(null);
    }
  };

  const handleSaveInlineAmren = () => {
    const name = presetNameInput.trim() || ("Look " + String(savedPresets.length + 1));
    const id = "amren-" + Date.now().toString(36);
    const preset = buildRenderPreset(id, name, rig);
    const next = [...savedPresets.filter((p) => p.name !== name), preset];
    useSettingsStore.getState().setDrafting({ renderPresets: next });
    setPresetNameInput("");
    setNotice(t("renderStudio.presets.saved", { name }));
  };

  const handleDownloadAmren = (preset: ReturnType<typeof buildRenderPreset>) => {
    const blob = new Blob([serializeRenderPreset(preset)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = preset.name.replace(/[^\w-]+/g, "_") + RENDER_PRESET_EXT;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleApplyProceduralHdri = (id: ProceduralHdriId) => {
    const meta = PROCEDURAL_HDRI_LIBRARY.find((m) => m.id === id);
    const key = "proc:" + id;
    const envMap = generateProceduralHdri(id, 128, 64);
    setCustomPathTraceHdr(key, envMap);
    updateLightingState({
      customEnvUrl: key,
      customEnvName: t(PROC_HDRI_KEYS[id]),
      skyMode: "studioIbl",
      ...(meta ? { exposure: meta.defaultExposure, iblIntensity: meta.defaultIblIntensity } : {}),
    });
    setNotice(t("renderStudio.hdri.loaded", { name: t(PROC_HDRI_KEYS[id]) }));
    if (pathTraceOn) setPtRev((n) => n + 1);
  };

  const handleExportParallaxGif = async () => {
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
    const frameCount = 12;
    const outW = 480;
    const outH = Math.max(120, Math.round((outW * canvas.height) / Math.max(1, canvas.width)));
    const scratch = document.createElement("canvas");
    scratch.width = outW;
    scratch.height = outH;
    const sctx = scratch.getContext("2d");
    if (!sctx) return;
    setCapturing(true);
    try {
      const frames: GifFrame[] = [];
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
        sctx.drawImage(canvas, 0, 0, outW, outH);
        const img = sctx.getImageData(0, 0, outW, outH);
        frames.push({ rgba: img.data, delayCs: 9 });
        setCaptureProgress({ done: i + 1, total: frameCount, isRaster: true });
      }
      const gif = encodeAnimatedGif(outW, outH, frames, { defaultDelayCs: 9, loop: 0 });
      const copy = new Uint8Array(gif.byteLength);
      copy.set(gif);
      const url = URL.createObjectURL(new Blob([copy], { type: "image/gif" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = exportBaseName(drawing) + "-parallax-loop.gif";
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(exportBaseName(drawing) + "-parallax-loop.gif");
    } finally {
      cur.updatePostProcess({ ...env, stylization: saved });
      setCapturing(false);
      setCaptureProgress(null);
    }
  };

  const handleExportTurntableGif = async () => {
    const handle = getActiveRender3DScene(paneId) ?? getActiveRender3DScene();
    if (!handle) return;
    const frameW = 480;
    const frameH = 270;
    const frameCount = 12;
    const cam0 = currentCamera(paneId);
    const baseAz = cam0 ? cam0.azimuth : 0;
    const el = cam0 ? cam0.elevation : 0.4;
    const target = cam0 ? { x: cam0.target.x, y: cam0.target.y, z: cam0.target.z } : { x: 0, y: 0, z: 0 };
    const halfHeight = cam0 ? cam0.halfHeight : 1000;
    const roll = cam0 ? cam0.roll : 0;
    const scratch = document.createElement("canvas");
    scratch.width = frameW;
    scratch.height = frameH;
    const sctx = scratch.getContext("2d");
    if (!sctx) return;
    setCapturing(true);
    try {
      const frames: GifFrame[] = [];
      for (let i = 0; i < frameCount; i++) {
        const az = baseAz + (i / frameCount) * Math.PI * 2;
        bus.emit("view3d:glide", { azimuth: az, elevation: el, roll, halfHeight, target, paneId });
        await new Promise((r) => window.setTimeout(r, 90));
        const png = await captureActive3DRender(frameW, frameH);
        if (png && png.length > 0 && typeof createImageBitmap === "function") {
          const bmp = await createImageBitmap(new Blob([new Uint8Array(png)], { type: "image/png" }));
          sctx.drawImage(bmp, 0, 0, frameW, frameH);
          bmp.close();
          frames.push({ rgba: sctx.getImageData(0, 0, frameW, frameH).data, delayCs: 10 });
        }
        setCaptureProgress({ done: i + 1, total: frameCount, isRaster: true });
      }
      if (frames.length > 0) {
        const gif = encodeAnimatedGif(frameW, frameH, frames, { defaultDelayCs: 10, loop: 0 });
        const copy = new Uint8Array(gif.byteLength);
        copy.set(gif);
        const url = URL.createObjectURL(new Blob([copy], { type: "image/gif" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = exportBaseName(drawing) + "-turntable.gif";
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setNotice(exportBaseName(drawing) + "-turntable.gif");
      }
    } finally {
      setCapturing(false);
      setCaptureProgress(null);
    }
  };

  const handleEnqueueCurrent = () => {
    const res = RESOLUTIONS.find((r) => r.id === resId) ?? RESOLUTIONS[1]!;
    const item = createQueueItem(queueBookmark || t("renderStudio.queue.currentView"), st.mode, res.id, res.w, res.h);
    setRenderQueue((prev) => enqueueRenderItem(prev, item));
    setAccordions((prev) => ({ ...prev, queue: true }));
  };

  const handleRunRenderQueue = async () => {
    if (renderQueue.length === 0) return;
    const handle = getActiveRender3DScene(paneId) ?? getActiveRender3DScene();
    if (!handle) return;
    captureAbortRef.current?.abort();
    const abortCtrl = new AbortController();
    captureAbortRef.current = abortCtrl;
    const savedStyle = rig.stylization ?? DEFAULT_STYLIZATION_STATE;
    setRenderQueue((prev) => resetRenderQueueStatuses(prev));
    setCapturing(true);
    try {
      const entries: ZipEntry[] = [];
      for (let i = 0; i < renderQueue.length; i++) {
        if (abortCtrl.signal.aborted) break;
        const item = renderQueue[i]!;
        setRenderQueue((prev) => updateRenderQueueItem(prev, item.id, { status: "rendering" }));
        setCaptureProgress({ done: i + 1, total: renderQueue.length, isRaster: true });
        try {
          const bm = bookmarks.find((b) => b.name === item.bookmarkName);
          if (bm) {
            bus.emit("view3d:glide", {
              azimuth: bm.orbit.azimuth,
              elevation: bm.orbit.elevation,
              roll: bm.orbit.roll,
              halfHeight: bm.orbit.halfHeight,
              target: bm.orbit.target,
              paneId,
            });
            await new Promise((r) => window.setTimeout(r, 120));
          }
          const hNow = getActiveRender3DScene(paneId) ?? handle;
          let png: Uint8Array | null = null;
          if (pathTraceOn) {
            const [{ extractPathTraceScene }, { renderPathTracedPng }] = await Promise.all([
              import("../../engine/render3d/pathTracer/sceneSnapshot"),
              import("../../engine/render3d/pathTracer/backend"),
            ]);
            const snap = extractPathTraceScene(
              hNow.scene,
              hNow.camera,
              { ...hNow.rig, stylization: { ...savedStyle, mode: item.styleMode } },
              { excludeObjects: hNow.excludeObjects, aspect: item.width / item.height },
            );
            png = await renderPathTracedPng(snap, Math.min(1920, item.width), Math.min(1080, item.height), {
              samples: Math.min(32, ptSamples),
              maxBounces: ptBounces,
              denoise: ptDenoise,
              signal: abortCtrl.signal,
            });
          } else {
            png = await captureActive3DRender(Math.min(1920, item.width), Math.min(1080, item.height), { signal: abortCtrl.signal });
          }
          if (png && !abortCtrl.signal.aborted) {
            entries.push({
              name: String(i + 1).padStart(2, "0") + "-" + item.styleMode + "-" + item.resId + ".png",
              bytes: png,
            });
            let thumbUrl: string | undefined;
            if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
              try {
                const tCopy = new Uint8Array(png.byteLength);
                tCopy.set(png);
                thumbUrl = URL.createObjectURL(new Blob([tCopy], { type: "image/png" }));
              } catch {
                thumbUrl = undefined;
              }
            }
            setRenderQueue((prev) =>
              updateRenderQueueItem(prev, item.id, { status: "done", ...(thumbUrl ? { thumbnailUrl: thumbUrl } : {}) }),
            );
          } else {
            setRenderQueue((prev) => updateRenderQueueItem(prev, item.id, { status: "error", error: "capture_failed" }));
          }
        } catch {
          setRenderQueue((prev) => updateRenderQueueItem(prev, item.id, { status: "error", error: "capture_failed" }));
        }
      }
      if (!abortCtrl.signal.aborted && entries.length > 0) {
        const zip = zipStore(entries);
        const copy = new Uint8Array(zip.byteLength);
        copy.set(zip);
        const url = URL.createObjectURL(new Blob([copy], { type: "application/zip" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = exportBaseName(drawing) + "-queue.zip";
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setNotice(exportBaseName(drawing) + "-queue.zip");
      }
    } finally {
      updateLightingState({ stylization: savedStyle });
      setCaptureProgress(null);
      if (captureAbortRef.current === abortCtrl) captureAbortRef.current = null;
      setCapturing(false);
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
          data-testid="render-studio-turntable-webm"
          disabled={capturing}
          style={toolBtn(false)}
          onClick={() => void handleExportTurntableWebm().catch(() => {})}
        >
          {t("renderStudio.turntableWebm")}
        </button>
        <button
          type="button"
          data-testid="render-studio-turntable-gif"
          disabled={capturing}
          style={toolBtn(false)}
          onClick={() => void handleExportTurntableGif().catch(() => {})}
        >
          {t("renderStudio.turntableGif")}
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
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                <button
                  type="button"
                  data-testid="render-studio-acc-bookmarks"
                  aria-expanded={accordions.bookmarks}
                  onClick={() => toggleAccordion("bookmarks")}
                  style={{
                    ...sectionHeading,
                    background: "transparent",
                    border: "none",
                    padding: 0,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 3,
                    whiteSpace: "nowrap",
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    textAlign: "left",
                  }}
                >
                  <span>{accordions.bookmarks ? "▾" : "▸"}</span>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{t("renderStudio.bookmarksHeading")}</span>
                </button>
                <button
                  type="button"
                  data-testid="render-studio-save-bookmark"
                  style={{ ...toolBtn(false), padding: "2px 5px", fontSize: 9.5, flexShrink: 0 }}
                  onClick={handleSaveBookmark}
                >
                  {t("renderStudio.saveBookmark")}
                </button>
              </div>
              {accordions.bookmarks && bookmarks.map((bm) => (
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
              data-testid="render-studio-presets-browser"
              style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 10 }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <button
                  type="button"
                  data-testid="render-studio-acc-presets"
                  aria-expanded={accordions.presets}
                  onClick={() => toggleAccordion("presets")}
                  style={{ ...sectionHeading, background: "transparent", border: "none", padding: 0, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
                >
                  <span>{accordions.presets ? "▾" : "▸"}</span>
                  <span>{t("renderStudio.presets.heading")}</span>
                </button>
                <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{String(savedPresets.length)}</span>
              </div>
              {accordions.presets && (
                <>
                  <div style={{ display: "flex", gap: 4 }}>
                    <input
                      type="text"
                      data-testid="render-studio-preset-name"
                      value={presetNameInput}
                      placeholder={t("renderStudio.presets.namePlaceholder")}
                      onChange={(e) => setPresetNameInput(e.target.value)}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        padding: "3px 6px",
                        fontSize: 10.5,
                        borderRadius: 4,
                        border: "1px solid var(--border)",
                        background: "var(--bg)",
                        color: "var(--text)",
                      }}
                    />
                    <button
                      type="button"
                      data-testid="render-studio-preset-save"
                      style={{ ...toolBtn(false), padding: "3px 7px", fontSize: 10 }}
                      onClick={handleSaveInlineAmren}
                    >
                      {t("renderStudio.presets.save")}
                    </button>
                  </div>
                  <button
                    type="button"
                    data-testid="render-studio-preset-import"
                    style={{ ...toolBtn(false), padding: "3px 6px", fontSize: 10 }}
                    onClick={() => amrenImportRef.current?.click()}
                  >
                    {t("renderStudio.presets.import")}
                  </button>
                  <input
                    ref={amrenImportRef}
                    type="file"
                    accept=".amren,.json"
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      void file
                        .text()
                        .then((raw) => {
                          const res = parseRenderPreset(raw);
                          if (!res.ok) {
                            setNotice(t("renderPanel.amren.importError"));
                            return;
                          }
                          const next = [...savedPresets.filter((p) => p.id !== res.preset.id), res.preset];
                          useSettingsStore.getState().setDrafting({ renderPresets: next });
                          applyRenderPreset(res.preset);
                          setNotice(t("renderPanel.amren.imported"));
                        })
                        .catch(() => setNotice(t("renderPanel.amren.importError")));
                      e.target.value = "";
                    }}
                  />
                  {savedPresets.length === 0 ? (
                    <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
                      {t("renderStudio.presets.empty")}
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                      {savedPresets.map((p) => (
                        <div
                          key={p.id}
                          data-testid={"render-studio-preset-item-" + p.id}
                          style={{
                            display: "flex",
                            alignItems: "center",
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
                              minWidth: 0,
                              background: "transparent",
                              border: "none",
                              color: "var(--text)",
                              textAlign: "left",
                              cursor: "pointer",
                              fontSize: 10.5,
                              padding: 0,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                            onClick={() => {
                              applyRenderPreset(p);
                              useSettingsStore.getState().setDrafting({ lightingPreset: p.preset });
                              setNotice(t("renderStudio.presets.applied", { name: p.name }));
                            }}
                          >
                            {p.name}
                          </button>
                          <button
                            type="button"
                            aria-label={t("renderStudio.presets.export")}
                            style={{ background: "transparent", border: "none", color: "var(--text-dim)", cursor: "pointer", fontSize: 10 }}
                            onClick={() => handleDownloadAmren(p)}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            aria-label={t("sheetStudio.delete")}
                            style={{ background: "transparent", border: "none", color: "var(--text-dim)", cursor: "pointer" }}
                            onClick={() => {
                              const next = savedPresets.filter((item) => item.id !== p.id);
                              useSettingsStore.getState().setDrafting({ renderPresets: next });
                            }}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            <div
              data-testid="render-studio-queue"
              style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 10 }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <button
                  type="button"
                  data-testid="render-studio-acc-queue"
                  aria-expanded={accordions.queue}
                  onClick={() => toggleAccordion("queue")}
                  style={{ ...sectionHeading, background: "transparent", border: "none", padding: 0, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
                >
                  <span>{accordions.queue ? "▾" : "▸"}</span>
                  <span>{t("renderStudio.queue.heading")}</span>
                </button>
                <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{String(renderQueue.length)}</span>
              </div>
              {accordions.queue && (
                <>
                  <Select
                    ariaLabel={t("renderStudio.queue.heading")}
                    value={queueBookmark}
                    options={[
                      { value: "", label: t("renderStudio.queue.currentView") },
                      ...bookmarks.map((b) => ({ value: b.name, label: b.name })),
                    ]}
                    onChange={setQueueBookmark}
                  />
                  <div style={{ display: "flex", gap: 4 }}>
                    <button
                      type="button"
                      data-testid="render-studio-queue-add"
                      style={{ ...toolBtn(false), flex: 1, padding: "2px 6px", fontSize: 10 }}
                      onClick={handleEnqueueCurrent}
                    >
                      {t("renderStudio.queue.add")}
                    </button>
                    <button
                      type="button"
                      data-testid="render-studio-queue-matrix"
                      title={t("renderStudio.queue.matrixHint")}
                      style={{ ...toolBtn(false), flex: 1, padding: "2px 6px", fontSize: 10 }}
                      onClick={() => {
                        const res = RESOLUTIONS.find((r) => r.id === resId) ?? RESOLUTIONS[1]!;
                        const bmNames =
                          bookmarks.length > 0
                            ? bookmarks.map((b) => b.name)
                            : [t("renderStudio.queue.currentView")];
                        const styles = batchStyles.length > 0 ? batchStyles.slice(0, 4) : [st.mode];
                        setRenderQueue((prev) =>
                          enqueueRenderMatrix(prev, bmNames, styles, res.id, res.w, res.h),
                        );
                        setAccordions((prev) => ({ ...prev, queue: true }));
                      }}
                    >
                      {t("renderStudio.queue.matrix")}
                    </button>
                    <button
                      type="button"
                      data-testid="render-studio-queue-run"
                      disabled={capturing || renderQueue.length === 0}
                      style={{ ...toolBtn(false), flex: 1, padding: "2px 6px", fontSize: 10 }}
                      onClick={() => void handleRunRenderQueue().catch(() => {})}
                    >
                      {t("renderStudio.queue.run")}
                    </button>
                  </div>
                  {renderQueue.length === 0 ? (
                    <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
                      {t("renderStudio.queue.empty")}
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                      {renderQueue.map((item) => (
                        <div
                          key={item.id}
                          draggable
                          onDragStart={() => setDragQueueId(item.id)}
                          onDragOver={(e) => {
                            if (dragQueueId && dragQueueId !== item.id) e.preventDefault();
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragQueueId && dragQueueId !== item.id) {
                              setRenderQueue((prev) => reorderRenderQueueItem(prev, dragQueueId, item.id));
                            }
                            setDragQueueId(null);
                          }}
                          onDragEnd={() => setDragQueueId(null)}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 4,
                            padding: "3px 5px",
                            borderRadius: 4,
                            border: "1px solid var(--border)",
                            background: "var(--bg)",
                            fontSize: 9.5,
                            cursor: "grab",
                          }}
                        >
                          {item.thumbnailUrl && (
                            <img
                              src={item.thumbnailUrl}
                              alt=""
                              style={{ width: 28, height: 18, objectFit: "cover", borderRadius: 2, border: "1px solid var(--border)", flexShrink: 0 }}
                            />
                          )}
                          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {item.bookmarkName + " · " + t(STYLE_MODE_KEYS[item.styleMode]) + " · " + item.resId.toUpperCase()}
                          </span>
                          <span style={{ color: item.status === "done" ? "var(--accent)" : item.status === "error" ? "#ef4444" : "var(--text-dim)" }}>
                            {item.status === "done" ? "✓" : item.status === "rendering" ? "…" : item.status === "error" ? "!" : "○"}
                          </span>
                          <button
                            type="button"
                            aria-label={t("sheetStudio.delete")}
                            style={{ background: "transparent", border: "none", color: "var(--text-dim)", cursor: "pointer" }}
                            onClick={() => setRenderQueue((prev) => removeRenderQueueItem(prev, item.id))}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        data-testid="render-studio-queue-clear"
                        style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 9.5 }}
                        onClick={() => setRenderQueue([])}
                      >
                        {t("renderStudio.queue.clear")}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            <div
              data-testid="render-studio-env-gallery"
              style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 10 }}
            >
              <button
                type="button"
                data-testid="render-studio-acc-environments"
                aria-expanded={accordions.environments}
                onClick={() => toggleAccordion("environments")}
                style={{ ...sectionHeading, background: "transparent", border: "none", padding: 0, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
              >
                <span>{accordions.environments ? "▾" : "▸"}</span>
                <span>{t("renderStudio.envGallery.heading")}</span>
              </button>
              {accordions.environments && (
              <>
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
              <div style={{ display: "flex", flexDirection: "column", gap: 3, paddingTop: 4, borderTop: "1px dashed var(--border)" }}>
                <span style={{ fontSize: 9.5, fontWeight: 600, color: "var(--text-dim)" }}>
                  {t("renderStudio.hdri.heading")}
                </span>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
                  {PROCEDURAL_HDRI_LIBRARY.map((h) => {
                    const active = rig.customEnvUrl === "proc:" + h.id;
                    const rotPct = Math.round(((rig.envRotationDeg ?? 0) / 360) * 100);
                    return (
                      <button
                        key={h.id}
                        type="button"
                        data-testid={"render-studio-hdri-" + h.id}
                        aria-pressed={active}
                        onClick={() => handleApplyProceduralHdri(h.id)}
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
                            height: 16,
                            background: `linear-gradient(90deg, ${h.swatch[0]}, ${h.swatch[1]}, ${h.swatch[2]}, ${h.swatch[0]})`,
                            backgroundSize: "200% 100%",
                            backgroundPosition: String(rotPct) + "% 50%",
                          }}
                        />
                        <span
                          style={{
                            fontSize: 9,
                            padding: "2px 4px",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            textAlign: "left",
                            width: "100%",
                          }}
                        >
                          {t(PROC_HDRI_KEYS[h.id])}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              </>
              )}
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
                <button
                  type="button"
                  data-testid="render-studio-acc-stylization"
                  aria-expanded={accordions.stylization}
                  onClick={() => toggleAccordion("stylization")}
                  style={{ ...sectionHeading, background: "transparent", border: "none", padding: 0, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
                >
                  <span>{accordions.stylization ? "▾" : "▸"}</span>
                  <span>{t("renderStudio.style.heading")}</span>
                </button>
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
              {accordions.stylization && (
              <>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 3 }}>
                {STYLIZATION_RECIPES && STYLIZATION_RECIPE_IDS.map((rid) => (
                  <button
                    key={rid}
                    type="button"
                    data-testid={"render-studio-recipe-" + rid}
                    style={{ ...toolBtn(false), padding: "2px 5px", fontSize: 9 }}
                    onClick={() => {
                      updateLightingState({ stylization: { ...STYLIZATION_RECIPES[rid] } });
                      if (!pathTraceOn) setPathTraceOn(true);
                    }}
                  >
                    {t(RECIPE_KEYS[rid])}
                  </button>
                ))}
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
                  {t("renderStudio.style.blend") + ": " + Math.round((st.styleBlend ?? 1) * 100) + "%"}
                </span>
                <input
                  type="range"
                  data-testid="render-studio-style-blend"
                  min={0}
                  max={1}
                  step={0.05}
                  value={st.styleBlend ?? 1}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    updateLightingState({ stylization: { styleBlend: v } });
                  }}
                />
              </label>
              {(st.mode === "silkscreen" || st.mode === "risograph") && (
                <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                  <span style={{ color: "var(--text-dim)" }}>{t("renderStudio.style.palette.heading")}</span>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 3 }}>
                    {PRINT_PALETTE_MODES.map((pal) => {
                      const active = (st.printPalette ?? "classic") === pal;
                      const sw = PRINT_PALETTE_COLORS[pal].swatches;
                      return (
                        <button
                          key={pal}
                          type="button"
                          data-testid={"render-studio-palette-" + pal}
                          aria-pressed={active}
                          onClick={() => updateLightingState({ stylization: { printPalette: pal } })}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 4,
                            padding: "2px 4px",
                            borderRadius: 4,
                            border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                            background: "var(--bg)",
                            color: "var(--text)",
                            fontSize: 9.5,
                            cursor: "pointer",
                          }}
                        >
                          <span
                            aria-hidden="true"
                            style={{
                              width: 14,
                              height: 10,
                              borderRadius: 2,
                              flexShrink: 0,
                              background: `linear-gradient(90deg, ${sw[0]} 0 33%, ${sw[1]} 33% 66%, ${sw[2]} 66% 100%)`,
                            }}
                          />
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {t(PRINT_PALETTE_KEYS[pal])}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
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
                  <div style={{ display: "flex", gap: 4, marginTop: 2 }}>
                    <button
                      type="button"
                      data-testid="render-studio-parallax-zip"
                      style={{ ...toolBtn(false), flex: 1, padding: "2px 6px", fontSize: 9.5 }}
                      onClick={() => void handleExportParallaxLoop().catch(() => {})}
                    >
                      {t("renderStudio.style.parallaxZip")}
                    </button>
                    <button
                      type="button"
                      data-testid="render-studio-parallax-webm"
                      style={{ ...toolBtn(false), flex: 1, padding: "2px 6px", fontSize: 9.5 }}
                      onClick={() => void handleExportParallaxWebm().catch(() => {})}
                    >
                      {t("renderStudio.style.parallaxWebm")}
                    </button>
                    <button
                      type="button"
                      data-testid="render-studio-parallax-gif"
                      style={{ ...toolBtn(false), flex: 1, padding: "2px 6px", fontSize: 9.5 }}
                      onClick={() => void handleExportParallaxGif().catch(() => {})}
                    >
                      {t("renderStudio.style.parallaxGif")}
                    </button>
                  </div>
                )}
              </label>
              {pathTraceOn && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4, paddingTop: 4, borderTop: "1px dashed var(--border)" }}>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button
                      type="button"
                      data-testid="render-studio-batch-styles-toggle"
                      style={{ ...toolBtn(batchOpen), flex: 1, padding: "2px 6px", fontSize: 9.5 }}
                      onClick={() => setBatchOpen((v) => !v)}
                    >
                      {t("renderStudio.style.batchToggle") + " (" + String(batchStyles.length) + ")"}
                    </button>
                    <button
                      type="button"
                      data-testid="render-studio-batch-styles-zip"
                      disabled={capturing || batchStyles.length === 0}
                      style={{ ...toolBtn(false), flex: 1, padding: "2px 6px", fontSize: 9.5 }}
                      onClick={() => void handleExportBatchStylesZip().catch(() => {})}
                    >
                      {t("renderStudio.style.batchZip")}
                    </button>
                  </div>
                  {batchOpen && (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 2, fontSize: 9.5 }}>
                      {STYLIZATION_MODES.map((m) => {
                        const checked = batchStyles.includes(m);
                        return (
                          <label key={m} style={{ display: "flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setBatchStyles((prev) =>
                                  e.target.checked
                                    ? (prev.includes(m) ? prev : [...prev, m])
                                    : prev.filter((x) => x !== m),
                                );
                              }}
                            />
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {t(STYLE_MODE_KEYS[m])}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("renderPanel.camera.guide")}</span>
                <Select
                  ariaLabel={t("renderPanel.camera.guide")}
                  value={rig.compositionGuide}
                  options={COMPOSITION_GUIDES.map((g) => ({ value: g, label: t(COMP_GUIDE_KEYS[g]) }))}
                  onChange={(v) => updateLightingState({ compositionGuide: v as CompositionGuide })}
                />
              </label>
              </>
              )}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
              <button
                type="button"
                data-testid="render-studio-acc-sun-env"
                aria-expanded={accordions.sunEnv}
                onClick={() => toggleAccordion("sunEnv")}
                style={{ ...sectionHeading, background: "transparent", border: "none", padding: 0, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
              >
                <span>{accordions.sunEnv ? "▾" : "▸"}</span>
                <span>{t("renderStudio.environmentHeading")}</span>
              </button>
              {accordions.sunEnv && (
              <>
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
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <svg
                    data-testid="render-studio-hdri-ring"
                    width={42}
                    height={42}
                    viewBox="0 0 42 42"
                    style={{ flexShrink: 0, cursor: "grab" }}
                    onPointerDown={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const updateAngle = (cx: number, cy: number) => {
                        const dx = cx - (rect.left + rect.width / 2);
                        const dy = cy - (rect.top + rect.height / 2);
                        const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
                        updateLightingState({ envRotationDeg: Math.round(deg / 5) * 5 });
                      };
                      e.currentTarget.setPointerCapture(e.pointerId);
                      updateAngle(e.clientX, e.clientY);
                    }}
                    onPointerMove={(e) => {
                      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const dx = e.clientX - (rect.left + rect.width / 2);
                      const dy = e.clientY - (rect.top + rect.height / 2);
                      const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
                      updateLightingState({ envRotationDeg: Math.round(deg / 5) * 5 });
                    }}
                    onPointerUp={(e) => {
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }
                    }}
                  >
                    <circle cx={21} cy={21} r={17} fill="var(--bg)" stroke="var(--border)" strokeWidth={1.5} />
                    <line x1={21} y1={4} x2={21} y2={8} stroke="var(--text-dim)" strokeWidth={1} />
                    <line
                      x1={21}
                      y1={21}
                      x2={21 + Math.sin(((rig.envRotationDeg ?? 0) * Math.PI) / 180) * 14}
                      y2={21 - Math.cos(((rig.envRotationDeg ?? 0) * Math.PI) / 180) * 14}
                      stroke="var(--accent)"
                      strokeWidth={2}
                      strokeLinecap="round"
                    />
                    <circle
                      cx={21 + Math.sin(((rig.envRotationDeg ?? 0) * Math.PI) / 180) * 14}
                      cy={21 - Math.cos(((rig.envRotationDeg ?? 0) * Math.PI) / 180) * 14}
                      r={3}
                      fill="var(--accent)"
                    />
                  </svg>
                  <label style={{ display: "flex", flexDirection: "column", gap: 3, flex: 1, minWidth: 0 }}>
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
                </div>
              )}
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 5, cursor: "pointer", color: "var(--text)" }}>
                    <input
                      type="checkbox"
                      data-testid="render-studio-sectionbox-toggle"
                      checked={rig.sectionBox.enabled}
                      onChange={(e) => updateLightingState({ sectionBox: { enabled: e.target.checked } })}
                    />
                    {t("renderPanel.sectionBox.enable")}
                  </label>
                  <button
                    type="button"
                    data-testid="render-studio-iso-cutaway"
                    onClick={() =>
                      updateLightingState({
                        projection: "orthographic",
                        sectionBox: { ...sectionBoxForPreset("isoCutaway"), enabled: true, showCaps: true, dollhouse: false },
                      })
                    }
                    style={{
                      padding: "2px 6px",
                      borderRadius: 3,
                      border: "1px solid var(--accent)",
                      background: "color-mix(in srgb, var(--accent) 14%, transparent)",
                      color: "var(--accent)",
                      font: "inherit",
                      cursor: "pointer",
                    }}
                  >
                    {t("renderPanel.sectionBox.presetIsoCutaway")}
                  </button>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                  <button
                    type="button"
                    data-testid="render-studio-dollhouse-toggle"
                    aria-pressed={Boolean(rig.sectionBox.dollhouse)}
                    onClick={() =>
                      updateLightingState({
                        sectionBox: { enabled: true, dollhouse: !rig.sectionBox.dollhouse, showCaps: true },
                      })
                    }
                    style={{
                      padding: "2px 6px",
                      borderRadius: 3,
                      border: rig.sectionBox.dollhouse ? "1px solid var(--accent)" : "1px solid var(--border)",
                      background: rig.sectionBox.dollhouse ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "transparent",
                      color: rig.sectionBox.dollhouse ? "var(--accent)" : "var(--text)",
                      font: "inherit",
                      cursor: "pointer",
                    }}
                  >
                    {t("renderPanel.sectionBox.dollhouse")}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateLightingState({ sectionBox: { ...sectionBoxForPreset("planSlice"), enabled: true, dollhouse: false } })}
                    style={{ padding: "2px 6px", borderRadius: 3, border: "1px solid var(--border)", background: "transparent", color: "var(--text)", font: "inherit", cursor: "pointer" }}
                  >
                    {t("renderPanel.sectionBox.presetPlan")}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateLightingState({ sectionBox: { ...sectionBoxForPreset("frontCut"), enabled: true, dollhouse: false } })}
                    style={{ padding: "2px 6px", borderRadius: 3, border: "1px solid var(--border)", background: "transparent", color: "var(--text)", font: "inherit", cursor: "pointer" }}
                  >
                    {t("renderPanel.sectionBox.presetFront")}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateLightingState({ sectionBox: { ...DEFAULT_SECTION_BOX, enabled: false } })}
                    style={{ padding: "2px 6px", borderRadius: 3, border: "1px solid var(--border)", background: "transparent", color: "var(--text-dim)", font: "inherit", cursor: "pointer" }}
                  >
                    {t("renderPanel.sectionBox.reset")}
                  </button>
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("renderStudio.pocheColor")}</span>
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <input
                    type="color"
                    data-testid="render-studio-poche-color"
                    value={intHexToCss(rig.sectionPocheColor ?? 0x262b33)}
                    aria-label={t("renderStudio.pocheColor")}
                    style={{ width: 26, height: 20, padding: 0, border: "1px solid var(--border)", background: "transparent", cursor: "pointer", borderRadius: 3 }}
                    onChange={(e) => updateLightingState({ sectionPocheColor: cssHexToInt(e.target.value) })}
                  />
                  {POCHE_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={intHexToCss(hex)}
                      onClick={() => updateLightingState({ sectionPocheColor: hex })}
                      style={{
                        width: 16,
                        height: 16,
                        padding: 0,
                        borderRadius: 3,
                        border: (rig.sectionPocheColor ?? 0x262b33) === hex ? "1px solid var(--accent)" : "1px solid var(--border)",
                        background: intHexToCss(hex),
                        cursor: "pointer",
                      }}
                    />
                  ))}
                </div>
              </div>
              </>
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
                <button
                  type="button"
                  data-testid="render-studio-acc-lights"
                  aria-expanded={accordions.lights}
                  onClick={() => toggleAccordion("lights")}
                  style={{ ...sectionHeading, background: "transparent", border: "none", padding: 0, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
                >
                  <span>{accordions.lights ? "▾" : "▸"}</span>
                  <span>{t("renderStudio.lights.heading")}</span>
                </button>
                <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
                  {String(rig.sceneLights.length)}
                </span>
              </div>
              {accordions.lights && (
              <>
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
                      <>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
                          {BEAM_PROFILE_IDS.map((bpId) => {
                            const bp = BEAM_PROFILES[bpId];
                            const isBp = Math.round(lt.angleDeg ?? 35) === bp.angleDeg;
                            return (
                              <button
                                key={bpId}
                                type="button"
                                data-testid={"render-studio-beam-" + lt.id + "-" + bpId}
                                style={{ ...toolBtn(isBp), padding: "1px 4px", fontSize: 9 }}
                                onClick={() => updateSceneLight(lt.id, { angleDeg: bp.angleDeg, decay: bp.decay })}
                              >
                                {t(BEAM_PROFILE_KEYS[bpId])}
                              </button>
                            );
                          })}
                        </div>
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
                      </>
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
              </>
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
                <button
                  type="button"
                  data-testid="render-studio-acc-pathtrace"
                  aria-expanded={accordions.pathTrace}
                  onClick={() => toggleAccordion("pathTrace")}
                  style={{ ...sectionHeading, background: "transparent", border: "none", padding: 0, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
                >
                  <span>{accordions.pathTrace ? "▾" : "▸"}</span>
                  <span>{t("renderStudio.pt.toggle")}</span>
                </button>
                {accordions.pathTrace && (
                <>
                {(resId === "8k" || resId === "16k") && (
                  <div
                    data-testid="render-studio-vram-notice"
                    style={{
                      padding: "4px 6px",
                      borderRadius: 4,
                      border: "1px solid var(--accent)",
                      background: "var(--bg)",
                      color: "var(--text-dim)",
                      fontSize: 9.5,
                      lineHeight: 1.35,
                    }}
                  >
                    {t("renderStudio.pt.highResNotice", { res: resId.toUpperCase() })}
                  </div>
                )}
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
                </>
                )}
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
                {slotA && slotB && (
                  <button
                    type="button"
                    data-testid="render-studio-compare-export-png"
                    style={{ ...toolBtn(false), padding: "2px 8px", fontSize: 10 }}
                    onClick={() => void handleExportCompareSplitPng().catch(() => {})}
                  >
                    {t("renderStudio.compareExportPng")}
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
      <GenOpTweakerBar drawing={drawing} />
      <RenderSiteGroundBar drawing={drawing} vpWrapRef={vpWrapRef} paneId={paneId} />
      <RenderTimelineBar />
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
