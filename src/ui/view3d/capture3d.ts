import {
  applyLightingPreset,
  getLightingState,
  updateLightingState,
} from "../../engine/render3d/lightingRig";
import type { RenderCaptureOptions } from "../../engine/render3d/renderCapture";
import type { Camera, Scene, WebGLRenderer } from "three";

export interface Capture3DTarget {
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly activeCamera: () => Camera;
  readonly getSize: () => { w: number; h: number };
  readonly placeCameras: (aspect: number) => void;
  readonly applyLighting: () => void;
  readonly redraw: () => void;
  readonly isDisposed: () => boolean;
}

/**
 * Capture an offscreen/high-resolution PNG from a live WebGLRenderer + Scene,
 * temporarily applying optional lighting preset or transparent-alpha overrides
 * and always restoring prior state in `finally`.
 */
export async function capture3DViewportPng(
  target: Capture3DTarget,
  capW: number,
  capH: number,
  options?: RenderCaptureOptions,
): Promise<Uint8Array | null> {
  if (target.isDisposed()) return null;
  const { renderer, scene, activeCamera, getSize, placeCameras, applyLighting, redraw } = target;
  const prev = getSize();
  const prevDpr = renderer.getPixelRatio();
  const prevClearAlpha = renderer.getClearAlpha();
  const prevBackground = scene.background;
  const prevRig = options?.lightingPreset ? { ...getLightingState(), clipPlane: { ...getLightingState().clipPlane } } : null;

  try {
    if (options?.lightingPreset) {
      applyLightingPreset(options.lightingPreset);
      applyLighting();
    }
    if (options?.transparentBackground) {
      scene.background = null;
      renderer.setClearAlpha(0);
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
    if (options?.transparentBackground) {
      scene.background = prevBackground;
      renderer.setClearAlpha(prevClearAlpha);
    }
    if (prevRig) {
      applyLightingPreset(prevRig.preset);
      updateLightingState(prevRig);
      applyLighting();
    }
    renderer.setPixelRatio(prevDpr);
    renderer.setSize(prev.w, prev.h, false);
    redraw();
  }
}
