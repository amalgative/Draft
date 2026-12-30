import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import type { Point } from "../geometry/vec";
import type { Point3 } from "../geometry/plane";

/**
 * Closed 3D mesh solid builders for generative Node Graph outputs and 3D BIM
 * overlays (tilted PV panels, curved stepped seating risers, angled acoustic
 * canopies, sculpted TIN terrain heightfields, and oblique 3D ray prism tubes).
 */

export function makeMeshSolid(
  id: string,
  layerId: string,
  color: string,
  verts: number[],
  tris: number[],
  plan: Point[],
  name = "gen3d",
): SolidEntity {
  const safePlan: Point[] =
    plan.length >= 3
      ? plan
      : [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
          { x: 0, y: 100 },
        ];
  return {
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    color,
    elevation: 0,
    at: { x: 0, y: 0 },
    rotation: 0,
    primitive: {
      kind: "imported",
      mesh: { verts, tris },
      plan: [safePlan],
      file: "graph",
      name,
      closed: true,
    },
  };
}

/**
 * Closed 8-vertex, 12-triangle 3D slab extruded vertically downward by
 * `thicknessMm` from 4 counter-clockwise top corners in 3D space.
 */
export function makeQuadSlabSolid(
  id: string,
  layerId: string,
  color: string,
  topCorners: readonly [Point3, Point3, Point3, Point3],
  thicknessMm: number,
  name = "slab3d",
): SolidEntity {
  const dz = Math.max(10, thicknessMm);
  const verts: number[] = [];
  for (const c of topCorners) verts.push(c.x, c.y, c.z);
  for (const c of topCorners) verts.push(c.x, c.y, c.z - dz);

  const tris = [
    // Top face (0,1,2,3)
    0, 1, 2, 0, 2, 3,
    // Bottom face (4,5,6,7)
    4, 6, 5, 4, 7, 6,
    // 4 perimeter sides
    0, 4, 5, 0, 5, 1,
    1, 5, 6, 1, 6, 2,
    2, 6, 7, 2, 7, 3,
    3, 7, 4, 3, 4, 0,
  ];
  const plan = topCorners.map((c) => ({ x: c.x, y: c.y }));
  return makeMeshSolid(id, layerId, color, verts, tris, plan, name);
}

/**
 * Closed 3D extruded prism from a 2D closed polygon loop between `zBottom` and
 * `zTop` (fan-triangulated top/bottom caps + quad side walls).
 */
export function makeExtrudedPolygonSolid(
  id: string,
  layerId: string,
  color: string,
  loop: readonly Point[],
  zBottom: number,
  zTop: number,
  name = "prism3d",
): SolidEntity {
  const n = loop.length;
  if (n < 3) {
    return makeQuadSlabSolid(
      id,
      layerId,
      color,
      [
        { x: 0, y: 0, z: zTop },
        { x: 100, y: 0, z: zTop },
        { x: 100, y: 100, z: zTop },
        { x: 0, y: 100, z: zTop },
      ],
      Math.max(10, zTop - zBottom),
      name,
    );
  }
  const zb = Math.min(zBottom, zTop - 10);
  const zt = Math.max(zTop, zb + 10);
  const verts: number[] = [];
  for (const p of loop) verts.push(p.x, p.y, zb);
  for (const p of loop) verts.push(p.x, p.y, zt);

  const tris: number[] = [];
  for (let i = 1; i < n - 1; i++) {
    // Bottom cap
    tris.push(0, i + 1, i);
    // Top cap
    tris.push(n, n + i, n + i + 1);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const b0 = i;
    const b1 = j;
    const t0 = n + i;
    const t1 = n + j;
    tris.push(b0, b1, t1, b0, t1, t0);
  }
  return makeMeshSolid(id, layerId, color, verts, tris, [...loop], name);
}

/**
 * Closed 3D triangular-prism tube following an arbitrary 3D polyline path
 * `(x, y, z)`, used for oblique sightline beams and 3D acoustic ray paths.
 */
