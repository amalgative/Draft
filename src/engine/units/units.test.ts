import { describe, expect, test } from "vitest";
import {
  DEFAULT_UNITS,
  formatAngle,
  formatArea,
  formatLength,
  parseAngle,
  parseLength,
  unitScaleFactor,
  type UnitSettings,
} from "./units";

const u = (over: Partial<UnitSettings> = {}): UnitSettings => ({ ...DEFAULT_UNITS, ...over });

/**
 * ⚠ Said "the four shipped formats" until 2026-09-07. §8.1 lists FIVE and
 * `scientific` was the missing one — a counting word in a heading is a claim
 * that ages the moment the thing it counts moves, and nobody re-checks a word
 * the way they re-check a number.
 */
describe("formatLength — the five shipped formats (spec.md §8.1)", () => {
  test("the table in the spec, verbatim", () => {
    expect(formatLength(14.5, u({ lengthType: "decimal", decimalPlaces: 4 }))).toBe("14.5000");
    expect(formatLength(14.5, u({ lengthType: "architectural" }))).toBe(`1'-2 1/2"`);
    expect(formatLength(14.5, u({ lengthType: "engineering", decimalPlaces: 2 }))).toBe(
      `1'-2.50"`,
    );
    expect(formatLength(14.5, u({ lengthType: "fractional" }))).toBe("14 1/2");
  });

  test("fractions are REDUCED (4/16 → 1/4)", () => {
    expect(formatLength(0.25, u({ lengthType: "fractional", fractionDenominator: 16 }))).toBe(
      "1/4",
    );
    expect(formatLength(2.5, u({ lengthType: "fractional", fractionDenominator: 16 }))).toBe(
      "2 1/2",
    );
  });

  test("an exact whole number shows NO fraction part", () => {
    // `14 0/16` would be absurd on a drawing.
    expect(formatLength(14, u({ lengthType: "fractional" }))).toBe("14");
    expect(formatLength(24, u({ lengthType: "architectural" }))).toBe(`2'-0"`);
  });

  test("values are rounded to the fraction denominator", () => {
    // 0.3 is not a sixteenth; the nearest is 5/16 (0.3125).
    expect(formatLength(0.3, u({ lengthType: "fractional", fractionDenominator: 16 }))).toBe(
      "5/16",
    );
    // At a coarser denominator it rounds to 1/2.
    expect(formatLength(0.3, u({ lengthType: "fractional", fractionDenominator: 2 }))).toBe("1/2");
  });

  test("rounding CARRIES into the next unit up", () => {
    // THE bug this guards. 11.99" at 1/2" precision must be 1'-0", not 0'-12":
    // rounding after splitting feet off leaves 12 inches inside the inch field.
    expect(formatLength(11.99, u({ lengthType: "architectural", fractionDenominator: 2 }))).toBe(
      `1'-0"`,
    );
    expect(formatLength(11.996, u({ lengthType: "engineering", decimalPlaces: 2 }))).toBe(
      `1'-0.00"`,
    );
    // And a fraction rounding up to a whole inch stays inside the inches.
    expect(formatLength(2.99, u({ lengthType: "architectural", fractionDenominator: 2 }))).toBe(
      `0'-3"`,
    );
  });

  test("sub-foot values still show the feet field", () => {
    // The conventional CAD format, and it keeps the string unambiguous: `6"` alone could
    // be read as a bare number in a decimal drawing.
    expect(formatLength(6, u({ lengthType: "architectural" }))).toBe(`0'-6"`);
  });

  test("negatives put the sign in FRONT, not inside the inches", () => {
    // `-1'-2 1/2"` — one sign for the whole measurement. A sign on the inch field
    // would read as feet minus inches.
    expect(formatLength(-14.5, u({ lengthType: "architectural" }))).toBe(`-1'-2 1/2"`);
    expect(formatLength(-14.5, u({ lengthType: "fractional" }))).toBe("-14 1/2");
    expect(formatLength(-14.5, u({ lengthType: "decimal", decimalPlaces: 2 }))).toBe("-14.50");
  });

  test("zero formats cleanly in every type", () => {
    expect(formatLength(0, u({ lengthType: "decimal", decimalPlaces: 2 }))).toBe("0.00");
    expect(formatLength(0, u({ lengthType: "fractional" }))).toBe("0");
    expect(formatLength(0, u({ lengthType: "architectural" }))).toBe(`0'-0"`);
    expect(formatLength(0, u({ lengthType: "engineering", decimalPlaces: 2 }))).toBe(`0'-0.00"`);
  });

  test("survey-scale values keep their magnitude", () => {
    // Formatting must not lose the integer part on large coordinates, which is
    // where a naive fraction-of-a-tick implementation overflows.
    expect(formatLength(123456.5, u({ lengthType: "fractional", fractionDenominator: 2 }))).toBe(
      "123456 1/2",
    );
    expect(formatLength(123456.5, u({ lengthType: "architectural" }))).toBe(`10288'-0 1/2"`);
  });
});

