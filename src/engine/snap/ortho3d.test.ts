import { describe, expect, it } from "vitest";
import { lockToUcsAxis, polarInPlane } from "./ortho3d";
import type { Projector } from "../render3d/pick3d";
import { pt } from "../geometry/vec";
import { rotatedAboutX, rotatedAboutZ, WORLD_UCS, type Ucs } from "../scene/ucs";

/**
 * Ortho's THIRD AXIS, and Polar in the plane — §16.6's rules 3 and 4 (spec.md
 * §16.6, §2.4, §3.2).
 *
 * The rule under test is the one §16.6 states and §2.4 has been waiting for: the
 * dominant axis is "evaluated on the *screen projections* of the three axes, so
 * the axis the user is visibly dragging along is the one that wins". Every test
 * here is therefore about a DRAG IN PIXELS against a projector, not about world
 * angles — and the projectors are written by hand, as `pick3d.test.ts` established.
 */

/** A TOP view: screen x is world x, screen y is world −y, depth is world −z. */
const top: Projector = (p) => ({ x: p.x, y: -p.y, depth: -p.z });

/**
 * A view a HAIR off the top, which is what a real pane gives: `View3D` clamps its
 * elevation just shy of the pole, so UCS Z never projects to exactly nothing — it
 * projects to a thousandth of a pixel per unit.
 *
 * This is the fixture the threshold needs. Against the perfect top view above, an
 * axis that has collapsed to LENGTH ZERO is skipped by any guard at all, including
 * `len === 0` — so a mutation replacing the threshold with a zero test survived,
 * and the test could not tell a considered limit from an accident of arithmetic.
 */
const nearlyTop: Projector = (p) => ({
  x: p.x + p.z * 0.001,
  y: -p.y - p.z * 0.001,
  depth: -p.z,
});

/**
 * An isometric-ish projector where all three world axes are visible and DISTINCT
 * on screen: x runs right-and-down, y runs right-and-up, z runs straight up.
 *
 * Written out rather than derived from a camera, so the expected screen directions
 * are readable in the test itself.
 */
const iso: Projector = (p) => ({
  x: p.x * 0.866 + p.y * 0.866,
  y: p.x * 0.5 - p.y * 0.5 - p.z,
  depth: -p.z,
});

const ELEV = 0;

describe("the dominant axis is judged on SCREEN projections", () => {
  it("locks to UCS X when the drag runs along X's screen direction", () => {
    // X projects to (0.866, 0.5) — right and down. Drag that way.
    const lock = lockToUcsAxis(WORLD_UCS, ELEV, pt(0, 0), pt(86.6, 50), iso)!;
    expect(lock.axis).toBe(0);
    // 100 units along X: the drag's component along a unit-per-100px direction.
    expect(lock.point.x).toBeCloseTo(100, 6);
    expect(lock.point.y).toBe(0);
    // ON the construction plane, so no Z is stated at all (§16.2).
    expect(Object.keys(lock)).not.toContain("z");
  });

  it("locks to UCS Y when the drag runs along Y's screen direction", () => {
    // Y projects to (0.866, −0.5) — right and UP the screen.
    const lock = lockToUcsAxis(WORLD_UCS, ELEV, pt(0, 0), pt(86.6, -50), iso)!;
    expect(lock.axis).toBe(1);
    expect(lock.point.x).toBe(0);
    expect(lock.point.y).toBeCloseTo(100, 6);
  });

  it("locks to UCS Z when the drag runs UP the screen, and states §16.2's Z", () => {
    // Z projects to (0, −1) under this projector: straight up. This is the case
    // §3.2 has been waiting for — the third axis, and the one the 2D pane's cursor
    // could never mean.
    const lock = lockToUcsAxis(WORLD_UCS, ELEV, pt(0, 0), pt(0, -40), iso)!;
    expect(lock.axis).toBe(2);
    // The point does not move within the plane at all; the height carries it.
    expect(lock.point).toEqual({ x: 0, y: 0 });
    expect(lock.z).toBeCloseTo(40, 6);
  });

  it("adds the drag to the CURRENT elevation rather than replacing it", () => {
    // ⚠ The cursor is an ABSOLUTE screen position, and raising the elevation moves
    // the base point up the screen — so the drag has to be measured from where the
    // base now projects, not from where it did at elevation zero. Writing
    // `pt(0, -40)` here made this test fail with 40 against an expected 52, and the
    // code was right: the drag was 28 px, because the base had risen 12.
    const base = iso({ x: 0, y: 0, z: 12 });
    const lock = lockToUcsAxis(WORLD_UCS, 12, pt(0, 0), pt(base.x, base.y - 40), iso)!;
    expect(lock.axis).toBe(2);
    expect(lock.z).toBeCloseTo(52, 6);
  });

  it("goes NEGATIVE along the axis when the drag runs the other way", () => {
    const lock = lockToUcsAxis(WORLD_UCS, ELEV, pt(0, 0), pt(0, 40), iso)!;
    expect(lock.axis).toBe(2);
    expect(lock.z).toBeCloseTo(-40, 6);
  });
});

