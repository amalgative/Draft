import type { StringKey } from "../i18n/catalog";
import type { TextEntity, TextHAlign, TextVAlign } from "../engine/scene/entity";
import { fitPanels } from "./ribbonLayout";
import type { ContextGroup } from "./propBarContext";
import { normaliseRuns, segmentsIn } from "../engine/scene/textRuns";
import { VARIES } from "../engine/scene/textProps";
import type { TextHorizontalPlacement, TextVerticalPlacement } from "../engine/scene/dimStyle";
import type { FootInchForm } from "../engine/units/units";
import type { BarSize } from "./barDrag";

/**
 * The pattern scales a drafter reaches for. ⚠ A UI convenience, not an engine
 * fact — which is why it is here rather than beside `STANDARD_LINEWEIGHTS`:
 * those are physical pen widths and this is a list of round numbers.
 */
export const HATCH_SCALES = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10, 25, 50, 100];

/**
 * Offered text heights, in drawing units.
 *
 * ⚠ A PRESET LIST for the same reason `HATCH_SCALES` is one: `SizeSelect` is the
 * editable combobox and `proseInTemplates.test.ts` grants it an i18n exemption
 * on the grounds that Draft has zero callers, naming becoming its first caller
 * as the condition that revokes it. Free numeric entry lives in the Properties
 * palette, where it already lives.
 *
 * ⛔ **The selection's OWN height is always folded in** — `heightOptions` — on
 * `scaleOptions`' rule: a control that silently showed the nearest listed value
 * would misreport the drawing, and the next change would commit that lie.
 */
export const TEXT_HEIGHTS = [1.5, 2, 2.5, 3, 3.5, 5, 7, 10, 14, 20];

/**
 * The justification and vertical options, as LITERAL keys.
 *
 * ⚠⚠ **Not `t(`propBar.opt.hAlign.${v}`)`.** That form typechecks and renders
 * correctly, and `i18n.test.ts`'s orphan sweep reports all seven keys as having
 * no consumer — it greps for the literal, and a template built one never
 * appears. The sweep offers a `TEMPLATED` prefix list for the cases that genuinely
 * cannot be literal (`cmd.`, `entity.type.` — open sets keyed by id), **but each
 * prefix buys silence for everything under it and has to be paid for with a
 * completeness check.** These two sets are closed and three and four long.
 * Spelling them out costs four lines and keeps them inside the sweep.
 *
 * `labelKey: StringKey` is this file's existing idiom — see `SWATCHES` below.
 */
export const H_ALIGNS: { value: TextHAlign; labelKey: StringKey }[] = [
  { value: "left", labelKey: "propBar.opt.hAlign.left" },
  { value: "center", labelKey: "propBar.opt.hAlign.center" },
  { value: "right", labelKey: "propBar.opt.hAlign.right" },
];

export type MarkKey = "bold" | "italic" | "underline";

/**
 * §11.6c's four groups, in bar order — **text before hatch**, the swap
 * requested on 2026-09-11.
 *
 * ⚠⚠ **`object`, not `layer`, since the quick bar (2026-10-07).** The group
 * holds colour, linetype, lineweight and (since fix/109) plot style; the LAYER
 * leads it and never collapses. A `"layer"` still persisted in
 * `collapsedPropBar` from before is simply a key no group answers to.
 *
 * ⚠⚠ **A TABLE, so the keys stay literal.** `jsxChildExpressions.test.ts`
 * refuses a string literal inside a JSX child expression unless it is
 * all-lowercase dotted, and a catalogue key is camelCase — so
 * `{groupToggle("propBar.toggle.object")}` would trip it. **The guard is right about the
 * FORM even though this literal is a key rather than prose**, and relaxing it to
 * exempt anything that IS a key would also exempt
 * `<div>{"propBar.group.layer"}</div>`, which renders the key itself and is a
 * real defect. **Cheaper to keep the guard sharp and pass an id.**
 *
 * ⚠ Literal keys also keep all four inside the orphan sweep, which greps for the
 * quoted string — the same reason `H_ALIGNS` and `MARKS` are tables.
 */
