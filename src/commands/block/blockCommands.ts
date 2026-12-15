import { t, tPlural } from "../../i18n/t";
import {
  DEFAULT_APPEARANCE,
  type BlockRefEntity,
  type Entity,
} from "../../engine/scene/entity";
import {
  attributeDefsOf,
  makeBlockRefFields,
  nestingDepth,
  type BlockDefinition,
  type BlockDefinitionId,
} from "../../engine/scene/block";
import type { Drawing } from "../../engine/scene/drawing";
import { openEditOf } from "./blockEditSession";
import { PurgeBlockCommand } from "../../engine/commands/blockCommands";
import type { History } from "../../engine/commands/history";
import { ungrouped } from "../../engine/scene/group";
import {
  withAttributeValue,
  flattenBlockRef,
  refMatrix,
  transformEntityParts,
} from "../../engine/scene/blockGeometry";
import type { CommandContext, CommandDef } from "../types";
import { noteTiltedPlane } from "../planeGuard";
import { RestoreCommand } from "../../engine/commands/restoreCommand";
import { tableRowOf } from "../../engine/version/versionLog";
import { rewireReferences } from "../../engine/geometry/transform";
import { askAttributes } from "./attributeCommands";
import { askParameters } from "./componentCommands";
import { alignmentAt } from "../../engine/scene/blockAlign";
import type { Point } from "../../engine/geometry/vec";
import { pickTolerance } from "../pickTolerance";
import { componentContents } from "../../engine/scene/component";
import { constraintsForEntities } from "../../engine/scene/componentConstraints";
import { redeclareParameters } from "../../engine/scene/componentRedeclare";
import { blocked, needsBlockDefinition } from "../availability";
import { ghostEntities } from "../ghost";
import { angleFromUcs } from "../../engine/scene/ucs";

/**
 * BLOCK, INSERT and EXPLODE (spec.md §7.4).
 *
 * The distinction the commands exist to keep straight: BLOCK creates a
 * DEFINITION and consumes the selected geometry; INSERT creates a REFERENCE, and
 * places no geometry at all. A drawing with four hundred identical door symbols
 * holds the door once.
 */

/** Never committed — only ever used to shape a preview. */
const PREVIEW_ID = "preview";

