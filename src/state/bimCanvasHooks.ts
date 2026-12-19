/**
 * Lazy hook seam connecting `DrawingView` canvas inference and direct gestures to
 * `src/bim/` without introducing any static import from `src/ui/` into `src/bim/`.
 */

import type { Point } from "../engine/geometry/vec";
import type { Drawing } from "../engine/scene/drawing";

export interface BimInferenceResult {
  readonly point: Point;
  readonly label: string;
  readonly guide: readonly [Point, Point] | null;
  readonly locked: boolean;
}

export interface BimGestureHandle {
  readonly kind:
    | "end"
    | "face"
    | "massFace"
    | "openingSlide"
    | "pointMove"
    | "linearEnd"
    | "arcEnd"
    | "arcRadius"
    | "roomTag";
  readonly elementId: string;
  readonly meta: unknown;
}

export interface BimGripVisual {
  readonly point: Point;
  readonly kind: BimGestureHandle["kind"];
  readonly shape: "square" | "diamond" | "circle";
  readonly elementId: string;
}

export interface BimGesturePreview {
  readonly label: string;
  readonly typeWarning: string | null;
  readonly refused?: string;
}

export interface BimListeningDimVisual {
  readonly id: string;
  readonly from: Point;
  readonly to: Point;
  readonly label: string;
}

export interface BimCanvasHooks {
  infer(
    drawing: Drawing,
    raw: Point,
    tolerance: number,
    base: Point | null,
    shiftHeld: boolean,
  ): BimInferenceResult | null;
  clearInference(drawing: Drawing): void;
  beginGesture(drawing: Drawing, world: Point, tolerance: number): BimGestureHandle | null;
  previewGesture(drawing: Drawing, handle: BimGestureHandle, world: Point): BimGesturePreview | null;
  commitGesture(
    drawing: Drawing,
    handle: BimGestureHandle,
    world: Point,
    echo: (msg: string, kind?: "error") => void,
  ): boolean;
  getSelectedGrips(drawing: Drawing, selectedEntityIds: ReadonlySet<string>): BimGripVisual[];
  getListeningDims?(drawing: Drawing, selectedEntityIds: ReadonlySet<string>): BimListeningDimVisual[];
  commitListeningDim?(drawing: Drawing, dimId: string, nextMm: number): boolean;
}

let activeHooks: BimCanvasHooks | null = null;

/** Register the BIM canvas inference/gesture hooks once `src/bim/loader.ts` loads. */
export function registerBimCanvasHooks(hooks: BimCanvasHooks): void {
  activeHooks = hooks;
}

/** Return the registered BIM canvas hooks if loaded, otherwise `null`. */
export function getBimCanvasHooks(): BimCanvasHooks | null {
  return activeHooks;
}
