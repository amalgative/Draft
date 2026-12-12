import { describe, expect, it } from "vitest";
import { mirrorEntity, reflectPoint, rotateEntityInWorld } from "./transform";
import { pt, type Point } from "./vec";
import { DEFAULT_APPEARANCE, type SurfaceEntity } from "../scene/entity";
import { surfacePlan } from "../scene/surface";
import type { Point3 } from "./plane";
import { rotatedAboutX, WORLD_UCS } from "../scene/ucs";
import { surfaceMappedDefect } from "./__fixtures__/surfaceOracle";

/**
 * MIRROR on a SURFACE entity, measured (fix/066-tilted-ucs-solids).
 *
 * ⚠⚠ It was mirrored by placement and bearing only — which is a ROTATION. An
 * L-shaped sheet came back as the original turned round, not its mirror image:
 * 4 of its 7 outline points were off the reflection. A surface's faces sit in
 * its own frame and are placed by `at` and `rotation` exactly as a solid's
 * local geometry is, so it takes a solid's rule: the faces reflect in local Y.
 *
 * ⚠ The fixture is CHIRAL — an L, and a mesh that leans — because a symmetric
 * one mirrors into itself whatever the transform does with its handedness.
 */

const L = [[0, 0], [12, 0], [12, 3], [4, 3], [4, 9], [0, 9], [0, 0]].map(([x, y], i) => ({ x, y, z: i * 0.25 }));

/** Two triangles that lean differently, so a normal has all three components. */
const MESH = { verts: [0, 0, 0, 12, 0, 1, 0, 9, 2, 12, 3, 0.5], tris: [0, 1, 2, 1, 3, 2] };

const sheet = (): SurfaceEntity =>
  ({
    id: "S",
    type: "surface",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: pt(100, 50),
    rotation: 0.4,
    file: "f.step",
    name: "L",
    faces: [{ faceId: 1, surface: { kind: "plane" }, mesh: MESH, rings: [L], worstDeviation: 0, boundaryLimited: false }],
  }) as unknown as SurfaceEntity;

const A1 = pt(0, 0);
const A2 = pt(3, 7);

/** A surface's local point in the world, by its placement. */
const world = (s: SurfaceEntity, q: Point3): Point3 => {
  const [c, n] = [Math.cos(s.rotation), Math.sin(s.rotation)];
  return { x: s.at.x + q.x * c - q.y * n, y: s.at.y + q.x * n + q.y * c, z: q.z };
};
const mirror3 = (q: Point3): Point3 => ({ ...reflectPoint(q, A1, A2), z: q.z });

/** The world triangles of a surface's mesh, in their stored winding. */
function triangles(s: SurfaceEntity): [Point3, Point3, Point3][] {
  const out: [Point3, Point3, Point3][] = [];
  for (const f of s.faces) {
    const v = (i: number) => world(s, { x: f.mesh.verts[3 * i], y: f.mesh.verts[3 * i + 1], z: f.mesh.verts[3 * i + 2] });
    for (let i = 0; i + 2 < f.mesh.tris.length; i += 3) out.push([v(f.mesh.tris[i]), v(f.mesh.tris[i + 1]), v(f.mesh.tris[i + 2])]);
  }
  return out;
}

