import { describe, expect, it } from "vitest";
import { DXF_SKIP_CAUSES, dxfHoldsModels, importDxf } from "./dxfImport";
import { joinFaces, polyfaceMesh, polygonMesh, subdMesh } from "./dxfMesh";
import { signedVolume } from "./threeDmBrep";
import type { Entity, SolidEntity } from "../engine/scene/entity";
import type { ImportedParams } from "../engine/scene/solid";

/**
 * ⛔ The mesh readers' edges — damage, degeneracy, closing flags, and where a
 * run of 3DFACEs starts and stops. The shapes a real writer produces are held
 * by `dxfMeshEzdxf.test.ts`; these are the cases no writer produces on purpose.
 */

const dxf = (...pairs: (string | number)[]) => pairs.join("\n") + "\n";
const run = (text: string) => {
  let n = 0;
  return importDxf(text, () => `e${n++}`);
};
const solids = (es: readonly Entity[]) => es.filter((e): e is SolidEntity => e.type === "solid");
const mesh = (s: SolidEntity) => (s.primitive as ImportedParams).mesh;

/** A 3DFACE triangle, as a pair list: corner 4 repeats corner 3. */
const face = (a: number[], b: number[], c: number[], extra: (string | number)[] = []) => [
  0, "3DFACE", 8, "F", ...extra,
  10, a[0]!, 20, a[1]!, 30, a[2]!, 11, b[0]!, 21, b[1]!, 31, b[2]!,
  12, c[0]!, 22, c[1]!, 32, c[2]!, 13, c[0]!, 23, c[1]!, 33, c[2]!,
];
/** The four faces of a tetrahedron on (0,0,0) (1,0,0) (0,1,0) (0,0,1), wound outward. */
const tet = (dx = 0, extra: (string | number)[] = []) => {
  const p = [[dx, 0, 0], [dx + 1, 0, 0], [dx, 1, 0], [dx, 0, 1]];
  return [
    ...face(p[0]!, p[2]!, p[1]!, extra),
    ...face(p[0]!, p[1]!, p[3]!, extra),
    ...face(p[0]!, p[3]!, p[2]!, extra),
    ...face(p[1]!, p[2]!, p[3]!, extra),
  ];
};

