import type { BlockDefinitionId, BlockDefinition } from "../scene/block";
import { drawnBlockParts } from "../scene/blockGeometry";
import { resolveAppearance, resolveOwners, type AppearanceDefaults } from "../scene/appearance";
import type { Entity } from "../scene/entity";
import { layerVisible, type Layer } from "../scene/layer";

/**
 * A composite's parts, each with the colour IT resolves to — or `null` for an
 * entity that is not expanded this way, which then takes the composite path
 * (`CompositeParts`) and its parent's colour.
 */
export type ColouredParts = (e: Entity) => readonly { part: Entity; color: string }[] | null;

/**
 * ⛔⛔ **A block reference's parts in THEIR OWN colours — the 3D pane's half of
 * §7.4, which the 2D pane and the plot already had.**
 *
 * The 3D pane drew every part of a reference in the REFERENCE's colour
 * (`buildFaces`, `buildWireframe`), while `entityRenderer.ts` and
 * `plotSheet.ts` resolve each part through its own layer, with ByBlock taken
 * from the reference that placed it (`resolveOwners`). So a definition drew in
 * its layers' colours in plan and one flat colour in 3D. Measured on the
 * library model, 2026-09-24: **1,536 of 1,536 solid parts in its 18 block
 * references** shaded `#d8dce3` — layer 0's ByBackground default, since the
 * references sit on layer 0 — instead of their own layers' steel `#999999` and
 * channel-glass `#00ffff`.
 *
 * The rule is `entityRenderer.ts`'s, word for word: ByLayer through the part's
 * own layer (§7.4's layer-0 rule has already moved a layer-0 part onto the
 * reference's layer), ByBlock through the chain of references that placed it.
 * ⚠ ARRAYS are not expanded here — their items keep the array's colour, which is
 * the rule both panes already share for them.
 *
 * ⚠⚠ **A part on an OFF or FROZEN layer is left out**, as `entityRenderer.ts`
 * leaves it out — §7.1's table, per part. This is the path every UNSELECTED
 * reference takes, so filtering only `Drawing.parts3d` would have hidden a part
 * while its reference was selected and shown it again on Escape.
 */
export function blockPartColours(
  e: Entity,
  block: (id: BlockDefinitionId) => BlockDefinition | undefined,
  layerOf: (id: string) => Layer | undefined,
  defaults: AppearanceDefaults,
): { part: Entity; color: string }[] | null {
  if (e.type !== "blockref") return null;
  // Siblings share one owners array, so each chain resolves once.
  const sources = new Map<readonly Entity[], ReturnType<typeof resolveOwners>>();
  const out: { part: Entity; color: string }[] = [];
  for (const { part, owners } of drawnBlockParts(e, block)) {
    // ⚠ The LOOKUP is what makes a frozen PARENT layer hide its child's parts.
    const own = layerOf(part.layerId);
    if (own && !layerVisible(own, layerOf)) continue;
    if (!sources.has(owners)) sources.set(owners, resolveOwners(owners, layerOf, defaults));
    out.push({ part, color: resolveAppearance(part, own, defaults, sources.get(owners)).color });
  }
  return out;
}
