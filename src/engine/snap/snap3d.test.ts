import { describe, expect, it } from "vitest";
import { apparentIntersections, findSnap3d, worldSnapCandidates } from "./snap3d";
import { DEFAULT_SNAPS, type SnapSettings } from "./snap";
import type { Projector } from "../render3d/pick3d";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  makePoint,
  makePolyline,
  makeText,
  type Entity,
  type SolidEntity,
} from "../scene/entity";
import { pt } from "../geometry/vec";
import { planeFrame, type Point3 } from "../geometry/plane";
import { worldPathsOf } from "../render3d/wireframe";
import { tiltAbout } from "../scene/solid";

/**
 * Object snap in the 3D pane — §16.6's rule 2 (spec.md §16.6, §2.5).
 *
 * The projector is written BY HAND, as `pick3d.test.ts` does and for the same
 * reason: the camera belongs to the pane, and what the engine is given is one
 * function from a world point to pixels and a depth. Every claim below is then
 * answerable with no WebGL context anywhere.
 *
 * **The projector is a FRONT view** — screen x is world x, screen y is world −z,
 * and depth is world y. Deliberately not a top view: a top view flattens exactly
 * the coordinate rule 2 exists to preserve, so it could not tell a snap that
 * returns a true 3D point from one that dropped its height.
 */
const front: Projector = (p) => ({ x: p.x, y: -p.z, depth: p.y });

/** A TOP view, for the cases that need a ray meeting the world plane at all. */
const top: Projector = (p) => ({ x: p.x, y: -p.y, depth: -p.z });

const L = "0";
const TOL = 0.01;

const all = (over: Partial<SnapSettings> = {}): SnapSettings => ({ ...DEFAULT_SNAPS, ...over });

/** Sort key so a candidate list can be compared without depending on its order. */
const key = (c: { kind: string; point: Point3 }) =>
  `${c.kind} ${c.point.x.toFixed(6)},${c.point.y.toFixed(6)},${c.point.z.toFixed(6)}`;

describe("a snap returns a TRUE 3D point", () => {
  it("offers an elevated line's endpoints at their height, not on the plane", () => {
    // §16.6 rule 2: "snapping to an endpoint sitting 10 units above the plane
    // yields that endpoint, Z included". The 2D pane cannot do this — its answer
    // is a plan point that the session drops onto the construction plane.
    const line: Entity = { ...makeLine("l", pt(0, 0), pt(10, 0), L), elevation: 10 };
    const got = worldSnapCandidates(line, all(), TOL).map(key).sort();
    expect(got).toEqual(
      [
        { kind: "endpoint", point: { x: 0, y: 0, z: 10 } },
        { kind: "endpoint", point: { x: 10, y: 0, z: 10 } },
        { kind: "midpoint", point: { x: 5, y: 0, z: 10 } },
      ]
        .map(key)
        .sort(),
    );
  });

  it("places a line on a TILTED plane through the plane's own frame", () => {
    // A 60° roof — `tiltedPlane.test.ts`'s fixture, chosen there because its
    // in-plane Y is foreshortened by exactly a half: a conversion that read
    // in-plane coordinates as world ones would put this endpoint at y = 0, z = 0
    // instead of half-way up the slope, and a factor-of-two error is not a
    // rounding error.
    const a = Math.PI / 3;
    const normal = { x: 0, y: -Math.sin(a), z: Math.cos(a) };
    const f = planeFrame(normal);
    const line: Entity = { ...makeLine("l", pt(0, 0), pt(0, 6), L), normal };
    const ends = worldSnapCandidates(line, all({ midpoint: false }), TOL);
    expect(ends).toHaveLength(2);
    // The far end is 6 units along the plane's own Y: (0, 6) placed.
    const far = ends.find((c) => Math.abs(c.point.z) > 1e-9)!;
    expect(far.point.x).toBeCloseTo(f.y.x * 6, 9);
    expect(far.point.y).toBeCloseTo(f.y.y * 6, 9);
    expect(far.point.z).toBeCloseTo(f.y.z * 6, 9);
    // Which for this roof is 3 across and 3√3 up — stated in numbers as well as
    // in the frame, so a wrong frame cannot satisfy both. (The plane's derived Y
    // is (0, ½, √3⁄2): the slope rises toward +Y, which is the direction the
    // arbitrary axis algorithm gives it and not one this test may choose.)
    expect(far.point.y).toBeCloseTo(3, 9);
    expect(far.point.z).toBeCloseTo(3 * Math.sqrt(3), 9);
  });

  it("takes a circle's centre and quadrants to its own elevation", () => {
    const c: Entity = { ...makeCircle("c", pt(0, 0), 5, L), elevation: 4 };
    const got = worldSnapCandidates(c, all(), TOL);
    expect(got.every((x) => x.point.z === 4)).toBe(true);
    expect(got.filter((x) => x.kind === "quadrant")).toHaveLength(4);
    expect(got.find((x) => x.kind === "center")!.point).toEqual({ x: 0, y: 0, z: 4 });
  });
});

