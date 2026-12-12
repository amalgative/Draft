import type { StringKey } from "../../i18n/catalog";
import { t, tPlural } from "../../i18n/t";
/**
 * Units (spec.md §8.1).
 *
 * Storage is unit-agnostic: coordinates are raw doubles and nothing here ever
 * touches them (plan.md §3.1, §3.7). Units are purely a DISPLAY and INPUT
 * concern, which is why this module is only formatters and parsers — no state,
 * no geometry, no rounding of anything that gets stored.
 *
 * Architectural and Engineering formats assume **one drawing unit = one inch**.
 * That is the conventional CAD assumption too, and it is what makes `1'-2 1/2"`
 * meaningful without a separate scale factor: 14.5 units IS 14.5 inches.
 */

export type LengthType =
  | "scientific"
  | "decimal"
  | "architectural"
  | "engineering"
  | "fractional";

/**
 * Angle display formats.
 *
 * ⚠ Surveyor's bearings (`N 45d0'0" E`) landed 2026-09-07. The note here said
 * they were "deliberately absent … adding one later is a case in these switches,
 * not a redesign" — and that turned out to be exactly right: a case in two
 * switches, a shared degree split, and one branch ordering in the parser.
 */
export type AngleType = "degrees" | "dms" | "radians" | "grads" | "surveyor";

/** Insertion base unit, for scaling a block whose units differ (§8.1). */
export type BaseUnit =
  | "unitless"
  | "inches"
  | "feet"
  | "millimeters"
  | "centimeters"
  | "meters";

/**
 * A length format and a base unit as a drafter READS them.
 *
 * ⚠⚠ The token is IDENTITY — it is what `UnitSettings` stores and what UNITS'
 * `LENGTH_KEYWORDS`/`BASE_KEYWORDS` parse a typed answer into. These are the
 * DISPLAY half, and they live here so the New Drawing dialog and
 * `describeNewFile` cannot drift into two spellings of the same six words. ⚠ The
 * dialog already showed *Millimetres* while the keyword table said
 * *Millimeters*; that is exactly the drift one table prevents.
 *
 * ⚠ Explicit maps, not `` t(`units.base.${u}`) `` — a templated key is invisible
 * to the orphan sweep (`booleanCommands.ts`).
 */
const LENGTH_TYPE_NAME: Record<LengthType, StringKey> = {
  scientific: "units.format.scientific",
  decimal: "units.format.decimal",
  architectural: "units.format.architectural",
  engineering: "units.format.engineering",
  fractional: "units.format.fractional",
};

const BASE_UNIT_NAME: Record<BaseUnit, StringKey> = {
  unitless: "units.base.unitless",
  inches: "units.base.inches",
  feet: "units.base.feet",
  millimeters: "units.base.millimeters",
  centimeters: "units.base.centimeters",
  meters: "units.base.meters",
};

export const lengthTypeName = (t2: LengthType): string => t(LENGTH_TYPE_NAME[t2]);
export const baseUnitName = (u: BaseUnit): string => t(BASE_UNIT_NAME[u]);

/**
 * ⚠⚠⚠ **THE THIRD FORM, and the one a SENTENCE needs.**
 *
 * `baseUnitName` above is *"Inches"* / *"Pouces"* — capitalised, because it was
 * written for the New Drawing dialog's dropdown and for `describeNewFile`. In
 * running text it gives *"36 × 24 Inches"* and *"9 Pouces au-delà du bord
 * droit"*.
 *
 * ⚠⚠ **That is why fifteen sites rendered the raw IDENTITY token instead.** The
 * display half existed, only one file called it, and the reason it was ignored
 * is that it does not fit anywhere a unit is actually said. *"inches"* looked
 * closer to right than *"Inches"*, so nothing looked broken until the app was
 * read in French.
 *
 * ⚠ `unitAmount` AGREES IN NUMBER — *"1 inch"*, never *"1 inches"*. It replaces
 * a hand-rolled `SINGULAR` map that lived in the PORTABLE plot model, where an
 * English dictionary had no business being. ⚠ It is `tPlural`, so a language
 * with three forms is a catalogue entry rather than a code change.
 */
const UNIT_NAME: Record<BaseUnit, StringKey> = {
  unitless: "units.name.unitless",
  inches: "units.name.inches",
  feet: "units.name.feet",
  millimeters: "units.name.millimeters",
  centimeters: "units.name.centimeters",
  meters: "units.name.meters",
};

/** The unit as it reads INSIDE a sentence — plural, lower case. */
export const unitName = (u: BaseUnit): string => t(UNIT_NAME[u]);

/**
 * ⚠ An EXPLICIT map, not `` `units.amount.${u}` ``. A templated key is invisible
 * to the orphan sweep, which would then report all twelve as unconsumed and
 * teach the next reader to delete them.
 */
/**
 * ⚠ The plural STEM, not a `StringKey` — `tPlural` appends `.one`/`.other`
 * itself, so neither half is a key on its own. `pluralCoverage.test.ts`
 * checks the pair exists for every language.
 */
const UNIT_AMOUNT: Record<BaseUnit, string> = {
  unitless: "units.amount.unitless",
  inches: "units.amount.inches",
  feet: "units.amount.feet",
  millimeters: "units.amount.millimeters",
  centimeters: "units.amount.centimeters",
  meters: "units.amount.meters",
};

/**
 * ⚠⚠ **Is this string one of the six?** A PORTABLE caller may hand over a unit
 * this application has never heard of — the plot model's `measure` takes
 * `unit: string` for exactly that reason, because Editor and Manage choose their
 * own. Without this check the lookup below returns `undefined` and `tPlural`
 * builds the key `undefined.one`.
 *
 * ⚠ Not hypothetical: it shipped for the length of one edit on 2026-08-28 and
 * `plotDialogModel.test.ts`'s *"an unknown unit keeps the name the host gave
 * it"* caught it. **The old hand-rolled map had that fallback documented and the
 * replacement dropped it** — the thing a rewrite loses is the exception the
 * original had already learned.
 */
