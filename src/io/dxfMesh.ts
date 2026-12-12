import type { MeshCache } from "../engine/scene/solid";

/**
 * DXF's four MESH-shaped records as Draft's mesh — the same `MeshCache` an
 * STL, OBJ or 3DM mesh becomes (`meshImport.ts`, `meshEntitiesFor`).
 *
 * | record | what the file holds | here |
 * |---|---|---|
 * | `3DFACE` | three or four corners, 10–13 / 20–23 / 30–33 | one or two triangles; runs JOINED, see `joinFaces` |
 * | `POLYLINE` 70 & 64 — polyface mesh | positions (VERTEX 70 & 64), then face records (70 = 128) whose 71–74 index them, 1-based, negative = edge invisible | `polyfaceMesh` |
 * | `POLYLINE` 70 & 16 — polygon mesh | M × N positions (71, 72), row-major; 70 & 1 closes M, 70 & 32 closes N | `polygonMesh` |
 * | `MESH` (AcDbSubDMesh) | level-0 vertices (92, then 10/20/30), a face list (93, then 90s: a count and that many 0-based indices), edges, creases, overrides | `subdMesh` — the level-0 control cage |
 *
 * Sources: the format owner's DXF Reference's entity pages for 3DFACE, POLYLINE,
 * VERTEX and MESH (group codes and flag bits as named above), and ezdxf 1.4.4
 * (MIT) run as an independent WRITER of every fixture that exercises this
 * module — no reader was copied.
 *
 * ## ⚠⚠ A PARTLY READ MESH IS REFUSED WHOLE
 *
 * A face naming a vertex the mesh does not have is damage, and dropping only
 * that face leaves a mesh with a hole nobody asked for — the silently wrong
 * subset `acisSab.ts` refuses for the same reason. So a mesh with one such face
 * is not placed at all, and the caller counts it as broken.
 *
 * ⚠ A ZERO-AREA triangle is not damage: a polyface quad written as a triangle
 * repeats an index, and a 3DFACE triangle repeats its third corner — the
 * documented spelling. It is dropped, because it has nothing to draw.
 *
 * ## ⚠ Fans, as OBJ does
 *
 * A face of more than three corners is fanned from its first — the rule
 * `meshImport.ts` applies to OBJ and `toMesh` to every body, so one
 * triangulation serves every mesh door. ⚠ A CONCAVE face fanned from a reflex
 * corner overlaps itself; the reference application's MESH faces are triangles
 * and quads in every file measured here, and a concave quad has not been seen.
 */

/** Why a mesh record was not placed. The caller maps these to skip causes. */
export type DxfMeshRefusal =
  /** A face names a vertex the mesh does not have — damage, refused whole. */
  | "badFace"
  /** Nothing to draw: no face, or only zero-area ones. */
  | "empty";

export type DxfMeshRead =
  | {
      readonly ok: true;
      readonly mesh: MeshCache;
      /** Did the file mark any edge of this mesh invisible? See `hiddenEdges` in `dxfImport.ts`. */
      readonly hiddenEdges: boolean;
    }
  | { readonly ok: false; readonly refusal: DxfMeshRefusal };

type P3 = readonly [number, number, number];

/** A mesh under construction: shared positions, triangles by index. */
class Builder {
  readonly verts: number[] = [];
  readonly tris: number[] = [];
  constructor(points: readonly P3[]) {
    for (const p of points) this.verts.push(p[0], p[1], p[2]);
  }
  /**
   * One polygon by vertex index, fanned from its first corner. ⚠ A triangle of
   * zero area is dropped — see the header.
   */
  polygon(idx: readonly number[]): void {
    for (let i = 1; i + 1 < idx.length; i++) {
      const a = idx[0]!;
      const b = idx[i]!;
      const c = idx[i + 1]!;
      if (this.area2(a, b, c) > 0) this.tris.push(a, b, c);
    }
  }
  /** Twice the triangle's area, from the coordinates — so repeated positions count as degenerate too. */
  private area2(a: number, b: number, c: number): number {
    const v = this.verts;
    const ux = v[b * 3]! - v[a * 3]!;
    const uy = v[b * 3 + 1]! - v[a * 3 + 1]!;
    const uz = v[b * 3 + 2]! - v[a * 3 + 2]!;
    const wx = v[c * 3]! - v[a * 3]!;
    const wy = v[c * 3 + 1]! - v[a * 3 + 1]!;
    const wz = v[c * 3 + 2]! - v[a * 3 + 2]!;
    return Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx);
  }
  done(hiddenEdges: boolean): DxfMeshRead {
    if (!this.tris.length) return { ok: false, refusal: "empty" };
    return { ok: true, mesh: { verts: this.verts, tris: this.tris }, hiddenEdges };
  }
}