describe("formatAngle", () => {
  const RIGHT = Math.PI / 2;

  test("each format labels itself", () => {
    expect(formatAngle(RIGHT, u({ angleType: "degrees", angleDecimalPlaces: 2 }))).toBe("90.00°");
    expect(formatAngle(RIGHT, u({ angleType: "radians", angleDecimalPlaces: 4 }))).toBe("1.5708r");
    expect(formatAngle(RIGHT, u({ angleType: "grads", angleDecimalPlaces: 2 }))).toBe("100.00g");
    expect(formatAngle(RIGHT, u({ angleType: "dms" }))).toBe(`90d0'0"`);
  });

  test("deg/min/sec carries instead of printing 60", () => {
    // 45.99999° is 45d59'60" if each field rounds independently — which is not a
    // time anyone writes. Same carry rule as feet and inches.
    const almost = (45.999999 * Math.PI) / 180;
    expect(formatAngle(almost, u({ angleType: "dms" }))).toBe(`46d0'0"`);
  });

  test("deg/min/sec splits a real bearing correctly", () => {
    const a = ((45 + 30 / 60 + 15 / 3600) * Math.PI) / 180;
    expect(formatAngle(a, u({ angleType: "dms" }))).toBe(`45d30'15"`);
  });

  test("a negative angle signs the degrees field only", () => {
    const a = -((45 + 30 / 60) * Math.PI) / 180;
    expect(formatAngle(a, u({ angleType: "dms" }))).toBe(`-45d30'0"`);
  });
});

