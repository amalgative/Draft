import { t, tPlural } from "../../i18n/t";
import {
  DEFAULT_APPEARANCE,
  entityBounds,
  type BlockRefEntity,
  type Entity,
} from "../../engine/scene/entity";
import { makeBlockRefFields, type BlockDefinition } from "../../engine/scene/block";
import { RestoreCommand } from "../../engine/commands/restoreCommand";
import { ungrouped } from "../../engine/scene/group";
import { tableRowOf } from "../../engine/version/versionLog";
import { extractForWblock } from "../../engine/scene/wblock";
import { cloneEntities, translateEntity, translateEntityInWorld } from "../../engine/geometry/transform";
import { constructionElevation, worldPoint } from "../../engine/scene/ucs";
import {
  decodeClipboard,
  encodeClipboard,
  mergeTables,
  respellReferences,
} from "../../engine/scene/clipboard";
import type { CommandContext, CommandDef } from "../types";

/**
 * §6.15's COPYCLIP and PASTECLIP — geometry between drawings.
 *
 * **The gap that stopped an ordinary day's work.** Draft has had multi-drawing
 * tabs since §9's spaces landed and no way to take an object from one to
 * another; no planning document recorded it, which is why it survived so long.
 *
 * ⚠ **`navigator.clipboard`, not a Tauri plugin** — `tabCommands.ts` settled
 * that already for COPYPATH: the clipboard is a WEB api and using it keeps this
 * working in the browser preview, which is the one harness that can drive it.
 * Everything that DECIDES anything is in `engine/scene/clipboard.ts`, behind a
 * string in and a string out, because the clipboard itself is the part neither
 * vitest nor the preview exercises the way the packaged app does.
 */

/** Where the clipboard's content is anchored — §6.15's bounds corner. */
function corner(entities: readonly Entity[]): { x: number; y: number } {
  let x = Infinity;
  let y = Infinity;
  for (const e of entities) {
    const b = entityBounds(e);
    if (b.minX < x) x = b.minX;
    if (b.minY < y) y = b.minY;
  }
  return { x, y };
}

export const copyClipCommand: CommandDef = {
  id: "edit.copyclip",
  title: "Copy to Clipboard",
  aliases: ["copyclip"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("clipboard.prompt.selectToCopy"),
      useExisting: true,
    });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const roots = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);
    if (!roots.length) return;

    // ⚠ §7.8's closure, not the selection: a dimension without the line it
    // measures is a fragment, not a copy. The SAME extraction WBLOCK uses, so
    // two answers to "what does this object need" cannot drift apart.
    const content = extractForWblock(ctx.drawing, roots, corner(roots));

    try {
      await navigator.clipboard.writeText(encodeClipboard(content));
    } catch {
      // Said rather than swallowed — a clipboard write can be refused by the
      // platform, and a copy that silently did nothing is discovered at the
      // paste, in another drawing, with the source no longer selected.
      ctx.echo(t("clipboard.refuse.writeFailed"), "error");
      return;
    }
    ctx.echo(tPlural("clipboard.echo.copied", content.entities.length));
  },
};

/**
 * §6.15's CUT — copy, then erase what was picked.
 *
 * ⚠⚠ **It erases the SELECTION, and the copy takes the CLOSURE.** `COPYCLIP`
 * copies §7.8's closure — a dimension without the line it measures is a
 * fragment, not a copy — so a cut dimension puts the line on the clipboard too
 * and LEAVES the original where it is. Pasting then produces a second copy of
 * that line.
 *
 * That asymmetry is real and it is the safe half of a choice with no clean
 * answer: erasing the closure would delete geometry the drafter never selected,
 * and that line may be measured by a second dimension they can still see. **So
 * it is REPORTED rather than hidden** — the drafter is told the copy took more
 * than they picked, which is the one thing that makes the extra object on paste
 * explicable rather than a bug.
 *
 * ⚠ The erase goes through `ctx.erase`, which is `ERASE`'s own door: the
 * locked-layer guarantee and §17.4's refusal on generated geometry are enforced
 * there, and a cut that bypassed them would be a way to delete what `ERASE`
 * refuses.
 */
