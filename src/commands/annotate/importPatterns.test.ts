import { describe, expect, it } from "vitest";
import { importPatterns } from "./importPatterns";

/**
 * Reading a `.pat` file into a drawing's own pattern table.
 *
 * ⛔⛔ **THE UNIT IS A PARAMETER BECAUSE IT CANNOT BE INFERRED.** `acad.pat` is
 * authored in inches and `acadiso.pat` in millimetres, and nothing inside either
 * file says which — the reference application decides from which file it loaded.
 * Guessing here is how the shipped library came to be 25.4x wrong on an inch
 * drawing, which is pinned in `patternUnits.test.ts`.
 */
const ANSI31_INCHES = "*ANSI31, ANSI Iron, Brick, Stone masonry\n45, 0, 0, 0, 0.125";

const go = (
  text: string,
  over: Partial<Parameters<typeof importPatterns>[1]> = {},
) => importPatterns(text, { fileUnit: "inches", drawingUnit: "inches", existing: [], ...over });

describe("⛔ every LENGTH converts and the angle does not", () => {
  it("⛔ an inch file into an inch drawing is unchanged", () => {
    const { added } = go(ANSI31_INCHES);
    expect(added[0]!.lines[0]).toMatchObject({ angle: 45, deltaY: 0.125 });
  });

  it("⛔ an inch file into a millimetre drawing scales by 25.4", () => {
    const { added } = go(ANSI31_INCHES, { drawingUnit: "millimeters" });
    expect(added[0]!.lines[0]!.deltaY).toBeCloseTo(3.175, 9);
    expect(
      added[0]!.lines[0]!.angle,
      "the ANGLE was scaled — a unit change is a similarity transform, it moves " +
        "distances and leaves directions alone",
    ).toBe(45);
  });

  it("⛔ a millimetre file into an inch drawing scales the other way", () => {
    const { added } = go("*X, d\n0, 0, 0, 0, 3.175", { fileUnit: "millimeters" });
    expect(added[0]!.lines[0]!.deltaY).toBeCloseTo(0.125, 9);
  });

  /** ⛔ Origin, deltaX and every DASH are lengths too, and all were easy to miss. */
  it("⛔ the origin, the per-line shift and the dashes all convert", () => {
    const { added } = go("*X, d\n0, 1, 2, 4, 8, 16, -0.5", { drawingUnit: "millimeters" });
    const f = added[0]!.lines[0]!;
    expect(f.origin).toEqual({ x: 25.4, y: 50.8 });
    expect(f.deltaX).toBeCloseTo(101.6, 9);
    expect(f.deltaY).toBeCloseTo(203.2, 9);
    expect(f.dashes.map((d) => +d.toFixed(4))).toEqual([406.4, -12.7]);
  });

  /** ⚠ `unitless` has no conversion, and leaving the numbers alone is honest. */
  it("⚠ a unitless drawing takes the author's numbers unchanged", () => {
    const { added } = go(ANSI31_INCHES, { drawingUnit: "unitless" });
    expect(added[0]!.lines[0]!.deltaY).toBe(0.125);
  });
});

describe("⛔ a name the drawing already carries is KEPT, not replaced", () => {
  /**
   * ⛔⛔ **The ruling: the drawing's own copy is what was drawn.** An import
   * must not silently redefine a pattern already in use — a wall hatched
   * yesterday cannot change because someone loaded a newer `office.pat` today.
   */
  it("⛔ reports the collision and adds nothing for it", () => {
    const r = go(ANSI31_INCHES, { existing: ["ANSI31"] });
    expect(r.added, "an import overwrote a definition the drawing was already using").toEqual([]);
    expect(r.kept, "the collision happened silently").toEqual(["ANSI31"]);
  });

  it("⚠ matched case-insensitively, as every pattern name is", () => {
    expect(go(ANSI31_INCHES, { existing: ["ansi31"] }).kept).toEqual(["ANSI31"]);
    expect(go(ANSI31_INCHES, { existing: ["  ANSI31 "] }).kept).toEqual(["ANSI31"]);
  });

  it("⚠ and a file defining one name twice keeps only the first", () => {
    const r = go("*X, first\n0,0,0,0,1\n*X, second\n0,0,0,0,2");
    expect(r.added.map((p) => p.description)).toEqual(["first"]);
    expect(r.issues.map((i) => i.reason)).toEqual(["duplicate-name"]);
  });

  it("⚠ the others in the file still land", () => {
    const r = go("*A, a\n0,0,0,0,1\n*B, b\n0,0,0,0,2", { existing: ["A"] });
    expect(r.added.map((p) => p.name)).toEqual(["B"]);
    expect(r.kept).toEqual(["A"]);
  });
});

describe("⚠ the parser's complaints come through untouched", () => {
  it("⚠ a bad line is reported with its number and the good patterns survive", () => {
    const r = go("*GOOD, g\n0,0,0,0,1\n*BAD, b\n0,0,0,0,zero");
    expect(r.added.map((p) => p.name)).toEqual(["GOOD"]);
    expect(r.issues.map((i) => [i.line, i.reason])).toEqual([
      [4, "not-a-number"],
      [3, "no-families"],
    ]);
  });

  /**
   * ⚠⚠ The magic as ESCAPES. `noNulBytes.test.ts` forbids a literal NUL in
   * source, and **a literal NUL renders as a SPACE** — so the fixture looks like
   * harmless padding, which is why I wrote one here after having already been
   * caught by exactly this in `patParse.test.ts` two hours earlier.
   */
  it("⚠ a GIMP GPAT binary adds nothing and says why", () => {
    const r = go("\u0000\u0000\u0000\u0004GPAT\u0000\u0001");
    expect(r.added).toEqual([]);
    expect(r.issues.length).toBeGreaterThan(0);
  });

  /** ⚠ An empty file is not an error; it is a file with no patterns in it. */
  it("⚠ an empty file imports nothing and complains about nothing", () => {
    expect(go("")).toEqual({ added: [], kept: [], issues: [] });
  });
});