describe("parseLength — every input form in §8.1", () => {
  test("the forms the spec names", () => {
    expect(parseLength("14.5")).toBe(14.5);
    expect(parseLength("14 1/2")).toBe(14.5);
    expect(parseLength(`1'2-3/4"`)).toBe(14.75);
    expect(parseLength(`1'2.75"`)).toBe(14.75);
  });

  test("the hyphen in 1'-2\" is a SEPARATOR, not a minus", () => {
    // One foot two inches is 14, not 10. Reading the conventional hyphen as a
    // minus sign is the single most likely parsing bug here, and it produces a
    // plausible-looking wrong number rather than an error.
    expect(parseLength(`1'-2"`)).toBe(14);
    expect(parseLength(`1'-2 1/2"`)).toBe(14.5);
    expect(parseLength("14-1/2")).toBe(14.5);
  });

  test("a LEADING minus is still a sign", () => {
    expect(parseLength(`-1'-2"`)).toBe(-14);
    expect(parseLength("-14 1/2")).toBe(-14.5);
    expect(parseLength("-14.5")).toBe(-14.5);
  });

  test("marks may be omitted or spaced (§8.1 tolerance)", () => {
    expect(parseLength("1'")).toBe(12);
    expect(parseLength(`2"`)).toBe(2);
    expect(parseLength("2")).toBe(2);
    expect(parseLength(`1' 2"`)).toBe(14);
    expect(parseLength("1'2")).toBe(14);
    expect(parseLength(`  1'2-3/4"  `)).toBe(14.75);
  });

  test("a bare fraction is a length", () => {
    expect(parseLength("1/2")).toBe(0.5);
    expect(parseLength("3/8")).toBe(0.375);
  });

  test("typographic prime marks are accepted", () => {
    // Copy-paste from a PDF or a spec document brings ′ and ″ along.
    expect(parseLength("1′2″")).toBe(14);
    expect(parseLength("1'2''")).toBe(14);
  });

  test("unreadable input returns null rather than a guess", () => {
    // `1-2` is genuinely ambiguous without a foot mark — one foot two inches, or
    // one minus two? Refusing is the only honest answer.
    expect(parseLength("1-2")).toBeNull();
    expect(parseLength("")).toBeNull();
    expect(parseLength("abc")).toBeNull();
    expect(parseLength("1/0")).toBeNull();
    expect(parseLength("Infinity")).toBeNull();
    expect(parseLength("0x10")).toBeNull();
    expect(parseLength("1 2 3")).toBeNull();
    expect(parseLength(`1'2'3"`)).toBeNull();
  });

  test("round-trips against its own formatter", () => {
    // Whatever the display shows must be re-typable. This is what makes the
    // status bar and the command line the same language.
    for (const type of ["decimal", "architectural", "engineering", "fractional"] as const) {
      const s = u({ lengthType: type, decimalPlaces: 4, fractionDenominator: 16 });
      for (const v of [0, 1, 2.5, 14.5, 14.75, 96, 123.0625, -14.5]) {
        const text = formatLength(v, s);
        expect(parseLength(text), `${type}: ${text}`).toBeCloseTo(v, 6);
      }
    }
  });
});

describe("parseAngle", () => {
  test("a bare number is DEGREES whatever the display format", () => {
    // A drafter typing 90 at a rotation prompt means 90°. Reading it as radians
    // because a setting changed would silently rotate by 5157°.
    expect(parseAngle("90")).toBeCloseTo(Math.PI / 2);
    expect(parseAngle("45.5")).toBeCloseTo((45.5 * Math.PI) / 180);
    expect(parseAngle("-90")).toBeCloseTo(-Math.PI / 2);
  });

  test("explicit suffixes select the unit", () => {
    expect(parseAngle("1.5708r")).toBeCloseTo(Math.PI / 2, 4);
    expect(parseAngle("100g")).toBeCloseTo(Math.PI / 2);
    expect(parseAngle("90°")).toBeCloseTo(Math.PI / 2);
  });

  test("deg/min/sec parses back, with or without the tail fields", () => {
    expect(parseAngle(`45d30'15"`)).toBeCloseTo(((45 + 30 / 60 + 15 / 3600) * Math.PI) / 180);
    expect(parseAngle("45d30'")).toBeCloseTo(((45 + 30 / 60) * Math.PI) / 180);
    expect(parseAngle("45d")).toBeCloseTo((45 * Math.PI) / 180);
  });

  test("a negative bearing signs the whole angle, not just the degrees", () => {
    expect(parseAngle(`-45d30'0"`)).toBeCloseTo(-((45 + 30 / 60) * Math.PI) / 180);
  });

  test("out-of-range minutes or seconds are refused", () => {
    // 45d75' is not 46d15' — it is a typo, and quietly normalising it hides one.
    expect(parseAngle("45d75'")).toBeNull();
    expect(parseAngle(`45d0'90"`)).toBeNull();
  });

  test("round-trips against its own formatter", () => {
    for (const type of ["degrees", "dms", "radians", "grads"] as const) {
      const s = u({ angleType: type, angleDecimalPlaces: 6 });
      for (const deg of [0, 30, 45.5, 90, 180, 359.75, -45]) {
        const rad = (deg * Math.PI) / 180;
        const text = formatAngle(rad, s);
        expect(parseAngle(text), `${type}: ${text}`).toBeCloseTo(rad, 5);
      }
    }
  });
});

