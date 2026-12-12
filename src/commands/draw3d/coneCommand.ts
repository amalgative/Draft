import type { Quaternion } from "../../engine/scene/solid";
import type { CommandDef } from "../types";
import type { SolidEntity } from "../../engine/scene/entity";
import { DEFAULT_APPEARANCE } from "../../engine/scene/entity";
import { getBaseCircle, getTaperedHeight } from "./prompts";

/**
 * CONE — a circular base tapering to a point or to a smaller circle
 * (spec.md §16.10: "As CYLINDER, plus a **Top radius** keyword that makes it a
 * frustum").
 *
 * Its prompts are literally CYLINDER's, shared from `prompts.ts`, because the
 * spec defines them by reference and two prompts that are specified as one must
 * not be able to drift.
 *
 * The top radius is a STORED parameter, so a cone becomes a frustum by editing
 * one number rather than being redrawn (§16.9 — the history is the definition).
 */
export const coneCommand: CommandDef = {
  id: "draw3d.cone",
  title: "Cone",
  aliases: ["cone"],

  async run(ctx) {
    // CYLINDER's base circle, 3P, 2P and Ttr included (`getBaseCircle`).
    const base = await getBaseCircle(ctx);
    if (!base) return;
    const { center, radius } = base;

    // The solid the prompts make — the preview and the commit both come from here.
    const cone = (height: number, topRadius: number, id: string, tilt?: Quaternion): SolidEntity => ({
      id,
      type: "solid",
      layerId: ctx.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      at: { ...center },
      // A circle is rotation-invariant in plan, so this is genuinely zero rather
      // than a value nobody set.
      rotation: 0,
      tilt,
      primitive: { kind: "cone", radius, topRadius, height },
    });

    const top = await getTaperedHeight(
      ctx,
      center,
      (r, ghost) => {
        ghost.circle(center, radius);
        ghost.circle(center, r);
      },
      (h, r) => cone(h, r, "preview"),
    );
    if (!top) return;

    ctx.commit([cone(top.height, top.topRadius, ctx.nextId(), top.tilt)], "Cone");
  },
};
