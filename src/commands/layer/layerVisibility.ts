import { t, tPlural } from "../../i18n/t";
import { UpdateLayersCommand } from "../../engine/commands/layerCommands";
import type { Layer, LayerId } from "../../engine/scene/layer";
import type { CommandContext, CommandDef } from "../types";

/**
 * §7.1's layer visibility, driven by PICKING AN OBJECT rather than by naming a
 * layer (requested 2026-09-02 — the gap list against other CAD programs).
 *
 * ⚠⚠ **`LAYER` already does all four of these by NAME, and that is exactly why
 * these exist.** A drafter looking at a wall they want out of the way knows what
 * it IS, not what layer somebody put it on; asking them to read the layer off
 * the Properties palette and type it back is the step these commands delete. It
 * is the same relationship `MATCHPROP` has to setting each property by hand —
 * not a second implementation, a second DOOR, and the work still goes through
 * one undoable step.
 *
 * ⚠ **One step for the whole gesture** — see `UpdateLayersCommand`. Picking
 * three objects on three layers is one action, and three entries on the undo
 * stack would need three Ctrl+Zs to undo one click.
 *
 * ⚠ **No `LAYUNISO`, and that is a decision rather than an omission.** Other CAD
 * programs have one because their `LAYON` also turns on layers that were already off
 * before the isolate. Draft's `LAYON` has the same blunt behaviour, so the asymmetry
 * is real — but it is not a ONE-WAY DOOR: `LAYON` restores visibility, and `LAYER`
 * turns individual layers back off by name. A command that remembered the state from
 * before an isolate would be the first piece of per-command memory in the app, and
 * it is not worth inventing until somebody has isolated twice and missed it.
 */

/** The layers the selected objects sit on, de-duplicated. */
async function layersOfSelection(
  ctx: CommandContext,
  prompt: string,
): Promise<Set<LayerId> | null> {
  const sel = await ctx.getSelection({ prompt, useExisting: true });
  if (sel.kind !== "selection") return null;
  const ids = new Set<LayerId>();
  for (const id of sel.ids) {
    const e = ctx.drawing.get(id);
    if (e) ids.add(e.layerId);
  }
  if (!ids.size) {
    // ⚠ Reachable: a selection can hold ids of entities erased since it was
    // made. Saying so beats a command that ran and changed nothing.
    ctx.echo(t("layerVis.refuse.noLayers"), "error");
    return null;
  }
  return ids;
}

/**
 * Apply per-layer patches as one step. False when there was nothing to do.
 *
 * ⚠ **It does not echo the RESULT, and the first version did** — through a
 * `(count) => string` callback, which put a `ctx.echo(someFunction(n))` at the
 * one call site and made `echoInventory` report the whole file as unkeyed. That
 * guard reads a CALL FORM and cannot see that a string was keyed by a lambda
 * passed in from four lines away; it was right about the shape. Each command
 * says its own sentence with its own key, where the guard can read it.
 */
function applyTo(
  ctx: CommandContext,
  changes: { id: LayerId; patch: Partial<Omit<Layer, "id">> }[],
  label: string,
): boolean {
  if (!changes.length) {
    ctx.echo(t("layerVis.echo.nothingToDo"));
    return false;
  }
  ctx.history.execute(new UpdateLayersCommand(ctx.drawing, changes, label));
  return true;
}

export const layOffCommand: CommandDef = {
  id: "layer.off",
  title: "Layer Off",
  aliases: ["layoff"],

  async run(ctx) {
    const layers = await layersOfSelection(ctx, t("layerVis.prompt.off"));
    if (!layers) return;
    /**
     * ⚠ **The already-off filter is belt and braces, not a live case.** An
     * object on a layer that is off is not selectable — see `LAYISO` below — so
     * a picked layer is always on. Kept because it is what makes the "nothing to
     * do" report honest if that ever changes.
     *
     * ⚠ **The CURRENT layer is allowed to go off, and `LAYER Freeze` refuses
     * the equivalent.** The two are not the same rule: a frozen layer is
     * excluded from regeneration, so drawing onto a frozen current layer is
     * incoherent, while drawing onto one that is merely off is ordinary —
     * other CAD programs do it, warn, and the objects appear when it comes back on.
     */
    const changes = [...layers]
      .filter((id) => ctx.drawing.layer(id)?.on !== false)
      .map((id) => ({ id, patch: { on: false } }));
    if (applyTo(ctx, changes, "Layer off")) {
      ctx.echo(tPlural("layerVis.echo.off", changes.length));
    }
  },
};

