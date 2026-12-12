import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { hatchPatternsDraftLacks, hatchesLackingPattern } from "./hatchPatternLoss";
import { importDxf } from "./dxfImport";
import { generateLines, patternByName } from "../engine/hatch/pattern";
import { makeHatchFields } from "../engine/scene/hatch";
import { DEFAULT_APPEARANCE, type Entity } from "../engine/scene/entity";
import type { BlockDefinition } from "../engine/scene/block";
import { corpusPath, withPrivate } from "../testing/privateFixtures";

/**
 * ⚠⚠ **219 OF 329 HATCHES IN THE FIVE REAL DRAWINGS PRINTED AS A SOLID BLACK
 * BLOB, and nothing said so.**
 *
 * Draft knew six patterns. Those drawings use `STEEL` (201), `PLASTI` (16) and
 * `CMU_SOLIDER_STACKED_C` (2), and an unknown name falls through to a solid fill
 * in `hatchRenderer.ts` and `plotGeometry.ts` — the better of the two wrong
 * answers, and still wrong on **66.6%** of their hatches. `Amalagtive_template.dxf`
 * was the worst proportionally at 9 of 13, so every drawing started from it inherited
 * it.
 *
 * ## ⚠ Two claims, and the counter can only make one of them
 *
 * ```
 * the NAME is known    -> the counter falls.        219 -> 2
 * the pattern DRAWS    -> the counter cannot see it at all
 * ```
 *
 * ⚠⚠ **A pattern added with `lines: []` would satisfy the counter and still fill
 * solid** — that is precisely `SOLID`'s shape, and the renderer's branch is
 * `!pattern || !pattern.lines.length`. So "the count went to 2" is necessary and
 * not sufficient, and the second describe below is the half that would catch a
 * definition that is present but empty or degenerate.
 */

let n = 0;
const id = (): string => `h${++n}`;

const hatch = (patternName: string): Entity =>
  ({
    id: id(),
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeHatchFields([], [[{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }]], {
      patternName,
    }),
  }) as Entity;

const block = (entities: Entity[]): BlockDefinition =>
  ({ id: "B", name: "B", basePoint: { x: 0, y: 0 }, entities }) as unknown as BlockDefinition;

describe("⚠ which hatches carry a pattern Draft cannot draw", () => {
  it("counts an unknown name and leaves a known one alone", () => {
    const found = hatchPatternsDraftLacks([hatch("ANSI31"), hatch("NOSUCHPATTERN")], []);
    expect([...found.entries()]).toEqual([["NOSUCHPATTERN", 1]]);
    expect(hatchesLackingPattern(found)).toBe(1);
  });

  it("⚠⚠ does NOT count SOLID, which is meant to fill solid", () => {
    /**
     * The trap, and it is worth 12 hatches on the real corpus. `SOLID` is IN the
     * table with `lines: []` on purpose, and the renderer's test is
     * `!pattern || !pattern.lines.length` — **so a deliberate solid fill takes
     * the same branch as a missing pattern.** Counting by that branch instead of
     * by the lookup reported 231 of 329 rather than 219.
     */
    const found = hatchPatternsDraftLacks([hatch("SOLID"), hatch("solid")], []);
    expect([...found.entries()]).toEqual([]);
  });

  it("⚠⚠ reaches inside BLOCKS, where most of them live", () => {
    // 87 of the 96 in `6200-004 GUEST ROOM` are inside blocks. A walk over
    // top-level entities alone reports 9 — top-level entities are not the drawing.
    const found = hatchPatternsDraftLacks([], [block([hatch("NOSUCHPATTERN"), hatch("ANSI31")])]);
    expect([...found.entries()]).toEqual([["NOSUCHPATTERN", 1]]);
  });

  it("⚠ and onto SHEETS, which no real drawing here exercises", () => {
    // ⚠ Zero of the five drawings put a hatch on a layout, so this case is
    // covered by nothing but this test — a silence in the corpus rather than a
    // property of the format.
    const found = hatchPatternsDraftLacks([], [], [{ entities: [hatch("NOSUCHPATTERN")] }]);
    expect([...found.entries()]).toEqual([["NOSUCHPATTERN", 1]]);
  });

  it("counts each name separately, and tallies repeats", () => {
    const found = hatchPatternsDraftLacks([hatch("A"), hatch("A"), hatch("B")], []);
    expect(found.get("A")).toBe(2);
    expect(found.get("B")).toBe(1);
  });
});

describe("⚠⚠ STEEL and PLASTI — known AND actually drawing", () => {
  /**
   * ⚠ Derived from the real DXFs, not from `acad.pat` — there is none on this
   * machine. DXF groups 45/46 are the offset in WORLD coordinates where
   * `acad.pat` and `pattern.ts` use the LINE's frame, so the transform is a
   * rotation by −angle, and it reproduces the shipped ANSI31 exactly.
   */
  for (const name of ["STEEL", "PLASTI"]) {
    it(`${name} is a pattern Draft has`, () => {
      expect(patternByName(name), `${name} is 66.6% of the defect`).toBeDefined();
    });

    it(`⚠⚠ ${name} generates LINES — a pattern with none fills solid anyway`, () => {
      /**
       * **The half the counter cannot see.** An entry with `lines: []` makes the
       * count fall to 2 and changes nothing on paper, because that is exactly how
       * `SOLID` is expressed. This asserts the pattern reaches the renderer as
       * linework.
       */
      const pattern = patternByName(name)!;
      expect(pattern.lines.length, "an empty family list IS a solid fill").toBeGreaterThan(0);
      const { lines } = generateLines(
        pattern,
        { minX: 0, minY: 0, maxX: 100, maxY: 100 },
        { scale: 1, angle: 0, origin: { x: 0, y: 0 } },
      );
      expect(lines.length, "generates no line over a 100x100 region").toBeGreaterThan(4);
    });
  }

  it("⚠ STEEL is not ANSI32, which the catalogue already calls \"Steel\"", () => {
    // Two patterns described by one word are indistinguishable in the one place
    // a drafter chooses between them. `acad.pat`'s own name settles it, and the
    // definitions differ: ANSI32 is 0.375" apart, STEEL 0.125".
    expect(patternByName("STEEL")!.description).toEqual({ kind: "key", key: "hatch.pattern.steel" });
    expect(patternByName("ANSI32")!.description).toEqual({ kind: "key", key: "hatch.pattern.ansi32" });
    expect(patternByName("STEEL")!.lines[0].deltaY).not.toBe(patternByName("ANSI32")!.lines[0].deltaY);
  });
});

