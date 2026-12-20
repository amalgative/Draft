/**
 * Wall layer structure (spec.md §4.2) and location-line alignment (§4.1).
 *
 * **NEW in Build.** *"A wall type is a stack of layers, each with a material, a thickness
 * and a function… The stack's total is the wall's thickness and is derived, never typed."*
 *
 * ⚠ **Function is not decoration**, and §4.2 says so out loud: it drives how layers clean up
 * at a join (§4.3), which layers wrap at an opening (§5.3), what a section's poché looks like
 * (§11.6), and what a quantity takeoff separates (§14.3). Four subsystems read it, which is
 * why it is a closed set rather than a string.
 */

import type { ParameterValue } from "./parameter";

/**
 * What a layer is FOR (spec.md §4.2's five).
 *
 * The set is closed for the same reason `Category` is: four subsystems switch on it, and a
 * user-invented function would be invisible to all four.
 */
export const LAYER_FUNCTIONS = ["structure", "substrate", "thermal", "membrane", "finish"] as const;

export type LayerFunction = (typeof LAYER_FUNCTIONS)[number];

/**
 * Default composite skin priority per layer function (standard BIM priority order).
 * Lower number = stronger priority: structure cuts through substrate/thermal/membrane/finish.
 */
export const DEFAULT_LAYER_PRIORITIES: Readonly<Record<LayerFunction, number>> = {
  structure: 1,
  substrate: 2,
  thermal: 3,
  membrane: 4,
  finish: 5,
};

export interface WallLayer {
  /** A material's name (§1.6). ⚠ Materials are project-level objects; this names one. */
  readonly material: string;
  /** Millimetres, or whatever the project's length unit is (§1.9). Must be > 0. */
  readonly thickness: number;
  readonly function: LayerFunction;
  /** Optional join cleanup priority (1 = strongest core, 5 = weakest finish). */
  readonly priority?: number;
  /** Optional specification item ID from `.amspec` linked during design. */
  readonly specItemId?: string;
}

/** Resolved join cleanup priority for a single layer (lower wins). */
export function layerPriority(layer: Pick<WallLayer, "function" | "priority">): number {
  if (
    typeof layer.priority === "number" &&
    Number.isInteger(layer.priority) &&
    layer.priority >= 1 &&
    layer.priority <= 5
  ) {
    return layer.priority;
  }
  return DEFAULT_LAYER_PRIORITIES[layer.function];
}

/** Resolved join cleanup priorities for a stack, exterior first. */
export function layerPriorities(layers: readonly WallLayer[]): number[] {
  return layers.map(layerPriority);
}

/**
 * Where the location line sits relative to the layers (spec.md §4.1's six).
 *
 * ⚠ **This is why the layer stack has to exist before a wall can be positioned properly.**
 * "Core face exterior" is meaningless without knowing which layers are the core — so §4.1's
 * alignment parameter and §4.2's stack are one feature, not two.
 */
export const WALL_ALIGNMENTS = [
  "wallCentre",
  "coreCentre",
  "finishFaceExterior",
  "finishFaceInterior",
  "coreFaceExterior",
  "coreFaceInterior",
] as const;

export type WallAlignment = (typeof WALL_ALIGNMENTS)[number];

/**
 * ⚠ **LAYERS ARE ORDERED EXTERIOR FIRST, and the exterior is the `+perp` side of the
 * location line.**
 *
 * A convention has to be picked and written down, because every offset in this file and every
 * face pairing in `join/` depends on it. `+perp` is the left of the wall's stored direction —
 * so a wall drawn west-to-east has its exterior to the north. That is arbitrary; what matters
 * is that it is stated once and never re-derived.
 */
export const EXTERIOR_IS_POSITIVE_PERP = true;

/** The stack's total. §4.2: derived, never typed. */
export function totalThickness(layers: readonly WallLayer[]): number {
  return layers.reduce((sum, l) => sum + l.thickness, 0);
}

