import { t, tPlural } from "../../i18n/t";
import { amdrDeliver, amdrWrite, pickSaveDrawing } from "../../ipc/commands";
import { serialize, amdrJson } from "../../io/amdr";
import { Drawing } from "../../engine/scene/drawing";
import { extractForWblock, type WblockContent } from "../../engine/scene/wblock";
import { mintAuthorTag, type Entity } from "../../engine/scene/entity";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandContext, CommandDef } from "../types";
import { errorText } from "../errorText";
import { exportBaseName } from "../../state/documents";

/**
 * WBLOCK (spec.md §7.8) — one of §15's twelve refusals, specified before being
 * built.
 *
 * **It writes an ordinary `.amdr`**, through the same `serialize` every SAVE
 * goes through. A second writer for "just this part" would be a second answer to
 * §13.1's format, and the first field it forgot would be one an extracted
 * drawing silently opened without.
 *
 * The extraction itself — which objects, and what they resolve through — is in
 * `engine/scene/wblock.ts`, which touches no files.
 */

/** The drawing a `WblockContent` describes, ready to serialize. */
export function drawingFrom(content: WblockContent, name: string, handles: number): Drawing {
  const out = new Drawing(`wblock:${name}`, name);
  if (content.materials?.length) out.setMaterials(content.materials);
  // Layers FIRST: everything else resolves appearance through them, and a
  // drawing with none falls back to the shipped table (§13.1), which would
  // quietly re-colour every object that arrived.
  if (content.layers.length) out.setLayers(content.layers);
  out.setTextStyles(content.textStyles);
  out.setDimStyles(content.dimStyles);
  out.setPlotStyleTables(content.plotStyleTables);
  out.setBlocks(content.blocks);
  out.addMany(content.entities);
  // ⚠ The ACTIVE layer is NOT set here, and a mutation run is why. `setLayers`
  // already re-points it when the current one is missing — "a file that opens
  // naming a layer it does not have" cannot happen — so the line that did it
  // was dead code, the third of that shape this project has found. The rule
  // lives in one place; this is the note that stops it being re-added.
  // Ids are stable and unchanged (`plan.md` §3.11), so the watermark has to come
  // across too — a written file whose sequence restarted would mint an id that
  // an object in it already has the moment anything is drawn.
  out.restoreHandles(handles);
  /**
   * ⚠⚠ **A WRITTEN PART IS A NEW DOCUMENT AND NEEDS ITS OWN SCOPE.** Without this
   * the file carries no `author` — `drawingFrom` never sets one, so `serialize`
   * omits the field — and `deserialize` falls back to inferring the tag FROM THE
   * IDS, which are the parent's. Measured: a drawing tagged `miwa1jln` with ids
   * `-1` and `-2`, written with WBLOCK and reopened, came back scoped to
   * `miwa1jln` with the same watermark and minted `miwa1jln-3` — **the id its
   * parent was about to mint.** Two documents, one scope, colliding ordinals:
   * §18.2's defect, reached through the export door.
   *
   * ⚠ **The entities keep the ids they arrived with**, which is `plan.md` §3.11
   * and is why the tag has to be stored rather than inferred: the ids are evidence
   * about where these objects came FROM, and the stored tag is who this drawing is.
   * The two disagree here on purpose, and `deserialize` prefers the stored one.
   */
  out.setAuthorTag(mintAuthorTag());
  return out;
}

