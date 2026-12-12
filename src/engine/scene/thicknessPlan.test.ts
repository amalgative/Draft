import { describe, expect, it } from "vitest";
import { thicknessPlanPaths } from "./project";
import { thicknessEdgesOf, worldPathsOf } from "../render3d/wireframe";
import { makeLine, type Entity, type LineEntity } from "./entity";

/**
 * §16.8's thickness, seen from the PLAN (`plan.md` 4.10(b)).
 *
 * ⚠⚠ The property under all of this: **a thickness sweep runs along the
 * ENTITY's own normal.** For a flat entity that is world Z, straight at the 2D
 * pane's camera, so the sweep projects onto the curve it came from and plan is
 * correctly blank. Tilt the plane and the projection stops being degenerate.
 * Everything below is that one sentence, tested from both ends.
 */

const TOL = 0.01;
const L = "0";

// ⚠ Built through `makeLine` rather than by hand: a LineEntity carries fields a
// literal here would have to guess at, and guessing them is how a fixture starts
// describing an entity the app would never produce.
const line = (over: Partial<LineEntity> = {}): LineEntity => ({
  ...makeLine("l", { x: 0, y: 0 }, { x: 10, y: 0 }, L),
  ...over,
});

/** A wall: normal (0, −1, 0), so its own plane is world XZ and it stands up. */
const wall = (over: Partial<LineEntity> = {}) =>
  line({ normal: { x: 0, y: -1, z: 0 }, ...over });

describe("on the world plane it draws NOTHING, and that is the right answer", () => {
  it("is empty for a flat entity however thick it is", () => {
    for (const thickness of [1, 50, -12]) {
      expect(thicknessPlanPaths(line({ thickness }), TOL)).toEqual([]);
    }
  });

  it("⚠ and it is empty because the sweep is DEGENERATE, not because it is skipped", () => {
    // The distinction the comment claims, asserted rather than asserted-about:
    // the world-space sweep EXISTS for a flat entity — it is just that every
    // swept point shares its (x, y) with the point it came from, so a top-down
    // camera cannot separate them. If this ever stops being true, the early
    // return above becomes a lie and this test says so.
    const edges = thicknessEdgesOf(line({ thickness: 7 }), TOL);
    expect(edges.length).toBeGreaterThan(0);
    for (const path of edges) {
      for (const p of path) {
        const base = { x: p.x, y: p.y };
        expect(Number.isFinite(base.x) && Number.isFinite(base.y)).toBe(true);
      }
    }
    // Every edge, flattened to plan, collapses onto the base line y = 0.
    for (const path of edges) for (const p of path) expect(p.y).toBeCloseTo(0, 10);
  });

  it("is empty when there is no thickness at all", () => {
    expect(thicknessPlanPaths(wall(), TOL)).toEqual([]);
    expect(thicknessPlanPaths(wall({ thickness: 0 }), TOL)).toEqual([]);
  });
});

describe("on a tilted plane it draws the band the drafter should see", () => {
  it("⚠⚠ offsets the swept copy IN PLAN, which is the whole defect", () => {
    // A wall on the XZ plane, thickness 3: the sweep runs along its normal
    // (0, −1, 0), so in plan the swept copy sits 3 away in −y from the base.
    // Before 2026-08-31 the plan drew nothing for this and the wall looked like
    // a bare line from above.
    const paths = thicknessPlanPaths(wall({ thickness: 3 }), TOL);
    expect(paths.length).toBeGreaterThan(0);

    const ys = paths.flat().map((p) => p.y);
    expect(Math.min(...ys)).toBeCloseTo(-3, 6);
    expect(Math.max(...ys)).toBeCloseTo(0, 6);
  });

  it("carries the swept copy AND a vertical at each vertex", () => {
    // A line has two vertices, so: one swept copy plus two verticals.
    expect(thicknessPlanPaths(wall({ thickness: 3 }), TOL)).toHaveLength(3);
  });

  it("follows the SIGN of the thickness, because a sweep has a direction", () => {
    const up = thicknessPlanPaths(wall({ thickness: 3 }), TOL).flat().map((p) => p.y);
    const down = thicknessPlanPaths(wall({ thickness: -3 }), TOL).flat().map((p) => p.y);
    expect(Math.min(...up)).toBeCloseTo(-3, 6);
    expect(Math.max(...down)).toBeCloseTo(3, 6);
  });
});

describe("the two panes cannot disagree", () => {
  it("⚠⚠ draws the SAME sweep the 3D pane does, dropped to plan", () => {
    // The reason `thicknessEdgesOf` was extracted rather than re-derived: written
    // twice, the two would eventually differ about which way a thickened entity
    // stands up, and the direction is the entire content of §16.8's rule.
    const e = wall({ thickness: 4 });
    const plan = thicknessPlanPaths(e, TOL);
    const world = thicknessEdgesOf(e, TOL);
    expect(plan).toEqual(world.map((path) => path.map((p) => ({ x: p.x, y: p.y }))));
  });

  it("⚠ and the 3D pane still draws base AND sweep, in that order", () => {
    // The extraction must not have changed what the 3D pane emits. A line with
    // thickness is one base path, one swept path and two verticals.
    const e = wall({ thickness: 4 });
    expect(worldPathsOf(e, TOL)).toHaveLength(1 + thicknessEdgesOf(e, TOL).length);
    expect(worldPathsOf(e, TOL)[0]).toEqual(worldPathsOf(line(), TOL)[0]);
  });

  it("a SOLID contributes nothing, because its edges never came from flatten", () => {
    const solid = { id: "s", type: "solid", layerId: L, thickness: 5 } as unknown as Entity;
    expect(thicknessEdgesOf(solid, TOL)).toEqual([]);
  });
});