export const layOnCommand: CommandDef = {
  id: "layer.on",
  title: "Layer On",
  aliases: ["layon"],

  async run(ctx) {
    /**
     * ⚠ **Every layer, and it asks for nothing.** This is the way BACK from
     * `LAYOFF` and `LAYISO`, and a version that asked which layers to restore
     * would be useless in the one situation it exists for: the drafter cannot
     * see what is missing, which is the whole problem.
     *
     * ⚠ It does NOT thaw. Frozen and off are different states in §7.1 — frozen
     * is excluded from regeneration and extents — and one command quietly doing
     * both would make `LAYER Freeze` impossible to rely on.
     */
    const changes = ctx.drawing
      .layers()
      .filter((l) => !l.on)
      .map((l) => ({ id: l.id, patch: { on: true } }));
    if (applyTo(ctx, changes, "Layer on")) {
      ctx.echo(tPlural("layerVis.echo.on", changes.length));
    }
  },
};

export const layIsoCommand: CommandDef = {
  id: "layer.isolate",
  title: "Layer Isolate",
  aliases: ["layiso"],

  async run(ctx) {
    const keep = await layersOfSelection(ctx, t("layerVis.prompt.isolate"));
    if (!keep) return;
    /**
     * ⚠⚠ **It turns the others OFF and the kept ones ON — and the ON half cannot
     * fire today.** `Drawing.selected` filters on READ by `selectable`, which is
     * false for anything on a layer that is off, so a selection can never hold
     * an object whose layer is invisible. The kept layers are therefore always
     * on already.
     *
     * ⚠ **Written as one expression anyway, and said out loud rather than
     * trimmed.** `on: keep.has(l.id)` is the whole rule for what isolate MEANS,
     * and special-casing it down to "turn the others off" would encode today's
     * selection filter into a command that has no business knowing about it. I
     * shipped a comment claiming this rescued a blank screen; two tests written
     * to prove it failed, which is what found the filter.
     */
    const changes = ctx.drawing
      .layers()
      .filter((l) => (keep.has(l.id) ? !l.on : l.on))
      .map((l) => ({ id: l.id, patch: { on: keep.has(l.id) } }));
    if (applyTo(ctx, changes, "Layer isolate")) {
      ctx.echo(tPlural("layerVis.echo.isolated", keep.size));
    }
  },
};

export const layFreezeCommand: CommandDef = {
  id: "layer.freeze",
  title: "Layer Freeze",
  aliases: ["layfrz"],

  async run(ctx) {
    const layers = await layersOfSelection(ctx, t("layerVis.prompt.freeze"));
    if (!layers) return;
    /**
     * ⚠⚠ **The CURRENT layer is refused, which is `LAYER Freeze`'s own rule** —
     * a frozen layer is excluded from regeneration, so drawing onto one is
     * incoherent. Refusing here rather than skipping it silently: a drafter who
     * picked an object on the current layer asked for something, and a command
     * that quietly did three of their four picks would be worse than one that
     * says which it would not do.
     */
    if (layers.has(ctx.drawing.activeLayer)) {
      ctx.echo(t("layer.refuse.freezeCurrent"), "error");
      return;
    }
    const changes = [...layers]
      .filter((id) => ctx.drawing.layer(id)?.frozen !== true)
      .map((id) => ({ id, patch: { frozen: true } }));
    if (applyTo(ctx, changes, "Layer freeze")) {
      ctx.echo(tPlural("layerVis.echo.frozen", changes.length));
    }
  },
};