describe("formatArea", () => {
  test("decimal reports square drawing units", () => {
    expect(formatArea(450.25, u({ lengthType: "decimal", decimalPlaces: 1 }))).toBe(
      "450.3 sq units",
    );
  });

  test("feet-and-inch formats report SQUARE FEET, not squared inch strings", () => {
    // 288 sq in is 2 sq ft. `1'-2 1/2" squared` is not something anyone writes on
    // a drawing, so area cannot just reuse formatLength.
    expect(formatArea(288, u({ lengthType: "architectural" }))).toBe("2.00 sq ft");
  });
});

describe("unitScaleFactor", () => {
  test("mm into an inch drawing is the factor the spec names", () => {
    expect(unitScaleFactor("millimeters", "inches")).toBeCloseTo(0.0393701, 7);
  });

  test("same unit is identity, and the inverse round-trips", () => {
    expect(unitScaleFactor("meters", "meters")).toBe(1);
    const there = unitScaleFactor("feet", "millimeters")!;
    const back = unitScaleFactor("millimeters", "feet")!;
    expect(there * back).toBeCloseTo(1, 12);
  });

  test("unitless refuses to convert rather than assuming a size", () => {
    // An invented scale is how a block lands 25.4× too large with nothing in the
    // file to point at afterwards.
    expect(unitScaleFactor("unitless", "inches")).toBeNull();
    expect(unitScaleFactor("meters", "unitless")).toBeNull();
  });
});

/**
 * ⚠⚠ **§8.1's SCIENTIFIC form, and the two halves of this block have DIFFERENT
 * EVIDENTIAL STRENGTH — which is the point of separating them.**
 *
 * **The round trips below are a real oracle and need no outside source.**
 * `parseLength`'s grammar already accepts `[eE][+-]?\d+`, so whatever the
 * formatter prints, Draft must be able to read back. *That was true before this
 * format existed*, and it pins the mantissa, the separator, the exponent marker
 * and the sign syntax — everything that could make Draft print something Draft
 * cannot parse.
 *
 * ⛔⛔ **The exact strings are a WEAKER claim and are labelled as such.** Four
 * things are conventional CAD habits rather than Draft's grammar — an uppercase `E`,
 * an always-explicit sign, an exponent padded to two digits, and a mantissa
 * whose decimals come from the precision setting. **Provenance: the conventional CAD
 * format, NOT verified against the reference application.** *Recorded rather than
 * implied, because an oracle whose provenance is not written down becomes "the values
 * we have always had" within a week* — and a wrong habit here is one character to
 * correct, where a missing format is not.
 */