export const isBaseUnit = (u: string): u is BaseUnit => u in UNIT_AMOUNT;

/** A quantity and its unit, agreeing in number: `1 inch`, `9 inches`. */
export const unitAmount = (n: number, u: BaseUnit): string =>
  tPlural(UNIT_AMOUNT[u], n, { n });

export interface UnitSettings {
  lengthType: LengthType;
  /**
   * Decimal places, used by Decimal and Engineering.
   *
   * Kept SEPARATE from `fractionDenominator` rather than one overloaded
   * "precision" number. The conventional single precision field silently means places
   * in one format and a denominator in another, so switching format types
   * reinterprets the stored value — precision 4 becomes 1/4" instead of four
   * decimals. Two fields cannot do that.
   */
  decimalPlaces: number;
  /** Smallest fraction shown by Architectural and Fractional: 2, 4, 8, … 256. */
  fractionDenominator: number;
  angleType: AngleType;
  angleDecimalPlaces: number;
  baseUnit: BaseUnit;
}

export const DEFAULT_UNITS: UnitSettings = {
  lengthType: "decimal",
  decimalPlaces: 4,
  fractionDenominator: 16,
  angleType: "degrees",
  angleDecimalPlaces: 2,
  baseUnit: "inches",
};

/**
 * ⚠ EXPORTED for `formula.ts`, which needs it for the `=10\'` foot mark.
 *
 * It is exported rather than restated there so the two cannot drift, and the
 * dependency runs ONE WAY on purpose — `formula.ts` imports this module and
 * this module imports nothing back. The `=` dispatch lives at the call site in
 * `commands/coords.ts` for exactly that reason: putting it inside `parseLength`
 * would make units.ts import formula.ts and close the cycle. It also keeps the
 * description everything else uses — *"`parseLength` is a UNIT parser"*, which
 * is what `docs/internal/RELEASE.md` and `MESSAGE_TO_BUILD.md` (removed 2026-10-27; in git history) both tell Build — true.
 */
export const INCHES_PER_FOOT = 12;

// --- formatting -----------------------------------------------------------

/** Greatest common divisor, for reducing 4/16 to 1/4 (§8.1). */
function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

/**
 * Split a value into a whole part and a reduced fraction at the given
 * denominator.
 *
 * Rounding happens HERE, in the smallest unit, before anything is split off —
 * which is the whole point. Rounding after splitting produces `0'-12"` from
 * 11.99" at 1/2 precision, because 11.99 keeps its 0 feet and only then rounds
 * up to 12 inches. Carrying has to be able to reach the next unit up.
 */
function toWholeAndFraction(
  value: number,
  denominator: number,
): { whole: number; num: number; den: number } {
  const den = Math.max(1, Math.round(denominator));
  const ticks = Math.round(value * den);
  const whole = Math.floor(ticks / den);
  let num = ticks - whole * den;
  let d = den;
  if (num === 0) return { whole, num: 0, den: 1 };
  const g = gcd(num, d);
  num /= g;
  d /= g;
  return { whole, num, den: d };
}

/** `14.5` → `14 1/2`, with no fraction part when it reduces away. */
function fractionalString(value: number, denominator: number): string {
  const sign = value < 0 ? "-" : "";
  const { whole, num, den } = toWholeAndFraction(Math.abs(value), denominator);
  if (num === 0) return `${sign}${whole}`;
  if (whole === 0) return `${sign}${num}/${den}`;
  return `${sign}${whole} ${num}/${den}`;
}

/**
 * Feet-and-inches, shared by Architectural and Engineering.
 *
 * `renderInches` formats the inch remainder; it is the only difference between
 * the two formats.
 */
function feetAndInches(
  value: number,
  renderInches: (inches: number) => { text: string; carry: number },
  /**
   * ⛔ fix/105: `false` drops a ZERO foot part — `6"` rather than `0'-6"` — the
   * reference application's `DIMZIN` 3, which the corpus's feet-and-inches
   * dimension styles all use. Absent or `true` is what this always printed.
   * ⚠ Decided AFTER the carry, so `11.99"` at 1/2" is `1'-0"` either way.
   */
  zeroFeet = true,
): string {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  let feet = Math.floor(abs / INCHES_PER_FOOT);
  const rest = abs - feet * INCHES_PER_FOOT;

  const { text, carry } = renderInches(rest);
  // The inch part may have rounded up to a full 12", which belongs in the feet.
  // Without this, 11.99" at 1/2" precision renders as `0'-12"`.
  feet += carry;

  if (feet === 0 && !zeroFeet) return `${sign}${text}"`;
  return `${sign}${feet}'-${text}"`;
}

/** Format a length for display. Never mutates or rounds stored geometry. */
/**
 * Degrees as a drafter writes them: whole degrees, minutes, seconds.
 *
 * ⚠⚠ **Seconds are rounded FIRST and then carried**, for the reason feet and
 * inches carry: rounding each field on its own produces `45d59'60"`. **Extracted
 * from the `dms` case when surveyor's bearings arrived** — two formats splitting
 * degrees two ways is how they come to disagree at the sixtieth second, and a
 * bearing IS a dms angle wearing quadrant letters.
 */
const dmsParts = (absDegrees: number): { d: number; m: number; s: number } => {
  const total = Math.round(absDegrees * 3600);
  const d = Math.floor(total / 3600);
  const m = Math.floor((total - d * 3600) / 60);
  return { d, m, s: total - d * 3600 - m * 60 };
};

