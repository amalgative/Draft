import { t, tPlural } from "../../i18n/t";
import type { CommandDef, CommandContext } from "../types";
import type { Entity, SolidEntity } from "../../engine/scene/entity";
import type { Point } from "../../engine/geometry/vec";
import { profileLoop, profileRefusal } from "../../engine/scene/profile";
import { sectionOf } from "../../engine/scene/revolve";
import { solidOnSourcePlane } from "../../engine/scene/solidOnPlane";
import { angleFromUcs, fromUcs } from "../../engine/scene/ucs";

/** The axis a revolve turns about: a point in the drawing plane, and a bearing. */
interface Axis {
  origin: Point;
  rotation: number;
}

/**
 * Ask for the axis (spec.md §16.11: "two points, an **Object**, or **X/Y/Z**").
 *
 * Z is offered and REFUSED rather than left out of the list. A 2D profile lies in
 * the XY plane, so turning it about Z sweeps it within its own plane and produces
 * a flat washer, not a solid — and a drafter who cannot find Z among the options
 * has to guess whether it is unimplemented or impossible.
 */
async function getAxis(
  ctx: CommandContext,
  onRetain: () => boolean,
  /**
   * The solids an axis WOULD make, for the live preview while the second point
   * is being placed — built by `revolutionOf`, the function the commit uses.
   */
  bodies: (axis: Axis) => readonly Entity[] = () => [],
): Promise<Axis | null> {
  let first = await ctx.getPoint({
    prompt: t("revolve.prompt.axisStart"),
    keywords: ["X", "Y", "Z", "Retain"],
  });
  // Offered at the FIRST prompt, which is the only one a drafter reaches before
  // committing — the second is already inside an axis they are halfway through
  // giving. Looped rather than handled once, so Retain can be toggled back off.
  while (first.kind === "keyword" && first.keyword === "Retain") {
    const on = onRetain();
    ctx.echo(
      on
        ? t("profile.echo.retainOn")
        : t("profile.echo.retainOff"),
    );
    first = await ctx.getPoint({
      prompt: t(on ? "revolve.prompt.axisStartRetained" : "revolve.prompt.axisStart"),
      keywords: ["X", "Y", "Z", "Retain"],
    });
  }
  if (first.kind === "keyword") {
    if (first.keyword === "Z") {
      ctx.echo(
        t("revolve.refuse.inPlane"),
        "error",
      );
      return null;
    }
    // The current UCS's own X or Y axis, through its origin, as the conventional X/Y
    // are — in the construction plane's coordinates, which is what an axis
    // typed as two points is in. ⚠ This said "the world axis" and built the
    // PLANE's derived axis through the plane's origin instead: on a UCS turned
    // 30° in plan, or moved, REVOLVE X turned about a line the drafter's frame
    // does not have (measured, fix/066-extrude-tilted). On the World UCS the
    // two are the same line.
    const u = ctx.drawing.ucs.current;
    return {
      origin: fromUcs(u, { x: 0, y: 0 }),
      rotation: angleFromUcs(u, first.keyword === "X" ? 0 : Math.PI / 2),
    };
  }
  if (first.kind !== "point") return null;

  const second = await ctx.getPoint({
    prompt: t("revolve.prompt.axisEnd"),
    basePoint: first.point,
    onPreview: (p, ghost) => {
      ghost.line(first.point, p);
      const dx = p.x - first.point.x;
      const dy = p.y - first.point.y;
      if (Math.hypot(dx, dy) < 1e-9) return;
      for (const e of bodies({ origin: first.point, rotation: Math.atan2(dy, dx) })) ghost.body(e);
    },
  });
  if (second.kind !== "point") return null;

  const dx = second.point.x - first.point.x;
  const dy = second.point.y - first.point.y;
  if (Math.hypot(dx, dy) < 1e-9) {
    ctx.echo(t("revolve.refuse.samePoints"), "error");
    return null;
  }
  return { origin: first.point, rotation: Math.atan2(dy, dx) };
}

/**
 * The solid a profile turned about `axis` makes, or null when the profile
 * crosses the axis (§16.11's refusal). One builder for the commit and the live
 * preview, so the two cannot differ.
 */
