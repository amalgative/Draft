import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t, tPlural } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import type { Drawing } from "../engine/scene/drawing";
import type { CurrentTextStyle } from "../engine/scene/currentText";
import {
  BY_LAYER,
  type Entity,
  type Inherited,
  type TextEntity,
  type TextHAlign,
  type TextVAlign,
  type DimensionEntity,
  type HatchEntity,
} from "../engine/scene/entity";
import { STANDARD_LINETYPES, STANDARD_LINEWEIGHTS } from "../engine/scene/linetype";
import {
  STANDARD_PATTERNS,
  generateLines,
  patternByName,
  swatchScaleFor,
} from "../engine/hatch/pattern";
import type { IslandMode } from "../engine/hatch/clip";
import { historyFor } from "../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../engine/commands/entityCommands";
import { SetActiveLayerCommand } from "../engine/commands/layerCommands";
import { bus } from "../ipc/bus";
import { Select } from "./common/Select";
import { useSettingsStore } from "../state/settingsStore";
// ⚠ The ribbon's dock vocabulary, reused rather than duplicated — see the
// note on `propertiesBarDock` in `settingsStore.ts` for why it is not a twin.
import { fitPanels, isVertical } from "./ribbonLayout";
import { namedTables } from "../engine/scene/plotStyle";
import { categoryOf } from "../commands/categories";
import type { CommandDef } from "../commands/types";
import {
  CONTEXT_GROUPS,
  GROUP_FIELDS,
  GROUP_LEAD,
  allShown,
  contextGroups,
  pressGroup,
  pressShowAll,
  shownGroups,
  type GroupState,
  type ContextField,
  type ContextGroup,
  type LeadField,
} from "./propBarContext";
import { normaliseRuns, segmentsIn } from "../engine/scene/textRuns";
import {
  VARIES,
  fontChoices,
  fontSource,
  heightSource,
  markOn,
  markSource,
  obliqueSource,
  shared as sharedProp,
  textFont,
  textOblique,
  textWidthFactor,
  widthFactorSource,
  withFont,
  withMarkOn,
  withOblique,
  withWidthFactor,
} from "../engine/scene/textProps";
import {
  resolveDimStyle,
  withOverride,
  type DimOverrides,
  type DimStyle,
  type TextHorizontalPlacement,
  type TextVerticalPlacement,
} from "../engine/scene/dimStyle";
import {
  baseUnitName,
  hasFootInchForm,
  hasMetricUnit,
  METRIC_UNITS,
  metricUnitShown,
  metricUnitStored,
  type FootInchForm,
  type MetricUnit,
} from "../engine/units/units";
import { primaryFamily } from "../engine/export/fontFamily";
import { fontsAvailable, hasTauri } from "../ipc/commands";
import {
  pickAndLoadFontFiles,
  requestLocalFonts,
  subscribeLocalFonts,
  supportsLocalFonts,
} from "../ipc/localFonts";
import { Toggle } from "./common/Toggle";
import { ContextMenu, type ContextMenuItem } from "./common/ContextMenu";
import { BAR_SIZES, DOCK_EDGE_LABEL, DockGrip, SizeGrip, dockBar, sizeBar, type BarSize } from "./barDrag";
import { RIBBON_DOCKS } from "./ribbonLayout";

/**
 * §11.6a's hatch swatch: a PICTURE of the pattern, at a fixed scale.
 *
 * ⛔⛔ **FIXED SCALE, NOT THE DRAFTER'S.** A true preview at `patternScale` would
 * tell them whether their scale is sane — and at 0.01 it renders as a solid block
 * that reads as **"SOLID"**, which is worse than uninformative: a correct
 * rendering asserting the wrong pattern. **The picture says "this is ANSI31" and
 * the number beside it says "at 2.5".** Same split as the layers panel's `Type`
 * and `LW`: a drawn sample for what a picture can carry, a number for what it
 * cannot.
 *
 * ⚠⚠ **THE SIZE IS INLINE, AND THAT IS NOT STYLE PREFERENCE.** `tokens.css`'s
 * `.uisel-label svg` sizes every SVG in a `Select` label to 15x15, which is right
 * for the icons that were its only consumers — and it silently crushed the
 * linetype swatch to 15 px for a release. **Inline is specificity 1,0,0,0 and
 * wins.** See `LinetypeSwatch` in `LayersPanel.tsx` for what it cost to find.
 *
 * ⚠ It CALLS `generateLines` rather than walking the pattern itself: that helper
 * already handles the family stepping, the per-family offset, the dash scaling
 * and a zero `deltaY` that would otherwise step forever. **A swatch is its third
 * caller, not a second generator.**
 *
 * ⚠ `angle: 0` is the RENDERER'S required argument, not an offer to the drafter.
 * `CurrentHatch` deliberately has no `patternAngle` — the entity does, and adding
 * one to the current-style record is a schema decision nobody has taken.
 */
export const HATCH_SWATCH_W = 46;
export const HATCH_SWATCH_H = 16;
/**
 * Chosen so the shipped patterns are told apart at this size: ANSI31's 3.175
 * spacing lands near 9.5 px, so about five lines cross the box. `hatchSwatch`
 * asserts no shipped pattern truncates at this scale — **that is the guard, and
 * the number is only a number until it fails.**
 */
export const HATCH_SWATCH_SCALE = 3;
/**
 * ⚠⚠ **KEPT THOUGH THE SWATCH NO LONGER USES IT, and not because it is
 * harmless.** It is drive's POSITIVE CONTROL: their suite pins *"at the old
 * fixed scale, CMU's fourth family reached nothing"* against this constant. The
 * day that test goes green, the fixed scale has stopped being wrong and
 * `swatchScaleFor` can go. **Deleting the apparently-dead export would delete
 * the evidence that the derivation is doing anything at all.**
 *
 * It is also `swatchScaleFor`'s reference: the pair (ANSI31, spacing 3.175, at
 * scale 3) is what makes the derivation return exactly 3 for every 3.175
 * pattern, so the five that were already right do not move by a pixel.
 */
/**
 * ⚠ Exported so the wiring test caps `generateLines` at the SAME number the
 * component does. A literal 200 in the test would agree today and drift the
 * moment this changes, and the drift would be silent.
 */
export const HATCH_SWATCH_MAX_LINES = 200;

/**
 * The pattern scales a drafter reaches for. ⚠ A UI convenience, not an engine
 * fact — which is why it is here rather than beside `STANDARD_LINEWEIGHTS`:
 * those are physical pen widths and this is a list of round numbers.
 */
const HATCH_SCALES = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10, 25, 50, 100];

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
const TEXT_HEIGHTS = [1.5, 2, 2.5, 3, 3.5, 5, 7, 10, 14, 20];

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
const H_ALIGNS: { value: TextHAlign; labelKey: StringKey }[] = [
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
const GROUP_LABELS: Record<GroupId, StringKey> = {
  object: "propBar.toggle.object",
  text: "propBar.toggle.text",
  dim: "propBar.toggle.dim",
  hatch: "propBar.toggle.hatch",
};

/** Each toggle's tooltip: what it puts on the bar. */
const GROUP_TIPS: Record<GroupId, StringKey> = {
  object: "propBar.tip.toggle.object",
  text: "propBar.tip.toggle.text",
  dim: "propBar.tip.toggle.dim",
  hatch: "propBar.tip.toggle.hatch",
};

/** One thing the row places, or moves to the flyout, whole. */
type BarUnit = { key: string; group: ContextGroup; node: ReactNode };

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
 * §11.6b's B / I / U — the three MARKS, and the operation is the same for each.
 *
 * ⚠⚠ **A mark is a RUN spanning the whole entity, not a field on the entity.**
 * §11.6b rules this out explicitly: an entity-level `bold` would be a second
 * representation of one fact and would invent a precedence question — entity
 * `bold: true` against a run saying `bold: false` over half the string — that
 * runs already answer. **The bar has no text cursor, so the only range it can
 * ever supply is `0..content.length`**, which is exactly the granularity runs
 * offer. The question of what B means here dissolved rather than being decided.
 *
 * ⚠ Applying bold over imported italic KEEPS the italic, and that is a property
 * of `normaliseRuns`, not of this code: it merges per KEY (`{ ...at[i], ...f }`),
 * so appending a whole-entity `{ bold }` run last wins on `bold` alone.
 */
const MARKS: { key: MarkKey; ariaKey: StringKey; glyphKey: StringKey; undo: string }[] = [
  { key: "bold", ariaKey: "propBar.aria.bold", glyphKey: "propBar.glyph.bold", undo: "Bold text" },
  {
    key: "italic",
    ariaKey: "propBar.aria.italic",
    glyphKey: "propBar.glyph.italic",
    undo: "Italicise text",
  },
  {
    key: "underline",
    ariaKey: "propBar.aria.underline",
    glyphKey: "propBar.glyph.underline",
    undo: "Underline text",
  },
];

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

const V_ALIGNS: { value: TextVAlign; labelKey: StringKey }[] = [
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
const WIDTH_FACTORS = [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.2, 1.25, 1.5, 2];
/** Offered oblique angles, degrees. STYLE refuses beyond ±85, and these stay well inside. */
const OBLIQUES = [-30, -20, -15, -10, 0, 10, 15, 20, 30];
/** Offered rotations, degrees. */
const ROTATIONS = [0, 45, 90, 135, 180, 270];

/**
 * The class for a text or dimension control, marked when its value is
 * OVERRIDDEN rather than inherited from a style.
 *
 * ⚠ A helper rather than an inline template: `selectShrinks.test.ts` reads each
 * `<Select className=…>` literal to check the class can shrink, and a template
 * holding an expression is not a literal it can read. `propbar-sel` is still a
 * literal on every other control in this bar, so the check still covers it.
 */
const barSel = (overridden: boolean, extra = ""): string =>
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
const DIM_V: { value: TextVerticalPlacement; labelKey: StringKey }[] = [
  { value: "above", labelKey: "propBar.opt.dimV.above" },
  { value: "centered", labelKey: "propBar.opt.dimV.centered" },
];

/** fix/098's two ways a feet-and-inches drawing's dimension prints a length. */
const DIM_FOOT_INCH: { value: FootInchForm; labelKey: StringKey }[] = [
  { value: "feet-and-inches", labelKey: "prop.opt.feetAndInches" },
  { value: "inches", labelKey: "prop.opt.inchesOnly" },
];

/** §8.3's three horizontal placements. */
const DIM_H: { value: TextHorizontalPlacement; labelKey: StringKey }[] = [
  { value: "centered", labelKey: "propBar.opt.dimH.centered" },
  { value: "at-first", labelKey: "propBar.opt.dimH.atFirst" },
  { value: "at-second", labelKey: "propBar.opt.dimH.atSecond" },
];

/**
 * A dimension's OVERRIDE TEXT (§8.5): `<>` stands for the measurement.
 *
 * ⚠ The bar's first free-text control, and it commits on Enter or blur rather
 * than on every keystroke — one undo step per edit, not one per character.
 * Escape restores what the dimension says. `null` is a selection whose
 * dimensions DISAGREE, shown as the "Varies" placeholder over an empty box.
 */
function OverrideTextInput({
  value,
  disabled,
  variesLabel,
  onCommit,
}: {
  value: string | null;
  disabled: boolean;
  variesLabel: string;
  onCommit: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value ?? "");
  useEffect(() => setDraft(value ?? ""), [value]);
  const commit = () => {
    // An untouched mixed box commits nothing: blurring it must not flatten
    // three different notes into one empty one.
    if (value === null && draft === "") return;
    if (draft !== (value ?? "")) onCommit(draft);
  };
  return (
    <input
      type="text"
      className="propbar-input"
      aria-label={t("propBar.aria.dimTextOverride")}
      title={t(disabled ? "propBar.tip.selectDimFirst" : "propBar.tip.dimTextOverride")}
      disabled={disabled}
      value={draft}
      placeholder={value === null ? variesLabel : t("propBar.placeholder.measurement")}
      onChange={(ev) => setDraft(ev.target.value)}
      onBlur={commit}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") {
          commit();
          ev.currentTarget.blur();
        } else if (ev.key === "Escape") {
          setDraft(value ?? "");
          ev.currentTarget.blur();
        }
      }}
    />
  );
}

