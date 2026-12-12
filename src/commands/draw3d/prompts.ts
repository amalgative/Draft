import { t } from "../../i18n/t";
import type { CommandContext, DistanceResult } from "../types";
import type { Entity } from "../../engine/scene/entity";
import { stampForCommit } from "../stamp";
import type { GhostBuffer } from "../ghost";
import type { Point } from "../../engine/geometry/vec";
import { NO_TILT, isUpright, tiltAbout, type Quaternion } from "../../engine/scene/solid";
import { planeFrame, sameNormal, type Point3 } from "../../engine/geometry/plane";
import { ucsPlaneElevation, type Ucs } from "../../engine/scene/ucs";
import { circleByThreePoints, circleByTtr, circleByTwoPoints } from "../draw/circle";

/**
 * Prompt fragments shared by §16.10's primitives.
 *
 * Shared rather than copied because the spec defines them by reference — CONE is
 * "as CYLINDER", PYRAMID's height prompt is CONE's — and two commands that are
 * specified as the same prompt must not be able to drift into two prompts.
 */

/**
 * A base radius with §5.3's **Diameter** alternative: the plan half of a
 * cylinder or a cone is a circle, and a drafter should not have to learn a
 * second way to describe one.
 *
 * Out-of-range input RE-PROMPTS rather than abandoning the command. A zero
 * radius is still rejected with a reason (§16.10), but rejecting it by throwing
 * away the centre point the drafter already picked punishes a typo twice.
 */
export async function getBaseRadius(
  ctx: CommandContext,
  centre: Point,
  /** "base" for a primitive that stands on one; "" for a sphere, which is all body. */
  qualifier = "base",
): Promise<number | null> {
  /**
   * ⛔⛔ **KEYED PER QUALIFIER, not composed.** This built its sentence as
   * `Specify ${[qualifier, "radius"].join(" ")}`, so CYLINDER, CONE and SPHERE
   * prompted in ENGLISH in every language — found by drawing a sphere in a
   * French build and reading the command line, where "Indiquez le centre" was
   * followed by "Specify radius".
   *
   * ⚠⚠ **Neither i18n instrument could see it.** A sentence assembled from
   * fragments never appears in the census, and the echo guard reads the CALL's
   * first token — the same blind spot this repository already recorded for
   * `Imported ${n} entities`.
   *
   * ⚠ Composing is also a grammar assumption. French puts *"de base"* AFTER the
   * noun, so gluing a qualifier in front of a noun cannot be translated by
   * substitution at all. The pyramid's own base-radius keys next door were
   * already written per-variant for exactly this reason.
   */
  const r = await ctx.getDistance({
    prompt: t(qualifier ? "solid.prompt.baseRadius" : "circle.prompt.radius"),
    keywords: ["Diameter"],
    basePoint: centre,
    validate: (v) => (v > 0 ? null : t("solid.validate.radiusPositive")),
    onPreview: (d, _p, ghost) => ghost.circle(centre, d),
  });
  if (r.kind === "distance") return r.value;
  if (r.kind !== "keyword") return null;

  const d = await ctx.getDistance({
    prompt: t(qualifier ? "solid.prompt.baseDiameter" : "circle.prompt.diameter"),
    basePoint: centre,
    validate: (v) => (v > 0 ? null : t("solid.validate.diameterPositive")),
    onPreview: (v, _p, ghost) => ghost.circle(centre, v / 2),
  });
  return d.kind === "distance" ? d.value / 2 : null;
}

/**
 * §16.10's BASE CIRCLE for CYLINDER and CONE: a base centre and a radius, or a
 * circle described by **3P**, **2P** or **Ttr** — "the same circle modes as
 * §5.3".
 *
 * ⚠⚠ **CIRCLE's constructions, called, not copied** (`draw/circle.ts`): the
 * three points, the two diameter ends and their previews and refusals are
 * CIRCLE's own, and Ttr's tangent circle is FILLET's solver. A cylinder whose
 * base is "a circle through these three points" is the circle CIRCLE would
 * draw through them, by construction.
 *
 * ⚠ Offered at the CENTRE prompt, where CIRCLE offers its own: each mode
 * replaces the centre and the radius together, so after a centre there would be
 * nothing left for one to describe. The base sits on the construction plane, as
 * every §16.10 base does — a typed Z on any of the points says nothing here.
 */