/**
 * §8.1's SURVEYOR bearing — `N 45d30'15" E`.
 *
 * ⚠⚠ **THE LETTERS ARE CANONICAL IN EVERY LANGUAGE, and that is a ruling rather
 * than an omission (decided 2026-09-07, relayed by the PM).** They collide irreconcilably
 * across the languages Draft packages: **French `O` is *Ouest* (west) and German
 * `O` is *Ost* (east)** — the same letter, opposite directions. *That is not a
 * wider alias set, it is a contradictory one*, so `commandTitle.ts`'s rule that
 * matching gets WIDER never narrower cannot be applied here. **A French drafter
 * typing `O` into a build that read German would get EAST, and a surveyed
 * boundary would run the wrong way.**
 *
 * ⚠ They are also TYPED, which settles it independently: `parseAngle` reads
 * these letters back, so they are API in the way `Yes`/`No` and the `d`/`r`/`g`
 * suffixes are.
 *
 * ⚠⚠ **The quadrant mapping is via the COMPASS bearing, not the maths angle**,
 * because the compass is where the rule is simple and the boundaries land where
 * a drafter expects. Draft's angle is measured from EAST, counterclockwise;
 * `beta = 90 - degrees` turns it into degrees clockwise from North.
 *
 * ⚠ **Provenance on the four boundaries: the conventional CAD format, NOT verified.**
 * Due north prints `N 0d0'0" E` rather than `N 0d0'0" W` — the E/W letter at an
 * exact cardinal is a habit, and it is one of the five strings on the owner's sample
 * sheet.
 */
const surveyorString = (radians: number): string => {
  const degrees = (radians * 180) / Math.PI;
  // Clockwise from North, in [0, 360).
  const beta = ((90 - degrees) % 360 + 360) % 360;
  const [ns, ew, from] =
    beta <= 90
      ? ["N", "E", beta]
      : beta <= 180
        ? ["S", "E", 180 - beta]
        : beta <= 270
          ? ["S", "W", beta - 180]
          : ["N", "W", 360 - beta];
  const { d, m, s } = dmsParts(from as number);
  return `${ns} ${d}d${m}'${s}" ${ew}`;
};

/**
 * §8.1's SCIENTIFIC form — `1.5500E+02`.
 *
 * ⚠⚠ **Draft's own parser is the hard constraint here, and it was already met
 * before this was written.** `DECIMAL` accepts `[eE][+-]?\d+`, so
 * `parseLength` round-trips everything below without a change — *whatever this
 * prints, a drafter can type back.* **That is not a convention I chose; it is
 * the grammar this module already had.**
 *
 * ⚠ What the grammar does NOT pin is the HABITS, and these four are the conventional
 * CAD program's rather than Draft's: an uppercase `E`, an always-explicit sign, an
 * exponent padded to two digits, and a mantissa whose decimals come from the
 * precision setting. **`scientificFixtures` in the test records that provenance as
 * *convention* rather than as a measurement**, so a wrong habit stays one
 * character to correct.
 *
 * ⚠ `toExponential` already normalises the mantissa to one leading digit and
 * carries correctly — `9.9999` at three places is `1.000E+01`, not `10.000E+00`
 * — so nothing here re-derives it.
 */
const scientificString = (value: number, places: number): string => {
  const [mantissa, exponent] = value.toExponential(places).split("e");
  const sign = exponent.startsWith("-") ? "-" : "+";
  // ⚠ `padStart(2)`, not a fixed width: an exponent of 120 keeps all three
  // digits. Truncating one would print a number a thousand million times off.
  return `${mantissa}E${sign}${exponent.replace(/^[+-]/, "").padStart(2, "0")}`;
};

export function formatLength(
  value: number,
  u: UnitSettings,
  /** fix/105: a dimension style's `showZeroFeet` — feet-and-inches formats only. Absent: shown. */
  opts: { readonly zeroFeet?: boolean } = {},
): string {
  switch (u.lengthType) {
    case "scientific":
      return scientificString(value, Math.max(0, u.decimalPlaces));

    case "decimal":
      return value.toFixed(Math.max(0, u.decimalPlaces));

    case "fractional":
      return fractionalString(value, u.fractionDenominator);

    case "architectural":
      return feetAndInches(value, (inches) => {
        const { whole, num, den } = toWholeAndFraction(inches, u.fractionDenominator);
        if (whole >= INCHES_PER_FOOT) {
          // Rounded up to a full foot: carry, and the inch remainder is zero.
          return { text: "0", carry: 1 };
        }
        return { text: num === 0 ? `${whole}` : `${whole} ${num}/${den}`, carry: 0 };
      }, opts.zeroFeet);

    case "engineering":
      return feetAndInches(value, (inches) => {
        const places = Math.max(0, u.decimalPlaces);
        const rounded = Number(inches.toFixed(places));
        if (rounded >= INCHES_PER_FOOT) return { text: (0).toFixed(places), carry: 1 };
        return { text: rounded.toFixed(places), carry: 0 };
      }, opts.zeroFeet);
  }
}

/**
 * How a dimension STYLE prints a length in a feet-and-inches drawing (fix/098,
 * requested 2026-10-30): `5'-6 1/2"` or `66 1/2"`.
 *
 * ⚠⚠ **Two values, not three.** "Follow the drawing" would be a third, and in
 * every drawing where this choice applies following the drawing IS feet and
 * inches — so it would be a stored state that draws identically to another,
 * and a per-dimension override of one by the other would look like a
 * detachment that changes nothing. Feet and inches is the default.
 *
 * ⚠ **It applies only where the drawing's lengths are feet and inches**
 * (`hasFootInchForm`). Decimal, fractional, scientific and metric drawings
 * have no feet to drop, so a style's choice is kept and ignored there — and
 * comes back into force if the drawing returns to architectural.
 */
export type FootInchForm = "feet-and-inches" | "inches";

/** Whether a dimension style's {@link FootInchForm} means anything in these units: architectural and engineering. */
export const hasFootInchForm = (u: Pick<UnitSettings, "lengthType">): boolean =>
  u.lengthType === "architectural" || u.lengthType === "engineering";

