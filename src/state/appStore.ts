import { create } from "zustand";
import type { CameraState } from "../engine/viewport/camera";

/**
 * UI-facing app state. The live camera used by the render hot path is held
 * imperatively by the drawing view; the copies here are throttled mirrors, for
 * chrome (the zoom readout, VIEW's current window) only — never the render
 * source of truth.
 */
interface AppStore {
  /**
   * Each open drawing's 2D camera, as its pane last published it, keyed by
   * drawing id. The status bar reads the ACTIVE drawing's entry.
   *
   * ⛔⛔ **PER DOCUMENT, because one shared camera was the defect.** Until 2026-10-18
   * this was a single `camera` that whichever pane published last owned. A tab
   * whose pane is in 3D has no 2D pane mounted (App swaps `View3D` in its
   * place), so switching to it published nothing and the readout went on
   * showing the tab the drafter had just LEFT — 7.75× against its own 5.17×,
   * found driving on 2026-10-03. Keyed by drawing, the readout can only show
   * the active drawing's own camera, or none.
   *
   * ⚠ An entry stays after its pane unmounts — that is the point: a tab
   * swapped to 3D keeps the zoom its 2D view was left at, exactly as it did
   * before the swap when it was the only tab.
   */
  cameras: Readonly<Record<string, CameraState>>;
  /** World-space cursor position for the status bar, or null when off-canvas. */
  cursor: { x: number; y: number } | null;
  /**
   * The 3D pane's cursor, for the status bar (spec.md §16.2, §16.6).
   *
   * ⚠⚠ **A SEPARATE field rather than a Z bolted onto `cursor`, because the two
   * are different quantities.** `cursor` is a PLAN point that the status bar
   * still has to drop onto the construction plane; this one is already in that
   * plane's own frame, and it carries §16.2's Z — which the 2D pane cannot
   * state at all, since a plan pick has no elevation to report.
   *
   * ⚠ `z` is OPTIONAL and absent means the current elevation, which is §16.2's
   * own rule and the one `answerPoint` follows when it composes a coordinate. A
   * pick that landed on the construction plane says nothing about height because
   * there is nothing to say.
   *
   * Null when the 3D pane is not the live one, or the cursor has left it — so
   * whichever pane is showing owns the readout and a swap cannot leave the other
   * one's last position sitting there.
   */
  cursor3d: { point: { x: number; y: number }; z?: number } | null;
  error: string | null;
  setCamera: (drawingId: string, camera: CameraState) => void;
  setCursor: (cursor: { x: number; y: number } | null) => void;
  setCursor3d: (cursor3d: { point: { x: number; y: number }; z?: number } | null) => void;
  setError: (error: string | null) => void;
}

export const useAppStore = create<AppStore>((set) => ({
  cameras: {},
  cursor: null,
  cursor3d: null,
  error: null,
  setCamera: (drawingId, camera) => set((s) => ({ cameras: { ...s.cameras, [drawingId]: camera } })),
  setCursor: (cursor) => set({ cursor }),
  setCursor3d: (cursor3d) => set({ cursor3d }),
  setError: (error) => set({ error }),
}));