export type GroupId = ContextGroup;

/**
 * ⛔⛔ **ONE name per group, on its TOGGLE — fix/109, 2026-10-31.** The quick
 * bar's second row carried group labels (`Object:`, `Text:`, `Dimension:`,
 * `Hatch options:`) a row below the first row's (`Layer:`, `Text style:`,
 * `Hatch:`), in the same dimmed style, and only the second row's could be
 * clicked: the owner read the first row as *a duplicate that doesn't expand*.
 * The bar is ONE row now and the names live on the toggles alone, each heading
 * its group; the `»` flyout prints them before a group whose toggle stayed on
 * the bar.
 */
export const GROUP_LABELS: Record<GroupId, StringKey> = {
  object: "propBar.toggle.object",
  text: "propBar.toggle.text",
  dim: "propBar.toggle.dim",
  hatch: "propBar.toggle.hatch",
};

/** Each toggle's tooltip: what it puts on the bar. */
export const GROUP_TIPS: Record<GroupId, StringKey> = {
  object: "propBar.tip.toggle.object",
  text: "propBar.tip.toggle.text",
  dim: "propBar.tip.toggle.dim",
  hatch: "propBar.tip.toggle.hatch",
};

/** The flex `gap` between row-2 units — `.propbar-fit`'s, in CSS px. */
export const PROPBAR_GAP = 6;
/** What the `»` button takes from the row, its own gap included. */
export const PROPBAR_MORE_W = 28;

/**
 * How many units fit in `available` pixels — `fitPanels`, the ribbon's rule,
 * with this bar's `»` width. ⚠ Its "at least one" floor is kept: a row that is
 * nothing but `»` would read as broken while holding every control.
 */
export function fitShown(widths: readonly number[], available: number): number {
  return fitPanels(widths, available, PROPBAR_MORE_W);
}

/**
 * ⛔⛔ **Which units stay on the bar — fix/109's one row.** The groups' LEAD units
 * (a toggle and its current value) stay whatever else goes: a toggle behind `»`
 * would be the one control that brings its group back, hidden. So the leads are
 * paid for first, and the room left takes the other units IN ORDER, stopping at
 * the first that does not fit — a run of controls never has a hole in it.
 *
 * ⚠ `null` when everything fits (no `»` either). ⚠ A window too narrow for even
 * the leads falls back to `fitShown` over the leads alone — the layer first, as
 * §11.6's reason for the bar asks — and sends every other unit to the flyout.
 */
export function fitUnits(
  widths: readonly number[],
  lead: readonly boolean[],
  available: number,
): boolean[] | null {
  const total = widths.reduce((a, w) => a + w, 0);
  if (total <= available) return null;
  const leadW = widths.reduce((a, w, i) => a + (lead[i] ? w : 0), 0);
  let budget = available - PROPBAR_MORE_W - leadW;
  if (budget < 0) {
    const leadWidths = widths.filter((_, i) => lead[i]);
    let keep = fitShown(leadWidths, available);
    return lead.map((l) => l && keep-- > 0);
  }
  let open = true;
  return widths.map((w, i) => {
    if (lead[i]) return true;
    if (open && w <= budget) {
      budget -= w;
      return true;
    }
    open = false;
    return false;
  });
}

/**
 * Does the `i`th unit in the flyout need its group's name printed before it?
 * When it is the FIRST of its group there and is not the group's LEAD unit,
 * which carries the group's toggle — and so its name — already.
 */
export function flyoutNeedsLabel(
  units: readonly { key: string; group: ContextGroup }[],
  i: number,
): boolean {
  const u = units[i];
  if (i > 0 && units[i - 1].group === u.group) return false;
  return u.key !== leadKey(u.group);
}

/** The unit key of a group's toggle and lead control. */
export const leadKey = (g: ContextGroup): string => `${g}:lead`;

