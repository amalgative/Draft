import { describe, expect, it } from "vitest";
import { gripsAt, isHotGrip, type GripCandidate } from "./gripPick";
import { gripRoles } from "./gripEdit";
import { makeCircle, makeLine, makePolyline, gripPoints } from "../scene/entity";
import { pt } from "./vec";

/**
 * Which grips a click makes hot (spec.md §6.11).
 *
 * ⚠ **A SHARED CORNER USED TO MOVE ONLY ONE OF ITS LINES.** Two lines drawn to a
 * common endpoint, both selected, dragged by that endpoint: the drag took the
 * first grip within tolerance and stopped, so one line followed the cursor and
 * the other stayed — tearing open the corner the drafter was moving. Reported
 * in use.
 *
 * What is asserted here is which coincident grips JOIN, because that is the whole
 * decision: the roles distinguish a grip that moves a point of a path from one
 * that moves the entity it belongs to.
 */

/** A candidate built from a real entity, so the roles are the real roles. */
function candidate(e: Parameters<typeof gripPoints>[0], id: string): GripCandidate {
  return { entityId: id, points: gripPoints(e), roles: gripRoles(e) };
}

const lineFrom = (id: string, a: ReturnType<typeof pt>, b: ReturnType<typeof pt>) =>
  candidate(makeLine(id, a, b, "0"), id);

/** A straight polyline through the given points. */
const polyThrough = (id: string, points: readonly ReturnType<typeof pt>[]) =>
  makePolyline(
    id,
    points.map((p) => ({ ...p, bulge: 0 })),
    false,
    "0",
  );

describe("a shared corner", () => {
  it("makes BOTH lines' endpoints hot", () => {
    // The reported defect, as a claim.
    const corner = pt(10, 10);
    const targets = gripsAt(
      [lineFrom("a", pt(0, 0), corner), lineFrom("b", corner, pt(20, 0))],
      corner,
      0.5,
    );
    expect(targets).toHaveLength(2);
    expect(targets.map((t) => t.entityId).sort()).toEqual(["a", "b"]);
    // Line grips are [start, midpoint, end], so it is a's END and b's START.
    expect(targets.find((t) => t.entityId === "a")!.indices).toEqual([2]);
    expect(targets.find((t) => t.entityId === "b")!.indices).toEqual([0]);
  });

  it("takes THREE lines meeting at a point, not two", () => {
    const corner = pt(5, 5);
    const targets = gripsAt(
      [
        lineFrom("a", pt(0, 0), corner),
        lineFrom("b", corner, pt(10, 0)),
        lineFrom("c", corner, pt(0, 10)),
      ],
      corner,
      0.5,
    );
    expect(targets).toHaveLength(3);
  });

  it("leaves an endpoint that is NOT at the click alone", () => {
    // The vacuity guard for every test above: the far ends must not come along.
    const corner = pt(10, 10);
    const targets = gripsAt(
      [lineFrom("a", pt(0, 0), corner), lineFrom("b", corner, pt(20, 0))],
      corner,
      0.5,
    );
    for (const t of targets) expect(t.indices).toHaveLength(1);
  });

  it("takes a POLYLINE vertex with a line's endpoint", () => {
    // §6.11's vocabulary calls a polyline's a "vertex" and a line's an
    // "endpoint"; both mean "a point of the path", so both join.
    const corner = pt(4, 4);
    const poly = polyThrough("p", [pt(0, 0), corner, pt(8, 0)]);
    const targets = gripsAt([candidate(poly, "p"), lineFrom("l", corner, pt(4, 9))], corner, 0.5);
    expect(targets.map((t) => t.entityId).sort()).toEqual(["l", "p"]);
  });

  it("⚠ takes BOTH of one polyline's vertices when the path returns to a point", () => {
    // A path drawn back through a vertex it already passed — a figure of eight, or
    // a path that returns to its start without being closed. Both vertices are at
    // the join, and moving only one tears the path open, which is the whole defect
    // this change exists to fix, arriving inside a single entity.
    //
    // *(A CLOSED polyline is NOT this case: its vertices are stored once and the
    // closing span is implied. That was the example the code first claimed, and a
    // mutation keeping only the last index per entity survived because no fixture
    // could reach the case as written.)*
    const join = pt(0, 0);
    const poly = polyThrough("p", [join, pt(6, 0), pt(6, 6), join, pt(-4, 4)]);
    const targets = gripsAt([candidate(poly, "p")], join, 0.5);
    expect(targets).toHaveLength(1);
    expect(targets[0].indices).toEqual([0, 3]);
  });

  it("nothing within tolerance is no targets at all", () => {
    const targets = gripsAt([lineFrom("a", pt(0, 0), pt(10, 10))], pt(5, 0), 0.5);
    expect(targets).toEqual([]);
  });

  it("respects the tolerance rather than snapping to the nearest", () => {
    // Grips are hit-tested in world units converted from a SCREEN size, so
    // "near" has a definite meaning and two ends 1 unit apart are not one corner.
    const targets = gripsAt(
      [lineFrom("a", pt(0, 0), pt(10, 10)), lineFrom("b", pt(11, 10), pt(20, 0))],
      pt(10, 10),
      0.5,
    );
    expect(targets.map((t) => t.entityId)).toEqual(["a"]);
  });
});

