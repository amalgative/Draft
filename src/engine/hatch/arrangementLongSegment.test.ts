import { describe, expect, it } from "vitest";
import { buildArrangement, faces, signedArea, type Segment } from "./arrangement";

/**
 * ⚠⚠ **A SEGMENT LONG ENOUGH LOSES ITS FACE, AND THE FAILURE IS NOT MONOTONIC.**
 *
 * A wedge of two lines closed by a third produces one bounded face of area 100.
 * Replace the closing line with a very long one through the same place and the
 * face survives at 1e8, **vanishes at 1e9, and comes back at 1e10** — measured at
 * three mantissas, so it is the decade that matters, not the value.
 *
 * ⚠ **The mechanism is node WELDING**, established by experiment rather than by
 * reading: a gap tolerance of `1e-3` restores the face at the exact size that
 * loses it with `0`. `DEFAULT_GAP_TOLERANCE` is `0`, so the effective floor is
 * `WELD_FLOOR` — **1e-7 ABSOLUTE**, while a crossing computed along a segment of
 * length L carries error that grows with L. An absolute epsilon has a unit, and
 * this one is in drawing units while the error it is compared against is not.
 *
 * ## ⚠⚠ NOTHING IN DRAFT CAN REACH THIS TODAY, AND THAT IS WHY IT IS PINNED
 *
 * Ordinary geometry at large COORDINATES is unaffected — the same wedge translated
 * to 1e7, 1e9 and 1e12 gives 100 every time. It takes a segment whose LENGTH
 * dwarfs the features it crosses, and nothing generates one.
 *
 * ⛔ **What would reach it is the xline-as-hatch-boundary work (§5.9).** An
 * infinite line has to enter the arrangement as a long stand-in, and a stand-in
 * with a CONSTANT extent is exactly this defect waiting for a drawing at the wrong
 * scale. `asLongSegment(x, near: Bounds)` already takes the surrounding bounds,
 * which is the shape that avoids it — this test is here so that whoever wires
 * §5.9 up finds out before a drafter does.
 */
describe("⚠ the arrangement and a very long segment", () => {
  const wedge: Segment[] = [
    { a: { x: 0, y: 0 }, b: { x: 10, y: 10 } },
    { a: { x: 20, y: 0 }, b: { x: 10, y: 10 } },
  ];
  /** The wedge closed by a horizontal line running ±`half` about the origin. */
  const closedBy = (half: number, gap = 0): number | null => {
    const f = faces(buildArrangement([{ a: { x: -half, y: 0 }, b: { x: half, y: 0 } }, ...wedge], gap));
    return f.length ? Math.abs(signedArea(f[0])) : null;
  };

  /** ⚠ Vacuity: without this every assertion below could be passing on an empty arrangement. */
  it("⚠ the wedge alone closes nothing — two lines meeting at a point are not a face", () => {
    expect(faces(buildArrangement(wedge, 0))).toHaveLength(0);
  });

  it("⚠ a sane closing line gives the triangle's true area", () => {
    // ½ × 20 × 10. The value is exact, so any drift below is the arrangement's.
    expect(closedBy(1e3)).toBeCloseTo(100, 9);
  });

  /**
   * ⚠⚠ The residual is NOT noise, and the bound is measured rather than chosen:
   * this comes out `99.99999999941792`, off by 6e-10. At 1e9 with a tolerance it
   * is off by 6e-7 — **a thousand times longer, a thousand times the error.** The
   * error is proportional to the segment's LENGTH, which is the same mechanism the
   * lost face below is the end state of, seen while it is still harmless.
   */
  it("⚠ and so does one a hundred thousand times longer — with a length-proportional residual", () => {
    expect(closedBy(1e6)).toBeCloseTo(100, 8);
  });

  /**
   * ⛔⛔ **PINNING A DEFECT.** This asserts the WRONG answer on purpose.
   *
   * ⚠ **If this test fails, the bug is FIXED — delete it and delete the pin in
   * `arrangement.ts`.** It is not asking anyone to preserve the behaviour; it is
   * making a silent, scale-dependent hole impossible to lose track of.
   */
  it("⛔ KNOWN DEFECT — at 1e9 the face is lost entirely", () => {
    expect(
      closedBy(1e9),
      "the 1e9 face came back — the weld was fixed, so DELETE this test and its note",
    ).toBeNull();
  });

  /** ⛔ The non-monotonicity is the whole reason a simple "too big" guard would not do. */
  it("⛔ KNOWN DEFECT — yet 1e10, which is LARGER, is fine", () => {
    expect(closedBy(1e10)).toBeCloseTo(100, 9);
  });

  /**
   * ⛔⛔ **THE MECHANISM, ISOLATED.** One parameter moves — the gap tolerance —
   * with the geometry held fixed at the size that fails. This is what makes
   * "welding" a measurement rather than a plausible story about the code.
   */
  it("⛔⛔ a non-zero gap tolerance restores the very face that `0` loses", () => {
    expect(closedBy(1e9, 0), "control: still lost with the default tolerance").toBeNull();
    // ⚠ Precision 5: the rescued face is `100.00000059604645`. That 6e-7 residual
    // is the length-proportional error again — the weld now spans it instead of
    // splitting on it, which is precisely what the tolerance buys.
    expect(closedBy(1e9, 1e-3), "a tolerance rescued it — the failure is the WELD").toBeCloseTo(100, 5);
  });

  /**
   * ⚠⚠ **THE REACH OF THE DEFECT, which is what keeps it off the release list.**
   * Large COORDINATES are not the trigger; large LENGTHS are. A site plan in state
   * plane coordinates is unaffected.
   */
  it("⚠ ordinary geometry far from the origin is unaffected at every magnitude", () => {
    for (const ox of [1e7, 1e9, 1e12]) {
      const shifted: Segment[] = [
        { a: { x: ox - 5, y: 0 }, b: { x: ox + 25, y: 0 } },
        { a: { x: ox + 0, y: 0 }, b: { x: ox + 10, y: 10 } },
        { a: { x: ox + 20, y: 0 }, b: { x: ox + 10, y: 10 } },
      ];
      const f = faces(buildArrangement(shifted, 0));
      expect(f.length, `a drawing at ${ox} lost its face — the defect is wider than measured`).toBe(1);
      expect(Math.abs(signedArea(f[0]))).toBeCloseTo(100, 4);
    }
  });
});
