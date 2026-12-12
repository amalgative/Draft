import type { CommandDef, CommandContext } from "../types";
import { BY_LAYER, type Inherited } from "../../engine/scene/entity";
import { STANDARD_LINETYPES, STANDARD_LINEWEIGHTS, linetypeByName } from "../../engine/scene/linetype";
import { t } from "../../i18n/t";
import { namedTables } from "../../engine/scene/plotStyle";

/**
 * CECOLOR, CELTYPE and CELWEIGHT — the appearance NEW geometry gets (§7.1, §11.6).
 *
 * Draft had none of these. Every entity was created ByLayer, and the only way to
 * give one its own colour was to draw it and then change it — a defensible
 * position for a layer-disciplined office and a surprising one for everybody
 * else. §11.6's properties bar names all three as things it shows, which is what
 * turned the omission up.
 *
 * **ByLayer is the default and stays the default.** The stamp in `ctx.commit`
 * writes nothing while these are ByLayer, so a drawing that never touches them
 * carries no field and its file is unchanged — the same sparseness rule
 * `elevation` and `thickness` follow.
 *
 * The conventional names, because a drafter who knows the system variable will type it.
 */
async function pickColor(ctx: CommandContext): Promise<Inherited<string> | null> {
  const res = await ctx.getString({
    // ⚠ `ByLayer` is typed back below, so it is substituted and the default
    // stays retypeable verbatim (§8.1).
    prompt: t("style.prompt.color", { byLayer: BY_LAYER, current: ctx.drawing.currentColor }),
    defaultValue: String(ctx.drawing.currentColor),
    validate: (v) =>
      v.trim().toLowerCase() === BY_LAYER.toLowerCase() || /^#?[0-9a-f]{6}$/i.test(v.trim())
        ? null
        : t("style.validate.color", { byLayer: BY_LAYER }),
  });
  if (res.kind !== "string") return null;
  const v = res.value.trim();
  if (v.toLowerCase() === BY_LAYER.toLowerCase()) return BY_LAYER;
  return v.startsWith("#") ? v : `#${v}`;
}

/**
 * ⚠ Named `…Message` for the echo inventory's one allowance: a call opening with
 * that suffix counts as keyed, because the helper resolves the catalogue itself.
 * `ctx.echo(cond ? t(a) : t(b))` does NOT — that detector reads the call's first
 * token and cannot see into a ternary, which is deliberate over-inclusiveness.
 */
const currentColorMessage = (next: Inherited<string>): string =>
  next === BY_LAYER ? t("style.echo.colorByLayer") : t("style.echo.colorSet", { value: next });

const currentLinetypeMessage = (next: string): string =>
  next === BY_LAYER ? t("style.echo.linetypeByLayer") : t("style.echo.linetypeSet", { value: next });

const currentWeightMessage = (next: Inherited<number>): string =>
  next === BY_LAYER ? t("style.echo.lineweightByLayer") : t("style.echo.weightSet", { mm: next });

export const currentColorCommand: CommandDef = {
  id: "style.cecolor",
  title: "Current Color",
  aliases: ["cecolor", "cecolour", "color", "colour"],

  async run(ctx) {
    const next = await pickColor(ctx);
    if (next === null) return;
    ctx.drawing.currentColor = next;
    ctx.echo(currentColorMessage(next));
  },
};

export const currentLinetypeCommand: CommandDef = {
  id: "style.celtype",
  title: "Current Linetype",
  aliases: ["celtype", "cltype"],

  async run(ctx) {
    const names = [BY_LAYER, ...STANDARD_LINETYPES.map((l) => l.name)];
    ctx.echo(t("style.echo.linetypes", { names: names.join(", ") }));
    const res = await ctx.getString({
      prompt: t("style.prompt.linetype", { current: ctx.drawing.currentLinetype }),
      defaultValue: ctx.drawing.currentLinetype,
      validate: (v) =>
        v.trim().toLowerCase() === BY_LAYER.toLowerCase() || linetypeByName(v)
          ? null
          : t("style.refuse.linetypeUnknown", { name: v.trim() }),
    });
    if (res.kind !== "string") return;
    const v = res.value.trim();
    const next = v.toLowerCase() === BY_LAYER.toLowerCase() ? BY_LAYER : linetypeByName(v)!.name;
    ctx.drawing.currentLinetype = next;
    ctx.echo(currentLinetypeMessage(next));
  },
};

