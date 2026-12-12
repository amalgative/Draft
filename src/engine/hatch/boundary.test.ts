import { describe, expect, test } from "vitest";
import { loopOf, orderLoops, resolveLoops } from "./boundary";
import { pointInLoop } from "./clip";
import { Drawing } from "../scene/drawing";
import {
  DEFAULT_APPEARANCE,
  entityBounds,
  makeCircle,
  makeLine,
  makePolyline,
  type Entity,
  type HatchEntity,
} from "../scene/entity";
import { makeHatchFields } from "../scene/hatch";
import { pt } from "../geometry/vec";

const square = (id: string, size = 100) =>
  makePolyline(
    id,
    [
      { x: 0, y: 0, bulge: 0 },
      { x: size, y: 0, bulge: 0 },
      { x: size, y: size, bulge: 0 },
      { x: 0, y: size, bulge: 0 },
    ],
    true,
    "0",
  );

describe("what can be a boundary (§7.6)", () => {
  test("a closed polyline gives a loop", () => {
    const loop = loopOf(square("p"))!;
    expect(loop).toHaveLength(4);
    expect(pointInLoop(pt(50, 50), loop)).toBe(true);
  });

  test("a circle gives a loop, tessellated the way it is DRAWN", () => {
    // A separate approximation here would leave the fill visibly inside or
    // outside the circle's own outline.
    const loop = loopOf(makeCircle("c", pt(0, 0), 50, "0"))!;
    expect(loop.length).toBeGreaterThan(8);
    expect(pointInLoop(pt(0, 0), loop)).toBe(true);
    expect(pointInLoop(pt(60, 0), loop)).toBe(false);
  });

  test("an OPEN polyline is refused, not silently closed", () => {
    // Closing it with a straight chord fills a region the drafter never drew,
    // and a wrong fill is harder to notice than a refusal.
    const open = makePolyline(
      "p",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 100, y: 0, bulge: 0 },
        { x: 100, y: 100, bulge: 0 },
      ],
      false,
      "0",
    );
    expect(loopOf(open)).toBeNull();
  });

  test("a line is not a boundary", () => {
    expect(loopOf(makeLine("l", pt(0, 0), pt(10, 0), "0"))).toBeNull();
  });

  test("the duplicated closing point is dropped", () => {
    // Leaving it makes one edge of every loop degenerate, which the crossing
    // rule then has to special-case.
    const loop = loopOf(square("p"))!;
    expect(loop[0]).not.toEqual(loop[loop.length - 1]);
  });
});

describe("ordering the loops", () => {
  const outer = loopOf(square("o", 100))!;
  const inner: typeof outer = [pt(40, 40), pt(60, 40), pt(60, 60), pt(40, 60)];

  test("the containing loop becomes the boundary, whatever order they arrive in", () => {
    // A drafter selecting a wall and its openings has no reason to click the
    // wall first; taking pick order as the boundary hatches the opening and
    // leaves the wall blank.
    expect(orderLoops([inner, outer])[0]).toEqual(outer);
    expect(orderLoops([outer, inner])[0]).toEqual(outer);
  });

  test("a single loop is returned unchanged", () => {
    expect(orderLoops([outer])[0]).toEqual(outer);
  });

  test("two disjoint loops keep one as the outer rather than failing", () => {
    // Neither contains the other. Picking the first is arbitrary but harmless:
    // the second then reads as an island that the clipper simply never crosses.
    const far: typeof outer = [pt(500, 500), pt(600, 500), pt(600, 600), pt(500, 600)];
    expect(orderLoops([outer, far])).toHaveLength(2);
  });
});