describe("what the pane cannot DRAW it cannot snap to", () => {
  it("offers nothing for text, whose insertion point the 2D pane does offer", () => {
    // §16.6: text, dimensions, hatches and block references "produce no geometry
    // in the 3D pane and are therefore invisible AND unselectable there". A snap
    // marker floating where an invisible label sits would be worse than the gap.
    const t = makeText("t", pt(1, 2), "hello", 2.5, L);
    expect(worldSnapCandidates(t, all(), TOL)).toEqual([]);
  });

  it("offers nothing for a POINT entity, so Node cannot fire here", () => {
    // A point draws no path (`flatten` returns none for it), so the pane draws no
    // symbol for it. The same one gap, and stated because Node IS in §16.6's own
    // table of what each snap returns.
    expect(worldSnapCandidates(makePoint("p", pt(3, 3), L), all(), TOL)).toEqual([]);
  });
});

describe("solids, and the tessellation rule", () => {
  /** A box: x −5..5, y −4..4, z 0..6. */
  const box: Entity = {
    id: "b",
    type: "solid",
    layerId: L,
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    primitive: { kind: "box", length: 10, width: 8, height: 6 },
  };

  const cylinder: Entity = {
    id: "c",
    type: "solid",
    layerId: L,
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    primitive: { kind: "cylinder", radius: 5, height: 6 },
  };

  it("offers a box's eight corners, at their real heights", () => {
    const corners = worldSnapCandidates(box, all({ midpoint: false }), TOL);
    const unique = new Set(corners.map(key));
    expect(unique.size).toBe(8);
    expect([...corners].every((c) => c.point.z === 0 || c.point.z === 6)).toBe(true);
    // A corner, exactly: the box is centred in plan and sits on z = 0.
    expect(corners.some((c) => key(c) === key({ kind: "endpoint", point: { x: 5, y: 4, z: 6 } })))
      .toBe(true);
  });

  it("offers a cylinder's RIMS, and no facet vertex among them", () => {
    // ⚠ This test used to assert an empty list, and the refusal was right at the
    // time: a mesh cannot say which of its vertices are corners. The answer now
    // comes from the PRIMITIVE (`solidSnaps.ts`), so §16.6's table is kept rather
    // than declined — two rim centres and eight quadrants, every one of them at
    // EXACTLY the radius, which is the property the refusal was protecting.
    const got = worldSnapCandidates(cylinder, all(), TOL);
    expect(got.filter((c) => c.kind === "center")).toHaveLength(2);
    const quads = got.filter((c) => c.kind === "quadrant");
    expect(quads).toHaveLength(8);
    for (const q of quads) expect(Math.hypot(q.point.x, q.point.y)).toBe(5);
    // And nothing else: no endpoint, no midpoint, because a full circle has
    // neither and a facet vertex is not one.
    expect(got.some((c) => c.kind === "endpoint" || c.kind === "midpoint")).toBe(false);
  });
});

describe("resolved in SCREEN space", () => {
  const line: Entity = { ...makeLine("l", pt(0, 0), pt(10, 0), L), elevation: 10 };

  it("finds an endpoint the cursor is near, in pixels", () => {
    // The near endpoint projects to (10, −10) under the front view.
    const s = findSnap3d([line], front, pt(11, -11), 6, { enabled: all(), tolerance: TOL });
    expect(s).not.toBeNull();
    expect(s!.kind).toBe("endpoint");
    expect(s!.point).toEqual({ x: 10, y: 0, z: 10 });
    expect(s!.entityId).toBe("l");
  });

  it("ignores one outside the aperture, however near it is in the WORLD", () => {
    // 30 px away and only 3 world units: a world-space aperture would catch it.
    expect(
      findSnap3d([line], front, pt(40, -11), 6, { enabled: all(), tolerance: TOL }),
    ).toBeNull();
  });

  it("keeps the aperture constant with distance, as the pickbox does", () => {
    // The same endpoint through a projector at half the scale: the pixels halve,
    // so a cursor 5 px away in the first view is 2.5 px away here and the snap
    // reaches further in world terms — which is §16.6's "picking accuracy
    // degrades with distance exactly as the projection does".
    const half: Projector = (p) => ({ x: p.x / 2, y: -p.z / 2, depth: p.y });
    expect(findSnap3d([line], half, pt(5, -5), 2, { enabled: all(), tolerance: TOL })).not.toBeNull();
  });
});

