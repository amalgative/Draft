import { t } from "../../i18n/t";
import {
  formatAngle,
  formatLength,
  INCH_FRACTIONS,
  type AngleType,
  type BaseUnit,
  type LengthType,
} from "../../engine/units/units";
import { useSettingsStore } from "../../state/settingsStore";
import { bus } from "../../ipc/bus";
import type { CommandContext, CommandDef } from "../types";

/**
 * UNITS (spec.md §8.1).
 *
 * A command-line walkthrough rather than the conventional modal dialog, for the reason
 * §0.1 gives: one settings surface per concern, no dash-prefixed twin. Every
 * field here is also plain JSON in `settings.json`.
 *
 * Each step SHOWS the effect on a sample value before asking, because "precision
 * 4" means nothing until you see whether it produced `14.5000` or `1/4"`.
 */

/**
 * ⚠⚠ **KEYED BY THE TYPE, so a format with no keyword is a COMPILE ERROR.**
 *
 * These were `Record<string, LengthType>` until 2026-09-07 — the key side
 * untyped, so the compiler checked the half that cannot be wrong. **Adding a
 * fifth `LengthType` produced four errors elsewhere and none here**, and the new
 * format would have shipped listed, documented and UNSELECTABLE.
 *
 * ⚠ Measured rather than predicted: adding `"scientific"` to the union named the
 * display-name record, `formatLength`'s switch and `amdr.ts` twice. **A grep for
 * `LengthType` found this table and missed `amdr.ts`, which spells the union out
 * literally; `tsc` found `amdr.ts` and missed this.** *Neither instrument alone
 * gives the door list* — which is why this is now the compiler's problem rather
 * than a reader's.
 *
 * ⚠⚠ **The lookup a drafter's typing goes through is DERIVED by inverting these,
 * not written beside them.** Two hand-written tables holding one fact is how the
 * two come to disagree, and the reverse direction was already being done by hand
 * — `keyFor` scanned for a matching value and returned `"?"` when it found none,
 * so a format with no keyword displayed as a question mark rather than failing.
 * **That fallback is gone: `KEYWORD[value]` is total by construction.**
 */
const LENGTH_KEYWORD: Record<LengthType, string> = {
  // ⚠ `Sci`, not `Scientific`: `S` alone would be ambiguous with nothing here,
  // but the full word shares its first four letters with no other option and a
  // drafter types the shortest unambiguous prefix.
  scientific: "Scientific",
  decimal: "Decimal",
  architectural: "Architectural",
  engineering: "Engineering",
  fractional: "Fractional",
};

const ANGLE_KEYWORD: Record<AngleType, string> = {
  degrees: "Degrees",
  // Deg/min/sec. `d` alone is ambiguous with Degrees, so a user typing it gets the
  // option list back rather than a silent wrong pick — `de` and `dm` are distinct.
  dms: "DMS",
  radians: "Radians",
  grads: "Grads",
  // ⚠ `Surveyor`, not `Bearing`: §8.1 and every drafter call it a surveyor's
  // format, and the prefix `Su` is unambiguous against the other four.
  surveyor: "Surveyor",
};

const BASE_KEYWORD: Record<BaseUnit, string> = {
  inches: "Inches",
  feet: "Feet",
  millimeters: "Millimeters",
  centimeters: "Centimeters",
  meters: "Meters",
  unitless: "Unitless",
};

/**
 * The typed lookup, derived once.
 *
 * ⚠ **Exported for `unitsKeywordCoverage.test.ts`, which still holds the two
 * properties the type cannot express**: that no two formats share a keyword
 * (which would silently lose one of them here), and that the inversion is
 * total. **Coverage itself is no longer a test — it is a compile error.**
 */
const invert = <T extends string>(byType: Record<T, string>): Record<string, T> => {
  const out: Record<string, T> = {};
  for (const [type, keyword] of Object.entries(byType) as [T, string][]) out[keyword] = type;
  return out;
};

export const LENGTH_KEYWORDS = invert(LENGTH_KEYWORD);
export const ANGLE_KEYWORDS = invert(ANGLE_KEYWORD);
export const BASE_KEYWORDS = invert(BASE_KEYWORD);

