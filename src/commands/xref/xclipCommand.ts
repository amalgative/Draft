import { t, tPlural } from "../../i18n/t";
import type { BlockRefEntity, Entity, UnderlayEntity } from "../../engine/scene/entity";
import { unplacePagePoint } from "../../engine/scene/underlay";
import { isUsableLoop } from "../../engine/scene/xclip";
import { refMatrix } from "../../engine/scene/blockGeometry";
import { invert } from "../../engine/geometry/mat";
import { applyToPoint } from "../../engine/geometry/mat";
import type { Point } from "../../engine/geometry/vec";
import type { CommandContext, CommandDef } from "../types";
import { noteTiltedPlane } from "../planeGuard";

/**
 * XCLIP — §7.5's clipping boundary, and §7.5b's (spec.md §7.5, §7.5b).
 *
 * "A polygonal clipping boundary limits what part of the reference is shown."
 * That sentence specifies New; ON, OFf and Delete are what make it reversible,
 * and a boundary that can only be created is the trap `SEVERWARN` records — a
 * state entered in passing that nothing can leave.
 *
 * **It takes ordinary BLOCKS as well as references**, which §7.5 does not say
 * and which costs nothing: the clip lives on the `blockref` entity, so refusing
 * a §7.4 block would be code written to produce a refusal. The conventional
 * XCLIP takes both for the same reason. Said out loud rather than shipped as a
 * surprise.
 *
 * **No Invert.** Other CAD programs offer showing the OUTSIDE of the boundary instead;
 * §7.5 says "limits what part of the reference is shown" and stops there.
 * Inverting is a second behaviour, not a spelling of this one.
 *
 * ⚠⚠ **It also clips §7.5b's UNDERLAY, as a BRANCH rather than as a second
 * command**, and there are three reasons, of which the structural one is the
 * strongest:
 *
 * - **`XClip` is already the same type.** A block reference stores its boundary
 *   in DEFINITION coordinates and an underlay stores it in PAGE coordinates, and
 *   those are the same relationship — local space that the object's own
 *   placement maps to the world. Only the conversion differs, so only the
 *   conversion branches.
 * - **§7.5b: "a drafter who has learned one should not have to learn the
 *   other."** That argument applies harder to a verb than to a ribbon panel.
 * - **The conventional `CLIP` already dispatches on the selected object** — xrefs,
 *   images, underlays and viewports all go through one command — and `clip` is
 *   already an alias here. A separate `UNDERLAYCLIP` would be Draft inventing a
 *   name for something the convention it follows had already unified.
 *
 * ⚠ **The dispatch is shared; the WORDING is not.** A drafter who picks an
 * underlay must not be answered with a sentence about block references, so the
 * refusal names both and the echo counts in the noun that fits what was actually
 * clipped.
 */

/** What this command can act on. See the note above on why these are one case. */
type Clippable = BlockRefEntity | UnderlayEntity;

/**
 * Turn a world-space pick into the LOCAL coordinates this object stores a clip in.
 *
 * ⚠ The one place the two kinds differ, and it is a coordinate conversion rather
 * than a behaviour: definition space for a reference, page space for an
 * underlay. Both return null for a degenerate placement rather than a boundary
 * silently landing at the origin.
 */
function toLocalSpace(e: Clippable, ctx: CommandContext, world: Point[]): Point[] | null {
  if (e.type === "underlay") {
    // §7.5b's placement divides by `scale`. Zero cannot be produced by any
    // command, and a hand-edited file can still hold one — the same argument
    // the reference case makes just below, which is why both refuse rather than
    // one refusing and one returning infinities.
    if (!(Math.abs(e.scale) > 0)) return null;
    return world.map((p) => unplacePagePoint(e, p));
  }
  const back = invert(refMatrix(e, ctx.drawing.block(e.definitionId)));
  // Null only for a zero-scale reference, which INSERT refuses to create — but
  // a hand-edited file can hold one, and a clip silently landing at the origin
  // would be worse than a refusal.
  if (!back) return null;
  return world.map((p) => applyToPoint(back, p));
}

