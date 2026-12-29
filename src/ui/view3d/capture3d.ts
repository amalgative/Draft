import {
  applyLightingPreset,
  getLightingState,
  updateLightingState,
  type ProjectionMode,
} from "../../engine/render3d/lightingRig";
import type { CameraBookmark, CameraBookmarkOrbit } from "../../engine/render3d/cameraBookmarks";
import type { RenderCaptureOptions } from "../../engine/render3d/renderCapture";
import { encodeRgbaToPng } from "../../engine/render3d/pngEncode";
import { guardOrthographicBackground } from "./setupLighting";
import {
  Color,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Camera,
  type Material,
  type Scene,
  type WebGLRenderer,
} from "three";

export interface Capture3DTarget {
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly activeCamera: () => Camera;
  readonly getSize: () => { w: number; h: number };
  readonly placeCameras: (aspect: number) => void;
  readonly applyLighting: () => void;
  readonly applyBookmark?: (bm: CameraBookmark) => () => void;
  readonly applyCameraPose?: (pose: {
    readonly orbit: CameraBookmarkOrbit;
    readonly fov?: number;
    readonly projection?: ProjectionMode;
  }) => () => void;
  readonly applySolarOverride?: (solar: {
    readonly azimuthDeg: number;
    readonly elevationDeg: number;
  }) => () => void;
  readonly applyAzimuthDelta?: (deg: number) => () => void;
  readonly redraw: () => void;
  readonly isDisposed: () => boolean;
}

/**
 * Capture an offscreen/high-resolution PNG from a live WebGLRenderer + Scene,
 * temporarily applying optional lighting preset, render style (clay/technical),
 * camera bookmark, or transparent-alpha overrides and restoring prior state in `finally`.
 */
