import { describe, expect, it } from "vitest";
import { buildFaces, faceNormal, hasFaces, unionBounds3 } from "./faces";
import {
  DEFAULT_VISUAL_STYLE,
  VISUAL_STYLES,
  VISUAL_STYLE_LABELS,
  VISUAL_STYLE_TRAITS,
  parseVisualStyle,
} from "./visualStyle";
import { DEFAULT_APPEARANCE, type Entity } from "../scene/entity";
import { solidFaces } from "../scene/solid";
import { pt } from "../geometry/vec";

const base = { layerId: "0", ...DEFAULT_APPEARANCE };
const white = () => "#ffffff";

const solid = (over: Partial<Extract<Entity, { type: "solid" }>> = {}): Entity => ({
  id: "s",
  type: "solid",
  ...base,
  at: pt(0, 0),
  rotation: 0,
  primitive: { kind: "box", length: 10, width: 6, height: 4 },
  ...over,
});

/** A closed square with thickness — §16.8's walls, the useful 2.5D case. */
const walls = (thickness: number): Entity => ({
  id: "w",
  type: "polyline",
  ...base,
  closed: true,
  thickness,
  vertices: [
    { x: 0, y: 0, bulge: 0 },
    { x: 10, y: 0, bulge: 0 },
    { x: 10, y: 10, bulge: 0 },
    { x: 0, y: 10, bulge: 0 },
  ],
});

const line = (): Entity => ({ id: "l", type: "line", ...base, a: pt(0, 0), b: pt(5, 5) });

const opts = { tolerance: 0.1, colorOf: white };

describe("faceNormal", () => {
  it("points along +Z for a loop wound counter-clockwise from above", () => {
    const n = faceNormal([
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
    ]);
    expect(n[2]).toBeCloseTo(1, 9);
  });

  it("flips when the loop does", () => {
    const n = faceNormal([
      { x: 0, y: 1, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 },
    ]);
    expect(n[2]).toBeCloseTo(-1, 9);
  });

  it("survives a NON-PLANAR quad, which a cross product would not", () => {
    // A torus's side quads are genuinely non-planar, and three nearly collinear
    // vertices on a finely tessellated curve give a cross product that is
    // numerical noise. Newell's sums over the whole loop.
    const n = faceNormal([
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0.1 },
      { x: 1, y: 1, z: 0 },
      { x: 0, y: 1, z: -0.1 },
    ]);
    expect(Math.hypot(...n)).toBeCloseTo(1, 9);
    expect(n[2]).toBeGreaterThan(0.9);
  });

  it("returns a finite direction for a degenerate face", () => {
    // A NaN normal turns an entire mesh black in one draw call, which reads as
    // a shading bug anywhere but where it is.
    const n = faceNormal([
      { x: 1, y: 1, z: 1 },
      { x: 1, y: 1, z: 1 },
      { x: 1, y: 1, z: 1 },
    ]);
    expect(n.every(Number.isFinite)).toBe(true);
  });
});

const mean = (pts: readonly { x: number; y: number; z: number }[]) => ({
  x: pts.reduce((a, q) => a + q.x, 0) / pts.length,
  y: pts.reduce((a, q) => a + q.y, 0) / pts.length,
  z: pts.reduce((a, q) => a + q.z, 0) / pts.length,
});

/**
 * Every face's outward normal must point AWAY from a point inside the body.
 *
 * The reference point is the mean of the body's own vertices, which is not a
 * guess: the mean of a point set is a strictly positive convex combination of
 * it, so for a CONVEX body — one that is the hull of its vertices — it lies
 * strictly inside. A hardcoded "centre" would be wrong for a cone and a wedge,
 * whose centroids are nowhere near half their height.
 *
 * A torus is excluded because it is not convex, and the claim would be false for
 * the inner half of its tube. Its winding is covered by the signed-volume test
 * in `solid.test.ts`, which needs no interior point at all.
 */
function expectOutward(p: Parameters<typeof solidFaces>[3]): void {
  const faces = solidFaces(pt(0, 0), 0, 0, p, 0.2);
  const inside = mean(faces.flat());
  for (const f of faces) {
    const n = faceNormal(f);
    const mid = mean(f);
    const dot =
      n[0] * (mid.x - inside.x) + n[1] * (mid.y - inside.y) + n[2] * (mid.z - inside.z);
    expect(dot).toBeGreaterThan(0);
  }
}

