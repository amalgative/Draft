import { DEFAULT_APPEARANCE, type Entity, type HatchEntity } from "../../engine/scene/entity";
import { hatchLoops, makeHatchFields } from "../../engine/scene/hatch";
import { loopOf, orderLoops } from "../../engine/hatch/boundary";
import type { Loop } from "../../engine/hatch/clip";
import type { Point } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";
import { noteTiltedPlane } from "../planeGuard";
import { t } from "../../i18n/t";

/**
 * MASK (spec.md §7.6a) — a closed region filled with the BACKGROUND, hiding
 * what is under it rather than adding ink.
 *
 * ⚠ **The command is `MASK` and `WIPEOUT` is its alias** (decided 2026-09-02).
 * The conventional name describes its IMPLEMENTATION — a wipeout there is an image
 * entity carrying no image — and Draft's is not that, so `WIPEOUT` would be
 * naming a mechanism this program does not have. §0.1's familiarity rule is
 * served by the alias, which is what aliases are for.
 *
 * ⚠⚠ **The machinery all shipped before this command did.** `mask?: true` on
 * the hatch, the renderer's fill-with-the-background, the plot's paper-not-ink
 * fill and §13.1b's monochrome exemption have existed since 2026-08-13, and the
 * only thing that ever wrote the field was DXF IMPORT. Draft could read a mask
 * out of someone else's file, render it, plot it and export it, and had no way
 * to make one. This file is the missing door, not the missing feature.
 *
 * ⚠ **It is a KIND OF HATCH**, so everything below is §7.6's boundary search
 * with the pattern questions deleted — a mask has no pattern, no scale and no
 * angle to ask about. Sharing the search is the point: "what region did I click
 * in" must not have two answers that can drift apart.
 */
export const maskCommand: CommandDef = {
  id: "annotate.mask",
  title: "Mask",
  aliases: ["mask", "wipeout"],

  async run(ctx) {
    noteTiltedPlane(ctx, "plane.thing.mask");

    const first = await ctx.getPoint({
      prompt: t("mask.prompt.internalPoint"),
      keywords: ["Select"],
    });
    if (first.kind === "cancelled") return;

    // Both halves produce the same thing — an ordered list of loops, outer
    // first — so everything past this point is shared, exactly as in HATCH.
    let loops: readonly Loop[];
    let boundaryIds: string[];
    let pickPoint: Point | undefined;

    if (first.kind === "point") {
      const found = ctx.drawing.regionAt(first.point);
      if ("refusal" in found) {
        ctx.echo(found.refusal, "error");
        return;
      }
      loops = found.loops;
      pickPoint = first.point;
      boundaryIds = ctx.drawing.regionSources(found.loops);
    } else {
      const sel = await ctx.getSelection({
        prompt: t("mask.prompt.selectBoundary"),
        useExisting: true,
      });
      if (sel.kind === "cancelled" || !sel.ids.length) return;

      const chosen = sel.ids
        .map((id) => ctx.drawing.get(id))
        .filter((e): e is Entity => e !== undefined);
      const usable = chosen.filter((e) => loopOf(e) !== null);
      if (!usable.length) {
        // Naming the requirement rather than just failing: an open polyline
        // looks closed on screen when its ends overlap.
        ctx.echo(t("mask.refuse.noClosedBoundary"), "error");
        return;
      }
      loops = orderLoops(usable.map((e) => loopOf(e)!));
      boundaryIds = usable.map((e) => e.id);
    }

    /**
     * ⚠⚠ **THE OUTER LOOP ONLY — a mask has no islands** (§7.6a).
     *
     * ⚠ Through `hatchLoops` rather than a `slice` here, because this is NOT
     * the only place a mask's loops are decided: `Drawing.rederivePickHatch`
     * re-runs §7.6's search on every associativity pass. Slicing only here gave
     * a mask that was right until something near it moved and then silently
     * grew holes — see that function's own note.
     */
    const outer = hatchLoops(loops, true);
    if (!outer.length || outer[0].length < 3) {
      ctx.echo(t("mask.refuse.noClosedBoundary"), "error");
      return;
    }

    const mask: HatchEntity = {
      id: ctx.nextId(),
      layerId: ctx.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields(boundaryIds, outer, { mask: true }),
      ...(pickPoint ? { pickPoint } : {}),
    };
    ctx.commit([mask], "Mask");

    /**
     * ⚠ **It says to bring it to the front, because a mask is DEFINED by being
     * on top** (§7.6a) and a freshly committed one is merely newest. A drafter
     * who masks a region already covered by a later object sees nothing happen,
     * and "nothing happened" is the least actionable result a command has.
     */
    // The command NAME goes through a parameter rather than into the string.
    // A translator who rendered it would be naming a command the parser
    // refuses — the failure "Répondez Oui ou Non" already caused once.
    ctx.echo(t("mask.echo.masked", { command: "BRINGTOFRONT" }));
  },
};