export const blockCommand: CommandDef = {
  id: "block.define",
  title: "Block",
  aliases: ["block", "b", "bmake"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("block.prompt.selectObjects"),
      useExisting: true,
    });
    if (sel.kind === "cancelled" || !sel.ids.length) return;

    const entities = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);
    if (!entities.length) return;

    const nameRes = await ctx.getString({
      prompt: t("block.prompt.name"),
      validate: (v) => {
        const name = v.trim();
        if (!name) return t("block.validate.needsName");
        // Redefining IS a legitimate operation — it updates every reference at
        // once, which is most of why blocks exist — but it must be deliberate
        // rather than a silent overwrite, and the surface for it is not built
        // yet (spec.md §7.4). Refusing beats quietly replacing geometry that
        // hundreds of references depend on.
        if (ctx.drawing.blockByName(name)) {
          return t("block.validate.nameTaken", { name });
        }
        return null;
      },
    });
    if (nameRes.kind !== "string") return;
    const name = nameRes.value.trim();

    const base = await ctx.getPoint({
      prompt: t("block.prompt.basePoint"),
      onPreview: (p, ghost) => ghost.marker(p),
    });
    if (base.kind !== "point") return;

    // The definition's geometry keeps its own coordinates and the base point is
    // stored alongside, rather than the geometry being shifted to the origin.
    // That way a definition can be re-based later without moving every reference
    // to it.
    const baseDef: BlockDefinition = {
      id: name,
      name,
      basePoint: base.point,
      // ⚠ GROUP MEMBERSHIP IS STRIPPED (spec.md §7.7). A reference is ONE
      // object, so a group inside a definition is a group nothing can pick —
      // and every EXPLODE of it would deal out copies claiming to be in a group
      // whose other members are in somebody else's insertion.
      entities: entities.map((e) => ungrouped({ ...e })),
    };
    const internalConstraints = constraintsForEntities(baseDef.entities, ctx.drawing.constraints());
    const def: BlockDefinition = internalConstraints.length
      ? redeclareParameters({ ...baseDef, constraints: internalConstraints }, undefined, internalConstraints)
      : baseDef;

    /**
     * ⚠ **Checked before anything is executed**, then undone, because the
     * self-containment rule lives in `setBlock` and `setBlocks` — the whole-table
     * setter the step below writes through — does not repeat it. Asking first is
     * cheaper than half-applying and rolling back.
     */
    const before = ctx.drawing.blocks().map((b) => ({ ...b }));
    const wouldNest = !ctx.drawing.setBlock(def);
    if (wouldNest) {
      ctx.echo(t("block.refuse.selfContaining"), "error");
      return;
    }
    // Put the table back as it was; the command below writes it properly.
    ctx.drawing.setBlocks(before);

    // The selection is REPLACED by a reference to what it just became — the
    // geometry is now in the definition, and leaving the originals behind would
    // draw everything twice.
    const ref: BlockRefEntity = {
      id: ctx.nextId(),
      layerId: ctx.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields(def.id, base.point),
    };

    /**
     * ⚠⚠ **ONE step, and it was TWO.** The definition went in through
     * `drawing.setBlock` — a direct write, outside the history engine — and only the
     * entity swap was undoable. So Ctrl+Z brought the geometry back and left the
     * definition behind, and the version log never heard about it at all: `VDIFF`
     * could not see a new block and `VRESTORE` could not take one away.
     *
     * ⚠ The SAME class `VRESTORE`, `VMERGE` and the transport use. All four do the
     * identical thing — write these entities and these table rows as one undoable,
     * recorded step — and a fifth copy would drift the moment any of them learned
     * about another table kind.
     */
    ctx.history.execute(
      new RestoreCommand(
        ctx.drawing,
        { before: entities, after: [ref] },
        /**
         * ⚠ **No prior row, because there can never be one.** The name prompt
         * REFUSES a name already in use — redefining a block updates every
         * reference at once and §7.4 wants that deliberate, so the surface is not
         * built. A `before` row computed here would be dead code dressed as a
         * guard; when redefinition arrives, this is where the old definition goes.
         */
        { before: [], after: [tableRowOf("block", { ...def })] },
        "Block",
      ),
    );
    ctx.echo(tPlural("block.echo.defined", entities.length, { name }));
  },
};

/**
 * A block chosen somewhere other than INSERT's own prompt (spec.md §7.4, §11.4).
 *
 * **The same shape §3.4's noun-verb selection takes**, and for the same reason:
 * a drafter who has already said WHICH thing should not be asked again. The
 * Blocks panel clicking a row is that gesture — the block is chosen, the
 * insertion point is not, and only a command can ask for a point.
 *
 * **Consumed on read**, like §6.8's snap override. A preselection that outlived
 * the command it was made for would fire on some unrelated later INSERT, and
 * nothing on screen would explain why the wrong symbol appeared.
 */
let preselected: BlockDefinitionId | null = null;

export function preselectBlock(id: BlockDefinitionId): void {
  preselected = id;
}

function takePreselected(): BlockDefinitionId | null {
  const id = preselected;
  preselected = null;
  return id;
}

/**
 * Delete an unused block definition — the shared body (spec.md §7.4).
 *
 * Exported because the Blocks panel deletes by clicking and this is the one
 * path, the same arrangement `restoreNamedView` makes for §16.4. Returns a
 * REASON or null, so both callers report the same sentence.
 *
 * **A definition still in use is REFUSED**, which is the engine's own rule: an
 * orphaned reference would draw nothing with no way to say why.
 */