describe("which candidate wins", () => {
  it("prefers an endpoint to Nearest under the same cursor — §2.5's tiers", () => {
    // Nearest returns a point ON the curve, so it is almost always closer than the
    // curve's own endpoint; ranking by distance alone would let it swallow every
    // precise snap. The cursor here is a pixel PAST the end, so Nearest's answer
    // is nearer in pixels and must still lose.
    const line: Entity = makeLine("l", pt(0, 0), pt(10, 0), L);
    // Nearest needs the ray: it is the analytic nearest point to where the ray
    // meets the entity's own plane, never a vertex of the drawn polyline. A TOP
    // view, so the ray meets the world plane at all — under a front view it is
    // parallel to it, no nearest candidate exists, and this test would pass by
    // being vacuous.
    const query = {
      enabled: all({ nearest: true }),
      ray: { origin: { x: 9.5, y: 0, z: 100 }, dir: { x: 0, y: 0, z: -1 } },
      tolerance: TOL,
    };
    // The cursor is EXACTLY on the curve, half a pixel short of the end, so
    // Nearest's answer is strictly closer and must still lose to the tier.
    expect(findSnap3d([line], top, pt(9.5, 0), 6, query)!.kind).toBe("endpoint");
    expect(findSnap3d([line], top, pt(9.5, 0), 6, query)!.point.x).toBe(10);
    // And the vacuity guard: with the precise types off, Nearest IS there.
    const only = findSnap3d([line], top, pt(9.5, 0), 6, {
      ...query,
      enabled: all({ nearest: true, endpoint: false, midpoint: false }),
    })!;
    expect(only.kind).toBe("nearest");
    expect(only.point.x).toBeCloseTo(9.5, 9);
  });

  it("returns Nearest when nothing else is in reach, on the CURVE", () => {
    const line: Entity = makeLine("l", pt(0, 0), pt(10, 0), L);
    // 5.5 along and NOT the middle — at the middle the answer coincides with the
    // Midpoint snap and the test could not tell which one it got — with an aperture
    // of 3 px, so neither endpoint is in reach either. Nearest is the fallback of
    // last resort (§2.5) and this is what "last" means: nothing else was available.
    // The TOP view here, and the reason is the feature itself: a nearest is found
    // by meeting the entity's OWN plane, and a front view looks along the world
    // plane this line lies in — from there the pane cannot resolve a point on it at
    // all, which is the same refusal §16.3 makes about a wall seen from above.
    const s = findSnap3d([line], top, pt(5.5, 0), 3, {
      enabled: all({ nearest: true, midpoint: false }),
      ray: { origin: { x: 5.5, y: 0, z: 100 }, dir: { x: 0, y: 0, z: -1 } },
      tolerance: TOL,
    });
    expect(s!.kind).toBe("nearest");
    expect(s!.point).toEqual({ x: 5.5, y: 0, z: 0 });
  });

  it("measures Nearest from where the ray MEETS the plane, not from its origin", () => {
    // An OBLIQUE ray onto an elevated line, which is the case that tells the two
    // apart: the ray starts at x = 26 and crosses the line's plane at x = 6, so a
    // nearest computed from the ray's origin would answer the line's far END
    // instead of the point under the cursor. A vertical ray cannot tell them apart
    // — its origin and its hit have the same x and y — and neither can a circle,
    // which is symmetric in exactly the thing under test.
    const line: Entity = { ...makeLine("l", pt(0, 0), pt(10, 0), L), elevation: 10 };
    const s = findSnap3d([line], top, pt(6, 0), 3, {
      enabled: all({ nearest: true, endpoint: false, midpoint: false }),
      ray: { origin: { x: 26, y: 0, z: 30 }, dir: { x: -1, y: 0, z: -1 } },
      tolerance: TOL,
    });
    expect(s).not.toBeNull();
    expect(s!.kind).toBe("nearest");
    expect(s!.point.x).toBeCloseTo(6, 9);
    expect(s!.point.z).toBe(10);
  });

  it("puts Nearest on the TRUE circle, not on a facet of the drawn one", () => {
    // §16.6's tessellation rule applies to Nearest as much as to a vertex: the
    // answer is the analytic nearest point to where the ray meets the circle's own
    // plane, so it is at EXACTLY the radius. A nearest walked along the drawn
    // polyline would fall inside the circle by up to a sagitta, and at this
    // deliberately coarse tolerance that error is 0.01 — small, and exactly the
    // kind of small that makes a dimension wrong.
    const circle: Entity = makeCircle("c", pt(0, 0), 5, L);
    const s = findSnap3d([circle], top, pt(6, 0), 6, {
      enabled: all({ nearest: true, quadrant: false, center: false }),
      ray: { origin: { x: 6, y: 0, z: 100 }, dir: { x: 0, y: 0, z: -1 } },
      tolerance: 0.5,
    });
    expect(s!.kind).toBe("nearest");
    expect(Math.hypot(s!.point.x, s!.point.y)).toBe(5);
  });

  it("takes the NEARER of two candidates under one cursor", () => {
    // Two lines whose endpoints project to the same pixel and differ only in
    // depth. §16.6 resolves overlap by depth for picking, and a snap is a pick.
    const near: Entity = makeLine("near", pt(0, 1), pt(10, 1), L);
    const far: Entity = makeLine("far", pt(0, 50), pt(10, 50), L);
    const s = findSnap3d([far, near], front, pt(10, 0), 6, { enabled: all(), tolerance: TOL });
    expect(s!.entityId).toBe("near");
  });
});

describe("the one-shot override", () => {
  const line: Entity = makeLine("l", pt(0, 0), pt(10, 0), L);

  it("forces its type even with that type toggled off", () => {
    const s = findSnap3d([line], front, pt(5.5, 0), 6, {
      // Midpoint off in the settings, and forced anyway: an override "ignores the
      // global toggles" (§2.5), master switch included.
      enabled: all({ midpoint: false, endpoint: true }),
      override: "midpoint",
      tolerance: TOL,
    });
    expect(s!.kind).toBe("midpoint");
    expect(s!.point).toEqual({ x: 5, y: 0, z: 0 });
  });

  it("suppresses snapping entirely for None, which is not the same as no override", () => {
    expect(
      findSnap3d([line], front, pt(10, 0), 6, {
        enabled: all(),
        override: "none",
        tolerance: TOL,
      }),
    ).toBeNull();
  });
});

