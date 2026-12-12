import { describe, expect, it } from "vitest";
import { projectToPlan } from "./project";
import {
  entityBounds,
  gripPoints,
  hitTest,
  intersectsBox,
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  makeSpline,
  ellipseOf,
  type Entity,
} from "./entity";
import { majorRadius, minorRadius } from "../geometry/ellipse";
import { pt } from "../geometry/vec";
import { planeFrame, place, type Point3 } from "../geometry/plane";
import { worldPathsOf } from "../render3d/wireframe";

/**
 * The plan projection of geometry off the world plane (spec.md §16.1).
 *
 * The fixture plane throughout is a wall facing EAST — normal (1, 0, 0) — which
 * `planeFrame` derives in-plane axes (world +Y, world +Z) for. Two properties
 * make it the right one to test with: its projection is SINGULAR, so anything
 * that quietly assumed an invertible map fails loudly; and its two in-plane axes
 * project to completely different things (one to a unit vector, one to nothing),
 * so swapping them cannot pass.
 *
 * The general case uses a 60° slope, where the two axes are foreshortened by
 * different amounts for the same reason.
 */
const EAST: Point3 = { x: 1, y: 0, z: 0 };
/** A plane leaning back 60° from the plan: n.z = cos 60 = 0.5. */
const SLOPE: Point3 = { x: 0, y: -Math.sin(Math.PI / 3), z: Math.cos(Math.PI / 3) };

const on = <T extends Entity>(e: T, normal: Point3, elevation = 0): T =>
  ({ ...e, normal, elevation }) as T;

const near = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(tol);

/**
 * A closed lens: two semicircular spans over the same chord, the second one
 * NEGATIVE.
 *
 * Both halves matter. Closed, so the wraparound span is exercised; and with one
 * bulge of each sign, so the walk has to reverse exactly one of them.
 */
const lens = () =>
  makePolyline(
    "p",
    [
      { x: 0, y: 0, bulge: 1 },
      { x: 10, y: 0, bulge: -1 },
    ],
    true,
    "0",
  );

/** A construction line, which has no factory of its own. */
const xline = (at: { x: number; y: number }, dir: { x: number; y: number }): Entity => ({
  id: "x",
  type: "xline",
  at,
  dir,
  layerId: "0",
  color: "ByLayer",
  lineweight: "ByLayer",
  linetype: "ByLayer",
});

describe("what a projected entity is", () => {
  it("leaves an entity on the WORLD plane completely alone, by identity", () => {
    // Not "equal to" — the SAME OBJECT. A 2D drawing must pay nothing at all
    // for planes existing, and an allocation per entity per repaint is not
    // nothing.
    const e = makeLine("l", pt(0, 0), pt(10, 0), "0");
    expect(projectToPlan(e)).toBe(e);
    // Elevation alone is not a plane: an entity at Z = 25 is still on a plane
    // PARALLEL to the plan, and its top view is unmoved — so it takes the same
    // identity fast path, which is what let §16.8's half of 4.0 ship years
    // before this one.
    const raised = { ...e, elevation: 25 };
    expect(projectToPlan(raised)).toBe(raised);
  });

  it("keeps the id, so a click still names the entity the drafter selected", () => {
    const e = on(makeCircle("c", pt(0, 0), 5, "0"), SLOPE);
    expect(projectToPlan(e).id).toBe("c");
    expect(projectToPlan(e).layerId).toBe("0");
  });

  it("spends the plane, so a projected entity is never projected twice", () => {
    const e = on(makeCircle("c", pt(0, 0), 5, "0"), SLOPE, 4);
    const once = projectToPlan(e);
    expect(once.normal).toBeUndefined();
    expect(once.elevation).toBeUndefined();
    expect(projectToPlan(once)).toBe(once);
  });
});

describe("a circle projects to an ELLIPSE, exactly", () => {
  it("foreshortens one axis by the normal's z and leaves the other alone", () => {
    // The case the whole design rests on. A circle of radius 5 on a plane
    // leaning 60° back is an ellipse 5 by 2.5 from above — not a circle, not a
    // ring of facets, and not a shape whose picking accuracy depends on how the
    // tessellator felt.
    const e = on(makeCircle("c", pt(0, 0), 5, "0"), SLOPE);
    const p = projectToPlan(e);
    expect(p.type).toBe("ellipse");
    if (p.type !== "ellipse") return;
    near(majorRadius(ellipseOf(p)), 5);
    near(minorRadius(ellipseOf(p)), 2.5);
  });

  it("collapses to a segment on an EDGE-ON plane rather than producing NaN", () => {
    // A circle on a wall, seen from above, is a line the width of the circle.
    // The projection is singular here, so the ellipse code has to survive a
    // zero minor axis — which is exactly where a naive inverse would go wrong.
    const e = on(makeCircle("c", pt(0, 0), 5, "0"), EAST);
    const p = projectToPlan(e);
    expect(p.type).toBe("ellipse");
    if (p.type !== "ellipse") return;
    near(minorRadius(ellipseOf(p)), 0);
    const b = entityBounds(p);
    expect(Number.isFinite(b.minX)).toBe(true);
    // The wall runs north–south, so the circle's plan image is 10 long in Y and
    // nothing in X. Reversed, it would be a picking bug nothing else would see.
    near(b.maxY - b.minY, 10);
    near(b.maxX - b.minX, 0);
  });
});

