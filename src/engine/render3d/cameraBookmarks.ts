import type { Point3 } from "../geometry/plane";
import type { LightingPresetId, ProjectionMode, SkyMode } from "./lightingRig";

export interface CameraBookmarkOrbit {
  readonly azimuth: number;
  readonly elevation: number;
  readonly roll: number;
  readonly halfHeight: number;
  readonly target: Point3;
}

export interface CameraBookmark {
  readonly name: string;
  readonly orbit: CameraBookmarkOrbit;
  readonly projection: ProjectionMode;
  readonly fov: number;
  readonly lightingPreset?: LightingPresetId;
  readonly twoPointPerspective?: boolean;
  readonly skyMode?: SkyMode;
  readonly thumbnailDataUrl?: string;
}

const bookmarksByDrawing = new Map<string, Map<string, CameraBookmark>>();
const bookmarkListeners = new Set<() => void>();

function notifyBookmarks(): void {
  for (const fn of bookmarkListeners) fn();
}

export function saveCameraBookmark(drawingId: string, bookmark: CameraBookmark): CameraBookmark {
  const cleanName = bookmark.name.trim() || "View";
  const normalized: CameraBookmark = {
    name: cleanName,
    orbit: {
      azimuth: bookmark.orbit.azimuth,
      elevation: bookmark.orbit.elevation,
      roll: bookmark.orbit.roll,
      halfHeight: bookmark.orbit.halfHeight,
      target: { ...bookmark.orbit.target },
    },
    projection: bookmark.projection,
    fov: bookmark.fov,
    ...(bookmark.lightingPreset !== undefined ? { lightingPreset: bookmark.lightingPreset } : {}),
    ...(bookmark.twoPointPerspective !== undefined ? { twoPointPerspective: bookmark.twoPointPerspective } : {}),
    ...(bookmark.skyMode !== undefined ? { skyMode: bookmark.skyMode } : {}),
    ...(bookmark.thumbnailDataUrl !== undefined ? { thumbnailDataUrl: bookmark.thumbnailDataUrl } : {}),
  };
  let map = bookmarksByDrawing.get(drawingId);
  if (!map) {
    map = new Map<string, CameraBookmark>();
    bookmarksByDrawing.set(drawingId, map);
  }
  map.set(cleanName.toLowerCase(), normalized);
  notifyBookmarks();
  return normalized;
}

export function listCameraBookmarks(drawingId: string): CameraBookmark[] {
  const map = bookmarksByDrawing.get(drawingId);
  return map ? [...map.values()] : [];
}

export function getCameraBookmark(drawingId: string, name: string): CameraBookmark | null {
  const map = bookmarksByDrawing.get(drawingId);
  if (!map) return null;
  return map.get(name.trim().toLowerCase()) ?? null;
}

export function removeCameraBookmark(drawingId: string, name: string): boolean {
  const map = bookmarksByDrawing.get(drawingId);
  if (!map) return false;
  const ok = map.delete(name.trim().toLowerCase());
  if (ok) notifyBookmarks();
  return ok;
}

export function clearCameraBookmarks(drawingId?: string): void {
  if (drawingId !== undefined) bookmarksByDrawing.delete(drawingId);
  else bookmarksByDrawing.clear();
  notifyBookmarks();
}

export function onCameraBookmarksChange(fn: () => void): () => void {
  bookmarkListeners.add(fn);
  return () => {
    bookmarkListeners.delete(fn);
  };
}
