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
import { AddMaterialCommand } from "../../engine/commands/materialCommands";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import {
  applyEnvironmentLook,
  applyLightingPreset,
  BACKDROP_MODES,
  ENVIRONMENT_LOOK_PRESETS,
  getLightingState,
  SKY_MODES,
  subscribeLightingState,
  updateLightingState,
  type BackdropMode,
  type EnvironmentLookId,
  type LightingPresetId,
  type LightingRigState,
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
  PathTraceSession,
} from "../../engine/render3d/pathTracer/backend";
import {
  makePresetMaterial,
  MATERIAL_PRESET_NAMES,
  type MaterialPresetName,
} from "../../engine/render3d/pbrMaterials";
import { SOLAR_DATE_PRESETS } from "../../engine/render3d/solarCalc";
import { bus } from "../../ipc/bus";
import { exportBaseName, setDocumentMode } from "../../state/documents";
import { getBimState } from "../../bim/state/bimDocumentStore";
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
  const [ptSamplesDone, setPtSamplesDone] = useState(0);
  const [ptCaps, setPtCaps] = useState<PathTraceCapabilities | null>(null);
  const [ptRev, setPtRev] = useState(0);
  const [shaderMatId, setShaderMatId] = useState<string | null>(null);
  const [activeEnvLook, setActiveEnvLook] = useState<EnvironmentLookId | null>(null);
  const [presetGalleryOpen, setPresetGalleryOpen] = useState(true);
  const [libraryItems, setLibraryItems] = useState<LibraryMaterialEntry[]>([]);
  const materialsFolder = useSettingsStore((s) => s.drafting.materialsFolder);
  const pbrInputRef = useRef<HTMLInputElement | null>(null);
  const vpWrapRef = useRef<HTMLDivElement>(null);
  const ptCanvasRef = useRef<HTMLCanvasElement>(null);
  const ptSessionRef = useRef<PathTraceSession | null>(null);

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
      ptSessionRef.current?.dispose();
      ptSessionRef.current = null;
      setPtSamplesDone(0);
      setPtPaused(false);
      return;
    }

    let cancelled = false;
    let rafId = 0;

    const start = async () => {
      const [{ extractPathTraceScene }, { createBestPathTraceSession, detectPathTraceCapabilities }] =
        await Promise.all([
          import("../../engine/render3d/pathTracer/sceneSnapshot"),
          import("../../engine/render3d/pathTracer/backend"),
        ]);
      if (cancelled) return;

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

      let stepping = false;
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
              if (progressed) setPtSamplesDone(cur.sampleCount);
              if (!cur.paused && cur.sampleCount < cur.targetSamples) {
                rafId = requestAnimationFrame(tick);
              }
            })
            .catch(() => {
              stepping = false;
            });
          return;
        }
        if (cur.step()) {
          setPtSamplesDone(cur.sampleCount);
        }
        if (!cur.paused && cur.sampleCount < cur.targetSamples) {
          rafId = requestAnimationFrame(tick);
        }
      };
      rafId = requestAnimationFrame(tick);
    };

    void start().catch(() => {});

    return () => {
      cancelled = true;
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
            if (progressed) setPtSamplesDone(cur.sampleCount);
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

  // Auto-resync path tracer when lighting rig changes
  const rigKey = [
    rig.preset,
    rig.solar.month,
    rig.solar.day,
    rig.solar.hour.toFixed(2),
    rig.exposure.toFixed(2),
    rig.skyMode,
    rig.backdropMode,
    rig.shadowsEnabled ? "1" : "0",
    rig.clipPlane.enabled ? `${rig.clipPlane.axis}:${rig.clipPlane.offset}:${rig.clipPlane.flipped}` : "off",
    (rig.sceneLights ?? [])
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
          l.width ?? "",
          l.height ?? "",
        ].join(":"),
      )
      .join(","),
  ].join("|");
  useEffect(() => {
    if (!pathTraceOn) return;
    setPtRev((n) => n + 1);
  }, [rigKey]);

  // Smoothly re-sync path tracer when orbiting or zooming <View3D /> underneath
  useEffect(() => {
    if (!pathTraceOn) return;
    const el = vpWrapRef.current;
    if (!el) return;
    let timer = 0;
    const schedule = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setPtRev((n) => n + 1), 220);
    };
    el.addEventListener("pointerup", schedule);
    el.addEventListener("wheel", schedule, { passive: true });
    return () => {
      if (timer) window.clearTimeout(timer);
      el.removeEventListener("pointerup", schedule);
      el.removeEventListener("wheel", schedule);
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
                      bus.emit("view3d:glide", {
                        azimuth: bm.orbit.azimuth,
                        elevation: bm.orbit.elevation,
                        paneId,
                      });
                      if (pathTraceOn) {
                        window.setTimeout(() => setPtRev((n) => n + 1), 350);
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
        <div ref={vpWrapRef} style={{ flex: 1, minWidth: 0, position: "relative" }}>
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
                }}
              />
              <div
                data-testid="render-studio-pt-status"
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
                <span style={{ fontWeight: 600 }}>
                  {ptCaps?.backend === "native-hw-rt"
                    ? t("renderStudio.pt.hwRtBadge")
                    : ptCaps?.backend === "webgl2-gpu"
                      ? t("renderStudio.pt.gpuBadge")
                      : t("renderStudio.pt.cpuBadge")}
                </span>
                {ptCaps?.denoiser === "optix-ai" && (
                  <span style={{ opacity: 0.9, fontWeight: 600 }}>
                    {t("renderStudio.pt.optixBadge")}
                  </span>
                )}
                <span>{`${ptSamplesDone}/${ptSamples} spp`}</span>
              </div>
            </>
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
              }}
            >
              <div style={{ flex: 1, position: "relative", minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                {slotA && slotB ? (
                  <>
                    <img src={slotB} alt={t("renderStudio.slotB")} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />
                    <img
                      src={slotA}
                      alt={t("renderStudio.slotA")}
                      style={{
                        position: "absolute",
                        inset: 0,
                        width: "100%",
                        height: "100%",
                        objectFit: "contain",
                        clipPath: "inset(0 " + String(100 - splitPct) + "% 0 0)",
                      }}
                    />
                    <span style={{ position: "absolute", top: 8, left: 8, padding: "2px 6px", fontSize: 10, borderRadius: 3, background: "var(--hud-bg)", color: "var(--hud-text)", border: "1px solid var(--hud-border)" }}>
                      {t("renderStudio.slotA")}
                    </span>
                    <span style={{ position: "absolute", top: 8, right: 8, padding: "2px 6px", fontSize: 10, borderRadius: 3, background: "var(--hud-bg)", color: "var(--hud-text)", border: "1px solid var(--hud-border)" }}>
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
              materials.map((m) => (
                <div
                  key={m.id}
                  onClick={() => {
                    if (clickAssign && drawing.selected.size > 0) handleAssignMaterial(m.id);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "5px 6px",
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    cursor: clickAssign ? "pointer" : "default",
                  }}
                >
                  <span
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: 2,
                      background: "rgb(" + m.diffuse.r + ", " + m.diffuse.g + ", " + m.diffuse.b + ")",
                      border: "1px solid var(--border)",
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {m.name}
                  </span>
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
              ))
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
