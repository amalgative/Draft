import type { DimensionEntity, Entity } from "../../engine/scene/entity";
import { withOverride } from "../../engine/scene/dimStyle";
import type { DimOverrides, DimStyle } from "../../engine/scene/dimStyle";
import { fmtLen } from "../format";
import { t as tr, tPlural as trPlural } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { CommandContext, CommandDef } from "../types";
import { hasFootInchForm, hasMetricUnit, metricUnitShown, metricUnitStored, type MetricUnit } from "../../engine/units/units";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * DIMOVERRIDE (spec.md §8.3).
 *
 * ⚠ **§8.3 SAYS "a single dimension may detach one property while remaining a
 * member of its style", AND NOTHING COULD WRITE THE FIELD.** `overrides` was
 * declared on the entity, resolved by `resolveDimStyle`, and READ by three
 * consumers — `Drawing.dimStyleFor` for the screen, the DXF writer and the
 * plotter — while no command, no palette and not even `makeDimensionFields`
 * could put a value in it. **A field with three readers and no writer**, which is
 * a shape worth naming: the sweeps this project runs look for code nothing
 * reaches, and this is code everything reaches that nothing can reach INTO.
 *
 * **The vocabulary is §8.3's own five groups**, exactly as `DIMSTYLE Edit` uses
 * them, so a drafter who has edited a style already knows where every property
 * lives and there is one grouping to learn rather than two. Two prompts reach any
 * of the nineteen — group, then property — which is why there is no arbitrary
 * "commonly overridden" subset here. An arbitrary subset is the thing that makes
 * a drafter go looking for the command that does the rest.
 *
 * ⚠ **ONE PROPERTY AT A TIME, and that is §8.3's sentence rather than a
 * limitation.** `DIMSTYLE Edit` asks every field in a group and commits all of
 * them, which is right for a style — a style HAS all nineteen values. An override
 * is a DETACHMENT, and committing a group's worth would detach five properties
 * when the drafter asked to detach one, silently freezing four of them against
 * later style edits. **The difference between the two commands is not the
 * prompts, it is what an unanswered field means.**
 */

/** A property that can be overridden: how to ask for it, and where it lands. */
interface Overridable {
  /** The keyword a drafter types. */
  key: string;
  /** The field on `DimStyle` it writes. */
  field: keyof DimOverrides;
  /**
   * ⚠ What a drafter READS for this property. `key` above is what they TYPE
   * and the two must not merge — the split `properties.ts` rests on.
   */
  labelKey: StringKey;
  /** How to read the current resolved value for the prompt's default. */
  show: (s: DimStyle) => string;
  /**
   * Ask for the value. Returns the patch, or null when cancelled — a wrapper
   * rather than the value itself, because `null` IS a legitimate answer for the
   * colour and lineweight fields (it means ByLayer) and would otherwise be
   * indistinguishable from a cancel. `askColor`'s reasoning in `dimCommands.ts`.
   */
  ask: (ctx: CommandContext, s: DimStyle) => Promise<DimOverrides | null>;
  /**
   * ⚠ Offered only while this holds — fix/098's feet-and-inches choice, which
   * means nothing in a drawing with no feet. Absent: always offered.
   */
  offered?: () => boolean;
}

const BY_LAYER_WORD = "ByLayer";

/** fix/105: the metric units as a drafter TYPES them — the symbols, canonical in every language. */
const METRIC_WORD: Record<MetricUnit, string> = { millimeters: "mm", centimeters: "cm", meters: "m" };

/** A distance property — the commonest shape, so it is a helper rather than six copies. */
/**
 * ⚠⚠ **`key` is what a drafter TYPES; `labelKey` is what they READ.** The two
 * were one `label: string` until 2026-08-26. `key` feeds `isWord` and the
 * `Override [Overshoot/Offset/…]` keyword list, so it stays CANONICAL ENGLISH —
 * the same ruling `properties.ts` rests on (decided 2026-08-22).
 */
