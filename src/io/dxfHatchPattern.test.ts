import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig
import { readFileSync, existsSync } from "node:fs";
import {
  collectImportedPatterns,
  patternLinesAreDrawable,
  patternLinesFromDxf,
  patternLinesToDxf,
  type DxfPair,
  type ImportedHatchPattern,
} from "./dxfHatchPattern";
import { patternByName } from "../engine/hatch/pattern";
import type { PatternLine } from "../engine/hatch/pattern";
import { corpusPath, realName, withPrivate } from "../testing/privateFixtures";

/**
 * ⚠⚠ **A DXF pattern definition is an INSTANCE, not a library entry** — the
 * angle carries the hatch's own `patternAngle` and the offset is a world-axis
 * vector rather than along/perpendicular. Both were measured on the real drawings
 * before any of this was written, and both are asserted here against values this
 * repository did not compute.
 */
const CORPUS = corpusPath();
const REAL = `${CORPUS}basement_v1.dxf`;
/**
 * ⚠ **The drawing that actually carries `DOTS`**, and it is a different one.
 * All four `DOTS` hatches in the corpus are here; `basement_v1.dxf` has none,
 * which is how the `DOTS` pin below came to assert nothing for as long as it
 * did. ⚠ The path holds a SPACE — quote it anywhere a shell sees it.
 */
const DOTTED = realName(`${CORPUS}6200-004 GUEST ROOM.dxf`);
const line = (angle: number, ox: number, oy: number, dx: number, dy: number, dashes: number[] = []): PatternLine =>
  ({ angle, origin: { x: ox, y: oy }, deltaX: dx, deltaY: dy, dashes });

describe("a DXF pattern definition, to and from library form", () => {
  /**
   * ⛔ **The value on the right is the reference application's, not Draft's.**
   * `ANSI31` is one family at 45° with a perpendicular spacing of `0.125`; the
   * reference application stores the offset in WORLD axes, so group 46 is the
   * y-component — `0.125/√2`. Read as `deltaY` directly it would be 30% too
   * fine, and at 90° it would be zero.
   */
  it("⛔ writes the offset in WORLD axes, which is the reference application's convention", () => {
    const pairs = patternLinesToDxf([line(45, 0, 0, 0, 0.125)], 0, 1);
    const g = (code: number) => Number(pairs.find((p) => p.code === code)!.value);
    expect(g(46), "group 46 is the y-component of a 0.125 perpendicular offset at 45°")
      .toBeCloseTo(0.125 / Math.SQRT2, 12);
    expect(g(45), "and group 45 is its x-component, negative").toBeCloseTo(-0.125 / Math.SQRT2, 12);
    expect(g(53), "the family angle").toBeCloseTo(45, 12);
  });

  it("⛔ bakes the hatch's own patternAngle into group 53", () => {
    // Draft's library ANSI37 is 45°/135°; at patternAngle −45° the reference
    // application stores 0°/90°, which is exactly what basement_v1.dxf holds (as 180/90).
    const a37 = [line(45, 0, 0, 0, 0.125), line(135, 0, 0, 0, 0.125)];
    const got = patternLinesToDxf(a37, -45, 1).filter((p) => p.code === 53).map((p) => Number(p.value));
    expect(got).toEqual([0, 90]);
  });

  /**
   * ⚠⚠ **The 90° case is the one that fails loudly if the frame is wrong.**
   * There the perpendicular direction IS x, so the spacing lives in group 45 and
   * group 46 is ~1e-15. A reader taking 46 as `deltaY` produces a degenerate
   * family — and a validator run on RAW groups would reject a perfectly good
   * drawing. This is why the shared check runs on library form.
   */
  it("⛔ a 90° family keeps its spacing, which naive group-46 reading destroys", () => {
    const pairs = patternLinesToDxf([line(90, 0, 0, 0, 4)], 0, 1);
    const g46 = Number(pairs.find((p) => p.code === 46)!.value);
    expect(Math.abs(g46), "group 46 really is ~zero here").toBeLessThan(1e-12);
    const back = patternLinesFromDxf(pairs, 0, 1)!;
    expect(Math.abs(back[0].deltaY), "but the spacing survives the round trip").toBeCloseTo(4, 12);
    expect(patternLinesAreDrawable(back), "and it is drawable").toBe(true);
    // ⚠ The naive read, asserted as WRONG so the test says what it is defending.
    expect(patternLinesAreDrawable([line(90, 0, 0, 0, g46)]), "reading 46 as deltaY is not")
      .toBe(false);
  });

  it("⚠ round-trips through a non-zero angle and a non-unit scale", () => {
    // Both non-identity, or the test cannot tell a transform from its absence.
    const lib = [line(45, 0, 0, 0, 0.125, [0.25, -0.125]), line(135, 0, 0.125, 0.0625, 0.125)];
    const back = patternLinesFromDxf(patternLinesToDxf(lib, -30, 2.5), -30, 2.5)!;
    expect(back).toHaveLength(2);
    for (let i = 0; i < lib.length; i++) {
      expect(back[i].angle).toBeCloseTo(lib[i].angle, 10);
      expect(back[i].deltaX).toBeCloseTo(lib[i].deltaX, 10);
      expect(back[i].deltaY).toBeCloseTo(lib[i].deltaY, 10);
      expect(back[i].origin.x).toBeCloseTo(lib[i].origin.x, 10);
      expect(back[i].origin.y).toBeCloseTo(lib[i].origin.y, 10);
      expect(back[i].dashes).toEqual(lib[i].dashes.map((d) => expect.closeTo(d, 10)));
    }
  });

  it("⛔ a non-positive scale is refused HERE, because `.pat` has no such field", () => {
    const pairs = patternLinesToDxf([line(45, 0, 0, 0, 0.125)], 0, 1);
    expect(patternLinesFromDxf(pairs, 0, 0), "zero would divide every spacing").toBeNull();
    expect(patternLinesFromDxf(pairs, 0, -1)).toBeNull();
    expect(patternLinesFromDxf(pairs, 0, Number.NaN)).toBeNull();
    expect(patternLinesFromDxf(pairs, Number.NaN, 1), "and a non-finite angle").toBeNull();
    expect(patternLinesFromDxf([], 0, 1), "and a definition with no families").toBeNull();
  });

  it("⚠ the shared validator judges library form, and rejects a flat family", () => {
    expect(patternLinesAreDrawable([line(0, 0, 0, 0, 3.175)])).toBe(true);
    expect(patternLinesAreDrawable([line(0, 0, 0, 0, 0)]), "zero spacing loops forever").toBe(false);
    expect(patternLinesAreDrawable([]), "no families is not a pattern").toBe(false);
  });
});

