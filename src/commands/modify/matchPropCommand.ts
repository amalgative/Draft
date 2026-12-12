import { t, tPlural } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";
import type { Entity } from "../../engine/scene/entity";
import type { CommandDef } from "../types";

/**
 * MATCHPROP (spec.md §6.14) — one of §15's twelve refusals, specified before
 * being built.
 *
 * ⚠ **It copies what the properties ARE, not what they resolve to.** A source
 * whose colour is ByLayer makes its targets ByLayer — not the source layer's
 * colour flattened to a value. §7.1 makes those two different things, and a
 * MATCHPROP that flattened them would quietly sever every target from its layer,
 * which is the opposite of what a drafter matching two objects usually wants.
 *
 * ⚠ **Geometry is never copied**, and neither is anything type-specific. §6.14
 * records that gap: other CAD programs copy text style, dimension style and hatch
 * pattern behind a Settings dialog, §0.1 strikes the dialog, and copying them
 * unconditionally would silently restyle a dimension a drafter meant only to recolour.
 */

/** The five properties §6.14 copies, and nothing else. */
export interface MatchedAppearance {
  layerId: string;
  color: Entity["color"];
  linetype: Entity["linetype"];
  lineweight: Entity["lineweight"];
  /** §13.1b's per-entity override. ABSENT is a value here — it means ByLayer. */
  plotStyle: string | undefined;
}

export const appearanceOf = (e: Entity): MatchedAppearance => ({
  layerId: e.layerId,
  color: e.color,
  linetype: e.linetype,
  lineweight: e.lineweight,
  plotStyle: e.plotStyle,
});

/**
 * Put one appearance onto an entity.
 *
 * ⚠ `plotStyle` is REMOVED when the source has none, not left alone. Copying
 * four properties and silently keeping the fifth would leave two objects that
 * look identical on screen and plot differently — the one difference a drafter
 * cannot see, which is exactly the one MATCHPROP is used to eliminate.
 */
export const withMatched = (e: Entity, a: MatchedAppearance): Entity =>
  ({
    ...e,
    layerId: a.layerId,
    color: a.color,
    linetype: a.linetype,
    lineweight: a.lineweight,
    plotStyle: a.plotStyle,
  }) as Entity;

/** What changed between two appearances, for the echo to name. */
export function differences(from: MatchedAppearance, to: MatchedAppearance): string[] {
  const out: string[] = [];
  if (from.layerId !== to.layerId) out.push("layer");
  if (from.color !== to.color) out.push("color");
  if (from.linetype !== to.linetype) out.push("linetype");
  if (from.lineweight !== to.lineweight) out.push("lineweight");
  if (from.plotStyle !== to.plotStyle) out.push("plot style");
  return out;
}

export const matchPropCommand: CommandDef = {
  id: "modify.matchprop",
  title: "Match Properties",
  aliases: ["matchprop", "ma", "painter"],

  async run(ctx) {
    /**
     * ⚠⚠ **A preselection of ONE object is the SOURCE** — owner, 2026-09-29, and
     * spec.md §6.14. §4.1's noun-verb applied to the command's first noun: the
     * drafter pointed at the object whose look they want, then asked to match it.
     * Until this the preselection was silently taken as the TARGETS instead, after
     * a source pick the drafter had not expected to be asked for.
     *
     * ⚠ SEVERAL preselected objects cannot name a source, so the source is still
     * picked and the preselection answers the target prompt, as before — the
     * reading §6.14 records rather than a choice made here.
     */
    const pre = [...ctx.drawing.selected];
    const preSource = pre.length === 1 ? ctx.drawing.get(pre[0]) : undefined;
    let source = preSource;
    if (!source) {
      const pick = await ctx.getPoint({ prompt: t("matchprop.prompt.from") });
      if (pick.kind !== "point") return;
      source = ctx.drawing.pick(pick.point, 0.5) ?? undefined;
      if (!source) {
        ctx.echo(t("echo.nothingThere"), "error");
        return;
      }
    }
    const wanted = appearanceOf(source);
    const layer = ctx.drawing.layer(wanted.layerId);
    // ⚠ Two whole sentences rather than one with an optional tail: the comma
    // before the plot style is punctuation and belongs to the language.
    const said = {
      type: entityTypeName(source.type),
      layer: layer?.name ?? wanted.layerId,
      color: String(wanted.color),
      linetype: String(wanted.linetype),
      // ⚠ "ByLayer" is a TYPED word and stays canonical, like "Drawing".
      lineweight: wanted.lineweight === -1 ? "ByLayer" : String(wanted.lineweight),
    };
    // ⚠ Branch on the KEY, not on the call — `filletCommands`' settled rule.
    // `ctx.echo(cond ? t(a) : t(b))` reads as an unkeyed echo to anything that
    // inspects the call, and the echo inventory is one such thing.
    ctx.echo(
      t(wanted.plotStyle ? "matchprop.echo.copyingFromPlotStyle" : "matchprop.echo.copyingFrom", {
        ...said,
        plotStyle: wanted.plotStyle ?? "",
      }),
    );

    // ⚠ A preselection that was the SOURCE must not answer this prompt too —
    // it would make the source its own only target.
    const sel = await ctx.getSelection({ prompt: t("matchprop.prompt.to"), useExisting: !preSource });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const targets = sel.ids
      .map((id) => ctx.drawing.get(id))
      // The SOURCE is excluded rather than matched to itself: it is the one
      // object a drafter can be certain they did not mean, and including it
      // would make an ALL selection quietly a no-op on it.
      .filter((e): e is Entity => e !== undefined && e.id !== source!.id);
    if (!targets.length) {
      ctx.echo(t("matchprop.refuse.noTargets"), "error");
      return;
    }

    const changed = targets.filter((e) => differences(appearanceOf(e), wanted).length);
    if (!changed.length) {
      // Named rather than a silent no-op: "nothing happened" and "they already
      // matched" look identical, and only one of them means the command worked.
      ctx.echo(tPlural("matchprop.echo.alreadyMatch", targets.length));
      return;
    }

    ctx.modify(changed, changed.map((e) => withMatched(e, wanted)), "Match properties");
    ctx.echo(
      tPlural(
        changed.length < targets.length ? "matchprop.echo.matchedSome" : "matchprop.echo.matched",
        changed.length,
        { already: targets.length - changed.length },
      ),
    );
  },
};
