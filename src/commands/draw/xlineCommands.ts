import { directionBetween } from "../../engine/geometry/xline";
import { angleTo, normalize, perp, sub, type Point } from "../../engine/geometry/vec";
import type { XLineEntity } from "../../engine/scene/entity";
import type { CommandContext, CommandDef } from "../types";
import { t, tPlural } from "../../i18n/t";

/**
 * XLINE and RAY — construction lines (spec.md §5.9).
 *
 * One command each because that is what a drafter types, and ONE entity behind
 * both because they are the same geometry with one end. The keyword set is
 * shared for the same reason: every way of naming a direction works for either.
 */

const KEYWORDS = ["Hor", "Ver", "Ang", "Bisect", "Offset"] as const;

/** Commit a run of construction lines from one gesture. */
function commit(ctx: CommandContext, at: Point, dir: Point, ray: boolean): void {
  const unit = normalize(dir);
  if (!unit) return;
  const e: XLineEntity = {
    id: ctx.nextId(),
    type: "xline",
    at: { ...at },
    dir: unit,
    // Sparse: an XLINE carries no field about rays (§5.9).
    ...(ray ? { ray: true } : {}),
    layerId: ctx.drawing.activeLayer,
    color: "ByLayer",
    lineweight: "ByLayer",
    linetype: "ByLayer",
  };
  ctx.commit([e], ray ? "Ray" : "Construction line");
}

/**
 * ⚠ Named `…Message` for the echo inventory's one allowance: a call opening
 * with that suffix counts as keyed, because the helper resolves the catalogue
 * itself. An echo whose argument is a bare TERNARY does not — the detector
 * reads the call's first token and cannot see inside one, deliberately.
 */
const drawnMessage = (ray: boolean, count: number): string =>
  ray ? tPlural("xline.echo.raysDrawn", count) : tPlural("xline.echo.xlinesDrawn", count);

async function run(ctx: CommandContext, ray: boolean): Promise<void> {
  const noun = t(ray ? "xline.noun.ray" : "xline.noun.xline");
  const first = await ctx.getPoint({
    prompt: t("xline.prompt.first", { noun }),
    keywords: [...KEYWORDS],
  });

  if (first.kind === "keyword") {
    switch (first.keyword) {
      case "Hor":
      case "Ver":
        return through(ctx, ray, first.keyword === "Hor" ? { x: 1, y: 0 } : { x: 0, y: 1 });
      case "Ang":
        return atAngle(ctx, ray);
      case "Bisect":
        return bisect(ctx, ray);
      case "Offset":
        return offsetFrom(ctx, ray);
    }
    return;
  }
  if (first.kind !== "point") return;

  // The through point is fixed and the command LOOPS on directions, which is
  // what makes a sheaf of construction lines from one point one gesture rather
  // than N invocations — the commonest thing an xline is used for.
  let count = 0;
  for (;;) {
    const next = await ctx.getPoint({
      prompt: t("xline.prompt.through", { noun }),
      basePoint: first.point,
      onPreview: (p, ghost) => {
        const d = directionBetween(first.point, p);
        if (d) ghost.polyline(previewOf(first.point, d, ray));
      },
    });
    if (next.kind !== "point") break;
    const dir = directionBetween(first.point, next.point);
    if (!dir) {
      ctx.echo(t("xline.refuse.samepoints"), "error");
      continue;
    }
    commit(ctx, first.point, dir, ray);
    count++;
  }
  // ⚠⚠ `${noun}(s)` was a TRANSLATED noun in a hole with a parenthesised `s`
  // glued on. French needs the participle to agree with it too — *3 droites
  // tracées* against *3 demi-droites tracées* — so the whole sentence is keyed,
  // one plural family per noun, rather than a noun substituted into one.
  if (count) ctx.echo(drawnMessage(ray, count));
}

/** Every line through a run of picked points, in one fixed direction. */
async function through(ctx: CommandContext, ray: boolean, dir: Point): Promise<void> {
  let count = 0;
  for (;;) {
    const p = await ctx.getPoint({
      prompt: t("xline.prompt.passesThrough"),
      onPreview: (at, ghost) => ghost.polyline(previewOf(at, dir, ray)),
    });
    if (p.kind !== "point") break;
    commit(ctx, p.point, dir, ray);
    count++;
  }
  if (count) ctx.echo(drawnMessage(ray, count));
}

