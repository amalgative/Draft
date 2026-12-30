/**
 * Pure Render Studio batch queue model.
 *
 * Allows users to enqueue combinations of camera bookmarks, stylization modes,
 * and output resolutions, then process them sequentially into a downloadable
 * ZIP archive or individual PNG frames.
 */

import type { StylizationMode } from "./stylization";

export type RenderQueueStatus = "queued" | "rendering" | "done" | "error";

export interface RenderQueueItem {
  readonly id: string;
  readonly bookmarkName: string;
  readonly styleMode: StylizationMode;
  readonly resId: string;
  readonly width: number;
  readonly height: number;
  readonly status: RenderQueueStatus;
  readonly error?: string;
  readonly thumbnailUrl?: string;
}

export function createQueueItem(
  bookmarkName: string,
  styleMode: StylizationMode,
  resId: string,
  width: number,
  height: number,
  id?: string,
): RenderQueueItem {
  return {
    id: id ?? ("rq-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6)),
    bookmarkName: bookmarkName.trim() || "Current View",
    styleMode,
    resId,
    width: Math.max(64, Math.floor(width)),
    height: Math.max(64, Math.floor(height)),
    status: "queued",
  };
}

export function enqueueRenderItem(
  queue: readonly RenderQueueItem[],
  item: RenderQueueItem,
): RenderQueueItem[] {
  return [...queue, item];
}

export function removeRenderQueueItem(
  queue: readonly RenderQueueItem[],
  id: string,
): RenderQueueItem[] {
  return queue.filter((item) => item.id !== id);
}

export function updateRenderQueueItem(
  queue: readonly RenderQueueItem[],
  id: string,
  patch: Partial<Pick<RenderQueueItem, "status" | "error" | "thumbnailUrl">>,
): RenderQueueItem[] {
  return queue.map((item) => (item.id === id ? { ...item, ...patch } : item));
}

export function reorderRenderQueueItem(
  queue: readonly RenderQueueItem[],
  fromId: string,
  toId: string,
): RenderQueueItem[] {
  if (fromId === toId) return [...queue];
  const fromIdx = queue.findIndex((x) => x.id === fromId);
  const toIdx = queue.findIndex((x) => x.id === toId);
  if (fromIdx < 0 || toIdx < 0) return [...queue];
  const next = [...queue];
  const [moved] = next.splice(fromIdx, 1);
  if (!moved) return [...queue];
  next.splice(toIdx, 0, moved);
  return next;
}

export function enqueueRenderMatrix(
  queue: readonly RenderQueueItem[],
  bookmarkNames: readonly string[],
  styles: readonly StylizationMode[],
  resId: string,
  width: number,
  height: number,
): RenderQueueItem[] {
  const next = [...queue];
  let seq = 0;
  const stamp = Date.now().toString(36);
  for (const bm of bookmarkNames) {
    for (const style of styles) {
      seq += 1;
      next.push(
        createQueueItem(bm, style, resId, width, height, "rqm-" + stamp + "-" + String(seq)),
      );
    }
  }
  return next;
}

export function resetRenderQueueStatuses(
  queue: readonly RenderQueueItem[],
): RenderQueueItem[] {
  return queue.map((item) => ({ ...item, status: "queued", error: undefined }));
}
