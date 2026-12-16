import type { CommandContext, CommandDef } from "../types";
import type { Entity } from "../../engine/scene/entity";
import type { SolidEntity } from "../../engine/scene/entity";
import { filletSolidMesh, type FilletRefusal } from "../../engine/scene/fillet";
import { bevelSolidMesh } from "../../engine/scene/meshBevel";
import { setSubobjectSelection, subobjectSelection } from "../../engine/render3d/subobjectSelection";
// ⚠ Named for where it was written: it is the plan of ANY cached-mesh body,
// derived from the mesh in its own local frame.
import { chamferPlan as localPlan } from "../../engine/scene/chamfer";
import { filletLimit } from "../../engine/geometry/filletLimit";
import { t } from "../../i18n/t";
import { solidKindName } from "./solidKindName";
import { coalescedPreview } from "./prompts";

/**
 * FILLET on a solid — spec.md §16.13.
 *
 * ⚠⚠ **THE REFUSALS ARE THIS COMMAND'S MAIN OUTPUT, NOT ITS ERROR PATH**, and
 * the geometry kernel says so about itself in as many words:
 *
 * > *"This is the tier most likely to be mis-sold. It demos beautifully on a box
 * > and refuses on exactly the bodies people want to fillet. Ship it only if the
 * > refusal is honest and visible in the UI, and never describe it as 'fillet'
 * > without qualification."*
 * >
 * > *"The refusal being honest is this file's whole responsibility. The refusal
 * > being VISIBLE is Draft's, and it is not something this package can check."*
 *
 *
 * ⚠⚠⚠ **AND THAT WARNING CAME TRUE, in the one way its own guard could not see.**
 * The kernel learned `wedge` and `pyramid` on 2026-09-07 and this sentence said
 * five for nine days. `filletKindsAgree.test.ts` stayed green and was RIGHT to:
 * it compares this comment against `toKernelSolid`, and `toKernelSolid` had not
 * changed either. **Both sides of what it checks sat on Draft's side of the seam
 * that moved.** `engine/scene/filletKernelReach.test.ts` is the guard that reads
 * the KERNEL's own type and fails when it can fillet a kind Draft cannot hand
 * it — which is the check that would have spoken on the 7th.
 *
 * `SolidPrimitive` has 15 kinds and 7 of them round: box, cylinder, cone,
 * wedge, pyramid, revolution and a straight extrusion. **The other eight decline
 * BY NAME** — sphere and torus, which have no edge to round and never will,
 * sweep and loft, and the four that are results rather than authored shapes:
 * boolean, fillet, chamfer and imported. A radius that will not fit declines
 * WITH THE NUMBER THAT WOULD.
 *
 * ⚠⚠ **Both figures are DERIVED, and the sentence names what does NOT work on
 * purpose** (`filletKindsAgree.test.ts`). It used to read *"five of Draft's
 * twelve solid kinds"*: the five would rot silently the moment the kernel
 * learned one more — **whoever fixes a kind has no reason to read this comment**
 * — and the twelve was unverifiable, being fourteen minus `boolean` and
 * `fillet`, a reading the sentence never stated. *A count answers a question,
 * and that one did not say which.*

 *
 * ⚠ A list of the GAP shrinks as the gap closes, so a stale version says
 * something visibly false rather than something quietly incomplete. The test
 * fails either way; the inversion decides how the failure reads.
 */

/** Every refusal, turned into a sentence a drafter can act on. */
function say(ctx: CommandContext, r: FilletRefusal): void {
  switch (r.key) {
    case "filletSolid.refuse.notPrimitive":
    case "filletSolid.refuse.unknownKind":
    case "filletSolid.refuse.hasNoEdge":
      // ⚠ The drafter's word for the kind, never its id (`solidKindName`).
      ctx.echo(t(r.key, { kind: solidKindName(r.kind) }), "error");
      return;
    case "filletSolid.refuse.radiusTooLarge":
      // ⚠ Both numbers, because Draft computes the limit rather than asking the
      // kernel, and being able to state it is the entire reason for owning that
      // calculation. "The kernel said no" is not something anyone can act on.
      ctx.echo(t(r.key, { asked: r.asked, limit: r.limit }), "error");
      return;
    case "filletSolid.refuse.radiusDoesNotFit":
      // ⚠ Only the asked radius: where Draft computed no limit there is no
      // second number to state, and this once said "NaN" in its place.
      ctx.echo(t(r.key, { asked: r.asked }), "error");
      return;
    default:
      ctx.echo(t(r.key), "error");
  }
}

