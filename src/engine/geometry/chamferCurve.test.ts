import { describe, expect, it } from "vitest";
import { chamferBetween, chamferCorner, stepBack, type ChamferCurve } from "./chamferCurve";
import { dist, pt } from "./vec";

/**
 * Chamfering against ARCS (spec.md §6.9, §1.7's last fillet gap).
 *
 * The claim every test here rests on is the DECISION the module was written to
 * make: a chamfer distance along a curve is its ARC LENGTH, not the chord from
 * the corner. So the checks are on arc length — the step-back point is `d/R`
 * radians round, and the chord to it is SHORTER than `d` by exactly as much as
 * the curvature bends it.
 */

/** A quarter circle of radius 10, centred on the origin, from +X round to +Y. */
const quarter = (over: Partial<Extract<ChamferCurve, { kind: "arc" }>> = {}) =>
  ({
    kind: "arc",
    centre: pt(0, 0),
    radius: 10,
    startAngle: 0,
    endAngle: Math.PI / 2,
    ...over,
  }) as ChamferCurve;

/** The x axis from the origin out to x = 40, meeting the arc at (10, 0). */
const axis: ChamferCurve = { kind: "line", a: pt(0, 0), b: pt(40, 0) };

const ok = (r: ReturnType<typeof chamferBetween>) => {
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  return r.result;
};
const refusal = (r: ReturnType<typeof chamferBetween>) => {
  if (r.ok) throw new Error("expected a refusal");
  return r.reason;
};

describe("the distance is ARC LENGTH, which is the whole decision", () => {
  it("steps a tenth of a radian round for a distance of one on a radius of ten", () => {
    const arc = quarter();
    // The corner at (10, 0); the pick further round, so the kept side is CCW.
    const p = stepBack(arc, pt(10, 0), pt(7, 7), 1);
    expect(typeof p).not.toBe("string");
    if (typeof p === "string") return;
    // d/R = 0.1 rad.
    expect(Math.atan2(p.y, p.x)).toBeCloseTo(0.1, 9);
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(10, 9);
  });

  it("is NOT the chord, and the difference is measurable", () => {
    // A chord reading would put the point 1.0 from the corner; arc length puts
    // it 1.0 ALONG, so the chord to it is shorter — 2R·sin(d/2R).
    const arc = quarter();
    const p = stepBack(arc, pt(10, 0), pt(7, 7), 4) as { x: number; y: number };
    expect(dist(p, pt(10, 0))).toBeCloseTo(2 * 10 * Math.sin(4 / 20), 9);
    expect(dist(p, pt(10, 0))).toBeLessThan(4);
  });

  it("reduces to the straight-line answer on a line", () => {
    // Which is the reason the ambiguity never came up before: for a line the two
    // readings are the same number.
    const p = stepBack(axis, pt(0, 0), pt(20, 0), 7) as { x: number; y: number };
    expect(p).toEqual(pt(7, 0));
  });

  it("steps toward the PICK, not along the line's own direction", () => {
    // The same line written backwards. Its stored direction now points away
    // from the pick, so a step that followed the direction instead of the pick
    // would go the wrong way — and the two differ only when the line happens to
    // have been drawn against the picked side.
    const backwards: ChamferCurve = { kind: "line", a: pt(40, 0), b: pt(0, 0) };
    expect(stepBack(backwards, pt(10, 0), pt(20, 0), 3)).toEqual(pt(13, 0));
    expect(stepBack(axis, pt(10, 0), pt(20, 0), 3)).toEqual(pt(13, 0));
  });

  it("refuses a distance longer than the ARC has to give, not than a chord could", () => {
    // The quarter is 10·π/2 ≈ 15.7 long. A chord reading would refuse anything
    // over 2R = 20 and accept 16; arc length refuses 16 and accepts 15.
    const arc = quarter();
    expect(stepBack(arc, pt(10, 0), pt(7, 7), 15)).not.toBe("too-large");
    expect(stepBack(arc, pt(10, 0), pt(7, 7), 16)).toBe("too-large");
  });

  it("measures the arc it has on the PICKED side only", () => {
    // A half circle picked near one end has a quarter's worth of arc on that
    // side of a corner in the middle, not the whole thing.
    const half = quarter({ endAngle: Math.PI });
    // Corner at the top (0, 10); the pick to its CCW side, toward (−10, 0).
    const available = 10 * (Math.PI / 2);
    expect(stepBack(half, pt(0, 10), pt(-7, 7), available - 0.01)).not.toBe("too-large");
    expect(stepBack(half, pt(0, 10), pt(-7, 7), available + 0.01)).toBe("too-large");
  });

  it("steps the OTHER way when the pick is on the other side of the corner", () => {
    const half = quarter({ endAngle: Math.PI });
    const ccw = stepBack(half, pt(0, 10), pt(-7, 7), 1) as { x: number; y: number };
    const cw = stepBack(half, pt(0, 10), pt(7, 7), 1) as { x: number; y: number };
    // Both a tenth of a radian from the top, in opposite directions.
    expect(Math.atan2(ccw.y, ccw.x)).toBeCloseTo(Math.PI / 2 + 0.1, 9);
    expect(Math.atan2(cw.y, cw.x)).toBeCloseTo(Math.PI / 2 - 0.1, 9);
  });
});

