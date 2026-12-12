import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";
import { normalOf, type Entity, type SolidEntity } from "../../engine/scene/entity";
import { sameNormal } from "../../engine/geometry/plane";
import { solidOnSourcePlane } from "../../engine/scene/solidOnPlane";
import { pickAtPlanePoint } from "../planeGuard";
import type { Point } from "../../engine/geometry/vec";
import { coalescedPreview } from "./prompts";
import { profileBase, profileLoop, profileRefusal } from "../../engine/scene/profile";
import { stackRefusal } from "../../engine/scene/loft";
import { toLocal } from "../../engine/scene/solid";
import { fmtLen } from "../format";

/** A picked cross-section, with the outline that was already resolved to accept it. */
interface Section {
  entity: Entity;
  loop: Point[];
}

/**
 * LOFT — a solid through a stack of cross-sections (spec.md §16.11).
 *
 * The fourth operation solid, and the one that cost the least: a §3.10 edge per
 * section, consumed sources, and a cache re-derived in the solid's own frame were
 * all there already. What is new is the CORRESPONDENCE between sections with
 * different vertex counts, and that lives in `loft.ts` with the rest of the
 * geometry.
 *
 * **Sections are picked ONE AT A TIME, in order.** §16.11 says "select
 * cross-sections in order", and a selection cannot say what order it is in — it
 * is a set, and `ALL` (§3.4) fills one in whatever order the drawing happens to
 * hold. A loft in the wrong order is not a worse loft, it is a body that passes
 * through itself, so the order has to be something the drafter STATES rather than
 * something the command infers. Picking each in turn states it — and a point
 * prompt accepts a typed coordinate, which is what keeps the command reachable
 * without a mouse for the reasons §3.4 gives.
 */
/**
 * The loft a stack of sections makes, or null when §16.11 refuses the stack.
 * ONE builder for the live preview and the commit, so the body committed is the
 * body that was shown.
 */
export function loftOf(picked: readonly Section[], solidId: string): SolidEntity | null {
  if (picked.length < 2) return null;
  if (stackRefusal(picked.map((s) => s.entity.elevation ?? 0)) || planeRefusal(picked)) return null;
  const first = picked[0];
  const baseZ = first.entity.elevation ?? 0;
  // The frame is the FIRST section's own base point, as an extrusion's is its
  // profile's: it is where the body starts, so it is what ROTATE and SCALE have
  // a reason to work about.
  const at = profileBase(first.loop);
  // Built in the sections' shared plane — their elevations are along its
  // normal — then put ON it (`solidOnPlane`). Until fix/066-extrude-tilted a
  // stack on a tilted plane was lofted upright in plan.
  return solidOnSourcePlane({
    id: solidId,
    type: "solid",
    // Appearance inherited from the first section, as an extrusion inherits its
    // profile's: the solid IS those outlines, and landing it on the active
    // layer in a different colour would be a surprise every time.
    layerId: first.entity.layerId,
    color: first.entity.color,
    linetype: first.entity.linetype,
    lineweight: first.entity.lineweight,
    elevation: baseZ,
    at,
    rotation: 0,
    primitive: {
      kind: "loft",
      sections: picked.map((s) => ({
        id: s.entity.id,
        loop: toLocal(at, 0, s.loop),
        z: (s.entity.elevation ?? 0) - baseZ,
      })),
    },
  }, first.entity);
}

/**
 * Why these sections cannot be one loft's stack, as a PLANE: they must lie on
 * parallel planes, because a section's elevation is its height along its own
 * plane's normal and the loft rises along one. Null when they do.
 *
 * ⚠ Exact, as `sameNormal` is: every section drawn on one UCS, or on parallel
 * ones, shares a canonical normal to the bit. Before fix/066-extrude-tilted
 * nothing asked, and a plan outline lofted to one on a roof read the roof's
 * in-plane coordinates and its elevation along the roof's normal as if both
 * were the plan's.
 */
export function planeRefusal(picked: readonly Section[]): string | null {
  const n = normalOf(picked[0].entity);
  return picked.every((s) => sameNormal(normalOf(s.entity), n)) ? null : t("loft.refuse.notParallel");
}

