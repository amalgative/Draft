import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import type { DrawingPattern } from "../engine/hatch/pattern";
import { deserialize, serialize } from "./amdr";

/**
 * §7.6's file-supplied hatch pattern definitions, through `.amdr`.
 *
 * ⛔⛔ **WHY THEY ARE PERSISTED AT ALL.** A hatch stores only `patternName`. So
 * importing `office.pat`, hatching a wall with `AR-B816`, saving and reopening
 * would leave Draft having never heard of the name — falling through to a solid
 * black blob. That is the 66.6%-of-329-hatches defect `hatchPatternLoss.ts`
 * records, **reintroduced through a new door and worse than the original**,
 * because the drafter chose the pattern inside Draft and watched it work.
 *
 * ⚠ The ruling, and the shape this file is built on: the definition travels
 * with the drawing for any pattern a hatch in it uses, the drawing's own copy
 * wins for rendering because it is what was drawn, and a difference from the
 * user library is REPORTED rather than merged.
 */
const fam = (angle: number, deltaY: number, dashes: number[] = []) => ({
  angle,
  origin: { x: 0, y: 0 },
  deltaX: 0,
  deltaY,
  dashes,
});

const AR_B816: DrawingPattern = {
  name: "AR-B816",
  description: "8x16 block elevation",
  lines: [fam(0, 8, [16, -0.375]), fam(90, 16)],
};

const withPatterns = (defs: DrawingPattern[]): Drawing => {
  const d = new Drawing("d1", "Drawing1");
  d.setPatternDefinitions(defs);
  return d;
};

/** A fresh round trip, through JSON so nothing survives by object identity. */
const trip = (d: Drawing): Drawing =>
  deserialize(JSON.parse(JSON.stringify(serialize(d))) as Record<string, unknown>, "d2").drawing;

describe("⛔ a drawing's pattern definitions survive a save and reopen", () => {
  /**
   * ⛔⛔ **ASSERTED AGAINST AN EXPLICIT SHAPE, NOT WRITER-AGAINST-READER.** A
   * round trip compared to itself cannot see a field the WRITER drops — it
   * vanishes from both sides and the test agrees with itself. So this names the
   * wire shape outright.
   */
  it("⛔ the serialised form names every field, so a dropped one is visible", () => {
    const dto = JSON.parse(JSON.stringify(serialize(withPatterns([AR_B816])))) as {
      patterns?: unknown;
    };
    expect(dto.patterns).toEqual([
      {
        name: "AR-B816",
        description: "8x16 block elevation",
        families: [
          { angle: 0, originX: 0, originY: 0, deltaX: 0, deltaY: 8, dashes: [16, -0.375] },
          { angle: 90, originX: 0, originY: 0, deltaX: 0, deltaY: 16, dashes: [] },
        ],
      },
    ]);
  });

  it("⛔ and come back identical", () => {
    expect(trip(withPatterns([AR_B816])).patternDefinitions()).toEqual([AR_B816]);
  });

  it("⚠ resolve case-insensitively, as every pattern name does", () => {
    const back = trip(withPatterns([AR_B816]));
    expect(back.patternDefinition("ar-b816")).toEqual(AR_B816);
    expect(back.patternDefinition("  AR-B816  ")).toEqual(AR_B816);
    expect(back.patternDefinition("AR-B817")).toBeUndefined();
  });

  /**
   * ⚠ The shipped library is deliberately NOT consulted: a caller decides which
   * wins, because the ruling is that the drawing's own copy does. A lookup
   * that folded the two together would make that unexpressible.
   */
  it("⚠ do NOT answer for shipped patterns — that is the caller's decision", () => {
    expect(withPatterns([]).patternDefinition("ANSI31")).toBeUndefined();
  });
});

describe("⛔ a file written before this existed still opens", () => {
  it("⛔ a DTO with no `patterns` key loads with none, not an error", () => {
    const dto = JSON.parse(JSON.stringify(serialize(new Drawing("d1", "Drawing1")))) as Record<
      string,
      unknown
    >;
    expect(
      "patterns" in dto,
      "a drawing with no definitions writes the key anyway, so every existing " +
        "`.amdr` grows a field it does not need",
    ).toBe(false);
    expect(deserialize(dto, "d2").drawing.patternDefinitions()).toEqual([]);
  });
});