describe("the corner the picks are pointing at", () => {
  it("finds where a line crosses an arc", () => {
    const at = chamferCorner(axis, quarter(), pt(20, 0), pt(7, 7))!;
    expect(at.x).toBeCloseTo(10, 9);
    expect(at.y).toBeCloseTo(0, 9);
  });

  it("chooses BETWEEN two crossings by the picks, not by chance", () => {
    // A line through the middle of a full circle crosses it twice. Which corner
    // is meant is what the picks say — §6.9's rule one step earlier.
    const circle = quarter({ startAngle: 0, endAngle: 0 });
    const through: ChamferCurve = { kind: "line", a: pt(-40, 0), b: pt(40, 0) };
    expect(chamferCorner(through, circle, pt(20, 0), pt(9, 4))!.x).toBeCloseTo(10, 9);
    expect(chamferCorner(through, circle, pt(-20, 0), pt(-9, 4))!.x).toBeCloseTo(-10, 9);
  });

  it("uses BOTH picks, so one that cannot decide is not the one deciding", () => {
    // The line picked exactly halfway between the two crossings says nothing
    // about which is meant; the pick on the circle does. Scored on one pick
    // alone this falls back to whichever crossing the solver happened to list
    // first, which is not a decision at all.
    const circle = quarter({ startAngle: 0, endAngle: 0 });
    const through: ChamferCurve = { kind: "line", a: pt(-40, 0), b: pt(40, 0) };
    expect(chamferCorner(through, circle, pt(0, 0), pt(9, 4))!.x).toBeCloseTo(10, 9);
    expect(chamferCorner(through, circle, pt(0, 0), pt(-9, 4))!.x).toBeCloseTo(-10, 9);
  });

  it("finds nothing when the two never meet", () => {
    const away: ChamferCurve = { kind: "line", a: pt(-40, 50), b: pt(40, 50) };
    expect(chamferCorner(away, quarter(), pt(0, 50), pt(7, 7))).toBeNull();
    expect(refusal(chamferBetween(away, quarter(), pt(0, 50), pt(7, 7), 1, 1))).toBe("no-corner");
  });

  it("crosses two arcs where their circles do", () => {
    const a = quarter({ startAngle: -Math.PI / 2, endAngle: Math.PI / 2 });
    const b = quarter({ centre: pt(16, 0), radius: 10, startAngle: Math.PI / 2, endAngle: (3 * Math.PI) / 2 });
    // x = 8 by symmetry, y = ±6.
    const upper = chamferCorner(a, b, pt(9, 5), pt(8, 5))!;
    expect(upper.x).toBeCloseTo(8, 9);
    expect(upper.y).toBeCloseTo(6, 9);
    const lower = chamferCorner(a, b, pt(9, -5), pt(8, -5))!;
    expect(lower.y).toBeCloseTo(-6, 9);
  });
});

describe("the whole chamfer", () => {
  it("cuts both sides and leaves a connector between them", () => {
    const sol = ok(chamferBetween(axis, quarter(), pt(20, 0), pt(7, 7), 3, 3));
    expect(sol.at.x).toBeCloseTo(10, 9);
    // On the line: three along it from the corner, away from the arc.
    expect(sol.t1).toEqual(pt(13, 0));
    // On the arc: three of ARC LENGTH round, so 0.3 rad.
    expect(Math.atan2(sol.t2.y, sol.t2.x)).toBeCloseTo(0.3, 9);
  });

  it("honours the two distances INDEPENDENTLY and in pick order", () => {
    const sol = ok(chamferBetween(axis, quarter(), pt(20, 0), pt(7, 7), 2, 5));
    expect(sol.t1).toEqual(pt(12, 0));
    expect(Math.atan2(sol.t2.y, sol.t2.x)).toBeCloseTo(0.5, 9);
  });

  it("refuses when either side has too little to give", () => {
    // The line runs only 40 from the origin, so 31 past the corner at x = 10 is
    // one more than it has.
    expect(refusal(chamferBetween(axis, quarter(), pt(20, 0), pt(7, 7), 31, 1))).toBe("too-large");
    expect(refusal(chamferBetween(axis, quarter(), pt(20, 0), pt(7, 7), 1, 99))).toBe("too-large");
  });

  it("refuses a corner that is not ON the arc", () => {
    // The line meets the arc's CIRCLE at (−10, 0), which is off the quarter.
    const left: ChamferCurve = { kind: "line", a: pt(-40, 0), b: pt(-5, 0) };
    expect(refusal(chamferBetween(left, quarter(), pt(-20, 0), pt(7, 7), 1, 1))).toBe("off-arc");
  });

  it("gives a zero-length connector for two zero distances — the clean corner", () => {
    // §6.9: "zero distance is a feature, not an error". Both step-backs land on
    // the corner, so the caller adds nothing and the two simply meet.
    const sol = ok(chamferBetween(axis, quarter(), pt(20, 0), pt(7, 7), 0, 0));
    expect(dist(sol.t1, sol.t2)).toBeCloseTo(0, 9);
    expect(sol.t1.x).toBeCloseTo(10, 9);
  });

  it("refuses a NEGATIVE distance rather than stepping backwards", () => {
    expect(refusal(chamferBetween(axis, quarter(), pt(20, 0), pt(7, 7), -1, 1))).toBe("degenerate");
  });
});
