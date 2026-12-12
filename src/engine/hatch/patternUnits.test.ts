import { describe, expect, it } from "vitest";
import { STANDARD_PATTERNS, patternByName, patternUnitScaleFor } from "./pattern";
import { resolvePattern } from "./resolve";
import { STANDARD_LINETYPES } from "../scene/linetype";
import { DEFAULT_UNITS } from "../units/units";
import { Drawing } from "../scene/drawing";
import { SHIPPED_TEMPLATES, buildShippedTemplate } from "../../commands/file/shippedTemplates";

/**
 * ⛔⛔⛔ **THE 25.4x, AND A PIN THAT DID NOT NOTICE ITS OWN FIX.**
 *
 * The shipped table is authored in millimetres — `ANSI31`'s `3.175` is 1/8"
 * expressed in mm — while coordinates are unit-agnostic and the default unit is
 * inches. Nothing converted, so `ANSI31` drew **3.175 INCHES** where the reference
 * application draws 0.125. Measured across `6200-004 GUEST ROOM.dxf` (`$INSUNITS 1`):
 *
 * ```
 *   pattern   grp 41   ref app draws   Draft drew      ratio
 *   ANSI31      1.0      0.1250 in      3.1750 in     25.4x too coarse
 *   ANSI37      0.125    0.0156 in      0.3969 in     25.4x
 *   STEEL       2.0      0.2500 in      6.3500 in     25.4x
 *   PLASTI      0.25     0.0625 in      1.5875 in     25.4x
 *   DOTS        2.0      0.1250 in      6.3500 in     50.8x  (compounded with a
 *                                                      separate factor-of-two
 *                                                      DOTS disagreement)
 * ```
 *
 * ⚠ **That second factor was SETTLED on 2026-09-19.** It was not a unit problem
 * at all: Draft's `DOTS` was authored at twice the reference application's spacing and
 * with no stagger. ezdxf 1.4.4's copy of the table and the definition lines inside
 * `6200-004 GUEST ROOM.dxf` agree on `deltaX 0.79375`, `deltaY 1.5875`, so the
 * table entry was corrected and DOTS is now 25.4x like the other four.
 *
 * ## ⛔⛔ WHY THIS FILE WAS REWRITTEN RATHER THAN DELETED
 *
 * It used to PIN the defect, and the pin **passed after the fix landed** — which
 * is the flaw worth keeping. It asserted the CAUSE: that the table is in
 * millimetres and the default unit is inches. Both are still true, because the
 * fix added a conversion rather than re-authoring nine numbers. **A pin on the
 * cause cannot tell you the effect is gone.**
 *
 * ⚠⚠ -56's construction is what this file uses now: **assert what only the FIX
 * can produce.** A `Drawing.patternUnitScale` that is not 1, and a resolved
 * `ANSI31` at 0.125, cannot exist in the broken state — there was no such
 * property and no such conversion. So these assertions were unwritable before
 * the fix and cannot be satisfied by a return to it.
 *
 * ⚠ The ruling, 2026-09-11: a STORED drawing property computed from the unit
 * once, `ltscale`'s mirror — not derived at render, which would have made a
 * drafter changing their readout change their geometry, against spec §3.1.
 */