describe("the types that measure from somewhere else", () => {
  /**
   * A ROOF — normal (0, −sin 60, cos 60) — so "in the entity's own plane" and "in
   * the world" are different answers, and a base point read in the wrong one lands
   * visibly elsewhere. On the world plane the two coincide and the conversion
   * under test would be invisible.
   */
  const a = Math.PI / 3;
  const roof = { x: 0, y: -Math.sin(a), z: Math.cos(a) };
  const f = planeFrame(roof);
  /** In-plane (x, y) placed onto that roof. */
  const on = (x: number, y: number) => ({
    x: x * f.x.x + y * f.y.x,
    y: x * f.x.y + y * f.y.y,
    z: x * f.x.z + y * f.y.z,
  });

  it("finds the PERPENDICULAR foot in the entity's own plane", () => {
    // ⚠ A DIAGONAL line, and the diagonal is load-bearing. Against a line along the
    // plane's own X, the foot depends only on the base point's x — which both the
    // right reading and the wrong one share — so a mutation reading the base in
    // WORLD coordinates survived. On y = x both coordinates matter: the foot of
    // in-plane (0, 8) is (4, 4), where the world reading would give (2, 2).
    const line: Entity = { ...makeLine("l", pt(0, 0), pt(10, 10), L), normal: roof };
    const want = on(4, 4);
    const s = findSnap3d([line], (p) => ({ x: p.x, y: -p.z, depth: p.y }), pt(want.x, -want.z), 6, {
      enabled: all({ endpoint: false, midpoint: false, nearest: false }),
      base: on(0, 8),
      tolerance: TOL,
    });
    expect(s!.kind).toBe("perpendicular");
    expect(s!.point.x).toBeCloseTo(want.x, 9);
    expect(s!.point.y).toBeCloseTo(want.y, 9);
    expect(s!.point.z).toBeCloseTo(want.z, 9);
  });

  it("offers neither type with NO previous point", () => {
    // §2.5: both are computed relative to the command's previous point, so at a
    // first point they are meaningless — which is what the override menu means by
    // greying them rather than hiding them.
    const line: Entity = { ...makeLine("l", pt(0, 0), pt(10, 10), L), normal: roof };
    const want = on(4, 4);
    expect(
      findSnap3d([line], (p) => ({ x: p.x, y: -p.z, depth: p.y }), pt(want.x, -want.z), 6, {
        enabled: all({ endpoint: false, midpoint: false, nearest: false }),
        tolerance: TOL,
      }),
    ).toBeNull();
  });

  it("finds a TANGENT from a point outside a circle", () => {
    // Two tangents exist from a point outside; both touch the circle, so whichever
    // is nearer the cursor is the right answer and both are at the radius.
    const circle: Entity = makeCircle("c", pt(0, 0), 5, L);
    const s = findSnap3d([circle], top, pt(4, -3), 6, {
      enabled: all({ quadrant: false, center: false, nearest: false }),
      base: { x: 0, y: 12, z: 0 },
      tolerance: TOL,
    });
    expect(s!.kind).toBe("tangent");
    expect(Math.hypot(s!.point.x, s!.point.y)).toBeCloseTo(5, 9);
  });
});

describe("INTERSECTION is a question about a PAIR", () => {
  it("finds where two coplanar lines cross, in their shared plane", () => {
    const a2 = Math.PI / 3;
    const roof = { x: 0, y: -Math.sin(a2), z: Math.cos(a2) };
    const f = planeFrame(roof);
    const on = (x: number, y: number) => ({
      x: x * f.x.x + y * f.y.x,
      y: x * f.x.y + y * f.y.y,
      z: x * f.x.z + y * f.y.z,
    });
    // ⚠ Crossing AWAY from the origin, because in-plane (0, 0) places to world
    // (0, 0, 0) — the same point a solve that forgot the plane would answer. A
    // mutation putting every intersection on the world plane survived until this
    // pair crossed at (4, 6), whose z is 3√3 and not zero.
    const one: Entity = { ...makeLine("a", pt(-10, 6), pt(10, 6), L), normal: roof };
    const two: Entity = { ...makeLine("b", pt(4, -10), pt(4, 10), L), normal: roof };
    const want = on(4, 6);
    const s = findSnap3d([one, two], (p) => ({ x: p.x, y: -p.z, depth: p.y }), pt(want.x, -want.z), 6, {
      enabled: all({ endpoint: false, midpoint: false, nearest: false }),
      tolerance: TOL,
    });
    expect(s!.kind).toBe("intersection");
    expect(s!.point.x).toBeCloseTo(want.x, 6);
    expect(s!.point.y).toBeCloseTo(want.y, 6);
    expect(s!.point.z).toBeCloseTo(want.z, 6);
    // Off the world plane, which is the whole point: 6 along a 60° roof rises
    // 3√3, and a solve that dropped the plane would answer zero.
    expect(s!.point.z).toBeCloseTo(3 * Math.sqrt(3), 6);
  });

  it("refuses a pair that only crosses IN THE VIEW", () => {
    // Two lines at different elevations cross on screen and miss in space by ten
    // units. §16.6 has a name for what a drafter wants there — Apparent
    // Intersection — and it is specified and not built; answering a true
    // Intersection would be the marker lying about what it found (§2.5).
    const low: Entity = makeLine("a", pt(-10, 0), pt(10, 0), L);
    const high: Entity = { ...makeLine("b", pt(0, -10), pt(0, 10), L), elevation: 10 };
    const s = findSnap3d([low, high], top, pt(0, 0), 6, {
      enabled: all({ endpoint: false, midpoint: false, nearest: false, intersection: true }),
      tolerance: TOL,
    });
    expect(s).toBeNull();
  });
});