export const currentLineweightCommand: CommandDef = {
  id: "style.celweight",
  title: "Current Lineweight",
  aliases: ["celweight", "clweight"],

  async run(ctx) {
    ctx.echo(
      t("style.echo.lineweights", {
        weights: STANDARD_LINEWEIGHTS.join(", "),
        byLayer: BY_LAYER,
      }),
    );
    const res = await ctx.getString({
      prompt: t("style.prompt.lineweight", {
        byLayer: BY_LAYER,
        current: ctx.drawing.currentLineweight,
      }),
      defaultValue: String(ctx.drawing.currentLineweight),
      validate: (v) =>
        v.trim().toLowerCase() === BY_LAYER.toLowerCase() || Number(v) >= 0
          ? null
          : t("style.validate.weightWord", { byLayer: BY_LAYER }),
    });
    if (res.kind !== "string") return;
    const v = res.value.trim();
    const next: Inherited<number> =
      v.toLowerCase() === BY_LAYER.toLowerCase() ? BY_LAYER : Number(v);
    ctx.drawing.currentLineweight = next;
    ctx.echo(currentWeightMessage(next));
  },
};

/**
 * Every plot style NAME the drawing's named tables hold, sorted — the names a
 * drafter can choose from. ⚠ The Properties palette's list and the quick bar's
 * (spec.md §11.6c), so the three surfaces offer one set.
 */
export const plotStyleNames = (ctx: CommandContext): string[] =>
  [
    ...new Set(namedTables(ctx.drawing.plotStyleTables()).flatMap((tbl) => tbl.styles.map((st) => st.name))),
  ].sort();

const currentPlotStyleMessage = (next: string): string =>
  next === BY_LAYER ? t("style.echo.plotStyleByLayer") : t("style.echo.plotStyleSet", { value: next });

/**
 * CPLOTSTYLE — the plot style NEW objects take (spec.md §11.6c, §13.1b; added
 * 2026-10-07). The conventional name, because a drafter who knows it will type it.
 *
 * The typed door to `Drawing.currentPlotStyle`, which the quick bar's Plot
 * style dropdown also sets: one state, two doors.
 *
 * ⚠ **A name must be a style some named table holds** — a typo accepted here
 * would be a plot style that silently falls through to the layer's on every
 * sheet. Matched without case and stored in the table's own spelling, as
 * CELTYPE does for a linetype. ⚠ The CURRENT name is accepted too even when no
 * table holds it (an imported one, or a table since deleted), so the default
 * the prompt offers is always retypeable (§8.1).
 *
 * ⚠ With no named style at all only ByLayer can be chosen, and the echo says
 * how to get one rather than leaving the drafter at a prompt nothing satisfies.
 */
export const currentPlotStyleCommand: CommandDef = {
  id: "style.cplotstyle",
  title: "Current Plot Style",
  aliases: ["cplotstyle"],

  async run(ctx) {
    const current = ctx.drawing.currentPlotStyle;
    const names = plotStyleNames(ctx);
    if (names.length) ctx.echo(t("style.echo.plotStyles", { names: [BY_LAYER, ...names].join(", ") }));
    else ctx.echo(t("style.echo.noPlotStyles", { byLayer: BY_LAYER }));
    const known = current === BY_LAYER ? names : [...new Set([...names, current])];
    const find = (v: string): string | undefined => {
      const k = v.trim().toLowerCase();
      if (k === BY_LAYER.toLowerCase()) return BY_LAYER;
      return known.find((n) => n.toLowerCase() === k);
    };
    const res = await ctx.getString({
      prompt: t("style.prompt.plotStyle", { byLayer: BY_LAYER, current }),
      defaultValue: current,
      validate: (v) => (find(v) !== undefined ? null : t("style.refuse.plotStyleUnknown", { name: v.trim() })),
    });
    if (res.kind !== "string") return;
    const next = find(res.value);
    if (next === undefined) return;
    ctx.drawing.currentPlotStyle = next;
    ctx.echo(currentPlotStyleMessage(next));
  },
};
