import { describe, expect, test } from "vitest";
import {
  centerGripIndex,
  DEFAULT_APPEARANCE,
  gripPoints,
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  type Entity,
} from "./entity";
import { makeViewportFields } from "./layout";
import { pt } from "../geometry/vec";

/**
 * ⚠⚠ **"Grip 0 is the centre for both circles and arcs" was written in two
 * commands and was false for the arc.** `gripPoints` leads with the centre on
 * the CLOSED curves and ends with it on the OPEN ones, because an open curve
 * puts the three grips that are actually on it first. So:
 *
 * | entity | centre grip |
 * |---|---|
 * | circle | 0 |
 * | arc | **3** |
 * | full ellipse | 0 |
 * | elliptical arc | **3** |
 * | viewport | after the whole clipping loop |
 *
 * `DIMRADIUS`, `DIMDIAMETER` and `CENTERMARK` all bound `refVertex` to grip 0.
 * Measured on 2026-09-03, a radius dimension on an arc of radius 10 put its
 * vertex on the centre when built and moved it to the arc's START POINT — the
 * full 10 units — on the first `recomputeDimension` pass, which `drawing.ts`
 * runs as the dimension is added.
 *
 * ⚠⚠ **Five test files exercise a grip-0 `refVertex` and NOT ONE of them builds
 * an arc.** They all use circles, where grip 0 is right, so the half of the
 * claim that was true was the only half under test — the comment even cited
 * `gripPoints`, the function that refutes it. One instance is not a dimension.
 *
 * This file is the anti-drift guard: it resolves `centerGripIndex` back THROUGH
 * `gripPoints` rather than restating the table, so an edit to either one that
 * does not match the other fails here.
 */
describe("which grip is the centre", () => {
  const ellipseArc = makeEllipse(
    "ea",
    { center: pt(3, 4), major: pt(6, 0), ratio: 0.5, startParam: 0, endParam: Math.PI / 2 },
    "0",
  );
  const viewport: Entity = {
    id: "v",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(10, 8), 6, 4, { target: pt(500, 300), scale: 1 / 48 }),
  };

  const withCentre: ReadonlyArray<readonly [string, Entity & { center: { x: number; y: number } }]> =
    [
      ["circle", makeCircle("c", pt(2, -3), 10, "0")],
      ["arc", makeArc("a", { center: pt(2, -3), radius: 10, startAngle: 0, endAngle: 1 }, "0")],
      ["full ellipse", makeEllipse("e", { center: pt(3, 4), major: pt(6, 0), ratio: 0.5 }, "0")],
      ["elliptical arc", ellipseArc],
      ["viewport", viewport as Entity & { center: { x: number; y: number } }],
    ];

  test.each(withCentre)("%s: the index resolves to the entity's own centre", (_name, e) => {
    const index = centerGripIndex(e);
    expect(index).not.toBeNull();
    const grip = gripPoints(e)[index as number];
    expect(grip).toBeDefined();
    expect(grip.x).toBeCloseTo(e.center.x, 12);
    expect(grip.y).toBeCloseTo(e.center.y, 12);
  });

  test("the OPEN curves do not answer 0, which is what the comment claimed", () => {
    const arc = makeArc("a", { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: 1 }, "0");
    expect(centerGripIndex(arc)).not.toBe(0);
    expect(centerGripIndex(ellipseArc)).not.toBe(0);
    // And grip 0 of an arc is a point 10 units from the centre — the size of the
    // error this guard exists to stop, stated rather than implied.
    const grip0 = gripPoints(arc)[0];
    expect(Math.hypot(grip0.x, grip0.y)).toBeCloseTo(10, 12);
  });

  test("geometry with no centre answers null rather than a plausible index", () => {
    expect(centerGripIndex(makeLine("l", pt(0, 0), pt(1, 1), "0"))).toBeNull();
  });
});