/** The value used to demonstrate a format — 14.5 is the spec's own example. */
const SAMPLE = 14.5;

/**
 * Ask which of a named set to use.
 *
 * A STRING request, not a value with keywords: the answer is a name, and
 * plan.md §4 requires the request type to match the KIND of answer. Typing a
 * prefix resolves through the keyword branch, typing the full name through the
 * string branch, and Enter takes the current setting as the default — all three
 * of which a drafter will try.
 */
async function pickOne<T extends string>(
  ctx: CommandContext,
  prompt: string,
  byType: Record<T, string>,
  currentValue: T,
  /** Keywords that are not a value — fix/106's `NewDefaults` — answered as themselves. */
  extra: readonly string[] = [],
): Promise<T | { extra: string } | null> {
  const table = invert(byType);
  const keys = [...(Object.values(byType) as string[]), ...extra];
  const res = await ctx.getString({
    prompt,
    keywords: keys,
    // ⚠ Total by construction — `byType` is keyed by the type, so there is no
    // "not found" case and no `"?"` to display.
    defaultValue: byType[currentValue],
    validate: (v) =>
      keys.some((k) => k.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("units.validate.oneOf", { keys: keys.join(", ") }),
  });
  if (res.kind === "cancelled") return null;
  const key =
    res.kind === "keyword"
      ? res.keyword
      : keys.find((k) => k.toLowerCase() === res.value.trim().toLowerCase());
  if (key !== undefined && extra.includes(key)) return { extra: key };
  return key === undefined ? null : table[key]!;
}

/** The value a `pickOne` without extras answered. */
const picked = <T extends string>(v: T | { extra: string } | null): T | null =>
  v === null || typeof v === "object" ? null : v;

/**
 * ⛔ **UNITS NewDefaults** (fix/106): the precision a NEW drawing starts with,
 * per kind of drawing — the drafter's own preference, not this drawing's
 * (`PrecisionDefaults` in `units.ts`). The command that owns Settings › New
 * drawings, as UNITS owns the rows above it. ⚠ It changes NO open drawing:
 * a drawing's precision is its own, and the walk says so when it ends.
 */
async function askNewDefaults(ctx: CommandContext): Promise<void> {
  const store = () => useSettingsStore.getState();
  const placesOf = async (key: "units.prompt.newMillimeters" | "units.prompt.newCentimeters" | "units.prompt.newMeters" | "units.prompt.newInchDecimals", current: number) => {
    const res = await ctx.getValue({
      prompt: t(key, { current }),
      defaultValue: current,
      validate: (v) => (Number.isInteger(v) && v >= 0 && v <= 8 ? null : t("units.validate.zeroToEight")),
    });
    return res.kind === "value" ? res.value : res.kind === "cancelled" ? null : current;
  };
  const mm = await placesOf("units.prompt.newMillimeters", store().drafting.precisionMillimeters);
  if (mm === null) return;
  store().setDrafting({ precisionMillimeters: mm });
  const cm = await placesOf("units.prompt.newCentimeters", store().drafting.precisionCentimeters);
  if (cm === null) return;
  store().setDrafting({ precisionCentimeters: cm });
  const m = await placesOf("units.prompt.newMeters", store().drafting.precisionMeters);
  if (m === null) return;
  store().setDrafting({ precisionMeters: m });
  const den = await ctx.getValue({
    prompt: t("units.prompt.newInchFraction", { current: store().drafting.precisionInchFraction }),
    defaultValue: store().drafting.precisionInchFraction,
    validate: (v) =>
      INCH_FRACTIONS.includes(v) ? null : t("units.validate.newInchFraction", { list: INCH_FRACTIONS.join(", ") }),
  });
  if (den.kind === "cancelled") return;
  if (den.kind === "value") store().setDrafting({ precisionInchFraction: den.value });
  const inch = await placesOf("units.prompt.newInchDecimals", store().drafting.precisionInchDecimals);
  if (inch === null) return;
  store().setDrafting({ precisionInchDecimals: inch });
  ctx.echo(t("units.echo.newDefaults"));
}

export const unitsCommand: CommandDef = {
  id: "settings.units",
  title: "Units",
  aliases: ["units", "un", "ddunits"],

  async run(ctx) {
    const store = () => useSettingsStore.getState();
    const current = () => store().units;

    report(ctx);

    const first = await pickOne(
      ctx,
      t("units.prompt.lengthFormat"),
      LENGTH_KEYWORD,
      current().lengthType,
      // ⚠ fix/106. `NewDefaults`, not `Defaults`: "D" must still mean Decimal.
      ["NewDefaults"],
    );
    if (first === null) return;
    if (typeof first === "object") return askNewDefaults(ctx);
    const lengthType = first;
    store().setUnits({ lengthType });

    // Which precision field applies depends on the format — and they are separate
    // fields precisely so that switching formats does not reinterpret a number.
    if (lengthType === "architectural" || lengthType === "fractional") {
      const den = await ctx.getValue({
        prompt: t("units.prompt.fractionDenominator", { current: current().fractionDenominator }),
        defaultValue: current().fractionDenominator,
        validate: (v) =>
          Number.isInteger(v) && v >= 1 && v <= 256 && (v & (v - 1)) === 0
            ? null
            : t("units.validate.powerOfTwo"),
      });
      if (den.kind === "cancelled") return;
      if (den.kind === "value") store().setUnits({ fractionDenominator: den.value });
    } else {
      const places = await ctx.getValue({
        prompt: t("units.prompt.decimalPlaces", { current: current().decimalPlaces }),
        defaultValue: current().decimalPlaces,
        validate: (v) =>
          Number.isInteger(v) && v >= 0 && v <= 8 ? null : t("units.validate.zeroToEight"),
      });
      if (places.kind === "cancelled") return;
      if (places.kind === "value") store().setUnits({ decimalPlaces: places.value });
    }

    const angleType = picked(await pickOne(
      ctx,
      t("units.prompt.angleFormat"),
      ANGLE_KEYWORD,
      current().angleType,
    ));
    if (angleType === null) return;
    store().setUnits({ angleType });

    // Deg/min/sec has no fractional field of its own, so its precision prompt is
    // skipped rather than asked and ignored.
    if (current().angleType !== "dms") {
      const ap = await ctx.getValue({
        prompt: t("units.prompt.angleDecimalPlaces", { current: current().angleDecimalPlaces }),
        defaultValue: current().angleDecimalPlaces,
        validate: (v) =>
          Number.isInteger(v) && v >= 0 && v <= 8 ? null : t("units.validate.zeroToEight"),
      });
      if (ap.kind === "cancelled") return;
      if (ap.kind === "value") store().setUnits({ angleDecimalPlaces: ap.value });
    }

    const baseUnit = picked(await pickOne(
      ctx,
      t("units.prompt.baseUnit"),
      BASE_KEYWORD,
      current().baseUnit,
    ));
    if (baseUnit === null) return;
    store().setUnits({ baseUnit });

    // Live sync (§8.1). Dimension TEXT re-renders on its own — the formatter reads
    // the settings at call time — but each dimension's cached extents were sized
    // against the old format, and a longer string means a wider box. Recomputing
    // keeps selection agreeing with what is on screen.
    ctx.drawing.recomputeAllDimensions();
    bus.emit("theme:changed", undefined);
    report(ctx);
  },
};

function report(ctx: CommandContext): void {
  const u = useSettingsStore.getState().units;
  // ⚠ `keyFor` returns the canonical KEYWORD and stays untranslated on purpose:
  // it is what a drafter TYPES at the prompt above, so translating it here would
  // report a word the parser does not accept. Same rule as command names.
  ctx.echo(
    t("units.echo.length", {
      format: LENGTH_KEYWORD[u.lengthType],
      sample: SAMPLE,
      reads: formatLength(SAMPLE, u),
    }),
  );
  ctx.echo(
    t("units.echo.angle", {
      format: ANGLE_KEYWORD[u.angleType],
      reads: formatAngle((45 * Math.PI) / 180, u),
    }),
  );
  ctx.echo(t("units.echo.baseUnit", { unit: BASE_KEYWORD[u.baseUnit] }));
}