it("⚠ the corpus is wholly absent, or it holds the file — never half", () => {
  if (existsSync(CORPUS)) expect(existsSync(REAL)).toBe(true);
});

/**
 * ⛔⛔ **THE ORACLE, AND IT IS REAL INPUT.** Everything above exercises values
 * this file chose. `-48` shipped a detector an hour ago whose positive control
 * proved the MATCHER while the instrument behind it read an empty file — *a
 * control that does not exercise the real input proves the matcher, not the
 * instrument.* So this reads a real drawing and requires the mapping to
 * reproduce Draft's shipped library, which nothing here computed.
 */
withPrivate([REAL]).describe("⛔ a real drawing, against Draft's library", () => {
  const hatches = (path: string = REAL): { name: string; pairs: DxfPair[]; scale: number; angle: number }[] => {
    const L = (readFileSync(path, "utf8") as string).split(/\r?\n/).map((x) => x.replace(/^[ \t]+|[ \t\r]+$/g, ""));
    const out: { name: string; pairs: DxfPair[]; scale: number; angle: number }[] = [];
    for (let i = 0; i + 1 < L.length; i++) {
      if (!(L[i] === "0" && L[i + 1].toUpperCase() === "HATCH")) continue;
      let name = "", scale = Number.NaN, angle = Number.NaN, solid = "";
      const pairs: DxfPair[] = [];
      for (let j = i + 2; j + 1 < L.length && L[j] !== "0"; j += 2) {
        const code = Number(L[j]), value = L[j + 1];
        if (code === 2 && !name) name = value;
        if (code === 41 && Number.isNaN(scale)) scale = Number(value);
        if (code === 52 && Number.isNaN(angle)) angle = Number(value);
        if (code === 70 && !solid) solid = value;
        pairs.push({ code, value });
      }
      if (solid !== "1") out.push({ name: name.toUpperCase(), pairs, scale, angle });
    }
    return out;
  };

  it("⚠ the fixture still holds hatches to map — vacuity first", () => {
    // A file that stopped producing hatches would make every check below vacuous.
    expect(hatches().length).toBeGreaterThan(10);
  });

  it("⛔ ANSI31 and ANSI37 map to Draft's own library, in mm", () => {
    let checked = 0;
    for (const h of hatches()) {
      const lib = patternByName(h.name);
      if (!lib || !lib.lines.length) continue;
      // ⚠ `DOTS` was excepted here while its factor of two was unresolved. It is
      // resolved — see the case below — so it is checked with the rest.
      const got = patternLinesFromDxf(h.pairs, h.angle, h.scale);
      expect(got, `${h.name} failed to map`).not.toBeNull();
      expect(patternLinesAreDrawable(got!), `${h.name} is not drawable`).toBe(true);
      expect(got!).toHaveLength(lib.lines.length);
      for (let i = 0; i < got!.length; i++) {
        // The file is in inches, Draft's library in millimetres. That factor
        // belongs to THIS COMPARISON and never to the conversion.
        expect(Math.abs(got![i].deltaY) * 25.4, `${h.name} family ${i} spacing`)
          .toBeCloseTo(lib.lines[i].deltaY, 3);
      }
      checked++;
    }
    expect(checked, "no known pattern was actually checked").toBeGreaterThan(0);
  });

  /**
   * ⛔⛔ **THE ANSWER, IN PLACE OF THE PIN THAT NAMED A FILE.**
   *
   * A pin used to live here asserting that `DOTS` disagreed with Draft's library
   * by exactly 2 and that *"neither side can be shown wrong without `acad.pat`,
   * which is not on this machine"*. **It named a FILE where it needed a VALUE**,
   * and it stood for as long as it did because nobody asked who else held the
   * table. Two answers were within reach the whole time, and they agree:
   *
   * - **ezdxf 1.4.4** ships the reference application's own patterns.
   *   `ezdxf.tools.pattern.load()` gives `DOTS` as
   *   `[0.0, (0,0), (0.79375, 1.5875), [0.0, -1.5875]]` — the ISO table, in mm.
   * - **This very drawing.** Its four `DOTS` hatches carry their definition
   *   lines with group 41 = 2.0; divided by that and put in millimetres they are
   *   `deltaX 0.79375`, `deltaY 1.5875`, dash `[0, -1.5875]` — ezdxf's numbers to
   *   every digit.
   *
   * So the disagreement was never symmetric. Draft's `DOTS` was one of six that
   * shipped before there was a corpus; it was twice the real spacing and it had
   * no stagger at all. Corrected in `pattern.ts` on 2026-09-19, and `DOTS` is no
   * longer skipped by the mapping test above — it is checked with the rest.
   *
   * ⚠ The numbers below are ezdxf's, written out rather than read from the
   * library: asserting `patternByName("DOTS")` against the file would be two
   * readings of Draft and no oracle at all.
   */
  withPrivate([DOTTED]).it("⛔ DOTS is 1.5875 with a 0.79375 stagger — ezdxf's table, and the drawing's own", () => {
    const dots = hatches(DOTTED).find((h) => h.name === "DOTS");
    /**
     * ⛔⛔ **AND THE PIN WAS VACUOUS AS WELL AS UNANSWERED.** It read the same
     * `basement_v1.dxf` as everything else in this block and opened with
     * `if (!dots) return;` — **and `basement_v1.dxf` HAS NO `DOTS` HATCH.** All
     * four in the corpus are in `6200-004 GUEST ROOM.dxf`. So the pin asserting
     * the disagreement asserted nothing at all, and would have gone on reading
     * green through any change to either side.
     *
     * ⚠ So this names the file that HAS them and fails rather than returning
     * when it does not.
     */
    expect(dots, "6200-004 GUEST ROOM.dxf stopped carrying a DOTS hatch").toBeDefined();
    const got = patternLinesFromDxf(dots!.pairs, dots!.angle, dots!.scale)!;
    expect(got).toHaveLength(1);
    // The file is in inches and the library in millimetres; that factor belongs
    // to this comparison, exactly as it does in the case above.
    expect(Math.abs(got[0].deltaY) * 25.4, "spacing").toBeCloseTo(1.5875, 6);
    expect(Math.abs(got[0].deltaX) * 25.4, "the stagger that makes it a lattice")
      .toBeCloseTo(0.79375, 6);
    expect(got[0].dashes.map((d) => Math.abs(d) * 25.4), "a zero-length dash, then the gap")
      .toEqual([0, 1.5875].map((d) => expect.closeTo(d, 6)));

    // And Draft's own table now says the same, which is what the pin was for.
    const lib = patternByName("DOTS")!;
    expect(lib.lines[0].deltaY).toBeCloseTo(1.5875, 6);
    expect(lib.lines[0].deltaX).toBeCloseTo(0.79375, 6);
  });
});