/**
 * A length in INCHES ONLY, with the inch mark — `66 1/2"` (fix/098).
 *
 * ⚠ **Fractions or decimals as the drawing has them**: architectural inches
 * are fractions at its `fractionDenominator`, engineering inches are decimals
 * at its `decimalPlaces` (a style's own places arrive here already merged in,
 * as they do for `formatLength`). Only feet-and-inches drawings ask; any other
 * format is `formatLength`'s own answer, unchanged.
 */
export function formatInches(value: number, u: UnitSettings): string {
  switch (u.lengthType) {
    case "architectural":
      return `${fractionalString(value, u.fractionDenominator)}"`;
    case "engineering":
      return `${value.toFixed(Math.max(0, u.decimalPlaces))}"`;
    default:
      return formatLength(value, u);
  }
}

/**
 * ⛔ **The unit a METRIC drawing's dimension style prints its lengths in**
 * (fix/105, the owner's request of 2026-10-30: *for metric dims, you should be
 * able to set mm, cm, etc as default*). A 1200 mm length prints `1200` in
 * millimetres, `120` in centimetres, `1.2` in metres — at the style's decimal
 * places, or the drawing's.
 *
 * ⚠ `null` on a style is the DRAWING's own unit, and the default: nothing
 * changes for a drawing made before. A surface offering the three never
 * STORES the drawing's own unit — choosing it stores `null`
 * (`metricUnitStored`), so a style cannot freeze at a unit that only matches
 * the drawing today.
 *
 * ⚠ **No unit symbol is printed.** Draft's decimal lengths never carry one
 * (`formatLength`), so a style that wants `120 cm` says ` cm` in its suffix,
 * as it would have before.
 */
export type MetricUnit = "millimeters" | "centimeters" | "meters";
export const METRIC_UNITS: readonly MetricUnit[] = ["millimeters", "centimeters", "meters"];
const MM_PER_METRIC: Record<MetricUnit, number> = { millimeters: 1, centimeters: 10, meters: 1000 };
export const isMetricUnit = (u: string): u is MetricUnit => u in MM_PER_METRIC;

/**
 * Whether a style's {@link MetricUnit} means anything in these units: a metric
 * base unit, and lengths that are not feet and inches (which read every
 * drawing unit as an inch, whatever the base unit says).
 */
export const hasMetricUnit = (u: Pick<UnitSettings, "lengthType" | "baseUnit">): boolean =>
  isMetricUnit(u.baseUnit) && !hasFootInchForm(u);

/**
 * The factor a length in the drawing's unit is multiplied by to read in the
 * style's — 0.1 from millimetres to centimetres, 1000 from metres to
 * millimetres. 1 where the choice does not apply, and for the drawing's own.
 * ⚠ The format's `DIMLFAC` is exactly this number (`dwgDimStyleValues`).
 */
export function metricFactor(u: Pick<UnitSettings, "lengthType" | "baseUnit">, unit: MetricUnit | null | undefined): number {
  if (!unit || !hasMetricUnit(u)) return 1;
  return MM_PER_METRIC[u.baseUnit as MetricUnit] / MM_PER_METRIC[unit];
}

/** The unit a style prints in, as a surface SHOWS it: its own, or the drawing's. */
export const metricUnitShown = (u: Pick<UnitSettings, "baseUnit">, unit: MetricUnit | null | undefined): MetricUnit =>
  unit ?? (isMetricUnit(u.baseUnit) ? u.baseUnit : "millimeters");

/** What a surface STORES for a chosen unit: `null` for the drawing's own — see {@link MetricUnit}. */
export const metricUnitStored = (u: Pick<UnitSettings, "baseUnit">, chosen: MetricUnit): MetricUnit | null =>
  chosen === u.baseUnit ? null : chosen;

/**
 * The style's unit for a `DIMLFAC` in a metric drawing, or `undefined` when
 * the factor is none of the three: `null` (the drawing's own) for 1.
 */
export function metricUnitForFactor(base: BaseUnit, factor: number): MetricUnit | null | undefined {
  if (!isMetricUnit(base)) return undefined;
  for (const unit of METRIC_UNITS) {
    const f = MM_PER_METRIC[base] / MM_PER_METRIC[unit];
    if (Math.abs(factor - f) <= 1e-9 * Math.max(1, f)) return unit === base ? null : unit;
  }
  return undefined;
}

/**
 * ⛔ **THE PRECISION A NEW DRAWING STARTS WITH — the drafter's own defaults**
 * (fix/106, the owner's requests of 2026-10-30: *"re metric yes, and add a user
 * setting for how many they want"* and *"for imperial there should also be a
 * user setting for accuracy"*).
 *
 * One per kind of drawing, in the form that kind uses: decimal PLACES for a
 * millimetre, centimetre or metre drawing, the smallest FRACTION for an
 * architectural or fractional one, decimal places for an engineering or
 * decimal-inch one. Per USER (settings), not per drawing.
 *
 * ⚠⚠ **They decide the DRAWING's precision when NEW makes it, and nothing
 * else.** A new drawing's `decimalPlaces` / `fractionDenominator` are set from
 * them; its default dimension style follows the drawing (`decimalPlaces: null`)
 * and so prints in them, and the status bar's readout, which reads the same
 * drawing precision, agrees. A drawing's precision is SAVED with it, so a file
 * opened later keeps what it was saved with whatever these say, and a style or
 * drawing with an explicit precision keeps it. A template brings its own units
 * and is not touched. ⚠ Reading these at FORMAT time instead was refused: the
 * same file would print differently on two machines, and saved work would move
 * when a preference did.
 */
export interface PrecisionDefaults {
  /** Decimal places in a new millimetre drawing — 0: `1200`. */
  readonly millimeters: number;
  /** In a new centimetre drawing — 1: `120.0`. */
  readonly centimeters: number;
  /** In a new metre drawing — 3: `1.200`. */
  readonly meters: number;
  /** The smallest fraction of a new architectural or fractional drawing — today's 16. */
  readonly inchFraction: number;
  /** Decimal places of a new engineering or decimal-inch drawing — today's 4. */
  readonly inchDecimals: number;
}