describe("a solid's normals point OUT of the body", () => {
  it("agrees with the winding invariant, face by face", () => {
    // The signed-volume test proves the WINDING; this proves the normal derived
    // from it agrees, which is what the renderer actually consumes. A body whose
    // normals point inward shades as a hole.
    expectOutward({ kind: "box", length: 10, width: 6, height: 4 });
    expectOutward({ kind: "cylinder", radius: 5, height: 8 });
    expectOutward({ kind: "cone", radius: 5, topRadius: 0, height: 8 });
    expectOutward({ kind: "cone", radius: 5, topRadius: 2, height: 8 });
    expectOutward({ kind: "pyramid", sides: 5, radius: 5, topRadius: 2, height: 8 });
    expectOutward({ kind: "wedge", length: 10, width: 6, height: 4 });
    expectOutward({ kind: "sphere", radius: 5 });
  });

  it("makes a NEGATIVE height no exception", () => {
    // A negative height mirrors the solid through its base and inverts every
    // normal. In a wireframe that is invisible; in a shaded view it is a body
    // lit from the inside out.
    expectOutward({ kind: "box", length: 10, width: 6, height: -4 });
    expectOutward({ kind: "cone", radius: 5, topRadius: 2, height: -8 });
    expectOutward({ kind: "wedge", length: 10, width: 6, height: -4 });
  });
});

