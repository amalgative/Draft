import { describe, expect, it } from "vitest";
import { alongPath, isRefusal, polar, rectangular, startsAtSource, type Placement } from "./array";
import { pt, type Point } from "../geometry/vec";

/**
 * What an ARRAY is, as geometry (spec.md §6.10).
 *
 * The three types differ only in where the items go, so these tests are about
 * exactly that: positions, ordering, and the two rules that are easy to get
 * plausibly wrong — how a full sweep divides differently from a partial one, and
 * whether a divided path occupies both its ends.
 */

const ok = (r: Placement[] | { refused: string }): Placement[] => {
  if (isRefusal(r)) throw new Error(`refused: ${r.refused}`);
  return r;
};
const why = (r: Placement[] | { refused: string }): string => {
  if (!isRefusal(r)) throw new Error("expected a refusal");
  return r.refused;
};
/** Rounded, and with negative zero normalised — `toEqual` tells -0 from 0. */
const at = (p: Placement): [number, number] => {
  const r = (v: number) => (Math.round(v * 1e6) / 1e6) + 0 || 0;
  return [r(p.offset.x), r(p.offset.y)];
};

describe("rectangular", () => {
  it("places columns then rows, in reading order", () => {
    // Row-major is not cosmetic: §6.10 lets individual items be repositioned or
    // deleted, so "the third one" has to mean what a drafter counts.
    const got = ok(rectangular(3, 2, 10, 5));
    expect(got).toHaveLength(6);
    expect(got.map(at)).toEqual([
      [0, 0],
      [10, 0],
      [20, 0],
      [0, 5],
      [10, 5],
      [20, 5],
    ]);
  });

  it("starts at the source, so the first item IS the object", () => {
    expect(startsAtSource(ok(rectangular(4, 4, 3, 3)))).toBe(true);
  });

  it("turns nothing — a rectangular array is a grid, not a fan", () => {
    expect(ok(rectangular(3, 3, 1, 1)).every((p) => p.turn === 0)).toBe(true);
  });

  it("grows the other way on NEGATIVE spacing", () => {
    // Direction lives in the sign of the spacing, as it does in other CAD programs: a
    // drafter who types −2400 for the row offset means it.
    expect(ok(rectangular(2, 2, -10, -5)).map(at)).toEqual([
      [0, 0],
      [-10, 0],
      [0, -5],
      [-10, -5],
    ]);
  });

  it("makes a single ROW or a single COLUMN", () => {
    expect(ok(rectangular(4, 1, 10, 0))).toHaveLength(4);
    expect(ok(rectangular(1, 4, 0, 10))).toHaveLength(4);
  });

  it("refuses a spacing of zero along an axis it actually uses", () => {
    // And only then: a single row does not care what the ROW spacing is, and
    // refusing it would make `4 x 1` impossible to ask for.
    expect(why(rectangular(3, 1, 0, 5))).toMatch(/column spacing is zero/);
    expect(why(rectangular(1, 3, 5, 0))).toMatch(/row spacing is zero/);
    expect(isRefusal(rectangular(3, 1, 5, 0))).toBe(false);
  });

  it("refuses counts that are not whole, positive numbers", () => {
    expect(why(rectangular(2.5, 2, 1, 1))).toMatch(/whole number/);
    expect(why(rectangular(0, 2, 1, 1))).toMatch(/at least one/);
    expect(why(rectangular(2, -1, 1, 1))).toMatch(/at least one/);
  });

  it("refuses one by one, which is not an array", () => {
    expect(why(rectangular(1, 1, 10, 10))).toMatch(/just the object itself/);
  });
});

describe("polar", () => {
  const centre = pt(0, 0);
  const source = pt(10, 0);

  it("divides a FULL circle by the count", () => {
    // Four items at 0°, 90°, 180°, 270° — the last item must not land back on
    // the first, which is what dividing by count − 1 would do.
    const got = ok(polar(source, centre, 4, Math.PI * 2, false));
    expect(got).toHaveLength(4);
    expect(got.map(at)).toEqual([
      [0, 0],
      [-10, 10],
      [-20, 0],
      [-10, -10],
    ]);
  });

  it("divides a PARTIAL sweep by the gaps, so both ends are occupied", () => {
    // Three items across 90°: at 0°, 45° and 90°. Dividing by the count would
    // put the last at 60° and leave the arc a drafter specified unfinished.
    const got = ok(polar(source, centre, 3, Math.PI / 2, false));
    expect(got).toHaveLength(3);
    const last = got[2];
    expect(last.offset.x).toBeCloseTo(-10, 9);
    expect(last.offset.y).toBeCloseTo(10, 9);
  });

  it("TURNS the items when asked, and not when not", () => {
    // Both answers are wanted: a ring of chairs faces the centre, a ring of
    // levelling marks stays upright and readable.
    const turning = ok(polar(source, centre, 4, Math.PI * 2, true));
    expect(turning.map((p) => Math.round((p.turn * 180) / Math.PI))).toEqual([0, 90, 180, 270]);
    const upright = ok(polar(source, centre, 4, Math.PI * 2, false));
    expect(upright.every((p) => p.turn === 0)).toBe(true);
  });

  it("goes CLOCKWISE on a negative fill", () => {
    const got = ok(polar(source, centre, 4, -Math.PI * 2, false));
    expect(at(got[1])).toEqual([-10, -10]);
  });

  it("keeps the source's own radius, wherever the centre is", () => {
    // The centre away from the origin, because with both at the origin an offset
    // and an absolute position are the same number and the fixture proves
    // nothing about which was computed.
    const got = ok(polar(pt(15, 5), pt(5, 5), 4, Math.PI * 2, false));
    const placed = got.map((p) => pt(15 + p.offset.x, 5 + p.offset.y));
    for (const q of placed) expect(Math.hypot(q.x - 5, q.y - 5)).toBeCloseTo(10, 9);
  });

  it("refuses a fill of zero", () => {
    expect(why(polar(source, centre, 4, 0, false))).toMatch(/angle to fill is zero/);
  });

  it("refuses a NON-rotating array of objects sitting on the centre", () => {
    // Every item would land in the same place. Rotating, the same arrangement is
    // a legitimate rosette, so only one of the two is refused.
    expect(why(polar(centre, centre, 6, Math.PI * 2, false))).toMatch(/on top of the last/);
    expect(isRefusal(polar(centre, centre, 6, Math.PI * 2, true))).toBe(false);
  });
});

