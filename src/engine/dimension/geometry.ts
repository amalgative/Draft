import { centerLineGeometry, centerMarkGeometry } from "./centerGeometry";
import type { DimensionEntityFields } from "../scene/dimension";
import type { DimStyle } from "../scene/dimStyle";
import type { DimGeometry } from "./types";
import { linearDimensionGeometry, measureLinear } from "./linearGeometry";
import {
  angularDimensionGeometry,
  measureAngular,
  measureArcLength,
} from "./angularGeometry";
import {
  joggedDimensionGeometry,
  measureRadial,
  radialDimensionGeometry,
} from "./radialGeometry";
import { ordinateDimensionGeometry, measureOrdinate } from "./ordinateGeometry";
import { leaderGeometry } from "./leaderGeometry";
import { trimDimLineUnderArrows } from "./arrowhead";

/**
 * The one place a dimension's type chooses its geometry (spec.md §8.5–8.7).
 *
 * Every consumer — the renderer, the associativity pass, the placement preview —
 * calls through here, so adding a dimension type is a case in these two switches
 * plus a module, and never a branch in the renderer.
 */

/**
 * What KIND of quantity a dimension measures, which decides how it formats.
 *
 * An angular dimension's measurement is in RADIANS, and running it through the
 * length formatter would print `1.5708` where the drawing should read `90.00°`.
 */
export function measurementKind(d: DimensionEntityFields): "length" | "angle" {
  return d.dimType === "angular" ? "angle" : "length";
}

export function measureDimension(d: DimensionEntityFields): number {
  switch (d.dimType) {
    case "linear":
    case "aligned":
      return measureLinear(d);
    case "angular":
      return measureAngular(d);
    // §8.14: measured like a length, drawn like an angle.
    case "arclength":
      return measureArcLength(d);
    case "radial":
    case "diameter":
    // §8.15: the same measurement as a radius, because that is what it is. The
    // centre OVERRIDE lives in `origin2` and is never read here.
    case "jogged":
      return measureRadial(d);
    case "ordinate":
      return measureOrdinate(d);
    // §8.11's leader measures NOTHING, and zero is that answer rather than a
    // placeholder: its text is the override, and the recompute stores this back
    // on the entity where every other type stores a length.
    case "leader":
      return 0;
    // §8.13's centre mark and centreline are the second and third kinds that
    // measure nothing. Zero for the same reason, and it is stored back on the
    // entity where every other type stores a length.
    case "centermark":
    case "centerline":
      return 0;
  }
}

/**
 * ⚠ Every consumer's geometry, with the dimension line stopped at each closed
 * filled arrowhead's base — see `trimDimLineUnderArrows`. Done HERE, once,
 * rather than in each builder, so no dimension type can be the one that forgot.
 */
export function dimensionGeometry(
  d: DimensionEntityFields,
  style: DimStyle,
  formatted: string,
): DimGeometry | null {
  const g = untrimmedGeometry(d, style, formatted);
  if (g) trimDimLineUnderArrows(g);
  return g;
}

function untrimmedGeometry(
  d: DimensionEntityFields,
  style: DimStyle,
  formatted: string,
): DimGeometry | null {
  switch (d.dimType) {
    case "linear":
    case "aligned":
      return linearDimensionGeometry(d, style, formatted);
    case "angular":
    /**
     * ⚠⚠ **§8.14 REUSES the angular geometry rather than copying it.** Both draw
     * a concentric arc at the placement radius with radial extension lines to
     * the two origins; the only difference is what the text says, and the text
     * arrives here already formatted. A second copy would be two chances to
     * disagree about which sweep the placement point chose.
     */
    case "arclength":
      return angularDimensionGeometry(d, style, formatted);
    case "radial":
    case "diameter":
      return radialDimensionGeometry(d, style, formatted);
    /**
     * ⚠ §8.15 does NOT reuse the radial geometry, and §8.14 above does reuse the
     * angular one — the difference is worth stating. An arc-length dimension
     * draws the same picture as an angular one and differs only in what its text
     * says. A jogged radius draws a different picture entirely: it starts at a
     * point the drafter invented rather than at the centre, and it has a kink in
     * it. Sharing there would have been a flag inside `radialDimensionGeometry`
     * threading through both its inside-the-curve and outside-the-curve branches.
     */
    case "jogged":
      return joggedDimensionGeometry(d, style, formatted);
    case "ordinate":
      return ordinateDimensionGeometry(d, style, formatted);
    case "leader":
      return leaderGeometry(d, style, formatted);
    case "centermark":
      return centerMarkGeometry(d, style, formatted);
    case "centerline":
      return centerLineGeometry(d, style, formatted);
  }
}
