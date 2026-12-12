import { Vector3, type Camera } from "three";
import type { Projector } from "../engine/render3d/pick3d";
import type { Ray3 } from "../engine/geometry/plane";
import type { Point } from "../engine/geometry/vec";

/**
 * The 3D pane's two conversions between its camera and its pixels (spec.md
 * §16.5, §16.6).
 *
 * **The camera stays in the pane** (`plan.md` 4.1): what crosses into the engine
 * is a `Projector` for picking and a `Ray3` for point input, and this file is the
 * whole of what turns a three.js camera into either. It lives beside the pane
 * rather than in `engine/` because it is the one place three.js is genuinely
 * needed — but it needs no DOM, no WebGL context and no React, so unlike the pane
 * it is testable.
 *
 * **They are INVERSES and a test asserts it.** Projecting the point where a
 * cursor's ray meets a plane has to give the cursor back; if it does not, a snap
 * marker is drawn somewhere other than where the pick landed, and the drafter is
 * told a lie about a coordinate. Two functions derived separately from the same
 * matrices would agree until a sign convention drifted.
 */

/** World → pane pixels, plus a depth for ordering. */
export function paneProjector(camera: Camera, w: number, h: number): Projector {
  camera.updateMatrixWorld();
  const v = new Vector3();
  return (p) => {
    v.set(p.x, p.y, p.z).project(camera);
    return {
      x: ((v.x + 1) / 2) * w,
      y: ((1 - v.y) / 2) * h,
      // Clip-space z, which under an orthographic camera is linear in the
      // distance along the view direction — so ordering by it IS ordering by
      // depth, and no unprojection is needed to compare two hits.
      depth: v.z,
    };
  };
}

/**
 * A projector that keeps answering for the view it was made in, whatever the
 * camera does next.
 *
 * ⚠ **§6.6's STRETCH from a 3D marquee depends on this and nothing else does.**
 * The command asks for a base point and a displacement AFTER the selection, and
 * a drafter can orbit in between — so a window's capture test, which closes over
 * a projector, would silently re-decide which vertices the marquee caught, in a
 * view the marquee was never dragged in.
 *
 * A NAMED function rather than a `.clone()` at the call site, because the clone
 * IS the feature: written inline it reads as defensive copying and is one
 * "simplification" away from being deleted. Named, it can be asserted.
 */
export function frozenProjector(camera: Camera, w: number, h: number): Projector {
  return paneProjector(camera.clone(), w, h);
}

/**
 * Pane pixels → the pick ray through them, in the world.
 *
 * Two unprojections rather than "the camera's forward direction", which would be
 * right for a parallel projection and wrong the moment §16.5's perspective mode
 * is used: under perspective every pixel has its own direction. The difference of
 * the near and far points is that direction in both cases, and the ray does not
 * need to be normalised — `rayPickOnPlane` does that itself.
 */
export function paneRay(camera: Camera, w: number, h: number, at: Point): Ray3 {
  camera.updateMatrixWorld();
  const x = (at.x / w) * 2 - 1;
  const y = 1 - (at.y / h) * 2;
  const near = new Vector3(x, y, -1).unproject(camera);
  const far = new Vector3(x, y, 1).unproject(camera);
  return {
    origin: { x: near.x, y: near.y, z: near.z },
    dir: { x: far.x - near.x, y: far.y - near.y, z: far.z - near.z },
  };
}