/** One VERTEX record of a polyface run, as the caller read it. */
export interface PolyfaceVertex {
  readonly at: P3;
  /** VERTEX group 70. */
  readonly flags: number;
  /** Groups 71–74 in order, absent ones omitted. */
  readonly indices: readonly number[];
}

/**
 * A polyface mesh (`POLYLINE` 70 & 64).
 *
 * ⚠⚠ **Which VERTEX is which is the VERTEX's own flag, not its position.** A
 * position carries 70 & 64 (the reference application writes 192); a face
 * record carries 128 without 64. A face record's 10/20/30 are zero and are NOT
 * a point — reading them as one is the "path through the cloud" this door
 * refused until now.
 *
 * Indices are 1-based. **A negative index marks the edge that STARTS at that
 * corner as invisible** — the sign is dropped for the lookup and reported
 * through `hiddenEdges`. A zero ends the face early (a triangle writes 74 = 0 or
 * omits it).
 */
export function polyfaceMesh(run: readonly PolyfaceVertex[]): DxfMeshRead {
  const points: P3[] = [];
  const faces: number[][] = [];
  let hidden = false;
  for (const v of run) {
    if ((v.flags & 64) !== 0) {
      points.push(v.at);
      continue;
    }
    if ((v.flags & 128) === 0) continue;
    const face: number[] = [];
    for (const raw of v.indices) {
      if (raw === 0) break;
      if (raw < 0) hidden = true;
      face.push(Math.abs(raw) - 1);
    }
    faces.push(face);
  }
  const b = new Builder(points);
  for (const f of faces) {
    if (f.some((i) => !Number.isInteger(i) || i < 0 || i >= points.length)) return { ok: false, refusal: "badFace" };
    b.polygon(f);
  }
  return b.done(hidden);
}

/**
 * A polygon mesh (`POLYLINE` 70 & 16): `m` rows of `n` points, row-major —
 * point (i, j) is `points[i * n + j]`, the order the reference application's
 * VERTEX run and ezdxf's writer both use.
 *
 * ⚠ **Closing is by FLAG, never by comparing points**: 70 & 1 joins the last
 * row back to the first, 70 & 32 the last column to the first. A mesh whose
 * ends merely coincide is left open, because that is what the file says.
 *
 * Each cell is the quad (i, j) → (i+1, j) → (i+1, j+1) → (i, j+1). ⚠ A polygon
 * mesh states no side: the order is this module's, and a closed one whose
 * cells run the other way is wound inside out rather than refused.
 */
export function polygonMesh(m: number, n: number, closeM: boolean, closeN: boolean, points: readonly P3[]): DxfMeshRead {
  if (!(m >= 1 && n >= 1) || points.length !== m * n) return { ok: false, refusal: "badFace" };
  const b = new Builder(points);
  const rows = closeM ? m : m - 1;
  const cols = closeN ? n : n - 1;
  for (let i = 0; i < rows; i++) {
    const i1 = (i + 1) % m;
    for (let j = 0; j < cols; j++) {
      const j1 = (j + 1) % n;
      b.polygon([i * n + j, i1 * n + j, i1 * n + j1, i * n + j1]);
    }
  }
  return b.done(false);
}

/**
 * A `MESH` (subdivision mesh), read from its ordered pairs — its LEVEL-0
 * control cage.
 *
 * ⚠⚠ **Read in order, and the order is the format.** Group 90 means three
 * things in one record — a face-list item, an edge's vertex, the count of
 * overridden sub-entities — and 91/92 two each. Only the position in the
 * stream says which, so this walks it: 92 then that many 10/20/30, 93 then
 * that many 90s. Everything after the face list (edges, creases, per-face
 * overrides) is not read.
 *
 * `level` is group 91 read BEFORE the vertex count: the smoothing level the
 * reference application DISPLAYS. Above 0 the drafter saw a smoothed surface
 * and this places the cage it is computed from — which the caller reports.
 */
