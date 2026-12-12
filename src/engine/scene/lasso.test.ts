import { describe, expect, it } from "vitest";
import { fenceCrossings, lassoCatches, pointInPolygon } from "./lasso";
import { makeCircle, makeLine, makePolyline, type Entity } from "./entity";
import { pt, type Point } from "../geometry/vec";

/**
 * §3.4's WPolygon, CPolygon and Fence.
 *
 * The three modes are three different questions, and the tests are arranged so
 * that each fixture gives a DIFFERENT answer under the three — a shape they all
 * agree about proves nothing about which one was asked.
 */

const poly = (...pts: [number, number][]): Point[] => pts.map(([x, y]) => pt(x, y));

/** A diagonal band, which is the shape a rectangle cannot express. */
const BAND = poly([0, 0], [10, 10], [12, 8], [2, -2]);

describe("pointInPolygon", () => {
  it("is true inside and false outside a convex polygon", () => {
    const sq = poly([0, 0], [10, 0], [10, 10], [0, 10]);
    expect(pointInPolygon(pt(5, 5), sq)).toBe(true);
    expect(pointInPolygon(pt(15, 5), sq)).toBe(false);
    expect(pointInPolygon(pt(5, 15), sq)).toBe(false);
  });

  it("gets a CONCAVE polygon right, which a bounding box cannot", () => {
    // A C-shape: the point in the mouth is inside the bounds and outside the
    // polygon, and that difference is the whole reason polygon selection exists.
    const c = poly([0, 0], [10, 0], [10, 3], [3, 3], [3, 7], [10, 7], [10, 10], [0, 10]);
    expect(pointInPolygon(pt(1, 5), c)).toBe(true);
    expect(pointInPolygon(pt(7, 5), c)).toBe(false);
  });
});

describe("the three modes answer three different questions", () => {
  // A line lying wholly inside the band, one crossing it, and one clear of it.
  const inside: Entity = makeLine("in", pt(4, 3), pt(6, 5), "0");
  const straddling: Entity = makeLine("cross", pt(6, 0), pt(6, 12), "0");
  const clear: Entity = makeLine("out", pt(40, 40), pt(50, 50), "0");

  it("WINDOW takes only what is wholly inside", () => {
    expect(lassoCatches(inside, BAND, "window")).toBe(true);
    expect(lassoCatches(straddling, BAND, "window")).toBe(false);
    expect(lassoCatches(clear, BAND, "window")).toBe(false);
  });

  it("CROSSING takes what is inside AND what it cuts", () => {
    expect(lassoCatches(inside, BAND, "crossing")).toBe(true);
    expect(lassoCatches(straddling, BAND, "crossing")).toBe(true);
    expect(lassoCatches(clear, BAND, "crossing")).toBe(false);
  });

  it("FENCE takes only what it CROSSES, not what lies within its outline", () => {
    // The whole difference between a fence and a crossing polygon, and the reason
    // a fence is worth having when a crossing polygon already exists: a fence is
    // a LINE, so a run of it through a room catches the walls it cuts and leaves
    // the room's contents alone. The `inside` line is caught by a crossing
    // polygon over the same points and must NOT be caught by the fence.
    const fence = poly([0, 0], [10, 10]);
    expect(lassoCatches(inside, fence, "fence")).toBe(false);
    expect(lassoCatches(straddling, fence, "fence")).toBe(true);
    expect(lassoCatches(clear, fence, "fence")).toBe(false);
  });

  it("a fence does not close itself", () => {
    // An L whose closing edge would run (10,10)→(0,0), along y = x. This line
    // crosses THAT edge and neither of the two the L actually has, so it is
    // caught by a crossing polygon and must not be caught by the fence: a fence
    // is a path, and geometry it does not have cannot catch anything.
    const el = poly([0, 0], [0, 10], [10, 10]);
    const onlyTheClosingEdge: Entity = makeLine("gap", pt(6, 4), pt(4, 6), "0");
    expect(lassoCatches(onlyTheClosingEdge, el, "crossing")).toBe(true);
    expect(lassoCatches(onlyTheClosingEdge, el, "fence")).toBe(false);
  });

  it("a fence ignores what floats INSIDE the outline it would have had", () => {
    // The other half of the same claim, and the one the earlier two-point fence
    // could not make: a two-point path has no interior at all, so it proves
    // nothing about whether interiors are consulted. This L does have one.
    const el = poly([0, 0], [0, 10], [10, 10]);
    const floating: Entity = makeLine("float", pt(1, 5), pt(3, 7), "0");
    expect(lassoCatches(floating, el, "crossing")).toBe(true);
    expect(lassoCatches(floating, el, "fence")).toBe(false);
  });
});

