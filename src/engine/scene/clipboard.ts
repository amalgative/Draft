import type { BlockDefinition } from "./block";
import type { Layer } from "./layer";
import type { TextStyle } from "./textStyle";
import type { DimStyle } from "./dimStyle";
import type { PenTable } from "./plotStyle";
import type { Entity } from "./entity";
import type { Material } from "./material";
import type { WblockContent } from "./wblock";

/**
 * §6.15's clipboard payload, and the half of PASTECLIP that is not I/O.
 *
 * **Pure on purpose.** `navigator.clipboard` is the one part of this feature
 * that neither vitest nor the browser preview can exercise the way the packaged
 * app does — the `hasTauri()` seam this project has already shipped a defect
 * through. So everything that DECIDES anything lives here, behind a string in
 * and a string out, and the command is a thin edge over it.
 */

/** What the clipboard carries. Tagged, so foreign text is refused not guessed. */
export const CLIPBOARD_TAG = "amalgative-draft-clipboard";

/**
 * ⚠ **Versioned from the first commit.** A payload is written by one build and
 * read by another the moment a drafter has two versions installed, which is the
 * ordinary state during a beta. An untagged, unversioned blob would be read as
 * whatever today's reader assumes.
 */
export const CLIPBOARD_VERSION = 1;

export interface ClipboardPayload {
  readonly tag: typeof CLIPBOARD_TAG;
  readonly version: number;
  readonly content: WblockContent;
}

export function encodeClipboard(content: WblockContent): string {
  return JSON.stringify({ tag: CLIPBOARD_TAG, version: CLIPBOARD_VERSION, content });
}

/**
 * Read a payload, or `null` for anything that is not one.
 *
 * ⚠ **`null` for foreign text is the whole point.** The system clipboard mostly
 * holds somebody's email. A reader that threw would make PASTECLIP report a
 * crash where the honest answer is "there is no Draft geometry on the
 * clipboard", and one that guessed would try to build entities out of prose.
 */
export function decodeClipboard(text: string): ClipboardPayload | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const p = raw as Partial<ClipboardPayload>;
  if (p.tag !== CLIPBOARD_TAG) return null;
  if (typeof p.version !== "number" || p.version > CLIPBOARD_VERSION) return null;
  const c = p.content as Partial<WblockContent> | undefined;
  if (!c || !Array.isArray(c.entities)) return null;
  return {
    tag: CLIPBOARD_TAG,
    version: p.version,
    content: {
      entities: c.entities,
      blocks: c.blocks ?? [],
      layers: c.layers ?? [],
      textStyles: c.textStyles ?? [],
      dimStyles: c.dimStyles ?? [],
      plotStyleTables: c.plotStyleTables ?? [],
      ...(Array.isArray(c.materials) && c.materials.length ? { materials: c.materials } : {}),
    },
  };
}

/** A definition table merged, and what the target already had. */
export interface TableMerge<T> {
  /** The table to install: the target's, plus anything genuinely new. */
  readonly merged: T[];
  /** Keys that already existed. The incoming definitions were DISCARDED. */
  readonly adopted: string[];
  /**
   * Incoming key -> the target's spelling of it, where the two differ.
   *
   * ⚠⚠ **Case matters here and nowhere else.** Every table lookup in the app is
   * case-insensitive (§2.1), and `RENAME` refuses a collision on that basis — so
   * a paste carrying `walls` into a drawing holding `WALLS` is carrying the SAME
   * layer and must adopt it. But the pasted entities still say `layerId:
   * "walls"`, and leaving them saying it would make every consumer depend on
   * case-insensitive resolution forever, including `serialize`. The references
   * are rewritten to the target's spelling instead, so the drawing holds one
   * spelling of one name.
   */
  readonly respell: ReadonlyMap<string, string>;
}

/**
 * §6.15's collision rule: **the target's definition wins, and it is reported.**
 *
 * A key that exists is not created and its incoming definition is dropped, so
 * pasted objects take the target's colour, linetype and lineweight. A key that
 * does not exist arrives with the properties it was copied with.
 *
 * ⚠⚠ **`adopted` is why this returns a record rather than an array.** Adopting
 * silently is what other CAD programs do and it is the one thing about their version
 * worth changing: `WALLS` red here and blue there means the walls arrive blue, and a
 * drafter with no message has nothing on screen to explain it. §13.2 already
 * fixes the rule — a loss is reported, never silent — and a substituted
 * definition is a loss of the source's intent.
 *
 * ⚠ Only keys that COLLIDE are reported, never every key carried. A paste
 * between two drawings from one template collides on everything and changes
 * nothing; a report listing all of it would be noise that teaches a drafter to
 * ignore the message on the day it matters.
 *
 * ⚠ `keyOf` is a parameter because **the five tables are not keyed alike**:
 * `Layer`, `TextStyle`, `DimStyle` and `BlockDefinition` carry an `id` that IS
 * the name (`layer.ts` mints `name.trim()`), and `PlotStyleTable` has only a
 * `name`. Assuming `id` compiled for four of the five and would have silently
 * skipped the fifth.
 */