export const loftCommand: CommandDef = {
  id: "draw3d.loft",
  title: "Loft",
  aliases: ["loft"],

  async run(ctx) {
    let retain = false;
    const picked: Section[] = [];

    /** The section under a cursor, if the pick below would accept it. */
    const sectionAt = (p: Point): Section | null => {
      const found = pickAtPlanePoint(ctx, p, 0.5);
      if (!found || picked.some((s) => s.entity.id === found.id) || profileRefusal(found)) return null;
      const loop = profileLoop(found);
      return loop ? { entity: found, loop } : null;
    };
    /**
     * The loft through the sections so far PLUS the one under the cursor, live
     * (owner, 2026-09-29) — coalesced (`coalescedPreview`), since every section
     * added re-corresponds and re-tessellates the whole stack.
     */
    const live = coalescedPreview(ctx, {
      key: (stack: readonly Section[]) => stack.map((s) => s.entity.id).join("|"),
      compute: (stack: readonly Section[]) => loftOf(stack, "preview"),
    });

    try {
    for (;;) {
      const nth = picked.length + 1;
      const suffix = retain ? t("loft.use.sectionsRetained") : "";
      const res = await ctx.getPoint({
        prompt:
          picked.length < 2
            ? t("loft.prompt.section", { nth, suffix })
            : t("loft.prompt.sectionOrEnter", { nth, suffix }),
        keywords: ["Retain"],
        onPreview: (p, ghost) => {
          const next = sectionAt(p);
          const body = live.get(next ? [...picked, next] : picked);
          if (body) ghost.body(body);
        },
      });

      if (res.kind === "keyword") {
        retain = !retain;
        ctx.echo(
          retain
            ? t("loft.echo.retainOn")
            : t("loft.echo.retainOff"),
        );
        continue;
      }
      // Enter and Escape are one answer here, as they are in LINE: what has been
      // picked so far is what gets lofted, and fewer than two sections is nothing
      // at all rather than half a solid.
      if (res.kind !== "point") break;

      // The same world aperture SWEEP's path pick uses, for the same reason: a
      // typed coordinate should not have to be exact to the micron. On the
      // CONSTRUCTION PLANE, which the plan pick is not once that plane tilts
      // (`pickAtPlanePoint`; fix/066-extrude-tilted measured the miss).
      const found = pickAtPlanePoint(ctx, res.point, 0.5);
      if (!found) {
        ctx.echo(
          t("loft.refuse.noObject"),
          "error",
        );
        continue;
      }
      if (picked.some((s) => s.entity.id === found.id)) {
        ctx.echo(t("loft.refuse.alreadyInStack"), "error");
        continue;
      }
      const why = profileRefusal(found);
      if (why) {
        ctx.echo(t("profile.refuse.thatIs", { why }), "error");
        continue;
      }
      const loop = profileLoop(found);
      if (!loop) {
        ctx.echo(t("profile.refuse.outlineDegenerate"), "error");
        continue;
      }
      picked.push({ entity: found, loop });
      ctx.echo(t("loft.echo.sectionAt", { nth, elevation: fmtLen(found.elevation ?? 0) }));
    }
    } finally {
      live.stop();
    }

    // Escaping out of the first prompt is a cancel, not a failed loft — the same
    // silence every other command answers an empty selection with.
    if (!picked.length) return;

    const refusal = stackRefusal(picked.map((s) => s.entity.elevation ?? 0)) ?? planeRefusal(picked);
    if (refusal) {
      ctx.echo(t("loft.echo.nothingLofted", { reason: refusal }), "error");
      return;
    }

    const solidId = ctx.nextId();
    // The builder the live preview used (`loftOf`), so this is the body shown.
    const solid = loftOf(picked, solidId);
    if (!solid) return;

    const after: Entity[] = [solid];
    for (const s of picked) {
      // Thickness goes for the reason it does on an extruded profile: a thickened
      // outline inside the body it made is a duplicate surface, and it shades
      // through the solid.
      after.push({ ...s.entity, thickness: undefined, consumedBy: solidId });
      if (retain) after.push({ ...s.entity, id: ctx.nextId(), consumedBy: undefined });
    }

    ctx.modify(
      picked.map((s) => s.entity),
      after,
      "Loft",
    );
    ctx.echo(
      tPlural(retain ? "loft.echo.createdKept" : "loft.echo.created", picked.length),
    );
  },
};