/** The fractions a drafter may choose from — 1/2 to 1/128 (`DIMDEC` 1 to 7). */
export const INCH_FRACTIONS: readonly number[] = [2, 4, 8, 16, 32, 64, 128];

/**
 * What the defaults are before a drafter picks: metric as the owner asked
 * (0, 1, 3 — one millimetre in every unit), imperial exactly what every new
 * drawing already got (`DEFAULT_UNITS`), so nothing changes until chosen.
 */
export const DEFAULT_PRECISION: PrecisionDefaults = {
  millimeters: 0,
  centimeters: 1,
  meters: 3,
  inchFraction: DEFAULT_UNITS.fractionDenominator,
  inchDecimals: DEFAULT_UNITS.decimalPlaces,
};

/** A number of places as the drawing holds it: a whole number, 0 to 8, or the fallback. */
const places = (v: number, fallback: number): number =>
  Number.isInteger(v) && v >= 0 && v <= 8 ? v : fallback;

/**
 * **A new drawing's units with the drafter's precision applied** — the one rule
 * NEW uses. ⚠ A value a hand-edited settings file made impossible (a fraction
 * of 1/3, nine places) falls back to the default rather than reaching a drawing.
 */
export function withPrecisionDefaults(u: UnitSettings, d: PrecisionDefaults): UnitSettings {
  if (u.lengthType === "architectural" || u.lengthType === "fractional") {
    const den = INCH_FRACTIONS.includes(d.inchFraction) ? d.inchFraction : DEFAULT_PRECISION.inchFraction;
    return { ...u, fractionDenominator: den };
  }
  // ⚠ Engineering BEFORE metric: it prints feet and decimal inches whatever the
  // base unit says (every drawing unit is an inch), so its places are the inch ones.
  const inchDecimals = u.lengthType === "engineering";
  if (!inchDecimals && isMetricUnit(u.baseUnit)) {
    return { ...u, decimalPlaces: places(d[u.baseUnit], DEFAULT_PRECISION[u.baseUnit]) };
  }
  if (inchDecimals || u.baseUnit === "inches" || u.baseUnit === "feet") {
    return { ...u, decimalPlaces: places(d.inchDecimals, DEFAULT_PRECISION.inchDecimals) };
  }
  // ⚠ Unitless: no kind of drawing to have a preference for — the app's own.
  return u;
}

/** Format an angle given in RADIANS, the engine's internal representation. */
export function formatAngle(radians: number, u: UnitSettings): string {
  const places = Math.max(0, u.angleDecimalPlaces);
  switch (u.angleType) {
    case "degrees":
      return `${((radians * 180) / Math.PI).toFixed(places)}°`;

    case "radians":
      return `${radians.toFixed(places)}r`;

    case "grads":
      // 400 grads to the turn.
      return `${((radians * 200) / Math.PI).toFixed(places)}g`;

    case "dms": {
      const totalDeg = (radians * 180) / Math.PI;
      const sign = totalDeg < 0 ? "-" : "";
      // ⚠ `dmsParts` rather than the arithmetic inline: a bearing splits degrees
      // the same way, and two copies disagree at the sixtieth second first.
      const { d, m, s } = dmsParts(Math.abs(totalDeg));
      return `${sign}${d}d${m}'${s}"`;
    }

    case "surveyor":
      return surveyorString(radians);
  }
}

/**
 * How a dimension's measurement reads — the function a drawing is given as its
 * `formatMeasurement` (fix/076, 2026-10-20).
 *
 * ⚠⚠ **`units` is asked at CALL time and names WHOSE units.** The shell passes a
 * drawing's own (`unitsOf` in `state/documents.ts`); PUBLISH passes the units of
 * the file it read. It used to be a lambda inside `App` that read the SESSION,
 * so a drawing in a background tab plotted its dimensions in whichever drawing's
 * format was current — and a drawing PUBLISH read from disk had no formatter at
 * all and printed `5` for five inches.
 *
 * ⚠ An angular dimension measures RADIANS; formatting it as a length would print
 * `1.5708` where the drawing should read `90.00°`. A style's own `decimalPlaces`
 * overrides the drawing's for a length.
 *
 * ⚠ And its `footInchForm` (fix/098): `inches` prints `66 1/2"` where the
 * drawing prints `5'-6 1/2"` — only in a feet-and-inches drawing, which is
 * the only kind that has feet to drop (`hasFootInchForm`). Every dimension
 * kind that prints a length comes through here with its RESOLVED style —
 * sub-style and the dimension's own overrides already applied — so linear,
 * aligned, radial, diameter, ordinate, arc length, baseline and continue all
 * follow it, and angles never see it.
 */
export function measurementFormatter(
  units: () => UnitSettings,
): (
  value: number,
  style: {
    readonly decimalPlaces: number | null;
    readonly footInchForm?: FootInchForm;
    readonly showZeroFeet?: boolean;
    readonly metricUnit?: MetricUnit | null;
  },
  kind: "length" | "angle",
) => string {
  return (value, style, kind) => {
    const u = units();
    if (kind === "angle") return formatAngle(value, u);
    // ⚠ fix/105: a metric style's own unit — 1 everywhere it does not apply.
    value *= metricFactor(u, style.metricUnit);
    const own = style.decimalPlaces === null ? u : { ...u, decimalPlaces: style.decimalPlaces };
    // ⚠ `formatInches` is `formatLength` itself in a drawing with no feet.
    if (style.footInchForm === "inches") return formatInches(value, own);
    // ⚠ fix/105: `showZeroFeet` absent (a row from before it) is shown, as always.
    return formatLength(value, own, { zeroFeet: style.showZeroFeet !== false });
  };
}

