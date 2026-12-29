import { describe, expect, it } from "vitest";
import { readGltf } from "./gltfImport";

function encodeBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

describe("readGltf", () => {
  it("reads embedded .gltf JSON, applies node translation, and converts Y-up to Z-up", () => {
    // Unit tetrahedron / triangle with node translation [10, 0, 0]
    const coords = new Float32Array([
      0, 0, 0,
      2, 0, 0,
      0, 3, 0,
    ]);
    const raw = new Uint8Array(coords.buffer);
    const gltf = {
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ name: "Triangle", mesh: 0, translation: [10, 0, 0] }],
      meshes: [{ name: "TriMesh", primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3" }],
      bufferViews: [{ buffer: 0, byteLength: raw.byteLength }],
      buffers: [{ byteLength: raw.byteLength, uri: `data:application/octet-stream;base64,${encodeBase64(raw)}` }],
    };

    const res = readGltf(new TextEncoder().encode(JSON.stringify(gltf)));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.bodies).toHaveLength(1);
    const body = res.value.bodies[0]!;
    expect(body.triangles).toBe(1);
    // Point (2, 3, 0) translated by (10, 0, 0) -> glTF (10, 3, 0) -> CAD (10, 0, 3)
    expect([...body.mesh.verts]).toEqual([10, 0, 0, 12, 0, 0, 10, 0, 3]);
  });

  it("extracts glTF PBR materials, embedded PNG textures, and splits multi-material meshes", () => {
    // 2 triangles sharing a mesh with 2 primitives using distinct materials
    const verts = new Float32Array([
      0, 0, 0,  1, 0, 0,  0, 1, 0,
      2, 0, 0,  3, 0, 0,  2, 1, 0,
    ]);
    // Tiny valid 1x1 PNG bytes
    const pngBytes = new Uint8Array([
      137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1,
      8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120, 156, 99, 0, 1, 0, 0,
      5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
    ]);
    const combined = new Uint8Array(verts.byteLength + pngBytes.byteLength);
    combined.set(new Uint8Array(verts.buffer), 0);
    combined.set(pngBytes, verts.byteLength);

    const gltf = {
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ name: "Asset", mesh: 0 }],
      meshes: [
        {
          name: "MultiMesh",
          primitives: [
            { attributes: { POSITION: 0 }, material: 0 },
            { attributes: { POSITION: 1 }, material: 1 },
          ],
        },
      ],
      materials: [
        {
          name: "PaintedRed",
          pbrMetallicRoughness: {
            baseColorFactor: [0.8, 0.1, 0.1, 1],
            metallicFactor: 0.2,
            roughnessFactor: 0.35,
            baseColorTexture: { index: 0 },
            metallicRoughnessTexture: { index: 0 },
          },
          normalTexture: { index: 0 },
        },
        {
          name: "Chrome",
          pbrMetallicRoughness: {
            baseColorFactor: [0.9, 0.9, 0.9, 1],
            metallicFactor: 1.0,
            roughnessFactor: 0.1,
          },
        },
      ],
      textures: [{ source: 0 }],
      images: [{ bufferView: 2, mimeType: "image/png" }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 1, componentType: 5126, count: 3, type: "VEC3" },
      ],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 36 },
        { buffer: 0, byteOffset: 36, byteLength: 36 },
        { buffer: 0, byteOffset: verts.byteLength, byteLength: pngBytes.byteLength },
      ],
      buffers: [
        { byteLength: combined.byteLength, uri: `data:application/octet-stream;base64,${encodeBase64(combined)}` },
      ],
    };

    const res = readGltf(new TextEncoder().encode(JSON.stringify(gltf)));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.bodies).toHaveLength(2);
    expect(res.value.materials).toHaveLength(2);
    const matA = res.value.materials![0]!;
    const matB = res.value.materials![1]!;
    expect(matA.name).toBe("PaintedRed");
    expect(matA.source).toBe("gltf");
    expect(matA.pbr?.roughness).toBeCloseTo(0.35, 2);
    expect(matA.textures.some((tx) => tx.slot === "diffuse" && tx.path.startsWith("data:image/png;base64,"))).toBe(true);
    expect(matA.textures.some((tx) => tx.slot === "bump")).toBe(true);
    expect(matA.textures.some((tx) => tx.slot === "pbrRoughness")).toBe(true);
    expect(matA.textures.some((tx) => tx.slot === "pbrMetallic")).toBe(true);
    expect(matB.name).toBe("Chrome");
    expect(matB.pbr?.metallic).toBeCloseTo(1.0, 2);
    expect(res.value.bodies[0]!.materialId).toBe(matA.id);
    expect(res.value.bodies[1]!.materialId).toBe(matB.id);
  });

  it("refuses malformed inputs cleanly", () => {
    expect(readGltf(new TextEncoder().encode("not json"))).toEqual({ ok: false, refusal: "notGltf" });
    const badVer = JSON.stringify({ asset: { version: "1.0" } });
    expect(readGltf(new TextEncoder().encode(badVer))).toEqual({ ok: false, refusal: "unsupportedVersion" });
  });
});