function distanceProp(
  key: string,
  field: keyof DimOverrides,
  labelKey: StringKey,
  { min = 0, allowZero = true }: { min?: number; allowZero?: boolean } = {},
): Overridable {
  return {
    key,
    field,
    labelKey,
    show: (s) => fmtLen(s[field] as number),
    ask: async (ctx, s) => {
      const current = s[field] as number;
      const res = await ctx.getDistance({
        prompt: tr("dimo.prompt.value", { label: tr(labelKey), current: fmtLen(current) }),
        basePoint: { x: 0, y: 0 },
        defaultValue: current,
        validate: (v) =>
          v > min || (allowZero && v === min)
            ? null
            : allowZero
              ? tr("dimo.validate.notNegative", { label: tr(labelKey) })
              : tr("dimo.validate.greaterThan", { label: tr(labelKey), min }),
      });
      if (res.kind !== "distance") return null;
      return { [field]: res.value } as DimOverrides;
    },
  };
}

/** A colour property — `null` is ByLayer, exactly as on the style (§8.3). */
function colorProp(key: string, field: keyof DimOverrides, labelKey: StringKey): Overridable {
  return {
    key,
    field,
    labelKey,
    show: (s) => (s[field] as string | null) ?? BY_LAYER_WORD,
    ask: async (ctx, s) => {
      const shown = (s[field] as string | null) ?? BY_LAYER_WORD;
      const res = await ctx.getString({
        // ⚠ `ByLayer` is typed back (`v.toLowerCase() === BY_LAYER_WORD…`), so it
        // is substituted rather than translated and the default stays retypeable.
        prompt: tr("dimo.prompt.color", {
          label: tr(labelKey),
          byLayer: BY_LAYER_WORD,
          current: shown,
        }),
        defaultValue: shown,
        validate: (v) =>
          v.trim().toLowerCase() === BY_LAYER_WORD.toLowerCase() ||
          /^#?[0-9a-f]{6}$/i.test(v.trim())
            ? null
            : tr("dimo.validate.color", { byLayer: BY_LAYER_WORD }),
      });
      if (res.kind !== "string") return null;
      const v = res.value.trim();
      if (v.toLowerCase() === BY_LAYER_WORD.toLowerCase()) return { [field]: null } as DimOverrides;
      return { [field]: v.startsWith("#") ? v : `#${v}` } as DimOverrides;
    },
  };
}

