import { t } from "../../i18n/t";
import { fmtLen } from "../format";
import type { CommandDef } from "../types";

/**
 * LIMITS — §2.3's grid limits, closing that section's last [OPEN].
 *
 * "Optionally confine the grid to a rectangle rather than drawing to the view
 * edge." Two picked corners, or `ON`/`OFF` to switch an existing rectangle
 * without retyping it.
 *
 * ⚠ **THE LATTICE IS CONFINED AND THE AXES ARE NOT.** §2.3 already makes those
 * separate toggles because they answer different questions — the lattice
 * MEASURES, which is exactly what wants confining to the site, while the axes say
 * where the current frame's origin is and which way it faces. An axis line
 * stopping at a site boundary would say the frame stops there, which is false.
 *
 * ⚠ **This does NOT refuse points outside the rectangle.** The conventional LIMITS
 * carries `LIMCHECK`, which rejects a pick beyond them; §2.3 asks only that the
 * GRID be confined, and the two are different features that happen to share a
 * rectangle. Refusing picks is the larger and more disruptive half — it turns a
 * drawing aid into a modal constraint every command has to honour and every
 * command's tests have to cover — and nothing has asked for it. *(Not built: a
 * point-input constraint, which would go in §16.2's pipeline beside Ortho and
 * the snaps rather than here. What would clear it is somebody wanting it.)*
 *
 * ⚠ **Not to be confused with §2.2's "Limits"**, which is the minimum and
 * maximum ZOOM and is not a command at all. Two features, one word — the same
 * collision §16.2's point filters have with §3.3's selection FILTER, and worth
 * saying in both places rather than in neither.
 */
export const limitsCommand: CommandDef = {
  id: "settings.limits",
  title: "Grid Limits",
  aliases: ["limits", "gridlimits"],

  async run(ctx) {
    const current = ctx.drawing.gridLimits;
    // ⚠⚠ TWO keys, not one sentence with `on`/`off` substituted in. French
    // agrees: *les limites sont activées*, feminine plural, and no substituted
    // word carries that. The `"none set"` third state was never reachable in
    // this sentence anyway — the else branch below says it in its own words.
    ctx.echo(
      current
        ? t(current.on ? "limits.echo.areOn" : "limits.echo.areOff", {
            from: `${fmtLen(current.minX)},${fmtLen(current.minY)}`,
            to: `${fmtLen(current.maxX)},${fmtLen(current.maxY)}`,
          })
        : t("limits.echo.noneSet"),
    );

    const first = await ctx.getPoint({
      // ON and OFF are offered whether or not a rectangle exists, because a
      // prompt whose keywords change with hidden state is one a drafter has to
      // read every time. Answering ON with nothing set says so.
      prompt: t("limits.prompt.lowerLeft"),
      keywords: ["ON", "OFF"],
    });

    if (first.kind === "keyword") {
      if (!current) {
        ctx.echo(t("limits.refuse.noneToToggle"), "error");
        return;
      }
      const on = first.keyword === "ON";
      if (on === current.on) {
        ctx.echo(t(on ? "limits.echo.alreadyOn" : "limits.echo.alreadyOff"));
        return;
      }
      ctx.drawing.gridLimits = { ...current, on };
      ctx.echo(t(on ? "limits.echo.turnedOn" : "limits.echo.turnedOff"));
      return;
    }
    if (first.kind !== "point") return;

    const second = await ctx.getPoint({
      prompt: t("limits.prompt.upperRight"),
      // The rubber band is the feature's whole preview: a drafter picking a site
      // boundary is choosing an AREA, and two markers with nothing between them
      // would make them guess at it.
      onPreview: (p, ghost) => {
        const a = first.point;
        ghost.polyline([
          { x: a.x, y: a.y },
          { x: p.x, y: a.y },
          { x: p.x, y: p.y },
          { x: a.x, y: p.y },
          { x: a.x, y: a.y },
        ]);
      },
    });
    if (second.kind !== "point") return;

    // ⚠ Sorted rather than taken as given. The prompts NAME two corners, and a
    // drafter who picks them the other way round has still described exactly one
    // rectangle — refusing that, or storing minX > maxX and clipping to nothing,
    // would both be worse than the one line that fixes it. §6.13's BREAK takes
    // its two points in either order for the same reason.
    const minX = Math.min(first.point.x, second.point.x);
    const maxX = Math.max(first.point.x, second.point.x);
    const minY = Math.min(first.point.y, second.point.y);
    const maxY = Math.max(first.point.y, second.point.y);

    if (maxX - minX < 1e-9 || maxY - minY < 1e-9) {
      // A degenerate rectangle is refused rather than stored: it clips the
      // lattice to a line or to nothing, which looks exactly like the grid being
      // broken. §2.3 refuses a zero grid spacing for the same reason.
      ctx.echo(t("limits.refuse.degenerate"), "error");
      return;
    }

    ctx.drawing.gridLimits = { minX, minY, maxX, maxY, on: true };
    ctx.echo(
      t("limits.echo.set", { width: fmtLen(maxX - minX), height: fmtLen(maxY - minY) }),
    );
  },
};