describe("⛔ the pure readers", () => {
  it("polyface: a face naming a vertex the mesh lacks refuses the WHOLE mesh", () => {
    const at = [0, 0, 0] as const;
    const ok = polyfaceMesh([
      { at: [0, 0, 0], flags: 192, indices: [] },
      { at: [1, 0, 0], flags: 192, indices: [] },
      { at: [0, 1, 0], flags: 192, indices: [] },
      { at, flags: 128, indices: [1, 2, 3] },
    ]);
    expect(ok.ok).toBe(true);
    const bad = polyfaceMesh([
      { at: [0, 0, 0], flags: 192, indices: [] },
      { at: [1, 0, 0], flags: 192, indices: [] },
      { at: [0, 1, 0], flags: 192, indices: [] },
      { at, flags: 128, indices: [1, 2, 3] },
      { at, flags: 128, indices: [1, 2, 4] },
    ]);
    expect(bad).toEqual({ ok: false, refusal: "badFace" });
  });

  it("polyface: a NEGATIVE index is an invisible edge, not a different vertex", () => {
    const r = polyfaceMesh([
      { at: [0, 0, 0], flags: 192, indices: [] },
      { at: [1, 0, 0], flags: 192, indices: [] },
      { at: [1, 1, 0], flags: 192, indices: [] },
      { at: [0, 1, 0], flags: 192, indices: [] },
      { at: [0, 0, 0], flags: 128, indices: [1, 2, -3, 4] },
    ]);
    expect(r.ok && r.hiddenEdges).toBe(true);
    expect(r.ok && r.mesh.tris).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it("polyface: a zero index ends the face — a triangle written in four slots", () => {
    const r = polyfaceMesh([
      { at: [0, 0, 0], flags: 192, indices: [] },
      { at: [1, 0, 0], flags: 192, indices: [] },
      { at: [0, 1, 0], flags: 192, indices: [] },
      { at: [0, 0, 0], flags: 128, indices: [1, 2, 3, 0] },
    ]);
    expect(r.ok && r.mesh.tris).toEqual([0, 1, 2]);
  });

  it("polygon mesh: closed in M adds the row back to the first; the count must be M × N", () => {
    const pts = [[0, 0, 0], [0, 1, 0], [1, 0, 0], [1, 1, 0], [2, 0, 1], [2, 1, 1]] as [number, number, number][];
    const open = polygonMesh(3, 2, false, false, pts);
    const closed = polygonMesh(3, 2, true, false, pts);
    expect(open.ok && open.mesh.tris.length / 3).toBe(4);
    expect(closed.ok && closed.mesh.tris.length / 3).toBe(6);
    expect(polygonMesh(3, 3, false, false, pts)).toEqual({ ok: false, refusal: "badFace" });
  });

  it("MESH: a face list running past its size, or an index past the vertices, is damage", () => {
    const base = [
      { code: 91, value: "0" }, { code: 92, value: "3" },
      { code: 10, value: "0" }, { code: 20, value: "0" }, { code: 30, value: "0" },
      { code: 10, value: "1" }, { code: 20, value: "0" }, { code: 30, value: "0" },
      { code: 10, value: "0" }, { code: 20, value: "1" }, { code: 30, value: "0" },
      { code: 93, value: "4" },
    ];
    const good = subdMesh([...base, ...[3, 0, 1, 2].map((v) => ({ code: 90, value: String(v) }))]);
    expect(good.ok && good.mesh.tris).toEqual([0, 1, 2]);
    const past = subdMesh([...base, ...[3, 0, 1, 3].map((v) => ({ code: 90, value: String(v) }))]);
    // ⚠ DAMAGE, not "nothing to draw" — mutation-found: without the range check
    // the missing vertex read as NaN, the triangle dropped as zero-area, and the
    // mesh was refused for the wrong reason.
    expect(past).toMatchObject({ ok: false, refusal: "badFace" });
    const overrun = subdMesh([...base, ...[4, 0, 1, 2].map((v) => ({ code: 90, value: String(v) }))]);
    expect(overrun.ok).toBe(false);
  });

  it("joinFaces: faces meeting at a corner are one piece; faces apart are two", () => {
    const a: [number, number, number][] = [[0, 0, 0], [1, 0, 0], [0, 1, 0]];
    const b: [number, number, number][] = [[1, 0, 0], [2, 0, 0], [1, 1, 0]];
    const c: [number, number, number][] = [[9, 0, 0], [10, 0, 0], [9, 1, 0]];
    const pieces = joinFaces([a, b, c], [false, false, true]);
    expect(pieces.map((p) => p.faces).sort()).toEqual([1, 2]);
    const lone = pieces.find((p) => p.faces === 1)!;
    expect(lone.ok && lone.hiddenEdges).toBe(true);
    // ⚠ The shared corner is ONE vertex, so the joined piece has five, not six.
    const pair = pieces.find((p) => p.faces === 2)!;
    expect(pair.ok && pair.mesh.verts.length / 3).toBe(5);
  });
});

describe("⛔ through the importer", () => {
  it("⛔ a damaged mesh is SKIPPED by cause — never placed in part, never called unsupported", () => {
    const r = run(dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "POLYLINE", 8, "0", 66, 1, 70, 64, 71, 3, 72, 1,
      0, "VERTEX", 8, "0", 10, 0, 20, 0, 30, 0, 70, 192,
      0, "VERTEX", 8, "0", 10, 1, 20, 0, 30, 0, 70, 192,
      0, "VERTEX", 8, "0", 10, 0, 20, 1, 30, 0, 70, 192,
      0, "VERTEX", 8, "0", 10, 0, 20, 0, 30, 0, 70, 128, 71, 1, 72, 2, 73, 9,
      0, "SEQEND",
      0, "ENDSEC", 0, "EOF",
    ));
    expect(r.entities).toHaveLength(0);
    expect([...r.skippedCauses]).toEqual([[DXF_SKIP_CAUSES.meshBadFace, 1]]);
    expect([...r.unsupported]).toEqual([]);
  });

  it("a 3DFACE of no area is skipped as a mesh with nothing to draw", () => {
    const r = run(dxf(0, "SECTION", 2, "ENTITIES", ...face([0, 0, 0], [1, 0, 0], [2, 0, 0]), 0, "ENDSEC", 0, "EOF"));
    expect(r.entities).toHaveLength(0);
    expect([...r.skippedCauses]).toEqual([[DXF_SKIP_CAUSES.meshEmpty, 1]]);
  });

  it("⛔ a run ENDS where a face's properties change — each colour its own body", () => {
    const r = run(dxf(0, "SECTION", 2, "ENTITIES", ...tet(0, [62, 1]), ...tet(0, [62, 3]), 0, "ENDSEC", 0, "EOF"));
    const s = solids(r.entities);
    // Two coincident tetrahedra, one red and one green: two bodies, never one
    // body of mixed colour.
    expect(s.map((e) => e.color)).toEqual(["#ff0000", "#00ff00"]);
    for (const e of s) expect(signedVolume(mesh(e))).toBeCloseTo(1 / 6, 12);
  });

  it("⛔ the bodies land BEFORE the record that ended the run, in the file's order", () => {
    const r = run(dxf(
      0, "SECTION", 2, "ENTITIES",
      ...tet(),
      0, "LINE", 8, "0", 10, 0, 20, 0, 11, 5, 21, 5,
      ...tet(5),
      0, "ENDSEC", 0, "EOF",
    ));
    expect(r.entities.map((e) => e.type)).toEqual(["solid", "line", "solid"]);
  });

  it("a 3DFACE with no fourth corner is the triangle of its first three — never a corner at the origin", () => {
    const r = run(dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "3DFACE", 8, "0", 10, 5, 20, 5, 30, 5, 11, 6, 21, 5, 31, 5, 12, 5, 22, 6, 32, 5,
      0, "ENDSEC", 0, "EOF",
    ));
    const [s] = solids(r.entities);
    expect(mesh(s!).tris).toHaveLength(3);
    expect(Math.min(...mesh(s!).verts)).toBe(5);
  });

  it("⛔ a SMOOTHED polygon mesh places its M × N control net, not the fitted vertices", () => {
    // 2 × 2 control points (VERTEX 70 = 16 | 64) and two fitted ones (70 = 8 | 64)
    // that a reader keeping them would count as a fifth and sixth point.
    const v = (x: number, y: number, z: number, f: number) => [0, "VERTEX", 8, "0", 10, x, 20, y, 30, z, 70, f];
    const r = run(dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "POLYLINE", 8, "0", 66, 1, 70, 16 | 4, 71, 2, 72, 2, 73, 6, 74, 6, 75, 6,
      ...v(0, 0, 0, 80), ...v(0, 1, 0, 80), ...v(1, 0, 0, 80), ...v(1, 1, 1, 80),
      ...v(0.5, 0.5, 0.2, 72), ...v(0.5, 0.6, 0.3, 72),
      0, "SEQEND", 0, "ENDSEC", 0, "EOF",
    ));
    const [s] = solids(r.entities);
    expect(mesh(s!).verts).toEqual([0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 1]);
    expect(r.meshes.smoothed).toBe(1);
  });

  it("⛔ a run does not cross from MODEL space into the SHEET beside it", () => {
    const r = run(dxf(
      0, "SECTION", 2, "TABLES", 0, "BLOCK_RECORD", 5, "AA", 2, "*Paper_Space", 0, "ENDSEC",
      0, "SECTION", 2, "OBJECTS",
      0, "LAYOUT", 100, "AcDbPlotSettings", 44, 279.4, 45, 431.8, 100, "AcDbLayout", 1, "Sheet", 330, "AA",
      0, "ENDSEC",
      0, "SECTION", 2, "ENTITIES",
      ...face([0, 0, 0], [1, 0, 0], [0, 1, 0]),
      // The same layer and properties, sharing a corner — only its SPACE differs.
      ...face([1, 0, 0], [2, 0, 0], [1, 1, 0], [67, 1]),
      0, "ENDSEC", 0, "EOF",
    ));
    expect(solids(r.entities)).toHaveLength(1);
    expect(solids(r.layouts[0]!.entities)).toHaveLength(1);
  });

  it("⛔ a file that ENDS on a 3DFACE still places its run", () => {
    const r = run(dxf(0, "SECTION", 2, "ENTITIES", ...tet()));
    expect(solids(r.entities)).toHaveLength(1);
  });

  it("3DFACEs inside a BLOCK become the block's body, not model space's", () => {
    const r = run(dxf(
      0, "SECTION", 2, "BLOCKS",
      0, "BLOCK", 2, "TET", 10, 0, 20, 0, ...tet(), 0, "ENDBLK",
      0, "ENDSEC",
      0, "SECTION", 2, "ENTITIES", 0, "INSERT", 8, "0", 2, "TET", 10, 0, 20, 0, 0, "ENDSEC", 0, "EOF",
    ));
    expect(solids(r.blocks.find((b) => b.id === "TET")!.entities)).toHaveLength(1);
    expect(solids(r.entities)).toHaveLength(0);
  });
});

