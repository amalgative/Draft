import { describe, expect, it } from "vitest";
import type { ResolvedReferencePlane } from "../system/referencePlanes";
import {
  buildRefPlaneVisuals,
  intersectRayWithPlane,
  pickRefPlaneAtRay,
  snapPointOnReferencePlane,
  ucsFromReferencePlane,
} from "./refPlaneVisuals";

const XY_ELEV: ResolvedReferencePlane = {
  id: "rp-xy",
  name: "Level 2",
  baseOrigin: { x: 0, y: 0, z: 0 },
  origin: { x: 0, y: 0, z: 50 },
  normal: { x: 0, y: 0, z: 1 },
  offset: 50,
  strong: true,
};

const XZ_WALL: ResolvedReferencePlane = {
  id: "rp-xz",
  name: "FrontWall",
  baseOrigin: { x: 0, y: 0, z: 0 },
  origin: { x: 0, y: 20, z: 0 },
  normal: { x: 0, y: 1, z: 0 },
  offset: 20,
  strong: false,
};

describe("refPlaneVisuals", () => {
  it("builds geometry and active flag for resolved reference planes", () => {
    const visuals = buildRefPlaneVisuals([XY_ELEV, XZ_WALL], "rp-xz", 100);
    expect(visuals).toHaveLength(2);
    expect(visuals[0]!.active).toBe(false);
    expect(visuals[1]!.active).toBe(true);
    expect(visuals[0]!.corners).toHaveLength(4);
    expect(visuals[0]!.borderSegments).toHaveLength(24);
    expect(visuals[0]!.normalSegment).toHaveLength(6);
    expect(visuals[0]!.corners.every((c) => c.z === 50)).toBe(true);
  });

  it("derives a matching UCS from a resolved reference plane", () => {
    const ucs = ucsFromReferencePlane(XZ_WALL);
    expect(ucs.name).toBe("FrontWall");
    expect(ucs.origin).toEqual({ x: 0, y: 20, z: 0 });
    expect(ucs.normal).toEqual({ x: 0, y: 1, z: 0 });
    expect(ucs.angle).toBe(0);
  });

  it("intersects rays and snaps points on the active workplane grid", () => {
    const ray = { origin: { x: 12.3, y: 7.4, z: 150 }, dir: { x: 0, y: 0, z: -1 } };
    const hit = intersectRayWithPlane(XY_ELEV.origin, XY_ELEV.normal, ray);
    expect(hit).toEqual({ x: 12.3, y: 7.4, z: 50 });

    const snapped = snapPointOnReferencePlane(XY_ELEV, ray, 5);
    expect(snapped).toEqual({ x: 10, y: 5, z: 50 });

    const picked = pickRefPlaneAtRay([XY_ELEV, XZ_WALL], ray, 100);
    expect(picked?.plane.id).toBe("rp-xy");
  });
});
