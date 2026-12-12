import type { GhostBuffer } from "../ghost";
import { t } from "../../i18n/t";
import {
  bsplineRefusal,
  defaultSampleTolerance,
  sampleBSplineWithin,
} from "../../engine/geometry/bspline";
import {
  closestOnCubic,
  flattenSpline,
  splineSpans,
  type Spline,
} from "../../engine/geometry/spline";
import { dist, type Point } from "../../engine/geometry/vec";
import { makeSpline, splineOf, type SplineEntity,
  type FitPointSpline,
  bsplineOf,
  type SplineNurbs,
} from "../../engine/scene/entity";
import type { CommandContext, CommandDef } from "../types";

/**
 * SPLINE and SPLINEDIT (spec.md §5.8, closing §14 gap 5).
 *
 * The gap was that §5's entity list named a spline as snappable and trimmable
 * and gave it no creation command and no edit behaviour at all. §5.8 is the
 * answer; this is the surface for it.
 *
 * **Picks are FIT POINTS by default**, and the curve runs through them.
 *
 * ⚠⚠ **A second METHOD was added 2026-09-03, and §5.8's argument against
 * it is still correct — it is simply not the only thing that matters now.** A
 * `CV` spline's picks STEER the curve from off it, so its grips sit in empty
 * space and a drafter has to think about a control net. That cost is real. What
 * changed is that Draft now stores NURBS anyway, because 99.84% of the splines
 * in the real drawings arrive as one, and a drafter who can read those curves
 * but not author one is holding half a tool.
 *
 * ⚠ `Fit` remains the default, and stays first in the prompt, because it is
 * still the right thing for a curve drawn from scratch: the points are on the
 * curve, and every grip is somewhere the drafter chose.
 */
export const splineCommand: CommandDef = {
  id: "draw.spline",
  title: "Spline",
  aliases: ["spline", "spl"],

  async run(ctx) {
    const points: Point[] = [];

    for (;;) {
      const first = points.length === 0;
      const res = await ctx.getPoint({
        prompt: first ? t("spline.prompt.first") : t("prompt.nextPoint"),
        basePoint: points[points.length - 1],
        // Close needs three points to be a curve rather than a doubled line;
        // Tangents need two, since there is no end to hold before that.
        keywords: first
          ? ["Method"]
          : [...(points.length >= 3 ? ["Close"] : []), "Tangents", "Undo"],
        onPreview: (p, ghost) => preview(ghost, [...points, p], false),
      });

      if (res.kind === "keyword" && res.keyword === "Method") {
        const how = await ctx.getString({
          prompt: t("spline.prompt.method"),
          keywords: ["Fit", "CV"],
          defaultValue: "Fit",
          validate: (v) =>
            /^(f|fit|c|cv)?$/i.test(v.trim()) ? null : t("spline.validate.method"),
        });
        if (how.kind === "cancelled") return;
        if (/^(c|cv)$/i.test((how.kind === "keyword" ? how.keyword : how.value).trim()))
          return controlVertices(ctx);
        continue;
      }
      if (res.kind === "cancelled") {
        // Escape keeps what is already drawn, like LINE: the picks so far are a
        // real curve, and throwing them away for wanting to stop is the one
        // thing a drafter never means.
        return commit(ctx, points, false);
      }

      if (res.kind === "keyword") {
        if (res.keyword === "Undo") {
          points.pop();
          continue;
        }
        if (res.keyword === "Close") return commit(ctx, points, true);
        if (res.keyword === "Tangents") {
          const held = await tangents(ctx, points);
          if (held) return commitWith(ctx, points, false, held);
          continue;
        }
        continue;
      }

      // A pick coincident with the last one gives a zero-length span, which the
      // interpolating solve divides by. Refused at the door rather than
      // committed as a NaN curve.
      const last = points[points.length - 1];
      if (last && dist(last, res.point) <= 0) {
        ctx.echo(t("spline.refuse.samePoint"), "error");
        continue;
      }
      points.push(res.point);
    }
  },
};

/** §5.8's Tangents: hold one or both ends in a chosen direction. */
async function tangents(
  ctx: CommandContext,
  points: Point[],
): Promise<{ start?: number; end?: number } | null> {
  if (points.length < 2) {
    ctx.echo(t("spline.validate.twoPoints"), "error");
    return null;
  }
  const start = await ctx.getAngle({
    prompt: t("spline.prompt.startTangent"),
    measures: "direction",
    basePoint: points[0],
    onPreview: (radians, _p, ghost) =>
      preview(ghost, points, false, { start: radians }),
  });
  if (start.kind === "cancelled") return null;
  const end = await ctx.getAngle({
    prompt: t("spline.prompt.endTangent"),
    measures: "direction",
    basePoint: points[points.length - 1],
    onPreview: (radians, _p, ghost) =>
      preview(ghost, points, false, {
        start: start.kind === "angle" ? start.radians : undefined,
        end: radians,
      }),
  });
  if (end.kind === "cancelled") return null;
  return {
    ...(start.kind === "angle" ? { start: start.radians } : {}),
    ...(end.kind === "angle" ? { end: end.radians } : {}),
  };
}