export function purgeBlock(
  drawing: Drawing,
  id: BlockDefinitionId,
  history: History,
): string | null {
  const def = drawing.block(id);
  if (!def) return t("block.refuse.noSuchDefinition");
  /**
   * ⚠⚠ **A definition OPEN FOR EDITING cannot be purged** (§7.4a). The Blocks
   * panel's ✕ is enabled on anything unreferenced, and a block being edited in
   * another tab is usually unreferenced — so a click here threw away work in
   * flight, and the drafter only learned of it when they closed that tab and
   * were told there was nothing left to save it to. Refused at the near end
   * instead, while the edit still exists.
   */
  const openTab = openEditOf(id);
  if (openTab) {
    return t("block.refuse.openForEditing", { name: def.name });
  }
  const used = drawing.blockUsage().get(id) ?? 0;
  if (used > 0) {
    return tPlural("block.refuse.inUse", used, { name: def.name });
  }
  /**
   * ⚠⚠ **Through the undo stack, because the refusal above GOES STALE.** It asks
   * whether anything references the definition now; erase the last insertion,
   * purge, then Ctrl+Z and the reference returns to a drawing that no longer has
   * what it names — the orphan `deleteBlock`'s own comment exists to prevent.
   * Undoable, the purge undoes with it. Deleting a LAYER has always worked this
   * way; definitions were the outlier.
   */
  history.execute(new PurgeBlockCommand(drawing, id));
  return null;
}

/** The definitions nothing references, which are the ones PURGE can take. */
export function unusedBlocks(drawing: Drawing): BlockDefinition[] {
  const usage = drawing.blockUsage();
  return drawing.blocks().filter((b) => (usage.get(b.id) ?? 0) === 0);
}

/**
 * PURGE — delete block definitions nothing references (spec.md §7.4).
 *
 * **`deleteBlock` existed, was tested, and no command reached it.** The fifth
 * time this project has found a mechanism built and unreachable; a drafter could
 * make a block they did not want and had no way to remove it.
 *
 * **Blocks only, for now.** The conventional PURGE also takes layers, linetypes and
 * text styles; those have their own managers here and their own deletion rules,
 * and a PURGE that silently covered one kind and not the others would be worse
 * than one that says which kind it is.
 */
export const purgeCommand: CommandDef = {
  id: "block.purge",
  title: "Purge",
  aliases: ["purge", "pu"],

  unavailable: (s) =>
    unusedBlocks(s.drawing).length
      ? null
      : t("block.refuse.nothingToPurge"),

  async run(ctx) {
    if (blocked(purgeCommand, ctx)) return;
    const unused = unusedBlocks(ctx.drawing);

    // The NAMES are data, not keywords, and the session appends `[All]` of its
    // own — so writing them in the prompt put two bracket groups side by side
    // that meant different things. Listed in an echo instead, which is how HATCH
    // offers its patterns.
    ctx.echo(t("block.echo.unusedList", { names: unused.map((b) => b.name).join(", ") }));
    const which = await ctx.getString({
      prompt: t("block.prompt.purgeWhich"),
      keywords: ["All"],
      validate: (v) =>
        unused.some((b) => b.name.toLowerCase() === v.trim().toLowerCase())
          ? null
          : t("block.validate.noUnusedBlock"),
    });
    if (which.kind === "cancelled") return;

    if (which.kind === "keyword") {
      // Snapshotted first: deleting walks the same table this reads.
      const names = unused.map((b) => b.name);
      for (const b of unused) purgeBlock(ctx.drawing, b.id, ctx.history);
      ctx.echo(tPlural("block.echo.purgedAll", names.length, { names: names.join(", ") }));
      return;
    }
    if (which.kind !== "string") return;

    const def = ctx.drawing.blockByName(which.value)!;
    const why = purgeBlock(ctx.drawing, def.id, ctx.history);
    // ⚠ `purgeBlock` MUTATES — it purges. Renaming it `…Message` to satisfy the
    // echo detector would lie about it, exactly as `commands/layout` refused to
    // rename `setSpace`. The file stays listed and that is the honest answer.
    ctx.echo(why ?? t("block.echo.purgedOne", { name: def.name }), why ? "error" : "info");
  },
};

