import { describe, expect, it } from "vitest";
import { worldSnapCandidates } from "./snap3d";
import { DEFAULT_SNAPS, type SnapSettings } from "./snap";
import { profileLoop } from "../scene/profile";
import { profilePoint, toLocal } from "../scene/solid";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  makePolyline,
  type Entity,
  type SolidEntity,
} from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * §16.6's snapping to a DERIVED solid, which turned out not to need a richer
 * solid at all.
 *
 * §16.6 recorded it as blocked on "carrying the profile's source CURVES rather
 * than its flattened loop". §16.11 already does: **the profile is consumed, not
 * deleted** — a circle extruded to a column is still a circle, invisible, at the
 * column's base. So the assertions here are all EXACTNESS assertions, against
 * fixtures tessellated coarsely enough that a facet answer would be visibly
 * wrong: that is §16.6's own rule, and it is the whole reason the flattened loop
 * could not answer.
 */
const L = "0";
const all = (over: Partial<SnapSettings> = {}): SnapSettings => ({ ...DEFAULT_SNAPS, ...over });
const TOL = 1;

/** The circle every fixture extrudes: radius 5, centred at (10, 4). */
const CIRCLE = makeCircle("prof", pt(10, 4), 5, L);

/**
 * A column extruded from `CIRCLE`, exactly as `Drawing` derives it: the cached
 * loop is `toLocal(at, rotation, profileLoop(profile))`, which is what makes the
 * base section coincide with the profile.
 *
 * ⚠ The loop is tessellated COARSELY on purpose — five points for a whole circle
 * at the default here. A tessellation's vertices do sit ON the true circle, so
 * "exactly the radius" is not by itself the distinction; what the loop cannot do
 * is give the same answer at two densities, or give a CENTRE at all. Both are
 * asserted below.
 */
function column(
  over: Partial<SolidEntity> = {},
  profile: Entity = CIRCLE,
  /**
   * What the CACHE was last derived from. Separate from `profile`, because the
   * case that matters most is the two disagreeing: §16.11 keeps a solid's last
   * good section when its profile goes or stops being closed, and the question
   * is what it snaps to then.
   */
  cached: Entity = profile,
  tolerance = 2,
): SolidEntity {
  const at = pt(0, 0);
  const rotation = 0;
  return {
    id: "s",
    type: "solid",
    layerId: L,
    ...DEFAULT_APPEARANCE,
    at,
    rotation,
    primitive: {
      kind: "extrusion",
      profileId: profile.id,
      loop: toLocal(at, rotation, profileLoop(cached, tolerance)!),
      height: 12,
    },
    ...over,
  };
}

const lookup = (profile: Entity = CIRCLE) => (id: string) =>
  id === profile.id ? profile : undefined;

const at = (c: { point: { x: number; y: number; z: number } }) => c.point;

describe("the curves are still in the drawing", () => {
  it("offers the profile's CENTRE, exactly, at the base", () => {
    const got = worldSnapCandidates(column(), all(), TOL, null, null, lookup());
    const centres = got.filter((c) => c.kind === "center");
    expect(centres.length).toBeGreaterThan(0);
    const base = centres.find((c) => at(c).z === 0)!;
    expect(base.point.x).toBe(10);
    expect(base.point.y).toBe(4);
  });

  it("offers its QUADRANTS at exactly the radius, whatever the tessellation", () => {
    // ⚠ **Two columns from the SAME circle at different tessellations**, because
    // "exactly 5 from the axis" alone is not the claim §16.6 makes — a
    // tessellation's own vertices sit on the true circle too. What a facet
    // answer cannot do is be the SAME answer at two densities.
    const quads = (tol: number) =>
      worldSnapCandidates(column({}, CIRCLE, CIRCLE, tol), all(), TOL, null, null, lookup())
        .filter((c) => c.kind === "quadrant" && at(c).z === 0)
        .map((c) => `${c.point.x.toFixed(9)},${c.point.y.toFixed(9)}`)
        .sort();

    expect(quads(2)).toHaveLength(4);
    expect(quads(2)).toEqual(quads(0.001));
    // And the two loops genuinely differ, or the comparison above is vacuous.
    const len = (tol: number) => {
      const c = column({}, CIRCLE, CIRCLE, tol);
      return c.primitive.kind === "extrusion" ? c.primitive.loop.length : 0;
    };
    expect(len(0.001)).toBeGreaterThan(len(2) * 4);
  });

  it("...and the cached LOOP has no CENTRE to give at all", () => {
    // The vacuity guard, and the sharpest statement of why a loop cannot answer:
    // §16.6's table defines Center as "the centre of a circular edge", and a
    // point loop is a list of points ON the edge. The centre is not among them
    // and no amount of tessellation will put it there.
    const c = column();
    const loop = c.primitive.kind === "extrusion" ? c.primitive.loop : [];
    expect(loop.length).toBeGreaterThan(2);
    expect(loop.some((p) => Math.hypot(p.x - 10, p.y - 4) < 1e-6)).toBe(false);
  });

  it("attributes them to the SOLID, not to the invisible profile", () => {
    // The profile is hidden from view and from selection (§16.11), so a
    // candidate carrying its id would name something the drafter cannot see —
    // and the pane breaks ties by which body is nearer.
    const got = worldSnapCandidates(column(), all(), TOL, null, null, lookup());
    expect(got.every((c) => c.entityId === "s")).toBe(true);
  });
});