export async function getBaseCircle(
  ctx: CommandContext,
): Promise<{ center: Point; radius: number } | null> {
  const first = await ctx.getPoint({
    prompt: t("solid.prompt.baseCenterOr"),
    keywords: ["3P", "2P", "Ttr"],
  });
  if (first.kind === "keyword") {
    if (first.keyword === "3P") return circleByThreePoints(ctx);
    if (first.keyword === "2P") return circleByTwoPoints(ctx);
    if (first.keyword === "Ttr") return circleByTtr(ctx, t("solid.prompt.baseRadius"));
    return null;
  }
  if (first.kind !== "point") return null;
  const radius = await getBaseRadius(ctx, first.point);
  return radius === null ? null : { center: first.point, radius };
}

/**
 * §16.10's **Axis endpoint**: the far end of the body's axis, given as a point.
 *
 * The alternative to a height, and the one §16.10 called "the one with a
 * consequence" — without it a cylinder or a cone can only stand along Z. It
 * needed two things that did not exist when the primitives shipped: somewhere to
 * store an orientation (§16.13's tilt) and a way to SAY a point off the
 * construction plane (§16.2's third ordinate). With both, it is the axis from
 * the base centre to a typed 3D point, which gives the height and the tilt
 * together.
 */
export async function getAxisEndpoint(
  ctx: CommandContext,
  centre: Point,
  baseZ: number,
): Promise<{ height: number; tilt: Quaternion } | null> {
  const end = await ctx.getPoint({
    prompt: t("solid.prompt.axisEndpoint"),
    basePoint: centre,
    onPreview: (p, ghost) => ghost.line(centre, p),
  });
  if (end.kind !== "point") return null;

  const dx = end.point.x - centre.x;
  const dy = end.point.y - centre.y;
  // §16.2: an omitted Z is the CURRENT ELEVATION, not zero — so an endpoint
  // typed as a plain `10,20` while working on a roof is on the roof, and the
  // axis it gives is horizontal rather than sloping down to the ground.
  const dz = (end.z ?? ctx.drawing.currentElevation) - baseZ;
  const height = Math.hypot(dx, dy, dz);
  if (height < 1e-9) {
    ctx.echo(t("solid.refuse.axisIsCentre"), "error");
    return null;
  }

  // The tilt that takes the body's own +Z onto the axis: a rotation about the
  // vector perpendicular to both, by the angle between them.
  const axis = { x: dx / height, y: dy / height, z: dz / height };
  const cross = { x: -axis.y, y: axis.x, z: 0 };
  const len = Math.hypot(cross.x, cross.y);
  if (len < 1e-12) {
    // Already along Z, up or down. A downward axis is a NEGATIVE height rather
    // than a half turn, which is what every other §16.10 prompt already means by
    // one and keeps the body's own frame the way up the drafter expects.
    return { height: axis.z >= 0 ? height : -height, tilt: NO_TILT };
  }
  return { height, tilt: tiltAbout(cross, Math.acos(Math.max(-1, Math.min(1, axis.z)))) };
}

/**
 * §16.10's height prompt and its **Top radius** keyword, which turns a cone or a
 * pyramid into a frustum.
 *
 * The keyword loops back to the height prompt rather than committing, matching
 * other CAD programs: naming a top radius is a modifier on the solid being drawn,
 * not an answer to "how tall".
 */
export async function getTaperedHeight(
  ctx: CommandContext,
  centre: Point,
  previewTop: (radius: number, ghost: GhostBuffer) => void,
  /**
   * The solid a height and top radius make, for `getHeight`'s live preview —
   * the same builder the command commits with.
   */
  body: (height: number, topRadius: number) => Entity,
): Promise<{ topRadius: number; height: number; tilt?: Quaternion } | null> {
  let topRadius = 0;
  for (;;) {
    const h = await getHeight(ctx, {
      prompt: t("solid.prompt.heightOr"),
      keywords: ["Top radius", "Axis endpoint"],
      base: centre,
      baseZ: ctx.drawing.currentElevation,
      bodies: (v) => [body(v, topRadius)],
      fresh: true,
    });
    if (h.kind === "distance") return { topRadius, height: h.value };
    if (h.kind !== "keyword") return null;

    if (h.keyword === "Axis endpoint") {
      const axis = await getAxisEndpoint(ctx, centre, ctx.drawing.currentElevation);
      if (!axis) return null;
      return {
        topRadius,
        height: axis.height,
        tilt: isUpright(axis.tilt) ? undefined : axis.tilt,
      };
    }

    const top = await ctx.getDistance({
      prompt: t("solid.prompt.topRadius"),
      basePoint: centre,
      // Zero is legal and is the un-tapered case — it is what makes a cone a
      // cone rather than a frustum, so it is not an error the way a zero BASE
      // radius is.
      validate: (v) => (v < 0 ? t("solid.validate.topRadiusNegative") : null),
      onPreview: (v, _p, ghost) => previewTop(v, ghost),
    });
    if (top.kind !== "distance") return null;
    topRadius = top.value;
  }
}

