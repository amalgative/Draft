import { t } from "../../i18n/t";
import type { Entity } from "./entity";
import type { Layer, LayerId } from "./layer";
import type { BlockDefinition } from "./block";
import type { Constraint2D } from "../constraints/types";
import type { NodeGraph } from "../graph/nodeGraph";
import { constraintsForEntities } from "./componentConstraints";
import { redeclareParameters } from "./componentRedeclare";

/**
 * The rules of editing a block definition in its own tab — `spec.md` §7.4a.
 *
 * ⚠⚠ **A definition's geometry is NOT in the drawing's entity table**, and §7.4
 * says why: *"these are not selectable, not in the spatial index, and not part
 * of model space. Mixing them in would make every query in the drawing filter
 * them out."* That single fact is what decided the mechanism — an in-place
 * editor would have to inject them into the HOST table and then exclude them
 * from save, plot, selection, snapping and every sweep over it, and missing one
 * corrupts a drawing months later. A separate document cannot have that failure.
 *
 * Everything here is PURE. The decisions are a lift, a capture and a layer
 * merge, and all three are testable without a shell, a filesystem or a document.
 */

/**
 * The entities to place in the edit document.
 *
 * ⚠ **Cloned, so the edit is not live.** The definition's array is handed
 * straight to every reference that draws it; editing it in place would rewrite
 * every insertion of the block as the drafter typed, with no way to cancel and
 * nothing to write back FROM. A clone means the definition is untouched until
 * the tab closes.
 *
 * ⚠ **No transform.** The geometry is already in the definition's own
 * coordinates and the base point is a point within them, so the edit document
 * shows exactly what the definition holds. Normalising the base point to the
 * origin would move every reference the moment it was written back.
 */
export function liftForEditing(def: BlockDefinition): Entity[] {
  return def.entities.map((e) => ({ ...e }));
}

export function liftConstraintsForEditing(def: BlockDefinition): Constraint2D[] {
  return def.constraints ? (JSON.parse(JSON.stringify(def.constraints)) as Constraint2D[]) : [];
}

/**
 * The layer table the edit document opens with.
 *
 * ⚠⚠ **Seeded from the HOST, and it has to be.** Entities carry a `layerId`, so
 * a definition drawn on `WALLS` references a layer a fresh drawing does not
 * have — its geometry would resolve against nothing and draw with default
 * appearance, which is a silent corruption of what the drafter sees.
 */
export function seedLayers(hostLayers: readonly Layer[]): Layer[] {
  return hostLayers.map((l) => ({ ...l }));
}

/**
 * The definitions the edit document needs in order to DRAW what it was given.
 *
 * ⚠⚠ **Found by asking whether a nested block survives, and it did not.** §7.4's
 * definitions may contain references to other definitions — a door assembly made
 * of sub-blocks is the ordinary case — and a `blockref` resolves through the
 * drawing's block table. An edit document seeded with geometry alone holds the
 * reference and nothing to resolve it against, so the nested block draws NOTHING
 * and the drafter sees a hole where half the symbol should be.
 *
 * ⚠ **All of them, not just the ones referenced.** Seeding transitively would be
 * cleverer and wrong: `INSERT` inside a block edit is a legitimate thing to do,
 * and a drafter offered only the blocks already used could not place a new one.
 *
 * ⚠ The definition being edited is included, which is what lets a drafter insert
 * it into itself — refused on write-back, with the tab kept open so the mistake
 * is visible and fixable.
 */
export function seedBlocks(hostBlocks: readonly BlockDefinition[]): BlockDefinition[] {
  return hostBlocks.map((b) => ({
    ...b,
    entities: b.entities.map((e) => ({ ...e })),
    ...(b.constraints ? { constraints: JSON.parse(JSON.stringify(b.constraints)) as Constraint2D[] } : {}),
  }));
}

/**
 * Definitions CREATED inside the edit that the host has never seen.
 *
 * ⚠⚠ The other half of the same defect. `BLOCK` works inside a block edit — it
 * is an ordinary drawing — so a drafter can make a sub-block there and place it.
 * Written back without its definition, the geometry would reference something
 * the host cannot resolve, and every insertion of the OUTER block would draw a
 * hole. Merged for the same reason new layers are, and by ID for the same
 * reason: a rename is not a new definition.
 */
export function blocksToMerge(
  hostBlocks: readonly BlockDefinition[],
  editBlocks: readonly BlockDefinition[],
): BlockDefinition[] {
  const known = new Set(hostBlocks.map((b) => b.id));
  return editBlocks.filter((b) => !known.has(b.id)).map((b) => ({ ...b }));
}

/**
 * The layers created during the edit, which the host does not have yet.
 *
 * ⚠⚠ **They MERGE into the host drawing — decided 2026-08-19.** That is
 * what other CAD programs do and it is the honest behaviour: a block genuinely carries
 * layer references, so inserting one brings its layers with it. The alternative
 * — refusing a new layer inside a block edit — blocks a legitimate case (a door
 * symbol wanting its own `DOOR-SWING`) and the refusal is hard to explain.
 *
 * ⚠ Compared by ID, not by name. A layer renamed during the edit is the SAME
 * layer, and matching on name would add a duplicate carrying half the geometry.
 */
export function layersToMerge(
  hostLayers: readonly Layer[],
  editLayers: readonly Layer[],
): Layer[] {
  const known = new Set<LayerId>(hostLayers.map((l) => l.id));
  return editLayers.filter((l) => !known.has(l.id)).map((l) => ({ ...l }));
}

/**
 * What the definition becomes when the tab closes.
 *
 * ⚠ The base point is CARRIED, not recomputed. §7.4 stores it rather than
 * normalising it away *"so a definition can be re-based later without moving
 * every reference to it"* — so a write-back that recomputed it would move every
 * insertion of the block, which is the one thing editing a definition must not
 * do by accident.
 */
export function captureEdit(
  def: BlockDefinition,
  edited: readonly Entity[],
  graph?: NodeGraph,
  constraints?: readonly Constraint2D[],
): BlockDefinition {
  const out: BlockDefinition = { ...def, entities: edited.map((e) => ({ ...e })) };
  const kept = constraints !== undefined ? constraintsForEntities(edited, constraints) : def.constraints;
  if (def.graph && graph) return redeclareParameters(out, graph, kept);
  if (kept?.length || def.constraints?.length) return redeclareParameters(out, undefined, kept ?? []);
  return out;
}

/**
 * Is this definition editable at all?
 *
 * ⚠⚠ **An XREF is NOT.** §7.5's reference behaves as a block whose definition
 * lives in ANOTHER FILE, so editing it here would either be discarded by the
 * next reload or would have to write to a file the drafter did not open. Both
 * are worse than refusing, and the refusal names the file so it can be opened.
 */
export function whyNotEditable(def: BlockDefinition): string | null {
  if (def.source) {
    return t("blockEdit.refuse.xref", { name: def.name, path: def.source.path });
  }
  return null;
}
