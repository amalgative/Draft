import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";
import { normalOf, type Entity, type SolidEntity } from "../../engine/scene/entity";
import { sameNormal } from "../../engine/geometry/plane";
import { solidOnPlane, sweepSectionOf } from "../../engine/scene/solidOnPlane";
import { pickAtPlanePoint } from "../planeGuard";
import type { Ucs } from "../../engine/scene/ucs";
import { profileBase, profileLoop, profileRefusal } from "../../engine/scene/profile";
import { pathOf, pathRefusal } from "../../engine/scene/sweep";
import { toLocal, type SweepParams } from "../../engine/scene/solid";
import type { Point } from "../../engine/geometry/vec";
import { coalescedPreview } from "./prompts";

/**
 * SWEEP — a closed profile carried along a path (spec.md §16.11).
 *
 * The third operation solid and the first with TWO inputs, which is where
 * §3.10's graph stops being a convenience: the solid declares an edge to its
 * profile and another to its path, and the one recompute pass regenerates it when
 * either moves. Editing the path is also the only association in the whole of
 * §16.11 a drafter can watch today, because the path stays VISIBLE — §16.11
 * consumes the profile and says nothing about the path, and a path is usually
 * drawing content in its own right.
 *
 * **The path is picked by a POINT, not by a selection.** Clicking on the path is
 * the same gesture either way, and a point prompt also accepts a typed
 * coordinate — which keeps the command reachable without a mouse, the same
 * reasoning behind §3.4.
 *
 * **Base point, Scale and Twist are all one idea.** Each transforms the SECTION
 * in its own 2D frame before it is placed — re-anchor, taper, turn — so none of
 * them touched the frame the sweep is built on, none of them needed to know about
 * the others, and twist works whether or not the sweep is aligned. That is why
 * §16.11 could list three keywords and get one parameter block.
 */

/** §16.11's Base point, Scale, Twist and Alignment, as one bundle. */
export interface SweepOptions {
  aligned?: boolean;
  /** In the SECTION's frame, as `SweepParams.basePoint` stores it. */
  basePoint?: Point;
  /**
   * §16.11's Base point as PICKED — in the profile's own coordinates — read into
   * the section's frame with the section (`sweepSectionOf`). Wins over
   * `basePoint`.
   */
  basePick?: Point;
  scale?: number;
  twist?: number;
  /** `SweepParams.roll`: the bearing of the profile's axis that runs across the path. */
  roll?: number;
}

/**
 * The sweep a profile makes along a path, and that profile consumed into it.
 *
 * Extracted for the reason `extrusionFrom` was: **EXTRUDE's Path is SWEEP in all
 * but name** (§16.11), so it has to build the IDENTICAL entity rather than a
 * similar one. Two callers that must not be able to disagree get one function.
 */
export function sweepFrom(
  profile: Entity,
  loop: Point[],
  route: NonNullable<ReturnType<typeof pathOf>>,
  /** The path entity `route` was read from — its id, and the plane it lies on. */
  path: Entity,
  solidId: string,
  opts: SweepOptions = {},
): { solid: SolidEntity; consumed: Entity } {
  // The solid's frame is the PATH's first station, so the cached stations are
  // small numbers relative to it and ROTATE has a sensible origin.
  const at = { ...route.points[0] };
  const aligned = opts.aligned ?? true;
  /**
   * ⚠⚠ **The body goes on the PATH's plane** (`solidOnPlane`): the path's
   * stations are its in-plane coordinates, and the section is only a shape
   * relative to the profile's own base point. Until fix/066-extrude-tilted a
   * path on a tilted plane was read as a plan polyline.
   *
   * ⚠ Its elevation along that plane's normal is the PROFILE's when the two are
   * parallel — what a plan sweep has always done, a path drawn at another level
   * notwithstanding — and otherwise the path's own, since the profile's then
   * measures along some other direction.
   */
  const level = sameNormal(normalOf(profile), normalOf(path)) ? profile.elevation : path.elevation;
  const solid: SolidEntity = {
      id: solidId,
      type: "solid",
      layerId: profile.layerId,
      color: profile.color,
      linetype: profile.linetype,
      lineweight: profile.lineweight,
      elevation: level,
      at,
      rotation: 0,
      primitive: {
        kind: "sweep",
        profileId: profile.id,
        pathId: path.id,
        // Read below, once the body is placed (`sweepSectionOf`).
        section: [],
        path: toLocal(at, 0, route.points),
        pathClosed: route.closed,
        aligned,
        // Sparse: a sweep that asked for none of the three stores none of them,
        // and compares equal to one made before they existed.
        basePoint: opts.basePoint,
        scale: opts.scale === 1 ? undefined : opts.scale,
        twist: opts.twist === 0 ? undefined : opts.twist,
        roll: aligned && opts.roll ? opts.roll : undefined,
      },
    };
  const placed = solidOnPlane(solid, normalOf(path), level ?? 0);
  // ⚠ The section is read by the function the REGENERATE reads it with, from
  // the placed body — so the first regenerate re-reads what was committed.
  const read = sweepSectionOf(placed, profile, path, loop, opts.basePick ? [opts.basePick] : []);
  const p = placed.primitive as SweepParams;
  return {
    solid: {
      ...placed,
      primitive: { ...p, section: read.section, basePoint: opts.basePick ? read.extra[0] : p.basePoint },
    },
    consumed: { ...profile, thickness: undefined, consumedBy: solidId },
  };
}