/**
 * Ask for one of a fixed set of options. Enter takes the first.
 *
 * **The keyword list is NOT written into the prompt**: the session appends
 * `[A/B/C]` itself from `keywords`, and driving SOLIDEDIT showed the pair — the
 * options rendered twice in one line. The DEFAULT is written by hand, because
 * that one is not automatic (see `StringRequest`).
 */
export async function chooseKeyword(
  ctx: CommandContext,
  prompt: string,
  keywords: readonly string[],
  /** Which option an empty Enter takes. The first, unless said otherwise. */
  fallback = keywords[0],
): Promise<string | null> {
  const res = await ctx.getString({
    // `<default>` first and the "or" LAST, because the session appends the
    // keyword list after this string: the house style everywhere else is
    // "Enter 1 or 0, or [ON/OFf]", and driving showed the other order reading as
    // "Pick a rotation axis, or <Z> [X/Y/Z]" with the "or" pointing at nothing.
    // ⚠ The ", or" was English in every language. `prompt` arrives already
    // keyed by the caller and `fallback` is a canonical keyword, so both are
    // substituted rather than translated.
    prompt: t("solid.prompt.withDefault", { prompt, fallback }),
    keywords,
    defaultValue: fallback,
    validate: () => t("solid.validate.keywordOneOf", { keywords: keywords.join(", ") }),
  });
  if (res.kind === "keyword") return res.keyword;
  // An empty Enter resolves as a STRING carrying the default, which is the one
  // way a non-keyword answer gets here — `validate` refuses everything else.
  if (res.kind === "string") return res.value;
  return null;
}

/**
 * **The ONE height prompt for §16's solids** — EXTRUDE, the primitives,
 * PRESSPULL — answered by a typed number OR a pick, with the solid previewed
 * live in both panes (owner, 2026-09-28: a click on something on screen should set
 * the height, with a visual preview adjusting it in real time, and the other 3D
 * commands should do the same).
 *
 * ⚠⚠ **One mechanism, not a copy per command**, and the whole of it is here:
 * - the pick rule is `DistanceRequest.height`'s — a pick that states a Z is that
 *   height above `baseZ`, one that states none is a plan distance from `base`;
 * - the preview is `bodies(h)`: the command hands over the entities that height
 *   WOULD commit, built by the function that commits them, and they are drawn as
 *   `GhostBuffer.body` — world edges in the 3D pane, the plan in the 2D one.
 *
 * `fresh` marks entities that do not exist yet (a primitive), which `ctx.commit`
 * will stamp with the current elevation, plane and appearance — so the preview
 * is stamped the same way (`stampForCommit`). A MODIFIED entity (an extrusion
 * of an existing profile) is committed through `ctx.modify`, which stamps
 * nothing, and must pass `fresh: false`.
 *
 * A zero height is refused at the prompt (§16.10: "a degenerate solid is not a
 * solid"), and re-prompts rather than discarding the picks already made.
 */
export function getHeight(
  ctx: CommandContext,
  opts: {
    prompt: string;
    keywords?: readonly string[];
    base: Point;
    baseZ: number;
    bodies: (height: number) => readonly Entity[];
    fresh: boolean;
    validate?: (v: number) => string | null;
    /**
     * Measure a pick ALONG this world direction instead of as a Z above
     * `baseZ` — for a height that does not run along the current UCS's Z
     * (`heightRule`). Absent is `height`'s rule, as every prompt had.
     */
    along?: { origin: Point3; dir: Point3 };
  },
): Promise<DistanceResult> {
  return ctx.getDistance({
    prompt: opts.prompt,
    keywords: opts.keywords,
    basePoint: opts.base,
    ...(opts.along ? { along: opts.along } : { height: { baseZ: opts.baseZ } }),
    validate: opts.validate ?? ((v) => (v === 0 ? t("solid.validate.heightNonZero") : null)),
    onPreview: (h, cursor, ghost, z) => {
      // The rubber band is what a PLAN pick measures: from the base to the
      // cursor — so only when the cursor stated no Z. A picked elevation (a snap
      // to another body's top, the 3D pane's Z tracking) is measured UP, and a
      // band along the base plane would point at nothing that was measured.
      if (z === undefined) ghost.line(opts.base, cursor);
      if (!h || !Number.isFinite(h)) return;
      const made = opts.bodies(h);
      for (const e of opts.fresh ? stampForCommit(ctx.drawing, made) : made) ghost.body(e);
    },
  });
}