describe("⛔ dxfHoldsModels — asked before import, so the kernel is loaded first", () => {
  const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
  it("finds a mesh or a solid by its name, in text and in binary", () => {
    expect(dxfHoldsModels(dxf(0, "SECTION", 2, "ENTITIES", ...tet()))).toBe(true);
    expect(dxfHoldsModels(["  0", "MESH", "  8", "0"].join("\r\n"))).toBe(true);
    expect(dxfHoldsModels(dxf(0, "3DSOLID"))).toBe(true);
    expect(dxfHoldsModels(dxf(100, "AcDbPolyFaceMesh"))).toBe(true);
    // Binary: a group code's two bytes, then the name NUL-terminated.
    expect(dxfHoldsModels(Uint8Array.from([0, 0, ...ascii("3DFACE"), 0]))).toBe(true);
  });
  it("⚠ and not in a drawing with none — including a LAYER merely named like one", () => {
    expect(dxfHoldsModels(dxf(0, "SECTION", 2, "ENTITIES", 0, "LINE", 8, "MESHES", 0, "ENDSEC"))).toBe(false);
    expect(dxfHoldsModels(Uint8Array.from([0, 0, ...ascii("LINE"), 0, 8, 0, ...ascii("MESHY"), 0]))).toBe(false);
  });
});
