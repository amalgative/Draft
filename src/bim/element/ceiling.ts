/**
 * Ceilings (spec.md §6.3) — **Phase 4.**
 *
 * **NEW in Build.** §6.3 is two sentences and the second one is the feature:
 *
 * > *"Carry a **grid pattern** whose origin and rotation are editable — because the whole point
 * > of a reflected ceiling plan is where the tiles land, and a ceiling grid that cannot be
 * > nudged is not usable."*
 *
 * ⚠ **So the GRID is the deliverable, not the slab.** A ceiling that draws a boundary and a
 * thickness is a floor upside down; what a reflected ceiling plan is *for* is showing a fitter
 * where the tiles land, and a grid nailed to the world origin lands them wrong in every room.
 * That is why the origin and rotation are instance parameters and why nudging them is a command.
 *
 * ⚠ **The boundary is the ceiling's UNDERSIDE — the face you see — and the slab is above it.**
 * §6.3 says *"at an offset from a level"* and does not say which face the offset reaches. The
 * underside is the one an RCP dimensions and the one a room's height is measured to, so it is
 * the one the number means. ⚠ **A decision, like §6.1's floor alignment was before it became a
 * parameter**; if a practice sets ceilings out from the slab soffit instead, the fix is a
 * ceiling-alignment parameter on `FLOOR_ALIGNMENTS`' pattern, not a change to the emitter.
 */

import type { Point } from "../../engine/viewport/camera";
import type { Element } from "./element";
import type { ElementModel } from "./model";
import type { ParameterValue } from "./parameter";
import { LAYERS_PARAMETER, readLayers, totalThickness } from "./wallType";

export const CEILING_STYLES = ["flat", "tray", "coffered", "exteriorSoffit"] as const;
export type CeilingStyle = (typeof CEILING_STYLES)[number];
export const CEILING_STYLE_PARAMETER = "ceilingStyle";
import { normalisedBoundary, signedArea } from "./floor";
import { pointInPolygon } from "./enclosure";

/** Height of the ceiling's underside above its level. Instance-level. */
export const OFFSET_PARAMETER = "offset";
/** Slab thickness above the visible face. Type-level. */
export const CEILING_THICKNESS_PARAMETER = "ceilingThickness";
/** Tile size, across and along. Type-level — it is what the ceiling type IS. */
export const TILE_X_PARAMETER = "tileX";
export const TILE_Y_PARAMETER = "tileY";
/**
 * §6.3's *"origin and rotation are editable"* — **instance-level, and that is the whole point.**
 *
 * A grid is set out per room, against the room's own walls, because that is where a fitter reads
 * it. Type-level would mean every ceiling in the building shared one origin, which is exactly
 * the *"cannot be nudged"* §6.3 refuses.
 */
export const GRID_ORIGIN_X_PARAMETER = "gridOriginX";
export const GRID_ORIGIN_Y_PARAMETER = "gridOriginY";
export const GRID_ROTATION_PARAMETER = "gridRotation";

export const DEFAULT_OFFSET = 2400;
export const DEFAULT_CEILING_THICKNESS = 100;
/** A 600 × 600 tile — the commonest suspended grid there is. */
export const DEFAULT_TILE = 600;

function numberOr(value: ParameterValue, fallback: number, allowZero = false): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  if (value < 0) return fallback;
  return value === 0 && !allowZero ? fallback : value;
}

export function ceilingOffset(element: Element): number {
  return numberOr(element.parameters[OFFSET_PARAMETER] ?? null, DEFAULT_OFFSET);
}

export function ceilingThickness(model: ElementModel, element: Element): number {
  const ty = model.type(element.typeId);
  const rawLayers = element.parameters[LAYERS_PARAMETER] ?? ty?.values[LAYERS_PARAMETER];
  if (rawLayers !== undefined) {
    const parsed = readLayers(rawLayers);
    if (parsed.layers.length > 0) return totalThickness(parsed.layers);
  }
  return numberOr(
    ty?.values[CEILING_THICKNESS_PARAMETER] ?? null,
    DEFAULT_CEILING_THICKNESS,
  );
}

export function readCeilingStyle(model: ElementModel, element: Element): CeilingStyle {
  const raw =
    element.parameters[CEILING_STYLE_PARAMETER] ??
    model.type(element.typeId)?.values[CEILING_STYLE_PARAMETER];
  return typeof raw === "string" && (CEILING_STYLES as readonly string[]).includes(raw)
    ? (raw as CeilingStyle)
    : "flat";
}

/** The tile size, and the grid's placement within this ceiling. */
export interface CeilingGrid {
  readonly tileX: number;
  readonly tileY: number;
  readonly origin: Point;
  /** Radians, counter-clockwise. */
  readonly rotation: number;
}

export function ceilingGrid(model: ElementModel, element: Element): CeilingGrid {
  const values = model.type(element.typeId)?.values;
  return {
    tileX: numberOr(values?.[TILE_X_PARAMETER] ?? null, DEFAULT_TILE),
    tileY: numberOr(values?.[TILE_Y_PARAMETER] ?? null, DEFAULT_TILE),
    origin: {
      x: numberOr(element.parameters[GRID_ORIGIN_X_PARAMETER] ?? null, 0, true),
      y: numberOr(element.parameters[GRID_ORIGIN_Y_PARAMETER] ?? null, 0, true),
    },
    rotation: numberOr(element.parameters[GRID_ROTATION_PARAMETER] ?? null, 0, true),
  };
}