withPrivate([REAL]).describe("⛔ the patterns a drawing DEFINES, first-wins", () => {
  const imported = (): ImportedHatchPattern[] => {
    const L = (readFileSync(REAL, "utf8") as string).split(/\r?\n/).map((x) => x.replace(/^[ \t]+|[ \t\r]+$/g, ""));
    const out: ImportedHatchPattern[] = [];
    for (let i = 0; i + 1 < L.length; i++) {
      if (!(L[i] === "0" && L[i + 1].toUpperCase() === "HATCH")) continue;
      let name = "", scale = Number.NaN, angle = Number.NaN, solid = "";
      const pairs: DxfPair[] = [];
      for (let j = i + 2; j + 1 < L.length && L[j] !== "0"; j += 2) {
        const code = Number(L[j]), value = L[j + 1];
        if (code === 2 && !name) name = value;
        if (code === 41 && Number.isNaN(scale)) scale = Number(value);
        if (code === 52 && Number.isNaN(angle)) angle = Number(value);
        if (code === 70 && !solid) solid = value;
        pairs.push({ code, value });
      }
      if (solid !== "1") out.push({ name, pairs, patternAngleDeg: angle, patternScale: scale });
    }
    return out;
  };

  /**
   * ⛔⛔ **THE CHECK THE WHOLE SCHEME RESTS ON.** `basement_v1.dxf` holds eight
   * ANSI37 hatches that are ONE pattern written two ways — six at pattern angle
   * −45° and two at −135°, and the second pair writes its families as `[90°,
   * 360°]` where the first writes `[180°, 90°]`. A DXF definition is an INSTANCE,
   * so the raw groups of the two share not one number.
   *
   * ⚠ This test was WRONG when first written: it asserted three group-41 scales
   * spanning 256×, which this file does not contain — every ANSI37 here is at
   * scale 32. The vacuity guard below is what caught it, and the real variation
   * it found is harder than the one I invented.
   */
  it("⛔ ANSI37 written two ways collapses to one row, no collision", () => {
    const all = imported();
    const a37 = all.filter((h) => h.name.toUpperCase() === "ANSI37");
    // Vacuity: the collapse proves nothing if every instance were written alike.
    const written = new Set(a37.map((h) => h.patternAngleDeg));
    expect(written.size, "the fixture must still hold ANSI37 written two ways").toBeGreaterThan(1);
    expect(a37.length).toBeGreaterThan(2);

    const { patterns, collisions } = collectImportedPatterns(a37);
    expect(patterns, "two spellings, one pattern").toHaveLength(1);
    expect(collisions, "a collision here would mean the canonicalisation is wrong").toEqual([]);
    // And it is the crosshatch it should be: two families 90° apart, 0.125 apart.
    const fam = patterns[0].lines;
    expect(fam).toHaveLength(2);
    expect(Math.abs(fam[0].angle - fam[1].angle)).toBeCloseTo(90, 9);
    for (const f of fam) expect(Math.abs(f.deltaY)).toBeCloseTo(0.125, 12);
  });

  /**
   * ⛔⛔ **The world base must cancel.** Groups 43/44 are the pattern line base in
   * WORLD coordinates, so two hatches of one pattern placed at different spots on
   * the drawing write different numbers — `basement_v1.dxf`'s ANSI37 bases are
   * 36.4 and 12.9 apart, which are not whole multiples of the 0.125 spacing, so
   * no lattice reduction merges them. `patternLinesFromDxf` subtracts the first
   * family's base to cancel it, keeping the offsets BETWEEN families.
   *
   * ⚠ Nothing tested that until two mutants that destroyed it changed no result —
   * the collector had grown a second, redundant re-basing that was absorbing the
   * damage. This holds the surviving one.
   */
  it("⛔ two placements of one pattern differ only by a world base that cancels", () => {
    // Same pattern, two families 4 apart, written at two places on the drawing.
    const at = (bx: number, by: number): DxfPair[] => [
      { code: 53, value: "0" }, { code: 43, value: String(bx) }, { code: 44, value: String(by) },
      { code: 45, value: "0" }, { code: 46, value: "4" },
      { code: 53, value: "90" }, { code: 43, value: String(bx) }, { code: 44, value: String(by + 4) },
      { code: 45, value: "4" }, { code: 46, value: "0" },
    ];
    const a = patternLinesFromDxf(at(184.127, -162.969), 0, 32);
    const b = patternLinesFromDxf(at(1000.625, 228.5), 0, 32);
    expect(a).not.toBeNull();
    expect(b).toEqual(a);
    // ⚠ Vacuity: it must not "agree" by flattening both to zero — the 4 between
    // the two families is pattern data and has to survive the cancellation.
    const moved = a!.filter((l) => l.origin.x !== 0 || l.origin.y !== 0);
    expect(moved, "the offset BETWEEN families is not the base").toHaveLength(1);
    expect(Math.hypot(moved[0].origin.x, moved[0].origin.y)).toBeCloseTo(4 / 32, 12);
  });

  it("⛔ an UNDASHED family written 180° round is the same pattern", () => {
    // Exactly what basement_v1.dxf does: six hatches say (225°, −0.125) and two
    // say (45°, +0.125). Held here in miniature so the rule survives the file.
    const at = (a: number, dy: number) => patternLinesToDxf([line(a, 0, 0, 0, dy)], 0, 1);
    const { patterns, collisions } = collectImportedPatterns([
      { name: "P", pairs: at(225, -0.125), patternAngleDeg: 0, patternScale: 1 },
      { name: "P", pairs: at(45, 0.125), patternAngleDeg: 0, patternScale: 1 },
    ]);
    expect(patterns).toHaveLength(1);
    expect(collisions, "same infinite lines, one row").toEqual([]);
    expect(patterns[0].lines[0].angle).toBeCloseTo(45, 9);
    expect(patterns[0].lines[0].deltaY, "spacing is stored positive").toBeCloseTo(0.125, 12);
  });

  /**
   * ⚠ The limit that REMAINS, pinned so it cannot rot into a belief. Reversing a
   * DASHED family reverses its dash cycle and re-phases it — a transform nothing
   * here validates and no drawing to hand exercises. So it is not attempted, and
   * such a pair is reported rather than merged.
   *
   * ⚠ Its predecessor made the same claim about undashed families and was wrong:
   * the corpus had two hatches doing exactly that. If a drawing turns up that
   * needs this one, it is the claim that goes, not the drawing.
   */
  it("⚠ a DASHED family written 180° round is NOT collapsed", () => {
    const at = (a: number, dy: number) =>
      patternLinesToDxf([line(a, 0, 0, 0.5, dy, [0.25, -0.25])], 0, 1);
    const { patterns, collisions } = collectImportedPatterns([
      { name: "D", pairs: at(225, -0.125), patternAngleDeg: 0, patternScale: 1 },
      { name: "D", pairs: at(45, 0.125), patternAngleDeg: 0, patternScale: 1 },
    ]);
    expect(patterns).toHaveLength(1);
    expect(collisions, "known limit: reported, never merged").toEqual(["D"]);
  });

  it("⚠ the whole drawing yields one row per distinct pattern", () => {
    const { patterns, collisions } = collectImportedPatterns(imported());
    const names = patterns.map((p) => p.name.toUpperCase()).sort();
    expect(names.length, "one row each").toBe(new Set(names).size);
    expect(names).toContain("STEEL");
    expect(names).toContain("ANSI37");
    expect(collisions, "no pattern in this drawing disagrees with itself").toEqual([]);
    // ⚠ Every row is in the row SHAPE the .amdr takes — flat origin, `families`.
    for (const p of patterns) {
      expect(p.description, "a DXF hatch carries a name and no prose").toBe("");
      expect(p.lines.length).toBeGreaterThan(0);
      for (const f of p.lines) {
        expect(Object.keys(f).sort()).toEqual(["angle", "dashes", "deltaX", "deltaY", "origin"]);
        expect(Math.abs(f.deltaY), "a persisted family is never flat").toBeGreaterThan(1e-9);
      }
    }
  });

  it("⛔ a genuine disagreement is REPORTED, not merged", () => {
    // Two hatches naming one pattern and meaning different geometry. The first
    // is kept; the difference is named. Built by hand because the corpus has no
    // such case — which is itself worth knowing.
    const one = patternLinesToDxf([line(45, 0, 0, 0, 0.125)], 0, 1);
    const two = patternLinesToDxf([line(45, 0, 0, 0, 0.5)], 0, 1);
    const { patterns, collisions } = collectImportedPatterns([
      { name: "MINE", pairs: one, patternAngleDeg: 0, patternScale: 1 },
      { name: "mine", pairs: two, patternAngleDeg: 0, patternScale: 1 },
    ]);
    expect(patterns, "first wins").toHaveLength(1);
    expect(patterns[0].lines[0].deltaY, "and the first is the one kept").toBeCloseTo(0.125, 10);
    expect(collisions, "the difference is reported").toEqual(["MINE"]);
  });

  it("⚠ an undrawable definition costs that pattern, never the drawing", () => {
    const flat: DxfPair[] = [
      { code: 53, value: "0" }, { code: 43, value: "0" }, { code: 44, value: "0" },
      { code: 45, value: "0" }, { code: 46, value: "0" },
    ];
    const { patterns } = collectImportedPatterns([
      { name: "FLAT", pairs: flat, patternAngleDeg: 0, patternScale: 1 },
      { name: "GOOD", pairs: patternLinesToDxf([line(45, 0, 0, 0, 0.125)], 0, 1), patternAngleDeg: 0, patternScale: 1 },
    ]);
    expect(patterns.map((p) => p.name), "the good one still arrives").toEqual(["GOOD"]);
  });
});

