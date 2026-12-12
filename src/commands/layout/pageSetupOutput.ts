import type { Layout } from "../../engine/scene/layout";
import { sheetPlotSettings, sheetSettingsWith } from "../../engine/scene/plotPresets";
import {
  SetDefaultPageSetupCommand,
  SetLayoutPageSetupCommand,
} from "../../engine/commands/layoutCommands";
import { historyFor } from "../../engine/commands/historyFor";
import {
  findSetup,
  marginsRefusal,
  noMargins,
  plotInkOf,
  plotsLineweights,
  uniformMargins,
  withInk,
  type PlotInk,
  type PlotMargins,
  type PlotSettings,
} from "../../ui/common/plotDialogModel";
import { plotModelText } from "../../ui/plotModelText";
import { t } from "../../i18n/t";
import type { CommandContext } from "../types";

/**
 * PAGESETUP's typed door to the PLOT-SETTINGS answers a sheet issues under —
 * `Ink`, `Lineweights`, `Margins` and `Default` (added 2026-10-06).
 *
 * ⚠⚠ **Every change is a command** (§11.1): the Sheet panel and the PLOT dialog
 * reach these, and without this they were reachable ONLY by pointing. Each goes
 * through `SetLayoutPageSetupCommand`, the panel's and the dialog's own engine
 * command, so a typed change is one undo step and one version-log row exactly
 * as a clicked one is — and `sheetSettingsWith` builds the record the panel
 * builds, so the two doors cannot leave a sheet in different states.
 */

/** The typed ink KEYWORDS — canonical in every language (§8.1), read back by `INK_OF`. */
const INK_KEYWORD: Record<PlotInk, string> = { color: "Color", gray: "Gray", mono: "Monochrome" };
const INK_OF: Record<string, PlotInk> = { Color: "color", Gray: "gray", Monochrome: "mono" };

/** The ink's DISPLAY word, through the catalogue — one key each, never substituted. */
const inkWord = (ink: PlotInk): string =>
  ink === "mono" ? t("plot.ink.mono") : ink === "gray" ? t("plot.ink.gray") : t("plot.ink.color");

/**
 * ⚠ The `…Message` helpers exist for the ECHO INVENTORY's one allowance — see
 * `plotStyleCommand.ts`: a ternary of two `t()` calls is invisible to it.
 */
const lineweightsMessage = (on: boolean, name: string): string =>
  on ? t("layout.echo.lineweightsOn", { name }) : t("layout.echo.lineweightsOff", { name });
const marginsMessage = (name: string, m: PlotMargins | undefined): string =>
  m ? t("layout.echo.marginsNow", { name, margins: showMargins(m) }) : t("layout.echo.marginsOff", { name });
const defaultSetupMessage = (name: string | undefined): string =>
  name ? t("plot.msg.defaultSet", { name }) : t("layout.echo.noDefaultPageSetup");

/** Apply one changed answer to the sheet, undoably, and say what it now issues under. */
function issue(ctx: CommandContext, layout: Layout, change: (s: PlotSettings) => PlotSettings): void {
  const next = sheetSettingsWith(ctx.drawing, layout, change);
  historyFor(ctx.drawing).execute(new SetLayoutPageSetupCommand(ctx.drawing, layout.id, next));
}

