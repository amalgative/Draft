import { t } from "../../i18n/t";
import { makeLine, type LineEntity } from "../../engine/scene/entity";
import type { CommandDef } from "../types";

/**
 * LINE (spec.md §5.1).
 *
 * Creates INDEPENDENT segments, not a polyline. The command loops: each
 * committed endpoint becomes the next start point, until Enter/Escape.
 *
 * This is the reference implementation of the coroutine model (plan.md §4).
 * Note what is absent — no pointer handlers, no state enum, no per-command
 * transparency support. `Close` and `Undo` are ordinary keywords in an ordinary
 * loop, and the rubber band is one `onPreview` line.
 */
export const lineCommand: CommandDef = {
  id: "draw.line",
  title: "Line",
  aliases: ["line", "l"],

  async run(ctx) {
    const first = await ctx.getPoint({ prompt: t("line.prompt.first") });
    if (first.kind !== "point") return;

    const start = first.point;
    let prev = start;
    /** Committed this invocation, newest last — the Undo keyword pops this. */
    const drawn: LineEntity[] = [];

    for (;;) {
      const res = await ctx.getPoint({
        prompt: t("prompt.nextPoint"),
        keywords: ["Close", "Undo"],
        basePoint: prev,
        onPreview: (p, ghost) => ghost.line(prev, p),
      });

      if (res.kind === "cancelled") break;

      if (res.kind === "keyword") {
        if (res.keyword === "Undo") {
          const last = drawn.pop();
          if (!last) {
            ctx.echo(t("line.refuse.noSegmentsToUndo"), "error");
            continue;
          }
          // Step back inside the command. This is NOT the global undo — it
          // rewinds the in-progress run only (spec.md §4.5).
          ctx.erase([last.id]);
          prev = last.a;
          continue;
        }
        if (res.keyword === "Close") {
          // Needs at least one segment, or "closing" would draw a zero-length
          // line back onto the start point.
          if (!drawn.length) {
            ctx.echo(t("line.refuse.needSegment"), "error");
            continue;
          }
          const closing = makeLine(ctx.nextId(), prev, start, ctx.drawing.activeLayer);
          ctx.commit([closing], "Line");
          break;
        }
      }

      if (res.kind === "point") {
        // A zero-length segment is meaningless geometry and would break later
        // operations (offset normals, trim parameterisation) — reject it rather
        // than committing a degenerate entity.
        if (res.point.x === prev.x && res.point.y === prev.y) continue;
        const seg = makeLine(ctx.nextId(), prev, res.point, ctx.drawing.activeLayer);
        ctx.commit([seg], "Line");
        drawn.push(seg);
        prev = res.point;
      }
    }
  },
};
