/**
 * Floors (spec.md §6.1) — **Phase 4, slice 1.**
 *
 * **NEW in Build.** The first element after the wall to have a layer stack, and the first with
 * a *boundary* rather than a location line.
 *
 * ⚠ **§6.1 says "layer structure like a wall's (§4.2), with the same functions and the same
 * consequences in section", and that is taken LITERALLY:** a floor type carries `WallLayer[]`,
 * the same five functions, read through the same `layers` type-parameter. It is not a
 * floor-shaped copy of the wall's stack. Two stacks would drift, and §4.2's function set is
 * already read by four subsystems that do not care which element the layer belongs to.
 *
 * ⚠ **WHAT DIFFERS IS THE DIRECTION, AND SO THE ALIGNMENT.** A wall's layers are offset
 * horizontally from a location line, and §4.1's six alignments are all about which face that
 * line sits on. A floor's layers stack **vertically**, so `coreFaceExterior` has no reading for
 * a slab — but the *question* is identical, and §6.1's silence about it is a gap rather than a
 * simplification.
 *
 * > **`FLOOR_ALIGNMENTS` — the boundary is the top of the slab, the top of its core, the
 * > bottom of its core, or the bottom of the slab. Default: the top.**
 *
 * ⚠ **This was a HARDCODED DECISION until 2026-07-31, and the user replaced it with a
 * parameter.** The file used to say *"the boundary is the top of the floor and the layers go
 * down from it"*, taking the drafting convention that a level is *finished floor level* — which
 * is right for most UK practice and wrong for anyone setting out from structural slab level.
 * The old note ended *"if the practice's convention differs the fix is a floor-alignment
 * parameter, not a change here"*, and this is that parameter. The default is unchanged, so no
 * existing model moves.
 *
 * ⚠ **It maps onto §4.1's WALL alignments rather than solving offsets a second time.** Four of
 * the wall's six are exactly these four with a different axis — top ↔ finish face exterior,
 * bottom ↔ finish face interior, core top ↔ core face exterior, core bottom ↔ core face
 * interior — so `floorLayerOffsets` delegates to `boundaryOffsets` and inherits its core
 * arithmetic, including the refusal when a core-relative alignment names a core that does not
 * exist. **A second offset solver would drift from the first**, which is the reason this file
 * already borrows the wall's layer *decoder* rather than writing one.
 *
 * ⚠ **Layers are ordered TOP FIRST**, matching the wall's *exterior first* convention: the
 * first layer is the one you stand on. `wallType.ts` fixes the wall's ordering with the same
 * kind of note and the same reason — a convention has to be picked and written down once.
 */

import type { Point } from "../../engine/viewport/camera";
import type { Element } from "./element";
import type { ElementModel } from "./model";
import type { ParameterValue } from "./parameter";
import {
  LAYERS_PARAMETER,
  boundaryOffsets,
  coreExtent,
  readLayers,
  totalThickness,
  type WallAlignment,
  type WallLayer,
} from "./wallType";

/** §6.1's span direction, in degrees from the x-axis. Instance-level. */
export const SPAN_PARAMETER = "spanDirection";

/** What a floor with no type stack falls back to — a 200 mm slab, one structural layer. */
export const DEFAULT_FLOOR_LAYERS: readonly WallLayer[] = [
  { material: "Concrete", thickness: 200, function: "structure" },
];

/**
 * Where the boundary sits in the slab's thickness (§6.1, §4.1's question on the other axis).
 *
 * ⚠ **Four, not six.** The wall's `wallCentre` and `coreCentre` have no drafting meaning for a
 * slab — nobody sets a building out from the middle of a floor — and offering them would be
 * parity rather than familiarity (§0.3). The four here are the four a section actually gets
 * dimensioned to.
 */
export const FLOOR_ALIGNMENTS = ["top", "coreTop", "coreBottom", "bottom"] as const;

export type FloorAlignment = (typeof FLOOR_ALIGNMENTS)[number];

/**
 * ⚠ **The default is `top`, and it is unchanged from the hardcoded behaviour it replaces.**
 * A level on a drawing is *finished floor level*, so a floor on Ground at 0 has its finish at 0
 * and its structure below, and a wall on the same level starts at the same 0. Changing the
 * default would silently move every floor in every existing model — the parameter exists so a
 * practice can disagree, not so this file can.
 */
export const DEFAULT_FLOOR_ALIGNMENT: FloorAlignment = "top";

/** Type-level, like the wall's `locationLine` (§1.2) — a type is a build-up, and this is part of it. */
export const FLOOR_ALIGNMENT_PARAMETER = "slabAlignment";

/**
 * Which wall alignment each floor alignment IS, on the vertical axis.
 *
 * ⚠ **This table is the whole reason there is no second offset solver.** `boundaryOffsets`
 * already computes layer boundaries from a datum, finds the core, and refuses a core-relative
 * alignment on a stack with no structural layer. All of that is axis-agnostic; only the names
 * are not.
 */
const AS_WALL_ALIGNMENT: Readonly<Record<FloorAlignment, WallAlignment>> = {
  top: "finishFaceExterior",
  coreTop: "coreFaceExterior",
  coreBottom: "coreFaceInterior",
  bottom: "finishFaceInterior",
};

