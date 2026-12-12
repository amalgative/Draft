import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import type { SolidEntity } from "../../engine/scene/entity";
import { DEFAULT_APPEARANCE } from "../../engine/scene/entity";

/**
 * TORUS — centre → torus radius → tube radius (spec.md §16.10).
 *
 * **The prompt says which radius it means.** §16.10 calls the first one the
 * "overall radius", which could as easily mean the outer reach as the
 * centreline; it is read here as centre-to-tube-centre, matching other CAD programs,
 * and the prompt spells that out rather than leaving a drafter to discover from the
 * result that a torus came out one tube-radius wider than intended.
 *
 * Like SPHERE, `at` is the true CENTRE and the body straddles the construction
 * plane by the tube radius.
 */
export const torusCommand: CommandDef = {
  id: "draw3d.torus",
  title: "Torus",
  aliases: ["torus", "tor"],

  async run(ctx) {
    const centre = await ctx.getPoint({ prompt: t("solid.prompt.baseCenter") });
    if (centre.kind !== "point") return;

    const r = await ctx.getDistance({
      prompt: t("torus.prompt.radius"),
      basePoint: centre.point,
      validate: (v) => (v > 0 ? null : t("solid.validate.radiusPositive")),
      onPreview: (v, _p, ghost) => ghost.circle(centre.point, v),
    });
    if (r.kind !== "distance") return;
    const radius = r.value;

    const tube = await ctx.getDistance({
      prompt: t("torus.prompt.tubeRadius"),
      basePoint: centre.point,
      validate: (v) => (v > 0 ? null : t("torus.validate.tubeRadius")),
      // Both silhouettes, which is what the solid will actually look like in
      // plan — and which shows the hole closing as the tube grows past the ring.
      onPreview: (v, _p, ghost) => {
        ghost.circle(centre.point, radius + v);
        if (radius > v) ghost.circle(centre.point, radius - v);
      },
    });
    if (tube.kind !== "distance") return;

    const solid: SolidEntity = {
      id: ctx.nextId(),
      type: "solid",
      layerId: ctx.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      at: { ...centre.point },
      // Rotationally symmetric about its own axis, so this is genuinely zero.
      rotation: 0,
      primitive: { kind: "torus", radius, tubeRadius: tube.value },
    };
    ctx.commit([solid], "Torus");
  },
};
