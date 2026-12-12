import { UpdateLayerCommand } from "../../engine/commands/layerCommands";
import {
  nearestLineweight,
  STANDARD_LINETYPES,
  STANDARD_LINEWEIGHTS,
  linetypeByName,
} from "../../engine/scene/linetype";
import { useSettingsStore } from "../../state/settingsStore";
import { bus } from "../../ipc/bus";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { CommandContext, CommandDef } from "../types";

/**
 * LINETYPE, LWEIGHT and LTSCALE (spec.md §7.2, §7.3).
 *
 * These set the LAYER's linetype and lineweight rather than an entity's, because
 * entities default to ByLayer and that is where a drafter organises appearance. A
 * per-entity override belongs with the Properties palette (spec.md §14 gap 8).
 */
function findLayer(ctx: CommandContext, name: string) {
  const target = name.trim().toLowerCase();
  return ctx.drawing.layers().find((l) => l.name.toLowerCase() === target);
}

async function pickLayer(ctx: CommandContext, promptKey: StringKey) {
  const res = await ctx.getString({
    // ⚠ The `<default>` is a LAYER NAME — drawing data — so it is substituted
    // and stays retypeable verbatim (§8.1). Only the question moves.
    prompt: t("layer.prompt.pick", {
      what: t(promptKey),
      current: ctx.drawing.layer(ctx.drawing.activeLayer)?.name ?? "",
    }),
    defaultValue: ctx.drawing.layer(ctx.drawing.activeLayer)?.name,
    validate: (v) => (findLayer(ctx, v) ? null : t("layer.refuse.noSuchLayer", { name: v.trim() })),
  });
  if (res.kind !== "string") return null;
  return findLayer(ctx, res.value) ?? null;
}

/**
 * ⚠ Named `…Message` for the echo inventory's one allowance: a call opening with
 * that suffix counts as keyed, because the helper resolves the catalogue itself.
 * `ctx.echo(cond ? t(a) : t(b))` does NOT — that detector reads the call's first
 * token and cannot see into a ternary, which is deliberate over-inclusiveness.
 */
const layerWeightMessage = (name: string, mm: number): string =>
  useSettingsStore.getState().drafting.showLineweights
    ? t("style.echo.layerWeightSet", { name, mm })
    : t("style.echo.layerLineweightHairline", { name, mm, command: "LWT" });

const plinegenMessage = (continuous: boolean): string =>
  continuous ? t("style.echo.plinegenContinuous") : t("style.echo.plinegenRestart");

export const linetypeCommand: CommandDef = {
  id: "style.linetype",
  title: "Linetype",
  aliases: ["linetype", "lt", "ltype"],

  async run(ctx) {
    ctx.echo(t("style.echo.availableLinetypes"));
    // ⚠ `l.description` is the linetype table's own prose and lives in
    // `engine/scene/linetype.ts` — a producer OUTSIDE this directory, and the
    // seventh in five slices. It is keyed there.
    for (const l of STANDARD_LINETYPES) {
      ctx.echo(t("style.echo.linetypeRow", { name: l.name.padEnd(12), description: t(l.descriptionKey) }));
    }

    const layer = await pickLayer(ctx, "layer.pick.restyle");
    if (!layer) return;

    const res = await ctx.getString({
      prompt: t("style.prompt.layerLinetype", { current: layer.linetype }),
      defaultValue: layer.linetype,
      validate: (v) =>
        linetypeByName(v)
          ? null
          : t("style.refuse.noSuchLinetypeHint", { name: v.trim(), command: "LINETYPE" }),
    });
    if (res.kind !== "string") return;

    const lt = linetypeByName(res.value)!;
    ctx.history.execute(
      new UpdateLayerCommand(ctx.drawing, layer.id, { linetype: lt.name }, "Layer linetype"),
    );
    bus.emit("theme:changed", undefined);
    ctx.echo(t("style.echo.layerLinetype", { name: layer.name, linetype: lt.name }));
  },
};

export const lineweightCommand: CommandDef = {
  id: "style.lineweight",
  title: "Lineweight",
  aliases: ["lweight", "lw"],

  async run(ctx) {
    const layer = await pickLayer(ctx, "layer.pick.restyle");
    if (!layer) return;

    ctx.echo(t("style.echo.standardWeights", { weights: STANDARD_LINEWEIGHTS.join(", ") }));
    const res = await ctx.getValue({
      prompt: t("style.prompt.layerLineweight", { current: layer.lineweight }),
      defaultValue: layer.lineweight,
      validate: (v) =>
        v >= 0 && v <= 2.11 ? null : t("style.validate.lineweightRange", { min: 0, max: 2.11 }),
    });
    if (res.kind !== "value") return;

    // Snapped to the standard ladder: lineweights are physical pen widths, and an
    // arbitrary value would not correspond to anything a plotter can produce
    // (spec.md §7.3).
    const mm = nearestLineweight(res.value);
    if (mm !== res.value) ctx.echo(t("style.echo.snapped", { mm }));

    ctx.history.execute(
      new UpdateLayerCommand(ctx.drawing, layer.id, { lineweight: mm }, "Layer lineweight"),
    );
    bus.emit("theme:changed", undefined);
    // ⚠ TWO keys rather than one with an optional tail — rule 3. `LWT` is a
    // typed command name and is substituted.
    ctx.echo(layerWeightMessage(layer.name, mm));
  },
};

export const ltscaleCommand: CommandDef = {
  id: "style.ltscale",
  title: "Linetype Scale",
  aliases: ["ltscale", "lts"],

  /**
   * ⚠⚠ **It sets the DRAWING's, not a preference.** A dash pattern is stated in
   * drawing units, so the multiplier that makes it readable is a fact about this
   * drawing — held in settings it was one value across every file a drafter
   * opened, and a metric part opened after an architectural plan drew its hidden
   * edges with the plan's 48. See `Drawing.ltscale`.
   */
  async run(ctx) {
    const current = ctx.drawing.ltscale;
    const res = await ctx.getValue({
      prompt: t("style.prompt.ltscale", { current }),
      defaultValue: current,
      validate: (v) => (v > 0 ? null : t("style.validate.ltscalePositive")),
    });
    if (res.kind !== "value") return;

    ctx.drawing.ltscale = res.value;
    bus.emit("theme:changed", undefined);
    ctx.echo(t("style.echo.ltscaleSet", { command: "LTSCALE", value: res.value }));
  },
};

/** PLINEGEN — continuous dash pattern across polyline vertices (spec.md §7.2). */
export const plinegenCommand: CommandDef = {
  id: "style.plinegen",
  title: "Polyline Generation",
  aliases: ["plinegen"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.continuousPolylinePattern;
    const res = await ctx.getValue({
      // ⚠ TWO keys: the STATE is the predicate, and a language where it agrees
      // cannot fill one sentence with both (rule 1).
      prompt: current ? t("style.prompt.plinegenOn") : t("style.prompt.plinegenOff"),
      keywords: ["Continuous", "Restart"],
    });
    if (res.kind !== "keyword") return;
    const continuousPolylinePattern = res.keyword === "Continuous";
    useSettingsStore.getState().setDrafting({ continuousPolylinePattern });
    bus.emit("theme:changed", undefined);
    ctx.echo(plinegenMessage(continuousPolylinePattern));
  },
};