export const cutClipCommand: CommandDef = {
  id: "edit.cutclip",
  title: "Cut to Clipboard",
  aliases: ["cutclip"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("clipboard.prompt.selectToCut"),
      useExisting: true,
    });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const roots = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);
    if (!roots.length) return;

    const content = extractForWblock(ctx.drawing, roots, corner(roots));

    /**
     * ⚠⚠ **The clipboard is written FIRST and the erase only follows if it
     * worked.** A platform can refuse a clipboard write; erasing first and
     * discovering that afterwards would destroy the objects and have nothing to
     * paste — the one ordering in which this command loses work.
     */
    try {
      await navigator.clipboard.writeText(encodeClipboard(content));
    } catch {
      ctx.echo(t("clipboard.refuse.writeFailed"), "error");
      return;
    }

    // ⚠ `ERASE`'s own filter, not the raw selection: entities on a locked layer
    // are never erased even if somehow selected (§6.1).
    const erasable = sel.ids.filter((id) => {
      const e = ctx.drawing.get(id);
      return e ? ctx.drawing.selectable(e) : false;
    });
    if (!erasable.length || !ctx.erase(erasable)) return;
    ctx.drawing.clearSelection();
    ctx.echo(tPlural("clipboard.echo.cut", erasable.length));

    // ⚠ Said only when it actually happened. See the header: the extra objects
    // are what make a paste produce more than was cut.
    const extra = content.entities.length - erasable.length;
    if (extra > 0) ctx.echo(tPlural("clipboard.echo.cutKeptSupport", extra));
  },
};

/**
 * Read the clipboard and merge its tables into this drawing.
 *
 * ⚠⚠ **Shared by `PASTECLIP` and `PASTEBLOCK` because they differ only in what
 * they do with the ENTITIES.** Everything before that — reading, refusing prose,
 * merging layers and styles, reporting the adoptions — is one answer to "what
 * does this drawing have to learn to draw that", and a second copy would drift
 * the moment either learned about a new table kind. It is the argument
 * `extractForWblock` already won on the other side.
 */
async function takeClipboard(
  ctx: CommandContext,
): Promise<{ entities: Entity[]; adopted: readonly string[] } | null> {
  let text: string;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    ctx.echo(t("clipboard.refuse.readFailed"), "error");
    return null;
  }

  const payload = decodeClipboard(text);
  if (!payload) {
    // ⚠ Refused BY NAME, never guessed at. The system clipboard mostly holds
    // somebody's email, and a paste that tried to build entities out of prose
    // would fail somewhere far from here.
    ctx.echo(t("clipboard.refuse.notDraftContent"), "error");
    return null;
  }
  const { content } = payload;
  if (!content.entities.length) {
    ctx.echo(t("clipboard.refuse.empty"), "error");
    return null;
  }

  // §6.15: the target's definitions win, and the adoptions are reported.
  const tables = mergeTables(
    {
      layers: ctx.drawing.layers(),
      textStyles: ctx.drawing.textStyles(),
      dimStyles: ctx.drawing.dimStyles(),
      plotStyleTables: ctx.drawing.plotStyleTables(),
      blocks: ctx.drawing.blocks(),
      materials: ctx.drawing.materials(),
    },
    content,
  );

  // Definitions BEFORE entities, as `mergeImport` orders it and for the same
  // reason: an entity naming one must find it, and §3.10's pass runs the moment
  // the entities are added.
  if (tables.materials.merged.length > ctx.drawing.materials().length) {
    ctx.drawing.setMaterials(tables.materials.merged);
  }
  for (const l of tables.layers.merged) if (!ctx.drawing.layer(l.id)) ctx.drawing.addLayer(l);
  for (const st of tables.textStyles.merged) ctx.drawing.addTextStyle(st);
  for (const st of tables.dimStyles.merged) ctx.drawing.addDimStyle(st);
  for (const pl of tables.plotStyleTables.merged) {
    if (!ctx.drawing.plotStyleTable(pl.name)) ctx.drawing.addPlotStyleTable(pl);
  }
  for (const b of tables.blocks.merged) ctx.drawing.setBlock(b);

  /**
   * ⚠⚠ **Ids are re-minted ALWAYS, and the commonest paste is why.** Copy and
   * paste within ONE drawing carries ids the drawing already holds; keeping
   * them would put two objects under one handle, which §3.11 has no meaning
   * for. `cloneEntities` mints and rewires the internal references — a
   * dimension to its geometry, a hatch to its boundary, a solid to its
   * profile — which is the same job it does for COPY.
   *
   * ⚠ The first two were a CLAIM here until 2026-10-30: only a solid's
   * references were rewired, and a pasted hatched room filled the original
   * room (`rewireReferences` in transform.ts).
   */
  const entities = cloneEntities(
    content.entities.map((e) => respellReferences(e, tables)),
    () => ctx.nextId(),
  );
  return { entities, adopted: tables.adopted };
}

/** §13.2: a substitution is a loss of intent and is reported, never silent. */
function reportAdoptions(ctx: CommandContext, adopted: readonly string[]): void {
  if (!adopted.length) return;
  ctx.echo(
    tPlural("clipboard.echo.adopted", adopted.length, {
      names: adopted.join(t("amdr.list.separator")),
    }),
  );
}