/**
 * ⛔⛔ **IS THE CANONICAL FORM ACTUALLY CANONICAL?** The corpus settles two
 * spellings of one pattern. That is evidence, not the property — it says the form
 * collapses the two differences `basement_v1.dxf` happens to contain.
 *
 * ⚠ The property is that **every legal spelling of one pattern produces the same
 * row**. A DXF instance is free to vary in four ways that carry no pattern
 * geometry: the pattern angle it was placed at, the scale it was placed at, where
 * on the drawing it sits, and how many whole turns its family angles were written
 * with. `patternLinesToDxf` is the instance GENERATOR here — it is the exact
 * inverse of the reader — so the spellings are constructed rather than collected,
 * and the base pattern is recoverable for comparison.
 */
describe("⛔ the canonical form is canonical", () => {
  const shifted = (pairs: DxfPair[], dx: number, dy: number): DxfPair[] =>
    pairs.map((p) =>
      p.code === 43
        ? { ...p, value: String(Number(p.value) + dx) }
        : p.code === 44
          ? { ...p, value: String(Number(p.value) + dy) }
          : p,
    );
  const turned = (pairs: DxfPair[], deg: number): DxfPair[] =>
    pairs.map((p) => (p.code === 53 ? { ...p, value: String(Number(p.value) + deg) } : p));

  /**
   * ⛔⛔ `angles` is the canonical angle of each family, WRITTEN OUT rather than
   * derived. A first version of this test asserted only that the spellings
   * collapse and that the spacings survive, and **a mutant that added a uniform
   * 10° to every family SURVIVED it** — a uniform turn moves all the spellings
   * together, so they still collapse, and it moves no spacing at all.
   *
   * ⚠ The general form is worth more than the fix: **a uniform error is invisible
   * to every relative assertion**, and relative assertions are exactly what one
   * reaches for to avoid hard-coding numbers. The safer-looking test was the
   * blind one. Computing the expected angle from the same reduction the code uses
   * would restore the blindness in a new costume.
   */
  const BASES: { what: string; lines: PatternLine[]; halfTurns: boolean; angles: number[] }[] = [
    {
      what: "a crosshatch, undashed",
      lines: [line(45, 0, 0, 0, 0.125), line(135, 0, 0, 0, 0.125)],
      halfTurns: true,
      angles: [45, 135],
    },
    {
      // ⚠ The second family's origin differs from the first's, which is the part
      // of a library entry that must SURVIVE the base cancellation. Both spacings
      // are non-zero: a family with deltaY 0 has coincident lines and is refused
      // as undrawable, which a first draft of this fixture discovered.
      what: "two families offset from each other",
      lines: [line(0, 0, 0, 0, 4), line(90, 0, 4, 0, 4)],
      halfTurns: true,
      angles: [0, 90],
    },
    {
      // ⚠ 180° is NOT applied here: turning a dashed family reverses its cycle,
      // which this deliberately does not model. Whole turns still must cancel.
      what: "a dashed family",
      lines: [line(30, 0, 0, 0.5, 0.25, [0.3, -0.2])],
      halfTurns: false,
      angles: [30],
    },
  ];

  for (const { what, lines, halfTurns, angles: expected } of BASES) {
    it(`collapses every spelling of ${what}`, () => {
      const spellings: ImportedHatchPattern[] = [];
      // Placed at four angles, four scales, four places on the drawing, and
      // written with whole turns added — every combination is one pattern.
      const angles = [0, -45, 137.5, -135];
      const scales = [1, 0.125, 4, 32];
      const places: [number, number][] = [
        [0, 0],
        [184.127, -162.969],
        [1000.625, 228.5],
        [-7.5, 1e4],
      ];
      const turns = halfTurns ? [0, 360, -720, 180] : [0, 360, -720, 1080];
      for (let i = 0; i < 4; i++) {
        const raw = patternLinesToDxf(lines, angles[i], scales[i]);
        spellings.push({
          name: "P",
          pairs: turned(shifted(raw, places[i][0], places[i][1]), turns[i]),
          patternAngleDeg: angles[i],
          patternScale: scales[i],
        });
      }

      const { patterns, collisions } = collectImportedPatterns(spellings);
      expect(collisions, `${what}: spellings of one pattern disagreed`).toEqual([]);
      expect(patterns, `${what}: should be one row`).toHaveLength(1);

      // ⚠ Vacuity: all four spellings must really differ in their RAW numbers, or
      // this collapses nothing. Compare the group-53 angles actually written.
      const written = spellings.map((s) =>
        s.pairs
          .filter((p) => p.code === 53)
          .map((p) => p.value)
          .join(","),
      );
      expect(new Set(written).size, "the four spellings are not distinct").toBe(4);

      // And the row is the pattern we started from, up to the canonical rules.
      const fam = patterns[0].lines;
      expect(fam).toHaveLength(lines.length);
      for (let i = 0; i < fam.length; i++) {
        expect(Math.abs(fam[i].deltaY), `${what} family ${i} spacing`)
          .toBeCloseTo(Math.abs(lines[i].deltaY), 9);
        // ⛔ The ABSOLUTE angle — see the note on `angles` above.
        expect(fam[i].angle, `${what} family ${i} angle`).toBeCloseTo(expected[i], 9);
      }
    });
  }

  it("⚠ canonicalising a canonical form changes nothing", () => {
    // Idempotence. A form that moved on a second pass would not be canonical,
    // and the store re-reads its own rows every time a drawing is opened.
    const once = collectImportedPatterns([
      { name: "P", pairs: patternLinesToDxf(
        [line(225, 0, 0, 0, -0.125), line(135, 1, 2, 0, -0.125)], -45, 32), 
        patternAngleDeg: -45, patternScale: 32 },
    ]).patterns[0];
    const again = collectImportedPatterns([
      { name: "P", pairs: patternLinesToDxf(
        once.lines.map((f) => line(f.angle, f.origin.x, f.origin.y, f.deltaX, f.deltaY)), 0, 1),
        patternAngleDeg: 0, patternScale: 1 },
    ]).patterns[0];
    expect(again.lines).toEqual(once.lines);
  });
});
