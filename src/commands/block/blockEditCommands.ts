import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";
import { newDocument, documents, setActiveDocument, closeDocument, returnTo } from "../../state/documents";
import { bus } from "../../ipc/bus";
import {
  blocksToMerge,
  layersToMerge,
  liftConstraintsForEditing,
  liftForEditing,
  seedBlocks,
  seedLayers,
  whyNotEditable,
} from "../../engine/scene/blockEdit";
import {
  blockEditFor,
  blockEditHostFor,
  commitBlockEdit,
  forgetBlockEdit,
  openEditOf,
  registerBlockEdit,
} from "./blockEditSession";

/**
 * `BEDIT` and `BCLOSE` — `spec.md` §7.4a's block editor.
 *
 * ⚠⚠ **A definition opens in ITS OWN TAB, as a document — by ruling.** The
 * alternative was §16.11's in-place SOURCE EDIT gesture, and it was rejected on
 * a specific cost rather than taste: §7.4 keeps a definition's geometry OFF the
 * drawing's entity table on purpose, so editing in place would mean injecting it
 * into the host and then excluding it from save, plot, selection, snapping and
 * every sweep — where missing one corrupts a drawing months later. A separate
 * document cannot have that failure, because nothing temporary ever enters the
 * host's table.
 *
 * ⚠ **This is also the redefinition surface `BLOCK` has been refusing.**
 * `blockCommands.ts` turns away a name already in use with *"redefining an
 * existing block is not supported yet"*, and its comment says the operation is
 * legitimate but "the surface for it is not built". This is that surface.
 */

/**
 * The definition a surface has already chosen — §3.4's noun-verb rule.
 *
 * ⚠ Same shape as `preselectBlock` for INSERT, and for its reason: the Blocks
 * panel has already answered "which block?", so asking again at the prompt would
 * be a second answer to a question the drafter has given. CONSUMED on read, so a
 * preselection made for a click cannot fire on some unrelated later BEDIT.
 */
let preselectedName: string | null = null;

export function preselectBlockToEdit(name: string): void {
  preselectedName = name;
}

function takePreselectedName(): string | null {
  const n = preselectedName;
  preselectedName = null;
  return n;
}

