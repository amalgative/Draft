import { describe, expect, it } from "vitest";
import { acquireParallel, directionAt, parallelPoint, MAX_PARALLEL_REFS } from "./parallel";
import { makeArc, makeCircle, makeLine, makePolyline } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * §2.5's PARALLEL — the direction it copies, and the line it offers.
 *
 * The two halves are tested apart because they fail apart: acquiring the wrong
 * segment of a polyline and projecting onto the wrong side of a base point are
 * different defects, and a fixture that exercised both at once could not say
 * which one had moved.
 */
const L = "0";
const v = (x: number, y: number, bulge = 0) => ({ ...pt(x, y), bulge });
const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) < tol;

describe("the direction a hover acquires", () => {
  it("takes a line's own direction", () => {
    const d = directionAt(makeLine("l", pt(0, 0), pt(10, 10), L), pt(5, 5))!;
    expect(near(d.x, Math.SQRT1_2)).toBe(true);
    expect(near(d.y, Math.SQRT1_2)).toBe(true);
  });

  it("takes the polyline SEGMENT under the cursor, not the first one", () => {
    // An L: the first span runs along +x, the second along +y. Hovering near the
    // second must give the second — resolving it later, when the cursor has moved
    // away, is exactly what this snap cannot do.
    const e = makePolyline("p", [v(0, 0), v(10, 0), v(10, 10)], false, L);
    const first = directionAt(e, pt(5, 0.2))!;
    expect(near(first.x, 1)).toBe(true);
    expect(near(first.y, 0)).toBe(true);
    const second = directionAt(e, pt(9.8, 6))!;
    expect(near(second.x, 0)).toBe(true);
    expect(near(second.y, 1)).toBe(true);
  });

  it("acquires NOTHING from a curve — it has no single direction", () => {
    expect(directionAt(makeCircle("c", pt(0, 0), 5, L), pt(5, 0))).toBeNull();
    expect(
      directionAt(makeArc("a", { center: pt(0, 0), radius: 5, startAngle: 0, endAngle: 1 }, L), pt(5, 0)),
    ).toBeNull();
  });

  it("skips a BULGED span and takes the straight one", () => {
    // The first span is an arc, the second is straight. Hovering the arc gives
    // the straight span's direction rather than a tangent — which is the honest
    // answer, because a tangent is only that curve's direction at one point.
    const e = makePolyline("p", [v(0, 0, 1), v(10, 0), v(10, 10)], false, L);
    const d = directionAt(e, pt(5, 4))!;
    expect(near(d.x, 0)).toBe(true);
    expect(near(d.y, 1)).toBe(true);
  });
});

describe("the line it offers", () => {
  const base = pt(0, 0);
  const east = pt(1, 0);

  it("projects the cursor onto the line through the base point", () => {
    const p = parallelPoint(base, east, pt(7, 3))!;
    expect(near(p.x, 7)).toBe(true);
    expect(near(p.y, 0)).toBe(true);
  });

  it("runs BOTH WAYS — a reference direction has no preferred end", () => {
    // The same wall traced the other way must offer the same line, or the snap
    // would depend on which end happened to be the entity's `a`.
    const forward = parallelPoint(base, east, pt(-7, 3))!;
    const backward = parallelPoint(base, pt(-1, 0), pt(-7, 3))!;
    expect(near(forward.x, -7)).toBe(true);
    expect(near(forward.x, backward.x)).toBe(true);
    expect(near(forward.y, backward.y)).toBe(true);
  });

  it("refuses AT the base point — that point is already placed", () => {
    // Perpendicular to the direction, so the projection lands exactly on base.
    expect(parallelPoint(base, east, pt(0, 9))).toBeNull();
  });

  it("refuses a degenerate direction rather than answering NaN", () => {
    expect(parallelPoint(base, pt(0, 0), pt(5, 5))).toBeNull();
  });
});

describe("acquisition keeps what a drafter is aiming with", () => {
  const ref = (id: string, x: number, y: number) => ({ dir: pt(x, y), entityId: id });

  it("re-hovering the same entity REPLACES rather than adding a duplicate", () => {
    const one = acquireParallel([], ref("a", 1, 0));
    const again = acquireParallel(one, ref("a", 0, 1));
    expect(again).toHaveLength(1);
    expect(again[0].dir.y).toBe(1);
  });

  it("keeps the most recent, capped", () => {
    let refs = acquireParallel([], ref("a", 1, 0));
    refs = acquireParallel(refs, ref("b", 0, 1));
    refs = acquireParallel(refs, ref("c", 1, 1));
    expect(refs).toHaveLength(MAX_PARALLEL_REFS);
    expect(refs.map((r) => r.entityId)).toEqual(["c", "b"]);
  });
});