describe("⛔⛔ the shipped library is converted into the drawing's space", () => {
  it("⛔ an imperial template's drawing carries a non-unit multiplier", () => {
    const imperial = SHIPPED_TEMPLATES.find((t) => t.units.baseUnit === "inches");
    expect(imperial, "no imperial template to check, so this proves nothing").toBeDefined();
    const d = buildShippedTemplate(imperial!);
    expect(
      d.patternUnitScale,
      "an imperial template's drawing has no pattern multiplier, so every hatch " +
        "on it is 25.4x too coarse — this is the defect itself",
    ).toBeCloseTo(1 / 25.4, 12);
  });

  it("⚠ and a metric template's is exactly 1, because the table is already metric", () => {
    const metric = SHIPPED_TEMPLATES.find((t) => t.units.baseUnit === "millimeters");
    expect(metric, "no metric template to check").toBeDefined();
    expect(buildShippedTemplate(metric!).patternUnitScale).toBe(1);
  });

  /**
   * ⛔ **THE OBSERVABLE CONSEQUENCE, which is the one a drafter would report.**
   * Resolved through an inch drawing's multiplier, `ANSI31` must come back at
   * the reference application's own 0.125.
   */
  it("⛔ ANSI31 resolves to the reference application's 0.125 on an inch drawing", () => {
    const d = new Drawing("d1", "D");
    d.patternUnitScale = patternUnitScaleFor("inches");
    const r = resolvePattern("ANSI31", { libraryScale: d.patternUnitScale })!;
    expect(r.lines[0]!.deltaY, "the library is still arriving in millimetres").toBeCloseTo(
      0.125,
      9,
    );
  });

  it("⚠ the multiplier is DERIVED from the unit, never written per pattern", () => {
    expect(patternUnitScaleFor("millimeters")).toBe(1);
    expect(patternUnitScaleFor("inches")).toBeCloseTo(1 / 25.4, 12);
    // ⚠ `unitless` has no conversion to be had, and leaving the numbers alone is
    // the honest answer rather than guessing at one.
    expect(patternUnitScaleFor("unitless")).toBe(1);
  });

  /**
   * ⚠ The guard on the ruling's load-bearing clause: **no pattern may carry a unit of
   * its own.** A tenth pattern must not be able to disagree with the nine about
   * what an inch is, which is only true while the factor lives on the drawing.
   */
  it("⚠ no pattern in the table carries a unit or a scale of its own", () => {
    for (const p of STANDARD_PATTERNS) {
      const keys = Object.keys(p).sort();
      expect(
        keys,
        `${p.name} has grown a field beyond name/description/lines — if it is a ` +
          "unit or a scale, the factor has stopped being derived and a tenth " +
          "pattern can now disagree with the nine",
      ).toEqual(["description", "lines", "name"]);
    }
  });

  /**
   * ⛔ A zero or absent multiplier makes every hatch a single stripe, which reads
   * as a rendering fault rather than a bad value — `ltscale`'s guard, and the
   * same `!(scale > 0)` form so NaN is refused too.
   */
  it("⛔ refuses a non-positive or NaN multiplier rather than drawing stripes", () => {
    const d = new Drawing("d1", "D");
    d.patternUnitScale = 0.5;
    for (const bad of [0, -1, NaN]) {
      d.patternUnitScale = bad;
      expect(d.patternUnitScale, `${bad} was accepted as a pattern multiplier`).toBe(0.5);
    }
  });
});

/**
 * ⚠⚠ **THE TWO TABLES ARE AUTHORED IN OPPOSITE UNITS, AND THAT IS DELIBERATE.**
 * `STANDARD_LINETYPES` is inch-flavoured — `Dashed` is a half-INCH dash —
 * compensated by LTSCALE. `STANDARD_PATTERNS` is millimetre-flavoured,
 * compensated by `patternUnitScale`. **The asymmetry was put to the owner explicitly,
 * with the option to re-author the hatch table in inches to remove it, and the
 * choice was to follow the linetype precedent instead.**
 *
 * ⛔ So do not "fix" one table to match the other: each is correct through its
 * own compensation, and changing one without the other is how a 25.4x returns.
 */
describe("⚠ the two tables' opposite units are a decision, not a drift", () => {
  it("⚠ the hatch table is millimetre-flavoured", () => {
    // 1/8", 3/8" and 1/16" as millimetres.
    expect(patternByName("ANSI31")!.lines[0]!.deltaY).toBe(3.175);
    expect(patternByName("STEEL")!.lines[1]!.origin.y).toBe(1.5875);
  });

  it("⚠ and the linetype table is inch-flavoured", () => {
    const dashed = STANDARD_LINETYPES.find((l) => l.name === "Dashed")!;
    expect(dashed.pattern[0], "half an inch, not half a millimetre").toBe(0.5);
  });

  it("⚠ the default unit is still inches, which is what makes both need a factor", () => {
    expect(DEFAULT_UNITS.baseUnit).toBe("inches");
  });
});