/**
 * How `getHeight` measures a picked height for a body whose base is a plane
 * with normal `normal` through the world point `origin` — the profile EXTRUDE
 * or PRESSPULL rises from, or the top PRESSPULL moves.
 *
 * ⚠⚠ **A pick's Z is measured from the UCS XY plane** (`worldToPlane`), and
 * `baseZ` was the profile's own `elevation`, which is measured from the plane
 * through the WORLD origin. The two agree only while the UCS origin lies on
 * that plane: on a plan UCS raised to Z 4, EXTRUDE to a typed `6,5,5` made a
 * body 1 tall, and on a 30° roof lifted to (2, 3, 4) one 3.04 tall
 * (measured, fix/066-extrude-tilted). BOX never had it: its base is the
 * construction plane, whose Z is ELEV in the same terms as the pick's.
 *
 * - Parallel to the UCS (every plan profile on a plan UCS, every profile on
 *   the roof it was drawn on): `height`'s rule, with `baseZ` in the UCS's
 *   terms — on the World UCS exactly the number it always was.
 * - Otherwise a Z above the UCS says nothing about the body's height, and the
 *   pick is measured ALONG the normal, as a pushed face's is (§16.11).
 */
export function heightRule(
  u: Ucs,
  normal: Point3,
  origin: Point3,
): { baseZ: number; along?: { origin: Point3; dir: Point3 } } {
  const n = planeFrame(normal).z;
  const elevation = origin.x * n.x + origin.y * n.y + origin.z * n.z;
  if (sameNormal(normal, u.normal)) return { baseZ: elevation - ucsPlaneElevation(u) };
  return { baseZ: elevation, along: { origin, dir: n } };
}

/**
 * A live preview whose geometry is EXPENSIVE — a kernel fillet, a sweep, a loft —
 * computed OFF the pointer event, one run at a time, the latest request winning
 * (owner, 2026-09-29: throttle it so the UI stays responsive, and show the last
 * good preview while the next one computes).
 *
 * - `get(k)` answers at once: the value for `k` if it has been computed, else the
 *   LAST GOOD value (or null before the first) — and queues `k`. Many cursor moves
 *   between two runs collapse into one run for the newest; nothing older is
 *   computed at all.
 * - A run finishes by asking the session to redraw (`ctx.refreshPreview`), so the
 *   new body appears where the cursor already is, without waiting for a move.
 * - `settle(k)` is for the COMMIT: the very value the preview showed when it had
 *   caught up with `k`, else a fresh run of the same `compute` — so the committed
 *   result is the last preview by construction.
 * - `stop()` ends it: a run still queued is dropped, so an Esc leaves nothing to
 *   arrive afterwards. Call it however the prompt ends.
 *
 * ⚠ Coalesced, not debounced: a debounce shows nothing until the cursor RESTS,
 * which is the wrong feel for dragging a radius. This runs as soon as the event
 * loop is free and then as often as the kernel allows.
 */
export function coalescedPreview<K, V>(
  ctx: CommandContext,
  opts: { key: (k: K) => string; compute: (k: K) => V },
): { get(k: K): V | null; settle(k: K): V; stop(): void } {
  let active = true;
  let done: { key: string; value: V } | null = null;
  let queued: { k: K } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const run = () => {
    timer = null;
    if (!active || !queued) return;
    const { k } = queued;
    queued = null;
    done = { key: opts.key(k), value: opts.compute(k) };
    if (active) ctx.refreshPreview?.();
  };

  return {
    get(k) {
      if (done && done.key === opts.key(k)) return done.value;
      queued = { k };
      if (!timer && active) timer = setTimeout(run, 0);
      return done ? done.value : null;
    },
    settle(k) {
      if (done && done.key === opts.key(k)) return done.value;
      return opts.compute(k);
    },
    stop() {
      active = false;
      queued = null;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
