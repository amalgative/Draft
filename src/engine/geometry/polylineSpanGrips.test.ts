import { describe, expect, it } from "vitest";
import { applyGripStretch, gripRoles } from "./gripEdit";
import { gripPoints, makePolyline, type PolyVertex } from "../scene/entity";
import { pt } from "./vec";

/**
 * §6.11's SPAN grips — pushing and pulling a whole side.
 *
 * ⚠ **Reported in use: grip-editing a rectangle did not hold its form.**
 * A rectangle is a CLOSED FOUR-VERTEX POLYLINE (§5.5 — "there is no rectangle
 * primitive"), and only its corners had grips, so the only edit available turned
 * it into an irregular quadrilateral. That much is the conventional behaviour for
 * a corner too; what was missing is the side grip other CAD programs also have.
 *
 * A span grip moves BOTH its endpoints by the same delta, which is what makes a
 * side push and pull instead of shearing.
 */

const V = (x: number, y: number, bulge = 0): PolyVertex => ({ x, y, bulge });

/** The rectangle the report is about: 0,0 → 100,60, closed, four vertices. */
const rect = () =>
  makePolyline("R", [V(0, 0), V(100, 0), V(100, 60), V(0, 60)], true, "0");

describe("what grips a polyline has", () => {
  it("VERTICES first, then one midpoint per span", () => {
    // The order is load-bearing: `gripRoles`, `gripPoints` and `gripPointsOf` are
    // three arrays that must agree index for index, and vertices-then-spans is
    // what keeps every existing vertex index where it was.
    const points = gripPoints(rect());
    expect(points).toHaveLength(8);
    expect(points.slice(0, 4)).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 60 },
      { x: 0, y: 60 },
    ]);
    expect(points.slice(4)).toEqual([
      { x: 50, y: 0 },
      { x: 100, y: 30 },
      { x: 50, y: 60 },
      { x: 0, y: 30 },
    ]);
  });

  it("⚠ a CLOSED polyline has a grip on its closing span and an open one does not", () => {
    // The one-off that an open-only fixture cannot see.
    const open = makePolyline("O", [V(0, 0), V(10, 0), V(10, 10)], false, "0");
    const closed = makePolyline("C", [V(0, 0), V(10, 0), V(10, 10)], true, "0");
    expect(gripPoints(open)).toHaveLength(3 + 2);
    expect(gripPoints(closed)).toHaveLength(3 + 3);
    // And the extra one is the midpoint of the span back to the start.
    expect(gripPoints(closed)[5]).toEqual({ x: 5, y: 5 });
  });

  it("⚠ a BULGED span's grip is on the ARC, not on the chord", () => {
    // §6.11's own rule, from the ellipse note: "a grip that is not on the entity
    // is a grip a drafter cannot find". A semicircle's chord midpoint is at the
    // centre of the circle — as far off the curve as it is possible to be.
    const semi = makePolyline("S", [V(0, 0, 1), V(10, 0)], false, "0");
    const grip = gripPoints(semi)[2];
    expect(grip.x).toBeCloseTo(5, 9);
    // A bulge of 1 is a half-circle of radius 5, so the arc's midpoint is 5 off
    // the chord — not on it.
    expect(Math.abs(grip.y)).toBeCloseTo(5, 9);
  });

  it("has a role for every grip, vertices then SPANS", () => {
    // ⚠ These were `midpoint`, which is the role meaning "moves the whole
    // entity". A span grip moves one side of a path that stays put around it —
    // the opposite — and `gripPick.ts` joins coincident grips on exactly that
    // distinction, so the word decided whether a line drawn to a rectangle's
    // side moved with it.
    expect(gripRoles(rect())).toEqual([
      "vertex",
      "vertex",
      "vertex",
      "vertex",
      "span",
      "span",
      "span",
      "span",
    ]);
  });

  it("gives a two-vertex polyline one span, and a one-vertex one none", () => {
    expect(gripPoints(makePolyline("A", [V(0, 0), V(4, 0)], false, "0"))).toHaveLength(3);
    expect(gripPoints(makePolyline("B", [V(0, 0)], false, "0"))).toHaveLength(1);
  });
});