export async function pageSetupInk(ctx: CommandContext, layout: Layout): Promise<void> {
  const current = plotInkOf(sheetPlotSettings(ctx.drawing, layout).settings);
  const keywords = Object.values(INK_KEYWORD);
  const res = await ctx.getString({
    // ⚠ The default shown is the typed KEYWORD, so it stays retypeable verbatim.
    prompt: t("layout.prompt.ink", { current: INK_KEYWORD[current] }),
    keywords,
    defaultValue: INK_KEYWORD[current],
    validate: (v) =>
      keywords.some((k) => k.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("layout.validate.oneOf", { options: keywords.join(", ") }),
  });
  if (res.kind === "cancelled") return;
  const said = res.kind === "keyword" ? res.keyword : res.value.trim();
  const word = keywords.find((k) => k.toLowerCase() === said.toLowerCase())!;
  const ink = INK_OF[word]!;
  issue(ctx, layout, (s) => withInk(s, ink));
  ctx.echo(t("layout.echo.inkNow", { name: layout.name, ink: inkWord(ink) }));
}

export async function pageSetupLineweights(ctx: CommandContext, layout: Layout): Promise<void> {
  const current = plotsLineweights(sheetPlotSettings(ctx.drawing, layout).settings);
  const res = await ctx.getString({
    prompt: t("layout.prompt.plotLineweights", { current: current ? "On" : "Off" }),
    keywords: ["On", "Off"],
    defaultValue: current ? "On" : "Off",
    validate: (v) =>
      /^(on|off)$/i.test(v.trim()) ? null : t("layout.validate.oneOf", { options: "On, Off" }),
  });
  if (res.kind === "cancelled") return;
  const on = /^on$/i.test((res.kind === "keyword" ? res.keyword : res.value).trim());
  issue(ctx, layout, (s) => {
    // ⚠ ON writes NO field — absent is ON — so a sheet turned back on reads
    // exactly as one that was never turned off.
    const { lineweights: _was, ...rest } = s;
    void _was;
    return on ? rest : { ...rest, lineweights: false };
  });
  ctx.echo(lineweightsMessage(on, layout.name));
}

/** A margin as typed: `Off`, one number for all four sides, or `top,right,bottom,left`. */
export function parseMargins(text: string): PlotMargins | "off" | null {
  const s = text.trim();
  if (/^(off|none)$/i.test(s)) return "off";
  const parts = s.split(",").map((p) => p.trim());
  if (!parts.every((p) => /^(\d+\.?\d*|\.\d+)$/.test(p))) return null;
  const n = parts.map(Number);
  if (n.length === 1) return n[0] === 0 ? "off" : uniformMargins(n[0]!);
  if (n.length === 4) return { top: n[0]!, right: n[1]!, bottom: n[2]!, left: n[3]! };
  return null;
}

const showMargins = (m: PlotMargins | undefined): string =>
  noMargins(m)
    ? "Off"
    : m!.top === m!.right && m!.right === m!.bottom && m!.bottom === m!.left
      ? String(m!.top)
      : `${m!.top},${m!.right},${m!.bottom},${m!.left}`;

export async function pageSetupMargins(ctx: CommandContext, layout: Layout): Promise<void> {
  const current = sheetPlotSettings(ctx.drawing, layout).settings.margins;
  const text = plotModelText();
  const res = await ctx.getString({
    // ⚠ `Off` is a typed KEYWORD and is substituted; the sentence is the language's.
    prompt: t("layout.prompt.margins", { current: showMargins(current), off: "Off" }),
    keywords: ["Off"],
    defaultValue: showMargins(current),
    validate: (v) => {
      const m = parseMargins(v);
      if (m === null) return t("layout.validate.margins", { off: "Off" });
      return m === "off" ? null : marginsRefusal(m, layout.paper.width, layout.paper.height, text);
    },
  });
  if (res.kind === "cancelled") return;
  const m = parseMargins(res.kind === "keyword" ? res.keyword : res.value);
  if (m === null) return;
  issue(ctx, layout, (s) => {
    const { margins: _was, ...rest } = s;
    void _was;
    return m === "off" ? rest : { ...rest, margins: m };
  });
  ctx.echo(marginsMessage(layout.name, m === "off" ? undefined : m));
}

/**
 * `PAGESETUP Apply` — put THIS sheet under a named preset, or under `None`
 * (added 2026-10-06): the Sheet panel's preset row, typed.
 *
 * ⚠ The SAME edit the row makes — `SetLayoutPageSetupCommand` with the sheet's
 * own settings cleared, because applying a named preset means issuing under it
 * (`Layout.settings`). One undo step, one version-log row, either door.
 * `None` lets go of the name, and the sheet then follows the drawing's Default.
 */
export async function pageSetupApply(ctx: CommandContext, layout: Layout): Promise<void> {
  const setups = ctx.drawing.pageSetups();
  if (!setups.length) {
    ctx.echo(t("layout.refuse.noPageSetups"), "error");
    return;
  }
  const current = findSetup(setups, layout.pageSetup)?.name ?? "None";
  ctx.echo(t("layout.echo.pageSetupList", { names: setups.map((s) => s.name).join(", ") }));
  const res = await ctx.getString({
    // ⚠ `None` is typed back, so it is substituted and stays canonical (§8.1).
    prompt: t("layout.prompt.applyPageSetup", { name: layout.name, none: "None", current }),
    defaultValue: current,
    validate: (v) =>
      v.trim().toLowerCase() === "none" || findSetup(setups, v)
        ? null
        : t("layout.refuse.noSuchPageSetup", { name: v.trim() }),
  });
  if (res.kind !== "string") return;
  const wanted = res.value.trim();
  const setup = wanted.toLowerCase() === "none" ? undefined : findSetup(setups, wanted);
  historyFor(ctx.drawing).execute(
    new SetLayoutPageSetupCommand(ctx.drawing, layout.id, { name: setup?.name, settings: undefined }),
  );
  ctx.echo(pageSetupAppliedMessage(layout.name, setup?.name));
}

/**
 * What `PAGESETUP Apply` says it did. ⚠ Exported for the Sheet panel's Preset
 * row, which says the same sentence on the one path the typed command cannot
 * take (`SheetPanel.tsx`'s `applyPreset`).
 */
export const pageSetupAppliedMessage = (name: string, preset: string | undefined): string =>
  preset
    ? t("layout.echo.pageSetupApplied", { name, preset })
    : t("layout.echo.pageSetupReleased", { name });

/** Choose the drawing's DEFAULT page setup — or `None`. */
export async function pageSetupDefault(ctx: CommandContext): Promise<void> {
  const setups = ctx.drawing.pageSetups();
  if (!setups.length) {
    ctx.echo(t("layout.refuse.noPageSetups"), "error");
    return;
  }
  const current = ctx.drawing.defaultPageSetup()?.name ?? "None";
  ctx.echo(t("layout.echo.pageSetupList", { names: setups.map((s) => s.name).join(", ") }));
  const res = await ctx.getString({
    // ⚠ `None` is typed back, so the default shown stays canonical (§8.1).
    prompt: t("layout.prompt.defaultPageSetup", { current }),
    defaultValue: current,
    validate: (v) =>
      v.trim().toLowerCase() === "none" || findSetup(setups, v)
        ? null
        : t("layout.refuse.noSuchPageSetup", { name: v.trim() }),
  });
  if (res.kind !== "string") return;
  const wanted = res.value.trim();
  const setup = wanted.toLowerCase() === "none" ? undefined : findSetup(setups, wanted);
  historyFor(ctx.drawing).execute(new SetDefaultPageSetupCommand(ctx.drawing, setup?.name));
  ctx.echo(defaultSetupMessage(setup?.name));
}
