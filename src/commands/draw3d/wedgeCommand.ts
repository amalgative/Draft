import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { cornerSolid } from "./boxCommand";

/**
 * WEDGE — a box cut diagonally (spec.md §16.10: "As BOX; the wedge slopes down
 * along its length from the first corner").
 *
 * **"As BOX" is BOX's flow, called rather than copied** (`cornerSolid`): its
 * **Center** (the wedge's middle in 3D, owner 2026-10-19), **Cube** and
 * **Length**, their previews, refusals and the shared height prompt. Only the
 * primitive and its bearing are WEDGE's own. Where the modes put the "first
 * corner", which is the high one:
 * - about a **Center**, the corner given is the LOW end's, and the first corner
 *   is its mirror through the centre — the wedge slopes down TOWARDS the pick;
 * - **Cube** and **Length** lay their sides out from the first corner, so it is
 *   where the typed lengths start: the low-X end for a positive length, the
 *   high-X end for a typed negative one — the slope runs down the typed
 *   direction, as the default's runs down from the first pick.
 *
 * **Which corner is high is carried by `rotation`, not by a flag.** The
 * primitive always puts its high edge at local −X; a wedge whose first corner is
 * the +X one is that same wedge turned round. A stored direction flag would be a
 * second way to express an orientation the entity already has, and the two would
 * eventually disagree — ROTATE would turn one and not the other.
 */
export const wedgeCommand: CommandDef = {
  id: "draw3d.wedge",
  title: "Wedge",
  aliases: ["wedge", "we"],

  run: (ctx) =>
    cornerSolid(ctx, {
      undo: "Wedge",
      refuse: (c) => c.echo(t("wedge.refuse.cornersAlike"), "error"),
      // The ridge, drawn on the first corner's edge, so the preview shows
      // WHICH way the wedge slopes before the height is even asked for.
      ridge: true,
      shape: (rect, length, width, height) => ({
        // The high edge lives at local −X. When the first corner is the
        // greater-X one — along the UCS's X — half a turn is what puts the
        // slope the right way round.
        rotation: rect.along >= 0 ? rect.bearing : rect.bearing + Math.PI,
        primitive: { kind: "wedge", length, width, height },
      }),
    }),
};