export const blockEditCommand: CommandDef = {
  id: "block.edit",
  title: "Edit Block",
  aliases: ["bedit", "blockedit"],

  async run(ctx) {
    const defs = ctx.drawing.blocks();
    if (!defs.length) {
      ctx.echo(t("bedit.refuse.noDefinitions"), "error");
      return;
    }

    // ⚠ The preselection is taken BEFORE the prompt and always consumed, even
    // when the command goes on to refuse — a name left in the slot would open
    // the wrong block the next time BEDIT was typed.
    const chosen = takePreselectedName();
    const preDef = chosen ? ctx.drawing.blockByName(chosen) : undefined;
    if (preDef) {
      const why = whyNotEditable(preDef);
      if (why) {
        ctx.echo(why, "error");
        return;
      }
    }

    const nameRes = preDef
      ? ({ kind: "string", value: preDef.name } as const)
      : await ctx.getString({
      prompt: t("bedit.prompt.name"),
      validate: (v) => {
        const d = ctx.drawing.blockByName(v.trim());
        if (!d) return t("bedit.validate.noSuchName", { name: v.trim() });
        // ⚠ Refused at the PROMPT, so the drafter fixes it in place rather than
        // getting a tab that immediately says no.
        return whyNotEditable(d);
      },
    });
    if (nameRes.kind !== "string") return;
    const def = ctx.drawing.blockByName(nameRes.value.trim());
    if (!def) return;

    /**
     * ⚠⚠ **One tab per definition.** Two tabs editing one block would each write
     * the whole geometry back on close, so the one closed SECOND would silently
     * discard the other's work — a lost-update with no warning and no undo
     * across documents.
     */
    const already = openEditOf(def.id);
    if (already) {
      setActiveDocument(already);
      ctx.echo(t("bedit.refuse.alreadyOpen", { name: def.name }));
      return;
    }

    /**
     * ⚠⚠ **§7.4a's NESTED case.** `BEDIT` inside a block edit is not refused,
     * and the Blocks panel lists the seeded table, so opening the inner block
     * from within the outer one is two clicks. It must be hosted by the REAL
     * drawing — see `blockEditHostFor` for what hosting it against the tab
     * silently lost.
     */
    const { host, rootId } = blockEditHostFor(ctx.drawing, def.id);

    /**
     * ⚠ Opened from the HOST's copy, not the tab's. The tab's was taken when it
     * opened and the host's definition may have moved on since — a stale lift
     * would be written back over the newer one on close.
     */
    const source = host.block(def.id) ?? def;

    /**
     * ⚠ A COMPONENT's tab says `[graph]`, because that is what the drafter
     * opened and what the tab shows. The question asked was why clicking the
     * Widget node graph gave BEDIT — the mechanism was right and every
     * word around it said BLOCK, which is the half of a component that is not
     * what they clicked on.
     *
     * ⛔ Named at creation, so the tab takes no `DrawingN` (DRIVE 10-19); it
     * used to be renamed after the lift, having used up a number. ⚠ And set
     * again below, because a shell's factory may not forward the name.
     */
    const tabName = `${source.name} [${source.graph ? "graph" : "block"}]`;
    const doc = newDocument(tabName);
    if (!doc) {
      ctx.echo(t("bedit.refuse.needsWindow"), "error");
      return;
    }

    // ⚠ LAYERS FIRST. Entities carry a `layerId`, and geometry added before its
    // layer exists resolves against nothing and draws with default appearance.
    doc.drawing.setLayers(seedLayers(host.layers()));
    /**
     * ⚠ Plus anything the tab this was opened FROM has made and not merged out
     * yet. A layer created inside the outer edit joins the drawing only when
     * that tab closes, so seeding from the host alone would hide it from an
     * inner edit opened first — and the drafter cannot draw on a layer the tab
     * does not list.
     */
    for (const l of layersToMerge(host.layers(), ctx.drawing.layers())) doc.drawing.addLayer(l);
    // ⚠⚠ BLOCKS TOO. A definition may contain references to other definitions,
    // and a `blockref` resolves through the drawing's block table — geometry
    // alone leaves a nested block drawing NOTHING.
    for (const b of seedBlocks(host.blocks())) doc.drawing.setBlock(b);
    // ⚠ And the definitions made inside the parent edit, for the same reason as
    // the layers above.
    for (const b of blocksToMerge(host.blocks(), ctx.drawing.blocks())) {
      if (b.id !== source.id) doc.drawing.setBlock(b);
    }
    for (const e of liftForEditing(source)) doc.drawing.add(e);
    if (source.constraints?.length) doc.drawing.setConstraints(liftConstraintsForEditing(source));
    /**
     * §17.6's COMPONENT graph, opened for editing.
     *
     * ⚠⚠ A component's ENTITIES are only what its graph made at the DEFAULT
     * parameters — the fallback a reader that has never heard of §17.6 draws.
     * Editing those alone would let a drafter change something almost nothing
     * reads, and leave the graph that actually decides the geometry untouchable.
     * The graph is what this tab is for when the definition has one.
     */
    if (source.graph) doc.drawing.setNodeGraph(source.graph);
    doc.drawing.name = tabName;
    // ⚠ The lift counts as no change: a tab that opened already dirty would put
    // an unsaved-changes prompt in front of somebody who has done nothing.
    doc.drawing.markSaved();

    /**
     * §17.6: a COMPONENT opens showing its GRAPH, not its geometry.
     *
     * ⚠⚠ Its entities are only the fallback its graph made at the default
     * parameters, so a tab that opened on those would show the drafter the one
     * thing they cannot usefully change — and leave the graph that decides the
     * geometry looking absent. The pane mode is what the tab is FOR.
     *
     * ⚠ Emitted rather than set: which mode a pane shows is the shell's, and
     * `pane:mode` is the same door `3D` and the corner button already use. A
     * pane not yet mounted simply misses it, which is why this is after the
     * document exists.
     */
    if (source.graph) bus.emit("pane:mode", { documentId: doc.drawing.id, mode: "graph" });

    registerBlockEdit(doc.drawing.id, {
      host,
      edit: doc.drawing,
      rootId,
      blockId: source.id,
      blockName: source.name,
      // ⚠ Its own clone of what the tab started from, so the write-back can tell
      // the drafter's edit from a stale copy — `BlockEditLink.lifted`.
      lifted: liftForEditing(source),
    });
    /**
     * ⛔ Closing the tab — `BCLOSE`, its ✕, anything — comes BACK HERE, to the
     * drawing BEDIT was typed in (DRIVE ND1: the ✕ landed on the neighbouring tab).
     * The drawing it was typed in, not `host`: a nested edit opened from an outer
     * edit tab returns to that tab, which is where the drafter was.
     */
    returnTo(doc.drawing.id, ctx.drawing.id);
    setActiveDocument(doc.drawing.id);
    ctx.echo(tPlural("bedit.echo.opened", source.entities.length, { name: source.name }));
  },
};

