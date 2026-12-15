import { describe, expect, it } from "vitest";
import {
  refusesVolume,
  surfaceBounds,
  surfaceDistance,
  surfacePlan,
  type SurfaceFace,
} from "./surface";
import { entityBounds, hitTest, gripPoints, DEFAULT_APPEARANCE, type Entity } from "./entity";
import { displayFields, editableFields } from "./properties";
import { rotateEntity, scaleEntity, translateEntity } from "../geometry/transform";
import { defaultNurbsTol, makeNurbsSurfaceEntity, surfExtrude } from "../nurbs/surfaceOps";
import { trimNurbsSurface } from "../nurbs/brepOps";
import { nurbsCurve, v3 } from "@amalgative/geometry-kernel";

/**
 * ⚠⚠ **A SURFACE IS NOT A LESSER SOLID; IT IS A DIFFERENT THING.**
 *
 * BOTH were ruled on 2026-09-07 — a solid's faces keep the exact surfaces they
 * lie on, **and** this standalone kind exists. The reason is the geometry
 * kernel's own, about `SHELL_BASED_SURFACE_MODEL`:
 *
 * > *"An open shell is not a lesser solid; it is a different thing. It has no
 * > inside, so it has no volume, and asking either question of it gets a
 * > meaningless answer rather than a bad one."*
 *
 * ⚠ **So this file's job is mostly to pin what a surface REFUSES.** The
 * geometry is the easy half; the hard half is that nothing may quietly answer a
 * question a sheet body cannot have.
 */

const square = (): SurfaceFace => ({
  faceId: 1,
  surface: { kind: "plane" },
  mesh: { verts: [0, 0, 0, 4, 0, 0, 4, 3, 0, 0, 3, 0], tris: [0, 1, 2, 0, 2, 3] },
  rings: [[
    { x: 0, y: 0, z: 0 },
    { x: 4, y: 0, z: 0 },
    { x: 4, y: 3, z: 0 },
    { x: 0, y: 3, z: 0 },
  ]],
  worstDeviation: 0,
  boundaryLimited: false,
});

/** A face with a hole in it — the case a one-ring-per-face shape loses. */
const withHole = (): SurfaceFace => ({
  ...square(),
  faceId: 2,
  rings: [
    square().rings[0],
    [
      { x: 1, y: 1, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 2, y: 2, z: 0 },
      { x: 1, y: 2, z: 0 },
    ],
  ],
});

const entity = (faces: SurfaceFace[] = [square()]): Entity =>
  ({
    id: "s1",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    type: "surface",
    at: { x: 0, y: 0 },
    rotation: 0,
    file: "part.step",
    name: "part",
    faces,
  }) as Entity;