describe("buildFaces", () => {
  it("puts a solid in `solids` and a thickened entity in `surfaces`", () => {
    // §16.8's distinction, kept in the geometry rather than asserted in prose:
    // a body's back faces may be culled, a surface's may not.
    const m = buildFaces([solid(), walls(3)], opts);
    expect(m.solids.triangleCount).toBe(12); // six quads, two triangles each
    expect(m.surfaces.triangleCount).toBe(8); // four wall panels
  });

  it("gives a thickened closed polyline WALLS, never a lid", () => {
    // A closed polyline with thickness looks like a box in a shaded view and is
    // not one (§16.8). Capping it would make it the thing the spec is explicit
    // it is not — and four panels is exactly four panels.
    const m = buildFaces([walls(3)], opts);
    expect(m.surfaces.triangleCount).toBe(8);
    // Every vertex sits at one of the two heights: no cap geometry anywhere.
    const zs = new Set<number>();
    for (let i = 2; i < m.surfaces.positions.length; i += 3) zs.add(m.surfaces.positions[i]);
    expect([...zs].sort((a, b) => a - b)).toEqual([0, 3]);
  });

  it("ignores an entity with no thickness and no body", () => {
    const m = buildFaces([line(), walls(0)], opts);
    expect(m.solids.triangleCount).toBe(0);
    expect(m.surfaces.triangleCount).toBe(0);
    expect(m.solids.bounds).toBeNull();
  });

  it("stacks faces on the entity's ELEVATION", () => {
    const m = buildFaces([solid({ elevation: 60 })], opts);
    const zs: number[] = [];
    for (let i = 2; i < m.solids.positions.length; i += 3) zs.push(m.solids.positions[i]);
    expect(Math.min(...zs)).toBe(60);
    expect(Math.max(...zs)).toBe(64);
  });

  it("emits one normal and one colour per vertex, parallel to the positions", () => {
    // A short normals array does not fail — it silently shades part of the mesh
    // with whatever the previous buffer held.
    const m = buildFaces([solid(), walls(3)], opts);
    for (const mesh of [m.solids, m.surfaces]) {
      expect(mesh.normals.length).toBe(mesh.positions.length);
      expect(mesh.colors.length).toBe(mesh.positions.length);
      expect(mesh.positions.length).toBe(mesh.triangleCount * 9);
    }
  });

  it("smooth-shades curved solids while keeping caps and boxes flat", () => {
    const sphereMesh = buildFaces([solid({ primitive: { kind: "sphere", radius: 5 } })], opts).solids;
    let sphereHasSmoothTri = false;
    for (let t = 0; t < sphereMesh.triangleCount; t++) {
      const o = t * 9;
      const n0 = [sphereMesh.normals[o], sphereMesh.normals[o + 1], sphereMesh.normals[o + 2]];
      const n1 = [sphereMesh.normals[o + 3], sphereMesh.normals[o + 4], sphereMesh.normals[o + 5]];
      const n2 = [sphereMesh.normals[o + 6], sphereMesh.normals[o + 7], sphereMesh.normals[o + 8]];
      for (let v = 0; v < 3; v++) {
        const vo = o + v * 3;
        const px = sphereMesh.positions[vo];
        const py = sphereMesh.positions[vo + 1];
        const pz = sphereMesh.positions[vo + 2];
        const nx = sphereMesh.normals[vo];
        const ny = sphereMesh.normals[vo + 1];
        const nz = sphereMesh.normals[vo + 2];
        expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 5);
        expect(nx * px + ny * py + nz * pz).toBeGreaterThan(0);
      }
      if (
        Math.abs(n0[0] - n1[0]) > 1e-3 ||
        Math.abs(n0[1] - n1[1]) > 1e-3 ||
        Math.abs(n0[2] - n1[2]) > 1e-3 ||
        Math.abs(n0[0] - n2[0]) > 1e-3 ||
        Math.abs(n0[1] - n2[1]) > 1e-3 ||
        Math.abs(n0[2] - n2[2]) > 1e-3
      ) {
        sphereHasSmoothTri = true;
      }
    }
    expect(sphereHasSmoothTri).toBe(true);

    const cylMesh = buildFaces([solid({ primitive: { kind: "cylinder", radius: 5, height: 8 } })], opts).solids;
    let cylHasFlatTop = false;
    let cylHasFlatBottom = false;
    let cylHasSmoothSide = false;
    for (let t = 0; t < cylMesh.triangleCount; t++) {
      const o = t * 9;
      const z0 = cylMesh.positions[o + 2];
      const z1 = cylMesh.positions[o + 5];
      const z2 = cylMesh.positions[o + 8];
      const n0z = cylMesh.normals[o + 2];
      const n1z = cylMesh.normals[o + 5];
      const n2z = cylMesh.normals[o + 8];
      if (Math.abs(z0 - 8) < 1e-5 && Math.abs(z1 - 8) < 1e-5 && Math.abs(z2 - 8) < 1e-5) {
        expect(n0z).toBeCloseTo(1, 5);
        expect(n1z).toBeCloseTo(1, 5);
        expect(n2z).toBeCloseTo(1, 5);
        cylHasFlatTop = true;
      } else if (Math.abs(z0) < 1e-5 && Math.abs(z1) < 1e-5 && Math.abs(z2) < 1e-5) {
        expect(n0z).toBeCloseTo(-1, 5);
        expect(n1z).toBeCloseTo(-1, 5);
        expect(n2z).toBeCloseTo(-1, 5);
        cylHasFlatBottom = true;
      } else if (
        Math.abs(cylMesh.normals[o] - cylMesh.normals[o + 3]) > 1e-3 ||
        Math.abs(cylMesh.normals[o + 1] - cylMesh.normals[o + 4]) > 1e-3 ||
        Math.abs(cylMesh.normals[o] - cylMesh.normals[o + 6]) > 1e-3 ||
        Math.abs(cylMesh.normals[o + 1] - cylMesh.normals[o + 7]) > 1e-3
      ) {
        cylHasSmoothSide = true;
      }
    }
    expect(cylHasFlatTop).toBe(true);
    expect(cylHasFlatBottom).toBe(true);
    expect(cylHasSmoothSide).toBe(true);

    const boxMesh = buildFaces([solid()], opts).solids;
    for (let t = 0; t < boxMesh.triangleCount; t++) {
      const o = t * 9;
      expect(boxMesh.normals[o]).toBeCloseTo(boxMesh.normals[o + 3], 6);
      expect(boxMesh.normals[o + 1]).toBeCloseTo(boxMesh.normals[o + 4], 6);
      expect(boxMesh.normals[o + 2]).toBeCloseTo(boxMesh.normals[o + 5], 6);
      expect(boxMesh.normals[o]).toBeCloseTo(boxMesh.normals[o + 6], 6);
      expect(boxMesh.normals[o + 1]).toBeCloseTo(boxMesh.normals[o + 7], 6);
      expect(boxMesh.normals[o + 2]).toBeCloseTo(boxMesh.normals[o + 8], 6);
    }
  });

  it("emits finite unit normals on tilted negative-height curved solids", () => {
    const tiltedCone = buildFaces(
      [
        solid({
          primitive: { kind: "cone", radius: 5, topRadius: 1, height: -8 },
          normal: { x: 0, y: 0.3, z: Math.sqrt(1 - 0.09) },
        }),
      ],
      opts,
    ).solids;
    expect(tiltedCone.normals.length).toBe(tiltedCone.positions.length);
    expect(tiltedCone.triangleCount).toBeGreaterThan(0);
    for (let i = 0; i < tiltedCone.normals.length; i += 3) {
      const nx = tiltedCone.normals[i];
      const ny = tiltedCone.normals[i + 1];
      const nz = tiltedCone.normals[i + 2];
      expect(Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)).toBe(true);
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 5);
    }
  });
});