describe("§16.6's APPARENT intersection", () => {
  /**
   * Two lines that cross ON SCREEN and miss by ten units in space: one on the
   * ground running east, one ten up running north. Under the top view they cross
   * at the origin; in space they are nowhere near each other.
   */
  const low: Entity = makeLine("low", pt(-10, 0), pt(10, 0), L);
  const high: Entity = { ...makeLine("high", pt(0, -10), pt(0, 10), L), elevation: 10 };

  it("returns the point on the entity NEARER THE CAMERA", () => {
    // Under `top`, depth is −z, so the HIGH line is the near one and §16.6 says its
    // point is the answer: (0, 0, 10), not (0, 0, 0).
    const s = findSnap3d([low, high], top, pt(0, 0), 6, {
      enabled: all({ apparent: true, endpoint: false, midpoint: false, nearest: false }),
      tolerance: TOL,
    });
    expect(s!.kind).toBe("apparent");
    expect(s!.point.z).toBe(10);
    expect(s!.entityId).toBe("high");
  });

  it("returns the OTHER one when the camera is on the other side", () => {
    // The vacuity guard, and the assertion that makes "nearer the camera" mean
    // something: from below, the same crossing answers the ground line. A rule that
    // always took the first entity, or the higher one, would pass the test above.
    const fromBelow: Projector = (p) => ({ x: p.x, y: -p.y, depth: p.z });
    const s = findSnap3d([low, high], fromBelow, pt(0, 0), 6, {
      enabled: all({ apparent: true, endpoint: false, midpoint: false, nearest: false }),
      tolerance: TOL,
    });
    expect(s!.kind).toBe("apparent");
    expect(s!.point.z).toBe(0);
    expect(s!.entityId).toBe("low");
  });

  it("is OFF by default, because it fires wherever anything overlaps", () => {
    expect(DEFAULT_SNAPS.apparent).toBe(false);
    expect(
      findSnap3d([low, high], top, pt(0, 0), 6, {
        enabled: all({ endpoint: false, midpoint: false, nearest: false }),
        tolerance: TOL,
      }),
    ).toBeNull();
  });

  it("does NOT fire where the curves genuinely meet", () => {
    // A real crossing is a true Intersection, already offered in the same tier with
    // the marker that says the curves meet. Two markers on one point, one of them
    // lying, is what §2.5 forbids.
    //
    // ⚠ Asserted on the CANDIDATE LIST, not on the winner: both kinds are tier 0 at
    // the same point, so the winner is decided by which was considered first and a
    // mutation removing this guard survived a test that only looked at the answer.
    const alsoLow: Entity = makeLine("b", pt(0, -10), pt(0, 10), L);
    expect(apparentIntersections([low, alsoLow], top, pt(0, 0), 6, TOL)).toEqual([]);
    // And what a drafter gets there is the honest one.
    const s = findSnap3d([low, alsoLow], top, pt(0, 0), 6, {
      enabled: all({ apparent: true, endpoint: false, midpoint: false, nearest: false }),
      tolerance: TOL,
    });
    expect(s!.kind).toBe("intersection");
  });

  it("never pairs a body with ITSELF, however its own edges cross in the view", () => {
    // A box at an angle crosses its own projection wherever a near edge passes a
    // far one — which is most of them. Marking those would put an apparent
    // intersection on every silhouette crossing in the model, so only pairs of
    // DIFFERENT entities count.
    //
    // ⚠ The fixture has to be a body whose edges genuinely cross in projection:
    // two parallel lines cannot tell self-pairing from no crossing at all, and a
    // PLANAR entity cannot self-cross apparently — the projection of a plane is
    // affine, so a crossing in its projection is a crossing in its plane.
    const box: Entity = {
      id: "b",
      type: "solid",
      layerId: L,
      ...DEFAULT_APPEARANCE,
      at: pt(0, 0),
      rotation: 0,
      primitive: { kind: "box", length: 10, width: 8, height: 6 },
    };
    const oblique: Projector = (p) => ({
      x: p.x * 0.866 + p.y * 0.866,
      y: p.x * 0.5 - p.y * 0.5 - p.z,
      depth: -p.z,
    });
    // A generous aperture over the middle of the body, where its edges overlap most.
    expect(apparentIntersections([box], oblique, pt(0, -3), 40, TOL)).toEqual([]);
  });

  it("does not cross two segments' EXTENSIONS", () => {
    // Both parameters are bounded to [0, 1] because a snap has to land on geometry
    // that exists (§2.5). Two stubs whose extensions would meet at the origin, and
    // a cursor sitting there: nothing.
    const east: Entity = makeLine("e", pt(4, 0), pt(10, 0), L);
    const north: Entity = { ...makeLine("n", pt(0, 4), pt(0, 10), L), elevation: 10 };
    expect(apparentIntersections([east, north], top, pt(0, 0), 6, TOL)).toEqual([]);
  });

  it("outranks the derived snaps, as §16.6 says it does", () => {
    // "Ranks in tier 1 with Intersection when on" — this project's tier 0. The
    // crossing is placed exactly at a line's MIDPOINT, so both candidates are at
    // one screen point and only the tier can separate them.
    // ⚠ The two must CROSS in the view: written parallel at first, which produced
    // no apparent candidate at all and made the test measure nothing.
    const s = findSnap3d([low, high], top, pt(0, 0), 6, {
      enabled: all({ apparent: true, endpoint: false, nearest: false }),
      tolerance: TOL,
    });
    // Both lines' midpoints are at the origin too, and midpoint is tier 1.
    expect(s!.kind).toBe("apparent");
  });

  it("ignores an entity crossing ITSELF in the view", () => {
    // A folded polyline seen from the side crosses its own projection everywhere,
    // and marking that would put an apparent intersection on every self-overlap in
    // the model. Only pairs of DIFFERENT entities count.
    // ⚠ Written with LINES rather than a polyline, and not for simplicity: a
    // `PolyVertex` carries a `bulge`, and a vertex literal without one passes every
    // test and fails `tsc` — which is the build catching what the suite cannot, for
    // the second time in this project.
    const folded: Entity = { ...makeLine("f", pt(-10, 0), pt(10, 0), L), elevation: 0 };
    const other: Entity = { ...makeLine("z", pt(-10, 0), pt(10, 0), L), elevation: 5 };
    const s = findSnap3d([folded, other], (p) => ({ x: p.x, y: -p.z, depth: p.y }), pt(0, 0), 6, {
      enabled: all({ apparent: true, endpoint: false, midpoint: false, nearest: false }),
      tolerance: TOL,
    });
    // The two are parallel in this view and never cross, so nothing is offered —
    // which is the point: no self-pairing, and no crossing invented from an overlap.
    expect(s).toBeNull();
  });
});

