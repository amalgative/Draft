import type { Drawing } from "./drawing";
import { translateEntity } from "../geometry/transform";
import type { Point } from "../geometry/vec";
import type { BlockDefinition, BlockDefinitionId } from "./block";
import type { Entity, EntityId } from "./entity";
import type { Layer } from "./layer";
import type { DimStyle } from "./dimStyle";
import type { Material } from "./material";
import type { TextStyle } from "./textStyle";
import { namedTables, type PlotStyleTable } from "./plotStyle";

/**
 * What WBLOCK writes out (spec.md §7.8).
 *
 * **The filesystem is somewhere else.** This module answers "which objects, and
 * what do they resolve through" and nothing about files, so the whole extraction
 * — the closure, the translation, the style hunt — is exercisable from a test
 * with no Tauri, no disk and no app (`plan.md` §3.2). The command turns the
 * result into a `Drawing` and hands it to `serialize`.
 */
export interface WblockContent {
  /** Translated so the base point is at the origin (§7.8). */
  entities: Entity[];
  blocks: BlockDefinition[];
  layers: Layer[];
  textStyles: TextStyle[];
  dimStyles: DimStyle[];
  plotStyleTables: PlotStyleTable[];
  materials?: Material[];
}

/**
 * Entity kinds that FOLLOW their sources rather than drawing through them
 * (spec.md §7.8).
 *
 * Both cache what they last drew — a dimension its measurement and points, a
 * hatch its resolved loops — so each arrives in the written file drawing exactly
 * what it drew here, and stops following anything. That is the state §8.4
 * already defines for a dimension whose measured geometry is erased, reached by
 * a different route.
 *
 * ⚠ **The rule is "cannot DRAW without" versus "follows"**, not this list. A new
 * derived entity belongs here if it caches its inputs, and in the closure below
 * if it resolves them at draw time.
 */
const FOLLOWS_ONLY = new Set<Entity["type"]>(["dimension", "hatch"]);

/**
 * The entities that must travel with `roots` — the roots themselves plus
 * everything they cannot draw without, transitively (spec.md §7.8).
 *
 * The roots are ENTITIES rather than ids, which is what lets WBLOCK ▸ Block use
 * this walk unchanged: a definition's geometry lives in the block table, not in
 * the entity table, so an id-keyed version would answer nothing for it.
 *
 * Over §3.10's dependency graph, through `Drawing.entityDependenciesOf`, so this
 * follows the SAME edges the associativity pass follows. Walking the entity
 * types here instead would be a second answer to "what does this read", and the
 * two would eventually disagree about a solid's operands or an array's path.
 */
export function requiredEntities(drawing: Drawing, roots: readonly Entity[]): Entity[] {
  const seen = new Set<EntityId>();
  const out: Entity[] = [];
  const queue: Entity[] = [...roots];

  while (queue.length) {
    const e = queue.shift() as Entity;
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
    if (FOLLOWS_ONLY.has(e.type)) continue;
    for (const id of drawing.entityDependenciesOf(e.id)) {
      const dep = drawing.get(id);
      if (dep) queue.push(dep);
    }
  }
  return out;
}

/** Definitions `entities` reference, transitively (spec.md §7.4, §7.8). */
function requiredBlocks(drawing: Drawing, entities: readonly Entity[]): BlockDefinition[] {
  const seen = new Set<BlockDefinitionId>();
  const out: BlockDefinition[] = [];
  const queue: BlockDefinitionId[] = [];
  for (const e of entities) queue.push(...drawing.blockDependenciesOf(e.id));

  while (queue.length) {
    const id = queue.shift() as BlockDefinitionId;
    if (seen.has(id)) continue;
    seen.add(id);
    const def = drawing.block(id);
    if (!def) continue;
    out.push(def);
    // A definition's own nested references, which is what makes the walk
    // transitive — and an XREF is a definition too (§7.5), so a referenced
    // drawing's own references come with it exactly as they do on open.
    for (const nested of def.entities) {
      if (nested.type === "blockref") queue.push(nested.definitionId);
    }
  }
  return out;
}

/**
 * Every entity a written file will hold, INCLUDING the ones inside definitions.
 *
 * The style and layer hunts read this rather than the top-level list: a symbol
 * whose geometry is on `A-DOOR` puts that layer in the file even when nothing
 * outside the definition is on it, and a written file whose block geometry
 * resolves through a layer that is not there draws it in the wrong colour or not
 * at all.
 */
function allWritten(entities: readonly Entity[], blocks: readonly BlockDefinition[]): Entity[] {
  return [...entities, ...blocks.flatMap((b) => b.entities)];
}

/**
 * Everything the written objects resolve through (spec.md §7.8).
 *
 * `base` is the point that becomes the origin — the geometry is translated by
 * its negation, which is the whole of what "the base point becomes the origin"
 * means. Definitions are NOT translated: their geometry is expressed about their
 * own base point already (§7.4), and the references to them move instead.
 */
export function extractForWblock(
  drawing: Drawing,
  roots: readonly Entity[],
  base: Point,
): WblockContent {
  const entities = requiredEntities(drawing, roots);
  const blocks = requiredBlocks(drawing, entities);
  const written = allWritten(entities, blocks);

  const layerIds = new Set(written.map((e) => e.layerId));
  const layers = drawing.layers().filter((l) => layerIds.has(l.id));

  const dimStyleIds = new Set(
    written.filter((e) => e.type === "dimension").map((e) => e.styleId),
  );
  const dimStyles = drawing.dimStyles().filter((s) => dimStyleIds.has(s.id));

  // The one dependency that is a STYLE OF A STYLE: a dimension resolves its text
  // through its dimension style's `textStyleId`, so a file carrying the
  // dimension style and not that text style renders every dimension in a
  // substituted font.
  const textStyleIds = new Set([
    ...written.filter((e) => e.type === "text").map((e) => e.styleId),
    ...dimStyles.map((s) => s.textStyleId),
  ]);
  const textStyles = drawing.textStyles().filter((s) => textStyleIds.has(s.id));

  // §13.1b. A table travels when anything written NAMES a style in it — from a
  // layer's assignment or from an entity's own override, which §13.1b makes two
  // different things.
  const styleNames = new Set(
    [...written.map((e) => e.plotStyle), ...layers.map((l) => l.plotStyle)].filter(
      (n): n is string => typeof n === "string" && n !== "",
    ),
  );
  // ⚠ NAMED tables only: a colour table holds no style a name can reach, so
  // nothing written can be said to name one (decided 2026-10-06).
  const plotStyleTables = namedTables(drawing.plotStyleTables()).filter((t) =>
    t.styles.some((s) => styleNames.has(s.name)),
  );

  const materialIds = new Set(
    [...written.map((e) => e.material), ...layers.map((l) => l.material)].filter(
      (n): n is string => typeof n === "string" && n !== "",
    ),
  );
  const materials = drawing.materials().filter((m) => materialIds.has(m.id));

  return {
    entities: entities.map((e) => translateEntity(e, -base.x, -base.y)),
    blocks,
    layers,
    textStyles,
    dimStyles,
    plotStyleTables,
    ...(materials.length ? { materials } : {}),
  };
}
