import { describe, expect, it } from "vitest";
import { resolvePattern, type PatternLookup } from "./resolve";
import { patternByName, type DrawingPattern } from "./pattern";

/**
 * Which definition a hatch renders through, and in which unit space.
 *
 * ⛔⛔ **THIS IS THE WIRING, AND IT WAS MISSING.** The parser landed, the
 * per-drawing table landed, and **nothing read the table at render** — so an
 * imported pattern could be saved, reopened, and still drawn as a solid black
 * blob, with every test green. Testing the ingredients is not testing the
 * wiring.
 */
const fam = (angle: number, deltaY: number) => ({
  angle,
  origin: { x: 0, y: 0 },
  deltaX: 0,
  deltaY,
  dashes: [],
});

/**
 * The options `resolvePattern` takes, with a drawing that carries `defs`.
 *
 * ⚠ `libraryScale: 1` here means "the library's own millimetres", which is what
 * these cases are about. The scaling itself is covered separately below.
 */
const host = (defs: DrawingPattern[]) => ({
  own: ((n: string) => defs.find((d) => d.name.trim().toLowerCase() === n.trim().toLowerCase())) as
    PatternLookup,
  libraryScale: 1,
});
const libraryOnly = { libraryScale: 1 };

const OFFICE: DrawingPattern = {
  name: "AR-B816",
  description: "8x16 block elevation",
  lines: [fam(0, 8), fam(90, 16)],
};

describe("⛔ a hatch resolves to the drawing's own definition first", () => {
  it("⛔ finds a pattern only the drawing defines", () => {
    const r = resolvePattern("AR-B816", host([OFFICE]));
    expect(r, "an imported pattern resolves to nothing, so it renders SOLID").toBeDefined();
    expect(r!.lines).toEqual(OFFICE.lines);
  });

  /**
   * ⛔⛔ **THE DRAWING'S COPY WINS — the ruling, and this is where it lives.**
   * It is what was drawn. A difference from the library is reported at import,
   * never merged and never resolved differently at render.
   */
  it("⛔ overrides a SHIPPED name of the same spelling", () => {
    const shadow: DrawingPattern = { name: "ANSI31", description: "theirs", lines: [fam(0, 99)] };
    const r = resolvePattern("ANSI31", host([shadow]))!;
    expect(r.source, "the shipped library won over the drawing's own copy").toBe("drawing");
    expect(r.lines).toEqual(shadow.lines);
    expect(
      patternByName("ANSI31")!.lines[0]!.deltaY,
      "the fixture no longer differs from the shipped pattern, so it proves nothing",
    ).not.toBe(99);
  });

  it("⚠ falls through to the library when the drawing defines nothing", () => {
    const r = resolvePattern("ANSI31", host([]))!;
    expect(r.source).toBe("library");
    expect(r.lines).toEqual(patternByName("ANSI31")!.lines);
  });

  it("⚠ and resolves against the library alone with no host at all", () => {
    expect(resolvePattern("ANSI31", libraryOnly)!.source).toBe("library");
  });

  it("⚠ matches case-insensitively on both routes, as every pattern name does", () => {
    expect(resolvePattern("ar-b816", host([OFFICE]))!.source).toBe("drawing");
    expect(resolvePattern("ansi31", host([]))!.source).toBe("library");
  });
});

/**
 * ⛔ **THE `source` TAG IS THE FEATURE, NOT BOOKKEEPING.** The drawing's numbers
 * are in the drawing's units and the library's are in millimetres. A caller that
 * cannot tell them apart is the 25.4x defect waiting to be rebuilt.
 */
describe("⛔ the unit space is reported, not guessed", () => {
  it("⛔ says `drawing` for a file-supplied definition and `library` for a shipped one", () => {
    expect(resolvePattern("AR-B816", host([OFFICE]))!.source).toBe("drawing");
    expect(resolvePattern("STEEL", host([OFFICE]))!.source).toBe("library");
  });

  it("⚠ every shipped pattern reports `library`, so the tag cannot be ignored", () => {
    for (const name of ["ANSI31", "ANSI32", "ANSI37", "NET", "DOTS", "STEEL", "PLASTI"]) {
      expect(resolvePattern(name, libraryOnly)!.source, `${name} misreports its unit space`).toBe("library");
    }
  });
});

describe("⛔ an unknown name resolves to NOTHING, so the caller still fills solid", () => {
  it("⛔ returns undefined rather than an empty pattern", () => {
    expect(
      resolvePattern("NoSuchPattern", host([OFFICE])),
      "an empty pattern would draw NOTHING where the solid branch draws a fill, " +
        "and a blank region reads as 'no hatch here' — a different drawing",
    ).toBeUndefined();
  });

  /**
   * ⚠ `SOLID` is FOUND, with no families. Callers test `!pattern ||
   * !pattern.lines.length` and both cases take the same branch on purpose — so
   * this must not start returning undefined for it, which would work today and
   * break the moment a caller distinguishes them.
   */
  it("⚠ SOLID resolves, carrying no families", () => {
    const r = resolvePattern("SOLID", libraryOnly)!;
    expect(r.lines).toEqual([]);
    expect(r.source).toBe("library");
  });

  /** ⚠ A drawing pattern whose families were all dropped behaves the same way. */
  it("⚠ a drawing pattern left with no families resolves and renders solid", () => {
    const empty: DrawingPattern = { name: "GUTTED", description: "", lines: [] };
    const r = resolvePattern("GUTTED", host([empty]))!;
    expect(r.source).toBe("drawing");
    expect(r.lines).toEqual([]);
  });
});