export const filletSolidCommand: CommandDef = {
  id: "draw3d.fillet",
  title: "Fillet solid",
  aliases: ["filletsolid", "fillet3d"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("filletSolid.prompt.selectSolid"),
      // §4.1's noun-verb: a solid already selected is the one to fillet. More
      // than one is refused below with the reason, as a picked set is.
      useExisting: true,
    });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const picked = sel.ids.map((id) => ctx.drawing.get(id)).filter(Boolean) as Entity[];
    const solids = picked.filter((e) => e.type === "solid") as SolidEntity[];
    // ⚠ One at a time, deliberately. A fillet consumes its source, so a
    // multi-select would silently produce N bodies from N sources with one
    // radius — and the radius that fits the smallest is rarely the one wanted
    // on the largest. §16.13 offers no all-at-once form.
    if (solids.length !== 1) {
      ctx.echo(t("filletSolid.refuse.needsOne"), "error");
      return;
    }
    const source = solids[0]!;

    const subSel = subobjectSelection();
    const selectedEdge =
      subSel && subSel.entity === source.id && subSel.kind === "edge" ? subSel : null;

    /**
     * ⚠⚠ The limit is computed BEFORE the prompt so the drafter is stopped at
     * the keyboard rather than after committing. A command that accepts a value
     * and then refuses it has made the drafter do the work twice, and §16.13's
     * whole argument for Draft owning this calculation is that the answer can be
     * given at the moment it is needed.
     */
    const limit = filletLimit(source.primitive);
    const max = limit.kind === "limit" ? limit.max : null;

    /**
     * The rounded body a radius makes — the kernel run, and the entity around
     * it. ONE builder for the live preview and the commit, so the solid a
     * drafter commits is the one they were shown (owner, 2026-09-29).
     */
    const buildPoly = (radius: number, id: string) => {
      const bevel = bevelSolidMesh(source, {
        mode: "fillet",
        distance: radius,
        segments: 6,
        ...(selectedEdge
          ? { edgeIndices: [selectedEdge.index], tolerance: selectedEdge.tolerance }
          : {}),
      });
      if (!bevel.ok) {
        const refusal: FilletRefusal =
          bevel.reason === "distanceNotPositive"
            ? { key: "filletSolid.refuse.radiusNotPositive" }
            : bevel.reason === "tooLarge"
              ? { key: "filletSolid.refuse.radiusDoesNotFit", asked: radius }
              : { key: "filletSolid.refuse.isMesh" };
        return { ok: false as const, outcome: { ok: false as const, refusal } };
      }
      const { consumedBy: _consumed, hidden: _hidden, ...rest } = source;
      const result: SolidEntity = {
        ...rest,
        id,
        rotation: 0,
        tilt: undefined,
        at: { ...source.at },
        primitive: {
          kind: "fillet",
          sourceId: source.id,
          radius,
          mesh: bevel.mesh,
          plan: bevel.plan,
        },
      };
      return {
        ok: true as const,
        outcome: {
          ok: true as const,
          mesh: bevel.mesh,
          volume: bevel.volume,
          area: bevel.area,
          withinTolerance: true,
        },
        result,
      };
    };

    const build = (radius: number, id: string) => {
      if (selectedEdge) return buildPoly(radius, id);

      const outcome = filletSolidMesh(source.primitive, radius);
      if (!outcome.ok) {
        if (
          outcome.refusal.key === "filletSolid.refuse.notPrimitive" ||
          outcome.refusal.key === "filletSolid.refuse.isMesh"
        ) {
          const poly = buildPoly(radius, id);
          if (poly.ok || poly.outcome.refusal.key === "filletSolid.refuse.radiusDoesNotFit") {
            return poly;
          }
        }
        return { ok: false as const, outcome };
      }
      /**
       * ⚠⚠ **The SOURCE's fields, spread, as CHAMFER's result takes them** —
       * this IS that body, rounded: its layer, appearance, elevation, rotation
       * and TILT with it. It was built field by field until 2026-10-03, and the
       * list had no `tilt`: a tilted box filleted came back standing upright.
       * A spread cannot forget a field nobody listed; the two it must NOT carry
       * are taken out by name.
       */
      const { consumedBy: _consumed, hidden: _hidden, ...rest } = source;
      const result: SolidEntity = {
        ...rest,
        id,
        at: { ...source.at },
        primitive: {
          kind: "fillet",
          sourceId: source.id,
          radius,
          // In the source's own LOCAL frame (`fromKernelFrame`), so the
          // entity's `at`, `rotation`, `elevation` and `tilt` place it.
          mesh: outcome.mesh,
          /**
           * ⚠ The silhouette, computed here because rounding an edge CHANGES it —
           * that is the visible point of the operation, so the source's outline is
           * not reusable.
           *
           * ⚠⚠ **LOCAL and UNROTATED**: `solidFootprint` turns a cached plan by
           * the entity's `rotation` itself. This was derived from the WORLD faces
           * (already turned) minus the base point, so a rotated fillet's plan was
           * turned TWICE — a box at 90° drew its outline at 180°.
           */
          plan: localPlan(outcome.mesh),
        },
      };
      return { ok: true as const, outcome, result };
    };
    // ⚠ A KERNEL RUN per radius, so the preview is coalesced (`coalescedPreview`):
    // off the pointer event, newest radius only, the last good body on screen
    // while the next computes.
    const fits = (v: number) => v > 0 && (max === null || v <= max);
    const live = coalescedPreview(ctx, {
      key: (v: number) => String(v),
      compute: (v: number) => build(v, "preview"),
    });

    let r;
    try {
      r = await ctx.getDistance({
        prompt: t("filletSolid.prompt.radius"),
        basePoint: source.at,
        validate: (v) => {
          if (!(v > 0)) return t("filletSolid.refuse.radiusNotPositive");
          if (max !== null && v > max) {
            return t("filletSolid.refuse.radiusTooLarge", { asked: v, limit: max });
          }
          return null;
        },
        onPreview: (d, _p, ghost) => {
          ghost.circle(source.at, d);
          if (!fits(d)) return;
          const made = live.get(d);
          if (made?.ok) ghost.body(made.result);
        },
      });
    } finally {
      live.stop();
    }
    if (r.kind !== "distance") return;

    // The previewed body when the preview had caught up with this radius — the
    // same object — else the same builder run now.
    const made = live.settle(r.value);
    if (!made.ok) {
      say(ctx, made.outcome.refusal);
      return;
    }
    const outcome = made.outcome;
    const solidId = ctx.nextId();
    const result: SolidEntity = { ...made.result, id: solidId };

    // Consumed, not erased — so the fillet can be regenerated from it, exactly
    // as a boolean's operands are kept for its recompute.
    ctx.modify([source], [result, { ...source, consumedBy: solidId }], "Fillet");
    if (selectedEdge) setSubobjectSelection(null);
    ctx.echo(t("filletSolid.echo.done", { radius: r.value }));
    /**
     * ⚠⚠ **§13.2: an approximation is REPORTED.** The kernel meshes to a
     * tolerance Draft asks for, and it can fall short — its segment count
     * stops at a cap and its revolve path gives up after a fixed number of
     * passes. Until 2026-09-04 it returned a bare mesh, so falling short and
     * succeeding were the same answer at this call site.
     *
     * ⚠ A note beside the result, NOT a refusal. The body is drawable and
     * correct to look at; what is unverified is the bound on how far its
     * facets sit from the true surface. Refusing would throw away a solid
     * the drafter asked for over a claim about precision they may not need.
     */
    if (!outcome.withinTolerance) ctx.echo(t("filletSolid.echo.approximate"));
  },
};
