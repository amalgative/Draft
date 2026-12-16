import { describe, expect, it } from "vitest";
import { newSystemDefinition, type SystemDefinition } from "./systemDefinition";
import {
  activeRefPlaneId,
  addReferencePlane,
  createFaceAlignedPlane,
  defaultOriginPlanes,
  onActiveRefPlaneChange,
  referencePlanesOf,
  removeReferencePlane,
  resolveReferencePlanes,
  setActiveRefPlaneId,
} from "./referencePlanes";
import { unconsumedParameters } from "./systemParameters";

function sysWithParam(): SystemDefinition {
  const base = newSystemDefinition({ id: "s1", name: "Cabinet", category: "Casework" });
  return {
    ...base,
    parameters: [
      { id: "p-h", name: "TopOffset", kind: "length", scope: "instance", default: 750, value: 900 },
    ],
  };
}

describe("3D reference planes", () => {
  it("creates orthogonal origin datum planes and adds/removes cleanly", () => {
    let i = 0;
    const origins = defaultOriginPlanes(() => `rp-${++i}`);
    expect(origins.map((p) => p.name)).toEqual(["XY", "XZ", "YZ"]);
    expect(origins.map((p) => p.normal)).toEqual([
      { x: 0, y: 0, z: 1 },
      { x: 0, y: 1, z: 0 },
      { x: 1, y: 0, z: 0 },
    ]);

    let def = sysWithParam();
    for (const p of origins) def = addReferencePlane(def, p);
    expect(referencePlanesOf(def)).toHaveLength(3);

    def = removeReferencePlane(def, "rp-2");
    expect(referencePlanesOf(def).map((p) => p.name)).toEqual(["XY", "YZ"]);
  });

  it("drives plane origin from bound numeric parameter and counts as a consumer", () => {
    let def = sysWithParam();
    expect(unconsumedParameters(def, { nodes: [], wires: [] }).map((p) => p.id)).toEqual(["p-h"]);

    def = addReferencePlane(def, {
      id: "rp-top",
      name: "Top",
      origin: { x: 0, y: 0, z: 10 },
      normal: { x: 0, y: 0, z: 2 },
      parameterId: "p-h",
      offset: 0,
    });
    const resolved = resolveReferencePlanes(def);
    expect(resolved[0]!.offset).toBe(900);
    expect(resolved[0]!.normal).toEqual({ x: 0, y: 0, z: 1 });
    expect(resolved[0]!.origin).toEqual({ x: 0, y: 0, z: 910 });
    expect(unconsumedParameters(def, { nodes: [], wires: [] })).toEqual([]);
  });

  it("tracks active workplane per drawing and builds face-aligned planes", () => {
    const facePlane = createFaceAlignedPlane(
      { x: 10, y: 20, z: 30 },
      { x: 0, y: 3, z: 4 },
      "SlopedRoof",
      () => "rp-face",
    );
    expect(facePlane.normal.y).toBeCloseTo(0.6);
    expect(facePlane.normal.z).toBeCloseTo(0.8);

    let fired = 0;
    const off = onActiveRefPlaneChange(() => {
      fired++;
    });
    setActiveRefPlaneId("d-ref", "rp-face");
    expect(activeRefPlaneId("d-ref")).toBe("rp-face");
    expect(fired).toBe(1);
    setActiveRefPlaneId("d-ref", null);
    expect(activeRefPlaneId("d-ref")).toBeNull();
    expect(fired).toBe(2);
    off();
  });
});
