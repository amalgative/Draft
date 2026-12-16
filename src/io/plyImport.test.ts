import { describe, expect, it } from "vitest";
import { readPly } from "./plyImport";

function cubeBinaryPly(littleEndian: boolean): Uint8Array {
  const verts = [
    [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
    [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1],
  ];
  const quads = [
    [0, 3, 2, 1], [4, 5, 6, 7],
    [0, 1, 5, 4], [2, 3, 7, 6],
    [1, 2, 6, 5], [3, 0, 4, 7],
  ];
  const fmt = littleEndian ? "binary_little_endian" : "binary_big_endian";
  const header = [
    "ply",
    `format ${fmt} 1.0`,
    "element vertex 8",
    "property float x",
    "property float y",
    "property float z",
    "element face 6",
    "property list uchar int vertex_indices",
    "end_header\n",
  ].join("\n");
  const headBytes = new TextEncoder().encode(header);
  const bodySize = 8 * 12 + 6 * (1 + 4 * 4);
  const out = new Uint8Array(headBytes.length + bodySize);
  out.set(headBytes, 0);
  const dv = new DataView(out.buffer, headBytes.length, bodySize);
  let off = 0;
  for (const [x, y, z] of verts) {
    dv.setFloat32(off, x, littleEndian);
    dv.setFloat32(off + 4, y, littleEndian);
    dv.setFloat32(off + 8, z, littleEndian);
    off += 12;
  }
  for (const q of quads) {
    dv.setUint8(off++, 4);
    for (const idx of q) {
      dv.setInt32(off, idx, littleEndian);
      off += 4;
    }
  }
  return out;
}

describe("readPly", () => {
  it("reads ASCII PLY with quad faces as a closed mesh", () => {
    const ascii = [
      "ply",
      "format ascii 1.0",
      "element vertex 8",
      "property float x",
      "property float y",
      "property float z",
      "element face 6",
      "property list uchar int vertex_indices",
      "end_header",
      "0 0 0",
      "2 0 0",
      "2 2 0",
      "0 2 0",
      "0 0 2",
      "2 0 2",
      "2 2 2",
      "0 2 2",
      "4 0 3 2 1",
      "4 4 5 6 7",
      "4 0 1 5 4",
      "4 2 3 7 6",
      "4 1 2 6 5",
      "4 3 0 4 7",
    ].join("\n");

    const res = readPly(new TextEncoder().encode(ascii));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.bodies).toHaveLength(1);
    expect(res.value.bodies[0]!.triangles).toBe(12);
    expect(res.value.bodies[0]!.closed).toBe(true);
    expect(res.value.report.openEdges).toBe(0);
  });

  it("reads binary little-endian and big-endian PLY files", () => {
    for (const le of [true, false]) {
      const res = readPly(cubeBinaryPly(le));
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      expect(res.value.bodies[0]!.triangles).toBe(12);
      expect(res.value.bodies[0]!.closed).toBe(true);
    }
  });

  it("refuses malformed and non-PLY files", () => {
    expect(readPly(new TextEncoder().encode("not a ply"))).toEqual({ ok: false, refusal: "notPly" });
    const truncated = cubeBinaryPly(true);
    expect(readPly(truncated.subarray(0, truncated.length - 5))).toEqual({ ok: false, refusal: "truncated" });
  });
});
