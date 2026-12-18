/**
 * §10's STRUCTURAL COLUMNS — **Phase 6, slice 1.**
 *
 * > §10: *"Structural columns — **hosted at grid intersections**, running between levels, with a
 * > type carrying section and material. Distinct from architectural columns, which are finish."*
 *
 * ⚠⚠ **A COLUMN IS PLACED AT TWO GRIDS, NOT AT A POINT, and that is the whole of this slice.**
 * It stores the two grid ids; its plan position is the intersection, **recomputed every solve**.
 * Move grid B and every column on it moves. Storing the point instead would produce a column that
 * looks identical the day it is drawn and stops being at grid B/2 the first time the grid moves —
 * which is invariant 4's *"move a level and its floor moves"*, one datum over, and the reason
 * §10 says *hosted at grid intersections* rather than *placed at a point*.
 *
 * ⚠⚠ **Two grids that do not cross is a REFUSAL, not a guess.** Parallel grids have no
 * intersection; near-parallel ones have a mathematical intersection a kilometre away. A column
 * silently placed there is the *"confidently wrong"* case §0.6 exists for, so the angle is
 * checked and the refusal names the two grids.
 *
 * ⚠ **`column` here means the STRUCTURAL one.** §10's last clause distinguishes it from an
 * architectural column, *"which is finish"* — and §1.1's category list is fixed and not
 * user-extensible, so there is no `architecturalColumn` to distinguish it FROM yet. Recorded in
 * `ROADMAP.md` rather than invented: adding a category is a §1.1 change, not a Phase 6 one.
 *
 * ⚠ **A free-standing column — one not at a grid intersection — is NOT built**, because §10 does
 * not specify one. Conventional BIM tools have them; this spec names grid intersections and nothing else, and
 * `spec.md`'s own rule is that a gap somebody can see is a decision while a guess is a feature
 * that ships half-built.
 */

import { tPlural } from "../../i18n/t";
import type { ElementModel } from "./model";
import type { Element } from "./element";
import type { Grid } from "./datum/grid";
import type { Point } from "../../engine/geometry/vec";

/** Which two grids a column stands on. ⚠ Ids, never a point — see the header. */
export const GRID_A_PARAMETER = "gridA";
export const GRID_B_PARAMETER = "gridB";
/** §10's *"running between levels"* — the level it stops at. Absent means the next level up. */
export const TOP_LEVEL_PARAMETER = "topLevel";

/** §10's *"a type carrying section and material"*. */
export const SECTION_WIDTH_PARAMETER = "sectionWidth";
export const SECTION_DEPTH_PARAMETER = "sectionDepth";
export const MATERIAL_PARAMETER = "material";

/**
 * A starting section, in millimetres.
 *
 * ⚠ **A STARTING NUMBER, not a structural claim** — the same standing §7.3's 900 mm guard height
 * has. Nothing here checks a section against a load, and §10's analytical model is `[OPEN]`.
 */
export const DEFAULT_SECTION = { width: 300, depth: 300 } as const;

export interface ColumnSection {
  readonly width: number;
  readonly depth: number;
}

/** The section a column's type carries, falling back to `DEFAULT_SECTION`. */
export function columnSection(model: ElementModel, element: Element): ColumnSection {
  const values = model.type(element.typeId)?.values ?? {};
  const num = (key: string, fallback: number): number => {
    const v = values[key] ?? element.parameters[key];
    return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;
  };
  return {
    width: num(SECTION_WIDTH_PARAMETER, DEFAULT_SECTION.width),
    depth: num(SECTION_DEPTH_PARAMETER, DEFAULT_SECTION.depth),
  };
}

/**
 * Where two grid lines cross, or null when they effectively do not.
 *
 * ⚠ **The test is the ANGLE between them, not the determinant.** A determinant near zero also
 * happens for two grids that cross perfectly well but are short and far from the origin, so
 * thresholding it would refuse valid intersections and accept some absurd ones. The angle is the
 * thing actually being asked about: *do these two lines meet at a usable angle?*
 */
