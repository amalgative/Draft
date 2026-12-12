import { t } from "../../i18n/t";
import type { Quaternion } from "../../engine/scene/solid";
import type { CommandDef } from "../types";
import type { SolidEntity } from "../../engine/scene/entity";
import { DEFAULT_APPEARANCE } from "../../engine/scene/entity";
import { solidFootprint } from "../../engine/scene/solid";
import { getTaperedHeight } from "./prompts";
import { angleFromUcs } from "../../engine/scene/ucs";

/**
 * PYRAMID — a regular polygon base tapering to a point or a smaller polygon
 * (spec.md §16.10: base centre → **Sides** → base radius, inscribed or
 * circumscribed → height, with a **Top radius** keyword for a frustum).
 *
 * **Inscribed and circumscribed are resolved at INPUT time.** The primitive
 * stores one radius — the circumradius, centre to vertex — rather than a radius
 * plus a flag saying how to read it. A stored flag would mean every consumer of
 * the parameter had to know the convention, and one of them eventually would
 * not; converting once, here, is the same reasoning that keeps storage
 * unit-agnostic (`plan.md` §3.7).
 */
export const pyramidCommand: CommandDef = {
  id: "draw3d.pyramid",
  title: "Pyramid",
  aliases: ["pyramid", "pyr"],

  async run(ctx) {
    const centre = await ctx.getPoint({ prompt: t("solid.prompt.baseCenter") });
    if (centre.kind !== "point") return;

    const s = await ctx.getValue({
      prompt: t("pyramid.prompt.sides"),
      defaultValue: 4,
      validate: (v) =>
        Number.isInteger(v) && v >= 3
          ? null
          : t("pyramid.validate.sides"),
    });
    if (s.kind !== "value") return;
    const sides = s.value;
    /**
     * The base polygon's bearing: the UCS's X, so the pyramid a drafter types in
     * a frame is the same pyramid in it. ⚠ It was 0 — the PLANE's X — and on a
     * UCS turned 30° in plan the base came out turned 30° against the frame it
     * was typed in (measured, fix/066-extrude-tilted). Zero on the World UCS.
     */
    const bearing = angleFromUcs(ctx.drawing.ucs.current, 0);

    // The preview IS the geometry: built by the same function that will draw the
    // committed solid, so a polygon that previews one way and commits another is
    // not expressible.
    const outline = (radius: number) =>
      solidFootprint(centre.point, bearing, {
        kind: "pyramid",
        sides,
        radius,
        topRadius: 0,
        height: 1,
      })[0];

    let circumscribed = false;
    let radius: number | null = null;
    while (radius === null) {
      // Circumscribed means the typed number is the APOTHEM — centre to edge
      // midpoint — so the circumradius is longer by 1/cos(π/n).
      const toCircumradius = (v: number) =>
        circumscribed ? v / Math.cos(Math.PI / sides) : v;

      const r = await ctx.getDistance({
        prompt: t(circumscribed ? "pyramid.prompt.baseRadiusCircumscribed" : "pyramid.prompt.baseRadiusInscribed"),
        keywords: ["Inscribed", "Circumscribed"],
        basePoint: centre.point,
        validate: (v) => (v > 0 ? null : t("solid.validate.radiusPositive")),
        onPreview: (v, _p, ghost) => ghost.polyline(outline(toCircumradius(v))),
      });
      if (r.kind === "distance") radius = toCircumradius(r.value);
      else if (r.kind === "keyword") circumscribed = r.keyword === "Circumscribed";
      else return;
    }

    const base = radius;
    // The solid the prompts make — the preview and the commit both come from here.
    const pyramid = (height: number, topRadius: number, id: string, tilt?: Quaternion): SolidEntity => ({
      id,
      type: "solid",
      layerId: ctx.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      at: { ...centre.point },
      // Zero puts the first vertex straight up, which is where the polygon
      // helper places it; ROTATE turns the pyramid from there. Measured from
      // the UCS's X (`bearing` above).
      rotation: bearing,
      // §16.10 offers Axis endpoint only for CYLINDER and CONE, but the prompt
      // is shared and a leaning pyramid is no harder to store than a leaning
      // cone — refusing it here would be an omission with no reason behind it.
      tilt,
      primitive: { kind: "pyramid", sides, radius: base, topRadius, height },
    });

    const top = await getTaperedHeight(
      ctx,
      centre.point,
      (r, ghost) => {
        ghost.polyline(outline(base));
        if (r > 0) ghost.polyline(outline(r));
      },
      (h, r) => pyramid(h, r, "preview"),
    );
    if (!top) return;

    ctx.commit([pyramid(top.height, top.topRadius, ctx.nextId(), top.tilt)], "Pyramid");
  },
};