export const insertCommand: CommandDef = {
  id: "block.insert",
  title: "Insert",
  aliases: ["insert", "i", "ddinsert"],

  unavailable: needsBlockDefinition,

  async run(ctx) {
    noteTiltedPlane(ctx, "plane.thing.blockReference");
    if (blocked(insertCommand, ctx)) return;
    const blocks = ctx.drawing.blocks();

    // Already chosen? Then do not ask again — §3.4's noun-verb rule, applied to
    // the block rather than the selection. It is ECHOED, because a drafter who
    // clicked a row and then looks at the command line has to be able to see
    // which one they clicked.
    const chosen = takePreselected();
    const preset = chosen ? ctx.drawing.block(chosen) : undefined;
    let def: BlockDefinition;
    if (preset) {
      def = preset;
      ctx.echo(t("block.echo.inserting", { name: def.name }));
    } else {
      ctx.echo(t("block.echo.blockList", { names: blocks.map((b) => b.name).join(", ") }));
      const nameRes = await ctx.getString({
        prompt: t("block.prompt.insertName", { default: blocks[0].name }),
        defaultValue: blocks[0].name,
        validate: (v) => (ctx.drawing.blockByName(v) ? null : t("block.validate.noSuchName", { name: v.trim() })),
      });
      if (nameRes.kind !== "string") return;
      def = ctx.drawing.blockByName(nameRes.value)!;
    }

    let scale = 1;
    // ⚠ 0 IN THE UCS (§16.3: the UCS is "the rotation reference for blocks
    // placed while it is current"), as a typed 0 at `Rotate` is. An in-plane 0
    // put an unturned block along world East on a turned UCS
    // (fix/066-ucs-commands).
    let rotation = angleFromUcs(ctx.drawing.ucs.current, 0);

    /**
     * §7.4's ALIGNMENT, resolved at the point the drafter is hovering over.
     *
     * ⚠⚠ **Applied in the PREVIEW as well as at the commit**, and that is the
     * whole of the feature rather than a refinement of it: the symbol turning as
     * it slides along a wall is what tells a drafter it is going to land square.
     * A block that aligned only once committed would look broken until it was
     * already placed.
     *
     * ⚠ It does not override a rotation the drafter TYPED. `Rotate` is an
     * explicit answer to the same question, and a symbol that snapped back to
     * the wall after being turned by hand would make that keyword unusable.
     */
    let turnedByHand = false;
    const aligned = (p: Point): number => {
      if (!def.aligns || turnedByHand) return rotation;
      return alignmentAt(ctx.drawing.modelSpace().all(), p, pickTolerance(ctx)) ?? rotation;
    };

    for (;;) {
      const at = await ctx.getPoint({
        prompt: t("block.prompt.insertPoint"),
        keywords: ["Scale", "Rotate"],
        onPreview: (p, ghost) => {
          const preview: BlockRefEntity = {
            id: PREVIEW_ID,
            layerId: ctx.drawing.activeLayer,
            ...DEFAULT_APPEARANCE,
            ...makeBlockRefFields(def.id, p, { rotation: aligned(p), scale }),
          };
          // The whole symbol previews, transformed — placement is a judgement
          // about how it sits against what is already drawn, and a marker at the
          // insertion point cannot answer that.
          // ⚠⚠ Through the PREVIEW seam, not `flatten`: a block holding a
          // table, a dimension or text previewed as the GAPS between them,
          // because `flatten` answers what TRIM may cut rather than what the
          // symbol looks like. The tessellation is still the entity module's
          // own, so a previewed arc bends exactly as the committed one will.
          const parts = flattenBlockRef(preview, (id) => ctx.drawing.block(id));
          ghostEntities(ghost, parts, ctx.drawing, 0.05);
        },
      });

      if (at.kind === "cancelled") return;

      if (at.kind === "keyword") {
        if (at.keyword === "Scale") {
          const s = await ctx.getValue({
            prompt: t("block.prompt.scale", { current: scale }),
            defaultValue: scale,
            validate: (v) =>
              v > 0 ? null : t("block.validate.scalePositive"),
          });
          if (s.kind === "value") scale = s.value;
        } else {
          const r = await ctx.getAngle({
            prompt: t("block.prompt.rotation"),
            measures: "direction",
            basePoint: { x: 0, y: 0 },
            defaultValue: rotation,
          });
          if (r.kind === "angle") {
            rotation = r.radians;
            // §7.4: an explicit answer wins over the alignment, permanently for
            // this insertion — see `aligned` above.
            turnedByHand = true;
          }
        }
        continue;
      }

      // §7.4's ATTRIBUTES, asked AFTER the point and before the commit — which is
      // the order that matters: the drafter has placed the symbol and can see what
      // they are naming, and a cancel at a value prompt leaves no half-labelled
      // reference behind.
      const asked = attributeDefsOf(def);
      const attributes = asked.length ? await askAttributes(ctx, asked, undefined, "insert") : {};
      if (!attributes) return;

      // §17.6's PARAMETERS, in the same place and for the same reason as the
      // attributes above: the drafter has placed the symbol and can see what
      // they are dimensioning, and a cancel here leaves no half-set reference.
      // ⚠ AFTER the attributes rather than before, so the two together read as
      // one pass down the definition's declared things — what it is called,
      // then how big it is — and a drafter who cancels has answered fewer
      // questions rather than the wrong ones.
      const params = Object.keys(def.params ?? {}).length
        ? await askParameters(ctx, def, {})
        : {};
      if (!params) return;

      const ref: BlockRefEntity = {
        id: ctx.nextId(),
        layerId: ctx.drawing.activeLayer,
        ...DEFAULT_APPEARANCE,
        ...makeBlockRefFields(def.id, at.point, {
          rotation: aligned(at.point),
          scale,
          attributes,
          params,
        }),
      };
      ctx.commit([ref], "Insert");
      const depth = nestingDepth(def.id, (id) => ctx.drawing.block(id));
      // ⚠ The CONSTANT tags are not counted, and this line said `asked.length`
      // until §7.4's modes existed. It was right then — every declared tag was
      // asked — and modes made it a lie the moment one of them was fixed: a
      // definition with a constant tag and one prompt reported "2 attribute(s)
      // set" over a single question. Found by driving it.
      const set = asked.filter((a) => a.mode !== "constant").length;
      // ⚠⚠ Two INDEPENDENT optional clauses, so four sentences — the comma and
      // the parentheses are punctuation and belong to the language, which is
      // what `xref.describe.*` had to be rebuilt for.
      ctx.echo(
        set
          ? tPlural(depth ? "block.echo.insertedNestedSet" : "block.echo.insertedSet", set, {
              name: def.name,
              scale,
              depth,
            })
          : t(depth ? "block.echo.insertedNested" : "block.echo.inserted", {
              name: def.name,
              scale,
              depth,
            }),
      );
      return;
    }
  },
};