/**
 * §6.15's PASTEBLOCK — the clipboard lands as a DEFINITION plus one reference.
 *
 * ⚠⚠ **It asks for a NAME, and other CAD programs do not.** They make an
 * anonymous block (`*U1`), which Draft has no concept of: §7.4 keys a definition
 * by its name and the Blocks panel, `INSERT`, `PURGE` and `BEDIT` all look one up that
 * way. Inventing a hidden name would put a row in the table that a drafter can
 * see, cannot type, and cannot purge by name. Asking is one prompt and leaves
 * everything else in the app working.
 *
 * ⚠ The base point is the INSERTION point, so the reference sits where it was
 * dropped and the definition's geometry keeps the coordinates it was copied
 * with — `BLOCK`'s own rule about re-basing later.
 */
export const pasteBlockCommand: CommandDef = {
  id: "edit.pasteblock",
  title: "Paste as Block",
  aliases: ["pasteblock"],

  async run(ctx) {
    const taken = await takeClipboard(ctx);
    if (!taken) return;

    const nameRes = await ctx.getString({
      prompt: t("clipboard.prompt.blockName"),
      // ⚠ VALIDATED rather than checked after — `BLOCK`'s shape: a name already
      // in use is a thing to say at the prompt, where the drafter can type
      // another one, not a refusal after the paste has been assembled.
      validate: (v) => {
        const name = v.trim();
        if (!name) return t("block.validate.needsName");
        return ctx.drawing.blockByName(name) ? t("block.validate.nameTaken", { name }) : null;
      },
    });
    if (nameRes.kind !== "string") return;
    const name = nameRes.value.trim();

    const at = await ctx.getPoint({ prompt: t("clipboard.prompt.insertionPoint") });
    if (at.kind !== "point") return;

    const placed = taken.entities.map((e) => translateEntity(e, at.point.x, at.point.y));
    const def: BlockDefinition = {
      id: name,
      name,
      basePoint: { x: at.point.x, y: at.point.y },
      // ⚠ GROUP MEMBERSHIP IS STRIPPED (§7.7), as `BLOCK` does: a reference is
      // ONE object, so a group inside a definition is a group nothing can pick.
      entities: placed.map((e) => ungrouped({ ...e })),
    };

    const ref: BlockRefEntity = {
      id: ctx.nextId(),
      layerId: ctx.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields(def.id, at.point),
    };

    /**
     * ⚠⚠ **ONE step, through the class `BLOCK`, `VRESTORE`, `VMERGE` and the
     * transport already share.** The definition and the reference have to arrive
     * and leave together: a direct `setBlock` would leave the row behind on
     * Ctrl+Z and the version log would never hear about it — the exact defect
     * `BLOCK` records having had.
     */
    ctx.history.execute(
      new RestoreCommand(
        ctx.drawing,
        { before: [], after: [ref] },
        { before: [], after: [tableRowOf("block", { ...def })] },
        `Paste block ${name}`,
      ),
    );
    ctx.echo(
      tPlural("clipboard.echo.pastedBlock", placed.length, { name }),
    );
    reportAdoptions(ctx, taken.adopted);
  },
};

export const pasteClipCommand: CommandDef = {
  id: "edit.pasteclip",
  title: "Paste from Clipboard",
  aliases: ["pasteclip", "paste"],

  async run(ctx) {
    // ⚠ Everything up to the entities is `PASTEBLOCK`'s too — see
    // `takeClipboard`. What the two commands differ in is what they do with
    // them, and that is all this holds now.
    const taken = await takeClipboard(ctx);
    if (!taken) return;

    const at = await ctx.getPoint({ prompt: t("clipboard.prompt.insertionPoint") });
    if (at.kind !== "point") return;

    /**
     * ⚠⚠ **By the insertion point IN THE WORLD, and committed as a COPY.** The
     * content is held relative to its plan corner at Z 0, so the insertion
     * point is the whole displacement — and it is a point ON THE CONSTRUCTION
     * PLANE: at its elevation, on its plane. Measured before
     * (fix/066-tilted-ucs-solids): the plan translate ignored both, and the
     * commit then stamped each pasted object as NEW geometry — so with ELEV 10
     * a line at Z 0 landed at 10 while one at Z 5 stayed at 5, and with the
     * UCS tilted a pasted plan line was given the tilted plane's normal and
     * moved onto it. A translation keeps every object's own plane, and the
     * current elevation and plane are not a copy's to take.
     */
    const u = ctx.drawing.ucs.current;
    const w = worldPoint(u, at.point, constructionElevation(u, at.z ?? ctx.drawing.currentElevation));
    const placed = taken.entities.map((e) => translateEntityInWorld(e, w));

    ctx.commit(placed, "Paste", "copy");
    ctx.echo(tPlural("clipboard.echo.pasted", placed.length));

    // ⚠ Only what COLLIDED, and only after the paste has landed — see
    // `reportAdoptions`. §13.2's rule: a substitution is a loss of the source's
    // intent and is reported, never silent, which is the one thing about
    // the conventional paste worth changing.
    reportAdoptions(ctx, taken.adopted);
  },
};
