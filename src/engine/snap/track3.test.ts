import { describe, expect, it } from "vitest";
import { direction3At, outwardAt, trackPoint3, unit3 } from "./track3";
import { findSnap3d } from "./snap3d";
import { DEFAULT_SNAPS, type SnapSettings } from "./snap";
import type { Projector } from "../render3d/pick3d";
import { DEFAULT_APPEARANCE, makeArc, makeCircle, makeLine, makePolyline, type Entity, type SolidEntity } from "../scene/entity";
import { pt } from "../geometry/vec";
import type { Ray3 } from "../geometry/plane";

/**
 * §2.5's tracking snaps in the 3D pane — Extension and Parallel, which were
 * 2D-only until 2026-09-01.
 *
 * **The projector is a FRONT view**, as `snap3d.test.ts` uses and for its reason:
 * screen x is world x, screen y is world −z, depth is world y. A top view would
 * flatten the coordinate these snaps exist to preserve.
 */
const front: Projector = (p) => ({ x: p.x, y: -p.z, depth: p.y });
const L = "0";
const TOL = 0.01;
const all = (over: Partial<SnapSettings> = {}): SnapSettings => ({ ...DEFAULT_SNAPS, ...over });
const v = (x: number, y: number) => ({ ...pt(x, y), bulge: 0 });

/** A ray straight down at a plan position — what the 2D-style hover resolves to. */
const rayDown = (x: number, y: number): Ray3 => ({
  origin: { x, y, z: 100 },
  dir: { x: 0, y: 0, z: -1 },
});