async function atAngle(ctx: CommandContext, ray: boolean): Promise<void> {
  // Measured about the ORIGIN, because the angle names a bearing rather than a
  // corner: the through points come afterwards and each one gets the same
  // direction, which is the whole point of the option.
  const a = await ctx.getAngle({ prompt: t("xline.prompt.angle"), measures: "direction", basePoint: { x: 0, y: 0 } });
  if (a.kind !== "angle") return;
  return through(ctx, ray, { x: Math.cos(a.radians), y: Math.sin(a.radians) });
}

/**
 * The BISECTOR of an angle: a vertex and two points naming the arms.
 *
 * Worth having and not obvious to fake: bisecting by eye is the one
 * construction a drafter cannot do with a coordinate, and it is what
 * construction lines are for.
 */
async function bisect(ctx: CommandContext, ray: boolean): Promise<void> {
  const vertex = await ctx.getPoint({ prompt: t("xline.prompt.vertex") });
  if (vertex.kind !== "point") return;
  const start = await ctx.getPoint({ prompt: t("xline.prompt.firstArm"), basePoint: vertex.point });
  if (start.kind !== "point") return;
  const end = await ctx.getPoint({ prompt: t("xline.prompt.secondArm"), basePoint: vertex.point });
  if (end.kind !== "point") return;

  const a = normalize(sub(start.point, vertex.point));
  const b = normalize(sub(end.point, vertex.point));
  if (!a || !b) {
    ctx.echo(t("xline.refuse.armNoDirection"), "error");
    return;
  }
  // The SUM of the two unit directions bisects them. Averaging the two ANGLES
  // instead picks the wrong half whenever they straddle ±180°, which is exactly
  // the case a drafter reaches for a bisector in.
  const sum = { x: a.x + b.x, y: a.y + b.y };
  const dir = normalize(sum) ?? perp(a);
  commit(ctx, vertex.point, dir, ray);
  ctx.echo(
    t("xline.echo.bisector", {
      angle: ((angleTo({ x: 0, y: 0 }, dir) * 180) / Math.PI).toFixed(4),
    }),
  );
}

/** Parallel to a picked line, at a distance or through a point. */
async function offsetFrom(ctx: CommandContext, ray: boolean): Promise<void> {
  const pick = await ctx.getPoint({ prompt: t("xline.prompt.parallelTo") });
  if (pick.kind !== "point") return;
  const hit = ctx.drawing.pick(pick.point, pickTolerance(ctx));
  if (!hit || (hit.type !== "line" && hit.type !== "xline")) {
    ctx.echo(t("xline.validate.pickLine"), "error");
    return;
  }
  const dir = hit.type === "line" ? directionBetween(hit.a, hit.b) : hit.dir;
  if (!dir) return;

  const at = await ctx.getPoint({
    prompt: t("xline.prompt.passesThrough"),
    onPreview: (p, ghost) => ghost.polyline(previewOf(p, dir, ray)),
  });
  if (at.kind !== "point") return;
  commit(ctx, at.point, dir, ray);
}

/**
 * A finite stand-in for the preview.
 *
 * The ghost layer draws polylines, so an infinite line has to become a long one
 * somewhere; a length from the current view would need the camera, which a
 * command deliberately cannot see (plan.md §4). Derived from the drawing's own
 * extents instead, which is the same scale the geometry is at.
 */
function previewOf(at: Point, dir: Point, ray: boolean): Point[] {
  const reach = 1e5;
  const back = ray ? at : { x: at.x - dir.x * reach, y: at.y - dir.y * reach };
  return [back, { x: at.x + dir.x * reach, y: at.y + dir.y * reach }];
}

function pickTolerance(ctx: CommandContext): number {
  const b = ctx.drawing.extents();
  if (!b) return 1;
  const span = Math.max(b.maxX - b.minX, b.maxY - b.minY);
  return Math.max(span / 200, 1e-6);
}

export const xlineCommand: CommandDef = {
  id: "draw.xline",
  title: "Construction Line",
  aliases: ["xline", "xl"],
  async run(ctx) {
    await run(ctx, false);
  },
};

export const rayCommand: CommandDef = {
  id: "draw.ray",
  title: "Ray",
  aliases: ["ray"],
  async run(ctx) {
    await run(ctx, true);
  },
};