export function subdMesh(pairs: readonly { code: number; value: string }[]): DxfMeshRead & { level: number } {
  let level = 0;
  let k = 0;
  const num = (i: number): number => Number(pairs[i]?.value);
  // The header: 71 version, 72 blend crease, 91 level, then 92 the vertex count.
  for (; k < pairs.length && pairs[k]!.code !== 92; k++) {
    if (pairs[k]!.code === 91) level = num(k);
  }
  const count = num(k++);
  const points: P3[] = [];
  if (!Number.isInteger(count) || count < 0) return { ok: false, refusal: "badFace", level };
  while (points.length < count && k < pairs.length) {
    const c = pairs[k]!.code;
    if (c === 10 && pairs[k + 1]?.code === 20 && pairs[k + 2]?.code === 30) {
      points.push([num(k), num(k + 1), num(k + 2)]);
      k += 3;
    } else return { ok: false, refusal: "badFace", level };
  }
  if (points.length !== count || pairs[k]?.code !== 93) return { ok: false, refusal: "badFace", level };
  const size = num(k++);
  const list: number[] = [];
  while (list.length < size && pairs[k]?.code === 90) list.push(num(k++));
  if (list.length !== size) return { ok: false, refusal: "badFace", level };
  const b = new Builder(points);
  for (let at = 0; at < list.length; ) {
    const corners = list[at++]!;
    if (!Number.isInteger(corners) || corners < 1 || at + corners > list.length) {
      return { ok: false, refusal: "badFace", level };
    }
    const face = list.slice(at, at + corners);
    at += corners;
    if (face.some((i) => !Number.isInteger(i) || i < 0 || i >= count)) return { ok: false, refusal: "badFace", level };
    b.polygon(face);
  }
  return { ...b.done(false), level };
}

/**
 * A run of 3DFACEs as the MESHES they make — one per connected piece.
 *
 * ⚠⚠ **Why joined at all.** A DXF has no mesh entity older than R2010's MESH,
 * so a faceted body is written as one 3DFACE per facet — **Draft's own DXF
 * export does exactly that for every solid and surface** (`export/dxf.ts`). One
 * Draft object per facet would bring a box back as twelve triangles to select
 * one at a time, and a terrain as ten thousand.
 *
 * ⚠⚠ **Why by CONNECTED PIECE, and not the whole run.** The caller hands over a
 * run of CONSECUTIVE faces that agree on space, layer and every property; two
 * boxes on one layer written back to back are one run and two bodies. Faces
 * are joined where they share a corner at exactly the same coordinates, so
 * each piece is exactly what one faceted body became, and a box comes back as
 * one closed body with an inside.
 *
 * ⚠ The loss is identity — a face can no longer be picked on its own — and
 * the caller reports it.
 *
 * `hidden` says, per face, whether its 70 marked any edge invisible. Each
 * piece says how many faces it holds, so the caller can count the faces that
 * lost their own identity (a piece of one lost nothing).
 */
export function joinFaces(
  faces: readonly (readonly P3[])[],
  hidden: readonly boolean[],
): (DxfMeshRead & { readonly faces: number })[] {
  // Union-find over the faces, joined through exact corner coordinates.
  const parent = faces.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const owner = new Map<string, number>();
  faces.forEach((f, i) => {
    for (const p of f) {
      const key = `${p[0]},${p[1]},${p[2]}`;
      const o = owner.get(key);
      if (o === undefined) owner.set(key, i);
      else parent[find(i)] = find(o);
    }
  });
  const pieces = new Map<number, number[]>();
  faces.forEach((_, i) => {
    const r = find(i);
    const list = pieces.get(r);
    if (list) list.push(i);
    else pieces.set(r, [i]);
  });
  const out: (DxfMeshRead & { readonly faces: number })[] = [];
  for (const members of pieces.values()) {
    // ⚠ Shared corners become shared vertices, so the closed test sees a
    // box's edges used twice rather than a soup of loose triangles.
    const index = new Map<string, number>();
    const points: P3[] = [];
    const polys: number[][] = [];
    for (const i of members) {
      polys.push(
        faces[i]!.map((p) => {
          const key = `${p[0]},${p[1]},${p[2]}`;
          let at = index.get(key);
          if (at === undefined) {
            at = points.length;
            index.set(key, at);
            points.push(p);
          }
          return at;
        }),
      );
    }
    const b = new Builder(points);
    for (const p of polys) b.polygon(p);
    out.push({ ...b.done(members.some((i) => hidden[i])), faces: members.length });
  }
  return out;
}