/** Ask for a rectangle by two corners, or a polygon until Enter. */
async function pickBoundary(ctx: CommandContext, rectangular: boolean): Promise<Point[] | null> {
  if (rectangular) {
    const a = await ctx.getPoint({ prompt: t("xclip.prompt.firstCorner") });
    if (a.kind !== "point") return null;
    const b = await ctx.getPoint({
      prompt: t("xclip.prompt.oppositeCorner"),
      basePoint: a.point,
      onPreview: (p, ghost) =>
        ghost.polyline([
          a.point,
          { x: p.x, y: a.point.y },
          p,
          { x: a.point.x, y: p.y },
          a.point,
        ]),
    });
    if (b.kind !== "point") return null;
    return [
      a.point,
      { x: b.point.x, y: a.point.y },
      b.point,
      { x: a.point.x, y: b.point.y },
    ];
  }

  const loop: Point[] = [];
  for (;;) {
    const res = await ctx.getPoint({
      // The count is in the prompt because a polygon needs three and a drafter
      // two points in has no other way to know how far they are from a boundary
      // that will be accepted.
      //
      // ⚠ **It said "or press Enter to close" and that was a LIE**, found by
      // reading the line in the app. `getPoint` has no default here, so
      // `session.submit` falls through an empty Enter to `cancel()` — which
      // would have thrown away the boundary the drafter had just drawn, at the
      // exact moment they thought they were finishing it. `Done` is the only
      // thing that closes it, and the session appends the keyword itself.
      prompt:
        loop.length < 3
          ? t("xclip.prompt.boundaryPointNeeded", { count: loop.length })
          : t("xclip.prompt.boundaryPointMore", { count: loop.length }),
      keywords: loop.length >= 3 ? ["Done"] : undefined,
      basePoint: loop.length ? loop[loop.length - 1] : null,
      onPreview: (p, ghost) => {
        if (loop.length) ghost.polyline([...loop, p, loop[0]]);
      },
    });
    if (res.kind === "cancelled") return null;
    if (res.kind === "keyword") return loop;
    loop.push(res.point);
  }
}

/** Every selected object this command can act on — §7.5's and §7.5b's alike. */
function clippablesIn(ctx: CommandContext, ids: readonly string[]): Clippable[] {
  return ids
    .map((id) => ctx.drawing.get(id))
    .filter(
      (e): e is Clippable => e !== undefined && (e.type === "blockref" || e.type === "underlay"),
    );
}

/**
 * How many, in the noun that fits what was actually clipped.
 *
 * ⚠ **Three nouns rather than one neutral word**, and it is not decoration:
 * "2 references" was correct before underlays existed and stays correct, and
 * calling an underlay a reference would be wrong in English and worse in French,
 * where the two are not even the same gender. A MIXED selection is a real case —
 * a drafter rubber-bands a region holding both — and "objects" is the only
 * honest word for it.
 */
function clippedCount(items: readonly Clippable[]): string {
  const refs = items.filter((e) => e.type === "blockref").length;
  if (refs === items.length) return tPlural("xclip.count.references", items.length);
  if (refs === 0) return tPlural("xclip.count.underlays", items.length);
  return tPlural("xclip.count.objects", items.length);
}

/**
 * ⚠ A `…Message(` helper because `echoInventory` reads the FIRST TOKEN of a
 * `ctx.echo(...)` call: a three-way choice written inline reads as English to
 * that detector and would pin this file to the inventory while being fully
 * keyed. Same reason `planeGuard` grew two.
 */
function xclipModeMessage(choice: string, items: readonly Clippable[]): string {
  // ⚠ `{objects}` rather than `{count}`, on `xclip.echo.clipped`'s model three
  // lines down — the noun has to vary with WHAT was clipped now that two kinds
  // can be, and three nouns times three verbs would have been eighteen keys for
  // a sentence that already knew how to take a phrase.
  const objects = clippedCount(items);
  if (choice === "Delete") return t("xclip.echo.removed", { objects });
  return t(choice === "ON" ? "xclip.echo.on" : "xclip.echo.off", { objects });
}