/**
 * Format an area, which is a length SQUARED and so cannot reuse formatLength
 * (spec.md §9.2 reports `Area = 450.2 sq units`).
 *
 * Feet-and-inch formats report square feet, because "1'-2 1/2" squared" is not a
 * thing anyone writes: 288 sq in is 2 sq ft, and that is the number a drafter
 * wants. Decimal and fractional stay in square drawing units.
 */
export function formatArea(area: number, u: UnitSettings): string {
  switch (u.lengthType) {
    case "architectural":
    case "engineering": {
      const sqFeet = area / (INCHES_PER_FOOT * INCHES_PER_FOOT);
      // Two places, not `decimalPlaces`: in an architectural drawing that setting
      // governs nothing (fractionDenominator does), so borrowing it for area would
      // make area precision move when nothing else did.
      return `${sqFeet.toFixed(2)} sq ft`;
    }
    default:
      return `${area.toFixed(Math.max(0, u.decimalPlaces))} sq units`;
  }
}

// --- parsing --------------------------------------------------------------

/**
 * A plain decimal or integer, with no unit marks. Exponent form is accepted
 * because survey-scale coordinates get typed that way (`1.2e6`).
 */
const DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function plain(s: string): number | null {
  // ⚠ NOT `t` — that is the translator, which this file resolves now that it
  // carries `lengthTypeName`/`baseUnitName`. `noShadowedT` named both bindings
  // the moment the import landed.
  const trimmed = s.trim();
  if (!trimmed || !DECIMAL.test(trimmed)) return null;
  const v = Number(trimmed);
  return Number.isFinite(v) ? v : null;
}

/**
 * Parse the `whole fraction` forms: `14`, `1/2`, `14 1/2`, `14-1/2`.
 *
 * The hyphen is a SEPARATOR here, not a minus sign — `14-1/2` is fourteen and a
 * half, exactly as a drafter writes it. Only a leading sign is a sign.
 */
function parseWholeFraction(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;

  let sign = 1;
  if (s[0] === "-") {
    sign = -1;
    s = s.slice(1).trim();
  } else if (s[0] === "+") {
    s = s.slice(1).trim();
  }
  if (!s) return null;

  // Split on whitespace or the separator hyphen. A bare `1-2` (no slash) is
  // rejected below rather than guessed at: without a foot mark it could mean
  // "1 foot 2 inches" or "1 minus 2", and inventing an answer is worse than
  // reporting that the input is unreadable.
  const parts = s.split(/[\s-]+/).filter(Boolean);
  if (parts.length > 2) return null;

  const fraction = (text: string): number | null => {
    const m = /^(\d+)\/(\d+)$/.exec(text);
    if (!m) return null;
    const den = Number(m[2]);
    if (den === 0) return null;
    return Number(m[1]) / den;
  };

  if (parts.length === 1) {
    const f = fraction(parts[0]);
    if (f !== null) return sign * f;
    const v = plain(parts[0]);
    // A leading sign was already consumed, so a signed part here is malformed.
    return v === null || /[+-]/.test(parts[0]) ? null : sign * v;
  }

  const whole = plain(parts[0]);
  const f = fraction(parts[1]);
  if (whole === null || f === null || whole < 0) return null;
  return sign * (whole + f);
}

/**
 * Parse a length in any of the shipped input forms (spec.md §8.1):
 *
 *   `14.5`  `14 1/2`  `14-1/2`  `1'`  `2"`  `1'2"`  `1'2.75"`  `1'2-3/4"`
 *
 * Tolerates a missing space around the foot mark, which §8.1 requires, and
 * tolerates the inch mark being left off. Returns null — never a guess — when
 * the string is not a length.
 *
 * The result is in DRAWING UNITS, treating one unit as one inch whenever a foot
 * or inch mark appears. A plain number is taken as-is, so this is safe in a
 * metric drawing as long as nobody types a foot mark in one.
 */
export function parseLength(raw: string): number | null {
  const s = raw.trim().replace(/′/g, "'").replace(/″|''/g, '"');
  if (!s) return null;

  // A plain number short-circuits everything below. It also protects exponent
  // form: `1e-5` would otherwise hit the hyphen-as-separator rule and split.
  const direct = plain(s);
  if (direct !== null) return direct;

  let sign = 1;
  let body = s;
  if (body[0] === "-") {
    sign = -1;
    body = body.slice(1).trim();
  } else if (body[0] === "+") {
    body = body.slice(1).trim();
  }

  const footMark = body.indexOf("'");
  if (footMark >= 0) {
    const feetPart = body.slice(0, footMark).trim();
    const feet = plain(feetPart);
    if (feet === null || feet < 0) return null;

    let inchPart = body.slice(footMark + 1).trim();
    // A leading hyphen after the foot mark is the conventional separator in
    // `1'-2"`. Treating it as a minus would make one foot two inches read as ten.
    if (inchPart.startsWith("-")) inchPart = inchPart.slice(1).trim();
    if (inchPart.endsWith('"')) inchPart = inchPart.slice(0, -1).trim();

    if (!inchPart) return sign * feet * INCHES_PER_FOOT;
    const inches = parseWholeFraction(inchPart);
    if (inches === null || inches < 0) return null;
    return sign * (feet * INCHES_PER_FOOT + inches);
  }

  // Inches only, with or without the mark.
  const inchOnly = body.endsWith('"') ? body.slice(0, -1).trim() : body;
  const v = parseWholeFraction(inchOnly);
  return v === null ? null : sign * v;
}

/**
 * Parse an angle to RADIANS, accepting the display formats back as input.
 *
 *   `45`  `45.5`  `45d30'15"`  `45d30'`  `0.785r`  `50g`
 *
 * A bare number is degrees regardless of the current angle format — a drafter
 * typing `90` at a rotation prompt means ninety degrees, and silently reading it
 * as radians because a setting changed would be the worst kind of wrong.
 */
