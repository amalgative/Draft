import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import { normalOf, type Entity } from "../../engine/scene/entity";
import type { SolidEntity } from "../../engine/scene/entity";
import { place, planeFrame } from "../../engine/geometry/plane";
import type { Ucs } from "../../engine/scene/ucs";
import type { Point } from "../../engine/geometry/vec";
import { profileBase, profileLoop, profileRefusal } from "../../engine/scene/profile";
import { toLocal, type Point3 } from "../../engine/scene/solid";
import { solidOnSourcePlane } from "../../engine/scene/solidOnPlane";
import { insetLoop, taperInset } from "../../engine/scene/taper";
import { pathOf, pathRefusal } from "../../engine/scene/sweep";
import { sweepFrom, sweepRollOf } from "./sweepCommand";
import { pickAtPlanePoint } from "../planeGuard";
import { getHeight, heightRule } from "./prompts";

/**
 * EXTRUDE — a closed 2D profile becomes a solid (spec.md §16.11).
 *
 * **The command the 2D tool was built for.** Everything in §5–§8 exists so that
 * a drafter can describe a plan precisely; this is where that plan becomes
 * massing without being redrawn.
 *
 * It is also the first solid with INPUTS rather than dimensions, so it is the
 * first user of §3.10's graph for geometry rather than annotation: the solid
 * declares that it reads its profile, and editing the profile regenerates it.
 * No new mechanism — the same graph and the same recompute pass that make a
 * dimension follow what it measures.
 *
 * **The profile is consumed, not deleted.** It stays in the drawing as the
 * solid's editable source, hidden from view and from selection. Deleting it
 * would throw away the thing a user will want to edit; leaving it visible would
 * litter every extrusion with a duplicate outline at its base. **Retain (R)**
 * keeps a visible independent copy for when the outline is drawing content in
 * its own right.
 */
/**
 * The extrusion a profile makes, and that profile consumed into it.
 *
 * Shared with PRESSPULL rather than written twice, because §16.11 says PRESSPULL
 * "is a composition of the operations above and creates the same associative
 * history" — so it has to build the identical entity, not a similar one. The same
 * reasoning that puts profile validation in `profile.ts`: two callers that must
 * not be able to disagree.
 */
export function extrusionFrom(
  profile: Entity,
  loop: Point[],
  height: number,
  solidId: string,
  /** §16.11's Direction: how far the top slides in plan. Absent is straight up. */
  slide?: Point,
  /** §16.11's Taper: the angle the section shrinks by over the height. */
  taper?: number,
): { solid: SolidEntity; consumed: Entity } {
  const at = profileBase(loop);
  return {
    // Built as if the profile's plane were the plan, then put ON that plane
    // (`solidOnPlane`): a profile drawn on a 30° roof extrudes along the roof's
    // normal from where the profile is. Until fix/066-extrude-tilted it stood
    // upright in plan at the profile's in-plane coordinates — measured on every
    // tilted UCS tried. A plan profile's solid is untouched.
    solid: solidOnSourcePlane({
      id: solidId,
      type: "solid",
      // Appearance INHERITED from the profile, not from the active layer: the
      // solid is that outline, and having it land on a different layer with a
      // different colour would be a surprise every single time.
      layerId: profile.layerId,
      color: profile.color,
      linetype: profile.linetype,
      lineweight: profile.lineweight,
      // The profile's own elevation, so extruding an outline drawn at ELEV 60
      // starts at 60 rather than on the ground.
      elevation: profile.elevation,
      at,
      rotation: 0,
      primitive: {
        kind: "extrusion",
        profileId: profile.id,
        loop: toLocal(at, 0, loop),
        height,
        slide,
        taper,
      },
    }, profile),
    // The profile itself, consumed. Its thickness goes: a swept surface at the
    // base of the solid made from the same outline is the duplicate the
    // consumption rule exists to avoid, and it would shade through the solid.
    consumed: { ...profile, thickness: undefined, consumedBy: solidId },
  };
}

/**
 * §16.11's Direction, as two points.
 *
 * The RISE is what makes it a solid: a direction lying in the construction plane
 * pushes the profile sideways and sweeps no volume at all, which is §16.10's
 * "a degenerate solid is not a solid" arriving by another route. Refused with
 * the reason rather than producing a flat body that booleans cannot use.
 */
async function getDirection(ctx: CommandContext): Promise<Point3 | null> {
  const first = await ctx.getPoint({ prompt: t("extrude.prompt.directionStart") });
  if (first.kind !== "point") return null;
  const second = await ctx.getPoint({
    prompt: t("extrude.prompt.directionEnd"),
    basePoint: first.point,
    onPreview: (p, ghost) => ghost.line(first.point, p),
  });
  if (second.kind !== "point") return null;

  const plane = ctx.drawing.currentElevation;
  const vector = {
    x: second.point.x - first.point.x,
    y: second.point.y - first.point.y,
    // §16.2: an omitted Z is the current elevation, so two points typed without
    // one give a direction with no rise — which the refusal below then names.
    z: (second.z ?? plane) - (first.z ?? plane),
  };
  if (Math.abs(vector.z) < 1e-9) {
    ctx.echo(
      t("extrude.refuse.directionInPlane"),
      "error",
    );
    return null;
  }
  return vector;
}

