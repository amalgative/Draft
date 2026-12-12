import { pt } from "../vec";
import { DEFAULT_APPEARANCE, type SurfaceEntity } from "../../scene/entity";
import { surfaceWorldRings, surfaceWorldTriangles, type SurfaceFace } from "../../scene/surface";
import { TILT } from "./solidOracle";
import type { Point3 } from "../plane";

/**
 * ⚠⚠ **The world-geometry ORACLE for a transform of a SURFACE** — the solid
 * oracle's (`solidOracle.ts`) questions, asked of a sheet (feat/066-surface-tilt,
 * the ruling of 2026-10-06 that surfaces get a tilt).
 *
 * The oracle is the SOURCE's world geometry, mapped by the transform — never
 * the result's own fields. Two questions of it, each POINT FOR POINT rather than
 * as sets, because a transform moves every stored point and nothing re-derives
 * them:
 *
 * 1. every trimming RING, in the world: the image of the source's ring, in the
 *    same order for a rotation and reversed for a reflection (MIRROR reverses a
 *    ring so it keeps its sense — `mirrorSurfaceFaces`);
 * 2. every mesh TRIANGLE, in the world: its corners the image of the source's,
 *    AND its outward normal the image of the source's — the normal is what
 *    sees a sheet wound inside out, which has every vertex in the right place.
 *
 * ⚠ A sheet has no volume (`refusesVolume`), so the solid oracle's third
 * question has no counterpart here, and the NORMAL carries what volume's sign
 * carried there.
 *
 * ⚠ The fixture is CHIRAL and leans in all three axes: an L-shaped ring whose
 * heights climb, and triangles that lean differently, so a normal has all three
 * components. A symmetric fixture maps into itself whatever the transform does
 * with its handedness, and a flat one cannot tell a tilt from a bearing.
 */

/** An L whose heights climb, so no two corners share a Z. */
export const L_RING: Point3[] = [[0, 0], [12, 0], [12, 3], [4, 3], [4, 9], [0, 9], [0, 0]].map(([x, y], i) => ({
  x,
  y,
  z: i * 0.25,
}));

/** A HOLE in the second face, wound the other way, as a STEP inner ring is. */
const HOLE: Point3[] = [
  { x: 6, y: 1, z: 0.5 },
  { x: 6, y: 2, z: 0.75 },
  { x: 9, y: 2, z: 0.5 },
  { x: 9, y: 1, z: 0.25 },
];

/** Two triangles that lean differently, and a third standing up on its own. */
const MESH_A = { verts: [0, 0, 0, 12, 0, 1, 0, 9, 2, 12, 3, 0.5], tris: [0, 1, 2, 1, 3, 2] };
const MESH_B = { verts: [6, 1, 0.5, 9, 1, 0.25, 9, 2, 3.5], tris: [0, 1, 2] };

const faces = (): SurfaceFace[] => [
  { faceId: 1, surface: { kind: "plane" }, mesh: MESH_A, rings: [L_RING], worstDeviation: 0, boundaryLimited: false },
  // ⚠ Two rings: an outer one (a square, NOT closed by a repeated point, which
  // is how a ring may arrive) and the hole.
  {
    faceId: 2,
    surface: { kind: "plane" },
    mesh: MESH_B,
    rings: [[{ x: 5, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, { x: 10, y: 3, z: 1 }, { x: 5, y: 3, z: 1 }], HOLE],
    worstDeviation: 0,
    boundaryLimited: false,
  },
];

export function sheet(extra: Partial<SurfaceEntity> = {}): SurfaceEntity {
  return {
    id: "S",
    type: "surface",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    file: "part.step",
    name: "sheet",
    faces: faces(),
    ...extra,
  } as SurfaceEntity;
}

/** The placements every transform is measured from — the solid oracle's three. */
export const SURFACE_PLACEMENTS: { name: string; extra: Partial<SurfaceEntity> }[] = [
  { name: "upright", extra: { at: pt(100, 50), rotation: 0 } },
  { name: "turned 37°, raised", extra: { at: pt(100, 50), rotation: (37 * Math.PI) / 180, elevation: 7 } },
  { name: "turned 37°, tilted, raised", extra: { at: pt(-30, 20), rotation: (37 * Math.PI) / 180, elevation: 4, tilt: TILT } },
];

const TOL = 1e-9;

const sub = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const far = (a: Point3, b: Point3, scale: number) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > TOL * Math.max(1, scale);

/** A triangle's unit normal, by its winding. */
export function triNormal([a, b, c]: readonly Point3[]): Point3 {
  const [u, v] = [sub(b, a), sub(c, a)];
  const n = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
  const l = Math.hypot(n.x, n.y, n.z);
  return { x: n.x / l, y: n.y / l, z: n.z / l };
}

const fmt = (q: Point3) => `(${q.x.toFixed(4)}, ${q.y.toFixed(4)}, ${q.z.toFixed(4)})`;

/**
 * What is wrong with `got` as the image of `source` under the world map `m` —
 * null when it is exactly that image.
 *
 * `reflection` says `m` reverses orientation: each ring is then expected
 * reversed, and each triangle wound back round (its first corner kept, the
 * other two swapped, as `mirrorMesh` turns it), so that its normal is the
 * reflected surface's outward one.
 */
export function surfaceMappedDefect(
  source: SurfaceEntity,
  got: SurfaceEntity,
  m: (q: Point3) => Point3,
  opts: { reflection: boolean },
): string | null {
  const span = Math.max(1, Math.hypot(source.at.x, source.at.y, source.elevation ?? 0));
  const want = surfaceWorldRings(source).map((r) => (opts.reflection ? r.map(m).reverse() : r.map(m)));
  const have = surfaceWorldRings(got);
  if (have.length !== want.length) return `${have.length} rings where the image has ${want.length}`;
  for (let i = 0; i < want.length; i++) {
    if (have[i].length !== want[i].length) return `ring ${i} has ${have[i].length} points, not ${want[i].length}`;
    for (let k = 0; k < want[i].length; k++) {
      if (far(have[i][k], want[i][k], span)) return `ring ${i} point ${k} is at ${fmt(have[i][k])}, not ${fmt(want[i][k])}`;
    }
  }
  const wantT = surfaceWorldTriangles(source).map((t) => {
    const [a, b, c] = t.map(m);
    return opts.reflection ? [a, c, b] : [a, b, c];
  });
  const haveT = surfaceWorldTriangles(got);
  if (haveT.length !== wantT.length) return `${haveT.length} triangles where the image has ${wantT.length}`;
  for (let i = 0; i < wantT.length; i++) {
    for (let k = 0; k < 3; k++) {
      if (far(haveT[i][k], wantT[i][k], span)) return `triangle ${i} corner ${k} is at ${fmt(haveT[i][k])}, not ${fmt(wantT[i][k])}`;
    }
    const [nh, nw] = [triNormal(haveT[i]), triNormal(wantT[i])];
    if (nh.x * nw.x + nh.y * nw.y + nh.z * nw.z < 1 - 1e-9) {
      return `triangle ${i} faces ${fmt(nh)}, where the image faces ${fmt(nw)}`;
    }
  }
  return null;
}
