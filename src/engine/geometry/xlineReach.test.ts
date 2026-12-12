import { describe, expect, it } from "vitest";
import { intersectEntities } from "./curveIntersect";
import { DEFAULT_APPEARANCE, makeCircle, makeLine, type Entity } from "../scene/entity";
import { pt } from "./vec";

/**
 * ⛔⛔ **THE INTERSECTION SNAP SILENTLY MISSED CROSSINGS IN A LARGE DRAWING.**
 *
 * An infinite line has to become a segment for the intersection family, and
 * `curvesOf` built that segment from a CONSTANT ±1e7 box — under a comment saying
 * the reach was *"derived from where the other geometry is, so a crossing this
 * misses is one that does not exist within reach of anything in the drawing."*
 * Every clause of that was true except the first, and the first is what made the
 * rest false.
 *
 * ⚠⚠ **Measured before the fix**: a crossing at 1e8 was found, one at **1.2e8 was
 * missed**, and so was everything beyond it. 1.13e8 mm is 113 km — a survey or
 * site drawing in millimetres reaches that.
 *
 * ⚠ The reach now comes from the OTHER entity's bounds, which is what the comment
 * always claimed. A comment describing an intention reads exactly like one
 * describing behaviour.
 */
const LAYER = "0";
const xline = (at = pt(0, 0), dir = pt(1, 0), ray?: boolean): Entity => ({
  id: "x",
  type: "xline",
  at,
  dir,
  ...(ray ? { ray: true } : {}),
  layerId: LAYER,
  ...DEFAULT_APPEARANCE,
});

/** A short vertical line crossing y=0 at x — so the crossing is exactly (x, 0). */
const crosserAt = (x: number) => makeLine("c", pt(x, -5), pt(x, 5), LAYER);

describe("⛔ an xline reaches the geometry it is being crossed with", () => {
  /** ⚠ Vacuity: the near case must work, or every assertion below is about nothing. */
  it("⚠ a crossing close to the line is found", () => {
    const hits = intersectEntities(xline(), crosserAt(100));
    expect(hits).toHaveLength(1);
    expect(hits[0].x).toBeCloseTo(100, 6);
  });

  /**
   * ⛔⛔ **THE DEFECT.** Every one of these was MISSED before 2026-09-17, and the
   * snap simply offered nothing — no refusal, no warning, no note in a report.
   */
  it("⛔⛔ a crossing far past the old ±1e7 box is found, and lands in the right place", () => {
    for (const x of [1.2e8, 2e8, 1e9, 1e10]) {
      const hits = intersectEntities(xline(), crosserAt(x));
      expect(hits, `no crossing found at ${x.toExponential()}`).toHaveLength(1);
      // ⚠ Found is not enough — a stand-in that reached but drifted would pass a
      // length check and put the snap somewhere the drafter did not click.
      expect(hits[0].x / x, `the crossing at ${x.toExponential()} landed elsewhere`).toBeCloseTo(
        1,
        9,
      );
      expect(hits[0].y).toBeCloseTo(0, 3);
    }
  });

  it("⚠ it works the other way round too — argument order must not matter", () => {
    expect(intersectEntities(crosserAt(1e9), xline())).toHaveLength(1);
  });

  /** ⚠ A curve, not just a segment — the same stand-in feeds every pairing. */
  it("⚠ a distant CIRCLE is crossed too", () => {
    const hits = intersectEntities(xline(), makeCircle("o", pt(1e9, 0), 50, LAYER));
    expect(hits).toHaveLength(2);
  });

  /**
   * ⛔⛔ **TWO INFINITE LINES: bounds are infinite both ways.** Handing
   * `asLongSegment` an infinite span would produce NaN endpoints and, worse, a
   * plausible empty result. The constant is the fallback for exactly this.
   */
  it("⛔⛔ two xlines still cross, and do not produce NaN", () => {
    const a = xline(pt(0, 0), pt(1, 0));
    const b: Entity = { ...xline(pt(0, 0), pt(0, 1)), id: "y" };
    const hits = intersectEntities(a, b);
    expect(hits).toHaveLength(1);
    expect(Number.isFinite(hits[0].x) && Number.isFinite(hits[0].y), "NaN crossing").toBe(true);
    expect(hits[0].x).toBeCloseTo(0, 6);
  });

  /**
   * ⚠ A RAY stops at its start. Deriving a longer reach must not make it infinite
   * in the direction it does not go — a wider search is not a different geometry.
   */
  it("⚠ a RAY pointing away still misses, however far the other geometry is", () => {
    const away = xline(pt(0, 0), pt(-1, 0), true);
    expect(intersectEntities(away, crosserAt(1e9)), "a ray was treated as a full line").toEqual([]);
  });
});