describe("along a path", () => {
  /** A straight 100-unit path, as SWEEP would hand one over. */
  const straight: Point[] = [pt(0, 0), pt(100, 0)];
  const source = pt(0, 0);

  it("DIVIDE occupies both ends", () => {
    // Five items on a 100 path: 0, 25, 50, 75, 100. A drafter dividing a path
    // into four bays expects five posts, and dividing by the count would give
    // four gaps of 20 and leave the far end bare.
    const got = ok(alongPath(source, straight, false, { kind: "divide", count: 5 }, false));
    expect(got.map((p) => Math.round(p.offset.x))).toEqual([0, 25, 50, 75, 100]);
  });

  it("MEASURE places one every D and stops when they stop fitting", () => {
    // 100 at 30: items at 0, 30, 60, 90 — and none at 120, which is past the end.
    const got = ok(alongPath(source, straight, false, { kind: "measure", spacing: 30 }, false));
    expect(got.map((p) => Math.round(p.offset.x))).toEqual([0, 30, 60, 90]);
  });

  it("MEASURE takes the item that lands exactly on the end", () => {
    const got = ok(alongPath(source, straight, false, { kind: "measure", spacing: 25 }, false));
    expect(got.map((p) => Math.round(p.offset.x))).toEqual([0, 25, 50, 75, 100]);
  });

  it("divides a CLOSED path by the count, not by the gaps", () => {
    // The same rule a full polar sweep follows and for the same reason: the last
    // station is the first, so an item there would sit on item one.
    const square = [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)];
    const got = ok(alongPath(pt(0, 0), square, true, { kind: "divide", count: 4 }, false));
    expect(got).toHaveLength(4);
    expect(got.map(at)).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]);
  });

  it("follows the path round a CORNER", () => {
    // An L: 10 along, then 10 up. An item at distance 15 is halfway up the
    // second leg, which arithmetic on the straight-line distance would miss.
    const el = [pt(0, 0), pt(10, 0), pt(10, 10)];
    const got = ok(alongPath(pt(0, 0), el, false, { kind: "measure", spacing: 15 }, false));
    expect(at(got[1])).toEqual([10, 5]);
  });

  it("ALIGNS to the path tangent when asked", () => {
    // Measured from the path's START direction, so an item at the beginning is
    // unturned however the path is oriented in the world — the source was drawn
    // against the path as it stands.
    const el = [pt(0, 0), pt(10, 0), pt(10, 10)];
    const got = ok(alongPath(pt(0, 0), el, false, { kind: "measure", spacing: 15 }, true));
    expect(got[0].turn).toBeCloseTo(0, 9);
    expect(got[1].turn).toBeCloseTo(Math.PI / 2, 9);
  });

  it("aligns relative to the START, so a rotated path does not spin its items", () => {
    // The same L turned 90°: every item's turn is unchanged, because alignment
    // is measured against where the path sets off rather than against world east.
    const turned = [pt(0, 0), pt(0, 10), pt(-10, 10)];
    const got = ok(alongPath(pt(0, 0), turned, false, { kind: "measure", spacing: 15 }, true));
    expect(got[0].turn).toBeCloseTo(0, 9);
    expect(got[1].turn).toBeCloseTo(Math.PI / 2, 9);
  });

  it("refuses a spacing that fits nothing, naming both numbers", () => {
    const r = why(alongPath(source, straight, false, { kind: "measure", spacing: 500 }, false));
    expect(r).toMatch(/100/);
    expect(r).toMatch(/500/);
  });

  it("refuses a path with no length, and one with no second point", () => {
    expect(why(alongPath(source, [pt(5, 5), pt(5, 5)], false, { kind: "divide", count: 3 }, false)))
      .toMatch(/no length/);
    expect(why(alongPath(source, [pt(0, 0)], false, { kind: "divide", count: 3 }, false)))
      .toMatch(/too short/);
  });

  it("refuses a spacing of zero or less", () => {
    expect(why(alongPath(source, straight, false, { kind: "measure", spacing: 0 }, false)))
      .toMatch(/greater than zero/);
  });
});