/**
 * The core's extent, as distances from the exterior face.
 *
 * ⚠ **The core is the span from the FIRST to the LAST structural layer, inclusive** — not
 * "the structural layers". A wall whose structure is split by a cavity has one core with the
 * cavity inside it, which is what a drafter means by "core face" and what §4.1's alignment
 * options need. Two disjoint cores would give "core face exterior" two answers.
 *
 * Returns null when nothing is structural: then §4.1's four core-relative alignments have no
 * meaning, and `boundaryOffsets` says so rather than guessing.
 */
export function coreExtent(
  layers: readonly WallLayer[],
): { readonly from: number; readonly to: number } | null {
  const first = layers.findIndex((l) => l.function === "structure");
  if (first < 0) return null;
  let last = first;
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    if (layers[i].function === "structure") {
      last = i;
      break;
    }
  }
  let from = 0;
  for (let i = 0; i < first; i += 1) from += layers[i].thickness;
  let to = from;
  for (let i = first; i <= last; i += 1) to += layers[i].thickness;
  return { from, to };
}

/**
 * The signed offset of each layer boundary from the location line, exterior first.
 *
 * `length === layers.length + 1`: a three-layer wall has four boundaries, the outermost two
 * being its faces. Descending, because the exterior is at `+perp`.
 *
 * ⚠ **A core-relative alignment on a wall with no structural layer is REPORTED, not
 * guessed** (invariant 8, §0.6). Falling back to the wall centre silently would put the wall
 * somewhere the drafter did not ask for, and the drawing would measure wrong by half a
 * thickness — the kind of error nobody finds until it is dimensioned.
 */
export function boundaryOffsets(
  layers: readonly WallLayer[],
  alignment: WallAlignment,
): { offsets: number[]; refusal: string | null } {
  const total = totalThickness(layers);
  if (!layers.length || total <= 0) {
    return { offsets: [], refusal: "A wall type needs at least one layer with a thickness" };
  }
  const core = coreExtent(layers);
  let exterior: number; // the offset of the exterior face

  switch (alignment) {
    case "wallCentre":
      exterior = total / 2;
      break;
    case "finishFaceExterior":
      exterior = 0;
      break;
    case "finishFaceInterior":
      exterior = total;
      break;
    case "coreCentre":
    case "coreFaceExterior":
    case "coreFaceInterior": {
      if (!core) {
        return {
          offsets: [],
          refusal:
            `This wall type is aligned to its core, and none of its layers has the ` +
            `"structure" function — so there is no core face to align to. ` +
            `Give a layer the structure function, or align to the wall center or a finish face.`,
        };
      }
      exterior =
        alignment === "coreCentre"
          ? (core.from + core.to) / 2
          : alignment === "coreFaceExterior"
            ? core.from
            : core.to;
      break;
    }
  }

  const offsets: number[] = [exterior];
  let cursor = exterior;
  for (const layer of layers) {
    cursor -= layer.thickness;
    offsets.push(cursor);
  }
  return { offsets, refusal: null };
}

/** The functions of a type's layers, exterior first — what the join solver matches on. */
export function layerFunctions(layers: readonly WallLayer[]): LayerFunction[] {
  return layers.map((l) => l.function);
}

/**
 * Read a layer stack off a type's parameter values.
 *
 * ⚠ **Layers ride as an opaque JSON string in a type parameter rather than as a first-class
 * field**, which looks like a shortcut and is the seam B9 asks for: *"Rust owns the schema,
 * TypeScript owns element parameters as opaque JSON."* A `layers` column in SQLite would put
 * the stack's shape into the Rust side, and adding a layer function would then be a
 * two-language change. Reading it back through a validator here keeps it one.
 */
export const LAYERS_PARAMETER = "layers";
export const ALIGNMENT_PARAMETER = "locationLine";