export const MIN_GRID_ANGLE_DEGREES = 1;

export function gridIntersection(a: Grid, b: Grid): Point | null {
  const ax = a.end.x - a.start.x;
  const ay = a.end.y - a.start.y;
  const bx = b.end.x - b.start.x;
  const by = b.end.y - b.start.y;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (!(la > 0) || !(lb > 0)) return null;

  // ⚠ `|sin|` of the angle between them, from the normalised cross product — so the threshold is
  // in degrees and reads as one.
  const sin = Math.abs((ax * by - ay * bx) / (la * lb));
  if (sin < Math.sin((MIN_GRID_ANGLE_DEGREES * Math.PI) / 180)) return null;

  // Two infinite lines. ⚠ **Deliberately NOT segment-bounded**: §2.2's grids are drawn to suit a
  // drawing's extents, and a column at the corner of a building routinely sits beyond the drawn
  // end of one of them. Requiring an on-segment crossing would refuse the most ordinary placement
  // in the product.
  const denominator = ax * by - ay * bx;
  const paramT = ((b.start.x - a.start.x) * by - (b.start.y - a.start.y) * bx) / denominator;
  return { x: a.start.x + ax * paramT, y: a.start.y + ay * paramT };
}

/** The two grids a column names, if they both still exist. */
export function columnGrids(
  model: ElementModel,
  element: Element,
): { a: Grid; b: Grid } | { missing: string[] } {
  const ids = [element.parameters[GRID_A_PARAMETER], element.parameters[GRID_B_PARAMETER]];
  const missing: string[] = [];
  const found = ids.map((id) => {
    if (typeof id !== "string" || !id) {
      missing.push("(none)");
      return null;
    }
    const grid = model.grid(id);
    if (!grid) missing.push(id);
    return grid;
  });
  if (missing.length) return { missing };
  return { a: found[0] as Grid, b: found[1] as Grid };
}

/**
 * Where a column stands, or why it does not (§10).
 *
 * ⚠ **Read every solve, never stored.** See the header — this is the clause that makes a column
 * a structural element rather than a box someone put somewhere.
 */
export function columnAt(
  model: ElementModel,
  element: Element,
): { at: Point } | { refusal: string } {
  const grids = columnGrids(model, element);
  if ("missing" in grids) {
    return {
      refusal: tPlural("bim.refuse.columnMissingGrids", grids.missing.length, {
        id: element.id,
        grids: grids.missing.join(" and "),
      }),
    };
  }
  const at = gridIntersection(grids.a, grids.b);
  if (!at) {
    return {
      refusal:
        `Grids ${grids.a.name} and ${grids.b.name} do not cross at a usable angle ` +
        `(under ${MIN_GRID_ANGLE_DEGREES}°), so column ${element.id} has no intersection to stand ` +
        `at. Two parallel grids meet nowhere, and two nearly-parallel ones meet a ` +
        `long way from the building.`,
    };
  }
  return { at };
}

/**
 * A column's base and top elevations (§10's *"running between levels"*).
 *
 * ⚠ **Level-to-level, read every time** — `wallHeight`'s rule, and for the same reason: moving a
 * level has to move what stands between them. An explicit top level wins; otherwise the next
 * level up; otherwise a storey.
 */
export function columnExtent(
  model: ElementModel,
  element: Element,
): { base: number; top: number } {
  const base = model.level(element.level)?.elevation ?? 0;
  const named = element.parameters[TOP_LEVEL_PARAMETER];
  if (typeof named === "string" && named) {
    const level = model.level(named);
    // ⚠ A top level BELOW the base is not silently swapped — it is ignored and the fallback
    // applies, because a column drawn upside down is a mistake to see rather than to correct.
    if (level && level.elevation > base) return { base, top: level.elevation };
  }
  const above = model
    .levels()
    .filter((l) => l.elevation > base)
    .sort((x, y) => x.elevation - y.elevation)[0];
  return { base, top: above ? above.elevation : base + 3000 };
}
