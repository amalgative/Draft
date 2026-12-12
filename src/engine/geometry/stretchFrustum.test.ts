import { describe, expect, test } from "vitest";
import { boxCapture, stretchEntities, stretchEntity, type Capture } from "./stretch";
import { place, planeFrame } from "./plane";
import { makeLine, normalOf, type Entity, type LineEntity } from "../scene/entity";
import { pt } from "./vec";
import type { Point3 } from "./plane";

/**
 * §6.6's STRETCH from a 3D marquee — the last item §16.6 recorded as blocked.
 *
 * The note said what would clear it: "a crossing test §6.6 can express in space —
 * which may mean the frustum itself rather than a box". It does, and the change
 * turned out to be one word in a signature: **`stretchEntity` takes a PREDICATE
 * rather than a `Bounds`.** §6.6 says "entities crossed by the boundary move
 * only the vertices that fall inside", and a box is one way to answer that, not
 * the question.
 *
 * So these tests are all about the same claim from two directions: a frustum
 * captures what a box cannot, and the box path is untouched.
 */
const L = "0";

/**
 * A FRUSTUM, faked as the only thing STRETCH ever asks of one: does this world
 * point project inside the dragged rectangle?
 *
 * ⚠ **A projection that is NOT axis-aligned in plan.** A camera looking straight
 * down would make the frustum a box again, and every test below would pass
 * against a build that had kept the box — the exact vacuity the feature exists
 * to escape. This one is an isometric-ish shear: screen x mixes world x and y.
 */
const isoish = (p: Point3) => ({ x: p.x - p.y, y: p.z });

const dragged = (minX: number, maxX: number, minY: number, maxY: number) => (p: Point3) => {
  const q = isoish(p);
  return q.x >= minX && q.x <= maxX && q.y >= minY && q.y <= maxY;
};

/** What the command builds: a world test, read in the entity's own plane. */
const captureFor =
  (world: (p: Point3) => boolean) =>
  (e: Entity): Capture => {
    const frame = planeFrame(normalOf(e));
    const z = e.elevation ?? 0;
    return (p) => world(place(p, frame, z));
  };

const asLine = (e: Entity | null) => e as LineEntity;

describe("a frustum captures what a box cannot", () => {
  test("the diagonal window takes one end and anchors the other", () => {
    // Two points that are IDENTICAL in plan x and differ only in y, so an
    // axis-aligned x-range cannot separate them — but `x - y` can.
    const line = makeLine("1", pt(0, 0), pt(0, 10), L);
    const world = dragged(-11, -4, -1, 1); // catches x−y in [−11, −4]: only (0, 10)

    const out = asLine(stretchEntity(line, captureFor(world)(line), 3, 0));
    expect(out.a).toEqual(pt(0, 0));
    expect(out.b).toEqual(pt(3, 10));
  });

  test("...and NO axis-aligned box could have done it", () => {
    // ⚠ The vacuity guard, stated as a fact about the fixture rather than a
    // hope: the two vertices share an x AND a y-range that any box separating
    // them would have to split, so a box that catches (0,10) and not (0,0) must
    // differ in y — which is the ordinary 2D case. What the frustum test does is
    // separate them by a DIAGONAL, and that is the shape a box has no way to be.
    const line = makeLine("1", pt(0, 0), pt(0, 10), L);
    const world = dragged(-11, -4, -1, 1);
    const cap = captureFor(world)(line);
    expect(cap(pt(0, 10))).toBe(true);
    expect(cap(pt(0, 0))).toBe(false);
    // The same diagonal ALSO catches (7, 14) and rejects (7, 4) — two points a
    // box drawn round the first pair would have to include or exclude together.
    expect(cap(pt(7, 14))).toBe(true);
    expect(cap(pt(7, 4))).toBe(false);
  });

  test("reads a vertex through the entity's own PLANE, not as plan coordinates", () => {
    // §16.1: a vertex is two numbers in the entity's plane. On a wall — normal
    // (0, −1, 0) — the in-plane y is world Z, so a window that selects by height
    // is deciding on a coordinate a plan box never sees.
    const wall: LineEntity = {
      ...makeLine("1", pt(0, 0), pt(0, 10), L),
      normal: { x: 0, y: -1, z: 0 },
    };
    // Catch only what is HIGH: the fake projector's screen y IS world z.
    const world = dragged(-100, 100, 5, 15);
    const cap = captureFor(world)(wall);
    expect(cap(pt(0, 10))).toBe(true);
    expect(cap(pt(0, 0))).toBe(false);

    const out = asLine(stretchEntity(wall, cap, 2, 0));
    expect(out.a).toEqual(pt(0, 0));
    expect(out.b).toEqual(pt(2, 10));
  });
});

describe("the BOX path is untouched", () => {
  test("still moves exactly the vertices inside it", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L);
    const out = asLine(stretchEntity(line, boxCapture({ minX: 5, minY: -1, maxX: 20, maxY: 1 }), 0, 4));
    expect(out.a).toEqual(pt(0, 0));
    expect(out.b).toEqual(pt(10, 4));
  });

  test("and it separates by Y as well as by X", () => {
    // ⚠ A gap that predates this change and that a mutation found: every box
    // fixture in the suite separated its vertices by X, so dropping the Y half
    // of the test changed no answer anywhere. A VERTICAL line and a box that
    // reaches only the top of it is the case nothing had.
    const line = makeLine("1", pt(0, 0), pt(0, 10), L);
    const out = asLine(stretchEntity(line, boxCapture({ minX: -1, minY: 5, maxX: 1, maxY: 20 }), 4, 0));
    expect(out.a).toEqual(pt(0, 0));
    expect(out.b).toEqual(pt(4, 10));
  });

  test("and a set builds a capture PER ENTITY, not once for the batch", () => {
    // ⚠ Two entities on DIFFERENT PLANES, which is the only fixture that can
    // tell the two apart: with everything on the world plane, "the first
    // entity's frame" and "each entity's frame" are the same frame, and a
    // mutation using the first for all survives.
    //
    // The window catches what is HIGH in the world. `flat` lies in the world
    // plane, so nothing of it is high; `wall` stands up, so its far end is.
    const flat = makeLine("1", pt(0, 0), pt(0, 10), L);
    const wall: Entity = {
      ...makeLine("2", pt(0, 0), pt(0, 10), L),
      normal: { x: 0, y: -1, z: 0 },
    };
    // ⚠ The capture is still built PER ENTITY — that is what this test is for.
    const per = captureFor((p) => p.z >= 5);
    const { before, after } = stretchEntities([flat, wall], (e) =>
      stretchEntity(e, per(e), 3, 0),
    );

    expect(before.map((e) => e.id)).toEqual(["2"]);
    expect(asLine(after[0]).b).toEqual(pt(3, 10));
  });
});