describe("what a lasso catches of curved and closed geometry", () => {
  it("takes a CIRCLE wholly inside, and not one that pokes out", () => {
    const big = poly([-20, -20], [20, -20], [20, 20], [-20, 20]);
    expect(lassoCatches(makeCircle("c", pt(0, 0), 5, "0"), big, "window")).toBe(true);
    expect(lassoCatches(makeCircle("c", pt(18, 0), 5, "0"), big, "window")).toBe(false);
    // And a circle that pokes out is still CROSSED by the boundary.
    expect(lassoCatches(makeCircle("c", pt(18, 0), 5, "0"), big, "crossing")).toBe(true);
  });

  it("does not join the ends of an OPEN polyline", () => {
    // A U whose two arms straddle a fence that passes between them without
    // touching either. Closing the U would give it a third side that the fence
    // does cross — geometry the object does not have.
    const u = makePolyline(
      "u",
      [
        { x: 0, y: 10, bulge: 0 },
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
      ],
      false,
      "0",
    );
    // Straight through the mouth, crossing only where the closing edge WOULD be:
    // the arms are at x = 0 and x = 10 and the base at y = 0, none of which this
    // touches, while the phantom lid across y = 10 it would cut squarely.
    expect(lassoCatches(u, poly([5, 9], [5, 11]), "fence")).toBe(false);
    // Lowered so it crosses both arms, it is caught — so the fixture can tell the
    // difference between "no closing edge" and "nothing is ever caught".
    expect(lassoCatches(u, poly([-2, 5], [12, 5]), "fence")).toBe(true);
  });

  it("catches a closed polyline the fence runs ALONG", () => {
    // Collinear counts. A drafter who traced a wall with a fence meant that wall,
    // and a strict crossing test would miss every one of them.
    const room = makePolyline(
      "r",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
        { x: 0, y: 10, bulge: 0 },
      ],
      true,
      "0",
    );
    expect(lassoCatches(room, poly([2, 0], [8, 0]), "fence")).toBe(true);
  });
});

describe("touching counts, whichever end does the touching", () => {
  // Four arrangements, each of which ONLY ONE of the four endpoint tests can
  // see. A fence that ends exactly on a wall has caught that wall, and so has a
  // wall that ends exactly on the fence — a strict crossing test misses both,
  // because the two segments never pass through each other.
  const fence = poly([0, 0], [10, 0]);

  it("catches a wall whose START lands on the fence", () => {
    expect(lassoCatches(makeLine("a", pt(5, 0), pt(5, -5), "0"), fence, "fence")).toBe(true);
  });

  it("catches a wall whose END lands on the fence", () => {
    expect(lassoCatches(makeLine("b", pt(5, -5), pt(5, 0), "0"), fence, "fence")).toBe(true);
  });

  it("catches a wall the fence STARTS on", () => {
    const wall = makeLine("c", pt(0, -5), pt(0, 5), "0");
    expect(lassoCatches(wall, poly([0, 0], [10, 3]), "fence")).toBe(true);
  });

  it("catches a wall the fence ENDS on", () => {
    const wall = makeLine("d", pt(0, -5), pt(0, 5), "0");
    expect(lassoCatches(wall, poly([10, 3], [0, 0]), "fence")).toBe(true);
  });
});

