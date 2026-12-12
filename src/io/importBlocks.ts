import type { Entity } from "../engine/scene/entity";
import type { BlockDefinition } from "../engine/scene/block";

/**
 * ⛔⛔ **A FILE'S BLOCK TABLE IS NOT ITS LIBRARY OF BLOCKS** (0.6.7) — which of
 * a file's block definitions are a drafter's blocks, for both readers.
 *
 * A DXF's or DWG's block table holds three kinds of record that are not blocks
 * a drafter made, and both readers handed every one to the drawing:
 *
 * | name | what it is | here |
 * |---|---|---|
 * | `*Model_Space`, `*Paper_Space…` | the SPACES themselves | never a definition — the model and the sheets are read elsewhere |
 * | `*D…`, `*U…`, `*X…`, any `*` name | ANONYMOUS: a dimension's picture, a dynamic block's instance, a hatch's | kept only while something placed references it — then it belongs to that reference |
 * | `_OPEN`, `_DOT`, `_ARCHTICK`, … | the reference application's ARROWHEADS | kept only if a drafter INSERTed one; a style names its arrow by kind (`dimStyleImport`'s `ARROWS`) |
 *
 * ⚠⚠ **Found by a drive, not a test**: importing a DXF, saving it as DXF and
 * importing that doubled the "block definitions" the report counted (10 → 20)
 * — the file's `*Model_Space`, its four arrowheads and its five `*D` pictures
 * came in as blocks, and the writer then wrote each of them a SECOND time
 * beside its own `*Model_Space`, arrowheads and `*D` pictures.
 *
 * ⚠ Every OTHER block is kept, referenced or not: an unplaced block in a
 * drawing is a library entry the drafter put there.
 */

/**
 * The reference application's standard arrowhead block names — ezdxf 1.4.4's
 * `ARROWS` list, which is the reference application's own, each with its leading `_`.
 */
export const ACAD_ARROW_BLOCK_NAMES: ReadonlySet<string> = new Set([
  "_CLOSEDFILLED",
  "_CLOSEDBLANK",
  "_CLOSED",
  "_DOT",
  "_DOTSMALL",
  "_DOTBLANK",
  "_SMALL",
  "_ORIGIN",
  "_ORIGIN2",
  "_OPEN",
  "_OPEN90",
  "_OPEN30",
  "_NONE",
  "_OBLIQUE",
  "_ARCHTICK",
  "_BOXFILLED",
  "_BOXBLANK",
  "_DATUMFILLED",
  "_DATUMBLANK",
  "_INTEGRAL",
]);

/** `*Model_Space`, `*Paper_Space`, `*Paper_Space0`… — a space, never a block. */
export const isSpaceBlockName = (name: string): boolean => /^\*(model|paper)_space\d*$/i.test(name);

/** A name only the format's own machinery gives a block: anonymous (`*…`) or a standard arrowhead. */
export const isReservedBlockName = (name: string): boolean =>
  name.startsWith("*") || ACAD_ARROW_BLOCK_NAMES.has(name.toUpperCase());

/** What a reader's result carries that this reads and rewrites. */
interface WithBlocks {
  entities: Entity[];
  blocks: BlockDefinition[];
  layouts: { entities: Entity[] }[];
}

/**
 * The result with only the drafter's blocks: every block whose name is not
 * reserved, and each reserved one (never a space) that something kept places —
 * transitively, so a `*U` block's own nested `*U` stays with it.
 */
export function keepDrafterBlocks<R extends WithBlocks>(result: R): R {
  const byId = new Map(result.blocks.map((b) => [b.id, b]));
  const kept = new Set<string>();
  const queue: Entity[][] = [result.entities, ...result.layouts.map((l) => l.entities)];
  for (const b of result.blocks) {
    if (isSpaceBlockName(b.id) || isReservedBlockName(b.id)) continue;
    kept.add(b.id);
    queue.push(b.entities);
  }
  while (queue.length) {
    for (const e of queue.pop()!) {
      if (e.type !== "blockref" || kept.has(e.definitionId) || isSpaceBlockName(e.definitionId)) continue;
      const def = byId.get(e.definitionId);
      if (!def) continue;
      kept.add(def.id);
      queue.push(def.entities);
    }
  }
  if (kept.size === result.blocks.length) return result;
  return { ...result, blocks: result.blocks.filter((b) => kept.has(b.id)) };
}