describe("the exact cases", () => {
  it("a line projects to a line through its own endpoints", () => {
    // The wall's in-plane (0,0) is the world origin and its in-plane (10, 4) is
    // 10 north and 4 UP — which projects to (0, 10), losing the rise entirely.
    const e = on(makeLine("l", pt(0, 0), pt(10, 4), "0"), EAST);
    const p = projectToPlan(e);
    expect(p.type).toBe("line");
    if (p.type !== "line") return;
    expect(p.a).toEqual({ x: 0, y: 0 });
    near(p.b.x, 0);
    near(p.b.y, 10);
  });

  it("an ARC keeps its sweep — the endpoints map, the angles are not transformed", () => {
    // A quarter arc from 0 to 90° on the slope. Its projected endpoints are the
    // images of the real ones, which is what `transformEllipse` re-reads the
    // parameters from; transforming the ANGLES instead would be wrong the
    // moment the two axes foreshorten differently.
    const e = on(makeArc("a", { center: pt(0, 0), radius: 4, startAngle: 0, endAngle: Math.PI / 2 }, "0"), SLOPE);
    const p = projectToPlan(e);
    expect(p.type).toBe("ellipse");
    if (p.type !== "ellipse") return;
    const f = planeFrame(SLOPE);
    const trueStart = place(pt(4, 0), f, 0);
    const b = entityBounds(p);
    // The arc's projected extent reaches the projected start point exactly.
    expect(b.maxX).toBeGreaterThanOrEqual(trueStart.x - 1e-9);
  });

  it("a straight polyline maps vertex by vertex, with no tessellation at all", () => {
    const e = on(makePolyline("p", [
      { x: 0, y: 0, bulge: 0 },
      { x: 10, y: 0, bulge: 0 },
      { x: 10, y: 6, bulge: 0 },
    ], false, "0"), SLOPE);
    const p = projectToPlan(e);
    expect(p.type).toBe("polyline");
    if (p.type !== "polyline") return;
    expect(p.vertices).toHaveLength(3);
  });

  it("a BULGED polyline is tessellated, because a bulge cannot hold an elliptical arc", () => {
    // The one entity in §5 whose projection its own type cannot express. It is
    // recorded as facets rather than approximated with a wrong bulge — and the
    // same facets are what gets drawn, indexed and picked.
    const p = projectToPlan(on(lens(), SLOPE));
    expect(p.type).toBe("polyline");
    if (p.type !== "polyline") return;
    expect(p.vertices.length).toBeGreaterThan(8);
    expect(p.vertices.every((v) => v.bulge === 0)).toBe(true);
  });

  it("walks a NEGATIVE-bulge span backwards, so the facets stay in order", () => {
    // Arcs are stored CCW, so a negative bulge traverses its arc the other way.
    // Emitting the facets in stored order instead makes the outline zig-zag
    // across itself — which a vertex COUNT cannot see and a path LENGTH can:
    // a scrambled ring is several times longer than the curve it came from.
    const p = projectToPlan(on(lens(), SLOPE));
    expect(p.type).toBe("polyline");
    if (p.type !== "polyline") return;
    // The claim is CONTINUITY, and the measure that says it is the longest step
    // between neighbours. Total length is the wrong measure and was the first
    // thing tried: the two spans are traversed either way, so getting one
    // backwards adds only the chord between them — 34 against 24 on this
    // fixture, which a "total is about right" threshold waves through. The
    // longest FACET goes from a third of a unit to the full ten.
    let longest = 0;
    for (let i = 1; i < p.vertices.length; i++) {
      longest = Math.max(
        longest,
        Math.hypot(
          p.vertices[i].x - p.vertices[i - 1].x,
          p.vertices[i].y - p.vertices[i - 1].y,
        ),
      );
    }
    expect(longest).toBeLessThan(1);
  });

  it("does not repeat the first point of a CLOSED tessellation", () => {
    // The closing span is walked by the loop, so keeping the repeat would leave
    // a polyline whose `closed` flag draws a zero-length span on top of its own
    // first vertex — invisible, and a degenerate segment every consumer of the
    // projection would then have to tolerate.
    const p = projectToPlan(on(lens(), SLOPE));
    expect(p.type).toBe("polyline");
    if (p.type !== "polyline") return;
    expect(p.closed).toBe(true);
    const first = p.vertices[0];
    const last = p.vertices[p.vertices.length - 1];
    expect(Math.hypot(last.x - first.x, last.y - first.y)).toBeGreaterThan(1e-6);
  });

  it("a SPLINE projects to the spline through the mapped points", () => {
    // The interpolating solve is LINEAR in the fit points, so the affine image
    // of the curve is the curve through the images — exactly, for a natural
    // spline. Nothing to re-fit and nothing to approximate.
    const e = on(
      makeSpline("s", { points: [pt(0, 0), pt(5, 4), pt(10, 0), pt(15, 6)], closed: false }, "0"),
      SLOPE,
    );
    const p = projectToPlan(e);
    expect(p.type).toBe("spline");
    if (p.type !== "spline") return;
    const f = planeFrame(SLOPE);
    p.points.forEach((q, i) => {
      const w = place([pt(0, 0), pt(5, 4), pt(10, 0), pt(15, 6)][i], f, 0);
      near(q.x, w.x);
      near(q.y, w.y);
    });
  });

  it("an XLINE keeps its DIRECTION a direction — the elevation must not move it", () => {
    // The one place `projectToPlan` maps a vector rather than a point, and the
    // one that a zero elevation cannot see: with the plane raised, the point
    // translates and the direction must NOT. A fixture at elevation 0 has no
    // translation to leak, which is what let this survive a mutation pass.
    const e = on(xline(pt(0, 0), pt(1, 0)), SLOPE, 8);
    const p = projectToPlan(e);
    expect(p.type).toBe("xline");
    if (p.type !== "xline") return;
    // The slope's in-plane X is world +X and is not foreshortened, so the
    // direction survives whole — while the through point has moved with the
    // elevation, which is what says the two were treated differently.
    near(p.dir.x, 1);
    near(p.dir.y, 0);
    expect(Math.hypot(p.at.x, p.at.y)).toBeGreaterThan(1);
  });

  it("an XLINE running up an EDGE-ON plane becomes a point, not a NaN", () => {
    // The one arrangement where a direction vanishes: the wall's in-plane Y is
    // world UP, which has no plan direction at all.
    const p = projectToPlan(on(xline(pt(3, 0), pt(0, 1)), EAST));
    expect(p.type).toBe("line");
    if (p.type !== "line") return;
    expect(p.a).toEqual(p.b);
  });
});