/** A choice property, with the stored value keyed by the keyword a drafter types. */
function choiceProp<T extends string>(
  key: string,
  field: keyof DimOverrides,
  labelKey: StringKey,
  table: Record<string, T>,
): Overridable {
  const wordFor = (v: unknown) =>
    Object.entries(table).find(([, stored]) => stored === v)?.[0] ?? Object.keys(table)[0];
  return {
    key,
    field,
    labelKey,
    show: (s) => wordFor(s[field]),
    ask: async (ctx, s) => {
      const current = wordFor(s[field]);
      const res = await ctx.getString({
        // ⚠ The option words are typed KEYWORDS and the `<default>` is one of
        // them — §8.1 requires it retypeable, so only the label moves.
        prompt: tr("dimo.prompt.value", { label: tr(labelKey), current }),
        keywords: Object.keys(table),
        defaultValue: current,
      });
      if (res.kind === "cancelled") return null;
      const typed = (res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase();
      const hit = Object.entries(table).find(([word]) => word.toLowerCase() === typed);
      return { [field]: hit ? hit[1] : s[field] } as DimOverrides;
    },
  };
}

/**
 * §8.3's five groups, with §8.11's leader landing as the sixth — the same
 * arrangement `DIMSTYLE Edit` uses, and deliberately so.
 */
const GROUPS: { key: string; word: string; props: Overridable[] }[] = [
  {
    key: "l",
    word: "Lines",
    props: [
      distanceProp("Overshoot", "extensionOvershoot", "dimo.label.extendBeyond"),
      distanceProp("Offset", "extensionOffset", "dimo.label.originOffset"),
      colorProp("Color", "lineColor", "dimo.label.lineColor"),
      distanceProp("Spacing", "baselineSpacing", "dimo.label.baselineSpacing", { allowZero: false }),
    ],
  },
  {
    key: "s",
    word: "Symbols",
    props: [
      choiceProp("Arrowhead", "arrow", "dimo.label.arrowhead", {
        Closed: "closed-filled",
        Open: "open",
        Tick: "tick",
        Dot: "dot",
        None: "none",
      } as const),
      distanceProp("Size", "arrowSize", "dimo.label.arrowSize"),
      distanceProp("Mark", "centerMarkSize", "dimo.label.centerMark"),
    ],
  },
  {
    key: "t",
    word: "Text",
    props: [
      distanceProp("Height", "textHeight", "dimo.label.textHeight", { allowZero: false }),
      colorProp("Color", "textColor", "dimo.label.textColor"),
      choiceProp("Placement", "textPlacement", "dimo.label.textPlacement", {
        Above: "above",
        Centered: "centered",
      } as const),
      choiceProp("Justify", "textHorizontal", "dimo.label.textJustify", {
        Centered: "centered",
        First: "at-first",
        Second: "at-second",
      } as const),
      distanceProp("Gap", "textGap", "dimo.label.textGap"),
    ],
  },
  {
    key: "f",
    word: "Fit",
    props: [
      choiceProp("Fit", "fit", "dimo.label.fit", {
        Text: "text-outside",
        Arrows: "arrows-outside",
        Both: "both-outside",
      } as const),
    ],
  },
  {
    key: "u",
    word: "Units",
    props: [
      {
        key: "Places",
        field: "decimalPlaces",
        labelKey: "dimo.label.decimalPlaces",
        show: (s) => (s.decimalPlaces === null ? "Drawing" : String(s.decimalPlaces)),
        // ⚠ null is NOT zero — §8.3's own field comment says so. Null means
        // follow the drawing's units, and conflating them makes every dimension
        // in a four-decimal drawing read as a whole number.
        ask: async (ctx, s) => {
          const shown = s.decimalPlaces === null ? "Drawing" : String(s.decimalPlaces);
          const res = await ctx.getString({
            // ⚠ `Drawing` is typed back, so it is substituted and stays canonical.
            prompt: tr("dimo.prompt.decimalPlaces", { drawing: "Drawing", current: shown }),
            keywords: ["Drawing"],
            defaultValue: shown,
            validate: (v) =>
              v.trim().toLowerCase() === "drawing" ||
              (Number.isInteger(Number(v)) && Number(v) >= 0)
                ? null
                : tr("dimo.validate.decimalPlaces", { drawing: "Drawing" }),
          });
          if (res.kind === "cancelled") return null;
          // ⚠ `answer`, not `t` — the translator is imported into this file now,
          // and `noShadowedT` fires on a local named `t`. Inside such a shadow
          // the correct call is not merely forgotten, it cannot be written.
          const answer = (res.kind === "keyword" ? res.keyword : res.value).trim();
          return { decimalPlaces: answer.toLowerCase() === "drawing" ? null : Number(answer) };
        },
      },
      {
        // fix/098: feet and inches, or inches only — a feet-and-inches drawing's alone.
        ...choiceProp("Inches", "footInchForm", "dimo.label.footInchForm", {
          Feet: "feet-and-inches",
          Inches: "inches",
        } as const),
        offered: () => hasFootInchForm(useSettingsStore.getState().units),
      },
      {
        // fix/105: zero feet shown or not — feet and inches only.
        key: "ZeroFeet",
        field: "showZeroFeet",
        labelKey: "dimo.label.zeroFeet",
        show: (s) => (s.showZeroFeet !== false ? "Yes" : "No"),
        ask: async (ctx, s) => {
          const current = s.showZeroFeet !== false ? "Yes" : "No";
          const res = await ctx.getString({
            // ⚠ `Yes`/`No` are typed keywords; only the label moves.
            prompt: tr("dimo.prompt.value", { label: tr("dimo.label.zeroFeet"), current }),
            keywords: ["Yes", "No"],
            defaultValue: current,
          });
          if (res.kind === "cancelled") return null;
          const answer = (res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase();
          return { showZeroFeet: answer === "yes" || answer === "y" ? true : answer === "no" || answer === "n" ? false : current === "Yes" };
        },
        offered: () => hasFootInchForm(useSettingsStore.getState().units),
      },
      {
        // fix/105: a metric drawing's mm, cm or m — the drawing's own stored as null.
        key: "Unit",
        field: "metricUnit",
        labelKey: "dimo.label.metricUnit",
        show: (s) => METRIC_WORD[metricUnitShown(useSettingsStore.getState().units, s.metricUnit)],
        ask: async (ctx, s) => {
          const units = useSettingsStore.getState().units;
          const current = METRIC_WORD[metricUnitShown(units, s.metricUnit)];
          const res = await ctx.getString({
            // ⚠ `mm`/`cm`/`m` are typed keywords; only the label moves.
            prompt: tr("dimo.prompt.value", { label: tr("dimo.label.metricUnit"), current }),
            keywords: Object.values(METRIC_WORD),
            defaultValue: current,
          });
          if (res.kind === "cancelled") return null;
          const typed = (res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase();
          const hit = (Object.entries(METRIC_WORD) as [MetricUnit, string][]).find(([, w]) => w === typed);
          return { metricUnit: hit ? metricUnitStored(units, hit[0]) : (s.metricUnit ?? null) };
        },
        offered: () => hasMetricUnit(useSettingsStore.getState().units),
      },
      affixProp("Prefix", "prefix", "dimo.label.prefix"),
      affixProp("Suffix", "suffix", "dimo.label.suffix"),
    ],
  },
  {
    key: "d",
    word: "leaDer",
    props: [
      distanceProp("Landing", "leaderLanding", "dimo.label.leaderLanding", { allowZero: false }),
    ],
  },
];

/**
 * §8.7's prefix and suffix. `None` clears, because an empty string is the
 * ORDINARY value here and Enter has to mean "keep what is there" — the same
 * reasoning `askAffix` gives in `dimCommands.ts`.
 */
function affixProp(key: string, field: keyof DimOverrides, labelKey: StringKey): Overridable {
  return {
    key,
    field,
    labelKey,
    show: (s) => ((s[field] as string) === "" ? tr("dimo.affix.none") : (s[field] as string)),
    ask: async (ctx, s) => {
      const current = s[field] as string;
      const res = await ctx.getString({
        // ⚠ `None` is the typed KEYWORD; `none` is the word shown for an empty
        // affix. They were the same string in English and are two things.
        prompt: tr("dimo.prompt.value", {
          label: tr(labelKey),
          current: current === "" ? tr("dimo.affix.none") : current,
        }),
        keywords: ["None"],
        defaultValue: current,
      });
      if (res.kind === "cancelled") return null;
      if (res.kind === "keyword") {
        return { [field]: res.keyword === "None" ? "" : current } as DimOverrides;
      }
      return { [field]: res.value } as DimOverrides;
    },
  };
}

const isDimension = (e: Entity | undefined): e is DimensionEntity =>
  e !== undefined && e.type === "dimension";

export const dimOverrideCommand: CommandDef = {
  id: "annotate.dimoverride",
  title: "Dimension Override",
  aliases: ["dimoverride", "dimover"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: tr("dimo.prompt.select"),
      useExisting: true,
    });
    if (sel.kind === "cancelled") return;

    const targets = sel.ids.map((id) => ctx.drawing.get(id)).filter(isDimension);
    if (!targets.length) {
      // Named rather than silent. Selecting a wall and running DIMOVERRIDE is an
      // ordinary mistake, and "nothing happened" teaches that it is broken.
      ctx.echo(tr("dimo.refuse.noDimensions"), "error");
      return;
    }

    for (;;) {
      // Re-read each pass: the loop edits the entities, so a captured copy is
      // stale from the second pass on and every prompt default would advertise
      // the pre-edit value. §5.8's SPLINEDIT documents the same trap.
      const live = targets.map((d) => ctx.drawing.get(d.id)).filter(isDimension);
      if (!live.length) return;

      const words = GROUPS.map((g) => g.word).join("/");
      const what = await ctx.getString({
        // ⚠ The bracket list is TYPED vocabulary — the group words, `Clear` and
        // `eXit` are what a drafter enters — so it is substituted whole and the
        // sentence around it is what moves.
        prompt: tr("dimo.prompt.override", { options: `${words}/Clear/eXit` }),
        defaultValue: "eXit",
        validate: (v) => (matchGroup(v) || isWord(v, "clear") || isWord(v, "exit") || !v.trim()
          ? null
          : tr("dimo.validate.override", { options: words, clear: "Clear", exit: "eXit" })),
      });
      if (what.kind !== "string") return;
      const verb = what.value.trim().toLowerCase();
      if (!verb || isWord(verb, "exit")) return;

      if (isWord(verb, "clear")) {
        // ⚠ Clears EVERY override, which is what "rejoin the style" means and
        // what the conventional `DIMOVERRIDE Clear` does. Clearing one property is
        // reachable by setting it back to the style's value — the resolved
        // default the prompt already offers.
        const after = live.map((e) => {
          const { overrides: _dropped, ...rest } = e;
          return rest as DimensionEntity;
        });
        const had = live.filter((e) => e.overrides !== undefined).length;
        if (!had) {
          ctx.echo(tr("dimo.echo.nothingToClear"));
          continue;
        }
        ctx.modify(live, after, "Clear dimension overrides");
        ctx.echo(trPlural("dimo.echo.cleared", had));
        continue;
      }

      const found = matchGroup(verb)!;
      const group = { ...found, props: found.props.filter((p) => !p.offered || p.offered()) };
      const propWords = group.props.map((p) => p.key).join("/");
      const which = await ctx.getString({
        // ⚠ No bracket list in the TEXT: this request supplies `keywords`, and
        // `CommandSession.prompt` appends ` [A/B/C]` itself — writing it here too
        // renders it twice. `promptKeywordSweep.test.ts` is the gate, and it
        // caught this on the commit that wrote it, which is the point of it.
        // The GROUP prompt above passes no `keywords` (it validates instead), so
        // that one has to spell its list out.
        // ⚠ `group.word` is a typed KEYWORD (`Lines`, `Symbols`, `leaDer`).
        prompt: tr("dimo.prompt.groupProperty", { group: group.word }),
        keywords: group.props.map((p) => p.key),
        validate: (v) =>
          group.props.some((p) => p.key.toLowerCase() === v.trim().toLowerCase())
            ? null
            : tr("dimo.validate.answer", { options: propWords }),
      });
      if (which.kind === "cancelled") continue;
      const chosen = which.kind === "keyword" ? which.keyword : which.value.trim();
      const prop = group.props.find((p) => p.key.toLowerCase() === chosen.toLowerCase());
      if (!prop) continue;

      // The prompt's default is the FIRST target's RESOLVED value — what that
      // dimension draws with today, style and any existing override together.
      // A default read from the raw style would offer a value the drafter can
      // see is not what is on screen.
      const patch = await prop.ask(ctx, ctx.drawing.dimStyleFor(live[0]));
      if (!patch) continue;

      // ⚠ Through `withOverride`, so setting a property to the value its STYLE
      // already says REMOVES the override rather than freezing the field at a
      // value that happens to match today. §8.3's "remaining a member" means the
      // next style edit must still reach it. The palette uses the same helper,
      // which is why it is in `dimStyle.ts` and not here.
      const [key, value] = Object.entries(patch)[0] as [keyof DimOverrides, never];
      const after = live.map((e) => {
        const resolved = ctx.drawing.dimStyle(e.styleId);
        const overrides = withOverride(e.overrides, key, value, resolved[key] as never);
        const next = { ...e } as DimensionEntity;
        if (overrides) next.overrides = overrides;
        else delete next.overrides;
        return next;
      });
      ctx.modify(live, after, `Override ${prop.key.toLowerCase()}`);
      // ⚠ `tr(prop.labelKey)`, not `prop.key` — the echo is READ. `prop.key` is
      // the typed keyword and stays in the undo label above it.
      ctx.echo(trPlural("dimo.echo.nowOverride", live.length, { label: tr(prop.labelKey) }));
    }
  },
};

/** Whole-word match, so `leaDer` and `Lines` cannot be confused — `DIMSTYLE`'s trap. */
const isWord = (v: string, word: string): boolean => {
  // ⚠ `said`, not `t` — this file imports the translator now, and `noShadowedT`
  // fires on a local named `t`. Inside the shadow the correct call cannot be
  // written at all, which is why the guard exists rather than a convention.
  const said = v.trim().toLowerCase();
  return said === word || said === word[0];
};

function matchGroup(v: string) {
  // ⚠ `said`, not `t` — see `isWord`.
  const said = v.trim().toLowerCase();
  if (!said) return undefined;
  // ⚠ **What resolves "leader" vs "Lines" is that the two namespaces are
  // DISJOINT, not the order of these two lookups.** Keys are single letters
  // (l, s, t, f, u, d) and words are whole words (lines, symbols, … leader), and
  // no key equals any word — so swapping these two lines changes no answer, and
  // a mutation doing exactly that survives. **This comment previously claimed the
  // order was the mechanism, and that was simply wrong**: what would break the
  // command is a first-letter or prefix match, which is what `DIMSTYLE Edit` had
  // to avoid, and neither line here does that.
  return (
    GROUPS.find((g) => g.word.toLowerCase() === said) ?? GROUPS.find((g) => g.key === said)
  );
}