describe("⚠⚠ a surface has no volume, and nothing may answer as if it did", () => {
  it("refuses the question rather than answering zero", () => {
    /**
     * ⚠⚠ **Zero is an ANSWER, and it is the answer for an empty solid.** A
     * caller taking zero would treat a sheet body as a degenerate solid rather
     * than as a different kind of object — which is exactly what the "both"
     * ruling exists to prevent. **The predicate is what lets MASSPROP and the
     * properties panel say "not applicable" instead of failing or lying.**
     */
    expect(refusesVolume({ type: "surface" })).toBe(true);
    expect(refusesVolume({ type: "solid" })).toBe(false);
    expect(refusesVolume({ type: "region" })).toBe(false);
  });

  it("⚠⚠ offers no VOLUME row, and no AREA row either", () => {
    /**
     * ⚠ The negative that matters, and it must ask the properties rather than
     * something adjacent — **my first version of this called `gripPoints` and
     * asserted about grips while claiming to be about properties.** A test whose
     * name and subject disagree passes for the wrong reason forever.
     */
    const labels = displayFields(entity()).map((f) => f.label.toLowerCase());
    expect(labels.some((l) => l.includes("volume")), "a surface offered a volume").toBe(false);
    expect(labels.some((l) => l.includes("area")), "a surface offered an area").toBe(false);
    // ⚠ Non-vacuity: it must offer SOMETHING, or "no volume row" is satisfied by
    // a panel that renders nothing at all.
    expect(labels.length, "no properties at all — the check above proves nothing").toBeGreaterThan(0);
    expect(labels).toContain("faces");
  });

  it("exposes read-only NURBS surface degree, CV grid, and trimmed status without editable geometry or area/volume", () => {
    const tol = defaultNurbsTol();
    const prof = nurbsCurve({ degree: 1, controls: [v3(0, 0, 0), v3(10, 0, 0)], knots: [0, 0, 1, 1] }, tol);
    if (!prof.ok) throw new Error(prof.refusal.key);
    const s = surfExtrude(prof.value, v3(0, 8, 0), tol);
    if (!s.ok) throw new Error(s.reason);
    const ent = makeNurbsSurfaceEntity("sNurbs", [s.value], "Sheet", "0", tol);
    if (!ent.ok) throw new Error(ent.reason);

    const shown = displayFields(ent.value);
    const byLabel = new Map(shown.map((f) => [f.label, f]));
    expect(byLabel.get("Faces")?.kind).toBe("reading");
    expect((byLabel.get("Faces") as Extract<typeof shown[number], { kind: "reading" }>).get(ent.value)).toBe("1");
    expect((byLabel.get("Degree (U, V)") as Extract<typeof shown[number], { kind: "reading" }>).get(ent.value)).toBe("1, 1");
    expect((byLabel.get("Control grid") as Extract<typeof shown[number], { kind: "reading" }>).get(ent.value)).toBe("2 × 2");
    expect((byLabel.get("Trimmed") as Extract<typeof shown[number], { kind: "reading" }>).get(ent.value)).toBe("No");
    expect(editableFields(ent.value).map((f) => f.label)).toEqual(["X", "Y"]);

    const cutProf = nurbsCurve({ degree: 1, controls: [v3(4, -1, -2), v3(4, 9, -2)], knots: [0, 0, 1, 1] }, tol);
    if (!cutProf.ok) throw new Error(cutProf.refusal.key);
    const cutSurf = surfExtrude(cutProf.value, v3(0, 0, 4), tol);
    if (!cutSurf.ok) throw new Error(cutSurf.reason);
    const cutEnt = makeNurbsSurfaceEntity("cutNurbs", [cutSurf.value], "Cut", "0", tol);
    if (!cutEnt.ok) throw new Error(cutEnt.reason);
    const trimmed = trimNurbsSurface(ent.value, cutEnt.value, 0, "trimmedNurbs", "0", tol);
    if (!trimmed.ok) throw new Error(trimmed.reason);

    const shownTrimmed = displayFields(trimmed.value);
    const trimmedField = shownTrimmed.find((f) => f.label === "Trimmed");
    expect(trimmedField?.kind).toBe("reading");
    if (trimmedField?.kind === "reading") {
      expect(trimmedField.get(trimmed.value)).toBe("Yes");
    }
    const labels = shownTrimmed.map((f) => f.label.toLowerCase());
    expect(labels.some((l) => l.includes("volume"))).toBe(false);
    expect(labels.some((l) => l.includes("area"))).toBe(false);
  });

  it("its single grip is its placement", () => {
    expect(gripPoints(entity())).toEqual([{ x: 0, y: 0 }]);
  });
});