/**
 * Which of three states a control in the text block is in.
 *
 * ⛔⛔ **Extracted because `renderToStaticMarkup` cannot click.** This repo has
 * no jsdom and no testing-library, so nothing in the suite can open a popup or
 * fire an `onChange` — and the risky part of the text block is not what it
 * renders, it is **which of three things a change DOES.** Left inline, the
 * routing would be reachable only by driving the app, which the licence gate
 * currently prevents. As a function it is eight exhaustive assertions.
 *
 * ⚠ `"off"` is the case worth naming. An empty applicable list is NOT the same
 * as an empty selection: a drafter who has selected a wall and reaches for the
 * height control is acting on the wall, and **quietly changing the current text
 * style instead would answer a question they did not ask.**
 */
export type BarMode = "current" | "selection" | "off";

export function barMode(anySelected: boolean, applicable: number): BarMode {
  if (!anySelected) return "current";
  return applicable > 0 ? "selection" : "off";
}

/**
 * Is this mark on across the WHOLE string?
 *
 * ⛔ **Every segment, not "any" and not the first run's value.** A label whose
 * first word is bold is not a bold label, and a button that lit for it would
 * turn the rest of the string bold on the next click while claiming to turn it
 * off. **Partly-marked reads as OFF**, so the first press marks all of it —
 * which is the behaviour every editor a drafter has used already has.
 *
 * ⚠ Empty content is NOT marked. `[].every()` is `true`, so an empty string
 * would otherwise report bold, italic and underline all at once.
 */
export function markIsOn(e: TextEntity, key: MarkKey): boolean {
  if (!e.content.length) return false;
  return segmentsIn(e.content, e.runs).every((sg) => sg.format[key] === true);
}

/** The entity with this mark forced on or off across the whole string. */
export function withMark(e: TextEntity, key: MarkKey, on: boolean): TextEntity {
  const runs = normaliseRuns(
    [...(e.runs ?? []), { from: 0, to: e.content.length, [key]: on }],
    e.content.length,
  );
  return { ...e, runs };
}

export const V_ALIGNS: { value: TextVAlign; labelKey: StringKey }[] = [
  { value: "top", labelKey: "propBar.opt.vAlign.top" },
  { value: "middle", labelKey: "propBar.opt.vAlign.middle" },
  { value: "baseline", labelKey: "propBar.opt.vAlign.baseline" },
  { value: "bottom", labelKey: "propBar.opt.vAlign.bottom" },
];

/**
 * The listed heights, with the selection's own folded in when it is not one —
 * and, since 2026-09-29, the STYLE heights the selection could re-attach to.
 * A text in a fixed-height style that was overridden must be able to reach its
 * style's height from here, or the bar could mark it overridden and offer no
 * way back.
 */
export function heightOptions(current: number, alsoOffer: readonly number[] = []): number[] {
  return foldIn(TEXT_HEIGHTS, current > 0 ? current : null, alsoOffer.filter((h) => h > 0));
}

/**
 * A preset list with the shown value (and any extras) folded in, sorted,
 * without duplicates — `heightOptions`' rule for every numeric control here:
 * a control that silently showed the nearest listed value would misreport the
 * drawing, and the next change would commit that lie.
 */
export function foldIn(
  list: readonly number[],
  shown: number | null | undefined | typeof VARIES,
  extra: readonly number[] = [],
): number[] {
  const out = [...list];
  for (const v of [...(typeof shown === "number" ? [shown] : []), ...extra]) {
    if (!out.includes(v)) out.push(v);
  }
  return out.sort((a, b) => a - b);
}

/** Offered width factors. `1` is normal; below it condenses. */
export const WIDTH_FACTORS = [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.2, 1.25, 1.5, 2];
/** Offered oblique angles, degrees. STYLE refuses beyond ±85, and these stay well inside. */
export const OBLIQUES = [-30, -20, -15, -10, 0, 10, 15, 20, 30];
/** Offered rotations, degrees. */
export const ROTATIONS = [0, 45, 90, 135, 180, 270];

/**
 * The class for a text or dimension control, marked when its value is
 * OVERRIDDEN rather than inherited from a style.
 *
 * ⚠ A helper rather than an inline template: `selectShrinks.test.ts` reads each
 * `<Select className=…>` literal to check the class can shrink, and a template
 * holding an expression is not a literal it can read. `propbar-sel` is still a
 * literal on every other control in this bar, so the check still covers it.
 */