describe("what the pane can do with the projection", () => {
  it("hit-tests where the entity is DRAWN, not where it is stored", () => {
    // The property the whole seam exists for. The wall's in-plane (10, 4) is
    // world (0, 10, 4), which draws at plan (0, 10) — clicking the stored
    // coordinate (10, 4) must MISS and clicking the drawn one must hit.
    const e = on(makeLine("l", pt(0, 0), pt(10, 4), "0"), EAST);
    const p = projectToPlan(e);
    expect(hitTest(p, pt(0, 5), 0.1)).toBe(true);
    expect(hitTest(p, pt(5, 2), 0.1)).toBe(false);
    // And the un-projected entity would have answered the other way round,
    // which is what makes this fixture able to see the difference at all.
    expect(hitTest(e, pt(5, 2), 0.1)).toBe(true);
  });

  it("bounds and marquee agree with the hit test, because all three see the projection", () => {
    const e = on(makeCircle("c", pt(0, 0), 5, "0"), SLOPE);
    const p = projectToPlan(e);
    const b = entityBounds(p);
    near(b.maxX - b.minX, 10);
    near(b.maxY - b.minY, 5);
    expect(intersectsBox(p, { minX: -1, minY: -1, maxX: 1, maxY: 1 })).toBe(false);
    expect(intersectsBox(p, { minX: 4, minY: -1, maxX: 6, maxY: 1 })).toBe(true);
  });

  it("offers grips at the projected positions, which is where they are drawn", () => {
    const e = on(makeLine("l", pt(0, 0), pt(10, 0), "0"), SLOPE);
    const p = projectToPlan(e);
    const g = gripPoints(p);
    // The slope's in-plane X is world +X and is not foreshortened, so the far
    // end lands at plan (10, 0) — the grips follow the drawing, not the store.
    near(g[2].x, 10);
    near(g[2].y, 0);
  });
});

describe("the 3D pane sees the other half of the same fact", () => {
  it("places in-plane coordinates in the world through the entity's own frame", () => {
    // `worldPathsOf` and `projectToPlan` are the two readers of one plane, and
    // dropping the Z from the first has to give the second — otherwise the pane
    // draws an entity somewhere the other pane cannot click it.
    const e = on(makeLine("l", pt(0, 0), pt(10, 4), "0"), EAST);
    const [path] = worldPathsOf(e, 0.01);
    const p = projectToPlan(e);
    expect(p.type).toBe("line");
    if (p.type !== "line") return;
    near(path[1].x, p.b.x);
    near(path[1].y, p.b.y);
    // ...and the Z the plan view cannot show is the one the 3D pane can.
    near(path[1].z, 4);
  });

  it("sweeps thickness along the entity's own normal", () => {
    // §16.8's sentence, made literal by the plane: a thickened line on a wall
    // grows EAST, not up.
    const e = on({ ...makeLine("l", pt(0, 0), pt(10, 0), "0"), thickness: 3 }, EAST);
    const paths = worldPathsOf(e, 0.01);
    const swept = paths[1];
    near(swept[0].x, 3);
    near(swept[0].z, 0);
  });
});
