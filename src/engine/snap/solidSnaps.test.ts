import { describe, expect, it } from "vitest";
import { hasAnalyticSnaps, solidSnapPoints } from "./solidSnaps";
import { findSnap3d } from "./snap3d";
import { DEFAULT_SNAPS, type SnapSettings } from "./snap";
import { solidEdgesOf } from "../scene/entity";
import { DEFAULT_APPEARANCE, type Entity, type SolidEntity } from "../scene/entity";
import { pt } from "../geometry/vec";
import { tiltAbout } from "../scene/solid";
import type { Projector } from "../render3d/pick3d";

/**
 * Snapping to a CURVED solid, from its parameters (spec.md §16.6, §16.9).
 *
 * The rule these exist for is one sentence of §16.6: "snapping to a tessellated
 * circular edge must return the TRUE circle's point, not a facet vertex... a snap
 * that exposed them would put every dimension a fraction of a sagitta out and make
 * the faceting a correctness problem instead of a visual one."
 *
 * So every assertion below is about EXACTNESS, and the fixtures are deliberately
 * coarse: a cylinder tessellated for a distant view has facets whose vertices are
 * visibly inside the true circle, and that gap is what a wrong answer falls into.
 */
const L = "0";
const all = (over: Partial<SnapSettings> = {}): SnapSettings => ({ ...DEFAULT_SNAPS, ...over });

/** A cylinder of radius 5, 20 tall, standing at the origin. */
const cylinder = (over: Partial<SolidEntity> = {}): SolidEntity => ({
  id: "c",
  type: "solid",
  layerId: L,
  ...DEFAULT_APPEARANCE,
  at: pt(0, 0),
  rotation: 0,
  primitive: { kind: "cylinder", radius: 5, height: 20 },
  ...over,
});

describe("a cylinder's rims come from its RADIUS", () => {
  it("offers a centre and four quadrants per rim, at exactly the radius", () => {
    const got = solidSnapPoints(cylinder(), all());
    const centres = got.filter((s) => s.kind === "center");
    const quads = got.filter((s) => s.kind === "quadrant");
    expect(centres.map((c) => c.point.z).sort((a, b) => a - b)).toEqual([0, 20]);
    expect(quads).toHaveLength(8);
    // EXACTLY 5 from the axis, on both rims. This is the assertion the whole
    // module exists for.
    for (const q of quads) {
      expect(Math.hypot(q.point.x, q.point.y)).toBe(5);
    }
  });

  it("is nearer the true circle than the drawn one ever is", () => {
    // The fixture that shows the gap: at a coarse tolerance the DRAWN rim is a
    // polygon whose vertices sit at the radius but whose edges cut inside it, and
    // whose vertex count is small enough that a facet is nowhere near a quadrant.
    // A snap taken from that geometry would answer a point up to a sagitta short.
    const drawn = solidEdgesOf(cylinder(), 2);
    const rim = drawn.find((edge) => edge.every((p) => Math.abs(p.z) < 1e-9))!;
    const worst = Math.min(
      ...rim.slice(0, -1).map((a, i) => {
        const b = rim[i + 1];
        return Math.hypot((a.x + b.x) / 2, (a.y + b.y) / 2);
      }),
    );
    expect(worst).toBeLessThan(5);
    // And what this module answers is 5, whatever the tessellation was.
    const quad = solidSnapPoints(cylinder(), all()).find((s) => s.kind === "quadrant")!;
    expect(Math.hypot(quad.point.x, quad.point.y)).toBe(5);
  });

  it("moves its rims with the solid's insertion point and elevation", () => {
    const moved = cylinder({ at: pt(10, -4), elevation: 3 });
    const centres = solidSnapPoints(moved, all()).filter((s) => s.kind === "center");
    expect(centres.map((c) => c.point)).toEqual([
      { x: 10, y: -4, z: 3 },
      { x: 10, y: -4, z: 23 },
    ]);
  });

  it("TURNS its rims with a tilted body", () => {
    // A quarter turn about world X lays the cylinder on its side, so the top rim's
    // centre moves from 20 up to 20 along −Y. Tilt is applied through the same
    // accessor the drawn edges use, so a tipped body's snaps are where it is drawn.
    const tipped = cylinder({ tilt: tiltAbout({ x: 1, y: 0, z: 0 }, Math.PI / 2) });
    const [base, far] = solidSnapPoints(tipped, all()).filter((s) => s.kind === "center");
    // The BASE rim is the pivot and does not move; the far one swings from 20 up to
    // 20 along −Y. Asserting both is what tells a tilt from a translation.
    expect(base.point.x).toBeCloseTo(0, 9);
    expect(base.point.y).toBeCloseTo(0, 9);
    expect(base.point.z).toBeCloseTo(0, 9);
    expect(far.point.x).toBeCloseTo(0, 9);
    expect(far.point.y).toBeCloseTo(-20, 9);
    expect(far.point.z).toBeCloseTo(0, 9);
    // And a quadrant turns with it: the one that pointed along +Y now points up.
    const up = solidSnapPoints(tipped, all()).find(
      (s) => s.kind === "quadrant" && s.point.z > 4.9,
    )!;
    expect(up.point.z).toBeCloseTo(5, 9);
  });

  it("respects the per-type toggles", () => {
    expect(solidSnapPoints(cylinder(), all({ quadrant: false })).every((s) => s.kind === "center"))
      .toBe(true);
    expect(solidSnapPoints(cylinder(), all({ center: false, quadrant: false }))).toEqual([]);
  });
});

