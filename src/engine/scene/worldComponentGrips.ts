import { componentGrips, gripValue, type ComponentGrip } from "./componentGrips";
import { conformNumber, declaredParameters } from "./component";
import type { BlockDefinition, BlockDefinitionId, ParamValue } from "./block";
import type { BlockRefEntity } from "./entity";
import type { Point } from "../geometry/vec";

/**
 * §17.6's parameter handles, moved from the definition's coordinates into the
 * drawing's — and the seam where a grip framework that knows only ENTITIES
 * meets a parameter that lives on a DEFINITION.
 *
 * ⚠⚠ **The framework's three functions are pure functions of ONE entity**, which
 * is exactly the property that stopped §6.10 giving a PATH array a spacing grip:
 * *"no drawing, so it cannot find the path"*. A component reference has the same
 * problem — its declared parameters are on the definition, and its own map is
 * SPARSE, so a reference sitting at every default carries nothing at all.
 *
 * ⚠⚠ **It is answered by APPENDING rather than by threading a lookup
 * everywhere.** Parameter handles go after the insertion grip, so every existing
 * index is unchanged and a caller with no lookup sees a PREFIX of what a caller
 * with one sees — never a different list at the same index. That is the whole
 * safety argument: `gripPoints` and `gripRoles` must stay index-aligned or the
 * wrong mutation is applied silently, and a mismatch between the module that
 * DRAWS the grips and the one that HIT-TESTS them would put a diamond where a
 * drafter clicks and get a different parameter. Omission cannot do that.
 *
 * The three that must agree — the renderer, `DrawingView`, and the grip mode —
 * all pass the lookup. `associativity`, `transformCommands` and the array
 * stretch do not, and correctly see only the insertion point: a dimension
 * attached to a parameter handle would be measuring to a number.
 */

export type BlockLookup = (id: BlockDefinitionId) => BlockDefinition | undefined;

/** A handle in world coordinates, with the drag arithmetic already scaled. */
export interface WorldGrip extends ComponentGrip {}

/**
 * The reference's parameter handles, placed and turned like its geometry.
 *
 * ⚠ Rotation and scale are applied by hand rather than through `refMatrix`
 * because what travels is not only a point: the DIRECTION has to turn with the
 * reference and `perUnit` has to grow with it, or a component placed at half
 * scale would read a drag as twice the number it looks like.
 */
export function worldComponentGrips(
  ref: BlockRefEntity,
  lookup: BlockLookup | undefined,
): readonly WorldGrip[] {
  const def = lookup?.(ref.definitionId);
  if (!def) return [];
  const grips = componentGrips(def, ref);
  if (!grips.length) return [];
  const c = Math.cos(ref.rotation);
  const s = Math.sin(ref.rotation);
  const place = (p: Point): Point => {
    // The definition's base point lands on the insertion point (§7.4).
    const x = (p.x - def.basePoint.x) * ref.scale.x;
    const y = (p.y - def.basePoint.y) * ref.scale.y;
    return { x: ref.at.x + x * c - y * s, y: ref.at.y + x * s + y * c };
  };
  return grips.map((g) => {
    const sx = g.dir.x * ref.scale.x;
    const sy = g.dir.y * ref.scale.y;
    const scaleAlongDir = Math.hypot(sx, sy);
    // Transformed world movement vector for +1 unit of g.dir (handles rotation + non-uniform scale / mirror).
    const wx = sx * c - sy * s;
    const wy = sx * s + sy * c;
    const wLen = Math.hypot(wx, wy);
    const dir =
      wLen > 1e-9
        ? { x: wx / wLen, y: wy / wLen }
        : { x: g.dir.x * c - g.dir.y * s, y: g.dir.x * s + g.dir.y * c };
    return {
      ...g,
      at: place(g.at),
      dir,
      perUnit: g.perUnit * (scaleAlongDir > 1e-9 ? scaleAlongDir : Math.abs(ref.scale.x)),
    };
  });
}

/**
 * Apply a parameter drag: the reference with one value changed.
 *
 * ⚠ SPARSE still — a value dragged back to the definition's default is REMOVED
 * rather than stored, so an instance a drafter has put back where it started is
 * indistinguishable from one they never touched, and a later change to the
 * default reaches it again.
 *
 * ⚠ `cachedBounds` is cleared, because the geometry this reference draws has
 * changed. Every other blockref mutation in `gripEdit` does the same; forgetting
 * it here would leave a reference picking and plotting at its old size.
 */
export function applyComponentGrip(
  ref: BlockRefEntity,
  lookup: BlockLookup | undefined,
  index: number,
  to: Point,
): BlockRefEntity | null {
  const grip = worldComponentGrips(ref, lookup)[index];
  if (!grip) return null;
  const def = lookup?.(ref.definitionId);
  /**
   * ⚠ CLAMPED to the parameter's range rather than refused. A drag cannot be
   * re-asked the way a prompt can, and refusing would leave the handle where it
   * started with nothing said; stopping at the limit shows the limit. An
   * `integer` is ROUNDED for the same reason — a drag lands between counts
   * almost every time, and 3.4 doors is not an answer a drafter can give.
   */
  const declared = def ? declaredParameters(def).find((p) => p.id === grip.key) : undefined;
  const raw = gripValue(grip, to);
  const next = declared && typeof raw === "number" ? conformNumber(declared, raw) : raw;
  const params: Record<string, ParamValue> = { ...(ref.params ?? {}) };
  if (def?.params && def.params[grip.key] === next) delete params[grip.key];
  else params[grip.key] = next;
  const out: BlockRefEntity = { ...ref, cachedBounds: undefined };
  if (Object.keys(params).length) out.params = params;
  else delete out.params;
  return out;
}

/**
 * What a parameter drag should be called in the undo list.
 *
 * §6.10's own finding, found by driving: a parameter drag landed in the History
 * panel as "Stretch", which is the grip MODE's name. Nothing was stretched.
 *
 * ⚠ CANONICAL ENGLISH and the parameter's own key, like every other undo label —
 * it goes into the version log, which a French drafter and an English colleague
 * both read as one shared commit.
 */
export const componentGripLabel = (key: string): string => `Change ${key}`;

/**
 * Screen-facing parameter callout text for a hovered or dragged dynamic block grip,
 * e.g. `"Width = 36"` when the parameter schema supplies a name.
 */
export function componentGripPillText(
  def: Pick<BlockDefinition, "paramSchema"> | undefined,
  grip: Pick<WorldGrip, "key" | "value">,
): string {
  const schemaName = def?.paramSchema?.[grip.key]?.name?.trim();
  const label = schemaName || grip.key;
  const rounded = Math.round(grip.value * 100) / 100;
  return `${label} = ${rounded}`;
}