export function HatchSwatch({ name }: { name: string }) {
  const inline = { display: "block", width: HATCH_SWATCH_W, height: HATCH_SWATCH_H } as const;
  const pattern = patternByName(name);
  const box = { minX: 0, minY: 0, maxX: HATCH_SWATCH_W, maxY: HATCH_SWATCH_H };
  const clip = `hatchsw-${name.replace(/[^A-Za-z0-9]/g, "")}`;

  // SOLID has no families, and §7.2's rule draws an unresolved name solid too —
  // so both arrive here as a filled block, which is what each of them IS.
  if (!pattern || !pattern.lines.length) {
    return (
      <svg width={HATCH_SWATCH_W} height={HATCH_SWATCH_H} aria-hidden="true" style={inline}>
        <rect x={0} y={0} width={HATCH_SWATCH_W} height={HATCH_SWATCH_H} fill="currentColor" />
      </svg>
    );
  }

  const { lines, truncated } = generateLines(
    pattern,
    box,
    // ⛔⛔ PER-PATTERN, not the fixed scale. One global number across periods
    //   from 3.175 to 406.4 — a factor of 128 — in a 46x16 box put ONE line
    //   from three of CMU's four families into the swatch and NONE from the
    //   fourth, two of those strokes being the box's own edges. The picker
    //   painted an L-shaped corner where blockwork belongs, and every ink
    //   assertion passed on it, because ink proves not-blank and cannot tell a
    //   pattern from a fragment of one. Measured and derived by drive.
    { scale: swatchScaleFor(pattern), angle: 0, origin: { x: 0, y: 0 } },
    HATCH_SWATCH_MAX_LINES,
  );
  // ⚠ An EMPTY box rather than a filled one. A truncated pattern means the scale
  // is wrong, and filling the swatch would read as SOLID — the one answer that
  // is actively misleading. A blank swatch reads as "nothing to show", which is
  // true. `hatchSwatch.test.tsx` asserts no shipped pattern reaches this.
  const draw = truncated ? [] : lines;
  const reach = Math.hypot(HATCH_SWATCH_W, HATCH_SWATCH_H);

  return (
    <svg width={HATCH_SWATCH_W} height={HATCH_SWATCH_H} aria-hidden="true" style={inline}>
      <clipPath id={clip}>
        <rect x={0} y={0} width={HATCH_SWATCH_W} height={HATCH_SWATCH_H} />
      </clipPath>
      {/*
        ⛔⛔ **`strokeLinecap: round` IS LOAD-BEARING, NOT STYLING.** `DOTS` is a
        family whose dash array is `[0, -3.175]` — a ZERO-length dash — and the
        pattern table says why: *"the renderer's round cap paints it as a dot, the
        same trick the DOT linetype uses"*. Without a round cap SVG paints nothing
        for a zero-length dash, so **DOTS rendered BLANK**, found by driving.
        ⚠ `LinetypeSwatch` had this right and this did not, in the same session:
        the lesson was applied where it was learned and not where it transferred.
      */}
      <g
        clipPath={`url(#${clip})`}
        stroke="currentColor"
        strokeWidth={1}
        strokeLinecap="round"
      >
        {draw.map((l, i) => (
          <line
            key={i}
            x1={l.from.x - l.dir.x * reach}
            y1={l.from.y - l.dir.y * reach}
            x2={l.from.x + l.dir.x * reach}
            y2={l.from.y + l.dir.y * reach}
            strokeDasharray={l.dashes.length ? l.dashes.map(Math.abs).join(" ") : undefined}
          />
        ))}
      </g>
    </svg>
  );
}

/**
 * The properties bar (spec.md §11.6) — since 2026-10-07 the QUICK BAR, two
 * fixed rows: the idle set on top, and below it what the running command and
 * the selection ask for (§11.6c, `propBarContext.ts`).
 *
 * **It EDITS object state, not commands**, which is what makes it a different
 * thing from the ribbon rather than a smaller one — the running command decides
 * only which state it OFFERS. §11.3's layer dropdown describes the
 * behaviour the whole bar has: it "two-way binds — it follows the active layer,
 * and shows the selected object's layer while something is selected".
 *
 * So there are two modes and one control set:
 *
 * - **Nothing selected** — it shows and sets the CURRENT values, which is what
 *   the next object drawn will be (§7.1's CECOLOR / CELTYPE / CELWEIGHT, and the
 *   active layer).
 * - **Something selected** — it shows what the selection IS, and editing changes
 *   it. A mixed selection shows blank rather than the first object's value,
 *   because a box reading "Red" over a selection that is half blue is a lie the
 *   next edit makes true.
 *
 * That second mode is the reason this is worth building beside PROPERTIES:
 * the palette answers "what is this", and the bar answers "what am I about to
 * draw", which is a question a drafter asks far more often and currently could
 * not see at all.
 */
