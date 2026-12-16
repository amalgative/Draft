import { t, tPlural } from "../../i18n/t";
import { bus } from "../../ipc/bus";
import {
  presetLabel,
  PRESET_VIEWS,
  parsePresetView,
  type PresetView,
} from "../../engine/render3d/views";
import { currentCamera } from "../../engine/render3d/currentView";
import { visualStyleLabel, type VisualStyle } from "../../engine/render3d/visualStyle";
import { viewNameProblem, type NamedView } from "../../engine/scene/namedView";
import { MODEL_SPACE } from "../../engine/scene/layout";
import { useSettingsStore } from "../../state/settingsStore";
import { applyVisualStyle } from "./visualStyleCommands";
import { applyLightingPreset, getLightingState, updateLightingState } from "../../engine/render3d/lightingRig";
import { paneStyle, styleRefusedFor2d, styleTarget } from "../../engine/render3d/paneStyle";
import { fmtLen } from "../format";
import type { CommandContext, CommandDef } from "../types";
import type { Drawing } from "../../engine/scene/drawing";

/**
 * VIEW — the ten presets, and NAMED views (spec.md §16.4, closing §14 gap 3).
 *
 * The presets need no saving and come first in the keyword list because they are
 * what a drafter types most. Everything after them is §16.4's other half: Save,
 * Restore, Delete, Rename and `?`.
 *
 * **What a view holds is more than a camera**, and that is the part worth
 * getting right: a restore that put the camera back and left the drafter in a
 * different UCS and a different visual style has not restored the view they
 * saved. The record is in `engine/scene/namedView.ts`, where it can be checked
 * without a renderer in the way.
 *
 * Transparent, so a user mid-command can look at their model from another angle
 * without throwing the command away (§4.3).
 */
const PRESET_KEYWORDS = ["Top", "Bottom", "Front", "Back", "Left", "Right", "SW", "SE", "NE", "NW"];
const VIEW_KEYWORDS = ["Save", "Restore", "Delete", "Rename", "?"];

export const viewPresetCommand: CommandDef = {
  id: "view.preset",
  title: "View",
  aliases: ["view", "v", "vpoint"],
  transparent: true,

  async run(ctx) {
    const res = await ctx.getValue({
      prompt: t("view.prompt.preset"),
      keywords: [...PRESET_KEYWORDS, ...VIEW_KEYWORDS],
    });
    if (res.kind !== "keyword") return;

    const preset = parsePresetView(res.keyword) as PresetView | null;
    if (preset) {
      // Emitted rather than called: the 3D pane may not be open, and VIEW must
      // not be the thing that decides to open it — that is what `3D` is for. A
      // preset chosen with no pane simply reaches nobody, which is the honest
      // outcome.
      bus.emit("view3d:preset", { view: preset });
      ctx.echo(t("view.echo.presetSet", { view: presetLabel(preset) }));
      return;
    }

    switch (res.keyword) {
      case "Save":
        return save(ctx);
      case "Restore":
        return restore(ctx);
      case "Delete":
        return remove(ctx);
      case "Rename":
        return rename(ctx);
      case "?":
        return report(ctx);
    }
  },
};

/**
 * Save the current way of looking at the drawing.
 *
 * The camera comes from `currentView`, which is where the panes publish what
 * they are showing — the same singleton FLATSHOT reads, for the same reason.
 * Everything else comes from the drawing and the settings, and that is the
 * point: a view is a snapshot of state that already exists, not a new kind of
 * state to keep in step.
 */
/** The style of the pane a save should record — the active one (§16.18). */
const activePaneStyle = (drawingId: string, fallback: VisualStyle): VisualStyle =>
  paneStyle(styleTarget(drawingId)) ?? fallback;

/**
 * Capture and save the current 2D/3D camera, visual style, lighting preset, and
 * UCS as a named view bookmark — shared by `VIEW Save` and `ViewsPanel`.
 */
