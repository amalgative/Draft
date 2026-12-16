import { describe, expect, it } from "vitest";
import { shellDefects, surfacePointAt, v3, type Vec3 } from "@amalgative/geometry-kernel";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import { massPropertiesOf } from "../scene/massProperties";
import {
  catmullClarkStep,
  evaluateSubdCage,
  makeSubdSurfaceEntity,
  readSubdCage,
  subdBoxCage,
  subdBridgeFaces,
  subdFromSolid,
  subdMoveVertex,
  subdSetCrease,
  subdSetLevel,
  subdSubdivideCage,
  subdToNurbs,
} from "./subd";

function meshVolume(verts: readonly number[], tris: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i + 2 < tris.length; i += 3) {
    const a = tris[i]! * 3;
    const b = tris[i + 1]! * 3;
    const c = tris[i + 2]! * 3;
    const ax = verts[a]!;
    const ay = verts[a + 1]!;
    const az = verts[a + 2]!;
    const bx = verts[b]!;
    const by = verts[b + 1]!;
    const bz = verts[b + 2]!;
    const cx = verts[c]!;
    const cy = verts[c + 1]!;
    const cz = verts[c + 2]!;
    sum +=
      (ax * (by * cz - bz * cy) +
        ay * (bz * cx - bx * cz) +
        az * (bx * cy - by * cx)) /
      6;
  }
  return Math.abs(sum);
}

describe("SubD modeling & cage editing", () => {
  it("subdivides a SubD box smoothly with zero manifold defects", () => {
    const box = subdBoxCage(10, 10, 10, 2);
    const step1 = catmullClarkStep(box);
    expect(step1.faces).toHaveLength(24);
    expect(step1.faces.every((f) => f.length === 4)).toBe(true);

    const { verts, tris, subdivided } = evaluateSubdCage(box);
    expect(subdivided.faces).toHaveLength(96);

    const positions: Vec3[] = [];
    for (let i = 0; i + 2 < verts.length; i += 3) {
      positions.push(v3(verts[i]!, verts[i + 1]!, verts[i + 2]!));
    }
    const triangles: [number, number, number][] = [];
    for (let i = 0; i + 2 < tris.length; i += 3) {
      triangles.push([tris[i]!, tris[i + 1]!, tris[i + 2]!]);
    }
    expect(shellDefects({ positions, triangles })).toHaveLength(0);

    const vol = meshVolume(verts, tris);
    expect(vol).toBeGreaterThan(200);
    expect(vol).toBeLessThan(800);
  });

  it("preserves exact box volume when all cage edges have full crease weight 1.0", () => {
    const ent = makeSubdSurfaceEntity("s1", subdBoxCage(10, 10, 10, 2), "SubD Box", "0");
    const creased = subdSetCrease(ent, -1, -1, 1);
    expect(creased.ok).toBe(true);
    if (!creased.ok) return;

    const mesh = creased.value.faces[0]!.mesh;
    expect(meshVolume(mesh.verts, mesh.tris)).toBeCloseTo(1000, 1);
  });

  it("supports Move, Subdivide, Level, Bridge, Solid conversion, and SubD-to-NURBS", () => {
    const ent = makeSubdSurfaceEntity("s2", subdBoxCage(10, 10, 10, 1), "Box", "0");

    const moved = subdMoveVertex(ent, 6, { x: 2, y: 2, z: 4 });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(readSubdCage(moved.value)!.vertices[6]).toEqual([12, 12, 14]);

    const refined = subdSubdivideCage(moved.value, 1);
    expect(refined.ok).toBe(true);
    if (!refined.ok) return;
    expect(readSubdCage(refined.value)!.faces).toHaveLength(24);

    const leveled = subdSetLevel(refined.value, 2);
    expect(leveled.ok).toBe(true);
    if (!leveled.ok) return;
    expect(readSubdCage(leveled.value)!.level).toBe(2);

    // Bridge opposite top (1) and bottom (0) quad faces of a SubD box into a closed 2-seg torus-like genus-1 cage
    const bridged = subdBridgeFaces(ent, 0, 1, 2);
    expect(bridged.ok).toBe(true);
    if (!bridged.ok) return;
    // Original 6 faces - 2 removed + 4*2 bridge quads = 12 quads
    expect(readSubdCage(bridged.value)!.faces).toHaveLength(12);

    const boxSolid: SolidEntity = {
      id: "sol1",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      elevation: 0,
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: { kind: "box", length: 6, width: 6, height: 6 },
    };
    const fromSolid = subdFromSolid(boxSolid, 1);
    expect(fromSolid).not.toBeNull();
    expect(fromSolid!.faces).toHaveLength(6);

    const nurbsRes = subdToNurbs(ent, "n1", "0");
    expect(nurbsRes.ok).toBe(true);
    if (!nurbsRes.ok) return;
    expect(nurbsRes.value.faces).toHaveLength(6);
    for (const f of nurbsRes.value.faces) {
      const s = f.surface as { kind?: string };
      expect(s.kind).toBe("nurbs");
    }
    expect(massPropertiesOf([boxSolid])?.volume).toBeCloseTo(216, 2);
    expect(surfacePointAt).toBeDefined();
  });
});
