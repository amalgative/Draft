import {
  applyLightingPreset,
  getLightingState,
  updateLightingState,
} from "../../engine/render3d/lightingRig";
import type { CameraBookmark } from "../../engine/render3d/cameraBookmarks";
import type { RenderCaptureOptions } from "../../engine/render3d/renderCapture";
import {
  Color,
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
  const { renderer, scene, activeCamera, getSize, placeCameras, applyLighting, applyBookmark, applyAzimuthDelta, redraw } = target;
  const prev = getSize();
  const prevDpr = renderer.getPixelRatio();
  const prevClearAlpha = renderer.getClearAlpha();
  const prevBackground = scene.background;
  const prevOverride = scene.overrideMaterial;
  const prevRig = options?.lightingPreset ? { ...getLightingState(), clipPlane: { ...getLightingState().clipPlane } } : null;
  let restoreBookmark: (() => void) | null = null;
  let restoreAzimuth: (() => void) | null = null;
  let tempMat: Material | null = null;
  let backgroundModified = false;

  try {
    if (options?.cameraBookmark && applyBookmark) {
      restoreBookmark = applyBookmark(options.cameraBookmark);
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

    renderer.setPixelRatio(1);
    renderer.setSize(capW, capH, false);
    const capAspect = capH > 0 ? capW / capH : 1;
    placeCameras(capAspect);
    renderer.render(scene, activeCamera());

    const dataUrl = renderer.domElement.toDataURL("image/png");
    const b64 = dataUrl.split(",")[1];
    if (!b64) return null;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  } finally {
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
    restoreBookmark?.();
    renderer.setPixelRatio(prevDpr);
    renderer.setSize(prev.w, prev.h, false);
    redraw();
  }
}
