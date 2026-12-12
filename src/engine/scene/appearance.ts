import { BY_BACKGROUND, BY_BLOCK, BY_LAYER, type Entity } from "./entity";
import type { Layer } from "./layer";
import { linetypeByName, type Linetype } from "./linetype";

/**
 * Resolving an entity's effective appearance through ByLayer / ByBlock
 * (spec.md §7.1, §7.2, §7.3).
 *
 * Entities do not carry hardcoded appearance. Each of colour, linetype and
 * lineweight independently either holds a literal value or defers to the layer, so
 * a user can override just the colour of one line and leave the rest inherited.
 * That per-property independence is why this resolves three fields separately
 * rather than swapping in a whole style.
 */
export interface ResolvedAppearance {
  color: string;
  linetype: Linetype;
  /** Millimetres. */
  lineweight: number;
  /**
   * 0 opaque, 1 invisible (spec.md §7.1). **Not an alpha** — see
   * `EntityBase.transparency`; a surface that draws with it multiplies by
   * `1 - transparency`.
   *
   * ⚠ Resolved here rather than at each surface because it inherits exactly as
   * the other three do, and a fourth hand-written ByLayer/ByBlock walk is a
   * fourth place for ByBlock-outside-a-block to be got wrong.
   */
  transparency: number;
}

const SOLID: Linetype = { name: "Continuous", descriptionKey: "linetype.continuous", pattern: [] };

export interface AppearanceDefaults {
  color: string;
  lineweight: number;
}

/**
 * The ByBlock SOURCE for a part a block reference draws: the appearance of the
 * reference that placed it, each reference resolved through the one outside it
 * (spec.md §7.4).
 *
 * ⚠⚠ **A CHAIN, not the outermost reference.** ByBlock means "the reference
 * that placed me", and in a nested block that is the INNER reference — which
 * reaches the outer one only where it is ByBlock itself. Handing every part the
 * outermost reference's appearance, which the screen and the plot both did, drew
 * an inner reference's ByBlock parts in the outer's colour however the inner was
 * set.
 *
 * `owners` is `DrawnPart.owners`, outermost first, with §7.4's layer-0 rule
 * already applied to each one's layer. `outer` is what the outermost reference
 * itself inherits ByBlock from — an ARRAY holding it — and absent for one drawn
 * on its own, where ByBlock resolves as ByLayer exactly as it does for any loose
 * entity. Returns undefined for no owners, which is the loose entity's answer.
 */
export function resolveOwners(
  owners: readonly Entity[],
  layerOf: (id: string) => Layer | undefined,
  defaults: AppearanceDefaults,
  outer?: ResolvedAppearance,
): ResolvedAppearance | undefined {
  let from = outer;
  for (const o of owners) from = resolveAppearance(o, layerOf(o.layerId), defaults, from);
  return from;
}

/**
 * `layer` may be undefined when an entity references a layer that no longer
 * exists — a file hand-edited, or one written by a build with a bug. Falling back
 * to the defaults keeps such geometry VISIBLE rather than silently unrenderable,
 * which is far easier to notice and fix.
 */
export function resolveAppearance(
  e: Entity,
  layer: Layer | undefined,
  defaults: AppearanceDefaults,
  /**
   * The appearance of the block REFERENCE that placed this entity, when it came
   * from inside a definition (spec.md §7.4).
   *
   * This is the whole of ByBlock: an entity inside a definition defers to the
   * reference rather than to a layer, which is how one door symbol draws red in
   * one place and blue in another without duplicating the definition.
   */
  fromBlock?: ResolvedAppearance,
): ResolvedAppearance {
  const inherited = <T>(
    value: T | typeof BY_LAYER | typeof BY_BLOCK,
    fromLayer: T | undefined,
    fallback: T,
    blockValue?: T,
  ): T => {
    // ByBlock OUTSIDE a block reference resolves as ByLayer: a loose entity has no
    // block to inherit from, and treating it as an error would make it invisible.
    if (value === BY_BLOCK) return blockValue ?? fromLayer ?? fallback;
    if (value === BY_LAYER) return fromLayer ?? fallback;
    return value as T;
  };

  const linetypeName = inherited<string>(
    e.linetype,
    layer?.linetype,
    "Continuous",
    fromBlock?.linetype.name,
  );

  /**
   * §7.1's background-aware default, resolved LAST — after ByLayer and ByBlock.
   *
   * It has to be last because it can arrive from any of them: the entity's own
   * colour, the layer's, or the block reference's. Resolving it earlier would
   * catch one route and miss two, and the two it missed are the common ones —
   * an ordinary entity is `ByLayer` onto a layer that is `ByBackground`.
   */
  const ink = (c: string): string => (c === BY_BACKGROUND ? defaults.color : c);

  return {
    color: ink(inherited<string>(e.color, layer?.color, defaults.color, fromBlock?.color)),
    /**
     * ⚠ `?? BY_LAYER` is the whole of "absent means ByLayer" — the field is
     * stored sparsely (see `EntityBase.transparency`), so the common entity has
     * no property here at all and must still reach its layer's value.
     */
    transparency: inherited<number>(
      e.transparency ?? BY_LAYER,
      layer?.transparency,
      0,
      fromBlock?.transparency,
    ),
    lineweight: inherited<number>(
      e.lineweight,
      layer?.lineweight,
      defaults.lineweight,
      fromBlock?.lineweight,
    ),
    linetype: linetypeByName(linetypeName) ?? SOLID,
  };
}