describe("⚠⚠ scientific — round trips are proven, exact strings are CONVENTION", () => {
  /**
   * ⚠ **Provenance: the conventional CAD format, NOT verified against the reference
   * application.** The owner has been asked to correct these from a sample sheet; until
   * that happens, every string here is a habit this session believes and did not measure.
   */
  test("⚠ the conventional rendering — uppercase E, explicit sign, 2-digit exponent", () => {
    expect(formatLength(155, u({ lengthType: "scientific", decimalPlaces: 4 }))).toBe("1.5500E+02");
    expect(formatLength(14.5, u({ lengthType: "scientific", decimalPlaces: 4 }))).toBe("1.4500E+01");
    expect(formatLength(0.00123, u({ lengthType: "scientific", decimalPlaces: 4 }))).toBe(
      "1.2300E-03",
    );
    expect(formatLength(-155, u({ lengthType: "scientific", decimalPlaces: 4 }))).toBe(
      "-1.5500E+02",
    );
    expect(formatLength(0, u({ lengthType: "scientific", decimalPlaces: 4 }))).toBe("0.0000E+00");
  });

  /**
   * ⚠⚠ **An exponent of three digits keeps all three.** `padStart(2)` pads a
   * short one and never truncates a long one — *a fixed two-character field
   * would print `1.0000E+20` for `1e120`, which is a number a hundred orders of
   * magnitude out and looks entirely reasonable.*
   */
  test("⚠⚠ a three-digit exponent is not truncated to two", () => {
    expect(formatLength(1e120, u({ lengthType: "scientific", decimalPlaces: 4 }))).toBe(
      "1.0000E+120",
    );
  });

  /** ⚠ The mantissa carries rather than growing a second digit. */
  test("⚠ 9.9999 at three places carries to 1.000E+01, not 10.000E+00", () => {
    expect(formatLength(9.9999, u({ lengthType: "scientific", decimalPlaces: 3 }))).toBe(
      "1.000E+01",
    );
  });

  /**
   * ⚠⚠ **THE HALF THAT IS ACTUALLY PROVEN — Draft's own grammar as the oracle.**
   *
   * Every value the formatter can print must come back through `parseLength`.
   * **This is the check that would catch a comma separator, a lowercase `e` the
   * grammar rejected, a missing sign, or a mantissa form the parser does not
   * accept** — the whole class of "Draft prints what Draft cannot read".
   */
  test("⚠⚠ every printed value parses back to itself", () => {
    const values = [
      0, 1, -1, 14.5, 155, -155, 0.00123, 1e120, 1e-7, 123456789, -0.5, 2 / 3, Math.PI,
    ];
    for (const places of [0, 2, 4, 8]) {
      for (const v of values) {
        const printed = formatLength(v, u({ lengthType: "scientific", decimalPlaces: places }));
        const back = parseLength(printed);
        expect(back, `${v} at ${places} places printed ${printed}, which did not parse`).not.toBeNull();
        // ⚠ Compared against the ROUNDED value, not the original: the format is
        // lossy by design at low precision, and asserting `back === v` would be
        // asserting the format does not do its job.
        expect(back).toBeCloseTo(Number(printed.replace("E", "e")), 10);
      }
    }
  });

  /**
   * ⚠ And the precision setting reaches it — a format that ignored
   * `decimalPlaces` would pass every fixture above written at one precision.
   */
  test("⚠ the mantissa's decimals come from the precision setting", () => {
    const at = (places: number) =>
      formatLength(155, u({ lengthType: "scientific", decimalPlaces: places }));
    expect(at(0)).toBe("2E+02");
    expect(at(1)).toBe("1.6E+02");
    expect(at(6)).toBe("1.550000E+02");
  });
});

/**
 * ⚠⚠ **§8.1's SURVEYOR bearing — the other [OPEN] §0.1 listed and Draft did not
 * have.** `N 45d30'15" E`: a deviation from the meridian, in a named quadrant.
 *
 * ⚠ Same two-halves split as `scientific`. **The round trips are proven** —
 * `parseAngle` reads back what `formatAngle` writes, and that is Draft's own
 * grammar rather than anybody's convention. **The exact strings are the conventional
 * CAD format, NOT verified against the reference application**, and the boundaries
 * are where the convention actually lives: due north printing `N 0d0'0" E` rather
 * than `N 0d0'0" W` is a habit, and it is on the owner's sample sheet.
 */
