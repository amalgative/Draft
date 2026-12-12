import { t } from "../../i18n/t";
import { ellipseFromAxes, paramFromAngle, type Ellipse } from "../../engine/geometry/ellipse";
import { dist, mid, normalizeAngle } from "../../engine/geometry/vec";
import { makeEllipse } from "../../engine/scene/entity";
import type { CommandContext, CommandDef } from "../types";

/**
 * ELLIPSE (spec.md §5.6). Default mode is Axis, End.
 *
 * Three picks, and the third is a DISTANCE rather than a point: it is
 * "measured perpendicular from the axis", so only its magnitude is meaningful
 * and `getDistance` is the request that says so. Asking for a point would let a
 * drafter type `5` and get direct-distance entry along the cursor direction
 * instead of a half-axis of 5 — silently wrong, which §1.1 treats as worse than
 * failing.
 *
 * **The axes are sorted on commit**, per §5.6: the first two picks may describe
 * the MINOR axis, and `ellipseFromAxes` decides which is which. Nothing
 * downstream ever sees a ratio above 1.
 *
 * **Arc mode prompts for ANGLES**, as §5.6 says, and stores parameters. The two
 * are equal only on a circle, so the conversion is real and lives in
 * `ellipse.ts` — see `angleAtParam` there for why the storage is not the prompt.
 */
export const ellipseCommand: CommandDef = {
  id: "draw.ellipse",
  title: "Ellipse",
  aliases: ["ellipse", "el"],

  async run(ctx) {
    const first = await ctx.getPoint({
      prompt: t("ellipse.prompt.axisEnd"),
      keywords: ["Arc", "Center"],
    });

    if (first.kind === "keyword") {
      if (first.keyword === "Center") return fromCentre(ctx, false);
      if (first.keyword === "Arc") return arcMode(ctx);
      return;
    }
    if (first.kind !== "point") return;

    const second = await ctx.getPoint({
      prompt: t("prompt.otherAxisEndpoint"),
      basePoint: first.point,
      onPreview: (p, ghost) => ghost.line(first.point, p),
    });
    if (second.kind !== "point") return;
    if (dist(first.point, second.point) <= 0) {
      ctx.echo(t("ellipse.refuse.axisNoLength"), "error");
      return;
    }

    // The centre is the MIDPOINT of the two picks in this mode: the picks are
    // the two ENDS of one axis, not a centre and an end. That is the whole
    // difference between Axis-End and the Center mode below.
    const centre = mid(first.point, second.point);
    const shape = await halfAxis(ctx, centre, second.point);
    if (!shape) return;
    commit(ctx, shape);
  },
};

/**
 * The third pick: the other axis's HALF-length, measured from the centre.
 *
 * Shared by Axis-End and Center, which differ only in how the first axis was
 * described. Returns null when the user cancelled or gave something degenerate.
 */
async function halfAxis(
  ctx: CommandContext,
  centre: { x: number; y: number },
  axisEnd: { x: number; y: number },
): Promise<Ellipse | null> {
  const res = await ctx.getDistance({
    prompt: t("ellipse.prompt.otherAxisDist"),
    basePoint: centre,
    // §5.6: "a second axis distance of 0 must be rejected or gracefully degraded
    // to a line — never allowed to collapse the math."
    validate: (v) => (v > 0 ? null : t("ellipse.validate.secondAxis")),
    onPreview: (d, _p, ghost) => {
      const preview = ellipseFromAxes(centre, axisEnd, d);
      if (preview) ghost.ellipse(preview);
    },
  });
  if (res.kind !== "distance") return null;
  const shape = ellipseFromAxes(centre, axisEnd, res.value);
  if (!shape) {
    ctx.echo(t("ellipse.refuse.collapsed"), "error");
    return null;
  }
  return shape;
}