/**
 * ⚠⚠ **THE CORPUS IS EVIDENCE, NOT COVERAGE** — the real drawings are megabytes
 * and not in the repository, so a clean checkout must not fail. The cases above
 * exercise every branch and do NOT skip.
 *
 * ⚠ **A skip conflates "not on this machine" with "renamed or deleted".** The
 * test below never skips and separates them.
 */
const CORPUS = corpusPath();
const REAL = `${CORPUS}basement_v1.dxf`;

it("⚠ the corpus is wholly absent, or it holds the file — never half", () => {
  if (existsSync(CORPUS)) {
    expect(existsSync(REAL), `${CORPUS} exists but ${REAL} does not — renamed or deleted?`).toBe(true);
  }
});

withPrivate([REAL]).describe("⚠⚠ the fall, on the real drawings", () => {
  it("basement_v1 goes from 9 hatches filled solid to none", () => {
    /**
     * ⚠ **The number this replaces was measured BEFORE the patterns existed**,
     * which is the whole reason the counter landed in its own commit first: a
     * count taken after the fix would have been derived from the fix.
     *
     * ```
     * before   9 of 21   STEEL 9
     * after    0
     * ```
     */
    let k = 0;
    const r = importDxf(readFileSync(REAL, "utf8") as string, () => `x${++k}`);
    // ⚠ Vacuity guard: this drawing must still HAVE its 21 hatches, or "none are
    // missing a pattern" would pass on a file that had stopped importing them.
    const hatches = [...r.entities, ...r.blocks.flatMap((b) => b.entities)].filter(
      (e) => (e as { type: string }).type === "hatch",
    );
    expect(hatches.length, "the fixture stopped producing hatches").toBe(21);
    expect(hatchesLackingPattern(r.unknownPatterns)).toBe(0);
    expect(patternByName("STEEL"), "STEEL is what those 9 were").toBeDefined();
  });
});

/**
 * ⛔⛔ **THE REPORT CONTRADICTED THE SCREEN, AND ONLY DRIVING SHOWED IT.**
 *
 * Found in the built app: a DXF defining `GEOKPAT` (a name Draft does not ship)
 * and `GEOKBARE` (same, with no definition block) imported, and the message line
 * said *"2 hatches use patterns Draft does not have — GEOKPAT, GEOKBARE. They
 * are filled solid rather than left blank."* **Measured on the canvas in the
 * same instant: GEOKPAT drew as 45° strokes — 6 distinct pixel runs per row,
 * 2.1% coverage — and GEOKBARE drew as one run at 100%.** One of the two named
 * hatches had drawn its pattern perfectly.
 *
 * ⚠ The cause is an invariant that was true when written. This function carried
 * *"`patternByName` is the same function the renderer, the plot and the DXF
 * writer ask, so this cannot disagree with them about which names Draft has"* —
 * and then the renderer moved to `resolvePattern`, which asks the DRAWING's own
 * patterns first. **The comment guaranteed agreement with a function the other
 * side had stopped calling.** Nothing failed, because no test asked both.
 */
describe("⛔ a pattern the DRAWING defines is not a pattern Draft lacks", () => {
  const hatch = (patternName: string) =>
    ({ type: "hatch", patternName, id: patternName }) as unknown as Parameters<
      typeof hatchPatternsDraftLacks
    >[0][number];

  it("⛔ is not reported when the drawing supplies it", () => {
    const own = [{ name: "GEOKPAT" }];
    const got = hatchPatternsDraftLacks([hatch("GEOKPAT")], [], [], own);
    expect([...got.keys()], "the drawing defines it, so Draft has it").toEqual([]);
  });

  it("⛔ is still reported when nothing supplies it", () => {
    // Vacuity for the test above: a function that reported nothing would pass it.
    const got = hatchPatternsDraftLacks([hatch("GEOKBARE")], [], [], [{ name: "GEOKPAT" }]);
    expect([...got.keys()]).toEqual(["GEOKBARE"]);
  });

  it("⛔ the two cases side by side, as the drawing that found this has them", () => {
    const got = hatchPatternsDraftLacks(
      [hatch("GEOKPAT"), hatch("GEOKBARE")],
      [],
      [],
      [{ name: "GEOKPAT" }],
    );
    expect([...got.keys()], "only the one that really has no pattern").toEqual(["GEOKBARE"]);
  });

  it("⚠ the match is case-insensitive, as the store's own key is", () => {
    const got = hatchPatternsDraftLacks([hatch("GeokPat")], [], [], [{ name: "GEOKPAT" }]);
    expect([...got.keys()]).toEqual([]);
  });

  it("⚠ omitting the argument keeps the old behaviour for callers that have none", () => {
    const got = hatchPatternsDraftLacks([hatch("GEOKPAT")], []);
    expect([...got.keys()], "no drawing patterns supplied, so it is unknown").toEqual(["GEOKPAT"]);
  });
});