/**
 * A TILTED extrusion's snaps must be where its edges are DRAWN (spec.md §16.6,
 * §16.13).
 *
 * ⚠⚠ **This was reported, and the report named the symptom rather than the
 * cause**: clicking on an endpoint made the object snap to a midpoint. The
 * ranking was the obvious suspect and was innocent — `PRIORITY` puts endpoint in
 * tier 0 and midpoint in tier 1, so an endpoint wins from anywhere inside the
 * aperture. It cannot lose a contest it is IN, so the only way midpoint answers a
 * click on a corner is for the corner to have no endpoint candidate near it.
 *
 * And it had none, because `extrusionProfileCandidates` built its points from the
 * consumed PROFILE and the height alone and never applied the solid's TILT, while
 * `solidEdgesOf` — what the pane draws from — applies it through `applyTilt`. So
 * every candidate on a tipped extrusion sat at the body's UPRIGHT position: a
 * whole cloud of snaps offset from the geometry on screen, close enough to stay
 * inside the aperture and answer, far enough to answer with the wrong point.
 *
 * `entity.ts` states the invariant this broke in as many words — *"a tilted body
 * cannot come out turned in one view and upright in another"* — and
 * `solidSnaps.ts` already tilts LAST for exactly this reason. The extrusion path
 * was the one accessor that went round both.
 *
 * The assertion is against the DRAWN geometry rather than against numbers written
 * here: what a drafter clicks is the edge the pane painted, so `worldPathsOf` is
 * the oracle, and a fixture of expected coordinates would only restate whatever
 * the code did.
 */