export const xclipCommand: CommandDef = {
  id: "xref.xclip",
  title: "Xclip",
  aliases: ["xclip", "clip"],

  async run(ctx) {
    noteTiltedPlane(ctx, "plane.thing.clippingBoundary");

    const sel = await ctx.getSelection({
      prompt: t("xclip.prompt.selectReference"),
      useExisting: true,
    });
    if (sel.kind === "cancelled") return;
    const targets = clippablesIn(ctx, sel.ids);
    if (!targets.length) {
      // Named rather than silent: selecting a line and running XCLIP is an
      // ordinary mistake, and "nothing happened" teaches that the command is
      // broken.
      ctx.echo(t("xclip.refuse.notAReference"), "error");
      return;
    }

    /**
     * ⚠ **The question is only asked when there is something to ask about**,
     * and driving is what settled that. The first version always asked, so a
     * reference with no boundary yet was offered `Draw a clipping boundary
     * <New>, or [New]:` — a menu of one item that is also the default, where
     * pressing Enter and typing the only option do the same thing. A prompt
     * that cannot be answered wrongly is not a prompt; it is a keystroke.
     *
     * With a boundary already there, all four are real choices and the question
     * earns itself. That difference is also the only thing on screen that says
     * a reference HAS a boundary while its clipping is switched off, which is
     * why the two prompts are worth keeping distinct rather than merging.
     */
    const anyClipped = targets.some((r) => r.clip !== undefined);
    let choice = "New";
    if (anyClipped) {
      const what = await ctx.getString({
        prompt: t("xclip.prompt.mode"),
        keywords: ["New", "ON", "OFf", "Delete"],
        defaultValue: "New",
      });
      if (what.kind === "cancelled") return;
      choice = what.kind === "keyword" ? what.keyword : "New";
    }

    if (choice !== "New") {
      const after = targets.map((r) => {
        if (choice === "Delete") {
          const { clip: _dropped, ...rest } = r;
          return rest as Entity;
        }
        return r.clip
          ? ({ ...r, clip: { ...r.clip, enabled: choice === "ON" } } as Entity)
          : (r as Entity);
      });
      ctx.modify(targets, after, `Xclip ${choice}`);
      ctx.echo(xclipModeMessage(choice, targets));
      return;
    }

    const shape = await ctx.getString({
      prompt: t("xclip.prompt.shape"),
      keywords: ["Rectangular", "Polygonal"],
      defaultValue: "Rectangular",
    });
    if (shape.kind === "cancelled") return;
    const rectangular = !(shape.kind === "keyword" && shape.keyword === "Polygonal");

    const world = await pickBoundary(ctx, rectangular);
    if (!world) return;
    if (!isUsableLoop(world)) {
      ctx.echo(t("xclip.refuse.tooFewPoints"), "error");
      return;
    }

    const after: Entity[] = [];
    const done: Clippable[] = [];
    for (const r of targets) {
      // Converted PER REFERENCE, not once: two references to the same
      // definition sit at different places, so one world boundary is a
      // different local boundary for each of them — and a drafter who picked a
      // rectangle round both means the rectangle they drew.
      const local = toLocalSpace(r, ctx, world);
      if (!local) {
        ctx.echo(t("xclip.refuse.zeroScale", { id: r.id }), "error");
        continue;
      }
      done.push(r);
      after.push({ ...r, clip: { loop: local, enabled: true } });
    }
    if (!after.length) return;
    // ⚠⚠ `done`, not `targets.slice(0, after.length)` — fixed in its own commit,
    // and the comment is here because this is the line that has to stay right.
    // `after` skips whatever refused, so slicing the BEFORE list by its LENGTH
    // paired the two by position; `ModifyEntitiesCommand.swap` then removes
    // anything in `before` that `after` does not mention by id, so a refusal in
    // the MIDDLE of a selection ERASED that object from the drawing.
    ctx.modify(done, after, "Xclip");
    ctx.echo(
      t("xclip.echo.clipped", {
        objects: clippedCount(done),
        points: tPlural("xclip.count.points", world.length),
      }),
    );
  },
};
