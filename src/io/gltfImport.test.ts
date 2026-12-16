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

  it("refuses malformed inputs cleanly", () => {
    expect(readGltf(new TextEncoder().encode("not json"))).toEqual({ ok: false, refusal: "notGltf" });
    const badVer = JSON.stringify({ asset: { version: "1.0" } });
    expect(readGltf(new TextEncoder().encode(badVer))).toEqual({ ok: false, refusal: "unsupportedVersion" });
  });
});