describe("⛔ one bad row costs one row", () => {
  const brokenAt = (edit: (dto: Record<string, any>) => void) => {
    const dto = JSON.parse(JSON.stringify(serialize(withPatterns([AR_B816, {
      name: "AR-CONC",
      description: "concrete",
      lines: [fam(45, 3)],
    }])))) as Record<string, any>;
    edit(dto);
    return deserialize(dto, "d2").drawing;
  };

  it("⛔ a malformed row is dropped and the others survive", () => {
    const back = brokenAt((dto) => {
      dto.patterns[0] = { name: 42, families: "not an array" };
    });
    expect(back.patternDefinitions().map((p) => p.name)).toEqual(["AR-CONC"]);
  });

  it("⛔ a row that is not an object at all does not take the drawing down", () => {
    expect(brokenAt((dto) => (dto.patterns[0] = null)).patternDefinitions()).toHaveLength(1);
    expect(brokenAt((dto) => (dto.patterns = "patterns")).patternDefinitions()).toHaveLength(0);
  });

  /**
   * ⛔ **ZERO SPACING DROPS THE FAMILY, NOT THE PATTERN.** `deltaY: 0` is a
   * number, so zod cannot tell it from a good one without a refinement — and a
   * refinement would discard a whole definition over one bad family. The rest of
   * the pattern is still worth having.
   */
  it("⛔ a zero-spacing family is dropped, and its pattern is kept", () => {
    const back = brokenAt((dto) => {
      dto.patterns[0].families[0].deltaY = 0;
    });
    const p = back.patternDefinition("AR-B816")!;
    expect(p, "the whole pattern was discarded over one family").toBeDefined();
    expect(p.lines.map((f) => f.deltaY), "the zero-spacing family survived").toEqual([16]);
  });
});

/**
 * ⛔⛔ **`adoptFrom` IS THE SEAM THAT HAS LOST A TABLE BEFORE** — it once
 * dropped far more than the author tag on OPEN. A value that survives
 * `deserialize` and is dropped here is a value nobody can find the bug in,
 * because both sides of a round trip agree.
 */
describe("⛔⛔ adoptFrom carries the definitions", () => {
  it("⛔ OPEN into an existing document keeps them", () => {
    const target = new Drawing("d0", "Target");
    target.adoptFrom(withPatterns([AR_B816]));
    expect(
      target.patternDefinitions(),
      "OPEN lost the pattern definitions — every hatch using one becomes a solid blob",
    ).toEqual([AR_B816]);
  });

  it("⚠ and REPLACES rather than merging, so a reopen cannot accumulate", () => {
    const target = withPatterns([AR_B816]);
    target.adoptFrom(withPatterns([{ name: "AR-CONC", description: "c", lines: [fam(45, 3)] }]));
    expect(target.patternDefinitions().map((p) => p.name)).toEqual(["AR-CONC"]);
  });
});

describe("⚠ first wins when a name is defined twice", () => {
  it("⚠ keeps the FIRST, because a file redefining a name is reporting a problem", () => {
    const d = withPatterns([
      AR_B816,
      { name: "ar-b816", description: "a second one", lines: [fam(45, 3)] },
    ]);
    expect(d.patternDefinitions()).toHaveLength(1);
    expect(
      d.patternDefinition("AR-B816")!.description,
      "the later definition silently replaced the first",
    ).toBe("8x16 block elevation");
  });
});

/**
 * ⛔ **A PIN LIVED HERE AND IT FIRED, WHICH IS THE POINT OF A PIN.**
 *
 * My own test found that `patterns: "patterns"` threw the whole document away
 * with every ROW schema catching correctly — `lenientRows` makes each row
 * survivable and does nothing for a field that is not an ARRAY — and that none
 * of the other sixteen `lenientRows` fields carried a `.catch()`. The lesson was
 * already written above `units` and had been applied to `units` alone.
 *
 * ⚠⚠ **Two corrections came back within the hour and both were right.** My list
 * was nine when it is ELEVEN — `nodes` and `wires` are lenient tables too, easy
 * to miss because a drawing with no graph never serialises them and *absent* is
 * survivable; I had enumerated what my fixture happened to produce and called it
 * the population. And my `.catch(undefined)` was only half the fix: **it turns a
 * loud failure into a silent one**, and §13.1's other half is that every drop is
 * REPORTED.
 *
 * ⛔ `amdrLenientSweep.test.ts` is the guard now, covering all twelve with the
 * construction that makes a pin unnecessary: **a damaged table must be NAMED in
 * the dropped report.** That cannot be written against the broken behaviour at
 * all — there is no report to be named in until the fix exists — so it can never
 * be satisfied by the bug, and it refuses the half-fix that a pin on "survives"
 * would have called done.
 */