/** Write it, and say what happened either way. */
async function write(
  ctx: CommandContext,
  content: WblockContent,
  defaultName: string,
  what: string,
): Promise<void> {
  // The FILE IS CHOSEN LAST (§7.8): every question before it is cheap to
  // abandon, and the picker is the commit.
  const path = await pickSaveDrawing(defaultName);
  if (!path) {
    ctx.echo(t("wblock.echo.cancelled"));
    return;
  }
  // ⚠ §7.8's one refusal that matters. Everything else this command can get
  // wrong costs a file nobody wanted; this would cost the drawing.
  if (ctx.drawing.filePath && path === ctx.drawing.filePath) {
    ctx.echo(
      t("wblock.refuse.sameFile", { path }),
      "error",
    );
    return;
  }

  const name = path.replace(/^.*[/\\]/, "").replace(/\.amdr$/i, "") || "block";
  const out = drawingFrom(content, name, ctx.drawing.handleWatermark);
  try {
    // The drawing's own units travel with it (§8.1, §7.8) — they travel with
    // every other drawing, and an extracted one cannot be the exception.
    await amdrWrite(path, amdrJson(serialize(out, useSettingsStore.getState().units)));
    // ⚠ In a browser the new file leaves the tab here — written through the
    // handle the save picker gave (W3), else downloaded (W2); nothing on the desktop.
    await amdrDeliver(path);
  } catch (err) {
    ctx.echo(t("wblock.refuse.failed", { error: errorText(err) }), "error");
    return;
  }

  const n = content.entities.length;
  const extras = [
    content.blocks.length ? tPlural("count.blockDefinitions", content.blocks.length) : "",
    content.layers.length ? tPlural("count.layers", content.layers.length) : "",
  ].filter(Boolean);
  ctx.echo(
    t(extras.length ? "wblock.echo.writtenWith" : "wblock.echo.written", {
      what,
      path,
      objects: tPlural("count.objects", n),
      extras: extras.join(" and "),
    }),
  );
}

export const wblockCommand: CommandDef = {
  id: "block.wblock",
  title: "Write Block",
  aliases: ["wblock", "w"],

  async run(ctx) {
    // Source first, with a default, in the shape DIMSTYLE already uses. §7.8
    // offers two, and the third that other CAD programs offer is SAVEAS plus PURGE.
    const source = await ctx.getString({
      prompt: t("wblock.prompt.what", { fallback: "Selection" }),
      keywords: ["Selection", "Block"],
      defaultValue: "Selection",
      validate: () => t("wblock.validate.what"),
    });
    if (source.kind === "cancelled") return;
    const which = source.kind === "keyword" ? source.keyword : source.value;

    if (which === "Block") return writeBlock(ctx);

    const sel = await ctx.getSelection({
      prompt: t("wblock.prompt.selectObjects"),
      useExisting: true,
    });
    if (sel.kind === "cancelled" || !sel.ids.length) return;

    const base = await ctx.getPoint({
      prompt: t("wblock.prompt.basePoint"),
      onPreview: (p, ghost) => ghost.marker(p),
    });
    if (base.kind !== "point") return;

    const roots = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);
    if (!roots.length) return;

    const content = extractForWblock(ctx.drawing, roots, base.point);
    // The closure may have brought geometry the drafter did not select — an
    // array's sources, a solid's profile — and §7.8 says it travels. Saying so
    // is what keeps the object count in the message from reading as a bug.
    const extra = content.entities.length - roots.length;
    if (extra > 0) {
      ctx.echo(
        tPlural("wblock.echo.extraCame", extra),
      );
    }
    // Never the source drawing's own name: the default a drafter accepts without
    // reading must not be the one that overwrites what they are extracting from.
    await write(ctx, content, `${exportBaseName(ctx.drawing)}-block.amdr`, "Selection");
  },
};

/** WBLOCK ▸ Block — a definition, written about its own base point (§7.8). */
async function writeBlock(ctx: CommandContext): Promise<void> {
  const defs = ctx.drawing.blocks();
  if (!defs.length) {
    ctx.echo(t("wblock.refuse.noDefinitions"), "error");
    return;
  }
  const res = await ctx.getString({
    prompt: t("wblock.prompt.blockName", { first: defs[0].name }),
    defaultValue: defs[0].name,
    validate: (v) =>
      ctx.drawing.blockByName(v.trim()) ? null : t("wblock.validate.noBlock", { name: v.trim() }),
  });
  if (res.kind !== "string") return;
  const def = ctx.drawing.blockByName(res.value.trim())!;

  // ⚠ Its geometry is extracted as ENTITIES, not as a nested reference: a file
  // whose whole content was one insertion of a definition of itself would nest a
  // level deeper every time it was brought back in.
  //
  // Written about the definition's OWN base point (§7.8) — it already has the
  // answer, and asking again would be a chance to give a different one.
  //
  // The roots are the definition's entities THEMSELVES, which is why
  // `requiredEntities` takes entities rather than ids: a definition's geometry
  // is in the block table, and an id-keyed walk would find none of it.
  const content = extractForWblock(ctx.drawing, def.entities, def.basePoint);
  await write(ctx, content, `${def.name}.amdr`, `Block "${def.name}"`);
}