export function saveCurrentNamedView(
  drawing: Drawing,
  rawName: string,
  echo: (text: string, kind?: "info" | "error") => void,
): boolean {
  const name = rawName.trim();
  const problem = viewNameProblem(name);
  if (problem) {
    echo(problem, "error");
    return false;
  }
  const rig = getLightingState();
  const view: NamedView = {
    // ⚠ THIS drawing's pane: the active pane may be one in another tab, and
    // this record is saved in this drawing's file (`currentView.ts`).
    ...currentCamera(drawing.id),
    name,
    // The ACTIVE pane's style (§16.7, §16.18).
    visualStyle: activePaneStyle(drawing.id, useSettingsStore.getState().drafting.visualStyle),
    lightingPreset: rig.preset,
    ucs: drawing.ucs.current,
    space: drawing.activeSpace,
    ...(rig.projection === "perspective" ? { projection: rig.projection, fov: rig.fov } : {}),
    ...(rig.clipPlane.enabled ? { clipPlane: { ...rig.clipPlane } } : {}),
  };
  const overwriting = drawing.views.get(view.name) !== null;
  drawing.views.save(view);
  echo(t(overwriting ? "view.echo.replaced" : "view.echo.saved", { name: view.name }));
  return true;
}

async function save(ctx: CommandContext): Promise<void> {
  const existing = ctx.drawing.views.list();
  const name = await ctx.getString({
    prompt: existing.length
      ? t("view.prompt.nameForCurrentWith", { names: existing.map((v) => v.name).join("/") })
      : t("view.prompt.nameForCurrent"),
    validate: (v) => viewNameProblem(v),
  });
  if (name.kind !== "string") return;
  saveCurrentNamedView(ctx.drawing, name.value, (text, kind) => ctx.echo(text, kind));
}

/**
 * Restore a named view — the shared body (spec.md §16.4, §11.4).
 *
 * **Exported, because the Views panel restores by CLICKING and this is the one
 * path.** §11.4's rule is that nothing a panel does is reachable only by
 * clicking; restoring a view is reachable by typing `VIEW Restore`, and a panel
 * row that calls the same function satisfies the rule. A panel that reimplemented
 * these four steps would not — it would drop the UCS, or the rebuild, or the
 * space check, and nothing would say so.
 *
 * Takes an `echo` rather than a `CommandContext`, because a panel has no context
 * and the only thing this needs from one is somewhere to report.
 */
export function restoreNamedView(
  drawing: Drawing,
  picked: NamedView,
  echo: (text: string, kind?: "info" | "error") => void,
  spaceLabel: (space: string) => string,
): void {
  // §9's spaces are separate things to look at, so a view of a sheet is not a
  // view of the model. Refused rather than switching space underneath the
  // drafter, which would move a camera they are not looking at and leave them
  // somewhere they did not ask to be.
  if (picked.space !== drawing.activeSpace) {
    echo(t("view.refuse.otherSpace", { name: picked.name, space: spaceLabel(picked.space) }), "error");
    return;
  }

  drawing.setUcs(picked.ucs);
  // Through VS's own setter, not the store directly: setting the style is two
  // things — the value, and a REBUILD, because §16.7's styles differ in which
  // edges they draw and not only in their materials. Driving the app is what
  // found that; a restore that wrote the value alone left the widget saying
  // Shaded over a wireframe.
  //
  // ⚠ NOT while the 2D pane has the border (decided 2026-10-06): the view is
  // restored INTO the 2D pane, which has no style, and the last 3D pane is not
  // the one being restored — so the style is skipped, as VS refuses there.
  if (!styleRefusedFor2d(drawing.id)) {
    applyVisualStyle(picked.visualStyle, styleTarget(drawing.id));
    if (picked.lightingPreset) {
      applyLightingPreset(picked.lightingPreset);
    }
    if (picked.projection !== undefined || picked.clipPlane !== undefined) {
      updateLightingState({
        projection: picked.projection ?? "orthographic",
        ...(picked.fov !== undefined ? { fov: picked.fov } : {}),
        clipPlane: picked.clipPlane
          ? { ...picked.clipPlane }
          : { enabled: false, axis: "z", offset: 0, flipped: false },
      });
    }
  }
  bus.emit("view:restore", picked);
  // The 2D pane is a fixed top view (§3.1, §16.1), so a view saved looking from
  // anywhere else restores its window there and NOT its direction. Said out
  // loud: a restore that silently drops half of what it restored is worse than
  // one that reports it.
  echo(
    t(isTopDown(picked) ? "view.echo.restored" : "view.echo.restoredTopOnly", {
      name: picked.name,
    }),
  );
}