/**
 * EXPLODE (spec.md §7.4): replace a reference with a decoupled, world-space copy
 * of the definition's geometry.
 *
 * One level per invocation. A nested reference explodes to the references it
 * contains, not straight to lines — which is what lets a drafter take apart a
 * hierarchy a layer at a time instead of all at once, and matches what other
 * CAD programs do.
 */
export const explodeCommand: CommandDef = {
  id: "block.explode",
  title: "Explode",
  aliases: ["explode", "x"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("block.prompt.selectToExplode"), useExisting: true });
    if (sel.kind === "cancelled" || !sel.ids.length) return;

    const before: Entity[] = [];
    const after: Entity[] = [];
    let skipped = 0;
    let lost = 0;

    for (const id of sel.ids) {
      const e = ctx.drawing.get(id);
      if (!e) continue;
      if (e.type !== "blockref") {
        skipped++;
        continue;
      }
      const { parts, lostBoundaries } = explodeOneLevel(e, ctx);
      lost += lostBoundaries;
      if (!parts.length) {
        skipped++;
        continue;
      }
      before.push(e);
      after.push(...parts);
    }

    if (!before.length) {
      ctx.echo(t("block.refuse.nothingExplodable"), skipped ? "error" : "info");
      return;
    }
    ctx.modify(before, after, "Explode");
    ctx.echo(
      // ⚠ Each count in its OWN plural — the key's follows the blocks alone,
      // and "exploded into 1 objects" was the result (0.6.4 drive test).
      tPlural(skipped ? "block.echo.explodedSkipped" : "block.echo.exploded", before.length, {
        objects: tPlural("count.objects", after.length),
        skipped: tPlural("block.count.skipped", skipped),
      }),
    );
    // ⚠ Said, because it changes what the hatch will DO: it no longer grows with
    // its room. Silent, it would be found the first time a wall moved.
    if (lost) ctx.echo(tPlural("block.echo.hatchBoundaryLost", lost));
  },
};

