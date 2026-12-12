import { describe, expect, it } from "vitest";
import { filletSolidMesh } from "../../engine/scene/fillet";
import { solidFootprint, solidFaces, meshFaces, featureEdges } from "../../engine/scene/solid";
import type { SolidPrimitive } from "../../engine/scene/solid";
import type { FilletParams } from "../../engine/scene/solid";
import { scalePrimitive } from "../../engine/scene/solid";

/**
 * ⚠⚠ **§5.14's REGION passed its whole suite and shipped INVISIBLE**, because
 * `entityRenderer.ts` had no exhaustive check and tsc's list was not the work
 * list. A new solid kind is the same shape of change, so this asserts the thing
 * a drafter would notice first: that it has an outline to draw.
 */
const BOX: SolidPrimitive = { kind: "box", length: 40, width: 30, height: 20 } as SolidPrimitive;

function filletedBox(radius = 4): FilletParams {
  const out = filletSolidMesh(BOX, radius);
  if (!out.ok) throw new Error(`fixture refused: ${out.refusal.key}`);
  const at = { x: 0, y: 0 };
  const world = meshFaces(out.mesh, at, 0, 0);
  return {
    kind: "fillet",
    sourceId: "S1",
    radius,
    mesh: out.mesh,
    plan: featureEdges(world, { x: 0, y: 0, z: 1 }).map((e) => e.map((p) => ({ x: p.x, y: p.y }))),
  };
}

describe("§16.13 a filleted solid is a body the rest of Draft can see", () => {
  it("⚠⚠ has a PLAN OUTLINE, so the renderer has something to draw", () => {
    const p = filletedBox();
    // The renderer walks `flatten(e)` rather than dispatching per kind, so a
    // non-empty footprint here is what "visible" means for this entity.
    const plan = solidFootprint({ x: 0, y: 0 }, 0, p);
    expect(plan.length).toBeGreaterThan(0);
    expect(plan.some((loop) => loop.length >= 2)).toBe(true);
  });

  it("⚠ has 3D faces, so the 3D pane and every mesh consumer see a body", () => {
    const p = filletedBox();
    expect(solidFaces({ x: 0, y: 0 }, 0, 0, p).length).toBeGreaterThan(0);
  });

  it("⚠⚠ SCALE scales the radius, not just the mesh", () => {
    // A spread copies every field and is right only when no field is a
    // dimension. Here one is: a body scaled 3x whose record still says 4 would
    // claim a 4 mm round on 12 mm rounds, and the next regenerate would undo the
    // scale on exactly that feature.
    const p = filletedBox(4);
    const s = scalePrimitive(p, 3) as FilletParams;
    expect(s.radius).toBeCloseTo(12, 12);
    // and the mesh moved with it
    const before = Math.max(...p.mesh.verts.map(Math.abs));
    const after = Math.max(...s.mesh.verts.map(Math.abs));
    expect(after / before).toBeCloseTo(3, 9);
  });

  it("⚠ the rounded body is SMALLER than the box it came from", () => {
    // The cheapest possible sanity check that a fillet happened at all: rounding
    // removes material. A no-op that returned the source mesh would pass every
    // structural assertion above and fail this one.
    const out = filletSolidMesh(BOX, 4);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.volume).toBeLessThan(40 * 30 * 20);
    expect(out.volume).toBeGreaterThan(0.9 * 40 * 30 * 20);
  });
});