/** Center mode (C): centre first, then ONE axis endpoint, then the other half. */
async function fromCentre(ctx: CommandContext, forArc: boolean): Promise<void> {
  const c = await ctx.getPoint({ prompt: t("ellipse.prompt.center") });
  if (c.kind !== "point") return;

  const axis = await ctx.getPoint({
    prompt: t("ellipse.prompt.axisEndpoint"),
    basePoint: c.point,
    onPreview: (p, ghost) => ghost.line(c.point, p),
  });
  if (axis.kind !== "point") return;
  if (dist(c.point, axis.point) <= 0) {
    ctx.echo(t("ellipse.refuse.atCenter"), "error");
    return;
  }

  const shape = await halfAxis(ctx, c.point, axis.point);
  if (!shape) return;
  if (forArc) return clipToArc(ctx, shape);
  commit(ctx, shape);
}

/**
 * Arc mode (A): define the whole ellipse, then clip it (spec.md §5.6).
 *
 * In that order because the angles in the second half are measured ON the
 * ellipse — there is nothing for a start angle to mean until the shape exists.
 */
async function arcMode(ctx: CommandContext): Promise<void> {
  const first = await ctx.getPoint({
    prompt: t("ellipse.prompt.arcAxisEnd"),
    keywords: ["Center"],
  });
  if (first.kind === "keyword") {
    if (first.keyword === "Center") return fromCentre(ctx, true);
    return;
  }
  if (first.kind !== "point") return;

  const second = await ctx.getPoint({
    prompt: t("prompt.otherAxisEndpoint"),
    basePoint: first.point,
    onPreview: (p, ghost) => ghost.line(first.point, p),
  });
  if (second.kind !== "point") return;
  if (dist(first.point, second.point) <= 0) {
    ctx.echo(t("ellipse.refuse.axisNoLength"), "error");
    return;
  }

  const shape = await halfAxis(ctx, mid(first.point, second.point), second.point);
  if (!shape) return;
  return clipToArc(ctx, shape);
}

/** The two angle prompts that turn a finished ellipse into an arc. */
async function clipToArc(ctx: CommandContext, shape: Ellipse): Promise<void> {
  // Measured from the MAJOR AXIS, not from East, which is what makes "start at
  // 0" mean the end of the long axis on a tilted ellipse rather than a point
  // that depends on how the drawing happens to be oriented. `referenceAngle`
  // is the request field that says so, so a picked point reads the same way a
  // typed number does.
  const tilt = Math.atan2(shape.major.y, shape.major.x);

  const start = await ctx.getAngle({
    prompt: t("ellipse.prompt.startAngle"),
    measures: "turn",
    basePoint: shape.center,
    referenceAngle: tilt,
    onPreview: (radians, _p, ghost) => {
      ghost.ellipse({ ...shape, startParam: paramFromAngle(shape, radians), endParam: undefined });
      ghost.line(shape.center, _p);
    },
  });
  if (start.kind !== "angle") return;
  const startParam = paramFromAngle(shape, start.radians);

  const end = await ctx.getAngle({
    prompt: t("ellipse.prompt.endAngle"),
    measures: "turn",
    basePoint: shape.center,
    referenceAngle: tilt,
    onPreview: (radians, _p, ghost) => {
      const endParam = paramFromAngle(shape, radians);
      // Previewed only when there is a sweep to preview. A zero one reads as a
      // FULL ellipse everywhere below, so drawing it would flash the whole
      // shape at the exact angle where the arc is about to be refused.
      if (!isDegenerate(startParam, endParam)) {
        ghost.ellipse({ ...shape, startParam, endParam });
      }
      ghost.line(shape.center, _p);
    },
  });
  if (end.kind !== "angle") return;
  const endParam = paramFromAngle(shape, end.radians);

  if (isDegenerate(startParam, endParam)) {
    ctx.echo(t("ellipse.refuse.noSweep"), "error");
    return;
  }
  commit(ctx, { ...shape, startParam, endParam });
}

/** Coincident parameters read as a FULL ellipse below, so they cannot be an arc. */
const isDegenerate = (start: number, end: number): boolean =>
  Math.abs(normalizeAngle(end - start)) < 1e-9;

function commit(ctx: CommandContext, shape: Ellipse): void {
  ctx.commit(
    [makeEllipse(ctx.nextId(), shape, ctx.drawing.activeLayer)],
    shape.startParam === undefined ? "Ellipse" : "Elliptical arc",
  );
}
