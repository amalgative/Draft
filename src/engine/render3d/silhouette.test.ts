import { describe, expect, it } from "vitest";
import { buildWireframe, silhouetteOf, worldPathsOf } from "./wireframe";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import { filletSolidMesh } from "../scene/fillet";
import { featureEdges, meshFaces, type SolidPrimitive } from "../scene/solid";
import { GhostBuffer } from "../../commands/ghost";

/**
 * §16.7's Wireframe SILHOUETTE (owner, 2026-09-29): a body with SMOOTH faces is
 * drawn by its outline as seen from the camera.
 *
 * ⚠ The defect it fixes: a filleted solid drew NOTHING in Wireframe — its rounds
 * meet every face tangentially, so no crease edge exists — and the only thing a
 * drafter could see of it was its selection highlight.
 */

const solid = (primitive: SolidPrimitive, id = "S"): SolidEntity => ({
  id,
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: { x: 0, y: 0 },
  rotation: 0,
  primitive,
});

function filleted(): SolidEntity {
  const box = { kind: "box", length: 60, width: 40, height: 30 } as SolidPrimitive;
  const out = filletSolidMesh(box, 6);
  if (!out.ok) throw new Error(`fixture refused: ${out.refusal.key}`);
  const world = meshFaces(out.mesh, { x: 0, y: 0 }, 0, 0);
  return solid({
    kind: "fillet",
    sourceId: "B",
    radius: 6,
    mesh: out.mesh,
    plan: featureEdges(world, { x: 0, y: 0, z: 1 }).map((e) => e.map((p) => ({ x: p.x, y: p.y }))),
  } as SolidPrimitive);
}

const iso = { x: 0.577, y: -0.577, z: 0.577 };
const front = { x: 0, y: -1, z: 0.001 };

describe("silhouetteOf", () => {
  it("⚠⚠ a FILLETED body has no crease edges — the defect — and a silhouette", () => {
    const f = filleted();
    expect(worldPathsOf(f, 0.1)).toEqual([]);
    expect(silhouetteOf(f, 0.1, iso).length).toBeGreaterThan(10);
  });

  it("changes with the view, which is why the pane rebuilds it on orbit", () => {
    const f = filleted();
    const a = silhouetteOf(f, 0.1, iso);
    const b = silhouetteOf(f, 0.1, front);
    expect(b.length).toBeGreaterThan(0);
    expect(JSON.stringify(b)).not.toBe(JSON.stringify(a));
  });

  it("a CYLINDER's silhouette is its two sides, where the facing flips", () => {
    const c = solid({ kind: "cylinder", radius: 5, height: 10 } as SolidPrimitive);
    const s = silhouetteOf(c, 0.05, { x: 1, y: 0, z: 0 });
    expect(s.length).toBeGreaterThan(0);
    for (const [a, b] of s) {
      // Vertical side lines, on the rim, where the side faces turn from +X to −X.
      expect(a.x).toBeCloseTo(b.x, 9);
      expect(a.y).toBeCloseTo(b.y, 9);
      expect(Math.abs(a.x)).toBeLessThan(1);
      expect(Math.abs(Math.abs(a.y) - 5)).toBeLessThan(0.1);
    }
  });

  it("is cached per TOLERANCE as well as per body — a zoom re-facets it", () => {
    const c = solid({ kind: "cylinder", radius: 5, height: 10 } as SolidPrimitive);
    const coarse = silhouetteOf(c, 0.5, { x: 1, y: 0.3, z: 0 });
    const fine = silhouetteOf(c, 0.005, { x: 1, y: 0.3, z: 0 });
    // The side line sits on the facet edge nearest the flip, and a finer
    // tessellation puts that edge somewhere else.
    expect(JSON.stringify(fine)).not.toBe(JSON.stringify(coarse));
  });

  it("a BOX adds nothing: every edge where the facing flips is already a crease", () => {
    const b = solid({ kind: "box", length: 10, width: 6, height: 4 } as SolidPrimitive);
    expect(silhouetteOf(b, 0.1, iso)).toEqual([]);
  });

  it("is built by the ordinary wireframe builder when handed as its paths", () => {
    const f = filleted();
    const wire = buildWireframe([f], {
      tolerance: 0.1,
      colorOf: () => "#ffffff",
      paths: (e) => silhouetteOf(e, 0.1, iso),
    });
    const segments = silhouetteOf(f, 0.1, iso).reduce((n, p) => n + p.length - 1, 0);
    expect(wire.segmentCount).toBe(segments);
    // …and without the override the same body builds nothing: the defect.
    expect(buildWireframe([f], { tolerance: 0.1, colorOf: () => "#ffffff" }).segmentCount).toBe(0);
  });

  it("the live PREVIEW outlines a body with the same function", () => {
    const f = filleted();
    const ghost = new GhostBuffer();
    ghost.body(f);
    expect(ghost.bodies(0.1, iso)).toEqual(silhouetteOf(f, 0.1, iso));
  });
});
