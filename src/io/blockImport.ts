import { deserialize } from "./amdr";
import { t } from "../i18n/t";
import { failureText } from "../failureText";
import type { BlockDefinition } from "../engine/scene/block";
import type { Drawing } from "../engine/scene/drawing";
import type { Layer } from "../engine/scene/layer";
import type { DimStyle } from "../engine/scene/dimStyle";
import type { TextStyle } from "../engine/scene/textStyle";
import type { ReadDrawing } from "./xrefLoad";

/**
 * Importing a drawing FILE as a block definition (spec.md §7.5a).
 *
 * ⚠⚠ **The opposite of an xref, and that is the whole point.** §7.5's
 * `loadXref` reads a file into a definition too — but it stamps `source` on it,
 * and that stamp is what makes the result a REFERENCE: it reloads from the other
 * file, it namespaces the layers it brings, and the drawing goes on depending on
 * a path. A symbol library is the other thing. A door is COPIED in and stops
 * depending on where it came from, because a library that attached would make
 * every drawing depend on a folder that may not exist on the next machine.
 *
 * ⚠ **No namespace mangling either.** §7.5 prefixes every incoming layer with
 * the file's stem so two references cannot collide; a copied symbol must land on
 * the layers it was drawn on, merging with the host's by name, or a library of
 * doors would litter the layer table with one `door|A-DOOR` per symbol.
 *
 * ⚠ **Its own module rather than a flag on `loadXref`.** The two differ in the
 * stamp, the mangling, the overlay rule and the reload contract — four
 * behaviours, which is a different operation wearing a similar shape, not a
 * parameter. `xrefLoad`'s own `pickDrawings` comment makes the same argument one
 * level down.
 */

/** What a file contributes when imported as a symbol. */
export interface ImportedBlock {
  /** The definition itself, named after the file. */
  definition: BlockDefinition;
  /** Definitions its geometry nests, brought along unprefixed. */
  blocks: BlockDefinition[];
  layers: Layer[];
  dimStyles: DimStyle[];
  textStyles: TextStyle[];
}

/**
 * The file's stem, as the definition's name.
 *
 * ⚠ Not `xrefPrefix`: that upper-cases and sanitises for §7.5's `FILE|LAYER`
 * mangling, where the stem becomes part of every layer name. Nothing is mangled
 * here, so the name a drafter sees is the file they recognise.
 */
export function blockNameFromPath(path: string): string {
  const base = path.split(/[/\\]/).pop() ?? path;
  return base.replace(/\.[^.]+$/, "") || base;
}

export async function importDrawingAsBlock(opts: {
  path: string;
  read: ReadDrawing;
}): Promise<ImportedBlock | { failed: string }> {
  const { path, read } = opts;

  let json: string | null;
  try {
    json = await read(path);
  } catch (err) {
    return { failed: failureText(err) };
  }
  if (json === null) return { failed: t("xrefLoad.problem.noFile", { path }) };

  let drawing: Drawing;
  try {
    drawing = deserialize(JSON.parse(json), `library:${path}`).drawing;
  } catch (err) {
    return { failed: failureText(err) };
  }

  const name = blockNameFromPath(path);
  /**
   * ⚠⚠ **`modelSpace()`, NOT `all()` — `loadXref`'s rule, which this had not
   * followed.** `deserialize` restores the tab the file was SAVED on, and `all()`
   * is that tab. Measured: a library symbol of two lines, saved while its sheet
   * was open, imported as one TEXT — the title block — and not the symbol.
   */
  const entities = [...drawing.modelSpace().all()].filter((e) => !e.consumedBy);

  return {
    definition: {
      id: name,
      name,
      /**
       * ⚠ THE WORLD ORIGIN, for `loadXref`'s reason rather than by copying it:
       * nobody picked a base point for a file, and taking the extents corner
       * would make the same symbol land differently depending on what happened
       * to be drawn near its edge.
       */
      basePoint: { x: 0, y: 0 },
      entities: entities.map((e) => ({ ...e })),
    },
    blocks: drawing.blocks().map((b) => ({ ...b, entities: b.entities.map((e) => ({ ...e })) })),
    layers: [...drawing.layers()],
    dimStyles: [...drawing.dimStyles()],
    textStyles: [...drawing.textStyles()],
  };
}

/**
 * Merge an imported symbol into a host drawing, and say what happened.
 *
 * ⚠⚠ **THE EXISTING DEFINITION WINS**, which is §7.5a's recorded rule and not a
 * convenience. Two libraries can both hold `door.amdr` and the host may already
 * have a `door`; silently redefining reaches every reference already placed, so
 * a drafter who inserted twenty doors would watch them all change shape. The
 * caller is told, and places the one that is already there.
 *
 * ⚠ The same rule for LAYERS and styles, for the same reason one level down: a
 * host's `A-DOOR` carries the drafter's colour and lineweight, and a symbol's
 * copy of that name must not overwrite them.
 *
 * Returns the definition id to insert, and whether it was already present.
 */
export function applyImportedBlock(
  drawing: Drawing,
  imported: ImportedBlock,
): { id: string; existed: boolean } {
  const existing = drawing.blockByName(imported.definition.name);
  if (existing) return { id: existing.id, existed: true };

  // Layers and styles FIRST, so nothing is momentarily drawn against a table
  // that does not have its layer yet — `applyXref`'s ordering, and its reason.
  const byName = new Set(drawing.layers().map((l) => l.name.toLowerCase()));
  const newLayers = imported.layers.filter((l) => !byName.has(l.name.toLowerCase()));
  for (const l of newLayers) drawing.addLayer(l);

  const dimNames = new Set(drawing.dimStyles().map((s) => s.name.toLowerCase()));
  const textNames = new Set(drawing.textStyles().map((s) => s.name.toLowerCase()));
  const addDim = imported.dimStyles.filter((s) => !dimNames.has(s.name.toLowerCase()));
  const addText = imported.textStyles.filter((s) => !textNames.has(s.name.toLowerCase()));
  if (addDim.length) drawing.setDimStyles([...drawing.dimStyles(), ...addDim]);
  if (addText.length) drawing.setTextStyles([...drawing.textStyles(), ...addText]);

  // Nested definitions before the one that nests them, so `setBlock`'s
  // dependency walk resolves rather than recording a missing child.
  for (const b of imported.blocks) if (!drawing.block(b.id)) drawing.setBlock(b);
  drawing.setBlock(imported.definition);
  return { id: imported.definition.id, existed: false };
}