describe("an axis pointing at the camera is not offered", () => {
  it("takes UCS Y, not Z, for a drag up the screen in a TOP view", () => {
    // The heart of the screen-projection rule. In a top view UCS Z projects to
    // NOTHING: a drafter dragging up the screen means +Y, and a rule comparing
    // world directions would lock them to the axis they cannot see — where one
    // pixel is worth an unbounded distance. §16.3 makes the same argument about a
    // plane; this is the same argument about a line.
    const lock = lockToUcsAxis(WORLD_UCS, ELEV, pt(0, 0), pt(0, -100), top)!;
    expect(lock.axis).toBe(1);
    expect(lock.point.y).toBeCloseTo(100, 6);
  });

  it("still takes X for a sideways drag in the same view", () => {
    // The vacuity guard for the test above: the top view has not simply broken
    // everything, it has removed exactly one axis.
    expect(lockToUcsAxis(WORLD_UCS, ELEV, pt(0, 0), pt(70, 0), top)!.axis).toBe(0);
  });

  it("refuses an axis that is merely NEARLY edge-on, not only an exact one", () => {
    // The threshold earning its keep. Under `nearlyTop` the UCS Z axis projects to
    // (0.001, −0.001) per unit — a direction that, once normalised, is EXACTLY the
    // diagonal drag below, so Z scores the largest component of the three and wins
    // on the dominance rule. Its screen length is a thousandth of a pixel, so the
    // 100 px drag would travel about 70,000 units along it: the whole model gone in
    // one gesture, along an axis the drafter cannot see.
    const lock = lockToUcsAxis(WORLD_UCS, ELEV, pt(0, 0), pt(70.71, -70.71), nearlyTop)!;
    expect(lock.axis).not.toBe(2);
    // And what it does answer is sane: a hundred-pixel diagonal is a hundred units
    // along a visible axis, not seventy thousand.
    expect(Math.hypot(lock.point.x, lock.point.y)).toBeLessThan(200);
  });

  it("has nothing to say about a drag of zero pixels", () => {
    expect(lockToUcsAxis(WORLD_UCS, ELEV, pt(0, 0), pt(0, 0), top)).toBeNull();
  });
});

describe("the axes are the UCS's, not the world's", () => {
  it("follows a rotated frame's X", () => {
    // UCS Z 90: the frame's X is world +Y, so a drag along the SCREEN direction of
    // world Y must now be reported as axis X — and the point it produces is 100
    // along the frame's own X, which is what a command receives.
    const u = rotatedAboutZ(WORLD_UCS, Math.PI / 2);
    const lock = lockToUcsAxis(u, ELEV, pt(0, 0), pt(86.6, -50), iso)!;
    expect(lock.axis).toBe(0);
    // ⚠ The POINT comes back in the construction plane's own frame — what a command
    // receives (§16.1) — not in UCS coordinates. Under UCS Z 90 the frame's X IS the
    // plane's Y, so a hundred along the frame's X is (0, 100) here. Asserting
    // `point.x` was this test's own mistake, and it is the distinction that makes
    // the axis label and the coordinates two different statements.
    expect(lock.point.x).toBeCloseTo(0, 6);
    expect(lock.point.y).toBeCloseTo(100, 6);
  });

  it("locks up a WALL's own Y, which is world +Z", () => {
    // The wall from `tiltedPlane.test.ts`: normal (0, −1, 0), in-plane X world +X,
    // in-plane Y world +Z. Its Y therefore projects straight up under `iso`, and a
    // drag up the screen is a lock along the wall — not off it, which is what the
    // world-axis reading would give.
    const u: Ucs = rotatedAboutX(WORLD_UCS, Math.PI / 2);
    const lock = lockToUcsAxis(u, ELEV, pt(0, 0), pt(0, -40), iso)!;
    expect(lock.axis).toBe(1);
    expect(lock.point.y).toBeCloseTo(40, 6);
    // No Z: this lock stays ON the wall, and the height it gained is IN the plane.
    expect(Object.keys(lock)).not.toContain("z");
  });

  it("locks OFF a wall along its normal, which is world −Y", () => {
    // And the third axis of a tilted frame: the wall's Z is world −Y, which under
    // `iso` projects to (−0.866, +0.5). Dragging left and down leaves the wall.
    const u: Ucs = rotatedAboutX(WORLD_UCS, Math.PI / 2);
    const lock = lockToUcsAxis(u, ELEV, pt(0, 0), pt(-86.6, 50), iso)!;
    expect(lock.axis).toBe(2);
    expect(lock.z).toBeCloseTo(100, 6);
    expect(lock.point).toEqual({ x: 0, y: 0 });
  });
});