export function parseAngle(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/°/g, "");
  if (!s) return null;

  /**
   * ⚠⚠ **A BEARING IS TRIED FIRST, AND THE ORDER IS THE CORRECTNESS.**
   *
   * `N 45d30'15" E` contains a `d`, so the `includes("d")` branch below would
   * claim it and then fail its own anchored regex — **refusing outright a string
   * this function can read.** *There is no structural guard on branch order
   * here: a tidy that sorted these alphabetically, or moved the cheap tests
   * first, would break bearings and leave every other angle test passing.*
   * `parseAngle` has a test named for the ORDER rather than for the result.
   *
   * ⚠ The letters are canonical in every language — see `surveyorString` for
   * why translating them is not merely unhelpful but unsafe.
   */
  const bearing = /^([ns])\s*(.+?)\s*([ew])$/.exec(s);
  if (bearing) {
    const from = parseAngle(bearing[2]);
    if (from === null) return null;
    const deg = (from * 180) / Math.PI;
    // ⚠ A bearing's angle is a deviation from the meridian: negative or past 90
    // is not a bearing, it is a typo that would otherwise land in a quadrant
    // nobody named.
    if (deg < 0 || deg > 90) return null;
    const beta =
      bearing[1] === "n"
        ? bearing[3] === "e"
          ? deg
          : 360 - deg
        : bearing[3] === "e"
          ? 180 - deg
          : 180 + deg;
    // Back to Draft's angle: measured from EAST, counterclockwise.
    return (((90 - beta) % 360) * Math.PI) / 180;
  }

  if (s.endsWith("r")) {
    const v = plain(s.slice(0, -1));
    return v === null ? null : v;
  }
  if (s.endsWith("g")) {
    const v = plain(s.slice(0, -1));
    return v === null ? null : (v * Math.PI) / 200;
  }

  if (s.includes("d")) {
    const m = /^([+-]?\d+(?:\.\d+)?)d(?:(\d+(?:\.\d+)?)'?)?(?:(\d+(?:\.\d+)?)"?)?$/.exec(s);
    if (!m) return null;
    const deg = Number(m[1]);
    const min = m[2] === undefined ? 0 : Number(m[2]);
    const sec = m[3] === undefined ? 0 : Number(m[3]);
    if (min >= 60 || sec >= 60) return null;
    const magnitude = Math.abs(deg) + min / 60 + sec / 3600;
    return ((deg < 0 ? -magnitude : magnitude) * Math.PI) / 180;
  }

  const v = plain(s);
  return v === null ? null : (v * Math.PI) / 180;
}

// --- unit conversion ------------------------------------------------------

/**
 * Millimetres per unit, for block insertion scaling (§8.1).
 *
 * `unitless` has no defined size, so any conversion involving it is refused
 * rather than assumed — inserting an unitless block at some invented scale is how
 * geometry ends up 25.4× too big with nothing to point at.
 */
/**
 * Which MEASUREMENT SYSTEM a base unit belongs to — what a drawing's default
 * paper follows (ISO A1 for metric, ARCH-D otherwise; `layout.ts`).
 *
 * ⚠ A `Record` over every `BaseUnit`, so a unit added to the union does not
 * compile until somebody says which system it is: a default chosen by
 * omission is how a metric drawing came to start on an inch sheet.
 *
 * ⚠ `unitless` is NEITHER, and deliberately not `scaleSystemOf`'s answer
 * (which reads it as metric for scale NOTATION). A unitless sheet's numbers are
 * plotted at 72 points a unit, so ISO A1's 841 would be a page 841 inches wide.
 */
export const UNIT_SYSTEM: Record<BaseUnit, "metric" | "imperial" | "none"> = {
  unitless: "none",
  inches: "imperial",
  feet: "imperial",
  millimeters: "metric",
  centimeters: "metric",
  meters: "metric",
};

/** Every base unit, in the type's order — read from `UNIT_SYSTEM`, so complete. */
export const BASE_UNITS = Object.keys(UNIT_SYSTEM) as readonly BaseUnit[];

const MM_PER_UNIT: Record<Exclude<BaseUnit, "unitless">, number> = {
  inches: 25.4,
  feet: 304.8,
  millimeters: 1,
  centimeters: 10,
  meters: 1000,
};

/**
 * Scale factor to apply to geometry authored in `from` when inserting it into a
 * drawing whose base unit is `to` (mm into an inch drawing → 0.0393701).
 *
 * Returns null when either side is unitless.
 */
/**
 * The drawing's unit as the `INSUNITS` code — DXF's `$INSUNITS` header
 * variable and DWG's §9 `INSUNITS` field, which are **the same variable**.
 *
 * ⛔⛔ **BOTH EXPORTERS WROTE A CONSTANT HERE UNTIL 2026-09-19, AND THEY WERE
 * WRONG IN DIFFERENT DIRECTIONS.**
 *
 * | exporter | wrote | which means |
 * |---|---|---|
 * | DXF | `0` | *unitless* — an ABSENCE. Wrong, but a reader treats it as "no opinion", and Draft's own importer read it back as `unitless`, so **the round trip agreed with itself**. |
 * | DWG | `1` | *inches* — a wrong ASSERTION. A millimetre drawing arrived in the reference application claiming inches, and every insertion-scale decision downstream is off by 25.4. |
 *
 * ⚠⚠ **ONE TABLE, ON PURPOSE.** It lived inside `dxf.ts` and the DWG exporter
 * was about to grow a second copy. Two copies means a seventh unit is a compile
 * error in one of them and a silent wrong code in the other — which is the
 * entire value of the shape below.
 *
 * ⚠ **Exhaustive over `BaseUnit` with NO `default` arm**, so a seventh unit
 * stops both exporters at compile time. That is the defect made
 * unrepresentable: there is no arm answering "some unit I did not think about".
 *
 * ## ⚠ PROVENANCE, AND WHAT IS NOT ESTABLISHED
 *
 * The six codes were cross-checked against **ezdxf 1.4.4**'s `ezdxf.units` —
 * `IN 1`, `FT 2`, `MM 4`, `CM 5`, `M 6` — rather than against `insUnits` on
 * Draft's import side, which would be this repository agreeing with itself.
 *
 * ⛔ **For DWG, exactly ONE of the six codes is independently confirmed.**
 * `dwgHeaderSection.test.ts` proves DWG's `INSUNITS` and DXF's `$INSUNITS` are
 * the same variable carrying the same value across three twinned pairs, so the
 * **identity** is measured, not assumed. The **table** beyond code 1 is not:
 * all 21 drawings on this machine read `INSUNITS = 1`, `LUNITS = 4` — one shop,
 * entirely imperial — so the corpus is a single data point wearing 21 hats and
 * cannot falsify any other code. ▶ Recorded rather than smoothed over: **being
 * wrong precisely beats being unfalsifiable.**
 */
