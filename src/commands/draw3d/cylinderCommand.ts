import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import type { SolidEntity } from "../../engine/scene/entity";
import { DEFAULT_APPEARANCE } from "../../engine/scene/entity";
import { getAxisEndpoint, getBaseCircle, getHeight } from "./prompts";
import { isUpright, type Quaternion } from "../../engine/scene/solid";

/**
 * CYLINDER — a circular prism (spec.md §16.10).
 *
 * The first CURVED solid, and the one that makes §16.9's tessellation trade
 * visible: its edges DRAW faceted, but its bounds, its pick and its snaps are
 * computed from the true circle. Facets are a display artefact and must not
 * reach anything a drafter measures.
 *
 * Prompts mirror CIRCLE's (§5.3) — centre then radius, with Diameter, or 3P,
 * 2P and Ttr — because the plan half of a cylinder is a circle and a drafter
 * should not have to learn a second way to describe one.
 */
export const cylinderCommand: CommandDef = {
  id: "draw3d.cylinder",
  title: "Cylinder",
  aliases: ["cylinder", "cyl"],

  async run(ctx) {
    // Shared with CONE, which §16.10 specifies as "as CYLINDER" — one prompt,
    // so the two cannot drift apart: a centre and a radius, or §5.3's 3P, 2P
    // and Ttr. A zero radius is still rejected with a reason (§6.4's treatment
    // of a zero scale), but it re-prompts rather than discarding the centre
    // point the drafter already picked.
    const base = await getBaseCircle(ctx);
    if (!base) return;
    const { center, radius } = base;

    const baseZ = ctx.drawing.currentElevation;
    // §16.10's **Axis endpoint**, "for a cylinder that is not vertical". It was
    // recorded as waiting for a stored axis; §16.13's tilt is that axis, and
    // §16.2's third ordinate is what lets the endpoint be said out loud.
    // The solid a height makes — the preview and the commit both come from here.
    const cylinder = (height: number, id: string, tilt?: Quaternion): SolidEntity => ({
      id,
      type: "solid",
      layerId: ctx.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      at: { ...center },
      // A circle is rotation-invariant in plan, so this is genuinely zero
      // rather than a value nobody set.
      rotation: 0,
      tilt,
      primitive: { kind: "cylinder", radius, height },
    });
    // §16.10's height, pickable and previewed live (`getHeight`).
    const h = await getHeight(ctx, {
      prompt: t("solid.prompt.heightOr"),
      keywords: ["Axis endpoint"],
      base: center,
      baseZ,
      bodies: (v) => [cylinder(v, "preview")],
      fresh: true,
    });
    if (h.kind === "cancelled") return;

    let height: number;
    let tilt: Quaternion | undefined;
    if (h.kind === "keyword") {
      const axis = await getAxisEndpoint(ctx, center, baseZ);
      if (!axis) return;
      height = axis.height;
      tilt = isUpright(axis.tilt) ? undefined : axis.tilt;
    } else {
      height = h.value;
    }

    ctx.commit([cylinder(height, ctx.nextId(), tilt)], "Cylinder");
  },
};