/** Why this boundary cannot make a ceiling, or null. */
export function ceilingRefusal(points: readonly Point[]): string | null {
  const clean = normalisedBoundary(points);
  if (clean.length < 3) {
    return `A ceiling needs at least three distinct boundary points — this has ${clean.length}.`;
  }
  if (Math.abs(signedArea(clean)) < 1e-6) {
    return `This ceiling boundary encloses no area — its points are collinear.`;
  }
  return null;
}

/**
 * §6.3's grid, clipped to the ceiling's boundary.
 *
 * ⚠ **Clipped by PARITY along each line, not by testing midpoints.** A grid line crossing a
 * re-entrant boundary goes in, out and in again, and every span between consecutive crossings
 * alternates — which is exact for any simple polygon. Testing a midpoint per span would give the
 * same answer for a convex room and the wrong one for an L-shaped one, which is the shape of
 * room this feature exists for.
 *
 * ⚠ **The grid is generated in the GRID's own frame and mapped back**, so rotation costs
 * nothing: a rotated grid is an unrotated grid seen from a turned frame, and generating rotated
 * lines directly would need the bounding box of a rotated rectangle for no benefit.
 */
export function ceilingGridLines(
  boundary: readonly Point[],
  grid: CeilingGrid,
): { a: Point; b: Point }[] {
  const ring = normalisedBoundary(boundary);
  if (ring.length < 3 || !(grid.tileX > 0) || !(grid.tileY > 0)) return [];

  const cos = Math.cos(grid.rotation);
  const sin = Math.sin(grid.rotation);
  // World → grid frame, and back.
  const toGrid = (p: Point): Point => {
    const dx = p.x - grid.origin.x;
    const dy = p.y - grid.origin.y;
    return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
  };
  const toWorld = (p: Point): Point => ({
    x: grid.origin.x + p.x * cos - p.y * sin,
    y: grid.origin.y + p.x * sin + p.y * cos,
  });

  const local = ring.map(toGrid);
  const xs = local.map((p) => p.x);
  const ys = local.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  // ⚠ A guard against a tile so small it would draw a line per millimetre. It reports nothing
  // and simply stops — the caller has the boundary and the tile size and can say more than a
  // number here could.
  const budget = 4000;
  const out: { a: Point; b: Point }[] = [];

  const spans = (fixed: number, along: "x" | "y"): void => {
    const hits: number[] = [];
    for (let i = 0; i < local.length; i++) {
      const p = local[i];
      const q = local[(i + 1) % local.length];
      const pf = along === "x" ? p.x : p.y;
      const qf = along === "x" ? q.x : q.y;
      // ⚠ Half-open on purpose: a vertex exactly on the line must count once, not twice, or the
      // parity flips an even number of times and the whole span reads as outside.
      if (pf > fixed === qf > fixed) continue;
      const t = (fixed - pf) / (qf - pf);
      const pa = along === "x" ? p.y : p.x;
      const qa = along === "x" ? q.y : q.x;
      hits.push(pa + (qa - pa) * t);
    }
    hits.sort((m, n) => m - n);
    for (let i = 0; i + 1 < hits.length; i += 2) {
      if (hits[i + 1] - hits[i] <= 1e-9) continue;
      const a = along === "x" ? { x: fixed, y: hits[i] } : { x: hits[i], y: fixed };
      const b = along === "x" ? { x: fixed, y: hits[i + 1] } : { x: hits[i + 1], y: fixed };
      // ⚠ **A grid line that lands ON the boundary is DROPPED**, because the boundary is
      // already drawn. Keeping it puts two coincident lines on the drawing, which plots as a
      // heavier edge than the rest of the ceiling and exports as two entities — the same defect
      // the roof's ridges had, arriving from a different direction. A room whose width is a
      // whole number of tiles hits this on its very first line.
      if (onBoundary(local, a, b)) continue;
      out.push({ a: toWorld(a), b: toWorld(b) });
    }
  };

  for (let k = Math.ceil(minX / grid.tileX); k * grid.tileX <= maxX; k++) {
    if (out.length > budget) return out;
    spans(k * grid.tileX, "x");
  }
  for (let k = Math.ceil(minY / grid.tileY); k * grid.tileY <= maxY; k++) {
    if (out.length > budget) return out;
    spans(k * grid.tileY, "y");
  }
  return out;
}

/** Whether a span lies along one of the boundary's own edges. */
function onBoundary(ring: readonly Point[], a: Point, b: Point): boolean {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len2 = dx * dx + dy * dy;
    if (len2 <= 0) continue;
    const t = Math.max(0, Math.min(1, ((mid.x - p.x) * dx + (mid.y - p.y) * dy) / len2));
    if (Math.hypot(mid.x - p.x - dx * t, mid.y - p.y - dy * t) < 1e-6) return true;
  }
  return false;
}

/** Whether a plan point is under this ceiling — what a room's height query would ask. */
export function coversPoint(element: Element, p: Point): boolean {
  const loc = element.location;
  if (loc?.kind !== "boundary") return false;
  return pointInPolygon(p, normalisedBoundary(loc.points));
}