describe("the TOP is the base, rigidly moved", () => {
  it("repeats every candidate at the height", () => {
    const got = worldSnapCandidates(column(), all(), TOL, null, null, lookup());
    const top = got.filter((c) => c.kind === "center" && at(c).z === 12);
    expect(top).toHaveLength(1);
    expect(top[0].point.x).toBe(10);
    expect(top[0].point.y).toBe(4);
  });

  it("carries the SLIDE, turned by the solid's rotation", () => {
    // §16.11's Direction is a shear: the top translates and the base does not.
    // The slide is a direction in the LOCAL frame, so it turns with the solid —
    // a quarter turn sends a local +x slide to world +y.
    const c = column({ rotation: Math.PI / 2 });
    const sheared = {
      ...c,
      primitive: { ...c.primitive, slide: pt(3, 0) },
    } as SolidEntity;
    const got = worldSnapCandidates(sheared, all(), TOL, null, null, lookup());
    const top = got.filter((c2) => c2.kind === "center" && at(c2).z === 12);
    const base = got.filter((c2) => c2.kind === "center" && at(c2).z === 0);
    expect(top).toHaveLength(1);
    expect(base).toHaveLength(1);
    expect(top[0].point.x - base[0].point.x).toBeCloseTo(0, 9);
    expect(top[0].point.y - base[0].point.y).toBeCloseTo(3, 9);
  });

  it("offers NO top under a taper — that curve is a different one", () => {
    // §16.11's taper offsets the section perpendicularly along every edge, so a
    // translated circle would be the right centre at the wrong radius. That is
    // §16.6's facet problem in different clothes.
    const c = column();
    const tapered = { ...c, primitive: { ...c.primitive, taper: 0.2 } } as SolidEntity;
    const got = worldSnapCandidates(tapered, all(), TOL, null, null, lookup());
    expect(got.some((x) => at(x).z === 0)).toBe(true);
    expect(got.some((x) => at(x).z !== 0)).toBe(false);
  });
});

describe("what it does NOT answer, and why", () => {
  it("nothing without a lookup — the old behaviour, unchanged", () => {
    expect(worldSnapCandidates(column(), all(), TOL)).toEqual([]);
  });

  it("nothing when the profile has gone", () => {
    // A solid keeps its last good section when its profile goes (§16.11); it
    // must not then answer from the flattened loop it kept.
    expect(worldSnapCandidates(column(), all(), TOL, null, null, () => undefined)).toEqual([]);
  });

  it("nothing when the profile is no longer CLOSED", () => {
    // Same rule from the other side: an open polyline is not a profile, so the
    // curve it offers is not the base section's.
    const open = makePolyline(
      "prof",
      [pt(0, 0), pt(6, 0), pt(6, 6)].map((p) => ({ ...p, bulge: 0 })),
      false,
      L,
    );
    // The solid still carries the section it was made from — that is §16.11's
    // rule — so this is exactly the case where a build reading the CACHE would
    // answer and a build reading the profile must not.
    expect(
      worldSnapCandidates(column({}, open, CIRCLE), all(), TOL, null, null, lookup(open)),
    ).toEqual([]);
  });

  it("nothing on a REVOLUTION, whose profile may not be an edge at all", () => {
    const rev: SolidEntity = {
      ...column(),
      primitive: {
        kind: "revolution",
        profileId: CIRCLE.id,
        // §16.11's revolve section is (t, r) about the axis, not (x, y).
        // ⚠ Built through `profilePoint` rather than as literals, so the fixture
        // and the code under test agree on which coordinate is which BY
        // CONSTRUCTION. A fixture that can assert the wrong convention will
        // happily validate an implementation that shares its mistake.
        section: [
          profilePoint({ alongAxis: 0, outFromAxis: 1 }),
          profilePoint({ alongAxis: 0, outFromAxis: 3 }),
          profilePoint({ alongAxis: 4, outFromAxis: 3 }),
          profilePoint({ alongAxis: 4, outFromAxis: 1 }),
          profilePoint({ alongAxis: 0, outFromAxis: 1 }),
        ],
      },
    };
    expect(worldSnapCandidates(rev, all(), TOL, null, null, lookup())).toEqual([]);
  });
});

describe("a straight-edged profile still comes from the CURVES", () => {
  it("gives a rectangle's own corners and midpoints at both ends", () => {
    // Not just circles: the point is that the profile is the section, whatever
    // shape it is. A square column's base corners are the polyline's vertices.
    const square = makePolyline(
      "prof",
      [pt(0, 0), pt(4, 0), pt(4, 4), pt(0, 4)].map((p) => ({ ...p, bulge: 0 })),
      true,
      L,
    );
    const got = worldSnapCandidates(
      column({}, square, square),
      all({ midpoint: false }),
      TOL,
      null,
      null,
      lookup(square),
    );
    const ends = got.filter((c) => c.kind === "endpoint");
    const base = ends.filter((c) => at(c).z === 0).map((c) => `${c.point.x},${c.point.y}`);
    expect(new Set(base)).toEqual(new Set(["0,0", "4,0", "4,4", "0,4"]));
    expect(ends.filter((c) => at(c).z === 12)).toHaveLength(base.length);
  });

  it("and a LINE is not a profile, so it contributes nothing", () => {
    const line = makeLine("prof", pt(0, 0), pt(4, 0), L);
    expect(
      worldSnapCandidates(column({}, line, CIRCLE), all(), TOL, null, null, lookup(line)),
    ).toEqual([]);
  });
});