export const blockCloseCommand: CommandDef = {
  id: "block.close",
  title: "Save and Close Block",
  aliases: ["bclose", "blockclose"],

  async run(ctx) {
    const link = blockEditFor(ctx.drawing.id);
    if (!link) {
      ctx.echo(t("bclose.refuse.notABlockEdit"), "error");
      return;
    }
    const result = commitBlockEdit(ctx.drawing.id, ctx.drawing);
    if (!result) return;
    ctx.echo(result.said, result.ok ? undefined : "error");
    for (const n of result.notes ?? []) ctx.echo(n.text, n.kind);
    // ⚠ The tab stays open on a refusal — the geometry that caused it is still
    // in front of the drafter, which is the only place it can be fixed.
    if (!result.ok) return;
    /**
     * ⚠⚠ **Marked saved BEFORE the link is forgotten, or the tab will not go.**
     * `forgetBlockEdit` runs first so the shell's `beforeClose` hook no longer
     * recognises this document as a block edit — and it then falls through to
     * the UNSAVED-CHANGES guard, which sees an edit document full of the
     * drafter's new geometry and refuses. `BCLOSE` said "Saved" and the tab
     * stayed open, with a refusal underneath contradicting it.
     *
     * ⚠ `markSaved` rather than authorising a discard: it is TRUE. The commit
     * above succeeded — a refusal returns before this line — so the edit's
     * content is in the host and this document has nothing left to lose.
     */
    ctx.drawing.markSaved();
    forgetBlockEdit(ctx.drawing.id);
    closeDocument(ctx.drawing.id);
  },
};

/**
 * Save a block edit because its TAB is closing — `spec.md` §7.4a's third
 * constraint.
 *
 * ⚠⚠ **Without this the ✕ is a trap.** `BCLOSE` alone would mean the command
 * saves and the close button discards, which are the same gesture to a drafter
 * and opposite outcomes. Returns false to VETO the close.
 */
export function saveBlockEditOnClose(
  drawingId: string,
  echo: (text: string, kind?: "info" | "error") => void,
): boolean {
  const doc = documents().find((d) => d.drawing.id === drawingId);
  if (!doc) return true;
  const result = commitBlockEdit(drawingId, doc.drawing);
  if (!result) return true;
  echo(result.said, result.ok ? undefined : "error");
  // ⚠ The ✕ says what `BCLOSE` says — a tab closed by the button loses a
  // parameter's instance values exactly as one closed by the command does.
  for (const n of result.notes ?? []) echo(n.text, n.kind);
  if (!result.ok) return false;
  forgetBlockEdit(drawingId);
  return true;
}

/** Discard edits in a `BEDIT` tab and close it without writing back to the host drawing. */
export function discardBlockEdit(editDrawingId: string): boolean {
  if (!blockEditFor(editDrawingId)) return false;
  const doc = documents().find((d) => d.drawing.id === editDrawingId);
  doc?.drawing.markSaved();
  forgetBlockEdit(editDrawingId);
  closeDocument(editDrawingId);
  return true;
}

export const blockEditCommands = [blockEditCommand, blockCloseCommand];