export function makeTubePathSolid(
  id: string,
  layerId: string,
  color: string,
  pts3d: readonly Point3[],
  radiusMm = 45,
  name = "ray3d",
): SolidEntity {
  const verts: number[] = [];
  const tris: number[] = [];
  const r = Math.max(12, radiusMm);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts3d) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  for (let seg = 0; seg < pts3d.length - 1; seg++) {
    const a = pts3d[seg]!;
    const b = pts3d[seg + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-3) continue;
    const tx = dx / len;
    const ty = dy / len;
    const tz = dz / len;

    // Pick reference vector not parallel to tangent
    const refX = Math.abs(tz) < 0.9 ? 0 : 1;
    const refY = 0;
    const refZ = Math.abs(tz) < 0.9 ? 1 : 0;

    // u = normalize(t x ref)
    let ux = ty * refZ - tz * refY;
    let uy = tz * refX - tx * refZ;
    let uz = tx * refY - ty * refX;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen;
    uy /= uLen;
    uz /= uLen;

    // v = t x u
    const vx = ty * uz - tz * uy;
    const vy = tz * ux - tx * uz;
    const vz = tx * uy - ty * ux;

    const base = verts.length / 3;
    const ring = (p: Point3) => {
      for (let k = 0; k < 3; k++) {
        const ang = (k * 2 * Math.PI) / 3;
        const ca = Math.cos(ang) * r;
        const sa = Math.sin(ang) * r;
        verts.push(p.x + ux * ca + vx * sa, p.y + uy * ca + vy * sa, p.z + uz * ca + vz * sa);
      }
    };
    ring(a);
    ring(b);

    // End caps
    tris.push(base, base + 2, base + 1);
    tris.push(base + 3, base + 4, base + 5);
    // 3 prism sides
    for (let k = 0; k < 3; k++) {
      const k2 = (k + 1) % 3;
      const a0 = base + k;
      const a1 = base + k2;
      const b0 = base + 3 + k;
      const b1 = base + 3 + k2;
      tris.push(a0, a1, b1, a0, b1, b0);
    }
  }

  const pad = Math.max(r, 40);
  const plan: Point[] = Number.isFinite(minX)
    ? [
        { x: minX - pad, y: minY - pad },
        { x: maxX + pad, y: minY - pad },
        { x: maxX + pad, y: maxY + pad },
        { x: minX - pad, y: maxY + pad },
      ]
    : [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
      ];

  return makeMeshSolid(id, layerId, color, verts, tris, plan, name);
}

/**
 * Watertight 3D TIN terrain heightfield solid (triangulated top surface + flat
 * base + 4 perimeter skirt walls).
 */
export function makeHeightfieldSolid(
  id: string,
  layerId: string,
  color: string,
  gridX: readonly number[],
  gridY: readonly number[],
  gridZ: readonly (readonly number[])[],
  baseZ: number,
  name = "terrain3d",
): SolidEntity {
  const rows = gridY.length - 1;
  const cols = gridX.length - 1;
  const stride = cols + 1;
  const topCount = (rows + 1) * stride;

  const verts: number[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      verts.push(gridX[c]!, gridY[r]!, gridZ[r]![c]!);
    }
  }
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      verts.push(gridX[c]!, gridY[r]!, baseZ);
    }
  }

  const tris: number[] = [];
  // Top & bottom surfaces
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i00 = r * stride + c;
      const i10 = i00 + 1;
      const i01 = (r + 1) * stride + c;
      const i11 = i01 + 1;
      tris.push(i00, i10, i11, i00, i11, i01);

      const b00 = topCount + i00;
      const b10 = topCount + i10;
      const b01 = topCount + i01;
      const b11 = topCount + i11;
      tris.push(b00, b11, b10, b00, b01, b11);
    }
  }
  // 4 perimeter skirts
  for (let c = 0; c < cols; c++) {
    // South edge (r = 0)
    const t0 = c;
    const t1 = c + 1;
    tris.push(t0, topCount + t0, topCount + t1, t0, topCount + t1, t1);
    // North edge (r = rows)
    const n0 = rows * stride + c;
    const n1 = n0 + 1;
    tris.push(n0, n1, topCount + n1, n0, topCount + n1, topCount + n0);
  }
  for (let r = 0; r < rows; r++) {
    // West edge (c = 0)
    const w0 = r * stride;
    const w1 = (r + 1) * stride;
    tris.push(w0, w1, topCount + w1, w0, topCount + w1, topCount + w0);
    // East edge (c = cols)
    const e0 = r * stride + cols;
    const e1 = (r + 1) * stride + cols;
    tris.push(e0, topCount + e0, topCount + e1, e0, topCount + e1, e1);
  }

  const plan: Point[] = [
    { x: gridX[0]!, y: gridY[0]! },
    { x: gridX[cols]!, y: gridY[0]! },
    { x: gridX[cols]!, y: gridY[rows]! },
    { x: gridX[0]!, y: gridY[rows]! },
  ];
  return makeMeshSolid(id, layerId, color, verts, tris, plan, name);
}