/**
 * `SweepParams.roll` for a profile swept now: the UCS's in-plane angle when the
 * UCS is the profile's plane, so the axes the profile was drawn in are the axes
 * its section is read in (fix/066-tilted-followups). Otherwise the plane's own.
 */
export const sweepRollOf = (u: Ucs, profile: Entity): number =>
  sameNormal(u.normal, normalOf(profile)) ? u.angle : 0;

export const sweepCommand: CommandDef = {
  id: "draw3d.sweep",
  title: "Sweep",
  aliases: ["sweep", "sw"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("sweep.prompt.selectProfiles"),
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
        t("sweep.refuse.nothingToSweep"),
        "error",
      );
      return;
    }

    /** The first profile's own base point — what the section frame is relative to. */
    const anchorOf = (): Point => {
      const loop = profileLoop(profiles[0]);
      return loop ? profileBase(loop) : { x: 0, y: 0 };
    };

    let aligned = true;
    let retain = false;
    /** §16.11's Base point as picked, in the profile's own coordinates. */
    let basePick: Point | undefined;
    let scale = 1;
    let twist = 0;
    let route: ReturnType<typeof pathOf> = null;
    let path: Entity | null = null;

    const rollOf = (profile: Entity): number => sweepRollOf(ctx.drawing.ucs.current, profile);
    /**
     * The options every profile is swept with. The picked base point is read
     * into the FIRST profile's section frame and that one offset is used for
     * all — §16.11 asks for one point, and that is what it has always meant.
     */
    const optionsFor = (r: NonNullable<ReturnType<typeof pathOf>>, along: Entity): SweepOptions => {
      const loop0 = profileLoop(profiles[0]);
      const basePoint =
        basePick && loop0
          ? (sweepFrom(profiles[0], loop0, r, along, "probe", { aligned, basePick, roll: rollOf(profiles[0]) }).solid
              .primitive as SweepParams).basePoint
          : undefined;
      return { aligned, basePoint, scale, twist };
    };

    /**
     * The path under a cursor, if it is one SWEEP would take — the same checks
     * the pick below makes, so the preview never shows a sweep the click refuses.
     */
    const pathAt = (p: Point): Entity | null => {
      const found = pickAtPlanePoint(ctx, p, 0.5);
      if (!found || pathRefusal(found) || profiles.some((pr) => pr.id === found.id)) return null;
      return pathOf(found) ? found : null;
    };
    /**
     * The swept bodies along a path, LIVE while the cursor hovers it (owner,
     * 2026-09-29) — through `sweepFrom`, the builder the commit uses, and
     * coalesced (`coalescedPreview`) because a sweep is tessellated along every
     * station of its path.
     */
    const live = coalescedPreview(ctx, {
      key: (id: string) => JSON.stringify([id, aligned, basePick, scale, twist]),
      compute: (id: string): SolidEntity[] => {
        const path = ctx.drawing.get(id);
        const r = path ? pathOf(path) : null;
        if (!path || !r) return [];
        return profiles.flatMap((profile) => {
          const loop = profileLoop(profile);
          return loop
            ? [sweepFrom(profile, loop, r, path, `preview:${profile.id}`, { ...optionsFor(r, path), roll: rollOf(profile) }).solid]
            : [];
        });
      },
    });
    try {
    while (!route) {
      const notes = [
        aligned ? "" : t("solid.note.alignmentOff"),
        retain ? t("solid.note.profilesRetained") : "",
        basePick ? t("solid.note.basePointSet") : "",
        scale === 1 ? "" : t("solid.note.scale", { factor: scale }),
        twist === 0 ? "" : t("solid.note.twist", { degrees: Math.round((twist * 180) / Math.PI) }),
      ].filter(Boolean);
      const pick = await ctx.getPoint({
        prompt:
          notes.length
            ? t("sweep.prompt.pathPointWithNotes", { notes: notes.join(t("solid.note.separator")) })
            : t("sweep.prompt.pathPoint"),
        keywords: ["Alignment", "Base point", "Scale", "Twist", "Retain"],
        onPreview: (p, ghost) => {
          const path = pathAt(p);
          if (!path) return;
          for (const e of live.get(path.id) ?? []) ghost.body(e);
        },
      });
      if (pick.kind === "keyword") {
        if (pick.keyword === "Alignment") {
          aligned = !aligned;
          ctx.echo(
            aligned
              ? t("sweep.echo.alignmentOn")
              : t("sweep.echo.alignmentOff"),
          );
          continue;
        }
        if (pick.keyword === "Retain") {
          retain = !retain;
          ctx.echo(
            retain
              ? t("profile.echo.retainOn")
              : t("profile.echo.retainOff"),
          );
          continue;
        }
        if (pick.keyword === "Base point") {
          // Asked for in WORLD coordinates, on the profile, because that is where
          // the drafter is looking — the section frame it is stored in is an
          // internal fact. Taken relative to the first profile, since they share
          // one answer and §16.11 asks for one point.
          const bp = await ctx.getPoint({ prompt: t("sweep.prompt.basePoint") });
          if (bp.kind !== "point") continue;
          basePick = { ...bp.point };
          ctx.echo(t("sweep.echo.basePointSet"));
          continue;
        }
        if (pick.keyword === "Scale") {
          const v = await ctx.getDistance({
            prompt: t("sweep.prompt.scale"),
            // A factor is a number rather than a length, but the prompt still
            // accepts a picked distance and has to measure it from somewhere.
            // The profile's own base point is the only defensible origin: two
            // picks either side of it read as the size the section grows to.
            basePoint: anchorOf(),
            defaultValue: 1,
          });
          if (v.kind !== "distance") continue;
          if (v.value <= 0) {
            // Zero collapses the far end to a point with no area, and a negative
            // factor turns the section inside out — a body wound backwards rather
            // than a taper. Refused, not clamped: §16.12's rule about plausible
            // wrong results applies to a taper as much as to a boolean.
            ctx.echo(t("sweep.validate.scalePositive"), "error");
            continue;
          }
          scale = v.value;
          ctx.echo(t("sweep.echo.scaleSet", { factor: scale }));
          continue;
        }
        const a = await ctx.getAngle({
          prompt: t("sweep.prompt.twist"),
          measures: "turn",
          basePoint: anchorOf(),
          defaultValue: 0,
        });
        if (a.kind !== "angle") continue;
        twist = a.radians;
        ctx.echo(t("sweep.echo.twistSet", { degrees: Math.round((twist * 180) / Math.PI) }));
        continue;
      }
      if (pick.kind !== "point") return;

      // A world-space aperture: the same pickbox a click uses, converted by the
      // caller for a pointer pick and chosen here from the drawing's own scale so
      // a typed coordinate does not have to be exact to the micron. The point is
      // on the CONSTRUCTION PLANE and the drawing is picked in plan: on a tilted
      // plane those are different numbers (`pickAtPlanePoint`), and a typed point
      // on a path drawn on a roof found nothing (fix/066-extrude-tilted).
      const found = pickAtPlanePoint(ctx, pick.point, 0.5);
      if (!found) {
        ctx.echo(t("path.refuse.noObject"), "error");
        continue;
      }
      const why = pathRefusal(found);
      if (why) {
        ctx.echo(t("profile.refuse.thatIs", { why }), "error");
        continue;
      }
      if (profiles.some((pr) => pr.id === found.id)) {
        ctx.echo(t("sweep.refuse.pathIsProfile"), "error");
        continue;
      }
      route = pathOf(found);
      if (!route) {
        ctx.echo(t("path.refuse.tooShort"), "error");
        continue;
      }
      path = found;
    }
    } finally {
      live.stop();
    }
    // Set with `route`, always; said so, rather than asserted.
    if (!path) return;

    const before: Entity[] = [];
    const after: Entity[] = [];
    const options = optionsFor(route, path);
    for (const profile of profiles) {
      const loop = profileLoop(profile);
      if (!loop) continue;
      const solidId = ctx.nextId();
      const { solid, consumed } = sweepFrom(profile, loop, route, path, solidId, { ...options, roll: rollOf(profile) });
      before.push(profile);
      after.push(solid, consumed);
      // §16.11's Retain: a visible INDEPENDENT copy, with its own id and no
      // `consumedBy`, so editing it does not touch the solid.
      if (retain) after.push({ ...profile, id: ctx.nextId(), consumedBy: undefined });
    }
    if (!after.length) return;

    ctx.modify(before, after, "Sweep");
    const n = before.length;
    ctx.echo(
      tPlural(retain ? "sweep.echo.createdKept" : "sweep.echo.created", n),
    );
  },
};