/**
 * The path for §16.11's EXTRUDE **Path**, picked the way SWEEP picks one.
 *
 * A POINT rather than a selection, and the same world aperture, so that the two
 * commands answer a click on the same line identically — and so a typed
 * coordinate reaches it, for the reasons §3.4 gives.
 */
async function getPath(
  ctx: CommandContext,
  profiles: readonly Entity[],
): Promise<{ route: NonNullable<ReturnType<typeof pathOf>>; path: Entity } | null> {
  const pick = await ctx.getPoint({ prompt: t("extrude.prompt.pathPoint") });
  if (pick.kind !== "point") return null;

  // The point is on the CONSTRUCTION PLANE and `Drawing.pick` asks the plan —
  // the same numbers only while that plane is flat (`pickAtPlanePoint`).
  const found = pickAtPlanePoint(ctx, pick.point, 0.5);
  if (!found) {
    ctx.echo(t("path.refuse.noObject"), "error");
    return null;
  }
  const why = pathRefusal(found);
  if (why) {
    ctx.echo(t("profile.refuse.thatIs", { why }), "error");
    return null;
  }
  if (profiles.some((pr) => pr.id === found.id)) {
    ctx.echo(t("extrude.refuse.pathIsProfile"), "error");
    return null;
  }
  const route = pathOf(found);
  if (!route) {
    ctx.echo(t("path.refuse.tooShort"), "error");
    return null;
  }
  return { route, path: found };
}

/**
 * Where EXTRUDE's height is measured from: the first profile's bounds centre, at
 * that profile's own elevation — where the solid's base will sit (`extrusionFrom`
 * stores both). A plan click is a distance from `at`; a 3D pick states a Z and is
 * measured from `z` — in the UCS's terms, or along the profile's normal when it
 * is not the UCS's (`heightRule`).
 */
export function heightBase(
  profiles: readonly Entity[],
  u: Ucs,
): { at: Point; z: number; along?: { origin: Point3; dir: Point3 } } {
  const loop = profiles.length ? profileLoop(profiles[0]) : null;
  const at = loop ? profileBase(loop) : { x: 0, y: 0 };
  return { at, ...profileHeightRule(u, profiles[0], at) };
}

/** `heightRule` for a profile: its own plane, through `at` (in-plane) at its elevation. */
export function profileHeightRule(
  u: Ucs,
  profile: Entity | undefined,
  at: Point,
): { z: number; along?: { origin: Point3; dir: Point3 } } {
  if (!profile) return { z: 0 };
  const normal = normalOf(profile);
  const origin = place(at, planeFrame(normal), profile.elevation ?? 0);
  const { baseZ, along } = heightRule(u, normal, origin);
  return along ? { z: baseZ, along } : { z: baseZ };
}

/**
 * The solids a height WOULD make, for the live preview — built by
 * `extrusionFrom`, the function the commit uses, and skipping exactly what the
 * commit skips (a zero height, a taper that closes the section).
 *
 * ⚠ Ids are placeholders: nothing here is ever added to the drawing.
 */
export function previewExtrusions(
  profiles: readonly Entity[],
  height: number,
  slide?: Point,
  taper = 0,
): SolidEntity[] {
  if (!height || !Number.isFinite(height)) return [];
  const out: SolidEntity[] = [];
  for (const profile of profiles) {
    const loop = profileLoop(profile);
    if (!loop) continue;
    if (taper && !insetLoop(loop, taperInset(height, taper))) continue;
    out.push(extrusionFrom(profile, loop, height, `preview:${profile.id}`, slide, taper || undefined).solid);
  }
  return out;
}