describe("a TILTED extrusion snaps where it is DRAWN", () => {
  const profile: Entity = makePolyline(
    "prof",
    [
      { ...pt(-20, -15), bulge: 0 },
      { ...pt(20, -15), bulge: 0 },
      { ...pt(20, 15), bulge: 0 },
      { ...pt(-20, 15), bulge: 0 },
    ],
    true,
    L,
  );

  const extrusion = (over: Partial<SolidEntity> = {}): SolidEntity => ({
    id: "x",
    type: "solid",
    layerId: L,
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    primitive: {
      kind: "extrusion",
      profileId: "prof",
      loop: [pt(-20, -15), pt(20, -15), pt(20, 15), pt(-20, 15)],
      height: 25,
    },
    ...over,
  });

  const lookup = (id: string) => (id === "prof" ? profile : undefined);

  /** Every corner the pane paints, deduplicated — the points a drafter aims at. */
  const drawnCorners = (e: SolidEntity): Point3[] => {
    const seen = new Map<string, Point3>();
    for (const path of worldPathsOf(e, TOL)) {
      for (const p of path) {
        seen.set(`${p.x.toFixed(6)},${p.y.toFixed(6)},${p.z.toFixed(6)}`, p);
      }
    }
    return [...seen.values()];
  };

  it("offers an ENDPOINT at every corner it draws, tipped", () => {
    const tipped = extrusion({ tilt: tiltAbout({ x: 1, y: 0.2, z: 0 }, 0.6) });
    const cands = worldSnapCandidates(tipped, all(), TOL, null, null, lookup);
    const ends = cands.filter((c) => c.kind === "endpoint");
    const corners = drawnCorners(tipped);
    // Eight corners on a four-sided profile: the base ring and the top ring.
    expect(corners).toHaveLength(8);
    for (const corner of corners) {
      const hit = ends.some(
        (c) =>
          Math.hypot(c.point.x - corner.x, c.point.y - corner.y, c.point.z - corner.z) < 1e-9,
      );
      expect(
        hit,
        `no endpoint candidate at drawn corner (${corner.x}, ${corner.y}, ${corner.z})`,
      ).toBe(true);
    }
  });

  it("answers ENDPOINT, not midpoint, at a corner under the cursor", () => {
    // The reported click, made into an assertion: aim exactly at a painted corner in a
    // view that foreshortens the body, and take what comes back.
    const tipped = extrusion({ tilt: tiltAbout({ x: 1, y: 0.2, z: 0 }, 0.6) });
    const corners = drawnCorners(tipped);
    for (const corner of corners) {
      const s = front(corner);
      const got = findSnap3d([tipped], front, { x: s.x, y: s.y }, 12, {
        enabled: all(),
        tolerance: TOL,
        lookup,
      });
      const where = `at drawn corner (${corner.x}, ${corner.y}, ${corner.z})`;
      expect(got?.kind, where).toBe("endpoint");
      // ⚠ And it must land ON the corner, which is the assertion with the teeth:
      // a displaced candidate cloud can still be the right KIND while answering a
      // different corner's point, and a drafter measuring from it is wrong by the
      // whole offset with nothing on screen to say so.
      const p = got?.point ?? { x: NaN, y: NaN, z: NaN };
      expect(Math.hypot(p.x - corner.x, p.y - corner.y, p.z - corner.z), where).toBeLessThan(
        1e-9,
      );
    }
  });

  it("tilts a TAPERED extrusion's base ring too", () => {
    // The taper branch returns the base alone and returned it EARLY, before the
    // translation — so it is a second exit that has to be tilted, and a fix applied
    // to the pair below it would leave this one upright.
    const tipped = extrusion({
      tilt: tiltAbout({ x: 1, y: 0.2, z: 0 }, 0.6),
      primitive: {
        kind: "extrusion",
        profileId: "prof",
        loop: [pt(-20, -15), pt(20, -15), pt(20, 15), pt(-20, 15)],
        height: 25,
        taper: 0.2,
      },
    });
    const ends = worldSnapCandidates(tipped, all(), TOL, null, null, lookup).filter(
      (c) => c.kind === "endpoint",
    );
    expect(ends.length).toBeGreaterThan(0);
    // The base ring is the profile turned by the tilt. An untilted answer sits at
    // z = 0 on every corner, which is what this catches.
    expect(ends.some((c) => Math.abs(c.point.z) > 1e-6)).toBe(true);
  });

  it("leaves an UPRIGHT extrusion exactly where it was — the control", () => {
    const upright = extrusion();
    const cands = worldSnapCandidates(upright, all(), TOL, null, null, lookup);
    const ends = cands.filter((c) => c.kind === "endpoint");
    for (const corner of drawnCorners(upright)) {
      const hit = ends.some(
        (c) =>
          Math.hypot(c.point.x - corner.x, c.point.y - corner.y, c.point.z - corner.z) < 1e-9,
      );
      expect(hit, `upright corner (${corner.x}, ${corner.y}, ${corner.z})`).toBe(true);
    }
  });
});

/**
 * §6.10's ARRAY in the 3D pane.
 *
 * ⚠⚠ **Arrays were INERT here while the 2D pane answered every snap type for
 * one.** `findSnap3d` takes a list of entities and no drawing, so nothing could
 * resolve an array's sources — a drafter who learns that an array snaps in plan
 * and finds it dead in 3D has met an inconsistency rather than a design. The
 * resolver arrives on `lookup`'s terms: a function, because this module has no
 * drawing to ask, and absent means the old behaviour.
 *
 * ⚠⚠ **Expanded at the ENTITY level rather than by handing the resolver down to
 * `characteristicPoints`, and that avoided a real defect.** The per-entity path
 * places 2D results into THAT entity's plane frame; an array's items keep their
 * own planes, so a source on a different plane from its array would have had
 * every candidate placed in the wrong one.
 *
 * ⚠ **The sources are ELEVATED off z = 0 on purpose**, and the members and
 * spacing vary. A flat array at z = 0 is the axis-aligned trap in a new
 * dimension: it cannot show whether the depth was placed at all, because every
 * right and wrong answer has z = 0.
 */
