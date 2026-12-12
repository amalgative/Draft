import { makePolyline } from "../../engine/scene/entity";
import type { Entity, PolyVertex } from "../../engine/scene/entity";
import { SketchTrail } from "../../engine/geometry/sketchTrail";
import type { Point } from "../../engine/geometry/vec";
import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * SKETCH (spec.md §5.15) — freehand. Pen down, move, pen up.
 *
 * ⚠ **This reverses a verdict the command register had recorded.** SKETCH was
 * filed under *Skip* with MLINE, SPELL and SETVAR as "legacy, superseded, or a
 * directory of things reachable elsewhere". It was requested on 2026-09-02,
 * and it is not superseded: no other command in Draft places a vertex without
 * being told where, and an irregular natural edge — a contour, a shoreline, a
 * tree line — is not a thing PLINE can be made to draw.
 *
 * ⚠⚠ **This is the first command that wants the MOTION STREAM**, and the
 * contract at the top of `types.ts` says commands "do not receive pointer
 * events". It does not need them: classic SKETCH is pen-DOWN, move, pen-UP —
 * two clicks with motion between — which is exactly two `getPoint` calls with
 * the second one's `onPreview` watching the cursor. So the shape other CAD
 * programs already use is the shape this architecture already serves, and no new
 * request kind is added. *(That matters beyond tidiness: a new request kind
 * would have to be taught to `session.pickIsAnswer`, which every pane asks
 * before doing anything with a click, and a kind missing from that ONE set is
 * how a prompt becomes unclickable while its preview goes on tracking the
 * cursor — the defect §6.3 records.)*
 *
 * ⚠ **It makes POLYLINES** (§5.2), not an entity type — §5.13's REVCLOUD took
 * the same decision for the same reason.
 */
export const sketchCommand: CommandDef = {
  id: "draw.sketch",
  title: "Sketch",
  aliases: ["sketch"],

  async run(ctx) {
    /**
     * ⚠ **Asked FIRST and defaulted**, because it is the one answer that
     * depends on the drawing's scale rather than on the hand. The same argument
     * as REVCLOUD's arc length: 2mm increments on a site plan record a straight
     * run as a thousand collinear points, and on a detail they record a curve
     * as three.
     */
    const incRes = await ctx.getValue({
      prompt: t("sketch.prompt.increment", { size: String(DEFAULT_INCREMENT) }),
      defaultValue: DEFAULT_INCREMENT,
      // Validated at the prompt rather than refused after, so the drafter can
      // still type another one. A zero increment records every cursor sample.
      validate: (v) => (v > 0 ? null : t("sketch.refuse.increment")),
    });
    if (incRes.kind !== "value") return;
    const increment = incRes.value;

    const strokes: Entity[] = [];
    let coarsened = false;

    // The pen goes down and up as many times as the drafter likes; the whole
    // session is ONE undoable step (§5.15). A coastline drawn in six passes is
    // six entities and one Ctrl+Z — the rule §7.1's layer-visibility commands
    // set, because the intermediate states are arrangements nobody chose to
    // look at (§4.2).
    for (;;) {
      const down = await ctx.getPoint({
        prompt: strokes.length
          ? t("sketch.prompt.penDownAgain")
          : t("sketch.prompt.penDown"),
      });
      /**
       * ⚠⚠ **Ending HERE keeps the strokes.** The pen is up and what is drawn
       * is finished work; discarding several minutes of freehand tracing
       * because the drafter pressed Escape to say "done" is the one ordering in
       * which this command loses something that cannot simply be redrawn. Same
       * reasoning as CUTCLIP's write-before-erase (§7.8).
       */
      if (down.kind !== "point") break;

      // ⚠ Read PER STROKE rather than once, so `SKETCHMAX` typed in another
      // pane mid-command takes effect on the next stroke rather than at the
      // next run — the rule every setting-reading command here follows.
      const cap = useSettingsStore.getState().drafting.sketchMaxVertices;
      const trail = new SketchTrail(increment, down.point, cap);
      const up = await ctx.getPoint({
        prompt: t("sketch.prompt.penUp"),
        basePoint: down.point,
        onPreview: (p, ghost) => {
          trail.push(p);
          // The preview IS the trail — there is nothing else to show, and a
          // drafter cannot judge a freehand line they cannot see forming.
          ghost.polyline([...trail.points]);
        },
      });
      // Cancelling DURING a stroke discards that stroke only, and the pen comes
      // back up ready for the next one.
      if (up.kind !== "point") continue;

      const vertices = closeOffAt(trail.points, up.point);
      if (vertices.length < 2) {
        // Pen down and up in the same place. Nothing was drawn, so nothing is
        // committed — but the loop continues, because a misfired click is not a
        // reason to end the command.
        ctx.echo(t("sketch.echo.emptyStroke"));
        continue;
      }
      if (trail.coarsened) coarsened = true;
      strokes.push(makePolyline(ctx.nextId(), vertices, false, ctx.drawing.activeLayer));
    }

    if (!strokes.length) {
      ctx.echo(t("sketch.echo.nothingDrawn"));
      return;
    }

    ctx.commit(strokes, "Sketch");
    ctx.echo(tPlural("sketch.echo.drawn", strokes.length));
    /**
     * ⚠ Said only when it HAPPENED, and said as its own line. A drafter who
     * asked for 2 and silently received 8 would read the vertex spacing as a
     * defect in the command rather than as the budget doing its job (§5.15).
     */
    if (coarsened) ctx.echo(t("sketch.echo.coarsened"));
  },
};

/** A sensible increment for a drawing nobody has told us the scale of. */
const DEFAULT_INCREMENT = 2;

/**
 * The trail plus wherever the pen actually lifted, as polyline vertices.
 *
 * ⚠ The pen-up point is appended REGARDLESS of the increment: the stroke ends
 * where the drafter stopped, and rounding that back to the last sample would
 * leave the line short of the point they were watching the cursor at.
 *
 * ⚠ **Every bulge is ZERO, and that is not a placeholder.** A freehand trail is
 * straight segments between samples — the curve is in the SAMPLING, not in the
 * arcs — so fitting bulges would be inventing curvature the hand never
 * expressed, at a resolution the increment already chose. §5.13's REVCLOUD is
 * the opposite case and carries real ones.
 */
function closeOffAt(points: readonly Point[], end: Point): PolyVertex[] {
  const out: PolyVertex[] = points.map((p) => ({ x: p.x, y: p.y, bulge: 0 }));
  const last = out[out.length - 1];
  if (!last || last.x !== end.x || last.y !== end.y) {
    out.push({ x: end.x, y: end.y, bulge: 0 });
  }
  return out;
}
