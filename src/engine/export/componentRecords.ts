import { componentContents, effectiveParams, type RefParams } from "../scene/component";
import type { BlockDefinition } from "../scene/block";
import type { Drawing } from "../scene/drawing";
import type { BlockRefEntity, Entity } from "../scene/entity";
import type { Point } from "../geometry/vec";

/**
 * §17.6 through DXF — one block record per PARAMETER SET actually used.
 *
 * ⚠⚠ **Without this, an instance exported at the wrong size, silently.** DXF
 * writes an `INSERT` naming a block record, and a component's record holds the
 * geometry the graph made at its DEFAULT parameters. A door widened to 42" is
 * still an INSERT of "Door", so the file said 36". **That is not a degradation,
 * it is a wrong number in a drawing somebody builds from** — and §13.2's rule is
 * exploded or reported, which a wrong dimension is neither.
 *
 * ⚠ **A record per parameter SET, not per reference.** Four hundred doors at
 * three widths write three records and four hundred INSERTs, which is what
 * blocks are for; a record each would be four hundred copies of the same door
 * and would undo the compression the drawing was using.
 *
 * ⚠ An instance sitting at its definition's defaults reuses the DEFINITION'S OWN
 * record. Nothing extra is written for a drawing whose components are untouched,
 * so the common case costs nothing and the file stays readable.
 */

export interface ComponentRecord {
  readonly name: string;
  /**
   * The definition this record is a parameter set of.
   *
   * ⚠ Carried rather than parsed back out of `name`, which is `${id}$n` — an id
   * may itself contain a dollar. `dwgExport.ts` needs it to spell the variant
   * under the definition's NAME, which RENAME can move away from its id.
   */
  readonly definitionId: string;
  readonly basePoint: Point;
  readonly entities: readonly Entity[];
}

export interface ComponentRecords {
  /** Records to write BESIDE the definitions, in the order they were allocated. */
  readonly extra: readonly ComponentRecord[];
  /** The block record an INSERT must name — the definition's, or a variant's. */
  nameFor(ref: BlockRefEntity): string;
  /** True when any variant was needed, which is what the degradation note asks. */
  readonly hasVariants: boolean;
}

/**
 * ⚠ `RefParams`, imported rather than declared here. Three modules had their own
 * copy of "what this needs of a reference" and none of them mentioned `state`
 * when configurations arrived — which worked, because TypeScript is structural
 * and the real object carried it anyway. Three shapes for one fact is how the
 * fourth one gets it wrong.
 */
type Params = RefParams;

/** A stable key for one parameter set, so two equal sets share a record. */
function keyOf(def: BlockDefinition, ref: Params): string {
  const p = effectiveParams(def, ref);
  /**
   * ⚠⚠ **NOT sorted, and it was — the sort was dead code defending an invariant
   * it could not reach.** Two references that set the same values must key the
   * same, or they get two records that draw identically. What guarantees that is
   * `effectiveParams`, which starts from the DECLARED defaults and overrides in
   * place: every call returns the declared keys in the declared order, whatever
   * order a reference happened to store its own in. A mutant that removed the
   * sort passed everything, because nothing can produce a different order.
   *
   * So the invariant is `effectiveParams`'s, and it is pinned there rather than
   * defended here by a line that cannot fire.
   */
  return Object.keys(p)
    .map((k) => `${k}=${String(p[k])}`)
    .join(" ");
}

export function componentRecords(drawing: Drawing): ComponentRecords {
  const extra: ComponentRecord[] = [];
  /** `defId` then parameter key, to the record name. */
  const byDef = new Map<string, Map<string, string>>();

  const consider = (e: Entity): void => {
    if (e.type !== "blockref") return;
    const ref = e;
    const def = drawing.block(ref.definitionId);
    if (!def?.graph) return;
    let table = byDef.get(def.id);
    if (!table) {
      // The DEFAULT set, claimed first so it maps to the definition's own record.
      table = new Map([[keyOf(def, {}), def.id]]);
      byDef.set(def.id, table);
    }
    const key = keyOf(def, ref);
    if (table.has(key)) return;
    // ⚠ A dollar rather than the format's anonymous-block star prefix: a starred
    // name is reserved for records a reader may rename or discard, and these
    // have to survive. It is legal in a DXF name and reads as a variant of the
    // thing before it.
    const name = `${def.id}$${table.size - 1}`;
    table.set(key, name);
    extra.push({ name, definitionId: def.id, basePoint: def.basePoint, entities: componentContents(def, ref) });
  };

  for (const e of drawing.modelSpace().all()) consider(e);
  // ⚠ Definitions too, because a component nested inside another block is
  // written from that definition's entities and reaches the same INSERT path.
  for (const def of drawing.blocks()) for (const child of def.entities) consider(child);

  return {
    extra,
    hasVariants: extra.length > 0,
    nameFor: (ref) => {
      const def = drawing.block(ref.definitionId);
      if (!def?.graph) return ref.definitionId;
      return byDef.get(def.id)?.get(keyOf(def, ref)) ?? ref.definitionId;
    },
  };
}