/**
 * ⛔⛔⛔ **THE 25.4x, FIXED WHERE IT CANNOT BE FORGOTTEN.**
 *
 * The shipped table is authored in MILLIMETRES and coordinates are unit-agnostic,
 * so `ANSI31`'s `3.175` drew 3.175 INCHES on an inch drawing — 25.4x the reference
 * application's spacing, on every hatch in every one of the real files, plus every new
 * hatch on a default drawing.
 *
 * ⚠⚠ **Applied HERE rather than at each render surface, and `libraryScale` is
 * REQUIRED.** Three surfaces asked the library and applied nothing; a default of
 * 1 would be that defect silently at whichever site forgot. With no default,
 * `tsc` named all four callers when the parameter arrived — which is how this
 * change was made at all.
 *
 * ⚠ The ruling, 2026-09-11: the multiplier is a STORED drawing property
 * computed from the unit once, `ltscale`'s mirror — not derived at render, which
 * would have made a drafter's readout change their geometry.
 */
describe("⛔⛔⛔ the library is scaled into the drawing's space", () => {
  /**
   * An inch drawing: 1/25.4. `ANSI31` must come back at the reference
   * application's 0.125.
   */
  const INCHES = 1 / 25.4;

  it("⛔ ANSI31 on an inch drawing resolves to 0.125, not 3.175", () => {
    const r = resolvePattern("ANSI31", { libraryScale: INCHES })!;
    expect(
      r.lines[0]!.deltaY,
      "the library is still being handed out in millimetres — this is the 25.4x",
    ).toBeCloseTo(0.125, 9);
  });

  it("⛔ every LENGTH scales and the angle does not", () => {
    const steel = resolvePattern("STEEL", { libraryScale: INCHES })!;
    expect(steel.lines[1]!.origin.y, "the family OFFSET was left in millimetres").toBeCloseTo(
      1.5875 / 25.4,
      9,
    );
    expect(
      steel.lines[0]!.angle,
      "the ANGLE was scaled — a unit change is a similarity transform, it moves " +
        "distances and leaves directions alone",
    ).toBe(45);
  });

  it("⛔ and the DASHES scale, which is a separate array and was easy to miss", () => {
    const dots = resolvePattern("DOTS", { libraryScale: INCHES })!;
    // ⚠ 1.5875, not 3.175, since 2026-09-19: DOTS was twice the reference application's
    // spacing. The number is incidental here — what is asserted is that the array came
    // back through the unit conversion at all.
    expect(dots.lines[0]!.dashes.map((d) => +(d * 25.4).toFixed(4))).toEqual([0, -1.5875]);
  });

  /**
   * ⚠⚠ **`deltaX` IS A LENGTH TOO, and nothing asserted that it scales** — for
   * the plain reason that until DOTS gained a stagger, the only non-zero one in
   * the library was `CMU_SOLIDER_STACKED_C`'s, whose own docblock records that
   * it is exactly one dash period and therefore renders identically to zero. A
   * `deltaX` left in millimetres on an inch drawing puts every other row of dots
   * 25.4 times too far along its own line.
   */
  it("⛔ and the per-line SHIFT scales, which nothing watched until DOTS had one", () => {
    const dots = resolvePattern("DOTS", { libraryScale: INCHES })!;
    expect(dots.lines[0]!.deltaX * 25.4).toBeCloseTo(0.79375, 9);
  });

  /**
   * ⛔⛔ **A DRAWING-SUPPLIED PATTERN IS NOT SCALED, and this is the assertion
   * that keeps the two unit spaces apart.** Those numbers came out of a file
   * that stated them in the drawing's own units. Scaling them too would be the
   * same defect with the sign reversed.
   */
  it("⛔ a pattern the DRAWING carries is left exactly alone", () => {
    const own: DrawingPattern = {
      name: "AR-B816",
      description: "",
      lines: [fam(0, 8), fam(90, 16)],
    };
    const r = resolvePattern("AR-B816", { own: host([own]).own, libraryScale: INCHES })!;
    expect(
      r.lines,
      "a file-supplied definition was scaled by the LIBRARY's multiplier — it is " +
        "already in the drawing's space",
    ).toEqual(own.lines);
  });

  /** ⚠ A scale of 1 must return the array untouched, not a copy of equal values. */
  it("⚠ libraryScale 1 is a no-op, by identity", () => {
    const r = resolvePattern("ANSI31", libraryOnly)!;
    expect(r.lines).toBe(patternByName("ANSI31")!.lines);
  });

  /** ⚠ Vacuity: the fixture must actually differ from 1, or nothing is proved. */
  it("⚠ the inch factor is not 1, so these cases discriminate", () => {
    expect(Math.abs(INCHES - 1)).toBeGreaterThan(0.9);
  });
});