/** Read the alignment parameter, defaulting to the top of the slab. */
export function readFloorAlignment(value: ParameterValue): FloorAlignment {
  return typeof value === "string" && (FLOOR_ALIGNMENTS as readonly string[]).includes(value)
    ? (value as FloorAlignment)
    : DEFAULT_FLOOR_ALIGNMENT;
}

/** A floor's alignment, off its type (§1.2 — type-level). */
export function floorAlignment(model: ElementModel, element: Element): FloorAlignment {
  return readFloorAlignment(model.type(element.typeId)?.values[FLOOR_ALIGNMENT_PARAMETER] ?? null);
}

/**
 * Each layer boundary's height relative to the level, **top first and descending**.
 *
 * `length === layers.length + 1`: layer `i` runs from `offsets[i]` down to `offsets[i + 1]`.
 * With the default `top` alignment `offsets[0]` is 0 and everything below it is negative, which
 * is exactly what this file did before the alignment existed.
 *
 * ⚠ **A core-relative alignment on a slab with no structural layer is REFUSED, not guessed** —
 * `boundaryOffsets`'s rule, inherited along with its arithmetic. Its wording is re-aimed at
 * floors, because a drafter told *"this wall type is aligned to its core"* while editing a floor
 * will look for a wall.
 */
export function floorLayerOffsets(
  layers: readonly WallLayer[],
  alignment: FloorAlignment,
): { offsets: number[]; refusal: string | null } {
  const result = boundaryOffsets(layers, AS_WALL_ALIGNMENT[alignment]);
  if (!result.refusal) return result;
  if (layers.length && !coreExtent(layers)) {
    return {
      offsets: [],
      refusal:
        `This floor type's boundary is set to "${alignment}", and none of its layers has the ` +
        `"structure" function — so there is no core for the boundary to sit on (, ` +
        `). Give a layer the structure function, or set the boundary to the top or bottom ` +
        `of the slab.`,
    };
  }
  return result;
}

/**
 * A floor's layer stack (§6.1 → §4.2).
 *
 * ⚠ **Reads the same type parameter a wall does**, so a stack authored by `WALLTYPE` on a floor
 * type works with no floor-specific editor. That is the point of sharing the shape.
 */
export function floorLayers(model: ElementModel, element: Element): WallLayer[] {
  // ⚠ `readLayers` is the WALL's decoder, and using it is the point rather than an economy: a
  // second decoder here would drift from it — and the first draft of this file had one, which
  // silently accepted a layer with an invalid `function` that the real decoder drops.
  const { layers } = readLayers(model.type(element.typeId)?.values[LAYERS_PARAMETER] ?? null);
  return layers.length ? layers : [...DEFAULT_FLOOR_LAYERS];
}

/** The slab's total depth. §4.2: derived, never typed. */
export function floorThickness(model: ElementModel, element: Element): number {
  return totalThickness(floorLayers(model, element));
}

/**
 * A closed boundary's signed area, positive counter-clockwise (the shoelace formula).
 *
 * ⚠ **Signed, and the sign is used** — a boundary drawn clockwise and one drawn
 * counter-clockwise describe the same floor, and every consumer here has to agree which way
 * round it is or an extrusion comes out inside-out.
 */
export function signedArea(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** §6.1's boundary, normalised counter-clockwise and without a repeated closing point. */
export function normalisedBoundary(points: readonly Point[]): Point[] {
  const clean: Point[] = [];
  for (const p of points) {
    const last = clean[clean.length - 1];
    // ⚠ Drops a repeated closing point AND any duplicate vertex. A sketch tool produces both,
    // and a zero-length edge makes the shoelace fine but the extrusion degenerate.
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-9) clean.push({ x: p.x, y: p.y });
  }
  while (clean.length > 1) {
    const first = clean[0];
    const last = clean[clean.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) > 1e-9) break;
    clean.pop();
  }
  return signedArea(clean) < 0 ? clean.reverse() : clean;
}

/**
 * Why this boundary cannot make a floor, or null (§6.1, §0.6).
 *
 * ⚠ **A reason, not a boolean, and refused rather than repaired.** A three-point boundary with
 * two coincident points is a line; guessing at what the drafter meant would produce a floor
 * with an area that is not the area they drew, and §0.6's whole discipline is that a drawing
 * must not say something false.
 */
export function boundaryRefusal(points: readonly Point[]): string | null {
  const clean = normalisedBoundary(points);
  if (clean.length < 3) {
    return `A floor needs at least three distinct boundary points — this has ${clean.length}.`;
  }
  if (Math.abs(signedArea(clean)) < 1e-6) {
    return `This floor boundary encloses no area — its points are collinear.`;
  }
  return null;
}

/**
 * The floor's area (§6.1 → §14.3's quantities).
 *
 * ⚠ **The boundary's area, not the solid's** — a floor's *Area* is what a room schedule and a
 * takeoff read, and it is measured in plan regardless of how many layers deep the slab is.
 */
export function floorArea(points: readonly Point[]): number {
  return Math.abs(signedArea(normalisedBoundary(points)));
}