/**
 * One level down: the definition's entities, placed in world coordinates.
 *
 * A nested reference comes out as a REFERENCE, transformed — not expanded — which
 * is what makes EXPLODE take a hierarchy apart a layer at a time.
 */
function explodeOneLevel(
  ref: BlockRefEntity,
  ctx: CommandContext,
): { parts: Entity[]; lostBoundaries: number } {
  const def = ctx.drawing.block(ref.definitionId);
  if (!def) return { parts: [], lostBoundaries: 0 };

  const m = refMatrix(ref, def);
  // Fresh ids: these are new, independent entities — that is what "decoupled"
  // means, and reusing the definition's ids would make two explosions of the same
  // block collide in the entity table.
  // §7.4's attribute values travel with the explosion: what a reference SAID is
  // what its decoupled copy says, through the same substitution the drawing walk
  // uses. Without it a room tag exploded reverts to the definition's default, which
  // is a silent data loss on the one operation whose whole promise is that nothing
  // changes but the coupling.
  // ⚠ An INVISIBLE attribute (§7.4) is dropped rather than exploded, and that is
  // the substitution's answer rather than a decision here: EXPLODE produces "a
  // decoupled copy of the definition's GEOMETRY", and an attribute that draws
  // nothing in the reference is not geometry the drafter can see. Keeping it
  // would put invisible text loose in the drawing, where nothing would explain
  // the empty pickable box.
  // ⚠⚠ §17.6: a COMPONENT explodes to what THIS instance draws, not to its
  // definition's defaults. `def.entities` is the geometry the graph made at the
  // defaults, so a component retuned to 42" would have exploded at 36" — and
  // this operation's whole promise, three paragraphs up, is that nothing changes
  // but the coupling.
  /**
   * ⚠⚠ **The definition's ids, mapped to the parts' new ones**, so an exploded
   * hatch follows the exploded walls and an exploded dimension measures the
   * exploded line (`rewireReferences`). Until 2026-10-30 they kept the
   * DEFINITION's ids — names that in the drawing mean nothing, or something
   * else entirely. A child that came out as SEVERAL parts has no one id to stand
   * for it, so it is left out of the map and whatever named it lets go.
   */
  const remap = new Map<string, string>();
  const parts = componentContents(def, ref).flatMap((child) => {
      const drawn = withAttributeValue(child, ref);
      if (!drawn) return [];
      /**
       * ⚠⚠ **The `generatedBy` stamp is STRIPPED.** §17.3 puts it on everything a
       * graph authors and §17.4 refuses to edit anything carrying it — so an
       * exploded component would have produced geometry the drafter could see,
       * select and not touch. "Decoupled" has to mean decoupled from the graph
       * as well as from the definition; a copy that is still refused is not one.
       */
      const { generatedBy: _generated, ...loose } = drawn;
      /**
       * ⚠ PARTS, not a part: under a non-uniform scale a polyline's arc spans
       * come out as elliptical arcs beside its straight runs, and a nested
       * reference a shear leaves no placement for comes out as what it draws
       * (`transformEntityParts`). Each gets its own id — they are separate
       * entities now, which is what decoupled means.
       *
       * ⚠ The layer is the part's OWN, layer 0 included: §7.4's layer-0 rule is
       * a rule about DRAWING a reference, and an exploded part is no longer in
       * one. The conventional EXPLODE does the same, which is why the walk's rewrite
       * of the layer is not shared here.
       */
      const placed = transformEntityParts(loose as Entity, m, (id) => ctx.drawing.block(id)).map((part) => ({
        ...part,
        id: ctx.nextId(),
      }));
      if (placed.length === 1) remap.set(child.id, placed[0]!.id);
      return placed;
    });
  let lostBoundaries = 0;
  const rewired = parts.map((part) => {
    const { entity, lost } = rewireReferences(part, remap);
    if (lost) lostBoundaries++;
    return entity;
  });
  return { parts: rewired, lostBoundaries };
}