export function insUnitsCode(unit: BaseUnit): number {
  switch (unit) {
    case "unitless": return 0;
    case "inches": return 1;
    case "feet": return 2;
    case "millimeters": return 4;
    case "centimeters": return 5;
    case "meters": return 6;
  }
}

/** The inverse of {@link insUnitsCode} — any other code is `unitless` (fix/105, for the DWG reader's dimension styles). */
export function baseUnitOfInsUnitsCode(code: number): BaseUnit {
  for (const unit of ["inches", "feet", "millimeters", "centimeters", "meters"] as const) {
    if (insUnitsCode(unit) === code) return unit;
  }
  return "unitless";
}

/**
 * The drawing's DISPLAY format as the format's `LUNITS`, `LUPREC`, `AUNITS` and
 * `AUPREC` — how a host application spells a coordinate back to the drafter.
 *
 * ⛔⛔ **THE SIBLINGS `INSUNITS` LEFT BEHIND.** Fixing `INSUNITS` on 2026-09-19
 * swept one field of the template block and not the three beside it, so every
 * DWG Draft wrote still carried `LUNITS 4` — **Architectural** — whatever the
 * drafter had chosen. Found 2026-09-20 by opening one in the reference application's
 * 2027 release: the coordinate readout said `-0'-0 11/32"` on a file that declares
 * `INSUNITS 0`, *no unit at all*. **The file asserted it had no unit and
 * demanded feet and inches in the same breath.**
 *
 * ⚠ Draft's default `lengthType` is `decimal`, so this was wrong for a
 * default-settings drawing rather than only for an unusual one. The constants
 * came from the corpus — 21 files reading `LUNITS 4 LUPREC 5`, one imperial
 * architectural shop — which is [[a close fit from the wrong model]]: right for
 * every file anyone here had, and a property of the shop rather than of DWG.
 *
 * ⛔⛔ **THE FORMAT OVERLOADS `LUPREC` AND DRAFT DELIBERATELY DOES NOT**, which is
 * the whole reason this cannot be a field copy. `UnitSettings` keeps
 * `decimalPlaces` and `fractionDenominator` apart, and its own note says why:
 * The format's single precision field *"silently means places in one format and a
 * denominator in another, so switching format types reinterprets the stored
 * value — precision 4 becomes 1/4\" instead of four decimals."* Writing
 * `decimalPlaces` into `LUPREC` for an architectural drawing would do exactly
 * that, in the file, on the way out.
 *
 * | Draft `lengthType` | `LUNITS` | `LUPREC` is |
 * |---|---|---|
 * | `scientific` | 1 | decimal places |
 * | `decimal` | 2 | decimal places |
 * | `engineering` | 3 | decimal places |
 * | `architectural` | 4 | **log₂ of the fraction denominator** |
 * | `fractional` | 5 | **log₂ of the fraction denominator** |
 *
 * ⚠ **Exhaustive over `LengthType` and `AngleType` with no `default` arm**, so
 * a sixth format stops the exporter at compile time — the same shape
 * {@link insUnitsCode} uses, for the same reason.
 *
 * ⚠⚠ **PROVENANCE.** The `LUNITS` and `AUNITS` orders are the format owner's documented
 * enumerations, and the corpus confirms exactly one cell of each: 21 of 21
 * files read `LUNITS 4` and are architectural, `AUNITS 0` and are decimal
 * degrees. *One shop cannot falsify the other four rows*, and that is recorded
 * rather than smoothed over.
 */
export function displayUnitsCodes(u: UnitSettings): {
  LUNITS: number;
  LUPREC: number;
  AUNITS: number;
  AUPREC: number;
} {
  const lunits = (): number => {
    switch (u.lengthType) {
      case "scientific": return 1;
      case "decimal": return 2;
      case "engineering": return 3;
      case "architectural": return 4;
      case "fractional": return 5;
    }
  };
  const aunits = (): number => {
    switch (u.angleType) {
      case "degrees": return 0;
      case "dms": return 1;
      case "grads": return 2;
      case "radians": return 3;
      case "surveyor": return 4;
    }
  };
  /**
   * ⚠ A denominator of 16 is `LUPREC` 4, because the format counts halvings and
   * not the denominator itself. `Math.log2` of a non-power-of-two would give a
   * fraction, so it is rounded and clamped to the format's 0..8 — a denominator
   * outside 1..256 is not expressible and the nearest legal one is written
   * rather than a value the reference application would reject.
   */
  const fractionPrecision = (): number =>
    Math.max(0, Math.min(8, Math.round(Math.log2(Math.max(1, u.fractionDenominator)))));
  const fractional = u.lengthType === "architectural" || u.lengthType === "fractional";
  return {
    LUNITS: lunits(),
    LUPREC: fractional ? fractionPrecision() : Math.max(0, Math.min(8, u.decimalPlaces)),
    AUNITS: aunits(),
    AUPREC: Math.max(0, Math.min(8, u.angleDecimalPlaces)),
  };
}

export function unitScaleFactor(from: BaseUnit, to: BaseUnit): number | null {
  if (from === "unitless" || to === "unitless") return null;
  return MM_PER_UNIT[from] / MM_PER_UNIT[to];
}