function revolutionOf(profile: Entity, loop: Point[], axis: Axis, id: string): SolidEntity | null {
  const section = sectionOf(loop, axis.origin, axis.rotation);
  if (!section) return null;
  // Built in the profile's own plane — the axis lies in it — then put ON that
  // plane (`solidOnPlane`). Until fix/066-extrude-tilted a profile on a tilted
  // plane revolved about an axis standing in plan at its in-plane coordinates.
  return solidOnSourcePlane({
    id,
    type: "solid",
    layerId: profile.layerId,
    color: profile.color,
    linetype: profile.linetype,
    lineweight: profile.lineweight,
    elevation: profile.elevation,
    at: { ...axis.origin },
    rotation: axis.rotation,
    primitive: { kind: "revolution", profileId: profile.id, section },
  }, profile);
}

/**
 * REVOLVE — a closed 2D profile turned about a line in its own plane
 * (spec.md §16.11).
 *
 * The second operation solid, and it reuses everything EXTRUDE established: a
 * §3.10 edge to its profile, a consumed source, and a cache re-derived in the
 * solid's own frame. What is new is the frame — `at` is the axis origin and
 * `rotation` its bearing, so the section is stored relative to the axis and a
 * MOVE or ROTATE of the solid leaves it untouched.
 */
export const revolveCommand: CommandDef = {
  id: "draw3d.revolve",
  title: "Revolve",
  aliases: ["revolve", "rev"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("revolve.prompt.selectProfiles"),
      useExisting: true,
    });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const profiles: Entity[] = [];
    const refused = new Map<string, number>();
    for (const id of sel.ids) {
      const e = ctx.drawing.get(id);
      if (!e) continue;
      const why = profileRefusal(e);
      if (why) refused.set(why, (refused.get(why) ?? 0) + 1);
      else if (profileLoop(e)) profiles.push(e);
      else refused.set(t("profile.refuse.degenerate"), 1);
    }
    for (const [why, n] of refused) {
      ctx.echo(tPlural("solid.echo.skipped", n, { why }), "error");
    }
    if (!profiles.length) {
      ctx.echo(
        t("revolve.refuse.nothingToRevolve"),
        "error",
      );
      return;
    }

    let retain = false;
    const axis = await getAxis(
      ctx,
      () => (retain = !retain),
      // Live: the bodies this axis would turn, so a drafter sees which side of
      // the profile the axis is on before committing to it (owner, 2026-09-28).
      (a) =>
        profiles.flatMap((pr) => {
          const loop = profileLoop(pr);
          const made = loop ? revolutionOf(pr, loop, a, `preview:${pr.id}`) : null;
          return made ? [made] : [];
        }),
    );
    if (!axis) return;

    const before: Entity[] = [];
    const after: Entity[] = [];
    let crossed = 0;

    for (const profile of profiles) {
      const loop = profileLoop(profile);
      if (!loop) continue;
      // §16.11: a profile that crosses its own axis is refused. The result would
      // be self-intersecting, and no mesh boolean could be trusted with it
      // afterwards — so this is refused at creation rather than left to fail
      // later, where the cause would be much harder to see.
      if (!sectionOf(loop, axis.origin, axis.rotation)) {
        crossed++;
        continue;
      }

      const solidId = ctx.nextId();
      const solid = revolutionOf(profile, loop, axis, solidId)!;
      before.push(profile);
      after.push(solid, { ...profile, thickness: undefined, consumedBy: solidId });
      // §16.11's Retain: a visible INDEPENDENT copy, not a second reference to
      // the consumed one. It has its own id and no `consumedBy`, so it is drawing
      // content in its own right and editing it does not touch the solid.
      if (retain) after.push({ ...profile, id: ctx.nextId(), consumedBy: undefined });
    }

    if (crossed) {
      ctx.echo(
        tPlural("revolve.echo.crossed", crossed),
        "error",
      );
    }
    if (!after.length) return;

    ctx.modify(before, after, "Revolve");
    const n = before.length;
    ctx.echo(
      tPlural("revolve.echo.created", n, {
        note: retain ? t("profile.use.copyKept") : t("profile.use.sourceKept"),
      }),
    );
  },
};
