import type { Layer, LayerId } from "./layer";
import type { ViewportEntityFields } from "./layout";

/**
 * §9's VIEWPORT LAYER OVERRIDES (VPOVERRIDES).
 *
 * "A layer may be frozen in viewport 1, visible in viewport 2, and visible in
 * model space — simultaneously. Colour and lineweight may likewise be overridden
 * per viewport. **This is a per-viewport override map layered over the global
 * layer table, not a copy of it.**"
 *
 * That last clause is the design and this module is the whole of it: a PATCH,
 * sparse, holding only what differs — the same shape §8.7's per-entity dimension
 * overrides take, which is what §9 points at. A copy would go stale the moment a
 * layer was renamed, recoloured or deleted, and a sheet plotted from a copy would
 * silently draw last month's layer table.
 *
 * ⚠ **Three properties, because §9 names three.** Other CAD programs also override
 * linetype and plot style per viewport; §9 says "frozen … color and lineweight" and
 * stopping there is deliberate. The two it leaves out are not blocked on anything
 * — the map would take another key each — but a feature nobody has asked for that
 * multiplies the ways a sheet can differ from the model is not an obvious win.
 *
 * ⚠ **FROZEN, not off.** §7.1's table makes the two different — Off hides and
 * counts in extents, Frozen hides and does not — and §9's sentence says frozen.
 * A viewport's extents are its window, which the drafter framed, so the
 * distinction has no consequence inside one; using the word §9 uses keeps it from
 * looking like a third state.
 */
export interface LayerOverride {
  /** Hidden in this viewport, whatever the layer says globally. */
  frozen?: boolean;
  /** CSS colour, replacing the layer's for entities drawn ByLayer. */
  color?: string;
  /** Lineweight in millimetres, replacing the layer's. */
  lineweight?: number;
}

/** A viewport's whole patch, by layer id. Absent means it overrides nothing. */
export type LayerOverrideMap = Record<LayerId, LayerOverride>;

/** Does this override actually say anything? An empty patch is no patch. */
export const isEmptyOverride = (o: LayerOverride | undefined): boolean =>
  !o || (o.frozen === undefined && o.color === undefined && o.lineweight === undefined);

/**
 * The patch for one layer in one viewport, or undefined.
 *
 * A single accessor rather than four call sites reaching into the map, because
 * "which viewport, which layer" is the question every consumer asks and the one
 * that is easy to get subtly wrong when a viewport is absent.
 */
export const overrideFor = (
  v: ViewportEntityFields | null | undefined,
  layerId: LayerId,
): LayerOverride | undefined => {
  const o = v?.layerOverrides?.[layerId];
  return isEmptyOverride(o) ? undefined : o;
};

/**
 * Is this layer frozen in this viewport?
 *
 * ⚠ **Only the viewport's own answer.** A layer frozen or off GLOBALLY is already
 * excluded before this is asked — the caller's existing visibility filter does
 * that — so this must not repeat the global test, or a viewport that THAWS
 * nothing would be reported as freezing everything the drawing already hides.
 */
export const frozenInViewport = (
  v: ViewportEntityFields | null | undefined,
  layerId: LayerId,
): boolean => overrideFor(v, layerId)?.frozen === true;

/**
 * The layer as it is seen THROUGH a viewport: the global one, patched.
 *
 * Returns the SAME object when nothing is overridden, which is what makes this
 * safe to call on every entity of every pass — the common case allocates nothing
 * and compares identical.
 */
export function layerInViewport(
  v: ViewportEntityFields | null | undefined,
  layer: Layer,
): Layer {
  const o = overrideFor(v, layer.id);
  if (!o) return layer;
  return {
    ...layer,
    ...(o.color !== undefined ? { color: o.color } : {}),
    ...(o.lineweight !== undefined ? { lineweight: o.lineweight } : {}),
    ...(o.frozen !== undefined ? { frozen: o.frozen || layer.frozen } : {}),
  };
}

/**
 * What the Layers panel's **VP** column shows for one layer (spec.md §9).
 *
 * §9 asked for a Properties surface for the override map and got `VPLAYER`,
 * because a per-layer map is a PANEL rather than a `Field` — this is the panel
 * half, and the state is here rather than in the component for the reason
 * `paneRay.ts` gives about the 3D pane: the part of a surface that can be tested
 * without React is bigger than it looks, and this is all of the deciding.
 *
 * - `unavailable` — no viewport is ACTIVATED, so there is no "this window" for a
 *   freeze to belong to. Other CAD programs grey their VP columns for the same
 *   reason, and §9's space activation is what names the window here.
 * - `global` — the layer is frozen in the DRAWING, so a per-window thaw would be
 *   meaningless: a viewport can freeze what the drawing shows and cannot thaw
 *   what it hides.
 * - `frozen` / `thawed` — the two states the column exists to toggle.
 */
export type VpFreeze = "unavailable" | "global" | "frozen" | "thawed";

export function vpFreezeState(
  v: ViewportEntityFields | null | undefined,
  layer: Layer,
): VpFreeze {
  if (!v) return "unavailable";
  // ⚠ The GLOBAL state is checked before the override, not after: a layer frozen
  // in the drawing is hidden in every window, and reporting it as "thawed here"
  // would offer a toggle that changes nothing a drafter can see.
  if (layer.frozen) return "global";
  return frozenInViewport(v, layer.id) ? "frozen" : "thawed";
}

/** How a renderer or a plotter looks a layer up. */
export type LayerLookup = (id: LayerId) => Layer | undefined;

/**
 * `base`, seen through `v`.
 *
 * Handed to the renderer and the plotter as ONE value, so the two cannot
 * disagree about what a sheet looks like — the same argument §9's directed
 * viewport makes about sharing FLATSHOT's projection.
 */
export const lookupInViewport =
  (v: ViewportEntityFields | null | undefined, base: LayerLookup): LayerLookup =>
  (id) => {
    const l = base(id);
    return l ? layerInViewport(v, l) : l;
  };

/**
 * Set or clear one override, returning a viewport's whole new map.
 *
 * SPARSE all the way down: an override that says nothing is deleted, and a map
 * with nothing left in it comes back undefined — so a viewport whose overrides
 * are all removed is byte-identical to one that never had any, which is the rule
 * `elevation`, `normal` and §7.4's attribute modes already follow.
 */
export function withOverride(
  map: LayerOverrideMap | undefined,
  layerId: LayerId,
  patch: LayerOverride,
): LayerOverrideMap | undefined {
  const next: LayerOverrideMap = { ...map };
  const merged: LayerOverride = { ...next[layerId], ...patch };
  // ⚠ It is a PATCH: a key the caller did not mention keeps its value, and one
  // set to `undefined` is CLEARED rather than stored. Deleting on the merged
  // value rather than on the patch's is what gives both — spreading
  // `{frozen: undefined}` leaves the key present and undefined, while a key in
  // neither object is simply absent.
  //
  // ⚠ Adding `patch[k] === undefined &&` to this test is an EQUIVALENT MUTANT —
  // the sixth found here — because `merged[k] === undefined` already implies it:
  // merged is `{...old, ...patch}`, so a key undefined there was either absent
  // from both or set to undefined by the patch. Noted so the next mutation run
  // does not chase it.
  for (const k of ["frozen", "color", "lineweight"] as const) {
    if (merged[k] === undefined) delete merged[k];
  }
  if (isEmptyOverride(merged)) delete next[layerId];
  else next[layerId] = merged;
  return Object.keys(next).length ? next : undefined;
}
