import { t } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { BlockRefEntity, Entity, SolidEntity } from "../../engine/scene/entity";
import { DEFAULT_APPEARANCE, makeLine, solidFacesOf } from "../../engine/scene/entity";
import { makeBlockRefFields, type BlockDefinition } from "../../engine/scene/block";
import { flatshot, type FlatEdge } from "../../engine/render3d/flatshot";
import { currentView } from "../../engine/render3d/currentView";
import { PRESET_VIEWS, parsePresetView, presetLabel, type PresetView, type ViewAngles } from "../../engine/render3d/views";
import type { Layer } from "../../engine/scene/layer";
import { pt } from "../../engine/geometry/vec";
import { blocked, needsSolids } from "../availability";

/**
 * FLATSHOT — the model becomes a drawing (spec.md §16.14).
 *
 * **The command the whole of §16 is for.** Everything before it produces bodies;
 * this is the one that turns them back into linework a sheet can carry, and
 * §16.0 is blunt about why that matters: "a model that cannot become a drawing
 * is not doing Draft's job".
 *
 * The projection itself is `render3d/flatshot.ts`. What lives here is everything
 * about putting the result INTO the drawing: which view, which layers, and the
 * block it arrives as.
 */

/** Layers the projection is written to. §16.14: they come from settings. */
const VISIBLE_LAYER = "FLATSHOT";
const HIDDEN_LAYER = "FLATSHOT-HIDDEN";

/**
 * A tolerance fine enough that a projection MEASURES.
 *
 * §16.9 makes facets a display artefact, and a drawing is not display — a
 * dimension put on this linework is read off a sheet. Tessellating at the 3D
 * pane's working tolerance would leave a projected circle visibly polygonal at
 * plot scale.
 */
const TOLERANCE = 0.005;

/** Ask which view to project from, defaulting to the one the 3D pane is on. */
async function chooseView(ctx: CommandContext, from: ViewAngles): Promise<ViewAngles | null> {
  const res = await ctx.getValue({
    prompt: t("flatshot.prompt.presetView"),
    keywords: ["Top", "Bottom", "Front", "Back", "Left", "Right", "SW", "SE", "NE", "NW"],
  });
  if (res.kind !== "keyword") return null;
  const preset = parsePresetView(res.keyword);
  return preset ? PRESET_VIEWS[preset] : from;
}

export const flatshotCommand: CommandDef = {
  id: "draw3d.flatshot",
  title: "Flatshot",
  aliases: ["flatshot", "fshot"],

  unavailable: needsSolids,

  async run(ctx) {
    if (blocked(flatshotCommand, ctx)) return;
    // EVERY visible solid, not a selection. §16.14 projects "the current 3D
    // view", and a view does not have a selection — anything standing in front
    // of something else hides it whether or not the drafter picked it, and a
    // projection of half a model would be a drawing of a building with a wall
    // missing.
    const solids = [...ctx.drawing.modelSpace().all()].filter(
      (e): e is SolidEntity => e.type === "solid" && ctx.drawing.visible(e),
    );
    let view = currentView(ctx.drawing.id);
    for (;;) {
      const where = await ctx.getPoint({
        prompt: t("flatshot.prompt.insertionPoint"),
        keywords: ["View"],
        onPreview: (p, ghost) => ghost.marker(p),
      });
      if (where.kind === "keyword") {
        const chosen = await chooseView(ctx, view);
        if (chosen) view = chosen;
        continue;
      }
      if (where.kind !== "point") return;

      const shot = flatshot(
        solids.map((s) => solidFacesOf(s, TOLERANCE)),
        view,
      );
      if (!shot.visible.length && !shot.hidden.length) {
        ctx.echo(t("flatshot.refuse.empty"), "error");
        return;
      }

      // §16.14: "Layer, colour and linetype of the generated geometry come from
      // settings, not from the source solids, since drawing conventions for a
      // projection are a drawing decision." Two layers, and the obscured one
      // carries a dashed linetype so it reads as hidden work the moment it
      // lands — a drafter who wants it gone turns the layer off.
      // `addLayer` is a no-op when the layer already exists, so a second
      // projection reuses the drafter's own settings for these rather than
      // resetting them — which is what "come from settings" has to mean once
      // there is no settings surface to come from yet.
      ctx.drawing.addLayer(projectionLayer(VISIBLE_LAYER, "Continuous"));
      ctx.drawing.addLayer(projectionLayer(HIDDEN_LAYER, "Hidden"));

      const geometry: Entity[] = [
        ...lines(ctx, shot.visible, VISIBLE_LAYER),
        ...lines(ctx, shot.hidden, HIDDEN_LAYER),
      ];

      // A BLOCK, as §16.14 says: the projection is one object a drafter can
      // place, move and erase as a unit, and exploding it is how they get at the
      // individual lines. Named for the view it came from, so two projections of
      // the same model do not overwrite one another.
      const name = uniqueName(ctx, `FLATSHOT-${labelOf(view).replace(/\s+/g, "").toUpperCase()}`);
      const def: BlockDefinition = {
        id: name,
        name,
        // The projection's own centre, so the block lands centred on the point
        // that was picked rather than wherever the model happens to sit in world
        // space — which for a survey-coordinate model is off the sheet entirely.
        basePoint: centreOf(shot),
        entities: geometry,
      };
      if (!ctx.drawing.setBlock(def)) {
        ctx.echo(t("flatshot.refuse.noBlock"), "error");
        return;
      }

      const ref: BlockRefEntity = {
        id: ctx.nextId(),
        layerId: ctx.drawing.activeLayer,
        ...DEFAULT_APPEARANCE,
        ...makeBlockRefFields(def.id, where.point),
      };
      ctx.commit([ref], "Flatshot");
      ctx.echo(
        t("flatshot.echo.made", {
          visible: shot.visible.length,
          hidden: shot.hidden.length,
          view: labelOf(view),
          name,
        }),
      );
      return;
    }
  },
};