export function mergeByName<T>(
  target: readonly T[],
  incoming: readonly T[],
  keyOf: (t: T) => string,
): TableMerge<T> {
  const have = new Map<string, string>();
  for (const t of target) have.set(keyOf(t).toLowerCase(), keyOf(t));

  const byKey = new Map<string, T>();
  for (const t of target) byKey.set(keyOf(t).toLowerCase(), t);

  const adopted: string[] = [];
  const respell = new Map<string, string>();
  const added: T[] = [];
  for (const def of incoming) {
    const key = keyOf(def);
    const existing = have.get(key.toLowerCase());
    if (existing !== undefined) {
      /**
       * ⚠⚠ **Reported only when the definitions actually DIFFER**, and a driven
       * test is what found this. Every drawing has layer `0` and a `Standard`
       * text style by construction, so a collision-report keyed on the NAME
       * fires on every paste ever made — including one between two drawings from
       * the same template, where the whole point is that nothing changes.
       *
       * The report exists to warn about a SUBSTITUTION. Substituting a
       * definition for an identical one substitutes nothing, and a message that
       * cries every time teaches a drafter to ignore it on the day it matters.
       * §6.15 said this in prose before the code did it.
       *
       * ⚠ The RESPELL still happens: `walls` and `WALLS` are the same layer with
       * the same properties, and the reference must still be repointed.
       */
      const same = byKey.get(key.toLowerCase());
      if (same !== undefined && JSON.stringify(same) !== JSON.stringify({ ...same, ...def })) {
        adopted.push(existing);
      }
      if (existing !== key) respell.set(key, existing);
      continue;
    }
    have.set(key.toLowerCase(), key);
    added.push(def);
  }
  return { merged: [...target, ...added], adopted, respell };
}

/** Every table a paste carries, merged against the drawing it lands in. */
export interface PasteTables {
  readonly layers: TableMerge<Layer>;
  readonly textStyles: TableMerge<TextStyle>;
  readonly dimStyles: TableMerge<DimStyle>;
  readonly plotStyleTables: TableMerge<PenTable>;
  readonly blocks: TableMerge<BlockDefinition>;
  readonly materials: TableMerge<Material>;
  /** Every adopted name across all tables, for one report. */
  readonly adopted: string[];
}

export function mergeTables(
  target: {
    layers: readonly Layer[];
    textStyles: readonly TextStyle[];
    dimStyles: readonly DimStyle[];
    plotStyleTables: readonly PenTable[];
    blocks: readonly BlockDefinition[];
    materials?: readonly Material[];
  },
  content: WblockContent,
): PasteTables {
  const byId = <T extends { id: string }>(t: T) => t.id;
  const layers = mergeByName(target.layers, content.layers, byId);
  const textStyles = mergeByName(target.textStyles, content.textStyles, byId);
  const dimStyles = mergeByName(target.dimStyles, content.dimStyles, byId);
  // ⚠ `name`, not `id` — this is the one table without an id at all.
  const plotStyleTables = mergeByName(
    target.plotStyleTables,
    content.plotStyleTables,
    (t) => t.name,
  );
  const blocks = mergeByName(target.blocks, content.blocks, byId);
  const materials = mergeByName(target.materials ?? [], content.materials ?? [], byId);
  return {
    layers,
    textStyles,
    dimStyles,
    plotStyleTables,
    blocks,
    materials,
    // ⚠ One flat list, de-duplicated: a name used as both a layer and a style
    // would otherwise be reported twice and read as two problems.
    adopted: [
      ...new Set([
        ...layers.adopted,
        ...textStyles.adopted,
        ...dimStyles.adopted,
        ...plotStyleTables.adopted,
        ...blocks.adopted,
        ...materials.adopted,
      ]),
    ].sort(),
  };
}

/**
 * Rewrite an entity's table references to the target's spelling.
 *
 * Only the four references a pasted entity can carry into a table: its layer,
 * a text entity's style, a dimension's style, and a block reference's
 * definition. ⚠ A dimension resolves its TEXT style through its dimension
 * style rather than directly, which is why there is no fourth case for it here
 * — `wblock.ts` documents the same "style of a style" in the other direction.
 */
export function respellReferences(e: Entity, tables: PasteTables): Entity {
  const layerId = tables.layers.respell.get(e.layerId);
  let out = layerId === undefined ? e : { ...e, layerId };
  if (out.material) {
    const material = tables.materials.respell.get(out.material);
    if (material !== undefined) out = { ...out, material };
  }
  if (out.type === "text") {
    const styleId = tables.textStyles.respell.get(out.styleId);
    if (styleId !== undefined) out = { ...out, styleId };
  } else if (out.type === "dimension") {
    const styleId = tables.dimStyles.respell.get(out.styleId);
    if (styleId !== undefined) out = { ...out, styleId };
  } else if (out.type === "blockref") {
    const definitionId = tables.blocks.respell.get(out.definitionId);
    if (definitionId !== undefined) out = { ...out, definitionId };
  }
  return out;
}