export function PropertiesBar({
  drawing,
  session,
}: {
  drawing: Drawing;
  /**
   * §11.6c: what is RUNNING decides which groups the bar opens. Only `activeCommand` is
   * read, so a test passes a plain object rather than a whole session.
   */
  session?: {
    readonly activeCommand: CommandDef | null;
    /** The pending prompt's keywords — the Single-line switch answers TEXT's. */
    readonly keywords?: readonly string[];
    answerKeyword?(keyword: string): boolean;
  } | null;
}) {
  // §11.6's dock. Subscribed rather than read once, so PROPBARDOCK moves the bar
  // without a reload.
  const dock = useSettingsStore((st) => st.drafting.propertiesBarDock);
  /**
   * ⛔⛔ fix/111's SIZE (2026-10-31, the owner: *"you should be able to scale the
   * size of the tool bar somehow"*). Small / Medium / Large scale the bar's
   * controls, text and group buttons together: the bar's own `--ui-scale` is the
   * theme's times `BAR_SCALE`, so every `calc(… * var(--ui-scale))` inside it
   * follows, and `--propbar-k` scales its text. ⚠ Medium is 1 — the bar as it was.
   * ⚠ `preview` is a size-grip drag in progress, shown live and not yet stored.
   */
  const storedSize = useSettingsStore((st) => st.drafting.propBarSize);
  const themeScale = useSettingsStore((st) => st.theme.uiScale);
  const [previewSize, setPreviewSize] = useState<BarSize | null>(null);
  const barSize = previewSize ?? storedSize;
  const [, bump] = useState(0);
  useEffect(() => drawing.subscribe(() => bump((n) => n + 1)), [drawing]);

  const selected = [...drawing.selected]
    .map((id) => drawing.get(id))
    .filter((e): e is Entity => e !== undefined);
  const has = selected.length > 0;

  /**
   * The TEXT and the DIMENSIONS in the selection.
   *
   * ⚠⚠ **Narrowed, because `height` and `hAlign` are not fields every entity
   * has.** `selected` is right for layer, colour, linetype and lineweight —
   * `EntityBase` carries those, so mapping over everything is mapping over
   * everything that HAS one. It is wrong here. Select a wall and its label,
   * change the height, and an unnarrowed `apply` writes `height` onto a line:
   * a field its type does not declare, which typechecks through the spread and
   * reaches the writer. **The label changes and the wall is left alone.**
   */
  const texts = selected.filter((e): e is TextEntity => e.type === "text");
  const dims = selected.filter((e): e is DimensionEntity => e.type === "dimension");
  /**
   * The HATCHES in the selection — decided 2026-10-07: *selecting hatches brings
   * the hatch group, and its controls EDIT the selected hatches.* ⚠ Narrowed
   * like `texts`: a line has no pattern. ⚠ And a MASK is not one of them — a
   * wipeout never draws a pattern whatever `patternName` says (`hatch.ts`), so a
   * pattern control over it would change a field that changes nothing.
   */
  const hatches = selected.filter((e): e is HatchEntity => e.type === "hatch" && !e.mask);

  /** One value across a list, or null when they disagree — or the list is empty. */
  const sharedOf = <E, T>(list: E[], read: (e: E) => T): T | null => {
    if (!list.length) return null;
    const first = read(list[0]);
    return list.every((e) => read(e) === first) ? first : null;
  };

  /** One value across the selection, or null when they disagree. */
  const shared = <T,>(read: (e: Entity) => T): T | null => sharedOf(selected, read);

  /**
   * Apply to a NARROWED list as one undoable step, or set the CURRENT value.
   *
   * ⚠⚠ **The `current()` arm landed 2026-09-11, and only once there was a
   * consumer to land it against.** It was deliberately absent for a day: the
   * drawing carried `currentTextStyle` with accessors, serialisation and
   * `adoptFrom`, and **nothing read it at creation** — so setting it would have
   * stored a value no command acted on, which is the inert control I declined
   * to ship for U. `textCommands.ts:94` now reads it and `dimCommands.ts:99`
   * reads the dimension one, so the arm is real.
   *
   * ⛔ Three states, not two. `list` empty is NOT one case:
   *
   *   nothing selected        → set the current value (what the NEXT text uses)
   *   selection holds text    → modify that text, one undoable step
   *   selection, but no text  → DISABLED; the drafter is acting on a wall, and
   *                             quietly changing the current style instead
   *                             would be answering a question they did not ask
   */
  const applyTo = <E extends Entity>(list: E[], change: (e: E) => Entity, label: string) => {
    if (!list.length) return;
    historyFor(drawing).execute(new ModifyEntitiesCommand(drawing, list, list.map(change), label));
    bus.emit("theme:changed", undefined);
  };

  const curText = drawing.currentTextStyle;
  const curDim = drawing.currentDimStyle;
  const textMode = barMode(has, texts.length);
  const dimMode = barMode(has, dims.length);
  const sel = textMode === "selection";
  /** The mixed-selection placeholder for the text and dimension blocks. */
  const varies = t("propBar.varies");
  const styleOf = (e: TextEntity) => drawing.textStyle(e.styleId);
  const curStyle = drawing.textStyle(curText.styleId);

  /**
   * What this machine lists. ⚠ EMPTY in the browser build (and on a Linux
   * machine without fontconfig) — see `ipc/commands.ts` — which is why
   * `fontChoices` seeds the list rather than relying on this.
   */
  const [installed, setInstalled] = useState<readonly string[]>([]);
  useEffect(() => {
    let live = true;
    // ⚠ `fontsAvailable` already answers `[]` for "could not ask"; the catch
    //   says the same thing here, so a rejection lands as the empty list the
    //   control is built to handle rather than as an unhandled rejection.
    fontsAvailable()
      .then((f) => {
        if (live) setInstalled(f);
      })
      .catch(() => {
        if (live) setInstalled([]);
      });
    const unsub = subscribeLocalFonts((f) => {
      if (live) setInstalled(f);
    });
    return () => {
      live = false;
      unsub();
    };
  }, []);

  /**
   * ⛔⛔ **fix/109 (2026-10-31): with NOTHING selected the font, width factor
   * and oblique set the NEXT text** — `currentTextStyle`'s optional fields,
   * which TEXT applies as the bar applies them to a selected text. They were
   * disabled here, so the owner could change the text settings only with a text
   * selected. Absent still means "by style", and choosing the style's own value
   * clears the field rather than storing a copy (§8.3's re-attach rule).
   */
  const setCurText = (patch: Partial<Pick<CurrentTextStyle, "font" | "widthFactor" | "oblique">>) => {
    const next: CurrentTextStyle = { ...curText, ...patch };
    for (const k of ["font", "widthFactor", "oblique"] as const) if (next[k] === undefined) delete next[k];
    drawing.currentTextStyle = next;
  };

  // ── font ──
  const effFont = sel
    ? sharedProp(texts, (e) => textFont(e, styleOf(e)))
    : (curText.font ?? primaryFamily(curStyle.font));
  const fontSrc = sel ? sharedProp(texts, (e) => fontSource(e)) : curText.font !== undefined ? "entity" : "style";
  const fontOverridden = sel ? texts.some((e) => fontSource(e) !== "style") : curText.font !== undefined;
  const fontValue =
    effFont === VARIES || effFont === undefined ? "" : fontSrc === "style" ? BY_STYLE : effFont;
  const oneStyle = sel ? sharedOf(texts, (e) => e.styleId) : curText.styleId;
  const fontByStyleLabel = oneStyle
    ? t("propBar.opt.fontByStyle", { font: primaryFamily(drawing.textStyle(oneStyle).font) })
    : t("propBar.opt.byStyle");
  const fontList = fontChoices(
    drawing.textStyles(),
    installed,
    [
      ...texts.flatMap((e) => (e.runs ?? []).flatMap((r) => (r.font ? [r.font] : []))),
      // ⚠ The current font folds in too, or a family this machine does not list
      //   would read as "Varies" with nothing selected.
      ...(curText.font !== undefined ? [curText.font] : []),
    ],
  );

  const canLoadLocalFonts = supportsLocalFonts() && installed.length === 0;
  const canLoadFontFile = !hasTauri();

  // ── height, width, oblique, rotation ──
  const heightOverridden = sel && texts.some((e) => heightSource(e, styleOf(e)) === "entity");
  const styleHeights = sel ? texts.map((e) => styleOf(e).height) : [];
  const widthShown = sel
    ? sharedProp(texts, (e) => textWidthFactor(e, styleOf(e)))
    : (curText.widthFactor ?? curStyle.widthFactor);
  const widthValue = typeof widthShown === "number" ? String(widthShown) : "";
  const widthOverridden = sel
    ? texts.some((e) => widthFactorSource(e) === "entity")
    : curText.widthFactor !== undefined;
  const obliqueShown = sel
    ? sharedProp(texts, (e) => textOblique(e, styleOf(e)))
    : (curText.oblique ?? curStyle.obliqueAngle);
  const obliqueValue = typeof obliqueShown === "number" ? String(obliqueShown) : "";
  const obliqueOverridden = sel
    ? texts.some((e) => obliqueSource(e) === "entity")
    : curText.oblique !== undefined;
  const rotDeg = (e: TextEntity) => Math.round(((e.rotation * 180) / Math.PI) * 1e4) / 1e4 || 0;
  const rotationShown = sel ? sharedProp(texts, rotDeg) : null;
  const rotationValue = typeof rotationShown === "number" ? String(rotationShown) : "";
  const singleLine = useSettingsStore((st) => st.drafting.textSingleLine);
  /** fix/098: the feet-and-inches choice is on the bar only while the drawing HAS feet. */
  const footInchDrawing = useSettingsStore((st) => hasFootInchForm(st.units));
  /** fix/105: the metric unit choice is on the bar only in a METRIC drawing. */
  const metricDrawing = useSettingsStore((st) => hasMetricUnit(st.units));
  const unitsNow = useSettingsStore((st) => st.units);

  // ── a dimension's text ──
  /** The style (and sub-style) a dimension would draw with, WITHOUT its overrides. */
  const dimBase = (d: DimensionEntity) => resolveDimStyle(drawing.dimStyle(d.styleId), undefined, d.dimType);
  const dimResolved = (d: DimensionEntity) =>
    resolveDimStyle(drawing.dimStyle(d.styleId), d.overrides, d.dimType);
  const curDimStyle = drawing.dimStyle(curDim.styleId);
  /**
   * ⛔⛔ **fix/109 (2026-10-31): with NOTHING selected these set the NEXT
   * dimension** — `currentDimStyle.overrides`, which the DIM commands stamp on
   * what they make (`withCurrentDimOverrides`). They showed the current style's
   * values, disabled, so the owner could change the dimension settings on the
   * bar only with a dimension selected. The same `withOverride` as a selected
   * dimension's, so choosing the style's own value clears the override.
   */
  // ⚠ `undefined` type, DELIBERATELY (`dimSubStyle.test.ts` asks every site to
  //   say): nothing selected, the next dimension's type is not known yet, so the
  //   bar shows the style's own values under the current overrides.
  const curDimResolved = resolveDimStyle(curDimStyle, curDim.overrides, undefined);
  const dimVal = <T,>(read: (s: DimStyle) => T): T | null =>
    dimMode === "selection" ? sharedOf(dims, (d) => read(dimResolved(d))) : read(curDimResolved);
  const dimOverridden = (k: keyof DimOverrides) =>
    dimMode === "selection"
      ? dims.some((d) => d.overrides?.[k] !== undefined)
      : dimMode === "current" && curDim.overrides?.[k] !== undefined;
  const dimTip = (k: keyof DimOverrides, of: StringKey) =>
    dimMode === "off"
      ? t("propBar.tip.selectDimFirst")
      : dimMode === "current"
        ? t(dimOverridden(k) ? "propBar.tip.dimOverriddenNext" : "propBar.tip.dimNext")
        : dimOverridden(k)
          ? t("propBar.tip.dimOverridden")
          : t(of);
  /** Set one §8.3 override on every selected dimension — or re-attach it; or, nothing selected, on the next. */
  const setDim = <K extends keyof DimOverrides>(k: K, v: DimOverrides[K], label: string) => {
    if (dimMode === "current") {
      const overrides = withOverride(curDim.overrides, k, v, curDimStyle[k]);
      drawing.currentDimStyle = overrides ? { styleId: curDim.styleId, overrides } : { styleId: curDim.styleId };
      return;
    }
    applyTo(
      dims,
      (d) => {
        const overrides = withOverride(d.overrides, k, v, dimBase(d)[k]);
        const { overrides: _old, ...rest } = d;
        return overrides ? { ...rest, overrides } : (rest as DimensionEntity);
      },
      label,
    );
  };
  const dimFont = dimVal((s) => primaryFamily(drawing.textStyle(s.textStyleId).font));
  const dimStyleHeights = dimMode === "selection" ? dims.map((d) => dimBase(d).textHeight) : [];
  const dimOverrideText = sharedOf(dims, (d) => d.textOverride ?? "");
  /** Read a text field from the selection, or from the current style. */
  const textVal = <T,>(read: (e: TextEntity) => T, cur: T): T | null =>
    textMode === "selection" ? sharedOf(texts, read) : cur;
  /** Change the selected text, or the current style when nothing is selected. */
  const setText = (change: (e: TextEntity) => Entity, label: string, cur: () => void) => {
    // ⚠ No notify() here: `set currentTextStyle` does it, and only when the
    //   value actually changed — same contract as `currentHatch`.
    if (textMode === "current") {
      cur();
      return;
    }
    applyTo(texts, change, label);
  };

  /** Apply to the selection as ONE undoable step, or set the current value. */
  const apply = (change: (e: Entity) => Entity, label: string, current: () => void) => {
    if (!has) {
      current();
      return;
    }
    historyFor(drawing).execute(new ModifyEntitiesCommand(drawing, selected, selected.map(change), label));
    // The canvas resolves appearance itself and cannot see React state, so it
    // has to be told — the same signal the Layers panel sends.
    bus.emit("theme:changed", undefined);
  };


  const layers = drawing.layers();
  const layerValue = has ? shared((e) => e.layerId) ?? "" : drawing.activeLayer;
  const colorValue = has ? shared((e) => e.color) ?? "" : drawing.currentColor;
  const ltValue = has ? shared((e) => e.linetype) ?? "" : drawing.currentLinetype;
  const lwValue = has ? shared((e) => e.lineweight) ?? "" : drawing.currentLineweight;
  /**
   * §11.6a's hatch controls, and since 2026-10-07 the selection's too — the
   * text block's three states (`barMode`): nothing selected sets the CURRENT
   * hatch (what the next HATCH makes); a selection holding hatches edits THEM,
   * one undo step; a selection with none is OFF, because writing the current
   * hatch while the strip says "3 selected" would answer a question nobody
   * asked.
   */
  const hatch = drawing.currentHatch;
  const hatchMode = barMode(has, hatches.length);
  const hatchVal = <T,>(read: (h: HatchEntity) => T, cur: T): T | null =>
    hatchMode === "selection" ? sharedOf(hatches, read) : cur;
  const patternShown = hatchVal((h) => h.patternName, hatch.patternName);
  const scaleShown = hatchVal((h) => h.patternScale, hatch.patternScale);
  const islandShown = hatchVal((h): IslandMode | "" => h.islandMode, hatch.islandMode);
  /** Change the selected hatches, or the current hatch when nothing is selected. */
  const setHatch = (patch: Partial<Pick<HatchEntity, "patternName" | "patternScale" | "islandMode">>, label: string) => {
    if (hatchMode === "current") {
      drawing.currentHatch = { ...drawing.currentHatch, ...patch };
      return;
    }
    applyTo(hatches, (h) => ({ ...h, ...patch }), label);
  };
  const hatchTip = (of: StringKey, next: StringKey): string =>
    t(hatchMode === "off" ? "propBar.tip.selectHatchFirst" : hatchMode === "selection" ? of : next);

  /**
   * §11.6c's COLLAPSIBLE GROUPS — requested 2026-09-11: *a label next to
   * the current layer, text and hatch, and the groups made collapsible*
   *
   * ⛔⛔ **THE LABEL IS THE AFFORDANCE, NOT DECORATION.** A group collapsed to
   * its label is findable only because it HAS one — so the two requests are one
   * feature, and the labels buy the width back rather than spending it.
   *
   * ⚠⚠ **Since the quick bar (2026-10-07) a group collapses to its LEAD.** The
   * lead — layer, text style, dimension style, hatch pattern — is never hidden,
   * the layer's own ruling below applied to all four. What a collapse buys is ROOM: the
   * fields it removes stop competing for the row, so the ones that were in the
   * `»` flyout come back out onto the bar. `fitUnits` re-measures on every
   * collapse for exactly that reason — Ribbon.tsx's warning that *"a drafter
   * who collapses a group to make room and gets no more room has been handed a
   * gesture that does nothing"* applies here as it does there.
   *
   * ⚠ Its own settings list, NOT the ribbon's: both surfaces have a group called
   * **Hatch**, and one shared list makes "which surface is this key for"
   * unanswerable.
   *
   * ⛔⛔ **Since fix/109 (2026-10-31) the collapse control is the group's TOGGLE,
   * heading the group on the bar's one row** — see `groupToggle` below. The
   * label is still the affordance; it sits beside the current value it governs,
   * and it became a button that looks like one. `collapsedPropBar` keeps its
   * meaning (turned OFF although something raises it), and `pinnedPropBar` is
   * its new twin (turned ON although nothing does), because a group with nothing
   * raising it has to be reachable from the toggle too.
   */
  const collapsedBar = useSettingsStore((st) => st.drafting.collapsedPropBar);
  const pinnedBar = useSettingsStore((st) => st.drafting.pinnedPropBar);

  /**
   * ⛔⛔ **THE RUNNING COMMAND — decided 2026-10-07, and a reversal of this
   * component's oldest sentence.** It said *"Object STATE, not commands"*, and
   * the bar still EDITS only state — but which state it OFFERS now follows what
   * the drafter is doing: TEXT raises the text controls, a dimension command the
   * dimension ones, HATCH the hatch ones and a drawing command the colour,
   * linetype and lineweight (`propBarContext.ts`).
   *
   * ⚠ Read off the session at render time rather than copied into state — a
   * copy would be one command behind — and re-rendered on `session:state`,
   * which App emits from `onPromptChange`, the session's own "the running
   * command changed" signal. ⚠ Optional, so a bar rendered without a session
   * (a test, a shell with no document) is simply idle.
   */
  useEffect(() => bus.on("session:state", () => bump((n) => n + 1)), []);
  const running = session?.activeCommand ?? null;
  const showAll = useSettingsStore((st) => st.drafting.propBarShowAll);
  const vertical = isVertical(dock);
  /** What the context asks for — the running command and the selection, WITHOUT Show all. */
  const context = contextGroups({
    command: running?.id ?? null,
    category: running ? categoryOf(running) : null,
    // ⚠ A mask reads as its own kind: it raises no hatch group (see `hatches`).
    selectionTypes: selected.map((e) => (e.type === "hatch" && e.mask ? "mask" : e.type)),
    showAll: false,
  });
  /** fix/110: Show all and the two per-group lists, one state the presses keep consistent. */
  const groupState: GroupState = { showAll, pinned: pinnedBar, collapsed: collapsedBar };
  /** The groups whose controls follow their lead: Show all or the context, less what the drafter turned off, plus what they turned on. */
  const groups = shownGroups(context, groupState);
  /** Store a pressed state — all three fields, always together. */
  const storeGroups = (n: GroupState) =>
    useSettingsStore.getState().setDrafting({
      propBarShowAll: n.showAll,
      pinnedPropBar: [...n.pinned],
      collapsedPropBar: [...n.collapsed],
    });

  /**
   * ⛔⛔ **A GROUP TOGGLE — fix/109, 2026-10-31.** The owner asked for the
   * Layer, Text, Dimension and Hatch toggles to read as buttons, in the accent
   * colour when on. ON means the group's controls are on the bar, whatever put
   * them there; a press flips exactly that (`pressGroup`), so a toggle never
   * reads OFF over a group that is showing — and since fix/110 a press that
   * collapses a group under Show all turns Show all OFF.
   *
   * ⚠ `aria-pressed`, which is what `.propbar-gtoggle[aria-pressed="true"]`
   * paints, and this codebase's form for a press-button (`propbar-mark`).
   */
  const groupToggle = (g: GroupId) => {
    const on = groups.includes(g);
    return (
      <button
        type="button"
        className="propbar-gtoggle"
        data-group={g}
        aria-pressed={on}
        title={t(GROUP_TIPS[g])}
        onClick={() => storeGroups(pressGroup(g, context, groupState))}
      >
        {t(GROUP_LABELS[g])}
      </button>
    );
  };

  /**
   * §11.6c's PLOT STYLE — the fourth fact of the idle row (spec.md §13.1b).
   *
   * ⚠ Nothing selected: the CURRENT plot style, `drawing.currentPlotStyle`,
   * which `stamp.ts` gives the next object — the conventional CPLOTSTYLE. Something
   * selected: the selection's own, and changing it changes theirs, as one undo
   * step. ByLayer REMOVES the field, because absence is what means ByLayer on
   * an entity.
   *
   * ⚠ The names are every style in every NAMED table, the Properties palette's
   * list, plus whatever the current value or the selection already says — a
   * name no table holds is still the drawing's truth and must not read as
   * "Varies" (`foldIn`'s rule for every list on this bar).
   *
   * ⛔ DISABLED, with a reason, when the drawing has no named style at all: a
   * dropdown offering only ByLayer is a control that looks broken, and its
   * title says how to get a style rather than leaving the drafter to guess.
   */
  const tableStyleNames = [
    ...new Set(namedTables(drawing.plotStyleTables()).flatMap((tbl) => tbl.styles.map((st) => st.name))),
  ].sort();
  const plotValue = has ? (shared((e) => e.plotStyle ?? BY_LAYER) ?? "") : drawing.currentPlotStyle;
  const plotNames = [
    ...new Set([
      ...tableStyleNames,
      ...(has ? selected.map((e) => e.plotStyle ?? BY_LAYER) : [drawing.currentPlotStyle]),
    ]),
  ]
    .filter((n) => n !== BY_LAYER)
    .sort();
  const plotUnavailable = plotNames.length === 0;

  /*
    ⛔ **Press-buttons, not `ui/common/Toggle`** — the PM's ruling, on the
    argument that decides it rather than on the width. A `Toggle` reads as a
    persistent setting ("snap is on"); B/I/U are marks applied to a thing,
    and `aria-pressed` is already this codebase's form for that
    (`ActivityBar`, `BlockLibrariesPanel`, `Corner3D`).

    ⚠ The glyph is TRANSLATED — French reads G / I / S, the initials of
    gras, italique, souligné. A hardcoded "B" is prose wearing one letter.

    ⚠⚠ **Since 2026-09-29 the STYLE counts** (`markOn`): a text in a bold
    style lights B, and pressing it back to the style's value re-attaches
    the mark rather than storing a run that says the same thing.
  */
  const markButton = (m: (typeof MARKS)[number]) => {
        // ⚠ Every selected text, not any: a selection where one label is bold
        //   and one is not reads as OFF, so the first press marks both.
        const on =
          textMode === "selection"
            ? texts.every((e) => markOn(e, m.key, styleOf(e)))
            : textMode === "current" && curText[m.key];
        const overridden =
          textMode === "selection" && texts.some((e) => markSource(e, m.key) !== "style");
        return (
          <button
            key={m.key}
            type="button"
            className={`propbar-mark${overridden ? " propbar-override" : ""}`}
            data-mark={m.key}
            disabled={textMode === "off"}
            aria-pressed={on}
            aria-label={t(m.ariaKey)}
            title={t(textMode === "off" ? "propBar.tip.selectTextFirst" : m.ariaKey)}
            onClick={() =>
              setText(
                (e) => withMarkOn(e, m.key, !on, styleOf(e)),
                m.undo,
                () => (drawing.currentTextStyle = { ...curText, [m.key]: !on }),
              )
            }
          >
            {t(m.glyphKey)}
          </button>
        );
  };

  const applyFontChoice = (v: string) => {
    if (textMode === "current") {
      // ⚠ The style's own family is "by style", as `withFont` reads it.
      const same = v === BY_STYLE || v.toLowerCase() === primaryFamily(curStyle.font).toLowerCase();
      setCurText({ font: same ? undefined : v });
      return;
    }
    applyTo(
      texts,
      (e) => withFont(e, v === BY_STYLE ? undefined : v, styleOf(e)),
      "Change font",
    );
  };

  /**
   * Every control the bar can show, by field id — `propBarContext.ts` decides
   * which of them are on screen, and this record is the only place one is
   * built, so a control cannot render differently on the bar, in the `»` flyout
   * and in a side dock.
   */
  const controls: Record<LeadField | ContextField, ReactNode> = {
    layer: (
      <>
      {/*
        ⛔⛔ **THE LAYER GROUP KEEPS ITS VALUE WHEN COLLAPSED — decided 2026-09-11:
        *the layer group should still list the current layer*, and `spec.md:7272`
        already argues the case:** *"a drafter who cannot see which layer they
        are drawing on finds out by DRAWING ON THE WRONG ONE."* That is the
        stated reason this bar is shown by default, so a collapse that hid the
        layer would reintroduce the exact condition the bar exists to prevent —
        and worse than `PROPBAR` hiding the whole bar, because a drafter who hid
        the bar knows they did.

        ⛔ **Why layer and not the other three, which DO collapse away entirely.**
        Two asymmetries, and the second is the stronger:

          · a wrong text style, hatch or dim style is VISIBLE in the drawing —
            the text looks wrong, the hatch looks wrong. A wrong layer looks like
            nothing at all until a plot, a freeze, or a selection behaves oddly.
            **It is the only one whose error is invisible in the thing you are
            looking at.**
          · **a drafter can never not-use layers.** Collapsing `Hatch:` is safe
            precisely because someone who never hatches never needs it; there is
            no drafter for whom the current layer is irrelevant.

        ⚠ Collapsing still frees most of the width — four controls at 84px each
        become one ellipsising value — so this costs the feature very little and
        keeps the one fact that is never optional.
      */}
      <Select
        ariaLabel={t("propBar.aria.layer")}
        className="propbar-sel"
        title={t(has ? "propBar.tip.layerOf" : "propBar.tip.layerNew")}
        value={layerValue}
        placeholder="—"
        options={layers.map((l) => ({ value: l.id, label: l.name }))}
        onChange={(id) => {
          apply(
            (x) => ({ ...x, layerId: id }),
            "Change layer",
            // Through the same undoable command the Layers panel uses, so the
            // current layer changes in one place and not two.
            () => historyFor(drawing).execute(new SetActiveLayerCommand(drawing, id)),
          );
        }}
      />
      </>
    ),
    color: (
      <>
      <Select
        ariaLabel={t("propBar.aria.color")}
        className="propbar-sel"
        title={t(has ? "propBar.tip.colorOf" : "propBar.tip.colorNew")}
        value={String(colorValue)}
        placeholder="—"
        options={[
          { value: BY_LAYER, label: "ByLayer" },
          ...SWATCHES.map((c) => ({ value: c.value, label: t(c.labelKey) })),
        ]}
        onChange={(v) => {
          apply((x) => ({ ...x, color: v as Inherited<string> }), "Change color", () => {
            drawing.currentColor = v as Inherited<string>;
          });
        }}
      />
      </>
    ),
    linetype: (
      <>
      <Select
        ariaLabel={t("propBar.aria.linetype")}
        className="propbar-sel"
        value={String(ltValue)}
        placeholder="—"
        options={[
          { value: BY_LAYER, label: "ByLayer" },
          ...STANDARD_LINETYPES.map((l) => ({ value: l.name, label: l.name })),
        ]}
        onChange={(v) => {
          apply((x) => ({ ...x, linetype: v }), "Change linetype", () => {
            drawing.currentLinetype = v;
          });
        }}
      />
      </>
    ),
    lineweight: (
      <>
      <Select
        ariaLabel={t("propBar.aria.lineweight")}
        className="propbar-sel"
        value={String(lwValue)}
        placeholder="—"
        options={[
          { value: BY_LAYER, label: "ByLayer" },
          ...STANDARD_LINEWEIGHTS.map((w) => ({
            value: String(w),
            label: `${w.toFixed(2)} mm`,
          })),
        ]}
        onChange={(raw) => {
          const v: Inherited<number> = raw === BY_LAYER ? BY_LAYER : Number(raw);
          apply((x) => ({ ...x, lineweight: v }), "Change lineweight", () => {
            drawing.currentLineweight = v;
          });
        }}
      />
      </>
    ),
    textStyle: (
      <>
      {/*
        ⛔⛔ **§11.6a's TEXT block — requested 2026-09-11.** *Also show the
        current text with options: height, style, justification, B, I, U, top,
        middle, bottom, etc., and the same for dim style.* **And 2026-09-29:** *a
        click on text should bring up all text properties in the properties bar
        (text style, font, text height, justification, bold, etc.)* — which
        added font, width factor, oblique and rotation, and the INHERITED /
        OVERRIDDEN marking on every control whose value a style can supply.

        ⚠⚠ **These act on the TEXT in the selection, not on the selection.**
        `apply` above maps over everything selected, which is right for layer and
        colour — every entity has them — and wrong here: a line has no
        justification, and setting a height on one would write a field its type
        does not carry. **A mixed selection of a wall and its label changes the
        label and leaves the wall alone.**

        ⚠ **Disabled with a REASON when nothing applicable is selected**, rather
        than falling back to a current value — see `barMode`.

        ⚠ **"Varies", not `—`, in this block and the dimension block** (decided
        2026-09-29: *with several texts selected and different fonts, show
        varies*). Safe HERE because every value these controls can hold is in
        their own option lists — heights, widths, angles and fonts are all
        folded in — so the placeholder can only ever mean disagreement. The layer
        group keeps `—`: a colour that is not one of seven swatches also reaches
        its placeholder, and "Varies" over a single blue line would be a lie.
      */}
      <Select
        ariaLabel={t("propBar.aria.textStyle")}
        className="propbar-sel"
        disabled={textMode === "off"}
        title={t(
          textMode === "off"
            ? "propBar.tip.selectTextFirst"
            : textMode === "selection"
              ? "propBar.tip.textStyleOf"
              : "propBar.tip.textStyleNext",
        )}
        value={textVal((e) => e.styleId, curText.styleId) ?? ""}
        placeholder={varies}
        options={drawing.textStyles().map((st) => ({ value: st.id, label: st.name }))}
        onChange={(v) =>
          setText(
            (e) => ({ ...e, styleId: v }),
            "Change text style",
            () => (drawing.currentTextStyle = { ...curText, styleId: v }),
          )
        }
      />
      </>
    ),
    font: (
      <>
      {/*
        ⛔⛔ **FONT — reported 2026-09-29: *Draft offered no way to change the
        font, and it belongs on the selection bar.***

        ⚠⚠ **A font override is a WHOLE-ENTITY RUN**, §11.6b's ruling for B / I
        / U applied to the fourth run key: the bar can only ever supply
        `0..content.length`, which is exactly what a run already offers. No
        `font` field on `TextEntity` — see `textProps.ts`.

        ⚠ **`By style` is the FIRST option and it names the style's font**, so
        an inherited text reads "By style — Helvetica Neue" rather than looking
        overridden with a font that happens to match. Choosing it, or choosing
        the style's own family, REMOVES the run: §8.3's re-attach rule.

        ⚠ **With nothing selected it sets the NEXT text's font** (fix/109,
        2026-10-31, reversing a ruling that kept it disabled: the owner could
        change the text settings only with a text selected). "By style" is the
        default and stores nothing. A font chosen here is a whole-entity run on
        the new text — exactly what choosing it on the selected text stores —
        so such a text goes out as MTEXT on export (§8.2), as it always did.
      */}
      <Select
        ariaLabel={t("propBar.aria.font")}
        // ⚠ WIDER than its neighbours — found on screen, 2026-09-29: at the
        //   common 84px basis "By style (Helvetica Neue)" read "By style (",
        //   which names neither the source nor the font. `.propbar-font`.
        className={barSel(fontOverridden, "propbar-font")}
        disabled={textMode === "off"}
        title={
          textMode === "off"
            ? t("propBar.tip.selectTextFirst")
            : textMode === "current"
              ? t("propBar.tip.fontNextSet")
              : fontOverridden
                ? t("propBar.tip.fontOverridden")
                : t("propBar.tip.fontOf")
        }
        value={fontValue}
        placeholder={varies}
        options={[
          { value: BY_STYLE, label: fontByStyleLabel },
          ...fontList.map((f) => ({ value: f, label: f })),
          ...(canLoadLocalFonts
            ? [{ value: LOAD_SYSTEM_FONTS, label: t("propBar.opt.loadSystemFonts") }]
            : []),
          ...(canLoadFontFile
            ? [{ value: LOAD_FONT_FILE, label: t("propBar.opt.loadFontFile") }]
            : []),
        ]}
        onChange={(v) => {
          if (v === LOAD_SYSTEM_FONTS) {
            requestLocalFonts().catch(() => {});
            return;
          }
          if (v === LOAD_FONT_FILE) {
            pickAndLoadFontFiles()
              .then((loaded) => {
                if (loaded.length > 0) applyFontChoice(loaded[0]!);
              })
              .catch(() => {});
            return;
          }
          applyFontChoice(v);
        }}
      />
      </>
    ),
    textHeight: (
      <>
      <Select
        ariaLabel={t("propBar.aria.textHeight")}
        className={barSel(heightOverridden)}
        disabled={textMode === "off"}
        title={
          textMode === "off"
            ? t("propBar.tip.selectTextFirst")
            : textMode === "selection"
              ? heightOverridden
                ? t("propBar.tip.heightOverridden")
                : t("propBar.tip.textHeightOf")
              : t("propBar.tip.textHeightNext")
        }
        value={String(textVal((e) => e.height, curText.height) ?? "")}
        placeholder={varies}
        options={[
          // ⛔ `0` — "take the style's height" — is offered ONLY with nothing
          //   selected. It is a real choice for the NEXT text and a meaningless
          //   one for text that exists: an entity with height 0 renders nothing.
          ...(textMode === "current"
            ? [{ value: "0", label: t("propBar.opt.heightByStyle") }]
            : []),
          ...heightOptions(textVal((e) => e.height, curText.height) ?? 0, styleHeights).map((n) => ({
            value: String(n),
            label: String(n),
          })),
        ]}
        onChange={(v) => {
          const n = Number(v);
          if (textMode === "current") {
            drawing.currentTextStyle = { ...curText, height: n };
            return;
          }
          if (n > 0) applyTo(texts, (e) => ({ ...e, height: n }), "Change text height");
        }}
      />
      </>
    ),
    hAlign: (
      <>
      <Select
        ariaLabel={t("propBar.aria.hAlign")}
        className="propbar-sel"
        disabled={textMode === "off"}
        title={t(
          textMode === "off"
            ? "propBar.tip.selectTextFirst"
            : textMode === "selection"
              ? "propBar.tip.hAlignOf"
              : "propBar.tip.hAlignNext",
        )}
        value={textVal((e): TextHAlign | "" => e.hAlign, curText.hAlign) ?? ""}
        placeholder={varies}
        options={H_ALIGNS.map((o) => ({ value: o.value as TextHAlign | "", label: t(o.labelKey) }))}
        onChange={(v) => {
          // ⚠ `""` is in the type so a MIXED selection can show `Varies`; no
          //   option carries it, so a click cannot produce one. The guard says so.
          if (v)
            setText(
              (e) => ({ ...e, hAlign: v }),
              "Change justification",
              () => (drawing.currentTextStyle = { ...curText, hAlign: v }),
            );
        }}
      />
      </>
    ),
    vAlign: (
      <>
      <Select
        ariaLabel={t("propBar.aria.vAlign")}
        className="propbar-sel"
        disabled={textMode === "off"}
        title={t(
          textMode === "off"
            ? "propBar.tip.selectTextFirst"
            : textMode === "selection"
              ? "propBar.tip.vAlignOf"
              : "propBar.tip.vAlignNext",
        )}
        value={textVal((e): TextVAlign | "" => e.vAlign, curText.vAlign) ?? ""}
        placeholder={varies}
        options={V_ALIGNS.map((o) => ({ value: o.value as TextVAlign | "", label: t(o.labelKey) }))}
        onChange={(v) => {
          if (v)
            setText(
              (e) => ({ ...e, vAlign: v }),
              "Change vertical alignment",
              () => (drawing.currentTextStyle = { ...curText, vAlign: v }),
            );
        }}
      />
      </>
    ),
    bold: (
      markButton(MARKS[0])
    ),
    italic: (
      markButton(MARKS[1])
    ),
    underline: (
      markButton(MARKS[2])
    ),
    widthFactor: (
      <>
      {/*
        ⚠ WIDTH FACTOR and OBLIQUE are the STYLE's, and a text carries its own
        only as `stretch` / `lean` — RELATIVE multipliers, so they compose inside
        a block walk with no style table (`entity.ts`). The bar shows and takes
        the ABSOLUTE value the text draws with; `textProps.ts` converts, and the
        style's own value re-attaches. With nothing selected they set the NEXT
        text's (fix/109), which TEXT applies the same way.
      */}
      <Select
        ariaLabel={t("propBar.aria.widthFactor")}
        className={barSel(widthOverridden)}
        disabled={textMode === "off"}
        title={
          textMode === "off"
            ? t("propBar.tip.selectTextFirst")
            : textMode === "current"
              ? t("propBar.tip.widthNext")
              : widthOverridden
                ? t("propBar.tip.widthOverridden")
                : t("propBar.tip.widthOf")
        }
        value={widthValue}
        placeholder={varies}
        options={foldIn(WIDTH_FACTORS, widthShown).map((n) => ({ value: String(n), label: String(n) }))}
        onChange={(v) => {
          const n = Number(v);
          if (!(n > 0)) return;
          if (textMode === "current") {
            setCurText({ widthFactor: n === curStyle.widthFactor ? undefined : n });
            return;
          }
          applyTo(texts, (e) => withWidthFactor(e, n, styleOf(e)), "Change width factor");
        }}
      />
      </>
    ),
    oblique: (
      <>
      <Select
        ariaLabel={t("propBar.aria.oblique")}
        className={barSel(obliqueOverridden)}
        disabled={textMode === "off"}
        title={
          textMode === "off"
            ? t("propBar.tip.selectTextFirst")
            : textMode === "current"
              ? t("propBar.tip.obliqueNext")
              : obliqueOverridden
                ? t("propBar.tip.obliqueOverridden")
                : t("propBar.tip.obliqueOf")
        }
        value={obliqueValue}
        placeholder={varies}
        options={foldIn(OBLIQUES, obliqueShown).map((n) => ({
          value: String(n),
          label: t("propBar.opt.degrees", { angle: n }),
        }))}
        onChange={(v) => {
          const n = Number(v);
          if (textMode === "current") {
            setCurText({ oblique: n === curStyle.obliqueAngle ? undefined : n });
            return;
          }
          applyTo(texts, (e) => withOblique(e, n, styleOf(e)), "Change oblique angle");
        }}
      />
      </>
    ),
    rotation: (
      <>
      <Select
        ariaLabel={t("propBar.aria.rotation")}
        className="propbar-sel"
        disabled={textMode !== "selection"}
        title={t(
          textMode === "off"
            ? "propBar.tip.selectTextFirst"
            : textMode === "current"
              ? "propBar.tip.rotationNext"
              : "propBar.tip.rotationOf",
        )}
        value={rotationValue}
        placeholder={textMode === "selection" ? varies : "—"}
        options={foldIn(ROTATIONS, rotationShown).map((n) => ({
          value: String(n),
          label: t("propBar.opt.degrees", { angle: n }),
        }))}
        onChange={(v) => {
          const r = (Number(v) * Math.PI) / 180;
          applyTo(texts, (e) => ({ ...e, rotation: r }), "Rotate text");
        }}
      />
      </>
    ),
    singleLine: (
      <>
      {/*
        ⛔⛔ **SINGLE LINE — requested 2026-09-29: *the standard text tool should
        let a drafter draw a rectangle to create text in, with the option of
        single-line text.*** The setting TEXT's `Single` / `Box` keywords write,
        so the command line and the bar are one state with two doors.

        ⚠ **A `Toggle`, not a press-button**, on the PM's own distinction a few
        lines up: B / I / U are marks applied to a thing; this is a persistent
        way of working, like Ortho — exactly what a `Toggle` reads as.

        ⚠ **Disabled while anything is selected**, the hatch controls' ruling:
        it says how the NEXT text is placed, and the strip beside it reads
        "3 selected". Whether a selected text wraps is its wrap width, which the
        Properties palette edits.
      */}
      <Toggle
        inline
        label={t("propBar.singleLine")}
        ariaLabel={t("propBar.aria.singleLine")}
        checked={singleLine}
        disabled={has}
        title={t(has ? "propBar.tip.singleLineSelected" : "propBar.tip.singleLine")}
        onChange={(next) => {
          // ⛔⛔ **While TEXT is asking for its first point, the switch ANSWERS
          //   it** — §11.6c put this switch on the bar exactly while TEXT runs,
          //   and TEXT reads the setting once, at its start. Writing the setting
          //   alone would change the NEXT text and leave the prompt the drafter
          //   is looking at asking for a box corner. `Single` / `Box` are TEXT's
          //   own keywords and write this same setting, so the bar and the
          //   command line stay one state with two doors.
          const want = next ? "Single" : "Box";
          if (session?.keywords?.includes(want) && session.answerKeyword?.(want)) return;
          useSettingsStore.getState().setDrafting({ textSingleLine: next });
        }}
      />
      </>
    ),
    dimStyle: (
      <>
      <Select
        ariaLabel={t("propBar.aria.dimStyle")}
        className="propbar-sel"
        disabled={dimMode === "off"}
        title={t(
          dimMode === "off"
            ? "propBar.tip.selectDimFirst"
            : dimMode === "selection"
              ? "propBar.tip.dimStyleOf"
              : "propBar.tip.dimStyleNext",
        )}
        value={(dimMode === "selection" ? sharedOf(dims, (e) => e.styleId) : curDim.styleId) ?? ""}
        placeholder={varies}
        options={drawing.dimStyles().map((st) => ({ value: st.id, label: st.name }))}
        onChange={(v) => {
          if (dimMode === "current") {
            // ⚠ `{ styleId }` alone: the current overrides were measured against
            //   the OLD style, and DIMSTYLE's Set has always discarded them.
            drawing.currentDimStyle = { styleId: v };
            return;
          }
          applyTo(dims, (e) => ({ ...e, styleId: v }), "Change dimension style");
        }}
      />
      </>
    ),
    dimFootInch: (
      <>
      {/*
        ⛔ **FEET AND INCHES, OR INCHES ONLY** — the owner's request of
        2026-10-30: *the drop downs for dimension styles: if you are in
        feet/inches mode you should be able to choose feet/inches or just
        inches.* A §8.3 style field (`footInchForm`), so a selection's value is
        an OVERRIDE through `withOverride` like every row here, and with nothing
        selected it shows the current style's, which DIMSTYLE sets.
        ⚠ Only in a feet-and-inches drawing (`footInchDrawing`, below): in any
        other there are no feet to drop and the control would change nothing.
      */}
      <Select
        ariaLabel={t("propBar.aria.dimFootInch")}
        className={barSel(dimOverridden("footInchForm"), "propbar-dimunits")}
        disabled={dimMode === "off"}
        title={dimTip("footInchForm", "propBar.tip.dimFootInchOf")}
        value={dimVal((s): FootInchForm | "" => s.footInchForm) ?? ""}
        placeholder={varies}
        options={DIM_FOOT_INCH.map((o) => ({ value: o.value as FootInchForm | "", label: t(o.labelKey) }))}
        onChange={(v) => {
          if (v) setDim("footInchForm", v, "Change dimension lengths");
        }}
      />
      </>
    ),
    dimMetricUnit: (
      <>
      {/*
        ⛔ **MILLIMETRES, CENTIMETRES OR METRES** — fix/105, the owner's request
        of 2026-10-30: *for metric dims, you should be able to set mm, cm, etc as
        default.* fix/098's dropdown's metric twin: a selection's value is an
        override; choosing the DRAWING's own unit stores null, so it rejoins a
        style that follows the drawing (`metricUnitStored`).
        ⚠ Only in a metric drawing (`metricDrawing`, below).
      */}
      <Select
        ariaLabel={t("propBar.aria.dimMetricUnit")}
        className={barSel(dimOverridden("metricUnit"), "propbar-dimunits")}
        disabled={dimMode === "off"}
        title={dimTip("metricUnit", "propBar.tip.dimMetricUnitOf")}
        value={dimVal((s): MetricUnit | "" => metricUnitShown(unitsNow, s.metricUnit)) ?? ""}
        placeholder={varies}
        options={METRIC_UNITS.map((m) => ({ value: m as MetricUnit | "", label: baseUnitName(m) }))}
        onChange={(v) => {
          if (v) setDim("metricUnit", metricUnitStored(unitsNow, v), "Change dimension units");
        }}
      />
      </>
    ),
    dimZeroFeet: (
      <>
      {/*
        ⛔ **ZERO FEET** — fix/105, the owner's choice of 2026-10-30: `0'-6"`
        (on, as before) or `6"`. A `Toggle`, his standing rule. A §8.3 style
        field, so a selection's value is an override through `withOverride`, as
        the dropdown beside it. ⚠ Off as well while the selection prints INCHES
        ONLY, where there are no feet to show.
      */}
      <Toggle
        inline
        label={t("prop.zeroFeet")}
        ariaLabel={t("propBar.aria.dimZeroFeet")}
        checked={dimVal((s) => s.showZeroFeet !== false) ?? true}
        disabled={dimMode === "off" || dimVal((s) => s.footInchForm) !== "feet-and-inches"}
        title={dimTip("showZeroFeet", "propBar.tip.dimZeroFeetOf")}
        onChange={(next) => setDim("showZeroFeet", next, "Change dimension zero feet")}
      />
      </>
    ),
    dimTextStyle: (
      <>
      {/*
        ⛔⛔ **A DIMENSION'S TEXT — requested 2026-09-29: *the same for
        dimensions with text.*** Text style, font, height, both placements and
        the override text, beside the dimension style.

        ⚠⚠ **Every one of these but the override text is a §8.3 STYLE field**,
        and a per-dimension value is an OVERRIDE through `withOverride` — the one
        rule `DIMOVERRIDE` and the Properties palette already share. So setting
        a row back to the style's value RE-ATTACHES it, and a row reads
        overridden only when the dimension actually carries an override for it.

        ⚠ **The FONT is read-only here, and that is §8.3 rather than a gap.** A
        dimension has no font of its own: it names a TEXT STYLE and draws in that
        style's font. A font control that wrote anything would have to invent a
        text style or a run on a picture that has no runs — so it SHOWS the font
        and says to change the text style.

        ⚠ **With nothing selected these set the NEXT dimension** (fix/109,
        2026-10-31): `CurrentDimStyle.overrides`, stamped by the DIM commands.
        Until then they showed the current style's values, disabled — the owner
        could change them on the bar only with a dimension selected.
      */}
      <Select
        ariaLabel={t("propBar.aria.dimTextStyle")}
        className={barSel(dimOverridden("textStyleId"))}
        disabled={dimMode === "off"}
        title={dimTip("textStyleId", "propBar.tip.dimTextStyleOf")}
        value={dimVal((s) => s.textStyleId) ?? ""}
        placeholder={varies}
        options={drawing.textStyles().map((st) => ({ value: st.id, label: st.name }))}
        onChange={(v) => setDim("textStyleId", v, "Change dimension text style")}
      />
      </>
    ),
    dimFont: (
      <>
      <Select
        ariaLabel={t("propBar.aria.dimFont")}
        className="propbar-sel"
        disabled
        title={t("propBar.tip.dimFont")}
        value={dimFont ?? ""}
        placeholder={varies}
        options={dimFont ? [{ value: dimFont, label: dimFont }] : []}
        onChange={() => {}}
      />
      </>
    ),
    dimTextHeight: (
      <>
      <Select
        ariaLabel={t("propBar.aria.dimTextHeight")}
        className={barSel(dimOverridden("textHeight"))}
        disabled={dimMode === "off"}
        title={dimTip("textHeight", "propBar.tip.dimTextHeightOf")}
        value={String(dimVal((s) => s.textHeight) ?? "")}
        placeholder={varies}
        options={heightOptions(dimVal((s) => s.textHeight) ?? 0, dimStyleHeights).map((n) => ({
          value: String(n),
          label: String(n),
        }))}
        onChange={(v) => {
          const n = Number(v);
          if (n > 0) setDim("textHeight", n, "Change dimension text height");
        }}
      />
      </>
    ),
    dimTextPlacement: (
      <>
      <Select
        ariaLabel={t("propBar.aria.dimTextPlacement")}
        className={barSel(dimOverridden("textPlacement"))}
        disabled={dimMode === "off"}
        title={dimTip("textPlacement", "propBar.tip.dimTextPlacementOf")}
        value={dimVal((s): TextVerticalPlacement | "" => s.textPlacement) ?? ""}
        placeholder={varies}
        options={DIM_V.map((o) => ({ value: o.value as TextVerticalPlacement | "", label: t(o.labelKey) }))}
        onChange={(v) => {
          if (v) setDim("textPlacement", v, "Change dimension text placement");
        }}
      />
      </>
    ),
    dimTextHorizontal: (
      <>
      <Select
        ariaLabel={t("propBar.aria.dimTextHorizontal")}
        className={barSel(dimOverridden("textHorizontal"))}
        disabled={dimMode === "off"}
        title={dimTip("textHorizontal", "propBar.tip.dimTextHorizontalOf")}
        value={dimVal((s): TextHorizontalPlacement | "" => s.textHorizontal) ?? ""}
        placeholder={varies}
        options={DIM_H.map((o) => ({ value: o.value as TextHorizontalPlacement | "", label: t(o.labelKey) }))}
        onChange={(v) => {
          if (v) setDim("textHorizontal", v, "Change dimension text placement");
        }}
      />
      </>
    ),
    dimTextOverride: (
      <>
      <OverrideTextInput
        key={dims.map((d) => d.id).join(",")}
        // ⚠ `""`, not `null`, outside a dimension selection — found on screen:
        //   `null` is the MIXED value, so the disabled box read "Varies" with
        //   nothing selected at all.
        value={dimMode === "selection" ? dimOverrideText : ""}
        disabled={dimMode !== "selection"}
        variesLabel={varies}
        onCommit={(v) =>
          applyTo(
            dims,
            (e) => {
              // ⚠ EMPTY clears the override — absent means "just the
              //   measurement" (`dimension.ts`). A deliberate blank dimension is
              //   `DIMOVERRIDE`'s and the palette's to make; the bar's empty box
              //   reads as "no override", and that is what it stores.
              const { textOverride: _old, ...rest } = e;
              return v ? { ...rest, textOverride: v } : (rest as DimensionEntity);
            },
            "Change dimension text",
          )
        }
      />
      </>
    ),
    hatchPattern: (
      <>
      {/*
        §11.6a's HATCH: what the next `HATCH` will make. ⚠ §11.6 named colour,
        linetype and lineweight; hatch is new to this bar and its spec line
        follows the shape that shipped.

        ⛔⛔ **THE SELECTION'S HATCHES, since 2026-10-07.** With hatches
        selected these EDIT them — pattern, scale and islands, each one undo
        step, the text block's rule. It was disabled over any selection, on the
        argument that `patternName` is not a property of a line; that argument
        still holds and is why a selection with NO hatch keeps these OFF.
        ⚠ This closes §11.6a's recorded gap — restyling an existing hatch BY
        PICTURE — for the bar. HATCHEDIT and the palette still do it by name.
      */}
      <Select
        ariaLabel={t("propBar.aria.hatch")}
        className="propbar-sel"
        disabled={hatchMode === "off"}
        title={hatchTip("propBar.tip.hatchOf", "propBar.tip.hatchNext")}
        value={patternShown ?? ""}
        placeholder={varies}
        buttonLabel={patternShown === null ? undefined : <HatchSwatch name={patternShown} />}
        /*
          ⚠⚠ **NODE labels here, STRING labels in the layers panel's linetype
          column, and the difference is deliberate.** `optionText` reads
          type-ahead out of STRING labels only, so a node label costs it — which
          the linetype column avoided by putting its swatch in `buttonLabel`
          alone. **Here the pictures ARE the feature**: this is the surface where
          a drafter tells ANSI31 from ANSI37, and eight names cannot. The
          accessible name survives because the label's DOM still carries text.
          ⚠ Restoring type-ahead would mean an `optionTextOf` prop on a shared
          component with 116 call sites. Not for eight items.
        */
        // ⚠ The selection's own patterns are FOLDED IN — an imported hatch's
        //   pattern need not be one of the shipped ones, and a control that
        //   read "Varies" over a single hatch would misreport it (`foldIn`).
        options={[
          ...STANDARD_PATTERNS.map((p) => p.name),
          ...hatches.map((h) => h.patternName).filter((n) => !STANDARD_PATTERNS.some((p) => p.name === n)),
        ]
          .filter((n, i, all) => all.indexOf(n) === i)
          .map((name) => ({
            value: name,
            label: (
              <span className="propbar-hatchopt">
                <HatchSwatch name={name} />
                {name}
              </span>
            ),
          }))}
        onChange={(v) => setHatch({ patternName: v }, "Change hatch pattern")}
      />
      </>
    ),
    hatchScale: (
      <>
      {/*
        ⚠ A PRESET LIST, not a free number. The palette already has a free
        numeric `patternScale` row and `HATCH` prompts for one, so arbitrary
        precision lives where it already lives. ⛔ `SizeSelect` would have been
        the editable combobox and is UNAVAILABLE: `proseInTemplates.test.ts`
        grants it an i18n exemption on the grounds that Draft has zero callers,
        and becoming its first caller is the condition that entry names as
        revoking it.
      */}
      <Select
        ariaLabel={t("propBar.aria.hatchScale")}
        className="propbar-sel"
        disabled={hatchMode === "off"}
        title={hatchTip("propBar.tip.hatchScaleOf", "propBar.tip.hatchScaleNext")}
        value={scaleShown === null ? "" : String(scaleShown)}
        placeholder={varies}
        options={foldIn(HATCH_SCALES, scaleShown, hatches.map((h) => h.patternScale)).map((n) => ({
          value: String(n),
          label: String(n),
        }))}
        onChange={(v) => {
          const n = Number(v);
          if (n > 0) setHatch({ patternScale: n }, "Change hatch scale");
        }}
      />
      </>
    ),
    islands: (
      <>
      {/*
        ⚠ Islands BY NAME. Three little diagrams is the classic control and a
        second drawing problem inside a feature that already has one — recorded,
        not built. ⚠ The keys are `prop.opt.*`, the ones the Properties palette's
        own Islands row uses: one vocabulary for one concept on two surfaces.
      */}
      <Select
        ariaLabel={t("propBar.aria.islands")}
        className="propbar-sel"
        disabled={hatchMode === "off"}
        title={hatchTip("propBar.tip.islandsOf", "propBar.tip.islandsNext")}
        value={islandShown ?? ""}
        placeholder={varies}
        options={[
          { value: "normal" as IslandMode | "", label: t("prop.opt.normal") },
          { value: "outer" as IslandMode | "", label: t("prop.opt.outer") },
          { value: "ignore" as IslandMode | "", label: t("prop.opt.ignore") },
        ]}
        onChange={(v) => {
          // ⚠ `""` is the mixed value; no option carries it.
          if (v) setHatch({ islandMode: v }, "Change hatch islands");
        }}
      />
      </>
    ),
    plotStyle: (
      <Select
        ariaLabel={t("propBar.aria.plotStyle")}
        className="propbar-sel"
        disabled={plotUnavailable}
        title={t(
          plotUnavailable
            ? "propBar.tip.plotStyleNone"
            : has
              ? "propBar.tip.plotStyleOf"
              : "propBar.tip.plotStyleNew",
        )}
        value={plotValue}
        placeholder={varies}
        options={[
          { value: BY_LAYER, label: "ByLayer" },
          ...plotNames.map((n) => ({ value: n, label: n })),
        ]}
        onChange={(v) =>
          apply(
            (x) => {
              const { plotStyle: _old, ...rest } = x;
              return (v === BY_LAYER ? rest : { ...rest, plotStyle: v }) as Entity;
            },
            "Change plot style",
            () => {
              drawing.currentPlotStyle = v;
            },
          )
        }
      />
    ),
  };

  /**
   * ⛔⛔ **THE ROW IN UNITS — one row since fix/109 (2026-10-31).** Every group
   * is on the bar as its LEAD unit — a rule (not before the first), its toggle
   * and its lead control: the layer, text style, dimension style, hatch pattern
   * — whatever is running, selected or turned off. While the group is SHOWN its
   * other controls follow, one unit each. A unit moves to the `»` flyout whole,
   * so a toggle never leaves its lead control behind.
   */
  // ⚠ Built here, not inline in the conditional below: `jsxChildExpressions`
  //   reads a class string inside a child EXPRESSION as prose it cannot tell
  //   from English, and an element of its own is what this is.
  const groupSep = <span className="propbar-sep propbar-groupsep" aria-hidden="true" />;
  const units: BarUnit[] = CONTEXT_GROUPS.flatMap((g, gi): BarUnit[] => {
    const lead: BarUnit = {
      key: leadKey(g),
      group: g,
      node: (
        <>
          {gi > 0 && groupSep}
          {groupToggle(g)}
          {controls[GROUP_LEAD[g]]}
        </>
      ),
    };
    if (!groups.includes(g)) return [lead];
    // ⚠ fix/098's control leaves the row, not just the screen, in a drawing with no feet.
    const fields = GROUP_FIELDS[g].filter(
      (f) => ((f !== "dimFootInch" && f !== "dimZeroFeet") || footInchDrawing) && (f !== "dimMetricUnit" || metricDrawing),
    );
    return [lead, ...fields.map((f) => ({ key: f, group: g, node: controls[f] }))];
  });

  /**
   * ⛔⛔ **ONE FIXED-HEIGHT ROW — the UI never jumps (2026-10-07's reason for
   * two fixed rows, kept by one since fix/109).** The row never wraps and never
   * grows: what does not fit goes into the `»` flyout.
   *
   * The mechanism is the ribbon's, reused rather than re-derived: natural widths
   * are MEASURED with every unit on screen (`fit === null`), cached against
   * the unit list, and `fitPanels` decides how many fit — reserving the `»`
   * button's width only when something will actually overflow.
   *
   * ⚠ An unmeasurable row (`clientWidth` 0 — jsdom, or a bar not yet laid out)
   * shows everything rather than one unit: "no width" is not "no room", and
   * clipping is the CSS backstop either way.
   * ⚠ The side docks do not fit at all: their column scrolls, which is
   * `.propbar-vertical`'s own ruling, so there is nothing to overflow into.
   */
  const fitRef = useRef<HTMLDivElement>(null);
  const measured = useRef<{ sig: string; widths: number[] } | null>(null);
  /** Which units are on the bar; `null` is all of them. */
  const [fit, setFit] = useState<boolean[] | null>(null);
  const leads = units.map((u) => u.key === leadKey(u.group));
  const [flyout, setFlyout] = useState<{ x: number; y: number; up: boolean } | null>(null);
  // ⚠ The SIZE is part of the signature: a unit measured at Medium is not its width at Large.
  const unitSig = `${dock}|${barSize}|${units.map((u) => u.key).join(",")}`;
  useLayoutEffect(() => {
    const el = fitRef.current;
    if (!el || vertical) {
      setFit(null);
      return;
    }
    const measure = () => {
      const available = el.clientWidth;
      if (available <= 0) {
        setFit(null);
        return;
      }
      const cached = measured.current;
      if (cached && cached.sig === unitSig) {
        setFit(fitUnits(cached.widths, leads, available));
        return;
      }
      const kids = [...el.querySelectorAll<HTMLElement>(":scope > .propbar-unit")];
      if (kids.length !== units.length) {
        // Not everything is on screen, so nothing here is a natural width.
        // `fit` is a dependency so this comes back once it all is.
        setFit(null);
        return;
      }
      const widths = kids.map((k) => k.getBoundingClientRect().width + PROPBAR_GAP);
      measured.current = { sig: unitSig, widths };
      setFit(fitUnits(widths, leads, available));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [unitSig, fit === null, vertical, units.length]);

  // Click away or Escape closes the flyout — any popover has to, or the first
  // stray click leaves it floating over the drawing. ⚠ Not on a click INSIDE
  // it: its controls are dropdowns, and closing on the click that opens one
  // would unmount the dropdown with its own popup.
  useEffect(() => {
    if (!flyout) return;
    const close = () => setFlyout(null);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFlyout(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", key);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", close);
    };
  }, [flyout]);

  // ⚠ A stale `fit` (a different unit list, before the effect re-measures) is
  //   read as "everything", never misapplied to the wrong units.
  const fitNow = fit && fit.length === units.length ? fit : null;
  const onBar = fitNow ? units.filter((_, i) => fitNow[i]) : units;
  const overflowed = fitNow ? units.filter((_, i) => !fitNow[i]) : [];
  // ⚠ A flyout left open over units that have all come back onto the bar would
  // be an empty box floating over the drawing.
  const flyoutOpen = flyout !== null && overflowed.length > 0;

  /**
   * ⛔⛔ **THE RIGHT-CLICK MENU — fix/111, 2026-10-31** (the owner: the bar *"has
   * not right click options"*). The ribbon's own `ContextMenu`, with its
   * segmented rows and the current choice lit: Dock, Size, Show all, and the
   * four groups, each choice through the SAME write its other doors use
   * (`dockBar`, `sizeBar`, `pressShowAll`, `pressGroup`).
   *
   * ⚠ From anywhere on the bar — its empty space, its labels, the group buttons —
   * but NOT from inside a dropdown or an input, which keep their own right-click.
   */
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const openMenu = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest?.("input, textarea, .uisel")) return;
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY });
  };
  const showingAll = allShown(context, groupState);
  const menuItems = (): ContextMenuItem[] => [
    {
      label: t("interface.ribbonDock.label"),
      onClick: () => {},
      choices: RIBBON_DOCKS.map((d) => ({
        label: t(DOCK_EDGE_LABEL[d]),
        checked: d === dock,
        onClick: () => dockBar("propbar", d),
      })),
    },
    {
      label: t("propBar.menu.size"),
      onClick: () => {},
      choices: BAR_SIZES.map((sz) => ({
        label: t(SIZE_NAME[sz]),
        checked: sz === storedSize,
        onClick: () => sizeBar("propbar", sz),
      })),
    },
    {
      label: t("propBar.showAll"),
      separatorBefore: true,
      onClick: () => {},
      choices: [false, true].map((on) => ({
        label: t(on ? "propBar.menu.on" : "propBar.menu.off"),
        checked: on === showingAll,
        onClick: () => storeGroups(pressShowAll(on, context, groupState)),
      })),
    },
    // ⚠ One Off / On row per group — the four buttons, as the bar draws them,
    //   each press through `pressGroup`. (One row of four segments would read as
    //   "pick one"; `Segmented` lights exactly one.)
    ...CONTEXT_GROUPS.map(
      (g, i): ContextMenuItem => ({
        label: t(GROUP_LABELS[g]),
        separatorBefore: i === 0,
        onClick: () => {},
        choices: [false, true].map((on) => ({
          label: t(on ? "propBar.menu.on" : "propBar.menu.off"),
          checked: on === groups.includes(g),
          title: t(GROUP_TIPS[g]),
          onClick: () => {
            if (on !== groups.includes(g)) storeGroups(pressGroup(g, context, groupState));
          },
        })),
      }),
    ),
    // ~~fix/112: which of the five toolbars are on — on every bar's menu.~~
    // ⛔ fix/123: the properties bar's menu is the BAR's only (the owner's
    //   ruling); the toolbar rows live on the toolbars' own menus.
  ];

  return (
    <div
      className={`propbar propbar-${dock}${vertical ? " propbar-vertical" : ""} propbar-size-${barSize}`}
      role="toolbar"
      aria-label={t("subject.propertiesBar")}
      data-groups={groups.join(" ")}
      data-size={barSize}
      // ⚠ Bare NUMBERS: React writes a custom property as given, and the
      //   stylesheet multiplies by px.
      style={{ "--ui-scale": themeScale * BAR_SCALE[barSize], "--propbar-k": BAR_SCALE[barSize] } as React.CSSProperties}
      onContextMenu={openMenu}
    >
      {/*
        ⛔⛔ ONE ROW — fix/109, 2026-10-31, the owner: *"that is the duplicate
        Current should just show the line below and there shouldnt be two"*. The
        quick bar's first row (the scope, layer, text style, plot style, hatch
        pattern and Show all) was read as a copy of its second that did not
        expand. Its contents are here, once: the scope, each group led by its
        toggle and its current value, and Show all at the end.
      */}
      <div className="propbar-row propbar-row-main">
        <DockGrip bar="propbar" vertical={vertical} />
        {/* ⚠⚠ Found by DRIVING, 2026-08-27. A literal inside a JSX EXPRESSION
            CONTAINER — a fourth shape, and the one neither new guard sees: the
            attribute guard reads attributes and the text-child guard reads
            `>text<`. This read *"Current"* beside a French *Échelle*.
            ⚠ `tPlural`, not `${n} selected` — a count in a sentence. */}
        <span className="propbar-scope">
          {has ? tPlural("propBar.selected", selected.length) : t("propBar.scope.current")}
        </span>
        <div className="propbar-fit" ref={fitRef}>
          {onBar.map((u) => (
            <span key={u.key} className="propbar-unit" data-unit={u.key}>
              {u.node}
            </span>
          ))}
          {overflowed.length > 0 && (
            <button
              type="button"
              className="propbar-more"
              aria-label={t("propBar.aria.more")}
              aria-expanded={flyoutOpen}
              title={t("propBar.tip.more")}
              // Stopped, or the window-level close above would fire on the same
              // gesture that opened it and nothing would ever appear.
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                if (flyoutOpen) {
                  setFlyout(null);
                  return;
                }
                const r = e.currentTarget.getBoundingClientRect();
                const up = dock === "bottom";
                setFlyout({ x: window.innerWidth - r.right, y: up ? window.innerHeight - r.top : r.bottom, up });
              }}
            >
              »
            </button>
          )}
        </div>
        {/*
          ⚠ Show all — the quick bar's pin, kept (2026-10-07): it turns every
          group on, whatever is running. A `Toggle`, the project's standing rule,
          at the row's END and outside the fit, so the `»` never takes it.
          Persisted: it is how this drafter likes the bar.
        */}
        <Toggle
          inline
          label={t("propBar.showAll")}
          ariaLabel={t("propBar.aria.showAll")}
          // ⛔ fix/110: what is TRUE — every group showing — not the stored flag,
          //   which read ON over a collapsed group (`allShown`, propBarContext.ts).
          checked={allShown(context, groupState)}
          title={t("propBar.tip.showAll")}
          onChange={(next) => storeGroups(pressShowAll(next, context, groupState))}
        />
      </div>

      {flyoutOpen &&
        // ⚠ PORTALLED and FIXED, `Select`'s own answer: the row clips at its
        // edge on purpose, and a popover inside them would be clipped with them.
        // ⚠ It carries `propbar` so every control in it is styled exactly as on
        // the bar — the same control in a different container.
        createPortal(
          <div
            className="propbar propbar-flyout"
            role="group"
            aria-label={t("propBar.aria.more")}
            style={{
              right: flyout.x,
              ...(flyout.up ? { bottom: flyout.y } : { top: flyout.y }),
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {overflowed.map((u, i) => (
              <span key={u.key} className="propbar-unit" data-unit={u.key}>
                {/* ⚠ A group whose toggle stayed on the bar arrives here
                    without its name; its first unit gets a plain one, so a run
                    of dropdowns there is never anonymous. */}
                {flyoutNeedsLabel(overflowed, i) && (
                  <span className="propbar-label">{t(GROUP_LABELS[u.group])}</span>
                )}
                {u.node}
              </span>
            ))}
          </div>,
          document.body,
        )}

      {/* fix/111: the INNER edge — the one facing the drawing — sizes the bar. */}
      <SizeGrip bar="propbar" dock={dock} size={storedSize} onPreview={(s) => setPreviewSize(s as BarSize | null)} />

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems()} onClose={() => setMenu(null)} />}
    </div>
  );
}

/**
 * fix/111: what each size multiplies the bar by. Medium is 1 — the bar as it
 * was. ⚠ Small still fits German's longest toggle (Schraffur) and the dropdowns
 * shrink before the toggles do (measured in WebKitGTK).
 */
export const BAR_SCALE: Record<BarSize, number> = { small: 0.85, medium: 1, large: 1.25 };

const SIZE_NAME: Record<BarSize, StringKey> = {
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
const SWATCHES: { label: string; labelKey: StringKey; value: string }[] = [
  { label: "Red", labelKey: "color.red", value: "#ff0000" },
  { label: "Yellow", labelKey: "color.yellow", value: "#ffff00" },
  { label: "Green", labelKey: "color.green", value: "#00ff00" },
  { label: "Cyan", labelKey: "color.cyan", value: "#00ffff" },
  { label: "Blue", labelKey: "color.blue", value: "#0000ff" },
  { label: "Magenta", labelKey: "color.magenta", value: "#ff00ff" },
  { label: "White", labelKey: "color.white", value: "#ffffff" },
];
