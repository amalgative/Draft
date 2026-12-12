import { describe, expect, it } from "vitest";
import { STANDARD_PATTERNS, generateLines, patternByName, type HatchPattern } from "./pattern";

/**
 * ⛔⛔ **A HATCH PATTERN MUST ROTATE RIGIDLY, AND ONE DID NOT.**
 *
 * `generateLines` rotated each family's DIRECTION by the hatch's pattern angle
 * and added the family's ORIGIN un-rotated. A pattern does not rotate under
 * that — it shears: offsets that were perpendicular to their line before the
 * rotation are parallel to it after, so they stop separating anything.
 *
 * Measured on `CMU_SOLIDER_STACKED_C`, whose families sit 9.525 apart along the
 * axes: perpendicular gaps `[9.525, 184.15, 193.675, 203.2]` at 0 degrees
 * collapsed to `[203.2]` at 90 — **each pair of families landed on the same
 * line and the 3/8" mortar joint vanished.**
 *
 * ⚠⚠ **Four of the eight line patterns carry a non-zero family origin and only
 * this one could ever have shown it.** `ANSI32` and `STEEL` put their offsets
 * along x while their families sit at 45 degrees, so the projection onto the
 * rotated normal keeps its magnitude and the gaps look untouched. The defect
 * needed a pattern whose families are axis-aligned, and there was none until
 * the ninth arrived.
 *
 * ⚠ The real `6200-004 GUEST ROOM.dxf` renders this live: its CMU hatch carries
 * group 52 = 90, which `dxfImport.ts` stores as `patternAngle`.
 */

/**
 * The multiset of perpendicular gaps between a pattern's lines, rounded.
 *
 * ⚠ The perpendicular coordinate rather than the raw point: a line's position is
 * its distance along its own normal, and that is the quantity a rotation must
 * preserve. Comparing `from` points would fail for a correct rotation.
 */
const gapsAt = (p: HatchPattern, angle: number): number[] => {
  const { lines, truncated } = generateLines(
    p,
    { minX: -300, minY: -300, maxX: 300, maxY: 300 },
    { scale: 1, angle, origin: { x: 0, y: 0 } },
    9000,
  );
  expect(truncated, `${p.name} truncated, so the gap list is a prefix and proves nothing`).toBe(
    false,
  );
  const perp = [...new Set(lines.map((l) => +(-l.from.x * l.dir.y + l.from.y * l.dir.x).toFixed(6)))]
    .sort((a, b) => a - b);
  return [...new Set(perp.slice(1).map((v, i) => +(v - perp[i]!).toFixed(3)))]
    .filter((g) => g > 0.001)
    .sort((a, b) => a - b);
};

/** ⚠ Angles chosen to include the axis-aligned case that broke and an odd one. */
const ANGLES = [0, Math.PI / 2, Math.PI, Math.PI / 4, Math.PI / 7, -Math.PI / 3];

const near = (a: number[], b: number[]): boolean =>
  a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) < 1e-3);

