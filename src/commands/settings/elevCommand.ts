import { t } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * ELEV — the Z new geometry is created at (spec.md §16.8, §16.1).
 *
 * The first user-facing piece of the third dimension, and deliberately the
 * cheapest: it adds no entity type and changes no rendering. The 2D pane is a
 * top view (§16.1), so elevated geometry draws exactly where it always did —
 * which is correct, and is why this can land long before anything renders in 3D.
 *
 * Sets BOTH of §16.8's current values, as the conventional ELEV does. Thickness
 * was left unasked in 4.0 because nothing could draw the surfaces it describes
 * and a prompt with no consequence is worse than a missing one; the 3D pane can
 * draw them now, so it is asked.
 */
export const elevCommand: CommandDef = {
  id: "settings.elev",
  title: "Elevation",
  aliases: ["elev", "elevation"],

  async run(ctx) {
    const current = ctx.drawing.currentElevation;
    // `getValue`, not `getDistance` (plan.md §4's table): an elevation is a
    // signed ordinate, not a length from a base point. A basement slab is at a
    // negative Z, and a distance request has neither a base point to measure
    // from nor any business accepting a negative.
    const res = await ctx.getValue({
      prompt: t("elev.prompt.elevation", { current }),
      defaultValue: current,
    });
    if (res.kind !== "value") return;

    ctx.drawing.currentElevation = res.value;

    const currentThickness = ctx.drawing.currentThickness;
    // Signed for the same reason as elevation: a thickness may extrude DOWNWARD
    // from its plane (§16.8), so this is a value, not a distance.
    const th = await ctx.getValue({
      prompt: t("elev.prompt.thickness", { current: currentThickness }),
      defaultValue: currentThickness,
    });
    if (th.kind === "value") ctx.drawing.currentThickness = th.value;

    const z = ctx.drawing.currentElevation;
    // ⚠⚠ This was `const t`, shadowing the translator. `noShadowedT` could not
    // see it: that guard only judges files which IMPORT `t`, and this one
    // imported nothing from i18n until the line below was written. A shadow in
    // an unmigrated file is invisible until the moment somebody migrates it.
    const thickness = ctx.drawing.currentThickness;
    ctx.echo(
      t("elev.echo.set", { z, thickness }) +
        (thickness !== 0
          ? t("elev.note.surfaces")
          : z !== 0
            ? t("elev.note.atZ")
            : t("elev.note.flat")),
    );
  },
};