/**
 * A layer for projected linework.
 *
 * §16.14 wants these to come from settings. ⚠ **§11.1's settings PANEL exists —
 * what is missing is entries for these**, which is a smaller job than the older
 * phrasing here implied ("there is no settings surface for them yet") and a
 * different one: the surface is built and waiting. These defaults are the
 * drafting convention they would hold:
 * solid for what is seen, dashed for what is not. Recorded in `spec.md` rather
 * than left to be discovered.
 */
function projectionLayer(id: string, linetype: string): Layer {
  return {
    id,
    name: id,
    color: "#d8dce3",
    lineweight: 0.25,
    linetype,
    on: true,
    frozen: false,
    locked: false,
    plot: true,
  };
}

/** The projected edges as line entities on a layer. */
function lines(ctx: CommandContext, edges: readonly FlatEdge[], layerId: string): Entity[] {
  return edges.map((e) => makeLine(ctx.nextId(), pt(e.a.x, e.a.y), pt(e.b.x, e.b.y), layerId));
}

/** The middle of the projection's own extent. */
function centreOf(shot: { visible: readonly FlatEdge[]; hidden: readonly FlatEdge[] }) {
  const all = [...shot.visible, ...shot.hidden];
  const xs = all.flatMap((e) => [e.a.x, e.b.x]);
  const ys = all.flatMap((e) => [e.a.y, e.b.y]);
  return pt(
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...ys) + Math.max(...ys)) / 2,
  );
}

/** The nearest preset's name, or the angles, for the block name and the echo. */
function labelOf(view: ViewAngles): string {
  for (const [key, angles] of Object.entries(PRESET_VIEWS)) {
    if (
      Math.abs(angles.azimuth - view.azimuth) < 1e-6 &&
      Math.abs(angles.elevation - view.elevation) < 1e-6
    ) {
      return presetLabel(key as PresetView);
    }
  }
  return "current";
}

/**
 * A name no definition is using yet.
 *
 * §16.14 says regenerating REPLACES the projection, and this is the other half
 * of that sentence: two flatshots of the same view are two drawings until the
 * drafter says otherwise, so the second gets its own name rather than silently
 * redefining the first — which would move every reference already placed.
 */
function uniqueName(ctx: CommandContext, base: string): string {
  if (!ctx.drawing.block(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!ctx.drawing.block(candidate)) return candidate;
  }
}