/**
 * §6.2's *"walls attach to a roof"* — the roof this wall's top follows, by id.
 *
 * ⚠ **INSTANCE-level and a plain element reference**, which `PARAMETER_KINDS` already has as
 * `elementRef` and §1.3 already sanctions. It needs no structure — unlike §3.6's mass
 * association, which carries a face index and a face count because it has to be able to tell
 * that the face it followed has become a different face. A roof has no such ambiguity: there is
 * one roof surface, and a wall either runs under it or does not.
 *
 * ⚠ **The top is DERIVED, never stored.** §6.2: *"a gable wall's top profile follows the roof
 * and keeps following it when the roof's pitch changes."* A stored profile stops being true the
 * first time somebody re-pitches an edge, which is the failure the element layer exists to
 * prevent — and §7.1's stair makes the same promise for the same reason.
 */
export const ATTACHED_ROOF_PARAMETER = "attachedRoof";

/** Parse the `layers` parameter, dropping malformed entries and counting them. */
export function readLayers(value: ParameterValue): { layers: WallLayer[]; dropped: number } {
  if (typeof value !== "string" || !value.trim()) return { layers: [], dropped: 0 };
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return { layers: [], dropped: 1 };
  }
  if (!Array.isArray(raw)) return { layers: [], dropped: 1 };

  const layers: WallLayer[] = [];
  let dropped = 0;
  for (const item of raw) {
    const l = item as Partial<WallLayer>;
    if (
      typeof l?.material === "string" &&
      typeof l?.thickness === "number" &&
      Number.isFinite(l.thickness) &&
      l.thickness > 0 &&
      typeof l?.function === "string" &&
      (LAYER_FUNCTIONS as readonly string[]).includes(l.function)
    ) {
      const specId =
        typeof l.specItemId === "string" && l.specItemId.trim().length > 0
          ? l.specItemId.trim()
          : undefined;
      const prio =
        typeof l.priority === "number" &&
        Number.isInteger(l.priority) &&
        l.priority >= 1 &&
        l.priority <= 5
          ? l.priority
          : undefined;
      layers.push({
        material: l.material,
        thickness: l.thickness,
        function: l.function as LayerFunction,
        ...(prio !== undefined ? { priority: prio } : {}),
        ...(specId ? { specItemId: specId } : {}),
      });
    } else {
      // ⚠ Per-ROW, like `.amdr`'s lenient rows: one bad layer must not cost a wall type.
      dropped += 1;
    }
  }
  return { layers, dropped };
}

/** Serialize a stack for storage in the type's parameter values. */
export function writeLayers(layers: readonly WallLayer[]): string {
  return JSON.stringify(layers);
}

/** Read the alignment parameter, defaulting to the wall centre. */
export function readAlignment(value: ParameterValue): WallAlignment {
  return typeof value === "string" && (WALL_ALIGNMENTS as readonly string[]).includes(value)
    ? (value as WallAlignment)
    : "wallCentre";
}

/** A plain single-layer stack — what a wall drawn before anyone edited its type has. */
export function genericStack(thickness: number, material = "Generic"): WallLayer[] {
  return [{ material, thickness, function: "structure" }];
}

/**
 * The stack a wall ACTUALLY has — the authored one, or the generic fallback it draws with.
 *
 * ⚠ **This exists because two callers disagreed about it and one of them was silently wrong.**
 * `solve.ts` fell back to a generic stack so an unedited wall still draws 100 thick; §9.1's
 * room measurement read `readLayers` directly, got an empty list, and inset by ZERO — so a room
 * bounded by unedited walls reported its centre-line area while claiming to be measured to the
 * finish face. Found by drawing one in the app: 24.0 m² where 23.6 was right.
 *
 * ⚠ **That is §9.1's "confident wrong numbers" exactly**, reached by a route §9.1 does not
 * describe. Two fallbacks for one question is how it happened; there is now one.
 */
export function resolvedStack(
  layersValue: ParameterValue,
  thicknessValue: ParameterValue,
): { layers: WallLayer[]; dropped: number } {
  const { layers, dropped } = readLayers(layersValue);
  if (layers.length) return { layers, dropped };
  const thickness =
    typeof thicknessValue === "number" && Number.isFinite(thicknessValue) && thicknessValue > 0
      ? thicknessValue
      : 100;
  return { layers: genericStack(thickness), dropped };
}