describe("which roles JOIN, and which do not", () => {
  it("⚠ a MIDPOINT does not, because dragging it moves the whole line", () => {
    // §6.11: "dragging a line's endpoint changes its length and angle while the
    // far end stays put; dragging its midpoint translates the whole line." So a
    // line whose midpoint touches another's end is not a corner, and joining them
    // would drag an entity nobody grabbed by a point that merely coincides.
    const touch = pt(5, 0);
    // `a`'s MIDPOINT is at (5, 0); `b` ENDS there.
    const targets = gripsAt(
      [lineFrom("a", pt(0, 0), pt(10, 0)), lineFrom("b", pt(5, 9), touch)],
      touch,
      0.5,
    );
    // The primary is a's midpoint, which takes nothing with it.
    expect(targets).toEqual([{ entityId: "a", indices: [1] }]);
  });

  it("⚠ and an endpoint does not pick UP a coincident midpoint either", () => {
    // The same rule read from the other side, which needs the candidate order
    // reversed — otherwise this is the test above.
    const touch = pt(5, 0);
    const targets = gripsAt(
      [lineFrom("b", pt(5, 9), touch), lineFrom("a", pt(0, 0), pt(10, 0))],
      touch,
      0.5,
    );
    expect(targets).toEqual([{ entityId: "b", indices: [2] }]);
  });

  it("⚠ a circle's QUADRANT does not join, because dragging it resizes the circle", () => {
    // Deliberately out: a line ending on a quadrant would otherwise silently
    // change the circle's radius. A different feature from moving a corner.
    const q = pt(5, 0);
    const circle = makeCircle("c", pt(0, 0), 5, "0");
    const targets = gripsAt([lineFrom("l", pt(5, 9), q), candidate(circle, "c")], q, 0.5);
    expect(targets).toEqual([{ entityId: "l", indices: [2] }]);
  });

  /**
   * ⚠⚠ **A polyline's SPAN grip DOES join, and it did not until a drafter found it.**
   *
   * A line drawn to a rectangle's CORNER moved with the corner; the same line
   * drawn to the middle of a side did not move with the side. The rule was
   * right and the ROLE WAS SPELLED `midpoint`, so the joining set excluded it by
   * name while including it by meaning — this rule joins on what a grip leaves
   * ANCHORED, and a span grip moves two vertices and anchors every other one.
   *
   * The contrast with the quadrant above is the whole distinction, and worth
   * having the two sit together: a quadrant drag changes what the circle IS, a
   * span drag changes where one side of a path SITS.
   */
  const RECT = [pt(0, 0), pt(10, 0), pt(10, 6), pt(0, 6)];
  /** A closed rectangle: 4 vertex grips, then 4 span grips. */
  const rect = (id: string) =>
    candidate(
      makePolyline(
        id,
        RECT.map((p) => ({ ...p, bulge: 0 })),
        true,
        "0",
      ),
      id,
    );

  it("joins a line's END to a rectangle's SIDE grip", () => {
    // The bottom side of the rectangle runs (0,0)→(10,0), so its span grip is at
    // (5, 0). A line drops onto it from above.
    const side = pt(5, 0);
    const targets = gripsAt([rect("r"), lineFrom("l", pt(5, 9), side)], side, 0.5);
    expect(targets).toHaveLength(2);
    // Span grips follow the four vertices, so the first side is index 4.
    expect(targets.find((t) => t.entityId === "r")!.indices).toEqual([4]);
    expect(targets.find((t) => t.entityId === "l")!.indices).toEqual([2]);
  });

  it("joins it from the OTHER side too, whichever the click finds first", () => {
    // The primary decides whether anything joins at all, so the reversed order
    // is a different code path rather than the same assertion twice — that is
    // what the midpoint pair above established.
    const side = pt(5, 0);
    const targets = gripsAt([lineFrom("l", pt(5, 9), side), rect("r")], side, 0.5);
    expect(targets).toHaveLength(2);
    expect(targets.find((t) => t.entityId === "l")!.indices).toEqual([2]);
    expect(targets.find((t) => t.entityId === "r")!.indices).toEqual([4]);
  });

  it("joins two rectangles that share a FACE, which is the same rule twice", () => {
    // Two rooms wall to wall. Pushing the shared face moves both.
    const shared = pt(5, 6);
    const upper = candidate(
      makePolyline(
        "u",
        [pt(0, 6), pt(10, 6), pt(10, 12), pt(0, 12)].map((p) => ({ ...p, bulge: 0 })),
        true,
        "0",
      ),
      "u",
    );
    const targets = gripsAt([rect("r"), upper], shared, 0.5);
    expect(targets).toHaveLength(2);
    // `r`'s TOP side (10,6)→(0,6) is its third span; `u`'s BOTTOM is its first.
    expect(targets.find((t) => t.entityId === "r")!.indices).toEqual([6]);
    expect(targets.find((t) => t.entityId === "u")!.indices).toEqual([4]);
  });

  it("⚠ still refuses a LINE's midpoint sitting on a rectangle's side grip", () => {
    // The distinction the new role exists to make, and the case that would fall
    // out if `midpoint` had simply been added to the joining set. A line's
    // midpoint moves the WHOLE line; nothing about it is anchored.
    const side = pt(5, 0);
    const targets = gripsAt([rect("r"), lineFrom("l", pt(0, 0), pt(10, 0))], side, 0.5);
    // The rectangle's span grip is primary and joins nothing, because the only
    // other hit is a role that moves its entity entire.
    expect(targets).toEqual([{ entityId: "r", indices: [4] }]);
  });
});