async function restore(ctx: CommandContext): Promise<void> {
  const picked = await pick(ctx, t("view.prompt.restoreWhich"));
  if (!picked) return;
  restoreNamedView(ctx.drawing, picked, ctx.echo, (space) => spaceName(ctx, space));
}

async function remove(ctx: CommandContext): Promise<void> {
  const picked = await pick(ctx, t("view.prompt.deleteWhich"));
  if (!picked) return;
  ctx.drawing.views.remove(picked.name);
  ctx.echo(t("view.echo.deleted", { name: picked.name }));
}

async function rename(ctx: CommandContext): Promise<void> {
  const picked = await pick(ctx, t("view.prompt.renameWhich"));
  if (!picked) return;
  const to = await ctx.getString({
    prompt: t("view.prompt.newNameFor", { name: picked.name }),
    validate: (v) => viewNameProblem(v),
  });
  if (to.kind !== "string") return;
  const problem = ctx.drawing.views.rename(picked.name, to.value);
  if (problem) {
    ctx.echo(problem, "error");
    return;
  }
  ctx.echo(t("view.echo.renamed", { from: picked.name, to: to.value.trim() }));
}

function report(ctx: CommandContext): void {
  const saved = ctx.drawing.views.list();
  if (!saved.length) {
    ctx.echo(t("view.echo.noneSavedWithPresets"));
    return;
  }
  ctx.echo(tPlural("view.count.named", saved.length));
  for (const v of saved) {
    ctx.echo(
      t(v.space === MODEL_SPACE ? "view.list.row" : "view.list.rowInSpace", {
        name: v.name,
        direction: describeDirection(v),
        height: fmtLen(v.halfHeight * 2),
        style: visualStyleLabel(v.visualStyle),
        ucs: v.ucs.name ?? t("view.use.unnamedUcs"),
        space: spaceName(ctx, v.space),
      }),
    );
  }
}

/** Ask which saved view, refusing a name that is not one. */
async function pick(ctx: CommandContext, prompt: string): Promise<NamedView | null> {
  const saved = ctx.drawing.views.list();
  if (!saved.length) {
    ctx.echo(t("view.refuse.noneSaved"), "error");
    return null;
  }
  const which = await ctx.getString({
    prompt: t("view.prompt.pickWith", { prompt, names: saved.map((v) => v.name).join("/") }),
    validate: (v) =>
      saved.some((s) => s.name.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("view.validate.noSuchView"),
  });
  if (which.kind !== "string") return null;
  return ctx.drawing.views.get(which.value);
}

const spaceName = (ctx: CommandContext, space: string): string =>
  space === MODEL_SPACE ? t("view.space.model") : (ctx.drawing.layout(space)?.name ?? t("view.space.aLayout"));

/** Is this view looking straight down, i.e. the one the 2D pane can show whole? */
const isTopDown = (v: NamedView): boolean =>
  Math.abs(v.elevation - PRESET_VIEWS.top.elevation) < 1e-6;

/**
 * A preset's NAME where the direction is one of them, and angles otherwise.
 *
 * "Top" tells a drafter more than two angles in radians ever will, and most
 * saved views are taken from a preset because that is how a drafter gets to a
 * usable angle in the first place.
 */
function describeDirection(v: NamedView): string {
  for (const key of Object.keys(PRESET_VIEWS) as PresetView[]) {
    const p = PRESET_VIEWS[key];
    if (Math.abs(p.azimuth - v.azimuth) < 1e-6 && Math.abs(p.elevation - v.elevation) < 1e-6) {
      return presetLabel(key);
    }
  }
  const deg = (r: number) => `${((r * 180) / Math.PI).toFixed(1)}°`;
  return `${deg(v.azimuth)}/${deg(v.elevation)}`;
}
