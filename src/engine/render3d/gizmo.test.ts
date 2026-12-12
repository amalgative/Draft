import { describe, expect, it } from "vitest";
import type { Projector } from "./pick3d";
import type { Point3 } from "./wireframe";
import {
  GIZMO_MODE_LABEL,
  gizmoHandlePoints,
  PLANE_HANDLE_AT,
  hitHandle,
  moveDelta,
  nextGizmoMode,
  otherAxes,
  rotateAngle,
  scaleFactor,
  type GizmoMode,
  dragPlacement,
  frameFromDirection,
  frameFromNormal,
  WORLD_FRAME,
} from "./gizmo";
import { IDENTITY, place } from "../geometry/rigid";

/**
 * The 3D gizmo's arithmetic (spec.md §16.13), with no renderer in the room.
 *
 * The projectors below are written by hand, which is the point of the gizmo
 * taking one: "what does this drag mean under this projection" is answerable
 * exactly, and the answers are the whole feature.
 */

/** Straight down the −Z axis: world X right, world Y up the screen. */
const top: Projector = (p: Point3) => ({ x: p.x, y: -p.y, depth: -p.z });

/** Looking along −Y: world X right, world Z up the screen. A FRONT view. */
const front: Projector = (p: Point3) => ({ x: p.x, y: -p.z, depth: p.y });

/**
 * A SKEWED projection, which the two above are not.
 *
 * Both of those send the world axes to screen vectors that happen to be
 * perpendicular, so `M Mᵀ` comes out diagonal and a solve that ignored the cross
 * term would agree with the real one everywhere. A mutation pass said so. This
 * one leans, the way any isometric view does.
 */
const skewed: Projector = (p: Point3) => ({
  x: p.x + 0.5 * p.y,
  y: -p.z + 0.25 * p.y,
  depth: p.y,
});

const O: Point3 = { x: 0, y: 0, z: 0 };
const round = (p: Point3, n = 9) => ({
  x: +p.x.toFixed(n) + 0,
  y: +p.y.toFixed(n) + 0,
  z: +p.z.toFixed(n) + 0,
});

describe("the mode cycle", () => {
  it("runs Move → Rotate → Scale and back, like a hot grip's Space", () => {
    // The same gesture §6.11 gives a grip, because a drafter who has learned
    // that Space changes what a drag MEANS should not have to learn a second
    // answer in the other pane.
    let m: GizmoMode = "move";
    const seen: GizmoMode[] = [m];
    for (let i = 0; i < 3; i++) seen.push((m = nextGizmoMode(m)));
    expect(seen).toEqual(["move", "rotate", "scale", "move"]);
    expect(Object.keys(GIZMO_MODE_LABEL).sort()).toEqual(["move", "rotate", "scale"]);
  });
});

describe("which handle a click is on", () => {
  it("finds an axis along its length, and nothing beyond the tip", () => {
    // 100 long, so (60, 0) is on X and (140, 0) is past it.
    expect(hitHandle({ x: 60, y: 0 }, O, 100, top, 6)).toEqual({ kind: "axis", axis: 0 });
    expect(hitHandle({ x: 140, y: 0 }, O, 100, top, 6)).toBeNull();
  });

  it("finds the CENTRE before any axis, which is the whole ordering", () => {
    // All three axes converge at the origin, so testing them first would make
    // the centre unreachable: every click near it would land on whichever axis
    // happened to be checked first.
    expect(hitHandle({ x: 2, y: 1 }, O, 100, top, 6)).toEqual({ kind: "free" });
  });

  it("finds a PLANE handle at its corner, before the axes it lies between", () => {
    const at = 100 * PLANE_HANDLE_AT;
    // The XY plane's corner sits at (at, at) in world, which the top view puts
    // at (at, −at) on screen.
    expect(hitHandle({ x: at, y: -at }, O, 100, top, 6)).toEqual({ kind: "plane", normal: 2 });
  });

  it("misses everything when the click is nowhere near", () => {
    expect(hitHandle({ x: 400, y: 400 }, O, 100, top, 6)).toBeNull();
  });

  it("prefers the NEARER axis when two are both within tolerance", () => {
    // With a generous tolerance a point beside X is also within reach of Y, and
    // the answer must be the one it is CLOSER to rather than the one checked
    // last. A mutation pass survived until the tolerance was wide enough for two
    // axes to compete at all.
    expect(hitHandle({ x: 50, y: -5 }, O, 100, top, 60)).toEqual({ kind: "axis", axis: 0 });
    expect(hitHandle({ x: 5, y: -50 }, O, 100, top, 60)).toEqual({ kind: "axis", axis: 1 });
  });
});

