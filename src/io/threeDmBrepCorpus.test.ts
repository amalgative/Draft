import { beforeAll, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importThreeDm, type ThreeDmImportResult, type ThreeDmLike } from "./threeDmImport";
import { signedVolume } from "./threeDmBrep";
import { loadKernel } from "../engine/scene/boolean";
import type { Entity, EntityId, SolidEntity, SurfaceEntity } from "../engine/scene/entity";
import type { ImportedParams } from "../engine/scene/solid";
import { corpusPath, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ BREPS IN MODELS THE 3DM AUTHORING APPLICATION WROTE — the McNeel sample
 * set, before and after.
 *
 * ```
 *                             before 2026-09-23          after
 * v6_rhino_logo.3dm           0 entities, Brep (6)       6 solids (the file's meshes)
 * v7_my_brep.3dm              0 entities, Brep (1)       1 solid (kernel-meshed)
 * v7_my_trimmed_surface.3dm   0 entities, Brep (1)       1 surface (kernel-meshed)
 * v7_my_surfaces.3dm          0 entities, Surface (1)    1 surface (kernel-meshed)
 * ```
 *
 * ## ⚠⚠ WHAT IS INDEPENDENT HERE AND WHAT IS NOT
 *
 * The 3DM library parses the file on both sides, as in every 3DM test. What
 * each check below compares against is a SECOND reading that does not pass
 * through `threeDmBrep.ts`: the library's own bounding boxes, the edge endpoints it
 * reports, the triangle counts of the meshes it holds, and — for the twisted
 * box — a closed-form volume of the solid its eight corners define.
 *
 * ⚠ **The 3DM library offers no volume of its own**: `VolumeMassProperties` is absent
 * from the 8.32.2 binding (measured `typeof … === "undefined"`), so no volume
 * here is checked against the library's.
 */
const CORPUS = corpusPath("mcneel-samples/");
const bytesOf = (name: string): Uint8Array => new Uint8Array(readFileSync(CORPUS + name));

/** The binding as these checks read it — wider than the reader's view. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

const ids = (): (() => EntityId) => {
  let n = 0;
  return () => `c${++n}` as EntityId;
};

const meshOf = (e: Entity): { verts: number[]; tris: number[] } => {
  if (e.type === "solid") return (e.primitive as ImportedParams).mesh;
  const s = e as SurfaceEntity;
  const verts: number[] = [];
  const tris: number[] = [];
  for (const f of s.faces) {
    const base = verts.length / 3;
    verts.push(...f.mesh.verts);
    for (const t of f.mesh.tris) tris.push(t + base);
  }
  return { verts, tris };
};

function boundsOf(verts: readonly number[]): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < verts.length; i++) {
    min[i % 3] = Math.min(min[i % 3]!, verts[i]!);
    max[i % 3] = Math.max(max[i % 3]!, verts[i]!);
  }
  return { min, max };
}

function openEdges(m: { verts: readonly number[]; tris: readonly number[] }): number {
  const key = new Map<string, number>();
  const id = (i: number): number => {
    const k = `${m.verts[i * 3]},${m.verts[i * 3 + 1]},${m.verts[i * 3 + 2]}`;
    if (!key.has(k)) key.set(k, key.size);
    return key.get(k)!;
  };
  const use = new Map<string, number>();
  for (let i = 0; i + 2 < m.tris.length; i += 3) {
    const t = [id(m.tris[i]!), id(m.tris[i + 1]!), id(m.tris[i + 2]!)];
    for (const [a, b] of [[t[0]!, t[1]!], [t[1]!, t[2]!], [t[2]!, t[0]!]] as const) {
      if (a === b) continue;
      const k = a < b ? `${a}:${b}` : `${b}:${a}`;
      use.set(k, (use.get(k) ?? 0) + 1);
    }
  }
  let bad = 0;
  for (const n of use.values()) if (n !== 2) bad++;
  return bad;
}

withPrivate([CORPUS]).describe("⛔⛔ Breps in the 3DM authoring application's own sample models", () => {
  let threeDm: ThreeDmLike;
  let raw: Raw;
  const read = new Map<string, ThreeDmImportResult>();
  const FILES = [
    "v6_rhino_logo.3dm",
    "v7_my_brep.3dm",
    "v7_my_curves.3dm",
    "v7_my_surfaces.3dm",
    "v7_my_trimmed_surface.3dm",
    "v8_caps_and_joins.3dm",
  ] as const;

  beforeAll(async () => {
    const { loadThreeDm } = await import("./threeDmLoader");
    threeDm = await loadThreeDm();
    raw = threeDm as Raw;
    await loadKernel();
    // ⚠ Read ONCE: the logo's stored meshes are measured against their exact
    // surfaces on every import, which is seconds, not milliseconds.
    for (const f of FILES) read.set(f, importThreeDm(bytesOf(f), ids(), threeDm, f, "unitless"));
  }, 240_000);

  /** The file's own objects that the reader treats as bodies, in order. */
  const bodiesIn = (name: string): Raw[] => {
    const file = raw.File3dm.fromByteArray(bytesOf(name));
    const out: Raw[] = [];
    for (let i = 0; i < file.objects().count; i++) {
      const o = file.objects().get(i);
      const t = o.geometry().objectType;
      if (t === raw.ObjectType.Brep || t === raw.ObjectType.Surface || t === raw.ObjectType.Extrusion) out.push(o);
    }
    return out;
  };

  it("⛔⛔ the census, after: every Brep placed, none refused, nothing else changed", () => {
    const census = Object.fromEntries(
      FILES.map((f) => {
        const r = read.get(f)!;
        const kinds: Record<string, number> = {};
        for (const e of r.entities) kinds[e.type] = (kinds[e.type] ?? 0) + 1;
        return [f, { kinds, unsupported: Object.fromEntries(r.unsupported), refused: r.breps.refused.size }];
      }),
    );
    expect(census).toEqual({
      "v6_rhino_logo.3dm": { kinds: { solid: 6 }, unsupported: {}, refused: 0 },
      "v7_my_brep.3dm": { kinds: { solid: 1 }, unsupported: {}, refused: 0 },
      // The curve files are untouched by this change — the control group.
      "v7_my_curves.3dm": { kinds: { line: 1, circle: 2, spline: 1 }, unsupported: {}, refused: 0 },
      "v7_my_surfaces.3dm": { kinds: { surface: 1 }, unsupported: {}, refused: 0 },
      "v7_my_trimmed_surface.3dm": { kinds: { surface: 1 }, unsupported: {}, refused: 0 },
      "v8_caps_and_joins.3dm": { kinds: { polyline: 3 }, unsupported: { Annotation: 3 }, refused: 0 },
    });
  });

  /**
   * ⚠⚠ **Against the 3DM library's OWN bounding box.** For a trimmed face that box is
   * the untrimmed surface's — openNURBS does not tighten it — so a placed body
   * must lie INSIDE it, and where nothing is trimmed away it must FILL it.
   * ⚠ The logo's meshes are float32 in the archive, so containment there is to
   * a float32 ulp of the coordinate, not exact.
   */
  it("⛔ every placed body lies inside the 3DM library's own bounding box, and fills it where untrimmed", () => {
    const fills = new Set(["v7_my_brep.3dm", "v7_my_surfaces.3dm"]);
    for (const f of ["v6_rhino_logo.3dm", "v7_my_brep.3dm", "v7_my_surfaces.3dm", "v7_my_trimmed_surface.3dm"]) {
      const bodies = bodiesIn(f);
      const placed = read.get(f)!.entities;
      expect(placed.length, f).toBe(bodies.length);
      bodies.forEach((o, i) => {
        const box = o.geometry().getBoundingBox();
        const got = boundsOf(meshOf(placed[i]!).verts);
        for (let k = 0; k < 3; k++) {
          const slack = 1e-6 * (1 + Math.abs(box.min[k]) + Math.abs(box.max[k]));
          expect(got.min[k], `${f} #${i} min[${k}]`).toBeGreaterThanOrEqual(box.min[k] - slack);
          expect(got.max[k], `${f} #${i} max[${k}]`).toBeLessThanOrEqual(box.max[k] + slack);
          if (fills.has(f)) {
            expect(Math.abs(got.min[k]! - box.min[k]), `${f} #${i} fills min[${k}]`).toBeLessThan(1e-9);
            expect(Math.abs(got.max[k]! - box.max[k]), `${f} #${i} fills max[${k}]`).toBeLessThan(1e-9);
          }
        }
      });
    }
  });

  /**
   * ⛔⛔ **The twisted box's volume, from its CORNERS.** Its six faces are
   * bilinear patches (degree 1×1, measured), so the solid is the image of a
   * unit cube under the trilinear map through its eight corners, and its volume
   * is ∫ det J — a polynomial of degree two in each variable, which two-point
   * Gauss integrates EXACTLY. The corners come from the 3DM library's edges; nothing of
   * Draft's reader is in this number.
   *
   * ⚠ And the file's faces point INWARD — read as-is the mesh encloses
   * −749.008. The reader turns a closed body outward and says so.
   */
  it("⛔⛔ v7_my_brep: turned outward, and within tolerance of the closed-form volume", () => {
    const r = read.get("v7_my_brep.3dm")!;
    expect(r.breps.turnedOutward).toBe(1);
    const solid = r.entities[0] as SolidEntity;
    const got = signedVolume((solid.primitive as ImportedParams).mesh);

    const brep = bodiesIn("v7_my_brep.3dm")[0]!.geometry();
    const pts: number[][] = [];
    const edges = brep.edges();
    for (let i = 0; i < edges.count; i++) {
      for (const p of [edges.get(i).pointAtStart, edges.get(i).pointAtEnd]) {
        if (!pts.some((q) => Math.hypot(q[0]! - p[0], q[1]! - p[1], q[2]! - p[2]) < 1e-9)) pts.push(p);
      }
    }
    expect(pts.length, "a hexahedron has eight corners").toBe(8);
    // Bottom four and top four, each bottom corner joined to its top one by an edge.
    const bottom = [...pts].sort((a, b) => a[2]! - b[2]!).slice(0, 4);
    const top = pts.filter((p) => !bottom.includes(p));
    const cx = bottom.reduce((s, p) => s + p[0]!, 0) / 4;
    const cy = bottom.reduce((s, p) => s + p[1]!, 0) / 4;
    bottom.sort((a, b) => Math.atan2(a[1]! - cy, a[0]! - cx) - Math.atan2(b[1]! - cy, b[0]! - cx));
    const joined = (a: number[], b: number[]): boolean => {
      for (let i = 0; i < edges.count; i++) {
        const s = edges.get(i).pointAtStart;
        const e = edges.get(i).pointAtEnd;
        const is = (p: number[], q: number[]) => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!) < 1e-9;
        if ((is(s, a) && is(e, b)) || (is(s, b) && is(e, a))) return true;
      }
      return false;
    };
    const above = bottom.map((b) => top.find((t) => joined(b, t))!);
    expect(above.every((t) => t !== undefined)).toBe(true);
    // Cube corners (ξ,η,ζ) ∈ {0,1}³: bottom counter-clockwise, then top above each.
    const corner = (xi: number, eta: number, zeta: number): number[] => {
      const ring = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ].findIndex(([a, b]) => a === xi && b === eta);
      return (zeta ? above : bottom)[ring]!;
    };
    const g = [0.5 - 0.5 / Math.sqrt(3), 0.5 + 0.5 / Math.sqrt(3)];
    let exact = 0;
    for (const xi of g)
      for (const eta of g)
        for (const zeta of g) {
          // ∂X/∂ξ etc. of the trilinear map, at a Gauss point.
          const d = (axis: 0 | 1 | 2): number[] => {
            const out = [0, 0, 0];
            for (const a of [0, 1])
              for (const b of [0, 1])
                for (const c of [0, 1]) {
                  const w =
                    (axis === 0 ? (a ? 1 : -1) : a ? xi : 1 - xi) *
                    (axis === 1 ? (b ? 1 : -1) : b ? eta : 1 - eta) *
                    (axis === 2 ? (c ? 1 : -1) : c ? zeta : 1 - zeta);
                  const p = corner(a, b, c);
                  for (let k = 0; k < 3; k++) out[k] += w * p[k]!;
                }
            return out;
          };
          const [u, v, w] = [d(0), d(1), d(2)];
          const det =
            u[0]! * (v[1]! * w[2]! - v[2]! * w[1]!) -
            u[1]! * (v[0]! * w[2]! - v[2]! * w[0]!) +
            u[2]! * (v[0]! * w[1]! - v[1]! * w[0]!);
          exact += det / 8;
        }
    // ⚠ Twisted faces are saddles, so the mesh may err either way — bounded by
    // the surface area times how far a triangle may sit from its face.
    const area = 2 * (10 * 13) + 2 * (8 * 13) + 2 * (10 * 7); // generous: the bounding box's
    expect(Math.abs(exact), "the oracle is a real volume").toBeGreaterThan(700);
    expect(Math.abs(got - Math.abs(exact))).toBeLessThanOrEqual(area * 0.05);
    expect(got).toBeGreaterThan(0);
  });

  /**
   * ⚠ The trimmed plane: the face is the TRIANGLE its three edges bound, not
   * the 10×10 surface under it. Straight edges on a plane, so the area is
   * exact — from the edge endpoints the 3DM library reports.
   */
  it("⛔ v7_my_trimmed_surface: the triangle the trim cuts, not the surface under it", () => {
    const s = read.get("v7_my_trimmed_surface.3dm")!.entities[0] as SurfaceEntity;
    const m = meshOf(s);
    let area = 0;
    for (let i = 0; i < m.tris.length; i += 3) {
      const p = (j: number) => [m.verts[j * 3]!, m.verts[j * 3 + 1]!, m.verts[j * 3 + 2]!];
      const [a, b, c] = [p(m.tris[i]!), p(m.tris[i + 1]!), p(m.tris[i + 2]!)];
      const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
      const v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
      area += Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2;
    }
    const brep = bodiesIn("v7_my_trimmed_surface.3dm")[0]!.geometry();
    const e = brep.edges();
    expect(e.count).toBe(3);
    const [a, b, c] = [0, 1, 2].map((i) => e.get(i).pointAtStart as number[]);
    const u = [b![0]! - a![0]!, b![1]! - a![1]!];
    const v = [c![0]! - a![0]!, c![1]! - a![1]!];
    const triangle = Math.abs(u[0]! * v[1]! - u[1]! * v[0]!) / 2;
    expect(area).toBeCloseTo(triangle, 12);
    expect(s.faces[0]!.rings.length, "one trimming loop").toBe(1);
  });

  /**
   * ⛔⛔ **The logo: six solids from the meshes the FILE stores**, which is the
   * only route its periodic, pole-bearing, trimmed faces allow. Each one is the
   * binding's own triangles — counted here straight off the binding — closed,
   * outward, and within a measured distance of its exact surfaces.
   */
  it("⛔⛔ the logo sample: six closed solids of the file's own triangles, within a measured distance", () => {
    const r = read.get("v6_rhino_logo.3dm")!;
    expect(r.breps.fromFileMesh).toBe(6);
    // Measured 0.026 in the model's millimetres; the tessellation tolerance is 0.05.
    expect(r.breps.fileMeshDeviation).toBeGreaterThan(0);
    expect(r.breps.fileMeshDeviation).toBeLessThan(0.05);
    bodiesIn("v6_rhino_logo.3dm").forEach((o, i) => {
      const faces = o.geometry().faces();
      let triangles = 0;
      for (let k = 0; k < faces.count; k++) {
        const fm = faces.get(k).getMesh(raw.MeshType.Any).faces();
        for (let q = 0; q < fm.count; q++) triangles += fm.get(q)[2] === fm.get(q)[3] ? 1 : 2;
      }
      const solid = r.entities[i] as SolidEntity;
      const p = solid.primitive as ImportedParams;
      expect(p.mesh.tris.length / 3, `logo #${i}: the file's triangles, all of them`).toBe(triangles);
      expect(openEdges(p.mesh), `logo #${i} is closed`).toBe(0);
      expect(signedVolume(p.mesh), `logo #${i} faces out`).toBeGreaterThan(0);
      expect(p.plan.length, `logo #${i} has an outline`).toBeGreaterThan(0);
      expect(p.faces?.length).toBe(faces.count);
      /**
       * ⚠⚠ **Every face keeps its trimming rings — pole faces included.** A
       * singular trim has no edge; it was first read as a reason to drop the
       * face's loops, and the logo's pole-bearing faces arrived with NO edges
       * while their meshes drew perfectly. The ring is what a mesh cannot give
       * back, so its absence is exactly the loss nothing would have shown.
       */
      p.faces!.forEach((f, k) => {
        expect(f.rings.length, `logo #${i} face ${k} has its loops`).toBe(faces.get(k).loops.count);
        for (const ring of f.rings) expect(ring.length).toBeGreaterThanOrEqual(3);
      });
    });
    expect(r.breps.planFromEdges).toBe(0);
  });

  /**
   * ⛔ **Each logo body carries ITS OWN material** — the model's six objects all
   * name one from the object (`materialSource` 1), at indices 4, 5, 1, 3, 2, 0.
   * Until Breps arrived no object in the corpus could carry one; the round trip
   * through `.amdr` and back out to 3DM is `threeDmMaterials.test.ts`.
   */
  it("⛔ each logo body carries the material its object names", () => {
    const r = read.get("v6_rhino_logo.3dm")!;
    const indices = bodiesIn("v6_rhino_logo.3dm").map((o) => o.attributes().materialIndex as number);
    expect(indices).toEqual([4, 5, 1, 3, 2, 0]);
    expect(r.entities.map((e) => e.material)).toEqual(indices.map((i) => r.materials[i]!.id));
  });
});