describe("the track itself", () => {
  it("finds the point whose PROJECTION is nearest the cursor", () => {
    // Along world +x from the origin; in the front view that is screen +x, so a
    // cursor at screen x = 7 names the point at world x = 7.
    const hit = trackPoint3({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, front, pt(7, -3))!;
    expect(hit.point.x).toBeCloseTo(7, 9);
    expect(hit.point.z).toBeCloseTo(0, 9);
    expect(hit.t).toBeCloseTo(7, 9);
  });

  it("signs the parameter, so Extension can tell which side it landed on", () => {
    const back = trackPoint3({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, front, pt(-4, 0))!;
    expect(back.t).toBeLessThan(0);
  });

  it("refuses a track pointing AT the camera — it projects to a point", () => {
    // Depth is world y in this projector, so a track along +y has no screen
    // extent at all and no position on it is nearer the cursor than any other.
    expect(trackPoint3({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, front, pt(5, 5))).toBeNull();
  });

  it("refuses a degenerate direction rather than answering NaN", () => {
    expect(trackPoint3({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, front, pt(5, 5))).toBeNull();
    expect(unit3({ x: 0, y: 0, z: 0 })).toBeNull();
  });
});

describe("the direction a 3D hover acquires", () => {
  it("places a PLANAR entity's direction through its own plane", () => {
    // A line on a wall — normal (0,−1,0) — running along the wall's own x. Its
    // world direction must come back as world +x, not as something in plan.
    const wall: Entity = {
      ...makeLine("w", pt(0, 0), pt(10, 0), L),
      normal: { x: 0, y: -1, z: 0 },
    };
    // ⚠ The ray must MEET the wall's plane. A ray straight down is parallel to a
    // vertical plane, so `rayPickOnPlane` refuses it — which is §16.3's edge-on
    // rule doing its job, and was a fault in the first version of this fixture
    // rather than in the code.
    const atWall: Ray3 = { origin: { x: 5, y: 100, z: 0 }, dir: { x: 0, y: -1, z: 0 } };
    const d = direction3At(wall, atWall, front, pt(5, 0), TOL)!;
    expect(Math.abs(d.x)).toBeCloseTo(1, 6);
    expect(Math.abs(d.z)).toBeCloseTo(0, 6);
  });

  it("REFUSES a curve, reusing the 2D engine's own rule", () => {
    expect(direction3At(makeCircle("c", pt(0, 0), 5, L), rayDown(5, 0), front, pt(5, 0), TOL)).toBeNull();
  });

  it("takes the polyline segment under the cursor", () => {
    const e = makePolyline("p", [v(0, 0), v(10, 0), v(10, 10)], false, L);
    const first = direction3At(e, rayDown(5, 0), front, pt(5, 0), TOL)!;
    expect(Math.abs(first.x)).toBeCloseTo(1, 6);
    const second = direction3At(e, rayDown(10, 6), front, pt(10, 6), TOL)!;
    expect(Math.abs(second.y)).toBeCloseTo(1, 6);
  });

  it("⚠ takes a straight solid's EDGE but refuses a curved body's facet", () => {
    const box: SolidEntity = {
      id: "b", type: "solid", layerId: L, ...DEFAULT_APPEARANCE,
      at: pt(0, 0), rotation: 0,
      primitive: { kind: "box", length: 40, width: 30, height: 20 },
    };
    expect(direction3At(box, rayDown(0, 0), front, pt(0, 0), TOL)).not.toBeNull();
    // A cylinder's drawn segments are FACETS — acquiring one would let a drafter
    // run parallel to an artefact of the tessellation.
    const cyl: SolidEntity = { ...box, primitive: { kind: "cylinder", radius: 10, height: 20 } };
    expect(direction3At(cyl, rayDown(10, 0), front, pt(10, 0), TOL)).toBeNull();
  });
});

describe("through findSnap3d", () => {
  const line: Entity = makeLine("l", pt(0, 0), pt(10, 0), L);

  it("PARALLEL offers a track through the base point", () => {
    const s = findSnap3d([line], front, pt(25, 0), 12, {
      enabled: all(),
      tolerance: TOL,
      base: { x: 0, y: 0, z: 0 },
      parallelRefs: [{ dir: { x: 1, y: 0, z: 0 }, entityId: "l" }],
    });
    expect(s?.kind).toBe("parallel");
    expect(s?.point.x).toBeCloseTo(25, 9);
  });

  it("⚠ EXTENSION fires beyond the acquisition and NOT back along the entity", () => {
    const q = {
      enabled: all(),
      tolerance: TOL,
      acquired: [{ at: { x: 10, y: 0, z: 0 }, dir: { x: 1, y: 0, z: 0 }, entityId: "l" }],
    };
    // Beyond the end: offered.
    expect(findSnap3d([line], front, pt(25, 0), 12, q)?.kind).toBe("extension");
    /**
     * Back ALONG the entity is the Nearest snap's territory, not this one's.
     *
     * ⚠⚠ **A LONG line, and the length is the whole point of the fixture.** The
     * first version used the 10-unit line above and had NO TEETH: at its middle
     * the two endpoints are five units away, which in this projector is five
     * PIXELS — inside the twelve-pixel aperture — so a tier-0 endpoint answered
     * the pick whatever Extension did, and the two-sided mutant survived. The
     * cursor has to be far enough from every real candidate that only the track
     * can answer, or the assertion is about the aperture rather than about the
     * rule.
     */
    const long = makeLine("L", pt(0, 0), pt(200, 0), L);
    const far = {
      enabled: all({ midpoint: false }),
      tolerance: TOL,
      acquired: [{ at: { x: 200, y: 0, z: 0 }, dir: { x: 1, y: 0, z: 0 }, entityId: "L" }],
    };
    const back = findSnap3d([long], front, pt(100, 0), 12, far);
    expect(back?.kind).not.toBe("extension");
    // And the same track DOES answer beyond the acquisition, so the fixture is
    // not simply out of reach of everything.
    expect(findSnap3d([long], front, pt(260, 0), 12, far)?.kind).toBe("extension");
  });

  it("needs its acquisition — neither fires without one", () => {
    expect(findSnap3d([line], front, pt(25, 0), 12, { enabled: all(), tolerance: TOL })).toBeNull();
    // Parallel with a reference but no base point has no line to run along.
    expect(
      findSnap3d([line], front, pt(25, 0), 12, {
        enabled: all(),
        tolerance: TOL,
        parallelRefs: [{ dir: { x: 1, y: 0, z: 0 }, entityId: "l" }],
      }),
    ).toBeNull();
  });

  it("an ENDPOINT under the cursor still beats a track through it", () => {
    const s = findSnap3d([line], front, pt(10, 0), 12, {
      enabled: all(),
      tolerance: TOL,
      base: { x: 0, y: 0, z: 0 },
      parallelRefs: [{ dir: { x: 1, y: 0, z: 0 }, entityId: "l" }],
    });
    expect(s?.kind).toBe("endpoint");
  });
});

describe("the way OUT of an entity, for Extension", () => {
  it("points away from the entity at each end", () => {
    const line = makeLine("l", pt(0, 0), pt(10, 0), L);
    const atB = outwardAt(line, { x: 10, y: 0, z: 0 }, TOL)!;
    expect(atB.x).toBeCloseTo(1, 9);
    const atA = outwardAt(line, { x: 0, y: 0, z: 0 }, TOL)!;
    expect(atA.x).toBeCloseTo(-1, 9);
  });

  it("⚠ REFUSES a curve — its extension is not the tangent", () => {
    // An arc continues along its own circle. Offering the straight tangent would
    // put the marker somewhere the curve is provably not going, so this declines
    // rather than answering wrongly.
    const arc = makeArc("a", { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 }, L);
    expect(outwardAt(arc, { x: 10, y: 0, z: 0 }, TOL)).toBeNull();
  });

  it("offers nothing from an INTERIOR vertex — there is geometry both sides", () => {
    const e = makePolyline("p", [v(0, 0), v(10, 0), v(10, 10)], false, L);
    expect(outwardAt(e, { x: 10, y: 0, z: 0 }, TOL)).toBeNull();
    // Its real ends still answer.
    expect(outwardAt(e, { x: 0, y: 0, z: 0 }, TOL)).not.toBeNull();
  });

  it("takes a straight solid's edge end but refuses a curved body", () => {
    const box: SolidEntity = {
      id: "b", type: "solid", layerId: L, ...DEFAULT_APPEARANCE,
      at: pt(0, 0), rotation: 0,
      primitive: { kind: "box", length: 40, width: 30, height: 20 },
    };
    const cyl: SolidEntity = { ...box, primitive: { kind: "cylinder", radius: 10, height: 20 } };
    expect(outwardAt(cyl, { x: 10, y: 0, z: 0 }, TOL)).toBeNull();
  });
});
