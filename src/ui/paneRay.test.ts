import { describe, expect, it } from "vitest";
import { OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { frozenProjector, paneProjector, paneRay } from "./paneRay";
import { planeFrame, rayPickOnPlane, WORLD_NORMAL } from "../engine/geometry/plane";
import { pt } from "../engine/geometry/vec";

/**
 * The 3D pane's camera maths, which is the one part of that pane a test can hold
 * (spec.md §16.5, §16.6).
 *
 * The claim under test is the AGREEMENT: the point where a cursor's ray meets a
 * plane must project back to the cursor. Everything §16.6's point input promises
 * rests on it — a snap marker is drawn through the projector and the coordinate is
 * computed through the ray, so a disagreement puts the marker somewhere the pick
 * did not land, and no amount of correct geometry downstream would show it.
 *
 * No WebGL and no DOM: a three.js camera is matrices, and matrices need neither.
 */

/** A camera looking at the origin from a given direction, as the pane places one. */
function camera(from: [number, number, number], halfHeight: number, aspect: number) {
  const cam = new OrthographicCamera(
    -halfHeight * aspect,
    halfHeight * aspect,
    halfHeight,
    -halfHeight,
    0.01,
    10000,
  );
  cam.position.set(...from);
  cam.up.set(0, 0, 1);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  return cam;
}

const W = 800;
const H = 600;

describe("a projector is FROZEN at the camera it was built from", () => {
  /**
   * §6.6's STRETCH from a 3D marquee depends on this and nothing else does.
   *
   * The command asks for a base point and a displacement AFTER the selection,
   * and a drafter can orbit in between. The window's capture test closes over a
   * projector, so a LIVE one would silently re-decide which vertices the marquee
   * caught — in a view the marquee was never dragged in. The pane clones the
   * camera for exactly that reason, and this is the assertion that says so.
   */
  it("keeps answering for the view it was made in after the camera moves", () => {
    const cam = camera([100, -100, 80], 50, W / H);
    const frozen = frozenProjector(cam, W, H);
    const before = frozen({ x: 10, y: 20, z: 5 });

    // Orbit hard: a different octant entirely.
    cam.position.set(-120, 90, 40);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();

    const after = frozen({ x: 10, y: 20, z: 5 });
    expect(after.x).toBeCloseTo(before.x, 12);
    expect(after.y).toBeCloseTo(before.y, 12);

    // ⚠ And the moved camera really does project it elsewhere, or the assertion
    // above is a test of a camera that did not move.
    const live = paneProjector(cam, W, H);
    expect(Math.hypot(live({ x: 10, y: 20, z: 5 }).x - before.x, live({ x: 10, y: 20, z: 5 }).y - before.y))
      .toBeGreaterThan(1);
  });
});

describe("the ray and the projector are inverses", () => {
  /**
   * Cursor positions chosen to be ASYMMETRIC in every coordinate: the pane
   * centre would pass whatever the sign conventions were, and a point mirrored
   * about either axis cannot tell a flipped Y from a kept one.
   */
  const cursors = [pt(137, 96), pt(640, 511), pt(1, 1), pt(799, 599)];

  for (const view of [
    { name: "SW isometric", from: [-300, -300, 300] as [number, number, number] },
    { name: "top", from: [0, 0, 500] as [number, number, number] },
    // NOT a front view: the world plane is EDGE-ON to one, and this loop is about
    // agreement rather than about the refusal. Writing `front` here was the first
    // mistake this file caught, and it caught it of me.
    { name: "shallow NE", from: [400, 500, 60] as [number, number, number] },
  ]) {
    it(`round-trips a cursor through the world plane from the ${view.name}`, () => {
      const cam = camera(view.from, 40, W / H);
      const project = paneProjector(cam, W, H);
      const f = planeFrame(WORLD_NORMAL);
      for (const at of cursors) {
        const hit = rayPickOnPlane(paneRay(cam, W, H, at), f, 0)!;
        expect(hit).not.toBeNull();
        // In-plane coordinates on the world plane ARE world x and y, and the
        // elevation is the third — so the world point is the pair plus zero.
        const back = project({ x: hit.x, y: hit.y, z: 0 });
        expect(back.x).toBeCloseTo(at.x, 6);
        expect(back.y).toBeCloseTo(at.y, 6);
      }
    });
  }

  it("round-trips through a TILTED plane, where in-plane is not world", () => {
    // A 60° roof: its in-plane Y is foreshortened by exactly a half in plan, so a
    // conversion that skipped `place` would be out by a factor of two rather than
    // by a rounding error.
    const cam = camera([-300, -300, 300], 40, W / H);
    const project = paneProjector(cam, W, H);
    const a = Math.PI / 3;
    const f = planeFrame({ x: 0, y: -Math.sin(a), z: Math.cos(a) });
    for (const at of cursors) {
      const hit = rayPickOnPlane(paneRay(cam, W, H, at), f, 0)!;
      const world = {
        x: hit.x * f.x.x + hit.y * f.y.x,
        y: hit.x * f.x.y + hit.y * f.y.y,
        z: hit.x * f.x.z + hit.y * f.y.z,
      };
      const back = project(world);
      expect(back.x).toBeCloseTo(at.x, 6);
      expect(back.y).toBeCloseTo(at.y, 6);
    }
  });

  it("round-trips under PERSPECTIVE, where every pixel has its own direction", () => {
    // §16.5 keeps perspective as a mode. A ray built from the camera's forward
    // vector instead of two unprojections would pass every test above and fail
    // here, which is why this case exists.
    const cam = new PerspectiveCamera(45, W / H, 0.1, 5000);
    cam.position.set(-200, -260, 180);
    cam.up.set(0, 0, 1);
    cam.lookAt(new Vector3(0, 0, 0));
    cam.updateMatrixWorld();
    const project = paneProjector(cam, W, H);
    const f = planeFrame(WORLD_NORMAL);
    for (const at of cursors) {
      const hit = rayPickOnPlane(paneRay(cam, W, H, at), f, 0)!;
      const back = project({ x: hit.x, y: hit.y, z: 0 });
      expect(back.x).toBeCloseTo(at.x, 5);
      expect(back.y).toBeCloseTo(at.y, 5);
    }
  });
});

describe("which way round the pane is", () => {
  it("puts +Y up the screen and +X across it, from the top", () => {
    // An ABSOLUTE claim, and it is here because the round-trips above are not
    // enough on their own: they assert that the ray and the projector agree, and
    // two functions with the SAME flipped sign convention agree perfectly while
    // the whole pane is upside down. Pixels run down; world +Y in a top view runs
    // up; so a point further north has a SMALLER screen y.
    // A HAIR off the pole, which is what the pane itself does: with the camera
    // exactly above its target and world +Z as its up-vector, the two are parallel,
    // `lookAt` is degenerate and three.js resolves it with an arbitrary tilt — the
    // pane clamps its elevation to just shy of ±90° for exactly this reason, and a
    // test written at the pole measures the fallback instead of the convention. It
    // showed up as the pane's centre being 0.375 px off its own target.
    const project = paneProjector(camera([0, -1, 500], 40, W / H), W, H);
    const north = project({ x: 0, y: 10, z: 0 });
    const south = project({ x: 0, y: -10, z: 0 });
    const east = project({ x: 10, y: 0, z: 0 });
    const west = project({ x: -10, y: 0, z: 0 });
    expect(north.y).toBeLessThan(south.y);
    expect(east.x).toBeGreaterThan(west.x);
    // And the centre of the pane is the camera's target.
    const middle = project({ x: 0, y: 0, z: 0 });
    expect(middle.x).toBeCloseTo(W / 2, 6);
    expect(middle.y).toBeCloseTo(H / 2, 6);
  });
});

describe("what the pane cannot resolve", () => {
  it("refuses a plane the camera is looking ALONG — the edge-on rule, generalised", () => {
    // A FRONT view of the world plane: the camera lies in that plane, so the whole
    // of it is one line on screen and a pixel of cursor error is an unbounded
    // distance along it. The 2D pane refuses a VERTICAL plane for the same reason
    // and by the same threshold — the roles are simply exchanged.
    const cam = camera([0, -500, 0], 40, W / H);
    expect(
      rayPickOnPlane(paneRay(cam, W, H, pt(137, 96)), planeFrame(WORLD_NORMAL), 0),
    ).toBeNull();
  });

  it("answers a WALL, which the 2D pane can never draw on", () => {
    // Normal (0, −1, 0) is `tiltedPlane.test.ts`'s wall: edge-on from above and
    // refused there for good, and an ordinary plane from a front view. This is the
    // point of the whole feature — the refusal was never about the plane alone.
    const cam = camera([0, -500, 0], 40, W / H);
    const f = planeFrame({ x: 0, y: -1, z: 0 });
    const hit = rayPickOnPlane(paneRay(cam, W, H, pt(137, 96)), f, 0);
    expect(hit).not.toBeNull();
    // And it round-trips, like every other plane.
    const back = paneProjector(cam, W, H)({
      x: hit!.x * f.x.x + hit!.y * f.y.x,
      y: hit!.x * f.x.y + hit!.y * f.y.y,
      z: hit!.x * f.x.z + hit!.y * f.y.z,
    });
    expect(back.x).toBeCloseTo(137, 6);
    expect(back.y).toBeCloseTo(96, 6);
  });
});