describe("⛔⛔ every pattern's gap structure is invariant under rotation", () => {
  it("⛔ no shipped pattern changes its perpendicular gaps when rotated", () => {
    const broken: string[] = [];
    for (const p of STANDARD_PATTERNS) {
      if (!p.lines.length) continue;
      const ref = gapsAt(p, 0);
      for (const a of ANGLES.slice(1)) {
        if (!near(ref, gapsAt(p, a))) {
          broken.push(`${p.name} at ${((a * 180) / Math.PI).toFixed(0)}deg: ` +
            `${JSON.stringify(ref)} -> ${JSON.stringify(gapsAt(p, a))}`);
        }
      }
    }
    expect(
      broken,
      "these patterns change shape when the hatch is rotated — the family origin " +
        "is not being rotated with the family direction, so the pattern shears",
    ).toEqual([]);
  });

  /**
   * ⛔ **THE POSITIVE CONTROL.** The invariant above is satisfied trivially by a
   * pattern whose every family origin is zero — five of the nine. This names the
   * one that can actually detect the defect, so the test above cannot quietly
   * become vacuous if that pattern is removed or flattened.
   */
  it("⛔ CMU is the witness: axis-aligned families with a non-zero origin", () => {
    const cmu = patternByName("CMU_SOLIDER_STACKED_C");
    expect(cmu, "the only pattern that can detect a sheared rotation is gone").toBeDefined();
    const axisAligned = cmu!.lines.filter((f) => {
      const a = ((f.angle % 180) + 180) % 180;
      return a < 1e-9 || Math.abs(a - 90) < 1e-9;
    });
    expect(
      axisAligned.length,
      "CMU's families are no longer axis-aligned, so it has stopped being the witness",
    ).toBeGreaterThan(1);
    expect(
      cmu!.lines.some((f) => f.origin.x !== 0 || f.origin.y !== 0),
      "CMU has no offset family any more — nothing here can see a sheared rotation",
    ).toBe(true);
    expect(
      gapsAt(cmu!, 0),
      "CMU's own gaps have changed; the numbers in this file's header are stale",
    ).toEqual([9.525, 184.15, 193.675, 203.2]);
  });

  /**
   * ⛔⛔ **THIS TEST EXISTS BECAUSE A MUTANT SURVIVED ALL THE OTHERS.** Rotating
   * `options.origin` — the hatch origin, which is the PIVOT and must stay put —
   * passed every assertion above, because **every one of them passes
   * `origin: { x: 0, y: 0 }`.** A rotation applied to zero is zero, so the whole
   * suite shared one value of the parameter that distinguishes the cases. Nine
   * patterns and six angles is fifty-four cases and ONE hatch origin: counting
   * cases said the rotation was well covered, counting PARAMETERS says it was
   * not covered at all.
   *
   * ⚠⚠ **My first version of this test compared the two line lists
   * POSITIONALLY and failed on correct code.** `generateLines` indexes each
   * family from the REGION's centre, so moving the origin changes which indices
   * reach the region — `zero[i]` and `moved[i]` are then different lines. The
   * fixture below asks the question directly instead: one family, one known
   * spacing, and the only thing asserted is where the lines sit relative to the
   * origin they were told to use.
   */
  it("⛔ the hatch origin is the PIVOT: it translates the pattern and is never rotated", () => {
    const probe: HatchPattern = {
      name: "PROBE",
      description: patternByName("ANSI31")!.description,
      // One family, origin zero, so ONLY the hatch origin can place these lines.
      lines: [{ angle: 0, origin: { x: 0, y: 0 }, deltaX: 0, deltaY: 10, dashes: [] }],
    };
    const O = { x: 10, y: 7 };
    const wrong: string[] = [];
    for (const angle of ANGLES) {
      const { lines } = generateLines(
        probe,
        { minX: -200, minY: -200, maxX: 200, maxY: 200 },
        { scale: 1, angle, origin: O },
        9000,
      );
      expect(lines.length, "the probe emitted nothing").toBeGreaterThan(5);
      const dir = lines[0]!.dir;
      // Where the origin itself sits, measured along this family's normal.
      const want = -O.x * dir.y + O.y * dir.x;
      // ⚠ Distance from the nearest multiple of the 10-unit spacing. Written
      // plainly on purpose: the first version folded the modulus and the
      // half-period into one expression, got it wrong, and failed on correct
      // code — which cost more than the two lines it saved.
      const off = lines
        .map((l) => -l.from.x * l.dir.y + l.from.y * l.dir.x)
        .map((perp) => {
          const d = (((perp - want) % 10) + 10) % 10;
          return Math.min(d, 10 - d);
        })
        .reduce((best, v) => Math.min(best, v), Infinity);
      if (off > 1e-6) {
        wrong.push(
          `at ${((angle * 180) / Math.PI).toFixed(0)}deg no line sits on the origin's ` +
            `own offset (${want.toFixed(4)}), nearest is ${off.toFixed(6)} away`,
        );
      }
    }
    expect(
      wrong,
      "the pattern is not simply translated by the hatch origin — the origin is " +
        "the point the pattern rotates ABOUT, so rotating or scaling it moves the " +
        "whole pattern to the wrong place",
    ).toEqual([]);
  });

  /** ⚠ And the check discriminates at all — a pattern with one gap cannot fail it. */
  it("⚠ at least one pattern has several distinct gaps, so `near` is exercised", () => {
    const widths = STANDARD_PATTERNS.filter((p) => p.lines.length).map((p) => gapsAt(p, 0).length);
    expect(Math.max(...widths), "every pattern has a single uniform gap").toBeGreaterThan(2);
  });
});