describe("a cone has an APEX or a second rim, never both", () => {
  const cone = (topRadius: number): SolidEntity => ({
    ...cylinder(),
    id: "k",
    primitive: { kind: "cone", radius: 5, topRadius, height: 20 },
  });

  it("gives a pointed cone an endpoint at its tip", () => {
    const got = solidSnapPoints(cone(0), all());
    const tip = got.find((s) => s.kind === "endpoint")!;
    expect(tip.point).toEqual({ x: 0, y: 0, z: 20 });
    // ONE rim, so four quadrants — a second set on a point would put four markers
    // on top of each other.
    expect(got.filter((s) => s.kind === "quadrant")).toHaveLength(4);
  });

  it("gives a FRUSTUM two rims and no apex", () => {
    const got = solidSnapPoints(cone(2), all());
    expect(got.some((s) => s.kind === "endpoint")).toBe(false);
    expect(got.filter((s) => s.kind === "quadrant")).toHaveLength(8);
    // The top rim is at ITS radius, not the base's — the parameter this reads.
    const top = got.filter((s) => s.kind === "quadrant" && s.point.z === 20);
    for (const q of top) expect(Math.hypot(q.point.x, q.point.y)).toBe(2);
  });
});

describe("bodies with no edges at all", () => {
  const sphere = (): SolidEntity => ({
    ...cylinder(),
    id: "s",
    primitive: { kind: "sphere", radius: 7 },
  });

  it("offers a sphere's CENTRE and nothing else", () => {
    // §16.9 draws three great circles so a sphere reads as round; they are
    // indicative, exactly as a cylinder's four verticals are, and snapping to one
    // would be snapping to a drawing aid. The centre is a real point.
    const got = solidSnapPoints(sphere(), all());
    expect(got).toHaveLength(1);
    expect(got[0].kind).toBe("center");
    expect(got[0].point).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("says which primitives it can answer for at all", () => {
    expect(hasAnalyticSnaps(cylinder())).toBe(true);
    expect(hasAnalyticSnaps(sphere())).toBe(true);
    // A box is bounded by planes: its snaps come from the mesh, where every vertex
    // IS a corner, so this module deliberately declines it.
    expect(
      hasAnalyticSnaps({ ...cylinder(), primitive: { kind: "box", length: 1, width: 1, height: 1 } }),
    ).toBe(false);
    // And a TORUS is, for the same reason a sphere is: a smooth surface with a
    // centre and no edges.
    expect(
      hasAnalyticSnaps({
        ...cylinder(),
        primitive: { kind: "torus", radius: 10, tubeRadius: 2 },
      }),
    ).toBe(true);
  });
});

describe("through the pane's own picker", () => {
  /** A TOP view: screen x is world x, screen y is world −y, depth is world −z. */
  const top: Projector = (p) => ({ x: p.x, y: -p.y, depth: -p.z });

  it("finds a rim quadrant under the cursor, at the true radius", () => {
    // The end-to-end claim: a drafter pointing near where a cylinder's rim crosses
    // the X axis gets exactly (5, 0), not the facet vertex nearest it.
    const s = findSnap3d([cylinder() as Entity], top, pt(5.5, 0.4), 6, {
      enabled: all(),
      tolerance: 2,
    });
    expect(s!.kind).toBe("quadrant");
    expect(s!.point.x).toBe(5);
    expect(s!.point.y).toBe(0);
    expect(s!.entityId).toBe("c");
  });

  it("prefers the CENTRE when the cursor is over the axis", () => {
    const s = findSnap3d([cylinder() as Entity], top, pt(0.5, 0.5), 6, {
      enabled: all(),
      tolerance: 2,
    });
    expect(s!.kind).toBe("center");
    // The NEAR rim wins the depth tiebreak: both centres project to the same pixel,
    // and §16.6 resolves overlap by depth. Under this top view the top rim (z = 20)
    // is the nearer one.
    expect(s!.point.z).toBe(20);
  });
});