describe("hasFaces — which entities keep their edges when shading", () => {
  it("is true for a solid and for a thickened entity", () => {
    expect(hasFaces(solid())).toBe(true);
    expect(hasFaces(walls(3))).toBe(true);
  });

  it("is FALSE for a line, so a shaded view still contains its linework", () => {
    // The failure this prevents is total: suppressing every entity's edges in
    // Shaded deletes a 2D drawing's lines and arcs from the 3D pane, and none of
    // §16.7's rows say that.
    expect(hasFaces(line())).toBe(false);
    expect(hasFaces(walls(0))).toBe(false);
  });
});

describe("unionBounds3", () => {
  it("covers both, and tolerates either being absent", () => {
    const a = { minX: 0, minY: 0, minZ: 0, maxX: 1, maxY: 1, maxZ: 1 };
    const b = { minX: -5, minY: 2, minZ: 0, maxX: 0, maxY: 3, maxZ: 9 };
    expect(unionBounds3(a, b)).toEqual({
      minX: -5,
      minY: 0,
      minZ: 0,
      maxX: 1,
      maxY: 3,
      maxZ: 9,
    });
    expect(unionBounds3(null, b)).toEqual(b);
    expect(unionBounds3(a, null)).toEqual(a);
    expect(unionBounds3(null, null)).toBeNull();
  });
});

describe("visual styles (spec.md §16.7)", () => {
  it("offers exactly the five styles the spec names", () => {
    expect(VISUAL_STYLES.map((s) => VISUAL_STYLE_LABELS[s])).toEqual([
      "Wireframe",
      "Hidden",
      "Shaded",
      "Shaded with Edges",
      "X-Ray",
    ]);
  });

  it("defaults to Wireframe, which is what the 2D pane shows", () => {
    expect(DEFAULT_VISUAL_STYLE).toBe("wireframe");
    expect(VISUAL_STYLE_TRAITS.wireframe).toEqual({
      edges: true,
      faces: "none",
      translucent: false,
    });
  });

  it("makes Hidden edges-plus-occluding-faces, not shading", () => {
    // The row that is easiest to get wrong: Hidden is wireframe with occluded
    // edges removed, so its faces are there to write DEPTH and are never seen.
    // Shading them would make it Shaded with Edges under another name.
    expect(VISUAL_STYLE_TRAITS.hidden).toEqual({
      edges: true,
      faces: "occlude",
      translucent: false,
    });
  });

  it("drops edges for Shaded and keeps them for Shaded with Edges", () => {
    expect(VISUAL_STYLE_TRAITS.shaded.edges).toBe(false);
    expect(VISUAL_STYLE_TRAITS.shadedEdges.edges).toBe(true);
    expect(VISUAL_STYLE_TRAITS.shaded.faces).toBe("shade");
    expect(VISUAL_STYLE_TRAITS.shadedEdges.faces).toBe("shade");
  });

  it("makes X-Ray the only translucent one, and it keeps its edges", () => {
    const translucent = VISUAL_STYLES.filter((s) => VISUAL_STYLE_TRAITS[s].translucent);
    expect(translucent).toEqual(["xray"]);
    expect(VISUAL_STYLE_TRAITS.xray.edges).toBe(true);
  });

  it("shades in every style but Wireframe and Hidden", () => {
    const shading = VISUAL_STYLES.filter((s) => VISUAL_STYLE_TRAITS[s].faces === "shade");
    expect(shading).toEqual(["shaded", "shadedEdges", "xray"]);
  });

  it("parses a key, a label, and a label with the spaces taken out", () => {
    expect(parseVisualStyle("hidden")).toBe("hidden");
    expect(parseVisualStyle("  X-Ray ")).toBe("xray");
    expect(parseVisualStyle("Shaded with Edges")).toBe("shadedEdges");
    expect(parseVisualStyle("shadedwithedges")).toBe("shadedEdges");
    expect(parseVisualStyle("shadedEdges")).toBe("shadedEdges");
  });

  it("returns null for nonsense rather than a plausible guess", () => {
    expect(parseVisualStyle("")).toBeNull();
    expect(parseVisualStyle("realistic")).toBeNull();
    // The `in`-operator trap `views.ts` already documents: a prototype key must
    // not resolve to a style.
    expect(parseVisualStyle("constructor")).toBeNull();
    expect(parseVisualStyle("toString")).toBeNull();
  });
});
