import { describe, expect, it } from "vitest";
import { alignmentAt, upright } from "./blockAlign";
import { makeArc, makeCircle, makeLine, makePolyline } from "./entity";
import { pt } from "../geometry/vec";

/**
 * §7.4's ALIGNMENT — a door dropped near a wall turns to lie along it.
 *
 * ⚠⚠ Nothing here is new machinery: the direction of a straight thing at a point
 * is §5.7's PARALLEL snap's own question and how far away it is is the snap
 * engine's. These tests are about the COMPOSITION — which thing wins, how close
 * is close enough, and which way up the answer comes out.
 */

const DEG = Math.PI / 180;
const deg = (rad: number) => Math.round((rad / DEG) * 1e6) / 1e6;

describe("which way the geometry near a point runs", () => {
  it("takes a line's direction", () => {
    const wall = makeLine("w", pt(0, 0), pt(10, 0), "0");
    expect(deg(alignmentAt([wall], pt(5, 0.5), 2)!)).toBe(0);
  });

  it("and a sloping one's", () => {
    const wall = makeLine("w", pt(0, 0), pt(10, 10), "0");
    expect(deg(alignmentAt([wall], pt(5, 5), 2)!)).toBe(45);
  });

  it("⚠ picks the NEAREST of several, not the first", () => {
    const far = makeLine("a", pt(0, 20), pt(10, 20), "0");
    const near = makeLine("b", pt(0, 0), pt(10, 10), "0");
    expect(deg(alignmentAt([far, near], pt(5, 5), 3)!)).toBe(45);
    // And the other way round, so it is the distance deciding and not the order.
    expect(deg(alignmentAt([near, far], pt(5, 19.5), 3)!)).toBe(0);
  });

  it("finds the right SEGMENT of a polyline", () => {
    const wall = makePolyline(
      "p",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
      ],
      false,
      "0",
    );
    expect(deg(alignmentAt([wall], pt(5, 0.2), 2)!)).toBe(0);
    expect(deg(alignmentAt([wall], pt(9.8, 5), 2)!)).toBe(90);
  });
});

describe("⚠⚠ what gets NO alignment", () => {
  it("nothing within the tolerance", () => {
    const wall = makeLine("w", pt(0, 0), pt(10, 0), "0");
    expect(alignmentAt([wall], pt(5, 40), 2)).toBeNull();
  });

  it("an empty drawing", () => {
    expect(alignmentAt([], pt(0, 0), 10)).toBeNull();
  });

  it("⚠⚠ a CURVE, even one that is nearer than the wall behind it", () => {
    /**
     * A circle has no direction, and it is NEARER here than the wall behind it.
     * One that claimed the best-distance slot and only then turned out to have
     * no direction would leave the symbol unaligned beside a wall it is plainly
     * touching, so the check has to come above that assignment.
     *
     * ⚠ It does NOT have to come above the distance calculation, which is what
     * the first version of this comment claimed — a mutant that moved it down
     * one line survived, and a mutant that moved it below the ASSIGNMENT dies
     * here. The two are worth telling apart or the ordering gets preserved as a
     * superstition rather than as a reason.
     */
    const circle = makeCircle("c", pt(5, 0), 0.4, "0");
    const wall = makeLine("w", pt(0, 2), pt(10, 2), "0");
    expect(alignmentAt([circle, wall], pt(5, 0.5), 3)).not.toBeNull();
    expect(deg(alignmentAt([circle, wall], pt(5, 0.5), 3)!)).toBe(0);
  });

  it("⚠ and an ARC, which is the same case with a different entity", () => {
    const arc = makeArc("a", { center: pt(5, 0), radius: 0.4, startAngle: 0, endAngle: Math.PI }, "0");
    expect(alignmentAt([arc], pt(5, 0.5), 3)).toBeNull();
  });
});

describe("⚠⚠ the answer is kept UPRIGHT", () => {
  /**
   * A line has no preferred end — `directionAt` says so in as many words — so a
   * wall drawn right-to-left must not arrive with the symbol upside down. There
   * is nothing in an unsigned direction that could say which way was meant.
   */
  it("a wall drawn backwards gives the same angle as one drawn forwards", () => {
    const forwards = makeLine("f", pt(0, 0), pt(10, 0), "0");
    const backwards = makeLine("b", pt(10, 0), pt(0, 0), "0");
    expect(alignmentAt([forwards], pt(5, 0.5), 2)).toBe(alignmentAt([backwards], pt(5, 0.5), 2));
  });

  it("folds into (-90, 90]", () => {
    expect(deg(upright(0))).toBe(0);
    expect(deg(upright(45 * DEG))).toBe(45);
    expect(deg(upright(90 * DEG))).toBe(90);
    expect(deg(upright(135 * DEG))).toBe(-45);
    expect(deg(upright(180 * DEG))).toBe(0);
    expect(deg(upright(-135 * DEG))).toBe(45);
  });

  it("⚠ and survives an angle that has been round several times", () => {
    // Rotations accumulate; an angle is not guaranteed to arrive normalised.
    expect(deg(upright(45 * DEG + 4 * Math.PI))).toBe(45);
    expect(deg(upright(135 * DEG - 6 * Math.PI))).toBe(-45);
  });

  it("⚠ 90 stays 90 rather than flipping to -90", () => {
    // The interval is half-open on purpose: a symbol on a vertical wall has to
    // land on ONE of the two right angles, deterministically, or two identical
    // insertions would disagree.
    expect(deg(upright(90 * DEG))).toBe(90);
    expect(deg(upright(-90 * DEG))).toBe(90);
  });
});