/** The live curve, flattened — the ghost buffer draws polylines, not curves. */
function preview(
  ghost: { polyline: (p: Point[], closed?: boolean) => void },
  points: Point[],
  closed: boolean,
  held: { start?: number; end?: number } = {},
): void {
  if (points.length < 2) return;
  const s: Spline = {
    points,
    closed,
    ...(held.start === undefined ? {} : { startTangent: held.start }),
    ...(held.end === undefined ? {} : { endTangent: held.end }),
  };
  // A preview tolerance, not a render one: it is redrawn on every cursor move
  // and nobody measures a rubber band.
  ghost.polyline(flattenSpline(s, previewTolerance(points)));
}

/**
 * Flatten the preview relative to the curve's own SIZE.
 *
 * A fixed tolerance either facets a small detail or spends thousands of segments
 * on a site plan, and the ghost is redrawn on every pointer move.
 */
function previewTolerance(points: Point[]): number {
  let span = 0;
  for (let i = 1; i < points.length; i++) span += dist(points[i - 1], points[i]);
  return Math.max(span / 400, 1e-9);
}

const commit = (ctx: CommandContext, points: Point[], closed: boolean) =>
  commitWith(ctx, points, closed, {});

function commitWith(
  ctx: CommandContext,
  points: Point[],
  closed: boolean,
  held: { start?: number; end?: number },
): void {
  // Two points is the minimum a curve can be made of, and with two it is a
  // straight line — which is honest rather than degenerate, and what the solve
  // produces. One point is not a curve at all.
  if (points.length < 2) return;
  if (closed && points.length < 3) return;
  ctx.commit(
    [
      makeSpline(
        ctx.nextId(),
        {
          points,
          closed,
          ...(held.start === undefined ? {} : { startTangent: held.start }),
          ...(held.end === undefined ? {} : { endTangent: held.end }),
        },
        ctx.drawing.activeLayer,
      ),
    ],
    closed ? "Closed spline" : "Spline",
  );
}

/**
 * SPLINEDIT (spec.md §5.8).
 *
 * The edit behaviour the gap said was unspecified. Moving a fit point is
 * already a GRIP — every one of them is a grip, which is the payoff for storing
 * the picked points — so this is what a grip cannot do: change how many there
 * are, and change whether the curve closes.
 */
export const splineEditCommand: CommandDef = {
  id: "modify.splinedit",
  title: "Edit Spline",
  aliases: ["splinedit", "spe"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("spline.prompt.select"), useExisting: true });
    if (sel.kind !== "selection") return;
    const e = sel.ids
      .map((id) => ctx.drawing.get(id))
      .find((x): x is SplineEntity => x?.type === "spline");
    if (!e) {
      ctx.echo(t("spline.refuse.noneSelected", { command: "SPLINEDIT" }), "error");
      return;
    }

    for (;;) {
      // Re-read BEFORE prompting, not after. The loop edits the entity, so the
      // captured one is stale from the second pass on — and the prompt names
      // Close or Open depending on which state it is in, so a stale read offers
      // the option that was just taken.
      const current = ctx.drawing.get(e.id) as SplineEntity | undefined;
      if (!current) return;
      /**
       * ⚠⚠ **SPLINEDIT is a FIT-POINT command and a control-vertex spline has
       * none.** Every option it offers — Add a point, Remove one — names a point
       * ON the curve, which is precisely what a control net is not. Refused with
       * the reason rather than doing the adjacent thing: sampling the curve into
       * fit points and editing those would silently replace the file's exact
       * NURBS with an approximation of it, at the first edit, which is the loss
       * this whole feature exists to stop.
       */
      if (current.nurbs) {
        ctx.echo(t("spline.refuse.editControlVertex"), "error");
        return;
      }

      const what = await ctx.getString({
        prompt: t("spline.prompt.edit", { toggle: current.closed ? "Open" : "Close" }),
        defaultValue: "eXit",
        validate: (v) =>
          /^(a|add|r|remove|c|close|o|open|x|exit)?$/i.test(v.trim())
            ? null
            : t("spline.validate.edit"),
      });
      if (what.kind !== "string") return;
      const verb = what.value.trim().toLowerCase();

      // Matched WHOLE rather than by first letter: the default is the word
      // "eXit", which lowercases to "exit" and starts with an E — so a
      // first-letter test let an empty Enter fall through to Add, and the
      // command's own default silently did the wrong thing.
      if (!verb || verb === "x" || verb === "exit") return;

      if (verb.startsWith("c") || verb.startsWith("o")) {
        if (!current.closed && current.points.length < 3) {
          ctx.echo(t("spline.refuse.closedNeedsThree"), "error");
          continue;
        }
        ctx.modify([current], [{ ...current, closed: !current.closed }], "Spline close");
        continue;
      }

      if (verb.startsWith("r")) {
        if (current.points.length <= 2) {
          ctx.echo(t("spline.refuse.needsTwo"), "error");
          continue;
        }
        const p = await ctx.getPoint({ prompt: t("spline.prompt.removeFit") });
        if (p.kind !== "point") continue;
        const i = nearestIndex(current.points, p.point);
        const points = current.points.filter((_, k) => k !== i);
        ctx.modify([current], [{ ...current, points }], "Remove fit point");
        continue;
      }

      // ADD. The new point goes into the SPAN it is nearest to rather than onto
      // the end — a drafter adding a point is refining the curve where they
      // clicked, and appending would swing the whole tail across the drawing.
      const p = await ctx.getPoint({
        prompt: t("spline.prompt.addFit"),
        onPreview: (q, ghost) => preview(ghost, insertAt(current as FitPointSpline, q), current.closed),
      });
      if (p.kind !== "point") continue;
      const points = insertAt(current as FitPointSpline, p.point);
      if (points.length === current.points.length) {
        ctx.echo(t("spline.refuse.alreadyFit"), "error");
        continue;
      }
      ctx.modify([current], [{ ...current, points }], "Add fit point");
    }
  },
};