export const barSel = (overridden: boolean, extra = ""): string =>
  ["propbar-sel", overridden ? "propbar-override" : "", extra].filter(Boolean).join(" ");

/**
 * The font control's "inherit" value.
 *
 * ⚠ Angle-bracketed because it must be a value NO family can be: `""` is
 * already the mixed-selection value that shows "Varies", and any bare word —
 * even `ByStyle` — is a name someone could give a font. No font resolver
 * accepts `<` in a family name, and `fontChoices` never offers one.
 */
export const BY_STYLE = "<style>";

/** Sentinel option in the web font dropdown to trigger `window.queryLocalFonts()`. */
export const LOAD_SYSTEM_FONTS = "<load-system-fonts>";

/** Sentinel option in the web font dropdown to load `.ttf`/`.otf`/`.woff`/`.woff2` files. */
export const LOAD_FONT_FILE = "<load-font-file>";

/** §8.3's two vertical placements, as literal keys (see `H_ALIGNS` for why). */
export const DIM_V: { value: TextVerticalPlacement; labelKey: StringKey }[] = [
  { value: "above", labelKey: "propBar.opt.dimV.above" },
  { value: "centered", labelKey: "propBar.opt.dimV.centered" },
];

/** fix/098's two ways a feet-and-inches drawing's dimension prints a length. */
export const DIM_FOOT_INCH: { value: FootInchForm; labelKey: StringKey }[] = [
  { value: "feet-and-inches", labelKey: "prop.opt.feetAndInches" },
  { value: "inches", labelKey: "prop.opt.inchesOnly" },
];

/** §8.3's three horizontal placements. */
export const DIM_H: { value: TextHorizontalPlacement; labelKey: StringKey }[] = [
  { value: "centered", labelKey: "propBar.opt.dimH.centered" },
  { value: "at-first", labelKey: "propBar.opt.dimH.atFirst" },
  { value: "at-second", labelKey: "propBar.opt.dimH.atSecond" },
];

/**
 * fix/111: what each size multiplies the bar by. Medium is 1 — the bar as it
 * was. ⚠ Small still fits German's longest toggle (Schraffur) and the dropdowns
 * shrink before the toggles do (measured in WebKitGTK).
 */
export const BAR_SCALE: Record<BarSize, number> = { small: 0.85, medium: 1, large: 1.25 };

export const SIZE_NAME: Record<BarSize, StringKey> = {
  small: "interface.iconSize.small",
  medium: "interface.iconSize.medium",
  large: "interface.iconSize.large",
};

/**
 * A short colour list, because a `<select>` is not a colour picker.
 *
 * §11.6 says the bar shows colour; it does not say it replaces the Properties
 * palette's own field, which has one. These are the seven a drafter reaches for
 * without thinking — the first seven ACI colours by their conventional names —
 * and anything else is a hex value away in PROPERTIES or CECOLOR.
 */
/**
 * ⚠ `labelKey` is what RENDERS; `label` is the canonical fallback beside it —
 * the pair this codebase uses everywhere. ⚠⚠ The VALUE is a hex colour and is
 * identity: a drafter types `#ff0000` or `red` at CECOLOR, and that parser is
 * untouched by what this dropdown shows.
 */
export const SWATCHES: { label: string; labelKey: StringKey; value: string }[] = [
  { label: "Red", labelKey: "color.red", value: "#ff0000" },
  { label: "Yellow", labelKey: "color.yellow", value: "#ffff00" },
  { label: "Green", labelKey: "color.green", value: "#00ff00" },
  { label: "Cyan", labelKey: "color.cyan", value: "#00ffff" },
  { label: "Blue", labelKey: "color.blue", value: "#0000ff" },
  { label: "Magenta", labelKey: "color.magenta", value: "#ff00ff" },
  { label: "White", labelKey: "color.white", value: "#ffffff" },
];