export const extrudeCommand: CommandDef = {
  id: "draw3d.extrude",
  title: "Extrude",
  aliases: ["extrude", "ext"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("extrude.prompt.selectProfiles"),
      useExisting: true,
    });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const profiles: Entity[] = [];
    // Refusals are reported ONCE PER REASON rather than once per entity: a
    // crossing window over a floor plan can pick up thirty lines, and thirty
    // identical messages bury the one that differs.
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
      ctx.echo(t("extrude.refuse.nothingToExtrude"), "error");
      return;
    }

    const base = heightBase(profiles, ctx.drawing.ucs.current);
    let retain = false;
    let height: number | null = null;
    let slide: Point | undefined;
    let taper = 0;
    while (height === null) {
      const notes = [
        retain ? t("solid.note.profileRetained") : "",
        taper === 0 ? "" : t("solid.note.taper", { degrees: Math.round((taper * 180) / Math.PI) }),
      ].filter(Boolean);
      // ⚠ A HEIGHT, so a click answers it (owner, 2026-09-28: a click on something
      // on screen should set the height), previewed live — through the one shared
      // prompt every §16 height uses (`getHeight`). A typed number still wins.
      const h = await getHeight(ctx, {
        prompt:
          notes.length
            ? t("extrude.prompt.heightWithNotes", { notes: notes.join(t("solid.note.separator")) })
            : t("extrude.prompt.height"),
        keywords: ["Retain", "Direction", "Taper", "Path"],
        base: base.at,
        baseZ: base.z,
        along: base.along,
        // The solids THIS height would commit, through the function that commits
        // them. `fresh: false` — they are committed through `ctx.modify`, which
        // stamps nothing, so the preview must not be stamped either.
        bodies: (v) => previewExtrusions(profiles, v, undefined, taper),
        fresh: false,
      });
      if (h.kind === "distance") height = h.value;
      else if (h.kind !== "keyword") return;
      else if (h.keyword === "Retain") retain = !retain;
      else if (h.keyword === "Path") {
        // §16.11 lists Path under EXTRUDE and spec.md records what it actually
        // is: **SWEEP in all but name.** So it builds a SWEEP — the same entity,
        // through the same function, with the same associativity and the same
        // path left visible — rather than a second construction that would drift
        // from it. A drafter who reaches for EXTRUDE→Path gets the conventional
        // grammar; what they get back is a sweep, and the echo says so rather
        // than leaving them to wonder why the solid has a path.
        const route = await getPath(ctx, profiles);
        if (!route) continue;
        const swept: Entity[] = [];
        for (const profile of profiles) {
          const loop = profileLoop(profile);
          if (!loop) continue;
          const { solid, consumed } = sweepFrom(profile, loop, route.route, route.path, ctx.nextId(), {
            roll: sweepRollOf(ctx.drawing.ucs.current, profile),
          });
          swept.push(solid, consumed);
          if (retain) swept.push({ ...profile, id: ctx.nextId(), consumedBy: undefined });
        }
        if (!swept.length) return;
        ctx.modify(profiles, swept, "Extrude along path");
        const m = profiles.length;
        ctx.echo(
          tPlural("extrude.echo.alongPath", m),
        );
        return;
      }
      else if (h.keyword === "Taper") {
        // §16.11: "an angle by which the section shrinks (or, negative, grows)
        // over the height". Asked for as an angle rather than as a distance
        // because a draft angle survives a later change of height, which is
        // exactly what PRESSPULL does to an extrusion.
        const a = await ctx.getAngle({
          prompt: t("extrude.prompt.taper"),
          measures: "turn",
          basePoint: { x: 0, y: 0 },
          defaultValue: 0,
        });
        if (a.kind !== "angle") continue;
        // A taper at or past the vertical has no meaning: at 90° the offset is
        // infinite, and past it the sign flips so a shrink silently becomes a
        // flare. Refused rather than clamped.
        if (Math.abs(a.radians) >= Math.PI / 2 - 1e-9) {
          ctx.echo(t("extrude.refuse.taperTooSteep"), "error");
          continue;
        }
        taper = a.radians;
      } else {
        // §16.11's **Direction**: "two points give a direction and distance, for
        // an extrusion that is not perpendicular to the profile". The vector
        // between them IS the extrusion — the top is the base translated by it.
        const vector = await getDirection(ctx);
        if (!vector) return;
        height = vector.z;
        slide = { x: vector.x, y: vector.y };
      }
    }

    const before: Entity[] = [...profiles];
    const after: Entity[] = [];
    /** Profiles the taper ate before the extrusion reached its height. */
    const closed: string[] = [];

    for (const profile of profiles) {
      const loop = profileLoop(profile);
      if (!loop) continue;
      // §16.11: "A taper steep enough to close the section before the full
      // height is reached is rejected with the reason." Checked HERE, per
      // profile, because it depends on the profile's own shape — a taper that a
      // wide outline survives can consume a narrow one beside it in the same
      // selection, and saying which is the useful part of the message.
      if (taper && !insetLoop(loop, taperInset(height, taper))) {
        closed.push(profile.id);
        continue;
      }
      const { solid, consumed } = extrusionFrom(profile, loop, height, ctx.nextId(), slide, taper || undefined);
      after.push(solid, consumed);
      if (retain) {
        after.push({ ...profile, id: ctx.nextId(), consumedBy: undefined });
      }
    }

    if (closed.length) {
      ctx.echo(
        tPlural("extrude.echo.skippedTaper", closed.length, {
          degrees: Math.round((taper * 180) / Math.PI),
          height,
        }),
        "error",
      );
    }
    if (!after.length) return;

    // The profiles the taper ate are still theirs — they were never consumed, so
    // nothing about them may be committed.
    const kept = before.filter((e) => !closed.includes(e.id));
    ctx.modify(kept, after, after.length > 3 ? "Extrude profiles" : "Extrude");
    const n = profiles.length - closed.length;
    ctx.echo(
      tPlural("extrude.echo.createdKept", n, {
        note: retain ? t("profile.use.copyKept") : t("profile.use.sourceKept"),
      }),
    );
  },
};