describe("§6.10 an ARRAY snaps in the 3D pane", () => {
  const arrayed = (): { entity: Entity; items: (e: Entity) => Entity[] } => {
    const line = { ...makeLine("L", pt(0, 0), pt(4, 0), "0"), elevation: 7 } as Entity;
    const circ = { ...makeCircle("C", pt(0, 20), 2, "0"), elevation: 7 } as Entity;
    const entity = {
      id: "A",
      type: "array",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: pt(2, 10),
      sourceIds: ["L", "C"],
      // ⚠ 50 apart, so which PLACEMENT answered is unmistakable.
      params: { kind: "rectangular", columns: 2, rows: 1, columnSpacing: 50, rowSpacing: 5, angle: 0 },
      placements: [
        { offset: pt(0, 0), turn: 0 },
        { offset: pt(50, 0), turn: 0 },
      ],
    } as unknown as Entity;
    const placed = [
      line,
      circ,
      { ...(line as never as { a: unknown }), id: "L2", a: pt(50, 0), b: pt(54, 0), elevation: 7 } as Entity,
      { ...(circ as never as { center: unknown }), id: "C2", center: pt(50, 20), elevation: 7 } as Entity,
    ];
    return { entity, items: (e) => (e.type === "array" ? placed : []) };
  };

  const q = (items?: (e: Entity) => Entity[]) =>
    ({ enabled: all({ nearest: false }), tolerance: TOL, items }) as never;

  it("⚠⚠ answers on the SECOND placement, and carries its ELEVATION", () => {
    const { entity, items } = arrayed();
    const s = findSnap3d([entity], top, { x: 54, y: 0 }, 8, q(items));
    expect(s?.kind).toBe("endpoint");
    expect(s?.point.x).toBeCloseTo(54, 9);
    // ⚠ The whole reason the sources are off the ground: z = 0 would prove nothing.
    expect(s?.point.z, "the depth was not placed").toBeCloseTo(7, 9);
  });

  it("⚠ reaches the CIRCLE member, which the line cannot answer for", () => {
    const { entity, items } = arrayed();
    const s = findSnap3d([entity], top, { x: 50, y: -20 }, 8, q(items));
    expect(s?.kind).toBe("center");
    expect(s?.point.z).toBeCloseTo(7, 9);
  });

  it("⚠⚠ every candidate names the ARRAY, never a transient item", () => {
    const { entity, items } = arrayed();
    expect(findSnap3d([entity], top, { x: 54, y: 0 }, 8, q(items))?.entityId).toBe("A");
  });

  /**
   * ⚠⚠ **A MEMBER ON A DIFFERENT PLANE FROM ITS ARRAY, which is the case my
   * other fixtures cannot see.** Every source above shares the array's plane, so
   * placing a candidate in the array's frame instead of the item's would give
   * the same answer and the design choice would be untested — I claimed in the
   * code to have avoided that defect and had nothing that could catch it.
   *
   * ⚠ The expected point comes from `worldPathsOf`, the accessor the PANE draws
   * from, rather than from arithmetic repeated here. This file's own rule: a
   * snap must answer where the drafter can see the geometry, so the drawn
   * position is the oracle rather than a second computation of it.
   */
  it("⚠⚠ places a TILTED member in its OWN plane, not the array's", () => {
    // The line is on the wall plane (normal −Y); the array is on the world one.
    // ⚠ Along the plane's +Y, not its +X. A line along the tilted frame's X axis
    // maps back onto world X and stays at z = 0 — the vacuity guard below caught
    // exactly that on the first attempt, which is the axis-aligned trap wearing
    // a third disguise.
    const tilted = {
      ...makeLine("T", pt(0, 0), pt(0, 4), "0"),
      normal: { x: 0, y: -1, z: 0 },
    } as Entity;
    const entity = {
      id: "A",
      type: "array",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: pt(2, 0),
      sourceIds: ["T"],
      params: { kind: "rectangular", columns: 1, rows: 1, columnSpacing: 50, rowSpacing: 5, angle: 0 },
      placements: [{ offset: pt(0, 0), turn: 0 }],
    } as unknown as Entity;

    // Where the pane actually draws the member's far end.
    const drawn = worldPathsOf(tilted, TOL)[0]!;
    const end = drawn[drawn.length - 1]!;
    // ⚠ A vacuity guard: if the tilt put the end back on z = 0 this test would
    // agree with the wrong frame as readily as the right one.
    expect(Math.abs(end.z), "the fixture is not actually tilted").toBeGreaterThan(0.5);

    const seen = top(end);
    const s = findSnap3d([entity], top, { x: seen.x, y: seen.y }, 8, q(() => [tilted]));
    expect(s?.kind).toBe("endpoint");
    expect(s?.point.x).toBeCloseTo(end.x, 9);
    expect(s?.point.y).toBeCloseTo(end.y, 9);
    expect(s?.point.z, "placed in the wrong plane").toBeCloseTo(end.z, 9);
  });

  /**
   * ⚠ Absent, the old behaviour exactly: nothing. That is the honest answer for
   * a caller that cannot place the items, and it is what every caller got before
   * the resolver existed — asserted so the option cannot quietly become a guess.
   */
  it("⚠ without a resolver an array is still inert, rather than guessing", () => {
    const { entity } = arrayed();
    expect(findSnap3d([entity], top, { x: 54, y: 0 }, 8, q(undefined))).toBeNull();
  });
});
