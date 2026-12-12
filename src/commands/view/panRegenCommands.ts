import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { bus } from "../../ipc/bus";

/**
 * PAN and REGEN — two commands §15's alias table has promised since Phase 0
 * (spec.md §2.1, §15.4).
 *
 * **The sixth time this project has found a command named in §15 with nothing
 * behind it**, after SPLINE, XLINE, PLAN, ordinate/DIMCONTINUE/DIMBASELINE and
 * Phase 5's whole node graph. Found by Phase C's menu work rather than by anyone
 * looking: a generated View menu asked the registry for `P` and `RE` and neither
 * existed.
 *
 * PAN is the more interesting of the two, because it is not a missing feature —
 * **panning has always worked.** It works by dragging the middle button, and by
 * nothing else. That is precisely the defect the audit exists to find: an
 * executable action whose only door is a mouse, so it cannot be typed, cannot be
 * bound, and cannot be reached by anything driving Draft.
 */

/**
 * PAN — move the view by a displacement (spec.md §2.1).
 *
 * **Two points, not a drag.** The conventional PAN is a realtime grab, and a grab is a
 * pointer gesture that no command line and no driver can express. Its `-PAN`
 * takes a base point and a second point, which is the same displacement stated
 * in a way that can be typed — so that is what this is, and the realtime drag
 * stays exactly where it was on the middle button.
 *
 * **TRANSPARENT**, like ZOOM beside it (§4.3): a drafter halfway through a LINE
 * must be able to pan to see where the next point goes, and a pan that cancelled
 * the line would be one nobody uses.
 */
export const panCommand: CommandDef = {
  id: "view.pan",
  title: "Pan",
  aliases: ["pan", "p"],
  transparent: true,

  async run(ctx) {
    const from = await ctx.getPoint({ prompt: t("pan.prompt.basePoint") });
    if (from.kind !== "point") return;

    const to = await ctx.getPoint({
      prompt: t("pan.prompt.secondPoint"),
      basePoint: from.point,
      onPreview: (p, ghost) => ghost.line(from.point, p),
    });
    if (to.kind !== "point") return;

    // The view moves so that the base point ends up where the second point is,
    // which means the CONTENT travels by the displacement and the camera by its
    // negative. Getting that backwards is the classic pan bug and it looks
    // plausible either way, so it is stated here rather than left to the sign.
    const dx = to.point.x - from.point.x;
    const dy = to.point.y - from.point.y;
    bus.emit("view:panBy", { dx, dy });
    ctx.echo(t("pan.echo.panned", { dx: round(dx), dy: round(dy) }));
  },
};

/**
 * REGEN — recompute what is derived, and redraw (spec.md §15.4).
 *
 * In a tool whose derived geometry is recomputed inside the mutation (§3.10),
 * REGEN is not the load-bearing command it is in other CAD programs, where it
 * rebuilt the display list. It is still worth having and worth being HONEST
 * about: it re-runs the annotation pass and repaints, which is a real thing to
 * reach for when a style edit or a units change has left something stale, and it
 * is a thing a drafter arriving from other CAD programs will type on reflex.
 *
 * What it deliberately does NOT do is invent work. There is no display list to
 * rebuild, so it says what it did rather than implying more.
 */
export const regenCommand: CommandDef = {
  id: "view.regen",
  title: "Regenerate",
  aliases: ["regen", "re", "regenall"],

  async run(ctx) {
    ctx.drawing.recomputeAllDimensions();
    bus.emit("theme:changed", undefined);
    ctx.echo(t("regen.echo.done"));
  },
};

const round = (v: number): number => Math.round(v * 1e4) / 1e4;