describe("degenerate paths", () => {
  const line: Entity = makeLine("l", pt(0, 0), pt(10, 10), "0");

  it("a single point catches nothing", () => {
    expect(lassoCatches(line, poly([5, 5]), "fence")).toBe(false);
    expect(lassoCatches(line, poly([5, 5]), "crossing")).toBe(false);
  });

  it("a two-point 'polygon' has no interior to be inside", () => {
    // Not an error — a shape with no area simply catches nothing by a window
    // test, and the command's own minimum-points rule is what tells the drafter.
    expect(lassoCatches(line, poly([0, 0], [10, 10]), "window")).toBe(false);
  });
});

/**
 * Where a fence crosses — §6.8's fence trim (spec.md).
 *
 * TRIM's click coordinate decides WHICH PORTION of an object goes, so a fence
 * that reported only "this one was crossed" would leave the command nothing to
 * aim at. These check the point, not the fact.
 */
describe("fenceCrossings", () => {
  it("gives the point where the fence cuts the object", () => {
    const wall = makeLine("w", pt(5, -5), pt(5, 5), "0");
    const hits = fenceCrossings(wall, poly([0, 0], [10, 0]));
    expect(hits).toHaveLength(1);
    expect(hits[0].x).toBeCloseTo(5, 9);
    expect(hits[0].y).toBeCloseTo(0, 9);
  });

  it("orders crossings along the FENCE, not along the object", () => {
    // The order a drafter drew them in, and the order a run of trims should
    // happen. Deliberately a fence drawn right-to-left across two walls, so the
    // two orders disagree and the fixture can tell which was used.
    const room = makePolyline(
      "r",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
        { x: 0, y: 10, bulge: 0 },
      ],
      true,
      "0",
    );
    // Right to left: the near wall is the one at x = 10.
    const back = fenceCrossings(room, poly([12, 5], [-2, 5]));
    expect(back.map((q) => Math.round(q.x))).toEqual([10, 0]);
    // And left to right the answer REVERSES. Both directions are needed: the
    // object's own spans are walked bottom, right, top, left, so the right wall
    // is always found first — one direction agrees with that walk by accident and
    // proves nothing about whether anything was ordered at all.
    const forth = fenceCrossings(room, poly([-2, 5], [12, 5]));
    expect(forth.map((q) => Math.round(q.x))).toEqual([0, 10]);
  });

  it("stops at the fence's own ENDS", () => {
    // The fence is a segment, not the infinite line through it. A fence that
    // stops short of a wall has not crossed that wall, however obviously it is
    // aimed at it.
    const wall = makeLine("w", pt(5, -5), pt(5, 5), "0");
    expect(fenceCrossings(wall, poly([0, 0], [3, 0]))).toEqual([]);
    expect(fenceCrossings(wall, poly([0, 0], [7, 0]))).toHaveLength(1);
  });

  it("measures distance along the WHOLE fence, not within each segment", () => {
    // A two-segment fence: the first crossing is far along a long first segment,
    // the second is barely into the second. Measured per-segment they come back
    // the wrong way round, and a run of trims would happen in an order the
    // drafter did not draw.
    const bent = makePolyline(
      "b",
      [
        { x: 15, y: -5, bulge: 0 },
        { x: 15, y: 3, bulge: 0 },
        { x: 25, y: 3, bulge: 0 },
      ],
      false,
      "0",
    );
    const hits = fenceCrossings(bent, poly([0, 0], [20, 0], [20, 10]));
    expect(hits.map((q) => Math.round(q.x))).toEqual([15, 20]);
  });

  it("reports NOTHING for a fence that runs along an edge", () => {
    // Collinear contact CATCHES the object for selection and has no single
    // crossing point to trim at — every point of the overlap is as good as any
    // other, so there is no answer rather than an arbitrary one.
    const room = makeLine("w", pt(0, 0), pt(10, 0), "0");
    expect(lassoCatches(room, poly([2, 0], [8, 0]), "fence")).toBe(true);
    expect(fenceCrossings(room, poly([2, 0], [8, 0]))).toEqual([]);
  });

  it("reports nothing for a fence that misses", () => {
    expect(fenceCrossings(makeLine("w", pt(5, -5), pt(5, 5), "0"), poly([0, 9], [10, 9]))).toEqual([]);
  });
});
