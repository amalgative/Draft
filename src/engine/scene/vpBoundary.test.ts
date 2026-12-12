import { describe, expect, test } from "vitest";
import {
  insideViewportLoop,
  isRectangularViewport,
  makeViewportFields,
  viewportArea,
  viewportLoop,
  viewportRect,
} from "./layout";
import { gripPoints, hitTest, makeCircle, makePolyline } from "./entity";
import { closedLoopOf, reshaped } from "../../commands/layout/layoutCommands";
import { DEFAULT_APPEARANCE, type ViewportEntity } from "./entity";
import { pt } from "../geometry/vec";

/** A polyline vertex — `bulge` is required, and zero is a straight span. */
const vert = (x: number, y: number) => ({ x, y, bulge: 0 });

/**
 * §9's NON-RECTANGULAR viewports: "boundaries may be circular or arbitrary
 * polylines; model geometry is clipped to that shape".
 *
 * The design is one accessor. `viewportLoop` answers "what shape is this
 * window", a rectangle IS a loop, and the frame, the clip, the hit test, the
 * grips, the plot and §9's space activation are all callers of it — so there is
 * no second case for any of them to get wrong. Every test here is about the loop
 * being the one answer.
 */

/** An L-shape: NOT convex, so a bounding box cannot stand in for it. */
const L = [
  pt(0, 0),
  pt(10, 0),
  pt(10, 4),
  pt(4, 4),
  pt(4, 10),
  pt(0, 10),
];

const clipped = (loop = L) =>
  ({
    id: "v",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(5, 5), 10, 10, { target: pt(0, 0), scale: 1 / 4, boundary: loop }),
  }) as ViewportEntity;

const plain = () =>
  ({
    id: "w",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(5, 5), 10, 10, { target: pt(0, 0), scale: 1 / 4 }),
  }) as ViewportEntity;

describe("a rectangle IS a loop", () => {
  test("an unclipped window's loop is its four corners, in order", () => {
    expect(viewportLoop(plain())).toEqual([pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)]);
    expect(isRectangularViewport(plain())).toBe(true);
  });

  test("a clipped one's loop is the boundary, and it says so", () => {
    expect(viewportLoop(clipped())).toEqual(L);
    expect(isRectangularViewport(clipped())).toBe(false);
  });

  test("fewer than three points is NOT a boundary — there is no region", () => {
    const two = makeViewportFields(pt(5, 5), 10, 10, { boundary: [pt(0, 0), pt(10, 10)] });
    expect(Object.keys(two)).not.toContain("boundary");
    expect(viewportLoop(two)).toHaveLength(4);
  });
});

describe("inside the WINDOW is inside the SHAPE", () => {
  test("the notch of an L is outside it, and inside its bounding box", () => {
    const v = clipped();
    const inNotch = pt(8, 8);
    // The rectangle would say yes — which is exactly the confusion this replaces.
    const r = viewportRect(v);
    expect(inNotch.x > r.minX && inNotch.x < r.maxX && inNotch.y > r.minY && inNotch.y < r.maxY)
      .toBe(true);
    expect(insideViewportLoop(v, inNotch)).toBe(false);

    // And a point in the arm IS inside.
    expect(insideViewportLoop(v, pt(2, 8))).toBe(true);
    expect(insideViewportLoop(v, pt(8, 2))).toBe(true);
  });

  test("an unclipped window answers for its rectangle", () => {
    expect(insideViewportLoop(plain(), pt(8, 8))).toBe(true);
    expect(insideViewportLoop(plain(), pt(-1, 5))).toBe(false);
  });
});

describe("AREA, which is how two overlapping windows are told apart", () => {
  test("an L's area is its shape's, not its box's", () => {
    // 10×10 box; the L is 10×4 plus 4×6 = 64.
    expect(viewportArea(clipped())).toBeCloseTo(64, 9);
    expect(viewportArea(plain())).toBeCloseTo(100, 9);
  });

  test("winding direction does not change it", () => {
    // Signed area is negative one way round; §9's smallest-window rule needs a
    // magnitude, and a drafter's polyline can be drawn either way.
    expect(viewportArea(clipped([...L].reverse()))).toBeCloseTo(64, 9);
  });
});

describe("the border a drafter SEES is the border they can click", () => {
  test("a clipped window picks on its own edges and not on the box's", () => {
    const v = clipped();
    // On the L's inner corner edge — inside the bounding box, on the shape.
    expect(hitTest(v, pt(7, 4), 0.2)).toBe(true);
    // On the bounding box's top edge where the L is NOT: (8, 10).
    expect(hitTest(v, pt(8, 10), 0.2)).toBe(false);
    // And the interior is still not a target — clicking inside a window is how
    // the model behind it is reached.
    expect(hitTest(v, pt(2, 2), 0.2)).toBe(false);
  });

  test("an unclipped window still picks on its rectangle", () => {
    expect(hitTest(plain(), pt(5, 0), 0.2)).toBe(true);
    expect(hitTest(plain(), pt(5, 5), 0.2)).toBe(false);
  });
});

describe("grips are the loop's own vertices — §9's 'can then be edited'", () => {
  test("a clipped window grips every boundary point, plus its centre", () => {
    const g = gripPoints(clipped());
    expect(g).toHaveLength(L.length + 1);
    for (const p of L) expect(g).toContainEqual(p);
  });

  test("an unclipped one still grips four corners and a centre", () => {
    expect(gripPoints(plain())).toHaveLength(5);
  });
});

describe("what VPCLIP accepts as a boundary", () => {
  test("a CLOSED polyline, and not an open one", () => {
    const vs = [vert(0, 0), vert(4, 0), vert(4, 4)];
    const closed = makePolyline("p", vs, true, "0");
    const open = makePolyline("q", vs, false, "0");
    // THREE, not four: `flatten` repeats the first point at the end of a closed
    // span and every loop here is closed implicitly, so the duplicate is dropped.
    expect(closedLoopOf(closed)).toHaveLength(3);
    // A boundary that does not close is a window with no inside.
    expect(closedLoopOf(open)).toBeNull();
  });

  test("a circle, tessellated by the ONE tessellator", () => {
    const loop = closedLoopOf(makeCircle("c", pt(0, 0), 5, "0"))!;
    expect(loop.length).toBeGreaterThan(8);
    // Every point is on the circle — the window a drafter gets is the circle
    // they drew, facet for facet.
    for (const p of loop) expect(Math.hypot(p.x, p.y)).toBeCloseTo(5, 1);
  });

  test("a LINE bounds no region", () => {
    // ⚠ Marked CLOSED, and it still bounds nothing: it flattens to three
    // collinear points, which passes every count-based test. The area is what
    // refuses it.
    expect(closedLoopOf(makePolyline("l", [vert(0, 0), vert(4, 0)], true, "0"))).toBeNull();
  });
});

describe("the rectangle is kept in STEP with the boundary", () => {
  test("it becomes the loop's bounding box", () => {
    // ⚠ Not decoration: the camera, the culling and §8.8's annotative sizing all
    // read `center`/`width`/`height`. Left stale, they would frame the model on
    // the old window's centre while drawing through the new shape — which looks
    // like the clip moved the drawing.
    const box = reshaped([pt(2, 3), pt(12, 3), pt(12, 9), pt(2, 9)]);
    expect(box.center).toEqual({ x: 7, y: 6 });
    expect(box.width).toBe(10);
    expect(box.height).toBe(6);
    expect(box.boundary).toHaveLength(4);
  });

  test("and `viewportRect` of the result IS that box", () => {
    const v = { ...plain(), ...reshaped(L) };
    expect(viewportRect(v)).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 10 });
  });
});
