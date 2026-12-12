import { describe, expect, it } from "vitest";
import { PAPER_SIZES, paperSizeIn } from "./layout";
import type { BaseUnit } from "../units/units";

/**
 * ⛔⛔ **CHOOSING A4 ON AN INCH DRAWING MADE A SHEET TWENTY-FIVE FEET WIDE.**
 *
 * `PAPER_SIZES` holds the ARCH and ANSI series in INCHES and the ISO series in
 * MILLIMETRES — deliberately, since that is how each standard defines itself —
 * while a `PaperSize` means *the drawing's own units*. Nothing converted between
 * the two. So `ISO_A4` on an inch drawing became a page **297 inches** across
 * with the drawing a speck in the middle of it, and `ANSI-A` on a millimetre
 * drawing became one **11 mm** wide. The plot dialog reported *"1:1, actual
 * size"* over both.
 *
 * ⚠⚠ Found by DRIVING: choosing A4 — the world's most common paper — in the
 * PLOT dialog on an inch drawing, and reading the header. No test could have
 * seen it, because every fixture in the suite paired a paper with matching
 * units, exactly as the shipped templates do on purpose. **The pairing was the
 * thing holding it up, and nothing enforced the pairing.**
 *
 * ⚠ It reached three surfaces, not one: the PLOT dialog, PLOT SET's batch path,
 * and `LAYOUT`/`PAGESETUP` creating a sheet. Two more places COMPARED a sheet
 * against the raw stock to name it, and matched only where the units happened
 * to agree.
 */

const MM_PER_INCH = 25.4;

describe("⚠⚠ a stock paper size, in the drawing's own units", () => {
  it("the table is not empty and holds both families — the control", () => {
    // Without this, a table that failed to load would make every case vacuous.
    const units = new Set(Object.values(PAPER_SIZES).map((s) => s.unit));
    expect(Object.keys(PAPER_SIZES).length).toBeGreaterThan(8);
    expect([...units].sort()).toEqual(["inches", "millimeters"]);
  });

  /**
   * ⚠ Restated by hand — 210 mm is 210/25.4 inches — rather than by calling the
   * function under test with its own constants. An expectation computed the way
   * the code computes it proves only that the code agrees with itself.
   */
  it("⛔ A4 on an INCH drawing is 8.27 x 11.69 in, not 297 x 210", () => {
    const a4 = paperSizeIn(PAPER_SIZES.ISO_A4!, "inches");
    expect(a4.width).toBeCloseTo(297 / MM_PER_INCH, 9);
    expect(a4.height).toBeCloseTo(210 / MM_PER_INCH, 9);
    // The defect, pinned by its own number: nothing here is 297 anything.
    expect(a4.width).toBeLessThan(20);
  });

  it("⛔ ANSI-A on a MILLIMETRE drawing is 279 x 216 mm, not 11 x 8.5", () => {
    const a = paperSizeIn(PAPER_SIZES["ANSI-A"]!, "millimeters");
    expect(a.width).toBeCloseTo(11 * MM_PER_INCH, 9);
    expect(a.height).toBeCloseTo(8.5 * MM_PER_INCH, 9);
    expect(a.width).toBeGreaterThan(100);
  });

  it("⚠ a paper already in the drawing's units is unchanged", () => {
    const d = paperSizeIn(PAPER_SIZES["ARCH-D"]!, "inches");
    expect(d).toEqual({ width: 36, height: 24 });
  });

  /**
   * ⚠⚠ `unitless` is the one case with no honest conversion — `unitScaleFactor`
   * returns null — so the stock's own numbers are taken. That is what a
   * unitless drawing means by them, and it is a DECISION rather than a
   * fallthrough, so it is pinned here.
   */
  it("⚠ a unitless drawing takes the stock's numbers unchanged", () => {
    expect(paperSizeIn(PAPER_SIZES.ISO_A4!, "unitless")).toEqual({ width: 297, height: 210 });
  });

  it("⚠ feet and metres work too — the table is not the only unit system", () => {
    expect(paperSizeIn(PAPER_SIZES["ARCH-D"]!, "feet").width).toBeCloseTo(3, 9);
    expect(paperSizeIn(PAPER_SIZES.ISO_A1!, "meters").width).toBeCloseTo(0.841, 9);
  });

  /**
   * ⛔⛔ **THE PROPERTY, which is what would have caught this without anybody
   * thinking of A4.** Every sheet a drafter can choose has to be a plausible
   * piece of paper in whatever units their drawing is in. The defect made one
   * 297 inches — twenty-five feet — and another 11 millimetres, and both fall
   * outside a range so generous it cannot be accused of being tuned: nothing
   * anyone plots is under two inches or over twelve feet on a side.
   */
  it.each(["inches", "millimeters", "feet", "meters"] as const)(
    "⛔⛔ every stock is a plausible sheet in %s",
    (unit: BaseUnit) => {
      const inchesPer: Record<string, number> = { inches: 1, millimeters: 1 / 25.4, feet: 12, meters: 39.3701 };
      const absurd: string[] = [];
      for (const [name, stock] of Object.entries(PAPER_SIZES)) {
        const { width, height } = paperSizeIn(stock, unit);
        const wIn = width * inchesPer[unit]!;
        const hIn = height * inchesPer[unit]!;
        if (wIn < 2 || hIn < 2 || wIn > 144 || hIn > 144) {
          absurd.push(`${name} → ${width.toFixed(2)} × ${height.toFixed(2)} ${unit}`);
        }
      }
      expect(absurd, `these are not sheets of paper:\n  ${absurd.join("\n  ")}`).toEqual([]);
    },
  );
});