describe("⚠⚠ surveyor bearings — quadrant letters are canonical in every language", () => {
  const sv = u({ angleType: "surveyor" });
  const deg = (d: number) => (d * Math.PI) / 180;

  /**
   * ⚠ Provenance: the conventional CAD format, NOT verified against the
   * reference application.
   */
  test("⚠ the four quadrants, from Draft's east-based counterclockwise angle", () => {
    expect(formatAngle(deg(45), sv)).toBe(`N 45d0'0" E`);
    expect(formatAngle(deg(135), sv)).toBe(`N 45d0'0" W`);
    expect(formatAngle(deg(225), sv)).toBe(`S 45d0'0" W`);
    expect(formatAngle(deg(315), sv)).toBe(`S 45d0'0" E`);
  });

  /**
   * ⚠⚠ **The cardinals are where the convention lives**, and each is a boundary
   * between two quadrants that would both be defensible.
   */
  test("⚠ the four cardinal directions", () => {
    expect(formatAngle(deg(90), sv), "due north").toBe(`N 0d0'0" E`);
    expect(formatAngle(deg(0), sv), "due east").toBe(`N 90d0'0" E`);
    expect(formatAngle(deg(270), sv), "due south").toBe(`S 0d0'0" E`);
    expect(formatAngle(deg(180), sv), "due west").toBe(`S 90d0'0" W`);
  });

  /** ⚠ Minutes and seconds carry rather than reaching sixty — `dmsParts`' job. */
  test("⚠⚠ 44.99999 degrees from north carries to 45d0'0\", not 44d59'60\"", () => {
    expect(formatAngle(deg(90 - 44.99999), sv)).toBe(`N 45d0'0" E`);
  });

  test("an angle past a full turn lands in the right quadrant", () => {
    expect(formatAngle(deg(45 + 360), sv)).toBe(`N 45d0'0" E`);
    expect(formatAngle(deg(45 - 360), sv)).toBe(`N 45d0'0" E`);
  });

  /**
   * ⚠⚠ **THE HALF THAT IS PROVEN, and it needs no outside source at all.**
   * Whatever the formatter writes, `parseAngle` must read back to the same
   * direction. **This is what would catch a quadrant mapped to the wrong pair of
   * letters, an inverted sign, or a formatter and parser that disagree about
   * which way `beta` runs.**
   */
  test("⚠⚠ every bearing parses back to the direction it came from", () => {
    for (let d = 0; d < 360; d += 3) {
      const printed = formatAngle(deg(d), sv);
      const back = parseAngle(printed);
      expect(back, `${d}deg printed ${printed}, which did not parse`).not.toBeNull();
      // ⚠ Compared as a DIRECTION, not a number: 350 and -10 are the same
      // bearing, and the format cannot distinguish them.
      const wrapped = (((back! - deg(d)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const off = Math.min(wrapped, 2 * Math.PI - wrapped);
      expect(off, `${printed} came back pointing somewhere else`).toBeLessThan(1e-9);
    }
  });

  /**
   * ⚠⚠ **NAMED FOR THE ORDER, because the order IS the property.**
   *
   * A bearing contains a `d` in its degrees, so `parseAngle`'s
   * `s.includes("d")` branch would claim it and fail its own anchored regex —
   * *refusing outright a string this function can read.* **Nothing structural
   * enforces that the bearing branch comes first**: a tidy that sorted the
   * branches, or put the cheap tests before the expensive one, would break this
   * and leave every other angle test green.
   */
  test("⚠⚠ a bearing is not eaten by the DMS branch — branch ORDER is the property", () => {
    expect(parseAngle(`N 45d30'15" E`), "the d-branch claimed it and refused").not.toBeNull();
    // ⚠ And the plain dms form still works, so the new branch did not claim IT.
    expect(parseAngle(`45d30'15"`)).not.toBeNull();
  });

  test("⚠ a deviation outside 0..90 is not a bearing", () => {
    expect(parseAngle(`N 91d0'0" E`), "91 degrees from the meridian names no quadrant").toBeNull();
    expect(parseAngle(`N -5d0'0" E`)).toBeNull();
  });

  test("⚠ case does not matter — parseAngle lowercases before anything else", () => {
    expect(parseAngle(`n 45d0'0" e`)).toBeCloseTo(deg(45), 9);
    expect(parseAngle(`N 45D0'0" E`)).toBeCloseTo(deg(45), 9);
  });
});