export async function capture3DViewportPng(
  target: Capture3DTarget,
  capW: number,
  capH: number,
  options?: RenderCaptureOptions,
): Promise<Uint8Array | null> {
  if (target.isDisposed()) return null;
  const { renderer, scene, activeCamera, getSize, placeCameras, applyLighting, applyBookmark, applyCameraPose, applySolarOverride, applyAzimuthDelta, redraw } = target;
  const prev = getSize();
  const prevDpr = renderer.getPixelRatio();
  const prevClearAlpha = renderer.getClearAlpha();
  const prevBackground = scene.background;
  const prevOverride = scene.overrideMaterial;
  const prevRig = options?.lightingPreset ? { ...getLightingState(), clipPlane: { ...getLightingState().clipPlane } } : null;
  let restoreBookmark: (() => void) | null = null;
  let restorePose: (() => void) | null = null;
  let restoreSolar: (() => void) | null = null;
  let restoreAzimuth: (() => void) | null = null;
  let tempMat: Material | null = null;
  let inkGroup: Group | null = null;
  let inkMat: LineBasicMaterial | null = null;
  let backgroundModified = false;
  let viewOffsetCam: { clearViewOffset?: () => void } | null = null;

  try {
    if (options?.cameraBookmark && applyBookmark) {
      restoreBookmark = applyBookmark(options.cameraBookmark);
    }
    if (options?.cameraOrbit && applyCameraPose) {
      restorePose = applyCameraPose({
        orbit: options.cameraOrbit,
        ...(options.cameraFov !== undefined ? { fov: options.cameraFov } : {}),
        ...(options.cameraProjection !== undefined ? { projection: options.cameraProjection } : {}),
      });
    }
    if (options?.solarOverride && applySolarOverride) {
      restoreSolar = applySolarOverride(options.solarOverride);
    }
    if (options?.azimuthDeltaDeg && applyAzimuthDelta) {
      restoreAzimuth = applyAzimuthDelta(options.azimuthDeltaDeg);
    }
    if (options?.lightingPreset) {
      applyLightingPreset(options.lightingPreset);
      applyLighting();
    }
    if (options?.renderStyle === "clay") {
      tempMat = new MeshStandardMaterial({ color: 0xe6e4df, roughness: 0.92, metalness: 0.0 });
      scene.overrideMaterial = tempMat;
      if (!options.transparentBackground) {
        scene.background = new Color(0xdcdde0);
        backgroundModified = true;
      }
    } else if (options?.renderStyle === "clayInk") {
      tempMat = new MeshStandardMaterial({ color: 0xedeae4, roughness: 0.94, metalness: 0.0 });
      scene.overrideMaterial = tempMat;
      inkGroup = new Group();
      inkMat = new LineBasicMaterial({ color: 0x1e293b });
      scene.traverse((obj) => {
        if (obj instanceof Mesh && obj.visible && obj.geometry) {
          const eg = new EdgesGeometry(obj.geometry, 25);
          const ls = new LineSegments(eg, inkMat!);
          ls.matrixAutoUpdate = false;
          obj.updateMatrixWorld(true);
          ls.matrix.copy(obj.matrixWorld);
          inkGroup!.add(ls);
        }
      });
      scene.add(inkGroup);
      if (!options.transparentBackground) {
        scene.background = new Color(0xf5f3ef);
        backgroundModified = true;
      }
    } else if (options?.renderStyle === "whiteCard") {
      tempMat = new MeshStandardMaterial({ color: 0xfafafa, roughness: 0.96, metalness: 0.0 });
      scene.overrideMaterial = tempMat;
      if (!options.transparentBackground) {
        scene.background = new Color(0xffffff);
        backgroundModified = true;
      }
    } else if (options?.renderStyle === "technical") {
      tempMat = new MeshBasicMaterial({
        color: 0xf4f6f8,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
      scene.overrideMaterial = tempMat;
      if (!options.transparentBackground) {
        scene.background = new Color(0xffffff);
        backgroundModified = true;
      }
    }
    if (options?.transparentBackground) {
      scene.background = null;
      renderer.setClearAlpha(0);
      backgroundModified = true;
    }

    if (options?.signal?.aborted) return null;

    const ss = options?.supersample === 4 ? 4 : options?.supersample === 2 ? 2 : 1;
    const safeW = Math.max(1, Math.min(16384, Math.floor(capW)));
    const safeH = Math.max(1, Math.min(16384, Math.floor(capH)));
    const useTiling = safeW * ss > 4096 || safeH * ss > 4096;

    if (!useTiling) {
      const renderW = Math.min(4096, Math.round(safeW * ss));
      const renderH = Math.min(4096, Math.round(safeH * ss));
      renderer.setPixelRatio(1);
      renderer.setSize(renderW, renderH, false);
      const capAspect = renderH > 0 ? renderW / renderH : 1;
      placeCameras(capAspect);
      const capCam = activeCamera();
      if (guardOrthographicBackground(scene, capCam, 0xffffff)) {
        backgroundModified = true;
      }
      renderer.render(scene, capCam);

      let outCanvas: HTMLCanvasElement = renderer.domElement;
      if (ss > 1 && typeof document !== "undefined") {
        const ds = document.createElement("canvas");
        ds.width = safeW;
        ds.height = safeH;
        const ctx = ds.getContext("2d");
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(renderer.domElement, 0, 0, safeW, safeH);
          outCanvas = ds;
        }
      }

      const dataUrl = outCanvas.toDataURL("image/png");
      const b64 = dataUrl.split(",")[1];
      if (!b64) return null;
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    }

    if (typeof document === "undefined") return null;
    const maxTile = Math.min(2048, renderer.capabilities?.maxTextureSize || 2048);
    const tileSs = ss >= 2 ? 2 : 1;
    const tileStep = Math.max(256, Math.floor(maxTile / tileSs));

    const capAspect = safeH > 0 ? safeW / safeH : 1;
    placeCameras(capAspect);
    const capCam = activeCamera() as Camera & {
      setViewOffset?: (
        fullWidth: number,
        fullHeight: number,
        x: number,
        y: number,
        width: number,
        height: number,
      ) => void;
      clearViewOffset?: () => void;
    };
    if (typeof capCam.setViewOffset !== "function") return null;
    viewOffsetCam = capCam;

    if (guardOrthographicBackground(scene, capCam, 0xffffff)) {
      backgroundModified = true;
    }

    const tilesX = Math.ceil(safeW / tileStep);
    const tilesY = Math.ceil(safeH / tileStep);
    const tileCount = tilesX * tilesY;
    const fullRgba = new Uint8Array(safeW * safeH * 4);
    const stageCanvas = document.createElement("canvas");
    stageCanvas.width = tileStep;
    stageCanvas.height = tileStep;
    const stageCtx = stageCanvas.getContext("2d");
    if (!stageCtx) return null;

    renderer.setPixelRatio(1);
    let tileIdx = 0;
    for (let ty = 0; ty < safeH; ty += tileStep) {
      const th = Math.min(tileStep, safeH - ty);
      for (let tx = 0; tx < safeW; tx += tileStep) {
        if (options?.signal?.aborted) return null;
        const tw = Math.min(tileStep, safeW - tx);
        const renderTw = tw * tileSs;
        const renderTh = th * tileSs;
        renderer.setSize(renderTw, renderTh, false);
        capCam.setViewOffset(safeW, safeH, tx, ty, tw, th);
        renderer.render(scene, capCam);

        stageCtx.clearRect(0, 0, tw, th);
        stageCtx.imageSmoothingEnabled = true;
        stageCtx.imageSmoothingQuality = "high";
        stageCtx.drawImage(renderer.domElement, 0, 0, renderTw, renderTh, 0, 0, tw, th);
        const imgData = stageCtx.getImageData(0, 0, tw, th).data;
        const copyRowBytes = tw * 4;
        const fullRowBytes = safeW * 4;
        for (let r = 0; r < th; r++) {
          const srcOff = r * copyRowBytes;
          const dstOff = (ty + r) * fullRowBytes + tx * 4;
          fullRgba.set(imgData.subarray(srcOff, srcOff + copyRowBytes), dstOff);
        }

        tileIdx += 1;
        options?.onProgress?.(tileIdx, tileCount);
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (options?.signal?.aborted) return null;
    return await encodeRgbaToPng(fullRgba, safeW, safeH);
  } catch {
    return null;
  } finally {
    if (inkGroup) {
      scene.remove(inkGroup);
      for (const child of inkGroup.children) {
        if (child instanceof LineSegments) child.geometry.dispose();
      }
      inkGroup = null;
    }
    inkMat?.dispose();
    scene.overrideMaterial = prevOverride;
    tempMat?.dispose();
    if (backgroundModified) {
      scene.background = prevBackground;
      renderer.setClearAlpha(prevClearAlpha);
    }
    if (prevRig) {
      applyLightingPreset(prevRig.preset);
      updateLightingState(prevRig);
      applyLighting();
    }
    restoreAzimuth?.();
    restoreSolar?.();
    restorePose?.();
    restoreBookmark?.();
    viewOffsetCam?.clearViewOffset?.();
    renderer.setPixelRatio(prevDpr);
    renderer.setSize(prev.w, prev.h, false);
    redraw();
  }
}