describe("the tracking vector it hands back", () => {
  it("is the axis's own screen direction, as a unit vector", () => {
    const lock = lockToUcsAxis(WORLD_UCS, ELEV, pt(0, 0), pt(86.6, 50), iso)!;
    expect(Math.hypot(lock.screenDir.x, lock.screenDir.y)).toBeCloseTo(1, 9);
    expect(lock.screenDir.x).toBeCloseTo(0.866, 3);
    expect(lock.screenDir.y).toBeCloseTo(0.5, 3);
    expect(lock.screenBase).toEqual({ x: 0, y: 0 });
  });

  it("starts at the BASE point's projection, wherever that is", () => {
    // Not the origin: a base point away from it is the ordinary case, and a vector
    // drawn from the origin would sit somewhere the command is not measuring from.
    const lock = lockToUcsAxis(WORLD_UCS, ELEV, pt(10, 0), pt(100, 50), iso)!;
    expect(lock.screenBase.x).toBeCloseTo(8.66, 2);
    expect(lock.screenBase.y).toBeCloseTo(5, 2);
  });
});

describe("polar tracks WITHIN the construction plane", () => {
  it("snaps a bearing to the increment, in the plane's own frame", () => {
    // 44° from the base, with 45° increments: inside the window, so it tracks.
    const a = (44 * Math.PI) / 180;
    const r = polarInPlane(WORLD_UCS, pt(0, 0), pt(Math.cos(a) * 10, Math.sin(a) * 10), 45, 5)!;
    expect(r.angle).toBeCloseTo(Math.PI / 4, 9);
    expect(r.point.x).toBeCloseTo(10 * Math.cos(Math.PI / 4), 6);
    expect(r.point.y).toBeCloseTo(10 * Math.sin(Math.PI / 4), 6);
  });

  it("leaves the cursor free outside the window", () => {
    const a = (20 * Math.PI) / 180;
    expect(
      polarInPlane(WORLD_UCS, pt(0, 0), pt(Math.cos(a) * 10, Math.sin(a) * 10), 45, 5),
    ).toBeNull();
  });

  it("measures its bearing from the UCS's X, not the world's", () => {
    // Under UCS Z 90 the frame's X is world +Y. A point due world-north of the base
    // is therefore at 0° in the frame, and tracking must report 0 — the same
    // conversion §1.3's angles make everywhere else.
    const u = rotatedAboutZ(WORLD_UCS, Math.PI / 2);
    const r = polarInPlane(u, pt(0, 0), pt(0.5, 9.9), 45, 6)!;
    expect(r.angle).toBeCloseTo(0, 9);
  });
});

describe("`only` — a HEIGHT prompt's Z tracking (DistanceRequest.height)", () => {
  it("tracks Z even when the drag runs mostly along X", () => {
    // Right-and-down is X's direction on this projector; with `only: 2` the
    // answer is still a height, read off the drag's component along Z.
    const free = lockToUcsAxis(WORLD_UCS, ELEV, pt(0, 0), pt(86.6, 40), iso)!;
    expect(free.axis).toBe(0);
    const z = lockToUcsAxis(WORLD_UCS, ELEV, pt(0, 0), pt(86.6, 40), iso, 2)!;
    expect(z.axis).toBe(2);
    expect(z.point).toEqual({ x: 0, y: 0 });
    // Z projects straight up the screen at one pixel per unit: 40 px down is −40.
    expect(z.z).toBeCloseTo(-40, 6);
  });

  it("measures from the elevation it is given — a profile's own, not the plane's", () => {
    const z = lockToUcsAxis(WORLD_UCS, 60, pt(0, 0), pt(0, -60 - 25), iso, 2)!;
    expect(z.z).toBeCloseTo(85, 6);
  });

  it("refuses when Z points at the camera, so the prompt falls back to the plane", () => {
    expect(lockToUcsAxis(WORLD_UCS, ELEV, pt(0, 0), pt(10, 10), nearlyTop, 2)).toBeNull();
  });
});
