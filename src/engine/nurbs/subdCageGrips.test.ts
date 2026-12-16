import { describe, expect, it } from "vitest";
import { makeSubdSurfaceEntity, subdBoxCage, subdSetCrease } from "./subd";
import { surfaceWorldLoops, type SurfacePlacement } from "../scene/surface";
import { subdCageGripData, subdSetVertexWorld, worldPointToSurfaceLocal } from "./subdCageGrips";

describe("worldPointToSurfaceLocal", () => {
  it("inverts surfaceWorldLoops under translation, elevation, rotation, and tilt", () => {
    const angle = Math.PI / 5;
    const placement: SurfacePlacement = {
      at: { x: 12.5, y: -4.25 },
      elevation: 7.5,
      rotation: 0.7,
      tilt: { x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) },
    };
    const local = { x: 3.2, y: -1.8, z: 5.4 };
    const world = surfaceWorldLoops(placement, [[local]])[0]![0]!;
    const roundTrip = worldPointToSurfaceLocal(placement, world);
    expect(roundTrip.x).toBeCloseTo(local.x, 6);
    expect(roundTrip.y).toBeCloseTo(local.y, 6);
    expect(roundTrip.z).toBeCloseTo(local.z, 6);
  });
});

describe("subdCageGripData & subdSetVertexWorld", () => {
  it("extracts 8 grips and 12 edges for a SubD box and carries crease weights", () => {
    const entity = makeSubdSurfaceEntity("s1", subdBoxCage(10, 8, 6, 2), "Box", "0");
    const creased = subdSetCrease(entity, 0, 1, 0.75);
    expect(creased.ok).toBe(true);
    if (!creased.ok) return;

    const data = subdCageGripData(creased.value);
    expect(data.grips).toHaveLength(8);
    expect(data.edges).toHaveLength(12);
    expect(data.edges.some((e) => Math.abs(e.crease - 0.75) < 1e-6)).toBe(true);
  });

  it("moves a cage vertex on a placed and tilted SubD surface to an exact world target", () => {
    const angle = Math.PI / 6;
    const entity = makeSubdSurfaceEntity("s2", subdBoxCage(10, 10, 10, 1), "Box", "0", {
      at: { x: 20, y: 15 },
      elevation: 4,
      rotation: Math.PI / 4,
      tilt: { x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) },
    });

    const targetWorld = { x: 28, y: 22, z: 19 };
    const moved = subdSetVertexWorld(entity, 6, targetWorld);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;

    const updatedData = subdCageGripData(moved.value);
    const movedGrip = updatedData.grips.find((g) => g.vertexIndex === 6)!;
    expect(movedGrip.at.x).toBeCloseTo(targetWorld.x, 6);
    expect(movedGrip.at.y).toBeCloseTo(targetWorld.y, 6);
    expect(movedGrip.at.z).toBeCloseTo(targetWorld.z, 6);
  });
});
