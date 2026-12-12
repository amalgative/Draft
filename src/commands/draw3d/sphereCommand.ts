import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import type { SolidEntity } from "../../engine/scene/entity";
import { DEFAULT_APPEARANCE } from "../../engine/scene/entity";
import { getBaseRadius } from "./prompts";

/**
 * SPHERE — centre → radius (spec.md §16.10).
 *
 * The shortest command in §16.10 and the one that broke the section's shape: a
 * sphere is not a base swept upward, so it has no base to stand on the
 * construction plane. `at` is its true CENTRE, which is the point the drafter
 * picked, and half the body therefore sits below the plane. The alternative —
 * lifting it by a radius so it rests on the plane — puts the solid somewhere
 * nobody clicked.
 */
export const sphereCommand: CommandDef = {
  id: "draw3d.sphere",
  title: "Sphere",
  aliases: ["sphere"],

  async run(ctx) {
    const centre = await ctx.getPoint({ prompt: t("solid.prompt.center") });
    if (centre.kind !== "point") return;

    // No "base" qualifier: a sphere has no base, and prompting for one would be
    // the command telling the drafter something untrue about the solid.
    const radius = await getBaseRadius(ctx, centre.point, "");
    if (radius === null) return;

    const solid: SolidEntity = {
      id: ctx.nextId(),
      type: "solid",
      layerId: ctx.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      at: { ...centre.point },
      // A sphere is invariant under every rotation, so this is genuinely zero
      // rather than a value nobody set.
      rotation: 0,
      primitive: { kind: "sphere", radius },
    };
    ctx.commit([solid], "Sphere");
  },
};
