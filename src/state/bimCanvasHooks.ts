/**
 * Lazy hook seam connecting `DrawingView` and `View3D` canvas inference, direct gestures,
 * placement previews, and BIM context actions to `src/bim/` without introducing any static
 * import from `src/ui/` into `src/bim/`.
 */

import type { Point } from "../engine/geometry/vec";
import type { Drawing } from "../engine/scene/drawing";
import type { CommandSession } from "../commands/session";
import type { ParametricBimSpecs } from "../engine/graph/bimBake";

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
    | "roomTag"
    | "sectionLevel"
    | "sectionHeight";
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

export interface BimGhostArc {
  readonly center: Point;
  readonly radius: number;
  readonly startAngle: number;
  readonly endAngle: number;
}

export interface BimPlacementGhost {
  readonly polygons: readonly (readonly Point[])[];
  readonly lines: readonly (readonly [Point, Point])[];
  readonly arcs: readonly BimGhostArc[];
  readonly labels: readonly { readonly point: Point; readonly text: string }[];
  readonly snapped: boolean;
}

export interface BimContextAction {
  readonly id: string;
  readonly label: string;
  readonly separatorBefore?: boolean;
  readonly run: () => void;
}

export interface BimSummarySnapshot {
  readonly levels: readonly { readonly id: string; readonly name: string; readonly elevationMm: number }[];
  readonly counts: Readonly<Record<string, number>>;
  readonly sheetCount: number;
  readonly specItemCount: number;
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
  getPlacementGhost?(
    drawing: Drawing,
    cursor: Point,
    basePoint: Point | null,
  ): BimPlacementGhost | null;
  togglePlacementFlip?(): boolean;
  getBimContextActions?(
    drawing: Drawing,
    selectedEntityIds: ReadonlySet<string>,
    session?: CommandSession | null,
  ): BimContextAction[];
  getSelectedBimBadge?(
    drawing: Drawing,
    selectedEntityIds: ReadonlySet<string>,
  ): string | null;
  /** Return inline Flip Hand / Flip Facing callbacks when a single door/window is selected. */
  getSelectedBimOpeningFlip?(
    drawing: Drawing,
    selectedEntityIds: ReadonlySet<string>,
  ): { readonly flipHand: () => void; readonly flipFacing: () => void } | null;
  getBim3dHandles?(
    drawing: Drawing,
    selectedEntityIds: ReadonlySet<string>,
  ): readonly {
    readonly id: string;
    readonly kind: string;
    readonly elementId: string;
    readonly at: { readonly x: number; readonly y: number; readonly z: number };
    readonly axis: "z" | "xy";
  }[];
  applyBim3dHandle?(
    drawing: Drawing,
    handleId: string,
    nextWorld: { readonly x: number; readonly y: number; readonly z: number },
    opts?: { readonly skipSync?: boolean; readonly undoName?: string },
  ): { readonly ok: boolean; readonly readout?: string };
  isFamilyEditTab?(drawingId: string): boolean;
  onBeforeCloseTab?(drawingId: string): boolean | undefined;
  /** Return sorted BIM story/level elevations for 3D Walkthrough floor jumping. */
  getBimLevels?(
    drawing: Drawing,
  ): readonly { readonly id: string; readonly name: string; readonly elevation: number }[];
  /** Return a plain-JSON BIM summary for AI context & MCP bridge discovery. */
  getBimSummary?(drawing: Drawing): BimSummarySnapshot | null;
  /** Create or reconcile native schedulable BIM elements from parametric `bim*` graph specs. */
  bakeGraphToBim?(
    drawing: Drawing,
    specs: ParametricBimSpecs,
  ): {
    walls: number;
    floors: number;
    columns: number;
    beams: number;
    roofs: number;
    curtainWalls: number;
    rooms: number;
    updated: number;
    removed: number;
    refused: number;
  } | null;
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