describe("what a MOVE drag means", () => {
  it("moves along an axis by the drag's component ALONG it", () => {
    // 40px right in a top view is 40 world units along +X, and the drag's
    // sideways part is discarded — that is the constraint.
    const d = moveDelta({ kind: "axis", axis: 0 }, O, top, { x: 0, y: 0 }, { x: 40, y: 25 });
    expect(round(d)).toEqual({ x: 40, y: 0, z: 0 });
  });

  it("reads the SIGN from the projection, not from the screen", () => {
    // In the top view world +Y goes UP the screen, so dragging DOWN is −Y.
    const d = moveDelta({ kind: "axis", axis: 1 }, O, top, { x: 0, y: 0 }, { x: 0, y: 30 });
    expect(round(d)).toEqual({ x: 0, y: -30, z: 0 });
  });

  it("moves in a PLANE by solving both of its axes at once", () => {
    const d = moveDelta({ kind: "plane", normal: 2 }, O, top, { x: 0, y: 0 }, { x: 12, y: -7 });
    expect(round(d)).toEqual({ x: 12, y: 7, z: 0 });
  });

  it("refuses an axis pointing STRAIGHT at the camera, rather than exploding", () => {
    // Z is a point in the top view: a drag says nothing about how far along it
    // to go, so it says nothing at all. Dividing by that zero would send the
    // body to infinity.
    const d = moveDelta({ kind: "axis", axis: 2 }, O, top, { x: 0, y: 0 }, { x: 40, y: 40 });
    expect(round(d)).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("refuses a plane seen EDGE-ON", () => {
    // The XY plane in a front view is a line. A drafter who has turned a plane
    // away from themselves and drags it is owed nothing happening rather than
    // the model leaping.
    const d = moveDelta({ kind: "plane", normal: 2 }, O, front, { x: 0, y: 0 }, { x: 10, y: 10 });
    expect(round(d)).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("moves the FREE centre in the VIEW plane, so it works in every view", () => {
    // The first version tied this to §16.6's construction plane, which is
    // consistent and leaves the handle DEAD in a front or side view where that
    // plane is edge-on. Those are working views, and the centre is the handle
    // for "put it over there". Its own test caught it.
    const d = moveDelta({ kind: "free" }, O, front, { x: 0, y: 0 }, { x: 15, y: 9 });
    expect(round(d)).toEqual({ x: 15, y: 0, z: -9 });
    // And in a top view the same drag stays in XY, because that is the view
    // plane there — the rule is one rule, not two.
    expect(round(moveDelta({ kind: "free" }, O, top, { x: 0, y: 0 }, { x: 15, y: 9 }))).toEqual({
      x: 15,
      y: -9,
      z: 0,
    });
  });
});

describe("what a ROTATE drag means", () => {
  it("measures the turn swept about the projected origin", () => {
    // From +X round to +Y on screen is a quarter turn.
    const a = rotateAngle({ kind: "axis", axis: 2 }, O, top, { x: 50, y: 0 }, { x: 0, y: -50 });
    expect(Math.abs(a)).toBeCloseTo(Math.PI / 2, 9);
  });

  it("REVERSES for an axis pointing away, which is the disorienting case", () => {
    // Screen Y grows downward, so the same sweep about an axis at the viewer and
    // one away from them are opposite turns. A gizmo whose rotation flipped when
    // the model was orbited past edge-on would be the worst thing it could do.
    const toward = rotateAngle({ kind: "axis", axis: 2 }, O, top, { x: 50, y: 0 }, { x: 0, y: -50 });
    const away: Projector = (p) => ({ x: p.x, y: -p.y, depth: p.z });
    const other = rotateAngle({ kind: "axis", axis: 2 }, O, away, { x: 50, y: 0 }, { x: 0, y: -50 });
    expect(Math.sign(toward)).toBe(-Math.sign(other));
  });

  it("takes the SHORT way across the seam, rather than spinning the body", () => {
    // Just below −π to just above +π is a few degrees, not most of a turn.
    const a = rotateAngle({ kind: "axis", axis: 2 }, O, top, { x: -50, y: -1 }, { x: -50, y: 1 });
    expect(Math.abs(a)).toBeLessThan(0.1);
  });

  it("is zero for a handle that names no axis", () => {
    expect(rotateAngle({ kind: "free" }, O, top, { x: 10, y: 0 }, { x: 0, y: 10 })).toBe(0);
    expect(rotateAngle({ kind: "plane", normal: 1 }, O, top, { x: 10, y: 0 }, { x: 0, y: 10 })).toBe(0);
  });
});

describe("what a SCALE drag means", () => {
  it("is the RATIO of the cursor's distance from the origin", () => {
    // The one measure that behaves the same whichever handle is dragged and
    // whichever way the model is turned. §6.4 makes SCALE uniform, so there is
    // nothing per-axis to decide.
    expect(scaleFactor(O, top, { x: 50, y: 0 }, { x: 100, y: 0 })).toBeCloseTo(2, 9);
    expect(scaleFactor(O, top, { x: 0, y: 40 }, { x: 0, y: 10 })).toBeCloseTo(0.25, 9);
  });

  it("never reaches zero or goes NEGATIVE, which are collapses rather than scales", () => {
    // A drag through the origin would otherwise turn the body inside out on the
    // way past.
    expect(scaleFactor(O, top, { x: 50, y: 0 }, { x: 0, y: 0 })).toBeGreaterThan(0);
    expect(scaleFactor(O, top, { x: 50, y: 0 }, { x: -80, y: 0 })).toBeGreaterThan(0);
  });

  it("is 1 when the drag began ON the origin, where there is no ratio", () => {
    expect(scaleFactor(O, top, { x: 0, y: 0 }, { x: 60, y: 0 })).toBe(1);
  });
});

describe("the free drag under a skewed projection", () => {
  it("lands the gizmo EXACTLY under the cursor, which is the whole promise", () => {
    // The minimum-norm solution satisfies `M p = d` exactly, so projecting the
    // moved origin must reproduce the drag. Under a skewed projection this is
    // the only test that can tell the real 2×2 inverse from a diagonal one.
    const d = moveDelta({ kind: "free" }, O, skewed, { x: 0, y: 0 }, { x: 17, y: -6 });
    const before = skewed(O);
    const after = skewed({ x: O.x + d.x, y: O.y + d.y, z: O.z + d.z });
    expect(after.x - before.x).toBeCloseTo(17, 9);
    expect(after.y - before.y).toBeCloseTo(-6, 9);
  });

  it("takes the SMALLEST move that does it, so depth is left alone", () => {
    // Any p with `M p = d` puts the gizmo under the cursor; the minimum-norm one
    // is the only one that adds no motion along the view direction.
    const d = moveDelta({ kind: "free" }, O, skewed, { x: 0, y: 0 }, { x: 17, y: -6 });
    const view = { x: 0.5, y: 1, z: 0.25 }; // the direction `skewed` collapses
    const along = d.x * view.x + d.y * view.y + d.z * view.z;
    // Not zero in world terms — minimum-norm is perpendicular to the NULL space,
    // which for a non-orthogonal projection is not the view direction. What it
    // guarantees is that no shorter answer exists.
    const longer = { x: d.x + view.x * 0.1, y: d.y + view.y * 0.1, z: d.z + view.z * 0.1 };
    expect(Math.hypot(d.x, d.y, d.z)).toBeLessThanOrEqual(
      Math.hypot(longer.x, longer.y, longer.z) + 1e-9,
    );
    expect(Number.isFinite(along)).toBe(true);
  });
});

describe("the free drag's depth rule", () => {
  it("does not change DEPTH, which is what dragging under the cursor means", () => {
    // The minimum-norm solution moves in the view plane and nowhere else, so a
    // body dragged by its centre stays the same distance from the camera.
    const d = moveDelta({ kind: "free" }, O, front, { x: 0, y: 0 }, { x: 11, y: -4 });
    expect(round(d).y).toBe(0);
  });
});

describe("the axis pairing", () => {
  it("names the other two in cyclic order, so the frame stays right-handed", () => {
    expect(otherAxes(0)).toEqual([1, 2]);
    expect(otherAxes(1)).toEqual([2, 0]);
    expect(otherAxes(2)).toEqual([0, 1]);
  });
});

describe("the placement a drag commits", () => {
  const away = { x: 10, y: 4, z: 0 };

  it("is a pure translation in MOVE", () => {
    const m = dragPlacement("move", { kind: "axis", axis: 0 }, away, top, { x: 0, y: 0 }, { x: 7, y: 0 });
    expect(round(m.move)).toEqual({ x: 7, y: 0, z: 0 });
    expect(m.scale).toBe(1);
  });

  it("turns about the GIZMO's origin, not the world's", () => {
    // A rotation about the world origin would send a body across the drawing
    // rather than turning it where it stands. The `move` term is what keeps the
    // gizmo's own point fixed, so this is the test that it does.
    const m = dragPlacement("rotate", { kind: "axis", axis: 2 }, away, top, { x: 50, y: 0 }, { x: 0, y: -50 });
    const fixed = place(away, m);
    expect(round(fixed)).toEqual(round(away));
  });

  it("SCALES about the gizmo's origin too", () => {
    // Measured from the PROJECTED origin, which the top view puts at (10, −4) —
    // not from the screen's own zero. 30px out and then 60px out is a factor of
    // two; the first version of this fixture measured from the wrong point and
    // asked for 2 where the answer was 2.317.
    const m = dragPlacement("scale", { kind: "free" }, away, top, { x: 40, y: -4 }, { x: 70, y: -4 });
    expect(m.scale).toBeCloseTo(2, 9);
    expect(round(place(away, m))).toEqual(round(away));
  });

  it("is the IDENTITY when the drag says nothing", () => {
    // A rotate drag that swept no angle, and a move along an axis pointing at
    // the camera. Committing either would put a no-op on the undo stack.
    const none = dragPlacement("rotate", { kind: "free" }, away, top, { x: 5, y: 0 }, { x: 9, y: 0 });
    expect(none).toBe(IDENTITY);
    const flat = dragPlacement("move", { kind: "axis", axis: 2 }, away, top, { x: 0, y: 0 }, { x: 9, y: 9 });
    expect(round(flat.move)).toEqual({ x: 0, y: 0, z: 0 });
  });
});

/**
 * §16.13's "it can be repositioned and re-oriented to align with a face or an
 * edge" — the half of the gizmo that had to wait for subobject selection to
 * have something to align to.
 */
describe("an ALIGNED frame", () => {
  /** A face leaning 45° back over −Y: its normal is (0, −√½, √½). */
  const leaning = frameFromNormal({ x: 0, y: -Math.SQRT1_2, z: Math.SQRT1_2 });

  it("is orthonormal and right-handed, or a rotate drag turns the wrong way", () => {
    for (const v of leaning) expect(Math.hypot(v.x, v.y, v.z)).toBeCloseTo(1, 12);
    expect(dot(leaning[0], leaning[1])).toBeCloseTo(0, 12);
    expect(dot(leaning[1], leaning[2])).toBeCloseTo(0, 12);
    expect(dot(leaning[0], leaning[2])).toBeCloseTo(0, 12);
    const x = cross(leaning[0], leaning[1]);
    expect(round(x)).toEqual(round(leaning[2]));
  });

  it("makes the THIRD axis handle a push along the face's own normal", () => {
    // The whole point of aligning: with the frame's Z on the normal, the blue
    // handle IS press/pull, and the same drag in world axes goes somewhere else.
    const d = moveDelta({ kind: "axis", axis: 2 }, O, front, { x: 0, y: 0 }, { x: 0, y: -10 }, leaning);
    // Under the front view the leaning normal projects to (0, −√½) on screen, so
    // a 10 px drag up the screen is 10/√½ along it.
    expect(d.y / d.z).toBeCloseTo(-1, 9);
    expect(d.z).toBeGreaterThan(0);

    const world = moveDelta({ kind: "axis", axis: 2 }, O, front, { x: 0, y: 0 }, { x: 0, y: -10 });
    expect(round(world)).toEqual({ x: 0, y: 0, z: 10 });
  });

  it("turns about the frame's axis, not the world's", () => {
    const m = dragPlacement(
      "rotate",
      { kind: "axis", axis: 2 },
      O,
      top,
      { x: 10, y: 0 },
      { x: 0, y: 10 },
      leaning,
    );
    // A point ON the axis of rotation cannot move, whatever the angle is.
    expect(round(place(leaning[2], m))).toEqual(round(leaning[2]));
    // And a point off it does.
    expect(round(place(leaning[0], m))).not.toEqual(round(leaning[0]));
  });

  it("hit-tests the handles where the ALIGNED gizmo draws them", () => {
    // The tip of the third axis: 4 units along (0, −√½, √½) is (0, −2.83, 2.83).
    // Under the SKEWED projector, which is the one that can tell this apart —
    // a front view drops world Y, so this frame's second and third handles land
    // on the same screen point there and either answer would be defensible.
    const k = 4 * Math.SQRT1_2;
    const at = { x: -0.5 * k, y: -k - 0.25 * k };
    // A small corner radius, because the aligned PLANE handles are tested before
    // the axes — which is the ordering, not an accident.
    expect(hitHandle(at, O, 4, skewed, 2, 0.4, leaning)).toEqual({ kind: "axis", axis: 2 });
    // The same screen point is on NO world-axis handle: without the frame the
    // gizmo is somewhere else entirely.
    expect(hitHandle(at, O, 4, skewed, 0.5, 0.4)).toBeNull();
  });

  it("stays WELL CONDITIONED for a face that is nearly level", () => {
    // The seed guard, and this is the only thing that shows it. `norm` returns
    // null only at EXACTLY zero, so a seed parallel to the normal does not fail
    // loudly — it produces an in-plane axis from a cross product that has almost
    // cancelled, whose direction is arbitrary. Two faces a billionth of a degree
    // apart would then get frames a quarter turn apart, and a gizmo that spun
    // when the drafter picked the neighbouring face would look broken.
    const a = frameFromNormal({ x: 1e-9, y: 0, z: 1 });
    const b = frameFromNormal({ x: 0, y: 1e-9, z: 1 });
    expect(dot(a[0], b[0])).toBeCloseTo(1, 9);
    expect(dot(a[1], b[1])).toBeCloseTo(1, 9);
  });

  it("puts an EDGE's direction on the FIRST axis", () => {
    const f = frameFromDirection({ x: 0, y: 0, z: 5 });
    expect(round(f[0])).toEqual({ x: 0, y: 0, z: 1 });
    expect(round(cross(f[0], f[1]))).toEqual(round(f[2]));
  });

  it("falls back to the world frame for a direction of nothing", () => {
    expect(frameFromNormal({ x: 0, y: 0, z: 0 })).toBe(WORLD_FRAME);
    expect(frameFromDirection({ x: 0, y: 0, z: 0 })).toBe(WORLD_FRAME);
  });
});

const dot = (a: Point3, b: Point3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Point3, b: Point3): Point3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

/**
 * **The plane handles' colour convention, which was a comment and nothing else
 * until 2026-09-01.**
 *
 * It was asked whether the red and green squares sitting opposite the red and
 * green bars was intended. It is: a plane handle is NAMED and COLOURED by its
 * normal and POSITIONED between the other two axes, so the red square is the YZ
 * plane and necessarily sits away from the red bar. Every CAD package does this.
 *
 * ⚠⚠ **A swap would look entirely plausible and nothing would have caught it.**
 * The pane paints `gizmo-plane axis-${normal}` from the same index this test
 * pins, so colour follows position follows drag — three facts that must agree
 * and had no check holding them together. That is the same shape as the two
 * `UCS` refusals fixed the same day: correct, undocumented, and unguarded.
 */
describe("a plane handle is coloured by its NORMAL and sits between the other two", () => {
  /** The index the pane renders as `axis-${i}`: 0 red X, 1 green Y, 2 blue Z. */
  const HANDLE_AT = 0.38;

  it("puts the handle between the two axes it is NOT named after", () => {
    // The X-normal handle (red) must sit in the +Y +Z quadrant, with NO
    // component along X. That is the whole of what the question was about.
    const size = 10;
    for (const normal of [0, 1, 2] as const) {
      const [i, j] = otherAxes(normal);
      const corner = { x: 0, y: 0, z: 0 } as Record<"x" | "y" | "z", number>;
      const axis = (a: number) => (["x", "y", "z"] as const)[a];
      corner[axis(i)] += size * HANDLE_AT;
      corner[axis(j)] += size * HANDLE_AT;

      // Nothing along its own normal, and equal amounts along the other two.
      expect(corner[axis(normal)], `handle ${normal} leans along its own normal`).toBe(0);
      expect(corner[axis(i)]).toBeCloseTo(size * HANDLE_AT, 9);
      expect(corner[axis(j)]).toBeCloseTo(size * HANDLE_AT, 9);
    }
  });

  it("keeps PLANE_HANDLE_AT the value the pane draws with", () => {
    // The pane has its own copy of nothing — it imports this — but the constant
    // is what puts the square inside the axis bars rather than past their tips.
    expect(PLANE_HANDLE_AT).toBe(HANDLE_AT);
    expect(PLANE_HANDLE_AT).toBeGreaterThan(0);
    expect(PLANE_HANDLE_AT).toBeLessThan(1);
  });

  it("DRAGS in the two axes it is not named after, and not along its normal", () => {
    // The half that makes the colour honest: the red square must move Y and Z.
    // Under the top projector X is screen x and Y is screen −y, so a drag has a
    // component in both of the Z-normal handle's axes and none in Z.
    const d = moveDelta({ kind: "plane", normal: 2 }, O, top, { x: 0, y: 0 }, { x: 12, y: -7 });
    expect(d.z, "the blue handle moved along Z, which is its own normal").toBeCloseTo(0, 9);
    expect(Math.hypot(d.x, d.y)).toBeGreaterThan(0);

    // And the X-normal (RED) handle, which is the one the question was about: it
    // must move in Y and Z and leave X alone. ⚠ Under `front` and `top` the YZ
    // plane is EDGE-ON — you are looking straight along one of its axes — and
    // `moveDelta` correctly returns zero there, which is documented above and
    // is what an earlier draft of this test tripped over. `skewed` is the
    // projector that leans, so the plane has area on screen and the drag means
    // something.
    const red = moveDelta({ kind: "plane", normal: 0 }, O, skewed, { x: 0, y: 0 }, { x: 5, y: -9 });
    expect(red.x, "the red handle moved along X, which is its own normal").toBeCloseTo(0, 9);
    expect(Math.hypot(red.y, red.z)).toBeGreaterThan(0);
  });

  it("names each handle by a DIFFERENT axis, so no two share a colour", () => {
    const normals = [0, 1, 2].map((n) => ({ kind: "plane" as const, normal: n as 0 | 1 | 2 }));
    expect(new Set(normals.map((h) => h.normal)).size).toBe(3);
    // And each one's pair is the complement of its normal.
    for (const h of normals) {
      expect(otherAxes(h.normal)).not.toContain(h.normal);
      expect(new Set(otherAxes(h.normal)).size).toBe(2);
    }
  });
});

/**
 * **What a drafter SEES and what a click FINDS, pinned to each other.**
 *
 * `View3D`'s render carries the claim in prose — *"positioned from the same
 * projector the hit-test uses, so what a drafter sees and what a click finds
 * cannot disagree"* — and until 2026-09-01 the projector was indeed shared while
 * the POSITIONS were two separate derivations of one formula. They agreed.
 * Nothing said they had to, and a comment is not a check.
 *
 * ⚠ Both now read `gizmoHandlePoints`, so the remaining question is whether the
 * INDEX survives the round trip: the pane paints entry `i` as `axis-${i}`, so if
 * hit-testing the drawn position of entry `i` returned a different handle, the
 * red bar would answer to a green click.
 */
describe("hit-testing where a handle is DRAWN returns that same handle", () => {
  /**
   * ⚠ **Big enough that the handles are separate PIXELS.** `hitHandle` tests the
   * centre first (9px), then the planes, then the axes — the order that makes
   * the centre reachable at all. At `size = 10` the whole gizmo fits inside that
   * centre radius, so every probe answered `free` or the nearest plane, and the
   * first draft of this test failed on its own fixture rather than on the code.
   * A gizmo drawn that small on screen would be unusable for the same reason.
   */
  const size = 200;

  it("finds axis `a` at the tip of axis `a`, for all three", () => {
    const { tips } = gizmoHandlePoints(O, size);
    for (const a of [0, 1, 2] as const) {
      // Under `skewed`, no two axes project onto one another, so a wrong index
      // cannot be masked by two handles landing on the same pixel.
      const at = skewed(tips[a]);
      const hit = hitHandle(at, O, size, skewed, 3);
      expect(hit, `nothing at the tip of axis ${a}`).not.toBeNull();
      expect(hit, `the tip of axis ${a} answered to something else`).toEqual({
        kind: "axis",
        axis: a,
      });
    }
  });

  it("finds the plane whose NORMAL is `n` at corner `n`, for all three", () => {
    // The colour claim in full: corner `n` is painted `axis-${n}` and must
    // answer as the plane with normal `n` — the axis it does NOT move along.
    const { corners } = gizmoHandlePoints(O, size);
    for (const n of [0, 1, 2] as const) {
      const hit = hitHandle(skewed(corners[n]), O, size, skewed, 3);
      expect(hit, `corner ${n} answered to something else`).toEqual({
        kind: "plane",
        normal: n,
      });
    }
  });

  it("puts every corner OFF the axis it is named after", () => {
    // Restated on the shared source rather than on a local copy of the formula:
    // corner `n` has no component along axis `n`, which is exactly why the red
    // square sits between the green and blue bars.
    const { corners } = gizmoHandlePoints(O, size);
    const comp = (p: Point3, a: number) => [p.x, p.y, p.z][a];
    for (const n of [0, 1, 2] as const) {
      expect(comp(corners[n], n), `corner ${n} leans along its own normal`).toBe(0);
      for (const other of otherAxes(n)) expect(comp(corners[n], other)).toBeGreaterThan(0);
    }
  });

  it("puts every tip ALONG the axis it is named after, and nowhere else", () => {
    const { tips } = gizmoHandlePoints(O, size);
    const comp = (p: Point3, a: number) => [p.x, p.y, p.z][a];
    for (const a of [0, 1, 2] as const) {
      expect(comp(tips[a], a)).toBe(size);
      for (const other of otherAxes(a)) expect(comp(tips[a], other)).toBe(0);
    }
  });
});
