import type { Camera, Object3D, Scene } from "three";
import type { LightingPresetId, LightingRigState, ProjectionMode } from "./lightingRig";
import type { CameraBookmark, CameraBookmarkOrbit } from "./cameraBookmarks";

export type RenderStyle3D = "pbr" | "clay" | "clayInk" | "technical" | "whiteCard";

export interface RenderCaptureOptions {
  readonly lightingPreset?: LightingPresetId;
  readonly transparentBackground?: boolean;
  readonly renderStyle?: RenderStyle3D;
  readonly supersample?: 1 | 2 | 4;
  readonly bookmarkName?: string;
  readonly cameraBookmark?: CameraBookmark;
  readonly cameraOrbit?: CameraBookmarkOrbit;
  readonly cameraFov?: number;
  readonly cameraProjection?: ProjectionMode;
  readonly solarOverride?: { readonly azimuthDeg: number; readonly elevationDeg: number };
  readonly azimuthDeltaDeg?: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (done: number, total: number) => void;
}

export type Render3DCaptureFn = (
  width: number,
  height: number,
  options?: RenderCaptureOptions,
) => Promise<Uint8Array | null>;

export interface Render3DSceneHandle {
  readonly scene: Scene;
  readonly camera: Camera;
  readonly rig: LightingRigState;
  readonly excludeObjects?: ReadonlySet<Object3D>;
}

export type Render3DSceneProvider = () => Render3DSceneHandle | null;

const captures = new Map<string, Render3DCaptureFn>();
const sceneProviders = new Map<string, Render3DSceneProvider>();
let activePaneId: string | null = null;

/** Register a live scene snapshot provider for path tracing. */
export function registerRender3DSceneProvider(
  paneId: string,
  fn: Render3DSceneProvider,
): () => void {
  sceneProviders.set(paneId, fn);
  if (!activePaneId) activePaneId = paneId;
  return () => {
    if (sceneProviders.get(paneId) === fn) sceneProviders.delete(paneId);
  };
}

/** Retrieve the active 3D scene handle for path tracing, or `null` if unavailable. */
export function getActiveRender3DScene(paneId?: string): Render3DSceneHandle | null {
  const provider =
    (paneId ? sceneProviders.get(paneId) : undefined) ??
    (activePaneId ? sceneProviders.get(activePaneId) : undefined) ??
    sceneProviders.values().next().value;
  return provider ? provider() : null;
}

/** Register an offscreen/hi-res capture callback for a mounted 3D viewport pane. */
export function registerRender3DCapture(paneId: string, fn: Render3DCaptureFn): () => void {
  captures.set(paneId, fn);
  activePaneId = paneId;
  return () => {
    if (captures.get(paneId) === fn) captures.delete(paneId);
    if (activePaneId === paneId) {
      const next = captures.keys().next();
      activePaneId = next.done ? null : next.value;
    }
  };
}

/** Mark `paneId` as the most recently focused 3D viewport for `RENDER`. */
export function setActiveRender3DPane(paneId: string): void {
  if (captures.has(paneId)) activePaneId = paneId;
}

export function hasActiveRender3DCapture(): boolean {
  if (activePaneId && captures.has(activePaneId)) return true;
  return captures.size > 0;
}

/** Render the active 3D viewport at `(width, height)` and return PNG bytes, or `null` if unavailable. */
export async function captureActive3DRender(
  width: number,
  height: number,
  options?: RenderCaptureOptions,
): Promise<Uint8Array | null> {
  const fn =
    (activePaneId ? captures.get(activePaneId) : undefined) ??
    captures.values().next().value;
  if (!fn) return null;
  return options ? fn(width, height, options) : fn(width, height);
}
