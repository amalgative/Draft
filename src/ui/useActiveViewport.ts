import { useSyncExternalStore } from "react";
import {
  activeViewport,
  drawingPaneBordered,
  onActiveViewportChange,
} from "../engine/render3d/currentView";

/**
 * The drawing's ACTIVE VIEWPORT — the pane with the border (added 2026-10-06).
 *
 * ⚠ Every pane reads its border from THIS, and nothing else: the 2D pane and
 * each 3D pane compare it with their own id. A pane keeping its own "am I
 * active" flag is how the 2D pane came to have no border while being the pane
 * a model plot's "Current viewport" plotted — two answers to one question.
 */
export function useActiveViewport(drawingId: string): string {
  return useSyncExternalStore(onActiveViewportChange, () => activeViewport(drawingId));
}

/** Whether the 2D pane draws the border — `drawingPaneBordered`, kept live. */
export function useDrawingPaneBordered(drawingId: string): boolean {
  return useSyncExternalStore(onActiveViewportChange, () => drawingPaneBordered(drawingId));
}
