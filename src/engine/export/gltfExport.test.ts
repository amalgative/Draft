import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE } from "../scene/entity";
import { exportGlb } from "./gltfExport";
import { readGltf } from "../../io/gltfImport";

describe("exportGlb", () => {
  it("exports visible solids to binary GLB v2 and round-trips through readGltf", () => {
    const drawing = new Drawing("d", "test");
    drawing.addMany([
      {
        id: "b1",
        type: "solid",
        layerId: drawing.activeLayer,
        ...DEFAULT_APPEARANCE,
        at: { x: 2, y: 4 },
        rotation: 0,
        primitive: { kind: "box", length: 10, width: 6, height: 4 },
      },
    ]);
    const { bytes, report } = exportGlb(drawing);
    expect(report.solids).toBe(1);
    expect(report.triangles).toBe(12);
    expect(new DataView(bytes.buffer).getUint32(0, true)).toBe(0x46546c67);

    const imported = readGltf(bytes);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.value.bodies).toHaveLength(1);
    const body = imported.value.bodies[0]!;
    expect(body.triangles).toBe(12);
    expect(body.closed).toBe(true);

    // Bounding box in CAD Z-up: at (2, 4), box center is (2, 4) with length 10 (X), width 6 (Y), height 4 (Z: [0,4])
    // Exact range: X in [-3, 7], Y in [1, 7], Z in [0, 4]
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < body.mesh.verts.length; i += 3) {
      const x = body.mesh.verts[i], y = body.mesh.verts[i + 1], z = body.mesh.verts[i + 2];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    expect(maxX - minX).toBeCloseTo(10, 5);
    expect(maxY - minY).toBeCloseTo(6, 5);
    expect(maxZ - minZ).toBeCloseTo(4, 5);
    expect(minZ).toBeCloseTo(0, 5);
    expect(maxZ).toBeCloseTo(4, 5);
  });
});