/**
 * ⛔⛔ **The primary was the FIRST hit, and everything near the CURSOR joined it**
 * (reported 2026-10-07). Two selected lines whose ends sat a few pixels apart were
 * one "corner": a press on the second line's end grabbed the first line's end
 * as the primary and welded both at the drop. The mounted version of this is in
 * `pointerReliability.test.tsx`; these pin the rule.
 */
describe("the primary is the NEAREST grip, and only grips AT it join", () => {
  // `a` ends at (10, 0); `b` ends 0.6 to the right. The tolerance is 1, so a
  // click between them reaches both; the join tolerance is 1/8.
  const a = () => lineFrom("a", pt(0, 0), pt(10, 0));
  const b = () => lineFrom("b", pt(10.6, 9), pt(10.6, 0));

  it("⛔ picks the nearer end even when its entity was selected SECOND", () => {
    const targets = gripsAt([a(), b()], pt(10.5, 0), 1);
    expect(targets).toEqual([{ entityId: "b", indices: [2] }]);
  });

  it("and the nearer one when it was selected FIRST, so the order is not the rule", () => {
    const targets = gripsAt([a(), b()], pt(10.1, 0), 1);
    expect(targets).toEqual([{ entityId: "a", indices: [2] }]);
  });

  it("⛔ two ends NEAR each other are not a corner — the far one is left alone", () => {
    // Both within `tol` of the cursor, 0.6 apart: more than the join tolerance.
    const targets = gripsAt([a(), b()], pt(10.3, 0), 1);
    expect(targets).toHaveLength(1);
  });

  it("an exact tie goes to the earlier candidate, as every corner always did", () => {
    const corner = pt(10, 10);
    const targets = gripsAt(
      [lineFrom("a", pt(0, 0), corner), lineFrom("b", corner, pt(20, 0))],
      corner,
      0.5,
    );
    expect(targets[0].entityId).toBe("a");
  });

  it("the primary leads the result even when its entity is later in the list", () => {
    // `b`'s end is the nearer; `a`'s end coincides with it (within the join
    // tolerance), so both join — and the PRIMARY must still be first, because
    // the pane reads `targets[0].indices[0]` as the grip it measures from.
    const targets = gripsAt(
      [lineFrom("a", pt(0, 0), pt(10.01, 0)), lineFrom("b", pt(10, 9), pt(10, 0))],
      pt(9.9, 0),
      1,
    );
    expect(targets.map((t) => t.entityId)).toEqual(["b", "a"]);
  });

  it("the join tolerance is the caller's to give", () => {
    const targets = gripsAt([a(), b()], pt(10.3, 0), 1, 0.7);
    expect(targets.map((t) => t.entityId).sort()).toEqual(["a", "b"]);
  });
});

describe("isHotGrip", () => {
  it("finds a grip in any of the targets, not only the first", () => {
    const targets = [
      { entityId: "a", indices: [2] },
      { entityId: "b", indices: [0, 1] },
    ];
    expect(isHotGrip(targets, "a", 2)).toBe(true);
    expect(isHotGrip(targets, "b", 1)).toBe(true);
    expect(isHotGrip(targets, "b", 2)).toBe(false);
    expect(isHotGrip(targets, "c", 0)).toBe(false);
  });

  it("is false when nothing is hot", () => {
    expect(isHotGrip(null, "a", 0)).toBe(false);
    expect(isHotGrip([], "a", 0)).toBe(false);
  });
});