/** Index of the fit point nearest `p`. */
function nearestIndex(points: readonly Point[], p: Point): number {
  let best = 0;
  let bestD = Infinity;
  points.forEach((q, i) => {
    const d = dist(p, q);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/**
 * The fit points with `p` inserted into the span it belongs to.
 *
 * "Belongs to" is decided against the real CURVE of each span, not against the
 * chord between its fit points and not by which two points are nearest: both of
 * those give a different answer wherever the curve bulges away from its chord or
 * loops back near itself, and would drop the new point into a span on the other
 * side of the drawing.
 */
function insertAt(e: FitPointSpline, p: Point): Point[] {
  const points = e.points;
  if (points.length < 2) return [...points, { ...p }];
  if (points.some((q) => dist(q, p) <= 0)) return [...points];

  const spans = splineSpans(splineOf(e));
  let bestSpan = 0;
  let bestD = Infinity;
  spans.forEach((c, i) => {
    const d = dist(p, closestOnCubic(c, p).point);
    if (d < bestD) {
      bestD = d;
      bestSpan = i;
    }
  });
  const out = [...points];
  out.splice(bestSpan + 1, 0, { ...p });
  return out;
}

/**
 * §5.8's second method: the picks are CONTROL POINTS and the curve is steered
 * from off it.
 *
 * ⚠⚠ **The knot vector is CLAMPED and UNIFORM, and that is a decision rather
 * than a default.** Clamped means the curve starts at the first control point
 * and ends at the last, so the two picks a drafter is most certain about are
 * honoured exactly; uniform means the interior spacing carries no information
 * the drafter did not give. Any other vector would be Draft inventing shape
 * from nothing.
 *
 * ⚠ Degree follows the pick count up to 3 and stops there: two controls is a
 * straight line, three is a quadratic, four or more is the cubic §5.8 already
 * draws. Refusing below the degree would make the command reject a curve the
 * maths is perfectly happy with.
 */
async function controlVertices(ctx: CommandContext): Promise<void> {
  const controls: Point[] = [];
  for (;;) {
    const res = await ctx.getPoint({
      prompt: controls.length === 0 ? t("spline.prompt.firstCv") : t("spline.prompt.nextCv"),
      basePoint: controls[controls.length - 1],
      keywords: controls.length >= 2 ? ["Undo"] : [],
      onPreview: (p, ghost) => previewCv(ghost, [...controls, p]),
    });
    if (res.kind === "cancelled") break;
    if (res.kind === "keyword") {
      controls.pop();
      continue;
    }
    // A repeated pick is a zero-length step in the net; harmless to the curve,
    // but it is never what a drafter meant, so it is dropped rather than stored.
    if (!controls.some((q) => dist(q, res.point) <= 0)) controls.push({ ...res.point });
  }
  if (controls.length < 2) return;
  const nurbs = clampedUniform(controls);
  const b = bsplineOf(nurbs);
  const points = sampleBSplineWithin(b, defaultSampleTolerance(b)).points;
  if (points.length < 2) return;
  ctx.commit([makeSpline(ctx.nextId(), { points, closed: false }, ctx.drawing.activeLayer, nurbs)], "Spline");
}

/** A clamped, uniform NURBS through a control net — see `controlVertices`. */
export function clampedUniform(controls: Point[]): SplineNurbs {
  const degree = Math.min(3, controls.length - 1);
  const n = controls.length;
  const spans = n - degree;
  const knots: number[] = [];
  for (let i = 0; i <= degree; i++) knots.push(0);
  for (let i = 1; i < spans; i++) knots.push(i);
  for (let i = 0; i <= degree; i++) knots.push(spans);
  return { degree, controls: controls.map((p) => ({ ...p })), knots };
}

/** The curve a control net would make, plus the net itself as a guide. */
function previewCv(ghost: GhostBuffer, controls: Point[]): void {
  if (controls.length >= 2) ghost.polyline(controls);
  if (controls.length < 2) return;
  const b = bsplineOf(clampedUniform(controls));
  if (bsplineRefusal(b)) return;
  ghost.polyline(sampleBSplineWithin(b, defaultSampleTolerance(b)).points);
}