describe("dragging a span grip", () => {
  it("⚠ moves the WHOLE side, so the rectangle holds its form", () => {
    // The report, as a claim. Grip 5 is the right-hand side's midpoint at
    // (100, 30); pulling it to x = 70 must take both right-hand corners with it
    // and leave the left-hand ones alone.
    const next = applyGripStretch(rect(), 5, pt(70, 30));
    expect(next).not.toBeNull();
    expect(next!.type).toBe("polyline");
    const vs = (next as Extract<typeof next, { type: "polyline" }>).vertices;
    expect(vs.map((v) => [v.x, v.y])).toEqual([
      [0, 0],
      [70, 0],
      [70, 60],
      [0, 60],
    ]);
  });

  it("⚠ carries the side SIDEWAYS too — it is a move, not a perpendicular push", () => {
    // Deliberate, and the conventional behaviour: the grip is a handle on the side and
    // the side follows it exactly. Ortho is what makes a drag square when a
    // drafter wants it square, which is what Ortho is for everywhere else.
    const next = applyGripStretch(rect(), 5, pt(120, 45));
    const vs = (next as Extract<typeof next, { type: "polyline" }>).vertices;
    // Both right-hand corners moved by the SAME delta (+20, +15).
    expect(vs[1]).toMatchObject({ x: 120, y: 15 });
    expect(vs[2]).toMatchObject({ x: 120, y: 75 });
    // The left-hand ones did not move at all.
    expect(vs[0]).toMatchObject({ x: 0, y: 0 });
    expect(vs[3]).toMatchObject({ x: 0, y: 60 });
  });

  it("⚠ moves the CLOSING span's two ends, which wrap around the vertex list", () => {
    // Grip 7 is the left-hand side, whose span runs from the LAST vertex back to
    // the FIRST. An implementation that took `span + 1` without wrapping would
    // move vertex 4, which does not exist — or throw.
    const next = applyGripStretch(rect(), 7, pt(-20, 30));
    const vs = (next as Extract<typeof next, { type: "polyline" }>).vertices;
    expect(vs[3]).toMatchObject({ x: -20, y: 60 });
    expect(vs[0]).toMatchObject({ x: -20, y: 0 });
    expect(vs[1]).toMatchObject({ x: 100, y: 0 });
  });

  it("keeps the BULGE, so pushing a curved side carries the curve rigidly", () => {
    const curved = makePolyline("K", [V(0, 0, 0.5), V(10, 0), V(10, 10)], false, "0");
    const before = curved.vertices[0].bulge;
    const next = applyGripStretch(curved, 3, pt(5, 4));
    const vs = (next as Extract<typeof next, { type: "polyline" }>).vertices;
    expect(vs[0].bulge).toBe(before);
    expect(vs[1].bulge).toBe(curved.vertices[1].bulge);
  });

  it("refuses a push that collapses a neighbouring span", () => {
    // The same degeneracy a vertex drag refuses: a span of zero length has no
    // direction, and a bulge on one has no arc.
    const r = rect();
    // Push the right side all the way onto the left one.
    expect(applyGripStretch(r, 5, pt(0, 30))).toBeNull();
  });

  it("refuses an index past the last span", () => {
    expect(applyGripStretch(rect(), 8, pt(1, 1))).toBeNull();
    expect(applyGripStretch(rect(), -1, pt(1, 1))).toBeNull();
  });

  it("still moves a single VERTEX when a vertex grip is dragged", () => {
    // The vacuity guard for the whole file: adding span grips must not have
    // changed what a corner does.
    const next = applyGripStretch(rect(), 2, pt(120, 80));
    const vs = (next as Extract<typeof next, { type: "polyline" }>).vertices;
    expect(vs.map((v) => [v.x, v.y])).toEqual([
      [0, 0],
      [100, 0],
      [120, 80],
      [0, 60],
    ]);
  });
});