describe("the plan outline comes from the RINGS", () => {
  it("⚠⚠ keeps a face's inner rings — every hole in the part", () => {
    /**
     * ⚠ Measured on `nist-ftc-06-inch.stp`: **144 faces carry 221 rings, 77 of
     * them inner.** A shape assuming one ring per face loses every hole, and
     * loses them SILENTLY, because a face with only its outer ring is a
     * perfectly good face.
     */
    expect(surfacePlan({ at: { x: 0, y: 0 }, rotation: 0, faces: [withHole()] })).toHaveLength(2);
    expect(surfacePlan({ at: { x: 0, y: 0 }, rotation: 0, faces: [square(), withHole()] })).toHaveLength(3);
  });

  it("bounds the plan, and has NO extent when there is nothing to bound", () => {
    expect(surfaceBounds({ at: { x: 0, y: 0 }, rotation: 0, faces: [square()] })).toEqual({
      minX: 0,
      minY: 0,
      maxX: 4,
      maxY: 3,
    });
    // ⚠ null rather than a zero box at the origin, which would put an empty
    // surface in every box query near 0,0.
    expect(surfaceBounds({ at: { x: 0, y: 0 }, rotation: 0, faces: [] })).toBeNull();
  });

  it("⚠ picks by its OUTLINE, not by its area", () => {
    // As a circle picks by its perimeter rather than its disc. A surface that
    // swallowed every click inside its extent would make anything drawn within
    // it unselectable.
    expect(surfaceDistance({ x: 0, y: 0 }, { at: { x: 0, y: 0 }, rotation: 0, faces: [square()] })).toBeCloseTo(0, 12);
    expect(surfaceDistance({ x: 2, y: 1.5 }, { at: { x: 0, y: 0 }, rotation: 0, faces: [square()] })).toBeGreaterThan(1);
    expect(hitTest(entity(), { x: 2, y: 1.5 }, 0.1)).toBe(false);
    expect(hitTest(entity(), { x: 2, y: 0 }, 0.1)).toBe(true);
  });

  it("bounds through the entity door too, so the R-tree agrees with the renderer", () => {
    expect(entityBounds(entity())).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 3 });
  });
});

describe("⚠⚠ transforms move the PLACEMENT and never the faces", () => {
  const faceOf = (e: Entity): SurfaceFace => (e as unknown as { faces: SurfaceFace[] }).faces[0];

  it("moving leaves the stored geometry byte-identical", () => {
    /**
     * ⚠⚠ **The faces are the FILE'S numbers.** A translation that rewrote 11,236
     * stored coordinates would lose them to rounding, one move at a time, and
     * nothing would report it. The placement carries the movement instead.
     */
    const before = entity();
    const after = translateEntity(before, 10, -5);
    expect((after as unknown as { at: { x: number } }).at.x).toBe(10);
    expect(faceOf(after).mesh.verts).toEqual(faceOf(before).mesh.verts);
    expect(faceOf(after).rings).toEqual(faceOf(before).rings);
    // ⚠ And the plan MOVES even though the faces did not, which is the whole
    // point of holding the two separately.
    expect(surfaceBounds({ at: { x: 10, y: -5 }, rotation: 0, faces: [square()] })).toEqual({
      minX: 10,
      minY: -5,
      maxX: 14,
      maxY: -2,
    });
  });

  it("rotating turns the bearing, not the stored points", () => {
    const after = rotateEntity(entity(), { x: 0, y: 0 }, Math.PI / 2);
    expect((after as unknown as { rotation: number }).rotation).toBeCloseTo(Math.PI / 2, 12);
    expect(faceOf(after).mesh.verts).toEqual(faceOf(entity()).mesh.verts);
  });

  it("⚠⚠ SCALING moves it and does NOT resize it — a refusal in disguise", () => {
    /**
     * ⚠ A surface's faces are the file's exact geometry: a cylinder of a stated
     * radius. **Scaling the triangles would make the stored radius disagree with
     * the stored mesh** — a drawing that lies about itself. Moving the whole
     * thing is honest; resizing it needs a decision nobody has made.
     *
     * ⚠⚠ Pinned as a TEST rather than left as a comment, because "the geometry
     * did not change" is invisible on screen when the placement did.
     */
    const after = scaleEntity(entity(), { x: 0, y: 0 }, 3);
    expect(faceOf(after).mesh.verts, "the faces were scaled").toEqual(faceOf(entity()).mesh.verts);
    expect(surfaceBounds({ at: { x: 0, y: 0 }, rotation: 0, faces: [faceOf(after)] })).toEqual({
      minX: 0,
      minY: 0,
      maxX: 4,
      maxY: 3,
    });
  });
});
