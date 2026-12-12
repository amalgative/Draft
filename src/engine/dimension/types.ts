import type { Point } from "../geometry/vec";
import type { Arc } from "../geometry/arc";
import type { ArrowKind } from "../scene/dimStyle";

/**
 * The drawable form of a dimension, shared by every dimension type
 * (spec.md §8.5–8.7).
 *
 * One shape for all of them rather than a union per type: the renderer draws
 * lines, arcs, arrowheads and one string, and every dimension is some
 * arrangement of exactly those. A per-type union would push the arrangement
 * decision into the renderer, which is the one place it must not be — that is
 * where it stops being testable without a canvas.
 */

export interface DimArrow {
  at: Point;
  /** Direction the TIP points, in radians. */
  angle: number;
  kind: ArrowKind;
  size: number;
}

export interface DimText {
  at: Point;
  content: string;
  height: number;
  rotation: number;
  hAlign: "left" | "center" | "right";
  vAlign: "baseline" | "bottom" | "middle" | "top";
}

export interface DimGeometry {
  /** The measured value: a LENGTH for linear/aligned/radial, RADIANS for angular. */
  measurement: number;
  /** Extension lines, absent where an origin already sits on the dimension line. */
  extensions: [Point, Point][];
  /** Straight parts of the dimension line, including any leader and dogleg. */
  dimLine: [Point, Point][];
  /** Curved parts — an angular dimension's line is an arc (§8.6). */
  dimArcs: Arc[];
  /** Centre-mark strokes, drawn by radial and diameter dimensions (§8.7). */
  centerMark: [Point, Point][];
  arrows: DimArrow[];
  text: DimText;
  /** True when the fit rules pushed the text beyond the measured span. */
  textOutside: boolean;
  /** True when the arrowheads were flipped to point inward from outside. */
  arrowsOutside: boolean;
}

/** The empty shape every geometry builder starts from. */
export const emptyGeometry = (): Omit<DimGeometry, "measurement" | "text"> => ({
  extensions: [],
  dimLine: [],
  dimArcs: [],
  centerMark: [],
  arrows: [],
  textOutside: false,
  arrowsOutside: false,
});