const normal = ([a, b, c]: [Point3, Point3, Point3]): Point3 => {
  const [u, v] = [
    { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z },
    { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z },
  ];
  return { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
};

/** Signed area of a plan ring — its sense. */
const sense = (r: readonly Point[]) => r.reduce((s, p, i) => s + (i ? r[i - 1].x * p.y - p.x * r[i - 1].y : 0), 0);

describe("⛔⛔ MIRROR gives the true mirror image of a SURFACE", () => {
  it("its outline is the reflection of the source's, point for point", () => {
    const source = sheet();
    const mirrored = mirrorEntity(source, A1, A2) as SurfaceEntity;
    const got = surfacePlan(mirrored)[0];
    const want = surfacePlan(source)[0].map((q) => reflectPoint(q, A1, A2));
    for (const w of want) expect(got.some((g) => Math.hypot(g.x - w.x, g.y - w.y) < 1e-9)).toBe(true);
    for (const g of got) expect(want.some((w) => Math.hypot(g.x - w.x, g.y - w.y) < 1e-9)).toBe(true);
    // The ring keeps its SENSE — an outer ring and a hole stay told apart.
    expect(Math.sign(sense(got))).toBe(Math.sign(sense(surfacePlan(source)[0])));
  });

  it("its ring keeps every height, reflected with its point", () => {
    const source = sheet();
    const mirrored = mirrorEntity(source, A1, A2) as SurfaceEntity;
    const want = L.map((q) => mirror3(world(source, q)));
    for (const q of mirrored.faces[0].rings[0].map((r) => world(mirrored, r))) {
      expect(want.some((w) => Math.hypot(q.x - w.x, q.y - w.y, q.z - w.z) < 1e-9)).toBe(true);
    }
  });

  it("its mesh is the reflection, wound to face the reflected way", () => {
    const source = sheet();
    const mirrored = mirrorEntity(source, A1, A2) as SurfaceEntity;
    const [src, got] = [triangles(source), triangles(mirrored)];
    expect(got.length).toBe(src.length);
    for (let i = 0; i < src.length; i++) {
      // A reflected triangle is wound backwards, so the true image's normal is
      // the reflection of the source's NEGATED — what a re-reversed winding gives.
      const reflected = src[i].map(mirror3) as [Point3, Point3, Point3];
      const want = normal([reflected[0], reflected[2], reflected[1]]);
      const have = normal(got[i]);
      expect(Math.hypot(have.x - want.x, have.y - want.y, have.z - want.z)).toBeLessThan(1e-9);
    }
  });

  it("mirrored twice it is the source again, stored geometry and all", () => {
    const source = sheet();
    const back = mirrorEntity(mirrorEntity(source, A1, A2), A1, A2) as SurfaceEntity;
    expect(back.faces).toEqual(source.faces);
  });
});

describe("⛔ RE-AIMED: a SURFACE turned about a non-vertical axis is the true image", () => {
  // ⚠⚠ This was PINNED as known-wrong by fix/066-tilted-ucs-solids: a surface
  // had a bearing and no tilt, so ROTATE on a tilted UCS sent it through the
  // planar re-framing, which turned its outline by some in-plane angle and
  // wrote a `normal` nothing reads, leaving the faces where they were. The
  // ruling of 2026-10-06 chose to give surfaces a tilt (feat/066-surface-tilt),
  // and the pin is re-aimed at the right answer: the source's world rings and
  // triangles, turned about the axis, by the surface oracle. The full matrix of
  // axes and placements is `transformSurfaces.test.ts`.
  it("comes back turned in space, carrying a tilt and no normal", () => {
    const roof = rotatedAboutX(WORLD_UCS, Math.PI / 3);
    const source = sheet();
    const turned = rotateEntityInWorld(source, { x: 0, y: 0, z: 0 }, roof.normal, 0.7) as SurfaceEntity;
    expect(turned.normal).toBeUndefined();
    expect(turned.tilt).toBeDefined();
    // The stored faces are untouched: the FILE's numbers, placed differently.
    expect(turned.faces).toEqual(source.faces);
    const k = roof.normal;
    const turn = (q: Point3): Point3 => {
      const [c, s] = [Math.cos(0.7), Math.sin(0.7)];
      const d = k.x * q.x + k.y * q.y + k.z * q.z;
      return {
        x: q.x * c + (k.y * q.z - k.z * q.y) * s + k.x * d * (1 - c),
        y: q.y * c + (k.z * q.x - k.x * q.z) * s + k.y * d * (1 - c),
        z: q.z * c + (k.x * q.y - k.y * q.x) * s + k.z * d * (1 - c),
      };
    };
    expect(surfaceMappedDefect(source, turned, turn, { reflection: false })).toBeNull();
  });
});