describe("associativity (§7.6)", () => {
  function setup() {
    const d = new Drawing("d1", "D");
    const boundary = square(d.nextId());
    d.add(boundary);
    const hatch: HatchEntity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([boundary.id], [loopOf(boundary)!]),
    };
    d.add(hatch);
    return { d, boundary, hatch };
  }

  const hatchOf = (d: Drawing, id: string) => d.get(id) as HatchEntity;

  test("stretching the boundary recalculates the hatch", () => {
    const { d, boundary, hatch } = setup();
    d.replace({
      ...boundary,
      vertices: [
        { x: 0, y: 0, bulge: 0 },
        { x: 200, y: 0, bulge: 0 },
        { x: 200, y: 100, bulge: 0 },
        { x: 0, y: 100, bulge: 0 },
      ],
    } as Entity);

    const after = hatchOf(d, hatch.id);
    expect(Math.max(...after.loops[0].map((p) => p.x))).toBeCloseTo(200);
    // And the spatial index follows, or the hatch selects where it used to be.
    expect(entityBounds(after).maxX).toBeCloseTo(200);
  });

  test("erasing the boundary keeps the LAST fill rather than vanishing", () => {
    // A hatch that silently disappears destroys work; the drafter can still see
    // it and erase it deliberately.
    const { d, boundary, hatch } = setup();
    d.remove([boundary.id]);
    const after = hatchOf(d, hatch.id);
    expect(after).toBeTruthy();
    expect(after.loops[0]).toHaveLength(4);
  });

  test("a boundary that becomes OPEN drops out of the loop set", () => {
    const { d, boundary, hatch } = setup();
    d.replace({ ...boundary, closed: false } as Entity);
    // The last good loops are kept, since nothing usable remains.
    expect(hatchOf(d, hatch.id).loops).toHaveLength(1);
  });

  test("an unrelated edit does not touch the hatch", () => {
    const { d, hatch } = setup();
    const other = makeLine(d.nextId(), pt(500, 500), pt(600, 500), d.activeLayer);
    d.add(other);
    const before = hatchOf(d, hatch.id);
    d.replace({ ...other, b: pt(700, 500) });
    expect(hatchOf(d, hatch.id)).toBe(before);
  });

  test("undo re-derives the fill, with no bookkeeping of its own", () => {
    const { d, boundary, hatch } = setup();
    const original = { ...boundary };
    d.replace({
      ...boundary,
      vertices: [
        { x: 0, y: 0, bulge: 0 },
        { x: 300, y: 0, bulge: 0 },
        { x: 300, y: 100, bulge: 0 },
        { x: 0, y: 100, bulge: 0 },
      ],
    } as Entity);
    expect(Math.max(...hatchOf(d, hatch.id).loops[0].map((p) => p.x))).toBeCloseTo(300);

    d.replace(original); // exactly what an undo does
    expect(Math.max(...hatchOf(d, hatch.id).loops[0].map((p) => p.x))).toBeCloseTo(100);
  });

  test("a newly added hatch resolves its loops immediately", () => {
    // The recompute pass reaches DEPENDENTS of a change, and a new entity is the
    // change itself — so without its own initialisation it would index as an
    // empty box and be unselectable.
    const d = new Drawing("d1", "D");
    const boundary = square(d.nextId());
    d.add(boundary);
    const hatch: HatchEntity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      // Deliberately committed with NO cached loops.
      ...makeHatchFields([boundary.id], []),
    };
    d.add(hatch);

    expect(hatchOf(d, hatch.id).loops).toHaveLength(1);
    expect(entityBounds(d.get(hatch.id)!).maxX).toBeCloseTo(100);
  });

  test("a hatch picks inside its fill, and NOT through an island", () => {
    const d = new Drawing("d1", "D");
    const outerB = square(d.nextId(), 100);
    d.add(outerB);
    const innerB = makePolyline(
      d.nextId(),
      [
        { x: 40, y: 40, bulge: 0 },
        { x: 60, y: 40, bulge: 0 },
        { x: 60, y: 60, bulge: 0 },
        { x: 40, y: 60, bulge: 0 },
      ],
      true,
      "0",
    );
    d.add(innerB);
    const hatch: HatchEntity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([outerB.id, innerB.id], [loopOf(outerB)!, loopOf(innerB)!]),
    };
    d.add(hatch);

    // Inside the fill.
    expect(d.pick(pt(10, 10), 0.1)?.id).toBe(hatch.id);
    // Inside the island: the click falls through to whatever is underneath.
    expect(d.pick(pt(50, 50), 0.1)?.id).not.toBe(hatch.id);
  });
});

describe("resolveLoops", () => {
  test("keeps the previous loops when every boundary is gone", () => {
    const previous = [loopOf(square("p"))!];
    expect(resolveLoops(["missing"], () => undefined, previous)).toEqual(previous);
  });

  test("re-orders after resolution, so a shrunken outer loop becomes the island", () => {
    // The containment relationship can INVERT under an edit. Trusting the stored
    // order would then hatch the hole and leave the region blank.
    const d = new Drawing("d1", "D");
    const big = square(d.nextId(), 100);
    const small = makePolyline(
      d.nextId(),
      [
        { x: 40, y: 40, bulge: 0 },
        { x: 60, y: 40, bulge: 0 },
        { x: 60, y: 60, bulge: 0 },
        { x: 40, y: 60, bulge: 0 },
      ],
      true,
      "0",
    );
    d.add(big);
    d.add(small);

    const loops = resolveLoops([small.id, big.id], (id) => d.get(id), []);
    expect(Math.max(...loops[0].map((p) => p.x))).toBeCloseTo(100);
  });
});
